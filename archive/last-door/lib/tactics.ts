// The hunting-tactics library. These are the documents the planner retrieves from (RAG).
// Each tactic maps to one primitive the deterministic engine knows how to execute.

export type Primitive = "check_spots" | "sweep" | "guard" | "patrol";

export type Tactic = {
  id: string;
  name: string;
  primitive: Primitive;
  /** What the targets should be: hiding-spot names or room ids. */
  targetKind: "spots" | "rooms";
  text: string;
};

export const TACTICS: Tactic[] = [
  {
    id: "favorite_spot",
    name: "Favorite-spot check",
    primitive: "check_spots",
    targetKind: "spots",
    text: "The prey keeps hiding in the same few places. Walk straight to their most-used hiding spots and open them one by one. Best against a habitual hider who returns to a favourite closet, bed or cupboard.",
  },
  {
    id: "room_sweep",
    name: "Room sweep",
    primitive: "sweep",
    targetKind: "rooms",
    text: "Search every hiding spot inside the room where the prey hides most often. Good against hiders who like one part of the house but switch between spots inside it.",
  },
  {
    id: "exit_guard",
    name: "Guard the last door",
    primitive: "guard",
    targetKind: "rooms",
    text: "Post a killer in the foyer next to the exit door and wait. Best against runners who rush for the exit, and late in the night when the prey already has the key.",
  },
  {
    id: "key_camp",
    name: "Camp the key",
    primitive: "guard",
    targetKind: "rooms",
    text: "Stand guard in the room where the key is. Strong against players who go for the key first and early, before hiding. Forces them to wait or take a risk.",
  },
  {
    id: "route_cut",
    name: "Cut the route",
    primitive: "guard",
    targetKind: "rooms",
    text: "The prey takes the same route through the house every night. Wait in the room they pass through most so their path walks straight into you. Effective against predictable movement and repeated routes.",
  },
  {
    id: "wide_patrol",
    name: "Wide patrol",
    primitive: "patrol",
    targetKind: "rooms",
    text: "Loop through several rooms in order, looking around each. The default against a new, unknown player where there is little memory, or when the prey's habits are mixed.",
  },
  {
    id: "pincer",
    name: "Pincer",
    primitive: "patrol",
    targetKind: "rooms",
    text: "Two killers approach the prey's favourite area from opposite sides so every exit from it is covered. Use when there are two or more killers and the prey spends a lot of time in one room.",
  },
  {
    id: "item_denial",
    name: "Item denial",
    primitive: "guard",
    targetKind: "rooms",
    text: "The prey grabs the bat or the armor first. Guard the room where those weapons lie so they enter unarmed. Good against fighters who rely on stunning killers with the bat.",
  },
  {
    id: "flush_out",
    name: "Flush out",
    primitive: "sweep",
    targetKind: "rooms",
    text: "The prey has gone quiet and is probably hiding nearby. Search every hiding spot in the rooms where they were last seen. Use after losing sight of a player who hides a lot.",
  },
  {
    id: "doorway_ambush",
    name: "Doorway ambush",
    primitive: "guard",
    targetKind: "rooms",
    text: "Wait in the hallway, the chokepoint connecting the bedrooms to the rest of the house. Every route from upstairs passes through it. Good early in the night and against fast runners.",
  },
  {
    id: "dead_end_trap",
    name: "Dead-end trap",
    primitive: "sweep",
    targetKind: "rooms",
    text: "Search the dead-end rooms with only one door: bathroom, kid's room and bedroom. Panicked prey flee into rooms with no second exit and hide there. Use against players who get caught or cornered often.",
  },
  {
    id: "back_route_watch",
    name: "Back-route watch",
    primitive: "guard",
    targetKind: "rooms",
    text: "The prey escapes through the garage back route to reach the foyer. Guard the garage to cut off the sneaky path. Use when memory shows escapes through the garage.",
  },
  {
    id: "kitchen_watch",
    name: "Front-route watch",
    primitive: "guard",
    targetKind: "rooms",
    text: "The prey escapes through the kitchen to reach the foyer. Guard the kitchen, the main route to the exit. Use when memory shows escapes through the kitchen.",
  },
  {
    id: "zone_split",
    name: "Split the house",
    primitive: "patrol",
    targetKind: "rooms",
    text: "Divide the house into zones and give each killer one zone to patrol so there is no overlap. Use with several killers against a mixed or unknown player to cover maximum ground.",
  },
];

export const tacticById = (id: string) => TACTICS.find((t) => t.id === id);

// ---------- Lexical retrieval (fallback when embeddings are unavailable) ----------

const STOP = new Set("the a an and or to of in on at is are they their them who when with for it as by be from this that".split(" "));
const tokenize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w))
    .map((w) => w.replace(/(ing|ers|er|es|s)$/, ""));

export function lexicalRetrieve(query: string, k = 4) {
  const docs = TACTICS.map((t) => ({ t, toks: tokenize(t.name + " " + t.text) }));
  const df = new Map<string, number>();
  docs.forEach((d) => new Set(d.toks).forEach((w) => df.set(w, (df.get(w) ?? 0) + 1)));
  const q = tokenize(query);
  return docs
    .map(({ t, toks }) => {
      let score = 0;
      for (const w of q) {
        const tf = toks.filter((x) => x === w).length;
        if (tf) score += (tf / (tf + 1.2)) * Math.log(1 + TACTICS.length / (df.get(w) ?? 1));
      }
      return { id: t.id, name: t.name, score: +score.toFixed(3) };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

export function cosine(a: number[], b: number[]) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}
