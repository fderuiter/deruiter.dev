// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, cleanup, fireEvent, renderHook } from "@testing-library/react";
import {
  useArcadeFx,
  ARCADE_FX_HAPTIC_COOLDOWN_MS,
  ARCADE_FX_MAX_SHAKE_PX,
} from "@/hooks/useArcadeFx";
import { HAPTIC_PATTERNS, resolveHapticPattern } from "@/lib/haptics";
import { DEFAULT_DEVICE_SETTINGS, setDeviceSettings } from "@/lib/arcade";
import { HitStopClock } from "@/lib/arcade/polish";
import { ArcadeHud } from "@/components/arcade/ArcadeHud";
import { CabinetSetupContext } from "@/components/arcade/CabinetSetupContext";
import type { GameSetupConfig } from "@/components/arcade/PreGameSetupWizard";

const config = (
  screenShake: GameSetupConfig["screenShake"],
  crtFilter: GameSetupConfig["crtFilter"] = "off"
): GameSetupConfig => ({
  difficulty: "normal",
  loadout: "",
  screenShake,
  crtFilter,
  bezelStyle: "classic",
});

function withSetup(
  screenShake: GameSetupConfig["screenShake"],
  crtFilter: GameSetupConfig["crtFilter"] = "off",
  calmMotion?: boolean
) {
  return function SetupWrapper({ children }: { children: React.ReactNode }) {
    return (
      <CabinetSetupContext.Provider
        value={{
          config: config(screenShake, crtFilter),
          runRevision: 0,
          isSetupOpen: false,
          skipTitleScreen: true,
          ...(calmMotion !== undefined ? { calmMotion } : {}),
        }}
      >
        {children}
      </CabinetSetupContext.Provider>
    );
  };
}

function setMotion(reduce: boolean, width = 1280) {
  Object.defineProperty(window, "innerWidth", {
    value: width,
    configurable: true,
  });
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: reduce && query.includes("reduce"),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}

/** Largest translate offset across the keyframes passed to animate(). */
function peakOffset(animate: ReturnType<typeof vi.fn>): number {
  const frames = animate.mock.calls[0][0] as Keyframe[];
  return Math.max(
    ...frames.flatMap((f) =>
      [...String(f.transform).matchAll(/-?\d+(\.\d+)?/g)].map((m) =>
        Math.abs(Number(m[0]))
      )
    )
  );
}

function attach(fx: ReturnType<typeof useArcadeFx>) {
  const stage = document.createElement("div");
  const flash = document.createElement("div");
  const animateStage = vi.fn();
  const animateFlash = vi.fn();
  stage.animate = animateStage as unknown as typeof stage.animate;
  flash.animate = animateFlash as unknown as typeof flash.animate;
  fx.stageRef.current = stage;
  fx.flashRef.current = flash;
  return { animateStage, animateFlash };
}

