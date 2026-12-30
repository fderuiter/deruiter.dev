import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-3",
  slug: "sub-pixel-canvas-deterministic-browser-physics",
  title:
    "Deterministic 60 Hz Browser Physics, Zero-Allocation Loops, and High-DPI Canvas Rendering",
  dek: "How fixed-timestep accumulators, visual interpolation, pre-allocated typed memory pools, and device-pixel scaling keep browser simulations smooth and reproducible across every display.",
  pillar: "browser-graphics-engineering",
  tags: "browser-physics, canvas-2d, fixed-timestep, game-loop, high-dpi, garbage-collection, determinism",
  published: true,
  reading_time_minutes: 6,
  hero_image_url: null,
  created_at: new Date("2026-03-10T00:00:00.000Z"),
  updated_at: new Date("2026-12-29T21:30:00.000Z"),
  body: `
<p>Browser screens refresh at 60 Hz on standard phones, 120 Hz on modern laptops, and 144 Hz or 240 Hz on desktop monitors. To keep a browser physics simulation identical across every device while still looking fluid on high-refresh panels, decouple simulation time from render time with a fixed-timestep accumulator, eliminate per-frame heap allocations with pre-allocated typed pools, and scale the canvas backing store to the display's physical pixel ratio.</p>

<p>Most browser games and interactive simulations stumble on the same three issues: physics that behaves differently on a 120 Hz laptop than on a 60 Hz phone, micro-stutters caused by garbage collection pauses, and soft, blurry vector edges on high-DPI screens. Each problem has a clean architectural boundary that stays manageable even in plain 2D canvas engines.</p>

<h2>Why variable timesteps cause physics drift</h2>

<p>The natural starting point for a browser loop is to take the elapsed time since the previous animation frame and multiply velocities and accelerations by that delta. On paper, multiplying by elapsed time should make motion frame-rate independent. In practice, numerical integration does not work that way.</p>

<p>With Euler or semi-implicit Euler integration, changing the step size changes the trajectory of curved motion, the stiffness of springs, and the exact moment a fast object intersects a thin wall. At 60 Hz, a moving body might step cleanly into a barrier and bounce. At 30 Hz during a brief frame drop, the larger step size lets the exact same body tunnel straight through the wall. Even between 60 Hz and 144 Hz, identical player inputs diverge within seconds, breaking reproducible replays, automated regression tests, and score verification.</p>

<h2>Decoupling simulation from rendering with a fixed-timestep accumulator</h2>

<p>The standard solution, popularized in real-time game architecture, is to advance physics in fixed slices while letting the display render as often as the monitor refreshes. Every animation frame measures how much wall-clock time passed since the previous frame and adds that elapsed time to an accumulator.</p>

<p>While the accumulator holds at least one fixed physics step, such as one sixtieth of a second, the engine runs one deterministic physics tick and subtracts that slice from the accumulator. Whether the monitor refreshes at 60 Hz, 120 Hz, or 240 Hz, the physics integrator always advances with the exact same constant time slice.</p>

<h3>Clamping frame deltas to prevent the spiral of death</h3>

<p>A naive accumulator has one notorious failure mode. If the user switches browser tabs for ten seconds or hits a slow background pause, the next animation frame arrives with a massive elapsed delta. Trying to run six hundred physics ticks in one frame freezes the main thread, which makes the next frame even slower, locking the tab in a spiral of death. Capping the maximum accepted frame delta (for example, to a quarter of a second) bounds catch-up work and lets the simulation recover cleanly after tab switches or debugger pauses.</p>

<h3>Visual interpolation between physics ticks</h3>

<p>Running physics at 60 Hz on a 144 Hz monitor without interpolation introduces visible temporal aliasing: some display frames run one physics step, others run zero, and moving sprites appear to judder. The leftover remainder in the accumulator solves this directly. Dividing the remaining accumulated time by the fixed step size yields a blending fraction between zero and one.</p>

<p>During the draw pass, the renderer blends each body's previous physics position and current physics position using that fraction. The underlying physics stays locked to deterministic 60 Hz steps, while the pixels on screen glide smoothly at the native refresh rate of the monitor.</p>

<h2>Zero-allocation loops and pre-allocated typed pools</h2>

<p>Even with a fixed timestep, busy 2D canvas scenes frequently stutter for five to twenty milliseconds at random intervals. In browser runtimes, the most common culprit is garbage collection triggered by short-lived objects allocated inside the hot loop. Creating a temporary vector object for every collision pair or spawning a fresh particle record every frame churns through young-generation heap memory rapidly.</p>

<h3>Contiguous numeric buffers and ring buffers</h3>

<p>The practical cure is to allocate memory once when the level or engine initializes and reuse it for the entire session. Storing particle coordinates, velocities, and lifetimes inside contiguous numeric typed arrays turns thousands of scattered heap objects into flat blocks of numbers that sit warmly in CPU cache.</p>

<p>For transient visual effects such as sparks, trails, or impact rings, a fixed-capacity circular ring buffer works cleanly. Spawning a new particle writes its fields into the current write index and advances the pointer modulo capacity. When the buffer fills, the oldest particle is overwritten automatically with zero heap allocation, zero array shifting, and zero garbage collector pressure.</p>

<h2>Crisp sub-pixel rasterization on high-DPI displays</h2>

<p>Modern laptops, tablets, and phones pack two or three physical device pixels into every logical CSS pixel. If a canvas sets its internal drawing buffer to match its logical CSS width and height, the browser stretches that lower-resolution bitmap across the physical panel, turning sharp lines, grids, and small HUD labels blurry.</p>

<p>To keep geometry crisp, hold the canvas CSS layout dimensions steady while multiplying the internal backing-store width and height by the display's device pixel ratio, then scale the drawing transform by that same ratio. Game logic continues operating in logical world coordinates, while the browser rasterizes curves, anti-aliased edges, and thin strokes at full native panel resolution. Re-running that sizing step on resize and display-ratio changes also keeps the canvas sharp when a user drags a browser window from a laptop screen onto an external monitor.</p>

<h2>Honest trade-offs to weigh before adopting every piece</h2>

<p>Every optimization in a browser simulation carries a cost worth stating plainly:</p>

<ul>
  <li>Visual interpolation adds up to one physics tick of display latency, because the renderer blends from the previous confirmed state toward the current state rather than extrapolating into the future. For most arcade games and interactive simulations, one sixtieth of a second is imperceptible, though ultra-twitch cursor tools often render the pointer directly without interpolation.</li>
  <li>Fixed-capacity ring buffers require choosing sensible upper bounds up front. Set the pool too small and busy explosions recycle early. Set it huge and you reserve memory you rarely touch.</li>
  <li>Strict bit-for-bit determinism across different browsers and CPU architectures is subtle in JavaScript because transcendental math functions can differ in the last bit across engines. Fixed timesteps and seeded random generators give you reproducible local replays and stable tests, while cross-machine lockstep multiplayer requires fixed-point math or deterministic math libraries.</li>
</ul>

<p>You can see fixed-timestep loops and memory pools running live in <a href="/arcade/quasi-puzzler">Quasi-Perfect Puzzler</a> and <a href="/arcade/retro-labyrinth">Retro Labyrinth</a>, read about multi-screen responsive architecture in <a href="/blog/one-game-three-screens">One Game, Three Screens</a>, or explore the simulation geometry behind <a href="/work/laser-loon">Laser Loon</a>.</p>
`.trim(),
};
