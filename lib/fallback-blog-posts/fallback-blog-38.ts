import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-38",
  slug: "unified-reduced-effects-pause-lifecycles-and-phone-budgets",
  title:
    "Unified Reduced-Effects Policies, Multi-Reason Pause Lifecycles, and Phone Frame Budgets",
  dek: "How to combine OS prefers-reduced-motion with an in-app override across React and canvas loops, coordinate automatic pauses without surprise resumption, and enforce mobile visibility, DPR, bundle, and p95 frame-time ceilings.",
  pillar: "accessibility-engineering",
  tags: "accessibility, wcag, prefers-reduced-motion, page-visibility, pause-lifecycle, mobile-performance, canvas, typescript",
  published: true,
  reading_time_minutes: 11,
  hero_image_url: null,
  created_at: new Date("2026-12-19T03:00:00.000Z"),
  updated_at: new Date("2026-12-30T19:15:00.000Z"),
  body: `
<p>Real-time browser software breaks accessibility in ways static web pages rarely hit. A document page waits patiently while you switch tabs, rotate your phone, or turn down motion in your operating system. An interactive canvas loop keeps ticking at 60 frames per second, fires screen shake and color flashes on every collision, burns GPU memory at 3x device pixel ratio, and tries to replay five seconds of missed physics the instant you come back from answering a text message.</p>

<p>Earlier posts in this pillar covered <a href="/blog/wcag-2-2-overlay-stack-and-ci-gate">coordinating Escape dismissal, inert backgrounds, and focus traps across overlays</a> and <a href="/blog/keyboard-and-svg-accessibility-in-interactive-web-tools">keeping keyboard focus intact across interactive SVGs and directional canvases</a>. In the browser graphics pillar, <a href="/blog/offscreen-canvas-caching-object-pools-and-calm-motion-fx">an earlier rendering post</a> walked through offscreen bitmap caches, bounded particle pools, vector glyph replacement, and shake clamping. That rendering article focused on frame-level draw cost and garbage collection. Here I cover the accessibility and lifecycle layer sitting above the renderer in the live <a href="/arcade">browser arcade</a>: unifying OS and in-app reduced-effects preferences across UI and pure canvas engines, replacing ad-hoc pause callbacks with a composable multi-reason pause controller, and keeping mobile frame pacing and tab-return behavior bounded on constrained phones.</p>

<h2>Unifying OS reduced motion with an in-app reduced-effects override</h2>

<p>The <a href="https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html">W3C WCAG 2.2 Understanding Success Criterion 2.3.3 (Animation from Interactions)</a> notes that motion triggered by interaction can make people physically ill, and asks teams to let users disable non-essential motion animations. The <a href="https://www.w3.org/TR/mediaqueries-5/#prefers-reduced-motion">W3C CSS Media Queries Level 5 specification for prefers-reduced-motion</a> gives browsers a discrete media feature (no-preference or reduce) to expose the operating system preference.</p>

<p>Relying on the OS media query alone leaves a real gap in practice. Plenty of people leave OS animations enabled for everyday desktop navigation while wanting to turn off screen shake, CRT shimmer, and full-screen flashes inside a fast-moving browser game or interactive simulator. Conversely, someone who enables reduced motion at the OS level should never have to hunt for a second checkbox inside every app they open. You need both inputs merged into one boolean truth, and every layer of the app has to read that same truth.</p>

<p>When I audited the interactive cabinets in the <a href="/arcade">arcade</a>, I found the classic drift pattern. The host cabinet checked the OS media query, a settings sheet persisted an in-app reduced-effects toggle in local storage, a puzzle board kept its own media query hook, and individual canvas sessions read only one of those two signals. Toggling Reduced Effects in the cabinet menu silenced some effects while leaving CRT phosphor shimmer or particle bursts running in another view.</p>

<p>To align the whole stack with SC 2.3.3, I consolidated the boolean at the cabinet boundary and published it through shared cabinet setup context so downstream hooks never have to guess which preference wins. Whenever either the OS media query or the persisted in-app toggle is active, a single calm-motion flag enforces three concrete gates across the feedback layer:</p>

<ol>
  <li>Animated CRT phosphor shimmer is stripped off while keeping static scanline styling intact if the visitor chose a retro display preset.</li>
  <li>Screen shake exits early whenever effects are disabled, whenever the scaled offset drops below half a pixel, whenever calm motion is active, or whenever the viewport width is narrower than 768 CSS pixels.</li>
  <li>Full-screen flash overlays apply the same calm-motion and 768-pixel viewport floor before touching the Web Animations API.</li>
</ol>

<p>That 768-pixel viewport floor is deliberate. On a phone screen held close to the face, even a 4-pixel stage shake or a 160-millisecond white flash fills a much larger fraction of the visual field than on a desktop monitor, and touch users are already holding the viewport in their hands. For board animations, subscribing to both the reduced-motion media query and narrow-viewport thresholds (defaulting to calm motion during server rendering to prevent hydration flashes) lets card lifts, splits, and settle transitions jump straight to their end state.</p>

<p>UI hooks only reach component trees. Physics engines, particle spawners, and pure canvas renderers often live in plain TypeScript modules that should never import UI framework utilities. A small, framework-free reduced-effects policy evaluates the OS media query and the persisted device setting directly and returns an immutable snapshot describing whether shake, flash, and hit-stop are permitted alongside a clamped particle scale (defaulting to 0.5 when reduced). Individual sessions read that unified snapshot to cut explosion particles down to a handful of calm sparks, freeze parallax backdrops, or swap drifting dust particles for static markers. Backing both the UI hook path and the framework-free policy path with one shared integration test suite guarantees that flipping either signal suppresses shake, flash, flicker shimmer, and heavy particles consistently across every session.</p>

<h2>Replacing ad-hoc pause callbacks with a multi-reason pause controller</h2>

<p>Motion sensitivity is only half of the control problem. The <a href="https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html">W3C WCAG 2.2 Understanding Success Criterion 2.2.2 (Pause, Stop, Hide)</a> addresses moving, blinking, scrolling, or auto-updating content: people with cognitive disabilities, attention deficits, or screen readers need a reliable way to pause movement and resume on their own terms. Pair that with the <a href="https://html.spec.whatwg.org/multipage/interaction.html#page-visibility">WHATWG HTML Living Standard section 6.2 on Page visibility</a>, which defines how documents transition between visible and hidden states when a user switches tabs, locks a phone, or minimizes a window.</p>

<p>Most interactive web apps start with a single paused boolean and an auto-pause callback prop. That model works until two pause sources overlap. Imagine a visitor opens the in-app settings drawer (which pauses the simulation), switches to another browser tab (which fires a visibility change), comes back to the tab, and closes the settings drawer. With a single boolean, closing the drawer flips the paused state back to false even though the tab was hidden while the visitor was away, or returning to the tab auto-resumes the simulation behind an open modal. Even worse, when five different games each ship their own tiny auto-pause event bus, each one handles window blur, screen rotation, and focus restoration slightly differently.</p>

<p>Replacing those per-game buses with a single external pause controller fixes the composition bug cleanly. Instead of a boolean, the controller stores a set of active pause reasons: manual user pause, hidden tab, window blur, screen rotation, open bottom sheet, layout swap, and setup modal. Reasons split into two overlapping categories: resumable reasons that an explicit Resume button can clear (user, hidden, blur, rotate, and view swap) and automatic reasons triggered by the environment rather than a manual button press.</p>

<p>The invariant is simple and strict: the simulation stays paused whenever the active reason set is non-empty. Adding a hidden-tab reason never overwrites an open setup modal. Removing the setup reason when the modal closes leaves the run paused if the hidden-tab reason is still present. Clicking the explicit Resume button clears every resumable reason while leaving open sheets or setup modals intact until their own UI closes. Resume listeners fire only on the exact transition where the final reason clears and the set becomes empty.</p>

<p>Splitting browser event sources from the state store keeps platform quirks isolated:</p>

<ul>
  <li>Visibility and page-hide listeners fire on hidden visibility transitions and page-hide events, deliberately avoiding the legacy beforeunload event because mobile Safari does not fire beforeunload reliably during app switches or tab discards. Both transitions add the hidden reason and immediately run a synchronous suspend callback so the session gets its one reliable moment to save state.</li>
  <li>Window blur pauses are enabled only on touch cabinets, so a desktop visitor clicking a second monitor does not get interrupted unnecessarily.</li>
  <li>Rotation pauses are enabled only for phone-class layouts, listening to the modern screen orientation change API when available and falling back to the legacy window orientation event otherwise, never attaching both so one turn never fires two pauses.</li>
  <li>Canvas context-loss listeners hook into WebGL and 2D context-loss events and add the hidden pause reason so the simulation waits for explicit resumption rather than ticking against a dead or half-restored backing store.</li>
</ul>

<p>Exposing the controller through a shared external store also lets screen wake locks stay active strictly during an unpaused real-time run, and providing a private fallback controller when a session renders standalone keeps isolated previews and unit tests working without a cabinet wrapper.</p>

<p>The user interface half matters just as much as the store. The pause overlay renders as a bottom sheet on phones and a centered modal dialog on larger screens, traps keyboard focus with initial focus landing straight on the Resume button, and explains why the simulation stopped using a clear priority order: layout changed, screen turned, away from the tab, window lost focus, or manual pause. Automatic pauses never auto-resume when the tab becomes visible again or the phone rotates back. Returning to a paused screen with focus sitting on Resume prevents the disorienting jump where a timer or moving obstacle hits you before you have even re-read the screen.</p>

<h2>Visibility loop guards, GPU memory caps, and phone performance budgets</h2>

<p>Even with a clean pause overlay, a real-time loop can still hurt motion-sensitive and mobile users if the underlying clock and rendering budgets are sloppy. Frame drops and sudden animation catch-up bursts after a background tab switch feel like jank to everyone, and they can trigger vestibular discomfort or missed inputs on touch devices.</p>

<p>First, the core simulation loop should not rely solely on UI framework effects to stop ticking when a tab goes into the background. Registering a visibility listener directly inside the loop lets three safeguards work together. While the document is hidden, the loop cancels any pending animation frame handle so the tab does not queue stale callbacks. When visibility returns (if the loop was not already paused by the cabinet), resetting the previous frame timestamp makes the next frame compute a zero delta instead of the wall-clock duration spent away. And if the main thread stalls during a heavy garbage-collection pause or OS notification, clamping the fixed-timestep accumulator to 0.25 seconds (roughly 15 fixed steps at 60 Hz) stops the classic spiral of death where each slow frame queues even more catch-up steps and produces a jarring burst of fast-forward motion.</p>

<p>Second, mobile browsers kill tabs aggressively when canvas backing stores exhaust GPU memory. Modern phones report a device pixel ratio of 3, which means a full-screen canvas sized naively at native DPR allocates 9 physical pixels per CSS pixel, more than double the fill rate and VRAM of 2x for a difference most visitors cannot spot while elements are moving. Capping canvas resolution at 2x DPR regardless of whether the phone reports 3x, and explicitly resetting canvas width and height to zero on unmount, lets mobile WebKit and Chromium reclaim backing-store memory promptly instead of waiting for garbage collection.</p>

<p>Third, runtime discipline degrades quickly unless automated checks enforce concrete ceilings:</p>

<ul>
  <li>Phone chunk size ceiling: lazy-loaded mobile view chunks carry a strict 150 KB gzip budget (compared to 350 KB for general chunks), keeping mobile launch downloads small on throttled cellular connections.</li>
  <li>Emulated phone launch benchmarks: automated browser benchmarks emulate a 393 by 852 touch viewport at a 3x scale factor (verifying that the 2x canvas DPR cap holds on a 3x device) and measure elapsed launch-to-first-frame time across two painted animation frames.</li>
  <li>Percentile frame pacing statistics: frame-time gates enforce a 20 ms p95 ceiling for standard 2D views and a 40 ms p95 ceiling for heavy 3D views, while flagging any single animation-frame delta above 25 ms (1.5x the 60 Hz budget) as a dropped frame.</li>
</ul>

<p>Reporting p50, p95, and dropped-frame ratio instead of a plain average FPS catches the exact stutter patterns that make mobile interfaces feel uncomfortable. An average of 57 FPS can hide a 90 ms spike every two seconds. A 20 ms p95 gate catches it immediately.</p>

<h2>Engineering trade-offs worth keeping explicit</h2>

<p>None of these choices are free, and it is better to name the friction directly than pretend every constraint lines up without cost:</p>

<ul>
  <li>Explicit resumption after brief blurs adds one tap. On a touch cabinet, accidentally brushing the notification shade triggers a blur event and opens the pause overlay, forcing the visitor to tap Resume. I chose that extra tap over silent auto-resume because a surprise restart after an OS interruption or screen rotation breaks user control far more severely than one predictable button press, especially when focus lands directly on Resume.</li>
  <li>Capping canvases at 2x DPR on 3x phones trades a tiny amount of razor-edge hairline sharpness for a 55 percent reduction in backing-store pixel count. On a real phone running a 60 Hz loop, staying inside thermal and GPU memory limits beats chasing 3x subpixel edges that disappear the moment anything moves.</li>
  <li>Clamping the fixed-timestep accumulator to 0.25 seconds means simulation time falls behind wall-clock time during a severe stall rather than fast-forwarding. For interactive software, slowing down gracefully during a stall is much safer than teleporting objects across the screen in a sudden burst.</li>
  <li>Keeping a framework-free reduced-effects policy alongside UI hooks means two layers read the same persisted settings key, which adds a small synchronization surface. A shared integration suite covering both paths catches any schema drift before it reaches users.</li>
</ul>

<p>If you are building real-time interfaces, simulators, or canvas tools for the browser, treating reduced motion, pause composition, and mobile frame pacing as one shared architecture pays off fast. Start with one merged calm-motion flag, model pauses as a set of reasons with explicit resumption, cancel animation frames whenever the document is hidden, and put hard numbers on phone chunk size, DPR, and p95 frame time. For the adjacent rendering techniques underneath this layer, see <a href="/blog/offscreen-canvas-caching-object-pools-and-calm-motion-fx">offscreen canvas caches, bounded particle pools, and calm-motion FX</a>, and for how keyboard focus and modal isolation behave across the rest of the site, see <a href="/blog/wcag-2-2-overlay-stack-and-ci-gate">the zero-dependency WCAG 2.2 overlay stack</a> and <a href="/blog/schedule-grid-keyboard-reducers-and-wcag-target-geometry">pure keyboard reducers and WCAG 2.2 target geometry</a>.</p>
`.trim(),
};
