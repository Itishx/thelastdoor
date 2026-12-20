// The Puzzle Master: designs each level against the player.
// 1) Read the player model (skill + habits).
// 2) Retrieve the 3 level recipes that best match those habits.
// 3) Build variants of each, and play-test every variant with a bot that plays like this player.
// 4) Pick the variant whose predicted win chance is closest to the target.
import { BOMB, legalMoves, newBoard, resolve, setColors, type Board, type Move } from "./board";
import { summarize, type Memory } from "./memory";
import { COLOR_NAMES, RECIPES, recipeById, retrieveRecipes } from "./recipes";

export type Goal = { color: number; need: number };

export type LevelSpec = {
  level: number;
  recipe: string;
  recipeName: string;
  colors: number;
  moves: number;
  goals: Goal[];
  targetScore: number; // average bot score: 2 stars at this, 3 stars at 1.4x
  expectedWin: number;
  why: string;
};

export type Candidate = { recipe: string; recipeName: string; moves: number; goals: Goal[]; colors: number; winRate: number; avgScore: number };

export type DesignReport = {
  targetWin: number;
  botMistake: number;
  query: string;
  retrieved: { id: string; name: string; score: number }[];
  candidates: Candidate[];
  chosen: number;
  games: number;
};

const SIMS = 8;

/** A player's skill rating mapped to how often the stand-in bot makes a sloppy move. */
export const skillToMistake = (skill: number) => +(0.55 - skill * 0.005).toFixed(2);

/** How likely we want this player to win: easier early on, eases off after losses, tougher on a streak. */
export function targetWin(level: number, streak: number) {
  let t = level === 1 ? 0.85 : level === 2 ? 0.75 : level === 3 ? 0.65 : 0.6;
  if (streak <= -2) t += 0.15;
  if (streak >= 3) t -= 0.1;
  return Math.max(0.4, Math.min(0.9, +t.toFixed(2)));
}

/** Goal-aware move choice. Used by the play-test bot (with mistakes) and by player hints (without). */
export function pickMove(b: Board, goals: { color: number; left: number }[], mistake: number, deep = false): Move | null {
  const moves = legalMoves(b);
  if (!moves.length) return null;
  if (Math.random() < mistake) return moves[Math.floor(Math.random() * moves.length)];
  let best: Move | null = null;
  let bestV = -1;
  for (const m of moves) {
    const sim = resolve(b, { move: m, refill: false, maxSteps: deep ? 40 : 1 });
    let v = sim.total;
    for (const f of sim.frames)
      for (const i of f.cleared) {
        const c = f.before[Math.floor(i / 8)][i % 8];
        if (c && c.t !== BOMB && goals.some((g) => g.color === c.t && g.left > 0)) v += 25;
      }
    v += sim.specials * 30 + Math.random() * 5;
    if (v > bestV) { bestV = v; best = m; }
  }
  return best;
}

/** Count goal-colour sweets cleared across a move's frames. */
export function countCleared(frames: ReturnType<typeof resolve>["frames"]): Record<number, number> {
  const out: Record<number, number> = {};
  for (const f of frames)
    for (const i of f.cleared) {
      const c = f.before[Math.floor(i / 8)][i % 8];
      if (c && c.t !== BOMB) out[c.t] = (out[c.t] ?? 0) + 1;
    }
  return out;
}

function playTest(c: { colors: number; moves: number; goals: Goal[] }, mistake: number) {
  setColors(c.colors);
  let b = newBoard();
  const goals = c.goals.map((g) => ({ color: g.color, left: g.need }));
  let moves = c.moves, score = 0;
  while (moves > 0 && goals.some((g) => g.left > 0)) {
    const m = pickMove(b, goals, mistake);
    if (!m) { b = newBoard(); continue; }
    const res = resolve(b, { move: m });
    const got = countCleared(res.frames);
    goals.forEach((g) => (g.left -= got[g.color] ?? 0));
    score += res.total;
    b = res.board;
    moves--;
    if (!legalMoves(b).length) b = newBoard();
  }
  const won = goals.every((g) => g.left <= 0);
  return { won, score: score + (won ? moves * 50 : 0) };
}

function pickGoalColors(n: number, colors: number, weak: number | null, preferWeak: boolean) {
  const pool = Array.from({ length: colors }, (_, i) => i).sort(() => Math.random() - 0.5);
  if (preferWeak && weak !== null && weak < colors) {
    pool.splice(pool.indexOf(weak), 1);
    pool.unshift(weak);
  }
  return pool.slice(0, n);
}

const tick = () => new Promise((r) => setTimeout(r, 0));

export async function designLevel(level: number, mem: Memory, onProgress?: (done: number, total: number) => void): Promise<{ spec: LevelSpec; report: DesignReport }> {
  const profile = summarize(mem);
  const target = targetWin(level, mem.streak);
  const mistake = skillToMistake(mem.skill);
  const query = profile.text;
  const retrieved = level === 1 && !profile.known ? [{ id: "classic_mix", name: "Classic mix", score: 1 }, ...retrieveRecipes(query, 3).filter((r) => r.id !== "classic_mix").slice(0, 2)] : retrieveRecipes(query, 3);

  // later levels scale goals up a little
  const scale = 1 + Math.min(0.5, (level - 1) * 0.07);
  const candidates: Candidate[] = [];
  for (const r of retrieved) {
    const rec = recipeById(r.id)!;
    const colorsInGoal = pickGoalColors(rec.shape.goals, rec.shape.colors, profile.weakColor, !!rec.shape.weak);
    for (const dm of [-3, 0, 3]) {
      const goals = colorsInGoal.map((color, i) => ({
        color,
        need: Math.round(rec.shape.size * scale * (rec.shape.weak && i === 0 ? 1.3 : 1)),
      }));
      candidates.push({ recipe: rec.id, recipeName: rec.name, colors: rec.shape.colors, moves: Math.max(10, rec.shape.moves + dm), goals, winRate: 0, avgScore: 0 });
    }
  }

  const total = candidates.length * SIMS;
  let done = 0;
  for (const c of candidates) {
    let wins = 0, score = 0;
    for (let i = 0; i < SIMS; i++) {
      const g = playTest(c, mistake);
      if (g.won) wins++;
      score += g.score;
      done++;
    }
    c.winRate = +(wins / SIMS).toFixed(2);
    c.avgScore = Math.round(score / SIMS);
    onProgress?.(done, total);
    await tick();
  }

  // closest to the target win chance; ties go to the better-matching recipe (earlier in the list)
  let chosen = 0;
  candidates.forEach((c, i) => {
    if (Math.abs(c.winRate - target) < Math.abs(candidates[chosen].winRate - target) - 1e-9) chosen = i;
  });
  const c = candidates[chosen];
  const rec = recipeById(c.recipe)!;
  const spec: LevelSpec = {
    level,
    recipe: c.recipe,
    recipeName: c.recipeName,
    colors: c.colors,
    moves: c.moves,
    goals: c.goals,
    targetScore: Math.max(300, c.avgScore),
    expectedWin: c.winRate,
    why: rec.why(profile),
  };
  return { spec, report: { targetWin: target, botMistake: mistake, query, retrieved, candidates, chosen, games: total } };
}

export const goalLabel = (g: Goal) => `${g.need} ${COLOR_NAMES[g.color]}${g.need === 1 ? "" : "s"}`;
export const ALL_RECIPES = RECIPES;
