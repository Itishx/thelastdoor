"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  applyPlan,
  newNight,
  nightScore,
  step,
  visibleKillers,
  PLAYER_SIGHT,
  type Action,
  type GameState,
} from "@/lib/engine";
import { COLS, HOUSE, ROWS, eq, lineOfSight, path, roomById, spotAt, type Vec } from "@/lib/map";
import { applyEvents, emptyMemory, loadMemory, saveMemory, summarize, suspicion, type Memory } from "@/lib/memory";
import { fallbackPlan, fallbackRead, fallbackTaunt, KILLERS, type PlanRequest, type PlanResponse } from "@/lib/planner";
import { lexicalRetrieve } from "@/lib/tactics";
import { DoorSprite, Heart, KillerSprite, PlayerSprite, SpotSprite } from "./Sprites";

const FIREFLIES = Array.from({ length: 14 }, (_, i) => ({
  left: `${(i * 53) % 100}%`,
  top: `${20 + ((i * 37) % 75)}%`,
  delay: `${(i * 0.7) % 9}s`,
}));

type Screen = "welcome" | "play" | "cleared" | "over" | "win";
type Best = { run: number; nights: Record<number, number>; unlocked: number };
type Line = { speaker: string; text: string };

const ROOM_TINT: Record<string, string> = {
  bedroom: "#8f7bd1",
  bathroom: "#6cc6d9",
  kids_room: "#f29bb8",
  hallway: "#d9a066",
  living_room: "#e6b85c",
  kitchen: "#8fd18a",
  garage: "#9aa3a8",
  foyer: "#e08a6e",
};
const REPLAN_EVERY = 15;
const BEST_KEY = "lastdoor.best.v1";

const loadBest = (): Best => {
  try {
    const b = JSON.parse(localStorage.getItem(BEST_KEY) ?? "");
    if (b && typeof b.run === "number") return b;
  } catch {}
  return { run: 0, nights: {}, unlocked: 1 };
};
const saveBest = (b: Best) => {
  try {
    localStorage.setItem(BEST_KEY, JSON.stringify(b));
  } catch {}
};
const playerId = () => {
  try {
    let id = localStorage.getItem("lastdoor.pid");
    if (!id) {
      id = Math.random().toString(36).slice(2, 10);
      localStorage.setItem("lastdoor.pid", id);
    }
    return id;
  } catch {
    return "anon";
  }
};

