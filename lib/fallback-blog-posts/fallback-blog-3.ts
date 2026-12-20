import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-3",
  slug: "sub-pixel-canvas-deterministic-browser-physics",
  title:
    "Sub-Pixel Canvas Rasterization and Deterministic 60 FPS Browser Physics",
  dek: "Fixed-timestep physics that runs the same on every screen, sub-pixel rasterization, and a browser game loop that allocates nothing.",
  pillar: "browser-graphics-engineering",
  tags: "browser-physics, canvas, game-loop, webgl, performance, 60fps",
  published: true,
  reading_time_minutes: 8,
  hero_image_url: null,
  created_at: new Date("2026-03-10T00:00:00.000Z"),
  updated_at: new Date("2026-03-10T00:00:00.000Z"),
  body: `
<h2>Variable timesteps cause drift</h2>
<p>Browser displays refresh at very different rates: 60 Hz on phones, 120 Hz on ProMotion laptops, 144 Hz or 240 Hz on gaming monitors. Tie a physics simulation directly to the <code>requestAnimationFrame</code> timestamp deltas and you get integration drift, unpredictable collision tunnelling, and gameplay that differs from one machine to the next.</p>

<p>With Euler integration and a variable <code>dt</code>, two players who enter identical inputs on different machines see their rigid bodies diverge within seconds. In a competitive arcade engine or a physics model that has to be checked, replays stop being reproducible and anti-cheat validation becomes impossible.</p>

<h2>A fixed-timestep accumulator</h2>
<p>To get bit-identical physics at any refresh rate, separate the physics step from the drawing. The simulation advances in fixed slices (here exactly 16.666ms per step), and the renderer interpolates between the previous and current positions:</p>

<pre><code class="language-typescript">
const FIXED_TIMESTEP_MS = 1000 / 60; // Exactly 16.666ms
let accumulator = 0;
let lastTimestamp = performance.now();

function gameLoop(now: number) {
  const frameDelta = Math.min(now - lastTimestamp, 250); // Bound spiral of death
  lastTimestamp = now;
  accumulator += frameDelta;

  while (accumulator &gt;= FIXED_TIMESTEP_MS) {
    integrateRigidBodies(physicsState, FIXED_TIMESTEP_MS);
    resolveCollisions(physicsState);
    accumulator -= FIXED_TIMESTEP_MS;
  }

  // Fractional alpha for butter-smooth visual interpolation
  const alpha = accumulator / FIXED_TIMESTEP_MS;
  renderInterpolated(renderContext, physicsState, alpha);

  requestAnimationFrame(gameLoop);
}
</code></pre>

<h3>Interpolating between ticks</h3>
<p>The fraction <code>alpha</code> says how far the renderer is between the previous physics tick and the current one. Interpolate position and rotation with <code>lerp(prevPos, currPos, alpha)</code> and a 144 Hz monitor draws smooth frames with no jitter, while the physics underneath runs at a locked 60 Hz.</p>

<h2>Allocating nothing in the loop</h2>
<p>Garbage collection spikes cause most of the micro-stutters and dropped frames in busy 2D canvas scenes. Creating temporary objects, such as coordinate vectors, inside the inner simulation loop makes the runtime collect garbage often.</p>

<h3>TypedArray pools and ring buffers</h3>
<p>Allocate contiguous <code>Float64Array</code> pools and circular ring buffers once, when the engine starts, and gameplay allocates no memory at all:</p>

<pre><code class="language-typescript">
class ParticleRingBuffer {
  private readonly positions: Float64Array; // [x0, y0, vx0, vy0, ...]
  private head = 0;

  constructor(public readonly capacity: number) {
    this.positions = new Float64Array(capacity * 4);
  }

  spawn(x: number, y: number, vx: number, vy: number): void {
    const idx = (this.head % this.capacity) * 4;
    this.positions[idx] = x;
    this.positions[idx + 1] = y;
    this.positions[idx + 2] = vx;
    this.positions[idx + 3] = vy;
    this.head++;
  }
}
</code></pre>

<h2>Sharp canvases on high-DPI screens</h2>
<p>On high-DPI displays (such as Apple Retina panels with <code>devicePixelRatio = 2</code> or <code>3</code>), a canvas sized the naive way comes out blurry. Scale the backing buffer by the device pixel ratio and hold the CSS size fixed, and the canvas rasterizes crisply at the sub-pixel level, with proper anti-aliasing.</p>

<p>To see these physics loops and memory pools running, play the <a href="/arcade/quasi-puzzler">Quasi-Perfect Puzzler</a> or work through the physics obstacles in <a href="/arcade/retro-labyrinth">Retro Labyrinth</a>. The maths behind them is in the <a href="/work/laser-loon">Laser Loon Architecture</a>.</p>
`.trim(),
};
