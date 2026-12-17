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
  getAudioGainNode,
  getSharedAudioContext,
  getSoundEngine,
  hasAudioGesture,
  hasIosSoundHintTriggered,
  installAudioUnlockListeners,
  IOS_SILENT_SWITCH_HINT,
  isAudioUnlocked,
  isIosDevice,
  notifyAudioPlaybackStarted,
  resetAudioUnlockState,
  resumeAudio,
  subscribeIosSoundHint,
  unlockAudio,
} from "@/lib/audio";
import { TeMusicLoop } from "@/components/trial-and-error/teAudio";
import { PlayCabinet } from "@/components/arcade/PlayCabinet";
import { useCabinetPause } from "@/components/arcade/pause";

interface MockGainRecord {
  gain: {
    value: number;
    setValueAtTime: ReturnType<typeof vi.fn>;
    linearRampToValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
    setTargetAtTime: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  context: unknown;
}

class MockAudioContext {
  static instances: MockAudioContext[] = [];
  state: AudioContextState = "suspended";
  currentTime = 0;
  sampleRate = 44100;
  destination = { kind: "destination" };
  gains: MockGainRecord[] = [];
  resume = vi.fn(() => {
    this.state = "running";
    return Promise.resolve();
  });
  suspend = vi.fn(() => {
    this.state = "suspended";
    return Promise.resolve();
  });
  close = vi.fn(() => {
    this.state = "closed";
    return Promise.resolve();
  });

  constructor() {
    MockAudioContext.instances.push(this);
  }

  createGain() {
    const node: MockGainRecord = {
      gain: {
        value: 1,
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
        setTargetAtTime: vi.fn(),
      },
      connect: vi.fn(),
      disconnect: vi.fn(),
      context: this,
    };
    this.gains.push(node);
    return node;
  }

