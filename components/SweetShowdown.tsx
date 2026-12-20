"use client";

import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { BOMB, N, idx, legalMoves, newBoard, resolve, sameMove, setColors, swapped, type Board, type Frame, type Move, type Pos } from "@/lib/board";
import { countCleared, designLevel, pickMove, type DesignReport, type LevelSpec } from "@/lib/director";
import { emptyMemory, loadMemory, recordHint, recordLevel, recordMove, saveMemory, summarize, type Memory } from "@/lib/memory";
import { COLOR_NAMES } from "@/lib/recipes";
import { Sweet, SweetDefs, sweetName } from "./Sweets";

type Phase = "menu" | "designing" | "briefing" | "play" | "result";
type Booster = "hammer" | "shuffle" | "stripe" | "bomb";
type GoalState = { color: number; need: number; got: number };

type Play = {
  spec: LevelSpec;
  board: Board;
  goals: GoalState[];
  moves: number;
  score: number;
  pop: Set<number>;
  drop: Set<number>;
  swap: { a: number; z: number; dr: number; dc: number } | null;
  hint: number[];
  bad: number[];
  sel: number | null;
  busy: boolean;
  over: boolean;
  armed: Booster | null;
  boosters: Record<Booster, number>;
  hintsLeft: number;
  idle: number;
  combo: { n: number; key: number } | null;
  caption: string;
};

type Run = { lives: number; level: number; total: number };
type Progress = { bestLevel: number; bestScore: number };
type Result = { won: boolean; score: number; stars: number; bonus: number; movesLeft: number };

const MASTER = { name: "Puzzle Master", emoji: "🎩" };
const BOOSTERS: { id: Booster; label: string }[] = [
  { id: "hammer", label: "Hammer: smash one sweet (costs a move)" },
  { id: "shuffle", label: "Shuffle the board" },
  { id: "stripe", label: "Turn a sweet striped" },
  { id: "bomb", label: "Turn a sweet into a rainbow bomb" },
];
const PROGRESS_KEY = "sweetshowdown.progress.v2";
const AUTO_HINT_AFTER = 6;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pos = (i: number): Pos => [Math.floor(i / N), i % N];

