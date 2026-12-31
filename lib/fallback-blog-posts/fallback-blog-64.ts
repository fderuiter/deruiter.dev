import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-64",
  slug: "stateless-2d-canvas-animation-rigs-and-node-proxy-testing",
  title:
    "Stateless 2D Canvas Animation Rigs: Caller-Owned State, Isolated Cosmetic RNG, and Node Proxy Testing",
  dek: "How moving per-instance animation memory out of module globals into caller-owned plain objects, isolating cosmetic randomness from gameplay RNG, anchoring ground shadows inside save/restore stacks, gating motion uniformly, and recording Canvas calls through a Node Proxy make 2D character renderers deterministic and testable without a browser.",
  pillar: "browser-graphics-engineering",
  tags: "canvas, browser-graphics, animation, reduced-motion, typescript, testing, determinism",
  published: true,
  reading_time_minutes: 12,
  hero_image_url: null,
  created_at: new Date("2026-12-20T14:00:00.000Z"),
  updated_at: new Date("2026-12-31T03:30:00.000Z"),
  body: `
<p>Moving ephemeral animation memory out of module globals into caller-owned plain objects, giving cosmetic particles their own seeded random number generator, isolating Canvas 2D transform stacks around anchored shadows, propagating one reduced-motion flag uniformly across every motion curve, and asserting draw-call geometry in plain Node with a lightweight recording Proxy turns fragile procedural 2D Canvas character code into a deterministic subsystem that you can test in milliseconds without booting a browser.</p>

<p>Most 2D Canvas character renderers start cleanly as a single draw function and quietly accumulate module-level mutable variables over time. You want a quick squash when a character switches poses, so you add a last-pose variable and a transition timestamp at the top of the file. Then you want the sprite to keep facing left when velocity pauses near zero, so you add a facing flag. Soon a cosmetic tint counter joins them because only one character is on screen right now.</p>

<p>That shortcut holds until two things happen at once. First, React Strict Mode mounts, unmounts, and remounts the component in development, or two preview cards render side by side in <a href="/arcade">/arcade</a>, and one instance inherits the facing direction, pose transition timer, or mud tint of the other. Second, you try to write a fast unit test for the renderer and realize that drawing one frame mutates hidden module state for every test that runs after it. Refactoring the three procedural 2D Canvas scenes for our desk-companion arcade game (Office, Dog Park, and Bathtub) around these five patterns eliminated every one of those failure modes, building on the stage-fit and caching invariants I covered in <a href="/blog/offscreen-canvas-caching-object-pools-and-calm-motion-fx">Offscreen Canvas caching, object pools, and calm-motion FX</a> and <a href="/blog/browser-canvas-stage-fit-geometry-and-dpr">Browser Canvas stage-fit geometry and DPR</a>.</p>

<h2>Replacing module-level animation globals with a caller-owned rig</h2>

<p>When a drawing module keeps mutable facing, pose-transition, and cosmetic variables at module scope, every scene that shares the character renderer overwrites the same globals. Switching from an office scene to a dog park scene, or rendering two instances in a test, leaks facing polarity and squash timers across calls.</p>

<p>The fix is treating animation memory as explicit plain data owned by the caller rather than hidden state owned by the drawing module. Group every slice of per-instance visual memory into one plain bundle: separate character animation slices for each scene (holding last pose, pose-change tick, facing polarity, and active burst timers), a floor-effects slice for dust puffs and paw prints, and a bath-animation slice for scrub wiggles and rinse shake-offs.</p>

<p>Keeping separate character animation slices for each scene inside the same bundle prevents a park sprint pose from bleeding its squash timer into the office canvas when a player returns from the park. Each sub-state also handles tick rewinds cleanly whenever a session resets: if the current tick drops behind an active burst timer or a scrub counter decreases for a fresh bath, the pure frame calculator clears the stale timer automatically.</p>

<p>On the React side, each mounted canvas allocates one rig bundle lazily inside a ref and passes it into every scene draw call. Two properties fall out of that immediately. First, each mounted canvas gets an isolated rig for its lifetime, so two instances on the same page can face opposite directions and hold different mud states with zero interference. Second, because scene renderers accept an optional rig parameter and fall back to a fresh local state when omitted, calling a renderer in isolation never mutates a shared singleton.</p>

<h2>Isolating cosmetic randomness from gameplay RNG</h2>

<p>Deterministic simulations break in sneaky ways when visual effects share the gameplay random number generator. Suppose your simulation engine owns a seeded RNG stream for spawning hazards, picking idle waypoints, and rolling surprise events. If the Canvas renderer draws from that same gameplay RNG to jitter dust puffs or muddy paw prints on frame 6, then toggling reduced motion (which skips dust puffs) or skipping a render frame under background tab throttling shifts every subsequent gameplay roll. Replays diverge, and visual-only tweaks break gameplay tests.</p>

<p>To keep simulation outcomes strictly invariant to rendering, give the floor-effects slice inside the caller-owned rig its own seeded RNG stream. The floor-effects stepper advances dust puffs and muddy paw prints using only that cosmetic RNG and never writes to the gameplay state object. Four small guards keep the cosmetic buffer bounded and safe across resizes, pauses, and resets:</p>

<ul>
  <li>Tick deduplication: if the current tick equals the last processed tick, return early so a canvas resize repaint does not double-step particles or double-consume the cosmetic RNG.</li>
  <li>Clean reset on rewind: if the current tick drops below the last processed tick, clear active particle arrays and reset the last paw-print coordinates so a restarted session begins on a clean floor.</li>
  <li>Bounded in-place compaction: cap active dust puffs (for example, 24) and muddy paw prints (for example, 20), and compact decaying items in place with a write index rather than allocating a new array on every animation frame.</li>
  <li>Spatial spacing and state guards: spawn muddy paw prints only after the character has moved at least a minimum logical pixel distance from the previous print, and skip spawning while the character is being dragged or napping.</li>
</ul>

<p>Because cosmetic randomness lives strictly inside the caller-owned rig, the gameplay state passed into a scene renderer remains completely read-only. You can serialize the gameplay state before and after a full frame draw and verify byte-for-byte equality.</p>

<h2>Transform stack isolation and anchored ground shadows</h2>

<p>A common visual glitch in 2D jump animations is drawing the character's ground shadow after translating the canvas origin by the character's vertical jump offset. When the shadow rides along with the airborne body, the jump reads as a flat vertical slide rather than height above the floor. A second common glitch is forgetting to pair a local scale or rotation with save and restore calls, leaving subsequent HUD pills, particles, or sprites mirrored or tilted.</p>

<p>The <a href="https://html.spec.whatwg.org/multipage/canvas.html#the-canvas-state">WHATWG HTML Living Standard (Canvas 2D drawing state stack)</a> specifies that saving pushes a copy of the current drawing state (including the transformation matrix, clipping region, and style attributes) onto a stack, and restoring pops the top entry back into place. Alongside the <a href="https://html.spec.whatwg.org/multipage/canvas.html#transformations">WHATWG Canvas 2D transformations section</a> and the <a href="https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Transformations">MDN Web Docs Canvas API Transformations tutorial</a> (and <a href="https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/save">Canvas 2D state saving reference</a>), that stack gives us an exact ordering contract for anchored ground shadows.</p>

<p>Splitting ground space from airborne body space inside a single save/restore frame follows four explicit steps:</p>

<ol>
  <li>Translate to the character's ground contact point first, never pre-subtracting jump height. Every scene that renders the character passes the ground coordinates together with the separate jump height so all scenes follow the exact same rule.</li>
  <li>Fill the ground contact shadow ellipse immediately at the local ground offset, scaling its radii and opacity down smoothly as jump height increases. As the character rises, the shadow stays planted on the floor or grass while shrinking and fading.</li>
  <li>Only after the shadow fills do you translate upward by the vertical jump offset (plus drag lift or hiccup jolt), apply horizontal flip and pose-change squash-and-stretch scaling, and apply a small vertical foot-anchor offset so squash stays grounded at the feet before drawing limbs, torso, head, and accessories.</li>
  <li>Restore the transform stack completely before drawing floating status labels or HUD overlays, ensuring text never renders mirrored when the character faces left.</li>
</ol>

<p>Nested save/restore scopes solve the exact same problem in a bathtub scene. An outer save scope translates and scales to the tub position and strokes the waterline ripple anchored to the water surface. An inner save scope then applies horizontal scrub wiggle and rotational rinse shake-off to the character's body while the waterline ring stays fixed in the tub. Both scopes close with paired restore calls before the sprayer, bubbles, and HUD draw.</p>

<h2>Uniform reduced-motion gating without losing state cues</h2>

<p>The <a href="https://www.w3.org/TR/mediaqueries-5/#prefers-reduced-motion">W3C Media Queries Level 5 specification for prefers-reduced-motion</a> lets users request that interfaces minimize non-essential motion. In 2D Canvas code, reduced motion breaks easily when each draw helper checks media queries on its own or forgets to guard an oscillation value that the simulation engine already populated.</p>

<p>A concrete example of that bug showed up in tail wagging. Earlier code read an engine-supplied tail angle first and fell back to a reduced-motion check only when the engine field was missing. Whenever the gameplay engine populated the tail angle on the state object, the fallback never ran, so the tail kept wagging even with reduced motion enabled.</p>

<p>Centralizing frame math into pure rig functions lets a single calm-motion boolean govern every motion channel uniformly across all four animation layers:</p>

<table>
  <thead>
    <tr>
      <th>Animation layer</th>
      <th>Normal motion</th>
      <th>Reduced motion</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Stride kinematics</td>
      <td>Four-leg sinusoidal swing and lift, subtle negative torso bob, and ear flap oscillation during walks and runs.</td>
      <td>All four legs hold neutral stance, torso bob stays zero, and ear flap stays zero.</td>
    </tr>
    <tr>
      <td>Character frame pose</td>
      <td>Pose-change squash and stretch, hiccup vertical jolt, spin cosine flip, tail wag, oscillating bark or chew jaw, head nod, and periodic idle blinking.</td>
      <td>Unit scale, zero hiccup jolt, discrete facing polarity, zero tail wag (checked before any engine-supplied angle), zero head nod, and no blinking, while holding steady readable open-mouth states for barking or chewing.</td>
    </tr>
    <tr>
      <td>Office floor effects</td>
      <td>Spawns and drifts animated dust puffs behind feet during sprints alongside fading muddy paw prints.</td>
      <td>Clears active dust puffs and skips spawning new puffs while keeping static muddy paw prints readable as gameplay state feedback.</td>
    </tr>
    <tr>
      <td>Bathtub effects</td>
      <td>Quadratic falling water drips with splash progress, lather scrub wiggle, and a decaying rinse shake-off with water spray.</td>
      <td>Drips remain static at their emitter origins with zero splash animation, and all wiggle, shake, and spray channels return zero.</td>
    </tr>
  </tbody>
</table>

<p>Notice the subtle accessibility distinction in that table: reduced motion removes decorative oscillation, parallax, and particle drift, while keeping semantic game-state cues legible. A barking or chewing character still holds a clear static open-mouth state without jaw oscillation, and muddy paw prints still signal that the character needs a bath without animated dust clouds.</p>

<h2>Node-only Proxy-recorded Canvas testing</h2>

<p>Once animation math is pure and Canvas transforms follow a strict stack order, you do not need a headless browser or a heavy DOM canvas polyfill to verify most rendering invariants. Running the animation rig test suite in a plain Node environment keeps hundreds of assertions fast and free of DOM emulation overhead.</p>

<p>The test double is a small JavaScript Proxy wrapping a plain target object. It records the geometric and paint operations you care about (translate, scale, rotate, ellipse, arc, moveTo, lineTo, fill, stroke, fillRect, and fillText), snapshots the active fill style, stroke style, and global alpha at the exact moment each fill or stroke executes, and returns a no-op function for any unrecorded Canvas 2D method.</p>

<p>Capturing property writes through the Proxy's set trap is what makes this pattern practical for real scene renderers. When a draw routine changes fill style to a mud color and fills a shape, the recorded log entry stores the exact color active at paint time. Six focused test groups lock down the contracts that previously broke silently:</p>

<table>
  <thead>
    <tr>
      <th>Test group</th>
      <th>Invariants verified</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Multi-instance isolation</td>
      <td>Draws a muddy, left-facing, sprinting character alongside a clean, right-facing, roaming character using separate animation state objects, confirming the first records mud fill colors while the second records zero mud colors and preserves its own facing polarity.</td>
    </tr>
    <tr>
      <td>Four-leg stride continuity</td>
      <td>Samples stride kinematics across consecutive walk and run ticks to confirm smooth multi-phase leg swing, out-of-phase opposite pairs, non-negative swing lift, negative torso bob, and complete zeroing under reduced motion.</td>
    </tr>
    <tr>
      <td>Expressive frames</td>
      <td>Verifies dangling limb coordinates when dragged, mouth cavity fills and sound arc strokes during barks, animated chewing jaw motion, hiccup jolt suppression in calm mode, and periodic idle blinking.</td>
    </tr>
    <tr>
      <td>Anchored jump shadow</td>
      <td>Draws the character on the ground and mid-jump, confirming both start by translating to the ground coordinate, both draw the shadow ellipse at ground offset with smaller airborne radii, and only the airborne call translates the body upward afterward.</td>
    </tr>
    <tr>
      <td>Reduced-motion tail suppression</td>
      <td>Stubs the reduced-motion media query as active, supplies a non-zero engine tail angle, and verifies that the tail rotation call stays clamped to its neutral rest angle rather than oscillating.</td>
    </tr>
    <tr>
      <td>Cosmetic floor and bath effects</td>
      <td>Verifies deterministic dust puff and muddy paw print spawning, calm-mode dust suppression, falling versus static bath drips, scrub wiggle, rinse shake-off spray fills, and byte-for-byte gameplay-state immutability across full scene draws.</td>
    </tr>
  </tbody>
</table>

<h2>Honest engineering trade-offs</h2>

<p>This architecture solves state leakage, nondeterministic cosmetic randomness, and slow browser test setup, and it carries two real trade-offs worth weighing before adopting it.</p>

<p>First, a Proxy call-log test does not rasterize pixels. It verifies transform ordering, state isolation, reduced-motion clamping, and style calls with zero flakiness in milliseconds, which catches the structural bugs that usually break Canvas renderers. It will not tell you if a collar overlaps an ear by three pixels, if a contrast ratio looks muddy on a real display, or if a browser-specific path winding rule fills a bezier curve unexpectedly. You still need visual checks in a real browser when authoring or tweaking artwork geometry.</p>

<p>Second, removing module-level globals means threading a caller-owned rig object through your scene drawing signatures. Every scene function gets one optional parameter longer, and every caller that wants continuity across frames must pass the same rig reference rather than forgetting it and silently falling back to a fresh default state.</p>

<h2>Checklist for stateless 2D Canvas rigs</h2>

<p>If you are refactoring an existing 2D Canvas renderer or starting a new procedural character rig, five concrete rules prevent most of the bugs we hit:</p>

<ol>
  <li>Move every frame-to-frame timer, facing memory, and particle buffer out of module scope into a plain caller-owned rig bundle allocated once per mounted canvas.</li>
  <li>Give cosmetic particles and trails their own seeded RNG stream inside the rig so reduced-motion toggles or dropped frames never shift gameplay RNG outcomes.</li>
  <li>Anchor ground shadows and waterline rings inside a saved transform scope before applying vertical jump lifts, horizontal flips, or squash-and-stretch scales, and always restore before drawing labels or HUD overlays.</li>
  <li>Compute every animated offset in one pure frame function that takes a single reduced-motion boolean and checks it before applying any engine-populated oscillation angles.</li>
  <li>Test multi-instance isolation, transform ordering, reduced-motion clamping, and gameplay-state immutability in Node with a lightweight recording Proxy over the 2D rendering context, and reserve browser visual checks for artwork layout and pixel appearance.</li>
</ol>

<p>Pulling animation math into a pure module with explicit caller-owned state makes 2D Canvas code behave like any other deterministic subsystem. Multiple instances stop fighting over hidden globals, reduced motion stays consistent across every scene, and regressions in transform order or state isolation show up in a fast Node test before they ever reach a browser.</p>
`.trim(),
};
