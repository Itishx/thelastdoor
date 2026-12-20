// What the rivals remember about the player, kept across duels (localStorage).
export type Memory = {
  version: 2;
  duels: number;
  wins: number;
  moves: number;
  bigMoves: number; // moves that scored 60+ or made a special
  combos: number; // moves that set off a chain of 2+
  missed: number; // moves that scored much less than the best available
  missedWhere: Record<string, number>; // side of the board where the best move was missed
  sides: Record<string, number>; // left / middle / right
  rows: Record<string, number>; // top / bottom
  specialsMade: number;
  specialsUsed: number;
  powerUps: number;
  timeouts: number;
};

export const emptyMemory = (): Memory => ({
  version: 2,
  duels: 0,
  wins: 0,
  moves: 0,
  bigMoves: 0,
  combos: 0,
  missed: 0,
  missedWhere: {},
  sides: {},
  rows: {},
  specialsMade: 0,
  specialsUsed: 0,
  powerUps: 0,
  timeouts: 0,
});

export type MoveRecord = {
  side: string;
  row: string;
  points: number;
  best: number;
  bestSide: string | null;
  chain: number;
  specialsMade: number;
  usedSpecial: boolean;
};

const inc = (o: Record<string, number>, k: string) => (o[k] = (o[k] ?? 0) + 1);

export function recordMove(m: Memory, r: MoveRecord): Memory {
  const n: Memory = JSON.parse(JSON.stringify(m));
  n.moves++;
  inc(n.sides, r.side);
  inc(n.rows, r.row);
  if (r.points >= 60 || r.specialsMade) n.bigMoves++;
  if (r.chain >= 2) n.combos++;
  if (r.best > 0 && r.points < r.best * 0.6) {
    n.missed++;
    if (r.bestSide) inc(n.missedWhere, r.bestSide);
  }
  n.specialsMade += r.specialsMade;
  if (r.usedSpecial) n.specialsUsed++;
  return n;
}

export function recordOther(m: Memory, e: "timeout" | "power" | "win" | "loss"): Memory {
  const n: Memory = JSON.parse(JSON.stringify(m));
  if (e === "timeout") n.timeouts++;
  if (e === "power") n.powerUps++;
  if (e === "win" || e === "loss") { n.duels++; if (e === "win") n.wins++; }
  return n;
}

const topKey = (o: Record<string, number>) => Object.entries(o).sort((a, b) => b[1] - a[1])[0];
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

export type Profile = { text: string; chips: string[]; favSide: string | null; known: boolean };

export function summarize(m: Memory): Profile {
  if (m.moves < 5) return { text: "New player. Nothing is known about their habits yet.", chips: ["New face. No habits yet."], favSide: null, known: false };
  const chips: string[] = [];
  const lines: string[] = [`The player has made ${m.moves} moves over ${m.duels} duels (won ${m.wins}).`];

  const big = pct(m.bigMoves, m.moves);
  const combo = pct(m.combos, m.moves);
  if (big >= 35 || combo >= 25) { lines.push(`They chase big combos and long chains (${big}% big moves, ${combo}% chains).`); chips.push("Chases big combos"); }
  else { lines.push(`They mostly play small, quick three-matches (${big}% big moves).`); chips.push("Plays small, quick matches"); }

  const side = topKey(m.sides);
  const sideShare = side ? pct(side[1], m.moves) : 0;
  let favSide: string | null = null;
  if (side && side[0] !== "middle" && sideShare >= 45) {
    favSide = side[0];
    lines.push(`They keep playing the ${side[0]} side of the board (${sideShare}% of moves).`);
    chips.push(`Loves the ${side[0]} side`);
  }
  const row = topKey(m.rows);
  if (row && pct(row[1], m.moves) >= 65) lines.push(`They play the ${row[0]} of the board most.`);

  const miss = pct(m.missed, m.moves);
  if (miss >= 25) {
    const where = topKey(m.missedWhere);
    lines.push(`They often miss the best move on the board (${miss}% of moves)${where ? `, most often on the ${where[0]} side` : ""}.`);
    chips.push(`Misses best moves ${miss}%`);
  }
  if (m.specialsMade >= 3 && m.specialsUsed < m.specialsMade / 2) { lines.push("They make special sweets but save them instead of using them."); chips.push("Saves special sweets"); }
  else if (m.specialsMade === 0 && m.moves >= 15) { lines.push("They rarely make special sweets."); chips.push("Rarely makes specials"); }
  if (m.timeouts >= 2) { lines.push(`They are slow under time pressure and ran out of time ${m.timeouts} times.`); chips.push("Slow under pressure"); }
  if (m.powerUps >= 2) lines.push("They rely on power-ups.");

  return { text: lines.join(" "), chips: chips.slice(0, 4), favSide, known: true };
}

const KEY = "sweetshowdown.duelmemory.v2";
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