function loadProgress(): Progress {
  try {
    const p = JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? "");
    if (p && typeof p.bestLevel === "number") return p;
  } catch {}
  return { bestLevel: 0, bestScore: 0 };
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
  const [progress, setProgress] = useState<Progress>({ bestLevel: 0, bestScore: 0 });
  const [memory, setMemory] = useState<Memory>(emptyMemory);
  const [design, setDesign] = useState<{ spec: LevelSpec; report: DesignReport } | null>(null);
  const [designProgress, setDesignProgress] = useState({ done: 0, total: 1 });
  const [result, setResult] = useState<Result | null>(null);
  const [sheet, setSheet] = useState<null | "pause" | "brain">(null);
  const [, force] = useReducer((x: number) => x + 1, 0);

  const P = useRef<Play | null>(null);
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
  const remember = (m: Memory) => { memRef.current = m; saveMemory(m); setMemory(m); };
  const setRunBoth = (r: Run) => { runRef.current = r; setRun(r); };

  // ---------- Level design (the AI) ----------
  async function designNext(level: number) {
    setPhase("designing");
    setSheet(null);
    setDesignProgress({ done: 0, total: 1 });
    const d = await designLevel(level, memRef.current, (done, total) => setDesignProgress({ done, total }));
    setDesign(d);
    setPhase("briefing");
  }

  function startRun() {
    setRunBoth({ lives: 3, level: 1, total: 0 });
    designNext(1);
  }

  function startLevel(spec: LevelSpec) {
    setColors(spec.colors);
    P.current = {
      spec,
      board: newBoard(),
      goals: spec.goals.map((g) => ({ ...g, got: 0 })),
      moves: spec.moves,
      score: 0,
      pop: new Set(),
      drop: new Set(Array.from({ length: N * N }, (_, i) => i)),
      swap: null,
      hint: [],
      bad: [],
      sel: null,
      busy: false,
      over: false,
      armed: null,
      boosters: { hammer: 1, shuffle: 1, stripe: 1, bomb: 1 },
      hintsLeft: 3,
      idle: 0,
      combo: null,
      caption: "",
    };
    setResult(null);
    setSheet(null);
    setPhase("play");
    force();
    setTimeout(() => { if (P.current) { P.current.drop = new Set(); force(); } }, 400);
  }

  // ---------- Board animation ----------
  async function animate(frames: Frame[]) {
    const p = P.current!;
    for (const f of frames) {
      p.board = f.before;
      p.pop = new Set(f.cleared);
      p.drop = new Set();
      p.score += f.points;
      const got = countCleared([f]);
      p.goals.forEach((g) => (g.got = Math.min(g.need, g.got + (got[g.color] ?? 0))));
      if (f.chain >= 2) p.combo = { n: f.chain, key: Date.now() };
      force();
      await wait(240);
      p.board = f.after;
      p.pop = new Set();
      p.drop = new Set(f.changed);
      force();
      await wait(260);
    }
    p.drop = new Set();
    if (!legalMoves(p.board).length) {
      p.caption = "No moves left. Fresh sweets coming in!";
      p.board = newBoard();
      p.drop = new Set(Array.from({ length: N * N }, (_, i) => i));
      force();
      await wait(320);
      p.drop = new Set();
    }
    force();
  }

  async function slideSwap(m: Move, ms: number) {
    const p = P.current!;
    p.swap = { a: idx(m.a[0], m.a[1]), z: idx(m.z[0], m.z[1]), dr: m.z[0] - m.a[0], dc: m.z[1] - m.a[1] };
    force();
    await wait(ms);
    p.board = swapped(p.board, m);
    p.swap = null;
    force();
    await wait(50);
  }

  // ---------- Level end ----------
  function checkEnd() {
    const p = P.current!;
    if (p.goals.every((g) => g.got >= g.need)) return finishLevel(true);
    if (p.moves <= 0) return finishLevel(false);
    p.busy = false;
    force();
  }

  function finishLevel(won: boolean) {
    const p = P.current!;
    p.over = true;
    p.busy = true;
    const bonus = won ? p.moves * 50 : 0;
    p.score += bonus;
    const stars = won ? (p.score >= p.spec.targetScore * 1.4 ? 3 : p.score >= p.spec.targetScore ? 2 : 1) : 0;
    p.caption = won ? (bonus ? `Goals done! +${bonus} bonus for ${p.moves} moves left` : "Goals done!") : "Out of moves!";
    force();
    remember(
      recordLevel(memRef.current, {
        won,
        recipe: p.spec.recipe,
        movesUsed: p.spec.moves - p.moves,
        movesLeft: p.moves,
        goals: p.goals,
        expectedWin: p.spec.expectedWin,
      })
    );
    const r = runRef.current;
    const next: Run = { lives: won ? r.lives : r.lives - 1, level: r.level, total: r.total + (won ? p.score : 0) };
    setRunBoth(next);
    const pr = loadProgress();
    const np: Progress = { bestLevel: Math.max(pr.bestLevel, won ? r.level : 0), bestScore: Math.max(pr.bestScore, next.total) };
    saveProgress(np);
    setProgress(np);
    setResult({ won, score: p.score, stars, bonus, movesLeft: p.moves });
    fetch("/api/log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pid: playerId(), game: "sweet-showdown", level: r.level, recipe: p.spec.recipe, won, score: p.score, stars, movesLeft: p.moves, expectedWin: p.spec.expectedWin, skill: memRef.current.skill }),
    }).catch(() => {});
    setTimeout(() => setPhase("result"), 1100);
  }

  // ---------- Player actions ----------
  async function playerMove(a: Pos, z: Pos) {
    const p = P.current;
    if (!p || p.busy || p.over) return;
    const m = legalMoves(p.board).find((mv) => sameMove(mv, a, z));
    p.sel = null;
    if (!m) {
      p.bad = [idx(a[0], a[1]), idx(z[0], z[1])];
      force();
      setTimeout(() => { if (P.current === p) { p.bad = []; force(); } }, 340);
      return;
    }
    p.busy = true;
    p.hint = [];
    p.caption = "";
    p.idle = 0;
    const before = p.goals.reduce((s, g) => s + g.got, 0);
    const res = resolve(p.board, { move: m });
    await slideSwap(m, 200);
    await animate(res.frames);
    p.moves--;
    const progressMade = p.goals.reduce((s, g) => s + g.got, 0) - before;
    remember(recordMove(memRef.current, { points: res.total, chain: res.maxChain, specials: res.specials, goalProgress: progressMade }));
    checkEnd();
  }

  function showHint(auto: boolean) {
    const p = P.current;
    if (!p || p.busy || p.over || p.hint.length) return;
    if (!auto && p.hintsLeft <= 0) return;
    const m = pickMove(p.board, p.goals.map((g) => ({ color: g.color, left: g.need - g.got })), 0, true);
    if (!m) return;
    p.hint = [idx(m.a[0], m.a[1]), idx(m.z[0], m.z[1])];
    p.caption = `Hint: swap ${sweetName(p.board[m.a[0]][m.a[1]])} ↔ ${sweetName(p.board[m.z[0]][m.z[1]])}`;
    if (!auto) { p.hintsLeft--; remember(recordHint(memRef.current)); }
    force();
  }

  async function applyBooster(i: number) {
    const p = P.current!;
    const booster = p.armed!;
    const [r, c] = pos(i);
    const cell = p.board[r][c];
    if (!cell) return;
    p.armed = null;
    p.boosters[booster]--;
    p.hint = [];
    if (booster === "hammer") {
      p.busy = true;
      const res = resolve(p.board, { clear: [i] });
      await animate(res.frames);
      p.moves--;
      checkEnd();
      return;
    }
    const b = p.board.map((row) => row.slice());
    b[r][c] = booster === "bomb" ? { t: BOMB, sp: 0 } : { t: cell.t === BOMB ? 0 : cell.t, sp: 1 };
    p.board = b;
    p.drop = new Set([i]);
    force();
    await wait(260);
    p.drop = new Set();
    force();
  }

  function pressBooster(id: Booster) {
    const p = P.current;
    if (!p || p.busy || p.over || p.boosters[id] <= 0) return;
    if (id === "shuffle") {
      p.boosters.shuffle--;
      p.hint = [];
      p.board = newBoard();
      p.drop = new Set(Array.from({ length: N * N }, (_, i) => i));
      force();
      setTimeout(() => { p.drop = new Set(); force(); }, 320);
      return;
    }
    p.armed = p.armed === id ? null : id;
    force();
  }

  // ---------- Input: swipe or tap-tap ----------
  function onTileDown(e: React.PointerEvent, i: number) {
    const p = P.current;
    if (!p || p.busy || p.over || sheet) return;
    p.idle = 0;
    if (p.armed) { applyBooster(i); return; }
    touch.current = { i, x: e.clientX, y: e.clientY };
  }
  useEffect(() => {
    const up = (e: PointerEvent) => {
      const t = touch.current;
      const p = P.current;
      touch.current = null;
      if (!t || !p) return;
      const [r, c] = pos(t.i);
      const dx = e.clientX - t.x, dy = e.clientY - t.y;
      if (Math.hypot(dx, dy) > 16) {
        const z: Pos = Math.abs(dx) > Math.abs(dy) ? [r, c + Math.sign(dx)] : [r + Math.sign(dy), c];
        if (z[0] >= 0 && z[0] < N && z[1] >= 0 && z[1] < N) playerMove([r, c], z);
        return;
      }
      if (p.sel !== null && p.sel !== t.i) {
        const [sr, sc] = pos(p.sel);
        if (Math.abs(sr - r) + Math.abs(sc - c) === 1) { playerMove([sr, sc], [r, c]); return; }
      }
      p.sel = p.sel === t.i ? null : t.i;
      force();
    };
    window.addEventListener("pointerup", up);
    return () => window.removeEventListener("pointerup", up);
  });

  // idle timer for the free auto-hint
  useEffect(() => {
    if (phase !== "play") return;
    const id = setInterval(() => {
      const p = P.current;
      if (!p || p.busy || p.over || sheet) return;
      p.idle++;
      if (p.idle === AUTO_HINT_AFTER) showHint(true);
    }, 1000);
    return () => clearInterval(id);
  });

  const p = P.current;
  const goalsDone = !!p && p.goals.every((g) => g.got >= g.need);
  const starPct = p ? Math.min(1, p.score / (p.spec.targetScore * 1.4)) : 0;
  const stars = [
    { at: 0.33, on: goalsDone },
    { at: 1 / 1.4, on: starPct >= 1 / 1.4 },
    { at: 1, on: starPct >= 1 },
  ];
  const learnedSkill = (
    <div className="skill"><span>Skill rating</span><div className="skill-bar"><i style={{ width: `${memory.skill}%` }} /></div><b>{memory.skill}</b></div>
  );

  // ================= RENDER =================
  return (
    <div className="world">
      <SweetDefs />
      <div className="scenery" aria-hidden>
        <i className="cloud c1" /><i className="cloud c2" /><i className="cloud c3" />
        <i className="hill h1" /><i className="hill h2" /><i className="hill h3" />
        <i className="lolly l1" /><i className="lolly l2" />
      </div>

      {/* ---------- MENU ---------- */}
      {phase === "menu" && (
        <div className="menu">
          <div className="menu-inner">
            <h1 className="logo">Adventure<span>Mode</span></h1>
            <div className="glass menu-stats">
              <span className="lives">❤️❤️❤️</span>
              <span>Best: level <b>{progress.bestLevel}</b> · <b>{progress.bestScore.toLocaleString()}</b> pts</span>
            </div>
            <div className="glass panel master-card">
              <span className="avatar master">{MASTER.emoji}</span>
              <div>
                <h2>The Puzzle Master</h2>
                <p className="muted">Your opponent. It watches how you play, then designs every level to beat you. It test-plays each idea dozens of times before you see it.</p>
              </div>
            </div>
            <div className="glass panel">
              <h2>How to play</h2>
              <ul className="rules">
                <li><b>Swipe</b> two neighbouring sweets (or tap one, then the other) to line up 3 or more of the same kind.</li>
                <li>Each level has <b>goals</b>, like &quot;collect 15 hearts&quot;. Finish them before you run out of <b>moves</b>.</li>
                <li>Match 4 for a <b>striped sweet</b> (clears a line). Match 5 for a <b>rainbow bomb</b> (swap it to clear a colour).</li>
                <li>Leftover moves earn bonus points. Score high for up to 3 ⭐.</li>
                <li>You have <b>3 lives</b>. Failing a level costs one. Stuck? Tap 💡 for a hint.</li>
              </ul>
            </div>
            <div className="glass panel">
              <h2>What the Puzzle Master knows about you</h2>
              <div className="chips">{profile.chips.map((c) => <span key={c} className="chip">{c}</span>)}</div>
              {learnedSkill}
            </div>
            <button className="cta" onClick={startRun}>Play</button>
            <button className="link" onClick={() => remember(emptyMemory())}>Make the Puzzle Master forget me</button>
            <a className="link" href="/play">← All modes</a>
          </div>
        </div>
      )}

      {/* ---------- DESIGNING ---------- */}
      {phase === "designing" && (
        <div className="sheet-backdrop solid">
          <div className="glass sheet designing">
            <span className="avatar master big">{MASTER.emoji}</span>
            <h2>Designing level {run.level}…</h2>
            <p className="muted center">The Puzzle Master is test-playing level ideas against a bot that plays like you.</p>
            <div className="progress"><i style={{ width: `${(designProgress.done / designProgress.total) * 100}%` }} /></div>
            <p className="muted center small">{designProgress.done} / {designProgress.total} test games</p>
          </div>
        </div>
      )}

      {/* ---------- BRIEFING ---------- */}
      {phase === "briefing" && design && (
        <div className="sheet-backdrop solid">
          <div className="glass sheet">
            <h2>Level {design.spec.level}</h2>
            <p className="recipe-name">{design.spec.recipeName}</p>
            <div className="goal-cards">
              {design.spec.goals.map((g) => (
                <div key={g.color} className="goal-card">
                  <span className="goal-sweet"><Sweet cell={{ t: g.color, sp: 0 }} /></span>
                  <b>{g.need}</b>
                  <small>{COLOR_NAMES[g.color]}s</small>
                </div>
              ))}
              <div className="goal-card moves"><b>{design.spec.moves}</b><small>moves</small></div>
            </div>
            <div className="talk compact">
              <span className="talk-avatar master">{MASTER.emoji}</span>
              <div className="glass bubble"><span>{design.spec.why}</span></div>
            </div>
            <p className="muted center small">
              Tested in {design.report.games} games · predicted win chance for you: <b>{Math.round(design.spec.expectedWin * 100)}%</b>
            </p>
            <button className="cta" onClick={() => startLevel(design.spec)}>Start</button>
            <button className="link" onClick={() => setSheet("brain")}>How did it design this?</button>
          </div>
        </div>
      )}

      {/* ---------- PLAY ---------- */}
      {(phase === "play" || phase === "result") && p && (
        <div className="duel adventure">
          <div className="topbar">
            <button className="round-btn" aria-label="Pause" onClick={() => setSheet("pause")}>
              <span className="pause-icon" />
            </button>
            <div className="glass bar">
              <div className={`moves-pill${p.moves <= 3 ? " low" : ""}`}>
                <small>Moves</small>
                <b>{p.moves}</b>
              </div>
              <div className="goals">
                {p.goals.map((g) => (
                  <div key={g.color} className={`goal${g.got >= g.need ? " done" : ""}`}>
                    <span className="goal-sweet"><Sweet cell={{ t: g.color, sp: 0 }} /></span>
                    <b>{g.got >= g.need ? "✓" : g.need - g.got}</b>
                  </div>
                ))}
              </div>
              <div className="score-box">
                <small>Score</small>
                <b>{p.score.toLocaleString()}</b>
                <div className="star-meter">
                  <i style={{ width: `${starPct * 100}%` }} />
                  {stars.map((s, k) => (
                    <span key={k} className={s.on ? "on" : ""} style={{ left: `${s.at * 100}%` }}>★</span>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="talk">
            <span className="talk-avatar master">{MASTER.emoji}</span>
            <div className="glass bubble">
              <div className="bubble-head"><b>Level {p.spec.level} · {p.spec.recipeName}</b><span className="tag">AI-designed</span></div>
              <span>{p.caption || p.spec.why}</span>
            </div>
          </div>

          <div className="board-area">
            <div className="glass board-glass">
              <div className="board">
                {p.board.flatMap((row, r) =>
                  row.map((cell, c) => {
                    const i = idx(r, c);
                    const cls = [
                      "tile",
                      (r + c) % 2 ? "odd" : "",
                      p.pop.has(i) ? "pop" : "",
                      p.drop.has(i) ? "drop" : "",
                      p.sel === i ? "sel" : "",
                      p.hint.includes(i) ? "phint" : "",
                      p.bad.includes(i) ? "bad" : "",
                      p.armed ? "armed" : "",
                      p.swap && (p.swap.a === i || p.swap.z === i) ? "swapping" : "",
                    ].join(" ");
                    let style: React.CSSProperties | undefined;
                    if (p.swap && (p.swap.a === i || p.swap.z === i)) {
                      const k = p.swap.a === i ? 1 : -1;
                      style = { transform: `translate(calc(${p.swap.dc * k} * (100% + 2px)), calc(${p.swap.dr * k} * (100% + 2px)))` };
                    }
                    const aim =
                      p.hint.length === 2 && p.hint[0] === i
                        ? ((): number => {
                            const [r2, c2] = pos(p.hint[1]);
                            return c2 > c ? 0 : c2 < c ? 180 : r2 > r ? 90 : -90;
                          })()
                        : null;
                    return (
                      <button key={i} className={cls} style={style} aria-label={sweetName(cell)} onPointerDown={(e) => onTileDown(e, i)}>
                        <Sweet cell={cell} />
                        {aim !== null && <span className="aim mint" style={{ transform: `rotate(${aim}deg)` }}><i>➜</i></span>}
                      </button>
                    );
                  })
                )}
              </div>
              {p.combo && <div key={p.combo.key} className="combo">Combo x{p.combo.n}!</div>}
            </div>
          </div>

          <div className="tray-row">
            <div className="glass tray">
              {BOOSTERS.map((b) => (
                <button
                  key={b.id}
                  className={`booster${p.armed === b.id ? " armed" : ""}`}
                  aria-label={b.label}
                  title={b.label}
                  disabled={p.busy || p.over || p.boosters[b.id] <= 0}
                  onClick={() => pressBooster(b.id)}
                >
                  <span className="booster-icon">
                    {b.id === "hammer" ? "🔨" : b.id === "shuffle" ? "🔀" : b.id === "stripe" ? <Sweet cell={{ t: 4, sp: 1 }} /> : <Sweet cell={{ t: BOMB, sp: 0 }} />}
                  </span>
                  <span className="badge">{p.boosters[b.id]}</span>
                </button>
              ))}
              <button className="booster hint-btn" aria-label="Hint: show the best move" title="Hint: show the best move" disabled={p.busy || p.over || p.hintsLeft <= 0 || p.hint.length > 0} onClick={() => showHint(false)}>
                <span className="booster-icon">💡</span>
                <span className="badge">{p.hintsLeft}</span>
              </button>
            </div>
            <button className="round-btn" aria-label="How the Puzzle Master designed this level" onClick={() => setSheet("brain")}>⚙️</button>
          </div>
        </div>
      )}

      {/* ---------- PAUSE ---------- */}
      {sheet === "pause" && p && (
        <div className="sheet-backdrop">
          <div className="glass sheet">
            <h2>Paused</h2>
            <button className="cta" onClick={() => setSheet(null)}>Resume</button>
            <button className="cta alt" onClick={() => startLevel(p.spec)}>Restart level</button>
            <button className="link" onClick={() => { P.current = null; setSheet(null); setPhase("menu"); }}>Quit to menu</button>
          </div>
        </div>
      )}

      {/* ---------- AI BRAIN ---------- */}
      {sheet === "brain" && design && (
        <div className="sheet-backdrop" style={{ zIndex: 30 }} onClick={() => setSheet(null)}>
          <div className="glass sheet brain" onClick={(e) => e.stopPropagation()}>
            <h2>{MASTER.emoji} How level {design.spec.level} was designed</h2>
            <h3>1 · Your player model</h3>
            {learnedSkill}
            <p className="muted">{profile.text}</p>
            <h3>2 · Recipes retrieved for you</h3>
            {design.report.retrieved.map((r) => (
              <div key={r.id} className="brain-bar">
                <span>{r.name}</span>
                <i style={{ width: `${Math.max(8, (r.score / (design.report.retrieved[0].score || 1)) * 100)}%` }} />
                <small>{r.score}</small>
              </div>
            ))}
            <h3>3 · {design.report.games} test games</h3>
            <p className="muted small">
              A bot that plays like you ({Math.round(design.report.botMistake * 100)}% sloppy moves) played every version. Target win chance: <b>{Math.round(design.report.targetWin * 100)}%</b>
            </p>
            <div className="cand-table">
              {design.report.candidates.map((c, i) => (
                <div key={i} className={`cand${i === design.report.chosen ? " chosen" : ""}`}>
                  <span>{c.recipeName}</span>
                  <span>{c.moves} moves</span>
                  <span className="cand-goals">{c.goals.map((g) => `${g.need} ${COLOR_NAMES[g.color]}`).join(", ")}</span>
                  <b>{Math.round(c.winRate * 100)}%</b>
                </div>
              ))}
            </div>
            <p className="muted small">The highlighted version was picked because its predicted win chance was closest to the target.</p>
            <button className="cta" onClick={() => setSheet(null)}>Close</button>
          </div>
        </div>
      )}

      {/* ---------- RESULT ---------- */}
      {phase === "result" && result && p && (
        <div className="sheet-backdrop solid">
          <div className="glass sheet result">
            <h2 className={result.won ? "win" : "lose"}>{result.won ? "Level complete!" : "Out of moves!"}</h2>
            <div className="big-stars">{[1, 2, 3].map((s) => <span key={s} className={result.stars >= s ? "on" : ""}>★</span>)}</div>
            <div className="final">
              <div><small>Score</small><b>{result.score.toLocaleString()}</b></div>
              <div><small>Run total</small><b>{run.total.toLocaleString()}</b></div>
            </div>
            <div className="talk compact">
              <span className="talk-avatar master">{MASTER.emoji}</span>
              <div className="glass bubble">
                <span>
                  {result.won
                    ? memory.streak >= 2
                      ? "Too easy for you? Noted. The next one fights back."
                      : "Not bad. I'm adjusting my next design."
                    : memory.streak <= -2
                      ? "Gotcha again. Fine, I'll ease off a little."
                      : "Gotcha! I learned something about you there."}
                </span>
              </div>
            </div>
            <div className="glass panel learned">
              <h3>What it learned</h3>
              <div className="chips">{profile.chips.map((c) => <span key={c} className="chip">{c}</span>)}</div>
              {learnedSkill}
            </div>
            <div className="run-line">
              <span>{"❤️".repeat(Math.max(0, run.lives))}{"🤍".repeat(Math.max(0, 3 - run.lives))}</span>
              <span>Best <b>{progress.bestScore.toLocaleString()}</b></span>
            </div>
            {result.won && (
              <button className="cta" onClick={() => { const r = { ...runRef.current, level: runRef.current.level + 1 }; setRunBoth(r); designNext(r.level); }}>
                Next: level {run.level + 1} →
              </button>
            )}
            {!result.won && run.lives > 0 && (
              <>
                <button className="cta" onClick={() => startLevel(p.spec)}>Retry level ({run.lives} {run.lives === 1 ? "life" : "lives"} left)</button>
                <button className="cta alt" onClick={() => designNext(run.level)}>Ask for a new design</button>
              </>
            )}
            {!result.won && run.lives <= 0 && (
              <>
                <p className="champion">Out of lives. Game over.</p>
                <button className="cta" onClick={startRun}>Start over</button>
              </>
            )}
            <button className="link" onClick={() => { P.current = null; setPhase("menu"); }}>Menu</button>
          </div>
        </div>
      )}
    </div>
  );
}