  createOscillator() {
    return {
      type: "sine",
      frequency: {
        value: 440,
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      addEventListener: vi.fn(),
    };
  }

  createBiquadFilter() {
    return {
      type: "lowpass",
      frequency: { value: 900, setValueAtTime: vi.fn() },
      Q: { value: 1, setValueAtTime: vi.fn() },
      connect: vi.fn(),
      disconnect: vi.fn(),
    };
  }
}

describe("Shared audio unlock module (lib/audio/unlock.ts, #2363)", () => {
  let visibilityState: DocumentVisibilityState = "visible";

  beforeEach(() => {
    MockAudioContext.instances = [];
    visibilityState = "visible";
    localStorage.clear();
    resetAudioUnlockState();
    vi.stubGlobal("AudioContext", MockAudioContext);
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: MockAudioContext,
    });
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => visibilityState,
    });
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: vi.fn((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  afterEach(() => {
    cleanup();
    getSoundEngine().close();
    resetAudioUnlockState();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("creates no AudioContext before a user gesture and unlocks exactly once on first gesture", () => {
    const detach = installAudioUnlockListeners();

    expect(hasAudioGesture()).toBe(false);
    expect(isAudioUnlocked()).toBe(false);
    expect(getSharedAudioContext()).toBeNull();
    expect(MockAudioContext.instances).toHaveLength(0);

    fireEvent.pointerDown(window);
    expect(hasAudioGesture()).toBe(true);
    expect(isAudioUnlocked()).toBe(true);
    expect(MockAudioContext.instances).toHaveLength(1);
    expect(MockAudioContext.instances[0].resume).toHaveBeenCalledTimes(1);

    // Subsequent gestures reuse the single shared context without creating another
    fireEvent.keyDown(window, { key: "Enter" });
    fireEvent.click(document.body);
    unlockAudio();
    expect(MockAudioContext.instances).toHaveLength(1);

    detach();
  });

  it("resumes suspended audio on visibilitychange (visible) and pageshow", async () => {
    const detach = installAudioUnlockListeners();
    fireEvent.pointerDown(window);

    const ctx = MockAudioContext.instances[0];
    ctx.resume.mockClear();

    // Hide tab -> suspend context -> should NOT resume while hidden
    visibilityState = "hidden";
    ctx.state = "suspended";
    document.dispatchEvent(new Event("visibilitychange"));
    expect(ctx.resume).not.toHaveBeenCalled();

    // Return to tab -> should resume
    visibilityState = "visible";
    document.dispatchEvent(new Event("visibilitychange"));
    expect(ctx.resume).toHaveBeenCalledTimes(1);

    // Interruption + pageshow -> should resume again
    ctx.state = "suspended";
    window.dispatchEvent(new Event("pageshow"));
    expect(ctx.resume).toHaveBeenCalledTimes(2);

    // Explicit resumeAudio() resumes when suspended and no-ops when running
    ctx.state = "suspended";
    await resumeAudio();
    expect(ctx.resume).toHaveBeenCalledTimes(3);

    await resumeAudio();
    expect(ctx.resume).toHaveBeenCalledTimes(3);

    detach();
  });

  it("routes shared sound and music GainNode buses to ctx.destination and tracks device settings live", () => {
    setDeviceSettings({ sound: 0.4, music: 0.25 });
    unlockAudio();

    const ctx = MockAudioContext.instances[0];
    const soundBus = getAudioGainNode("sound");
    const musicBus = getAudioGainNode("music");

    expect(soundBus).not.toBeNull();
    expect(musicBus).not.toBeNull();
    expect(soundBus).not.toBe(musicBus);
    expect(soundBus?.gain.value).toBeCloseTo(0.4);
    expect(musicBus?.gain.value).toBeCloseTo(0.25);

    // Both buses connect to ctx.destination
    expect(ctx.gains[0].connect).toHaveBeenCalledWith(ctx.destination);
    expect(ctx.gains[1].connect).toHaveBeenCalledWith(ctx.destination);

    // Updating device settings updates the shared gain nodes immediately
    setDeviceSettings({ sound: 0.85, music: 0 });
    expect(soundBus?.gain.value).toBeCloseTo(0.85);
    expect(musicBus?.gain.value).toBe(0);
  });

  it("routes TeMusicLoop output through the shared music gain bus", () => {
    vi.useFakeTimers();
    const engine = getSoundEngine();
    engine.setMuted(false);
    unlockAudio();

    const loop = new TeMusicLoop(engine);
    loop.start();

    const ctx = MockAudioContext.instances[0];
    const musicBus = getAudioGainNode("music");
    // Index 0 = soundBus, 1 = musicBus, 2 = TeMusicLoop output gain
    expect(ctx.gains[2].connect).toHaveBeenCalledWith(musicBus);
    loop.stop();
  });

  it("resumes shared audio when PlayCabinet resumes from pause", async () => {
    vi.useFakeTimers();
    let triggerPause!: () => void;
    let triggerResume!: () => void;

    function PauseProbe() {
      const pause = useCabinetPause();
      triggerPause = () => pause.pause("user");
      triggerResume = () => pause.resume();
      return <div data-testid="probe-game">Game</div>;
    }

    const engine = getSoundEngine();
    engine.setMuted(false);
    engine.close();
    resetAudioUnlockState();
    MockAudioContext.instances = [];

    render(
      <PlayCabinet
        title="Audio Resume Test"
        instructions="Test"
        controls={[{ key: "Space", action: "Act" }]}
        importComponent={() => Promise.resolve({})}
      >
        <PauseProbe />
      </PlayCabinet>
    );

    fireEvent.click(screen.getByRole("button", { name: /Launch Cabinet/i }));
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });

    // Launch click unlocked the shared context
    expect(MockAudioContext.instances).toHaveLength(1);
    const ctx = MockAudioContext.instances[0];
    ctx.resume.mockClear();

    act(() => {
      triggerPause();
    });
    ctx.state = "suspended";

    act(() => {
      triggerResume();
    });
    expect(ctx.resume).toHaveBeenCalledTimes(1);
  });

  it("detects iOS browsers safely and fires the one-time Sound is on hint on first iOS playback", () => {
    expect(
      isIosDevice({
        userAgent:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15",
        platform: "iPhone",
        maxTouchPoints: 5,
      })
    ).toBe(true);
    expect(
      isIosDevice({
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
        platform: "MacIntel",
        maxTouchPoints: 5,
      })
    ).toBe(true);
    expect(
      isIosDevice({
        userAgent: "Mozilla/5.0 (X11; Linux x86_64) Chrome/120.0",
        platform: "Linux x86_64",
        maxTouchPoints: 0,
      })
    ).toBe(false);

    const onHint = vi.fn();
    const unsub = subscribeIosSoundHint(onHint);

    // Non-iOS does not trigger
    expect(
      notifyAudioPlaybackStarted({
        userAgent: "Mozilla/5.0 (X11; Linux x86_64)",
        platform: "Linux x86_64",
        maxTouchPoints: 0,
      })
    ).toBe(false);
    expect(onHint).not.toHaveBeenCalled();

    // First iOS playback triggers once
    const iosNav = {
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)",
      platform: "iPhone",
      maxTouchPoints: 5,
    };
    expect(notifyAudioPlaybackStarted(iosNav)).toBe(true);
    expect(hasIosSoundHintTriggered()).toBe(true);
    expect(onHint).toHaveBeenCalledTimes(1);

    // Second iOS playback does not re-trigger
    expect(notifyAudioPlaybackStarted(iosNav)).toBe(false);
    expect(onHint).toHaveBeenCalledTimes(1);
    expect(IOS_SILENT_SWITCH_HINT).toContain("Sound is on");

    unsub();
  });

  it("renders the one-time Sound is on hint inside PlayCabinet on first iOS sound", async () => {
    vi.useFakeTimers();
    const origUA = navigator.userAgent;
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)",
    });

