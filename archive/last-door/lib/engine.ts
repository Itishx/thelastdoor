// Deterministic game rules. The AI never moves pieces directly: it hands the engine a tactic + targets,
// and this code turns that into waypoints and step-by-step movement.
import { DIRS, HOUSE, eq, lineOfSight, path, roomAt, roomById, spotAt, spotByName, walkable, type Vec } from "./map";
import type { GameEvent } from "./memory";
import { KILLERS, type Assignment } from "./planner";
import { tacticById } from "./tactics";

export type KState = "plan" | "chase" | "search" | "stunned";

export type Killer = {
  id: number;
  name: string;
  color: string;
  pos: Vec;
  state: KState;
  stun: number;
  assignment: (Assignment & { tacticName: string }) | null;
  waypoints: Vec[];
  wp: number;
  guard: boolean;
  lastSeen: Vec | null;
  searchPts: Vec[];
  searchLeft: number;
};

export type Player = { pos: Vec; hidden: boolean; hideTurns: number; hasKey: boolean; hasBat: boolean; hasArmor: boolean };

export type NightStats = {
  turns: number;
  hits: number;
  hides: number;
  stuns: number;
  batPicked: boolean;
  armorPicked: boolean;
  firstItem: string | null;
};

export type GameState = {
  night: number;
  turn: number;
  lives: number;
  player: Player;
  killers: Killer[];
  items: { bat: Vec | null; armor: Vec | null; key: Vec | null };
  keyRoom: string;
  status: "playing" | "cleared" | "dead";
  stats: NightStats;
  message: string;
  room: string;
  enteredFoyerFrom: string | null;
  lastSeenRoom: string | null;
};

export type Action = { type: "move"; to: Vec } | { type: "wait" } | { type: "hide" } | { type: "swing" };

export type StepResult = { state: GameState; events: GameEvent[]; alert: boolean; replan: string | null; acted: boolean };

export const GRACE_TURNS = 2;
export const MAX_HIDE = 12;
export const PLAYER_SIGHT = 7;
const killerSight = (night: number) => [5, 6, 7][night - 1] ?? 7;
const EXIT_FRONT: Vec = { r: HOUSE.exit.r - 1, c: HOUSE.exit.c };

export function newNight(night: number, lives: number): GameState {
  const key = HOUSE.keySpots[Math.floor(Math.random() * HOUSE.keySpots.length)];
  const killers: Killer[] = HOUSE.spawns.slice(0, night).map((pos, i) => {
    const k: Killer = {
      id: i,
      ...KILLERS[i],
      pos,
      state: "plan",
      stun: 0,
      assignment: null,
      waypoints: [],
      wp: 0,
      guard: false,
      lastSeen: null,
      searchPts: [],
      searchLeft: 0,
    };
    const loop = ["hallway", "living_room", "kitchen", "foyer", "garage"];
    assign(k, { killer: i, tactic: "wide_patrol", targets: [...loop.slice(i * 2), ...loop.slice(0, i * 2)], reason: "Waiting for the plan..." });
    return k;
  });
  return {
    night,
    turn: 0,
    lives,
    player: { pos: HOUSE.start, hidden: false, hideTurns: 0, hasKey: false, hasBat: false, hasArmor: false },
    killers,
    items: { bat: HOUSE.bat, armor: HOUSE.armor, key },
    keyRoom: roomAt(key),
    status: "playing",
    stats: { turns: 0, hits: 0, hides: 0, stuns: 0, batPicked: false, armorPicked: false, firstItem: null },
    message: `${killers.map((k) => `${k.name} broke in through the ${roomById(roomAt(k.pos))?.name}`).join(". ")}. Find the key in the ${roomById(roomAt(key))?.name}!`,
    room: roomAt(HOUSE.start),
    enteredFoyerFrom: null,
    lastSeenRoom: null,
  };
}

