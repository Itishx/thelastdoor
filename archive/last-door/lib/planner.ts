// Shared planner logic: request/response types, deterministic fallback planner, LLM-output validation.
import { HOUSE, roomById, spotByName } from "./map";
import type { Profile } from "./memory";
import { TACTICS, tacticById, type Tactic } from "./tactics";

export const KILLERS = [
  { name: "The Butcher", color: "#e5484d" },
  { name: "The Widow", color: "#a970ff" },
  { name: "The Hollow Man", color: "#c7c7c7" },
];

export type PlanRequest = {
  night: number;
  killers: { id: number; name: string; room: string; state: string }[];
  profile: Profile;
  keyRoom: string | null;
  playerHasKey: boolean;
  lastSeenRoom: string | null;
  reason: string;
};

export type Assignment = { killer: number; tactic: string; targets: string[]; reason: string };

export type Retrieved = { id: string; name: string; score: number };

export type PlanResponse = {
  assignments: Assignment[];
  taunt: string;
  read: string;
  source: "gemini" | "fallback";
  model?: string;
  retrieval: { method: "embedding" | "lexical"; query: string; tactics: Retrieved[] };
  ms: number;
  error?: string;
};

const ZONES = [
  ["bedroom", "bathroom", "kids_room", "hallway"],
  ["living_room", "kitchen"],
  ["garage", "foyer"],
];

export function defaultTargets(t: Tactic, req: PlanRequest, i: number): string[] {
  const p = req.profile;
  const topRoom = p.topRooms[0]?.name ?? "hallway";
  const spotRoom = p.topSpots[0] ? spotByName(p.topSpots[0].name)?.room : undefined;
  switch (t.id) {
    case "favorite_spot":
      return p.topSpots.length
        ? p.topSpots.map((s) => s.name)
        : HOUSE.spots.filter((_, j) => j % 3 === i % 3).slice(0, 3).map((s) => s.name);
    case "room_sweep":
      return [spotRoom ?? topRoom];
    case "exit_guard":
      return ["foyer"];
    case "key_camp":
      return [req.keyRoom ?? "foyer"];
    case "route_cut":
      return [p.topRoutes[0]?.name.split(">")[1] ?? "hallway"];
    case "wide_patrol": {
      const loop = ["hallway", "living_room", "kitchen", "foyer", "garage"];
      return [...loop.slice(i), ...loop.slice(0, i)];
    }
    case "pincer":
      return [topRoom, i % 2 ? "kitchen" : "living_room"];
    case "item_denial":
      return [p.firstItem === "armor" ? "bedroom" : "living_room"];
    case "flush_out":
      return [req.lastSeenRoom ?? spotRoom ?? topRoom];
    case "doorway_ambush":
      return ["hallway"];
    case "dead_end_trap":
      return ["bathroom", "kids_room", "bedroom"];
    case "back_route_watch":
      return ["garage"];
    case "kitchen_watch":
      return ["kitchen"];
    case "zone_split":
      return ZONES[i % ZONES.length];
    default:
      return ["hallway"];
  }
}

/** Turn LLM targets into valid spot names / room ids; fall back to defaults if nothing valid. */
export function cleanTargets(t: Tactic, raw: unknown, req: PlanRequest, i: number): string[] {
  const list = Array.isArray(raw) ? raw.map(String) : [];
  const valid =
    t.targetKind === "spots"
      ? list.map((x) => spotByName(x)?.name).filter((x): x is string => !!x)
      : list
          .map((x) => {
            const id = x.toLowerCase().replace(/['’]/g, "").replace(/\s+/g, "_");
            return roomById(id)?.id ?? HOUSE.rooms.find((r) => r.name.toLowerCase() === x.toLowerCase())?.id;
          })
          .filter((x): x is string => !!x);
  return valid.length ? [...new Set(valid)].slice(0, 5) : defaultTargets(t, req, i);
}

export function validatePlan(raw: any, req: PlanRequest, retrieved: Retrieved[]): Assignment[] | null {
  if (!raw || !Array.isArray(raw.assignments)) return null;
  const out: Assignment[] = [];
  req.killers.forEach((k, i) => {
    const a = raw.assignments.find((x: any) => Number(x?.killer) === k.id) ?? raw.assignments[i];
    const t = tacticById(String(a?.tactic ?? "")) ?? tacticById(retrieved[i % retrieved.length]?.id ?? "wide_patrol")!;
    out.push({
      killer: k.id,
      tactic: t.id,
      targets: cleanTargets(t, a?.targets, req, i),
      reason: String(a?.reason ?? "").slice(0, 160) || "Following the plan.",
    });
  });
  return out;
}

export function fallbackPlan(req: PlanRequest, retrieved: Retrieved[]): Assignment[] {
  const ranked = retrieved.map((r) => tacticById(r.id)!).filter(Boolean);
  if (!ranked.length) ranked.push(tacticById("wide_patrol")!);
  const used = new Set<string>();
  return req.killers.map((k, i) => {
    let t = ranked[i % ranked.length];
    if (req.playerHasKey && i === req.killers.length - 1) t = tacticById("exit_guard")!;
    let targets = defaultTargets(t, req, i);
    if (t.primitive === "guard" && used.has(targets[0])) {
      t = tacticById("wide_patrol")!;
      targets = defaultTargets(t, req, i);
    }
    targets.forEach((x) => used.add(x));
    return { killer: k.id, tactic: t.id, targets, reason: `Rule-based: matched "${t.name}" to the prey's habits.` };
  });
}

export function fallbackTaunt(p: Profile): string {
  if (p.topSpots[0]) return `The ${p.topSpots[0].name} again? We'll look there first.`;
  if (p.style === "runner") return "Run all you like. We know where the door is.";
  if (p.escapeVia) return `Going through the ${roomById(p.escapeVia)?.name ?? p.escapeVia} again? Not tonight.`;
  return "We hear you breathing. Every night we learn a little more.";
}

export function fallbackRead(p: Profile): string {
  return p.style === "unknown" ? "New prey. Spread out and learn its habits." : `Prey type: ${p.style}. ${p.text.split(". ")[1] ?? ""}`;
}

export const TACTIC_CATALOG = TACTICS.map((t) => `${t.id}: ${t.name}`);
