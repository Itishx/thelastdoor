// Headless balance test: a simple bot plays many nights against the rule-based planner.
// Run: npm run simulate
import { applyPlan, newNight, step, type Action } from "../lib/engine";
import { HOUSE, path } from "../lib/map";
import { applyEvents, emptyMemory, summarize } from "../lib/memory";
import { fallbackPlan, type PlanRequest } from "../lib/planner";
import { lexicalRetrieve } from "../lib/tactics";

const GAMES = Number(process.argv[2] ?? 200);
let mem = emptyMemory();
const results: Record<string, { cleared: number; dead: number; stuck: number; turns: number; hits: number }> = {};

for (let night = 1; night <= 3; night++) {
  const r = (results[`night ${night}`] = { cleared: 0, dead: 0, stuck: 0, turns: 0, hits: 0 });
  for (let g = 0; g < GAMES; g++) {
    let s = newNight(night, 3);
    const plan = () => {
      const profile = summarize(mem);
      const req: PlanRequest = {
        night,
        killers: s.killers.map((k) => ({ id: k.id, name: k.name, room: "", state: k.state })),
        profile,
        keyRoom: s.player.hasKey ? null : s.keyRoom,
        playerHasKey: s.player.hasKey,
        lastSeenRoom: s.lastSeenRoom,
        reason: "sim",
      };
      s = applyPlan(s, fallbackPlan(req, lexicalRetrieve(profile.text)));
    };
    plan();
    let n = 0;
    while (s.status === "playing" && n++ < 500) {
      const goal = s.player.hasKey ? HOUSE.exit : s.items.key!;
      const chased = s.killers.some((k) => k.state === "chase");
      const onSpot = HOUSE.grid[s.player.pos.r][s.player.pos.c] === "h";
      const next = path(s.player.pos, goal, { exitOpen: s.player.hasKey })[0];
      let action: Action;
      if (chased && onSpot && !s.player.hidden && Math.random() < 0.5) action = { type: "hide" };
      else if (s.player.hidden && Math.random() < 0.8) action = { type: "wait" };
      else if (s.player.hasBat && chased && Math.random() < 0.5) action = { type: "swing" };
      else action = next ? { type: "move", to: next } : { type: "wait" };
      let res = step(s, action);
      if (!res.acted) res = step(s, { type: "wait" });
      s = res.state;
      mem = applyEvents(mem, res.events);
      if (res.replan || s.turn % 15 === 0) plan();
    }
    if (s.status === "cleared") r.cleared++;
    else if (s.status === "dead") r.dead++;
    else r.stuck++;
    r.turns += s.stats.turns;
    r.hits += s.stats.hits;
  }
  r.turns = Math.round(r.turns / GAMES);
  r.hits = +(r.hits / GAMES).toFixed(2);
}
console.table(results);
console.log("\nLearned profile:", summarize(mem).text);
