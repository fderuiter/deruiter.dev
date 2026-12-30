// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { setDeviceSettings } from "@/lib/arcade";
import {
  FloatingTextPool,
  HitStopClock,
  ParticleEmitter,
} from "@/lib/arcade/polish";
import {
  createInitialDuckGameState,
  enterDogPark,
} from "@/lib/working-with-duck";
import { WorkingWithDuck } from "@/components/WorkingWithDuck";

vi.mock("@/components/providers/AudioProvider", () => ({
  useAudio: () => ({
    playNote: vi.fn(),
    playSuccess: vi.fn(),
    playHover: vi.fn(),
    volume: 0.8,
    muted: true,
    profile: "8-bit",
    setVolume: vi.fn(),
    setMuted: vi.fn(),
    setProfile: vi.fn(),
  }),
  AudioProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

vi.mock("@/hooks/useTelemetry", () => ({
  useTelemetry: () => ({
    recordEvent: vi.fn().mockResolvedValue(true),
  }),
}));

class MockObserver {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}

beforeEach(() => {
  window.localStorage.clear();
  setDeviceSettings({ reducedEffects: false });
  vi.stubGlobal("ResizeObserver", MockObserver);
  vi.stubGlobal("IntersectionObserver", MockObserver);
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }))
  );
  vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 1);
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  setDeviceSettings({ reducedEffects: false });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Working With Duck polish buffer resets", () => {
  it("clears HitStopClock, ParticleEmitter, and FloatingTextPool on Dog Park room transition", () => {
    const resetSpy = vi.spyOn(HitStopClock.prototype, "reset");
    const particleClearSpy = vi.spyOn(ParticleEmitter.prototype, "clear");
    const textClearSpy = vi.spyOn(FloatingTextPool.prototype, "clear");

    const runningState = createInitialDuckGameState(1, "campaign");
    runningState.status = "running";

    render(<WorkingWithDuck initialState={runningState} />);

    resetSpy.mockClear();
    particleClearSpy.mockClear();
    textClearSpy.mockClear();

    const dogParkButtons = screen.getAllByRole("button", {
      name: /Dog Park/i,
    });
    fireEvent.click(dogParkButtons[0]);

    expect(resetSpy).toHaveBeenCalled();
    expect(particleClearSpy).toHaveBeenCalled();
    expect(textClearSpy).toHaveBeenCalled();
  });

  it("clears polish buffers when entering Bathtub from the office", () => {
    const resetSpy = vi.spyOn(HitStopClock.prototype, "reset");
    const particleClearSpy = vi.spyOn(ParticleEmitter.prototype, "clear");
    const textClearSpy = vi.spyOn(FloatingTextPool.prototype, "clear");

    const base = createInitialDuckGameState(1, "campaign");
    base.status = "running";

    render(<WorkingWithDuck initialState={base} />);

    resetSpy.mockClear();
    particleClearSpy.mockClear();
    textClearSpy.mockClear();

    fireEvent.click(screen.getByRole("button", { name: /Enter Bathtub/i }));

    expect(resetSpy).toHaveBeenCalled();
    expect(particleClearSpy).toHaveBeenCalled();
    expect(textClearSpy).toHaveBeenCalled();
  });

  it("clears polish buffers when exiting Dog Park back to the office", () => {
    const resetSpy = vi.spyOn(HitStopClock.prototype, "reset");
    const particleClearSpy = vi.spyOn(ParticleEmitter.prototype, "clear");
    const textClearSpy = vi.spyOn(FloatingTextPool.prototype, "clear");

    const base = createInitialDuckGameState(1, "campaign");
    base.status = "running";
    const parkState = enterDogPark(base);

    render(<WorkingWithDuck initialState={parkState} />);

    resetSpy.mockClear();
    particleClearSpy.mockClear();
    textClearSpy.mockClear();

    const returnButtons = screen.getAllByRole("button", {
      name: /Return to Office|Back to Office/i,
    });
    fireEvent.click(returnButtons[0]);

    expect(resetSpy).toHaveBeenCalled();
    expect(particleClearSpy).toHaveBeenCalled();
    expect(textClearSpy).toHaveBeenCalled();
  });

  it("clears polish buffers on replay (restartSprint), level advance, and startEndlessRun", () => {
    const resetSpy = vi.spyOn(HitStopClock.prototype, "reset");
    const particleClearSpy = vi.spyOn(ParticleEmitter.prototype, "clear");
    const textClearSpy = vi.spyOn(FloatingTextPool.prototype, "clear");

    const wonState = createInitialDuckGameState(5, "campaign");
    wonState.status = "won";

    render(<WorkingWithDuck initialState={wonState} />);

    resetSpy.mockClear();
    particleClearSpy.mockClear();
    textClearSpy.mockClear();

    fireEvent.click(screen.getByRole("button", { name: /Replay Sprint 5/i }));

    expect(resetSpy).toHaveBeenCalled();
    expect(particleClearSpy).toHaveBeenCalled();
    expect(textClearSpy).toHaveBeenCalled();

    cleanup();

    const wonForEndless = createInitialDuckGameState(5, "campaign");
    wonForEndless.status = "won";
    render(<WorkingWithDuck initialState={wonForEndless} />);

    resetSpy.mockClear();
    particleClearSpy.mockClear();
    textClearSpy.mockClear();

    fireEvent.click(screen.getByRole("button", { name: /Endless/i }));

    expect(resetSpy).toHaveBeenCalled();
    expect(particleClearSpy).toHaveBeenCalled();
    expect(textClearSpy).toHaveBeenCalled();
  });

  it("clears polish buffers on status change (idle -> running) and level advance", () => {
    const resetSpy = vi.spyOn(HitStopClock.prototype, "reset");
    const particleClearSpy = vi.spyOn(ParticleEmitter.prototype, "clear");
    const textClearSpy = vi.spyOn(FloatingTextPool.prototype, "clear");

    const idleState = createInitialDuckGameState(2, "campaign");
    idleState.status = "idle";

    render(<WorkingWithDuck initialState={idleState} />);

    resetSpy.mockClear();
    particleClearSpy.mockClear();
    textClearSpy.mockClear();

    fireEvent.click(screen.getByRole("button", { name: /Start Sprint 2/i }));

    expect(resetSpy).toHaveBeenCalled();
    expect(particleClearSpy).toHaveBeenCalled();
    expect(textClearSpy).toHaveBeenCalled();

    cleanup();

    const wonLevel1 = createInitialDuckGameState(1, "campaign");
    wonLevel1.status = "won";
    render(<WorkingWithDuck initialState={wonLevel1} />);

    resetSpy.mockClear();
    particleClearSpy.mockClear();
    textClearSpy.mockClear();

    fireEvent.click(screen.getByRole("button", { name: /Sprint 2|Next/i }));

    expect(resetSpy).toHaveBeenCalled();
    expect(particleClearSpy).toHaveBeenCalled();
    expect(textClearSpy).toHaveBeenCalled();
  });

  it("clears polish buffers when reducedEffects turns on and on unmount", () => {
    const resetSpy = vi.spyOn(HitStopClock.prototype, "reset");
    const particleClearSpy = vi.spyOn(ParticleEmitter.prototype, "clear");
    const textClearSpy = vi.spyOn(FloatingTextPool.prototype, "clear");

    const runningState = createInitialDuckGameState(1, "campaign");
    runningState.status = "running";

    const { unmount } = render(<WorkingWithDuck initialState={runningState} />);

    resetSpy.mockClear();
    particleClearSpy.mockClear();
    textClearSpy.mockClear();

    act(() => {
      setDeviceSettings({ reducedEffects: true });
    });

    expect(resetSpy).toHaveBeenCalled();
    expect(particleClearSpy).toHaveBeenCalled();
    expect(textClearSpy).toHaveBeenCalled();

    resetSpy.mockClear();
    particleClearSpy.mockClear();
    textClearSpy.mockClear();

    unmount();

    expect(resetSpy).toHaveBeenCalled();
    expect(particleClearSpy).toHaveBeenCalled();
    expect(textClearSpy).toHaveBeenCalled();
  });
});
