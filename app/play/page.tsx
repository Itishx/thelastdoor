import type { Metadata } from "next";
import Link from "next/link";
import { Sweet, SweetDefs } from "@/components/Sweets";
import { BOMB } from "@/lib/board";

export const metadata: Metadata = { title: "Play · Sweet Showdown" };

const MODES = [
  {
    href: "/play/duel",
    tag: "Human vs AI",
    title: "Duel vs AI",
    icon: "🐱",
    color: "#ffb020",
    text: "Take turns with an AI rival on the same board. Score Duel: most points wins. Candy Race: first to collect the target candies wins. Three rivals, each smarter than the last.",
    main: true,
  },
  {
    href: "/play/pvp",
    tag: "Human vs human",
    title: "Pass & Play",
    icon: "🤝",
    color: "#3ddc97",
    text: "Two players, one phone. Take turns on the same board and pass the phone after every move. Play a Score Duel or a Candy Race.",
  },
  {
    href: "/play/adventure",
    tag: "AI-designed levels",
    title: "Adventure",
    icon: "🎩",
    color: "#ffd56b",
    text: "The Puzzle Master designs every level around your weak spots and test-plays it 72 times before you see it.",
  },
];

export default function PlayModes() {
  return (
    <div className="world">
      <SweetDefs />
      <div className="scenery" aria-hidden>
        <i className="cloud c1" /><i className="cloud c2" /><i className="cloud c3" />
        <i className="hill h1" /><i className="hill h2" /><i className="hill h3" />
        <i className="lolly l1" /><i className="lolly l2" />
      </div>
      <div className="menu">
        <div className="menu-inner">
          <h1 className="logo">Sweet<span>Showdown</span></h1>
          <p className="modes-sub">Choose how you want to play</p>
          <div className="modes">
            {MODES.map((m) => (
              <Link key={m.href} href={m.href} className={`glass mode-card${m.main ? " main" : ""}`}>
                <span className="avatar" style={{ background: m.color }}>{m.icon}</span>
                <span className="mode-text">
                  <small>{m.tag}</small>
                  <b>{m.title}</b>
                  <span>{m.text}</span>
                </span>
                <span className="mode-go" aria-hidden>›</span>
              </Link>
            ))}
          </div>
          <div className="modes-sweets" aria-hidden>
            <Sweet cell={{ t: 0, sp: 0 }} />
            <Sweet cell={{ t: BOMB, sp: 0 }} />
            <Sweet cell={{ t: 1, sp: 1 }} />
          </div>
          <a className="link" href="/">← Back to the website</a>
        </div>
      </div>
    </div>
  );
}