describe("useArcadeFx (#1598)", () => {
  beforeEach(() => {
    localStorage.clear();
    setDeviceSettings({ ...DEFAULT_DEVICE_SETTINGS, reducedEffects: false });
    setMotion(false);
  });
  afterEach(() => {
    cleanup();
    localStorage.clear();
    setDeviceSettings({ ...DEFAULT_DEVICE_SETTINGS, reducedEffects: false });
  });

  it("reads the wizard's crtFilter and maps it onto the CRT pipeline", () => {
    const { result } = renderHook(() => useArcadeFx(), {
      wrapper: withSetup("subtle", "scanlines"),
    });
    expect(result.current.crtFilter).toBe("scanlines");
    expect(result.current.crtCalibration?.scanlinesEnabled).toBe(true);
    expect(result.current.crtCalibration?.scanlineIntensity).toBeGreaterThan(
      0.3
    );
  });

  it("reports CRT off outside a cabinet", () => {
    const { result } = renderHook(() => useArcadeFx());
    expect(result.current.crtFilter).toBe("off");
    expect(result.current.crtCalibration).toBeNull();
  });

  it("caps shake at 6px however hard a game asks", () => {
    const { result } = renderHook(() => useArcadeFx(), {
      wrapper: withSetup("high"),
    });
    const { animateStage } = attach(result.current);
    result.current.shake(40);
    expect(animateStage).toHaveBeenCalledTimes(1);
    expect(peakOffset(animateStage)).toBeLessThanOrEqual(
      ARCADE_FX_MAX_SHAKE_PX
    );
  });

  it("follows the Setup Wizard's screen shake setting", () => {
    const { result } = renderHook(() => useArcadeFx(), {
      wrapper: withSetup("none"),
    });
    const { animateStage, animateFlash } = attach(result.current);
    result.current.shake(10);
    result.current.flash();
    expect(animateStage).not.toHaveBeenCalled();
    expect(animateFlash).not.toHaveBeenCalled();
  });

  it("stays still under reduced motion, on phones and when the game turns it off", () => {
    setMotion(true);
    const reduced = renderHook(() => useArcadeFx(), {
      wrapper: withSetup("high"),
    });
    const a = attach(reduced.result.current);
    reduced.result.current.shake(10);
    expect(a.animateStage).not.toHaveBeenCalled();

    setMotion(false, 375);
    const phone = renderHook(() => useArcadeFx(), {
      wrapper: withSetup("high"),
    });
    const b = attach(phone.result.current);
    phone.result.current.shake(10);
    expect(b.animateStage).not.toHaveBeenCalled();

    setMotion(false);
    const off = renderHook(() => useArcadeFx({ enabled: false }), {
      wrapper: withSetup("high"),
    });
    const c = attach(off.result.current);
    off.result.current.shake(10);
    expect(c.animateStage).not.toHaveBeenCalled();
  });

  it("animates only transform and opacity", () => {
    const { result } = renderHook(() => useArcadeFx(), {
      wrapper: withSetup("high"),
    });
    const { animateStage, animateFlash } = attach(result.current);
    result.current.shake(6);
    result.current.flash("#f43f5e");
    const keys = [animateStage, animateFlash].flatMap((fn) =>
      (fn.mock.calls[0][0] as Keyframe[]).flatMap((f) => Object.keys(f))
    );
    expect(new Set(keys)).toEqual(new Set(["transform", "opacity"]));
  });

  it("reports a hit stop until it runs out", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useArcadeFx());
    expect(result.current.isHitStopped()).toBe(false);
    result.current.hitStop(100);
    expect(result.current.isHitStopped()).toBe(true);
    vi.advanceTimersByTime(150);
    expect(result.current.isHitStopped()).toBe(false);
    vi.useRealTimers();
  });

  it("produces deterministic shake keyframes for identical seeds", () => {
    const first = renderHook(
      () => useArcadeFx({ seed: "deterministic-seed" }),
      {
        wrapper: withSetup("high"),
      }
    );
    const second = renderHook(
      () => useArcadeFx({ seed: "deterministic-seed" }),
      { wrapper: withSetup("high") }
    );
    const a = attach(first.result.current);
    const b = attach(second.result.current);
    first.result.current.shake(6);
    second.result.current.shake(6);
    expect(a.animateStage.mock.calls[0][0]).toEqual(
      b.animateStage.mock.calls[0][0]
    );
  });

  it("bridges hitStop and isHitStopped to an optional HitStopClock", () => {
    const clock = new HitStopClock();
    const { result } = renderHook(() => useArcadeFx({ hitStopClock: clock }));
    expect(result.current.isHitStopped()).toBe(false);
    result.current.hitStop(50);
    expect(result.current.isHitStopped()).toBe(true);
    expect(clock.isFrozen()).toBe(true);

    clock.step(0.025);
    expect(result.current.isHitStopped()).toBe(true);

    clock.step(0.03);
    expect(result.current.isHitStopped()).toBe(false);
  });

  it("suppresses wall-clock hitStop when calmMotion is true or enabled is false", () => {
    // OS prefers-reduced-motion
    setMotion(true);
    const osReduced = renderHook(() => useArcadeFx(), {
      wrapper: withSetup("high"),
    });
    osReduced.result.current.hitStop(100);
    expect(osReduced.result.current.isHitStopped()).toBe(false);

    // CabinetSetupContext calmMotion override (OS reduced motion off)
    setMotion(false);
    const cabinetCalm = renderHook(() => useArcadeFx(), {
      wrapper: withSetup("high", "off", true),
    });
    cabinetCalm.result.current.hitStop(100);
    expect(cabinetCalm.result.current.isHitStopped()).toBe(false);

    // Persisted deviceSettings.reducedEffects (OS reduced motion off)
    setDeviceSettings({ ...DEFAULT_DEVICE_SETTINGS, reducedEffects: true });
    const deviceReduced = renderHook(() => useArcadeFx());
    deviceReduced.result.current.hitStop(100);
    expect(deviceReduced.result.current.isHitStopped()).toBe(false);

    // Explicitly disabled via options.enabled = false
    setDeviceSettings({ ...DEFAULT_DEVICE_SETTINGS, reducedEffects: false });
    const disabled = renderHook(() => useArcadeFx({ enabled: false }), {
      wrapper: withSetup("high"),
    });
    disabled.result.current.hitStop(100);
    expect(disabled.result.current.isHitStopped()).toBe(false);
  });

  it("suppresses HitStopClock.trigger when calmMotion is true or enabled is false", () => {
    const clock = new HitStopClock();
    const triggerSpy = vi.spyOn(clock, "trigger");

    const calm = renderHook(() => useArcadeFx({ hitStopClock: clock }), {
      wrapper: withSetup("high", "off", true),
    });
    calm.result.current.hitStop(50);
    expect(triggerSpy).not.toHaveBeenCalled();
    expect(clock.isFrozen()).toBe(false);
    expect(calm.result.current.isHitStopped()).toBe(false);

    const disabled = renderHook(
      () => useArcadeFx({ enabled: false, hitStopClock: clock }),
      {
        wrapper: withSetup("high"),
      }
    );
    disabled.result.current.hitStop(50);
    expect(triggerSpy).not.toHaveBeenCalled();
    expect(clock.isFrozen()).toBe(false);
    expect(disabled.result.current.isHitStopped()).toBe(false);
  });

  it("fires named haptics below 768px and under calmMotion/reducedEffects when device haptics are enabled", () => {
    const vibrate = vi.fn(() => true);
    Object.defineProperty(navigator, "vibrate", {
      configurable: true,
      value: vibrate,
    });

    setMotion(true, 375);
    setDeviceSettings({
      ...DEFAULT_DEVICE_SETTINGS,
      reducedEffects: true,
      haptics: true,
    });

    const { result } = renderHook(() => useArcadeFx({ enabled: false }), {
      wrapper: withSetup("none", "off", true),
    });
    const { animateStage, animateFlash } = attach(result.current);

    result.current.shake(10);
    result.current.flash("#ef4444");
    result.current.haptic("heavy");

    expect(animateStage).not.toHaveBeenCalled();
    expect(animateFlash).not.toHaveBeenCalled();
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(vibrate).toHaveBeenCalledWith(HAPTIC_PATTERNS.heavy);

    Reflect.deleteProperty(navigator, "vibrate");
  });

  it("silences fx.haptic immediately when getDeviceSettings().haptics is false", () => {
    const vibrate = vi.fn(() => true);
    Object.defineProperty(navigator, "vibrate", {
      configurable: true,
      value: vibrate,
    });

    setDeviceSettings({ ...DEFAULT_DEVICE_SETTINGS, haptics: false });
    const { result } = renderHook(() => useArcadeFx(), {
      wrapper: withSetup("high"),
    });

    result.current.haptic("fail");
    result.current.haptic("success");
    expect(vibrate).not.toHaveBeenCalled();

    Reflect.deleteProperty(navigator, "vibrate");
  });

  it("throttles duplicate 60fps haptic bursts while allowing higher-priority outcomes to preempt", () => {
    vi.useFakeTimers();
    const vibrate = vi.fn(() => true);
    Object.defineProperty(navigator, "vibrate", {
      configurable: true,
      value: vibrate,
    });

    let renders = 0;
    const { result } = renderHook(() => {
      renders += 1;
      return useArcadeFx();
    });
    const initialRenders = renders;

    // Duplicate low-priority cues within consecutive 60fps frames (~16ms) are throttled.
    result.current.haptic("tap");
    vi.advanceTimersByTime(16);
    result.current.haptic("tap");
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(vibrate).toHaveBeenLastCalledWith(HAPTIC_PATTERNS.tap);

    // Higher-priority outcome patterns preempt within the cooldown window.
    vi.advanceTimersByTime(8);
    result.current.haptic("heavy");
    expect(vibrate).toHaveBeenCalledTimes(2);
    expect(vibrate).toHaveBeenLastCalledWith(HAPTIC_PATTERNS.heavy);

    vi.advanceTimersByTime(8);
    result.current.haptic("success");
    expect(vibrate).toHaveBeenCalledTimes(3);
    expect(vibrate).toHaveBeenLastCalledWith(resolveHapticPattern("success"));

    vi.advanceTimersByTime(8);
    result.current.haptic("fail");
    expect(vibrate).toHaveBeenCalledTimes(4);
    expect(vibrate).toHaveBeenLastCalledWith(resolveHapticPattern("fail"));

    // Lower-priority cue inside cooldown after fail is suppressed.
    vi.advanceTimersByTime(16);
    result.current.haptic("warning");
    expect(vibrate).toHaveBeenCalledTimes(4);

    // Once cooldown elapses, lower-priority cues fire again.
    vi.advanceTimersByTime(ARCADE_FX_HAPTIC_COOLDOWN_MS);
    result.current.haptic("warning");
    expect(vibrate).toHaveBeenCalledTimes(5);
    expect(vibrate).toHaveBeenLastCalledWith(resolveHapticPattern("warning"));

    // Calling fx.haptic never causes React state writes or re-renders.
    expect(renders).toBe(initialRenders);

    Reflect.deleteProperty(navigator, "vibrate");
    vi.useRealTimers();
  });

  it("degrades safely when navigator.vibrate is unavailable or throws", () => {
    Reflect.deleteProperty(navigator, "vibrate");
    const { result } = renderHook(() => useArcadeFx());
    expect(() => result.current.haptic("success")).not.toThrow();

    Object.defineProperty(navigator, "vibrate", {
      configurable: true,
      value: vi.fn(() => {
        throw new Error("blocked");
      }),
    });
    expect(() => result.current.haptic("fail")).not.toThrow();

    Reflect.deleteProperty(navigator, "vibrate");
  });
});

