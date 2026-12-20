# Sweet Showdown

Match-3 levels designed by an AI **Puzzle Master** that learns how you play and builds each level to beat you. Runs entirely in the browser with no API keys.

## Run locally

```bash
npm install
npm run dev     # http://localhost:3000
```

Deploy: import the repo into Vercel. No environment variables needed.

## Game

- Swipe (or tap-tap) neighbouring sweets to match 3+. Match 4 for a striped sweet, 5 for a rainbow bomb.
- Each level has goals (e.g. collect 15 hearts) and a move limit. Leftover moves give bonus points; up to 3 stars.
- 3 lives (failing a level costs one), endless levels that get harder, best score, retry, boosters and hints.

## How the AI works

| Part | File | What it does |
|---|---|---|
| Player model | `lib/memory.ts` | Tracks skill (a rating that moves by result minus prediction, like chess Elo) and habits: slowest goal colour, wasted moves, combos, specials, streaks. |
| Retrieval | `lib/recipes.ts` | 8 level recipes. The player profile is matched to recipe descriptions with TF-IDF keyword scoring; the top 3 are used. |
| Simulation-based generation | `lib/director.ts` | Builds 3 variants of each retrieved recipe and play-tests each one 8 times with a bot whose mistake rate matches the player's skill. Picks the variant whose predicted win chance is closest to the target (easier after losses, harder on streaks). |
| Hints | `lib/director.ts` `pickMove` | The same move engine, with no mistakes and full chain-reaction lookahead, suggests the best move. |

The ⚙️ button shows the full design report for the current level: player model, retrieved recipes, every tested variant and its predicted win chance.

Earlier versions (Last Door, the rival duel with Gemini) are kept in `archive/`.
