// The killers' brain. Called between bursts of play, never per move.
// 1) Retrieve: embed the player profile, find the closest hunting tactics (RAG).
// 2) Plan: Gemini picks one tactic + targets per killer, and writes a taunt.
// 3) Validate: anything invalid is repaired; any failure falls back to a rule-based planner.
import { NextResponse } from "next/server";
import { embed, generateJSON, GEN_MODEL } from "@/lib/gemini";
import { HOUSE, roomById } from "@/lib/map";
import {
  fallbackPlan,
  fallbackRead,
  fallbackTaunt,
  validatePlan,
  type PlanRequest,
  type PlanResponse,
  type Retrieved,
} from "@/lib/planner";
import { TACTICS, cosine, lexicalRetrieve, tacticById } from "@/lib/tactics";

export const runtime = "nodejs";

// Tactic embeddings are computed once per server instance and cached.
let docVectors: number[][] | null = null;

async function retrieve(query: string, k = 4): Promise<{ method: "embedding" | "lexical"; tactics: Retrieved[] }> {
  try {
    if (!docVectors) docVectors = await embed(TACTICS.map((t) => `${t.name}. ${t.text}`), "RETRIEVAL_DOCUMENT");
    const [q] = await embed([query], "RETRIEVAL_QUERY");
    const tactics = TACTICS.map((t, i) => ({ id: t.id, name: t.name, score: +cosine(q, docVectors![i]).toFixed(3) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
    return { method: "embedding", tactics };
  } catch {
    return { method: "lexical", tactics: lexicalRetrieve(query, k) };
  }
}

const SYSTEM = `You are the hunting mind behind the killers in "Last Door", a turn-based horror escape game set in one house.
The prey must find a key and reach the exit door in the foyer. The killers win by catching them.
You never see where the prey is right now. You only know their habits (memory) and where they were last seen.
Each killer gets exactly one tactic from the RETRIEVED TACTICS list, plus targets:
- for check_spots tactics, targets are hiding-spot names from the house list;
- for every other tactic, targets are room ids from the house list.
Coordinate the killers: split them up to cover different escape routes and exploit the prey's habits, and don't send two killers to guard the same room.
If the prey has the key, someone must cover the foyer.
The taunt is one short, creepy line (max 14 words) spoken to the prey that hints you know their habits, without revealing the exact plan. No gore.`;

const SCHEMA = {
  type: "OBJECT",
  properties: {
    read: { type: "STRING", description: "One sentence: your read of the prey's habits." },
    assignments: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          killer: { type: "INTEGER" },
          tactic: { type: "STRING" },
          targets: { type: "ARRAY", items: { type: "STRING" } },
          reason: { type: "STRING", description: "Max 15 words." },
        },
        required: ["killer", "tactic", "targets", "reason"],
      },
    },
    taunt: { type: "STRING" },
  },
  required: ["read", "assignments", "taunt"],
};

export async function POST(req: Request) {
  const t0 = Date.now();
  const body = (await req.json()) as PlanRequest;
  const query = `${body.profile.text} ${body.playerHasKey ? "The prey has the key and is heading for the exit." : ""} ${
    body.reason === "lost_sight" ? "We just lost sight of the prey, who is probably hiding nearby." : ""
  } ${body.killers.length > 1 ? "There are several killers to coordinate." : ""}`.trim();

  const retrieval = await retrieve(query);
  const base = { retrieval: { ...retrieval, query } };

  try {
    const prompt = [
      `NIGHT ${body.night}. Killers: ${body.killers.map((k) => `#${k.id} ${k.name} (in ${k.room}, ${k.state})`).join("; ")}.`,
      `Why you are planning now: ${body.reason}.`,
      `PREY MEMORY: ${body.profile.text}`,
      `Last seen in: ${body.lastSeenRoom ?? "unknown"}. Key: ${body.playerHasKey ? "the prey HAS the key" : `still in the ${roomById(body.keyRoom ?? "")?.name ?? "house"}`}.`,
      `HOUSE rooms (id: name): ${HOUSE.rooms.map((r) => `${r.id}: ${r.name}`).join(", ")}.`,
      `HIDING SPOTS: ${HOUSE.spots.map((s) => `${s.name} [${s.room}]`).join(", ")}.`,
      `Bat lies in the living room, armor in the bedroom. Exit door is in the foyer, reached from the kitchen or the garage.`,
      `RETRIEVED TACTICS (most relevant first):`,
      ...retrieval.tactics.map((r) => {
        const t = tacticById(r.id)!;
        return `- ${t.id} [${t.primitive}, targets=${t.targetKind}] "${t.name}": ${t.text}`;
      }),
      `Return one assignment per killer id.`,
    ].join("\n");

    const raw = await generateJSON({ system: SYSTEM, prompt, schema: SCHEMA, timeoutMs: 7000 });
    const assignments = validatePlan(raw, body, retrieval.tactics);
    if (!assignments) throw new Error("Invalid plan shape");
    const res: PlanResponse = {
      ...base,
      assignments,
      taunt: String(raw.taunt ?? "").slice(0, 120) || fallbackTaunt(body.profile),
      read: String(raw.read ?? "").slice(0, 200) || fallbackRead(body.profile),
      source: "gemini",
      model: GEN_MODEL,
      ms: Date.now() - t0,
    };
    return NextResponse.json(res);
  } catch (e: any) {
    const res: PlanResponse = {
      ...base,
      assignments: fallbackPlan(body, retrieval.tactics),
      taunt: fallbackTaunt(body.profile),
      read: fallbackRead(body.profile),
      source: "fallback",
      ms: Date.now() - t0,
      error: String(e?.message ?? e).slice(0, 200),
    };
    return NextResponse.json(res);
  }
}
