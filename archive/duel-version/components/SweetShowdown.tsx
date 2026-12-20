"use client";

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { chooseMove, rateMove } from "@/lib/ai";
import { BOMB, N, colRegion, idx, legalMoves, newBoard, resolve, rowRegion, sameMove, swapped, type Board, type Frame, type Move, type Pos } from "@/lib/board";
import { emptyMemory, loadMemory, recordMove, recordOther, saveMemory, summarize, type Memory } from "@/lib/memory";
import { strategyById } from "@/lib/playbook";
import { RIVALS, type Rival } from "@/lib/rivals";
import type { Lines, StrategyRequest, StrategyResponse } from "@/app/api/strategy/route";
import { Sweet, SweetDefs, sweetName } from "./Sweets";

type Phase = "menu" | "duel" | "result";
type Booster = "hammer" | "shuffle" | "stripe" | "bomb";
type Stats = { moves: number; combos: number; specialsMade: number; missed: number; missedSides: Record<string, number>; timeouts: number; aiBlocks: number };

type Duel = {
  rival: Rival;
  board: Board;
  pop: Set<number>;
  drop: Set<number>;
  hint: number[];
  swap: { a: number; z: number; dr: number; dc: number } | null;
  caption: string;
  playerHint: number[]; // the two cells of the suggested move for the player
  hintsLeft: number;
  idle: number; // seconds without a move on the player's turn
  bad: number[];
  sel: number | null;
  me: number;
  ai: number;
  movesMe: number;
  movesAi: number;
  turn: "me" | "ai" | "over";
  busy: boolean;
  armed: Booster | null;
  boosters: Record<Booster, number>;
  timeLeft: number;
  paused: boolean;
  combo: { n: number; key: number } | null;
  speech: string;
  strategy: StrategyResponse | null;
  planning: boolean;
  halftimeAsked: boolean;
  stats: Stats;
  lines: Lines;
};

type Run = { lives: number; level: number; total: number };
type Progress = { unlocked: number; best: number };
type Result = { won: boolean; me: number; ai: number; stars: number; earned: number };
type Coach = { tips: string[]; line: string; source: string };

const DEFAULT_LINES: Lines = {
  start: "Go on, make your move. I'm watching.",
  playerCombo: "A combo? Show-off. Noted.",
  playerSmall: "Small move. Scared of setting me up?",
  aiCombo: "Ha! A chain reaction. Did you see that coming?",
  aiBlock: "I could have scored more, but I won't leave you that combo.",
  timeout: "Tick tock. Too slow!",
};
const BOOSTERS: { id: Booster; icon: string; label: string }[] = [
  { id: "hammer", icon: "🔨", label: "Hammer: smash one sweet (uses your turn)" },
  { id: "shuffle", icon: "🔀", label: "Shuffle the board" },
  { id: "stripe", icon: "stripe", label: "Turn a sweet striped" },
  { id: "bomb", icon: "bomb", label: "Turn a sweet into a rainbow bomb" },
];
const PROGRESS_KEY = "sweetshowdown.progress.v1";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pos = (i: number): Pos => [Math.floor(i / N), i % N];

function loadProgress(): Progress {
  try {
    const p = JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? "");
    if (p && typeof p.unlocked === "number") return p;
  } catch {}
  return { unlocked: 1, best: 0 };
}
function saveProgress(p: Progress) {
  try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(p)); } catch {}
}
function playerId() {
  try {
    let id = localStorage.getItem("sweetshowdown.pid");
    if (!id) { id = Math.random().toString(36).slice(2, 10); localStorage.setItem("sweetshowdown.pid", id); }
    return id;
  } catch { return "anon"; }
}

