import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-38",
  slug: "unified-reduced-effects-pause-lifecycles-and-phone-budgets",
  title:
    "Unified reduced-effects policies, multi-reason pause lifecycles, and phone frame budgets",
  dek: "How to combine OS prefers-reduced-motion with an in-app override across React and canvas loops, coordinate automatic pauses without surprise resumption, and enforce mobile visibility, DPR, bundle, and p95 frame-time ceilings.",
  pillar: "accessibility-engineering",
  tags: "accessibility, wcag, prefers-reduced-motion, page-visibility, pause-lifecycle, mobile-performance, canvas, typescript",
  published: true,
  reading_time_minutes: 10,
  hero_image_url: null,
  created_at: new Date("2026-12-19T03:00:00.000Z"),
  updated_at: new Date("2026-12-19T03:00:00.000Z"),
  body: `
<p>Real-time browser software breaks accessibility in ways static web pages rarely hit. A document page waits patiently while you switch tabs, rotate your phone, or turn down motion in your operating system. An interactive canvas loop keeps ticking at 60 frames per second, fires screen shake and color flashes on every collision, burns GPU memory at 3x device pixel ratio, and tries to replay five seconds of missed physics the instant you come back from answering a text message.</p>
<p>Earlier posts in this pillar covered <a href="/blog/wcag-2-2-overlay-stack-and-ci-gate">coordinating Escape dismissal, inert backgrounds, and focus traps across overlays</a> and <a href="/blog/keyboard-and-svg-accessibility-in-interactive-web-tools">keeping keyboard focus intact across interactive SVGs and directional canvases</a>. In the browser graphics pillar, <a href="/blog/offscreen-canvas-caching-object-pools-and-calm-motion-fx">an earlier rendering post</a> walked through offscreen bitmap caches, bounded FIFO particle pools, vector glyph replacement, and the first Web Animations API shake clamping pass. That rendering article focused on frame-level draw cost and garbage collection. Here I want to cover the accessibility and lifecycle layer sitting above the renderer: unifying OS and in-app reduced-effects preferences across React and pure TypeScript engines, replacing ad-hoc pause callbacks with a composable multi-reason pause controller, and keeping mobile frame pacing and tab-return behavior bounded on constrained phones.</p>

<h2>Unifying OS reduced motion with an in-app reduced-effects override</h2>
<p>The <a href="https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html">W3C WCAG 2.2 Understanding Success Criterion 2.3.3 (Animation from Interactions)</a> notes that motion triggered by interaction can make people physically ill, and asks teams to let users disable non-essential motion animations. The <a href="https://www.w3.org/TR/mediaqueries-5/#prefers-reduced-motion">W3C CSS Media Queries Level 5 specification for <code>prefers-reduced-motion</code></a> gives browsers a discrete media feature (<code>no-preference</code> or <code>reduce</code>) to expose the operating system preference.</p>
<p>Relying on the OS media query alone leaves a real gap in practice. Plenty of people leave OS animations enabled for everyday desktop navigation while wanting to turn off screen shake, CRT shimmer, and full-screen flashes inside a fast-moving browser game or interactive simulator. Conversely, someone who sets <code>prefers-reduced-motion: reduce</code> at the OS level should never have to hunt for a second checkbox inside every app they open. You need both inputs merged into one boolean truth, and every layer of the app has to read that same truth.</p>
<p>When I audited the arcade cabinets here, I found the classic drift pattern. The host cabinet checked <code>usePrefersReducedMotion()</code>, a settings sheet persisted <code>deviceSettings.reducedEffects</code> in <code>localStorage</code> under <code>arcade_device_settings_v1</code>, a puzzle board had its own <code>useCalmMotion</code> media query hook, and individual canvas sessions read only one of those two signals. Toggling Reduced Effects in the cabinet menu silenced some effects while leaving CRT flicker shimmer or particle bursts running in another view.</p>
<p>To align the whole stack with SC 2.3.3, I consolidated the boolean at the cabinet boundary in <code>components/arcade/PlayCabinet.tsx</code> (PR #4407, commit <code>85241c51</code>) and published it through <code>components/arcade/CabinetSetupContext.tsx</code>:</p>

<pre><code class="language-typescript">const deviceSettings = useDeviceSettings();
const prefersReducedMotion = usePrefersReducedMotion();
const calmMotion = deviceSettings.reducedEffects || prefersReducedMotion;

const setupValue = useMemo(
  () =&gt; ({
    config: setupConfig,
    runRevision,
    isSetupOpen: showWizard || showSetup,
    skipTitleScreen: singleTitleScreen,
    calmMotion,
  }),
  [setupConfig, runRevision, showWizard, showSetup, singleTitleScreen, calmMotion]
);</code></pre>

<p>Once <code>calmMotion</code> lives on the shared setup context, downstream hooks do not have to guess which preference wins. In <code>hooks/useArcadeFx.ts</code>, the feedback hook reads <code>setup?.calmMotion ?? (reducedEffects || prefersReducedMotion)</code> so it works both inside a launched cabinet and when a component is mounted standalone in a unit test or preview route. From that single flag, <code>useArcadeFx</code> enforces three concrete gates:</p>
<ol>
  <li>When computing <code>crtCalibration</code> from the active CRT filter preset, it returns <code>{ ...base, flickerShimmer: false }</code> whenever <code>calmMotion</code> is true, stripping animated phosphor shimmer while keeping static scanline styling intact if the player chose a CRT look.</li>
  <li>Inside <code>shake(px)</code>, it exits early if <code>!enabled</code>, if the scaled offset drops below <code>0.5</code> pixels, if <code>calmMotion</code> is true, or if <code>window.innerWidth &lt; ARCADE_FX_MIN_VIEWPORT_PX</code> (<code>768</code> CSS pixels).</li>
  <li>Inside <code>flash(color)</code>, it applies the same <code>calmMotion</code> and <code>768px</code> viewport gates, plus a check on <code>shakeScale === 0</code>, before touching the Web Animations API overlay.</li>
</ol>
<p>That <code>768px</code> viewport floor is deliberate. On a phone screen held close to the face, even a 4px stage shake or a 160ms white flash fills a much larger fraction of the visual field than on a desktop monitor, and touch users are already holding the viewport in their hands. In <code>components/QuasiPerfectPuzzler/useCalmMotion.ts</code>, the board animation hook subscribes to <code>(prefers-reduced-motion: reduce), (max-width: 767px)</code> through <code>useSyncExternalStore</code> (defaulting to <code>true</code> on the server snapshot to avoid hydration flashes) and ORs that result with <code>setup?.calmMotion ?? reducedEffects</code>. Under calm motion, card lifts, splits, and settle transitions jump straight to their end state.</p>
<p>React hooks only reach React components. Physics engines, particle spawners, and pure canvas renderers often live in plain TypeScript modules that should never import React or hook utilities. Putting a React-free policy class in <code>lib/arcade/polish/policy.ts</code> keeps non-React code honest without duplicating storage keys or media queries:</p>

<pre><code class="language-typescript">export class ReducedEffectsPolicy {
  private readonly reducedParticleScale: number;

  constructor(options: ReducedEffectsPolicyOptions = {}) {
    const scale = options.reducedParticleScale ?? 0.5;
    this.reducedParticleScale = Number.isFinite(scale)
      ? clamp(scale, 0, 1)
      : 0.5;
  }

  public evaluate(
    overrides: ReducedEffectsEvaluateOptions = {}
  ): ReducedEffectsSnapshot {
    const prefersReducedMotion =
      overrides.prefersReducedMotion ?? readOsReducedMotion();
    const deviceReducedEffects =
      overrides.reducedEffects ?? readPersistedDeviceReducedEffects();
    const reduced = prefersReducedMotion || deviceReducedEffects;

    return {
      reduced,
      prefersReducedMotion,
      deviceReducedEffects,
      allowShake: !reduced,
      allowFlash: !reduced,
      allowHitStop: !reduced,
      particleScale: reduced ? this.reducedParticleScale : 1,
    };
  }
}</code></pre>

<p><code>ReducedEffectsPolicy</code> reads <code>window.matchMedia("(prefers-reduced-motion: reduce)")</code> and parses <code>arcade_device_settings_v1</code> via a safe storage helper when no explicit overrides are passed. It returns a frozen snapshot with <code>allowShake</code>, <code>allowFlash</code>, <code>allowHitStop</code>, and <code>particleScale</code> (defaulting to <code>0.5</code> when reduced, with <code>scaleParticleCount</code> rounding to a non-negative integer). Downstream sessions consume the unified flag directly: <code>components/laser-loon/useLaserLoonSession.ts</code> clamps explosion particle counts to <code>clamp(Math.floor(count * 0.25), 1, 4)</code> and holds parallax backdrops still when <code>calmMotion</code> is active; <code>components/patty-drive-thru/BoothWorld.tsx</code> reads <code>calmMotion</code> from <code>useArcadeFx()</code>; and <code>components/retro-labyrinth/useRetroLabyrinthSession.ts</code> swaps moving dust particles for static markers through <code>stillParticles</code>. Backing all of these call sites with one 446-line integration suite in <code>__tests__/arcade-reduced-effects-policy.test.tsx</code> ensures that flipping either the OS media query or the persisted cabinet setting suppresses shake, flash, flicker shimmer, and heavy particles consistently across every session.</p>

<h2>Replacing ad-hoc pause callbacks with a multi-reason pause controller</h2>
<p>Motion sensitivity is only half of the control problem. The <a href="https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html">W3C WCAG 2.2 Understanding Success Criterion 2.2.2 (Pause, Stop, Hide)</a> addresses moving, blinking, scrolling, or auto-updating content: people with cognitive disabilities, attention deficits, or screen readers need a reliable way to pause movement and resume on their own terms. Pair that with the <a href="https://html.spec.whatwg.org/multipage/interaction.html#page-visibility">WHATWG HTML Living Standard section 6.2 on Page visibility</a>, which defines how documents transition between <code>visible</code> and <code>hidden</code> states when a user switches tabs, locks a phone, or minimizes a window.</p>
<p>Most interactive web apps start with a boolean <code>isPaused</code> state and an <code>onAutoPause</code> callback prop. That model works until two pause sources overlap. Imagine a player opens the in-app settings drawer (which pauses the simulation), switches to another browser tab (which fires <code>visibilitychange</code>), comes back to the tab, and closes the settings drawer. With a single boolean, closing the drawer flips <code>isPaused</code> back to <code>false</code> even though the tab was hidden while the player was away, or returning to the tab auto-resumes the simulation behind an open modal. Even worse, when five different games each ship their own tiny <code>auto-pause.ts</code> event bus, each one handles <code>blur</code>, orientation changes, and focus restoration slightly differently.</p>
<p>In PR #4403 (commit <code>981be25d</code>), I retired the old <code>onAutoPause</code> prop on <code>PlayCabinet</code> and deleted five separate per-game <code>auto-pause.ts</code> buses across <code>for-better-or-bulk</code>, <code>garmin-watch</code>, <code>patty-drive-thru</code>, <code>study-director-world</code>, and <code>trial-and-error</code>. In their place sits a single external store in <code>components/arcade/pause/pause-controller.ts</code> that models pause state as a set of active reasons:</p>

<pre><code class="language-typescript">export type PauseReason =
  | "user"
  | "hidden"
  | "blur"
  | "rotate"
  | "sheet"
  | "view-swap"
  | "setup";

export const RESUMABLE_REASONS: ReadonlySet&lt;PauseReason&gt; = new Set([
  "user",
  "hidden",
  "blur",
  "rotate",
  "view-swap",
]);

export const AUTOMATIC_REASONS: ReadonlySet&lt;PauseReason&gt; = new Set([
  "hidden",
  "blur",
  "rotate",
  "view-swap",
  "setup",
]);</code></pre>

<p>The rule is simple and strict: the cabinet stays paused whenever <code>reasons.size &gt; 0</code>. Adding a reason with <code>pause("hidden")</code> never overwrites <code>"setup"</code>. Calling <code>resume("setup")</code> when the setup sheet closes removes only <code>"setup"</code>; if <code>"hidden"</code> is still in the set, the run stays paused and the pause overlay remains visible. Calling <code>resume()</code> with no argument, which is what the explicit <code>Resume</code> button triggers, clears every reason in <code>RESUMABLE_REASONS</code> while leaving <code>"sheet"</code> and <code>"setup"</code> intact until their own UI closes. <code>onResume</code> listeners fire only on the transition where the final reason clears and <code>reasons.size</code> reaches zero.</p>
<p>Splitting the event sources from the state store keeps browser quirks isolated in two small hooks:</p>
<ul>
  <li><code>components/arcade/mobile/useCabinetAutoPause.ts</code> listens to <code>document</code> <code>visibilitychange</code> (firing when <code>document.visibilityState === "hidden"</code>) and <code>window</code> <code>pagehide</code>. It deliberately avoids <code>beforeunload</code> because iOS Safari does not fire <code>beforeunload</code> reliably during app switches or tab discards. Both <code>visibilitychange</code> to hidden and <code>pagehide</code> call <code>pause("hidden")</code> followed immediately by <code>onSuspend()</code>, giving the session its one synchronous moment to save state. Window <code>blur</code> is wired only when <code>pauseOnBlur</code> is true (touch cabinets, so a desktop visitor clicking a second monitor does not get interrupted unnecessarily). Rotation pauses are wired only for phone-class cabinets (<code>pauseOnRotate: touchImmersive &amp;&amp; phoneOrientation</code>) using <code>screen.orientation.addEventListener("change", ...)</code> when available and falling back to <code>window</code> <code>orientationchange</code> otherwise, never attaching both so one turn never fires two pauses.</li>
  <li><code>components/arcade/pause/useContextLossPause.ts</code> hooks into <code>createContextLossManager</code> for the active canvas and calls <code>controller.pause("hidden")</code> on WebGL or 2D context loss, so the simulation waits for explicit resumption rather than ticking against a dead or half-restored backing store.</li>
</ul>
<p><code>components/arcade/pause/CabinetPause.tsx</code> exposes the controller through <code>CabinetPauseProvider</code> and <code>useCabinetPause()</code> (backed by <code>useSyncExternalStore</code>), plus <code>useCabinetRunActive(running)</code> so wake locks only stay active during an unpaused real-time run. Outside a cabinet, such as in an isolated test render, <code>useCabinetPauseController()</code> returns a private fallback controller so sessions never crash when rendered alone.</p>
<p>The UI half matters just as much as the store. In <code>components/arcade/pause/PauseOverlay.tsx</code>, the overlay renders as a bottom sheet on phones and a centered modal dialog on larger screens, traps keyboard focus via <code>useFocusTrap</code> with <code>initialFocusRef</code> pointed straight at the <code>Resume</code> button, and tells the visitor why the simulation stopped by mapping the active reasons through a priority list: <code>Paused while the layout changed.</code> for <code>view-swap</code>, <code>Paused while the screen turned.</code> for <code>rotate</code>, <code>Paused while you were away.</code> for <code>hidden</code>, <code>Paused when the window lost focus.</code> for <code>blur</code>, and <code>Paused.</code> for a manual pause. Automatic pauses never auto-resume when the tab becomes visible again or the phone rotates back. Returning to a paused screen with focus sitting on <code>Resume</code> prevents the disorienting jump where a timer or moving obstacle hits you before you have even re-read the screen.</p>

<h2>Visibility loop guards, GPU memory caps, and phone performance budgets</h2>
<p>Even with a clean pause overlay, a real-time loop can still hurt motion-sensitive and mobile users if the underlying clock and rendering budgets are sloppy. Frame drops and sudden animation catch-up bursts after a background tab switch feel like jank to everyone, and they can trigger vestibular discomfort or missed inputs on touch devices. PR #4396 (commit <code>fe1db319</code>) paired runtime guards in the core loop and viewport helpers with automated bundle and frame-time ceilings.</p>
<p>First, the simulation loop in <code>lib/arcade/core/game-loop.ts</code> does not rely solely on React effects to stop ticking when a tab goes into the background. <code>ArcadeGameLoop</code> registers its own <code>visibilitychange</code> listener inside <code>start()</code> and removes it inside <code>stop()</code>:</p>

<pre><code class="language-typescript">private onVisibilityChange = (): void =&gt; {
  if (!this.running) return;
  if (this.isDocumentHidden()) {
    this.cancelFrame();
  } else if (!this.paused) {
    this.lastTimestamp = 0;
    this.scheduleFrame();
  }
};

public tick(deltaMs: number): void {
  if (!this.running || this.paused) return;

  const deltaSec = Math.max(0, deltaMs / 1000);
  this.accumulator += deltaSec;

  if (this.accumulator &gt; this.maxAccumulatorSec) {
    this.accumulator = this.maxAccumulatorSec;
  }

  while (this.accumulator &gt;= this.fixedDt) {
    this.engine.update(this.fixedDt);
    this.accumulator -= this.fixedDt;
  }

  const alpha = this.accumulator / this.fixedDt;
  const ctx = this.getContext();
  if (ctx) {
    this.engine.render(ctx, alpha);
  }
}</code></pre>

<p>Three details work together here. While <code>document.hidden</code> is true, <code>cancelFrame()</code> cancels the pending <code>requestAnimationFrame</code> handle so the tab does not queue stale callbacks. When visibility returns (if the loop was not already paused by the cabinet), resetting <code>lastTimestamp = 0</code> makes the next frame compute a zero delta instead of the wall-clock duration spent away. And if the main thread stalls during a heavy garbage-collection pause or OS notification, clamping <code>accumulator</code> to <code>maxAccumulatorSec</code> (default <code>0.25s</code>, roughly 15 fixed steps at 60 Hz) stops the classic spiral of death where each slow frame queues even more catch-up steps and produces a jarring burst of fast-forward motion.</p>
<p>Second, mobile browsers kill tabs aggressively when canvas backing stores exhaust GPU memory. Modern phones report a <code>devicePixelRatio</code> of 3, which means a full-screen canvas sized naively at native DPR allocates 9 physical pixels per CSS pixel, more than double the fill rate and VRAM of 2x for a difference most players cannot spot while elements are moving. In <code>lib/arcade/core/viewport.ts</code>, <code>MAX_CANVAS_DPR = 2</code> caps <code>computeCanvasResolution()</code> at 2x regardless of whether the phone reports DPR 3, and <code>releaseCanvas()</code> resets <code>canvas.width = 0</code> and <code>canvas.height = 0</code> on unmount so iOS WebKit and mobile Chromium reclaim backing-store memory promptly instead of waiting for garbage collection.</p>
<p>Third, runtime discipline degrades quickly unless CI enforces concrete ceilings. I wired three measurable budgets into the tooling layer so a heavy dependency or an unoptimized render pass fails early:</p>
<ul>
  <li>Phone chunk size ceiling in <code>lib/dx/bundle-guard.ts</code>: <code>DEFAULT_BUDGETS.maxPhoneViewChunkGzip</code> caps lazy-loaded phone view chunks discovered under <code>components/&lt;game&gt;/views/PhoneView</code> at <code>150 KB</code> gzip (compared to <code>350 KB</code> for general chunks), keeping mobile launch downloads small on throttled connections.</li>
  <li>Phone benchmark runner in <code>lib/dx/page-bench.ts</code>: <code>PHONE_DEVICE_PROFILE</code> emulates a <code>393x852</code> touch viewport at <code>deviceScaleFactor: 3</code> (matching a modern iPhone viewport while testing that our <code>MAX_CANVAS_DPR = 2</code> cap holds under a DPR 3 device), and <code>measureLaunchToFirstFrame(page)</code> clicks <code>Launch Cabinet</code>, waits for <code>[data-arcade-cabinet]</code> to become visible, waits two animation frames, and records elapsed launch-to-first-frame milliseconds.</li>
  <li>Frame pacing statistics in <code>__tests__/e2e/helpers/frame-stats.ts</code>: <code>FRAME_TIME_BUDGETS</code> sets a <code>20ms</code> p95 ceiling for standard 2D views (<code>defaultP95Ms: 20</code>) and a <code>40ms</code> p95 ceiling for heavy 3D views (<code>heavy3dP95Ms: 40</code>), while <code>DEFAULT_DROPPED_FRAME_THRESHOLD_MS = 25</code> flags any single <code>requestAnimationFrame</code> delta above 1.5x the 60 Hz budget as a dropped frame.</li>
</ul>

<pre><code class="language-typescript">export const DEFAULT_DROPPED_FRAME_THRESHOLD_MS = 25;

export const FRAME_TIME_BUDGETS = {
  defaultP95Ms: 20,
  heavy3dP95Ms: 40,
} as const;

export function computeFrameStats(
  deltasMs: readonly number[],
  droppedThresholdMs = DEFAULT_DROPPED_FRAME_THRESHOLD_MS
): FrameStats {
  const valid = deltasMs.filter(
    (delta) =&gt; Number.isFinite(delta) &amp;&amp; delta &gt;= 0
  );
  if (valid.length === 0) {
    return { samples: 0, p50: 0, p95: 0, droppedFrames: 0, droppedFrameRatio: 0 };
  }
  const sorted = [...valid].sort((a, b) =&gt; a - b);
  const mid = Math.floor(sorted.length / 2);
  const rawP50 =
    sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const p95Index = Math.min(
    sorted.length - 1,
    Math.ceil(0.95 * sorted.length) - 1
  );
  const droppedFrames = valid.filter((delta) =&gt; delta &gt; droppedThresholdMs).length;
  return {
    samples: valid.length,
    p50: Number(rawP50.toFixed(2)),
    p95: Number(sorted[p95Index].toFixed(2)),
    droppedFrames,
    droppedFrameRatio: Number((droppedFrames / valid.length).toFixed(4)),
  };
}</code></pre>

<p>Reporting <code>p50</code>, <code>p95</code>, and <code>droppedFrameRatio</code> instead of a plain average FPS catches the exact stutter patterns that make mobile interfaces feel uncomfortable. An average of 57 FPS can hide a 90ms spike every two seconds; a <code>20ms</code> p95 gate catches it immediately.</p>

<h2>Engineering trade-offs worth keeping explicit</h2>
<p>None of these choices are free, and it is better to name the friction directly than pretend every constraint lines up without cost:</p>
<ul>
  <li>Explicit resumption after brief blurs adds one tap. On a touch cabinet, accidentally brushing the notification shade triggers <code>blur</code> and opens the pause overlay, forcing the visitor to tap <code>Resume</code>. I chose that extra tap over silent auto-resume because a surprise restart after an OS interruption or screen rotation breaks user control far more severely than one predictable button press, especially when focus lands directly on <code>Resume</code>.</li>
  <li>Capping canvases at <code>MAX_CANVAS_DPR = 2</code> on DPR 3 phones trades a tiny amount of razor-edge hairline sharpness for a 55 percent reduction in backing-store pixel count. On a real phone running a 60 Hz loop, staying inside thermal and GPU memory limits beats chasing 3x subpixel edges that disappear the moment anything moves.</li>
  <li>Clamping <code>maxAccumulatorSec</code> to <code>0.25s</code> means simulation time falls behind wall-clock time during a severe stall rather than fast-forwarding. For interactive software, slowing down gracefully during a stall is much safer than teleporting objects across the screen in a sudden burst.</li>
  <li>Keeping <code>ReducedEffectsPolicy</code> separate from React hooks means two places know the <code>arcade_device_settings_v1</code> storage key, which adds a small synchronization surface. A shared test suite covering both the hook path and the React-free policy path catches any schema drift before it reaches users.</li>
</ul>
<p>If you are building real-time interfaces, simulators, or canvas tools for the browser, treating reduced motion, pause composition, and mobile frame pacing as one shared architecture pays off fast. Start with one merged <code>calmMotion</code> flag, model pauses as a set of reasons with explicit resumption, cancel animation frames on <code>document.hidden</code>, and put hard numbers on phone chunk size, DPR, and p95 frame time. For the adjacent rendering techniques underneath this layer, see <a href="/blog/offscreen-canvas-caching-object-pools-and-calm-motion-fx">offscreen canvas caches, bounded particle pools, and calm-motion FX</a>, and for how keyboard focus and modal isolation behave across the rest of the site, see <a href="/blog/wcag-2-2-overlay-stack-and-ci-gate">the zero-dependency WCAG 2.2 overlay stack</a> and <a href="/blog/schedule-grid-keyboard-reducers-and-wcag-target-geometry">pure keyboard reducers and WCAG 2.2 target geometry</a>.</p>
`.trim(),
};
