import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-32",
  slug: "offscreen-canvas-caching-object-pools-and-calm-motion-fx",
  title:
    "Offscreen Canvas Caching, Bounded Particle Pools, and Calm-Motion FX in Browser Games",
  dek: "How 2D browser games pre-render static scenery offscreen, recycle burst particles through bounded FIFO pools, replace OS emoji glyphs with vector paths, and gate screen shake with the Web Animations API.",
  pillar: "browser-graphics-engineering",
  tags: "browser-graphics, canvas, offscreen-canvas, object-pool, particles, prefers-reduced-motion, web-animations-api",
  published: true,
  reading_time_minutes: 7,
  hero_image_url: null,
  created_at: new Date("2026-12-18T00:00:00.000Z"),
  updated_at: new Date("2026-12-30T18:20:00.000Z"),
  body: `
<p>A 2D browser game loop rarely drops frames because of one massive calculation. It drops frames because small, avoidable costs pile up on every 16.6-millisecond tick. Repainting static tile maps, wooden floorboards, and radial gradients from scratch burns fill rate on pixels that have not moved since the stage loaded. Allocating fresh particle objects during an explosion burst hands the garbage collector short-lived memory churn right when the frame budget is tightest. Driving screen shake or damage flashes through UI component state turns tactile feedback into unnecessary tree reconciliation and layout work.</p>

<p>Earlier posts in this pillar covered <a href="/blog/sub-pixel-canvas-deterministic-browser-physics">sub-pixel rasterization and fixed-timestep physics</a> and <a href="/blog/arcade-input-pointer-capture-and-monotonic-game-clocks">unified input maps, pointer capture, and monotonic game clocks</a>. Across five games in the <a href="/arcade">arcade</a>, stabilizing frame times came down to four complementary habits: pre-rendering static scenery onto offscreen bitmap caches, recycling burst particles through bounded first-in, first-out (FIFO) pools, drawing procedural Canvas 2D vector particles instead of OS emoji glyphs, and moving screen shake and flashes onto the Web Animations API behind explicit reduced-motion gates.</p>

<h2>Pre-rendering static scenery on offscreen surfaces with clean fallbacks</h2>

<p>The <a href="https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas#pre-render_similar_primitives_or_repeating_objects_on_an_offscreen_canvas">MDN Optimizing canvas guide</a> puts static pre-rendering near the top of its checklist: whenever a scene repeats the same paths, tiles, or gradients across frames, draw them once onto a scratch surface and blit that bitmap onto the main canvas. The <a href="https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas">MDN OffscreenCanvas documentation</a> covers the DOM-decoupled surface built for this job, though older browsers and headless test runners do not always expose a 2D context on it.</p>

<p>A tiny surface factory hides that portability split cleanly. It attempts to allocate an offscreen canvas and request a 2D context first, falls back to a detached HTML canvas element when needed, and returns null if neither context exists so the caller can fall back to direct drawing without crashing. Once that surface is available, each game picks the narrowest dirty key its scene actually needs:</p>

<ul>
  <li>In a top-down venue game, static art splits into two cached depth layers: a base layer for floor tiles, walls, and fixed furniture, and a label layer for station typography that must sit above moving props and characters. Both layers key on display pixel ratio and whether the setup cart has been packed, so unchanged frames blit the base, draw moving actors in the middle, and blit crisp labels on top without re-measuring dozens of text strings every tick.</li>
  <li>In a retro maze crawler, the entire static tile map renders once at native art-pixel resolution with image smoothing disabled. The cache rebuilds only when the maze layout, theme, exit-lock state, grid dimensions, or backing size change, stamping the whole level in one blit before drawing fog and moving sprites.</li>
  <li>In a multi-room pet game, each room owns a display-scale bitmap cache so ten background painters and a radial vignette run once per scale instead of sixty times a second. Where animated water cannot sit on a static bitmap, its canvas gradient lives in a weak map keyed by rendering context and scale.</li>
  <li>In a smartwatch runner, circular memory and flash bezel tracks paint once onto a square offscreen surface and blit behind the live telemetry arcs on every frame.</li>
  <li>In a side-scrolling action game, the sky gradient and three deterministic parallax layers render once per theme, viewport size, and scale. During play, each layer scrolls by wrapping two blits across the viewport, or holds completely still at offset zero when motion is paused.</li>
</ul>

<h2>Bounded FIFO particle pools and in-place array compaction</h2>

<p>Static caches clear away wasted background drawing, which leaves burst allocations as the next spike in frame time. When a laser chain pops a cluster of targets or a player stamps folders rapidly on a conveyor belt, naive particle lists push fresh objects during the burst and filter expired items into a brand-new array on every tick. Both habits allocate continuously on the hot path.</p>

<p>A small generic object pool parameterized by an item factory, a reset callback, an initial capacity, a hard ceiling, and an overflow policy eliminates that churn. At startup, the pool pre-allocates its initial capacity into a free list. Acquiring a particle pops from the free list first, grows up to the hard ceiling if needed, and then enforces FIFO eviction once saturated: the oldest active particle shifts off the front, passes through the reset callback, and re-enters circulation immediately. Heap usage stays strictly bounded even during overlapping explosions.</p>

<p>The simulation loop pairs that pool with two-pointer in-place compaction. On each tick, a write cursor starts at zero while the loop advances every active particle's position and opacity. Surviving particles copy down to the write cursor, expired particles return to the pool, and setting the active array length to the write cursor truncates the tail with zero allocations. One arcade shooter pre-allocates 120 explosion particles with a 360-particle ceiling, while a compact office conveyor starts at 48 sparks and caps at 140. When a player toggles calm motion mid-run, the particle updater clears the pool and zeroes the active list immediately so stray particles never linger on screen.</p>

<h2>Procedural Canvas 2D vector particles instead of OS emoji glyphs</h2>

<p>Even with pooled storage, drawing particles through canvas text APIs with Unicode emoji creates quiet cross-platform bugs. macOS, Windows, and Linux ship completely different color-emoji bitmap fonts, baseline metrics, and glyph scales. In headless browsers and minimal Linux containers, emoji often degrade into monochrome outlines or missing-glyph boxes, and drawing text at rapidly changing font sizes thrashes the browser's internal glyph cache.</p>

<p>Replacing OS emoji strings with a compact set of procedural Canvas 2D vector painters solves both rendering consistency and cache churn. Nine simple geometric shapes cover hearts, four-point sparkles, velocity-oriented water droplets, bubbles with specular highlights, mud splatters, sweat drops, bones, circles, and a single intentional bold letter path for sleeping snores. Reduced-motion thinning lives right inside the same draw pass: when reduced effects are active, the loop skips every odd particle index, lowers opacity slightly, and trims particle scale to 85 percent. Players still see clear visual confirmation that a puddle splashed or a treat landed, with half the visual density and softer contrast.</p>

<h2>Compositor-only screen shake, flashes, and reduced-motion gates</h2>

<p>The <a href="https://www.w3.org/TR/mediaqueries-5/#prefers-reduced-motion">W3C Media Queries Level 5 specification for prefers-reduced-motion</a> defines the standard user preference for minimizing non-essential motion. In an arcade cabinet, honoring that preference means gating both canvas animations and DOM-level tactile cues such as screen shake, impact flashes, and brief hit-stops.</p>

<p>Driving shake and flash directly through the browser's Web Animations API keeps them completely out of React state. Animating only transform and opacity lets the browser compositor handle tactile impacts without layout reflows or component re-renders. Four explicit gates govern every cabinet cue:</p>

<ul>
  <li>Every shake offset clamps hard at 6 CSS pixels regardless of what a game requests, sampling deterministic keyframes from a seeded random generator over a crisp 220-millisecond window.</li>
  <li>Player cabinet settings scale shake intensity across off, subtle, and full modes, dropping any scaled request smaller than half a pixel.</li>
  <li>Both shake and flash return immediately on viewports narrower than 768 pixels or whenever calm motion or reduced motion is enabled.</li>
  <li>Impact hit-stops either delegate to a fixed-timestep clock or extend a mutable timestamp reference polled synchronously by the 60-frames-per-second loop, never triggering a UI re-render.</li>
</ul>

<p>How impacts are detected matters just as much as how they animate. Polling UI state snapshots at 15 Hz introduces timing jitter and triggers wasted effect passes. Diffing consecutive 60-frames-per-second simulation states directly inside the step function checks the reduced-effects policy once at the top and fires exact shake, flash, hit-stop, and particle cues on the exact frame a collision, hazard, or round transition occurs.</p>

<h2>Trade-offs and cache discipline</h2>

<p>None of these optimizations comes for free. Offscreen bitmap caches trade GPU and system memory for lower per-frame draw cost, and every cached surface introduces a dirty key you must maintain carefully. Leave one piece of state out of a cache key, such as a locked exit gate or an optional prop, and the renderer will happily blit a stale scene while the simulation moves on. Keeping caches local to each painter and pinning invalidation keys, direct-draw fallbacks, and reduced-motion suppression in automated tests is the price of staying off the per-frame draw path.</p>

<p>Bounded FIFO pools carry a visual trade-off as well. During an unusually dense chain of simultaneous bursts, recycling the oldest active particle can clip a long-lived spark before it finishes fading out. I prefer that brief visual clip over an unbounded array growing during a frantic wave, and setting pool ceilings comfortably above a single burst keeps eviction rare during normal play. Suppressing screen shake below 768 pixels likewise trades a little tactile punch on phones for readable text and steady touch targets. For a deeper look at procedural tile atlases and autotiling on top of these caches, read <a href="/blog/procedural-pixel-atlases-4-bit-autotiling-and-mixed-filter-fog">Procedural Pixel Atlases, 4-Bit Autotiling, and Mixed-Filter Fog</a>, or try the cabinets live in the <a href="/arcade">arcade</a>.</p>
`.trim(),
};
