// Glossy jelly sweets: our own set (heart, star, gem, gumdrop, donut, hexagon) plus specials.
import { BOMB, type Cell } from "@/lib/board";

const SWEETS = [
  { name: "strawberry heart", light: "#ff8fa8", base: "#ff2d55", dark: "#b0123a", path: "M50 86 C 18 64, 8 46, 14 30 C 20 14, 40 12, 50 28 C 60 12, 80 14, 86 30 C 92 46, 82 64, 50 86 Z" },
  { name: "lemon star", light: "#fff2a0", base: "#ffcc00", dark: "#c98a00", path: "M50 8 L61 36 L91 37 L67 56 L76 86 L50 69 L24 86 L33 56 L9 37 L39 36 Z" },
  { name: "blueberry gem", light: "#9cc8ff", base: "#2f7bff", dark: "#1546b8", path: "M50 8 L88 40 L50 92 L12 40 Z M12 40 L88 40" },
  { name: "mint gumdrop", light: "#a8f7b8", base: "#22c55e", dark: "#11803b", path: "M14 84 C 12 50, 26 16, 50 14 C 74 16, 88 50, 86 84 Q 50 92 14 84 Z" },
  { name: "grape donut", light: "#e3b6ff", base: "#a43dff", dark: "#6a17b8", path: "M50 10 A 40 40 0 1 1 49.9 10 Z M50 34 A 16 16 0 1 0 50.1 34 Z" },
  { name: "orange caramel", light: "#ffc58f", base: "#ff7a1a", dark: "#c24d00", path: "M50 8 L86 29 L86 71 L50 92 L14 71 L14 29 Z" },
];

export const sweetName = (c: Cell | null) => (!c ? "empty" : c.t === BOMB ? "rainbow bomb" : `${c.sp ? "striped " : ""}${SWEETS[c.t].name}`);

export function SweetDefs() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden>
      <defs>
        {SWEETS.map((s, i) => (
          <radialGradient key={i} id={`sw${i}`} cx="35%" cy="28%" r="80%">
            <stop offset="0" stopColor={s.light} />
            <stop offset="0.45" stopColor={s.base} />
            <stop offset="1" stopColor={s.dark} />
          </radialGradient>
        ))}
        <linearGradient id="gloss" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.85" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="orb" cx="38%" cy="30%" r="75%">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.6" stopColor="#f3e8ff" />
          <stop offset="1" stopColor="#c9b3f5" />
        </radialGradient>
        <pattern id="stripesH" width="100" height="22" patternUnits="userSpaceOnUse">
          <rect y="0" width="100" height="8" fill="#fff" opacity="0.8" />
        </pattern>
        <pattern id="stripesV" width="22" height="100" patternUnits="userSpaceOnUse">
          <rect x="0" width="8" height="100" fill="#fff" opacity="0.8" />
        </pattern>
        {SWEETS.map((s, i) => (
          <clipPath key={i} id={`clip${i}`}>
            <path d={s.path} fillRule="evenodd" />
          </clipPath>
        ))}
      </defs>
    </svg>
  );
}

export function Sweet({ cell }: { cell: Cell | null }) {
  if (!cell) return null;
  if (cell.t === BOMB) {
    const colors = ["#ff2d55", "#ffcc00", "#22c55e", "#2f7bff", "#a43dff", "#ff7a1a"];
    return (
      <svg viewBox="0 0 100 100" className="sweet bomb" aria-hidden>
        <ellipse cx="50" cy="90" rx="28" ry="5" fill="#000" opacity="0.18" />
        <circle cx="50" cy="50" r="38" fill="url(#orb)" stroke="#8b5cf6" strokeWidth="3" />
        {colors.map((c, i) => (
          <path key={i} d="M50 50 Q 62 26 50 13" stroke={c} strokeWidth="7" fill="none" strokeLinecap="round" transform={`rotate(${i * 60} 50 50)`} />
        ))}
        <circle cx="50" cy="50" r="8" fill="#fff" stroke="#8b5cf6" strokeWidth="2.5" />
        <ellipse cx="36" cy="28" rx="13" ry="7" fill="url(#gloss)" transform="rotate(-25 36 28)" />
      </svg>
    );
  }
  const s = SWEETS[cell.t];
  return (
    <svg viewBox="0 0 100 100" className="sweet" aria-hidden>
      <ellipse cx="50" cy="93" rx="30" ry="5" fill="#000" opacity="0.16" />
      <path d={s.path} fill={`url(#sw${cell.t})`} fillRule="evenodd" stroke={s.dark} strokeWidth="3" strokeLinejoin="round" />
      {cell.sp ? <rect x="0" y="0" width="100" height="100" fill={`url(#${cell.sp === 1 ? "stripesH" : "stripesV"})`} clipPath={`url(#clip${cell.t})`} /> : null}
      <ellipse cx="38" cy="32" rx="16" ry="8" fill="url(#gloss)" transform="rotate(-25 38 32)" clipPath={`url(#clip${cell.t})`} />
      <circle cx="64" cy="66" r="3.5" fill="#fff" opacity="0.5" />
    </svg>
  );
}
