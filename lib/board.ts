// Match-3 engine. Pure functions, no randomness except refills, so the AI can simulate moves safely.
export const N = 8;
export const COLORS = 6;
export const BOMB = 6; // colour bomb: swap with any sweet to clear every sweet of that colour

/** sp: 0 plain, 1 striped (clears its row), 2 striped (clears its column) */
export type Cell = { t: number; sp: 0 | 1 | 2 };
export type Board = (Cell | null)[][];
export type Pos = [number, number];
export type Move = { a: Pos; z: Pos };

export const idx = (r: number, c: number) => r * N + c;
export const rc = (i: number): Pos => [Math.floor(i / N), i % N];
const copy = (b: Board): Board => b.map((row) => row.slice());
// How many sweet colours are in play (5 = easier, more matches; 6 = harder). Set per level.
let active = COLORS;
export function setColors(n: number) { active = Math.max(4, Math.min(COLORS, n)); }
export const activeColors = () => active;
const randCell = (): Cell => ({ t: Math.floor(Math.random() * active), sp: 0 });

export const colRegion = (c: number) => (c <= 2 ? "left" : c >= 5 ? "right" : "middle");
export const rowRegion = (r: number) => (r <= 3 ? "top" : "bottom");

type Run = { cells: Pos[]; dir: "h" | "v"; t: number };

function runs(b: Board): Run[] {
  const out: Run[] = [];
  for (let r = 0; r < N; r++) {
    let c = 0;
    while (c < N) {
      const cell = b[r][c];
      if (!cell || cell.t === BOMB) { c++; continue; }
      let k = c + 1;
      while (k < N && b[r][k]?.t === cell.t) k++;
      if (k - c >= 3) out.push({ cells: Array.from({ length: k - c }, (_, j) => [r, c + j] as Pos), dir: "h", t: cell.t });
      c = k;
    }
  }
  for (let c = 0; c < N; c++) {
    let r = 0;
    while (r < N) {
      const cell = b[r][c];
      if (!cell || cell.t === BOMB) { r++; continue; }
      let k = r + 1;
      while (k < N && b[k][c]?.t === cell.t) k++;
      if (k - r >= 3) out.push({ cells: Array.from({ length: k - r }, (_, j) => [r + j, c] as Pos), dir: "v", t: cell.t });
      r = k;
    }
  }
  return out;
}

export function newBoard(): Board {
  for (;;) {
    const b: Board = [];
    for (let r = 0; r < N; r++) {
      const row: (Cell | null)[] = [];
      for (let c = 0; c < N; c++) {
        let t: number;
        do t = Math.floor(Math.random() * active);
        while ((c >= 2 && row[c - 1]!.t === t && row[c - 2]!.t === t) || (r >= 2 && b[r - 1][c]!.t === t && b[r - 2][c]!.t === t));
        row.push({ t, sp: 0 });
      }
      b.push(row);
    }
    if (legalMoves(b).length >= 4) return b;
  }
}

function swapInPlace(b: Board, m: Move) {
  const t = b[m.a[0]][m.a[1]];
  b[m.a[0]][m.a[1]] = b[m.z[0]][m.z[1]];
  b[m.z[0]][m.z[1]] = t;
}

export function swapped(b: Board, m: Move): Board {
  const out = copy(b);
  swapInPlace(out, m);
  return out;
}

export function legalMoves(b: Board): Move[] {
  const out: Move[] = [];
  const w = copy(b);
  for (let r = 0; r < N; r++)
    for (let c = 0; c < N; c++)
      for (const [dr, dc] of [[0, 1], [1, 0]]) {
        const r2 = r + dr, c2 = c + dc;
        if (r2 >= N || c2 >= N) continue;
        const A = w[r][c], Z = w[r2][c2];
        if (!A || !Z) continue;
        const m: Move = { a: [r, c], z: [r2, c2] };
        if (A.t === BOMB || Z.t === BOMB) { out.push(m); continue; }
        if (A.t === Z.t) continue;
        swapInPlace(w, m);
        if (runs(w).length) out.push(m);
        swapInPlace(w, m);
      }
  return out;
}

export const sameMove = (m: Move, a: Pos, z: Pos) =>
  (m.a[0] === a[0] && m.a[1] === a[1] && m.z[0] === z[0] && m.z[1] === z[1]) ||
  (m.a[0] === z[0] && m.a[1] === z[1] && m.z[0] === a[0] && m.z[1] === a[1]);

export type Frame = {
  before: Board; // board as the clear happens
  cleared: number[];
  created: number[];
  after: Board; // board after gravity + refill
  changed: number[]; // cells that fell or appeared (for drop animation)
  points: number;
  chain: number;
};

