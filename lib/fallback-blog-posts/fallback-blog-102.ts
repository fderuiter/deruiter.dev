import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-102",
  slug: "gamepad-input-modality-lazy-hotplug-pause-and-visibility-gated-polling",
  title:
    "Browser gamepad input modality, lazy hotplug pause, and visibility-gated polling",
  dek: "How PR #4563 (commit a5ab87121) turns polled W3C Gamepad snapshots into a first-class input modality with visibility-gated animation frames, zero-overhead hotplug pause listeners, WCAG 2.2 status announcements, and action-derived control hints.",
  pillar: "browser-graphics-engineering",
  tags: "browser-graphics, gamepad-api, input-modality, page-visibility, wcag, accessibility, react, typescript, arcade",
  published: true,
  reading_time_minutes: 13,
  hero_image_url: null,
  created_at: new Date("2026-12-29T18:00:00.000Z"),
  updated_at: new Date("2026-12-29T18:00:00.000Z"),
  body: `
<p>Adding controller support to a browser game looks simple on paper until you wire it next to keyboard, mouse, and touch controls in the same shell. Keyboards and pointers push discrete DOM events whenever the player acts. The <a href="https://www.w3.org/TR/gamepad/">W3C Gamepad API</a> (Working Draft, 19 November 2026) works the opposite way: <code>navigator.getGamepads()</code> returns a synchronous snapshot of connected controllers when your code asks for it, and the browser only fires events when a device connects or disconnects.</p>
<p>In an earlier post on <a href="/blog/arcade-input-pointer-capture-and-monotonic-game-clocks">shared action maps, pointer capture, and monotonic game clocks</a>, I covered how the twelve arcade games share declarative bindings in <code>lib/arcade/input/actions.ts</code>, resolve physical keys against layout-specific letters, isolate touch pointer capture, and keep boss timers monotonic across overlays. That post stopped right before controller play became a full input modality. You could map a button in an action table, yet the cabinet still showed keyboard prompts, left on-screen touch controls visible on tablets, kept polling when a tab went to the background, and let a player die in real time if a USB cable slipped out.</p>
<p>In PR #4563 (commit <code>a5ab87121</code>), I shipped the complete gamepad lifecycle across the shared arcade shell and Retro Labyrinth. Six layers work together so controller play behaves like a native input mode without taxing keyboard or mouse sessions:</p>

<table>
  <thead>
    <tr>
      <th>Layer</th>
      <th>Primary files on <code>main</code></th>
      <th>Core symbols and behavior</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Snapshot bridge and policy guard</td>
      <td><code>lib/arcade/input/react.tsx</code></td>
      <td><code>GAMEPAD_INPUT_EVENT</code> (<code>arcade:gamepad-input</code>), <code>hasGamepadBindings</code>, <code>readGamepads</code> Permissions Policy catch</td>
    </tr>
    <tr>
      <td>Visibility-gated polling and dead zones</td>
      <td><code>lib/arcade/input/react.tsx</code>, <code>lib/arcade/input/controller.ts</code></td>
      <td><code>document.visibilityState</code> halt, <code>visibilitychange</code> restart, <code>STICK_DEADZONE</code> (<code>0.2</code>), <code>AXIS_BUTTON_THRESHOLD</code> (<code>0.5</code>), repeat timings, <code>DPAD</code> 12 to 15</td>
    </tr>
    <tr>
      <td>Lazy hotplug pause and announcements</td>
      <td><code>components/arcade/mobile/useGamepadHotplug.ts</code></td>
      <td><code>inUse</code> tracking, lazy capture-phase <code>pointerdown</code> and <code>keydown</code> listeners, pause-on-unplug, WCAG 2.2 live-region strings</td>
    </tr>
    <tr>
      <td>Automatic resumable pause state</td>
      <td><code>components/arcade/pause/pause-controller.ts</code>, <code>PauseOverlay.tsx</code>, <code>PlayCabinet.tsx</code></td>
      <td><code>"gamepad"</code> in <code>PauseReason</code>, <code>RESUMABLE_REASONS</code>, and <code>AUTOMATIC_REASONS</code>, overlay reason copy, cabinet wiring</td>
    </tr>
    <tr>
      <td>Modality store, touch hiding, and hints</td>
      <td><code>components/arcade/mobile/input-modality.ts</code>, <code>TouchControlsGate.tsx</code>, <code>components/retro-labyrinth/control-hints.ts</code></td>
      <td><code>useInputModality</code> external store, focus-safe opacity hiding, action-derived hotbar, EMP, and footer labels</td>
    </tr>
    <tr>
      <td>Deterministic test contracts</td>
      <td><code>__tests__/arcade-input-gamepad.test.tsx</code>, <code>__tests__/retro-labyrinth-gamepad.test.tsx</code></td>
      <td>Stubbed rAF queue, dead-zone filtering, hidden-page halt, active vs idle unplug, and Retro Labyrinth hint switching</td>
    </tr>
  </tbody>
</table>

<h2>1. Bridging snapshot polling to DOM consumers with a narrow event</h2>
<p>Section 12.1 of the <a href="https://www.w3.org/TR/gamepad/">W3C Gamepad API</a> defines <code>navigator.getGamepads()</code> as a snapshot method that returns a sequence of <code>Gamepad?</code> objects. Section 20 integrates the API with Permissions Policy under the <code>gamepad</code> policy-controlled feature, which means calling <code>navigator.getGamepads()</code> inside a restricted iframe or under a strict header can throw a <code>SecurityError</code>. On top of that, there is no browser-level <code>gamepadinput</code> event for UI components to subscribe to.</p>
<p>Rather than exposing raw polling loops to every HUD element and overlay, <code>lib/arcade/input/react.tsx</code> (lines 58 to 79) establishes a narrow bridge inside <code>useActionInput</code>. It exports a single synthetic event name, <code>GAMEPAD_INPUT_EVENT</code> (<code>"arcade:gamepad-input"</code>), checks whether the active action map even declares any gamepad bindings via <code>hasGamepadBindings</code>, and wraps <code>navigator.getGamepads()</code> in a defensive <code>readGamepads</code> helper:</p>

<pre><code class="language-tsx">// lib/arcade/input/react.tsx (lines 58-79)
export const GAMEPAD_INPUT_EVENT = "arcade:gamepad-input";

function hasGamepadBindings(map: ActionMap): boolean {
  return map.names.some((name) =&gt; {
    const definition = map.actions[name];
    return definition.kind !== "pointer" &amp;&amp; definition.gamepad !== undefined;
  });
}

function readGamepads(): readonly (GamepadLike | null)[] {
  if (typeof navigator === "undefined") return [];
  if (typeof navigator.getGamepads !== "function") return [];
  try {
    return Array.from(navigator.getGamepads());
  } catch {
    // A permissions policy can forbid the Gamepad API.
    return [];
  }
}</code></pre>

<p>Two small details here prevent subtle bugs later. First, <code>readGamepads</code> guards against SSR (<code>typeof navigator === "undefined"</code>), older or locked-down environments without <code>getGamepads</code>, and Permissions Policy rejections in one place, always returning an empty array on failure so the frame loop terminates cleanly instead of throwing every 16 milliseconds. Second, <code>deliver</code> (lines 118 to 123) only dispatches <code>GAMEPAD_INPUT_EVENT</code> on <code>window</code> when <code>input.source === "gamepad" &amp;&amp; input.phase !== "up"</code>. Filtering out <code>"up"</code> phases matters: if a player releases a controller button while switching to the keyboard, or if a held action releases on blur, that release event will not flip the UI back into gamepad mode.</p>

<h2>2. Visibility-gated frame polling, dead zones, and repeat cadence</h2>
<p>Running an unconditional <code>requestAnimationFrame</code> loop on every mounted game component wastes CPU cycles when no controller is attached, when the action map has no gamepad bindings, or when the player switches to another browser tab. The <a href="https://html.spec.whatwg.org/multipage/interaction.html#page-visibility">WHATWG HTML Living Standard (Page Visibility)</a> defines <code>document.visibilityState</code> (<code>"visible"</code> and <code>"hidden"</code>) and the <code>visibilitychange</code> event specifically so pages can suspend work while hidden and resume when visible.</p>
<p>In <code>lib/arcade/input/react.tsx</code> (lines 160 to 230), <code>useActionInput</code> ties the polling loop to three gates: whether <code>enabled</code> is true, whether <code>hasGamepadBindings(map)</code> is true, and whether <code>document.visibilityState</code> is not <code>"hidden"</code>. Notice how the effect handles controllers that were already plugged in before the component mounted or plugged in while the tab was hidden:</p>

<pre><code class="language-tsx">// lib/arcade/input/react.tsx (lines 175-217)
const onVisibility = () =&gt; {
  if (document.visibilityState === "hidden") release();
  else startPollingConnected();
};
// ...
let frame: number | null = null;
const poll = () =&gt; {
  frame = null;
  // A hidden page reads no gamepad; becoming visible starts it again.
  if (document.visibilityState === "hidden") return;
  const connected = readGamepads();
  controller.pollGamepads(connected, performance.now());
  if (connected.some((pad) =&gt; pad &amp;&amp; pad.connected !== false)) {
    frame = window.requestAnimationFrame(poll);
  }
};
const startPolling = () =&gt; {
  if (
    frame === null &amp;&amp;
    typeof window.requestAnimationFrame === "function"
  ) {
    frame = window.requestAnimationFrame(poll);
  }
};
const pads = hasGamepadBindings(map);
const startPollingConnected = () =&gt; {
  if (
    pads &amp;&amp;
    readGamepads().some((pad) =&gt; pad &amp;&amp; pad.connected !== false)
  ) {
    startPolling();
  }
};
if (pads) window.addEventListener("gamepadconnected", startPolling);
startPollingConnected();</code></pre>

<p>When the tab hides, <code>onVisibility</code> calls <code>controller.releaseAll()</code> immediately so held buttons and analog sticks drop back to neutral. If a frame was already queued, <code>poll</code> checks <code>document.visibilityState === "hidden"</code> on entry and returns without scheduling another frame. When the player returns to the tab, <code>visibilitychange</code> fires, <code>startPollingConnected</code> checks <code>readGamepads()</code>, and the loop restarts only if a connected pad is actually present. Likewise, if the last controller disconnects mid-session, <code>connected.some(...)</code> evaluates to <code>false</code> on the next tick and the rAF loop stops itself until a fresh <code>gamepadconnected</code> event arrives (Section 16 of the W3C Gamepad API).</p>
<p>Inside each frame, <code>ActionInputController</code> in <code>lib/arcade/input/controller.ts</code> (lines 181 to 190 and 422 to 519) translates raw arrays into clean action edges and 2D vectors. Its five tuning constants are small, explicit, and shared by every game:</p>
<ul>
  <li><code>STICK_DEADZONE = 0.2</code> sets a radial dead zone using <code>Math.hypot(sx, sy) &gt;= STICK_DEADZONE</code> in <code>pollStick</code> so minor analog stick drift around center never triggers movement or flips the input modality.</li>
  <li><code>AXIS_BUTTON_THRESHOLD = 0.5</code> sets how far an analog axis must travel in its bound direction before counting as a digital button press in <code>pollButtons</code>.</li>
  <li><code>GAMEPAD_REPEAT_DELAY_MS = 300</code> and <code>GAMEPAD_REPEAT_INTERVAL_MS = 100</code> give held buttons with <code>repeat: true</code> a predictable key-repeat cadence driven by the monotonic <code>performance.now()</code> timestamp passed into <code>pollGamepads</code>.</li>
  <li><code>DPAD = { up: 12, down: 13, left: 14, right: 15 }</code> matches the canonical Standard Gamepad button indices in Section 14 of the W3C Gamepad API, letting digital D-pad presses combine additively with analog stick axes, clamped to <code>[-1, 1]</code> and rounded to two decimal places before <code>emitAxis</code> checks whether the vector changed.</li>
</ul>
<p>One subtle detail in <code>releaseAll()</code> (line 411) prevents stuck repeats after a tab switch or window blur: instead of deleting every entry in <code>this.padDown</code>, it sets each active key's next-repeat timestamp to <code>Infinity</code>. A button that is still physically held when focus returns cannot fire a phantom fresh press or repeat until the player releases it and presses it again.</p>

<h2>3. Lazy hotplug pause and WCAG 2.2 status announcements</h2>
<p>A controller cable can pull loose, or a Bluetooth pad can go to sleep, right in the middle of a run. Pausing unconditionally on every <code>gamepaddisconnected</code> event (Section 17 of the W3C Gamepad API) is almost as annoying as never pausing: if someone plugged in a controller an hour ago, set it on the desk, and has been playing with the keyboard, a sleeping Bluetooth pad should not interrupt their run. At the same time, keyboard and mouse players should not pay for global capture-phase input listeners on every keypress and click just in case a controller might appear later.</p>
<p><code>components/arcade/mobile/useGamepadHotplug.ts</code> (lines 23 to 69) solves both problems with a single mutable <code>inUse</code> flag inside the effect and lazy listener attachment:</p>

<pre><code class="language-ts">// components/arcade/mobile/useGamepadHotplug.ts (lines 27-68)
const connected = useEffectEvent(() =&gt; announce("Gamepad connected."));
const disconnected = useEffectEvent((inUse: boolean) =&gt; {
  if (inUse) pause();
  announce(
    inUse
      ? "Gamepad disconnected. The game is paused."
      : "Gamepad disconnected."
  );
});

useEffect(() =&gt; {
  if (!launched) return;
  let inUse = false;
  // Other input is watched only while a pad is in use, so a cabinet played
  // with the keyboard or mouse adds no key or pointer listener here.
  const release = () =&gt; {
    if (!inUse) return;
    inUse = false;
    window.removeEventListener("pointerdown", release, { capture: true });
    window.removeEventListener("keydown", release, { capture: true });
  };
  const onGamepadInput = () =&gt; {
    if (inUse) return;
    inUse = true;
    window.addEventListener("pointerdown", release, { capture: true });
    window.addEventListener("keydown", release, { capture: true });
  };
  const onConnected = () =&gt; connected();
  const onDisconnected = () =&gt; {
    disconnected(inUse);
    release();
  };
  window.addEventListener(GAMEPAD_INPUT_EVENT, onGamepadInput);
  window.addEventListener("gamepadconnected", onConnected);
  window.addEventListener("gamepaddisconnected", onDisconnected);
  return () =&gt; {
    window.removeEventListener(GAMEPAD_INPUT_EVENT, onGamepadInput);
    release();
    window.removeEventListener("gamepadconnected", onConnected);
    window.removeEventListener("gamepaddisconnected", onDisconnected);
  };
}, [launched]);</code></pre>

<p>Trace the two steady states. Before the cabinet launches (<code>launched === false</code>), the hook attaches nothing at all, so preview cards on the arcade index stay silent if a pad connects or disconnects. Once launched, a keyboard or mouse player only has listeners for <code>GAMEPAD_INPUT_EVENT</code>, <code>gamepadconnected</code>, and <code>gamepaddisconnected</code>, all of which stay idle during normal play. Only when a bound gamepad control actually fires does <code>onGamepadInput</code> set <code>inUse = true</code> and attach capture-phase <code>pointerdown</code> and <code>keydown</code> listeners. The moment the player touches the keyboard, mouse, or screen, <code>release</code> flips <code>inUse</code> back to <code>false</code> and immediately removes both capture-phase listeners.</p>
<p>The status copy follows <a href="https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html">W3C WCAG 2.2 Understanding Success Criterion 4.1.3: Status Messages</a>. Connecting or unplugging a controller is a status change that assistive technology users need to hear without having focus yanked away from the canvas or controls. Passing the site's polite live-region <code>announce</code> callback into <code>useGamepadHotplug</code> speaks <code>"Gamepad connected."</code> on connect, <code>"Gamepad disconnected."</code> when an idle pad drops off, and <code>"Gamepad disconnected. The game is paused."</code> when the active controller disconnects and pauses the run.</p>

<h2>4. Wiring gamepad disconnect into the cabinet pause controller</h2>
<p>Because the cabinet already manages overlapping pause causes as a set of reasons, adding controller disconnect required no special-case boolean flags in individual games. In <code>components/arcade/pause/pause-controller.ts</code> (lines 16 to 48), <code>"gamepad"</code> joins <code>PauseReason</code> alongside <code>"user"</code>, <code>"hidden"</code>, <code>"blur"</code>, <code>"rotate"</code>, <code>"sheet"</code>, <code>"view-swap"</code>, and <code>"setup"</code>. It is registered in both <code>AUTOMATIC_REASONS</code> (cabinet-driven pauses the player did not request) and <code>RESUMABLE_REASONS</code> (reasons cleared when the player explicitly selects Resume, while sheet and setup pauses clear only when their own UI closes):</p>

<pre><code class="language-ts">// components/arcade/pause/pause-controller.ts (lines 16-48)
export type PauseReason =
  | "user"
  | "hidden"
  | "blur"
  | "rotate"
  | "sheet"
  | "view-swap"
  | "setup"
  | "gamepad";

export const RESUMABLE_REASONS: ReadonlySet&lt;PauseReason&gt; = new Set([
  "user",
  "hidden",
  "blur",
  "rotate",
  "view-swap",
  "gamepad",
]);

export const AUTOMATIC_REASONS: ReadonlySet&lt;PauseReason&gt; = new Set([
  "hidden",
  "blur",
  "rotate",
  "view-swap",
  "setup",
  "gamepad",
]);</code></pre>

<p>In <code>components/arcade/pause/PauseOverlay.tsx</code> (lines 37 to 44), <code>REASON_COPY</code> places <code>["gamepad", "Paused when the gamepad disconnected."]</code> in priority order right after <code>"view-swap"</code> and <code>"rotate"</code> and ahead of <code>"hidden"</code>, <code>"blur"</code>, and <code>"user"</code>. In <code>components/arcade/PlayCabinet.tsx</code> (lines 654 to 657), wiring the whole hotplug contract takes four lines:</p>

<pre><code class="language-tsx">// components/arcade/PlayCabinet.tsx (lines 654-657)
useGamepadHotplug(isLaunched, {
  announce,
  pause: () =&gt; pauseController.pause("gamepad"),
});</code></pre>

<p>One intentional behavior falls out of this design: reconnecting the controller does not auto-resume the game. Automatic reasons wait on the pause overlay until the player explicitly chooses Resume (or presses their resume button), so a player fumbling a cable back into a laptop does not unpause into a wall or a boss salvo before their hands are back on the grips.</p>

<h2>5. Modality switching, touch-control hiding, and action-derived hints</h2>
<p>Knowing a controller is active is only half the user experience. Once a player presses a bound button or pushes a stick past the dead zone, the interface should stop telling them to press <code>WASD</code> or <code>Space</code>, and a phone or tablet with a paired Bluetooth pad should clear on-screen touch buttons out of the way.</p>
<p><code>components/arcade/mobile/input-modality.ts</code> (lines 68 to 159) implements <code>useInputModality()</code> as a shared external store backed by <code>useSyncExternalStore</code>. On the server it returns <code>"mouse"</code>. On the client it seeds from <code>TOUCH_DEVICE_QUERY</code> (<code>"touch"</code> for coarse pointers, <code>"mouse"</code> otherwise) and attaches three window listeners only while at least one component is subscribed: capture-phase <code>pointerdown</code> (mapping <code>"touch"</code>, <code>"pen"</code>, and <code>"mouse"</code>), capture-phase <code>keydown</code> (ignoring standalone modifier keys in <code>MODIFIER_KEYS</code> and typing inside text inputs via <code>isTextEntry</code>), and <code>GAMEPAD_INPUT_EVENT</code>:</p>

<pre><code class="language-ts">// components/arcade/mobile/input-modality.ts (lines 109-123)
function handleGamepadInput(): void {
  setModality("gamepad");
}

function subscribe(listener: Listener): () =&gt; void {
  listeners.add(listener);
  if (!attached &amp;&amp; typeof window !== "undefined") {
    window.addEventListener("pointerdown", handlePointerDown, {
      capture: true,
      passive: true,
    });
    window.addEventListener("keydown", handleKeyDown, { capture: true });
    window.addEventListener(GAMEPAD_INPUT_EVENT, handleGamepadInput);
    attached = true;
  }</code></pre>

<p>Because <code>TouchControlsGate</code> in <code>components/arcade/mobile/TouchControlsGate.tsx</code> (lines 71 to 104) computes <code>const active = modality === "touch" || modality === "pen"</code>, switching to <code>"gamepad"</code> hides on-screen touch controls through the exact same path already built for hardware keyboards and trackpads. The gate does not unmount its children or set the HTML <code>inert</code> attribute, because either choice would swallow the first tap if the player reaches back to the touchscreen. Instead, it sets <code>data-touch-controls="hidden"</code>, <code>aria-hidden={true}</code>, and <code>className="opacity-0"</code> while <code>syncFocusability</code> saves each focusable element's existing <code>tabindex</code> into <code>data-gate-tabindex</code>, assigns <code>tabindex="-1"</code>, blurs any focused child inside the gate, and runs a <code>MutationObserver</code> while hidden so dynamically swapped dock buttons cannot leak back into the Tab order.</p>
<p>For HUD prompts, <code>useControlHint</code> in <code>components/arcade/mobile/touch-hint.ts</code> (lines 95 to 103) reads <code>useInputModality()</code> and returns <code>phrases.gamepad</code> whenever <code>modality === "gamepad"</code> and a gamepad phrase exists, falling back cleanly to the desktop phrase if a prompt has no controller equivalent. In Retro Labyrinth, <code>components/retro-labyrinth/control-hints.ts</code> (lines 5 to 87) derives every gamepad label straight from <code>LABYRINTH_ACTIONS</code> so HUD copy cannot drift from the actual bindings:</p>

<pre><code class="language-ts">// components/retro-labyrinth/control-hints.ts (lines 40-87)
const TOOL_ACTIONS = [
  actions["tool-1"],
  actions["tool-2"],
  actions["tool-3"],
  actions["tool-4"],
  actions["tool-5"],
];

export function toolKeyLabel(slot: number, modality: InputModality): string {
  const pad = TOOL_ACTIONS[slot]?.gamepadLabel;
  return modality === "gamepad" &amp;&amp; pad ? pad : String(slot + 1);
}

export function empKeyLabel(modality: InputModality): string {
  return modality === "gamepad" ? (actions.emp.gamepadLabel ?? "A") : "SPACE";
}

export function footerControls(modality: InputModality, tools: number): string {
  if (modality !== "gamepad") {
    return \`WASD / ARROWS · 1-\${tools}: TOOLS · SPACE: EMP · P / ESC: PAUSE · C: CRT\`;
  }
  const toolKeys = TOOL_ACTIONS.slice(0, tools)
    .map((action) =&gt; action.gamepadLabel)
    .join(" ");
  return \`\${actions["move-up"].gamepadLabel} / STICK · \${toolKeys}: TOOLS · \${actions.emp.gamepadLabel}: EMP · \${actions.pause.gamepadLabel}: PAUSE\`;
}</code></pre>

<p>When a player presses <code>X</code> on a Standard Gamepad inside Retro Labyrinth, the hotbar slot badges switch from <code>1</code> through <code>5</code> to <code>X</code>, <code>Y</code>, <code>LB</code>, <code>RB</code>, and <code>LT</code>, the EMP prompt switches from <code>SPACE</code> to <code>A</code>, the retry and room-clear cards switch to <code>actions.confirm.gamepadLabel</code> and <code>actions.retry.gamepadLabel</code>, and the footer switches to <code>D-pad / STICK · X Y LB: TOOLS · A: EMP · Start: PAUSE</code>. The moment a key lands on the keyboard, every label switches back.</p>

<h2>6. Automated test contracts and honest architectural trade-offs</h2>
<p>Browser gamepad bugs are easy to miss in manual testing because most developers do not keep a controller plugged in during every refactor. Two Vitest suites lock down the behavior deterministically in jsdom without requiring physical hardware.</p>
<p><code>__tests__/arcade-input-gamepad.test.tsx</code> (lines 1 to 250) stubs <code>requestAnimationFrame</code> and <code>cancelAnimationFrame</code> with a manual <code>Map&lt;number, FrameRequestCallback&gt;</code> queue, mocks <code>navigator.getGamepads</code>, and spies on <code>document.visibilityState</code>. Its tests verify six core contracts:</p>
<ul>
  <li>A bound button press flips <code>useInputModality()</code> to <code>"gamepad"</code> and switches <code>useControlHint</code> from <code>"Press Space"</code> to <code>"Press A"</code>, then returns to <code>"keyboard"</code> and <code>"Press Space"</code> on a <code>keydown</code> event.</li>
  <li>Stick drift at <code>[0.08, -0.05]</code> stays inside <code>STICK_DEADZONE</code> without changing modality, while <code>[0.9, 0]</code> switches modality to <code>"gamepad"</code>.</li>
  <li>Control hints without a gamepad phrase fall back cleanly to desktop copy.</li>
  <li><code>TouchControlsGate</code> transitions <code>data-touch-controls</code> from <code>"shown"</code> to <code>"hidden"</code> on gamepad input.</li>
  <li>Polling halts when <code>enabled</code> flips to <code>false</code> or when <code>document.visibilityState</code> becomes <code>"hidden"</code>, and resumes on <code>visibilitychange</code>.</li>
  <li><code>useGamepadHotplug</code> pauses only when an active pad disconnects, stays silent before cabinet launch, and skips pausing if the player had already moved to the keyboard.</li>
</ul>
<p><code>__tests__/retro-labyrinth-gamepad.test.tsx</code> (lines 1 to 172) mounts the full <code>RetroLabyrinth</code> component with a 16-button Standard Gamepad double and exercises gameplay end to end: moving off the starting cell with D-pad buttons 12 through 15, firing the first hotbar slot with button 2 (<code>X</code>) and confirming ammo decrements by one, pausing and resuming with button 9 (<code>Start</code>), watching the footer switch from <code>WASD / ARROWS</code> to <code>D-pad / STICK</code> and back on a keyboard event, and asserting the exact outputs of <code>toolKeyLabel</code>, <code>empKeyLabel</code>, and <code>footerControls</code>.</p>
<p>Every design choice here carries real trade-offs worth stating plainly:</p>
<ul>
  <li>Single-boolean <code>inUse</code> tracking in <code>useGamepadHotplug</code> does not distinguish between two simultaneously connected controllers. If Player 1 is using Pad 0 and an idle Pad 1 disconnects, <code>onDisconnected</code> sees <code>inUse === true</code> and pauses the cabinet. For single-player arcade cabinets, erring on the side of one extra resumable pause is preferable to tracking per-index ownership across every action handler, though local two-player games would need pad-index tracking in <code>GAMEPAD_INPUT_EVENT</code>.</li>
  <li>Button labels assume the W3C Standard Gamepad layout with Xbox-style face names (<code>A</code>, <code>B</code>, <code>X</code>, <code>Y</code>, <code>LB</code>, <code>RB</code>, <code>LT</code>, <code>Start</code>) declared in each game's action map. PlayStation DualSense and Nintendo Switch Pro controllers still map cleanly onto the canonical indices in Section 14, yet their printed face glyphs differ. Detecting vendor strings from <code>gamepad.id</code> is fragile across OS drivers and Bluetooth stacks, so keeping one canonical label set trades glyph localization for predictable, drift-free hints.</li>
  <li>The polling loop intentionally relies on <code>navigator.getGamepads()</code> once per animation frame rather than a high-frequency timer. That keeps input sampling aligned with rendering and avoids waking hidden tabs, at the cost of missing ultra-brief button taps that both press and release between two 60 Hz frames.</li>
  <li><code>TouchControlsGate</code> keeps hidden touch controls mounted at <code>opacity-0</code> instead of unmounting them so the first finger tap after controller use lands on the intended button. That preserves hit-target continuity at the cost of keeping those DOM nodes in memory and running a <code>MutationObserver</code> while hidden.</li>
</ul>
<p>Treating the Gamepad API's polling model as an internal adapter rather than letting <code>navigator.getGamepads()</code> leak across components keeps the rest of the cabinet simple. One synthetic event feeds both modality switching and lazy hotplug pause, Page Visibility stops background work cleanly, and action maps remain the single source of truth for bindings and player-facing copy.</p>

<h2>References</h2>
<ul>
  <li><a href="https://www.w3.org/TR/gamepad/">W3C Gamepad API (Working Draft, 19 November 2026)</a>: Normative specification for <code>navigator.getGamepads()</code> snapshot polling (Section 12.1), Standard Gamepad canonical button and axis remapping (Section 14), <code>gamepadconnected</code> and <code>gamepaddisconnected</code> events (Sections 16 and 17), and Permissions Policy integration (Section 20).</li>
  <li><a href="https://html.spec.whatwg.org/multipage/interaction.html#page-visibility">WHATWG HTML Living Standard: Page Visibility</a>: Normative definition of <code>document.visibilityState</code> and the <code>visibilitychange</code> event used to halt and resume frame polling.</li>
  <li><a href="https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html">W3C WCAG 2.2 Understanding Success Criterion 4.1.3: Status Messages</a>: Accessibility guidance for programmatically exposing status updates such as controller connect, disconnect, and automatic pause via live regions without moving focus.</li>
  <li><a href="/blog/arcade-input-pointer-capture-and-monotonic-game-clocks">One input layer, pointer capture, and a monotonic clock across twelve browser games</a>: Prior browser-graphics post covering declarative action maps, keyboard layouts, pointer capture, and monotonic simulation clocks.</li>
  <li><a href="https://github.com/fderuiter/deruiter.dev/pull/4563">PR #4563 (commit <code>a5ab87121</code>)</a>: Shipped gamepad input modality, visibility-gated polling, lazy hotplug pause, touch-control gating, and Retro Labyrinth action-derived control hints.</li>
</ul>
`.trim(),
};
