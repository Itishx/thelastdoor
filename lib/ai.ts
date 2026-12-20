// The rival's move engine: scores every legal move with the current strategy's weights.
import { BOMB, N, bestReply, colRegion, legalMoves, quickPoints, resolve, type Board, type Move } from "./board";
import type { Weights } from "./playbook";

export type MoveEval = { move: Move; own: number; reply: number; specials: number; value: number };

export function chooseMove(
  b: Board,
  w: Weights,
  opts: {
    lookahead: boolean; // check the best move this leaves the player
    noise: number; // random wobble in its judgement
    zone: string | null;
    cascades?: boolean; // can it foresee chain reactions? (weak rivals only see the first match)
    mistake?: number; // chance of just playing a random legal move
  }
): { pick: MoveEval; greedy: MoveEval; blocked: boolean } | null {
  const evals: MoveEval[] = [];
  const seesCascades = opts.cascades ?? true;
  for (const move of legalMoves(b)) {
    const sim = resolve(b, { move, refill: false });
    const own = seesCascades ? sim.total : quickPoints(b, move);
    const specials = seesCascades ? sim.specials : sim.frames[0]?.created.length ?? 0;
    const reply = opts.lookahead ? bestReply(sim.board) : 0;
    const row = Math.max(move.a[0], move.z[0]) / (N - 1);
    const inZone = opts.zone && (colRegion(move.a[1]) === opts.zone || colRegion(move.z[1]) === opts.zone) ? 1 : 0;
    const usesBomb = b[move.a[0]][move.a[1]]?.t === BOMB || b[move.z[0]][move.z[1]]?.t === BOMB ? 1 : 0;
    const value =
      w.own * own -
      w.reply * reply +
      w.special * specials * 40 +
      w.bottom * row * 30 +
      w.zone * inZone * 30 +
      w.bomb * usesBomb * 60 +
      opts.noise * Math.random() * 80;
    evals.push({ move, own, reply, specials, value });
  }
  if (!evals.length) return null;
  const pick =
    Math.random() < (opts.mistake ?? 0)
      ? evals[Math.floor(Math.random() * evals.length)]
      : evals.reduce((a, b) => (b.value > a.value ? b : a));
  const greedy = evals.reduce((a, b) => (b.own > a.own ? b : a));
  return { pick, greedy, blocked: opts.lookahead && pick.own < greedy.own && pick.reply < greedy.reply };
}

/** For the player's move: how good was it compared with the best move on the board? */
export function rateMove(b: Board, chosen: Move) {
  let best = 0;
  let bestMove: Move | null = null;
  let chosenPts = 0;
  for (const move of legalMoves(b)) {
    const pts = resolve(b, { move, refill: false }).total;
    if (pts > best) { best = pts; bestMove = move; }
    const same =
      (move.a[0] === chosen.a[0] && move.a[1] === chosen.a[1] && move.z[0] === chosen.z[0] && move.z[1] === chosen.z[1]) ||
      (move.a[0] === chosen.z[0] && move.a[1] === chosen.z[1] && move.z[0] === chosen.a[0] && move.z[1] === chosen.a[1]);
    if (same) chosenPts = pts;
  }
  return { best, bestMove, chosen: chosenPts };
}

// ---------- Candy Race: both sides chase the same goal sweets ----------
export type GoalLeft = { color: number; left: number };

function goalSweetsCleared(frames: ReturnType<typeof resolve>["frames"], goals: GoalLeft[]) {
  const left = new Map(goals.filter((g) => g.left > 0).map((g) => [g.color, g.left]));
  let n = 0;
  for (const f of frames)
    for (const i of f.cleared) {
      const c = f.before[Math.floor(i / N)][i % N];
      const need = c ? left.get(c.t) ?? 0 : 0;
      if (c && c.t !== BOMB && need > 0) { n++; left.set(c.t, need - 1); }
    }
  return n;
}

/** The rival's move in a Candy Race: grab goal sweets, and (if it can look ahead) avoid handing the player an easy one. */
export function chooseGoalMove(
  b: Board,
  mine: GoalLeft[],
  theirs: GoalLeft[],
  opts: { lookahead: boolean; cascades: boolean; mistake: number; noise: number }
): { pick: Move; gain: number; blocked: boolean } | null {
  const moves = legalMoves(b);
  if (!moves.length) return null;
  type E = { m: Move; gain: number; reply: number; v: number };
  const evals: E[] = moves.map((m) => {
    const sim = resolve(b, { move: m, refill: false, maxSteps: opts.cascades ? 40 : 1 });
    const gain = goalSweetsCleared(sim.frames, mine);
    let reply = 0;
    if (opts.lookahead)
      for (const r of legalMoves(sim.board)) reply = Math.max(reply, goalSweetsCleared(resolve(sim.board, { move: r, refill: false, maxSteps: 1 }).frames, theirs));
    // target candies dominate; points and wobble only break ties between similar moves
    const v = gain * 40 + sim.total * 0.1 - reply * 20 + opts.noise * Math.random() * 15;
    return { m, gain, reply, v };
  });
  // A "mistake" is a weaker target move, never an off-target one (unless no target move exists)
  const onTarget = evals.filter((e) => e.gain > 0);
  if (Math.random() < opts.mistake) {
    const pool = onTarget.length ? onTarget : evals;
    const e = pool[Math.floor(Math.random() * pool.length)];
    return { pick: e.m, gain: e.gain, blocked: false };
  }
  const best = evals.reduce((a, e) => (e.v > a.v ? e : a));
  const greedy = evals.reduce((a, e) => (e.gain > a.gain ? e : a));
  return { pick: best.m, gain: best.gain, blocked: opts.lookahead && best.gain < greedy.gain && best.reply < greedy.reply };
}
