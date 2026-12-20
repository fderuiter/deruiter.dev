import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-28",
  slug: "arcade-input-pointer-capture-and-monotonic-game-clocks",
  title:
    "One input layer, pointer capture, and a monotonic clock across twelve browser games",
  dek: "How twelve arcade games share one declarative action map, handle layout-aware keyboard and gamepad bindings, isolate touch and canvas pointer capture, and keep boss timers monotonic across pauses.",
  pillar: "browser-graphics-engineering",
  tags: "browser-graphics, canvas, pointer-events, keyboard-events, game-loop, typescript, gamepad-api, touch-input",
  published: true,
  reading_time_minutes: 9,
  hero_image_url: null,
  created_at: new Date("2026-12-17T21:00:00.000Z"),
  updated_at: new Date("2026-12-17T21:00:00.000Z"),
  body: `
<p>Browser games rarely break on the happy path. Press Space on a desktop QWERTY keyboard, drag a sprite with a mouse, and let <code>requestAnimationFrame</code> run uninterrupted, and almost any quick listener will seem fine. The bugs arrive as soon as somebody plays on an AZERTY keyboard, rests a second thumb on a phone screen while dragging on a canvas, switches tabs while holding a direction button, or opens an overlay in the middle of a boss fight.</p>
<p>Across the twelve games in this site's arcade, those edge cases used to live in twelve separate components. Each game wired its own <code>keydown</code> handlers, wrote its own control table in the field manual, and tracked its own pointer flags and frame timestamps. Fixing a stuck button or a layout mismatch in one cabinet left eleven others behind.</p>
<p>Over a sequence of merged commits on <code>main</code>, I consolidated keyboard, gamepad, touch, pointer capture, and simulation timing into shared primitives. Four parts carry most of the weight: the declarative action map in <code>lib/arcade/input/actions.ts</code>, the runtime controller and React hook in <code>lib/arcade/input/controller.ts</code> and <code>lib/arcade/input/react.tsx</code>, pointer capture in <code>TouchButton</code> and <code>WorkingWithDuck</code>, and a monotonic simulation clock in Retro Labyrinth.</p>

<h2>One declarative action map for bindings, hints, and field manuals</h2>
<p>Every game in the arcade now declares what the player can do once, in a framework-free action map built with <code>defineActions</code> in <code>lib/arcade/input/actions.ts</code>. An action has a kind (<code>press</code>, <code>hold</code>, <code>axis2d</code>, or <code>pointer</code>), physical key codes, optional gamepad bindings, an optional game <code>context</code>, and human-readable labels for keyboards, touch screens, and controllers. Because <code>defineActions</code> freezes the map and preserves literal keys through a <code>const</code> type parameter, a game's input switch is type-checked against the exact action names it declared.</p>
<p>Keeping the definitions in one module solves drift between runtime bindings and documentation. Three helpers in <code>lib/arcade/input/actions.ts</code> derive player-facing copy directly from the same map:</p>
<ul>
  <li><code>actionHintText</code> generates per-device phrasing (<code>key</code>, <code>touch</code>, <code>desktop</code>, and <code>gamepad</code>) for HUD prompts and <code>resolveActionHint</code> picks the phrasing that matches the player's last input modality.</li>
  <li><code>controlsFromActions</code> groups actions into the compact control list shown in <code>PlayCabinet</code>.</li>
  <li><code>manualControlsFromActions</code> builds the field manual control table, pairing each group's keyboard bindings with its touch hints so a phone player sees touch controls without a maintainer copying strings by hand.</li>
</ul>
<p>The same map also runs a static conflict check before a player ever presses a key. <code>findActionConflicts</code> scans every bound code for two failure modes: duplicate bindings whose contexts overlap (an action without a <code>context</code> overlaps every context), and collisions with <code>CABINET_KEYS</code> (<code>KeyF</code> for fullscreen and <code>Escape</code> to exit fullscreen or the touch cabinet) unless the action explicitly sets <code>yieldsToCabinet: true</code>. When a synthetic event or Android soft keyboard sends an empty <code>code</code>, <code>codeForKeyEvent</code> falls back to <code>event.key</code> so single letters map to <code>KeyA</code> through <code>KeyZ</code>, digits map to <code>Digit0</code> through <code>Digit9</code>, and spaces map to <code>Space</code>.</p>

<pre><code class="language-typescript">const ACTIONS = defineActions({
  move: {
    kind: "axis2d",
    label: "Move",
    group: "move",
    keys: {
      up: ["KeyW", "ArrowUp"],
      down: ["KeyS", "ArrowDown"],
      left: ["KeyA", "ArrowLeft"],
      right: ["KeyD", "ArrowRight"],
    },
    gamepad: { stick: "left", dpad: true },
    preventDefault: true,
  },
  pause: {
    kind: "press",
    label: "Pause",
    keys: ["KeyP"],
    match: "key",
  },
});</code></pre>

<h2>Physical keys, typed letters, ARIA yielding, and gamepads</h2>
<p>The <a href="https://www.w3.org/TR/uievents/">W3C UI Events specification</a> separates a key's physical position (<code>KeyboardEvent.code</code>) from the character it produces under the active keyboard layout and modifiers (<code>KeyboardEvent.key</code>). As the <a href="https://developer.mozilla.org/en-US/docs/Web/API/KeyboardEvent/code">MDN reference for KeyboardEvent.code</a> notes, physical codes stay fixed on the hardware grid regardless of layout, whereas <code>key</code> reflects what the user typed.</p>
<p>Games need both behaviors, depending on the action. Movement clusters like <code>WASD</code> and row shortcuts like <code>Q W E R</code> belong to muscle memory and finger position, so <code>ActionInputController</code> in <code>lib/arcade/input/controller.ts</code> defaults to <code>match: "code"</code>. An AZERTY or Dvorak player still places four fingers on the same physical cluster. Mnemonic shortcuts like <code>P</code> for Pause belong to the printed letter on the keycap, so those actions opt into <code>match: "key"</code>. In <code>actionsForEvent</code>, the controller evaluates <code>match: "key"</code> actions before positional <code>match: "code"</code> actions, so a named letter shortcut wins if a layout like Dvorak puts that letter on a positional row key.</p>
<p>Layout differences also show up on the number row. On QWERTY, pressing Shift with <code>Digit1</code> produces <code>!</code>, which should not trigger a slot-1 shortcut. On AZERTY, pressing Shift with <code>Digit1</code> is how a player types <code>1</code>. In <code>handleKeyDown</code>, <code>ActionInputController</code> checks <code>event.shiftKey &amp;&amp; DIGIT_CODE_RE.test(code) &amp;&amp; !/^\d$/.test(event.key ?? "")</code> so shifted punctuation is ignored while shifted digits still work.</p>
<p>Keyboard listeners inside a web page also share the document with buttons, sliders, tabs, and form fields. <code>ActionInputController</code> always ignores text inputs, textareas, and <code>contenteditable</code> targets via <code>isTextEntryTarget</code>. For non-text controls, <code>shouldYieldToControl</code> classifies the focused element by HTML tag and ARIA role instead of blocking every shortcut whenever any button has focus:</p>

<pre><code class="language-typescript">function shouldYieldToControl(
  target: EventTarget | null,
  code: string,
  ignoreControls: boolean,
  onControls: boolean
): boolean {
  const kind = controlKind(target);
  if (kind === "none") return false;
  if (kind === "value-range") {
    return VALUE_ADJUST_KEYS.has(code);
  }
  if (kind === "value-select") {
    return VALUE_ADJUST_KEYS.has(code) || ACTIVATION_KEYS.has(code);
  }
  if (!ignoreControls || onControls) return false;
  if (kind === "activation-roving") {
    return ACTIVATION_KEYS.has(code) || ARROW_KEYS.has(code);
  }
  return ACTIVATION_KEYS.has(code);
}</code></pre>

<p>Value-range controls (<code>&lt;input type="range"&gt;</code>, <code>slider</code>, <code>spinbutton</code>) always keep arrows, Home, End, PageUp, and PageDown. Value-select controls (<code>&lt;select&gt;</code>, radio inputs, <code>combobox</code>, <code>listbox</code>, <code>radio</code>) also keep Space and Enter. Roving activation controls (<code>tab</code>, <code>menuitem</code>) keep activation and arrow keys, and plain buttons or links keep Space and Enter while still allowing unrelated game shortcuts. That way a player who clicks a toolbar button does not accidentally press it again with Space, yet does not lose movement keys either.</p>
<p><code>ActionInputController</code> holds no DOM references, which makes unit tests plain object calls. <code>useActionInput</code> in <code>lib/arcade/input/react.tsx</code> owns the browser lifecycle: it attaches <code>keydown</code> and <code>keyup</code> listeners on <code>window</code>, runs <code>findActionConflicts</code> once per map, polls connected gamepads once per <code>requestAnimationFrame</code> with <code>performance.now()</code> timestamps (300 ms initial repeat delay, 100 ms repeat interval, 0.2 stick deadzone, and 0.5 axis-as-button threshold), and calls <code>controller.releaseAll()</code> on window <code>blur</code>, <code>pagehide</code>, <code>visibilitychange</code> when hidden, and effect cleanup. Releasing on every lifecycle exit stops held keys and sticks from getting stuck when a player tabs away.</p>

<h2>Multi-pointer touch buttons and single-owner canvas gestures</h2>
<p>Touch input has a different set of failure modes from keyboards. Fingers drift off buttons while held, the browser interrupts touches for system gestures or scroll recognition, and two fingers often touch the screen at once. The <a href="https://www.w3.org/TR/pointerevents3/">W3C Pointer Events Level 3 specification</a> gives browsers three mechanisms to make this predictable: <code>setPointerCapture</code> routes subsequent events for a pointer ID to one element even if the finger slides outside its bounds, <code>pointercancel</code> and <code>lostpointercapture</code> signal an interrupted or ended capture, and CSS <code>touch-action</code> declares whether the browser may hijack a gesture for panning or zooming.</p>
<p>In commit <code>c42b8574</code> (PR #4280), I moved the shared control docks and virtual gamepad onto <code>TouchButton</code> in <code>components/arcade/mobile/TouchButton.tsx</code>. Each button tracks active holds in <code>heldRef</code>, a <code>Set&lt;number | string&gt;</code> holding pointer IDs alongside a <code>"keyboard"</code> sentinel for Space and Enter. The action fires <code>down</code> only when the set transitions from empty to non-empty, and fires <code>up</code> only when the last pointer lifts. Two fingers landing on the same jump button count as one hold.</p>
<p>When the first pointer lands, <code>TouchButton</code> calls <code>event.currentTarget.setPointerCapture(event.pointerId)</code>, applies <code>touch-none</code> (<code>touch-action: none</code>) and <code>select-none</code>, and snapshots the current <code>action</code>, <code>onRelease</code>, and <code>sink</code> into <code>pressedIntentRef</code>. Snapshotting the press intent prevents a contextual dock button from firing <code>up</code> on a newly swapped command if game state changes under a held finger. On <code>pointerup</code>, <code>pointercancel</code>, <code>lostpointercapture</code>, unmount, window <code>blur</code>, <code>pagehide</code>, or hidden <code>visibilitychange</code>, the button releases any active pointer captures and flushes the snapshotted intent.</p>
<p>Continuous canvas interactions need the opposite ownership rule: one pointer owns a gesture at a time, and a second touch elsewhere must never steal or cancel it. In Working With Duck (commit <code>ed1ee557</code>), I extracted canvas gesture ownership into <code>components/working-with-duck/pointer-gesture.ts</code> and wired it through <code>components/WorkingWithDuck.tsx</code>:</p>

<pre><code class="language-typescript">export type ActiveCanvasGesture =
  | { pointerId: number; source: CanvasInputSource; mode: "drag-duck" }
  | { pointerId: number; source: CanvasInputSource; mode: "aim-park"; aimPoint: CanvasPoint }
  | { pointerId: number; source: CanvasInputSource; mode: "scrub-bath" }
  | { pointerId: number; source: CanvasInputSource; mode: "scrub-puddle" }
  | { pointerId: number; source: CanvasInputSource; mode: "scrub-belly"; lastPos: CanvasPoint };

export function isOwnedGesture(
  gesture: ActiveCanvasGesture | null,
  source: CanvasInputSource,
  pointerId: number
): gesture is ActiveCanvasGesture {
  return (
    gesture !== null &amp;&amp;
    gesture.source === source &amp;&amp;
    gesture.pointerId === pointerId
  );
}</code></pre>

<p>When a pointer presses down on the canvas in <code>handleCanvasPointerDown</code>, the handler returns immediately if <code>activeGestureRef.current !== null</code>. Otherwise it calls <code>setPointerCapture(e.pointerId)</code>, records the captured ID in <code>capturedPointerIdRef</code>, and starts the gesture. Move, up, cancel, and <code>lostpointercapture</code> handlers all check <code>isOwnedGesture(current, source, pointerId)</code> before mutating or ending the gesture, and <code>releaseCanvasPointerCapture</code> safely releases capture only if <code>hasPointerCapture(pointerId)</code> is still true. On completion, <code>aim-park</code> throws the park ball and <code>drag-duck</code> commits the drop; on <code>pointercancel</code> or <code>lostpointercapture</code>, <code>cancelActiveCanvasGesture</code> aborts the drag cleanly without firing a throw. When <code>window.PointerEvent</code> is absent, <code>canvasInputProps</code> falls back to mouse and touch listeners keyed by <code>MOUSE_POINTER_ID</code> or <code>touch.identifier</code> using the same ownership helpers.</p>

<h2>A monotonic simulation clock that survives pauses and overlays</h2>
<p>Input hygiene fixes how events enter a game. Timing hygiene fixes what happens when the game loop stops and restarts. The <a href="https://www.w3.org/TR/hr-time-3/">W3C High Resolution Time Level 3 specification</a> defines a monotonic clock via <code>performance.now()</code> that never moves backward while a document runs. That property is tempting to pass straight into gameplay timers, and doing so caused a subtle bug in Retro Labyrinth.</p>
<p>In Retro Labyrinth (<code>components/retro-labyrinth/useRetroLabyrinthSession.ts</code>), the real-time loop runs only when <code>isLoopActive</code> is true: the session is active, <code>gameStatus</code> is not paused, and at least one canvas painter is mounted. Before commit <code>55c50e33</code> (PR #4314), two clocks disagreed. Entering a boss room armed the boss with <code>performance.now()</code>, while the animation hook reported <code>elapsedMs</code> relative to when the loop started and reset to <code>0</code> whenever a pause, tab hide, or shop overlay stopped and restarted the loop. After closing an overlay, the loop timestamp rewound behind the boss's <code>holdFireUntilMs</code> and <code>lastSalvoTime</code>. Both FaceForge and Neural Warden got stuck in <code>BOOTING :: FIND COVER</code> and stopped firing.</p>
<p>The fix was to decouple simulation time from wall-clock and hook-restart time with a single ref, <code>simClockMsRef</code>, initialized to <code>0</code>:</p>

<pre><code class="language-typescript">useAnimationFrame(
  (frameDeltaMs) =&gt; {
    const deltaMs = Math.min(40, frameDeltaMs);
    simClockMsRef.current += deltaMs;
    const timestamp = simClockMsRef.current;
    // Boss updates, particle steps, and room timers all read timestamp.
  },
  isLoopActive,
  { maxDeltaMs: Infinity }
);</code></pre>

<p>When a player enters a room in <code>loadRoom</code>, the boss is armed with <code>armBossForRoomEntry(currentRoom.boss, simClockMsRef.current)</code>. While the room is paused, hidden, or covered by the darknet shop or class selector overlay, <code>isLoopActive</code> is false and <code>simClockMsRef</code> holds its exact value. When play resumes, the next frame adds at most <code>40</code> milliseconds (matching a 25 FPS floor so a backgrounded tab never injects a multi-second jump), and boss combat picks up from the exact millisecond it stopped. Passing <code>simClockMsRef.current</code> to both boss arming and frame updates keeps simulation time monotonic across pauses and restarts.</p>

<h2>What stays clean when the boundaries hold</h2>
<p>Separating these layers paid off in maintenance speed across the twelve games. Adding a new binding to an action map updates the runtime listener, the cabinet control bar, the HUD hint for every modality, and the field manual table in one diff. Moving touch controls onto <code>TouchButton</code> and canvas drags onto <code>ActiveCanvasGesture</code> removed whole classes of stuck-hold and ghost-touch bugs that only reproduced on phones. Replacing mixed wall-clock and loop-elapsed timestamps with <code>simClockMsRef</code> turned pause and overlay transitions into boring no-ops for boss state machines.</p>
<p>Every browser API involved here is old and well specified: UI Events for physical versus character keys, Pointer Events for capture and cancellation, and High Resolution Time for monotonic deltas. The reliability came from respecting the contract each spec already defines and keeping one narrow seam between browser events and game state.</p>
`.trim(),
};
