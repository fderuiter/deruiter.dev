import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-51",
  slug: "browser-canvas-stage-fit-geometry-and-dpr",
  title:
    "Responsive 2D Browser Canvas Sizing With GCD Aspect Snapping, Re-Arming DPR Queries, and Explicit GPU Release",
  dek: "How separating CSS layout boxes from bitmap backing stores, snapping fractional aspect ratios by greatest common divisor, re-arming dppx media queries, filtering mobile URL bar growth, and zeroing canvas dimensions on unmount keep 2D browser graphics sharp on every screen.",
  pillar: "browser-graphics-engineering",
  tags: "canvas, browser-graphics, hidpi, dpr, resize-observer, responsive-design, testing",
  published: true,
  reading_time_minutes: 13,
  hero_image_url: null,
  created_at: new Date("2026-12-20T01:00:00.000Z"),
  updated_at: new Date("2026-12-30T23:10:00.000Z"),
  body: `
<p>Every browser game or 2D interactive canvas starts as a single HTML element and quickly runs into the same four rendering bugs. On a 1440px laptop, pixel art blurs because the CSS box lands on a fractional multiplier. On a 3x phone, a full-screen canvas allocates nine physical pixels per CSS pixel and stalls the mobile GPU. When a reader drags a browser window from a 1x external monitor onto a 2x laptop display, the backing store stays stale because nothing subscribed to the pixel ratio change. When a mobile browser collapses its URL bar during a touch gesture, a naive ResizeObserver refits the stage mid-play and shifts every hit target under the player's thumb.</p>

<p>The short answer is to pull every sizing decision out of individual views and into one pure geometry contract backed by three browser lifecycle rules: separate CSS layout dimensions from intrinsic bitmap dimensions, snap fractional widths to whole-pixel aspect steps, track display density through a self-re-arming resolution media query, ignore height-only mobile URL bar expansion, and zero canvas dimensions on unmount so mobile browsers release GPU surfaces immediately.</p>

<p>Before unifying the games in <a href="/arcade">the arcade</a>, each title solved those four bugs on its own. Retro Labyrinth maintained separate integer and fill boxes, another title paired custom resolution math with a one-off observer, and a third carried its own room-fitting rules. Across desktop, tablet, and phone shells, those copies drifted until fixing a coordinate bug in one game left two others broken. I covered the broader view-splitting layout in <a href="/blog/one-game-three-screens">One Game, Three Screens</a> and deterministic simulation timing in <a href="/blog/sub-pixel-canvas-deterministic-browser-physics">sub-pixel canvas physics</a>. This post focuses on the sizing geometry and browser lifecycle rules that keep 2D canvases sharp, aligned, and predictable across every viewport.</p>

<p>The foundational distinction comes straight from the <a href="https://html.spec.whatwg.org/multipage/canvas.html#concept-canvas-set-bitmap-dimensions">WHATWG HTML Living Standard (Canvas bitmap dimensions)</a>. A canvas element has two independent sizes: its CSS layout box on the page and its intrinsic output bitmap (two non-negative integer attributes defaulting to 300 by 150). Treating those two sizes as one number causes blurry HiDPI text, shimmering sprites, and skewed pointer math. Keeping them separate lets the layout shell decide where the stage sits while a pure sizing layer computes exact CSS pixels, device-pixel backing dimensions, and inverse pointer transforms.</p>

<h2>Pure geometry and GCD whole-pixel aspect snapping</h2>

<p>A sizing layer works best when every function inside it is pure and total. Zero, negative, non-numeric, or infinite inputs should return an empty or 1x box rather than propagating invalid numbers into DOM styles or canvas transforms. That single discipline makes the entire geometry contract fast to verify in plain Node unit tests with zero DOM mocking.</p>

<p>When a canvas runs in fractional mode (filling a touch cabinet or rendering crisp vector graphics and text at a fixed aspect ratio), a subtle seam appears if you only round CSS width down to a whole pixel. Consider a 240 by 144 logical stage (15 by 9 tiles of 16 art pixels, a 5:3 aspect ratio) placed inside a measured 316 by 264 CSS pixel slot. Setting the CSS width to 316 produces a CSS height of 189.6 pixels. That fractional height leaves a half-pixel hairline seam along the bottom border and causes HTML overlays to sit half a pixel off the canvas edge.</p>

<p>To keep both CSS dimensions exact integers, the sizing step reduces the logical width and height by their greatest common divisor (Euclid's algorithm) and takes the reduced width as the snapping increment. For 240 by 144, the greatest common divisor is 48, which leaves a width step of 5 CSS pixels. Every multiple of 5 pixels in width guarantees an exact multiple of 3 pixels in height. Inside that 316 by 264 slot, snapping width down to the nearest multiple of 5 yields 315 pixels wide and an exact 189 pixels tall. A 16:9 stage snaps in 16px steps, and a 1:1 stage snaps in 1px steps.</p>

<p>That trick needs an upper bound. An aspect ratio like 1366 by 768 reduces to 683:384, which would demand a 683px width step and throw away hundreds of pixels of usable screen space. Capping the snap step at 32 CSS pixels avoids that cliff. Whenever the reduced width exceeds 32 pixels, or when the logical aspect ratio itself uses fractional units (such as 4.5 by 3), the snap step falls back to 1 pixel and lets height follow the exact aspect ratio inside the slot.</p>

<p>Floating-point arithmetic introduces one more corner case. In integer scaling mode, multiplying a slot by a fractional display ratio like 1.5x and dividing by a logical dimension can produce 2.9999999999999996 when the true mathematical fit is an exact 3x. Adding a tiny epsilon (one part in a million) before taking the floor prevents IEEE 754 rounding noise from demoting a clean 3x stage down to 2x.</p>

<h2>Integer and fractional fit modes with inverse coordinate mapping</h2>

<p>Different 2D games have conflicting visual priorities. Nearest-neighbor pixel art breaks the instant one art pixel spans three physical pixels while its neighbor spans four. Vector graphics, crisp HUD text, and compact phone touch cabinets prioritize filling the available playfield cleanly without heavy letterboxing. Splitting the geometry solver into two explicit modes (integer mode and fractional mode) serves both without muddling either.</p>

<table>
  <thead>
    <tr>
      <th>Sizing property</th>
      <th>Integer mode</th>
      <th>Fractional mode</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Target rendering style</td>
      <td>Nearest-neighbor pixel art where every art pixel must span identical physical device pixels</td>
      <td>Vector art, crisp text, or touch cabinets that need maximum playfield area</td>
    </tr>
    <tr>
      <td>Scale calculation</td>
      <td>Largest whole number of physical device pixels per logical unit that fits the slot, respecting a minimum floor</td>
      <td>Snapped CSS width divided by logical width, scaled by the capped device pixel ratio for the backing bitmap</td>
    </tr>
    <tr>
      <td>Default minimum scale</td>
      <td>At least 1 whole pixel per logical unit (rounded up, never below 1)</td>
      <td>Zero by default, so the backing store follows the CSS box unless the caller specifies a minimum floor</td>
    </tr>
    <tr>
      <td>When the slot is smaller than the floor</td>
      <td>Keeps the full floor backing store and shrinks the CSS display box to fit inside the slot</td>
      <td>Keeps the floor backing resolution while scaling the CSS display box down to stay within the slot</td>
    </tr>
  </tbody>
</table>

<p>The critical detail in integer mode is that it counts physical device pixels rather than CSS pixels. On a 2x display, a 773 by 464 CSS slot gives 1,546 by 928 physical pixels. For a 240 by 144 stage, that fits a 6x integer scale (a 1440 by 864 backing bitmap shown inside a 720 by 432 CSS box, giving an exact one-to-one mapping between backing pixels and physical display pixels). On a 1.5x Windows display, the same slot still lands on a whole number of physical pixels per art pixel so nearest-neighbor sprites stay sharp with zero shimmer. If a viewport shrinks below the minimum scale floor, the backing store keeps full detail while the CSS box scales down cleanly inside the container without overflowing.</p>

<p>Fractional mode flips that priority. It finds the largest contained width inside the slot, snaps that CSS width down to the reduced GCD step, derives the matching whole-pixel CSS height, and multiplies by the effective device pixel ratio to obtain the backing bitmap dimensions. When a small thumbnail or preview passes a minimum scale of 1, the backing store stays at full logical resolution before browser downscaling so fine strokes and labels stay legible.</p>

<p>Once the canvas is sized, pointer input and HTML overlays have to stay locked to the rendered pixels. Because both fit modes preserve the logical aspect ratio strictly, horizontal and vertical axes share one uniform scale factor: live bounding box width divided by logical width. Converting pointer client coordinates into logical stage coordinates reads the canvas's live bounding rectangle, guards against zero-width division with a small positive floor, subtracts the box origin, divides by the uniform scale, and reports whether the pointer landed inside the stage bounds. Running the exact inverse maps logical game coordinates back to client pixels so tooltips, markers, and floating status cards anchor directly onto sprites without secondary scale state drifting out of sync.</p>

<h2>DPR capping and re-arming dppx media queries</h2>

<p>Under the <a href="https://drafts.csswg.org/cssom-view/#dom-window-devicepixelratio">W3C CSSOM View Module (Window.devicePixelRatio)</a>, the browser reports 1 when no output device exists and otherwise returns the ratio between CSS pixels and physical device pixels at the current zoom factor. Modern phones routinely report a ratio of 3. Rendering a full-bleed 2D canvas at 3x pushes 9 physical pixels per CSS pixel, which demands 2.25 times the fill rate and GPU memory of 2x for a visual difference that rarely shows up during motion.</p>

<p>Capping the effective device pixel ratio at 2 by default protects frame pacing and GPU memory on high-density phones, with two deliberate escape hatches:</p>

<ul>
  <li>Desktop pixel-art views running in integer mode can opt out of the cap by passing an unbounded ceiling. Capping a 3x display at 2x in integer mode would force the browser compositor to stretch nearest-neighbor pixels by 1.5x, reintroducing uneven pixel widths. On phones, where the touch cabinet already runs in fractional mode, the 2x cap keeps fill rate and memory well within budget.</li>
  <li>The cap enforces no 1x floor. If a reader zooms a desktop browser out to 50% or 75%, the reported pixel ratio drops below 1 (such as 0.5). Preserving the true sub-1x ratio avoids oversizing the backing store on zoomed-out pages, while invalid values like zero, negative numbers, or non-finite inputs fall back safely to 1.</li>
</ul>

<p>Reading the pixel ratio once on mount misses two common user actions: zooming the page and dragging a window between a 1x external monitor and a 2x laptop panel. Browsers expose no dedicated pixel-ratio change event on the window object. Instead, the <a href="https://www.w3.org/TR/mediaqueries-4/#resolution">W3C Media Queries Level 4 specification (Section 5.1, resolution)</a> defines the resolution media feature in dots per CSS pixel (dppx), which reflects both display density and browser zoom.</p>

<p>The catch is that an exact equality media query such as 2dppx fires a change event only once when the ratio leaves 2. If a reader moves a window from 1x to 2x and then zooms to 2.5x, a query armed at 1x stays silent after the first transition unless you tear it down and register a fresh query for the new ratio. The clean browser pattern wraps that disarm-and-re-arm cycle inside a single subscription connected to React's external store synchronization hook, returning 1 during server rendering so hydration never mismatches. Every density change disarms the old media query listener, arms a new query for the current ratio, and notifies React without polling on animation frames or leaking listeners.</p>

<h2>Mobile URL bar hysteresis, ResizeObserver lifecycle, and GPU teardown</h2>

<p>Correct sizing math is only half the problem. The other half is surviving browser layout churn without reallocating the canvas at the wrong moment or leaving GPU textures stranded when a view unmounts.</p>

<p>On mobile Safari and mobile Chrome, scrolling or touching the screen frequently collapses the browser URL bar, growing viewport height by 50 to 90 CSS pixels while width stays constant. If a stage hook refits on every ResizeObserver callback, the canvas jumps larger mid-gesture, reallocates its backing bitmap, clears its 2D context, and shifts the touch controls beneath it. Seconds later the URL bar slides back in and the stage jumps again.</p>

<p>An asymmetric slot-acceptance filter stops that bounce cleanly:</p>

<ul>
  <li>Whenever the floored container width changes (window resize, split-screen drag, or device rotation), refit immediately.</li>
  <li>Whenever the floored container height shrinks (an on-screen keyboard opens, a banner appears, or the URL bar expands past the initial measurement), refit immediately so the canvas never overflows its slot.</li>
  <li>Whenever only the height grows while width stays identical (a mobile URL bar collapses), ignore the growth and preserve the current fit until the next width change.</li>
  <li>Whenever the container temporarily collapses to zero width or zero height (inside a hidden tab or mid-transition frame), ignore the zero measurement and hold the last valid fit so the canvas never flashes blank.</li>
</ul>

<p>Responsive shells also create a subtle observer lifecycle bug when a stage container gets reparented across orientation or breakpoint layouts. An effect with an empty dependency list would keep observing a detached DOM node after a shell swap. Checking after commits whether the current stage element still matches the observed node costs one reference comparison in the steady state. When the element identity changes, the hook disconnects the old ResizeObserver, measures the new node immediately, and attaches a fresh observer, with a dedicated unmount effect handling final cleanup.</p>

<p>Engineers often ask why we observe standard CSS content-box dimensions plus a separate dppx media query instead of observing device-pixel-content-box directly. The <a href="https://www.w3.org/TR/resize-observer-1/#dom-resizeobserverboxoptions-device-pixel-content-box">W3C Resize Observer Level 1 specification (device-pixel-content-box)</a> defines that box option as the element's content box in integer physical pixels before CSS transforms. That mode shines for full-bleed WebGL viewports that must match physical pixels one-to-one without aspect snapping. Here, the observed element is a CSS layout slot rather than the canvas itself, the geometry solver needs CSS pixels to apply GCD aspect snapping and mobile URL bar hysteresis independently of DPR capping, and default content-box observation works identically across browsers and headless test environments without feature-detection branches.</p>

<p>Finally, unmounting a React component detaches the canvas from the DOM, yet mobile browsers (especially iOS WebKit) can retain the GPU-backed surface until garbage collection runs. Under the WHATWG HTML Living Standard's bitmap-dimension reset algorithm, assigning a new width or height clears the rendering context and resizes the backing store. Setting both dimensions to 0 on unmount explicitly releases the GPU surface right away, and typing the teardown helper against any object with numeric width and height lets the same routine release both on-screen canvases and offscreen scratch buffers.</p>

<h2>Property-based verification and honest trade-offs</h2>

<p>Canvas sizing code fails on awkward inputs: a 0.25px slot during a flex transition, a non-numeric DPR in a stubbed environment, a 1366 by 768 aspect ratio, or a 1.5x Windows display scale. Hand-written viewport examples catch the desktop sizes you remember to test, while property-based testing over thousands of random slots, pixel ratios, aspect ratios, and options catches the arithmetic corners you forget.</p>

<p>Five invariants run continuously against the geometry contract:</p>

<ul>
  <li>Every output dimension and scale factor is finite and non-negative, and the CSS box never exceeds the measured slot even under zero, negative, non-numeric, or infinite inputs.</li>
  <li>Both CSS dimensions and rounded backing-store dimensions preserve the logical aspect ratio within floating-point and whole-pixel rounding bounds.</li>
  <li>In integer mode, scale is always a whole integer of at least 1 and always equals the largest whole step that fits inside the physical pixel slot.</li>
  <li>In fractional mode, CSS width is always an exact multiple of the reduced GCD snap step (or 1 when the reduced width exceeds 32).</li>
  <li>Mapping arbitrary logical coordinates to client coordinates and back again round-trips within one part in a million across random box widths.</li>
</ul>

<p>Browser lifecycle behavior sits in separate DOM test suites using a manual ResizeObserver double and a stubbed media-query registry to verify mobile URL bar collapse and return, zero-size collapse preservation, zero redundant re-renders when dimensions stay unchanged, observer disconnect on unmount, observer re-attachment after reparenting, live backing-store updates on DPR transitions, 2x DPR capping, and safe 0x0 canvas teardown.</p>

<p>Every boundary in this architecture carries a real trade-off:</p>

<ul>
  <li>Integer mode leaves visible letterboxing on viewports sitting just below the next whole multiple. A 1440 by 900 desktop window with a 940 by 564 slot stays at 3x (720 by 432) rather than stretching to fill the container, because even a 1.3x stretch turns crisp 16 by 16 pixel art into uneven columns.</li>
  <li>Capping fractional canvases at 2x on 3x phones trades away slight sub-pixel crispness on ultra-thin hairlines in exchange for cutting pixel fill count by more than half (4x versus 9x physical pixels per CSS pixel) and staying well under mobile GPU memory ceilings.</li>
  <li>Ignoring height-only growth means that after a mobile URL bar collapses, the canvas does not expand into the newly freed vertical band until the viewport width changes (such as rotating the phone). Keeping the stage and thumb controls stationary mid-game matters far more than reclaiming 60 pixels of vertical margin.</li>
</ul>

<p>Whenever a web app maintains more than one 2D canvas surface across desktop and mobile viewports, consolidating the sizing rules into one pure geometry module and one lifecycle hook pays back immediately. Separate CSS layout size from bitmap dimensions, snap fractional widths by the reduced GCD step up to a sensible ceiling, re-arm a dppx media query on every density change, ignore height-only mobile URL bar expansion, and zero canvas dimensions to 0 by 0 on unmount. Every new canvas surface inherits crisp rendering and accurate pointer math without copying fragile sizing logic across views.</p>
`.trim(),
};
