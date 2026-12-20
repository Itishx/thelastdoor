// The house. One fixed layout, so the killers' memory of "where you hide" stays meaningful.
// Legend: # wall, . floor, D door, h hiding spot, E exit (the Last Door),
//         S player start, K killer spawn, k possible key spot, b bat, a armor

export const RAW = [
  "#############",
  "#h..a#h.#k.h#",
  "#..S.#..#...#",
  "#.h..#..#...#",
  "#....#.k#.h.#",
  "##D###D###D##",
  "#..........K#",
  "#....h......#",
  "###D####D####",
  "#h.....#k...#",
  "#...b..#...h#",
  "#.h....D...K#",
  "#......#....#",
  "#.....h#..h.#",
  "####D#####D##",
  "#K..h.#.....#",
  "#.k...D..h..#",
  "#..h..#.....#",
  "#########E###",
];

export type Vec = { r: number; c: number };
export type Tile = "#" | "." | "D" | "h" | "E";

export const ROWS = RAW.length;
export const COLS = RAW[0].length;

export const key = (p: Vec) => `${p.r},${p.c}`;
export const eq = (a: Vec, b: Vec) => a.r === b.r && a.c === b.c;

const ROOM_SEEDS: { id: string; name: string; seed: Vec }[] = [
  { id: "bedroom", name: "bedroom", seed: { r: 2, c: 2 } },
  { id: "bathroom", name: "bathroom", seed: { r: 2, c: 6 } },
  { id: "kids_room", name: "kid's room", seed: { r: 2, c: 10 } },
  { id: "hallway", name: "hallway", seed: { r: 6, c: 5 } },
  { id: "living_room", name: "living room", seed: { r: 10, c: 3 } },
  { id: "kitchen", name: "kitchen", seed: { r: 10, c: 9 } },
  { id: "garage", name: "garage", seed: { r: 16, c: 3 } },
  { id: "foyer", name: "foyer", seed: { r: 16, c: 9 } },
];

const SPOT_NAMES: Record<string, string> = {
  "1,1": "bedroom closet",
  "3,2": "under the bed",
  "1,6": "bathtub",
  "1,11": "kid's wardrobe",
  "4,10": "toy chest",
  "7,5": "linen cupboard",
  "9,1": "living room curtains",
  "11,2": "behind the sofa",
  "13,6": "TV cabinet",
  "10,11": "pantry",
  "13,10": "under the sink",
  "15,4": "garage workbench",
  "17,3": "chest freezer",
  "16,9": "coat closet",
};

export type Room = { id: string; name: string; cells: Vec[]; center: Vec };
export type Spot = { id: string; name: string; pos: Vec; room: string };

function parse() {
  const grid: Tile[][] = [];
  let start: Vec = { r: 0, c: 0 };
  let exit: Vec = { r: 0, c: 0 };
  let bat: Vec = { r: 0, c: 0 };
  let armor: Vec = { r: 0, c: 0 };
  const keySpots: Vec[] = [];
  const spawns: Vec[] = [];
  RAW.forEach((line, r) => {
    const row: Tile[] = [];
    [...line].forEach((ch, c) => {
      const p = { r, c };
      switch (ch) {
        case "#": row.push("#"); break;
        case "D": row.push("D"); break;
        case "h": row.push("h"); break;
        case "E": row.push("E"); exit = p; break;
        case "S": row.push("."); start = p; break;
        case "K": row.push("."); spawns.push(p); break;
        case "k": row.push("."); keySpots.push(p); break;
        case "b": row.push("."); bat = p; break;
        case "a": row.push("."); armor = p; break;
        default: row.push(".");
      }
    });
    grid.push(row);
  });

  // Flood-fill rooms from seeds; doors and walls separate rooms.
  const roomOf: (string | null)[][] = grid.map((row) => row.map(() => null));
  const rooms: Room[] = ROOM_SEEDS.map(({ id, name, seed }) => {
    const cells: Vec[] = [];
    const stack = [seed];
    while (stack.length) {
      const p = stack.pop()!;
      if (p.r < 0 || p.c < 0 || p.r >= ROWS || p.c >= COLS) continue;
      const t = grid[p.r][p.c];
      if (t === "#" || t === "D" || t === "E" || roomOf[p.r][p.c]) continue;
      roomOf[p.r][p.c] = id;
      cells.push(p);
      stack.push({ r: p.r + 1, c: p.c }, { r: p.r - 1, c: p.c }, { r: p.r, c: p.c + 1 }, { r: p.r, c: p.c - 1 });
    }
    const avg = cells.reduce((a, p) => ({ r: a.r + p.r / cells.length, c: a.c + p.c / cells.length }), { r: 0, c: 0 });
    // center = the floor cell closest to the average that is not a hiding spot
    const center = cells
      .filter((p) => grid[p.r][p.c] === ".")
      .sort((a, b) => Math.hypot(a.r - avg.r, a.c - avg.c) - Math.hypot(b.r - avg.r, b.c - avg.c))[0];
    return { id, name, cells, center };
  });

  const spots: Spot[] = [];
  grid.forEach((row, r) =>
    row.forEach((t, c) => {
      if (t !== "h") return;
      const k = `${r},${c}`;
      const name = SPOT_NAMES[k] ?? `hiding spot ${k}`;
      spots.push({ id: name.replace(/[^a-z]+/gi, "_").toLowerCase(), name, pos: { r, c }, room: roomOf[r][c]! });
    })
  );

  // Fixed spawn order: night 1 kitchen, night 2 + garage, night 3 + hallway
  const order = ["11,11", "15,1", "6,11"];
  spawns.sort((a, b) => order.indexOf(key(a)) - order.indexOf(key(b)));

  return { grid, start, exit, bat, armor, keySpots, spawns, rooms, roomOf, spots };
}

