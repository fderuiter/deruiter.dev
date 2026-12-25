import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-85",
  slug: "demand-rendered-r3f-9-diegetic-canvas-textures-and-webgl-fallback",
  title:
    "Demand-rendered React Three Fiber 9, diegetic CanvasTexture displays, and unmount-safe WebGL fallback",
  dek: "How the first-person 3D booth in Patty's Drive-Thru avoids idle GPU burn with frameloop='demand' and adaptive DPR caps, reads vanilla Zustand state inside useFrame without React re-renders, renders three live CanvasTexture displays after removing @react-three/drei under React 19, and degrades safely to a two-pane DOM view on WebGL context loss.",
  pillar: "browser-graphics-engineering",
  tags: "browser-graphics, react-three-fiber, threejs, webgl, canvas-texture, zustand, react-19, performance, accessibility, vitest",
  published: true,
  reading_time_minutes: 11,
  hero_image_url: null,
  created_at: new Date("2026-12-24T18:00:00.000Z"),
  updated_at: new Date("2026-12-24T18:00:00.000Z"),
  body: `
<p>Most React Three Fiber tutorials leave the canvas running at 60 frames per second even when nothing on screen has moved for ten minutes. On a laptop sitting in a quiet browser tab, a continuous render loop spins up the GPU, drains battery, and steals main-thread budget from the rest of the page. When I built the first-person 3D drive-thru booth for Patty's Drive-Thru on <code>deruiter.dev</code>, I wanted a real fluorescent WebGL room with working kitchen and point-of-sale displays, full keyboard playability, and an instant fallback when WebGL disappears or the visitor prefers reduced motion.</p>
<p>In an earlier post, <a href="/blog/worker-marching-cubes-and-webgl-context-loss-recovery">Off-thread Marching Cubes and automated WebGL context loss recovery in the browser</a>, I covered imperative Three.js lifecycle management for the neuroimaging viewer. Patty's Drive-Thru takes a different route: declarative React Three Fiber 9 (<code>@react-three/fiber</code> <code>^9.8.2</code>) on React <code>19.3.1</code>, <code>three</code> <code>^0.187.0</code>, and <code>zustand</code> <code>^5.1.0</code>, with zero external models and zero <code>@react-three/drei</code> runtime weight. This post walks through the five architectural pieces that make that booth hold up in production: demand rendering with adaptive DPR caps, zero-rerender <code>useFrame</code> camera updates, offscreen <code>CanvasTexture</code> displays with dirty-check polling, dropping <code>@react-three/drei</code> under React 19, and unmount-safe <code>webglcontextlost</code> recovery into a shared flat DOM view.</p>

<h2>1. Demand rendering and adaptive DPR caps</h2>
<p>The booth is a fixed standing position under two ceiling troffers. Between orders, when the player's head is still and no ticket clock has ticked, the scene is completely static. Running a default <code>always</code> loop would redraw the same geometry sixty times a second for zero visual change.</p>
<p>Following the <a href="https://r3f.docs.pmnd.rs/advanced/scaling-performance">React Three Fiber scaling performance guide</a>, <code>components/patty-drive-thru/BoothScene.tsx</code> (lines 23 to 71) configures the canvas with <code>frameloop="demand"</code> and caps pixel ratio separately for desktop and touch cabinets:</p>

<pre><code class="language-ts">// components/patty-drive-thru/BoothScene.tsx (lines 23-30, 53-70)
const DESKTOP_DPR: [number, number] = [1, 1.75];
const TOUCH_DPR: [number, number] = [1, 1.5];

return (
  &lt;Canvas
    frameloop="demand"
    dpr={touchCabinet ? TOUCH_DPR : DESKTOP_DPR}
    camera={BOOTH_CAMERA}
    gl={{ antialias: true, powerPreference: "default" }}
    onCreated={({ gl }) =&gt; {
      gl.domElement.addEventListener("webglcontextlost", (event) =&gt; {
        event.preventDefault();
        if (mounted.current) contextLost.current();
      });
    }}
    aria-hidden="true"
    data-testid="pdt-booth-canvas"
  &gt;
    &lt;BoothWorld store={store} onOpenRegister={onOpenRegister} /&gt;
  &lt;/Canvas&gt;
);</code></pre>

<p>With <code>frameloop="demand"</code>, React Three Fiber only renders when React updates a scene prop or when something explicitly calls <code>invalidate()</code>. An idle booth costs zero GPU frames. When the player drags to look around, opens the register, triggers a fluorescent light stutter after a manager yell, sweeps the counter rag, or receives a new ticket on a diegetic display, the responsible component calls <code>invalidate()</code> and the renderer draws exactly the frames required.</p>
<p>The DPR tuple matters just as much on high-density screens. A Retina tablet at <code>devicePixelRatio = 2</code> shades four times as many fragments per frame as a <code>1x</code> display. Because the booth uses flat procedural materials and crisp canvas textures rather than fine photographic detail, clamping desktop canvases to <code>DESKTOP_DPR = [1, 1.75]</code> and touch cabinets to <code>TOUCH_DPR = [1, 1.5]</code> trims fragment fill cost noticeably without softening the readable screen typography. Setting <code>powerPreference: "default"</code> instead of <code>"high-performance"</code> also avoids forcing dual-GPU laptops onto their discrete graphics card for a low-poly room.</p>
<p>Notice <code>aria-hidden="true"</code> on the <code>Canvas</code> element as well. The WebGL canvas is purely visual presentation. Every order, caption, dilemma prompt, and register action is exposed through semantic HTML controls and polite live regions outside the canvas, so assistive technology never has to guess what a WebGL surface contains.</p>

<h2>2. Zero-rerender frame updates with Zustand getState()</h2>
<p>Even with demand rendering enabled, wiring high-frequency values into React state is the fastest way to stall a 3D interface. Head yaw, head pitch, and the shift clock advance on every active animation frame. If <code>BoothWorld</code> subscribed to <code>look</code> or <code>shift.time</code> with a React hook, every mouse drag pixel would re-reconcile the entire R3F component tree.</p>
<p>Instead, <code>components/patty-drive-thru/store.ts</code> (lines 296 to 351) creates a per-cabinet vanilla Zustand store via <code>createBoothStore</code>. Each cabinet mount owns an isolated store instance, so remounts and parallel tests never share state. Inside <code>components/patty-drive-thru/BoothWorld.tsx</code> (lines 48 to 65 and 342 to 373), <code>CameraRig</code> reads that store imperatively inside <code>useFrame</code> and bridges store changes back to demand rendering through <code>store.subscribe</code>:</p>

<pre><code class="language-ts">// components/patty-drive-thru/BoothWorld.tsx (lines 48-61, 342-373)
const EYE_HEIGHT = 1.62;
const BASE_FOV = 70;
const REGISTER_FOV = 38;
const SCREEN_REFRESH_MS = 250;

function CameraRig({ store }: { store: BoothStore }) {
  const invalidate = useThree((state) =&gt; state.invalidate);

  useFrame((state, delta) =&gt; {
    const camera = state.camera as PerspectiveCamera;
    const { look, registerOpen } = store.getState();
    camera.rotation.set(look.pitch, look.yaw, 0, "YXZ");
    const targetFov = registerOpen ? REGISTER_FOV : BASE_FOV;
    if (Math.abs(camera.fov - targetFov) &gt; 0.05) {
      camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-10 * delta));
      camera.updateProjectionMatrix();
      invalidate();
    }
  });

  useEffect(
    () =&gt;
      store.subscribe((state, previous) =&gt; {
        if (
          state.look !== previous.look ||
          state.registerOpen !== previous.registerOpen ||
          state.shift.orders !== previous.shift.orders
        ) {
          invalidate();
        }
      }),
    [store, invalidate]
  );

  return null;
}</code></pre>

<p>Two details here prevent subtle demand-mode bugs. First, look at the self-sustaining zoom tail inside <code>useFrame</code>. Opening the register shifts the target field of view from <code>BASE_FOV = 70</code> down to <code>REGISTER_FOV = 38</code>, narrowing the camera onto the terminal so the drive-thru lane drops out of view. Because exponential easing (<code>1 - Math.exp(-10 * delta)</code>) needs multiple frames to settle after <code>registerOpen</code> flips, <code>CameraRig</code> calls <code>invalidate()</code> at the end of each frame while <code>Math.abs(camera.fov - targetFov) &gt; 0.05</code>. Once the camera settles within five hundredths of a degree, it stops calling <code>invalidate()</code> and the canvas goes quiet again.</p>
<p>Second, the Zustand subscription checks reference inequality on three narrow slices: <code>state.look</code>, <code>state.registerOpen</code>, and <code>state.shift.orders</code>. Pure clock ticks that do not move the head or alter the order list never wake the 3D camera. Meanwhile, <code>CounterRag</code> (lines 562 to 641) follows the exact same self-invalidating pattern for its <code>0.55</code> second wipe animation, and <code>FluorescentLights</code> (lines 376 to 438) mutates <code>PointLight.intensity</code> directly on refs and calls <code>invalidate()</code> four times during a manager-yell stutter instead of re-rendering JSX.</p>

<h2>3. The diegetic CanvasTexture pipeline</h2>
<p>Three screens sit inside the booth: the overhead kitchen display system (KDS), the counter point-of-sale terminal (POS), and the red wait-time clock mounted above the drive-thru window. Every one of them is a plain 2D <code>HTMLCanvasElement</code> uploaded to WebGL through Three.js <code>CanvasTexture</code>, as documented in the <a href="https://threejs.org/docs/pages/CanvasTexture.html">Three.js CanvasTexture reference</a>.</p>
<p>The three screens use exact pixel buffers sized to their physical aspect ratios in the booth:</p>
<ul>
  <li>The overhead kitchen display in <code>components/patty-drive-thru/kds-texture.ts</code> (lines 11 to 12) draws into a <code>1024x384</code> canvas, mounted on a <code>1.1</code> metre wide plane in <code>KitchenDisplay</code> (<code>BoothWorld.tsx</code>, lines 762 to 789).</li>
  <li>The point-of-sale monitor in <code>components/patty-drive-thru/pos-texture.ts</code> (lines 13 to 14) draws into a <code>640x480</code> 4:3 canvas, mounted on a <code>0.42</code> by <code>0.315</code> metre plane in <code>RegisterTerminal</code> (<code>BoothWorld.tsx</code>, lines 719 to 759).</li>
  <li>The red wait timer in <code>components/patty-drive-thru/BoothWorld.tsx</code> (lines 310 to 326 and 840 to 855) draws into a <code>256x96</code> canvas, mounted on a <code>0.34</code> by <code>0.1275</code> metre plane above the sliding window.</li>
</ul>
<p>All three share a single generic component, <code>LiveScreen</code> in <code>components/patty-drive-thru/BoothWorld.tsx</code> (lines 232 to 289):</p>

<pre><code class="language-ts">// components/patty-drive-thru/BoothWorld.tsx (lines 232-289)
function LiveScreen&lt;T&gt;({
  store,
  width,
  height,
  size,
  read,
  draw,
  onClick,
}: LiveScreenProps&lt;T&gt;) {
  const invalidate = useThree((state) =&gt; state.invalidate);
  const material = useRef&lt;MeshBasicMaterial&gt;(null);

  useEffect(() =&gt; {
    const canvas = makeCanvas(width, height);
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    const target = material.current;
    if (target) {
      target.map = texture;
      target.needsUpdate = true;
    }
    let shown = "";
    const redraw = () =&gt; {
      const picture = read(store.getState());
      const signature = JSON.stringify(picture);
      if (signature === shown) return;
      shown = signature;
      draw(ctx, picture);
      texture.needsUpdate = true;
      invalidate();
    };
    redraw();
    const timer = window.setInterval(redraw, SCREEN_REFRESH_MS);
    return () =&gt; {
      window.clearInterval(timer);
      if (target) target.map = null;
      texture.dispose();
    };
  }, [store, invalidate, width, height, read, draw]);

  return (
    &lt;mesh
      onClick={
        onClick
          ? (event) =&gt; {
              if (event.delta &lt; 6) onClick();
            }
          : undefined
      }
    &gt;
      &lt;planeGeometry args={size} /&gt;
      &lt;meshBasicMaterial ref={material} toneMapped={false} /&gt;
    &lt;/mesh&gt;
  );
}</code></pre>

<p>Several small graphics choices keep these displays crisp and leak-free. Setting <code>texture.colorSpace = SRGBColorSpace</code> and <code>toneMapped={false}</code> on <code>meshBasicMaterial</code> ensures the 2D canvas colors match the CSS tokens of the cabinet without getting washed out by scene lighting or filmic tone mapping. Setting <code>texture.anisotropy = 4</code> keeps the angled POS monitor and tilted overhead KDS legible when viewed off-axis instead of blurring into mipmap mush. And because <code>useEffect</code> allocates the <code>CanvasTexture</code>, its cleanup clears the interval, detaches <code>target.map = null</code>, and calls <code>texture.dispose()</code> so GPU texture memory is released whenever the scene unmounts or toggles to the flat view.</p>
<p>The dirty check is what keeps texture uploads rare. Every <code>SCREEN_REFRESH_MS</code> (<code>250 ms</code>), <code>redraw</code> calls the screen's <code>read</code> projection and compares <code>JSON.stringify(picture)</code> against the last painted signature. If nothing visible changed, it returns early without painting the 2D canvas, without setting <code>texture.needsUpdate = true</code>, and without calling <code>invalidate()</code>.</p>
<p>That projection design does most of the real optimization work. In <code>BoothWorld.tsx</code> (lines 292 to 308), <code>readKds</code> rounds each ticket's <code>ageSec</code> up to whole seconds with <code>Math.ceil(ticket.ageSec)</code> and blanks <code>coworkerReadyIn</code>, while <code>readOldestAge</code> returns only the oldest order's whole-second integer. Even better, <code>readPosPicture</code> in <code>components/patty-drive-thru/pos-texture.ts</code> (lines 51 to 66) omits order ages completely:</p>

<pre><code class="language-ts">// components/patty-drive-thru/pos-texture.ts (lines 51-66)
export function readPosPicture(state: TicketSource): PosPicture {
  const screen = getPosScreen(state);
  return {
    breadcrumb: getPosBreadcrumb(state).join(" › "),
    tickets: getKdsTickets(state).map((ticket) =&gt; ({
      orderId: ticket.orderId,
      ready: ticket.ready,
      active: ticket.active,
      needsCoworker: ticket.needsCoworker,
      lines: ticket.lines,
    })),
    keys: (screen.children ?? []).map(
      (node) =&gt; \`\${node.label}\${node.children ? " ›" : ""}\`
    ),
  };
}</code></pre>

<p>Because the register picture excludes ticking clocks, the <code>640x480</code> POS texture never re-uploads on a timer tick. It only repaints when an order arrives, a line status changes, or the player navigates to a different POS submenu. Static room surfaces (quarry floor tiles, speckled wall panels, drop-ceiling grids, and safety signs) use <code>usePaintedTexture</code> (<code>BoothWorld.tsx</code>, lines 188 to 211), which paints once inside <code>useMemo</code> and disposes on unmount.</p>

<h2>4. Removing @react-three/drei under React 19</h2>
<p>The original plan in <code>adr/0059-patty-drive-thru-first-person-3d-cabinet.md</code> (lines 42 to 58) was to render the interactive register directly onto the 3D monitor mesh using <code>@react-three/drei</code>'s <code>Html</code> helper. On paper, CSS3D-projected DOM sounded like a clean way to keep real buttons inside the 3D scene.</p>
<p>In practice, as documented in the 2026-10-06 booth-build amendment to <code>adr/0059-patty-drive-thru-first-person-3d-cabinet.md</code> (lines 103 to 149), <code>drei</code>'s <code>Html</code> mounts its DOM subtree in a separate React root. Under React <code>19.3.1</code>, that secondary root unmounted during the scene's own render lifecycle, logging "synchronously unmount a root" and <code>removeChild</code> errors and leaving the POS screen blank. Because no other helper from <code>@react-three/drei</code> was in use, removing the package completely eliminated the crash and simplified the dependency graph to <code>@react-three/fiber</code> (<code>^9.8.2</code>) and <code>three</code> (<code>^0.187.0</code>) alone.</p>
<p>Splitting display from interaction turned out to be cleaner than CSS3D projection anyway. The in-booth monitor shows the live <code>CanvasTexture</code> picture of the register. Clicking either the monitor bezel or its <code>LiveScreen</code> plane opens the real DOM <code>Register</code> overlay, guarded by React Three Fiber's pointer travel check <code>if (event.delta &lt; 6) onOpen()</code> so a look-around drag never accidentally opens the register. Players can also open the register at any time with <code>Enter</code> or <code>Tab</code>, and close it with <code>Escape</code>. When it opens, <code>PattyDriveThruGame.tsx</code> moves keyboard focus to the first enabled button inside the register, while <code>CameraRig</code> narrows the 3D camera to <code>REGISTER_FOV = 38</code> behind the overlay.</p>
<p>Dropping <code>@react-three/drei</code> also kept the lazy bundle well inside the site's <code>350 kB</code> gzip single-chunk ceiling (<code>lib/dx/bundle-guard.ts</code>). Measured on the 2026-10-06 production build recorded in ADR 0059 (lines 144 to 148), launching the cabinet loads <code>47 kB</code> gzip of game code. Clocking in to the 3D booth loads five additional lazy chunks totaling <code>245 kB</code> gzip, with the <code>three</code> core chunk as the largest at <code>98 kB</code> gzip. Because <code>BoothScene</code> is loaded via <code>next/dynamic</code> with <code>ssr: false</code> (<code>PattyDriveThruGame.tsx</code>, lines 53 to 60), visitors who stay in the flat view load none of those 3D chunks at all.</p>

<h2>5. Unmount-safe webglcontextlost handling and flat DOM fallback</h2>
<p>WebGL contexts are revocable resources. Background tabs, GPU driver resets, or browser tab limits can fire a <code>webglcontextlost</code> event in the middle of a session. As described in the <a href="https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/webglcontextlost_event">MDN HTMLCanvasElement webglcontextlost reference</a>, calling <code>event.preventDefault()</code> signals that the application is handling the loss, and a canvas probe can proactively release its temporary context via the <code>WEBGL_lose_context</code> extension.</p>
<p>When wiring <code>webglcontextlost</code> in React Three Fiber, there is a lifecycle trap that caught me during view switching. When <code>BoothScene</code> unmounts (for example, when the user clicks the "Flat view" toggle or finishes a shift), React Three Fiber tears down the renderer and releases its WebGL context a moment after unmount. That teardown fires the exact same <code>webglcontextlost</code> event on the canvas element. If the listener unconditionally sets <code>contextLost = true</code>, switching from 3D to flat and back to 3D triggers a false "3D booth stopped responding" error.</p>
<p><code>components/patty-drive-thru/BoothScene.tsx</code> (lines 39 to 64) guards against that false positive with a <code>mounted</code> ref:</p>

<pre><code class="language-ts">// components/patty-drive-thru/BoothScene.tsx (lines 39-64)
const mounted = useRef(false);
const contextLost = useRef(onContextLost);
useEffect(() =&gt; {
  contextLost.current = onContextLost;
}, [onContextLost]);
useEffect(() =&gt; {
  mounted.current = true;
  return () =&gt; {
    mounted.current = false;
  };
}, []);

// Inside &lt;Canvas onCreated={...}&gt;:
onCreated={({ gl }) =&gt; {
  gl.domElement.addEventListener("webglcontextlost", (event) =&gt; {
    event.preventDefault();
    if (mounted.current) contextLost.current();
  });
}}</code></pre>

<p>Only a context loss that arrives while <code>mounted.current</code> is <code>true</code> is forwarded to <code>handleContextLost</code> in <code>components/patty-drive-thru/PattyDriveThruGame.tsx</code> (lines 232 to 235), which flips <code>contextLost</code> to <code>true</code> and closes the 3D register overlay so the flat view takes over cleanly.</p>
<p>Before mounting <code>BoothScene</code> at all, <code>PattyDriveThruGame.tsx</code> (lines 69 to 115) probes WebGL capability once, cleans up its probe context immediately so it never burns one of the browser's active WebGL context slots, and combines WebGL availability with the visitor's reduced-motion preference:</p>

<pre><code class="language-ts">// components/patty-drive-thru/PattyDriveThruGame.tsx (lines 69-115)
let webglSupport: boolean | null = null;

function detectWebgl(): boolean {
  if (webglSupport !== null) return webglSupport;
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    webglSupport = !!gl;
    if (gl &amp;&amp; "getExtension" in gl) {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
  } catch {
    webglSupport = false;
  }
  return webglSupport;
}

const noSubscription = () =&gt; () =&gt; {};

function useWebglSupport(): boolean {
  return useSyncExternalStore(noSubscription, detectWebgl, () =&gt; false);
}

// Inside PattyDriveThruGame:
const webgl = useWebglSupport();
const reducedMotion = fx.calmMotion;
const [viewChoice, setViewChoice] = useState&lt;ViewChoice&gt;(initialView);
const [contextLost, setContextLost] = useState(false);
const autoView = webgl &amp;&amp; !reducedMotion ? "3d" : "flat";
const wanted = viewChoice === "auto" ? autoView : viewChoice;
const view = wanted === "3d" &amp;&amp; webgl &amp;&amp; !contextLost ? "3d" : "flat";</code></pre>

<p>Using <code>useSyncExternalStore</code> with a server snapshot of <code>() =&gt; false</code> keeps SSR hydration deterministic without triggering a post-mount state flicker. When WebGL is missing, reduced motion is active, or a mid-shift context loss occurs, the cabinet renders the flat two-pane layout (<code>PattyDriveThruGame.tsx</code>, lines 656 to 707): <code>KdsBoard</code> and <code>Register</code> side by side over the exact same headless shift engine and Zustand store, accompanied by a plain-text spatial description of the booth.</p>
<p>Even the head-movement physics lives in pure TypeScript under <code>lib/patty-drive-thru/internal/look.ts</code> (lines 49 to 72). <code>stepLook</code> clamps yaw and pitch, applies exponential easing (<code>1 - Math.exp(-LOOK_EASE_PER_SEC * dt)</code>), and snaps to the target once within <code>SETTLED_RADIANS = 0.0005</code> so the head settles cleanly and stops waking the demand-rendered canvas. Because all game rules, timers, order state, and look math live outside Three.js, switching between 3D and flat mid-shift never drops an order or resets the clock.</p>

<h2>6. Headless testing with @react-three/test-renderer</h2>
<p>Testing a 3D React component usually tempts teams into either mocking away the whole scene or paying for slow WebGL browser tests on every unit change. The Patty's Drive-Thru test suite on <code>main</code> spans 25 Vitest files covering the pure engine, store transitions, screen painters, keyboard actions, week mode, tablet layout, and the 3D scene itself.</p>
<p>For the scene graph, <code>__tests__/patty-drive-thru-scene.test.tsx</code> uses <code>@react-three/test-renderer</code> (<code>^9.1.1</code>), documented in the <a href="https://r3f.docs.pmnd.rs/api/testing">React Three Fiber testing guide</a>, to mount <code>BoothWorld</code> headlessly in Vitest without a WebGL context. The test mounts a tiny <code>CameraProbe</code> alongside <code>BoothWorld</code>, advances the shift clock, asserts that extruded car meshes appear at the window when an order arrives, and steps frames with <code>renderer.advanceFrames(30, 0.05)</code> to verify that opening the register rotates the camera toward <code>LOOK_PRESETS.register</code> and narrows <code>camera.fov</code> below <code>BOOTH_CAMERA.fov</code>. One practical quirk worth noting from that test file (lines 61 to 76): because the test renderer resolves Three.js through CommonJS while Vitest imports the ES module build, <code>instanceof MeshBasicMaterial</code> returns <code>false</code>, so assertions check Three.js type flags like <code>"isMeshBasicMaterial" in material</code> instead.</p>

<h2>7. Honest trade-offs</h2>
<p>Every shortcut in this architecture has a real cost, and it is worth naming them plainly rather than pretending the design is universally optimal:</p>
<ul>
  <li>Polling with <code>JSON.stringify(picture)</code> inside <code>LiveScreen</code> is easy to reason about and prevents accidental missed updates when nested ticket lines change, because any field change alters the serialized string. The downside is heap allocation every <code>250 ms</code> per active screen. With three small payloads (at most six open tickets, a short breadcrumb, and one integer age), the GC pressure is negligible here. If a scene had twenty live displays or large tabular payloads, I would replace stringification with a monotonic revision counter or shallow structural comparison per slice.</li>
  <li>The fixed <code>250 ms</code> refresh cadence (<code>SCREEN_REFRESH_MS = 250</code>) decouples screen repaints from the 60 Hz frame clock and guarantees a worst-case 250 millisecond lag between a key press and the 3D POS texture catching up. On the overhead KDS and window timer, a quarter-second latency on a whole-second clock is invisible. On the 3D POS monitor, you only notice it if you keep the register overlay closed while triggering keyboard shortcuts, because once the DOM <code>Register</code> overlay is open it renders directly from Zustand with zero polling delay.</li>
  <li>Replacing <code>@react-three/drei</code>'s <code>Html</code> portal with a flat bottom-docked DOM <code>Register</code> overlay trades away in-perspective spatial immersion when typing into the register. The flat overlay does not tilt with the monitor bezel or pick up booth lighting. In exchange, we got zero React 19 portal crashes, zero CSS3D subpixel text blur, predictable focus management, reliable keyboard and screen-reader operation, and one shared <code>Register</code> component across both 3D and flat views.</li>
</ul>
<p>For an interactive browser interface that has to run quietly on battery, stay under a strict chunk budget, and remain playable when WebGL or motion is unavailable, those trade-offs have paid off every time we touched the cabinet. Demand rendering keeps the GPU idle by default, Zustand <code>getState()</code> keeps React out of the render loop, offscreen <code>CanvasTexture</code> displays keep diegetic UI crisp without extra dependencies, and a guarded <code>webglcontextlost</code> boundary turns a GPU reset into a quiet switch to the flat view instead of a broken session.</p>
`,
};
