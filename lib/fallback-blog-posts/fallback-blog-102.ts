import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-102",
  slug: "gamepad-input-modality-lazy-hotplug-pause-and-visibility-gated-polling",
  title:
    "Browser Gamepad Input Modality, Lazy Hotplug Pause, and Visibility-Gated Polling",
  dek: "How polled W3C Gamepad snapshots become a first-class input modality with visibility-gated animation frames, zero-overhead hotplug pause listeners, WCAG 2.2 status announcements, and action-derived control hints.",
  pillar: "browser-graphics-engineering",
  tags: "browser-graphics, gamepad-api, input-modality, page-visibility, wcag, accessibility, react, typescript, arcade",
  published: true,
  reading_time_minutes: 12,
  hero_image_url: null,
  created_at: new Date("2026-12-29T18:00:00.000Z"),
  updated_at: new Date("2026-12-31T20:45:00.000Z"),
  body: `
<p>Adding controller support to a browser game looks simple on paper until you wire it beside keyboard, mouse, and touch controls inside the same interactive shell. Keyboards and pointers push discrete DOM events whenever the player acts. The <a href="https://www.w3.org/TR/gamepad/">W3C Gamepad API</a> works the opposite way: your code has to poll a synchronous snapshot of connected controllers on every frame, while the browser only emits discrete events when a device connects or disconnects.</p>

<p>In an earlier post on <a href="/blog/arcade-input-pointer-capture-and-monotonic-game-clocks">shared action maps, pointer capture, and monotonic game clocks</a>, I covered how the twelve games in the <a href="/arcade">Arcade</a> share declarative action bindings, resolve physical keys against layout-specific letters, isolate touch pointer capture, and keep timers monotonic across overlays. That architecture stopped right before controller play became a full input modality. You could bind a gamepad button in an action table, yet the cabinet still displayed keyboard prompts, left on-screen touch buttons visible on tablets, kept polling when a tab went to the background, and let a player lose a run in real time if a USB cable slipped loose.</p>

<p>Turning polled snapshots into a native-feeling input mode without taxing keyboard or mouse sessions takes six coordinated layers across the shared cabinet shell and individual games:</p>

<table>
  <thead>
    <tr>
      <th>Architecture layer</th>
      <th>Failure mode addressed</th>
      <th>Operational invariant</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Snapshot bridge and policy guard</td>
      <td>Missing browser APIs or strict Permissions Policy headers throwing errors on every frame, or button releases flipping UI mode.</td>
      <td>Defensive snapshot wrapper returning an empty list on error, plus one synthetic window event dispatched only on active press or hold phases.</td>
    </tr>
    <tr>
      <td>Visibility-gated polling and dead zones</td>
      <td>Wasted background CPU frames, minor stick drift triggering movement, and stuck repeats after tab switches.</td>
      <td>Animation-frame loop gated on enabled state, bound actions, connected pads, and Page Visibility, paired with a 0.2 radial dead zone and release-safe repeat suppression.</td>
    </tr>
    <tr>
      <td>Lazy hotplug pause and live announcements</td>
      <td>Sleeping Bluetooth pads interrupting keyboard sessions, or global keyboard listeners taxing non-gamepad players.</td>
      <td>Single active-use flag attaching capture-phase pointer and keyboard release listeners only while a controller is active, paired with WCAG 2.2 polite status announcements.</td>
    </tr>
    <tr>
      <td>Multi-reason pause integration</td>
      <td>Scattered boolean pause flags racing when disconnects overlap with tab blur or open sheets.</td>
      <td>Gamepad disconnect registered as an automatic, player-resumable pause reason with explicit overlay copy and no accidental auto-resume on reconnect.</td>
    </tr>
    <tr>
      <td>Modality store, touch hiding, and hints</td>
      <td>Stale keyboard HUD labels and obstructive touch buttons remaining onscreen during controller play.</td>
      <td>Shared external input-modality store hiding touch controls without losing first-tap hit targets, while deriving HUD prompts directly from declarative action maps.</td>
    </tr>
    <tr>
      <td>Deterministic hardware-free tests</td>
      <td>Gamepad regressions slipping into production because developers rarely keep physical pads attached during refactors.</td>
      <td>Stubbed animation-frame queues and mocked 16-button Standard Gamepad snapshots verifying dead zones, hidden-tab halts, hotplug pause, and full gameplay.</td>
    </tr>
  </tbody>
</table>

<h2>1. Bridging snapshot polling to UI consumers with a narrow event</h2>

<p>Section 12.1 of the <a href="https://www.w3.org/TR/gamepad/">W3C Gamepad API</a> defines snapshot reading as a synchronous method returning a sequence of nullable gamepad objects. Section 20 integrates the API with Permissions Policy under the gamepad policy-controlled feature, meaning a call inside a restricted iframe or under a locked-down response header can throw a security error. On top of that, the browser provides no native gamepad-input event that HUD components or overlays can subscribe to.</p>

<p>Exposing raw polling loops directly to every HUD widget and pause overlay would scatter timing logic across the tree. Instead, the shared action-input adapter sits at the boundary and emits one narrow synthetic window event whenever a bound gamepad action activates. Before starting any loop, the adapter checks whether the active game's action map even declares gamepad bindings, and wraps snapshot retrieval inside a defensive reader that guards server rendering, missing browser methods, and Permissions Policy rejections by returning an empty list. A restricted environment degrades cleanly to zero polling instead of throwing exceptions every 16 milliseconds.</p>

<p>One subtle filter inside event delivery prevents mode-thrashing bugs: the adapter only dispatches the synthetic gamepad-input event when the input source is a gamepad and the phase is not a button release. Filtering out release phases matters in real play. If a player lets go of a controller trigger while reaching for the keyboard, or if a held action releases automatically during window blur, that trailing release must not flip the interface back into gamepad mode.</p>

<h2>2. Visibility-gated frame polling, radial dead zones, and repeat cadence</h2>

<p>Running an unconditional animation-frame loop on every mounted game wastes CPU cycles whenever no controller is plugged in, when the current game has no gamepad bindings, or when the player switches to another browser tab. The <a href="https://html.spec.whatwg.org/multipage/interaction.html#page-visibility">WHATWG HTML Living Standard for Page Visibility</a> defines document visibility state (visible versus hidden) and the visibility-change event specifically so interactive pages can halt work while hidden and resume cleanly when visible.</p>

<p>Tying the gamepad polling loop to three gates (component enabled state, presence of gamepad bindings, and visible document state) handles every lifecycle edge cleanly:</p>

<ul>
  <li>On mount, the adapter checks for already-connected controllers and starts the animation-frame loop only if at least one active pad is present, while also listening for controller connection events so a newly plugged-in pad wakes the loop immediately.</li>
  <li>When the tab becomes hidden, the visibility listener immediately releases all held buttons and analog axes back to neutral, and any already-queued animation frame checks document visibility on entry and exits without scheduling another frame.</li>
  <li>When the player returns to the tab, the visibility listener checks whether a connected controller is still present and restarts the frame loop only if needed.</li>
  <li>If the last controller disconnects mid-session, the next frame observes zero connected pads and stops scheduling frames automatically until a fresh connection event arrives (Section 16 of the W3C Gamepad API).</li>
</ul>

<p>Inside each polled frame, the shared input controller translates raw button arrays and analog axes into discrete action edges and two-dimensional movement vectors using five explicit tuning invariants shared across every game:</p>

<ul>
  <li>A radial stick dead zone of 0.2 computed via Euclidean distance from center ensures minor analog drift never moves the player avatar or flips the active input modality.</li>
  <li>An analog-to-digital axis button threshold of 0.5 defines how far a stick axis must travel in its bound direction before registering as a digital press.</li>
  <li>A 300-millisecond initial repeat delay followed by a 100-millisecond repeat interval drives predictable held-button repeats using the monotonic high-resolution timestamp passed into each poll tick.</li>
  <li>Canonical Standard Gamepad D-pad button indices (12 for up, 13 for down, 14 for left, and 15 for right, per Section 14 of the W3C Gamepad API) combine additively with analog stick axes, clamped to the unit range and rounded to two decimal places before checking whether the vector changed.</li>
  <li>When focus blurs or the tab hides, releasing active inputs suppresses repeat scheduling for any still-held button until the player physically releases and presses it again, eliminating phantom presses upon returning to the tab.</li>
</ul>

<h2>3. Lazy hotplug pause and WCAG 2.2 status announcements</h2>

<p>A USB cable can pull loose, or a wireless controller can enter sleep mode, right in the middle of an action sequence. Pausing unconditionally on every disconnect event (Section 17 of the W3C Gamepad API) creates its own frustration: if a player paired a controller earlier, set it on the desk, and has been playing with the keyboard, a sleeping controller should not interrupt their run. At the same time, keyboard and mouse players should not pay for global capture-phase input listeners on every keypress and click just in case a controller might connect later.</p>

<p>A single mutable active-use flag with lazy listener attachment solves both sides cleanly. Before the game cabinet launches, the hotplug hook attaches zero listeners so index previews stay quiet. Once launched, a keyboard or mouse player only has idle listeners waiting for synthetic gamepad input, connect, and disconnect events. The first time a bound gamepad control fires, the hook marks the controller active and attaches capture-phase pointer and keyboard listeners. The moment the player touches the keyboard, mouse, or touchscreen, those capture-phase listeners flip the active flag back to false and immediately detach themselves. When a disconnect event arrives, the hook pauses the game only if the controller was actively in use, then releases the flag and cleans up.</p>

<p>Status feedback follows <a href="https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html">W3C WCAG 2.2 Understanding Success Criterion 4.1.3 for Status Messages</a>. Connecting or unplugging hardware is a meaningful status change that assistive technology users need to hear without having focus yanked away from the canvas or controls. Routing hotplug updates through the site's polite live region announces three distinct messages: controller connected, controller disconnected (when idle), and controller disconnected with the game paused (when active).</p>

<h2>4. Wiring gamepad disconnect into a multi-reason pause controller</h2>

<p>Managing pause state as a set of active reasons instead of a single boolean makes hardware disconnects straightforward to integrate across twelve games. Gamepad disconnect joins the shared pause-reason union alongside user pause, hidden tab, window blur, device rotation, open drawers, view swaps, and setup overlays. Registering it in both the automatic-reasons set (pauses triggered by the cabinet rather than the player) and the resumable-reasons set (causes cleared when the player explicitly selects Resume) requires zero per-game boilerplate.</p>

<p>Inside the pause overlay, disconnect copy sits high in display priority right after view swaps and orientation locks, ahead of generic tab-blur or manual pause text. One deliberate behavioral rule follows from treating disconnect as an automatic resumable pause: plugging the cable back in never auto-resumes the game. The simulation stays safely paused on the overlay until the player explicitly selects Resume, preventing a player fumbling a connector from unpausing straight into a hazard before their hands are back on the grips.</p>

<h2>5. Modality switching, focus-safe touch hiding, and action-derived hints</h2>

<p>Detecting controller input is only half of a polished user experience. Once a player presses a bound button or pushes a stick past the dead zone, the HUD should stop telling them to press WASD or Space, and a tablet or phone with a paired controller should clear on-screen touch buttons out of the viewport.</p>

<p>A shared external input-modality store keeps every subscriber synchronized without prop drilling. On the server it defaults to mouse mode. On the client it seeds from a coarse-pointer media query (touch for coarse pointers, mouse otherwise) and attaches three window listeners only while at least one component subscribes: capture-phase pointer events distinguishing touch, pen, and mouse, capture-phase keyboard events ignoring standalone modifier keys and typing inside text fields, and the synthetic gamepad-input event.</p>

<p>Because the touch-controls gate considers itself active only during touch or pen modality, switching to gamepad hides on-screen touch buttons through the exact same path already built for hardware keyboards. Crucially, the gate neither unmounts its children nor applies the HTML inert attribute, because either choice would swallow the player's first finger tap if they reach back for the touchscreen. Instead, it hides the controls visually at zero opacity, marks them hidden from assistive technology, saves each focusable child's original tabindex before setting it to minus one, blurs any focused child inside the gate, and observes DOM mutations while hidden so dynamically swapped buttons cannot leak back into the Tab order.</p>

<p>For player-facing copy, the control-hint hook reads the current modality and returns gamepad phrasing whenever controller mode is active and a gamepad phrase exists, falling back cleanly to desktop copy otherwise. Inside games such as Retro Labyrinth, hotbar badges, special-ability prompts, confirmation cards, and footer legends derive their controller labels directly from the declarative action map. Pressing a face button immediately switches hotbar numbers 1 through 5 to X, Y, LB, RB, and LT, switches the EMP prompt from SPACE to A, and updates the footer legend from keyboard keys to D-pad and stick labels. One keypress on the keyboard switches every label back instantly, and because labels come straight from the action definitions, HUD copy cannot drift from actual bindings.</p>

<h2>6. Deterministic hardware-free testing and honest trade-offs</h2>

<p>Gamepad bugs linger in browser applications because few engineers keep a controller plugged into their workstation during routine refactors. Replacing physical hardware with deterministic DOM tests catches regressions on every commit. By stubbing animation-frame scheduling with an explicit in-memory callback queue, mocking snapshot arrays, and spying on document visibility state, unit suites verify six core contracts: bound presses flipping modality and control hints, sub-deadzone stick drift at 0.08 and negative 0.05 staying ignored while full deflection switches modality, clean desktop fallback for prompts without gamepad phrasing, touch controls transitioning from shown to hidden, polling halting when disabled or hidden and resuming on visibility change, and hotplug pausing only on active disconnects after cabinet launch. A full-game integration suite mounts Retro Labyrinth with a 16-button Standard Gamepad double and verifies D-pad movement, tool firing with ammo decrement, pause and resume via Start, and live footer switching.</p>

<p>Every architectural decision in this stack carries concrete trade-offs worth keeping visible:</p>

<ul>
  <li>Tracking active controller use with a single boolean does not distinguish between two simultaneously connected pads. If a player is actively using Pad 0 and an idle Pad 1 disconnects, the cabinet pauses. For single-player arcade cabinets, erring on the side of one extra resumable pause beats threading controller indices through every handler, whereas local multiplayer games would need per-pad index tracking inside the synthetic input event.</li>
  <li>Action-map button labels assume the W3C Standard Gamepad layout with Xbox-style face names (A, B, X, Y, LB, RB, LT, Start). PlayStation DualSense and Nintendo Switch Pro controllers still map accurately onto the canonical Section 14 indices, yet their physical face glyphs differ. Parsing vendor strings from gamepad identifiers is brittle across operating system drivers and Bluetooth stacks, so sticking to one canonical label set trades platform glyph localization for predictable, drift-free hints.</li>
  <li>Polling snapshots once per animation frame aligns input sampling with rendering and avoids waking hidden tabs, at the cost of potentially missing ultra-brief taps that both press and release completely between two 60 Hz frames.</li>
  <li>Keeping hidden touch controls mounted at zero opacity with a mutation observer preserves first-tap hit-target continuity when switching back from controller to touchscreen, at the cost of retaining those DOM nodes in memory while hidden.</li>
</ul>

<p>Keeping the Gamepad API's polling model sealed inside one adapter prevents snapshot loops from leaking into UI components. One narrow synthetic event coordinates both modality switching and lazy hotplug pause, Page Visibility halts background work cleanly, and declarative action maps stay the single source of truth for bindings and HUD copy.</p>

<h2>References</h2>

<ul>
  <li><a href="https://www.w3.org/TR/gamepad/">W3C Gamepad API</a> (W3C Working Draft specification for snapshot polling in Section 12.1, Standard Gamepad canonical button and axis remapping in Section 14, connection and disconnection events in Sections 16 and 17, and Permissions Policy integration in Section 20).</li>
  <li><a href="https://html.spec.whatwg.org/multipage/interaction.html#page-visibility">WHATWG HTML Living Standard: Page Visibility</a> (normative specification for document visibility state and visibility-change events used to halt and resume frame polling).</li>
  <li><a href="https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html">W3C WCAG 2.2 Understanding Success Criterion 4.1.3: Status Messages</a> (accessibility guidance for announcing status updates such as controller connection, disconnection, and automatic pause via live regions without moving focus).</li>
  <li><a href="/blog/arcade-input-pointer-capture-and-monotonic-game-clocks">One input layer, pointer capture, and a monotonic clock across twelve browser games</a> (earlier post in this pillar covering declarative action maps, keyboard layout resolution, pointer capture, and monotonic simulation clocks).</li>
</ul>
`.trim(),
};