export const HOUSE = parse();

export const roomById = (id: string) => HOUSE.rooms.find((r) => r.id === id);
export const spotAt = (p: Vec) => HOUSE.spots.find((s) => eq(s.pos, p));
export const spotByName = (n: string) =>
  HOUSE.spots.find((s) => s.name.toLowerCase() === n.toLowerCase() || s.id === n.toLowerCase());

/** Room of a tile. Doors report the room they lead into from `prev` (or the first neighbouring room). */
export function roomAt(p: Vec): string {
  const direct = HOUSE.roomOf[p.r]?.[p.c];
  if (direct) return direct;
  for (const d of DIRS) {
    const n = HOUSE.roomOf[p.r + d.r]?.[p.c + d.c];
    if (n) return n;
  }
  return "hallway";
}

export const DIRS: Vec[] = [
  { r: -1, c: 0 },
  { r: 1, c: 0 },
  { r: 0, c: -1 },
  { r: 0, c: 1 },
];

export function walkable(p: Vec, opts: { exitOpen?: boolean } = {}) {
  if (p.r < 0 || p.c < 0 || p.r >= ROWS || p.c >= COLS) return false;
  const t = HOUSE.grid[p.r][p.c];
  if (t === "#") return false;
  if (t === "E") return !!opts.exitOpen;
  return true;
}

/** BFS shortest path (excluding start). Returns [] if unreachable or already there. */
export function path(from: Vec, to: Vec, opts: { exitOpen?: boolean } = {}): Vec[] {
  if (eq(from, to)) return [];
  const prev = new Map<string, Vec | null>([[key(from), null]]);
  const q: Vec[] = [from];
  while (q.length) {
    const p = q.shift()!;
    if (eq(p, to)) break;
    for (const d of DIRS) {
      const n = { r: p.r + d.r, c: p.c + d.c };
      if (prev.has(key(n)) || !walkable(n, opts)) continue;
      prev.set(key(n), p);
      q.push(n);
    }
  }
  if (!prev.has(key(to))) return [];
  const out: Vec[] = [];
  let cur: Vec | null = to;
  while (cur && !eq(cur, from)) {
    out.unshift(cur);
    cur = prev.get(key(cur)) ?? null;
  }
  return out;
}

/** Line of sight: walls and the exit block; doors don't. */
export function lineOfSight(a: Vec, b: Vec, radius: number): boolean {
  if (Math.hypot(a.r - b.r, a.c - b.c) > radius) return false;
  let x0 = a.c, y0 = a.r;
  const x1 = b.c, y1 = b.r;
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  while (!(x0 === x1 && y0 === y1)) {
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
    if (x0 === x1 && y0 === y1) break;
    const t = HOUSE.grid[y0][x0];
    if (t === "#" || t === "E") return false;
  }
  return true;
}
