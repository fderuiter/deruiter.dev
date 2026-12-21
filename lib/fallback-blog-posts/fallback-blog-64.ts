import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-64",
  slug: "stateless-2d-canvas-animation-rigs-and-node-proxy-testing",
  title:
    "Stateless 2D Canvas animation rigs: caller-owned state, isolated cosmetic RNG, and Node Proxy testing",
  dek: "How moving per-instance animation memory out of module globals into caller-owned plain objects, isolating cosmetic randomness from gameplay RNG, anchoring ground shadows inside save/restore stacks, gating motion uniformly with calm, and recording Canvas calls through a Node Proxy make 2D character renderers deterministic and testable without a browser.",
  pillar: "browser-graphics-engineering",
  tags: "canvas, browser-graphics, animation, reduced-motion, typescript, testing, vitest, determinism",
  published: true,
  reading_time_minutes: 12,
  hero_image_url: null,
  created_at: new Date("2026-12-20T14:00:00.000Z"),
  updated_at: new Date("2026-12-20T14:00:00.000Z"),
  body: `
<p>Most 2D Canvas character renderers start cleanly as a single draw function and quietly pick up module-level mutable variables over time. You want a quick squash when a character switches poses, so you add <code>let lastPose</code> and <code>let poseChangedAt</code> at the top of the file. Then you want the sprite to keep facing left when velocity pauses near zero, so you add <code>let facing = 1</code>. Soon a cosmetic flag like <code>let mud = 0</code> joins them because only one character is on screen right now.</p>
<p>That shortcut holds until two things happen at once. First, React Strict Mode mounts, unmounts, and remounts the component in development, or two preview cards render side by side, and one instance inherits the facing direction, pose transition timer, or mud tint of the other. Second, you try to write a fast unit test for the renderer and realize that calling <code>drawCharacter</code> once mutates hidden module state for every test that runs after it.</p>
<p>In commit <code>7445b2ba</code> (PR #4404), I refactored the three 2D Canvas scenes for Working With Duck (Office, Dog Park, and Bathtub) into a pure animation rig module at <code>components/working-with-duck/duck-rig.ts</code> paired with a 624-line Node-only Vitest suite at <code>__tests__/working-with-duck-animation-rig.test.ts</code>. The patterns below apply to any procedural 2D Canvas renderer: moving ephemeral animation memory into caller-owned plain objects, giving cosmetic particles their own seeded RNG stream, isolating Canvas 2D transform stacks around anchored shadows, propagating one reduced-motion flag uniformly across every motion curve, and asserting draw-call geometry in plain Node using a <code>Proxy</code> over <code>CanvasRenderingContext2D</code>.</p>

<h2>Replacing module-level animation globals with a caller-owned rig</h2>
<p>Before commit <code>7445b2ba</code>, <code>components/working-with-duck/office-art.ts</code> kept four mutable variables at module scope: <code>mud</code>, <code>lastPose</code>, <code>poseChangedAt</code>, and <code>facing</code>. Every call to <code>drawDuck</code> overwrote those globals directly. Because the Dog Park scene also calls <code>drawDuck</code>, switching between scenes or rendering two instances in a test leaked facing polarity and pose-change timestamps across calls.</p>
<p>The fix is to treat animation memory as explicit data owned by the caller rather than hidden state owned by the drawing module. In <code>components/working-with-duck/duck-rig.ts</code> (lines 26 to 184), every piece of per-instance visual state lives in plain TypeScript objects grouped into one <code>DuckSceneRig</code> bundle:</p>

<pre><code class="language-ts">export interface DuckAnimState {
  lastPose: DuckPose | null;
  poseChangedAt: number;
  facing: 1 | -1;
  barkUntilTick: number;
}

export interface DuckSceneRig {
  officeDuck: DuckAnimState;
  parkDuck: DuckAnimState;
  floorEffects: OfficeFloorEffectsState;
  bathAnim: BathAnimState;
}

export function createDuckSceneRig(
  seed: RngSeed = "duck-office-cosmetic-fx"
): DuckSceneRig {
  return {
    officeDuck: createDuckAnimState(),
    parkDuck: createDuckAnimState(),
    floorEffects: createOfficeFloorEffectsState(seed),
    bathAnim: createBathAnimState(),
  };
}</code></pre>

<p>Keeping <code>officeDuck</code> and <code>parkDuck</code> as separate <code>DuckAnimState</code> slices inside the same bundle prevents a park sprint pose from bleeding its squash timer into the office canvas when a player returns from the park. Each sub-state also handles tick rewinds cleanly when a session resets: <code>computeDuckFrame</code> clears <code>barkUntilTick</code> if <code>ticks</code> drops below <code>barkUntilTick - BARK_BURST_TICKS</code>, and <code>computeBathRig</code> resets <code>scrubWiggleUntilTick</code> when <code>scrubCount</code> decreases for a fresh bath.</p>
<p>On the React side, <code>components/WorkingWithDuck.tsx</code> (lines 870 to 876) allocates one rig lazily per mounted component inside a ref and passes it into every scene renderer:</p>

<pre><code class="language-tsx">const sceneRigRef = useRef&lt;DuckSceneRig | null&gt;(null);
const getSceneRig = () =&gt; {
  if (!sceneRigRef.current) {
    sceneRigRef.current = createDuckSceneRig();
  }
  return sceneRigRef.current;
};</code></pre>

<p>Two properties fall out of this immediately. Each mounted canvas gets an isolated rig for its lifetime, so two instances on the same page can face opposite directions and hold different mud states with zero interference. And because the scene functions (<code>drawOfficeScene</code>, <code>drawDogParkScene</code>, <code>drawBathtubScene</code>) accept an optional <code>rig?: DuckSceneRig</code> parameter and fall back to a fresh local state when omitted, calling a renderer in isolation never mutates a shared singleton.</p>

<h2>Isolating cosmetic randomness from gameplay RNG</h2>
<p>Deterministic simulations break in sneaky ways when visual effects share the gameplay random number generator. Suppose your simulation engine owns a seeded <code>session.rng</code> for spawning hazards, picking idle waypoints, and rolling surprise events. If the Canvas renderer calls that same <code>session.rng</code> to jitter dust puffs or muddy paw prints on frame 6, then toggling reduced motion (which skips dust puffs) or skipping a render frame under tab throttling shifts every subsequent gameplay roll. Replays diverge, and visual-only tweaks break gameplay tests.</p>
<p>To keep simulation outcomes strictly invariant to rendering, <code>OfficeFloorEffectsState</code> in <code>components/working-with-duck/duck-rig.ts</code> (lines 99 to 164) carries its own seeded <code>SessionRng</code> created via <code>createRng</code> from <code>lib/arcade/rng.ts</code>:</p>

<pre><code class="language-ts">export interface OfficeFloorEffectsState {
  rng: SessionRng;
  dustPuffs: FloorDustPuff[];
  pawPrints: MuddyPawPrint[];
  lastTick: number;
  lastPawX: number;
  lastPawY: number;
}

export function createOfficeFloorEffectsState(
  seed: RngSeed = "duck-office-cosmetic-fx"
): OfficeFloorEffectsState {
  return {
    rng: createRng(seed),
    dustPuffs: [],
    pawPrints: [],
    lastTick: -1,
    lastPawX: Number.NaN,
    lastPawY: Number.NaN,
  };
}</code></pre>

<p><code>stepOfficeFloorEffects</code> (lines 425 to 513) advances dust puffs and muddy paw prints using only <code>effects.rng</code> and never writes to the gameplay state object. Several small guards keep the cosmetic buffer bounded and safe across resizes, pauses, and resets:</p>
<ul>
  <li>If <code>ticks === effects.lastTick</code>, the function returns early so a canvas resize repaint (such as the <code>onResize</code> callback in <code>WorkingWithDuck.tsx</code>) does not double-step particles or double-consume the cosmetic RNG.</li>
  <li>If <code>ticks &lt; effects.lastTick</code>, the function clears both arrays and resets <code>lastPawX</code> and <code>lastPawY</code> to <code>Number.NaN</code> so a restarted sprint starts on a clean floor.</li>
  <li>Array lengths stay bounded at <code>MAX_DUST_PUFFS = 24</code> and <code>MAX_PAW_PRINTS = 20</code>, and decay loops compact active items in place with a write index rather than allocating a new array on every animation frame.</li>
  <li>Muddy paw prints spawn only when <code>Math.hypot(duck.x - effects.lastPawX, duck.y - effects.lastPawY) &gt;= PAW_PRINT_SPACING</code> (18 logical pixels) and never while <code>DRAGGED</code> or in <code>NAP_TIME</code>.</li>
</ul>
<p>Because cosmetic randomness lives inside <code>rig.floorEffects.rng</code>, the gameplay state passed into <code>drawOfficeScene</code> remains read-only. You can snapshot <code>JSON.stringify(state)</code> before and after a full frame draw and verify byte-for-byte equality.</p>

<h2>Transform stack isolation and anchored ground shadows</h2>
<p>A common visual glitch in 2D jump animations is drawing the character's ground shadow after translating the canvas origin by the character's vertical jump offset. When the shadow rides along with the airborne body, the jump reads as a flat vertical slide rather than height above the floor. A second common glitch is forgetting to pair a local <code>scale</code> or <code>rotate</code> with <code>ctx.save()</code> and <code>ctx.restore()</code>, which leaves subsequent HUD pills, particles, or sprites mirrored or tilted.</p>
<p>The <a href="https://html.spec.whatwg.org/multipage/canvas.html#the-canvas-state">WHATWG HTML Living Standard (Canvas 2D drawing state stack)</a> specifies that <code>save()</code> pushes a copy of the current drawing state (including the current transformation matrix, clipping region, and style attributes) onto a stack, and <code>restore()</code> pops the top entry back into place. Alongside the <a href="https://html.spec.whatwg.org/multipage/canvas.html#transformations">WHATWG Canvas 2D transformations section</a> and the <a href="https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Transformations">MDN Web Docs Canvas API Transformations tutorial</a> (and <a href="https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/save"><code>CanvasRenderingContext2D.save()</code> reference</a>), that stack gives us an exact ordering contract for anchored ground shadows.</p>
<p>In <code>drawDuck</code> (<code>components/working-with-duck/office-art.ts</code>, lines 1926 to 2021), the transform stack splits ground space from airborne body space in four explicit steps:</p>

<pre><code class="language-ts">ctx.save();
ctx.translate(duck.x, duck.y);

// Ground contact shadow stays anchored at ground duck.y and scales with jumpHeight
ctx.fillStyle = \`rgba(0, 0, 0, \${rig.shadowAlpha.toFixed(3)})\`;
ellipse(
  ctx,
  0,
  lifted ? 30 : 24,
  (lifted ? 24 : 32) * rig.shadowScale,
  (lifted ? 5 : 7) * rig.shadowScale
);
ctx.fill();

const bodyLiftY = (lifted ? -8 : 0) - jumpHeight + rig.hiccupJoltY;
if (bodyLiftY !== 0) ctx.translate(0, bodyLiftY);

ctx.scale(rig.flip * rig.sx, rig.sy);
// Anchor the squash at the feet
ctx.translate(0, (1 - rig.sy) * 22);
// ... draw pose limbs, torso, head, and accessories ...
ctx.restore();

const labelAnchorY = duck.y - jumpHeight;</code></pre>

<p>Walk through what each matrix operation guarantees:</p>
<ol>
  <li><code>ctx.translate(duck.x, duck.y)</code> places the local origin at the character's ground contact point, never pre-subtracting jump height. In <code>components/working-with-duck/park-art.ts</code> (lines 556 to 575), <code>drawDogParkScene</code> passes the ground coordinate <code>y: park.duckY</code> together with <code>jumpHeight</code> and <code>animState: rig?.parkDuck</code> into <code>drawDuck</code> so the park and office renderers follow the same rule.</li>
  <li>The ground shadow ellipse draws immediately at local <code>(0, 24)</code> (or <code>(0, 30)</code> when lifted) using <code>rig.shadowScale</code> (clamped to <code>0.45..1</code> via <code>1 - jumpHeight / 120</code>) and <code>rig.shadowAlpha</code> (clamped to <code>0.1..0.3</code> via <code>0.3 * (1 - jumpHeight / 160)</code>). As Duck rises, the shadow stays planted on the grass while shrinking and fading.</li>
  <li>Only after the shadow fills does <code>ctx.translate(0, bodyLiftY)</code> lift the body upward by <code>-jumpHeight</code> (plus drag lift and hiccup jolt), followed by <code>ctx.scale(rig.flip * rig.sx, rig.sy)</code> for facing direction, spin flip, and pose-change squash, plus <code>ctx.translate(0, (1 - rig.sy) * 22)</code> to keep the feet grounded during squash.</li>
  <li><code>ctx.restore()</code> pops the entire character transform before drawing status pills at <code>labelAnchorY = duck.y - jumpHeight</code>, so text never renders mirrored when <code>rig.flip</code> is <code>-1</code>.</li>
</ol>
<p>The Bathtub scene in <code>components/working-with-duck/bath-art.ts</code> uses the same nested save/restore pattern inside <code>paintWetDuck</code> (lines 280 to 307 and 543 to 544) and <code>drawBathtubScene</code> (lines 726 to 766). The outer <code>ctx.save()</code> translates to <code>(DUCK.x, DUCK.y)</code>, scales by <code>DUCK.scale</code>, and strokes the waterline ripple anchored in the tub. Then an inner <code>ctx.save()</code> applies <code>ctx.translate(motionX, 0)</code> and <code>ctx.rotate(motionAngle)</code> from <code>bathRig.wiggleX + bathRig.shakeX</code> and <code>bathRig.wiggleAngle + bathRig.shakeAngle</code> so Duck's body wiggles during scrubbing and shakes off water on rinse completion while the waterline ring stays fixed in the tub. Both scopes close with paired <code>ctx.restore()</code> calls before the sprayer, bubbles, and HUD draw.</p>

<h2>Uniform calm reduced-motion gating</h2>
<p>The <a href="https://www.w3.org/TR/mediaqueries-5/#prefers-reduced-motion">W3C Media Queries Level 5 specification (<code>prefers-reduced-motion</code>)</a> lets users request that interfaces minimize non-essential motion. In 2D Canvas code, reduced motion breaks easily when each draw helper checks <code>matchMedia</code> on its own or forgets to guard a value that the simulation engine already populated.</p>
<p>A concrete example of that bug showed up in tail wagging. Earlier code wrote <code>duck.tailWagAngle ?? (calm ? 0 : Math.sin(ticks * 0.3) * 0.4)</code>. Whenever the gameplay engine populated <code>duck.tailWagAngle</code> on the state object, the nullish coalescing operator returned the engine's moving angle before ever checking <code>calm</code>, so the tail kept wagging even with <code>prefers-reduced-motion: reduce</code> enabled.</p>
<p>Centralizing frame math in <code>components/working-with-duck/duck-rig.ts</code> lets one boolean <code>calm</code> parameter govern every motion channel uniformly across all four pure functions:</p>

<table>
  <thead>
    <tr>
      <th>Rig function</th>
      <th>Normal motion (<code>calm: false</code>)</th>
      <th>Reduced motion (<code>calm: true</code>)</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>computeStrideRig</code></td>
      <td>4-leg sinusoidal swing and lift (<code>legFromPhase</code>), negative torso <code>bob</code>, and <code>earFlap</code> oscillation for walking and running</td>
      <td>All four legs return <code>ZERO_LEG</code>, <code>bob = 0</code>, and <code>earFlap = 0</code></td>
    </tr>
    <tr>
      <td><code>computeDuckFrame</code></td>
      <td>Pose-change squash (<code>sx</code>/<code>sy</code>), hiccup vertical jolt, spin cosine flip, tail <code>wag</code>, oscillating bark/chew jaw, head nod, and periodic <code>isIdleBlinking</code></td>
      <td><code>sx = 1</code>, <code>sy = 1</code>, <code>hiccupJoltY = 0</code>, <code>flip = animState.facing</code>, <code>wag = 0</code> (checked before <code>duck.tailWagAngle</code>), <code>headNod = 0</code>, <code>isBlinking = false</code>, while holding steady readable open-mouth states (<code>barkOpen = 0.75</code>, <code>chewOpen = 0.45</code>)</td>
    </tr>
    <tr>
      <td><code>stepOfficeFloorEffects</code></td>
      <td>Spawns and drifts zoomies dust puffs behind feet every 3 ticks plus fading muddy paw prints</td>
      <td>Clears active <code>dustPuffs</code> and skips spawning new puffs while keeping static muddy paw prints readable as gameplay state feedback</td>
    </tr>
    <tr>
      <td><code>computeBathRig</code></td>
      <td>Quadratic falling water drips with splash progress, lather scrub wiggle, and decaying 36-tick rinse shake-off with spray</td>
      <td>Drips remain static at emitter origins (<code>alpha: 0.9</code>, <code>stretch: 1</code>, <code>splashProgress: 0</code>), and <code>wiggleAngle</code>, <code>wiggleX</code>, <code>shakeAngle</code>, <code>shakeX</code>, and <code>shakeSpray</code> all return <code>0</code></td>
    </tr>
  </tbody>
</table>

<p>Notice the subtle accessibility distinction in <code>computeDuckFrame</code> and <code>stepOfficeFloorEffects</code>: reduced motion removes decorative oscillation, parallax, and particle drift, while keeping semantic game-state cues legible. A barking or chewing Duck still opens his mouth to a fixed readable aperture (<code>0.75</code> or <code>0.45</code>) without jaw oscillation, and muddy paw prints still signal that Duck needs a bath without animated dust clouds.</p>

<h2>Node-only Proxy-recorded Canvas testing</h2>
<p>Once animation math is pure and Canvas transforms follow a strict stack order, you do not need a headless browser or a heavy DOM canvas polyfill to verify most rendering invariants. Running <code>__tests__/working-with-duck-animation-rig.test.ts</code> under <code>@vitest-environment node</code> keeps the entire 624-line suite fast and free of jsdom overhead.</p>
<p>The test double at the top of <code>__tests__/working-with-duck-animation-rig.test.ts</code> (lines 31 to 92) is a 50-line <code>Proxy</code> around a plain target object. It records the geometric and style operations we care about, captures the active <code>fillStyle</code>, <code>strokeStyle</code>, and <code>globalAlpha</code> at the moment each <code>fill()</code>, <code>stroke()</code>, or <code>fillRect()</code> executes, and returns a no-op function for any unrecorded <code>CanvasRenderingContext2D</code> method:</p>

<pre><code class="language-ts">function createRecordingCanvas() {
  const calls: RecordedCall[] = [];
  const gradient = () =&gt; ({ addColorStop: () =&gt; {} });
  const target: Record&lt;string, unknown&gt; = {
    fillStyle: "#000000",
    strokeStyle: "#000000",
    globalAlpha: 1,
    measureText: (text: string) =&gt; ({ width: (text || "").length * 8 }),
    createLinearGradient: gradient,
    createRadialGradient: gradient,
    translate: (...args: unknown[]) =&gt; calls.push({ op: "translate", args }),
    scale: (...args: unknown[]) =&gt; calls.push({ op: "scale", args }),
    rotate: (...args: unknown[]) =&gt; calls.push({ op: "rotate", args }),
    ellipse: (...args: unknown[]) =&gt; calls.push({ op: "ellipse", args }),
    arc: (...args: unknown[]) =&gt; calls.push({ op: "arc", args }),
    moveTo: (...args: unknown[]) =&gt; calls.push({ op: "moveTo", args }),
    lineTo: (...args: unknown[]) =&gt; calls.push({ op: "lineTo", args }),
    fill: () =&gt;
      calls.push({
        op: "fill",
        args: [],
        fillStyle: String(target.fillStyle),
        globalAlpha: Number(target.globalAlpha),
      }),
    stroke: () =&gt;
      calls.push({
        op: "stroke",
        args: [],
        strokeStyle: String(target.strokeStyle),
        globalAlpha: Number(target.globalAlpha),
      }),
    fillRect: (...args: unknown[]) =&gt;
      calls.push({
        op: "fillRect",
        args,
        fillStyle: String(target.fillStyle),
      }),
    fillText: (...args: unknown[]) =&gt; calls.push({ op: "fillText", args }),
  };

  const ctx = new Proxy(target, {
    get: (t, key: string) =&gt; (key in t ? t[key] : () =&gt; {}),
    set: (t, key: string, value) =&gt; {
      t[key] = value;
      return true;
    },
  });

  return {
    ctx: fromAny&lt;CanvasRenderingContext2D, typeof ctx&gt;(ctx),
    calls,
  };
}</code></pre>

<p>Capturing property writes via the <code>set</code> trap is what makes this pattern useful for real scene renderers. When <code>drawDuck</code> sets <code>ctx.fillStyle = "#5c3f24"</code> and calls <code>ctx.fill()</code>, the recorded entry stores the exact fill color active at paint time. Across six <code>describe</code> blocks (lines 99 to 623), the suite locks down the contracts that previously broke silently:</p>

<table>
  <thead>
    <tr>
      <th>Test suite block</th>
      <th>Invariants verified</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>multi-instance isolation</code></td>
      <td>Draws a muddy, left-facing, zooming Duck A alongside a clean, right-facing, roaming Duck B using separate <code>createDuckAnimState()</code> objects, then asserts that Duck A records mud fills (<code>#5c3f24</code>, <code>#7a5531</code>, <code>#6f4c2c</code>) while Duck B records zero mud colors and keeps <code>facing === 1</code>.</td>
    </tr>
    <tr>
      <td><code>4-leg sinusoidal stride continuity</code></td>
      <td>Samples <code>computeStrideRig</code> across consecutive walk and run ticks to confirm smooth multi-phase leg swing, out-of-phase opposite pairs, non-negative swing lift, negative torso bob, and complete zeroing under <code>calm: true</code>.</td>
    </tr>
    <tr>
      <td><code>expressive frames</code></td>
      <td>Verifies dangling legs for <code>DRAGGED</code> (<code>lineTo</code> y-coordinates at or below 28), bark mouth cavity fill (<code>#5b2323</code>) and sound arc strokes (<code>rgba(251, 191, 36, 0.75)</code>), animated chewing jaw motion, hiccup jolt suppression in calm mode, and periodic idle blinking.</td>
    </tr>
    <tr>
      <td><code>anchored jump shadow</code></td>
      <td>Calls <code>drawDuck</code> at <code>jumpHeight: 0</code> and <code>jumpHeight: 48</code>, asserting that both start with <code>translate(300, 260)</code>, both draw the first shadow <code>ellipse</code> at local <code>y = 24</code> with smaller airborne radii, and only the airborne call translates the body by <code>(0, -48)</code> afterward. A second test runs <code>drawDogParkScene</code> end to end to verify ground <code>(280, 250)</code> translation followed by <code>(0, -40)</code> lift.</td>
    </tr>
    <tr>
      <td><code>reduced-motion tail suppression</code></td>
      <td>Stubs <code>window.matchMedia</code> to return <code>{ matches: true }</code>, passes a non-zero engine <code>tailWagAngle: 0.9</code>, and checks the first <code>rotate</code> call inside <code>drawStanding</code>: <code>-0.5</code> under reduced motion versus <code>-0.5 + 0.9 * 0.6</code> when motion is active.</td>
    </tr>
    <tr>
      <td><code>cosmetic office floor effects</code> and <code>bathtub drip, scrub wiggle, and rinse shake-off</code></td>
      <td>Verifies deterministic dust puff and muddy paw print spawning, calm-mode dust suppression, falling versus static bath drips, scrub wiggle, rinse shake-off spray fills (<code>rgba(186, 230, 253, ...)</code>), and strict <code>JSON.stringify(state)</code> immutability across both <code>drawOfficeScene</code> and <code>drawBathtubScene</code>.</td>
    </tr>
  </tbody>
</table>

<h2>Honest engineering trade-offs</h2>
<p>This architecture solves state leakage, nondeterministic cosmetic randomness, and slow DOM test setup, and it carries two real trade-offs you should weigh before adopting it.</p>
<p>First, a <code>Proxy</code> call-log test does not rasterize pixels. It verifies transform ordering, state isolation, reduced-motion clamping, and style calls with zero flakiness in milliseconds, which catches the structural bugs that usually break Canvas renderers. It will not tell you if a collar overlaps an ear by 3 pixels, if a contrast ratio looks muddy on a real display, or if a browser-specific path winding rule fills a bezier curve unexpectedly. You still need visual checks in a real browser when authoring or tweaking artwork geometry.</p>
<p>Second, removing module-level globals means threading a caller-owned rig object (<code>rig?: DuckSceneRig</code> or <code>animState?: DuckAnimState</code>) through your scene drawing signatures. In Working With Duck, that added one optional parameter to <code>drawDuck</code>, <code>drawOfficeScene</code>, <code>drawDogParkScene</code>, and <code>drawBathtubScene</code>, plus the <code>sceneRigRef</code> wrapper in <code>WorkingWithDuck.tsx</code>. The signatures get one argument longer, and every caller that wants continuity across frames must pass the same rig reference rather than forgetting it and silently falling back to a fresh default state.</p>

<h2>Checklist for stateless 2D Canvas rigs</h2>
<p>If you are refactoring an existing 2D Canvas renderer or starting a new procedural character rig, five concrete rules prevent most of the bugs we hit:</p>
<ol>
  <li>Move every frame-to-frame timer, facing memory, and particle buffer out of module scope into a plain caller-owned rig struct allocated per mount (for example, via a React <code>useRef</code>).</li>
  <li>Give cosmetic particles and trails their own seeded RNG stream inside the rig so reduced-motion toggles or dropped frames never shift gameplay RNG outcomes.</li>
  <li>Anchor ground shadows and waterline rings inside <code>ctx.save()</code> before applying vertical jump lifts, horizontal flips, or squash-and-stretch scales, and always close with <code>ctx.restore()</code> before drawing labels or HUD overlays.</li>
  <li>Compute every animated offset in one pure frame function that takes a single <code>calm</code> boolean and checks it before applying engine-populated oscillation angles.</li>
  <li>Test multi-instance isolation, transform ordering, reduced-motion clamping, and gameplay-state immutability in Node with a lightweight recording <code>Proxy</code> over <code>CanvasRenderingContext2D</code>, and reserve browser visual checks for artwork layout and pixel appearance.</li>
</ol>
<p>Pulling the animation math into a plain TypeScript module with explicit state makes 2D Canvas code behave like any other deterministic subsystem. Multiple instances stop fighting over hidden globals, reduced motion stays consistent across every scene, and regressions in transform order or state isolation show up in a fast Node test before they ever reach a browser.</p>
`.trim(),
};
