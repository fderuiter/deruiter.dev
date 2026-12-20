import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-49",
  slug: "2d-canvas-crt-post-processing-pipeline",
  title:
    "Building a 2D Canvas CRT post-processing pipeline without per-frame allocations",
  dek: "How cached offscreen phosphor tiles, a four-pass 2D Canvas renderer, a twelve-game cabinet matrix, and reduced-motion shimmer guards keep retro display effects readable and fast.",
  pillar: "browser-graphics-engineering",
  tags: "canvas, 2d-graphics, crt, post-processing, accessibility, prefers-reduced-motion, typescript, browser-graphics, game-engineering",
  published: true,
  reading_time_minutes: 11,
  hero_image_url: null,
  created_at: new Date("2026-12-19T23:00:00.000Z"),
  updated_at: new Date("2026-12-19T23:00:00.000Z"),
  body: `
<p>Adding a CRT filter to a browser game usually starts as a quick overlay: drop a few semi-transparent lines across the viewport, darken the corners, and call it retro. That shortcut breaks down as soon as you care about pixel readability, frame pacing, or players who run with reduced motion enabled. Dark scanlines wash out thin 1-pixel maze walls. Rebuilding phosphor textures on every animation tick creates avoidable garbage collection pauses. And if you wrap a shared arcade cabinet around both canvas and DOM games, a global CSS filter either blurs readable UI text or stacks a second scanline pass on top of games that already draw their own.</p>
<p>When I built the CRT post-processing pipeline for the arcade on <code>deruiter.dev</code> in <code>lib/arcade/crt-pipeline.ts</code>, I wanted the entire system to stay in plain 2D Canvas and CSS without introducing a WebGL context, shader compilation, or frame-loop coupling. The resulting design splits cleanly into five parts: five calibrated presets with a readability-first default, defensive persistence with per-field clamping, an offscreen phosphor tile cache, a four-pass <code>CanvasRenderingContext2D</code> renderer with an idle fast path, and a twelve-game cabinet profile matrix that coordinates canvas passes and static CSS overlays.</p>

<h2>Five display presets and why the default stays light</h2>
<p>Most retro filters ship with the knobs turned up too high because heavy scanlines and deep corner shadows look dramatic in a still screenshot. During actual play, heavy rasters hide small sprites and make low-contrast corridors hard to parse. In <code>lib/arcade/crt-pipeline.ts</code>, every display mode is described by a single <code>CRTCalibrationConfig</code> interface covering nine fields: <code>scanlinesEnabled</code>, <code>scanlineIntensity</code>, <code>scanlineDensity</code>, <code>phosphorMask</code>, <code>phosphorIntensity</code>, <code>bloomIntensity</code>, <code>curvature</code>, <code>vignetteIntensity</code>, and <code>flickerShimmer</code>.</p>
<p>Five named archetypes live in <code>CRT_PRESETS</code>, each tuned to a distinct hardware reference:</p>

<table>
  <thead>
    <tr>
      <th>Preset ID</th>
      <th>Phosphor mask</th>
      <th>Scanlines (intensity / pitch)</th>
      <th>Bloom / Vignette</th>
      <th>Curvature / Shimmer</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>authentic-arcade</code></td>
      <td><code>shadow-mask</code> (0.28)</td>
      <td>0.32 / 3 px</td>
      <td>0.45 / 0.70</td>
      <td>0.20 / on</td>
    </tr>
    <tr>
      <td><code>trinitron-pro</code> (default)</td>
      <td><code>aperture-grille</code> (0.22)</td>
      <td>0.20 / 2 px</td>
      <td>0.30 / 0.50</td>
      <td>0.10 / off</td>
    </tr>
    <tr>
      <td><code>amber-terminal</code></td>
      <td><code>monochrome-dot</code> (0.32)</td>
      <td>0.40 / 3 px</td>
      <td>0.50 / 0.80</td>
      <td>0.25 / on</td>
    </tr>
    <tr>
      <td><code>cyberpunk-neon</code></td>
      <td><code>aperture-grille</code> (0.28)</td>
      <td>0.24 / 3 px</td>
      <td>0.60 / 0.65</td>
      <td>0.15 / on</td>
    </tr>
    <tr>
      <td><code>clean-digital</code></td>
      <td><code>none</code> (0.00)</td>
      <td>off / 3 px</td>
      <td>0.10 / 0.30</td>
      <td>0.00 / off</td>
    </tr>
  </tbody>
</table>

<p>A first-time player starts on <code>DEFAULT_CRT_PRESET_ID = "trinitron-pro"</code>. The choice is deliberate: <code>trinitron-pro</code> keeps the vertical aperture-grille hint and a 2-pixel raster pitch, while holding <code>scanlineIntensity</code> at <code>0.2</code>, <code>vignetteIntensity</code> at <code>0.5</code>, and <code>flickerShimmer</code> at <code>false</code>. That ceiling is enforced directly in <code>__tests__/crt-pipeline.test.tsx</code>, which asserts both that <code>DEFAULT_CRT_PRESET_ID</code> equals <code>"trinitron-pro"</code> and that <code>DEFAULT_CRT_CALIBRATION.scanlineIntensity</code> stays at or below <code>0.2</code>. Anyone who wants heavier coin-op darkness or monochrome amber grain can switch presets or drag individual sliders, while the landing state keeps the maze walls legible on first frame.</p>

<h2>Defensive persistence and cross-component sync</h2>
<p>Browser storage is untrusted input. Old schema versions, manual DevTools edits, or truncated writes can leave malformed strings or out-of-range numbers under <code>CRT_CALIBRATION_STORAGE_KEY</code> (<code>"retro_labyrinth_crt_calibration"</code>). If you feed an unclamped <code>scanlineDensity</code> of <code>0</code> into a <code>for (let y = 0; y &lt; height; y += step)</code> loop, the tab hangs. If you feed a negative alpha into <code>globalAlpha</code>, the canvas API silently ignores it or behaves inconsistently across wrappers.</p>
<p><code>loadCRTCalibration()</code> in <code>lib/arcade/crt-pipeline.ts</code> treats stored data defensively from top to bottom. On the server (<code>typeof window === "undefined"</code>), it returns a fresh copy of <code>DEFAULT_CRT_CALIBRATION</code>. In the browser, it reads via <code>safeGetItem&lt;unknown&gt;</code> from <code>@/lib/safe-storage</code>, rejects null values, primitives, and arrays, and validates every single property independently:</p>

<pre><code class="language-ts">export function loadCRTCalibration(): CRTCalibrationConfig {
  if (typeof window === "undefined") {
    return { ...DEFAULT_CRT_CALIBRATION };
  }
  try {
    const stored = safeGetItem&lt;unknown&gt;(CRT_CALIBRATION_STORAGE_KEY);
    if (!stored || typeof stored !== "object" || Array.isArray(stored)) {
      return { ...DEFAULT_CRT_CALIBRATION };
    }
    const parsed = stored as Record&lt;string, unknown&gt;;
    return {
      scanlinesEnabled:
        typeof parsed.scanlinesEnabled === "boolean"
          ? parsed.scanlinesEnabled
          : DEFAULT_CRT_CALIBRATION.scanlinesEnabled,
      scanlineIntensity:
        typeof parsed.scanlineIntensity === "number"
          ? clamp(parsed.scanlineIntensity, 0, 1)
          : DEFAULT_CRT_CALIBRATION.scanlineIntensity,
      scanlineDensity:
        typeof parsed.scanlineDensity === "number"
          ? clamp(Math.round(parsed.scanlineDensity), 1, 4)
          : DEFAULT_CRT_CALIBRATION.scanlineDensity,
      phosphorMask: [
        "none",
        "aperture-grille",
        "shadow-mask",
        "monochrome-dot",
      ].includes(parsed.phosphorMask as string)
        ? (parsed.phosphorMask as CRTCalibrationConfig["phosphorMask"])
        : DEFAULT_CRT_CALIBRATION.phosphorMask,
      phosphorIntensity:
        typeof parsed.phosphorIntensity === "number"
          ? clamp(parsed.phosphorIntensity, 0, 1)
          : DEFAULT_CRT_CALIBRATION.phosphorIntensity,
      bloomIntensity:
        typeof parsed.bloomIntensity === "number"
          ? clamp(parsed.bloomIntensity, 0, 1)
          : DEFAULT_CRT_CALIBRATION.bloomIntensity,
      curvature:
        typeof parsed.curvature === "number"
          ? clamp(parsed.curvature, 0, 1)
          : DEFAULT_CRT_CALIBRATION.curvature,
      vignetteIntensity:
        typeof parsed.vignetteIntensity === "number"
          ? clamp(parsed.vignetteIntensity, 0, 1)
          : DEFAULT_CRT_CALIBRATION.vignetteIntensity,
      flickerShimmer:
        typeof parsed.flickerShimmer === "boolean"
          ? parsed.flickerShimmer
          : DEFAULT_CRT_CALIBRATION.flickerShimmer,
    };
  } catch {
    return { ...DEFAULT_CRT_CALIBRATION };
  }
}</code></pre>

<p>Every numeric intensity and curvature value is clamped to <code>[0, 1]</code>, <code>scanlineDensity</code> is rounded and clamped to <code>[1, 4]</code>, and <code>phosphorMask</code> is checked against the four allowed string literals. Corrupt JSON strings or thrown storage exceptions fall back cleanly to <code>DEFAULT_CRT_CALIBRATION</code>, which is also pinned by a dedicated corrupt-JSON test case in <code>__tests__/crt-pipeline.test.tsx</code>.</p>
<p>On the write side, <code>saveCRTCalibration(config)</code> writes plain <code>JSON.stringify(config)</code> through <code>safeSetRawItem</code> so the stored bytes stay compatible with the pre-wrapper format. When the write succeeds, it calls <code>emitAppEvent("crt-calibration-changed")</code> on the shared event bus so mounted game viewports pick up calibration edits without polling storage.</p>

<h2>Offscreen phosphor tile caching</h2>
<p>Drawing an RGB phosphor mask pixel by pixel across a canvas every frame is wasteful in 2D Canvas. A much cheaper approach is to paint one microscopic repeating unit onto an offscreen <code>HTMLCanvasElement</code> once, cache it in memory, and let the browser tile it in a single <code>createPattern</code> fill.</p>
<p><code>getOrCreatePhosphorPattern(type, themeColor)</code> maintains a module-level map, <code>patternCanvasCache: Partial&lt;Record&lt;string, HTMLCanvasElement&gt;&gt;</code>, keyed by <code>\${type}_\${themeColor}</code> (with <code>themeColor</code> defaulting to <code>"#10b981"</code>). If <code>document</code> is unavailable or <code>type === "none"</code>, it returns <code>null</code> immediately. On a cache miss, it allocates one tiny canvas matching the physical subpixel layout of the requested mask:</p>
<ul>
  <li><code>aperture-grille</code> allocates a <code>3x1</code> tile representing Trinitron-style vertical phosphor stripes: 1 pixel of red (<code>rgba(255, 60, 60, 0.7)</code>), 1 pixel of green (<code>rgba(60, 255, 60, 0.7)</code>), and 1 pixel of blue (<code>rgba(70, 130, 255, 0.7)</code>).</li>
  <li><code>shadow-mask</code> allocates a <code>4x4</code> tile with a dark backing (<code>rgba(0, 0, 0, 0.85)</code>) and two staggered RGB triads placed at <code>(0,0)/(1,0)/(0,1)</code> and <code>(2,2)/(3,2)/(2,3)</code> to mimic coin-op slot-and-dot masks.</li>
  <li><code>monochrome-dot</code> allocates a <code>2x2</code> tile with a dark backing (<code>rgba(0, 0, 0, 0.8)</code>) and a single <code>1x1</code> phosphor dot at <code>(0,0)</code> painted in the active <code>themeColor</code>.</li>
</ul>

<pre><code class="language-ts">const patternCanvasCache: Partial&lt;Record&lt;string, HTMLCanvasElement&gt;&gt; = {};

export function getOrCreatePhosphorPattern(
  type: PhosphorMaskType,
  themeColor: string = "#10b981"
): HTMLCanvasElement | null {
  if (typeof document === "undefined" || type === "none") {
    return null;
  }

  const cacheKey = \`\${type}_\${themeColor}\`;
  if (patternCanvasCache[cacheKey]) {
    return patternCanvasCache[cacheKey]!;
  }

  try {
    const pCanvas = document.createElement("canvas");
    if (type === "aperture-grille") {
      pCanvas.width = 3;
      pCanvas.height = 1;
      const pCtx = pCanvas.getContext("2d");
      if (!pCtx) return null;
      pCtx.fillStyle = "rgba(255, 60, 60, 0.7)";
      pCtx.fillRect(0, 0, 1, 1);
      pCtx.fillStyle = "rgba(60, 255, 60, 0.7)";
      pCtx.fillRect(1, 0, 1, 1);
      pCtx.fillStyle = "rgba(70, 130, 255, 0.7)";
      pCtx.fillRect(2, 0, 1, 1);
    }
    // shadow-mask (4x4) and monochrome-dot (2x2) follow the same pattern
    patternCanvasCache[cacheKey] = pCanvas;
    return pCanvas;
  } catch {
    return null;
  }
}</code></pre>

<p>Once a mask and theme combination is created, every subsequent frame hits <code>patternCanvasCache[cacheKey]</code> in O(1) time with zero DOM element creation. The test suite in <code>__tests__/crt-pipeline.test.tsx</code> pins the exact <code>3x1</code>, <code>4x4</code>, and <code>2x2</code> dimensions and verifies that <code>"none"</code> returns <code>null</code>.</p>

<h2>The four-pass 2D Canvas pipeline and idle fast path</h2>
<p><code>renderCRTEffects(ctx, width, height, config, theme, frameCount = 0)</code> runs at the end of a game's 2D draw cycle, right after the playfield has been painted at backing resolution. The function starts with a zero-dimension guard (<code>if (!ctx || width &lt;= 0 || height &lt;= 0) return;</code>) so unmeasured or collapsed canvases never trigger wasted gradient construction or invalid pattern fills.</p>
<p>When dimensions are valid, the renderer executes up to four independent passes, each wrapped in its own <code>ctx.save()</code> and <code>ctx.restore()</code> block so alpha and fill state never leak between passes or back into caller code. Every canvas primitive here follows the <a href="https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-createpattern">WHATWG HTML Living Standard Canvas 2D Context specification</a> for <code>createPattern</code>, <code>createRadialGradient</code>, and <code>globalAlpha</code>:</p>
<ol>
  <li>The phosphor mask overlay pass runs when <code>config.phosphorMask !== "none"</code> and <code>config.phosphorIntensity &gt; 0</code>. It fetches the cached tile from <code>getOrCreatePhosphorPattern</code>, sets <code>ctx.globalAlpha = clamp(config.phosphorIntensity + shimmer, 0, 1)</code>, creates a repeating <code>CanvasPattern</code> via <code>ctx.createPattern(patternCanvas, "repeat")</code>, and fills <code>(0, 0, width, height)</code> inside a <code>try/catch</code> for headless environments.</li>
  <li>The horizontal scanline raster pass runs when <code>config.scanlinesEnabled</code> is true and <code>config.scanlineIntensity &gt; 0</code>. It sets <code>fillStyle</code> to <code>rgba(0, 0, 0, alpha)</code> with <code>alpha = clamp(config.scanlineIntensity + shimmer, 0, 1)</code>, computes <code>step = Math.max(1, Math.round(config.scanlineDensity || 3))</code>, and draws 1-pixel horizontal bars across the canvas height.</li>
  <li>The phosphor bloom glow pass runs when <code>config.bloomIntensity &gt; 0.05</code>. It scales alpha to <code>clamp(config.bloomIntensity * 0.25, 0, 0.3)</code>, builds a radial gradient centered on <code>(width / 2, height / 2)</code> from radius <code>width * 0.1</code> to <code>width * 0.65</code>, rewrites the trailing alpha on <code>theme.glowColor</code>, and fades to transparent black at the edge.</li>
  <li>The radial vignette falloff pass runs when <code>config.vignetteIntensity &gt; 0.05</code>. It scales peak edge darkness to <code>clamp(config.vignetteIntensity * 0.85, 0, 0.95)</code> and draws a three-stop radial gradient from <code>width * 0.25</code> to <code>width * 0.72</code> (<code>0</code> transparent, <code>0.7</code> half-alpha, <code>1.0</code> peak edge alpha).</li>
</ol>

<pre><code class="language-ts">// components/retro-labyrinth/labyrinth-crt.ts
export function isCrtIdle(config: CRTCalibrationConfig): boolean {
  return (
    (!config.scanlinesEnabled || config.scanlineIntensity &lt;= 0) &amp;&amp;
    (config.phosphorMask === "none" || config.phosphorIntensity &lt;= 0) &amp;&amp;
    config.bloomIntensity &lt;= 0.05 &amp;&amp;
    config.vignetteIntensity &lt;= 0.05
  );
}

// components/retro-labyrinth/parts/paint-maze.ts
if (!isCrtIdle(crtCalibration)) {
  renderCRTEffects(
    ctx,
    width,
    height,
    crtCalibration,
    currentTheme,
    frame.crtFrame
  );
}</code></pre>

<p>In <code>components/retro-labyrinth/labyrinth-crt.ts</code>, <code>resolveLabyrinthCrt(cabinetFilter, savedCalibration)</code> gives a player's saved modal calibration precedence over the cabinet wizard setting, mapping <code>"off"</code> to <code>LABYRINTH_CRT_OFF</code>, <code>"arcade"</code> to <code>CRT_PRESETS["authentic-arcade"].config</code>, <code>"scanlines"</code> to a heavy scanline variant, and everything else to <code>LABYRINTH_CRT_SOFT</code> (0.10 scanlines, 0.30 vignette, no mask, no bloom, no shimmer). Right before calling <code>renderCRTEffects</code> at the bottom of <code>components/retro-labyrinth/parts/paint-maze.ts</code>, <code>isCrtIdle(crtCalibration)</code> checks the exact same four pass thresholds. When the player picks <code>"off"</code>, the maze painter skips the entire post-processing function, avoiding even the <code>isReducedMotionPreferred()</code> media query lookup.</p>

<h2>Coordinating twelve arcade games inside one cabinet</h2>
<p>The arcade hosts twelve games inside a single shared <code>PlayCabinet</code> shell. Some draw pixel art on a 2D canvas, some render DOM cards and clinical forms, one runs a WebGL booth with fluorescent lighting, and two already paint their own CRT layer. Putting one unconditional overlay on the cabinet caused two immediate bugs: DOM text got blurry under scanlines, and self-rendering games got double scanlines and double vignette.</p>
<p>The fix in <code>lib/arcade/crt-pipeline.ts</code> is an explicit twelve-entry ownership table, <code>CABINET_CRT_PROFILES</code>, keyed by <code>gameId</code>. Each entry declares two facts: <code>surface</code> (<code>"canvas"</code> or <code>"dom"</code>) and <code>gameDrawsCrt</code> (boolean):</p>

<table>
  <thead>
    <tr>
      <th>Game IDs</th>
      <th>Surface</th>
      <th><code>gameDrawsCrt</code></th>
      <th>Default wizard filter</th>
      <th>Who draws the CRT layer</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>working-with-duck</code>, <code>laser-loon</code></td>
      <td><code>canvas</code></td>
      <td><code>false</code></td>
      <td><code>soft</code></td>
      <td><code>PlayCabinet</code> CSS overlay</td>
    </tr>
    <tr>
      <td><code>retro-labyrinth</code>, <code>garmin-watch</code></td>
      <td><code>canvas</code></td>
      <td><code>true</code></td>
      <td><code>soft</code></td>
      <td>Game itself (canvas pass or <code>.garmin-crt</code>)</td>
    </tr>
    <tr>
      <td><code>quasi-puzzler</code>, <code>clinical-chaos</code>, <code>trial-and-error</code>, <code>study-director</code>, <code>patty-drive-thru</code>, <code>for-better-or-bulk</code>, <code>protocol-drift</code>, <code>meme-vault</code></td>
      <td><code>dom</code></td>
      <td><code>false</code></td>
      <td><code>off</code></td>
      <td><code>PlayCabinet</code> CSS overlay only if player enables it</td>
    </tr>
  </tbody>
</table>

<p>Three small helper functions enforce this matrix everywhere:</p>
<ul>
  <li><code>getDefaultCrtFilter(gameId)</code> returns <code>"soft"</code> when <code>surface === "canvas"</code> and <code>"off"</code> when <code>surface === "dom"</code> (including unknown game IDs, which fall back to <code>UNKNOWN_GAME_PROFILE</code>).</li>
  <li><code>shouldCabinetDrawCrt(gameId, filter)</code> returns <code>filter !== "off" &amp;&amp; !getCabinetCrtProfile(gameId).gameDrawsCrt</code>. That single boolean check stops <code>PlayCabinet</code> from ever stacking a second CRT layer over <code>retro-labyrinth</code> or <code>garmin-watch</code>.</li>
  <li><code>crtCalibrationForFilter(filter)</code> maps the Setup Wizard's <code>CabinetCrtFilter</code> (<code>"off"</code>, <code>"soft"</code>, <code>"arcade"</code>, <code>"scanlines"</code>) to a static <code>CRTCalibrationConfig</code> with <code>flickerShimmer: false</code>, <code>curvature: 0</code>, and <code>bloomIntensity: 0</code>, returning <code>null</code> for <code>"off"</code>.</li>
</ul>

<p>To keep the cabinet's CSS overlay visually aligned with canvas games, <code>buildCrtOverlayBackground(config)</code> translates a <code>CRTCalibrationConfig</code> into a comma-separated CSS <code>background-image</code> string: an elliptical <code>radial-gradient</code> for the vignette, a <code>0deg</code> <code>repeating-linear-gradient</code> for 1-pixel scanlines at the configured pitch, and a <code>90deg</code> <code>repeating-linear-gradient</code> of faint 3-pixel RGB columns when a phosphor mask is active. In <code>components/arcade/PlayCabinet.tsx</code>, the cabinet memoizes that string with <code>useMemo</code> and mounts a static <code>aria-hidden="true"</code>, <code>pointer-events-none</code> layer at <code>z-40</code> only while <code>showCabinetCrt &amp;&amp; !showWizard</code> is true:</p>

<pre><code class="language-ts">// components/arcade/PlayCabinet.tsx
const crtBackground = useMemo(
  () =&gt;
    buildCrtOverlayBackground(crtCalibrationForFilter(setupConfig.crtFilter)),
  [setupConfig.crtFilter]
);
const showCabinetCrt =
  crtBackground !== "" &amp;&amp; shouldCabinetDrawCrt(gameId, setupConfig.crtFilter);</code></pre>

<p>Curvature stays out of the 2D Canvas pixel passes entirely because warping a 2D canvas without a fragment shader requires slow per-pixel remapping. Instead, <code>components/retro-labyrinth/parts/LabyrinthLayout.tsx</code> reads <code>crtCalibration.curvature</code> and, whenever it exceeds <code>0.05</code>, rounds the bezel frame with <code>borderRadius: \`\${Math.round(8 + crtCalibration.curvature * 20)}px\`</code> and adds a recessed inset <code>boxShadow</code> scaled by <code>crtCalibration.curvature * 30</code> pixels. Players who want to tune all nine parameters live open <code>components/arcade/CRTCalibrationModal.tsx</code>, which matches the incoming config against <code>CRT_PRESETS</code> within a <code>0.05</code> tolerance on scanline and phosphor intensity (falling back to <code>"custom"</code>), applies every preset click or slider change immediately to both React state and <code>saveCRTCalibration</code>, and wires its reset button back to <code>DEFAULT_CRT_PRESET_ID</code>.</p>

<h2>Reduced-motion shimmer gating and photosensitive safety</h2>
<p>Animated screen flicker is one of the easiest ways to make an arcade aesthetic uncomfortable or unsafe for readers with vestibular or photosensitive sensitivities. The pipeline builds three separate guardrails around shimmer, grounded in <a href="https://www.w3.org/TR/mediaqueries-5/#prefers-reduced-motion">W3C Media Queries Level 5 Section 12.1 (prefers-reduced-motion)</a> and <a href="https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html">W3C WCAG 2.2 Understanding Success Criterion 2.3.1 (Three Flashes or Below Threshold)</a>:</p>
<ol>
  <li>Both the default preset (<code>trinitron-pro</code>) and all three cabinet wizard calibrations in <code>CABINET_CRT_CALIBRATION</code> set <code>flickerShimmer: false</code>. A player has to opt into a preset like <code>authentic-arcade</code> or toggle shimmer manually in the calibration modal.</li>
  <li>Inside <code>renderCRTEffects</code>, <code>isReducedMotionPreferred()</code> checks <code>getMatchMediaMatches("(prefers-reduced-motion: reduce)")</code>. When reduced motion is active or <code>flickerShimmer</code> is false, <code>shimmer</code> collapses to <code>0</code>. Even when enabled, shimmer is strictly bounded to a smooth sine wave of plus or minus 1.5% opacity (<code>Math.sin(frameCount * 0.08) * 0.015</code>), keeping luminance variation far below the large-area flash thresholds described in WCAG 2.2 SC 2.3.1.</li>
  <li>In <code>hooks/useArcadeFx.ts</code>, shared arcade effects derive <code>calmMotion = setup?.calmMotion ?? (reducedEffects || prefersReducedMotion)</code>. Whenever <code>calmMotion</code> is true, the memoized <code>crtCalibration</code> explicitly spreads <code>{ ...base, flickerShimmer: false }</code>, ensuring both OS motion preferences and the cabinet's own reduced-effects setting disable shimmer consistently across games.</li>
</ol>

<pre><code class="language-ts">// lib/arcade/crt-pipeline.ts
const isReducedMotion = isReducedMotionPreferred();
const shimmer =
  config.flickerShimmer &amp;&amp; !isReducedMotion
    ? Math.sin(frameCount * 0.08) * 0.015
    : 0;

// hooks/useArcadeFx.ts
const calmMotion =
  setup?.calmMotion ?? (reducedEffects || prefersReducedMotion);
const crtCalibration = useMemo(() =&gt; {
  const base = crtCalibrationForFilter(crtFilter);
  if (!base) return null;
  return calmMotion ? { ...base, flickerShimmer: false } : base;
}, [crtFilter, calmMotion]);</code></pre>

<h2>Engineering trade-offs worth knowing before you copy this</h2>
<p>Staying inside 2D Canvas and CSS keeps the implementation small, testable in jsdom, and immune to WebGL context loss, though every part of this architecture trades fidelity or scaling headroom for simplicity:</p>
<ul>
  <li>Running up to four full-canvas passes plus a scanline <code>fillRect</code> loop touches every pixel multiple times on the main thread. For low-resolution backing buffers like Retro Labyrinth's 240x144 pixel-art canvas, four 2D passes stay cheap and avoid managing a second WebGL context, uploading textures each frame, and handling <code>webglcontextlost</code>. For full-HD 60 fps action games or real barrel UV distortion, a single WebGL post-processing fragment shader beats 2D overdraw easily.</li>
  <li><code>patternCanvasCache</code> never evicts entries. Because each tile is 2x2, 3x1, or 4x4 pixels and the arcade only ships a small fixed set of phosphor themes, total memory stays tiny. If you expose an arbitrary hex color picker for <code>monochrome-dot</code>, you should bound <code>patternCanvasCache</code> with a small LRU cache so dragging a color slider does not accumulate hundreds of offscreen canvases. Also note that <code>renderCRTEffects</code> still calls <code>ctx.createPattern(patternCanvas, "repeat")</code> per frame to bind the cached canvas to the active context; caching the <code>CanvasPattern</code> per <code>CanvasRenderingContext2D</code> (via a <code>WeakMap</code>) would save even that lightweight call if a profile ever showed it.</li>
  <li><code>buildCrtOverlayBackground</code> intentionally approximates the phosphor pass with a 3-pixel vertical RGB stripe gradient at half opacity and omits radial bloom. That keeps the cabinet overlay static, compositor-friendly, and decoupled from every game's render loop, at the cost of collapsing <code>shadow-mask</code> and <code>monochrome-dot</code> into simple vertical bars when drawn by the cabinet rather than the game.</li>
  <li>Tracking <code>gameDrawsCrt</code> in <code>CABINET_CRT_PROFILES</code> prevents double CRT layers deterministically without inspecting the DOM at runtime. The trade-off is governance: whenever a new game ships with its own internal CRT pass, someone must register <code>gameDrawsCrt: true</code> in <code>CABINET_CRT_PROFILES</code> or the cabinet will stack a second overlay on top of it.</li>
</ul>

<h2>Takeaways for browser graphics teams</h2>
<p>You do not need a shader pipeline to get believable, readable CRT styling in a browser arcade. Cache tiny offscreen phosphor tiles once, clamp persisted settings on read, skip idle passes before touching the canvas context, and put an explicit ownership table between a shared cabinet shell and self-rendering games. Most importantly, treat scanline darkness and animated flicker as accessibility parameters from day one: keep the default light enough to read, default shimmer off, and gate every animated alpha swing behind <code>prefers-reduced-motion</code>.</p>
`,
};
