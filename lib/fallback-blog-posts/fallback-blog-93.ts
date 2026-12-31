import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-93",
  slug: "procedural-pixel-atlases-4-bit-autotiling-and-mixed-filter-fog",
  title:
    "Zero-Asset 16px Pixel Atlases, 4-Bit Autotiling, and Mixed-Filter Fog in Canvas 2D",
  dek: "How procedural 24-slot tile strips, 4-bit cardinal wall bitmasks, computed 1-bit sprite outlines, 2x2-texel bilinear fog over nearest-neighbor pixel art, and WeakMap-keyed offscreen caches keep Canvas 2D arcade games crisp and idle-free.",
  pillar: "browser-graphics-engineering",
  tags: "browser-graphics, canvas-2d, pixel-art, autotiling, fog-of-war, offscreen-canvas, weakmap, math-imul, typescript",
  published: true,
  reading_time_minutes: 11,
  hero_image_url: null,
  created_at: new Date("2026-12-26T01:55:00.000Z"),
  updated_at: new Date("2026-12-31T16:50:00.000Z"),
  body: `
<p>Shipping crisp 2D pixel art in the browser usually drags in an asset pipeline you never really wanted. You author PNG sprite sheets, wire up preloaders, handle missing-image states in headless tests, and then fight sub-pixel blur the moment a canvas scales across high-DPI screens. Soft lighting or fog of war pulls in the opposite direction: pixel art needs nearest-neighbor sampling to stay razor-sharp, while fog edges look harsh and blocky unless you smooth them.</p>

<p>In an earlier post, <a href="/blog/offscreen-canvas-caching-object-pools-and-calm-motion-fx">Offscreen canvas caches, bounded particle pools, and calm-motion FX in browser games</a>, I covered the broader polish kit across the games in <a href="/arcade">the Arcade</a>: bounded particle pools, Web Animations API screen shake, and the first wave of static backdrop caches. Here I focus on the pixel-rendering pipeline itself across Retro Labyrinth and Study Director World, organized into five concrete layers: zero-asset 16px procedural tile atlases, 4-bit cardinal bitmask autotiling, deterministic spatial floor hashing with computed 1-bit sprite outlines, mixed-filter compositing for soft-edge fog, and demand-driven rendering backed by weak object-identity cache keys.</p>

<h2>1. Zero-asset 16px procedural tile atlases</h2>

<p>Retro Labyrinth renders every room on a fixed logical grid of 15 columns by 9 rows at 16 logical pixels per tile, giving a compact 240 by 144 pixel art canvas. Keeping the grid rules and geometry math pure and DOM-free lets the entire maze rule set run in headless unit tests without a browser canvas. The pixel painter itself draws every tile using only integer-aligned filled rectangles. Avoiding curves, strokes, and external image files means every browser rasterizes the exact same pixels on first paint with zero network fetches.</p>

<p>Rather than repainting individual bricks, seams, and props across all 135 cells on every frame, the renderer bakes one horizontal strip of 24 tile slots per phosphor theme palette into a 384 by 16 pixel offscreen surface:</p>

<table>
  <thead>
    <tr>
      <th>Atlas section</th>
      <th>Slot indices</th>
      <th>Slot count</th>
      <th>Visual contents</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Floor variants</td>
      <td>0 to 2</td>
      <td>3</td>
      <td>Three graphite floor tiles with top and left hairline seams plus distinct speck or crack details.</td>
    </tr>
    <tr>
      <td>Cardinal wall masks</td>
      <td>3 to 18</td>
      <td>16</td>
      <td>One wall tile per 4-bit cardinal open-edge mask (0 to 15), with brick courses, lit rims, and a south front face.</td>
    </tr>
    <tr>
      <td>Interactive room props</td>
      <td>19 to 23</td>
      <td>5</td>
      <td>Hazard-striped airgap barrier, terminal, chest, open exit arch, and barred locked exit.</td>
    </tr>
  </tbody>
</table>

<p>Baked strips sit inside a bounded 8-entry LRU offscreen surface cache keyed by the serialized palette. Switching CRT phosphor themes reuses any strip already built during the session instead of rebaking from scratch.</p>

<p>Packing all 24 tiles tightly into a single 384 by 16 pixel strip works cleanly because every tile blit runs with image smoothing disabled on whole integer source and destination coordinates. As the <a href="https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-drawimage">WHATWG HTML Living Standard for drawImage</a> notes, scaling sub-rectangles out of a packed sprite sheet with smoothing enabled can bleed neighboring pixels across tile boundaries. Keeping the tile pass strictly nearest-neighbor removes any need for extruded 1px gutter padding between atlas slots.</p>

<h2>2. 4-bit cardinal bitmask autotiling</h2>

<p>Flat wall blocks make a top-down maze hard to scan at a glance because interior masonry looks identical to corridor edges. Retro Labyrinth solves that with 4-bit cardinal bitmask autotiling. Four single-bit flags (north, east, south, west) encode which orthogonal sides of a solid wall cell face a non-wall neighbor.</p>

<p>Because each bit is orthogonal, the resulting integer from 0 to 15 indexes directly into the 16 wall slots of the procedural atlas with no lookup table. When the south bit is set, the wall painter draws a darker 5px front face along the bottom rows with a 1px base shadow and lifts the south rim highlight above it, giving rooms a clean 2.5D top-down lip. The north, west, and east bits add 1px lit rims only where a wall meets open floor, and out-of-bounds neighbors count as closed so the outer room perimeter never picks up stray highlights along the viewport edge.</p>

<p>In <a href="https://www.boristhebrave.com/2013/07/14/tileset-roundup/">Boris the Brave's Tileset Roundup</a>, this 4-bit binary indexing scheme is contrasted with the 8-bit blob tileset that inspects both cardinal and diagonal neighbors. A full 8-neighbor mask has 256 raw bit combinations, which prunes down to 47 unique tiles once diagonal corners lacking matching flanking cardinal neighbors are discarded. Choosing the 16-tile cardinal scheme over a 47-tile blob set cuts the procedural wall painter down to four independent bit checks and keeps the entire tile atlas at 24 slots instead of 55. For a crisp 16px orthogonal dungeon grid, the 4-bit mask captures almost all of the readability gain at a third of the slot budget.</p>

<h2>3. Deterministic spatial floor hashing and computed 1-bit sprite outlines</h2>

<p>Repeating one identical floor tile across a 15 by 9 room makes the background feel flat, while calling random number generators inside the render loop would cause specks to flicker on every rebuild. Instead, a pure coordinate hash maps each grid cell deterministically onto one of the three floor variants using 32-bit integer multiplication via <a href="https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Math/imul">MDN Math.imul()</a>. Two prime coordinate multipliers break up row and column stripes, followed by a Murmur-style shift-and-multiply avalanche step with unsigned right shifts so the output stays non-negative and uniform across all three floor slots. Because 32-bit integer multiplication wraps identically across JavaScript engines instead of drifting through 64-bit floating-point rounding, every tile keeps the same texture across frames and browsers.</p>

<p>Actors and pickups follow the same zero-asset rule. Each sprite is authored as a small 1-bit ASCII bitmap where ink marks filled pixels and spaces stay transparent: 12 by 12 pixels for actors (player, enemies, and drones) and 8 by 8 pixels for pickups (coins, keys, and nodes) so collectibles never read as threats at a glance.</p>

<p>Colored 1-bit silhouettes disappear easily when an enemy passes in front of a bright phosphor wall rim. Rather than authoring two-color bitmaps by hand, the sprite builder pads each parsed bitmap by 2 pixels on each axis and computes a 4-connected 1px dark silhouette wherever a transparent pixel borders an ink pixel horizontally or vertically. Each sprite-and-color combination is baked once into a 128-entry LRU offscreen cache: dark outline first, tinted ink pixels offset by 1 pixel on top. Across 17 sprite shapes and a handful of semantic state tints (chase, patrol, stunned, confused), the cache absorbs every active combination and lets the frame loop stamp centered sprites with a single integer-snapped blit.</p>

<h2>4. Mixed-filter compositing for soft-edge fog over crisp pixel art</h2>

<p>Fog of war in Retro Labyrinth has three visibility states: visible tiles stay completely clear (alpha 0), remembered tiles dim to 62 percent opacity, and unseen tiles sit at full opacity. Drawing a solid 16 by 16 pixel rectangle per fogged tile looks jagged against corridor turns, while running a full-resolution per-pixel blur over the canvas on every move would burn unnecessary frame time.</p>

<p>Instead, the fog layer renders into a tiny offscreen canvas sized at 2 by 2 texels per tile. For a 15 by 9 room, the entire fog texture is just 30 by 18 pixels. Whenever visibility or exploration state changes, the fog canvas clears and fills a 2 by 2 texel block per fogged cell with the appropriate dark alpha.</p>

<p>The visual trick happens during frame compositing, toggling the canvas smoothing mode around a single draw call:</p>

<table>
  <thead>
    <tr>
      <th>Compositing pass</th>
      <th>Image smoothing mode</th>
      <th>Purpose</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>1. Cached static tile layer</td>
      <td>Disabled (nearest-neighbor)</td>
      <td>Stamps the entire 240 by 144 maze backdrop in one crisp blit with zero pixel bleed.</td>
    </tr>
    <tr>
      <td>2. Stretched 30 by 18 fog texture</td>
      <td>Enabled (bilinear)</td>
      <td>Smooths transitions between visible, remembered, and unseen cells across an 8-pixel boundary band.</td>
    </tr>
    <tr>
      <td>3. Exit marker, route dots, and 1-bit sprites</td>
      <td>Disabled (nearest-neighbor)</td>
      <td>Restores crisp pixel edges for foreground entities and UI markers drawn above the fog.</td>
    </tr>
  </tbody>
</table>

<p>Why use 2 by 2 texels per tile instead of 1 by 1? Under the <a href="https://html.spec.whatwg.org/multipage/canvas.html#image-smoothing">WHATWG HTML Living Standard for image smoothing</a>, disabling smoothing mandates nearest-neighbor interpolation, while enabling it turns on smoothed filtering (typically bilinear) across neighboring texels with clamp-to-edge behavior at the outer canvas border. With 1 texel per tile, a 1-tile-wide lit corridor immediately blends toward dark neighbors from its very center, dimming the tile the player is standing on. With 2 by 2 texels per tile, the interior of every visible, remembered, or unseen tile sits surrounded by equal-alpha texels and stays completely flat, while the soft transition straddles only the border where visibility actually changes.</p>

<h2>5. WeakMap identity keys, offscreen caches, and demand-driven loops</h2>

<p>Even with a fast tile atlas, repainting 135 tiles every frame when only a particle or enemy moves wastes work. Both Retro Labyrinth and Study Director World share a unified bounded offscreen surface cache that handles four recurring Canvas 2D failure modes in one place:</p>

<ul>
  <li>Bounded LRU eviction backed by Map insertion order moves hits to the back and evicts the oldest surface once the entry cap is reached.</li>
  <li>Automatic dimension and device-pixel-ratio invalidation computes exact backing pixel dimensions from logical size and scale, rebuilding a surface automatically when either changes and applying the scale transform before invoking the paint callback.</li>
  <li>Optional <a href="https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas">MDN OffscreenCanvas</a> preference constructs an offscreen surface when supported and falls back cleanly to a standard canvas element when unavailable.</li>
  <li>Headless fallback guards return null in server or test environments lacking a DOM or clipping support so callers paint directly onto the target context without throwing.</li>
</ul>

<p>To key those caches without serializing an entire 2D map on every frame, both renderers use a <a href="https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/WeakMap">MDN WeakMap</a> to attach lightweight keys to immutable scene objects. Because WeakMap holds object references weakly, replaced mazes, themes, or room-condition records are garbage-collected as soon as gameplay moves on.</p>

<p>In Retro Labyrinth, a WeakMap assigns each maze array and theme object a monotonic integer identifier, combining those identifiers with exit lock state, grid dimensions, and canvas size into one short cache key. On unchanged frames, the entire static maze becomes a single offscreen blit.</p>

<p>Study Director World pairs the same pattern with demand-driven rendering so a quiet office map draws zero frames while idle. A WeakMap memoizes the serialized room-condition signature, and the floor renderer caches the entire static map (ground, walls, furniture, set dressing, stations, and room labels) at integer-rounded device pixel scale, blitting only the visible camera window per frame. The React host checks an animation predicate (active character glide, active fire animation when reduced motion is off, or active hit-stop freeze) and stops the animation loop as soon as the scene settles, painting one crisp frame synchronously on state changes. Under prefers-reduced-motion, glides disable, flames stay static, and requestAnimationFrame never runs at all.</p>

<h2>Automated test contracts</h2>

<p>Procedural canvas caches break silently if a refactor forgets to invalidate on resize or crashes when a headless test lacks a document. Two Vitest contract suites lock these invariants down:</p>

<ul>
  <li>Retro Labyrinth cache tests confirm repeated frame paints reuse both the offscreen static tile layer and memoized route dots, changing the theme or resizing invalidates only the tile cache without recomputing route dots, changing the route recomputes only route dots, and missing DOM or partial 2D context mocks fall back cleanly to direct drawing.</li>
  <li>Study Director World rendering tests confirm the static layer paints exactly once across five consecutive frames, repaints only when scale, room conditions, or the active map changes (ignoring player movement and clock ticks), settles cleanly after a one-tile glide, skips glides completely under reduced motion, and falls back to direct drawing in headless environments.</li>
</ul>

<h2>Honest trade-offs</h2>

<p>None of these choices are free, and three limits are worth knowing before adopting this architecture in another 2D renderer:</p>

<ul>
  <li>4-bit cardinal autotiling (16 wall tiles) cannot distinguish inner concave corners from solid wall caps because it ignores diagonal neighbors. If an art style relies on rounded stone islands or beveled diagonal joins, you will outgrow 4-bit masks and need a 47-tile 8-bit blob tileset plus a lookup table mapping 256 raw masks down to 47 slots.</li>
  <li>2 by 2 texel bilinear fog delivers fast, flat-interior soft edges on a grid, yet the blur footprint stays quantized to half-tile steps and axis-aligned. If a game needs smooth circular torchlight falloff or sub-tile shadow casting around pillars, a radial gradient pass or WebGL shadow map is a better fit than stretching a 30 by 18 2D texture.</li>
  <li>WeakMap identity keys assume callers replace object references whenever state changes. If any code mutates a maze array or room-condition record in place instead of creating a new object reference, the cache will serve stale pixels until another key component changes. Treating scene structures as immutable is a hard prerequisite for reference-keyed caching.</li>
</ul>

<p>When your scene fits those boundaries, the entire pipeline stays compact and predictable: 24 procedural rectangle-drawn tiles, 16-mask cardinal walls, deterministic 32-bit hashed floors, computed 1-bit sprite outlines, a 30 by 18 smoothed fog pass, and an offscreen cache that stops the animation loop whenever the screen goes still.</p>

<h2>Primary standards and references</h2>

<ul>
  <li><a href="https://html.spec.whatwg.org/multipage/canvas.html#image-smoothing">WHATWG HTML Living Standard: Image smoothing</a> (normative specification for nearest-neighbor interpolation when smoothing is disabled versus smoothed scaling when enabled).</li>
  <li><a href="https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-drawimage">WHATWG HTML Living Standard: drawImage()</a> (sampling, clamp-to-edge border behavior, and adjacent-pixel bleed guidance for packed sprite sheets).</li>
  <li><a href="https://www.boristhebrave.com/2013/07/14/tileset-roundup/">Boris the Brave: Tileset Roundup</a> (comparison of 16-tile 4-bit cardinal bitmask indexing and 47-tile 8-bit blob tilesets).</li>
  <li><a href="https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/WeakMap">MDN Web Docs: WeakMap</a> (garbage-collection-safe object-identity maps for transient scene structures).</li>
  <li><a href="https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Math/imul">MDN Web Docs: Math.imul()</a> (32-bit C-like integer multiplication for deterministic spatial hashing in JavaScript).</li>
  <li><a href="https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas">MDN Web Docs: OffscreenCanvas</a> (DOM-decoupled 2D rendering surfaces for offscreen layer and atlas caching).</li>
</ul>
`,
};