function orderGreedy(from: Vec, pts: Vec[]) {
  const rest = [...pts];
  const out: Vec[] = [];
  let cur = from;
  while (rest.length) {
    rest.sort((a, b) => Math.abs(a.r - cur.r) + Math.abs(a.c - cur.c) - (Math.abs(b.r - cur.r) + Math.abs(b.c - cur.c)));
    cur = rest.shift()!;
    out.push(cur);
  }
  return out;
}

/** Turn a tactic assignment into concrete waypoints for one killer. */
function assign(k: Killer, a: Assignment) {
  const t = tacticById(a.tactic) ?? tacticById("wide_patrol")!;
  k.assignment = { ...a, tacticName: t.name };
  k.wp = 0;
  k.guard = false;
  const rooms = a.targets.map((id) => roomById(id)).filter((r): r is NonNullable<typeof r> => !!r);
  switch (t.primitive) {
    case "check_spots": {
      const spots = a.targets.map((n) => spotByName(n)?.pos).filter((p): p is Vec => !!p);
      const centers = [...new Set(a.targets.map((n) => spotByName(n)?.room))].map((id) => roomById(id ?? "")?.center).filter((p): p is Vec => !!p);
      k.waypoints = [...spots, ...centers];
      break;
    }
    case "sweep": {
      const spots = HOUSE.spots.filter((s) => rooms.some((r) => r.id === s.room)).map((s) => s.pos);
      k.waypoints = orderGreedy(k.pos, spots.length ? spots : rooms.map((r) => r.center));
      break;
    }
    case "guard": {
      const r = rooms[0] ?? roomById("hallway")!;
      k.waypoints = [r.id === "foyer" ? EXIT_FRONT : r.center];
      k.guard = true;
      break;
    }
    case "patrol":
    default:
      k.waypoints = (rooms.length ? rooms : [roomById("hallway")!]).map((r) => r.center);
  }
  if (!k.waypoints.length) k.waypoints = [roomById("hallway")!.center];
}

export function applyPlan(s: GameState, assignments: Assignment[]): GameState {
  const st = structuredClone(s);
  for (const a of assignments) {
    const k = st.killers.find((x) => x.id === a.killer);
    if (!k) continue;
    assign(k, a);
    if (k.state === "plan") k.wp = 0;
  }
  return st;
}

export function canSee(from: Vec, to: Vec, radius: number) {
  return lineOfSight(from, to, radius);
}

export function visibleKillers(s: GameState): Set<number> {
  const r = s.player.hidden ? 3 : PLAYER_SIGHT;
  return new Set(s.killers.filter((k) => canSee(s.player.pos, k.pos, r)).map((k) => k.id));
}

function stepToward(k: Killer, target: Vec) {
  const p = path(k.pos, target);
  if (p.length) k.pos = p[0];
}

function hit(s: GameState, k: Killer, events: GameEvent[]) {
  const room = roomAt(s.player.pos);
  const spot = spotAt(s.player.pos);
  if (s.player.hasArmor) {
    s.player.hasArmor = false;
    s.message = `${k.name} struck, but the armor took the blow!`;
  } else {
    s.lives -= 1;
    s.stats.hits += 1;
    s.message = s.player.hidden && spot ? `${k.name} found you in the ${spot.name}!` : `${k.name} caught you in the ${roomById(room)?.name}!`;
  }
  events.push({ type: "caught", room });
  s.player.hidden = false;
  s.player.hideTurns = 0;
  k.state = "stunned";
  k.stun = 3;
  if (s.lives <= 0) {
    s.status = "dead";
    s.message = `${k.name} got you. The night is over.`;
  }
}