export type Result = { board: Board; frames: Frame[]; total: number; maxChain: number; specials: number; usedSpecial: boolean };

/** Play a move (or a forced clear, e.g. the hammer) and all chain reactions that follow. */
export function resolve(start: Board, opts: { move?: Move; clear?: number[]; refill?: boolean; maxSteps?: number }): Result {
  const refill = opts.refill ?? true;
  const b = copy(start);
  const frames: Frame[] = [];
  let total = 0, chain = 0, specials = 0, usedSpecial = false;
  let swapCells: number[] = [];
  let forced: Set<number> | null = null;

  if (opts.move) {
    const { a, z } = opts.move;
    swapInPlace(b, opts.move);
    swapCells = [idx(a[0], a[1]), idx(z[0], z[1])];
    const A = b[a[0]][a[1]]!, Z = b[z[0]][z[1]]!;
    if (A.sp || Z.sp) usedSpecial = true;
    if (A.t === BOMB || Z.t === BOMB) {
      usedSpecial = true;
      forced = new Set(swapCells);
      const both = A.t === BOMB && Z.t === BOMB;
      const color = A.t === BOMB ? Z.t : A.t;
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (both || b[r][c]?.t === color) forced.add(idx(r, c));
    }
  } else if (opts.clear) forced = new Set(opts.clear);

  const max = opts.maxSteps ?? 40;
  while (chain < max) {
    const rs = forced ? [] : runs(b);
    if (!forced && !rs.length) break;
    chain++;
    const clear = new Set<number>(forced ?? []);
    forced = null;
    const creations = new Map<number, Cell>();
    for (const run of rs) {
      const cells = run.cells.map((p) => idx(p[0], p[1]));
      cells.forEach((i) => clear.add(i));
      if (cells.length >= 4) {
        let pos = cells.find((i) => swapCells.includes(i)) ?? cells[Math.floor(cells.length / 2)];
        if (creations.has(pos)) pos = cells.find((i) => !creations.has(i)) ?? pos;
        creations.set(pos, cells.length >= 5 ? { t: BOMB, sp: 0 } : { t: run.t, sp: run.dir === "h" ? 1 : 2 });
      }
    }
    // Striped sweets caught in a clear wipe their whole row / column (and can set off more stripes).
    const queue = [...clear];
    while (queue.length) {
      const i = queue.pop()!;
      const [r, c] = rc(i);
      const cell = b[r][c];
      if (!cell || !cell.sp) continue;
      for (let k = 0; k < N; k++) {
        const j = cell.sp === 1 ? idx(r, k) : idx(k, c);
        if (!clear.has(j)) { clear.add(j); queue.push(j); }
      }
    }
    const before = copy(b);
    const points = clear.size * 10 * chain + creations.size * 30;
    total += points;
    specials += creations.size;
    clear.forEach((i) => { const [r, c] = rc(i); b[r][c] = null; });
    creations.forEach((cell, i) => { const [r, c] = rc(i); b[r][c] = cell; });
    const pre = copy(b);
    for (let c = 0; c < N; c++) {
      const col: Cell[] = [];
      for (let r = N - 1; r >= 0; r--) if (b[r][c]) col.push(b[r][c]!);
      for (let r = N - 1, k = 0; r >= 0; r--, k++) b[r][c] = k < col.length ? col[k] : refill ? randCell() : null;
    }
    const changed: number[] = [];
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (b[r][c] && b[r][c] !== pre[r][c]) changed.push(idx(r, c));
    frames.push({ before, cleared: [...clear], created: [...creations.keys()], after: copy(b), changed, points, chain });
    swapCells = [];
  }
  return { board: b, frames, total, maxChain: chain, specials, usedSpecial };
}

/** Cheap estimate of a move's first clear, used for lookahead. */
export function quickPoints(b: Board, m: Move): number {
  const A = b[m.a[0]][m.a[1]], Z = b[m.z[0]][m.z[1]];
  if (!A || !Z) return 0;
  if (A.t === BOMB || Z.t === BOMB) {
    if (A.t === BOMB && Z.t === BOMB) return N * N * 10;
    const color = A.t === BOMB ? Z.t : A.t;
    let n = 0;
    for (const row of b) for (const c of row) if (c?.t === color) n++;
    return n * 10;
  }
  const w = copy(b);
  swapInPlace(w, m);
  let n = 0;
  for (const run of runs(w)) {
    n += run.cells.length;
    for (const [r, c] of run.cells) if (w[r][c]?.sp) n += N - 1;
  }
  return n * 10;
}

export function bestReply(b: Board): number {
  let best = 0;
  for (const m of legalMoves(b)) best = Math.max(best, quickPoints(b, m));
  return best;
}
