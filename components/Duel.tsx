"use client";

// Duel mode: you vs an AI rival (mode "ai"), or two people on one phone (mode "pvp").
// Both sides take turns on ONE shared board, so every move changes what the other side can do.
import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { chooseGoalMove, chooseMove, rateMove, type GoalLeft } from "@/lib/ai";
import { BOMB, N, colRegion, idx, legalMoves, newBoard, resolve, rowRegion, sameMove, setColors, swapped, type Board, type Frame, type Move, type Pos } from "@/lib/board";
import { emptyMemory, loadMemory, recordMove, recordOther, saveMemory, summarize, type Memory } from "@/lib/duelMemory";
import { countCleared, pickMove } from "@/lib/director";
import { strategyById } from "@/lib/playbook";
import { COLOR_NAMES } from "@/lib/recipes";
import { coachTips, planRival, type Lines, type RivalPlan } from "@/lib/rivalBrain";
import { RIVALS, type Rival } from "@/lib/rivals";
import { Sweet, SweetDefs, sweetName } from "./Sweets";

type Side = "me" | "ai"; // in pass & play: "me" = Player 1, "ai" = Player 2
type Variant = "score" | "race"; // score: most points wins · race: first to collect the goal candies wins
type Phase = "menu" | "duel" | "result";
type Booster = "hammer" | "shuffle" | "stripe" | "bomb";
type Stats = { moves: number; combos: number; specialsMade: number; missed: number; missedSides: Record<string, number>; timeouts: number; aiBlocks: number };

type DuelState = {
  rival: Rival;
  variant: Variant;
  goals: { color: number; need: number }[]; // Candy Race targets, the same for both sides
  got: Record<Side, Record<number, number>>; // goal candies collected so far, per side
  board: Board;
  pop: Set<number>;
  drop: Set<number>;
  swap: { a: number; z: number; dr: number; dc: number } | null;
  aiHint: number[]; // the rival's chosen move, shown before it plays
  hint: number[]; // a hint for the human whose turn it is
  bad: number[];
  sel: number | null;
  score: Record<Side, number>;
  moves: Record<Side, number>;
  turn: Side | "over";
  busy: boolean;
  handoff: boolean; // pass & play: waiting for the next player to take the phone
  armed: Booster | null;
  boosters: Record<Side, Record<Booster, number>>;
  hintsLeft: Record<Side, number>;
  timeLeft: number;
  idle: number;
  paused: boolean;
  combo: { n: number; key: number } | null;
  speech: string;
  caption: string;
  plan: RivalPlan | null;
  halftimeAsked: boolean;
  stats: Stats;
  lines: Lines;
};

type Run = { lives: number; level: number; total: number };
type Progress = { unlocked: number; best: number };
type Result = { winner: Side | "draw"; me: number; ai: number; stars: number; tips: string[]; line: string; why: string };

const PVP: Rival = {
  id: "p2", name: "Player 2", emoji: "😎", color: "#ffb020", level: 0, blurb: "", personality: "",
  moves: 12, lookahead: false, noise: 0, cascades: false, mistake: 0, turnSeconds: 25, autoHintAfter: 0,
};
const DEFAULT_LINES: Lines = {
  start: "Go on, make your move. I'm watching.",
  playerCombo: "A combo? Show-off. Noted.",
  playerSmall: "Small move. Scared of setting me up?",
  aiCombo: "Ha! A chain reaction. Did you see that coming?",
  aiBlock: "I could have scored more, but I won't leave you that combo.",
  timeout: "Tick tock. Too slow!",
};
const BOOSTERS: { id: Booster; label: string }[] = [
  { id: "hammer", label: "Hammer: smash one sweet (uses your turn)" },
  { id: "shuffle", label: "Shuffle the board" },
  { id: "stripe", label: "Turn a sweet striped" },
  { id: "bomb", label: "Turn a sweet into a rainbow bomb" },
];
const PARTING: Record<string, { win: string; lose: string }> = {
  nougat: { win: "Hmph! Beginner's luck. Madame Fudge won't be so easy.", lose: "Yay, I win! Come back for a rematch!" },
  fudge: { win: "Well played. The Baron, however, has studied you.", lose: "As calculated. Do try again." },
  baron: { win: "Impossible. I'll be revising my notes on you.", lose: "Predictable, as my notes said." },
};
const PROGRESS_KEY = "sweetshowdown.duelprogress.v1";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pos = (i: number): Pos => [Math.floor(i / N), i % N];
const fullBoosters = (): Record<Booster, number> => ({ hammer: 1, shuffle: 1, stripe: 1, bomb: 1 });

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

