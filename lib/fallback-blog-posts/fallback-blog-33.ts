import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-33",
  slug: "web-audio-gesture-activation-gain-buses-and-named-haptics",
  title:
    "Shared Web Audio activation, dual GainNode buses, and named haptics in browser games",
  dek: "How browser games gate one shared AudioContext on trusted user gestures, route procedural synthesis through sound and music GainNode buses, warn iOS players about the hardware mute switch, and map named haptic patterns onto navigator.vibrate.",
  pillar: "browser-graphics-engineering",
  tags: "browser-graphics, web-audio, audio-context, gain-node, haptics, vibration-api, ios-safari, typescript",
  published: true,
  reading_time_minutes: 7,
  hero_image_url: null,
  created_at: new Date("2026-12-18T12:00:00.000Z"),
  updated_at: new Date("2026-12-18T12:00:00.000Z"),
  body: `
<p>Browser game audio breaks in quiet ways. On desktop Chrome, a freshly constructed <code>AudioContext</code> often starts in the <code>"suspended"</code> state until the player clicks or presses a key. On mobile Safari, switching apps or locking the screen suspends an active context, and the hardware silent switch can mute Web Audio completely without exposing any signal to JavaScript. If every mini-game creates its own context, you also hit per-tab hardware limits and lose any central place to balance sound effects against background music.</p>
<p>Earlier posts in this pillar covered <a href="/blog/arcade-input-pointer-capture-and-monotonic-game-clocks">declarative action maps, pointer capture, and monotonic clocks</a> and <a href="/blog/offscreen-canvas-caching-object-pools-and-calm-motion-fx">offscreen canvas caches, bounded particle pools, and calm-motion FX</a>. On <code>main</code>, I paired those rendering and input layers with one shared Web Audio lifecycle in <code>lib/audio/unlock.ts</code>, procedural synthesis routing in <code>lib/audio/sound-engine.ts</code>, cabinet lifecycle hooks in <code>components/arcade/PlayCabinet.tsx</code>, and a named haptics module in <code>lib/haptics.ts</code>.</p>

<h2>Gating one shared AudioContext on trusted gestures</h2>
<p>The <a href="https://www.w3.org/TR/webaudio/">W3C Web Audio API 1.1 specification</a> defines <code>BaseAudioContext</code> and its <code>AudioContextState</code> lifecycle (<code>"suspended"</code>, <code>"running"</code>, and <code>"closed"</code>), along with <code>resume()</code> for transitioning a suspended context back to active playback. The <a href="https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Best_practices">MDN Web Audio API best practices guide</a> recommends creating or resuming the context inside a user gesture handler because browser autoplay policies block unprompted audio.</p>
<p><code>lib/audio/unlock.ts</code> owns a single module-level <code>sharedContext</code> created lazily inside <code>ensureSharedAudioContext</code>, falling back from <code>globalThis.AudioContext</code> to <code>window.webkitAudioContext</code> where needed. Calling <code>getSharedAudioContext()</code> before any gesture returns <code>null</code> unless a caller passes <code>{ allowWithoutGesture: true }</code> (used by legacy non-gesture callers and unit tests). Once a gesture happens, or once <code>navigator.userActivation.hasBeenActive</code> reports true, <code>hasAudioGesture()</code> returns true and subsequent calls reuse the same context.</p>
<p>To wire that across every cabinet without coupling individual games to DOM listeners, <code>installAudioUnlockListeners</code> attaches capture-phase, passive listeners for the four events in <code>GESTURE_EVENTS</code>: <code>pointerdown</code>, <code>touchstart</code>, <code>keydown</code>, and <code>click</code>. Two details prevent noisy false starts:</p>
<ul>
  <li>Trusted event filtering: <code>isTrustedGestureEvent</code> accepts events where <code>event.isTrusted</code> is true. When a browser exposes <code>navigator.userActivation</code>, synthetic untrusted events (such as scripted clicks) return <code>false</code> so they never consume the first-gesture path. In environments without <code>navigator.userActivation</code>, such as jsdom tests, synthetic events still pass through so test harnesses stay ergonomic.</li>
  <li>Deferred gating with <code>shouldUnlock</code>: if a cabinet mounts while site sound is muted, <code>PlayCabinet.tsx</code> passes <code>shouldUnlock: () =&gt; getSoundEngine().isSoundAllowed()</code> on <code>document</code>. When the player taps while muted, <code>handleGesture</code> sets <code>gestureUnlocked = true</code> so the gesture is recorded, skips creating the <code>AudioContext</code>, and leaves the listeners armed. As soon as the player unmutes and interacts again, the next trusted gesture calls <code>unlockAudio()</code> and removes the gesture listeners.</li>
</ul>

<pre><code class="language-typescript">const GESTURE_EVENTS = [
  "pointerdown",
  "touchstart",
  "keydown",
  "click",
] as const;

const handleGesture = (event: Event) =&gt; {
  if (!isTrustedGestureEvent(event)) return;
  gestureUnlocked = true;
  if (shouldUnlock &amp;&amp; !shouldUnlock()) {
    return;
  }
  removeGestureListeners();
  unlockAudio();
};</code></pre>

<p>Mobile browsers also interrupt audio after it starts. When a player switches tabs, takes a phone call, or returns from bfcache, the context can sit in <code>"suspended"</code> or <code>"interrupted"</code> even though a gesture already occurred. <code>attachGlobalLifecycleListeners</code> registers a <code>visibilitychange</code> listener on <code>document</code> (calling <code>resumeAudio()</code> whenever <code>document.visibilityState === "visible"</code>) and a <code>pageshow</code> listener on <code>window</code>. Inside <code>components/arcade/PlayCabinet.tsx</code>, a cabinet effect also subscribes to <code>pauseController.onResume(() =&gt; { void resumeAudio(); })</code>, so resuming a paused game re-syncs gain levels and calls <code>sharedContext.resume()</code> if the context stalled during the pause.</p>

<h2>Dual GainNode buses and procedural synthesis routing</h2>
<p>The <a href="https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Best_practices">MDN Web Audio API best practices guide</a> points to <code>GainNode</code> as the standard way to control volume across an audio graph. In an arcade where players can turn music down while keeping jump and collision effects loud, routing oscillators straight to <code>ctx.destination</code> forces every call site to poll settings manually and leaves already-playing loops stuck at their starting volume.</p>
<p>When <code>ensureSharedAudioContext</code> initializes the shared context, it calls <code>ensureGainBuses(ctx)</code> in <code>lib/audio/unlock.ts</code>. That helper allocates two persistent <code>GainNode</code> instances (<code>sound</code> and <code>music</code>), connects both to <code>ctx.destination</code>, calls <code>syncAudioBusVolumes()</code> immediately, and subscribes to <code>arcadeDeviceSettingsSlice</code> so any slider move in the cabinet settings updates <code>soundGainNode.gain.value</code> and <code>musicGainNode.gain.value</code> live, clamped to <code>[0, 1]</code>.</p>
<p>Callers fetch a bus through <code>getAudioGainNode(bus, forContext)</code>. The optional <code>forContext</code> guard matters in tests and isolated components: if a caller passes a mock or standalone <code>AudioContext</code> that does not equal <code>sharedContext</code>, <code>getAudioGainNode</code> returns <code>null</code> so the engine never attempts a cross-context <code>connect()</code> call.</p>
<p>In <code>lib/audio/sound-engine.ts</code>, <code>SoundEngine.getAudioContext()</code> delegates to <code>getSharedAudioContext({ allowWithoutGesture: true })</code> when no custom context was injected, and marks <code>this.usesSharedContext = true</code>. Every synthesized tone in <code>scheduleTone</code> (invoked by <code>playTone</code> and <code>playSequence</code>) and every filtered burst in <code>playNoise</code> terminates at <code>this.outputFor(ctx, channel)</code>:</p>

<pre><code class="language-typescript">private outputFor(
  ctx: AudioContext,
  channel: SoundChannel = "sfx"
): AudioNode {
  const tap = this.outputTap;
  if (tap &amp;&amp; tap.context === ctx) return tap;
  if (this.usesSharedContext) {
    const bus = getAudioGainNode(
      channel === "music" ? "music" : "sound",
      ctx
    );
    if (bus) return bus;
  }
  return ctx.destination;
}</code></pre>

<p>The routing order stays predictable: an explicit <code>outputTap</code> (such as an <code>AnalyserNode</code> for a visualizer) wins if it belongs to the same context, then the shared <code>music</code> or <code>sound</code> <code>GainNode</code> bus, and finally <code>ctx.destination</code> as a fallback. <code>PlayCabinet.tsx</code> also mirrors <code>deviceSettings.sound</code> and <code>deviceSettings.music</code> into <code>engine.setChannelVolume("sfx", ...)</code> and <code>engine.setChannelVolume("music", ...)</code> while mounted, resetting both channels to <code>1</code> on unmount so non-arcade pages inherit full channel headroom.</p>

<h2>One-time iOS silent-switch hint</h2>
<p>iOS and iPadOS Safari have an extra quirk: Web Audio plays on the ringer audio session by default, so if the physical mute switch on the side of an iPhone is flipped, a running <code>AudioContext</code> produces total silence with zero errors and no state change. A player who enabled sound inside the cabinet naturally assumes the game audio is broken.</p>
<p>Because browsers expose no API to read the hardware mute switch, <code>lib/audio/unlock.ts</code> treats it as a lightweight one-time UI hint. <code>isIosDevice</code> checks <code>navigator.userAgent</code> against <code>/\b(iPad|iPhone|iPod)\b/i</code> and catches iPadOS desktop-mode user agents with <code>platform === "MacIntel" &amp;&amp; (maxTouchPoints ?? 0) &gt; 1</code>, returning <code>false</code> safely during SSR.</p>
<p>Whenever <code>SoundEngine</code> starts an oscillator in <code>scheduleTone</code> or a buffer source in <code>playNoise</code>, it calls <code>notifyAudioPlaybackStarted()</code>. On non-iOS devices, or after the hint has already fired once in the session, the call returns <code>false</code> immediately. On the first audible iOS playback, it sets <code>iosHintShown = true</code> and invokes every listener registered via <code>subscribeIosSoundHint</code> inside a <code>try/catch</code> so a UI failure never interrupts audio playback.</p>
<p><code>components/arcade/PlayCabinet.tsx</code> subscribes to that event on mount. When notified, it sets <code>showIosSoundHint(true)</code> and starts a 5-second timer to hide the banner automatically. The banner renders <code>IOS_SILENT_SWITCH_HINT</code> (<code>"Sound is on. Check your device silent switch if you hear nothing."</code>) in a polite status region (<code>role="status"</code>, <code>aria-live="polite"</code>, <code>data-testid="ios-sound-hint"</code>) with an <code>OK</code> button for immediate dismissal, and cleans up both the subscription and timer on unmount.</p>

<h2>Named haptics gated by device settings</h2>
<p>For touch interactions on devices that support vibration, the <a href="https://www.w3.org/TR/vibration/">W3C Vibration API</a> defines <code>VibratePattern</code> (a single millisecond duration or an alternating array of vibration and pause durations) and the <code>navigator.vibrate(pattern)</code> processing algorithm.</p>
<p>Scattering raw millisecond arrays like <code>[35, 30, 35, 30, 50]</code> across twelve games makes tactile feedback inconsistent and hard to mute globally. <code>lib/haptics.ts</code> wraps <code>navigator.vibrate</code> behind five frozen named patterns in <code>HAPTIC_PATTERNS</code>:</p>
<ul>
  <li><code>tap</code>: <code>15</code> ms for button presses and light touch confirmations.</li>
  <li><code>success</code>: <code>[15, 40, 25]</code> ms for scored points, cleared waves, or completed objectives.</li>
  <li><code>warning</code>: <code>[25, 35, 25]</code> ms for timer warnings or near-miss hazards.</li>
  <li><code>heavy</code>: <code>40</code> ms for solid collisions and boss impacts.</li>
  <li><code>fail</code>: <code>[35, 30, 35, 30, 50]</code> ms for failed rounds or lost lives.</li>
</ul>
<p><code>resolveHapticPattern</code> maps a <code>HapticPatternName</code> (or raw <code>number | number[]</code> for backward compatibility) into a fresh mutable duration or array copy so callers cannot mutate the frozen definitions. <code>triggerHaptic(pattern = "tap", options)</code> checks <code>getDeviceSettings().haptics</code> first and exits early when vibration is turned off, unless <code>options?.force</code> is true for a live settings preview. It then guards <code>typeof navigator !== "undefined" &amp;&amp; typeof navigator.vibrate === "function"</code> and catches policy rejections silently. Finally, <code>canVibrate()</code> exposes the same capability check so settings sheets can tell the player when the browser does not support vibration instead of presenting a dead toggle.</p>

<h2>Verifying audio lifecycle and haptics in unit tests</h2>
<p>Browser audio and vibration regressions are easy to miss on a desktop monitor with speakers muted. Two Vitest suites on <code>main</code> pin these contracts in jsdom without requiring real audio hardware:</p>
<ul>
  <li><code>__tests__/audio-unlock.test.tsx</code> covers ten behaviors: verifying no <code>AudioContext</code> is created before a gesture and activation happens once on first gesture, resuming suspended contexts on <code>visibilitychange</code> (visible) and <code>pageshow</code>, routing shared <code>sound</code> and <code>music</code> <code>GainNode</code> buses to <code>ctx.destination</code> while tracking live device settings updates, routing <code>TeMusicLoop</code> output through the shared <code>music</code> bus, resuming shared audio when <code>PlayCabinet</code> exits pause, detecting iOS browsers and triggering the one-time hint once, rendering the <code>ios-sound-hint</code> banner inside <code>PlayCabinet</code> on first iOS sound, deferring context creation when <code>shouldUnlock</code> returns false, ignoring untrusted synthetic clicks when <code>navigator.userActivation</code> exists, and keeping <code>window</code> free of <code>keydown</code> listeners when a muted cabinet mounts.</li>
  <li><code>__tests__/haptics.test.ts</code> covers four behaviors: mapping all five named patterns (<code>tap</code>, <code>success</code>, <code>warning</code>, <code>heavy</code>, <code>fail</code>) through <code>resolveHapticPattern</code> to <code>navigator.vibrate</code>, preserving raw millisecond durations and arrays, gating vibration on <code>setDeviceSettings({ haptics })</code> while honoring <code>{ force: true }</code>, and no-oping safely when <code>navigator.vibrate</code> is absent or throws.</li>
</ul>

<h2>Trade-offs I would keep</h2>
<p>Sharing one <code>AudioContext</code> and two gain buses keeps tab resource usage low and makes volume sliders apply immediately to every running loop, at the cost of explicit context ownership. Any helper that holds a node reference has to check that the node belongs to the active context (as <code>getAudioGainNode</code> and <code>setOutputTap</code> do), and tests must call <code>resetAudioUnlockState()</code> between cases so module-level state never leaks across assertions. I prefer that explicit reset discipline over spinning up a fresh context per cabinet.</p>
<p>I also keep the platform limits explicit. On iOS Safari, a 5-second status banner cannot flip the physical silent switch for the player, and <code>navigator.vibrate</code> is unavailable altogether on iOS WebKit and most desktop browsers. Checking <code>canVibrate()</code> up front, surfacing the one-time iOS silent-switch hint when playback starts, and grounding the lifecycle in the <a href="https://www.w3.org/TR/webaudio/">W3C Web Audio API 1.1</a>, <a href="https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Best_practices">MDN Web Audio API best practices</a>, and <a href="https://www.w3.org/TR/vibration/">W3C Vibration API</a> keeps the failure modes transparent across phones and desktops.</p>
`.trim(),
};
