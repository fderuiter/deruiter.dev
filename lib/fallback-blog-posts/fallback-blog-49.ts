import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-49",
  slug: "2d-canvas-crt-post-processing-pipeline",
  title:
    "Building a 2D Canvas CRT Post-Processing Pipeline Without Per-Frame Allocations",
  dek: "How cached offscreen phosphor tiles, a four-pass 2D Canvas renderer, a twelve-game cabinet matrix, and reduced-motion shimmer guards keep retro display effects readable and fast.",
  pillar: "browser-graphics-engineering",
  tags: "canvas, 2d-graphics, crt, post-processing, accessibility, prefers-reduced-motion, typescript, browser-graphics, game-engineering",
  published: true,
  reading_time_minutes: 11,
  hero_image_url: null,
  created_at: new Date("2026-12-19T23:00:00.000Z"),
  updated_at: new Date("2026-12-30T22:50:00.000Z"),
  body: `
<p>Adding a CRT display filter to a browser game usually starts as a quick visual overlay: drop a few semi-transparent lines across the viewport, darken the corners, and call it retro. That shortcut breaks down the moment you care about pixel readability, frame pacing, or players running with reduced motion enabled. Dark scanlines wash out thin 1-pixel maze walls. Rebuilding phosphor textures on every animation tick introduces avoidable garbage collection pauses. And once a shared arcade cabinet wraps both canvas and DOM games, a global CSS filter either blurs readable UI text or stacks a second scanline pass on top of games that already paint their own.</p>

<p>When I designed the CRT post-processing pipeline for the <a href="/arcade">browser arcade</a> on this site, I wanted the entire system to stay in plain 2D Canvas and CSS without introducing a WebGL context, shader compilation, or tight render-loop coupling. The resulting architecture breaks cleanly into five parts: five calibrated display presets with a readability-first default, defensive persistence with per-field clamping, an offscreen phosphor tile cache, a four-pass 2D Canvas renderer with an idle fast path, and a twelve-game cabinet ownership matrix coordinating canvas passes and static CSS overlays. It builds directly on my notes on <a href="/blog/offscreen-canvas-caching-object-pools-and-calm-motion-fx">offscreen canvas caching and calm-motion FX</a> and <a href="/blog/unified-reduced-effects-pause-lifecycles-and-phone-budgets">unified reduced-effects policies</a>.</p>

<h2>Five display presets and why the default stays light</h2>

<p>Most retro filters ship with every dial turned up too high because heavy scanlines and deep corner shadows look dramatic in a still screenshot. During actual play, heavy rasters hide small sprites and make low-contrast corridors tiring to read. In our pipeline, every display mode is described by one calibration configuration covering nine parameters: scanlines enabled, scanline intensity, scanline pitch, phosphor mask type, phosphor intensity, bloom intensity, bezel curvature, vignette intensity, and flicker shimmer.</p>

<p>Five named archetypes cover distinct hardware references:</p>

<table>
  <thead>
    <tr>
      <th>Preset</th>
      <th>Phosphor mask</th>
      <th>Scanlines (intensity / pitch)</th>
      <th>Bloom / Vignette</th>
      <th>Curvature / Shimmer</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Authentic Arcade</td>
      <td>Shadow mask (0.28)</td>
      <td>0.32 / 3 px</td>
      <td>0.45 / 0.70</td>
      <td>0.20 / on</td>
    </tr>
    <tr>
      <td>Trinitron Pro (default)</td>
      <td>Aperture grille (0.22)</td>
      <td>0.20 / 2 px</td>
      <td>0.30 / 0.50</td>
      <td>0.10 / off</td>
    </tr>
    <tr>
      <td>Amber Terminal</td>
      <td>Monochrome dot (0.32)</td>
      <td>0.40 / 3 px</td>
      <td>0.50 / 0.80</td>
      <td>0.25 / on</td>
    </tr>
    <tr>
      <td>Cyberpunk Neon</td>
      <td>Aperture grille (0.28)</td>
      <td>0.24 / 3 px</td>
      <td>0.60 / 0.65</td>
      <td>0.15 / on</td>
    </tr>
    <tr>
      <td>Clean Digital</td>
      <td>None (0.00)</td>
      <td>Off / 3 px</td>
      <td>0.10 / 0.30</td>
      <td>0.00 / off</td>
    </tr>
  </tbody>
</table>

<p>A first-time player starts on Trinitron Pro. That choice is deliberate: it preserves the subtle vertical aperture-grille texture and a crisp 2-pixel raster pitch, while keeping scanline intensity at 0.20, vignette intensity at 0.50, and flicker shimmer turned off. Automated unit tests pin both the default preset identity and the 0.20 scanline ceiling so a future styling tweak cannot quietly darken the default experience. Players who want heavier coin-op shadow masks or monochrome amber grain can switch presets or drag individual sliders, while the first frame stays legible out of the box.</p>

<h2>Defensive persistence and cross-component sync</h2>

<p>Browser storage is untrusted input. Old schema versions, manual DevTools edits, or truncated writes can leave malformed strings or out-of-range numbers behind. Feeding an unclamped scanline pitch of zero into a vertical scanline drawing loop hangs the browser tab immediately. Feeding a negative opacity into a canvas context either gets silently ignored or produces inconsistent behavior across browser wrappers.</p>

<p>The calibration loader treats stored data defensively from top to bottom. During server rendering, it returns a fresh copy of the default calibration immediately. In the browser, it reads through a safe storage wrapper, rejects null values, primitives, and arrays, and validates every single field independently:</p>

<ul>
  <li>Boolean switches (scanlines enabled and flicker shimmer) fall back to their defaults whenever the stored value is not a true boolean.</li>
  <li>Every continuous intensity and curvature field is clamped strictly into the zero-to-one range.</li>
  <li>Scanline pitch is rounded to an integer and clamped strictly between 1 and 4 pixels, guaranteeing the raster loop always advances.</li>
  <li>Phosphor mask type is checked against the four allowed mask names before acceptance, and corrupt JSON strings or storage exceptions fall back cleanly to the default calibration.</li>
</ul>

<p>On the write side, saving a calibration serializes plain JSON through the safe storage wrapper and broadcasts a calibration-changed event on the shared application event bus. Mounted game viewports listen for that event and pick up live slider edits immediately without polling storage.</p>

<h2>Offscreen phosphor tile caching</h2>

<p>Drawing an RGB phosphor mask pixel by pixel across a playfield every frame is wasteful in 2D Canvas. A much cheaper pattern is to paint one microscopic repeating unit onto an offscreen canvas once, cache it in memory by mask type and active theme color, and let the browser tile it across the viewport in a single repeating pattern fill.</p>

<p>When a mask type is disabled or document APIs are unavailable, the cache returns null right away. On a cache miss, it allocates one tiny offscreen canvas matching the physical subpixel layout of the requested mask:</p>

<ul>
  <li>Aperture grille allocates a 3-by-1 pixel tile mimicking Trinitron vertical phosphor stripes: one pixel of red, one pixel of green, and one pixel of blue at 70% opacity.</li>
  <li>Shadow mask allocates a 4-by-4 pixel tile over a dark 85%-opacity backing with two staggered RGB triads placed in opposite quadrants to mimic coin-op slot-and-dot masks.</li>
  <li>Monochrome dot allocates a 2-by-2 pixel tile over an 80%-opacity dark backing with a single 1-by-1 phosphor dot in the top-left corner painted in the active theme color.</li>
</ul>

<p>Once a mask and theme combination is painted, every subsequent animation frame hits the in-memory cache in constant time with zero DOM element creation. Unit tests pin the exact 3-by-1, 4-by-4, and 2-by-2 tile dimensions and verify that disabling the mask allocates nothing.</p>

<h2>The four-pass 2D Canvas pipeline and idle fast path</h2>

<p>The canvas post-processor runs at the end of a game's 2D draw cycle, right after the playfield is painted at backing resolution. It begins with a zero-dimension guard so unmeasured or collapsed canvases never trigger wasted gradient construction or invalid pattern fills.</p>

<p>When dimensions are valid, the renderer executes up to four independent passes, each isolated inside its own canvas state save and restore block so alpha and fill styles never leak between passes or back into game code. Each primitive follows the <a href="https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-createpattern">WHATWG HTML Living Standard Canvas 2D Context specification</a> for repeating patterns, radial gradients, and global opacity:</p>

<ol>
  <li>The phosphor mask pass runs when a mask is active and phosphor intensity is above zero. It fetches the cached offscreen tile, sets global opacity to the clamped phosphor intensity plus optional shimmer, binds a repeating canvas pattern inside a safety guard for headless environments, and fills the viewport.</li>
  <li>The horizontal scanline pass runs when scanlines are enabled and intensity is above zero. It computes the clamped integer pitch step (at least 1 pixel) and draws 1-pixel horizontal dark raster bars down the full canvas height.</li>
  <li>The phosphor bloom pass runs only when bloom intensity exceeds a 0.05 threshold. It scales opacity to a subtle 25% of the setting (capped at 0.30), constructs a centered radial gradient extending from 10% to 65% of the canvas width using the theme's glow tint, and fades smoothly to transparent black at the edge.</li>
  <li>The radial vignette pass runs only when vignette intensity exceeds 0.05. It scales peak edge darkness up to 85% of the setting (capped at 0.95) and draws a three-stop radial gradient spanning from 25% to 72% of the canvas width, staying clear in the center, half-dark near the rim, and peaking at the corners.</li>
</ol>

<p>Before calling the post-processor on each frame, self-rendering games like Retro Labyrinth also resolve precedence between a player's saved calibration modal settings and the arcade setup wizard preset, and run an idle fast-path check against those exact four pass thresholds. When the player turns the CRT filter off, the game skips the entire post-processing function, avoiding even a reduced-motion media query lookup on every animation tick.</p>

<h2>Coordinating twelve arcade games inside one cabinet</h2>

<p>The <a href="/arcade">arcade</a> hosts twelve games inside one shared cabinet shell, built on the multi-view architecture I described in <a href="/blog/one-game-three-screens">one game, three screens</a>. Some games paint pixel art on a 2D canvas, some render DOM cards and clinical forms, one runs a 3D booth, and two already render their own CRT pass internally. Applying one unconditional overlay on the outer cabinet caused two immediate bugs: DOM text turned blurry under scanlines, and self-rendering games ended up with double scanlines and double vignette.</p>

<p>The fix is an explicit twelve-entry ownership table keyed by game identifier. Each entry declares two facts: the game's primary rendering surface (canvas or DOM) and whether the game draws its own CRT layer:</p>

<table>
  <thead>
    <tr>
      <th>Game group</th>
      <th>Surface</th>
      <th>Self-renders CRT</th>
      <th>Default wizard filter</th>
      <th>Who draws the CRT layer</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Canvas action games without internal CRT (2 games)</td>
      <td>Canvas</td>
      <td>No</td>
      <td>Soft</td>
      <td>Shared cabinet CSS overlay</td>
    </tr>
    <tr>
      <td>Self-rendering canvas games (2 games)</td>
      <td>Canvas</td>
      <td>Yes</td>
      <td>Soft</td>
      <td>Game itself (canvas post-process or built-in watch bezel)</td>
    </tr>
    <tr>
      <td>DOM card, puzzle, and clinical games (8 games)</td>
      <td>DOM</td>
      <td>No</td>
      <td>Off</td>
      <td>Shared cabinet CSS overlay only when the player opts in</td>
    </tr>
  </tbody>
</table>

<p>Three simple rules enforce this matrix everywhere. First, canvas games default to the soft filter while DOM games (and any unrecognized game IDs) default to off so readable text stays sharp unless a player explicitly requests a retro overlay. Second, the cabinet only draws its overlay when the selected filter is active and the game does not draw its own CRT layer, eliminating double-stacked rasters deterministically. Third, cabinet wizard filters map to static calibrations with shimmer, curvature, and bloom disabled so the outer overlay stays lightweight and predictable.</p>

<p>To keep the cabinet's static overlay visually consistent with canvas games, a small helper compiles a calibration into layered CSS background gradients: an elliptical radial gradient for vignette falloff, a horizontal repeating linear gradient for 1-pixel scanlines at the configured pitch, and faint 3-pixel vertical RGB stripes when a phosphor mask is active. The cabinet memoizes that gradient string and mounts a non-interactive, accessibility-hidden overlay layer only while the game is actively playing outside the setup wizard.</p>

<p>Curvature stays out of the 2D Canvas pixel passes entirely because warping a 2D canvas without a fragment shader requires slow per-pixel remapping. Instead, the game frame reads the curvature setting whenever it exceeds 0.05, rounds the bezel corners proportionally, and adds a recessed inset shadow scaled to the curvature value. Players who want to tune all nine parameters live open the calibration modal, which matches their current settings against the five presets within a 0.05 tolerance (falling back to custom mode), applies every preset click or slider drag immediately to both UI state and persistent storage, and resets cleanly back to Trinitron Pro.</p>

<h2>Reduced-motion shimmer gating and photosensitive safety</h2>

<p>Animated screen flicker is one of the quickest ways to make a retro aesthetic uncomfortable or unsafe for readers with vestibular or photosensitive sensitivities. The pipeline enforces three independent guardrails around shimmer, grounded in <a href="https://www.w3.org/TR/mediaqueries-5/#prefers-reduced-motion">W3C Media Queries Level 5 Section 12.1 (prefers-reduced-motion)</a> and <a href="https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html">W3C WCAG 2.2 Understanding Success Criterion 2.3.1 (Three Flashes or Below Threshold)</a>:</p>

<ol>
  <li>Both the Trinitron Pro default preset and every static cabinet wizard filter keep flicker shimmer turned off. A player has to opt into a shimmer-enabled preset or toggle shimmer manually in the calibration modal.</li>
  <li>Inside the 2D Canvas renderer, a reduced-motion media query check collapses shimmer to zero whenever the operating system requests reduced motion. Even when shimmer is explicitly enabled, it is bounded to a smooth sine wave of plus or minus 1.5% opacity, keeping luminance change far below the flash thresholds described in WCAG 2.2 SC 2.3.1.</li>
  <li>The shared arcade effects hook derives a single calm-motion flag combining the cabinet setup toggle, global reduced-effects mode, and the operating-system reduced-motion preference. Whenever calm motion is active, the resolved CRT calibration forces shimmer off consistently across every game.</li>
</ol>

<h2>Engineering trade-offs worth knowing before you copy this</h2>

<p>Staying inside 2D Canvas and CSS keeps the implementation small, straightforward to unit test in simulated DOM environments, and completely immune to WebGL context loss, though every part of this architecture trades fidelity or scaling headroom for simplicity:</p>

<ul>
  <li>Running up to four full-canvas passes plus a scanline fill loop touches every pixel multiple times on the main thread. For low-resolution pixel-art backing buffers like a 240-by-144 maze canvas, four 2D passes stay cheap and avoid managing a second WebGL context, uploading textures every frame, and handling context loss. For full-HD 60-frames-per-second action games or true barrel UV distortion, a single WebGL post-processing fragment shader easily outperforms 2D overdraw.</li>
  <li>The offscreen tile cache does not evict entries. Because each tile is 2-by-2, 3-by-1, or 4-by-4 pixels and the arcade ships a small fixed set of phosphor themes, total memory stays negligible. If you expose an arbitrary hex color picker for monochrome phosphor dots, you should bound that cache with a small least-recently-used limit so dragging a color slider does not accumulate hundreds of offscreen canvases. Binding the cached canvas to the active 2D context each frame is lightweight, though caching the pattern per rendering context in a weak map is an easy next step if profiling ever highlights it.</li>
  <li>The static CSS cabinet overlay intentionally approximates phosphor masks with faint 3-pixel vertical RGB stripes and omits radial bloom. That keeps the overlay compositor-friendly and decoupled from every game's render loop, at the cost of collapsing shadow-mask and monochrome-dot geometry into vertical bars when drawn by the cabinet rather than the game.</li>
  <li>Tracking self-rendering ownership in an explicit cabinet table prevents double CRT layers deterministically without runtime DOM inspection. The trade-off is governance: whenever a new game ships with its own internal CRT pass, someone must register it as self-rendering in the ownership table or the cabinet will stack a second overlay on top of it.</li>
</ul>

<h2>Takeaways for browser graphics teams</h2>

<p>You do not need a shader pipeline to deliver crisp, readable CRT styling in a browser arcade. Cache tiny offscreen phosphor tiles once, clamp persisted settings defensively on read, skip idle passes before touching the canvas context, and place an explicit ownership table between a shared cabinet shell and self-rendering games. Most importantly, treat scanline darkness and animated flicker as accessibility parameters from day one: keep the default light enough to read thin pixel art, default shimmer off, and gate every animated opacity swing behind reduced-motion preferences.</p>
`.trim(),
};
