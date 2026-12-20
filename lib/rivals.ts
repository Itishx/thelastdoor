// Three rivals, one per level. Each is smarter than the last.
export type Rival = {
  id: string;
  name: string;
  emoji: string;
  color: string;
  level: number;
  blurb: string;
  personality: string;
  moves: number; // moves each side gets
  lookahead: boolean; // does it check what it leaves you?
  noise: number; // 0 = always plays its plan, 1 = sloppy
  cascades: boolean; // can it foresee chain reactions?
  mistake: number; // chance of playing a random legal move
  turnSeconds: number; // the player's turn timer
  autoHintAfter: number; // seconds idle before a free hint (0 = never)
};

export const RIVALS: Rival[] = [
  {
    id: "nougat",
    name: "Chef Nougat",
    emoji: "🐱",
    color: "#ffb020",
    level: 1,
    blurb: "Clumsy but cheeky. Great for warming up.",
    personality: "a sneaky, playful cat pastry chef who teases the player and loves showing off",
    moves: 12,
    lookahead: false,
    noise: 1,
    cascades: false,
    mistake: 0.35,
    turnSeconds: 30,
    autoHintAfter: 4,
  },
  {
    id: "fudge",
    name: "Madame Fudge",
    emoji: "🐻",
    color: "#3ddc97",
    level: 2,
    blurb: "Plans ahead. Blocks your combos.",
    personality: "a polite, calculating bear chocolatier who speaks formally and is quietly cold",
    moves: 12,
    lookahead: true,
    noise: 0.4,
    cascades: true,
    mistake: 0.12,
    turnSeconds: 22,
    autoHintAfter: 8,
  },
  {
    id: "baron",
    name: "The Sugar Baron",
    emoji: "🦊",
    color: "#7b8cff",
    level: 3,
    blurb: "Studies you. Exploits your habits.",
    personality: "a smug fox candy tycoon who has studied the player's every habit and loves proving it",
    moves: 14,
    lookahead: true,
    noise: 0.08,
    cascades: true,
    mistake: 0,
    turnSeconds: 15,
    autoHintAfter: 0,
  },
];
