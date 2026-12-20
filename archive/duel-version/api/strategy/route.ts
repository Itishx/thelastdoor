// The rival's brain, called at the start of a duel and again at halftime (never per move).
// 1) Retrieve: embed the player profile + duel state, find the closest strategies in the playbook (RAG).
// 2) Plan: Gemini picks one strategy and writes the rival's lines in character.
// 3) Fallback: if Gemini fails, pick the top retrieved strategy with simple score rules.
import { NextResponse } from "next/server";
import { embed, generateJSON, GEN_MODEL } from "@/lib/gemini";
import { PLAYBOOK, cosine, keywordRetrieve, strategyById } from "@/lib/playbook";

export const runtime = "nodejs";

export type Lines = { start: string; playerCombo: string; playerSmall: string; aiCombo: string; aiBlock: string; timeout: string };

export type StrategyRequest = {
  rival: { name: string; personality: string; level: number };
  profile: { text: string; known: boolean };
  state: { phase: "start" | "halftime"; me: number; ai: number; movesLeft: number };
};

export type StrategyResponse = {
  strategy: { id: string; name: string };
  reason: string;
  lines: Lines;
  source: "gemini" | "fallback";
  model?: string;
  ms: number;
  retrieval: { method: "embedding" | "keyword"; query: string; results: { id: string; name: string; score: number }[] };
  error?: string;
};

let docVectors: number[][] | null = null;

async function retrieve(query: string) {
  try {
    if (!docVectors) docVectors = await embed(PLAYBOOK.map((s) => `${s.name}. ${s.text}`), "RETRIEVAL_DOCUMENT");
    const [q] = await embed([query], "RETRIEVAL_QUERY");
    const results = PLAYBOOK.map((s, i) => ({ id: s.id, name: s.name, score: +cosine(q, docVectors![i]).toFixed(3) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 4);
    return { method: "embedding" as const, results };
  } catch {
    return { method: "keyword" as const, results: keywordRetrieve(query) };
  }
}

const SCHEMA = {
  type: "OBJECT",
  properties: {
    strategy: { type: "STRING", description: "id of one retrieved strategy" },
    reason: { type: "STRING", description: "max 18 words, why this beats this player" },
    lines: {
      type: "OBJECT",
      properties: {
        start: { type: "STRING" },
        playerCombo: { type: "STRING" },
        playerSmall: { type: "STRING" },
        aiCombo: { type: "STRING" },
        aiBlock: { type: "STRING" },
        timeout: { type: "STRING" },
      },
      required: ["start", "playerCombo", "playerSmall", "aiCombo", "aiBlock", "timeout"],
    },
  },
  required: ["strategy", "reason", "lines"],
};

function fallbackLines(req: StrategyRequest, name: string): Lines {
  const known = req.profile.known;
  return {
    start: known ? `I've been studying you. Today: ${name.toLowerCase()}.` : "Fresh face! Let's see what you've got.",
    playerCombo: "A combo? Fine. I'll remember that trick.",
    playerSmall: "That's it? Playing it safe, are we?",
    aiCombo: "Ooh, a chain reaction. Did you see that coming?",
    aiBlock: "I could have scored more, but I'd rather not leave you that combo.",
    timeout: "Tick tock. Too slow!",
  };
}

function fallbackPick(req: StrategyRequest, retrieved: { id: string }[]) {
  const { me, ai, movesLeft } = req.state;
  if (req.state.phase === "halftime" && ai - me > 120 && movesLeft <= 6) return "lockdown";
  if (req.state.phase === "halftime" && me - ai > 120) return "comeback";
  return retrieved[0]?.id ?? "greedy_feast";
}

export async function POST(r: Request) {
  const t0 = Date.now();
  const req = (await r.json()) as StrategyRequest;
  const { me, ai, movesLeft, phase } = req.state;
  const stateText =
    phase === "start"
      ? "The duel is starting."
      : `Halftime: the rival is ${ai >= me ? "ahead" : "behind"} by ${Math.abs(ai - me)} points with ${movesLeft} moves left each.`;
  const query = `${req.profile.text} ${stateText}`;
  const retrieval = await retrieve(query);

  try {
    const raw = await generateJSON<{ strategy: string; reason: string; lines: Lines }>({
      system: `You are the brain of ${req.rival.name}, ${req.rival.personality}, the AI rival in "Sweet Showdown", a turn-based match-3 duel where the player and you take turns on one shared board.
Pick exactly ONE strategy id from the retrieved list that best exploits this player's habits and the current score situation.
Then write six short lines (max 14 words each) spoken in character to the player for these moments: start of this phase, player makes a combo, player makes a small move, you make a combo, you deliberately block their best move, player runs out of time.
Make lines playful and cheeky, reference the player's habits where it fits, never rude or offensive.`,
      prompt: `PLAYER MEMORY: ${req.profile.text}
DUEL: level ${req.rival.level}. ${stateText} Score: player ${me}, you ${ai}.
RETRIEVED STRATEGIES (most relevant first):
${retrieval.results.map((s) => `- ${s.id}: ${strategyById(s.id)!.name}. ${strategyById(s.id)!.text}`).join("\n")}`,
      schema: SCHEMA,
      timeoutMs: 7000,
    });
    const s = strategyById(raw.strategy) ?? strategyById(retrieval.results[0].id)!;
    const fb = fallbackLines(req, s.name);
    const lines = Object.fromEntries(
      (Object.keys(fb) as (keyof Lines)[]).map((k) => [k, String(raw.lines?.[k] ?? "").slice(0, 120) || fb[k]])
    ) as Lines;
    const res: StrategyResponse = {
      strategy: { id: s.id, name: s.name },
      reason: String(raw.reason ?? "").slice(0, 160),
      lines,
      source: "gemini",
      model: GEN_MODEL,
      ms: Date.now() - t0,
      retrieval: { ...retrieval, query },
    };
    return NextResponse.json(res);
  } catch (e: any) {
    const s = strategyById(fallbackPick(req, retrieval.results))!;
    const res: StrategyResponse = {
      strategy: { id: s.id, name: s.name },
      reason: "Rule-based: top match for your habits and the score.",
      lines: fallbackLines(req, s.name),
      source: "fallback",
      ms: Date.now() - t0,
      retrieval: { ...retrieval, query },
      error: String(e?.message ?? e).slice(0, 200),
    };
    return NextResponse.json(res);
  }
}
