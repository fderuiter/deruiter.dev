/**
 * Shared Web Audio unlock, interruption recovery, gain bus routing, and
 * one-time iOS silent-switch hint (#2363).
 *
 * Manages one shared `AudioContext` across the arcade, unlocked on the first
 * user gesture, resumed when the page returns (`visibilitychange`, `pageshow`)
 * or when a cabinet resumes from pause, and routed through shared `sound` and
 * `music` `GainNode` buses synced to the device settings slice.
 */

import {
  arcadeDeviceSettingsSlice,
  getDeviceSettings,
  subscribe,
} from "@/lib/arcade/device-settings";
import { clamp } from "@/lib/game-utils";

/** Shared output bus name corresponding to device `sound` and `music` settings. */
export type AudioBus = "sound" | "music";

/** Options for acquiring the shared `AudioContext`. */
export interface SharedAudioContextOptions {
  /**
   * When true, allows creating the `AudioContext` even if no DOM gesture event
   * has been observed yet (used by legacy non-gesture callers and unit tests).
   * Does not mark a user gesture as seen.
   */
  readonly allowWithoutGesture?: boolean;
}

/** Options for installing first-gesture unlock and lifecycle resume listeners. */
export interface InstallAudioUnlockOptions {
  /**
   * Optional event target for gesture listeners. Defaults to `window` in
   * capture phase so both window-level and nested DOM gestures are observed.
   */
  readonly target?: EventTarget | null;
  /**
   * Optional predicate checked before allocating/resuming the shared
   * `AudioContext` on a trusted gesture. When it returns `false` (for example
   * while the site is muted or bypassed), the gesture is still recorded for
   * `hasAudioGesture()`, no `AudioContext` is created, and listeners remain
   * armed so a later gesture once sound is allowed still unlocks audio.
   */
  readonly shouldUnlock?: () => boolean;
}

/** Minimal navigator shape used by {@link isIosDevice} for safe detection. */
export interface IosDeviceNavigator {
  readonly userAgent?: string;
  readonly platform?: string;
  readonly maxTouchPoints?: number;
}

/** One-time iOS hint message shown when the first sound plays on iOS. */
export const IOS_SILENT_SWITCH_HINT =
  "Sound is on. Check your device silent switch if you hear nothing.";

type AudioContextConstructor = new () => AudioContext;

const GESTURE_EVENTS = [
  "pointerdown",
  "touchstart",
  "keydown",
  "click",
] as const;

let sharedContext: AudioContext | null = null;
let sharedContextCtor: AudioContextConstructor | null = null;
let soundGainNode: GainNode | null = null;
let musicGainNode: GainNode | null = null;
let gainBusContext: AudioContext | null = null;
let gestureUnlocked = false;
let settingsUnsubscribe: (() => void) | null = null;
let lifecycleListenersCount = 0;
let lifecycleCleanup: (() => void) | null = null;
let iosHintShown = false;
const iosHintListeners = new Set<() => void>();

function getAudioContextConstructor(): AudioContextConstructor | null {
  if (
    typeof window === "undefined" &&
    typeof globalThis.AudioContext === "undefined"
  ) {
    return null;
  }

  const ctor =
    globalThis.AudioContext ||
    (typeof window !== "undefined"
      ? (
          window as typeof window & {
            webkitAudioContext?: AudioContextConstructor;
          }
        ).webkitAudioContext
      : undefined);

  return typeof ctor === "function" ? ctor : null;
}

function disconnectGainBuses(): void {
  try {
    soundGainNode?.disconnect();
  } catch {
    // Ignore disconnect failures on mocked or already-disconnected nodes
  }
  try {
    musicGainNode?.disconnect();
  } catch {
    // Ignore disconnect failures on mocked or already-disconnected nodes
  }
  soundGainNode = null;
  musicGainNode = null;
  gainBusContext = null;
  if (settingsUnsubscribe) {
    settingsUnsubscribe();
    settingsUnsubscribe = null;
  }
}

/**
 * Syncs the shared `sound` and `music` `GainNode` bus levels with the current
 * device settings from `@/lib/arcade`.
 */
export function syncAudioBusVolumes(): void {
  if (!soundGainNode && !musicGainNode) return;
  const settings = getDeviceSettings();
  const soundLevel = clamp(settings.sound, 0, 1);
  const musicLevel = clamp(settings.music, 0, 1);

  if (soundGainNode?.gain) {
    soundGainNode.gain.value = soundLevel;
  }
  if (musicGainNode?.gain) {
    musicGainNode.gain.value = musicLevel;
  }
}

function ensureGainBuses(
  ctx: AudioContext
): { readonly sound: GainNode; readonly music: GainNode } | null {
  if (gainBusContext === ctx && soundGainNode && musicGainNode) {
    return { sound: soundGainNode, music: musicGainNode };
  }

  if (typeof ctx.createGain !== "function") {
    return null;
  }

  disconnectGainBuses();

  try {
    const sound = ctx.createGain();
    const music = ctx.createGain();
    if (ctx.destination) {
      sound.connect(ctx.destination);
      music.connect(ctx.destination);
    }
    soundGainNode = sound;
    musicGainNode = music;
    gainBusContext = ctx;
    syncAudioBusVolumes();
    settingsUnsubscribe = subscribe(
      arcadeDeviceSettingsSlice,
      syncAudioBusVolumes
    );
    return { sound, music };
  } catch {
    disconnectGainBuses();
    return null;
  }
}

