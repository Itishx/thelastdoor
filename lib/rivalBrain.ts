// The duel rival's planner, running locally (no API key needed).
// 1) Retrieve: match the player's profile + the score situation to the strategy playbook.
// 2) Plan: pick a strategy (score rules can override: protect a lead, gamble when behind).
// 3) Voice: lines in the rival's character, mentioning a habit it has noticed.
// The same shape as the Gemini version in archive/duel-version, so Gemini can be plugged back in later.
import { keywordRetrieve, strategyById } from "./playbook";
import type { Rival } from "./rivals";

export type Lines = { start: string; playerCombo: string; playerSmall: string; aiCombo: string; aiBlock: string; timeout: string };

export type RivalPlan = {
  strategy: { id: string; name: string };
  reason: string;
  lines: Lines;
  retrieval: { query: string; results: { id: string; name: string; score: number }[] };
};

/** "Chases big combos" -> "chase big combos", so it reads after "you". */
function asYou(chip: string) {
  const w = chip.toLowerCase().split(" ");
  const i = w[0] === "rarely" ? 1 : 0;
  if (w[0] === "slow") return `are ${w.join(" ")}`;
  if (w[i]?.endsWith("sses")) w[i] = w[i].slice(0, -2);
  else if (w[i]?.endsWith("s")) w[i] = w[i].slice(0, -1);
  return w.join(" ");
}

const VOICE: Record<string, Omit<Lines, "start"> & { start: (habit: string | null, strat: string) => string }> = {
  nougat: {
    start: (h) => (h ? `Meow! I hear you're the type who ${h.toLowerCase()}. Let's play!` : "A new challenger! Let's see what you've got."),
    playerCombo: "Hey! That combo was MY idea!",
    playerSmall: "Tiny match! Are you scared of me?",
    aiCombo: "Purrfect! Did you see that chain?",
    aiBlock: "Oops, did I just ruin your combo? Hehe.",
    timeout: "Too slow! My turn, my turn!",
  },
  fudge: {
    start: (h, s) => (h ? `Good evening. I have noted that you ${asYou(h)}. I shall ${s.toLowerCase()}.` : "Good evening. Shall we begin?"),
    playerCombo: "A respectable combination. It will not happen twice.",
    playerSmall: "A modest move. How cautious of you.",
    aiCombo: "A chain reaction, precisely as calculated.",
    aiBlock: "I could have scored more. I preferred to deny you that combo.",
    timeout: "Time waits for no one, dear.",
  },
  baron: {
    start: (h, s) => (h ? `I've studied you. You ${asYou(h)}. Tonight's plan: ${s.toLowerCase()}.` : "So you made it to me. Impressive. Briefly."),
    playerCombo: "Enjoy it. I've already planned around it.",
    playerSmall: "Playing small. Exactly what my notes predicted.",
    aiCombo: "Cascades are just compound interest.",
    aiBlock: "That combo you were saving? Gone.",
    timeout: "Hesitation is expensive.",
  },
};

export function planRival(
  rival: Rival,
  profile: { text: string; chips: string[]; known: boolean },
  state: { phase: "start" | "halftime"; me: number; ai: number; movesLeft: number }
): RivalPlan {
  const situation =
    state.phase === "start"
      ? "The duel is starting."
      : state.ai - state.me > 120 && state.movesLeft <= 6
        ? "The rival is ahead with few moves left, protect the lead."
        : state.me - state.ai > 120
          ? "The rival is behind on points, take risks for a big swing."
          : "The score is close.";
  const query = `${profile.text} ${situation}`;
  const results = keywordRetrieve(query, 4);
  let id = results[0]?.id ?? "greedy_feast";
  if (state.phase === "halftime" && state.ai - state.me > 120 && state.movesLeft <= 6) id = "lockdown";
  if (state.phase === "halftime" && state.me - state.ai > 120) id = "comeback";
  if (!profile.known && state.phase === "start") id = "greedy_feast";
  const s = strategyById(id)!;
  const v = VOICE[rival.id] ?? VOICE.nougat;
  const habit = profile.known ? profile.chips[0] ?? null : null;
  return {
    strategy: { id: s.id, name: s.name },
    reason: profile.known ? `Best match for your habits: ${profile.chips.slice(0, 2).join(", ").toLowerCase()}.` : "No habits known yet, so it plays for points.",
    lines: { ...v, start: v.start(habit, s.name) },
    retrieval: { query, results },
  };
}

export function coachTips(stats: { missed: number; missedSides: Record<string, number>; specialsMade: number; aiBlocks: number; timeouts: number }) {
  const tips: string[] = [];
  const side = Object.entries(stats.missedSides).sort((x, y) => y[1] - x[1])[0];
  if (stats.missed) tips.push(`You missed the best move ${stats.missed} ${stats.missed === 1 ? "time" : "times"}${side ? `, mostly on the ${side[0]} side` : ""}. Scan the whole board first.`);
  if (!stats.specialsMade) tips.push("Try matching 4 or 5 in a row. Special sweets clear whole lines and colours.");
  else tips.push(`You made ${stats.specialsMade} special ${stats.specialsMade === 1 ? "sweet" : "sweets"}. Use them before the rival breaks them up.`);
  if (stats.aiBlocks) tips.push(`The rival blocked your best setup ${stats.aiBlocks} ${stats.aiBlocks === 1 ? "time" : "times"}. Don't leave a combo one swap away on its turn.`);
  if (stats.timeouts) tips.push(`You ran out of time ${stats.timeouts === 1 ? "once" : `${stats.timeouts} times`}. A quick small match beats losing a turn.`);
  while (tips.length < 3) tips.push("Matches near the bottom drop new sweets and can set off free chain reactions.");
  return tips.slice(0, 3);
}