function moveKiller(s: GameState, k: Killer): "lost" | null {
  const sight = killerSight(s.night);
  const sees = !s.player.hidden && canSee(k.pos, s.player.pos, sight);
  if (sees) {
    k.state = "chase";
    k.lastSeen = { ...s.player.pos };
  } else if (k.state === "chase") {
    // Lost sight: go to where we last saw them, then open nearby hiding spots.
    k.state = "search";
    k.searchLeft = 10;
    const near = HOUSE.spots
      .map((sp) => ({ p: sp.pos, d: path(k.lastSeen!, sp.pos).length }))
      .filter((x) => x.d <= 5)
      .sort((a, b) => a.d - b.d)
      .slice(0, 3)
      .map((x) => x.p);
    k.searchPts = [k.lastSeen!, ...near];
  }

  if (k.state === "chase") {
    stepToward(k, s.player.pos);
  } else if (k.state === "search") {
    k.searchLeft--;
    while (k.searchPts.length && eq(k.pos, k.searchPts[0])) k.searchPts.shift();
    if (!k.searchPts.length || k.searchLeft <= 0) {
      k.state = "plan";
      k.wp = 0;
      return "lost";
    }
    stepToward(k, k.searchPts[0]);
  } else {
    const n = k.waypoints.length;
    let target = k.waypoints[k.wp % n];
    if (eq(k.pos, target)) {
      if (k.guard) {
        // Guards hold position, glancing around now and then.
        if (Math.random() < 0.25) {
          const opts = DIRS.map((d) => ({ r: k.pos.r + d.r, c: k.pos.c + d.c })).filter((p) => walkable(p) && roomAt(p) === roomAt(target));
          if (opts.length) k.pos = opts[Math.floor(Math.random() * opts.length)];
        }
        return null;
      }
      k.wp = (k.wp + 1) % n;
      target = k.waypoints[k.wp];
    }
    stepToward(k, target);
  }
  return null;
}

function stepsFor(s: GameState, k: Killer) {
  if (s.night === 1) return s.turn % 3 === 0 ? 0 : 1; // night 1 killer is a bit slower
  if (s.night >= 3 && k.state === "chase" && s.turn % 4 === 0) return 2; // night 3: bursts of speed
  return 1;
}

