// The rival's strategy playbook. These are the documents retrieved with RAG.
// Each strategy is a set of weights for the move engine, so a choice made by Gemini changes how the rival really plays.

export type Weights = {
  own: number; // points the move scores
  reply: number; // penalty for the best move it leaves the player
  special: number; // bonus for creating special sweets
  bottom: number; // bonus for moves low on the board (more cascades); negative prefers the top
  zone: number; // bonus for moves in the player's favourite side of the board
  bomb: number; // bonus for using a colour bomb right away
};

export type Strategy = { id: string; name: string; text: string; w: Weights };

const W = (p: Partial<Weights>): Weights => ({ own: 1, reply: 0, special: 0, bottom: 0, zone: 0, bomb: 0, ...p });

export const PLAYBOOK: Strategy[] = [
  {
    id: "greedy_feast",
    name: "Take the biggest match",
    text: "Always take the move that scores the most points right now. Good against new or unknown players and against slow, careful players who do not punish open boards.",
    w: W({ own: 1 }),
  },
  {
    id: "deny_combos",
    name: "Block their best move",
    text: "The player chases big combos and long chains. Before moving, check which combo you would leave them and pick a move that destroys their best setup, even if it scores a little less.",
    w: W({ own: 1, reply: 0.9 }),
  },
  {
    id: "special_factory",
    name: "Build special sweets",
    text: "Prefer matches of four and five that create striped sweets and colour bombs. Strong when the player rarely makes specials and plays small three-matches.",
    w: W({ own: 0.8, special: 1.3 }),
  },
  {
    id: "cascade_bait",
    name: "Bottom-row cascades",
    text: "Play matches near the bottom of the board so the falling sweets trigger free chain reactions. Good when behind on points or against players who play the top of the board.",
    w: W({ own: 1, bottom: 1 }),
  },
  {
    id: "zone_steal",
    name: "Steal their favourite side",
    text: "The player keeps playing one side of the board. Clear sweets on that side first so their planned matches disappear before their turn.",
    w: W({ own: 0.8, zone: 1, reply: 0.3 }),
  },
  {
    id: "bomb_now",
    name: "Use bombs immediately",
    text: "Fire any colour bomb as soon as it appears instead of saving it. Use against players who save special sweets and colour bombs for later, so they never get the chance to use them.",
    w: W({ own: 1, bomb: 1 }),
  },
  {
    id: "lockdown",
    name: "Play it safe when ahead",
    text: "When ahead on points with few moves left, play small safe moves that leave the player nothing big. Defensive, denies combos, protects a lead.",
    w: W({ own: 0.5, reply: 1.4 }),
  },
  {
    id: "comeback",
    name: "Gamble when behind",
    text: "When behind on points late in the duel, take risks: chase specials and bottom cascades for a big swing, and ignore what is left for the player.",
    w: W({ own: 1.2, special: 0.8, bottom: 0.6 }),
  },
  {
    id: "starve_refills",
    name: "Starve the lucky refills",
    text: "Play near the top so few new sweets fall in. Keeps the board predictable against players who rely on lucky cascades and chains rather than planning.",
    w: W({ own: 0.9, bottom: -0.6, reply: 0.5 }),
  },
  {
    id: "punish_misses",
    name: "Punish missed moves",
    text: "The player often misses the best move on the board. Take the big moves they leave behind, and keep the board complicated with specials so they miss even more.",
    w: W({ own: 1.1, special: 0.5, reply: 0.3 }),
  },
];

export const strategyById = (id: string) => PLAYBOOK.find((s) => s.id === id);

// ---------- Keyword retrieval (fallback when embeddings are unavailable) ----------
const STOP = new Set("the a an and or to of in on at is are they their them who when with for it as by be from this that so even".split(" "));
const tokens = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w))
    .map((w) => w.replace(/(ing|es|s)$/, ""));

export function keywordRetrieve(query: string, k = 4) {
  const docs = PLAYBOOK.map((s) => ({ s, t: tokens(`${s.name} ${s.text}`) }));
  const df = new Map<string, number>();
  docs.forEach((d) => new Set(d.t).forEach((w) => df.set(w, (df.get(w) ?? 0) + 1)));
  const q = tokens(query);
  return docs
    .map(({ s, t }) => {
      let score = 0;
      for (const w of q) {
        const tf = t.filter((x) => x === w).length;
        if (tf) score += (tf / (tf + 1.2)) * Math.log(1 + PLAYBOOK.length / (df.get(w) ?? 1));
      }
      return { id: s.id, name: s.name, score: +score.toFixed(3) };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

export function cosine(a: number[], b: number[]) {
  let d = 0, x = 0, y = 0;
  for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; }
  return d / (Math.sqrt(x) * Math.sqrt(y) || 1);
}
