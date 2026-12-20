import Link from "next/link";
import DemoBoard from "@/components/DemoBoard";
import { Sweet, SweetDefs } from "@/components/Sweets";
import { BOMB } from "@/lib/board";
import { RECIPES } from "@/lib/recipes";

const RECIPE_ICON: Record<string, number> = {
  classic_mix: 0,
  warm_up: 3,
  weak_spot: 1,
  tight_moves: 5,
  combo_garden: 4,
  rainbow_rush: 2,
  specials_trial: 0,
  big_haul: 1,
};

// Short, plain-English versions of the recipe library for the website.
const RECIPE_PLAIN: Record<string, string> = {
  classic_mix: "A balanced first level while it gets to know you.",
  warm_up: "Lost a few in a row? A gentler level to get you back on track.",
  weak_spot: "Full of the sweet colour you're slowest at collecting.",
  tight_moves: "Fewer moves, for players who waste them on tiny matches.",
  combo_garden: "Fewer colours, so chain reactions happen more. Learn combos here.",
  rainbow_rush: "Three goals at once, for players who only chase one colour.",
  specials_trial: "Goals too big for small matches. You'll need striped sweets and bombs.",
  big_haul: "One huge goal, for players on a winning streak.",
};

const CANDIDATES = [
  { name: "Weak spot · 19 moves", win: 38 },
  { name: "Weak spot · 22 moves", win: 63 },
  { name: "Weak spot · 25 moves", win: 88 },
  { name: "Tight moves · 15 moves", win: 25 },
  { name: "Tight moves · 18 moves", win: 50 },
];
const TARGET = 65;
const chosen = CANDIDATES.reduce((best, c, i) => (Math.abs(c.win - TARGET) < Math.abs(CANDIDATES[best].win - TARGET) ? i : best), 0);

