import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-85",
  slug: "demand-rendered-r3f-9-diegetic-canvas-textures-and-webgl-fallback",
  title:
    "Demand-Rendered React Three Fiber, Diegetic Canvas Displays, and Unmount-Safe WebGL Fallback",
  dek: "How a first-person 3D drive-thru booth avoids idle GPU burn with on-demand rendering and adaptive pixel-ratio caps, drives camera animation outside React state, renders live 2D canvas textures without CSS3D portals, and falls back safely on WebGL context loss.",
  pillar: "browser-graphics-engineering",
  tags: "browser-graphics, react-three-fiber, threejs, webgl, canvas-texture, zustand, react-19, performance, accessibility",
  published: true,
  reading_time_minutes: 11,
  hero_image_url: null,
  created_at: new Date("2026-12-24T18:00:00.000Z"),
  updated_at: new Date("2026-12-31T13:35:00.000Z"),
  body: `
<p>Interactive 3D interfaces in the browser do not have to burn laptop battery at 60 frames per second or trap visitors inside brittle WebGL-only screens. Pairing on-demand rendering with adaptive pixel-ratio caps, imperative per-frame store reads outside React reconciliation, dirty-checked 2D canvas textures for in-world displays, and an unmount-safe WebGL context-loss fallback lets a first-person React Three Fiber booth stay completely idle between interactions, stay well inside strict bundle budgets, and switch cleanly to an accessible two-pane DOM view whenever WebGL is unavailable or reduced motion is preferred.</p>

<p>Most React Three Fiber tutorials leave the canvas running continuously even when nothing on screen has moved for ten minutes. On a laptop sitting in a quiet browser tab, a continuous render loop spins up the GPU, drains battery, and steals main-thread budget from the rest of the page. When I built the first-person 3D drive-thru booth for Patty's Drive-Thru in <a href="/arcade">the Arcade</a>, I wanted a real fluorescent WebGL room with working kitchen and point-of-sale displays, full keyboard playability, and an instant fallback when WebGL disappears or the visitor prefers calm motion.</p>

<p>In an earlier post, <a href="/blog/worker-marching-cubes-and-webgl-context-loss-recovery">Off-thread Marching Cubes and automated WebGL context loss recovery in the browser</a>, I covered imperative Three.js lifecycle management for the neuroimaging viewer. Patty's Drive-Thru takes a declarative React Three Fiber 9 approach on React 19, Three.js, and vanilla Zustand, with zero external 3D models and zero heavy helper-library runtime weight.</p>

<h2>Demand rendering and adaptive pixel-ratio caps</h2>

<p>The booth is a fixed standing position under two ceiling troffers. Between orders, when the player's head is still and no ticket clock has ticked, the scene is completely static. Running a continuous render loop would redraw the same geometry sixty times a second for zero visual change.</p>

<p>Following the <a href="https://r3f.docs.pmnd.rs/advanced/scaling-performance">React Three Fiber scaling performance guide</a>, the scene canvas runs in on-demand frame mode. React Three Fiber only renders a frame when React updates a scene prop or when an animation controller explicitly requests invalidation. An idle booth costs zero GPU frames. When the player drags to look around, opens the register, triggers a fluorescent light stutter after a manager yell, sweeps the counter rag, or receives a new ticket on a diegetic display, the responsible subsystem invalidates the renderer and draws only the frames required.</p>

<p>Capping device pixel ratio matters just as much on high-density displays. A Retina tablet at 2x pixel density shades four times as many fragments per frame as a 1x display. Because the booth uses flat procedural materials and crisp 2D canvas textures rather than fine photographic detail, clamping desktop canvases to a maximum of 1.75x and touch cabinets to 1.5x trims fragment fill cost noticeably without softening readable screen typography. Leaving the WebGL power preference at default rather than requesting high-performance also avoids forcing dual-GPU laptops onto their discrete graphics card for a low-poly room.</p>

<p>Just as important for accessibility, the WebGL canvas is marked hidden from assistive technology. The 3D surface is purely visual presentation. Every order, caption, dilemma prompt, and register action is exposed through semantic HTML controls and polite live regions outside the canvas, so screen-reader and keyboard users never have to guess what a WebGL surface contains.</p>

<h2>Zero-rerender frame updates from an imperative store</h2>

<p>Even with on-demand rendering enabled, wiring high-frequency values into React component state is the fastest way to stall a 3D interface. Head yaw, head pitch, and the shift clock advance on every active animation frame. Subscribing the 3D scene tree to head-look angles or shift ticks through React hooks would re-reconcile the entire component tree on every mouse drag pixel.</p>

<p>Instead, each cabinet mount creates its own isolated vanilla external store instance, keeping remounts and parallel tests completely independent. Inside the scene, a lightweight camera rig reads that store imperatively during the per-frame callback and bridges narrow store changes back to on-demand rendering through a direct subscription.</p>

<p>Two details prevent subtle demand-mode bugs here. First, field-of-view zoom uses a self-sustaining invalidation tail. Opening the register shifts the target field of view from 70 degrees down to 38 degrees, narrowing the camera onto the terminal so the drive-thru lane drops out of view. Because exponential frame-delta easing needs multiple frames to settle after the register opens or closes, the frame callback keeps invalidating at the end of each frame while the camera remains more than 0.05 degrees from its target. Once it settles within five hundredths of a degree, it stops invalidating and the canvas goes quiet again.</p>

<p>Second, the store subscription checks reference inequality on only three narrow slices: head orientation, register open state, and the order list. Pure clock ticks that do not move the head or alter open orders never wake the 3D camera. The 0.55-second counter-rag wipe animation and the four-step fluorescent light stutter follow the exact same pattern, mutating Three.js refs directly and requesting invalidation only while active.</p>

<h2>Diegetic 2D canvas textures with dirty-check polling</h2>

<p>Three live screens sit inside the booth, each rendered onto a plain offscreen 2D HTML canvas and uploaded to WebGL through Three.js <a href="https://threejs.org/docs/pages/CanvasTexture.html">CanvasTexture</a>:</p>

<table>
  <thead>
    <tr>
      <th>In-booth display</th>
      <th>2D pixel buffer</th>
      <th>Physical 3D plane</th>
      <th>Dirty-check projection strategy</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Overhead kitchen display (KDS)</td>
      <td>1024 by 384 px</td>
      <td>1.1 m wide overhead plane</td>
      <td>Rounds ticket ages up to whole seconds and ignores sub-second coworker timers.</td>
    </tr>
    <tr>
      <td>Counter point-of-sale terminal (POS)</td>
      <td>640 by 480 px (4:3)</td>
      <td>0.42 by 0.315 m tilted plane</td>
      <td>Omits ticking clocks completely, repainting only on new orders, line changes, or menu navigation.</td>
    </tr>
    <tr>
      <td>Drive-thru window wait timer</td>
      <td>256 by 96 px</td>
      <td>0.34 by 0.1275 m plane above window</td>
      <td>Projects only the single whole-second integer age of the oldest active order.</td>
    </tr>
  </tbody>
</table>

<p>Several small graphics choices keep these displays sharp and leak-free. Assigning sRGB color space to each canvas texture and disabling tone mapping on the display material ensures 2D canvas colors match the cabinet's CSS design tokens without getting washed out by scene lighting or filmic tone mapping. Setting 4x anisotropic filtering keeps the angled POS monitor and tilted overhead KDS legible when viewed off-axis instead of blurring into mipmap mush. And when the display unmounts or switches to flat view, effect cleanup clears the refresh timer, detaches the material map, and disposes the GPU texture so video memory is reclaimed immediately.</p>

<p>The dirty check is what keeps texture uploads rare. Every 250 milliseconds, each screen builds its minimal state projection and compares the serialized signature against the last painted state. If nothing visible changed, it returns early without repainting the 2D canvas, without marking the GPU texture dirty, and without waking the demand renderer. Because the POS monitor omits ticking clocks entirely, its 640-by-480 texture never re-uploads on a timer tick. Static room surfaces (quarry floor tiles, speckled wall panels, drop-ceiling grids, and safety signs) paint once into cached textures and dispose cleanly on unmount.</p>

<h2>Dropping CSS3D HTML portals under React 19</h2>

<p>My original design called for projecting interactive HTML buttons directly onto the 3D monitor mesh using a CSS3D HTML helper library. On paper, projected DOM sounded like a clean way to keep real buttons inside the 3D scene.</p>

<p>In practice, CSS3D HTML helpers mount their DOM subtree inside a secondary React root. Under React 19, that secondary root attempted to unmount synchronously during the scene's own render lifecycle, throwing unmount and node-removal errors and leaving the POS screen blank. Because no other helper from that package was in use, removing the dependency completely eliminated the crash and reduced the 3D stack to React Three Fiber and Three.js alone.</p>

<p>Splitting visual display from DOM interaction turned out to be cleaner than CSS3D projection anyway. The in-booth monitor shows the live canvas texture of the register. Clicking either the monitor bezel or the screen plane opens a real bottom-docked DOM register overlay, guarded by a 6-pixel pointer-travel threshold so a look-around drag never accidentally opens the register. Players can also open the register at any time with Enter or Tab and close it with Escape. When it opens, keyboard focus moves straight to the first enabled button inside the register while the 3D camera smoothly narrows to 38 degrees behind the overlay.</p>

<p>Removing that extra 3D helper package also kept lazy-loaded code well inside our 350 kB gzip single-chunk ceiling. Launching the cabinet loads 47 kB gzip of game code. Clocking in to the 3D booth dynamically loads five lazy chunks totaling 245 kB gzip, with the core Three.js chunk as the largest at 98 kB gzip. Because the 3D booth scene is dynamically imported with server-side rendering disabled, visitors who stay in the flat view download zero 3D chunks.</p>

<h2>Unmount-safe WebGL context loss and flat DOM fallback</h2>

<p>WebGL contexts are revocable resources. Background tabs, GPU driver resets, or browser context limits can fire a context-lost event in the middle of a shift. As documented in the <a href="https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/webglcontextlost_event">MDN webglcontextlost event reference</a>, calling prevent-default signals that the application is handling the loss, and capability probes should proactively release their temporary context through the lose-context extension so they never consume one of the browser's active WebGL slots.</p>

<p>When wiring a context-loss listener in React Three Fiber, there is a lifecycle trap that caught me during view switching. When the 3D scene unmounts (because the player clicked the flat-view toggle or finished a shift), React Three Fiber tears down its renderer and releases its WebGL context a moment after unmount. That intentional teardown fires the exact same context-lost event on the canvas element. If the listener unconditionally flips a context-lost error state, switching from 3D to flat and back to 3D triggers a false "3D booth stopped responding" failure.</p>

<p>Guarding the listener with a mounted ref closes that race completely. Only a context-loss event that arrives while the scene component is still mounted is forwarded to the cabinet's recovery handler, which closes the 3D register overlay and switches smoothly to the flat view.</p>

<p>Before mounting the 3D scene at all, the cabinet probes WebGL capability once, releases the temporary probe context immediately, and combines WebGL availability with the visitor's reduced-motion preference (following the hydration-safe pattern covered in <a href="/blog/reduced-motion-hydration-parity-and-css-contracts-in-react">reduced motion hydration parity and CSS contracts in React</a>). Reading the capability probe through an external-store subscription with a false server snapshot keeps server rendering and hydration deterministic without post-mount flicker. Whenever WebGL is missing, reduced motion is active, or a mid-shift context loss occurs, the cabinet renders the flat two-pane layout (kitchen display and register side by side) over the exact same headless shift engine and external store, accompanied by a plain-text spatial description of the booth.</p>

<p>Even the head-movement physics lives in pure TypeScript outside Three.js, clamping yaw and pitch, applying exponential easing, and snapping to the target once within 0.0005 radians so the head settles cleanly and stops waking the demand-rendered canvas. Because all game rules, timers, order state, and look math live outside Three.js, switching between 3D and flat mid-shift never drops an order or resets the clock.</p>

<h2>Headless scene-graph testing without a GPU</h2>

<p>Testing a 3D React component usually tempts teams into either mocking away the whole scene or paying for slow WebGL browser tests on every unit change. Instead, our unit suite mounts the 3D booth scene headlessly through the <a href="https://r3f.docs.pmnd.rs/api/testing">React Three Fiber test renderer</a> without creating a WebGL context at all.</p>

<p>A tiny probe component mounted alongside the scene advances the shift clock, asserts that extruded car meshes appear at the window when an order arrives, and steps 30 animation frames forward to verify that opening the register rotates the camera toward the register preset and narrows the field of view. One practical bundler quirk is worth remembering if you adopt this approach: when the test renderer resolves Three.js through CommonJS while your test runner imports the ES module build, JavaScript instanceof checks on Three.js material classes return false across module realms. Checking Three.js's built-in boolean material type flags avoids that false negative cleanly.</p>

<h2>Honest trade-offs</h2>

<p>Every shortcut in this architecture has a real cost, and it is worth naming them plainly:</p>

<ul>
  <li>Dirty-checking live screens by serializing their projected state every 250 milliseconds is easy to reason about and prevents missed updates when nested ticket lines change, because any field change alters the serialized signature. The downside is small heap allocation four times a second per active screen. With three compact payloads (at most six open tickets, a short breadcrumb, and one integer age), garbage-collection pressure is negligible here. In a scene with twenty live displays or large tabular payloads, I would replace serialization with a monotonic revision counter or shallow slice comparison.</li>
  <li>The fixed 250-millisecond refresh cadence decouples screen repaints from the 60 Hz frame clock and guarantees a worst-case quarter-second lag between a key press and the 3D POS texture catching up. On the overhead KDS and window timer, a quarter-second latency on a whole-second clock is invisible. On the 3D POS monitor, you only notice it if you keep the register overlay closed while triggering keyboard shortcuts, because once the DOM register overlay is open it renders directly from the store with zero polling delay.</li>
  <li>Replacing CSS3D projected HTML with a flat bottom-docked DOM register overlay trades away in-perspective spatial immersion when typing into the register. The flat overlay does not tilt with the monitor bezel or pick up booth lighting. In exchange, we got zero React 19 portal crashes, zero CSS3D subpixel text blur, predictable focus management, reliable keyboard and screen-reader operation, and one shared register component across both 3D and flat views.</li>
</ul>

<p>For an interactive browser interface that has to run quietly on battery, stay under a strict chunk budget, and remain playable when WebGL or motion is unavailable, those trade-offs have paid off every time we touched the cabinet. On-demand rendering keeps the GPU idle by default, imperative store reads keep React out of the render loop, offscreen canvas textures keep diegetic UI crisp without extra dependencies, and a guarded context-loss boundary turns a GPU reset into a quiet switch to the flat view instead of a broken session.</p>

<h2>References</h2>

<ul>
  <li><a href="https://r3f.docs.pmnd.rs/advanced/scaling-performance">React Three Fiber: Scaling Performance</a>: Official guidance on on-demand rendering, explicit invalidation, and frame-loop budgeting.</li>
  <li><a href="https://threejs.org/docs/pages/CanvasTexture.html">Three.js CanvasTexture Reference</a>: Official API documentation for uploading 2D HTML canvas elements as WebGL textures with color space, anisotropy, and disposal controls.</li>
  <li><a href="https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/webglcontextlost_event">MDN: HTMLCanvasElement webglcontextlost event</a>: Browser specification reference for intercepting WebGL context loss and managing context recovery.</li>
  <li><a href="https://r3f.docs.pmnd.rs/api/testing">React Three Fiber: Testing Guide</a>: Official documentation for headless scene-graph mounting and frame stepping without a live WebGL context.</li>
</ul>
`,
};
