import { getDeviceSettings } from "@/lib/arcade";

/** Named haptic feedback patterns tuned for arcade touch interactions (#2363). */
export type HapticPatternName =
  "tap" | "success" | "warning" | "heavy" | "fail";

/** A named haptic pattern or raw Vibration API duration(s) in milliseconds. */
export type HapticPattern = HapticPatternName | number | number[];

/** Optional configuration for {@link triggerHaptic}. */
export interface HapticOptions {
  /**
   * When true, bypasses the device `haptics` setting (for example, when
   * previewing vibration in settings). Defaults to false.
   */
  readonly force?: boolean;
}

/** Millisecond vibration sequences for each named {@link HapticPatternName}. */
export const HAPTIC_PATTERNS: Readonly<
  Record<HapticPatternName, number | readonly number[]>
> = Object.freeze({
  tap: 15,
  success: Object.freeze([15, 40, 25]),
  warning: Object.freeze([25, 35, 25]),
  heavy: 40,
  fail: Object.freeze([35, 30, 35, 30, 50]),
});

/**
 * Resolves a named {@link HapticPatternName} or raw duration input into a
 * mutable `number | number[]` suitable for `navigator.vibrate`.
 *
 * @param pattern - Named pattern or raw millisecond duration(s).
 * @returns The vibration duration or sequence in milliseconds.
 */
export const resolveHapticPattern = (
  pattern: HapticPattern
): number | number[] => {
  if (typeof pattern === "string") {
    const mapped = HAPTIC_PATTERNS[pattern];
    return Array.isArray(mapped) ? [...mapped] : (mapped as number);
  }
  return Array.isArray(pattern) ? [...pattern] : pattern;
};

/**
 * Triggers physical haptic vibration feedback with graceful degradation
 * for devices or browsers that do not support navigator.vibrate. It stays
 * still while this device's Vibration setting, from the arcade cabinet's
 * Setup sheet, is off (#2924, #2363).
 *
 * @param pattern - Named haptic pattern (`tap`, `success`, `warning`, `heavy`,
 *   `fail`) or raw millisecond duration(s). Defaults to `"tap"`.
 * @param options - Optional haptic overrides.
 */
export const triggerHaptic = (
  pattern: HapticPattern = "tap",
  options?: HapticOptions
): void => {
  if (!options?.force && !getDeviceSettings().haptics) return;
  if (
    typeof navigator !== "undefined" &&
    typeof navigator.vibrate === "function"
  ) {
    try {
      navigator.vibrate(resolveHapticPattern(pattern));
    } catch {
      // Ignore if not permitted or unsupported by device policy
    }
  }
};

/**
 * Whether this browser can vibrate at all, so a setting can say so instead
 * of offering a switch that does nothing.
 *
 * @returns True when `navigator.vibrate` exists.
 */
export const canVibrate = (): boolean =>
  typeof navigator !== "undefined" && typeof navigator.vibrate === "function";
