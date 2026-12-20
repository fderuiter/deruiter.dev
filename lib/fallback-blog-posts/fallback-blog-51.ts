import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-51",
  slug: "browser-canvas-stage-fit-geometry-and-dpr",
  title:
    "One sizing rule for browser canvases: GCD aspect snapping, re-arming DPR queries, and GPU release",
  dek: "How a single pure sizing function, a re-arming dppx media query, a mobile URL bar filter, and explicit 0x0 canvas teardown keep 2D browser canvases sharp and stable across every screen.",
  pillar: "browser-graphics-engineering",
  tags: "canvas, browser-graphics, hidpi, dpr, resize-observer, responsive-design, typescript, testing",
  published: true,
  reading_time_minutes: 11,
  hero_image_url: null,
  created_at: new Date("2026-12-20T01:00:00.000Z"),
  updated_at: new Date("2026-12-20T01:00:00.000Z"),
  body: `
<p>Every browser game or 2D visualization starts with a simple canvas element and ends up fighting the same four bugs. On a 1440px laptop, pixel art blurs because the CSS box lands on a fractional multiplier. On a 3x phone, a full-screen canvas allocates nine physical pixels per CSS pixel and stalls the GPU. When a reader drags a browser window from a 1x external monitor onto a 2x laptop display, the backing store stays stale because nothing subscribed to the pixel ratio change. When a mobile browser collapses its URL bar during a touch gesture, a naive <code>ResizeObserver</code> refits the stage mid-play and shifts every hit target under the player's thumb.</p>
<p>Before unifying the arcade here, each game solved those problems on its own. Retro Labyrinth had separate integer and fill boxes, another game paired <code>computeCanvasResolution</code> with a bespoke observer, and a third carried its own room-fitting math. Across desktop, tablet, and phone shells, those copies drifted until a fix in one game left two others broken. I covered the broader view-splitting architecture in <a href="/blog/one-game-three-screens">One Game, Three Screens</a>, so this post stays focused on the sizing pipeline itself: how one pure geometry module, one React hook, and one explicit teardown helper keep 2D canvases sharp, aligned, and predictable on every screen.</p>
<p>The core distinction comes straight from the <a href="https://html.spec.whatwg.org/multipage/canvas.html#concept-canvas-set-bitmap-dimensions">WHATWG HTML Living Standard (Canvas bitmap dimensions)</a>. A <code>&lt;canvas&gt;</code> element has two independent sizes: its CSS layout box (<code>style.width</code> and <code>style.height</code>) and its intrinsic output bitmap (the <code>width</code> and <code>height</code> content attributes, which are non-negative integers defaulting to 300 and 150). Treating those two sizes as one number is what causes blurry HiDPI text and skewed pointer math. Separating them cleanly in a pure function lets the layout shell decide where the stage sits while the math module decides exact CSS pixels, device-pixel backing dimensions, and pointer transforms.</p>

<h2>Pure geometry and GCD whole-pixel aspect snapping</h2>
<p>The entire sizing rule lives in <code>lib/arcade/core/stage-fit.ts</code>. Every function in that file is pure and total: zero, negative, <code>NaN</code>, or infinite inputs return an empty or 1x box rather than propagating <code>NaN</code> into DOM attributes or canvas transforms. That property makes the sizing contract easy to test in Node with zero DOM mocking.</p>
<p>When a canvas runs in <code>fractional</code> mode (filling a touch slot or rendering vector and text graphics at a fixed aspect ratio), one subtle layout bug shows up immediately if you only clamp width to an integer CSS pixel. Take a 240x144 logical stage (15x9 tiles of 16 art pixels, a 5:3 aspect ratio). Suppose the measured slot is 316x264 CSS pixels. If you set <code>cssWidth = 316</code>, then <code>cssHeight = 316 * 144 / 240 = 189.6</code> CSS pixels. A fractional CSS height creates a half-pixel seam along the bottom edge and makes DOM overlays sit half a pixel off the canvas border.</p>
<p>To keep both CSS dimensions exact integers, <code>stageSnapStep</code> reduces the aspect ratio with Euclid's algorithm (<code>greatestCommonDivisor</code>) and takes the smallest whole width whose matching height is also a whole number:</p>

<pre><code class="language-ts">const MAX_SNAP_STEP = 32;
const SCALE_EPSILON = 1e-6;

function greatestCommonDivisor(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y &gt; 0) {
    [x, y] = [y, x % y];
  }
  return x;
}

export function stageSnapStep(aspect: StageAspect): number {
  const { width, height } = safeAspect(aspect);
  if (!Number.isInteger(width) || !Number.isInteger(height)) return 1;
  const step = width / greatestCommonDivisor(width, height);
  return step &lt;= MAX_SNAP_STEP ? step : 1;
}</code></pre>

<p>For 240x144, <code>greatestCommonDivisor(240, 144)</code> is 48, so <code>width / 48 = 5</code>. Every multiple of 5 CSS pixels in width produces an exact integer height (multiples of 3 CSS pixels). In that 316x264 slot, <code>Math.floor(316 / 5) * 5</code> snaps <code>cssWidth</code> to 315px, and <code>315 * 144 / 240</code> lands on an exact 189px height. A 16:9 stage gets a 16px step, and a 1:1 stage gets a 1px step.</p>
<p>There is an obvious upper bound to this trick. An aspect like 1366x768 reduces to 683:384, which would demand a 683px CSS width step and throw away hundreds of pixels of usable screen space. That is why <code>MAX_SNAP_STEP = 32</code> caps the snap increment. Whenever the reduced width exceeds 32px, or when the logical aspect itself contains fractional units (such as 4.5x3), <code>stageSnapStep</code> falls back to 1px and lets <code>cssHeight</code> keep the exact ratio within the slot.</p>
<p><code>SCALE_EPSILON = 1e-6</code> guards the other floating-point edge case. In <code>integer</code> mode, dividing a slot by an aspect ratio after multiplying by a fractional DPR (such as 1.5x) can yield <code>2.9999999999999996</code> when the slot is mathematically an exact 3x fit. Calling <code>Math.floor(fit + SCALE_EPSILON)</code> stops IEEE 754 rounding noise from dropping a valid 3x stage down to 2x.</p>

<h2>Integer vs fractional fit modes and coordinate inverse mapping</h2>
<p><code>computeStageFit(slot, devicePixelRatio, options)</code> sanitizes the slot and aspect, caps the DPR, and dispatches to either <code>integerFit</code> or <code>fractionalFit</code>. Separating the two modes keeps pixel art crisp without forcing vector and text canvases into heavy letterboxing:</p>

<table>
  <thead>
    <tr>
      <th>Property</th>
      <th><code>integer</code> mode</th>
      <th><code>fractional</code> mode</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Target rendering style</td>
      <td>Nearest-neighbor pixel art where every art pixel must span identical device pixels</td>
      <td>Vector art, crisp text, or touch cabinets that need maximum playfield area</td>
    </tr>
    <tr>
      <td>Scale calculation</td>
      <td><code>Math.max(floor, Math.floor(fit + SCALE_EPSILON))</code> device pixels per game unit</td>
      <td><code>backingWidth / aspect.width</code> after snapping CSS width to <code>stageSnapStep</code></td>
    </tr>
    <tr>
      <td>Default <code>minScale</code></td>
      <td><code>1</code> (rounded up via <code>Math.ceil</code>, never below 1)</td>
      <td><code>0</code> (backing store follows the CSS box unless a floor is passed)</td>
    </tr>
    <tr>
      <td>When slot is smaller than floor</td>
      <td>Keeps the floor backing store and shrinks CSS box via <code>containBox</code></td>
      <td>Keeps <code>floorWidth</code> backing store while CSS box stays inside the slot</td>
    </tr>
  </tbody>
</table>

<p>In <code>integerFit</code>, the key detail is that it counts device pixels rather than CSS pixels:</p>

<pre><code class="language-ts">function integerFit(
  slotWidth: number,
  slotHeight: number,
  aspect: StageAspect,
  dpr: number,
  minScale: number
): StageFit {
  const floor = Math.max(1, Math.ceil(finiteOr(minScale, 1)));
  const fit = Math.min(
    (slotWidth * dpr) / aspect.width,
    (slotHeight * dpr) / aspect.height
  );
  const scale = Math.max(floor, Math.floor(fit + SCALE_EPSILON));
  const backingWidth = Math.round(aspect.width * scale);
  const backingHeight = Math.round(aspect.height * scale);
  const fits = fit &gt;= scale;
  const box = fits
    ? { width: backingWidth / dpr, height: backingHeight / dpr }
    : containBox(slotWidth, slotHeight, aspect);
  return {
    cssWidth: Math.min(slotWidth, box.width),
    cssHeight: Math.min(slotHeight, box.height),
    backingWidth,
    backingHeight,
    scale,
    dpr,
    step: 0,
  };
}</code></pre>

<p>Working in device pixels means a 773x464 CSS slot on a 2x display gets <code>scale = 6</code> instead of 3, giving a 1440x864 backing store shown at 720x432 CSS pixels (one backing pixel per physical device pixel). On a 1.5x display, the same slot still lands on a whole number of physical pixels per art pixel so nearest-neighbor sprites never shimmer. If the slot is narrower than the <code>minScale</code> floor (or a hair short of the snapped scale because of <code>SCALE_EPSILON</code>), <code>fits</code> becomes <code>false</code>: the backing store keeps full detail at <code>scale</code> and <code>containBox</code> shrinks the CSS box to fit inside the slot without overflowing.</p>
<p><code>fractionalFit</code> flips the priority. It finds the largest contained width, snaps <code>cssWidth</code> down to a multiple of <code>stageSnapStep(aspect)</code>, computes <code>cssHeight</code>, and multiplies by <code>dpr</code> to get <code>naturalWidth = Math.round(cssWidth * dpr)</code>. If a caller passes a positive <code>minScale</code> (for instance <code>minScale: 1</code> so a small preview still renders at logical resolution before downscaling), <code>backingWidth</code> takes <code>Math.max(naturalWidth, floorWidth)</code> and derives <code>backingHeight</code> from the aspect ratio so text and lines stay legible.</p>
<p>Once the canvas is on screen, pointer input and DOM overlays have to agree with the rendered pixels. Because the CSS box always preserves the logical aspect ratio, both axes share a single scale factor: <code>rect.width / logical.width</code>. <code>stageViewportMetrics</code> builds a zero-offset <code>ViewportMetrics</code> struct from the canvas's live <code>getBoundingClientRect()</code>, and <code>mapClientToStage</code> delegates to <code>screenToGameCoords</code> in <code>lib/arcade/core/viewport.ts</code> (which guards against division by zero with <code>Math.max(0.0001, metrics.scale)</code>) before returning <code>{ x, y, inside }</code>. <code>mapStageToClient</code> runs the exact inverse so DOM tooltips, health bars, or cards can anchor onto logical game coordinates.</p>
<p>In production, <code>components/retro-labyrinth/parts/MazeCanvas.tsx</code> binds the result directly onto <code>InteractiveCanvas</code>: <code>width={fit?.backingWidth ?? LOGICAL_WIDTH}</code>, <code>height={fit?.backingHeight ?? LOGICAL_HEIGHT}</code>, and inline CSS <code>width: \`\${fit.cssWidth}px\`</code> and <code>height: \`\${fit.cssHeight}px\`</code>. When the mouse moves, <code>handleMouseMove</code> passes <code>event.clientX</code>, <code>event.clientY</code>, and <code>event.currentTarget.getBoundingClientRect()</code> into <code>toGame</code> and divides by tile size to pick the hovered cell. There is no secondary scale state to fall out of sync.</p>

<h2>DPR capping and re-arming dppx media queries</h2>
<p>Under the <a href="https://drafts.csswg.org/cssom-view/#dom-window-devicepixelratio">W3C CSSOM View Module (Window.devicePixelRatio)</a>, <code>window.devicePixelRatio</code> returns 1 when there is no output device and otherwise returns the ratio between CSS pixels and physical device pixels at the document's current scale factor. On modern phones, that ratio is commonly 3. Rendering a 2D game at 3x pushes 9 physical pixels per CSS pixel, which costs 2.25x the fill rate and GPU memory of 2x for a visual difference that rarely shows up in motion.</p>
<p><code>lib/arcade/core/viewport.ts</code> sets the shared default at <code>MAX_CANVAS_DPR = 2</code>, and <code>capStageDpr</code> enforces it in <code>lib/arcade/core/stage-fit.ts</code>:</p>

<pre><code class="language-ts">export function capStageDpr(
  devicePixelRatio: number,
  maxDpr: number = MAX_CANVAS_DPR
): number {
  const cap =
    maxDpr === Number.POSITIVE_INFINITY ||
    (Number.isFinite(maxDpr) && maxDpr &gt; 0)
      ? maxDpr
      : MAX_CANVAS_DPR;
  const dpr =
    Number.isFinite(devicePixelRatio) &amp;&amp; devicePixelRatio &gt; 0
      ? devicePixelRatio
      : 1;
  return Math.min(dpr, cap);
}</code></pre>

<p>Notice two deliberate choices here. First, callers can pass <code>maxDpr: Number.POSITIVE_INFINITY</code> when exact native pixels matter. <code>MazeCanvas.tsx</code> uses <code>MAZE_MAX_DPR = Number.POSITIVE_INFINITY</code> by default on desktop because capping a 3x display at 2x in <code>integer</code> mode would force the browser compositor to stretch nearest-neighbor art by 1.5x and introduce uneven pixel widths. On phones, where the touch cabinet already runs in <code>fractional</code> mode, the view passes a 2x cap to save fill rate and memory.</p>
<p>Second, <code>capStageDpr</code> has no 1x floor. If a user zooms a desktop browser out to 50% or 75%, <code>window.devicePixelRatio</code> drops below 1 (for example, 0.5). Keeping the true ratio avoids oversizing the backing store on zoomed-out pages, whereas invalid values like <code>0</code>, negative numbers, or <code>NaN</code> fall back safely to 1.</p>
<p>Reading <code>window.devicePixelRatio</code> once on mount is not enough, because the ratio changes whenever a user zooms the page or drags the browser window between a 1x and a 2x display. There is no <code>devicepixelratiochange</code> event on <code>window</code>. Instead, the <a href="https://www.w3.org/TR/mediaqueries-4/#resolution">W3C Media Queries Level 4 specification (Section 5.1, resolution)</a> defines the <code>resolution</code> media feature in <code>dppx</code> units (dots per CSS pixel), reflecting both display density and page zoom.</p>
<p>The catch is that an exact equality query like <code>(resolution: 2dppx)</code> only fires a <code>change</code> event when the ratio leaves 2. If the user moves from 1x to 2x and then zooms to 2.5x, a query created at 1x will never fire a second time unless you tear it down and register a new query for the current ratio. In <code>components/arcade/stage/useStageFit.ts</code>, <code>subscribeDevicePixelRatio</code> handles that re-arming cycle cleanly and plugs straight into React's <code>useSyncExternalStore</code>:</p>

<pre><code class="language-ts">function subscribeDevicePixelRatio(onChange: () =&gt; void): () =&gt; void {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return () =&gt; {};
  }
  let query: MediaQueryList | null = null;
  const handle = () =&gt; {
    arm();
    onChange();
  };
  const disarm = () =&gt; {
    if (query &amp;&amp; typeof query.removeEventListener === "function") {
      query.removeEventListener("change", handle);
    }
    query = null;
  };
  function arm() {
    disarm();
    try {
      query = window.matchMedia(
        \`(resolution: \${window.devicePixelRatio || 1}dppx)\`
      );
    } catch {
      query = null;
    }
    if (query &amp;&amp; typeof query.addEventListener === "function") {
      query.addEventListener("change", handle);
    }
  }
  arm();
  return disarm;
}</code></pre>

<p>Wiring <code>subscribeDevicePixelRatio</code>, <code>readDevicePixelRatio</code>, and <code>serverDevicePixelRatio</code> (which returns <code>1</code> during SSR) into <code>useSyncExternalStore</code> avoids hydration mismatches and keeps DPR tracking strictly event-driven. React never polls <code>window.devicePixelRatio</code> on animation frames, and every transition automatically disarms the previous <code>MediaQueryList</code> before arming the next one so listeners never leak.</p>

<h2>Mobile URL bar hysteresis, ResizeObserver lifecycle, and GPU teardown</h2>
<p>Getting the math right is only half the work. The other half is surviving browser layout churn without resizing the canvas at the wrong time or leaking GPU textures when a view unmounts.</p>
<p>On mobile Safari and mobile Chrome, scrolling or touching the screen frequently collapses the browser URL bar, growing the viewport height by 50 to 90 CSS pixels while the width stays constant. If a stage hook refits on every <code>ResizeObserver</code> callback, the canvas jumps larger mid-gesture, reallocates its backing store, clears its 2D context, and shifts the thumb docks below it. Then the URL bar slides back in and the stage jumps again.</p>
<p><code>useStageFit.ts</code> prevents that bounce with a five-line filter named <code>acceptsSlot</code>:</p>

<pre><code class="language-ts">function acceptsSlot(prev: StageSlot | null, next: StageSlot): boolean {
  if (!prev) return true;
  if (prev.width === next.width &amp;&amp; prev.height === next.height) return false;
  if (Math.floor(next.width) !== Math.floor(prev.width)) return true;
  return Math.floor(next.height) &lt; Math.floor(prev.height);
}</code></pre>

<p>The rule is asymmetric on purpose:</p>
<ul>
  <li>If the floored width changes (window resize, split-screen drag, or phone rotation), refit immediately.</li>
  <li>If the floored height shrinks (a keyboard opens, a banner appears, or a URL bar expands past the initial measurement), refit immediately so the canvas never overflows its slot.</li>
  <li>If only the height grows (a mobile URL bar collapses), ignore the resize and keep the stable fit until the next width change.</li>
  <li>If the element collapses to zero width or zero height (for instance, inside a hidden tab or a transition frame), <code>measure</code> returns early and preserves the last valid fit instead of flashing a 0x0 canvas.</li>
</ul>
<p>There is also a subtle React lifecycle case when a responsive game moves its stage slot between shells. In <code>components/arcade/stage/ArcadeStages.tsx</code>, <code>PhoneStage</code> and <code>TabletStage</code> render the <code>.arcade-stage-slot</code> container inside different grid templates depending on orientation and device class. If a parent wraps or reparents the element attached to <code>ref.current</code>, a <code>useEffect</code> with an empty dependency array would keep observing the detached DOM node forever. <code>useStageFit</code> solves this with a layout effect that checks <code>element === observedRef.current</code> after commits: when the node identity is unchanged it returns in one comparison, and when <code>ref.current</code> points to a new element it disconnects the old <code>ResizeObserver</code>, forces a fresh measurement via <code>measure(true)</code>, and observes the new node. A separate mount/unmount <code>useEffect</code> disconnects the observer on teardown.</p>
<p>One question engineers often ask here is why we observe default <code>content-box</code> sizing plus a separate DPR media query instead of observing <code>device-pixel-content-box</code> directly. The <a href="https://www.w3.org/TR/resize-observer-1/#dom-resizeobserverboxoptions-device-pixel-content-box">W3C Resize Observer Level 1 specification (device-pixel-content-box)</a> defines <code>device-pixel-content-box</code> as the element's content box in integer device pixels prior to CSS transforms. That box option is ideal for a full-bleed WebGL viewport that must match exact physical pixel boundaries one-to-one without snapping. Here, however, the slot is a CSS layout container (not the canvas itself), <code>computeStageFit</code> needs CSS dimensions to enforce <code>stageSnapStep</code> and <code>acceptsSlot</code> independently of DPR capping, and observing default <code>content-box</code> works across every browser and test environment (including JSDOM) without feature-detection branches.</p>
<p>Finally, unmounting a React component removes the <code>&lt;canvas&gt;</code> element from the DOM, but mobile browsers (especially iOS WebKit) can hold onto the GPU-backed surface until garbage collection runs. Under the WHATWG HTML Living Standard's <a href="https://html.spec.whatwg.org/multipage/canvas.html#concept-canvas-set-bitmap-dimensions">set bitmap dimensions</a> algorithm, assigning a new <code>width</code> or <code>height</code> resets the rendering context and resizes the output bitmap. Setting both dimensions to <code>0</code> explicitly releases the backing store right away. <code>lib/arcade/core/viewport.ts</code> wraps that in a tiny null-safe helper:</p>

<pre><code class="language-ts">export interface ReleasableCanvas {
  width: number;
  height: number;
}

export function releaseCanvas(
  canvas: ReleasableCanvas | null | undefined
): void {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}</code></pre>

<p>Typing the parameter as <code>ReleasableCanvas</code> lets the same helper tear down both on-screen <code>HTMLCanvasElement</code> instances and offscreen <code>OffscreenCanvas</code> scratch buffers on unmount.</p>

<h2>Property-based verification and honest trade-offs</h2>
<p>Canvas sizing bugs love weird inputs: a 0.25px slot during a flex animation, a <code>NaN</code> DPR from a mocked environment, a 1366x768 aspect ratio, or a 1.5x Windows display scale. Hand-written example tests catch the viewports you remember to test, while property-based tests catch the arithmetic corners you forget.</p>
<p>In <code>__tests__/arcade-stage-fit.test.ts</code>, we pair concrete desktop measurements (1024x768 through 2560x1440 at 1x and 2x) with <code>fast-check</code> properties over random slots, DPRs, aspects, and options. Five invariants run on every CI build:</p>
<ul>
  <li>Every field in <code>StageFit</code> is finite and non-negative, and <code>cssWidth</code> and <code>cssHeight</code> never exceed the measured slot even when inputs include <code>0</code>, <code>-10</code>, <code>NaN</code>, or <code>Infinity</code>.</li>
  <li>Both CSS dimensions and rounded backing-store dimensions preserve the logical aspect ratio within floating-point and whole-pixel rounding bounds.</li>
  <li>In <code>integer</code> mode, <code>scale</code> is always an integer at least 1, and it is always the largest whole step that fits inside <code>width * dpr</code> and <code>height * dpr</code>.</li>
  <li>In <code>fractional</code> mode, <code>cssWidth % fit.step</code> is always 0, where <code>fit.step</code> equals <code>stageSnapStep(aspect)</code>.</li>
  <li><code>mapStageToClient</code> followed by <code>mapClientToStage</code> round-trips arbitrary logical coordinates within <code>1e-6</code> across random box widths, and agrees identically with <code>screenToGameCoords</code>.</li>
</ul>
<p>DOM and browser lifecycle behavior is covered separately in <code>__tests__/arcade-stage-layouts.test.tsx</code> and <code>__tests__/arcade-viewport.test.ts</code>. Those suites use a manual <code>ResizeObserver</code> double and a stubbed <code>matchMedia</code> registry to verify mobile URL bar collapse (ignored) and return (shrunk), zero-size collapse preservation, zero unnecessary re-renders when dimensions do not change, observer disconnect on unmount, observer re-attachment when a slot moves into a new wrapper, live backing-store updates when the DPR media query fires, <code>MAX_CANVAS_DPR = 2</code> capping, and <code>releaseCanvas</code> zeroing dimensions safely.</p>
<p>Every boundary in this design carries a real trade-off, and it is worth stating them plainly:</p>
<ul>
  <li><code>integer</code> mode leaves visible letterboxing on viewports that sit just below the next whole multiple. For example, a 1440x900 desktop window with a 940x564 slot stays at 3x (720x432) rather than stretching to 940x564, because even a 1.3x stretch turns crisp 16x16 pixel art into uneven columns.</li>
  <li>Capping fractional canvases at <code>MAX_CANVAS_DPR = 2</code> on 3x phones trades away sub-pixel sharpness on fine hairlines in exchange for cutting pixel fill count by more than half (4x vs 9x physical pixels per CSS pixel) and staying well below mobile GPU memory limits.</li>
  <li>Ignoring height-only growth in <code>acceptsSlot</code> means that after a mobile URL bar collapses, the canvas does not expand into the newly freed vertical band until the viewport width changes (such as rotating the device). We accept that small unused strip because keeping the canvas and thumb controls stationary mid-game matters far more than reclaiming 60px of vertical margin.</li>
</ul>
<p>If you maintain more than one 2D canvas surface across desktop and mobile viewports, pulling the sizing math into a pure module pays back quickly. Separate CSS layout size from bitmap dimensions, snap fractional widths by the reduced aspect step up to a sensible cap, re-arm a <code>dppx</code> media query through <code>useSyncExternalStore</code>, filter out height-only mobile URL bar growth, and zero canvas dimensions to <code>0x0</code> on unmount. Once those rules live in one tested place, new views inherit sharp rendering and accurate pointer math without copying sizing code around.</p>
`,
};