export default function Home() {
  return (
    <div className="site">
      <SweetDefs />
      <div className="site-bg" aria-hidden>
        <i className="cloud c1" /><i className="cloud c2" /><i className="cloud c3" />
        <i className="hill h1" /><i className="hill h2" /><i className="hill h3" />
      </div>

      {/* ---------- NAV ---------- */}
      <header className="nav">
        <div className="nav-inner glass">
          <Link href="/" className="brand">
            <span className="brand-mark"><Sweet cell={{ t: BOMB, sp: 0 }} /></span>
            <span>Sweet Showdown</span>
          </Link>
          <nav className="nav-links" aria-label="Sections">
            <a href="#modes">Modes</a>
            <a href="#how">How it works</a>
            <a href="#ai">The AI</a>
            <a href="#levels">Levels</a>
          </nav>
          <Link href="/play" className="nav-play">Play</Link>
        </div>
      </header>

      <main>
        {/* ---------- HERO ---------- */}
        <section className="hero">
          <div className="hero-text">
            <p className="eyebrow">A match-3 game with a brain</p>
            <h1>
              The sweet game <span>that plays back.</span>
            </h1>
            <p className="lead">
              Take turns with <b>AI rivals</b> on one shared board, challenge a friend on the same phone, or take on levels the <b>Puzzle Master</b> designs around your weak spots.
            </p>
            <div className="hero-ctas">
              <Link href="/play" className="btn-candy">Play free</Link>
              <a href="#ai" className="btn-glass">How the AI works</a>
            </div>
            <ul className="hero-badges">
              <li>No download</li>
              <li>Works on any phone</li>
              <li>Free, no sign-up</li>
            </ul>
          </div>

          <div className="hero-device">
            <span className="float f1"><Sweet cell={{ t: 0, sp: 0 }} /></span>
            <span className="float f2"><Sweet cell={{ t: 1, sp: 0 }} /></span>
            <span className="float f3"><Sweet cell={{ t: 4, sp: 0 }} /></span>
            <span className="float f4"><Sweet cell={{ t: 2, sp: 1 }} /></span>
            <div className="device glass">
              <div className="device-bar">
                <div className="d-moves"><small>Moves</small><b>18</b></div>
                <div className="d-goals">
                  <span><i><Sweet cell={{ t: 0, sp: 0 }} /></i>12</span>
                  <span><i><Sweet cell={{ t: 1, sp: 0 }} /></i>7</span>
                </div>
                <div className="d-score"><small>Score</small><b>4,280</b></div>
              </div>
              <div className="device-talk">
                <span>🎩</span>
                <p>You&apos;re slow at hearts, so this level is full of them.</p>
              </div>
              <DemoBoard />
            </div>
          </div>
        </section>

        {/* ---------- MODES ---------- */}
        <section id="modes" className="section">
          <p className="eyebrow center">Three ways to play</p>
          <h2 className="section-title">Pick your opponent</h2>
          <div className="mode-grid">
            <article className="glass mode-tile main">
              <span className="mode-emoji" style={{ background: "#ffb020" }}>🐱</span>
              <small>Human vs AI</small>
              <h3>Duel vs AI</h3>
              <p>You and an AI rival take turns on the same board, so every move changes what the other can do. Play a <b>Score Duel</b> (most points wins) or a <b>Candy Race</b> (first to collect the target candies wins). Beat Chef Nougat, Madame Fudge, then The Sugar Baron.</p>
            </article>
            <article className="glass mode-tile">
              <span className="mode-emoji" style={{ background: "#3ddc97" }}>🤝</span>
              <small>Human vs human</small>
              <h3>Pass &amp; Play</h3>
              <p>Two players, one phone. Take turns on the same board and pass the phone after every move. Score Duel or Candy Race, 12 moves each.</p>
            </article>
            <article className="glass mode-tile">
              <span className="mode-emoji" style={{ background: "#ffd56b" }}>🎩</span>
              <small>AI-designed levels</small>
              <h3>Adventure</h3>
              <p>Collect goals before your moves run out, on levels the Puzzle Master builds just for you and test-plays before you see them.</p>
            </article>
          </div>
        </section>

        {/* ---------- TWO WAYS TO WIN ---------- */}
        <section id="types" className="section">
          <p className="eyebrow center">Duel and Pass &amp; Play</p>
          <h2 className="section-title">Two ways to win a duel</h2>
          <p className="section-lead">Before every duel, against the AI or a friend, choose how it&apos;s won. Same shared board, same turns, a different race.</p>
          <div className="types">
            <article className="glass type-card">
              <div className="type-art score">
                <div><span>🙂</span><b>1,240</b><small>You</small></div>
                <em>VS</em>
                <div><span>🐱</span><b>980</b><small>Rival</small></div>
              </div>
              <small className="type-tag">⭐ Score Duel</small>
              <h3>Most points wins</h3>
              <p>Match any sweets you like. Bigger matches, chain reactions and special sweets score more. When both sides run out of moves, the higher score wins.</p>
            </article>
            <article className="glass type-card">
              <div className="type-art race">
                <div>
                  <small>You</small>
                  <span className="race-row"><i><Sweet cell={{ t: 0, sp: 0 }} /></i>3<i><Sweet cell={{ t: 1, sp: 0 }} /></i>✓</span>
                </div>
                <em>VS</em>
                <div>
                  <small>Rival</small>
                  <span className="race-row"><i><Sweet cell={{ t: 0, sp: 0 }} /></i>6<i><Sweet cell={{ t: 1, sp: 0 }} /></i>2</span>
                </div>
              </div>
              <small className="type-tag">🍬 Candy Race</small>
              <h3>First to the candies wins</h3>
              <p>You both get the same targets, like 10 hearts and 10 stars. Whoever collects them all first wins on the spot. The AI rival chases the same candies and tries not to leave you an easy match.</p>
            </article>
          </div>
        </section>

        {/* ---------- HOW IT WORKS ---------- */}
        <section id="how" className="section">
          <p className="eyebrow center">How the game works</p>
          <h2 className="section-title">Easy to learn. Hard to master.</h2>
          <div className="steps">
            <article className="step glass">
              <div className="step-art swipe">
                <span><Sweet cell={{ t: 3, sp: 0 }} /></span>
                <span className="arrow">⇄</span>
                <span><Sweet cell={{ t: 5, sp: 0 }} /></span>
              </div>
              <h3>Swipe to match</h3>
              <p>Swap two sweets next to each other to line up three or more of the same kind. They pop, and new sweets fall in.</p>
            </article>
            <article className="step glass">
              <div className="step-art goals">
                <span><Sweet cell={{ t: 0, sp: 0 }} /><b>15</b></span>
                <span><Sweet cell={{ t: 1, sp: 0 }} /><b>10</b></span>
                <span className="moves"><b>20</b><small>moves</small></span>
              </div>
              <h3>Outscore or hit goals</h3>
              <p>In a duel, score more than your opponent before the moves run out. In Adventure, collect the goal sweets in time. Leftover moves become bonus points.</p>
            </article>
            <article className="step glass">
              <div className="step-art specials">
                <span><Sweet cell={{ t: 4, sp: 1 }} /></span>
                <span><Sweet cell={{ t: BOMB, sp: 0 }} /></span>
              </div>
              <h3>Make power sweets</h3>
              <p>Match four for a <b>striped sweet</b> that clears a whole line. Match five for a <b>rainbow bomb</b> that clears every sweet of one colour.</p>
            </article>
          </div>
          <div className="facts glass">
            <div><b>❤️ 3 lives</b><span>Fail a level, lose a life</span></div>
            <div><b>⭐ 3 stars</b><span>Score high to earn them all</span></div>
            <div><b>🔨 Boosters</b><span>Hammer, shuffle, striped and bomb makers</span></div>
            <div><b>💡 Hints</b><span>Stuck? It shows you the best move</span></div>
          </div>
        </section>

        {/* ---------- THE AI ---------- */}
        <section id="ai" className="section">
          <p className="eyebrow center">What the AI does</p>
          <h2 className="section-title">Two AIs, two jobs</h2>
          <div className="ai-duo">
            <div className="glass ai-duo-card">
              <span className="mode-emoji" style={{ background: "#ffb020" }}>🐱</span>
              <div>
                <h3>The rivals play against you</h3>
                <p>On its turn, a rival tests every possible swap on the board, including the chain reactions that follow. Harder rivals also check what each move would leave for you, and block your best combo. They remember your habits (say, always playing the left side) and pick a strategy from a playbook to exploit them.</p>
              </div>
            </div>
            <div className="glass ai-duo-card">
              <span className="mode-emoji" style={{ background: "#ffd56b" }}>🎩</span>
              <div>
                <h3>The Puzzle Master designs for you</h3>
                <p>In Adventure, it builds every level around your weak spots. Here is what happens in the few seconds of &quot;Designing level…&quot;:</p>
              </div>
            </div>
          </div>

          <div className="ai-grid">
            <ol className="ai-steps">
              <li className="glass">
                <span className="num">1</span>
                <div>
                  <h3>It watches how you play</h3>
                  <p>Which sweet colour you&apos;re slowest at, whether you waste moves, whether you make combos, and whether you&apos;re winning or losing. It sums this up as a <b>skill rating</b> from 0 to 100.</p>
                </div>
              </li>
              <li className="glass">
                <span className="num">2</span>
                <div>
                  <h3>It picks level ideas that target you</h3>
                  <p>From a library of level recipes, it chooses the three that best match your habits. Slow at hearts? You&apos;ll get a level full of hearts.</p>
                </div>
              </li>
              <li className="glass">
                <span className="num">3</span>
                <div>
                  <h3>It test-plays them first</h3>
                  <p>It builds nine versions and has a robot that plays <b>like you</b> try each one eight times: 72 practice games in a few seconds.</p>
                </div>
              </li>
              <li className="glass">
                <span className="num">4</span>
                <div>
                  <h3>It hands you the fairest challenge</h3>
                  <p>It picks the version you&apos;d win about two times out of three. Hard enough to be exciting, easy enough to stay fun. Win a lot and it gets tougher. Lose twice and it eases off.</p>
                </div>
              </li>
            </ol>

            <figure className="report glass">
              <figcaption>
                <b>Design report</b>
                <span>Example: what the AI tested for level 4</span>
              </figcaption>
              <div className="report-target"><span>Target win chance</span><b>{TARGET}%</b></div>
              <div className="report-rows">
                {CANDIDATES.map((c, i) => (
                  <div key={c.name} className={`report-row${i === chosen ? " chosen" : ""}`}>
                    <span className="r-name">{c.name}</span>
                    <span className="r-bar">
                      <i style={{ width: `${c.win}%` }} />
                      <em style={{ left: `${TARGET}%` }} />
                    </span>
                    <b>{c.win}%</b>
                  </div>
                ))}
              </div>
              <p className="report-note">✓ Picked <b>{CANDIDATES[chosen].name}</b>: closest to the target.</p>
            </figure>
          </div>

          <div className="plain glass">
            <span className="plain-icon">💬</span>
            <p>
              <b>In one sentence:</b> the rivals out-think you on the board, and the Puzzle Master learns how you play and practises every level against a copy of you, so each challenge is tough but winnable.
            </p>
          </div>
          <p className="section-foot">You can watch all of this in the game: tap ⚙️ in a duel to see the rival&apos;s strategy, or in Adventure to see every level version it tested.</p>
        </section>

        {/* ---------- LEVEL RECIPES ---------- */}
        <section id="levels" className="section">
          <p className="eyebrow center">The recipe book</p>
          <h2 className="section-title">Eight ways to test you</h2>
          <p className="section-lead">The Puzzle Master chooses from these level styles based on what it has learned about you.</p>
          <div className="recipes">
            {RECIPES.map((r) => (
              <article key={r.id} className="recipe glass">
                <span className="recipe-icon"><Sweet cell={{ t: RECIPE_ICON[r.id] ?? 0, sp: r.id === "specials_trial" ? 1 : 0 }} /></span>
                <h3>{r.name}</h3>
                <p>{RECIPE_PLAIN[r.id] ?? r.text}</p>
              </article>
            ))}
          </div>
        </section>

        {/* ---------- CTA ---------- */}
        <section className="final glass">
          <div className="final-sweets" aria-hidden>
            <Sweet cell={{ t: 0, sp: 0 }} />
            <Sweet cell={{ t: BOMB, sp: 0 }} />
            <Sweet cell={{ t: 1, sp: 0 }} />
          </div>
          <h2>Think you can beat them?</h2>
          <p>It&apos;s free and runs in your browser. Grab your phone, or a friend, and start swiping.</p>
          <Link href="/play" className="btn-candy big">Play now</Link>
        </section>
      </main>

      <footer className="footer">
        <span>Sweet Showdown · built for the Mesa School of Business AI Hackathon, December 2026</span>
        <span>All the AI runs on your device. No account, no data leaves your browser except anonymous game stats.</span>
      </footer>
    </div>
  );
}