export default function Game() {
  const [screen, setScreen] = useState<Screen>("welcome");
  const [game, setGame] = useState<GameState>(() => newNight(1, 3));
  const [memory, setMemory] = useState<Memory>(emptyMemory);
  const [best, setBest] = useState<Best>({ run: 0, nights: {}, unlocked: 1 });
  const [plan, setPlan] = useState<PlanResponse | null>(null);
  const [planning, setPlanning] = useState(false);
  const [taunt, setTaunt] = useState<Line | null>(null);
  const [runScore, setRunScore] = useState(0);
  const [lastNight, setLastNight] = useState<ReturnType<typeof nightScore> | null>(null);
  const [debrief, setDebrief] = useState<{ lines: Line[]; source: string } | null>(null);
  const [eye, setEye] = useState(false);
  const [walkTarget, setWalkTarget] = useState<Vec[]>([]);

  const gameRef = useRef(game);
  const memRef = useRef(memory);
  const walkRef = useRef<Vec[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const inFlight = useRef(false);
  const lastPlanTurn = useRef(0);
  const tacticsUsed = useRef<Set<string>>(new Set());
  const runStats = useRef({ turns: 0, hits: 0, hides: 0, stuns: 0 });
  const tauntTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const m = loadMemory();
    memRef.current = m;
    setMemory(m);
    setBest(loadBest());
  }, []);

  const profile = useMemo(() => summarize(memory), [memory]);

  const showTaunt = useCallback((l: Line) => {
    setTaunt(l);
    if (tauntTimer.current) clearTimeout(tauntTimer.current);
    tauntTimer.current = setTimeout(() => setTaunt(null), 5000);
  }, []);

  const stopWalk = useCallback(() => {
    walkRef.current = [];
    setWalkTarget([]);
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
  }, []);

  // ---------- AI planner ----------
  const requestPlan = useCallback(
    async (reason: string) => {
      const g = gameRef.current;
      if (inFlight.current || g.status !== "playing") return;
      inFlight.current = true;
      lastPlanTurn.current = g.turn;
      setPlanning(true);
      const prof = summarize(memRef.current);
      const req: PlanRequest = {
        night: g.night,
        killers: g.killers.map((k) => ({ id: k.id, name: k.name, room: roomById(HOUSE.roomOf[k.pos.r][k.pos.c] ?? "hallway")?.name ?? "hallway", state: k.state })),
        profile: prof,
        keyRoom: g.player.hasKey ? null : g.keyRoom,
        playerHasKey: g.player.hasKey,
        lastSeenRoom: g.lastSeenRoom,
        reason,
      };
      let res: PlanResponse;
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 10000);
        const r = await fetch("/api/plan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req), signal: ctrl.signal });
        clearTimeout(t);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        res = await r.json();
      } catch (e: any) {
        // Offline / server down: plan locally with the same retrieval + rules.
        const tactics = lexicalRetrieve(prof.text);
        res = {
          assignments: fallbackPlan(req, tactics),
          taunt: fallbackTaunt(prof),
          read: fallbackRead(prof),
          source: "fallback",
          retrieval: { method: "lexical", query: prof.text, tactics },
          ms: 0,
          error: `client: ${e?.message ?? e}`,
        };
      }
      inFlight.current = false;
      setPlanning(false);
      const cur = gameRef.current;
      if (cur.night !== g.night || cur.status !== "playing") return;
      const next = applyPlan(cur, res.assignments);
      gameRef.current = next;
      setGame(next);
      setPlan(res);
      res.assignments.forEach((a) => {
        const k = next.killers.find((x) => x.id === a.killer);
        if (k?.assignment) tacticsUsed.current.add(k.assignment.tacticName);
      });
      if (res.taunt) showTaunt({ speaker: KILLERS[Math.floor(Math.random() * next.killers.length)].name, text: res.taunt });
    },
    [showTaunt]
  );

  // ---------- Night flow ----------
  const finishNight = useCallback(
    (g: GameState) => {
      stopWalk();
      const rs = runStats.current;
      rs.turns += g.stats.turns;
      rs.hits += g.stats.hits;
      rs.hides += g.stats.hides;
      rs.stuns += g.stats.stuns;
      const b = { ...loadBest() };
      let total = runScore;
      if (g.status === "cleared") {
        const ns = nightScore(g);
        total = runScore + ns.total;
        setLastNight(ns);
        setRunScore(total);
        b.nights = { ...b.nights, [g.night]: Math.max(b.nights[g.night] ?? 0, ns.total) };
        b.unlocked = Math.max(b.unlocked, Math.min(3, g.night + 1));
      }
      b.run = Math.max(b.run, total);
      saveBest(b);
      setBest(b);
      fetch("/api/log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pid: playerId(), night: g.night, outcome: g.status, turns: g.stats.turns, hits: g.stats.hits, hides: g.stats.hides, stuns: g.stats.stuns, runScore: total, planSource: plan?.source ?? null }),
      }).catch(() => {});

      const ending = g.status === "dead" ? "over" : g.night >= 3 ? "win" : "cleared";
      setScreen(ending);
      if (ending !== "cleared") {
        setDebrief(null);
        fetch("/api/debrief", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            outcome: g.status === "dead" ? "caught" : "escaped",
            night: g.night,
            score: total,
            profileText: summarize(memRef.current).text,
            stats: rs,
            tacticsUsed: [...tacticsUsed.current],
          }),
        })
          .then((r) => r.json())
          .then((d) => setDebrief(d))
          .catch(() => setDebrief({ lines: [{ speaker: KILLERS[0].name, text: "We'll remember this one." }], source: "fallback" }));
      }
    },
    [plan?.source, runScore, stopWalk]
  );

  const doStep = useCallback(
    (action: Action) => {
      const before = gameRef.current;
      const seenBefore = visibleKillers(before);
      const res = step(before, action);
      if (res.state === before) return false;
      gameRef.current = res.state;
      setGame(res.state);
      if (res.events.length) {
        const m = applyEvents(memRef.current, res.events);
        memRef.current = m;
        saveMemory(m);
        setMemory(m);
      }
      const seenAfter = visibleKillers(res.state);
      const newlySeen = [...seenAfter].some((id) => !seenBefore.has(id));
      if (res.alert || newlySeen) {
        stopWalk();
        if (res.alert) navigator.vibrate?.(res.events.some((e) => e.type === "caught") ? 250 : 60);
      }
      if (res.state.status !== "playing") {
        finishNight(res.state);
        return true;
      }
      if (res.replan) requestPlan(res.replan);
      else if (res.acted && res.state.turn - lastPlanTurn.current >= REPLAN_EVERY) requestPlan("periodic re-plan");
      return res.acted || res.state !== before;
    },
    [finishNight, requestPlan, stopWalk]
  );

  const startNight = useCallback(
    (night: number, lives: number) => {
      stopWalk();
      const g = newNight(night, lives);
      gameRef.current = g;
      setGame(g);
      setPlan(null);
      setTaunt(null);
      lastPlanTurn.current = 0;
      setScreen("play");
      setTimeout(() => requestPlan("night start"), 50);
    },
    [requestPlan, stopWalk]
  );

  const startRun = (night: number) => {
    try {
      const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
      if (!document.fullscreenElement && window.matchMedia("(pointer: coarse)").matches) (el.requestFullscreen?.() ?? el.webkitRequestFullscreen?.())?.catch?.(() => {});
    } catch {}
    setRunScore(0);
    runStats.current = { turns: 0, hits: 0, hides: 0, stuns: 0 };
    tacticsUsed.current = new Set();
    startNight(night, 3);
  };

  // ---------- Input ----------
  const onCell = (target: Vec) => {
    if (screen !== "play") return;
    const g = gameRef.current;
    if (eq(target, g.player.pos)) {
      stopWalk();
      if (spotAt(target)) doStep({ type: "hide" });
      return;
    }
    let dest = target;
    if (HOUSE.grid[target.r][target.c] === "#") return;
    if (HOUSE.grid[target.r][target.c] === "E" && !g.player.hasKey) {
      if (Math.abs(target.r - g.player.pos.r) + Math.abs(target.c - g.player.pos.c) === 1) {
        doStep({ type: "move", to: target });
        return;
      }
      dest = { r: target.r - 1, c: target.c };
    }
    const p = path(g.player.pos, dest, { exitOpen: g.player.hasKey });
    if (!p.length) return;
    walkRef.current = p;
    setWalkTarget(p);
    const tick = () => {
      const next = walkRef.current.shift();
      setWalkTarget([...walkRef.current]);
      if (!next || !doStep({ type: "move", to: next })) return stopWalk();
      if (!walkRef.current.length) stopWalk();
    };
    if (timerRef.current) clearInterval(timerRef.current);
    tick();
    timerRef.current = setInterval(tick, 160);
  };

  useEffect(() => () => stopWalk(), [stopWalk]);

  // Keyboard support for desktop testing
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (screen !== "play") return;
      const p = gameRef.current.player.pos;
      const d: Record<string, Vec> = { ArrowUp: { r: -1, c: 0 }, ArrowDown: { r: 1, c: 0 }, ArrowLeft: { r: 0, c: -1 }, ArrowRight: { r: 0, c: 1 } };
      if (d[e.key]) {
        e.preventDefault();
        stopWalk();
        doStep({ type: "move", to: { r: p.r + d[e.key].r, c: p.c + d[e.key].c } });
      } else if (e.key === "h") doStep({ type: "hide" });
      else if (e.key === " ") doStep({ type: "wait" });
      else if (e.key === "f") doStep({ type: "swing" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [doStep, screen, stopWalk]);

  // ---------- Derived view ----------
  const seen = useMemo(() => visibleKillers(game), [game]);
  const onSpot = !!spotAt(game.player.pos);
  const canSwing =
    game.player.hasBat &&
    game.killers.some((k) => k.state !== "stunned" && Math.max(Math.abs(k.pos.r - game.player.pos.r), Math.abs(k.pos.c - game.player.pos.c)) <= 1);
  const nearUnseen = game.killers.some(
    (k) => !seen.has(k.id) && k.state !== "stunned" && Math.abs(k.pos.r - game.player.pos.r) + Math.abs(k.pos.c - game.player.pos.c) <= 5
  );
  const heat = useMemo(() => suspicion(memory), [memory]);
  const walkSet = useMemo(() => new Set(walkTarget.map((p) => `${p.r},${p.c}`)), [walkTarget]);
  const wpMap = useMemo(() => {
    const m = new Map<string, string>();
    if (!eye) return m;
    game.killers.forEach((k) => (k.state === "search" ? k.searchPts : k.waypoints).forEach((p) => m.set(`${p.r},${p.c}`, k.color)));
    return m;
  }, [eye, game.killers]);

  const cells = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const t = HOUSE.grid[r][c];
      const pos = { r, c };
      const k = `${r},${c}`;
      const room = HOUSE.roomOf[r][c];
      const cls = ["cell", t === "#" ? "wall" : t === "D" ? "door" : t === "E" ? `exit${game.player.hasKey ? " open" : ""}` : "floor", walkSet.has(k) ? "path" : ""].join(" ");
      const killer = game.killers.find((x) => eq(x.pos, pos));
      const isPlayer = eq(game.player.pos, pos);
      const spot = t === "h" ? spotAt(pos) : undefined;
      let content: React.ReactNode = null;
      if (killer)
        content = (
          <div className={`killer-wrap${killer.state === "stunned" ? " stunned" : ""}`}>
            <KillerSprite color={killer.color} stunned={killer.state === "stunned"} />
            {killer.state === "stunned" && <span className="stars">⭐</span>}
            {killer.state === "chase" && <span className="mark chase">!</span>}
            {killer.state === "search" && <span className="mark search">?</span>}
          </div>
        );
      else if (isPlayer) content = <PlayerSprite hidden={game.player.hidden} />;
      else if (game.items.key && eq(game.items.key, pos)) content = <span className="item">🗝️</span>;
      else if (game.items.bat && eq(game.items.bat, pos)) content = <span className="item">🏏</span>;
      else if (game.items.armor && eq(game.items.armor, pos)) content = <span className="item">🛡️</span>;
      else if (t === "E") content = <DoorSprite open={game.player.hasKey} />;
      else if (spot) content = <SpotSprite />;
      cells.push(
        <div
          key={k}
          className={cls}
          style={{ gridRow: r + 1, gridColumn: c + 1, ...(room ? { background: ROOM_TINT[room] } : {}) }}
          onPointerDown={() => onCell(pos)}
        >
          {eye && spot && heat[spot.name] > 0 && <div className="heat" style={{ background: `rgba(229,72,77,${0.15 + heat[spot.name] * 0.5})` }} />}
          {wpMap.has(k) && <div className="wp" style={{ borderColor: wpMap.get(k) }} />}
          {content}
        </div>
      );
    }
  }

  // Room name labels, placed along the bottom row of each room
  HOUSE.rooms.forEach((room) => {
    const rows = room.cells.map((p) => p.r);
    const cols = room.cells.map((p) => p.c);
    const maxR = Math.max(...rows);
    cells.push(
      <div
        key={`label-${room.id}`}
        className="room-label"
        style={{ gridRow: maxR + 1, gridColumn: `${Math.min(...cols) + 1} / ${Math.max(...cols) + 2}` }}
      >
        <span>{room.name}</span>
      </div>
    );
  });

  const roomName = (p: Vec) => roomById(HOUSE.roomOf[p.r]?.[p.c] ?? "")?.name ?? "doorway";
  const goal = game.player.hasKey
    ? "Run to the red door at the bottom of the foyer"
    : `Get the 🗝️ key in the ${roomById(game.keyRoom)?.name}`;
  const killerStatus = (k: (typeof game.killers)[number]) =>
    k.state === "chase" ? "CHASING YOU" : k.state === "search" ? "searching" : k.state === "stunned" ? "stunned" : k.guard ? "guarding" : "patrolling";

  const toggleFullscreen = () => {
    const d = document as Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void };
    const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
    if (document.fullscreenElement || d.webkitFullscreenElement) (document.exitFullscreen?.() ?? d.webkitExitFullscreen?.());
    else (el.requestFullscreen?.() ?? el.webkitRequestFullscreen?.())?.catch?.(() => {});
  };

  const alertMsg = /spotted|caught|found you|got you|stumble/i.test(game.message);

  return (
    <div className="app">
      <div className="fireflies" aria-hidden>
        {FIREFLIES.map((f, i) => (
          <i key={i} style={{ left: f.left, top: f.top, animationDelay: f.delay }} />
        ))}
      </div>
      <header className="top">
      <div className="hud">
        <div className="hearts">
          {[0, 1, 2].map((i) => (
            <Heart key={i} full={i < game.lives} />
          ))}
        </div>
        <div className="pills">
          <span className="pill" title="Score"><span className="ico">⭐</span>{runScore}</span>
          <span className="pill" title="Turns"><span className="ico">⏳</span>{game.turn}</span>
          <button className="pill fs" title="Fullscreen" onClick={toggleFullscreen}>⛶</button>
        </div>
      </div>
      <div className="hud">
        <span className="night-tag">NIGHT {game.night} · {game.killers.length} 🔪</span>
        <div className="inv">
          <span className={`pill${game.player.hasKey ? "" : " off"}`}><span className="ico">🗝️</span></span>
          <span className={`pill${game.player.hasBat ? "" : " off"}`}><span className="ico">🏏</span></span>
          <span className={`pill${game.player.hasArmor ? "" : " off"}`}><span className="ico">🛡️</span></span>
        </div>
      </div>

      <div className="status">
        <div className="status-row">
          <span className="who you">You</span>
          <span>
            in the <b>{roomName(game.player.pos)}</b>
            {game.player.hidden ? " (hidden)" : ""} · 🎯 {goal}
          </span>
        </div>
        {game.killers.map((k) => (
          <div key={k.id} className={`status-row${k.state === "chase" ? " danger" : ""}`}>
            <span className="who" style={{ background: k.color }}>{k.name.replace("The ", "")}</span>
            <span>
              in the <b>{roomName(k.pos)}</b> · {killerStatus(k)}
            </span>
          </div>
        ))}
      </div>

      <div className={`msg${alertMsg ? " alert" : ""}`}>
        {game.player.hidden ? `Hidden (${12 - game.player.hideTurns} breaths left). ` : ""}
        {nearUnseen && !game.player.hidden ? "You hear footsteps nearby... " : ""}
        {game.message}
      </div>
      </header>

      <main className="board-area">
      <div className="board-wrap">
        {taunt && (
          <div className="taunt" style={{ borderLeftColor: KILLERS.find((k) => k.name === taunt.speaker)?.color }}>
            <b style={{ color: KILLERS.find((k) => k.name === taunt.speaker)?.color }}>{taunt.speaker}</b>
            {taunt.text}
          </div>
        )}
        <div className="board">{cells}</div>
      </div>
      </main>

      <footer className="bottom">
      <div className="controls">
        <button className={`btn${onSpot ? " hot" : ""}`} disabled={!onSpot} onClick={() => doStep({ type: "hide" })}>
          {game.player.hidden ? "Leave" : "Hide"}
        </button>
        <button className={`btn${canSwing ? " hot" : ""}`} disabled={!canSwing} onClick={() => doStep({ type: "swing" })}>
          Swing 🏏
        </button>
        <button className="btn" onClick={() => doStep({ type: "wait" })}>
          Wait
        </button>
        <button className="btn ghost" onClick={() => { stopWalk(); setScreen("welcome"); }}>
          Menu
        </button>
      </div>

      <details className="brain">
        <summary>
          <span>🧠 Killers&apos; brain</span>
          {planning ? (
            <span className="badge thinking">planning…</span>
          ) : plan ? (
            <span className={`badge ${plan.source}`}>{plan.source === "gemini" ? `${plan.model} · ${plan.ms}ms` : "rule-based fallback"}</span>
          ) : (
            <span className="badge">waiting</span>
          )}
        </summary>
        <div className="brain-body">
          <label className="toggle">
            <input type="checkbox" checked={eye} onChange={(e) => setEye(e.target.checked)} /> Killers&apos; eye (show killers, their targets and suspected hiding spots)
          </label>
          {plan?.read && (
            <div>
              <h4>Their read on you</h4>
              {plan.read}
            </div>
          )}
          <div>
            <h4>Current orders</h4>
            {game.killers.map((k) => (
              <div key={k.id} className="row">
                <b style={{ color: k.color }}>{k.name}</b>
                <span>
                  {k.state === "plan" ? k.assignment?.tacticName : k.state} → {k.assignment?.targets.map((t) => roomById(t)?.name ?? t).join(", ")}
                  {k.assignment?.reason ? ` · “${k.assignment.reason}”` : ""}
                </span>
              </div>
            ))}
          </div>
          {plan && (
            <div>
              <h4>Retrieved tactics ({plan.retrieval.method === "embedding" ? "Gemini embeddings" : "keyword search"})</h4>
              {plan.retrieval.tactics.map((t) => (
                <div key={t.id} className="row">
                  <span style={{ minWidth: 130 }}>{t.name}</span>
                  <div className="bar" style={{ width: `${Math.max(4, Math.min(1, t.score / (plan.retrieval.tactics[0].score || 1)) * 120)}px` }} />
                  <span>{t.score}</span>
                </div>
              ))}
            </div>
          )}
          <div>
            <h4>Memory of you</h4>
            {profile.text}
          </div>
          {plan?.error && <div style={{ color: "var(--amber)" }}>AI fallback reason: {plan.error}</div>}
        </div>
      </details>
      </footer>

      <div className={`vignette${nearUnseen || game.killers.some((k) => k.state === "chase") ? " near" : ""}`} />

      {screen === "welcome" && (
        <div className="screen">
          <div className="screen-inner">
            <h1 className="title">
              LAST <span>DOOR</span>
            </h1>
            <div className="hero" aria-hidden>
              <div><PlayerSprite /></div>
              <div><DoorSprite /></div>
              <div><KillerSprite color={KILLERS[0].color} /></div>
              <div><KillerSprite color={KILLERS[1].color} /></div>
            </div>
            <p className="sub center">
              It&apos;s night. You&apos;re alone in your own house, and they&apos;re inside with you. Find the key, reach the last door, and get out alive. The killers <b>remember how you hide</b>, and every night they hunt you smarter.
            </p>
            <div className="card">
              <h3>How to play</h3>
              <ul>
                <li><span className="e">👆</span><span><b>Tap</b> a tile to walk there. Each step is one turn, and the killers move when you do.</span></li>
                <li><span className="e">🗝️</span><span>Find the key, then reach the <b>last door</b> in the foyer to clear the night.</span></li>
                <li><span className="e">🚪</span><span>Stand on a wardrobe and tap <b>Hide</b>. They can&apos;t see you, but they may come and open it. You can hold your breath for 12 turns.</span></li>
                <li><span className="e">🏏</span><span><b>Swing</b> the bat at a killer next to you to stun them. 🛡️ Armor blocks one hit.</span></li>
                <li><span className="e">❤️</span><span>3 lives. 3 nights: 1, then 2, then 3 killers.</span></li>
                <li><span className="e">⭐</span><span>Escape faster with fewer hits for a higher score. Items and stuns earn bonus points.</span></li>
              </ul>
            </div>
            <div className="card">
              <h3>The AI</h3>
              <p className="memory-text" style={{ margin: 0 }}>
                The killers record your hiding spots and routes. Between bursts of play, they retrieve matching hunting tactics from a library (RAG), and Gemini plans one tactic per killer to trap you. Open <b>🧠 Killers&apos; brain</b> during a night to watch it think.
              </p>
              <p className="memory-text" style={{ margin: 0 }}>
                <b>What they remember about you:</b> {profile.text}
              </p>
            </div>
            <div className="nights">
              {[1, 2, 3].map((n) => (
                <button key={n} className={`btn${n === 1 ? " primary" : ""}`} disabled={n > best.unlocked} onClick={() => startRun(n)}>
                  Night {n}
                  <small>{n > best.unlocked ? "locked" : `best ${best.nights[n] ?? 0}`}</small>
                </button>
              ))}
            </div>
            <p className="sub" style={{ textAlign: "center" }}>Best run: {best.run}</p>
            <button
              className="btn ghost"
              onClick={() => {
                const m = emptyMemory();
                memRef.current = m;
                saveMemory(m);
                setMemory(m);
              }}
            >
              Make the killers forget me
            </button>
          </div>
        </div>
      )}

      {screen === "cleared" && lastNight && (
        <div className="screen">
          <div className="screen-inner">
            <p className="big">Night {game.night} survived</p>
            <div className="card">
              <div className="breakdown">
                <span>Escape</span><span>{lastNight.base}</span>
                {lastNight.nightBonus > 0 && (<><span>Night bonus</span><span>+{lastNight.nightBonus}</span></>)}
                <span>Speed ({game.stats.turns} turns)</span><span>+{lastNight.speed}</span>
                <span>Items</span><span>+{lastNight.items}</span>
                <span>Bat stuns</span><span>+{lastNight.stuns}</span>
                <span>Hits taken</span><span>{lastNight.hits}</span>
                <span className="total">Night total</span><span className="total">{lastNight.total}</span>
                <span>Run score</span><span>{runScore}</span>
              </div>
            </div>
            <div className="card">
              <h3>They learned</h3>
              <p className="memory-text" style={{ margin: 0 }}>{summarize(memory).text}</p>
            </div>
            <button className="btn primary" onClick={() => startNight(game.night + 1, game.lives)}>
              Night {game.night + 1}: {game.night + 1} killers →
            </button>
            <button className="btn ghost" onClick={() => setScreen("welcome")}>Menu</button>
          </div>
        </div>
      )}

      {(screen === "over" || screen === "win") && (
        <div className="screen">
          <div className="screen-inner">
            <p className="big" style={{ color: screen === "win" ? "var(--green)" : "var(--red)" }}>
              {screen === "win" ? "You escaped." : "Caught."}
            </p>
            <p className="sub">
              {screen === "win" ? "Three nights, and you made it through the last door." : `They got you on night ${game.night}.`} Score <b>{runScore}</b> · Best <b>{best.run}</b>
            </p>
            <div className="card">
              <h3>The killers talk about you {debrief && <span className={`badge ${debrief.source}`}>{debrief.source === "gemini" ? "Gemini" : "fallback"}</span>}</h3>
              <div className="chat">
                {!debrief && <span className="memory-text">They&apos;re whispering…</span>}
                {debrief?.lines.map((l, i) => {
                  const col = KILLERS.find((k) => k.name === l.speaker)?.color;
                  return (
                    <div key={i} className="line" style={{ borderLeftColor: col }}>
                      <b style={{ color: col }}>{l.speaker}</b>
                      {l.text}
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="actions">
              <button className="btn primary" onClick={() => startRun(screen === "win" ? 1 : game.night)}>
                {screen === "win" ? "Play again" : `Retry night ${game.night}`}
              </button>
              <button className="btn" onClick={() => setScreen("welcome")}>Menu</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