    try {
      render(
        <PlayCabinet
          title="iOS Hint Test"
          instructions="Test"
          controls={[{ key: "Space", action: "Act" }]}
          importComponent={() => Promise.resolve({})}
        >
          <div>Game</div>
        </PlayCabinet>
      );

      fireEvent.click(screen.getByRole("button", { name: /Launch Cabinet/i }));
      await act(async () => {
        await Promise.resolve();
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });

      expect(screen.queryByTestId("ios-sound-hint")).toBeNull();

      const engine = getSoundEngine();
      engine.setMuted(false);
      act(() => {
        engine.playTone(440, 0.05);
      });

      const hint = screen.getByTestId("ios-sound-hint");
      expect(hint.textContent).toContain("Sound is on");

      // Dismissing hides it and subsequent playback does not re-show it
      fireEvent.click(
        screen.getByRole("button", { name: /Dismiss sound hint/i })
      );
      expect(screen.queryByTestId("ios-sound-hint")).toBeNull();

      act(() => {
        engine.playTone(523.25, 0.05);
      });
      expect(screen.queryByTestId("ios-sound-hint")).toBeNull();
    } finally {
      Object.defineProperty(navigator, "userAgent", {
        configurable: true,
        value: origUA,
      });
    }
  });

  it("defers AudioContext creation when shouldUnlock returns false and unlocks once allowed", () => {
    let allowed = false;
    const detach = installAudioUnlockListeners({
      shouldUnlock: () => allowed,
    });

    fireEvent.pointerDown(window);
    expect(hasAudioGesture()).toBe(true);
    expect(isAudioUnlocked()).toBe(false);
    expect(MockAudioContext.instances).toHaveLength(0);

    allowed = true;
    fireEvent.click(document.body);
    expect(isAudioUnlocked()).toBe(true);
    expect(MockAudioContext.instances).toHaveLength(1);

    detach();
  });

  it("ignores untrusted synthetic click events when navigator.userActivation is present", () => {
    const origDesc = Object.getOwnPropertyDescriptor(
      navigator,
      "userActivation"
    );
    Object.defineProperty(navigator, "userActivation", {
      configurable: true,
      value: { hasBeenActive: false, isActive: false },
    });

    const detach = installAudioUnlockListeners();
    try {
      const btn = document.createElement("button");
      document.body.appendChild(btn);
      btn.click();

      expect(hasAudioGesture()).toBe(false);
      expect(isAudioUnlocked()).toBe(false);
      expect(MockAudioContext.instances).toHaveLength(0);
      btn.remove();
    } finally {
      detach();
      if (origDesc) {
        Object.defineProperty(navigator, "userActivation", origDesc);
      } else {
        Reflect.deleteProperty(navigator, "userActivation");
      }
    }
  });

  it("keeps window free of keydown listeners when PlayCabinet mounts muted and unlocks on document gesture once unmuted", async () => {
    vi.useFakeTimers();
    const engine = getSoundEngine();
    engine.setMuted(true);
    engine.close();
    resetAudioUnlockState();
    MockAudioContext.instances = [];

    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");

    try {
      render(
        <PlayCabinet
          title="Desktop Listener Isolation"
          instructions="Test"
          controls={[{ key: "Space", action: "Act" }]}
          importComponent={() => Promise.resolve({})}
        >
          <div>Game</div>
        </PlayCabinet>
      );

      fireEvent.click(screen.getByRole("button", { name: /Launch Cabinet/i }));
      await act(async () => {
        await Promise.resolve();
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });

      const removed = new Set(
        remove.mock.calls
          .filter(([type]) => type === "keydown")
          .map(([, listener]) => listener)
      );
      const activeWindowKeyListeners = add.mock.calls.filter(
        ([type, listener]) => type === "keydown" && !removed.has(listener)
      );
      expect(activeWindowKeyListeners).toHaveLength(0);
      expect(MockAudioContext.instances).toHaveLength(0);

      // Once unmuted, a document-level gesture still unlocks the shared AudioContext
      engine.setMuted(false);
      fireEvent.keyDown(document, { key: "Space" });
      expect(MockAudioContext.instances).toHaveLength(1);
    } finally {
      add.mockRestore();
      remove.mockRestore();
    }
  });
});
