// The Puzzle Master's recipe library: level designs it retrieves to match the player's habits.
import type { Profile } from "./memory";

export const COLOR_NAMES = ["heart", "star", "gem", "gumdrop", "donut", "caramel"];

export type Shape = { colors: number; goals: number; size: number; moves: number; weak?: boolean };

export type Recipe = {
  id: string;
  name: string;
  text: string; // what retrieval matches against
  shape: Shape; // base layout before difficulty scaling
  why: (p: Profile) => string; // the Puzzle Master's one-line explanation
};

const weakName = (p: Profile) => (p.weakColor !== null ? COLOR_NAMES[p.weakColor] : "tricky");

export const RECIPES: Recipe[] = [
  {
    id: "classic_mix",
    name: "Classic mix",
    text: "Balanced default level with two goal colours. Best for a new player when little is known yet.",
    shape: { colors: 6, goals: 2, size: 14, moves: 22 },
    why: () => "I don't know you yet, so let's start with something classic.",
  },
  {
    id: "warm_up",
    name: "Warm-up",
    text: "A gentle level with five colours, one goal and plenty of moves. For a struggling player on a losing streak who needs to rebuild confidence.",
    shape: { colors: 5, goals: 1, size: 14, moves: 22 },
    why: () => "You've had a rough run. Here's a gentler one. Don't get used to it.",
  },
  {
    id: "weak_spot",
    name: "Weak spot",
    text: "Targets the goal colour the player collects slowest. A bigger goal in their weak spot colour so they have to practise it.",
    shape: { colors: 6, goals: 2, size: 14, moves: 22, weak: true },
    why: (p) => `You're slow at collecting ${weakName(p)}s, so this level is full of ${weakName(p)} goals.`,
  },
  {
    id: "tight_moves",
    name: "Tight moves",
    text: "Few moves and smaller goals, so every move must count. For players who waste moves on small matches, or who win easily with moves left over.",
    shape: { colors: 6, goals: 2, size: 11, moves: 15 },
    why: () => "You keep wasting moves, so I've taken some away. Make each one count.",
  },
  {
    id: "combo_garden",
    name: "Combo garden",
    text: "Only five colours, so chains and cascades happen often, with one big goal. Teaches combos to players who rarely make chains or combos.",
    shape: { colors: 5, goals: 1, size: 30, moves: 20 },
    why: () => "You rarely chain combos. Fewer colours here, so let's see some chain reactions.",
  },
  {
    id: "rainbow_rush",
    name: "Rainbow rush",
    text: "Three different goal colours at once. For players who focus on one colour and ignore the other goal colours.",
    shape: { colors: 6, goals: 3, size: 9, moves: 24 },
    why: () => "You tunnel-vision on one colour. Three goals this time, so keep an eye on all of them.",
  },
  {
    id: "specials_trial",
    name: "Specials trial",
    text: "Goals too big to finish with small matches alone, so the player needs striped sweets and bombs. For players who rarely make special sweets.",
    shape: { colors: 6, goals: 2, size: 20, moves: 20 },
    why: () => "Small matches won't cut it here. You'll need striped sweets and bombs.",
  },
  {
    id: "big_haul",
    name: "Big haul",
    text: "One huge goal with a tough count. A harder challenge for an efficient player on a win streak who wins easily.",
    shape: { colors: 6, goals: 1, size: 28, moves: 21 },
    why: () => "You're on a roll, so here's a big one. Let's see if the streak survives.",
  },
];

export const recipeById = (id: string) => RECIPES.find((r) => r.id === id);

// ---------- Retrieval: TF-IDF style keyword match between the player profile and recipe texts ----------
const STOP = new Set("the a an and or to of in on at is are they their them who when with for it as by be from this that so so".split(" "));
const tokens = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w))
    .map((w) => w.replace(/(ing|es|s)$/, ""));

export function retrieveRecipes(query: string, k = 3) {
  const docs = RECIPES.map((r) => ({ r, t: tokens(`${r.name} ${r.text}`) }));
  const df = new Map<string, number>();
  docs.forEach((d) => new Set(d.t).forEach((w) => df.set(w, (df.get(w) ?? 0) + 1)));
  const q = tokens(query);
  return docs
    .map(({ r, t }) => {
      let score = 0;
      for (const w of q) {
        const tf = t.filter((x) => x === w).length;
        if (tf) score += (tf / (tf + 1.2)) * Math.log(1 + RECIPES.length / (df.get(w) ?? 1));
      }
      return { id: r.id, name: r.name, score: +score.toFixed(2) };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}
