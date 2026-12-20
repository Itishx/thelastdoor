"use client";

// A small self-playing board for the landing page: every few seconds a line of three pops and refills.
import { useEffect, useState } from "react";
import { BOMB, type Cell } from "@/lib/board";
import { Sweet } from "./Sweets";

const SIZE = 6;
const rand = (): Cell => ({ t: Math.floor(Math.random() * 6), sp: 0 });
const START: Cell[] = [
  0, 1, 2, 3, 4, 5,
  2, 3, 0, 5, 1, 4,
  4, 5, 1, 0, 3, 2,
  1, 0, 3, 2, 5, 4,
  3, 2, 5, 4, 0, 1,
  5, 4, 2, 1, 2, 3,
].map((t) => ({ t, sp: 0 as const }));
START[14] = { t: 1, sp: 1 };
START[27] = { t: BOMB, sp: 0 };

export default function DemoBoard() {
  const [cells, setCells] = useState<Cell[]>(START);
  const [pop, setPop] = useState<number[]>([]);
  const [drop, setDrop] = useState<number[]>([]);
  const [hint, setHint] = useState<number[]>([]);

  useEffect(() => {
    let alive = true;
    const loop = async () => {
      const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
      while (alive) {
        // pick a horizontal or vertical line of three and "match" it
        const horizontal = Math.random() < 0.5;
        const r = Math.floor(Math.random() * (horizontal ? SIZE : SIZE - 2));
        const c = Math.floor(Math.random() * (horizontal ? SIZE - 2 : SIZE));
        const line = [0, 1, 2].map((k) => (horizontal ? r * SIZE + c + k : (r + k) * SIZE + c));
        setHint(line.slice(0, 2));
        await wait(900);
        if (!alive) return;
        setHint([]);
        setPop(line);
        await wait(280);
        if (!alive) return;
        setCells((prev) => prev.map((cell, i) => (line.includes(i) ? rand() : cell)));
        setPop([]);
        setDrop(line);
        await wait(420);
        setDrop([]);
        await wait(1300);
      }
    };
    loop();
    return () => { alive = false; };
  }, []);

  return (
    <div className="demo-board" aria-hidden>
      {cells.map((cell, i) => (
        <div
          key={i}
          className={["demo-tile", (Math.floor(i / SIZE) + i) % 2 ? "odd" : "", pop.includes(i) ? "pop" : "", drop.includes(i) ? "drop" : "", hint.includes(i) ? "hint" : ""].join(" ")}
        >
          <Sweet cell={cell} />
        </div>
      ))}
    </div>
  );
}
