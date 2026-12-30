import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-28",
  slug: "arcade-input-pointer-capture-and-monotonic-game-clocks",
  title:
    "Unified Game Input, Pointer Capture, and Monotonic Clocks for Browser Arcades",
  dek: "How twelve browser games share one declarative action map, balance physical key codes with layout-aware shortcuts, isolate multi-touch and canvas gestures, and keep boss timers monotonic across pauses.",
  pillar: "browser-graphics-engineering",
  tags: "browser-graphics, canvas, pointer-events, keyboard-events, game-loop, gamepad-api, touch-input",
  published: true,
  reading_time_minutes: 8,
  hero_image_url: null,
  created_at: new Date("2026-12-17T21:00:00.000Z"),
  updated_at: new Date("2026-12-30T17:50:00.000Z"),
  body: `
<p>Browser games almost never misbehave on the happy path. Tap Space on a desktop QWERTY keyboard, drag a character with a mouse, and let the animation loop run uninterrupted, and even a quick event listener feels solid. Real bugs surface the moment someone plays on an AZERTY or Dvorak keyboard, brushes a phone screen with a second thumb while dragging on a canvas, switches browser tabs while holding a direction key, or opens an in-game shop overlay during a boss encounter.</p>

<p>Across the twelve games in the <a href="/arcade">arcade</a>, those edge cases originally lived inside twelve separate game components. Each game wired its own keyboard handlers, maintained its own hand-typed controls table in the field manual, and tracked its own pointer flags and frame timestamps. Fixing a stuck-key bug or a layout quirk in one cabinet left eleven others vulnerable. Consolidating keyboard, gamepad, touch, pointer capture, and simulation timing into a narrow shared layer turned those recurring edge cases into solved invariants.</p>

<h2>One declarative action map for bindings, HUD prompts, and manuals</h2>

<p>Every game in the arcade now declares what a player can do once, in a framework-free action map. Each action specifies its interaction kind (discrete press, continuous hold, two-dimensional axis, or pointer gesture), its physical key bindings, optional gamepad sticks or buttons, an optional active gameplay context, and human-readable labels for keyboard, touch, desktop, and controller play. Freezing that map at definition time lets the compiler verify every game's input dispatch against the exact action names it declared.</p>

<p>Treating the action map as a single source of truth eliminates drift between runtime controls and player-facing documentation. Three projections read directly from the same declaration:</p>

<ul>
  <li>In-game HUD prompts dynamically pick keyboard, touch, desktop, or controller phrasing based on the player's most recent input modality.</li>
  <li>The compact cabinet control strip derives its grouped shortcut legend straight from the active game's action map.</li>
  <li>The field manual control table pairs every keyboard binding with its corresponding touch gesture automatically, so phone players see accurate touch hints without anyone copying labels by hand.</li>
</ul>

<p>Centralizing bindings also enables static conflict checks before a player ever touches a key. At initialization, the input layer scans every bound key for two mistakes: duplicate bindings whose gameplay contexts overlap (an action without a context overlaps every context), and accidental collisions with cabinet-level keys like fullscreen toggle or Escape unless the action explicitly yields to the cabinet. When an Android soft keyboard or synthetic test event delivers an empty hardware code, a fallback normalizer maps single letters, digits, and spaces from the character value back into standard physical codes so basic controls still respond.</p>

<h2>Physical key positions, layout-aware letters, ARIA yielding, and gamepads</h2>

<p>The <a href="https://www.w3.org/TR/uievents/">W3C UI Events specification</a> draws a sharp boundary between a key's physical hardware position and the character produced under the user's active keyboard layout and modifiers. As the <a href="https://developer.mozilla.org/en-US/docs/Web/API/KeyboardEvent/code">MDN reference for KeyboardEvent.code</a> explains, physical codes remain anchored to the hardware grid across international layouts, whereas the key value reflects the printed character.</p>

<p>Games need both semantics depending on what an action represents. Movement clusters like WASD and sequential action rows rely on finger geometry and muscle memory, so the shared input controller defaults to physical position matching. An AZERTY or Dvorak player still rests four fingers on the exact same physical keys without rebinding anything. Mnemonic shortcuts like P for Pause rely on the letter printed on the keycap, so those actions opt into character matching. When both could match on an alternate layout, character-matched shortcuts evaluate first so an explicit mnemonic letter never gets swallowed by a positional row key.</p>

<p>International layouts also complicate the number row. On a QWERTY keyboard, holding Shift with the top-row 1 key produces an exclamation mark, which should not fire a slot-one game action. On an AZERTY keyboard, holding Shift with that same physical key is how a player types the digit 1. Checking whether a shifted digit key still produces a numeric character lets shifted punctuation pass harmlessly while keeping AZERTY number shortcuts working.</p>

<p>Browser games also share the document with real UI chrome: buttons, volume sliders, dropdown menus, tabs, and text fields. The input controller always ignores text inputs, textareas, and editable regions. For non-text controls, it classifies the focused element by HTML tag and ARIA role instead of blindly disabling every shortcut whenever any button has focus. Range sliders and spinbuttons keep arrow keys, Home, End, PageUp, and PageDown. Select menus, radio groups, comboboxes, and listboxes also keep Space and Enter. Roving tabs and menu items keep arrows and activation keys, while plain buttons and links keep Space and Enter without blocking unrelated movement keys. Clicking a sound toggle in the cabinet toolbar never causes Space to double-toggle audio, yet movement stays responsive.</p>

<p>Keeping the core controller completely free of DOM references makes every layout and yielding rule fast to verify with plain unit tests. A thin browser lifecycle wrapper attaches window listeners, polls connected gamepads once per animation frame with a 0.2 stick deadzone, a 0.5 axis-as-button threshold, and consistent repeat cadence (300 ms initial delay followed by 100 ms repeats), and releases every active hold on window blur, page hide, hidden tab visibility, and component unmount. Flushing holds on every lifecycle exit stops characters from running endlessly into hazards when a player switches tabs.</p>

<h2>Multi-pointer touch buttons versus single-owner canvas gestures</h2>

<p>Touch screens fail in ways desktop keyboards never do. Thumbs drift outside button edges while held, mobile browsers cancel touches mid-press for system gestures or scroll detection, and two fingers regularly contact the glass simultaneously. The <a href="https://www.w3.org/TR/pointerevents3/">W3C Pointer Events Level 3 specification</a> gives browsers three clean tools to tame this: pointer capture keeps events for a pointer routed to one element even after a finger slides off, pointer cancellation and lost-capture events signal interrupted touches cleanly, and CSS touch-action declarations prevent the browser from hijacking a game gesture for scrolling or pinch-zoom.</p>

<p>Shared virtual touch buttons and on-screen gamepads track active holds inside a set of pointer identifiers alongside a keyboard sentinel for Space and Enter. The button emits a press event only when the active set transitions from empty to non-empty, and emits a release only when the very last pointer lifts. Two thumbs tapping the same jump button count as a single clean hold. On initial contact, the button captures the pointer, disables browser touch panning and text selection, and snapshots the current action binding. Snapshotting the press intent prevents a contextual dock button from releasing the wrong command if game state swaps the button's meaning underneath a held finger. Any pointer release, cancellation, lost capture, unmount, or tab hide flushes the snapshotted intent and clears capture.</p>

<p>Continuous canvas interactions like dragging, scrubbing, or aiming in <a href="/arcade/working-with-duck">Working With Duck</a> require the opposite ownership rule: exactly one pointer owns a gesture at a time, and a stray second finger touching elsewhere on the canvas must never steal or abort the active drag. When a pointer presses down on the canvas, the handler exits immediately if another gesture is already active. Otherwise it captures the pointer and records the active gesture mode and pointer identity. Move, finish, cancel, and lost-capture handlers all verify pointer ownership before touching gesture state. A clean finish commits the throw or drop, while cancellation or lost capture aborts the gesture without triggering an accidental release. On browsers without Pointer Events support, a mouse-and-touch fallback routes through the exact same ownership rules.</p>

<h2>A monotonic simulation clock that survives pauses and overlays</h2>

<p>Clean input boundaries control how events enter a game. Clean timing boundaries control what happens when the loop stops and restarts. The <a href="https://www.w3.org/TR/hr-time-3/">W3C High Resolution Time Level 3 specification</a> guarantees a monotonic clock through high-resolution timestamps that never tick backward during a document's lifetime. Passing that raw clock directly into gameplay timers is tempting, and mixing it with loop-relative elapsed time caused a subtle freeze bug in <a href="/arcade/retro-labyrinth">Retro Labyrinth</a>.</p>

<p>In Retro Labyrinth, the simulation loop runs only while play is active, unpaused, and backed by a mounted canvas painter. Originally, entering a boss room armed the boss using the browser's monotonic wall clock, while the animation hook passed frame elapsed time measured from the start of the current loop run, which reset to zero whenever a pause menu, tab switch, or shop overlay halted and restarted the loop. Closing the shop overlay rewound the loop timestamp behind the boss's scheduled attack timers, leaving bosses permanently stuck in their boot state and unable to fire.</p>

<p>Decoupling simulation time from both wall-clock time and loop-restart time fixed the entire class of bugs. A single simulation clock accumulator starts at zero and advances only when the active loop ticks, clamping every incoming frame delta to a 40-millisecond ceiling (a 25 frames-per-second floor) so a backgrounded tab can never inject a multi-second jump. Entering a room arms boss cooldowns against that simulation clock. While the game is paused, hidden, or covered by an overlay, the simulation clock freezes cleanly. When play resumes, combat continues from the exact millisecond it stopped.</p>

<h2>What stays clean when the boundaries hold</h2>

<p>Consolidating these layers changed day-to-day maintenance across all twelve arcade games. Adding a binding to an action map updates keyboard dispatch, gamepad polling, HUD modality hints, the cabinet strip, and the field manual in one edit. Isolating multi-pointer touch holds from single-owner canvas drags wiped out ghost-touch bugs that only showed up on phones. Routing every gameplay timer through a clamped monotonic simulation clock turned pause menus and tab switches into harmless no-ops.</p>

<p>Every browser specification involved here is mature and well documented. Reliability comes from honoring the contracts those specs already provide and keeping one narrow seam between browser events and game state. You can play all twelve cabinets in the <a href="/arcade">arcade</a>, or read related browser-graphics engineering notes in <a href="/blog/sub-pixel-canvas-deterministic-browser-physics">Deterministic 60 Hz Browser Physics, Zero-Allocation Loops, and High-DPI Canvas Rendering</a>, <a href="/blog/one-game-three-screens">One Game, Three Screens</a>, <a href="/blog/offscreen-canvas-caching-object-pools-and-calm-motion-fx">Offscreen Canvas Caching, Object Pools, and Calm-Motion FX</a>, and <a href="/blog/gamepad-input-modality-lazy-hotplug-pause-and-visibility-gated-polling">Gamepad Input Modality, Lazy Hotplug Pause, and Visibility-Gated Polling</a>.</p>
`.trim(),
};
