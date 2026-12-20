// After a duel: the rival's parting line + three coach tips built from what actually happened.
import { NextResponse } from "next/server";
import { generateJSON, GEN_MODEL } from "@/lib/gemini";

export const runtime = "nodejs";

export type CoachRequest = {
  rival: { name: string; personality: string };
  won: boolean;
  me: number;
  ai: number;
  profileText: string;
  stats: { moves: number; combos: number; specialsMade: number; missed: number; missedSides: Record<string, number>; timeouts: number; aiBlocks: number; strategy: string };
};

function fallback(b: CoachRequest) {
  const tips: string[] = [];
  const side = Object.entries(b.stats.missedSides).sort((x, y) => y[1] - x[1])[0];
  if (b.stats.missed) tips.push(`You missed the best move ${b.stats.missed} times${side ? `, mostly on the ${side[0]} side` : ""}. Scan the whole board first.`);
  if (!b.stats.specialsMade) tips.push("Try matching 4 or 5 in a row. Special sweets clear whole rows and colours.");
  else tips.push(`You made ${b.stats.specialsMade} special sweets. Fire them early, before the rival breaks them up.`);
  if (b.stats.aiBlocks) tips.push(`The rival blocked your best setup ${b.stats.aiBlocks} times. Don't leave a combo one swap away on its turn.`);
  if (b.stats.timeouts) tips.push(`You ran out of time ${b.stats.timeouts === 1 ? "once" : `${b.stats.timeouts} times`}. A quick small match beats losing a turn.`);
  while (tips.length < 3) tips.push("Matches near the bottom drop new sweets and can set off free chain reactions.");
  return {
    tips: tips.slice(0, 3),
    line: b.won ? "Hmph. Enjoy it while it lasts." : "Sweet victory! Come back when you've practised.",
  };
}

export async function POST(r: Request) {
  const b = (await r.json()) as CoachRequest;
  try {
    const raw = await generateJSON<{ tips: string[]; line: string }>({
      system: `You are a friendly match-3 coach in "Sweet Showdown". Give exactly 3 specific, actionable tips (max 20 words each) based ONLY on the stats given.
Also write one parting line from the rival ${b.rival.name} (${b.rival.personality}), max 16 words, in character, playful, never rude.`,
      prompt: `Result: player ${b.won ? "won" : "lost"} ${b.me} to ${b.ai}.
This duel: ${b.stats.moves} moves, ${b.stats.combos} chain combos, ${b.stats.specialsMade} special sweets made, missed the best move ${b.stats.missed} times (by side: ${JSON.stringify(b.stats.missedSides)}), ran out of time ${b.stats.timeouts} times, rival blocked their best setup ${b.stats.aiBlocks} times, rival strategy was "${b.stats.strategy}".
Long-term habits: ${b.profileText}`,
      schema: {
        type: "OBJECT",
        properties: { tips: { type: "ARRAY", items: { type: "STRING" } }, line: { type: "STRING" } },
        required: ["tips", "line"],
      },
      timeoutMs: 8000,
    });
    const fb = fallback(b);
    const tips = (raw.tips ?? []).map((t) => String(t).slice(0, 160)).filter(Boolean).slice(0, 3);
    return NextResponse.json({ tips: tips.length === 3 ? tips : fb.tips, line: String(raw.line ?? "").slice(0, 140) || fb.line, source: "gemini", model: GEN_MODEL });
  } catch (e: any) {
    return NextResponse.json({ ...fallback(b), source: "fallback", error: String(e?.message ?? e).slice(0, 200) });
  }
}