function attachGlobalLifecycleListeners(): void {
  if (lifecycleCleanup || typeof window === "undefined") return;

  const handleVisibilityChange = () => {
    if (
      typeof document !== "undefined" &&
      document.visibilityState === "visible"
    ) {
      void resumeAudio();
    }
  };

  const handlePageShow = () => {
    void resumeAudio();
  };

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleVisibilityChange);
  }
  window.addEventListener("pageshow", handlePageShow);

  lifecycleCleanup = () => {
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    }
    window.removeEventListener("pageshow", handlePageShow);
    lifecycleCleanup = null;
  };
}

function ensureSharedAudioContext(): AudioContext | null {
  const Ctor = getAudioContextConstructor();
  if (!Ctor) {
    if (sharedContext) {
      disconnectGainBuses();
      sharedContext = null;
      sharedContextCtor = null;
    }
    return null;
  }

  if (
    sharedContext &&
    sharedContext.state !== "closed" &&
    sharedContextCtor === Ctor
  ) {
    ensureGainBuses(sharedContext);
    return sharedContext;
  }

  disconnectGainBuses();

  try {
    const ctx = new Ctor();
    sharedContext = ctx;
    sharedContextCtor = Ctor;
    ensureGainBuses(ctx);
    attachGlobalLifecycleListeners();
    return ctx;
  } catch {
    sharedContext = null;
    sharedContextCtor = null;
    return null;
  }
}

/**
 * Reports whether a user gesture has unlocked Web Audio in this page session.
 */
export function hasAudioGesture(): boolean {
  if (gestureUnlocked) return true;
  if (typeof navigator !== "undefined") {
    const activation = (
      navigator as Navigator & {
        userActivation?: { hasBeenActive: boolean };
      }
    ).userActivation;
    if (activation?.hasBeenActive === true) return true;
  }
  return false;
}

/**
 * Reports whether the shared `AudioContext` has been created and is not closed.
 */
export function isAudioUnlocked(): boolean {
  return Boolean(sharedContext && sharedContext.state !== "closed");
}

/**
 * Unlocks and returns the single shared `AudioContext`. Safe to call from any
 * user gesture handler; repeated calls reuse the same context and resume it if
 * suspended.
 */
export function unlockAudio(): AudioContext | null {
  gestureUnlocked = true;
  const ctx = ensureSharedAudioContext();
  if (!ctx) return null;
  syncAudioBusVolumes();
  if (ctx.state !== "running" && typeof ctx.resume === "function") {
    try {
      const result = ctx.resume();
      if (result && typeof result.catch === "function") {
        result.catch(() => {});
      }
    } catch {
      // Ignore resume rejection outside gesture context
    }
  }
  return ctx;
}

/**
 * Returns the shared `AudioContext`, creating it lazily once a user gesture has
 * occurred (or immediately when `allowWithoutGesture` is true).
 */
export function getSharedAudioContext(
  options: SharedAudioContextOptions = {}
): AudioContext | null {
  if (!options.allowWithoutGesture && !hasAudioGesture()) {
    return null;
  }
  const ctx = ensureSharedAudioContext();
  if (!ctx) return null;
  if (ctx.state === "suspended" && typeof ctx.resume === "function") {
    try {
      const result = ctx.resume();
      if (result && typeof result.catch === "function") {
        result.catch(() => {});
      }
    } catch {
      // Ignore resume failure
    }
  }
  return ctx;
}

/**
 * Returns the shared `sound` or `music` `GainNode` bus routed to
 * `ctx.destination`, or `null` if no matching shared context is active.
 *
 * @param bus - Target audio bus (`"sound"` or `"music"`).
 * @param forContext - Optional `AudioContext` to match so callers using an
 *   isolated mock context fall back to `ctx.destination` instead of crossing
 *   audio graphs.
 */
export function getAudioGainNode(
  bus: AudioBus,
  forContext?: AudioContext | null
): GainNode | null {
  if (!sharedContext || sharedContext.state === "closed") return null;
  if (forContext && forContext !== sharedContext) return null;
  const buses = ensureGainBuses(sharedContext);
  if (!buses) return null;
  return bus === "music" ? buses.music : buses.sound;
}

/**
 * Resumes the shared `AudioContext` if it was suspended by a background
 * interruption, tab switch, or cabinet pause, and re-syncs device volume buses.
 */
export async function resumeAudio(): Promise<void> {
  if (!sharedContext || sharedContext.state === "closed") return;
  syncAudioBusVolumes();
  if (
    sharedContext.state !== "running" &&
    typeof sharedContext.resume === "function"
  ) {
    try {
      await sharedContext.resume();
    } catch {
      // Ignore browser autoplay policy rejections
    }
  }
}

