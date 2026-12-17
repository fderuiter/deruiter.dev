// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setDeviceSettings } from "@/lib/arcade";
import {
  canVibrate,
  HAPTIC_PATTERNS,
  resolveHapticPattern,
  triggerHaptic,
  type HapticPatternName,
} from "@/lib/haptics";

describe("Settings-aware named haptics (lib/haptics.ts, #2363)", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    Reflect.deleteProperty(navigator, "vibrate");
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("maps every named pattern (tap, success, warning, heavy, fail) to tuned vibration sequences", () => {
    const vibrate = vi.fn(() => true);
    Object.defineProperty(navigator, "vibrate", {
      configurable: true,
      value: vibrate,
    });

    const names: HapticPatternName[] = [
      "tap",
      "success",
      "warning",
      "heavy",
      "fail",
    ];

    for (const name of names) {
      vibrate.mockClear();
      triggerHaptic(name);
      expect(vibrate).toHaveBeenCalledTimes(1);
      expect(vibrate).toHaveBeenCalledWith(resolveHapticPattern(name));
      expect(vibrate).toHaveBeenCalledWith(
        Array.isArray(HAPTIC_PATTERNS[name])
          ? [...HAPTIC_PATTERNS[name]]
          : HAPTIC_PATTERNS[name]
      );
    }
  });

  it("preserves backward compatibility for raw millisecond durations and arrays", () => {
    const vibrate = vi.fn(() => true);
    Object.defineProperty(navigator, "vibrate", {
      configurable: true,
      value: vibrate,
    });

    triggerHaptic();
    expect(vibrate).toHaveBeenLastCalledWith(HAPTIC_PATTERNS.tap);

    triggerHaptic(25);
    expect(vibrate).toHaveBeenLastCalledWith(25);

    triggerHaptic([10, 20, 30]);
    expect(vibrate).toHaveBeenLastCalledWith([10, 20, 30]);
  });

  it("respects the device haptics setting and allows force override", () => {
    const vibrate = vi.fn(() => true);
    Object.defineProperty(navigator, "vibrate", {
      configurable: true,
      value: vibrate,
    });

    setDeviceSettings({ haptics: false });
    triggerHaptic("success");
    triggerHaptic(20);
    expect(vibrate).not.toHaveBeenCalled();

    triggerHaptic("tap", { force: true });
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(vibrate).toHaveBeenCalledWith(HAPTIC_PATTERNS.tap);

    setDeviceSettings({ haptics: true });
    triggerHaptic("warning");
    expect(vibrate).toHaveBeenCalledTimes(2);
  });

  it("no-ops safely when navigator.vibrate is missing or throws", () => {
    Reflect.deleteProperty(navigator, "vibrate");
    expect(canVibrate()).toBe(false);
    expect(() => triggerHaptic("fail")).not.toThrow();
    expect(() => triggerHaptic(15)).not.toThrow();

    Object.defineProperty(navigator, "vibrate", {
      configurable: true,
      value: vi.fn(() => {
        throw new Error("blocked by policy");
      }),
    });
    expect(canVibrate()).toBe(true);
    expect(() => triggerHaptic("heavy")).not.toThrow();
  });
});
