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
