import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-32",
  slug: "offscreen-canvas-caching-object-pools-and-calm-motion-fx",
  title:
    "Offscreen canvas caches, bounded particle pools, and calm-motion FX in browser games",
  dek: "How five arcade games pre-render static layers offscreen, recycle burst particles through a FIFO ObjectPool, and clamp screen shake with the Web Animations API.",
  pillar: "browser-graphics-engineering",
  tags: "browser-graphics, canvas, offscreen-canvas, object-pool, particles, prefers-reduced-motion, web-animations-api, typescript",
  published: true,
  reading_time_minutes: 9,
  hero_image_url: null,
  created_at: new Date("2026-12-18T00:00:00.000Z"),
  updated_at: new Date("2026-12-18T00:00:00.000Z"),
  body: `
<p>A 2D browser game loop rarely drops frames because of one dramatic calculation. It drops frames because small costs stack up on every 16.6ms tick. Repainting static tile maps, wood planks, and radial gradients from scratch wastes fill rate on pixels that have not moved since the level loaded. Allocating fresh particle objects during an explosion burst hands V8 short-lived garbage right when the frame budget is tightest. Driving screen shake or damage flashes through React state turns tactile feedback into component reconciliations and layout work.</p>
<p>Earlier posts in this pillar covered <a href="/blog/sub-pixel-canvas-deterministic-browser-physics">sub-pixel rasterization and fixed-timestep physics</a> and <a href="/blog/arcade-input-pointer-capture-and-monotonic-game-clocks">declarative action maps, pointer capture, and monotonic clocks</a>. Across five arcade games on <code>main</code> (PRs #4383, #4384, #4385, #4389, and #4395), I moved static scenery onto offscreen bitmap caches, routed burst particles through a bounded FIFO <code>ObjectPool</code>, replaced OS emoji particles with Canvas 2D vector paths, and pushed tactile screen shake and flash cues onto the Web Animations API with explicit reduced-motion gates.</p>

<h2>Pre-rendering static layers with OffscreenCanvas and fallback</h2>
<p>The <a href="https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas#pre-render_similar_primitives_or_repeating_objects_on_an_offscreen_canvas">MDN Optimizing canvas guide</a> puts static pre-rendering near the top of its checklist: if a scene repeats the same paths, tiles, or gradients across frames, draw them once onto a scratch canvas and blit that bitmap with <code>drawImage</code>. The <a href="https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas">MDN OffscreenCanvas documentation</a> describes the DOM-decoupled surface built for that job, though browser environments and headless test runners do not always expose a 2D context on <code>OffscreenCanvas</code>.</p>
<p>In For Better or Bulk, <code>components/for-better-or-bulk/venue-canvas.ts</code> handles that portability split inside <code>createOffscreenSurface</code>. It tries <code>new OffscreenCanvas(w, h)</code> first, falls back to <code>document.createElement("canvas")</code> when needed, and returns <code>null</code> so the caller can fall back to direct drawing if neither context is available:</p>

<pre><code class="language-typescript">function createOffscreenSurface(
  width: number,
  height: number
): { surface: CachedSurface; ctx: Canvas2DContext } | null {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (typeof OffscreenCanvas === "function") {
    try {
      const surface = new OffscreenCanvas(w, h);
      const ctx = surface.getContext("2d");
      if (ctx) return { surface, ctx };
    } catch {
      // Fall through to HTMLCanvasElement.
    }
  }
  if (
    typeof document !== "undefined" &amp;&amp;
    typeof document.createElement === "function"
  ) {
    const surface = document.createElement("canvas");
    surface.width = w;
    surface.height = h;
    const ctx = surface.getContext("2d");
    if (ctx) return { surface, ctx };
  }
  return null;
}</code></pre>

<p><code>VenueStaticCache</code> keeps two separate cached surfaces for the venue: <code>base</code> for static floor tiles, walls, and fixed furniture, and <code>labels</code> for station typography that must sit above moving props and floor items. Both surfaces are keyed by logical <code>scale</code> (for crisp high-DPR blitting) and <code>hasCar</code> (whether the player packed roses in the setup cart). On an unchanged frame, <code>drawVenue</code> blits <code>cache.base</code>, draws the moving supplies, rain streaks, and characters in the middle, and blits <code>cache.labels</code> on top. Splitting static art into two depth layers avoids redrawing dozens of text labels every tick while preserving the exact z-order.</p>
<p>The other four games adapt the same invalidation idea to their own scene graphs:</p>
<ul>
  <li>Retro Labyrinth (<code>components/retro-labyrinth/parts/paint-maze.ts</code>): <code>FogCache.tileCanvas</code> caches the entire static maze tile layer at art-pixel resolution (<code>cols * TILE</code> by <code>rows * TILE</code>) with <code>imageSmoothingEnabled = false</code>. It rebuilds only when <code>currentMaze</code>, <code>currentTheme</code>, <code>exitLocked</code>, grid counts, or backing dimensions change, then stamps the whole maze with one <code>ctx.drawImage(fog.tileCanvas, 0, 0)</code> call before drawing the fog texture and moving sprites.</li>
  <li>Working With Duck (<code>components/working-with-duck/park-art.ts</code>, <code>bath-art.ts</code>, and <code>office-art.ts</code>): each room owns a scale-keyed <code>OffscreenSurfaceCache&lt;number&gt;</code> (<code>parkGroundSurfaceCache</code>, <code>bathRoomSurfaceCache</code>, and <code>roomSurfaceCache</code>). In <code>office-art.ts</code>, ten room painters plus the radial vignette run once per DPR scale instead of every frame. In <code>bath-art.ts</code>, the dynamic water surface cannot sit on the static room bitmap, so <code>waterGradientCache</code> stores its <code>CanvasGradient</code> in a <code>WeakMap&lt;Ctx, Map&lt;number, CanvasGradient&gt;&gt;</code> keyed by rendering context and scale.</li>
  <li>Monkey C Mayhem (<code>components/garmin-watch/watch-face-art.ts</code>): <code>createOffscreenLayer</code> backs <code>skyBackdropCache</code>, <code>skylineTileCache</code>, <code>pinesTileCache</code>, <code>bonusBackdropCache</code>, and <code>bezelRingTrackCache</code>. <code>drawBezelRingTracks</code> paints both the RAM and flash circular tracks onto one <code>CANVAS_SIZE</code> square offscreen surface once and blits them behind the live telemetry arcs on every frame.</li>
  <li>Laser Loon (<code>components/laser-loon/scene-art.ts</code>): <code>BackdropCache</code> keys on <code>\${theme}:\${w}x\${h}@\${scale}</code> and pre-renders one sky gradient bitmap plus three deterministic parallax layers (<code>far</code>, <code>mid</code>, and <code>near</code>) seeded with <code>mulberry32Stream</code>. During gameplay, <code>drawActBackdrop</code> blits the sky once and scrolls each cached layer by wrapping two <code>drawImage</code> calls per layer (or holds every layer still at offset 0 when <code>animate</code> is false).</li>
</ul>
<p>Each game picks the narrowest dirty key its scene needs. A maze needs theme and exit-lock bits; a scrolling act backdrop needs theme, size, and scale; a watch bezel track never changes once created.</p>

<h2>Bounded FIFO particle pools and in-place compaction</h2>
<p>Static caches remove wasted background work, which leaves burst allocations as the next spike in frame time. When a laser chain pops a cluster of targets or a player stamps folders rapidly on a conveyor, naive particle arrays call <code>particles.push({ ... })</code> during the burst and <code>particles = particles.filter(...)</code> on every tick. Both patterns allocate continuously on the hot path.</p>
<p><code>lib/arcade/core/pool.ts</code> introduces a small generic <code>ObjectPool&lt;T&gt;</code> parameterized by <code>factory</code>, <code>reset</code>, <code>initialCapacity</code>, <code>maxCapacity</code>, and <code>overflowPolicy</code>. At construction, it pre-allocates <code>initialCapacity</code> objects into <code>freeItems</code>. Calling <code>acquire()</code> pops from <code>freeItems</code> first, grows up to <code>maxCapacity</code> if needed, and then follows the overflow policy once saturated. With <code>overflowPolicy: "fifo"</code>, the pool shifts the oldest entry off <code>activeItems</code>, passes it through <code>resetFn</code>, pushes it back onto the tail, and hands it straight to the caller. Heap usage stays strictly bounded even when a player triggers overlapping bursts.</p>
<p>In <code>lib/laser-loon/engine.ts</code>, <code>createLaserLoonParticlePool(120, 360)</code> pre-allocates 120 particles and caps the pool at 360 under FIFO eviction. <code>spawnPooledExplosionParticles</code> acquires particles from the pool, initializes their kinematics in place, and avoids duplicating a FIFO-recycled reference that already sits in <code>active</code>. Each simulation step updates the active list with a two-pointer in-place compaction loop inside <code>updatePooledParticles</code>:</p>

<pre><code class="language-typescript">export function updatePooledParticles(
  pool: ObjectPool&lt;Particle&gt;,
  active: Particle[],
  dt: number
): void {
  let write = 0;
  for (let i = 0; i &lt; active.length; i++) {
    const p = active[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.alpha -= p.decay * dt;
    if (p.alpha &gt; 0) {
      active[write++] = p;
    } else {
      pool.release(p);
    }
  }
  active.length = write;
}</code></pre>

<p>Live particles compact toward the front of the existing array, expired particles return to the pool via <code>pool.release(p)</code>, and <code>active.length = write</code> truncates the tail without allocating a new array. Clinical Trial Chaos reuses the exact same class in <code>components/clinical-trial-chaos/conveyor-canvas.ts</code>. <code>createFloorParticlePool</code> starts at 48 particles and caps at 140 under FIFO eviction, wired into <code>FloorAnimState</code> alongside a deterministic seeded RNG (<code>createRng("clinical-trial-chaos-floor")</code>). When <code>calm</code> motion is active, <code>spawnFloorParticles</code> returns early, and <code>updateAndDrawFloorParticles</code> calls <code>anim.particlePool.clear()</code> and zeroes <code>anim.particles.length</code> so toggling reduced motion mid-run immediately clears any particles already in flight.</p>

<h2>Procedural vector particles instead of OS emoji glyphs</h2>
<p>Even with pooled particle storage, drawing particles with <code>ctx.fillText</code> and Unicode emoji creates subtle cross-platform problems. macOS, Windows, and Linux ship different color-emoji bitmap fonts, different baseline metrics, and different glyph scaling. In headless test environments and some Linux containers, emoji glyphs fall back to monochrome outlines or missing-glyph boxes, and repeated <code>fillText</code> calls at varying font sizes thrash the browser's glyph cache.</p>
<p>In <code>components/working-with-duck/particles-art.ts</code>, <code>drawParticles</code> replaces OS emoji strings with 9 Canvas 2D vector shape painters: <code>heart</code>, <code>star</code>, <code>spark</code>, <code>sweat</code>, <code>bone</code>, <code>bubble</code>, <code>mud</code>, <code>water</code>, and <code>circle</code>. The one intentional text path is the snore particle: a <code>star</code> tinted with <code>SNORE_COLOR</code> draws a bold lowercase <code>"z"</code> in the game font, while every other star draws a procedural four-point sparkle. Water droplets orient along their velocity vector <code>(p.vx, p.vy)</code>, bubbles draw a rim and specular highlight, and bones compose rounded end knobs over a shaft.</p>
<p>Reduced-motion scaling lives inside the same loop so the engine does not need a separate visual pipeline for calm mode. When <code>options.reduced</code> is true, <code>drawParticles</code> thins dense bursts by skipping every odd particle index (<code>if (reduced &amp;&amp; i % 2 === 1) continue</code>), scales particle alpha by <code>0.78</code>, and scales particle size by <code>0.85</code>. Players still get visual confirmation that a puddle splashed or a treat landed, with half the particle density and softer contrast.</p>

<h2>Calm-motion tactile FX without React render churn</h2>
<p>The <a href="https://www.w3.org/TR/mediaqueries-5/#prefers-reduced-motion">W3C Media Queries Level 5 specification for prefers-reduced-motion</a> defines the user preference for minimizing non-essential motion. In an arcade cabinet, honoring that preference means gating both canvas motion and DOM-level tactile feedback like screen shake, color flashes, and impact hit-stops.</p>
<p><code>hooks/useArcadeFx.ts</code> centralizes those rules for every cabinet game. Shake and flash never write React state; they run directly on <code>stageRef</code> and <code>flashRef</code> through <code>Element.animate</code>, touching only <code>transform</code> and <code>opacity</code> so the browser compositor handles them without layout reflow or React re-renders. Four explicit gates control every cue:</p>
<ul>
  <li>Amplitude clamp: <code>ARCADE_FX_MAX_SHAKE_PX = 6</code> caps every shake offset in CSS pixels regardless of what a caller requests, and <code>CameraImpulse</code> samples deterministic keyframes from a seeded RNG (defaulting to <code>"arcade-fx"</code>) over <code>SHAKE_DURATION_MS = 220</code>.</li>
  <li>Cabinet Setup Wizard scaling: <code>SHAKE_SCALE</code> maps the player's chosen cabinet setting to <code>{ none: 0, subtle: 0.5, high: 1 }</code>, and requests below <code>0.5px</code> after scaling are dropped.</li>
  <li>Viewport and calm-motion gates: both <code>shake</code> and <code>flash</code> return immediately when <code>window.innerWidth &lt; ARCADE_FX_MIN_VIEWPORT_PX</code> (768px) or when <code>calmMotion</code> is true (derived from <code>setup?.calmMotion ?? (reducedEffects || prefersReducedMotion)</code>).</li>
  <li>Zero-render hit-stop: <code>hitStop(ms)</code> either delegates to an optional fixed-timestep <code>HitStopClock</code> or extends a ref timestamp (<code>hitStopUntilRef.current = Math.max(hitStopUntilRef.current, performance.now() + ms)</code>). The 60fps loop polls <code>isHitStopped()</code> synchronously without touching React state.</li>
</ul>
<p>Triggering those cues cleanly matters just as much as executing them cleanly. Earlier versions of Working With Duck polled React state snapshots at roughly 15Hz to detect impacts, which introduced both timing jitter and unnecessary effect re-runs. In <code>components/working-with-duck/fx-triggers.ts</code>, <code>emitDuckStepFx(prev, next, fx, reducedEffects)</code> diffs consecutive 60fps engine states directly inside the simulation step. It checks <code>resolveReducedEffectsPolicy({ reducedEffects }).reduced</code> at the top and returns immediately when reduced effects are active. Otherwise it fires exact shake, flash, hit-stop, burst, and callout cues on round outcomes (<code>failed</code>, <code>won</code>), chewed hazards, indoor puddles, and dog-park mud splashes on the exact frame the transition happens.</p>

<h2>Pinning caches, pools, and motion gates in automated tests</h2>
<p>Rendering optimizations decay fast when a later refactor adds a per-frame allocation or breaks a cache key. Six Vitest suites on <code>main</code> pin the caching, pooling, and calm-motion contracts in headless jsdom and Node runs:</p>
<ul>
  <li><code>__tests__/retro-labyrinth-fx-and-cache.test.tsx</code> verifies that desktop damage bumps trigger <code>useArcadeFx</code> shake and flash, confirms boss combat advances kinematics with zero per-frame React re-renders, and asserts that <code>FogCache.tileCanvas</code> and memoized <code>routeDots</code> are reused across unchanged frames.</li>
  <li><code>__tests__/for-better-or-bulk-canvas.test.ts</code> verifies that <code>VenueStaticCache</code> paints static base and station-label layers once and blits them on subsequent frames, rebuilds when DPR scale or the roses cart changes, falls back to direct drawing when offscreen 2D contexts are absent, and holds rain streaks, walk bob, and grill burn outlines steady under calm motion.</li>
  <li><code>__tests__/garmin-foley-and-bezel-cache.test.tsx</code> confirms offscreen bezel, scenery, and obstacle caches are reused across frames, verifies safe fallback when <code>ctx.drawImage</code> is absent, and checks that <code>reducedMotion</code> suppresses runner squash-and-stretch, impact particles, and stomp <code>hitStop</code>.</li>
  <li><code>__tests__/working-with-duck-offscreen-painters.test.ts</code> checks scale-keyed offscreen caching in Dog Park and Bathtub, <code>WeakMap</code> water gradient caching, zero OS emoji glyphs across all Dog Park states, distinct Canvas 2D paths for all 9 <code>drawParticles</code> shapes, reduced-motion thinning and scaling, and <code>emitDuckStepFx</code> suppression when <code>reducedEffects</code> is true.</li>
  <li><code>__tests__/clinical-chaos-conveyor-canvas.test.ts</code> checks compact-office backdrop and static player caching, deterministic floor particle spawning and recycling through the pool, and immediate suppression under reduced motion.</li>
  <li><code>__tests__/laser-loon-engine.test.ts</code> verifies that <code>createLaserLoonParticlePool</code>, <code>spawnPooledExplosionParticles</code>, and <code>updatePooledParticles</code> recycle objects in place without growing pool capacity or reallocating the active array across consecutive bursts.</li>
</ul>

<h2>Trade-offs I would keep</h2>
<p>None of these patterns are free. Offscreen bitmap caches trade GPU and RAM footprint for lower per-frame draw cost, and every cached surface introduces a dirty key you have to maintain by hand. Forget to include <code>exitLocked</code> in <code>FogCache</code> or <code>hasCar</code> in <code>VenueStaticCache</code>, and the canvas happily blits a stale room while the simulation moves on. Keeping caches local to each painter and testing their invalidation keys explicitly is the price of avoiding per-frame redraws.</p>
<p>Bounded FIFO pools carry a visual trade-off too. Under an extreme chain of simultaneous explosions, evicting the oldest active particle can clip a long-lived spark before its alpha reaches zero. I prefer that brief visual clip over an unbounded array growing during a frantic wave, and setting <code>maxCapacity</code> well above a single burst (360 in Laser Loon, 140 in Clinical Trial Chaos) keeps eviction rare during normal play. Similarly, skipping shake and flash below <code>768px</code> means phone players lose a little tactile punch, yet shaking a narrow mobile viewport makes small canvas text and touch targets harder to read.</p>
<p>The standards and browser references behind these choices are straightforward to check directly: <a href="https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas#pre-render_similar_primitives_or_repeating_objects_on_an_offscreen_canvas">MDN Optimizing canvas</a> for offscreen pre-rendering and layered blitting, <a href="https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas">MDN OffscreenCanvas</a> for DOM-decoupled 2D surfaces, and <a href="https://www.w3.org/TR/mediaqueries-5/#prefers-reduced-motion">W3C Media Queries Level 5 prefers-reduced-motion</a> for motion-reduction gating. Pairing those three primitives with bounded pools and headless Vitest guards keeps the arcade loops steady as new games land.</p>
`.trim(),
};