export default function Duel({ mode }: { mode: "ai" | "pvp" }) {
  const pvp = mode === "pvp";
  const [phase, setPhase] = useState<Phase>("menu");
  const [variant, setVariant] = useState<Variant>("score");
  const [run, setRun] = useState<Run>({ lives: 3, level: 1, total: 0 });
  const [progress, setProgress] = useState<Progress>({ unlocked: 1, best: 0 });
  const [memory, setMemory] = useState<Memory>(emptyMemory);
  const [result, setResult] = useState<Result | null>(null);
  const [sheet, setSheet] = useState<null | "pause" | "brain">(null);
  const [, force] = useReducer((x: number) => x + 1, 0);

  const D = useRef<DuelState | null>(null);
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
  const remember = (m: Memory) => { if (pvp) return; memRef.current = m; saveMemory(m); setMemory(m); };
  const nameOf = (side: Side) => (pvp ? (side === "me" ? "Player 1" : "Player 2") : side === "me" ? "You" : D.current?.rival.name ?? "Rival");
  const isHumanTurn = (d: DuelState) => d.turn === "me" || (pvp && d.turn === "ai");
  const goalsLeft = (d: DuelState, side: Side): GoalLeft[] => d.goals.map((g) => ({ color: g.color, left: Math.max(0, g.need - (d.got[side][g.color] ?? 0)) }));
  const raceDone = (d: DuelState, side: Side) => d.variant === "race" && goalsLeft(d, side).every((g) => g.left === 0);
  const raceProgress = (d: DuelState, side: Side) => d.goals.reduce((s, g) => s + Math.min(g.need, d.got[side][g.color] ?? 0), 0);

  // ---------- Rival planning (RAG over the strategy playbook), at the start and at halftime ----------
  function plan(phaseName: "start" | "halftime") {
    const d = D.current;
    if (!d || pvp) return;
    const p = planRival(d.rival, summarize(memRef.current), { phase: phaseName, me: d.score.me, ai: d.score.ai, movesLeft: d.moves.ai });
    d.plan = p;
    d.lines = p.lines;
    if (phaseName === "start") d.speech = p.lines.start;
  }

  // ---------- Duel flow ----------
  function startDuel(level: number, lives: number, total: number) {
    const rival = pvp ? PVP : RIVALS[level - 1];
    setColors(6);
    const colors = [0, 1, 2, 3, 4, 5].sort(() => Math.random() - 0.5).slice(0, 2);
    const need = pvp ? 10 : level >= 3 ? 12 : 10;
    D.current = {
      rival,
      variant,
      goals: colors.map((color) => ({ color, need })),
      got: { me: {}, ai: {} },
      board: newBoard(),
      pop: new Set(),
      drop: new Set(Array.from({ length: N * N }, (_, i) => i)),
      swap: null,
      aiHint: [],
      hint: [],
      bad: [],
      sel: null,
      score: { me: 0, ai: 0 },
      moves: { me: rival.moves, ai: rival.moves },
      turn: "me",
      busy: false,
      handoff: pvp,
      armed: null,
      boosters: { me: fullBoosters(), ai: fullBoosters() },
      hintsLeft: { me: 3, ai: 3 },
      timeLeft: rival.turnSeconds,
      idle: 0,
      paused: false,
      combo: null,
      speech: variant === "race"
        ? `Race! First to collect ${need} ${COLOR_NAMES[colors[0]]}s and ${need} ${COLOR_NAMES[colors[1]]}s wins.`
        : pvp ? "Player 1 goes first. Make a match!" : DEFAULT_LINES.start,
      caption: "",
      plan: null,
      halftimeAsked: false,
      stats: { moves: 0, combos: 0, specialsMade: 0, missed: 0, missedSides: {}, timeouts: 0, aiBlocks: 0 },
      lines: DEFAULT_LINES,
    };
    runRef.current = { lives, level, total };
    setRun(runRef.current);
    setResult(null);
    setSheet(null);
    setPhase("duel");
    plan("start");
    if (variant === "race" && !pvp && D.current) D.current.speech = `${D.current.lines.start} First to ${need} ${COLOR_NAMES[colors[0]]}s and ${need} ${COLOR_NAMES[colors[1]]}s wins!`;
    force();
    setTimeout(() => { if (D.current) { D.current.drop = new Set(); force(); } }, 400);
  }

  async function animate(frames: Frame[], who: Side) {
    const d = D.current!;
    const slow = !pvp && who === "ai"; // the rival's chain reactions play slower so you can follow them
    for (const f of frames) {
      d.board = f.before;
      d.pop = new Set(f.cleared);
      d.drop = new Set();
      d.score[who] += f.points;
      if (d.variant === "race") {
        const got = countCleared([f]);
        for (const g of d.goals) d.got[who][g.color] = Math.min(g.need, (d.got[who][g.color] ?? 0) + (got[g.color] ?? 0));
      }
      if (f.chain >= 2) d.combo = { n: f.chain, key: Date.now() };
      force();
      await wait(slow ? 420 : 240);
      d.board = f.after;
      d.pop = new Set();
      d.drop = new Set(f.changed);
      force();
      await wait(slow ? 400 : 260);
    }
    d.drop = new Set();
    if (!legalMoves(d.board).length) {
      d.caption = "No moves left. Fresh sweets coming in!";
      d.board = newBoard();
      d.drop = new Set(Array.from({ length: N * N }, (_, i) => i));
      force();
      await wait(320);
      d.drop = new Set();
    }
    force();
  }

  async function slideSwap(m: Move, ms: number) {
    const d = D.current!;
    d.swap = { a: idx(m.a[0], m.a[1]), z: idx(m.z[0], m.z[1]), dr: m.z[0] - m.a[0], dc: m.z[1] - m.a[1] };
    force();
    await wait(ms);
    d.board = swapped(d.board, m);
    d.swap = null;
    force();
    await wait(50);
  }

  function finishDuel() {
    const d = D.current!;
    d.turn = "over";
    d.busy = true;
    force();
    let winner: Side | "draw";
    let why: string;
    if (d.variant === "race") {
      const pm = raceProgress(d, "me"), pa = raceProgress(d, "ai");
      if (raceDone(d, "me")) { winner = "me"; why = `${nameOf("me")} collected every candy first`; }
      else if (raceDone(d, "ai")) { winner = "ai"; why = `${nameOf("ai")} collected every candy first`; }
      else if (pm !== pa) { winner = pm > pa ? "me" : "ai"; why = `Out of moves. ${nameOf(winner)} collected more (${Math.max(pm, pa)} vs ${Math.min(pm, pa)})`; }
      else { winner = d.score.me > d.score.ai ? "me" : d.score.me < d.score.ai ? "ai" : "draw"; why = "Same candies collected, so points decided it"; }
    } else {
      winner = d.score.me > d.score.ai ? "me" : d.score.me < d.score.ai ? "ai" : "draw";
      why = "Most points when the moves ran out";
    }
    let stars = 0;
    if (!pvp) {
      const won = winner === "me";
      remember(recordOther(memRef.current, won ? "win" : "loss"));
      const r = runRef.current;
      const next: Run = { lives: won ? r.lives : r.lives - 1, level: r.level, total: r.total + d.score.me + (won ? 500 : 0) };
      runRef.current = next;
      setRun(next);
      const target = d.rival.moves * 70;
      stars = !won ? 0 : d.variant === "race" ? (d.moves.me >= 4 ? 3 : d.moves.me >= 1 ? 2 : 1) : d.score.me >= target ? 3 : d.score.me >= target * 0.66 ? 2 : 1;
      const p = loadProgress();
      const np: Progress = { unlocked: won ? Math.max(p.unlocked, Math.min(3, r.level + 1)) : p.unlocked, best: Math.max(p.best, next.total) };
      saveProgress(np);
      setProgress(np);
    }
    const parting = PARTING[d.rival.id];
    setResult({
      winner,
      me: d.score.me,
      ai: d.score.ai,
      stars,
      tips: pvp ? [] : coachTips(d.stats),
      line: pvp ? "" : winner === "me" ? parting?.win ?? "Well played." : parting?.lose ?? "Better luck next time.",
      why,
    });
    fetch("/api/log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pid: playerId(), game: "sweet-showdown", mode, variant: d.variant, rival: d.rival.id, winner, me: d.score.me, ai: d.score.ai, strategy: d.plan?.strategy.id, stats: d.stats }),
    }).catch(() => {});
    setTimeout(() => setPhase("result"), 900);
  }

  function endTurn(who: Side) {
    const d = D.current!;
    d.moves[who]--;
    d.armed = null;
    d.hint = [];
    d.idle = 0;
    d.caption = "";
    if (raceDone(d, who)) return finishDuel();
    if (d.moves.me <= 0 && d.moves.ai <= 0) return finishDuel();
    d.turn = who === "me" ? "ai" : "me";
    d.busy = false;
    d.timeLeft = d.rival.turnSeconds;
    if (pvp) {
      d.handoff = true;
      d.speech = `${nameOf(d.turn)}'s turn. Pass the phone!`;
    }
    force();
    if (!pvp && who === "ai" && !d.halftimeAsked && d.moves.ai <= Math.floor(d.rival.moves / 2)) {
      d.halftimeAsked = true;
      plan("halftime");
      force();
    }
    if (!pvp && d.turn === "ai") setTimeout(aiTurn, 450);
  }

  async function aiTurn() {
    const d = D.current;
    if (!d || d.turn !== "ai" || pvp) return;
    if (d.paused) { setTimeout(aiTurn, 400); return; }
    d.busy = true;
    d.caption = "";
    force();
    await wait(900);
    let m: Move;
    let blocked = false;
    if (d.variant === "race") {
      const c = chooseGoalMove(d.board, goalsLeft(d, "ai"), goalsLeft(d, "me"), { lookahead: d.rival.lookahead, cascades: d.rival.cascades, mistake: d.rival.mistake, noise: d.rival.noise });
      if (!c) { d.board = newBoard(); force(); return endTurn("ai"); }
      m = c.pick;
      blocked = c.blocked;
    } else {
      const strat = strategyById(d.plan?.strategy.id ?? "greedy_feast") ?? strategyById("greedy_feast")!;
      const choice = chooseMove(d.board, strat.w, {
        lookahead: d.rival.lookahead,
        noise: d.rival.noise,
        zone: summarize(memRef.current).favSide,
        cascades: d.rival.cascades,
        mistake: d.rival.mistake,
      });
      if (!choice) { d.board = newBoard(); force(); return endTurn("ai"); }
      m = choice.pick.move;
      blocked = choice.blocked;
    }
    d.aiHint = [idx(m.a[0], m.a[1]), idx(m.z[0], m.z[1])];
    d.caption = `${d.rival.name} swaps ${sweetName(d.board[m.a[0]][m.a[1]])} ↔ ${sweetName(d.board[m.z[0]][m.z[1]])}`;
    force();
    await wait(1200);
    d.aiHint = [];
    const res = resolve(d.board, { move: m });
    const gotBefore = { ...d.got.ai };
    await slideSwap(m, 420);
    await animate(res.frames, "ai");
    // Candy Race: say exactly which target candies the rival collected
    const raceGain = d.variant === "race"
      ? d.goals
          .map((g) => ({ n: (d.got.ai[g.color] ?? 0) - (gotBefore[g.color] ?? 0), name: COLOR_NAMES[g.color] }))
          .filter((x) => x.n > 0)
          .map((x) => `${x.n} ${x.name}${x.n === 1 ? "" : "s"}`)
          .join(", ")
      : "";
    if (blocked) { d.stats.aiBlocks++; d.speech = d.variant === "race" ? "I could have grabbed more, but I won't leave you those candies." : d.lines.aiBlock; }
    else if (res.maxChain >= 2) d.speech = d.lines.aiCombo;
    d.caption = d.variant === "race"
      ? raceGain ? `${d.rival.name} collected ${raceGain}` : `${d.rival.name} found no target candies this turn`
      : `${d.rival.name} scored ${res.total} points`;
    force();
    await wait(800);
    endTurn("ai");
  }

  async function playerMove(a: Pos, z: Pos) {
    const d = D.current;
    if (!d || d.busy || d.paused || d.handoff || !isHumanTurn(d)) return;
    const side = d.turn as Side;
    const m = legalMoves(d.board).find((mv) => sameMove(mv, a, z));
    d.sel = null;
    if (!m) {
      d.bad = [idx(a[0], a[1]), idx(z[0], z[1])];
      force();
      setTimeout(() => { if (D.current === d) { d.bad = []; force(); } }, 340);
      return;
    }
    d.busy = true;
    d.hint = [];
    const rating = !pvp ? rateMove(d.board, m) : null;
    const res = resolve(d.board, { move: m });
    await slideSwap(m, 200);
    await animate(res.frames, side);
    if (!pvp && rating) {
      const missed = rating.best > 0 && res.total < rating.best * 0.6;
      const bestSide = rating.bestMove ? colRegion(rating.bestMove.a[1]) : null;
      d.stats.moves++;
      if (res.maxChain >= 2) d.stats.combos++;
      d.stats.specialsMade += res.specials;
      if (missed) {
        d.stats.missed++;
        if (bestSide) d.stats.missedSides[bestSide] = (d.stats.missedSides[bestSide] ?? 0) + 1;
      }
      remember(recordMove(memRef.current, { side: colRegion(m.a[1]), row: rowRegion(m.a[0]), points: res.total, best: rating.best, bestSide, chain: res.maxChain, specialsMade: res.specials, usedSpecial: res.usedSpecial }));
      d.speech = res.maxChain >= 2 || res.specials ? d.lines.playerCombo : res.total < 40 ? d.lines.playerSmall : d.speech;
    } else if (pvp) {
      d.speech = res.maxChain >= 2 ? `${nameOf(side)} pulled off a ${res.maxChain}x combo!` : d.variant === "race" ? `${nameOf(side)} has ${raceProgress(d, side)} of ${d.goals.reduce((t, g) => t + g.need, 0)} candies.` : `${nameOf(side)} scored ${res.total}.`;
    }
    endTurn(side);
  }

  function showHint(auto: boolean) {
    const d = D.current;
    if (!d || d.busy || d.handoff || !isHumanTurn(d) || d.hint.length) return;
    const side = d.turn as Side;
    if (!auto && d.hintsLeft[side] <= 0) return;
    let m: Move | null;
    let extra = "";
    if (d.variant === "race") {
      m = pickMove(d.board, goalsLeft(d, side), 0, true);
    } else {
      const best = chooseMove(d.board, strategyById("greedy_feast")!.w, { lookahead: false, noise: 0, zone: null });
      m = best?.pick.move ?? null;
      if (best) extra = ` (+${best.pick.own})`;
    }
    if (!m) return;
    d.hint = [idx(m.a[0], m.a[1]), idx(m.z[0], m.z[1])];
    d.caption = `Hint: swap ${sweetName(d.board[m.a[0]][m.a[1]])} ↔ ${sweetName(d.board[m.z[0]][m.z[1]])}${extra}`;
    if (!auto) d.hintsLeft[side]--;
    force();
  }

  async function applyBooster(i: number) {
    const d = D.current!;
    const side = d.turn as Side;
    const booster = d.armed!;
    const [r, c] = pos(i);
    const cell = d.board[r][c];
    if (!cell) return;
    d.armed = null;
    d.boosters[side][booster]--;
    d.hint = [];
    remember(recordOther(memRef.current, "power"));
    if (booster === "hammer") {
      d.busy = true;
      const res = resolve(d.board, { clear: [i] });
      await animate(res.frames, side);
      if (!pvp) d.speech = "A hammer? That's cheating. I like it.";
      endTurn(side);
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
    if (!d || d.busy || d.handoff || !isHumanTurn(d)) return;
    const side = d.turn as Side;
    if (d.boosters[side][id] <= 0) return;
    if (id === "shuffle") {
      d.boosters[side].shuffle--;
      d.hint = [];
      d.board = newBoard();
      d.drop = new Set(Array.from({ length: N * N }, (_, i) => i));
      if (!pvp) d.speech = "Shuffling won't save you.";
      force();
      setTimeout(() => { d.drop = new Set(); force(); }, 320);
      return;
    }
    d.armed = d.armed === id ? null : id;
    force();
  }

  // ---------- Input: swipe or tap-tap ----------
  function onTileDown(e: React.PointerEvent, i: number) {
    const d = D.current;
    if (!d || d.busy || d.paused || d.handoff || sheet || !isHumanTurn(d)) return;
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

  // ---------- Turn timer + free auto-hint ----------
  useEffect(() => {
    if (phase !== "duel") return;
    const id = setInterval(() => {
      const d = D.current;
      if (!d || d.busy || d.paused || d.handoff || sheet || !isHumanTurn(d)) return;
      d.timeLeft--;
      d.idle++;
      if (!pvp && d.rival.autoHintAfter && d.idle === d.rival.autoHintAfter) showHint(true);
      if (d.timeLeft <= 0) {
        const side = d.turn as Side;
        if (!pvp) { d.stats.timeouts++; remember(recordOther(memRef.current, "timeout")); d.speech = d.lines.timeout; }
        else d.speech = `${nameOf(side)} ran out of time!`;
        d.sel = null;
        endTurn(side);
      } else force();
    }, 1000);
    return () => clearInterval(id);
  });

  const d = D.current;
  const rival = d?.rival ?? (pvp ? PVP : RIVALS[run.level - 1]);
  const turnSide: Side = d && d.turn !== "over" ? d.turn : "me";
  const target = rival.moves * 70;
  const starPct = d ? Math.min(1, d.score.me / target) : 0;
  const pair = d ? (d.aiHint.length === 2 ? d.aiHint : d.hint.length === 2 ? d.hint : null) : null;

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
      {phase === "menu" && !pvp && (
        <div className="menu">
          <div className="menu-inner">
            <h1 className="logo">Duel<span>vs AI</span></h1>
            <div className="glass menu-stats">
              <span className="lives">❤️❤️❤️</span>
              <span>Best score <b>{progress.best.toLocaleString()}</b></span>
            </div>
            <div className="glass panel">
              <h2>How a duel works</h2>
              <ul className="rules">
                <li>You and an AI rival <b>take turns on the same board</b>. Every move changes what the other side can do.</li>
                <li><b>Swipe</b> two neighbouring sweets to match 3 or more. Match 4 for a striped sweet, 5 for a rainbow bomb.</li>
                <li><b>Score Duel:</b> score more than the rival. <b>Candy Race:</b> collect the target candies before the rival does.</li>
                <li><b>3 rivals</b>, each smarter than the last. <b>3 lives</b>.</li>
                <li>Each turn has a timer. Stuck? Tap 💡 for the best move.</li>
              </ul>
            </div>
            <div className="glass variant-pick" role="radiogroup" aria-label="Duel type">
              <button role="radio" aria-checked={variant === "score"} className={variant === "score" ? "on" : ""} onClick={() => setVariant("score")}>
                <b>⭐ Score Duel</b>
                <small>Match anything. Most points wins.</small>
              </button>
              <button role="radio" aria-checked={variant === "race"} className={variant === "race" ? "on" : ""} onClick={() => setVariant("race")}>
                <b>🍬 Candy Race</b>
                <small>Collect the target candies first.</small>
              </button>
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
            <button className="cta" onClick={() => startDuel(progress.unlocked, 3, 0)}>Duel {RIVALS[progress.unlocked - 1].name}</button>
            <a className="link" href="/play">← All modes</a>
          </div>
        </div>
      )}
      {phase === "menu" && pvp && (
        <div className="menu">
          <div className="menu-inner">
            <h1 className="logo">Pass<span>&amp; Play</span></h1>
            <div className="glass panel">
              <h2>Two players, one phone</h2>
              <ul className="rules">
                <li>Player 1 and Player 2 <b>take turns on the same board</b>. Pass the phone after each move.</li>
                <li><b>Swipe</b> to match 3 or more. Match 4 for a striped sweet, 5 for a rainbow bomb.</li>
                <li>Each player gets <b>12 moves</b> and <b>{PVP.turnSeconds} seconds</b> a turn. Score Duel: highest score wins. Candy Race: first to collect the target candies wins.</li>
                <li>Each player has their own boosters and 3 hints.</li>
              </ul>
            </div>
            <div className="glass variant-pick" role="radiogroup" aria-label="Duel type">
              <button role="radio" aria-checked={variant === "score"} className={variant === "score" ? "on" : ""} onClick={() => setVariant("score")}>
                <b>⭐ Score Duel</b>
                <small>Match anything. Most points wins.</small>
              </button>
              <button role="radio" aria-checked={variant === "race"} className={variant === "race" ? "on" : ""} onClick={() => setVariant("race")}>
                <b>🍬 Candy Race</b>
                <small>Collect the target candies first.</small>
              </button>
            </div>
            <button className="cta" onClick={() => startDuel(1, 3, 0)}>Start match</button>
            <a className="link" href="/play">← All modes</a>
          </div>
        </div>
      )}

      {/* ---------- DUEL ---------- */}
      {phase !== "menu" && d && (
        <div className="duel">
          <div className="topbar">
            <button className="round-btn" aria-label="Pause" onClick={() => { d.paused = true; setSheet("pause"); force(); }}>
              <span className="pause-icon" />
            </button>
            <div className="glass bar">
              <div className={`moves-pill${isHumanTurn(d) ? " active" : ""}`}>
                <small>Moves</small>
                <b>{d.moves[pvp ? turnSide : "me"]}</b>
              </div>
              <div className="versus">
                <div className={`vs-side${d.turn === "me" ? " turn" : ""}`}>
                  <span className="vs-avatar you">🙂</span>
                  {d.variant === "race" ? (
                    <span className="race-goals">
                      {goalsLeft(d, "me").map((g) => (
                        <span key={g.color} className={g.left === 0 ? "done" : ""}><i><Sweet cell={{ t: g.color, sp: 0 }} /></i>{g.left === 0 ? "✓" : g.left}</span>
                      ))}
                    </span>
                  ) : (
                    <span className="vs-score">{d.score.me.toLocaleString()}</span>
                  )}
                  <small>{pvp ? `P1 · ${d.moves.me} left` : "You"}</small>
                </div>
                <span className="vs-x">VS</span>
                <div className={`vs-side${d.turn === "ai" ? " turn" : ""}`}>
                  <span className="vs-avatar" style={{ background: rival.color }}>{rival.emoji}</span>
                  {d.variant === "race" ? (
                    <span className="race-goals">
                      {goalsLeft(d, "ai").map((g) => (
                        <span key={g.color} className={g.left === 0 ? "done" : ""}><i><Sweet cell={{ t: g.color, sp: 0 }} /></i>{g.left === 0 ? "✓" : g.left}</span>
                      ))}
                    </span>
                  ) : (
                    <span className="vs-score">{d.score.ai.toLocaleString()}</span>
                  )}
                  <small>{pvp ? `P2 · ${d.moves.ai} left` : `${d.moves.ai} left`}</small>
                </div>
              </div>
              {!pvp && (
                <div className="score-box">
                  <small>Run score</small>
                  <b>{(run.total + d.score.me).toLocaleString()}</b>
                  <div className="star-meter">
                    <i style={{ width: `${starPct * 100}%` }} />
                    {[0.33, 0.66, 1].map((s) => <span key={s} className={starPct >= s ? "on" : ""} style={{ left: `${s * 100}%` }}>★</span>)}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="talk">
            <span className="talk-avatar" style={{ background: pvp ? (turnSide === "me" ? "#ff5fa8" : rival.color) : rival.color }}>{pvp ? (turnSide === "me" ? "🙂" : rival.emoji) : rival.emoji}</span>
            <div className="glass bubble">
              <div className="bubble-head">
                <b>{pvp ? "Pass & Play" : rival.name}</b>
                {d.variant === "race" ? <span className="tag">Candy Race</span> : !pvp && d.plan && <span className="tag">{d.plan.strategy.name}</span>}
              </div>
              <span>{d.speech}</span>
            </div>
          </div>
          <div className="turn-row">
            <span className={`turn-label${!pvp && d.turn === "ai" ? " ai" : ""}`}>
              {d.turn === "over"
                ? "Final whistle!"
                : isHumanTurn(d)
                  ? d.armed
                    ? `Tap a sweet to use the ${d.armed}`
                    : d.hint.length
                      ? d.caption
                      : pvp
                        ? `${nameOf(turnSide)}'s turn`
                        : "Your turn"
                  : d.caption || `${rival.name} is thinking…`}
            </span>
            {isHumanTurn(d) && !d.handoff && (
              <div className="timer"><i style={{ width: `${(d.timeLeft / rival.turnSeconds) * 100}%` }} className={d.timeLeft <= 5 ? "low" : ""} /></div>
            )}
          </div>

          <div className="board-area">
            <div className={`glass board-glass${!pvp && d.turn === "ai" ? " ai-turn" : ""}`}>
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
                      d.aiHint.includes(i) ? "hint" : "",
                      d.hint.includes(i) ? "phint" : "",
                      d.bad.includes(i) ? "bad" : "",
                      d.armed ? "armed" : "",
                      d.swap && (d.swap.a === i || d.swap.z === i) ? "swapping" : "",
                    ].join(" ");
                    let style: React.CSSProperties | undefined;
                    if (d.swap && (d.swap.a === i || d.swap.z === i)) {
                      const k = d.swap.a === i ? 1 : -1;
                      style = { transform: `translate(calc(${d.swap.dc * k} * (100% + 2px)), calc(${d.swap.dr * k} * (100% + 2px)))` };
                    }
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
                        {aim !== null && <span className={`aim${d.aiHint.length ? "" : " mint"}`} style={{ transform: `rotate(${aim}deg)` }}><i>➜</i></span>}
                      </button>
                    );
                  })
                )}
              </div>
              {d.combo && <div key={d.combo.key} className="combo">Combo x{d.combo.n}!</div>}
              {pvp && d.handoff && d.turn !== "over" && (
                <div className="handoff">
                  <span className="handoff-avatar" style={{ background: turnSide === "me" ? "#ff5fa8" : rival.color }}>{turnSide === "me" ? "🙂" : rival.emoji}</span>
                  <b>{nameOf(turnSide)}&apos;s turn</b>
                  <button className="cta" onClick={() => { d.handoff = false; d.timeLeft = rival.turnSeconds; force(); }}>I&apos;m ready</button>
                </div>
              )}
            </div>
          </div>

          <div className="tray-row">
            <div className="glass tray">
              {BOOSTERS.map((b) => (
                <button
                  key={b.id}
                  className={`booster${d.armed === b.id ? " armed" : ""}`}
                  aria-label={b.label}
                  title={b.label}
                  disabled={!isHumanTurn(d) || d.busy || d.handoff || d.boosters[turnSide][b.id] <= 0}
                  onClick={() => pressBooster(b.id)}
                >
                  <span className="booster-icon">
                    {b.id === "hammer" ? "🔨" : b.id === "shuffle" ? "🔀" : b.id === "stripe" ? <Sweet cell={{ t: 4, sp: 1 }} /> : <Sweet cell={{ t: BOMB, sp: 0 }} />}
                  </span>
                  <span className="badge">{d.boosters[turnSide][b.id]}</span>
                </button>
              ))}
              <button
                className="booster hint-btn"
                aria-label="Hint: show the best move"
                title="Hint: show the best move"
                disabled={!isHumanTurn(d) || d.busy || d.handoff || d.hintsLeft[turnSide] <= 0 || d.hint.length > 0}
                onClick={() => showHint(false)}
              >
                <span className="booster-icon">💡</span>
                <span className="badge">{d.hintsLeft[turnSide]}</span>
              </button>
            </div>
            {!pvp && <button className="round-btn" aria-label="Rival's brain" onClick={() => setSheet("brain")}>⚙️</button>}
          </div>
        </div>
      )}

      {/* ---------- PAUSE ---------- */}
      {sheet === "pause" && d && (
        <div className="sheet-backdrop">
          <div className="glass sheet">
            <h2>Paused</h2>
            <button className="cta" onClick={() => { d.paused = false; setSheet(null); force(); }}>Resume</button>
            <button className="cta alt" onClick={() => startDuel(run.level, run.lives, run.total)}>Restart</button>
            <button className="link" onClick={() => { D.current = null; setSheet(null); setPhase("menu"); }}>Quit to menu</button>
          </div>
        </div>
      )}

      {/* ---------- RIVAL'S BRAIN ---------- */}
      {sheet === "brain" && d && !pvp && (
        <div className="sheet-backdrop" onClick={() => setSheet(null)}>
          <div className="glass sheet brain" onClick={(e) => e.stopPropagation()}>
            <h2>{rival.emoji} {rival.name}&apos;s brain</h2>
            <div className="brain-row"><span>Strategy</span><b>{d.variant === "race" ? (rival.lookahead ? "Race for the target candies, and don't leave you an easy one" : "Race for the target candies") : d.plan?.strategy.name ?? "Take the biggest match"}</b></div>
            {d.plan?.reason && <p className="muted">{d.plan.reason}</p>}
            <div className="brain-row">
              <span>Move engine</span>
              <b>{rival.cascades ? (rival.lookahead ? "sees chain reactions + blocks your combos" : "sees chain reactions") : "sees only the first match"} · {Math.round(rival.mistake * 100)}% mistakes</b>
            </div>
            {d.plan && (
              <>
                <h3>Strategies retrieved for you</h3>
                {d.plan.retrieval.results.map((s) => (
                  <div key={s.id} className="brain-bar">
                    <span>{s.name}</span>
                    <i style={{ width: `${Math.max(6, (s.score / (d.plan!.retrieval.results[0].score || 1)) * 100)}%` }} />
                    <small>{s.score}</small>
                  </div>
                ))}
              </>
            )}
            <h3>What it remembers about you</h3>
            <p className="muted">{profile.text}</p>
            <button className="cta" onClick={() => setSheet(null)}>Close</button>
          </div>
        </div>
      )}

      {/* ---------- RESULT ---------- */}
      {phase === "result" && result && d && (
        <div className="sheet-backdrop solid">
          <div className="glass sheet result">
            <h2 className={result.winner === "ai" && !pvp ? "lose" : "win"}>
              {result.winner === "draw" ? "It's a draw!" : pvp ? `${nameOf(result.winner)} wins!` : result.winner === "me" ? "You win!" : `${rival.name} wins!`}
            </h2>
            {!pvp && <div className="big-stars">{[1, 2, 3].map((s) => <span key={s} className={result.stars >= s ? "on" : ""}>★</span>)}</div>}
            <p className="muted center">{result.why}.</p>
            <div className="final">
              <div><small>{pvp ? "Player 1" : "You"}</small><b>{d.variant === "race" ? `${raceProgress(d, "me")}/${d.goals.reduce((t, g) => t + g.need, 0)}` : result.me.toLocaleString()}</b></div>
              <div><small>{pvp ? "Player 2" : rival.name}</small><b>{d.variant === "race" ? `${raceProgress(d, "ai")}/${d.goals.reduce((t, g) => t + g.need, 0)}` : result.ai.toLocaleString()}</b></div>
            </div>
            {!pvp && (
              <>
                <div className="talk compact">
                  <span className="talk-avatar" style={{ background: rival.color }}>{rival.emoji}</span>
                  <div className="glass bubble"><span>{result.line}</span></div>
                </div>
                <div className="coach">
                  <h3>Coach tips</h3>
                  <ul>{result.tips.map((t, i) => <li key={i}>{t}</li>)}</ul>
                </div>
                <div className="run-line">
                  <span>{"❤️".repeat(Math.max(0, run.lives))}{"🤍".repeat(Math.max(0, 3 - run.lives))}</span>
                  <span>Run score <b>{run.total.toLocaleString()}</b> · Best <b>{progress.best.toLocaleString()}</b></span>
                </div>
              </>
            )}
            {pvp && <button className="cta" onClick={() => startDuel(1, 3, 0)}>Rematch</button>}
            {!pvp && result.winner === "me" && run.level < 3 && <button className="cta" onClick={() => startDuel(run.level + 1, run.lives, run.total)}>Next: {RIVALS[run.level].name} →</button>}
            {!pvp && result.winner === "me" && run.level === 3 && (
              <>
                <p className="champion">🏆 You beat all three rivals!</p>
                <button className="cta" onClick={() => startDuel(1, 3, 0)}>Play again</button>
              </>
            )}
            {!pvp && result.winner !== "me" && run.lives > 0 && <button className="cta" onClick={() => startDuel(run.level, run.lives, run.total)}>Retry ({run.lives} {run.lives === 1 ? "life" : "lives"} left)</button>}
            {!pvp && result.winner !== "me" && run.lives <= 0 && (
              <>
                <p className="champion">Out of lives. Game over.</p>
                <button className="cta" onClick={() => startDuel(1, 3, 0)}>Start over</button>
              </>
            )}
            <button className="link" onClick={() => { D.current = null; setPhase("menu"); }}>Menu</button>
            <a className="link" href="/play">All modes</a>
          </div>
        </div>
      )}
    </div>
  );
}
