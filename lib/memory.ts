// The Puzzle Master's model of the player, kept across sessions (localStorage).
import { COLOR_NAMES } from "./recipes";

export type Memory = {
  version: 3;
  skill: number; // 0-100 rating, moved up and down by results vs. expectation
  levels: number;
  wins: number;
  losses: number;
  streak: number; // +n = n wins in a row, -n = n losses in a row
  moves: number;
  wasted: number; // moves that scored little and did nothing for the goals
  combos: number; // moves that set off a chain of 2+
  specials: number; // special sweets made
  hints: number;
  leftover: number; // total moves left over on wins
  lopsided: number; // losses where one goal was done but another was far behind
  color: Record<number, { collected: number; moves: number }>; // goal-colour collection speed
  recipe: Record<string, { w: number; l: number }>;
};

export const emptyMemory = (): Memory => ({
  version: 3,
  skill: 35,
  levels: 0,
  wins: 0,
  losses: 0,
  streak: 0,
  moves: 0,
  wasted: 0,
  combos: 0,
  specials: 0,
  hints: 0,
  leftover: 0,
  lopsided: 0,
  color: {},
  recipe: {},
});

const clone = (m: Memory): Memory => JSON.parse(JSON.stringify(m));

export function recordMove(m: Memory, r: { points: number; chain: number; specials: number; goalProgress: number }): Memory {
  const n = clone(m);
  n.moves++;
  if (r.chain >= 2) n.combos++;
  n.specials += r.specials;
  if (r.points < 40 && r.goalProgress === 0) n.wasted++;
  return n;
}

export function recordHint(m: Memory): Memory {
  const n = clone(m);
  n.hints++;
  return n;
}

export type LevelOutcome = {
  won: boolean;
  recipe: string;
  movesUsed: number;
  movesLeft: number;
  goals: { color: number; need: number; got: number }[];
  expectedWin: number; // the Puzzle Master's predicted win chance for this player
};

/** Update the player model after a level. Skill moves by (result - prediction), like a chess rating. */
export function recordLevel(m: Memory, o: LevelOutcome): Memory {
  const n = clone(m);
  n.levels++;
  if (o.won) { n.wins++; n.streak = n.streak > 0 ? n.streak + 1 : 1; n.leftover += o.movesLeft; }
  else { n.losses++; n.streak = n.streak < 0 ? n.streak - 1 : -1; }
  const r = (n.recipe[o.recipe] ??= { w: 0, l: 0 });
  if (o.won) r.w++; else r.l++;
  for (const g of o.goals) {
    const c = (n.color[g.color] ??= { collected: 0, moves: 0 });
    c.collected += Math.min(g.got, g.need);
    c.moves += o.movesUsed;
  }
  if (!o.won && o.goals.length > 1 && o.goals.some((g) => g.got >= g.need) && o.goals.some((g) => g.got < g.need * 0.5)) n.lopsided++;
  n.skill = Math.max(0, Math.min(100, Math.round(n.skill + 24 * ((o.won ? 1 : 0) - o.expectedWin))));
  return n;
}

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

export type Profile = { text: string; chips: string[]; weakColor: number | null; known: boolean };

export function summarize(m: Memory): Profile {
  if (m.levels === 0) return { text: "New player. Little is known yet, so start with a balanced default level.", chips: ["New player"], weakColor: null, known: false };
  const lines: string[] = [];
  const chips: string[] = [];
  lines.push(`Skill rating ${m.skill}/100 after ${m.levels} levels (${m.wins} won).`);
  if (m.streak <= -2) { lines.push(`The player is struggling, on a losing streak of ${-m.streak}.`); chips.push(`Lost ${-m.streak} in a row`); }
  if (m.streak >= 2) { lines.push(`The player is on a win streak of ${m.streak} and wins easily.`); chips.push(`Won ${m.streak} in a row`); }
  if (m.wins && m.leftover / m.wins >= 5) { lines.push("They win with lots of moves left over."); chips.push("Finishes with moves to spare"); }

  const rates = Object.entries(m.color)
    .filter(([, v]) => v.moves > 0)
    .map(([k, v]) => ({ color: Number(k), rate: v.collected / v.moves }));
  let weakColor: number | null = null;
  if (rates.length >= 2) {
    rates.sort((a, b) => a.rate - b.rate);
    weakColor = rates[0].color;
    lines.push(`They collect ${COLOR_NAMES[weakColor]} sweets the slowest, a weak spot with that goal colour.`);
    chips.push(`Slow at ${COLOR_NAMES[weakColor]}s`);
  }
  const waste = pct(m.wasted, m.moves);
  if (waste >= 30) { lines.push(`They waste moves on small matches that don't help the goals (${waste}% of moves).`); chips.push(`Wastes ${waste}% of moves`); }
  const combo = pct(m.combos, m.moves);
  if (m.moves >= 10 && combo < 12) { lines.push("They rarely make chains or combos."); chips.push("Rarely makes combos"); }
  if (m.moves >= 15 && m.specials / m.moves < 0.08) { lines.push("They rarely make special sweets like striped sweets and bombs."); chips.push("Rarely makes specials"); }
  if (m.lopsided >= 1) { lines.push("They focus on one colour and ignore the other goal colours."); chips.push("Focuses on one colour"); }
  if (m.hints >= 3) lines.push(`They lean on hints (${m.hints} used).`);
  return { text: lines.join(" "), chips: chips.slice(0, 4), weakColor, known: true };
}

const KEY = "sweetshowdown.memory.v3";
export function loadMemory(): Memory {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...emptyMemory(), ...JSON.parse(raw) };
  } catch {}
  return emptyMemory();
}
export function saveMemory(m: Memory) {
  try { localStorage.setItem(KEY, JSON.stringify(m)); } catch {}
}
