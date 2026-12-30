import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-13",
  slug: "one-game-three-screens",
  title:
    "One Game, Three Screens: Headless Game Sessions and Dedicated Views for Desktop, Tablet, and Phone",
  dek: "How separating a headless simulation store from dedicated desktop, tablet, and phone views eliminates brittle responsive branches, protects mobile WebGL context limits, and makes gameplay refactors verifiable.",
  pillar: "browser-graphics-engineering",
  tags: "arcade, react, architecture, refactoring, mobile, canvas, webgl, testing",
  published: true,
  reading_time_minutes: 6,
  hero_image_url: null,
  created_at: new Date("2026-10-25T01:00:00.000Z"),
  updated_at: new Date("2026-12-29T23:00:00.000Z"),
  body: `
<p>Supporting desktop, tablet, and phone layouts inside a single browser game component breaks down fast because responsive conditionals multiply across input handling, HUD layout, and canvas sizing until every small tweak risks breaking another device. The cleaner architecture splits each game into one headless simulation session and three dedicated views: desktop, tablet, and phone. Selecting which view to mount becomes the only device branch, while game rules, fixed-step physics, and scoring stay completely unaware of screen geometry.</p>

<p>Across the twelve browser games in the <a href="/arcade">arcade</a>, earlier tablet support had been bolted onto monolithic desktop components that ran several thousand lines each. Adding phone support through another layer of inline touch conditionals would have tripled the fragility of every cabinet. Moving to one headless session and three focused views solved both layout maintenance and code duplication at the same time.</p>

<h2>Why responsive conditionals break down in browser games</h2>

<p>Responsive CSS works well for articles and dashboards where content reflows vertically. An interactive canvas game is a different problem. A desktop player expects a wide stage, keyboard shortcuts, and hoverable status panels. A tablet player needs split thumb zones and larger hit targets around a horizontal stage. A phone player often plays in portrait orientation with a compact control dock and minimal HUD chrome so the canvas remains readable.</p>

<p>When all three interaction models live inside one giant component, touch conditionals creep into every render branch and event listener. Worse, duplication spreads across titles. Before unifying the architecture, the arcade had eight separate copies of auto-pause logic, seven bespoke touch control docks, four incompatible ways to measure and scale a canvas, and seven copies of local high-score persistence. Fixing a focus bug or a touch-capture quirk in one cabinet left the others broken.</p>

<h2>Splitting a browser game into one headless session and three views</h2>

<p>The replacement boundary separates simulation state from visual presentation along four strict rules:</p>

<ul>
  <li>The headless session owns the entire game: simulation state, the fixed-timestep update loop, timers, save persistence, scoring, and a canonical action map. It never inspects viewport dimensions, media queries, or pointer types.</li>
  <li>The session behaves as an external store exposing state snapshots, change subscriptions, named intent dispatch, and a dedicated frame callback channel. HUD overlays subscribe only to the narrow state slices they display, so sixty-frames-per-second canvas updates never trigger React component re-renders.</li>
  <li>Each view only lays out chrome and paints the active frame. Views never branch internally on device class. Choosing whether to mount the desktop, tablet, or phone view is the single branch at the shell boundary.</li>
  <li>The session holds zero DOM references. Canvas elements, 2D contexts, and WebGL contexts belong exclusively to the mounted view and are disposed of cleanly on unmount.</li>
</ul>

<h3>Protecting mobile WebGL context limits during orientation swaps</h3>

<p>Keeping DOM and graphics contexts strictly inside the view is more than clean separation of concerns. Mobile browsers, particularly iOS Safari, cap a page at roughly sixteen live WebGL contexts. When a player rotates a phone or resizes a tablet split-screen window, the shell pauses the session, unmounts the previous view, disposes its graphics resources, mounts the new view, and resumes the exact same run without losing progress. If a view swap ever leaked a WebGL context, a handful of screen rotations would exhaust the browser's limit and leave the canvas blank.</p>

<h2>How to prove a large game refactor changed zero gameplay</h2>

<p>Extracting a multi-thousand-line game into a headless session and dedicated views carries an obvious risk: subtly altering collision timing, enemy patrol speed, or input responsiveness while moving code around. <a href="/arcade/retro-labyrinth">Retro Labyrinth</a> went first, under a strict discipline that existing game rules moved verbatim without opportunistic rewrites.</p>

<p>Claiming that a broad structural refactor changed zero gameplay is easy to write in a pull request and almost impossible to verify by playing a few manual rounds. Two automated checks proved parity instead:</p>

<ul>
  <li>Deterministic input replays: five full gameplay runs were recorded on the main branch before extraction. After splitting the session from the view, all five replays executed against the new headless store and produced identical final states and scores.</li>
  <li>Seeded pixel comparisons: automated screenshots captured at 1024, 1280, and 1440 pixels wide with a frozen clock and deterministic random seed were diffed pixel by pixel against the baseline branch across both initial launch and active movement states.</li>
</ul>

<p>That pixel comparison immediately paid for itself by catching two real bugs that manual testing would have missed. First, a developer-only view switcher was leaking into production builds. Second, enemy patrols began advancing during the brief window while the view bundle was still loading, before the canvas had painted its first frame. Gating the simulation loop so it advances only while a mounted view has registered an active painter and the room is unpaused closed that timing bug permanently.</p>

<h2>Generating control documentation from a single action map</h2>

<p>Once keyboard bindings and gamepad buttons lived inside one canonical action map owned by the session, the cabinet control legend and the game's field manual could be generated directly from that map rather than maintained by hand. That single source of truth immediately fixed a quiet, long-standing lie: the old documentation told players that tools were bound to keys 1 through 3, while the game engine actually listened to keys 1 through 5.</p>

<h2>Why test retries hide real mobile layout regressions</h2>

<p>The first continuous integration run after extracting Retro Labyrinth failed device-level browser tests that had just passed locally. The reason was unsettling: local runs had Playwright retries enabled, and the test summary folded tests that passed on a second attempt straight into the green pass count. A flaky timing defect looked identical to a clean pass.</p>

<p>A test that only passes on retry is not a pass. Repeating device verification runs with retries explicitly disabled before requesting review turns intermittent layout or focus races into visible failures that have to be fixed at the root.</p>

<h2>When a non-bug report still uncovers real accessibility defects</h2>

<p>Multi-device testing also surfaces subtle interaction questions. One bug report noted that touch controls in Working With Duck vanished after closing the wardrobe dialog. That behavior was intentional: pressing a hardware Escape key switched the active input modality from touch to keyboard, fading the touch dock out until the next screen tap.</p>

<p>Investigating the report anyway uncovered two genuine accessibility defects inside the same dialog: close buttons lacked accessible names for screen readers, and heading levels skipped a tier. Treating unexpected user reports seriously often exposes adjacent structural flaws even when the reported behavior itself works as designed.</p>

<h2>Shipping phone views only when they feel right on real hardware</h2>

<p>A single game registry now controls per-title device readiness: whether a phone notice appears, which readiness badge the arcade hub displays, and which phone-ready titles the notice recommends instead. Passing automated touch and layout tests is necessary, yet it is not the release criterion. A game leaves the desktop-only notice only after being played on a real phone and proving that the controls, pacing, and readability actually feel good in hand.</p>

<p>You can try the games directly in the <a href="/arcade">arcade</a> on desktop, tablet, or phone. For deeper dives into the simulation loop and unified input handling behind this architecture, read <a href="/blog/sub-pixel-canvas-deterministic-browser-physics">Deterministic 60 Hz Browser Physics, Zero-Allocation Loops, and High-DPI Canvas Rendering</a> and <a href="/blog/arcade-input-pointer-capture-and-monotonic-game-clocks">One Input Layer, Pointer Capture, and a Monotonic Clock Across Twelve Browser Games</a>.</p>
`.trim(),
};
