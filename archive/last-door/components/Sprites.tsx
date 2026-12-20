// Cartoon sprites: thick dark outlines, flat fills, a white shine. All inline SVG so they scale crisply.
const INK = "#1b2a2f";

export function Heart({ full = true }: { full?: boolean }) {
  return (
    <svg viewBox="0 0 32 30" className="heart-svg" aria-hidden>
      <path
        d="M16 28 C 4 19, 1 13, 3 8 C 5 3, 12 2, 16 8 C 20 2, 27 3, 29 8 C 31 13, 28 19, 16 28 Z"
        fill={full ? "#ff4f5e" : "#2c3d44"}
        stroke={INK}
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
      {full && <path d="M8 9 C 9 6.5, 12 6.5, 13 8.5" stroke="#fff" strokeWidth="2.4" fill="none" strokeLinecap="round" opacity="0.85" />}
    </svg>
  );
}

export function PlayerSprite({ hidden }: { hidden?: boolean }) {
  if (hidden)
    return (
      <svg viewBox="0 0 40 40" className="sprite peek" aria-hidden>
        <ellipse cx="14" cy="20" rx="5" ry="6" fill="#fff" stroke={INK} strokeWidth="2" />
        <ellipse cx="26" cy="20" rx="5" ry="6" fill="#fff" stroke={INK} strokeWidth="2" />
        <circle cx="15" cy="21" r="2.4" fill={INK} />
        <circle cx="27" cy="21" r="2.4" fill={INK} />
      </svg>
    );
  return (
    <svg viewBox="0 0 40 40" className="sprite player-sprite" aria-hidden>
      <ellipse cx="20" cy="37" rx="11" ry="2.5" fill="#000" opacity="0.3" />
      {/* fluffy body */}
      <path
        d="M10 22 C 6 21, 6 15, 10 14 C 10 9, 16 7, 19 10 C 22 6, 29 8, 29 13 C 34 13, 35 20, 31 22 C 33 27, 28 31, 24 29 C 21 33, 14 32, 13 28 C 8 29, 6 24, 10 22 Z"
        fill="#f6eedd"
        stroke={INK}
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <ellipse cx="20" cy="21" rx="7.5" ry="6.5" fill="#f9c9b6" stroke={INK} strokeWidth="2.2" />
      <ellipse cx="17" cy="20" rx="2.6" ry="3.2" fill="#fff" stroke={INK} strokeWidth="1.4" />
      <ellipse cx="23" cy="20" rx="2.6" ry="3.2" fill="#fff" stroke={INK} strokeWidth="1.4" />
      <circle cx="17.6" cy="20.6" r="1.4" fill={INK} />
      <circle cx="23.6" cy="20.6" r="1.4" fill={INK} />
      <path d="M18.5 24.5 Q 20 25.6 21.5 24.5" stroke={INK} strokeWidth="1.5" fill="none" strokeLinecap="round" />
      <path d="M13 13 Q 14.5 11 17 11.5" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" />
    </svg>
  );
}

export function KillerSprite({ color, stunned }: { color: string; stunned?: boolean }) {
  return (
    <svg viewBox="0 0 40 40" className="sprite killer-sprite" aria-hidden>
      <ellipse cx="20" cy="37" rx="11" ry="2.5" fill="#000" opacity="0.35" />
      {/* hooded body */}
      <path d="M8 35 C 7 20, 10 6, 20 5 C 30 6, 33 20, 32 35 Z" fill={color} stroke={INK} strokeWidth="2.6" strokeLinejoin="round" />
      {/* mask */}
      <ellipse cx="20" cy="18" rx="8.5" ry="9" fill="#efe7d6" stroke={INK} strokeWidth="2.2" />
      {stunned ? (
        <>
          <path d="M14 15 l4 4 M18 15 l-4 4 M22 15 l4 4 M26 15 l-4 4" stroke={INK} strokeWidth="2" strokeLinecap="round" />
          <path d="M16 24 Q 18 22 20 24 T 24 24" stroke={INK} strokeWidth="1.8" fill="none" strokeLinecap="round" />
        </>
      ) : (
        <>
          <path d="M13.5 13.5 L 18.5 15.5 M26.5 13.5 L 21.5 15.5" stroke={INK} strokeWidth="2.2" strokeLinecap="round" />
          <ellipse cx="16.5" cy="18" rx="2.2" ry="2.6" fill={INK} />
          <ellipse cx="23.5" cy="18" rx="2.2" ry="2.6" fill={INK} />
          <circle cx="17" cy="17.4" r="0.8" fill="#ff5c5c" />
          <circle cx="24" cy="17.4" r="0.8" fill="#ff5c5c" />
          <path d="M15.5 23.5 Q 20 26.5 24.5 23.5" stroke={INK} strokeWidth="1.8" fill="none" strokeLinecap="round" />
          <path d="M17 24.4 v1.5 M20 25.2 v1.6 M23 24.4 v1.5" stroke={INK} strokeWidth="1.2" />
        </>
      )}
      <path d="M12 12 Q 14 8 18 7.5" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" opacity="0.6" />
    </svg>
  );
}

export function SpotSprite() {
  return (
    <svg viewBox="0 0 40 40" className="sprite spot-sprite" aria-hidden>
      <rect x="8" y="5" width="24" height="31" rx="3" fill="#8a5a3b" stroke={INK} strokeWidth="2.4" />
      <line x1="20" y1="7" x2="20" y2="34" stroke={INK} strokeWidth="2" />
      <circle cx="17" cy="21" r="1.4" fill="#f5c451" />
      <circle cx="23" cy="21" r="1.4" fill="#f5c451" />
      <path d="M11 9 v8" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" opacity="0.4" />
    </svg>
  );
}

export function DoorSprite({ open }: { open?: boolean }) {
  return (
    <svg viewBox="0 0 40 40" className="sprite" aria-hidden>
      <path d="M9 37 V 9 Q 20 1 31 9 V 37 Z" fill={open ? "#5fd38d" : "#a23b3b"} stroke={INK} strokeWidth="2.6" strokeLinejoin="round" />
      <circle cx="26" cy="23" r="2" fill="#f5c451" stroke={INK} strokeWidth="1.2" />
      {!open && <rect x="16" y="20" width="8" height="7" rx="1.5" fill="#f5c451" stroke={INK} strokeWidth="1.6" />}
      <path d="M13 12 Q 16 8 20 7.5" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" opacity="0.5" />
    </svg>
  );
}