export function step(prev: GameState, action: Action): StepResult {
  const s = structuredClone(prev);
  const events: GameEvent[] = [];
  let alert = false;
  let replan: string | null = null;
  if (s.status !== "playing") return { state: s, events, alert, replan, acted: false };
  const p = s.player;

  // ---- Player action ----
  switch (action.type) {
    case "move": {
      const to = action.to;
      if (Math.abs(to.r - p.pos.r) + Math.abs(to.c - p.pos.c) !== 1) return { state: prev, events, alert, replan, acted: false };
      if (HOUSE.grid[to.r]?.[to.c] === "E" && !p.hasKey) {
        s.message = "The last door is locked. Find the key.";
        return { state: s, events, alert, replan, acted: false };
      }
      if (!walkable(to, { exitOpen: p.hasKey })) return { state: prev, events, alert, replan, acted: false };
      p.pos = to;
      p.hidden = false;
      p.hideTurns = 0;
      break;
    }
    case "hide": {
      if (p.hidden) {
        p.hidden = false;
        p.hideTurns = 0;
        s.message = "You slip out of hiding.";
        return { state: s, events, alert, replan, acted: false };
      }
      const spot = spotAt(p.pos);
      if (!spot) return { state: prev, events, alert, replan, acted: false };
      p.hidden = true;
      p.hideTurns = 0;
      s.stats.hides++;
      s.message = `You hide in the ${spot.name}. Hold your breath...`;
      events.push({ type: "hide", spot: spot.name, room: spot.room });
      break;
    }
    case "swing": {
      const target = s.killers.find((k) => k.state !== "stunned" && Math.max(Math.abs(k.pos.r - p.pos.r), Math.abs(k.pos.c - p.pos.c)) <= 1);
      if (!p.hasBat || !target) return { state: prev, events, alert, replan, acted: false };
      target.state = "stunned";
      target.stun = 6;
      p.hasBat = false;
      s.stats.stuns++;
      s.message = `CRACK! ${target.name} is stunned.`;
      events.push({ type: "stun" });
      break;
    }
    case "wait":
      break;
  }

  s.turn++;
  s.stats.turns++;

  // Pickups and exit
  const at = (v: Vec | null) => !!v && eq(v, p.pos);
  if (at(s.items.key)) {
    s.items.key = null;
    p.hasKey = true;
    s.message = "You found the key! Get to the last door in the foyer.";
    events.push({ type: "item", item: "key", first: !s.stats.firstItem });
    s.stats.firstItem ??= "key";
  }
  if (at(s.items.bat)) {
    s.items.bat = null;
    p.hasBat = true;
    s.stats.batPicked = true;
    s.message = "You grabbed the bat. Swing it at a killer next to you.";
    events.push({ type: "item", item: "bat", first: !s.stats.firstItem });
    s.stats.firstItem ??= "bat";
  }
  if (at(s.items.armor)) {
    s.items.armor = null;
    p.hasArmor = true;
    s.stats.armorPicked = true;
    s.message = "You put on the armor. It will block one hit.";
    events.push({ type: "item", item: "armor", first: !s.stats.firstItem });
    s.stats.firstItem ??= "armor";
  }

  const newRoom = HOUSE.grid[p.pos.r][p.pos.c] === "E" ? "foyer" : roomAt(p.pos);
  if (newRoom !== s.room) {
    events.push({ type: "move_room", from: s.room, to: newRoom });
    if (newRoom === "foyer") s.enteredFoyerFrom = s.room;
    s.room = newRoom;
  }
  events.push({ type: "turn", room: s.room, hidden: p.hidden });

  if (HOUSE.grid[p.pos.r][p.pos.c] === "E") {
    s.status = "cleared";
    s.message = "You open the last door...";
    events.push({ type: "escape", via: s.enteredFoyerFrom ?? "kitchen" });
    return { state: s, events, alert, replan, acted: true };
  }

  if (p.hidden) {
    p.hideTurns++;
    if (p.hideTurns > MAX_HIDE) {
      p.hidden = false;
      p.hideTurns = 0;
      s.message = "You can't hold your breath any longer. You stumble out!";
    }
  }

  // Player walked into a killer
  for (const k of s.killers) if (k.state !== "stunned" && eq(k.pos, p.pos)) { hit(s, k, events); alert = true; replan = "caught"; }

  // ---- Killers ----
  if (s.turn > GRACE_TURNS && s.status === "playing") {
    for (const k of s.killers) {
      if (k.state === "stunned") {
        if (--k.stun <= 0) { k.state = "plan"; k.wp = 0; }
        continue;
      }
      const wasChasing = k.state === "chase";
      const n = stepsFor(s, k);
      for (let i = 0; i < n && s.status === "playing"; i++) {
        if (moveKiller(s, k) === "lost") replan ??= "lost_sight";
        if (eq(k.pos, p.pos)) { hit(s, k, events); alert = true; replan = "caught"; break; }
      }
      // Re-check sight after moving, so being spotted is felt immediately
      if ((k.state as KState) !== "stunned" && !p.hidden && canSee(k.pos, p.pos, killerSight(s.night))) {
        k.state = "chase";
        k.lastSeen = { ...p.pos };
      }
      if (!wasChasing && k.state === "chase") {
        alert = true;
        s.lastSeenRoom = roomAt(p.pos);
        s.message = `${k.name} has spotted you! RUN.`;
      }
    }
  }

  return { state: s, events, alert, replan, acted: true };
}

export function nightScore(s: GameState) {
  const speed = Math.max(0, 150 - s.stats.turns) * 10;
  const items = (s.stats.batPicked ? 50 : 0) + (s.stats.armorPicked ? 50 : 0);
  const stuns = s.stats.stuns * 100;
  const hits = -s.stats.hits * 200;
  const nightBonus = (s.night - 1) * 500;
  return { base: 1000, nightBonus, speed, items, stuns, hits, total: Math.max(0, 1000 + nightBonus + speed + items + stuns + hits) };
}