export default function SweetShowdown() {
  const [phase, setPhase] = useState<Phase>("menu");
  const [run, setRun] = useState<Run>({ lives: 3, level: 1, total: 0 });
  const [progress, setProgress] = useState<Progress>({ unlocked: 1, best: 0 });
  const [memory, setMemory] = useState<Memory>(emptyMemory);
  const [result, setResult] = useState<Result | null>(null);
  const [coach, setCoach] = useState<Coach | null>(null);
  const [sheet, setSheet] = useState<null | "pause" | "brain">(null);
  const [, force] = useReducer((x: number) => x + 1, 0);

  const D = useRef<Duel | null>(null);
  const memRef = useRef<Memory>(memory);
  const runRef = useRef<Run>(run);
  const touch = useRef<{ i: number; x: number; y: number } | null>(null);

  useEffect(() => {
    const m = loadMemory();
    memRef.current = m;
    setMemory(m);
    setProgress(loadProgress());
  }, []);

  const profile = useMemo(() => summarize(memory), [memory]);

  const remember = (m: Memory) => {
    memRef.current = m;
    saveMemory(m);
    setMemory(m);
  };

  // ---------- AI strategy (RAG + Gemini), called at start and halftime ----------
  const requestStrategy = useCallback(async (phaseName: "start" | "halftime") => {
    const d = D.current;
    if (!d) return;
    d.planning = true;
    force();
    const prof = summarize(memRef.current);
    const body: StrategyRequest = {
      rival: { name: d.rival.name, personality: d.rival.personality, level: d.rival.level },
      profile: { text: prof.text, known: prof.known },
      state: { phase: phaseName, me: d.me, ai: d.ai, movesLeft: d.movesAi },
    };
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 10000);
      const r = await fetch("/api/strategy", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: ctrl.signal });
      clearTimeout(t);
      const res = (await r.json()) as StrategyResponse;
      if (D.current !== d) return;
      d.strategy = res;
      d.lines = res.lines;
      if (phaseName === "start" || d.turn === "me") d.speech = res.lines.start;
    } catch {
      // network down: keep the default strategy and lines
    }
    d.planning = false;
    force();
  }, []);

  // ---------- Duel flow ----------
  const startDuel = useCallback(
    (level: number, lives: number, total: number) => {
      const rival = RIVALS[level - 1];
      D.current = {
        rival,
        board: newBoard(),
        pop: new Set(),
        drop: new Set(),
        hint: [],
        swap: null,
        caption: "",
        playerHint: [],
        hintsLeft: 3,
        idle: 0,
        bad: [],
        sel: null,
        me: 0,
        ai: 0,
        movesMe: rival.moves,
        movesAi: rival.moves,
        turn: "me",
        busy: false,
        armed: null,
        boosters: { hammer: 2, shuffle: 2, stripe: 1, bomb: 1 },
        timeLeft: rival.turnSeconds,
        paused: false,
        combo: null,
        speech: DEFAULT_LINES.start,
        strategy: null,
        planning: false,
        halftimeAsked: false,
        stats: { moves: 0, combos: 0, specialsMade: 0, missed: 0, missedSides: {}, timeouts: 0, aiBlocks: 0 },
        lines: DEFAULT_LINES,
      };
      runRef.current = { lives, level, total };
      setRun(runRef.current);
      setResult(null);
      setCoach(null);
      setSheet(null);
      setPhase("duel");
      force();
      requestStrategy("start");
    },
    [requestStrategy]
  );

  async function animate(frames: Frame[], who: "me" | "ai") {
    const d = D.current!;
    // The rival's chain reactions play slower so the player can follow them.
    const popMs = who === "ai" ? 420 : 240;
    const fallMs = who === "ai" ? 400 : 260;
    for (const f of frames) {
      d.board = f.before;
      d.pop = new Set(f.cleared);
      d.drop = new Set();
      d[who] += f.points;
      if (f.chain >= 2) d.combo = { n: f.chain, key: Date.now() };
      force();
      await wait(popMs);
      d.board = f.after;
      d.pop = new Set();
      d.drop = new Set(f.changed);
      force();
      await wait(fallMs);
    }
    d.drop = new Set();
    if (!legalMoves(d.board).length) {
      d.speech = "No moves left. Fresh sweets coming in!";
      d.board = newBoard();
      d.drop = new Set(Array.from({ length: N * N }, (_, i) => i));
      force();
      await wait(300);
      d.drop = new Set();
    }
    force();
  }

  /** Suggest the best move on the board, using the same move engine as the rival. */
  function showHint(auto: boolean) {
    const d = D.current;
    if (!d || d.turn !== "me" || d.busy || d.playerHint.length) return;
    if (!auto && d.hintsLeft <= 0) return;
    const best = chooseMove(d.board, strategyById("greedy_feast")!.w, { lookahead: false, noise: 0, zone: null });
    if (!best) return;
    const m = best.pick.move;
    d.playerHint = [idx(m.a[0], m.a[1]), idx(m.z[0], m.z[1])];
    d.caption = `Hint: swap ${sweetName(d.board[m.a[0]][m.a[1]])} ↔ ${sweetName(d.board[m.z[0]][m.z[1]])} (+${best.pick.own})`;
    if (!auto) d.hintsLeft--;
    force();
  }

  /** Slide the two sweets into each other's place, then commit the swap. */
  async function slideSwap(m: Move, ms: number) {
    const d = D.current!;
    d.swap = { a: idx(m.a[0], m.a[1]), z: idx(m.z[0], m.z[1]), dr: m.z[0] - m.a[0], dc: m.z[1] - m.a[1] };
    force();
    await wait(ms);
    d.board = swapped(d.board, m);
    d.swap = null;
    force();
    await wait(60);
  }

  function finishDuel() {
    const d = D.current!;
    d.turn = "over";
    d.busy = true;
    force();
    const won = d.me > d.ai;
    remember(recordOther(memRef.current, won ? "win" : "loss"));
    const r = runRef.current;
    const earned = d.me + (won ? 500 : 0);
    const next: Run = { lives: won ? r.lives : r.lives - 1, level: r.level, total: r.total + earned };
    runRef.current = next;
    setRun(next);
    const target = d.rival.moves * 70;
    const stars = won ? (d.me >= target ? 3 : d.me >= target * 0.66 ? 2 : 1) : 0;
    const p = loadProgress();
    const np: Progress = { unlocked: won ? Math.max(p.unlocked, Math.min(3, r.level + 1)) : p.unlocked, best: Math.max(p.best, next.total) };
    saveProgress(np);
    setProgress(np);
    setResult({ won, me: d.me, ai: d.ai, stars, earned });
    fetch("/api/log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pid: playerId(), game: "sweet-showdown", rival: d.rival.id, won, me: d.me, ai: d.ai, strategy: d.strategy?.strategy.id, source: d.strategy?.source, stats: d.stats }),
    }).catch(() => {});
    fetch("/api/coach", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        rival: { name: d.rival.name, personality: d.rival.personality },
        won,
        me: d.me,
        ai: d.ai,
        profileText: summarize(memRef.current).text,
        stats: { ...d.stats, strategy: d.strategy?.strategy.name ?? "Take the biggest match" },
      }),
    })
      .then((x) => x.json())
      .then((c) => setCoach(c))
      .catch(() => setCoach({ tips: ["Scan the whole board before you move.", "Match 4 or 5 to make special sweets.", "Don't leave a combo one swap away on the rival's turn."], line: "Until next time!", source: "fallback" }));
    setTimeout(() => setPhase("result"), 900);
  }

  function endTurn(who: "me" | "ai") {
    const d = D.current!;
    if (who === "me") d.movesMe--;
    else d.movesAi--;
    d.armed = null;
    d.playerHint = [];
    d.idle = 0;
    if (who === "me") d.caption = "";
    if (d.movesMe <= 0 && d.movesAi <= 0) return finishDuel();
    d.turn = who === "me" ? "ai" : "me";
    d.busy = false;
    d.timeLeft = d.rival.turnSeconds;
    force();
    if (who === "ai" && !d.halftimeAsked && d.movesAi <= Math.floor(d.rival.moves / 2)) {
      d.halftimeAsked = true;
      requestStrategy("halftime");
    }
    if (d.turn === "ai") setTimeout(aiTurn, 450);
  }

  async function aiTurn() {
    const d = D.current;
    if (!d || d.turn !== "ai") return;
    if (d.paused) { setTimeout(aiTurn, 400); return; }
    d.busy = true;
    d.caption = "";
    force();
    await wait(900); // visible "thinking" beat
    const strat = strategyById(d.strategy?.strategy.id ?? "greedy_feast") ?? strategyById("greedy_feast")!;
    const choice = chooseMove(d.board, strat.w, { lookahead: d.rival.lookahead, noise: d.rival.noise, zone: summarize(memRef.current).favSide, cascades: d.rival.cascades, mistake: d.rival.mistake });
    if (!choice) {
      d.board = newBoard();
      force();
      return endTurn("ai");
    }
    const m = choice.pick.move;
    // 1) show which two sweets it will swap
    d.hint = [idx(m.a[0], m.a[1]), idx(m.z[0], m.z[1])];
    d.caption = `${d.rival.name} swaps ${sweetName(d.board[m.a[0]][m.a[1]])} ↔ ${sweetName(d.board[m.z[0]][m.z[1]])}`;
    force();
    await wait(1200);
    d.hint = [];
    // 2) slide them, 3) play the clears slowly
    const res = resolve(d.board, { move: m });
    await slideSwap(m, 420);
    await animate(res.frames, "ai");
    if (choice.blocked) { d.stats.aiBlocks++; d.speech = d.lines.aiBlock; }
    else if (res.maxChain >= 2) d.speech = d.lines.aiCombo;
    d.caption = `${d.rival.name} scored ${res.total} points`;
    force();
    await wait(800); // let the result sink in before your turn
    d.caption = "";
    endTurn("ai");
  }

  async function playerMove(a: Pos, z: Pos) {
    const d = D.current;
    if (!d || d.busy || d.turn !== "me" || d.paused) return;
    const m = legalMoves(d.board).find((mv) => sameMove(mv, a, z));
    d.sel = null;
    if (!m) {
      d.bad = [idx(a[0], a[1]), idx(z[0], z[1])];
      force();
      setTimeout(() => { if (D.current === d) { d.bad = []; force(); } }, 340);
      return;
    }
    d.busy = true;
    const rating = rateMove(d.board, m);
    const res = resolve(d.board, { move: m });
    await slideSwap(m, 220);
    await animate(res.frames, "me");
    const missed = rating.best > 0 && res.total < rating.best * 0.6;
    const bestSide = rating.bestMove ? colRegion(rating.bestMove.a[1]) : null;
    d.stats.moves++;
    if (res.maxChain >= 2) d.stats.combos++;
    d.stats.specialsMade += res.specials;
    if (missed) {
      d.stats.missed++;
      if (bestSide) d.stats.missedSides[bestSide] = (d.stats.missedSides[bestSide] ?? 0) + 1;
    }
    remember(
      recordMove(memRef.current, {
        side: colRegion(m.a[1]),
        row: rowRegion(m.a[0]),
        points: res.total,
        best: rating.best,
        bestSide,
        chain: res.maxChain,
        specialsMade: res.specials,
        usedSpecial: res.usedSpecial,
      })
    );
    d.speech = res.maxChain >= 2 || res.specials ? d.lines.playerCombo : res.total < 40 ? d.lines.playerSmall : d.speech;
    endTurn("me");
  }

  async function applyBooster(i: number) {
    const d = D.current!;
    const booster = d.armed!;
    const [r, c] = pos(i);
    const cell = d.board[r][c];
    if (!cell) return;
    d.armed = null;
    d.boosters[booster]--;
    remember(recordOther(memRef.current, "power"));
    if (booster === "hammer") {
      d.busy = true;
      const res = resolve(d.board, { clear: [i] });
      await animate(res.frames, "me");
      d.speech = "A hammer? That's cheating. I like it.";
      endTurn("me");
      return;
    }
    const b = d.board.map((row) => row.slice());
    b[r][c] = booster === "bomb" ? { t: BOMB, sp: 0 } : { t: cell.t === BOMB ? 0 : cell.t, sp: 1 };
    d.board = b;
    d.drop = new Set([i]);
    force();
    await wait(260);
    d.drop = new Set();
    force();
  }

  function pressBooster(id: Booster) {
    const d = D.current;
    if (!d || d.turn !== "me" || d.busy || d.boosters[id] <= 0) return;
    if (id === "shuffle") {
      d.boosters.shuffle--;
      remember(recordOther(memRef.current, "power"));
      d.board = newBoard();
      d.drop = new Set(Array.from({ length: N * N }, (_, i) => i));
      d.speech = "Shuffling won't save you.";
      force();
      setTimeout(() => { d.drop = new Set(); force(); }, 300);
      return;
    }
    d.armed = d.armed === id ? null : id;
    force();
  }

  // ---------- Input: swipe or tap-tap ----------
  function onTileDown(e: React.PointerEvent, i: number) {
    const d = D.current;
    if (!d || d.busy || d.turn !== "me" || d.paused) return;
    d.idle = 0;
    if (d.armed) { applyBooster(i); return; }
    touch.current = { i, x: e.clientX, y: e.clientY };
  }
  useEffect(() => {
    const up = (e: PointerEvent) => {
      const t = touch.current;
      const d = D.current;
      touch.current = null;
      if (!t || !d) return;
      const [r, c] = pos(t.i);
      const dx = e.clientX - t.x, dy = e.clientY - t.y;
      if (Math.hypot(dx, dy) > 16) {
        const z: Pos = Math.abs(dx) > Math.abs(dy) ? [r, c + Math.sign(dx)] : [r + Math.sign(dy), c];
        if (z[0] >= 0 && z[0] < N && z[1] >= 0 && z[1] < N) playerMove([r, c], z);
        return;
      }
      if (d.sel !== null && d.sel !== t.i) {
        const [sr, sc] = pos(d.sel);
        if (Math.abs(sr - r) + Math.abs(sc - c) === 1) { playerMove([sr, sc], [r, c]); return; }
      }
      d.sel = d.sel === t.i ? null : t.i;
      force();
    };
    window.addEventListener("pointerup", up);
    return () => window.removeEventListener("pointerup", up);
  });

  // ---------- Turn timer ----------
  useEffect(() => {
    if (phase !== "duel") return;
    const id = setInterval(() => {
      const d = D.current;
      if (!d || d.turn !== "me" || d.busy || d.paused) return;
      d.timeLeft--;
      d.idle++;
      // stuck? show a free hint after a few idle seconds (level 1: 4s, level 2: 8s, level 3: never)
      if (d.rival.autoHintAfter && d.idle === d.rival.autoHintAfter) showHint(true);
      if (d.timeLeft <= 0) {
        d.stats.timeouts++;
        remember(recordOther(memRef.current, "timeout"));
        d.speech = d.lines.timeout;
        d.sel = null;
        endTurn("me");
      } else force();
    }, 1000);
    return () => clearInterval(id);
  });

  const d = D.current;
  const rival = d?.rival ?? RIVALS[run.level - 1];
  const target = rival.moves * 70;
  const starPct = d ? Math.min(1, d.me / target) : 0;

  // ================= RENDER =================
  return (
    <div className="world">
      <SweetDefs />
      <div className="scenery" aria-hidden>
        <i className="cloud c1" /><i className="cloud c2" /><i className="cloud c3" />
        <i className="hill h1" /><i className="hill h2" /><i className="hill h3" />
        <i className="lolly l1" /><i className="lolly l2" />
      </div>

      {phase === "menu" && (
        <div className="menu">
          <div className="menu-inner">
            <h1 className="logo">Sweet<span>Showdown</span></h1>
            <div className="glass menu-stats">
              <span className="lives">{"❤️".repeat(3)}</span>
              <span>Best score <b>{progress.best.toLocaleString()}</b></span>
            </div>
            <div className="glass panel">
              <h2>How to play</h2>
              <ul className="rules">
                <li><b>Swipe</b> two neighbouring sweets (or tap one, then the other) to line up 3 or more.</li>
                <li>You and the rival <b>take turns on the same board</b>. Every move changes what the other can do.</li>
                <li>Match 4 for a <b>striped sweet</b> (clears a line). Match 5 for a <b>rainbow bomb</b> (clears a colour).</li>
                <li>Score more than the rival before the moves run out. You have <b>3 lives</b> and <b>3 rivals</b>, each smarter than the last.</li>
                <li>Each turn has a timer. Boosters: 🔨 smash, 🔀 shuffle, striped and bomb makers. Stuck? Tap 💡 to see the best move.</li>
              </ul>
            </div>
            <div className="rivals">
              {RIVALS.map((r) => {
                const locked = r.level > progress.unlocked;
                return (
                  <button key={r.id} className={`glass rival-card${locked ? " locked" : ""}`} disabled={locked} onClick={() => startDuel(r.level, 3, 0)}>
                    <span className="avatar" style={{ background: r.color }}>{r.emoji}</span>
                    <span className="rc-text"><b>{r.name}</b><small>{locked ? "Beat the previous rival to unlock" : r.blurb}</small></span>
                    <span className="lvl">{locked ? "🔒" : `LV ${r.level}`}</span>
                  </button>
                );
              })}
            </div>
            <div className="glass panel">
              <h2>What the rivals know about you</h2>
              <div className="chips">{profile.chips.map((c) => <span key={c} className="chip">{c}</span>)}</div>
            </div>
            <button className="cta" onClick={() => startDuel(progress.unlocked, 3, 0)}>
              Play {RIVALS[progress.unlocked - 1].name}
            </button>
            <button
              className="link"
              onClick={() => { const m = emptyMemory(); remember(m); }}
            >
              Make the rivals forget me
            </button>
          </div>
        </div>
      )}

      {phase !== "menu" && d && (
        <div className="duel">
          {/* top glass bar */}
          <div className="topbar">
            <button className="round-btn" aria-label="Pause" onClick={() => { d.paused = true; setSheet("pause"); force(); }}>
              <span className="pause-icon" />
            </button>
            <div className="glass bar">
              <div className={`moves-pill${d.turn === "me" ? " active" : ""}`}>
                <small>Moves</small>
                <b>{d.movesMe}</b>
              </div>
              <div className="versus">
                <div className={`vs-side${d.turn === "me" ? " turn" : ""}`}>
                  <span className="vs-avatar you">🙂</span>
                  <span className="vs-score">{d.me.toLocaleString()}</span>
                  <small>You</small>
                </div>
                <span className="vs-x">VS</span>
                <div className={`vs-side${d.turn === "ai" ? " turn" : ""}`}>
                  <span className="vs-avatar" style={{ background: rival.color }}>{rival.emoji}</span>
                  <span className="vs-score">{d.ai.toLocaleString()}</span>
                  <small>{d.movesAi} left</small>
                </div>
              </div>
              <div className="score-box">
                <small>Run score</small>
                <b>{(run.total + d.me).toLocaleString()}</b>
                <div className="star-meter">
                  <i style={{ width: `${starPct * 100}%` }} />
                  {[0.33, 0.66, 1].map((s) => (
                    <span key={s} className={starPct >= s ? "on" : ""} style={{ left: `${s * 100}%` }}>★</span>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* rival speech + turn timer */}
          <div className="talk">
            <span className="talk-avatar" style={{ background: rival.color }}>{rival.emoji}</span>
            <div className="glass bubble">
              <div className="bubble-head">
                <b>{rival.name}</b>
                {d.planning ? <span className="tag thinking">thinking…</span> : d.strategy && <span className={`tag ${d.strategy.source}`}>{d.strategy.strategy.name}</span>}
              </div>
              <span>{d.speech}</span>
            </div>
          </div>
          <div className="turn-row">
            <span className={`turn-label${d.turn === "ai" ? " ai" : ""}`}>
              {d.turn === "me" ? (d.armed ? `Tap a sweet to use the ${d.armed}` : d.playerHint.length ? d.caption : "Your turn") : d.turn === "ai" ? (d.caption || `${rival.name} is thinking…`) : "Final whistle!"}
            </span>
            {d.turn === "me" && (
              <div className="timer"><i style={{ width: `${(d.timeLeft / rival.turnSeconds) * 100}%` }} className={d.timeLeft <= 5 ? "low" : ""} /></div>
            )}
          </div>

          {/* board */}
          <div className="board-area">
            <div className={`glass board-glass${d.turn === "ai" ? " ai-turn" : ""}`}>
              <div className="board">
                {d.board.flatMap((row, r) =>
                  row.map((cell, c) => {
                    const i = idx(r, c);
                    const cls = [
                      "tile",
                      (r + c) % 2 ? "odd" : "",
                      d.pop.has(i) ? "pop" : "",
                      d.drop.has(i) ? "drop" : "",
                      d.sel === i ? "sel" : "",
                      d.hint.includes(i) ? "hint" : "",
                      d.playerHint.includes(i) ? "phint" : "",
                      d.bad.includes(i) ? "bad" : "",
                      d.armed ? "armed" : "",
                      d.swap && (d.swap.a === i || d.swap.z === i) ? "swapping" : "",
                    ].join(" ");
                    // slide the two swapped sweets toward each other
                    let style: React.CSSProperties | undefined;
                    if (d.swap && (d.swap.a === i || d.swap.z === i)) {
                      const k = d.swap.a === i ? 1 : -1;
                      style = { transform: `translate(calc(${d.swap.dc * k} * (100% + 2px)), calc(${d.swap.dr * k} * (100% + 2px)))` };
                    }
                    // arrow on the rival's chosen sweet, pointing at its partner
                    const pair = d.hint.length === 2 ? d.hint : d.playerHint.length === 2 ? d.playerHint : null;
                    const aim =
                      pair && pair[0] === i
                        ? ((): number => {
                            const [r2, c2] = pos(pair[1]);
                            return c2 > c ? 0 : c2 < c ? 180 : r2 > r ? 90 : -90;
                          })()
                        : null;
                    return (
                      <button key={i} className={cls} style={style} aria-label={sweetName(cell)} onPointerDown={(e) => onTileDown(e, i)}>
                        <Sweet cell={cell} />
                        {aim !== null && <span className={`aim${d.hint.length ? "" : " mint"}`} style={{ transform: `rotate(${aim}deg)` }}><i>➜</i></span>}
                      </button>
                    );
                  })
                )}
              </div>
              {d.combo && <div key={d.combo.key} className="combo">Combo x{d.combo.n}!</div>}
            </div>
          </div>

          {/* booster tray */}
          <div className="tray-row">
            <div className="glass tray">
              {BOOSTERS.map((b) => (
                <button
                  key={b.id}
                  className={`booster${d.armed === b.id ? " armed" : ""}`}
                  aria-label={b.label}
                  title={b.label}
                  disabled={d.turn !== "me" || d.busy || d.boosters[b.id] <= 0}
                  onClick={() => pressBooster(b.id)}
                >
                  <span className="booster-icon">
                    {b.icon === "stripe" ? <Sweet cell={{ t: 4, sp: 1 }} /> : b.icon === "bomb" ? <Sweet cell={{ t: BOMB, sp: 0 }} /> : b.icon}
                  </span>
                  <span className="badge">{d.boosters[b.id]}</span>
                </button>
              ))}
              <button
                className="booster hint-btn"
                aria-label="Hint: show the best move"
                title="Hint: show the best move"
                disabled={d.turn !== "me" || d.busy || d.hintsLeft <= 0 || d.playerHint.length > 0}
                onClick={() => showHint(false)}
              >
                <span className="booster-icon">💡</span>
                <span className="badge">{d.hintsLeft}</span>
              </button>
            </div>
            <button className="round-btn" aria-label="Rival's brain" onClick={() => setSheet("brain")}>⚙️</button>
          </div>
        </div>
      )}

      {/* pause sheet */}
      {sheet === "pause" && d && (
        <div className="sheet-backdrop">
          <div className="glass sheet">
            <h2>Paused</h2>
            <button className="cta" onClick={() => { d.paused = false; setSheet(null); force(); }}>Resume</button>
            <button className="cta alt" onClick={() => startDuel(run.level, run.lives, run.total)}>Restart duel</button>
            <button className="link" onClick={() => { D.current = null; setSheet(null); setPhase("menu"); }}>Quit to menu</button>
          </div>
        </div>
      )}

      {/* AI brain sheet */}
      {sheet === "brain" && d && (
        <div className="sheet-backdrop" onClick={() => setSheet(null)}>
          <div className="glass sheet brain" onClick={(e) => e.stopPropagation()}>
            <h2>{rival.emoji} {rival.name}&apos;s brain</h2>
            <div className="brain-row">
              <span>Strategy</span>
              <b>{d.strategy?.strategy.name ?? "Take the biggest match"}</b>
            </div>
            {d.strategy?.reason && <p className="muted">“{d.strategy.reason}”</p>}
            <div className="brain-row">
              <span>Planner</span>
              <span className={`tag ${d.strategy?.source ?? ""}`}>
                {d.strategy ? (d.strategy.source === "gemini" ? `${d.strategy.model} · ${d.strategy.ms}ms` : "rule-based fallback") : "waiting"}
              </span>
            </div>
            <div className="brain-row">
              <span>Move engine</span>
              <b>{rival.cascades ? (rival.lookahead ? "sees chain reactions + blocks your combos" : "sees chain reactions") : "sees only the first match"} · {Math.round(rival.mistake * 100)}% mistakes</b>
            </div>
            {d.strategy && (
              <>
                <h3>Retrieved strategies ({d.strategy.retrieval.method === "embedding" ? "Gemini embeddings" : "keyword search"})</h3>
                {d.strategy.retrieval.results.map((s) => (
                  <div key={s.id} className="brain-bar">
                    <span>{s.name}</span>
                    <i style={{ width: `${Math.max(6, (s.score / (d.strategy!.retrieval.results[0].score || 1)) * 100)}%` }} />
                    <small>{s.score}</small>
                  </div>
                ))}
              </>
            )}
            <h3>What it remembers about you</h3>
            <p className="muted">{profile.text}</p>
            {d.strategy?.error && <p className="warn">AI fallback reason: {d.strategy.error}</p>}
            <button className="cta" onClick={() => setSheet(null)}>Close</button>
          </div>
        </div>
      )}

      {/* result */}
      {phase === "result" && result && (
        <div className="sheet-backdrop solid">
          <div className="glass sheet result">
            <h2 className={result.won ? "win" : "lose"}>{result.won ? "You win!" : "Rival wins!"}</h2>
            <div className="big-stars">
              {[1, 2, 3].map((s) => <span key={s} className={result.stars >= s ? "on" : ""}>★</span>)}
            </div>
            <div className="final">
              <div><small>You</small><b>{result.me.toLocaleString()}</b></div>
              <div><small>{rival.name}</small><b>{result.ai.toLocaleString()}</b></div>
            </div>
            <div className="talk compact">
              <span className="talk-avatar" style={{ background: rival.color }}>{rival.emoji}</span>
              <div className="glass bubble"><span>{coach?.line ?? "…"}</span></div>
            </div>
            <div className="coach">
              <h3>Coach tips {coach && <span className={`tag ${coach.source}`}>{coach.source === "gemini" ? "Gemini" : "rule-based"}</span>}</h3>
              {coach ? <ul>{coach.tips.map((t, i) => <li key={i}>{t}</li>)}</ul> : <p className="muted">Reviewing your moves…</p>}
            </div>
            <div className="run-line">
              <span>{"❤️".repeat(Math.max(0, run.lives))}{"🤍".repeat(Math.max(0, 3 - run.lives))}</span>
              <span>Run score <b>{run.total.toLocaleString()}</b> · Best <b>{progress.best.toLocaleString()}</b></span>
            </div>
            {result.won && run.level < 3 && <button className="cta" onClick={() => startDuel(run.level + 1, run.lives, run.total)}>Next: {RIVALS[run.level].name} →</button>}
            {result.won && run.level === 3 && (
              <>
                <p className="champion">🏆 You beat all three rivals!</p>
                <button className="cta" onClick={() => startDuel(1, 3, 0)}>Play again</button>
              </>
            )}
            {!result.won && run.lives > 0 && <button className="cta" onClick={() => startDuel(run.level, run.lives, run.total)}>Retry ({run.lives} {run.lives === 1 ? "life" : "lives"} left)</button>}
            {!result.won && run.lives <= 0 && (
              <>
                <p className="champion">Out of lives. Game over.</p>
                <button className="cta" onClick={() => startDuel(1, 3, 0)}>Start over</button>
              </>
            )}
            <button className="link" onClick={() => { D.current = null; setPhase("menu"); }}>Menu</button>
          </div>
        </div>
      )}
    </div>
  );
}
