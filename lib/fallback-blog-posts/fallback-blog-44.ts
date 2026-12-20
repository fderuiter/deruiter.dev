import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-44",
  slug: "worker-marching-cubes-and-webgl-context-loss-recovery",
  title:
    "Off-thread Marching Cubes and automated WebGL context loss recovery in the browser",
  dek: "How I move volumetric isosurface extraction into a zero-dependency TypeScript Web Worker with transferable ArrayBuffers, retire hung workers cleanly onto synchronous fallbacks, and rebuild Three.js renderers after GPU context loss without resetting camera state.",
  pillar: "browser-graphics-engineering",
  tags: "browser-graphics, webgl, marching-cubes, web-workers, transferable-objects, threejs, context-loss, resilience",
  published: true,
  reading_time_minutes: 10,
  hero_image_url: null,
  created_at: new Date("2026-12-19T18:00:00.000Z"),
  updated_at: new Date("2026-12-19T18:00:00.000Z"),
  body: `
<p>Interactive 3D viewers in the browser fail in two mundane, irritating ways. First, the moment you reconstruct a surface from a dense 3D scalar volume on the main thread, pointer drags stall and threshold sliders turn sticky. Second, after a laptop switches between integrated and discrete graphics, wakes from sleep, or suspends a background mobile tab, the browser reclaims the GPU context and leaves the user staring at a blank canvas. Reloading the page fixes the canvas at the cost of wiping the camera angle, active surface settings, and any edits in memory.</p>
<p>I hit both problems back to back while building a browser-based 3D neuroimaging viewer that extracts cortical isosurfaces from volumetric MRI scans and renders them with Three.js. Mesh generation and GPU recovery meet at the exact same boundary: the raw binary geometry buffers sitting between volumetric math and WebGL draw calls. When those buffers are produced in plain TypeScript inside a Web Worker and cached in memory as typed arrays, heavy extraction stays off the UI thread, and a GPU context reset only needs to re-upload existing buffers to a fresh <code>THREE.WebGLRenderer</code> instead of recomputing the volume from scratch.</p>
<p>What follows is a standalone walkthrough of the pipeline: pure TypeScript Marching Cubes with two-slab edge caching, Web Worker isolation with zero-copy <code>Transferable</code> buffers and crash retirement, four-state WebGL context loss recovery, and deterministic testing with <code>WEBGL_lose_context</code>.</p>

<h2>Keeping Marching Cubes pure and framework-free</h2>
<p>The first choice that pays off downstream is refusing to import Three.js, DOM APIs, or canvas globals anywhere near the surface extractor. In <code>lib/neuro/internal/marching-cubes.ts</code>, the entire module depends only on plain TypeScript types and a numeric <code>clamp</code> helper. Because it emits raw <code>Float32Array</code> and <code>Uint32Array</code> arrays inside a <code>RawGeometryBuffer</code> record, the exact same code runs in a dedicated Web Worker, in a synchronous main-thread fallback, and in Node-based Vitest suites without WebGL mocks.</p>

<h3>Adaptive preview stride for live threshold scrubbing</h3>
<p>A 256 by 256 by 256 scalar volume contains 16,777,216 voxels. Running full-resolution Marching Cubes on every pointer move while a user drags an isovalue slider queues work faster than the CPU can finish it. Instead of throttling the slider into something sluggish, <code>computePreviewMarchingCubesStride</code> derives a coarse downsampling stride from the largest volume axis:</p>

<pre><code class="language-ts">export function computePreviewMarchingCubesStride(
  dimensions: VolumeDimensions
): number {
  const maxDim = Math.max(
    dimensions.width,
    dimensions.height,
    dimensions.depth
  );
  return Math.max(2, Math.ceil(maxDim / 48));
}</code></pre>

<p>On a 256-voxel cube, that returns a stride of 6 during active scrubbing, cutting total visited cells by more than two orders of magnitude. When the user releases the slider, the viewer dispatches a full-resolution pass with <code>downsampleStride = 1</code>.</p>

<h3>Anisotropic coordinates and handedness</h3>
<p>Scientific volumes rarely have cubic 1 mm voxels, and their axes rarely match Three.js's Y-up world space. In <code>lib/neuro/internal/marching-cubes.ts</code>, <code>voxelToWorld3D</code> and its inverse <code>world3DToVoxel</code> normalize any rectangular anisotropic volume into a consistent bounding diameter (<code>VOLUME_WORLD_EXTENT = 2.6</code>) while preserving physical spacing ratios. Volume X maps to world X, volume Z maps to world Y, and volume Y maps to world Z:</p>

<pre><code class="language-ts">export function voxelToWorld3D(
  voxel: VoxelCoord,
  dimensions: VolumeDimensions,
  spacing: VoxelSpacing = DEFAULT_SPACING
): { x: number; y: number; z: number } {
  const sx = spacing.x &gt; 0 ? spacing.x : 1;
  const sy = spacing.y &gt; 0 ? spacing.y : 1;
  const sz = spacing.z &gt; 0 ? spacing.z : 1;

  const physW = Math.max(1e-3, dimensions.width * sx);
  const physH = Math.max(1e-3, dimensions.height * sy);
  const physD = Math.max(1e-3, dimensions.depth * sz);
  const scale = VOLUME_WORLD_EXTENT / Math.max(physW, physH, physD);

  return {
    x: (voxel.x - dimensions.width / 2) * sx * scale,
    y: (voxel.z - dimensions.depth / 2) * sz * scale,
    z: (voxel.y - dimensions.height / 2) * sy * scale,
  };
}</code></pre>

<p>Swapping Y and Z flips coordinate handedness. Emitting triangles straight from the canonical Paul Bourke lookup tables (<code>MC_EDGE_TABLE</code> as a 256-entry <code>Uint16Array</code> and <code>MC_TRI_TABLE</code> as a flattened 256 by 16 <code>Int8Array</code> terminated by <code>-1</code>) in <code>(a, b, c)</code> order causes back-face culling to render the surface inside out. Reversing the winding to <code>(a, c, b)</code> in <code>extractMarchingCubesBuffers</code> restores outward counter-clockwise triangles without modifying the tables. Meanwhile, <code>world3DToVoxel</code> inverts the same scale and axis swap (rounding and clamping into <code>0</code> through <code>dimensions - 1</code>) so clicking the 3D surface snaps 2D orthogonal slice crosshairs to the exact voxel.</p>

<h3>Two-slab edge caching, smooth gradient normals, and typed-array growth</h3>
<p>Emitting three unshared vertices per triangle triples vertex memory, breaks smooth shading across shared edges, and forces the vertex shader to transform the same intersection repeatedly. Caching edges across the full 3D grid solves sharing, yet allocating a <code>width * height * depth * 3</code> table wastes megabytes of RAM when the loop marches one Z slice at a time.</p>
<p>Because each cube only touches edges on its current Z slab (<code>cz</code>) and the next Z slab (<code>cz + 1</code>), <code>extractMarchingCubesBuffers</code> keeps just two flat <code>Int32Array</code> slabs: <code>currSlabEdges</code> and <code>nextSlabEdges</code>, each sized to <code>(cellsX + 1) * (cellsY + 1) * 3</code> and filled with <code>-1</code>. Every cube edge ID from 0 to 11 maps to a canonical owner tuple of slab, node X, node Y, and axis (0 for X, 1 for Y, 2 for Z). Edges 0 through 3 live on <code>currSlabEdges</code>, edges 4 through 7 live on <code>nextSlabEdges</code>, and vertical edges 8 through 11 live on <code>currSlabEdges</code> along axis 2. After each Z slice finishes, the loop swaps the two slab references and calls <code>nextSlabEdges.fill(-1)</code> with zero per-slice heap allocation:</p>

<pre><code class="language-ts">const slab = useNextSlab ? nextSlabEdges : currSlabEdges;
const cacheIdx = (ny * gridNodesX + nx) * 3 + axis;
const cached = slab[cacheIdx];
if (cached !== -1) {
  return cached;
}</code></pre>

<p>Each new edge vertex linearly interpolates its position using <code>(isovalue - vA) / (vB - vA)</code> (falling back to <code>0.5</code> when the denominator is below <code>1e-5</code>) and computes a smooth outward normal by interpolating central-difference gradients at the two corner voxels. Since intensity drops outside the tissue boundary, the outward normal points along <code>-grad(S)</code>, scaled by physical spacing <code>(2 * stride * sx)</code> so anisotropic slices do not skew lighting; flat plateaus below <code>1e-6</code> fall back to a radial outward vector. Optional <code>maskData</code> zeroes erased voxels inside <code>sampleScalar</code> so 2D brush edits appear immediately in 3D, and hemisphere filtering (<code>lh</code> or <code>rh</code>) tightens <code>startCellX</code> and <code>endCellX</code> around <code>Math.floor(cellsX / 2)</code> to skip half the volume.</p>
<p>To avoid boxing floats in plain arrays, vertices and indices accumulate inside a local <code>MeshBufferBuilder</code> pre-allocated for 8,192 vertices and 24,576 indices. Capacity doubles via <code>.set()</code> when needed, and <code>build()</code> slices tight <code>Float32Array</code> and <code>Uint32Array</code> outputs so no trailing padding crosses the worker boundary.</p>

<h2>Isolating meshing in a Web Worker without chunk cycles or hung promises</h2>
<p>Moving Marching Cubes off the main thread looks straightforward until bundler graphs and worker crashes appear. I split the worker layer across two files with a strict one-way import rule: <code>lib/neuro/mesh-generator.ts</code> owns the main-thread async API and worker lifecycle, while <code>lib/neuro/mesh-worker.ts</code> owns the worker message handler.</p>

<h3>Avoiding webpack worker chunk cycles</h3>
<p>When a main-thread module spawns a worker with <code>new Worker(new URL("./mesh-worker.ts", import.meta.url))</code>, importing helpers back from that same file creates a webpack runtime chunk cycle where the worker chunk tries to start itself (tracked as <code>#853</code>). The structural fix is importing directly from <code>./internal/mesh-geometry</code> and <code>./internal/marching-cubes</code> inside <code>mesh-worker.ts</code> and never touching <code>./mesh-generator</code>. A custom build check (<code>ChunkCycleGuardPlugin</code>) fails CI if anyone reintroduces that cycle. Self-registration at the bottom of <code>mesh-worker.ts</code> runs only when <code>typeof self !== "undefined"</code> and <code>typeof self.importScripts === "function"</code>, keeping Node imports side-effect free.</p>

<h3>Zero-copy Transferable ArrayBuffer handoffs</h3>
<p>Structured cloning megabytes of vertex attributes on every mesh update burns CPU time and memory bandwidth. Per the <a href="https://html.spec.whatwg.org/multipage/structured-data.html#transferable-objects">WHATWG HTML Living Standard (Section 2.7.2, Transferable objects)</a>, passing an <code>ArrayBuffer</code> in the transfer list of <code>postMessage</code> transfers ownership to the receiving thread and detaches the sender's copy without deep byte duplication.</p>
<p>In <code>lib/neuro/mesh-worker.ts</code>, three exported functions keep this testable: <code>processMeshWorkerRequest</code> computes the buffers and collects every <code>ArrayBuffer</code> into <code>transferables</code>; <code>handleMeshWorkerMessage</code> calls <code>target.postMessage(response, transferables)</code>; and <code>registerMeshWorker</code> attaches and returns a cleanup callback for any <code>EventTarget</code>-compatible scope:</p>

<pre><code class="language-ts">export function handleMeshWorkerMessage(
  event: MessageEvent&lt;MeshWorkerRequest&gt;,
  target: MeshWorkerTarget = getDefaultMeshWorkerTarget()
): void {
  if (!event.data || typeof event.data !== "object") return;
  const { response, transferables } = processMeshWorkerRequest(event.data);
  target.postMessage(response, transferables);
}</code></pre>

<p>Watch out for one trap on the request side: transferring the caller's original <code>volumeData.buffer</code> detaches the main thread's array and breaks 2D slice canvases and subsequent scrubs. In <code>extractVolumeIsosurfaceBuffersAsync</code>, calling <code>options.volumeData.slice().buffer</code> (and <code>options.maskData.slice().buffer</code> when present) makes one deliberate copy for the transfer list so the main thread keeps its live volume while the worker returns <code>positions</code>, <code>normals</code>, <code>colors</code>, and <code>indices</code> with zero copy.</p>

<h3>Retiring crashed or hung workers onto synchronous fallbacks</h3>
<p>Web Workers fail in the wild due to blocked scripts, memory spikes, or uncaught errors. Leaving in-flight promises inside a request <code>Map</code> hangs the UI on a permanent spinner.</p>
<p>In <code>lib/neuro/mesh-generator.ts</code> (hardened in <code>#3796</code>), every in-flight request stores a single-use <code>settle(response | null)</code> callback that clears its timeout timer and resolves either with the worker's buffers or with a synchronous main-thread fallback on <code>null</code>. Inside <code>getMeshWorker</code>, the <code>onmessage</code> handler guards against stale replies with <code>if (workerInstance !== worker) return;</code>. When <code>worker.onerror</code> fires or <code>worker.postMessage</code> throws, <code>retireMeshWorker</code> drains all waiting requests, terminates the broken worker, clears the singleton so the next call spawns a fresh worker, and settles every waiter via the fallback:</p>

<pre><code class="language-ts">function retireMeshWorker(failed: Worker): void {
  const waiting = [...pendingRequests.values()];
  pendingRequests.clear();
  if (workerInstance === failed) {
    workerInstance = null;
    failed.terminate();
  }
  for (const request of waiting) request.settle(null);
}</code></pre>

<p>Both async entry points also enforce bounded timeouts in case a worker stalls silently: 1,000 ms in <code>createCorticalSurfaceMeshBuffersAsync</code> for cortical meshes and 4,000 ms in <code>extractVolumeIsosurfaceBuffersAsync</code> for volume isosurfaces. A synchronous fallback causes a brief frame hitch when a worker dies, which is a deliberate trade-off: a short stutter that still renders the mesh beats an infinite loader.</p>

<h2>Automating WebGL context loss recovery</h2>
<p>Once Three.js uploads geometry buffers into GPU vertex buffer objects and compiles shaders, everything depends on a browser-managed WebGL context that can vanish without warning. The <a href="https://github.com/KhronosGroup/WebGL/blob/main/specs/latest/1.0/index.html">Khronos WebGL 1.0 Specification</a> defines the exact rules in its Context Lost and Context Restored event sections (also summarized on <a href="https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/webglcontextlost_event">MDN's webglcontextlost reference</a>): all WebGL objects become invalid on context loss, and unless your <code>webglcontextlost</code> handler calls <code>event.preventDefault()</code>, the browser marks the context permanently lost and never dispatches <code>webglcontextrestored</code>.</p>
<p>We codified the recovery architecture in <code>adr/0006-webgl-context-loss-recovery.md</code> around four states: <code>idle</code>, <code>lost</code>, <code>restoring</code>, and <code>restored</code>.</p>

<table>
  <thead>
    <tr>
      <th>Lifecycle state</th>
      <th>Trigger</th>
      <th>Viewer behavior</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>idle</code></td>
      <td>Initial mount or 2,500 ms after recovery</td>
      <td>Normal <code>requestAnimationFrame</code> rendering with no HUD warning pill.</td>
    </tr>
    <tr>
      <td><code>lost</code></td>
      <td><code>webglcontextlost</code> or <code>contextlost</code></td>
      <td>Calls <code>event.preventDefault()</code>, pauses GPU draw calls, announces interruption politely.</td>
    </tr>
    <tr>
      <td><code>restoring</code></td>
      <td><code>webglcontextrestored</code> or <code>contextrestored</code></td>
      <td>Increments recovery counter and runs the component's re-instantiation callback.</td>
    </tr>
    <tr>
      <td><code>restored</code></td>
      <td>Immediately after callback completes</td>
      <td>Shows confirmation status and schedules return to <code>idle</code> after <code>autoResetIdleDelayMs</code>.</td>
    </tr>
  </tbody>
</table>

<h3>Centralizing event handling in a plain TypeScript manager</h3>
<p>In <code>lib/webgl/context-manager.ts</code>, <code>createContextLossManager</code> attaches both WebGL listeners (<code>webglcontextlost</code>, <code>webglcontextrestored</code>) and Canvas 2D listeners (<code>contextlost</code>, <code>contextrestored</code>) to a single canvas so 2D slice canvases and 3D viewports share one lifecycle manager:</p>

<pre><code class="language-ts">const handleLost = (event: Event) =&gt; {
  if (event.cancelable) {
    event.preventDefault();
  }

  if (resetTimer) {
    clearTimeout(resetTimer);
    resetTimer = null;
  }

  setStatus("lost");
  onContextLost?.(event);
};

const handleRestored = (event: Event) =&gt; {
  recoveryCount += 1;
  setStatus("restoring");
  onContextRestored?.(event);
  setStatus("restored");

  if (resetTimer) {
    clearTimeout(resetTimer);
  }
  resetTimer = setTimeout(() =&gt; {
    setStatus("idle");
    resetTimer = null;
  }, autoResetIdleDelayMs);
};</code></pre>

<p>Guarding <code>event.preventDefault()</code> with <code>event.cancelable</code> keeps real browser events and synthetic test events consistent, while clearing <code>resetTimer</code> on loss and disposal prevents a stale timer from resetting a newly lost context back to <code>idle</code>.</p>

<h3>React lifecycle binding and accessible status announcements</h3>
<p>In <code>hooks/useWebGLContextLoss.ts</code>, <code>useWebGLContextLoss</code> wraps the manager for React components. Because Three.js creates and replaces its own <code>renderer.domElement</code> canvas inside an effect, the hook exposes an imperative <code>bindCanvas(canvasElement)</code> helper that disposes the previous manager before attaching to a new canvas (or <code>null</code> on unmount). Parent callbacks and the announcer handle stay in refs so prop updates never tear down DOM listeners mid-flight.</p>
<p>Context recovery also needs clear feedback for assistive technology. The hook connects to <code>useOptionalAnnouncer</code> and sends polite live-region announcements on both transitions: <code>"\${label} context interrupted. Attempting automatic restoration."</code> on loss and <code>"\${label} context restored."</code> on recovery.</p>

<h3>Rebuilding Three.js without losing camera state or cached buffers</h3>
<p>Inside <code>components/neuro/Brain3DViewer.tsx</code>, wiring recovery takes a state counter and a ref:</p>

<pre><code class="language-ts">const [contextKey, setContextKey] = useState(0);
const isContextLostRef = useRef(false);

const {
  status: contextStatus,
  triggerSimulation,
  bindCanvas,
} = useWebGLContextLoss({
  label: "NeuroRecon 3D",
  onContextLost: () =&gt; {
    isContextLostRef.current = true;
  },
  onContextRestored: () =&gt; {
    isContextLostRef.current = false;
    setContextKey((k) =&gt; k + 1);
  },
});</code></pre>

<p>While <code>isContextLostRef.current</code> is <code>true</code> (or while the viewer is scrolled offscreen and <code>isIntersectingRef.current</code> is <code>false</code>), <code>renderFrame</code> returns early before calling <code>renderer.render(scene, camera)</code>. When <code>webglcontextrestored</code> fires, incrementing <code>contextKey</code> restarts the <code>useAnimationFrame</code> loop and triggers two effects. The first effect unbinds the old canvas with <code>bindCanvas(null)</code>, calls <code>renderer.dispose()</code>, removes the stale canvas, mounts a fresh <code>THREE.WebGLRenderer</code>, scene, lights, and camera, and calls <code>bindCanvas(renderer.domElement)</code> on the new canvas.</p>
<p>The second effect rebuilds the mesh group because <code>contextKey</code> is in its dependency array, while incrementing <code>meshRequestIdRef</code> to discard any stale in-flight worker reply. Earlier, when Marching Cubes finished, <code>Brain3DViewer.tsx</code> saved a cloned copy of the returned <code>RawGeometryBuffer[]</code> in <code>cachedVolumeMeshRef</code> keyed by volume identity, revision, surface mode, hemisphere filter, isovalue, and preview state. After a GPU context reset, that cache key still matches, so the viewer calls <code>createMeshGroupFromBuffers</code> directly on the cached typed arrays instead of re-running Marching Cubes.</p>
<p>User state lives in React state and refs outside Three.js: <code>rotationRef</code> holds camera azimuth and elevation, alongside surface mode, hemisphere filter, wireframe toggle, autorotation, and voxel crosshairs. On the first restored frame, <code>meshGroupRef.current.rotation</code> snaps straight back to <code>rotationRef.current</code>, resuming at the exact view and edit state the user left behind.</p>

<h2>Deterministic testing with WEBGL_lose_context and Vitest</h2>
<p>Waiting for real GPU driver crashes is not a testing strategy. The <a href="https://github.com/KhronosGroup/WebGL/blob/main/extensions/WEBGL_lose_context/extension.xml">Khronos WEBGL_lose_context Extension Specification</a> (also covered on <a href="https://developer.mozilla.org/en-US/docs/Web/API/WEBGL_lose_context">MDN's WEBGL_lose_context page</a>) exposes <code>loseContext()</code> and <code>restoreContext()</code> so applications can trigger context loss on demand.</p>
<p>In <code>lib/webgl/context-manager.ts</code>, <code>simulateContextLoss(canvas, restoreDelayMs)</code> queries <code>gl.getExtension("WEBGL_lose_context")</code> on WebGL2 or WebGL contexts, calls <code>loseContext()</code>, and schedules <code>restoreContext()</code> after <code>restoreDelayMs</code> (defaulting to 800 ms). In headless jsdom or Canvas 2D environments without the extension, it falls back to dispatching cancelable synthetic loss and restore events. That dual path powers both a live "GPU Test" button in the viewer HUD and automated tests.</p>
<p>Twenty-seven Vitest tests across five suites verify each seam of this architecture:</p>
<ul>
  <li><code>__tests__/neuro-marching-cubes.test.ts</code> (4 tests) checks adaptive preview strides across matrix sizes, triangle reduction during scrubbing, live 2D mask edits across all shading modes and hemisphere filters, and anisotropic <code>voxelToWorld3D</code> and <code>world3DToVoxel</code> round-trips.</li>
  <li><code>__tests__/neuro-mesh-worker.test.ts</code> (8 tests) exercises <code>processMeshWorkerRequest</code>, <code>handleMeshWorkerMessage</code>, and <code>registerMeshWorker</code> across subcortical (<code>aseg</code>), cortical (<code>pial</code>, <code>white</code>, <code>inflated</code>, <code>aparc</code>), and Marching Cubes modes, checking positions, normals, colors, and transferable buffer lists.</li>
  <li><code>__tests__/neuro-mesh-worker-failure.test.ts</code> (4 tests) verifies normal reply timer cleanup, worker <code>onerror</code> retirement and restart, <code>postMessage</code> throw retirement, and timeout fallback when a worker stalls.</li>
  <li><code>__tests__/neuro-worker-mesh.test.ts</code> (6 tests) confirms 12,500+ vertices per hemisphere with <code>Float32Array</code> attributes and <code>Uint32Array</code> indices, atlas parcellation vertex colors, <code>THREE.BufferGeometry</code> reconstruction from transferred buffers, dual-hemisphere group assembly, and zero-copy ownership transfer.</li>
  <li><code>__tests__/webgl-context-loss.test.tsx</code> (5 tests) covers <code>useWebGLContextLoss</code> state transitions and <code>preventDefault()</code> enforcement, <code>triggerSimulation</code>, HUD button integration, and rebuilding Marching Cubes geometry from <code>cachedVolumeMeshRef</code> after context loss without re-extracting or losing voxel edits.</li>
</ul>

<h2>Honest trade-offs to weigh before copying this pattern</h2>
<p>Caching cloned <code>RawGeometryBuffer</code> arrays on the main thread keeps a second copy of the extracted mesh in JS heap memory alongside GPU vertex buffers. For a single cortical surface or moderate scan, a few megabytes of RAM is a good trade against re-running Marching Cubes on every GPU reset. If your app renders dozens of multi-million-triangle volumes at once, keeping CPU duplicates for every mesh will crowd tab memory budgets, and you are better off caching only the active editable volume or re-dispatching the worker on restore.</p>
<p>Cloning <code>volumeData</code> before transferring it to the worker adds one allocation per extraction so the main thread keeps its copy for 2D slice rendering. Using <code>SharedArrayBuffer</code> avoids that copy, at the cost of requiring Cross-Origin-Opener-Policy and Cross-Origin-Embedder-Policy headers across the page. When third-party scripts or iframes make cross-origin isolation painful, <code>slice().buffer</code> is simpler to operate.</p>
<p>Finally, tearing down and rebuilding <code>THREE.WebGLRenderer</code> on <code>webglcontextrestored</code> forces shader recompilation and buffer re-uploads on the first restored frame, adding a brief one-frame hiccup and requiring disciplined renderer disposal and listener re-binding. Still, a short compile tick after a GPU switch beats a permanently blank canvas, and wiring <code>WEBGL_lose_context</code> into Vitest catches disposal leaks in CI instead of on a user's laptop.</p>
`,
};
