import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-33",
  slug: "web-audio-gesture-activation-gain-buses-and-named-haptics",
  title:
    "Shared Web Audio Activation, Dual Gain Buses, and Named Haptics in Browser Games",
  dek: "How browser games gate one shared AudioContext on trusted user gestures, route procedural synthesis through live sound and music gain buses, handle the iOS hardware mute switch honestly, and standardize haptic patterns.",
  pillar: "browser-graphics-engineering",
  tags: "browser-graphics, web-audio, audio-context, gain-node, haptics, vibration-api, ios-safari",
  published: true,
  reading_time_minutes: 6,
  hero_image_url: null,
  created_at: new Date("2026-12-18T12:00:00.000Z"),
  updated_at: new Date("2026-12-30T18:20:00.000Z"),
  body: `
<p>Browser game audio fails in quiet, frustrating ways. On desktop Chrome, a freshly constructed audio context starts suspended until the player clicks or presses a key. On mobile Safari, switching apps or locking the screen suspends an active context, and flipping the physical silent switch on the side of an iPhone mutes Web Audio completely without raising an error or exposing a single signal to JavaScript. If every mini-game spins up its own audio context, you also collide with per-tab hardware limits and lose any central place to balance sound effects against background music.</p>

<p>Earlier posts in this pillar covered <a href="/blog/arcade-input-pointer-capture-and-monotonic-game-clocks">unified input maps, pointer capture, and monotonic game clocks</a> and <a href="/blog/offscreen-canvas-caching-object-pools-and-calm-motion-fx">offscreen canvas caches, bounded particle pools, and calm-motion FX</a>. Across the <a href="/arcade">arcade</a>, pairing those rendering and input boundaries with one shared Web Audio lifecycle, two persistent gain buses, a one-time iOS silent-switch hint, and a small catalog of named haptic cues keeps sound and touch feedback predictable across phones and desktops.</p>

<h2>Gating one shared audio context on trusted user gestures</h2>

<p>The <a href="https://www.w3.org/TR/webaudio/">W3C Web Audio API 1.1 specification</a> defines the audio context lifecycle across suspended, running, and closed states, along with the resume method for bringing a suspended context back to active playback. The <a href="https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Best_practices">MDN Web Audio API best practices guide</a> recommends creating or resuming the context inside a user gesture handler because browser autoplay policies block unprompted sound.</p>

<p>Owning a single lazily created shared context solves both autoplay gating and per-tab resource limits. Before any user gesture occurs, asking for the shared context returns null unless a caller explicitly opts in for an isolated test or legacy path. Once a genuine gesture lands, or once the browser's user activation state reports prior interaction, every game and music loop reuses that exact same context.</p>

<p>To wire activation across every cabinet without duplicating DOM listeners inside individual games, a single activation installer attaches passive, capture-phase listeners for pointer-down, touch-start, key-down, and click events. Two small guardrails prevent noisy false starts:</p>

<ul>
  <li>Trusted event filtering checks whether the browser marked the event as user-initiated. When user activation APIs are present, scripted synthetic clicks return false so they never consume the first-gesture path, while headless test environments without user activation still stay ergonomic to drive.</li>
  <li>Deferred gating respects initial mute state. If a cabinet mounts while site sound is muted, the first tap records that a user gesture occurred, skips constructing an idle audio context, and leaves the listeners armed. As soon as the player unmutes and interacts again, the next trusted gesture activates audio and removes the gesture listeners.</li>
</ul>

<p>Mobile browsers also interrupt audio long after startup. When a player switches tabs, takes a phone call, or returns from the browser's back-forward cache, the context can sit in a suspended or interrupted state even though a gesture already happened. Global document visibility and window page-show listeners resume the shared context automatically when the page returns to the foreground, and unpausing an arcade cabinet re-syncs gain levels and resumes the context if it stalled during the pause.</p>

<h2>Dual gain buses for live sound and music mixing</h2>

<p>The <a href="https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Best_practices">MDN Web Audio API best practices guide</a> recommends gain nodes as the standard mechanism for controlling volume across an audio graph. In an arcade where players often dial background music down while keeping jump and collision effects loud, wiring oscillators straight to the hardware destination forces every call site to poll volume settings manually and leaves running loops stuck at their starting loudness.</p>

<p>The moment the shared audio context initializes, it allocates two persistent gain buses, one for sound effects and one for background music, and connects both directly to the audio destination. Both gain values synchronize immediately with the cabinet's stored device settings and subscribe to live slider changes, clamped cleanly between zero and one. Dragging the music slider adjusts active loops in real time without restarting a single note.</p>

<p>Every synthesized tone, melody sequence, and filtered noise burst routes through a predictable output hierarchy. If a visualizer has attached an explicit analysis tap belonging to the same audio context, output flows into that tap first. Otherwise, shared-context playback routes into the music or sound gain bus, falling back to the raw destination only when running on an injected standalone context. Checking context equality before returning a bus prevents cross-context connection errors in isolated tests. When a cabinet unmounts, channel multipliers reset to full headroom so non-arcade pages never inherit a muted or attenuated mix.</p>

<h2>Surfacing the iOS hardware mute switch honestly</h2>

<p>iOS and iPadOS Safari introduce an extra quirk that trips up players and engineers alike. Web Audio plays on the system ringer session by default, so when the physical mute switch on the side of an iPhone is flipped, a running audio context produces total silence with zero exceptions and no state change. A player who just turned sound on inside the game naturally assumes the audio is broken.</p>

<p>Because browsers expose no API to inspect the physical switch, the honest fix is a lightweight, one-time UI hint. Device detection checks the user agent for iPhone, iPad, and iPod while also catching desktop-mode iPadOS browsers that report a Mac platform alongside multi-touch points, returning false safely during server rendering. Whenever the synthesis engine starts its first audible tone or noise buffer on an iOS device, it notifies subscribed cabinets once per session inside a guarded callback so a UI error can never interrupt sound playback.</p>

<p>On receiving that notification, the active cabinet displays a brief, polite status banner reminding the player that sound is enabled and to check their device silent switch if they hear nothing. The banner announces politely to assistive technology, includes an immediate dismiss button, auto-hides after five seconds, and cleans up both its timer and subscription on unmount.</p>

<h2>Named haptic patterns gated by player preference and capability</h2>

<p>For touch devices that support vibration, the <a href="https://www.w3.org/TR/vibration/">W3C Vibration API</a> defines vibration patterns as either a single millisecond duration or an alternating sequence of vibration and pause durations passed to the browser vibration method.</p>

<p>Scattering raw millisecond arrays across a dozen games makes tactile feedback feel inconsistent and difficult to mute globally. Wrapping browser vibration behind five frozen, named patterns keeps every game speaking the same tactile vocabulary:</p>

<ul>
  <li>Light tap at 15 milliseconds for button presses and subtle touch confirmations.</li>
  <li>Two-pulse success cue for scored points, cleared waves, and completed objectives.</li>
  <li>Double-tap warning cue for timer alerts and near-miss hazards.</li>
  <li>Solid 40-millisecond heavy pulse for collisions and boss impacts.</li>
  <li>Three-pulse failure cadence for lost lives and failed rounds.</li>
</ul>

<p>Resolving a named cue returns a fresh mutable copy so callers can never mutate the shared definitions, while raw millisecond patterns remain supported where needed. Before calling the browser API, the haptics helper checks the player's stored haptics preference and exits early when disabled, except when a settings screen passes an explicit preview override. It checks feature presence defensively, swallows browser policy rejections silently, and exposes a capability query so settings drawers can tell players upfront when their browser does not support vibration instead of rendering a dead toggle.</p>

<h2>Trade-offs and platform boundaries</h2>

<p>Sharing one audio context and two gain buses keeps tab memory low and lets volume sliders take effect immediately on every running loop, at the cost of explicit context ownership. Any helper holding an audio node has to verify that the node belongs to the active context, and isolated unit tests must reset module-level activation state between cases so prior gestures never leak across assertions. I prefer that explicit reset discipline over spinning up a fresh hardware context for every mini-game.</p>

<p>Keeping platform limits visible is equally worthwhile. On iOS Safari, a five-second status banner cannot flip the physical silent switch for the player, and the Vibration API remains unavailable on iOS WebKit and most desktop browsers. Checking vibration support upfront, surfacing the one-time iOS silent-switch hint on first playback, and building the audio lifecycle directly on the W3C Web Audio API, MDN best practices, and the W3C Vibration API keeps every failure mode honest across phones and desktops. You can test the shared audio mixer and haptics toggles live in the <a href="/arcade">arcade</a>.</p>
`.trim(),
};
