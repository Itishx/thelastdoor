// Killer memory: what the killers have learned about this player, across nights and games.
// Stored in the browser (localStorage), summarized into a profile that drives retrieval + planning.
import { HOUSE, roomById } from "./map";

export type Memory = {
  version: 1;
  nights: number;
  totalTurns: number;
  hiddenTurns: number;
  spotCounts: Record<string, number>; // hide events per hiding spot name
  roomTurns: Record<string, number>; // turns spent per room
  transitions: Record<string, number>; // "hallway>living_room"
  caughtIn: Record<string, number>;
  firstItem: Record<string, number>; // which item grabbed first each night
  batStuns: number;
  escapes: Record<string, number>; // room entered the foyer from, on a successful escape
};

export type GameEvent =
  | { type: "turn"; room: string; hidden: boolean }
  | { type: "move_room"; from: string; to: string }
  | { type: "hide"; spot: string; room: string }
  | { type: "item"; item: "bat" | "armor" | "key"; first: boolean }
  | { type: "caught"; room: string }
  | { type: "stun" }
  | { type: "escape"; via: string };

export const emptyMemory = (): Memory => ({
  version: 1,
  nights: 0,
  totalTurns: 0,
  hiddenTurns: 0,
  spotCounts: {},
  roomTurns: {},
  transitions: {},
  caughtIn: {},
  firstItem: {},
  batStuns: 0,
  escapes: {},
});

const inc = (o: Record<string, number>, k: string, by = 1) => (o[k] = (o[k] ?? 0) + by);

export function applyEvents(mem: Memory, events: GameEvent[]): Memory {
  if (!events.length) return mem;
  const m: Memory = JSON.parse(JSON.stringify(mem));
  for (const e of events) {
    switch (e.type) {
      case "turn":
        m.totalTurns++;
        inc(m.roomTurns, e.room);
        if (e.hidden) m.hiddenTurns++;
        break;
      case "move_room":
        inc(m.transitions, `${e.from}>${e.to}`);
        break;
      case "hide":
        inc(m.spotCounts, e.spot);
        break;
      case "item":
        if (e.first) inc(m.firstItem, e.item);
        break;
      case "caught":
        inc(m.caughtIn, e.room);
        break;
      case "stun":
        m.batStuns++;
        break;
      case "escape":
        m.nights++;
        inc(m.escapes, e.via);
        break;
    }
  }
  return m;
}

const top = (o: Record<string, number>, n = 3) =>
  Object.entries(o)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([name, count]) => ({ name, count }));

const roomName = (id: string) => roomById(id)?.name ?? id;

export type Profile = {
  style: "unknown" | "hider" | "runner" | "mixed";
  hideRatio: number;
  topSpots: { name: string; count: number }[];
  topRooms: { name: string; count: number }[]; // room ids
  topRoutes: { name: string; count: number }[];
  caughtIn: { name: string; count: number }[];
  firstItem: string | null;
  escapeVia: string | null;
  text: string;
};

export function summarize(m: Memory): Profile {
  const hideRatio = m.totalTurns ? m.hiddenTurns / m.totalTurns : 0;
  const hides = Object.values(m.spotCounts).reduce((a, b) => a + b, 0);
  const style: Profile["style"] =
    m.totalTurns < 15 ? "unknown" : hideRatio > 0.3 || hides >= 4 ? "hider" : hideRatio < 0.1 ? "runner" : "mixed";
  const topSpots = top(m.spotCounts);
  const topRooms = top(m.roomTurns).filter((r) => r.name !== "bedroom" || m.totalTurns > 60);
  const topRoutes = top(m.transitions, 3);
  const caughtIn = top(m.caughtIn, 2);
  const firstItem = top(m.firstItem, 1)[0]?.name ?? null;
  const escapeVia = top(m.escapes, 1)[0]?.name ?? null;

  const lines: string[] = [];
  if (style === "unknown") lines.push("Little is known about this prey yet; they are new to the house.");
  else
    lines.push(
      `The prey is a ${style === "hider" ? "hider who hides a lot and waits in hiding spots" : style === "runner" ? "runner who rarely hides and moves fast toward the exit" : "mixed player who sometimes hides and sometimes runs"} (hidden ${Math.round(hideRatio * 100)}% of turns over ${m.totalTurns} turns, ${m.nights} escapes).`
    );
  if (topSpots.length) lines.push(`Favourite hiding spots: ${topSpots.map((s) => `${s.name} (${s.count}x)`).join(", ")}.`);
  if (topRooms.length) lines.push(`Spends most time in: ${topRooms.map((r) => roomName(r.name)).join(", ")}.`);
  if (topRoutes.length)
    lines.push(
      `Repeated routes: ${topRoutes.map((r) => r.name.split(">").map(roomName).join(" to ") + ` (${r.count}x)`).join("; ")}.`
    );
  if (firstItem) lines.push(`Usually grabs the ${firstItem} first${firstItem === "bat" ? ", a fighter who stuns killers" : ""}.`);
  if (m.batStuns) lines.push(`Has stunned killers with the bat ${m.batStuns} times.`);
  if (caughtIn.length) lines.push(`Was caught or cornered most in: ${caughtIn.map((c) => roomName(c.name)).join(", ")}.`);
  if (escapeVia) lines.push(`Escapes through the ${roomName(escapeVia)} to reach the foyer.`);

  return { style, hideRatio, topSpots, topRooms, topRoutes, caughtIn, firstItem, escapeVia, text: lines.join(" ") };
}

const STORE = "lastdoor.memory.v1";
export function loadMemory(): Memory {
  try {
    const raw = localStorage.getItem(STORE);
    if (raw) return { ...emptyMemory(), ...JSON.parse(raw) };
  } catch {}
  return emptyMemory();
}
export function saveMemory(m: Memory) {
  try {
    localStorage.setItem(STORE, JSON.stringify(m));
  } catch {}
}

/** Spot name -> suspicion 0..1, for the "killers' eye" overlay. */
export function suspicion(m: Memory): Record<string, number> {
  const max = Math.max(1, ...Object.values(m.spotCounts));
  return Object.fromEntries(HOUSE.spots.map((s) => [s.name, (m.spotCounts[s.name] ?? 0) / max]));
}