describe("ArcadeHud (#1598)", () => {
  afterEach(cleanup);

  it("shows the stats and spends a full meter", () => {
    const onActivate = vi.fn();
    const { getByRole, getByText } = render(
      <ArcadeHud
        stats={[
          { label: "Score", value: 1200, accent: true },
          { label: "Act", value: "2/4" },
        ]}
        meter={{
          label: "Tremolo",
          percent: 100,
          ready: true,
          onActivate,
          hotkey: "U",
        }}
      />
    );
    expect(getByRole("group", { name: "Game status" })).toBeTruthy();
    expect(getByText("1200")).toBeTruthy();
    expect(getByText("2/4")).toBeTruthy();
    expect(
      getByRole("progressbar", { name: "Tremolo Meter" }).getAttribute(
        "aria-valuenow"
      )
    ).toBe("100");
    fireEvent.click(getByRole("button", { name: /Tremolo: 100%, ready/ }));
    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it("disables a meter that is still charging and never loops an animation", () => {
    const { getByRole, container } = render(
      <ArcadeHud
        stats={[{ label: "Score", value: 0 }]}
        meter={{
          label: "Tremolo",
          percent: 40,
          ready: false,
          onActivate: vi.fn(),
        }}
      />
    );
    expect(
      (getByRole("button", { name: "Tremolo: 40%" }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    expect(
      container.querySelector(".animate-pulse, .animate-bounce, .animate-ping")
    ).toBeNull();
  });
});
