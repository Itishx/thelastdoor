// Post-game: the killers talk about the player, based on what they remembered.
import { NextResponse } from "next/server";
import { generateJSON, GEN_MODEL } from "@/lib/gemini";
import { KILLERS } from "@/lib/planner";

export const runtime = "nodejs";

type Body = {
  outcome: "escaped" | "caught";
  night: number;
  score: number;
  profileText: string;
  stats: { turns: number; hits: number; hides: number; stuns: number };
  tacticsUsed: string[];
};

const SCHEMA = {
  type: "OBJECT",
  properties: {
    lines: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { speaker: { type: "STRING" }, text: { type: "STRING" } },
        required: ["speaker", "text"],
      },
    },
  },
  required: ["lines"],
};

function fallback(b: Body) {
  const [a, w, h] = KILLERS.map((k) => k.name);
  return b.outcome === "escaped"
    ? [
        { speaker: a, text: "It got out. Through the last door, of all places." },
        { speaker: w, text: `It hid ${b.stats.hides} times. Next time we open those spots first.` },
        { speaker: h, text: "We remember everything. It will come back." },
      ]
    : [
        { speaker: a, text: `Night ${b.night}. It didn't last.` },
        { speaker: w, text: "Same habits as before. Predictable." },
        { speaker: h, text: "Let it try again. We'll be waiting where it likes to hide." },
      ];
}

export async function POST(req: Request) {
  const b = (await req.json()) as Body;
  try {
    const raw = await generateJSON<{ lines: { speaker: string; text: string }[] }>({
      system: `You write a short, eerie post-game chat between the three killers of "Last Door": ${KILLERS.map((k) => k.name).join(", ")}.
They discuss the player they just hunted, picking apart the player's habits from memory, like a creepy team debrief. 4 to 6 lines, each under 22 words.
End with one line that hints at how they will hunt next time. Tense and eerie, no gore, no slurs. Each speaker must be one of the three names.`,
      prompt: `Outcome: the player ${b.outcome} on night ${b.night}, score ${b.score}.
This run: ${b.stats.turns} turns, hit ${b.stats.hits} times, hid ${b.stats.hides} times, stunned killers ${b.stats.stuns} times.
Tactics the killers used: ${b.tacticsUsed.join(", ") || "none recorded"}.
What the killers remember about the player: ${b.profileText}`,
      schema: SCHEMA,
      temperature: 1,
      timeoutMs: 8000,
    });
    const names = KILLERS.map((k) => k.name);
    const lines = (raw.lines ?? [])
      .slice(0, 6)
      .map((l) => ({ speaker: names.includes(l.speaker) ? l.speaker : names[0], text: String(l.text).slice(0, 180) }));
    if (!lines.length) throw new Error("empty");
    return NextResponse.json({ lines, source: "gemini", model: GEN_MODEL });
  } catch (e: any) {
    return NextResponse.json({ lines: fallback(b), source: "fallback", error: String(e?.message ?? e).slice(0, 200) });
  }
}
