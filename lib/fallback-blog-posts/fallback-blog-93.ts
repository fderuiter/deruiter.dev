import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-93",
  slug: "procedural-pixel-atlases-4-bit-autotiling-and-mixed-filter-fog",
  title:
    "Zero-asset 16px pixel atlases, 4-bit autotiling, and mixed-filter fog in Canvas 2D",
  dek: "How Retro Labyrinth and Study Director World bake 24-slot procedural tile strips, compute 1-bit sprite outlines, stretch 2x2-texel bilinear fog over nearest-neighbor art, and stop idle animation loops with WeakMap-keyed offscreen caches.",
  pillar: "browser-graphics-engineering",
  tags: "browser-graphics, canvas-2d, pixel-art, autotiling, fog-of-war, offscreen-canvas, weakmap, math-imul, typescript",
  published: true,
  reading_time_minutes: 16,
  hero_image_url: null,
  created_at: new Date("2026-12-26T01:55:00.000Z"),
  updated_at: new Date("2026-12-26T01:55:00.000Z"),
  body: `
<p>Shipping crisp 2D pixel art in the browser usually drags in an asset pipeline you never really wanted. You draw PNG sprite sheets, wire up preloaders, handle missing-image states in headless tests, and then fight sub-pixel blur the moment a canvas scales across high-DPI screens. On top of that, soft lighting or fog of war pulls in the opposite direction: pixel art needs nearest-neighbor sampling, while fog edges look harsh and blocky unless you smooth them.</p>
<p>In an earlier post, <a href="/blog/offscreen-canvas-caching-object-pools-and-calm-motion-fx">Offscreen canvas caches, bounded particle pools, and calm-motion FX in browser games</a>, I covered the broader arcade polish kit across five games: particle pools, Web Animations API screen shake, and the first wave of static backdrop caches. This post goes deeper into the pixel-rendering pipeline itself across Retro Labyrinth and Study Director World after commit <code>f92b97219</code> (PR #4510, merged December 22, 2026) unified both renderers on <code>OffscreenSurfaceCache&lt;TKey&gt;</code>. I walk through five concrete layers: zero-asset 16px procedural tile atlases, 4-bit cardinal bitmask autotiling, deterministic spatial floor hashing with 1-bit computed-outline sprites, mixed-filter compositing for soft-edge fog, and demand-driven rendering backed by <code>WeakMap</code> identity keys.</p>

<h2>1. Zero-asset 16px procedural tile atlases</h2>
<p>Retro Labyrinth renders every room on a fixed logical grid defined in <code>components/retro-labyrinth/labyrinth-art.ts</code> (lines 21 to 27): <code>TILE = 16</code>, <code>GRID_COLS = 15</code>, and <code>GRID_ROWS = 9</code>, giving a logical art canvas of <code>240 x 144</code> pixels. Everything in <code>labyrinth-art.ts</code> stays pure and canvas-free so rules can be tested in Node without a DOM. The pixel painter lives in <code>components/retro-labyrinth/labyrinth-atlas.ts</code>, which draws every tile using only <code>fillRect</code> calls. Avoiding curves, strokes, and image files means every browser rasterizes the exact same pixels on first paint with zero network fetches.</p>
<p>Rather than repainting individual bricks, seams, and props for all 135 cells on every frame, <code>getTileAtlas</code> (<code>components/retro-labyrinth/labyrinth-atlas.ts</code>, lines 461 to 485) bakes one horizontal strip of 24 slots per phosphor theme palette into an offscreen surface of <code>384 x 16</code> pixels (<code>ATLAS.COUNT * TILE</code> by <code>TILE</code>). The slot map is declared as a small constant table at lines 33 to 42:</p>

<table>
  <thead>
    <tr>
      <th>Atlas section</th>
      <th>Slot indices</th>
      <th>Count</th>
      <th>Contents</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>ATLAS.FLOOR</code></td>
      <td><code>0..2</code></td>
      <td>3</td>
      <td>Three graphite floor tiles with top/left hairline seams and distinct speck or crack details</td>
    </tr>
    <tr>
      <td><code>ATLAS.WALL</code></td>
      <td><code>3..18</code></td>
      <td>16</td>
      <td>One wall tile per 4-bit cardinal open-edge mask (<code>0..15</code>), with brick courses, lit rims, and south front face</td>
    </tr>
    <tr>
      <td><code>ATLAS.AIRGAP</code> through <code>ATLAS.EXIT_LOCKED</code></td>
      <td><code>19..23</code></td>
      <td>5</td>
      <td>Hazard-striped airgap barrier, terminal, chest, open exit arch, and barred locked exit</td>
    </tr>
  </tbody>
</table>

<p>The module stores baked strips inside <code>atlasCache</code>, an <code>OffscreenSurfaceCache&lt;string&gt;</code> configured with <code>maxEntries: 8</code> and <code>requireClip: false</code> (since the strip painter only calls <code>fillRect</code> and never clips). Passing <code>JSON.stringify(palette)</code> as the key lets a player switch CRT phosphor themes without rebaking a strip that was already built during the session:</p>

<pre><code class="language-ts">// components/retro-labyrinth/labyrinth-atlas.ts (lines 33-42, 461-506)
export const ATLAS = {
  FLOOR: 0,
  WALL: FLOOR_VARIANTS,
  AIRGAP: FLOOR_VARIANTS + 16,
  TERMINAL: FLOOR_VARIANTS + 17,
  CHEST: FLOOR_VARIANTS + 18,
  EXIT_OPEN: FLOOR_VARIANTS + 19,
  EXIT_LOCKED: FLOOR_VARIANTS + 20,
  COUNT: FLOOR_VARIANTS + 21,
} as const;

const atlasCache = new OffscreenSurfaceCache&lt;string&gt;({
  maxEntries: 8,
  requireClip: false,
});

export function getTileAtlas(palette: TilePalette): OffscreenSurface | null {
  const key = JSON.stringify(palette);
  return atlasCache.getOrCreate(key, ATLAS.COUNT * TILE, TILE, (ctx) =&gt; {
    for (let v = 0; v &lt; FLOOR_VARIANTS; v++) {
      paintFloor(ctx, (ATLAS.FLOOR + v) * TILE, palette, v);
    }
    for (let mask = 0; mask &lt; 16; mask++) {
      paintWall(ctx, (ATLAS.WALL + mask) * TILE, palette, mask);
    }
    paintAirgap(ctx, ATLAS.AIRGAP * TILE, palette);
    paintTerminal(ctx, ATLAS.TERMINAL * TILE, palette);
    paintChest(ctx, ATLAS.CHEST * TILE, palette);
    paintExit(ctx, ATLAS.EXIT_OPEN * TILE, palette, false);
    paintExit(ctx, ATLAS.EXIT_LOCKED * TILE, palette, true);
  });
}

export function drawTile(
  ctx: Ctx,
  atlas: OffscreenSurface,
  slot: number,
  tx: number,
  ty: number
): void {
  ctx.drawImage(
    atlas,
    slot * TILE,
    0,
    TILE,
    TILE,
    tx * TILE,
    ty * TILE,
    TILE,
    TILE
  );
}</code></pre>

<p>Packing all 24 tiles tightly into a single <code>384 x 16</code> strip works cleanly here because every <code>drawTile</code> call runs with <code>imageSmoothingEnabled = false</code> on whole integer coordinates (<code>slot * 16</code> to <code>tx * 16</code>). As the <a href="https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-drawimage">WHATWG HTML Living Standard (<code>drawImage</code>)</a> notes, scaling sub-rectangles out of a packed sprite sheet with smoothing enabled can bleed neighboring pixels across tile boundaries. Keeping the tile pass strictly nearest-neighbor removes any need for extruded 1px gutter padding between atlas slots.</p>

<h2>2. 4-bit cardinal bitmask autotiling</h2>
<p>Flat wall blocks make a top-down maze hard to scan at a glance because interior masonry looks identical to corridor edges. Retro Labyrinth solves that with 4-bit cardinal bitmask autotiling in <code>components/retro-labyrinth/labyrinth-art.ts</code> (lines 45 to 73). Four single-bit flags encode which orthogonal sides of a solid <code>"#"</code> wall face a non-wall tile:</p>

<pre><code class="language-ts">// components/retro-labyrinth/labyrinth-art.ts (lines 45-73)
export const EDGE_N = 1;
export const EDGE_E = 2;
export const EDGE_S = 4;
export const EDGE_W = 8;

function isSolidWall(cell: string | undefined): boolean {
  return cell === "#";
}

export function wallEdgeMask(maze: string[][], x: number, y: number): number {
  const open = (nx: number, ny: number) =&gt; {
    const row = maze[ny];
    if (!row || nx &lt; 0 || nx &gt;= row.length) return false;
    return !isSolidWall(row[nx]);
  };
  let mask = 0;
  if (open(x, y - 1)) mask |= EDGE_N;
  if (open(x + 1, y)) mask |= EDGE_E;
  if (open(x, y + 1)) mask |= EDGE_S;
  if (open(x - 1, y)) mask |= EDGE_W;
  return mask;
}</code></pre>

<p>Because each bit is orthogonal, the integer <code>mask</code> (<code>0..15</code>) indexes directly into <code>ATLAS.WALL + mask</code> with no lookup table. Inside <code>paintWall</code> (<code>labyrinth-atlas.ts</code>, lines 365 to 390), <code>mask &amp; EDGE_S</code> draws a darker 5px front face along rows 11 to 15 with a 1px dark base shadow and moves the south rim highlight up to row 10, giving rooms a clean 2.5D top-down lip. <code>EDGE_N</code>, <code>EDGE_W</code>, and <code>EDGE_E</code> add 1px lit rims only where a wall meets open floor, and off-grid neighbors return <code>false</code> from <code>open()</code> so the outer border of the room never picks up stray highlights along the viewport edge.</p>
<p>In <a href="https://www.boristhebrave.com/2013/07/14/tileset-roundup/">Boris the Brave's Tileset Roundup</a>, this 4-bit binary indexing scheme is contrasted with the 8-bit "blob" tileset that inspects both cardinal and diagonal neighbors. A full 8-neighbor mask has 256 raw bit combinations, which prunes down to 47 unique tiles once diagonal corners that are not flanked by two matching cardinal neighbors are discarded. Choosing the 16-tile cardinal scheme over a 47-tile blob set cuts the procedural wall painter down to four independent bit checks and keeps the entire tile atlas at 24 slots instead of 55. For a crisp 16px orthogonal dungeon grid, the 4-bit mask carries almost all of the readability gain at a third of the slot budget.</p>

<h2>3. Deterministic spatial floor hashing and 1-bit computed-outline sprites</h2>
<p>Repeating one identical floor tile across a 15x9 room makes the background feel flat, while calling <code>Math.random()</code> inside the render loop would cause specks to flicker on every rebuild. <code>floorVariant</code> (<code>components/retro-labyrinth/labyrinth-art.ts</code>, lines 76 to 86) maps grid coordinates <code>(x, y)</code> deterministically onto <code>FLOOR_VARIANTS = 3</code> slots using 32-bit integer mixing via <a href="https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Math/imul"><code>Math.imul</code></a>:</p>

<pre><code class="language-ts">// components/retro-labyrinth/labyrinth-art.ts (lines 76-86)
export const FLOOR_VARIANTS = 3;

export function floorVariant(x: number, y: number): number {
  const h = Math.imul(x * 73856093, 1) ^ Math.imul(y * 19349663, 1);
  const mixed = Math.imul(h ^ (h &gt;&gt;&gt; 13), 0x5bd1e995);
  return ((mixed ^ (mixed &gt;&gt;&gt; 15)) &gt;&gt;&gt; 0) % FLOOR_VARIANTS;
}</code></pre>

<p>The two prime coordinate multipliers (<code>73856093</code> and <code>19349663</code>) break up row and column stripes, and the Murmur-style avalanche step with <code>0x5bd1e995</code> plus unsigned right shifts (<code>&gt;&gt;&gt;</code>) keeps the result non-negative and uniform across all three floor variants. Because <code>Math.imul</code> performs C-like 32-bit integer multiplication with wraparound instead of 64-bit IEEE 754 floating-point rounding, the hash stays identical across engines and frames.</p>
<p>Actors and pickups follow the same zero-asset rule in <code>components/retro-labyrinth/labyrinth-atlas.ts</code> (lines 48 to 327). Every sprite in <code>SPRITES</code> is a plain array of ASCII rows where <code>"#"</code> means ink and anything else is transparent (<code>12 x 12</code> for actors like <code>player</code>, <code>bug</code>, <code>drone</code>, <code>slime</code>, and <code>daemon</code>, and <code>8 x 8</code> for pickups like <code>coin</code>, <code>mug</code>, <code>key</code>, and <code>node</code> so items never read as enemies).</p>
<p>Colored 1-bit silhouettes disappear easily when an enemy passes in front of a bright phosphor wall rim. Rather than authoring two-color bitmaps by hand, <code>parseSprite</code> parses the ASCII rows into a boolean matrix and <code>spriteOutline</code> computes a 1px dark silhouette around every ink pixel in a bitmap padded by 2 pixels on each axis:</p>

<pre><code class="language-ts">// components/retro-labyrinth/labyrinth-atlas.ts (lines 251-327, abbreviated)
export function parseSprite(rows: string[]): SpriteBitmap {
  const width = rows.reduce((max, row) =&gt; Math.max(max, row.length), 0);
  return {
    width,
    height: rows.length,
    ink: rows.map((row) =&gt;
      Array.from({ length: width }, (_, x) =&gt; row[x] === "#")
    ),
  };
}

export function spriteOutline(bitmap: SpriteBitmap): boolean[][] {
  const w = bitmap.width + 2;
  const h = bitmap.height + 2;
  const inkAt = (x: number, y: number) =&gt; !!bitmap.ink[y - 1]?.[x - 1];
  return Array.from({ length: h }, (_, y) =&gt;
    Array.from(
      { length: w },
      (_, x) =&gt;
        !inkAt(x, y) &amp;&amp;
        (inkAt(x - 1, y) ||
          inkAt(x + 1, y) ||
          inkAt(x, y - 1) ||
          inkAt(x, y + 1))
    )
  );
}

const spriteCache = new OffscreenSurfaceCache&lt;string&gt;({
  maxEntries: 128,
  requireClip: false,
});</code></pre>

<p><code>getSpriteCanvas</code> keys <code>spriteCache</code> by <code>\`\${name}:\${color}\`</code>, paints the 4-connected outline in <code>LABYRINTH_INK.stage</code> (<code>#0d0e11</code>), and then paints the ink pixels offset by <code>(1, 1)</code> on top. With 17 sprite names and a handful of semantic state tints (red for chase, amber for patrol, ice for stunned, steel for confused), a 128-entry LRU cache absorbs every active combination in the game and lets <code>drawSprite</code> stamp centered sprites with a single integer-snapped <code>ctx.drawImage</code>.</p>

<h2>4. Mixed-filter compositing for soft-edge fog over crisp pixel art</h2>
<p>Fog of war in Retro Labyrinth has three states defined in <code>labyrinth-art.ts</code> (lines 262 to 277): visible tiles have alpha <code>0</code>, remembered tiles use <code>FOG_REMEMBERED = 0.62</code>, and unseen tiles use <code>FOG_UNSEEN = 1</code>. Drawing a solid <code>16 x 16</code> rectangle per fogged tile looks jagged against corridor turns. Running a full-resolution per-pixel blur over the canvas on every move would waste frame time.</p>
<p>Instead, <code>paintFogCanvas</code> (<code>components/retro-labyrinth/labyrinth-atlas.ts</code>, lines 567 to 605) writes the fog grid into a tiny offscreen canvas sized at <code>FOG_TEXELS_PER_TILE = 2</code> texels per tile along each axis. For a <code>15 x 9</code> room, the entire fog texture is just <code>30 x 18</code> pixels. Each fogged tile fills a <code>2 x 2</code> block with <code>rgba(7, 8, 10, alpha)</code>, and resetting <code>canvas.width = cols * n</code> clears the texture before repainting whenever <code>visibleMap</code>, <code>exploredMap</code>, or <code>hasFog</code> changes.</p>
<p>The trick happens during compositing in <code>paintMaze</code> (<code>components/retro-labyrinth/parts/paint-maze.ts</code>, lines 169 to 232). The function stamps the cached static tile layer with <code>ctx.imageSmoothingEnabled = false</code>, flips smoothing to <code>true</code> only for the single <code>drawImage</code> call that stretches the <code>30 x 18</code> fog texture across <code>240 x 144</code> art pixels, and flips smoothing straight back to <code>false</code> before drawing the exit beacon, route dots, and 1-bit sprites:</p>

<pre><code class="language-ts">// components/retro-labyrinth/parts/paint-maze.ts (lines 169-232, abbreviated)
ctx.save();
ctx.imageSmoothingEnabled = false;
ctx.fillStyle = LABYRINTH_INK.stage;
ctx.fillRect(0, 0, width, height);
ctx.scale(scale, scale);

if (atlas) {
  const tileLayerWidth = cols * TILE;
  const tileLayerHeight = rows * TILE;
  const tileKey = \`\${objectId(currentMaze)}:\${objectId(currentTheme)}:\${exitLocked ? 1 : 0}:\${cols}x\${rows}:\${width}x\${height}\`;
  const tileSurface = fog.tileCache.getOrCreate(
    tileKey,
    tileLayerWidth,
    tileLayerHeight,
    (tileCtx) =&gt; {
      tileCtx.imageSmoothingEnabled = false;
      tileCtx.fillStyle = LABYRINTH_INK.stage;
      tileCtx.fillRect(0, 0, tileLayerWidth, tileLayerHeight);
      paintStaticTiles(tileCtx, atlas, currentMaze, cols, rows, exitLocked);
    }
  );
  if (tileSurface) {
    ctx.drawImage(tileSurface, 0, 0);
  } else {
    paintStaticTiles(ctx, atlas, currentMaze, cols, rows, exitLocked);
  }
}

if (hasFog &amp;&amp; fog.canvas) {
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(
    fog.canvas,
    0,
    0,
    fog.canvas.width,
    fog.canvas.height,
    0,
    0,
    cols * TILE,
    rows * TILE
  );
  ctx.imageSmoothingEnabled = false;
}</code></pre>

<p>Why use <code>2 x 2</code> texels per tile instead of <code>1 x 1</code>? Under the <a href="https://html.spec.whatwg.org/multipage/canvas.html#image-smoothing">WHATWG HTML Living Standard (<code>#image-smoothing</code>)</a>, setting <code>imageSmoothingEnabled = false</code> mandates nearest-neighbor interpolation, while setting it to <code>true</code> enables smoothed filtering (typically bilinear) across neighboring texels and clamp-to-edge behavior at the outer canvas border. With 1 texel per tile, a 1-tile-wide lit corridor immediately blends toward dark neighbors from its very center, dimming the tile the player is standing on. With <code>2 x 2</code> texels per tile, the interior of every visible, remembered, or unseen tile sits surrounded by equal-alpha texels and stays completely flat, while the 8-pixel transition band straddles only the border where visibility actually changes.</p>

<h2>5. WeakMap identity keys, OffscreenSurfaceCache, and demand-driven loops</h2>
<p>Even with a fast tile atlas, repainting 135 tiles every frame when only a boss wireframe or particle moves wastes work. Both Retro Labyrinth and Study Director World cache their static map layers through <code>OffscreenSurfaceCache&lt;TKey&gt;</code> in <code>lib/arcade/polish/surface-cache.ts</code> (lines 56 to 185), unified in commit <code>f92b97219</code> (PR #4510).</p>
<p><code>OffscreenSurfaceCache&lt;TKey&gt;</code> handles four recurring Canvas 2D failure modes in one place:</p>
<ul>
  <li>Bounded LRU eviction backed by JavaScript <code>Map</code> insertion order: cache hits delete and re-insert the entry, and misses evict <code>entries.keys().next().value</code> once <code>entries.size &gt;= maxEntries</code>.</li>
  <li>Automatic dimension and DPR invalidation: <code>getOrCreate</code> computes <code>pixelWidth = Math.max(1, Math.round(width * safeScale))</code> and <code>pixelHeight = Math.max(1, Math.round(height * safeScale))</code>, invalidating a cached surface if logical size or device scale changes, then applies <code>ctx.scale(safeScale, safeScale)</code> before calling <code>paint(ctx)</code>.</li>
  <li>Optional <a href="https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas"><code>OffscreenCanvas</code></a> preference: when <code>preferOffscreenCanvas</code> is true, <code>createSurface</code> tries <code>new OffscreenCanvas(pixelWidth, pixelHeight)</code> first and falls back to <code>document.createElement("canvas")</code> if unavailable or throwing.</li>
  <li>Headless fallback guards: when <code>document</code> is undefined (SSR or Node) or when <code>requireClip</code> is true and a partial test mock omits <code>ctx.clip</code>, <code>getOrCreate</code> returns <code>null</code> so callers paint straight onto the target context without crashing.</li>
</ul>

<p>To key those caches without serializing a whole 2D grid on every frame, both renderers use a <a href="https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/WeakMap"><code>WeakMap</code></a> to attach lightweight keys to immutable scene objects. Because <code>WeakMap</code> holds object references weakly, replaced mazes, themes, or condition records are garbage-collected as soon as gameplay moves on.</p>
<p>In <code>components/retro-labyrinth/parts/paint-maze.ts</code> (lines 48 to 58), <code>objectId(obj)</code> assigns each unique object reference a monotonic integer from <code>objectIds = new WeakMap&lt;object, number&gt;()</code>. <code>paintMaze</code> combines <code>objectId(currentMaze)</code>, <code>objectId(currentTheme)</code>, <code>exitLocked</code>, grid counts, and backing canvas dimensions into one short string key for <code>fog.tileCache</code> (<code>maxEntries: 1</code>). On unchanged frames, the entire maze background becomes a single <code>ctx.drawImage(tileSurface, 0, 0)</code>.</p>
<p>Study Director World pairs the same pattern with demand-driven rendering so a quiet office map draws zero frames while idle. In <code>components/study-director-world/floor-renderer.ts</code> (lines 70 to 120 and 177 to 255), <code>signatureOf(conditions)</code> memoizes <code>JSON.stringify(conditions)</code> in a <code>WeakMap&lt;object, string&gt;</code>, and <code>FloorRenderer</code> caches the entire static map (ground, walls, furniture, set dressing, stations, and room labels) in <code>layerCache = new OffscreenSurfaceCache&lt;string&gt;({ maxEntries: 1 })</code> keyed by <code>\`\${map.id}|\${signatureOf(conditions)}\`</code> at the active DPR scale. When rendering, <code>paintStatic</code> resets the context transform and blits only the visible camera window at whole device pixels (<code>offX</code>, <code>offY</code>, <code>w</code>, <code>h</code>).</p>

<pre><code class="language-ts">// components/study-director-world/floor-renderer.ts (lines 71-84, 177-201)
const signatures = new WeakMap&lt;object, string&gt;();
function signatureOf(conditions: object): string {
  let sig = signatures.get(conditions);
  if (sig === undefined) {
    sig = JSON.stringify(conditions);
    signatures.set(conditions, sig);
  }
  return sig;
}

export function sceneHasFire(scene: Pick&lt;FloorScene, "conditions"&gt;): boolean {
  return Object.values(scene.conditions).some((c) =&gt; countMarks(c, "fire") &gt; 0);
}

public isAnimating(): boolean {
  return (
    this.glide !== null ||
    (!this.reducedMotion &amp;&amp; sceneHasFire(this.state)) ||
    Boolean(this.hitStopClock?.isFrozen())
  );
}

public update(dt: number): void {
  const clampedHitStopDt = Number.isFinite(dt) ? clamp(dt, 0, 0.1) : 0;
  if (this.hitStopClock?.step(clampedHitStopDt)) {
    if (!this.isAnimating()) {
      this.emit("settled", null);
    }
    return;
  }
  if (!this.reducedMotion &amp;&amp; sceneHasFire(this.state))
    this.flame = (this.flame + dt / FLAME_SECONDS) % 1;
  if (!this.glide) return;
  this.glide.progress += dt / GLIDE_SECONDS;
  if (this.glide.progress &gt;= 1) {
    this.glide = null;
    this.emit("settled", null);
  }
}</code></pre>

<p>The React host in <code>components/study-director-world/FloorView.tsx</code> (lines 50 to 140) wires that <code>isAnimating()</code> gate directly to <code>ArcadeGameLoop</code>. During resize, <code>FloorView</code> calls <code>computeCanvasResolution</code> and rounds <code>res.scale</code> to a whole integer (<code>Math.max(1, Math.round(res.scale))</code>) so every art pixel lands cleanly on whole device pixels. Whenever the engine emits <code>"settled"</code>, or whenever a new <code>scene</code> or <code>reducedMotion</code> prop arrives with <code>engine.isAnimating() === false</code>, <code>FloorView</code> calls <code>loop.stop()</code> and renders one crisp frame synchronously. Under <code>prefers-reduced-motion</code>, glides are disabled, bin flames render static, and <code>requestAnimationFrame</code> never runs at all.</p>

<h2>6. Automated test contracts</h2>
<p>Procedural canvas caches break silently if a refactor forgets to invalidate on resize or crashes when a headless test lacks <code>document</code>. Two Vitest suites on <code>main</code> lock these contracts down directly:</p>
<ul>
  <li><code>__tests__/retro-labyrinth-fx-and-cache.test.tsx</code> verifies that repeated <code>paintMaze</code> calls reuse both the offscreen static tile canvas and memoized <code>routeDots</code>, that changing <code>currentTheme</code> or resizing canvas dimensions invalidates the tile cache without recomputing <code>routeDots</code>, that changing <code>tspTour</code> recomputes <code>routeDots</code> without redrawing tiles, and that missing <code>document</code> or a partial 2D context omitting <code>ctx.clip</code> falls back cleanly to direct drawing without throwing.</li>
  <li><code>__tests__/study-director-world-art.test.ts</code> verifies that <code>FloorRenderer.layerPaints</code> stays at <code>1</code> across five consecutive frames, increments only when scale, room conditions, or the active map changes (ignoring player movement and time-of-day clock ticks), settles after a one-tile glide, skips glides completely when <code>setReducedMotion(true)</code> is active, and falls back to direct drawing in headless or partial-mock environments.</li>
</ul>

<h2>7. Honest trade-offs</h2>
<p>None of these choices are free, and three limits are worth knowing before you copy this architecture into another 2D renderer:</p>
<ul>
  <li>4-bit cardinal autotiling (16 wall tiles) cannot distinguish inner concave corners from solid wall caps because it ignores diagonal neighbors. If your art style relies on rounded stone islands or beveled diagonal joins, you will outgrow 4-bit masks and need a 47-tile 8-bit blob tileset (plus a lookup table mapping the 256 raw masks to 47 slots).</li>
  <li><code>2 x 2</code> texels-per-tile bilinear fog gives fast, flat-interior soft edges on a grid, yet the blur footprint is still quantized to half-tile steps and stays axis-aligned. If a game needs smooth circular torchlight falloff or sub-tile shadow casting around pillars, a radial gradient pass or WebGL shadow map is a better fit than stretching a <code>30 x 18</code> 2D texture.</li>
  <li><code>WeakMap</code> identity keys (<code>objectId</code> in Retro Labyrinth and <code>signatureOf</code> in Study Director World) assume callers replace references when state changes. If any code mutates a maze array or room-condition object in place instead of creating a new object reference, the cache will serve stale pixels until another key component changes. Treating map and condition structures as immutable is a hard prerequisite for reference-keyed caching.</li>
</ul>
<p>When your scene fits those boundaries, the whole pipeline stays compact: 24 procedural <code>fillRect</code> tiles, 16-mask wall edges, deterministic <code>Math.imul</code> floors, computed 1-bit outlines, a 30x18 smoothed fog pass, and an offscreen cache that stops the animation loop whenever the screen goes still.</p>

<h2>References</h2>
<ul>
  <li><a href="https://html.spec.whatwg.org/multipage/canvas.html#image-smoothing">WHATWG HTML Living Standard: Image smoothing (<code>#image-smoothing</code>)</a>: Normative specification for nearest-neighbor interpolation when <code>imageSmoothingEnabled</code> is false versus smoothed scaling when enabled.</li>
  <li><a href="https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-drawimage">WHATWG HTML Living Standard: <code>drawImage()</code> (<code>#dom-context-2d-drawimage</code>)</a>: Sampling, clamp-to-edge border behavior, and adjacent-pixel bleed guidance for packed sprite sheets.</li>
  <li><a href="https://www.boristhebrave.com/2013/07/14/tileset-roundup/">Boris the Brave: Tileset Roundup</a>: Comparison of 16-tile 4-bit cardinal bitmask indexing and 47-tile 8-bit blob tilesets.</li>
  <li><a href="https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/WeakMap">MDN Web Docs: <code>WeakMap</code></a>: Garbage-collection-safe object-identity maps for transient scene structures.</li>
  <li><a href="https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Math/imul">MDN Web Docs: <code>Math.imul()</code></a>: 32-bit C-like integer multiplication for deterministic spatial hashing in JavaScript.</li>
  <li><a href="https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas">MDN Web Docs: <code>OffscreenCanvas</code></a>: DOM-decoupled 2D rendering surfaces for offscreen layer and atlas caching.</li>
</ul>
`,
};