function isTrustedGestureEvent(event?: Event): boolean {
  if (!event) return true;
  if (event.isTrusted) return true;
  const hasUserActivationApi =
    typeof navigator !== "undefined" &&
    "userActivation" in navigator &&
    (
      navigator as Navigator & {
        userActivation?: { hasBeenActive: boolean };
      }
    ).userActivation != null;
  if (hasUserActivationApi) {
    return false;
  }
  return true;
}

function isEventTarget(value: unknown): value is EventTarget {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as EventTarget).addEventListener === "function" &&
    typeof (value as EventTarget).removeEventListener === "function"
  );
}

/**
 * Attaches first-gesture unlock listeners (`pointerdown`, `touchstart`,
 * `keydown`, `click`) and lifecycle resume hooks (`visibilitychange`,
 * `pageshow`). Returns a cleanup function.
 *
 * @param targetOrOptions - Optional event target or options object. Defaults to
 *   `window` in capture phase so both window-level and nested DOM gestures are
 *   observed.
 */
export function installAudioUnlockListeners(
  targetOrOptions?: EventTarget | InstallAudioUnlockOptions | null
): () => void {
  if (typeof window === "undefined") return () => {};

  const options: InstallAudioUnlockOptions = isEventTarget(targetOrOptions)
    ? { target: targetOrOptions }
    : (targetOrOptions ?? {});
  const eventTarget: EventTarget = options.target ?? window;
  const shouldUnlock = options.shouldUnlock;

  lifecycleListenersCount += 1;
  attachGlobalLifecycleListeners();

  let gestureActive = !gestureUnlocked || !isAudioUnlocked();

  const removeGestureListeners = () => {
    if (!gestureActive) return;
    gestureActive = false;
    for (const eventName of GESTURE_EVENTS) {
      eventTarget.removeEventListener(eventName, handleGesture, true);
    }
  };

  const handleGesture = (event: Event) => {
    if (!isTrustedGestureEvent(event)) return;
    gestureUnlocked = true;
    if (shouldUnlock && !shouldUnlock()) {
      return;
    }
    removeGestureListeners();
    unlockAudio();
  };

  if (gestureActive) {
    for (const eventName of GESTURE_EVENTS) {
      eventTarget.addEventListener(eventName, handleGesture, {
        capture: true,
        passive: true,
      });
    }
  }

  let cleanedUp = false;
  return () => {
    if (cleanedUp) return;
    cleanedUp = true;
    removeGestureListeners();
    lifecycleListenersCount = Math.max(0, lifecycleListenersCount - 1);
    if (lifecycleListenersCount === 0 && !sharedContext && lifecycleCleanup) {
      lifecycleCleanup();
    }
  };
}

/**
 * Closes the shared `AudioContext` and disconnects its shared gain buses.
 */
export function closeSharedAudioContext(): void {
  disconnectGainBuses();
  if (sharedContext) {
    try {
      const result = sharedContext.close();
      if (result && typeof result.catch === "function") {
        result.catch(() => {});
      }
    } catch {
      // Ignore close errors
    }
    sharedContext = null;
    sharedContextCtor = null;
  }
}

/**
 * Detects iOS and iPadOS Safari/WebKit browsers safely without throwing in SSR.
 */
export function isIosDevice(nav?: IosDeviceNavigator | null): boolean {
  const source: IosDeviceNavigator | undefined =
    nav ?? (typeof navigator !== "undefined" ? navigator : undefined);
  if (!source) return false;
  const ua = source.userAgent ?? "";
  if (/\b(iPad|iPhone|iPod)\b/i.test(ua)) return true;
  return source.platform === "MacIntel" && (source.maxTouchPoints ?? 0) > 1;
}

/**
 * Records that audible playback started. On iOS devices, triggers the one-time
 * "Sound is on" silent-switch hint for subscribed UI listeners.
 */
export function notifyAudioPlaybackStarted(
  nav?: IosDeviceNavigator | null
): boolean {
  if (iosHintShown || !isIosDevice(nav)) return false;
  iosHintShown = true;
  for (const listener of [...iosHintListeners]) {
    try {
      listener();
    } catch {
      // Isolate UI listener failures from audio playback
    }
  }
  return true;
}

/**
 * Reports whether the one-time iOS silent-switch hint has already triggered.
 */
export function hasIosSoundHintTriggered(): boolean {
  return iosHintShown;
}

/**
 * Subscribes to the one-time iOS silent-switch hint event.
 */
export function subscribeIosSoundHint(listener: () => void): () => void {
  iosHintListeners.add(listener);
  return () => {
    iosHintListeners.delete(listener);
  };
}

/**
 * Resets all shared audio unlock state, listeners, and the iOS hint flag.
 * Intended for test isolation.
 */
export function resetAudioUnlockState(): void {
  closeSharedAudioContext();
  gestureUnlocked = false;
  iosHintShown = false;
  iosHintListeners.clear();
  lifecycleListenersCount = 0;
  if (lifecycleCleanup) {
    lifecycleCleanup();
  }
}
