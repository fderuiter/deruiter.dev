import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
} from "@testing-library/react";
import {
  ActionSinkProvider,
  defineActions,
  setDeviceSettings,
} from "@/lib/arcade";
import { getSoundEngine } from "@/lib/audio/sound-engine";
import { AudioProvider, useAudio } from "@/components/providers/AudioProvider";
import { PlayCabinet } from "@/components/arcade/PlayCabinet";
import { DockFrame, useFormFactor } from "@/components/arcade/mobile";
import { ActionCluster, DpadDock } from "@/components/arcade/mobile/docks";
import { PhoneStage } from "@/components/arcade/stage";
import { TeMusicLoop } from "@/components/trial-and-error/teAudio";
import {
  useTeMusic,
  useTeSound,
} from "@/components/trial-and-error/useTeSound";
import {
  startProceduralBGM,
  stopProceduralBGM,
} from "@/lib/clinical-trial-chaos/sound-effects";
import { WorkingWithDuck } from "@/components/WorkingWithDuck";
import { createInitialDuckGameState } from "@/lib/working-with-duck-engine";
import { triggerHaptic } from "@/lib/haptics";

// The device settings from the cabinet's Setup sheet reach the views, the
// docks, the stages and the vibration (#2924). Each reader follows a change
// live, and a value the game passes still wins.

const MAP = defineActions(
  {
    up: { kind: "press", keys: ["ArrowUp"], label: "Move up" },
    down: { kind: "press", keys: ["ArrowDown"], label: "Move down" },
    left: { kind: "press", keys: ["ArrowLeft"], label: "Move left" },
    right: { kind: "press", keys: ["ArrowRight"], label: "Move right" },
    fire: { kind: "press", keys: ["Space"], label: "Fire" },
  },
  { groups: {} }
);

const originalMatchMedia = window.matchMedia;

function setWindow(width: number, height: number) {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    value: width,
  });
  Object.defineProperty(window, "innerHeight", {
    configurable: true,
    value: height,
  });
}

function change(patch: Parameters<typeof setDeviceSettings>[0]) {
  act(() => {
    setDeviceSettings(patch);
  });
}

beforeEach(() => {
  localStorage.clear();
  // A fine pointer: a 1280x800 window measures as a desktop.
  window.matchMedia = vi.fn((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  window.history.replaceState(null, "", "/");
  setWindow(1280, 800);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.matchMedia = originalMatchMedia;
  localStorage.clear();
});

describe("useFormFactor reads the Layout setting (#2924)", () => {
  function Probe({ override }: { override?: "auto" | "phone" }) {
    return <output data-testid="view">{useFormFactor({ override })}</output>;
  }
  const view = () => screen.getByTestId("view").textContent;

  it("shows the chosen view, live, and Auto measures again", () => {
    render(<Probe />);
    expect(view()).toBe("desktop");

    change({ layout: "tablet" });
    expect(view()).toBe("tablet");
    change({ layout: "phone" });
    expect(view()).toBe("phone");
    change({ layout: "auto" });
    expect(view()).toBe("desktop");
  });

  it("falls back to Auto while the window is too narrow for the choice", () => {
    setWindow(700, 900);
    render(<Probe />);
    change({ layout: "desktop" });
    // A desktop view needs 1024px; this window measures as a phone.
    expect(view()).toBe("phone");

    act(() => {
      setWindow(1280, 800);
      window.dispatchEvent(new Event("resize"));
    });
    expect(view()).toBe("desktop");
  });

  it("lets a forced view and ?view= win over the setting", () => {
    change({ layout: "tablet" });
    render(<Probe override="phone" />);
    expect(view()).toBe("phone");
    cleanup();

    window.history.replaceState(null, "", "/?view=desktop");
    render(<Probe />);
    expect(view()).toBe("desktop");
  });
});

describe("the docks and stages read the key size and hand (#2924)", () => {
  function Docks({ size }: { size?: "sm" | "md" | "lg" }) {
    return (
      <ActionSinkProvider actions={MAP} onAction={() => {}}>
        <DockFrame>
          <DpadDock
            map={MAP}
            size={size}
            actions={{ up: "up", down: "down", left: "left", right: "right" }}
          />
          <ActionCluster map={MAP} actions={["fire"]} size={size} />
        </DockFrame>
      </ActionSinkProvider>
    );
  }

  it("draws the setting's key size and follows a change", () => {
    const { container } = render(<Docks />);
    const sizes = () =>
      Array.from(container.querySelectorAll("[data-dock-size]")).map((dock) =>
        dock.getAttribute("data-dock-size")
      );
    expect(sizes()).toEqual(["md", "md"]);
    change({ dockSize: "lg" });
    expect(sizes()).toEqual(["lg", "lg"]);
  });

  it("keeps a size the game passes", () => {
    setDeviceSettings({ dockSize: "lg" });
    const { container } = render(<Docks size="sm" />);
    expect(
      container
        .querySelector('[data-dock-preset="dpad"]')
        ?.getAttribute("data-dock-size")
    ).toBe("sm");
  });

  it("mirrors the frame, the cluster and the stage for a left hand", () => {
    const { container } = render(
      <>
        <Docks />
        <PhoneStage orientation="landscape">
          <div />
        </PhoneStage>
      </>
    );
    const hands = () =>
      Array.from(container.querySelectorAll("[data-handedness]")).map((el) =>
        el.getAttribute("data-handedness")
      );
    expect(hands()).toEqual(["right", "right", "right"]);
    change({ handedness: "left" });
    expect(hands()).toEqual(["left", "left", "left"]);
  });

  it("keeps a hand the game passes", () => {
    setDeviceSettings({ handedness: "left" });
    const { container } = render(
      <PhoneStage orientation="landscape" handedness="right">
        <div />
      </PhoneStage>
    );
    expect(
      container.querySelector(".arcade-stage")?.getAttribute("data-handedness")
    ).toBe("right");
  });
});

describe("triggerHaptic reads the Vibration setting (#2924)", () => {
  it("vibrates only while Vibration is on", () => {
    const vibrate = vi.fn(() => true);
    Object.defineProperty(navigator, "vibrate", {
      configurable: true,
      value: vibrate,
    });
    try {
      triggerHaptic(20);
      expect(vibrate).toHaveBeenCalledTimes(1);

      setDeviceSettings({ haptics: false });
      triggerHaptic(20);
      expect(vibrate).toHaveBeenCalledTimes(1);

      setDeviceSettings({ haptics: true });
      triggerHaptic(20);
      expect(vibrate).toHaveBeenCalledTimes(2);
    } finally {
      Reflect.deleteProperty(navigator, "vibrate");
    }
  });
});

function createFakeAudioContext() {
  const createdOscillators: { start: ReturnType<typeof vi.fn> }[] = [];
  const createdGains: {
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
  }[] = [];

  class FakeAudioContext {
    currentTime = 0;
    state = "running";
    sampleRate = 44100;
    destination = {};
    resume() {
      return Promise.resolve();
    }
    close() {
      return Promise.resolve();
    }
    createOscillator() {
      const osc = {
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
      createdOscillators.push(osc);
      return osc;
    }
    createGain() {
      const gain = {
        gain: {
          value: 1,
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
          setTargetAtTime: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
        context: this as unknown,
      };
      createdGains.push(gain);
      return gain;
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
    createStereoPanner() {
      return {
        pan: { value: 0, setValueAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
    }
  }

  return { FakeAudioContext, createdOscillators, createdGains };
}

describe("PlayCabinet bridges device sound & music settings into SoundEngine", () => {
  afterEach(() => {
    const engine = getSoundEngine();
    engine.setChannelVolume("sfx", 1);
    engine.setChannelVolume("music", 1);
  });

  it("syncs sound and music multipliers live and resets both to 1 on unmount", () => {
    setDeviceSettings({ sound: 0.4, music: 0.25 });
    const engine = getSoundEngine();

    const { unmount } = render(
      <PlayCabinet
        title="Test Cabinet"
        instructions="Test"
        controls={[{ key: "Space", action: "Act" }]}
        importComponent={() => Promise.resolve({})}
      >
        <div>Game</div>
      </PlayCabinet>
    );

    expect(engine.getChannelVolume("sfx")).toBeCloseTo(0.4);
    expect(engine.getChannelVolume("music")).toBeCloseTo(0.25);

    change({ sound: 0, music: 0.5 });
    expect(engine.getChannelVolume("sfx")).toBe(0);
    expect(engine.getChannelVolume("music")).toBeCloseTo(0.5);

    unmount();
    expect(engine.getChannelVolume("sfx")).toBe(1);
    expect(engine.getChannelVolume("music")).toBe(1);
  });
});

describe("AudioProvider, TeMusicLoop, Clinical Trial Chaos BGM, and WorkingWithDuck respect device volumes", () => {
  beforeEach(() => {
    const engine = getSoundEngine();
    engine.close();
    engine.setVolume(1);
    engine.setMuted(false);
    engine.setChannelVolume("sfx", 1);
    engine.setChannelVolume("music", 1);
  });

  afterEach(() => {
    stopProceduralBGM();
    const engine = getSoundEngine();
    engine.close();
    engine.setChannelVolume("sfx", 1);
    engine.setChannelVolume("music", 1);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("forwards channel from AudioProvider.playNote so music=0 silences music while sfx scales at 0.5", () => {
    const { FakeAudioContext, createdOscillators, createdGains } =
      createFakeAudioContext();
    vi.stubGlobal("AudioContext", FakeAudioContext);
    const engine = getSoundEngine();
    engine.close();

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AudioProvider>{children}</AudioProvider>
    );
    const { result } = renderHook(() => useAudio(), { wrapper });

    engine.setChannelVolume("music", 0);
    engine.setChannelVolume("sfx", 0.5);

    result.current.playNote(261.63, 0.35, undefined, "music");
    expect(createdOscillators).toHaveLength(0);

    result.current.playNote(440, 0.1);
    expect(createdOscillators).toHaveLength(1);
    // 8-bit profileVolume (0.25) * masterVolume (1) * sfx (0.5) = 0.125
    // Indices 0 and 1 are the shared sound/music gain buses; index 2 is the tone gain.
    expect(createdGains[2].gain.linearRampToValueAtTime).toHaveBeenCalledWith(
      expect.closeTo(0.125, 5),
      expect.any(Number)
    );
  });

  it("scales TeMusicLoop gain live at 0.5 and stops useTeMusic immediately at 0", () => {
    vi.useFakeTimers();
    const { FakeAudioContext, createdOscillators, createdGains } =
      createFakeAudioContext();
    vi.stubGlobal("AudioContext", FakeAudioContext);
    const engine = getSoundEngine();
    engine.close();

    // Direct TeMusicLoop unit verification (indices 0, 1 are shared buses; 2 is loop output)
    const directLoop = new TeMusicLoop(engine);
    directLoop.start();
    expect(directLoop.running).toBe(true);
    directLoop.setMusicVolume(0.5);
    expect(createdGains[2].gain.setTargetAtTime).toHaveBeenCalledWith(
      expect.closeTo(0.03, 5),
      0,
      0.08
    );
    directLoop.duck(true);
    expect(createdGains[2].gain.setTargetAtTime).toHaveBeenLastCalledWith(
      expect.closeTo(0.01, 5),
      0,
      0.08
    );
    directLoop.setMusicVolume(0);
    expect(directLoop.running).toBe(false);

    // Hook wiring with useDeviceSettings (mount useTeSound to register gesture listener)
    const { unmount: unmountSound } = renderHook(() => useTeSound());
    fireEvent.pointerDown(window);
    const { unmount } = renderHook(() =>
      useTeMusic({
        enabled: true,
        siteMuted: false,
        boss: false,
        ducked: false,
      })
    );
    act(() => {
      vi.advanceTimersByTime(60);
    });
    const beforeZero = createdOscillators.length;
    expect(beforeZero).toBeGreaterThan(0);

    change({ music: 0.5 });
    const outputGain = createdGains.find(
      (g) =>
        g.gain.setTargetAtTime.mock.calls.length > 0 && g !== createdGains[2]
    );
    expect(outputGain?.gain.setTargetAtTime).toHaveBeenCalledWith(
      expect.closeTo(0.03, 5),
      0,
      0.08
    );

    change({ music: 0 });
    const countAtZero = createdOscillators.length;
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(createdOscillators.length).toBe(countAtZero);
    unmount();
    unmountSound();
  });

  it("routes Clinical Trial Chaos startProceduralBGM through the music channel and halts at 0", () => {
    vi.useFakeTimers();
    const { FakeAudioContext, createdOscillators, createdGains } =
      createFakeAudioContext();
    vi.stubGlobal("AudioContext", FakeAudioContext);
    const engine = getSoundEngine();
    engine.close();

    engine.setChannelVolume("music", 0.5);
    startProceduralBGM(100);
    // First beat plays melody (0.05 * 1 * 0.5 = 0.025) and bass (0.04 * 1 * 0.5 = 0.02)
    // Indices 0 and 1 are the shared sound/music gain buses.
    expect(createdOscillators.length).toBe(2);
    expect(createdGains[2].gain.setValueAtTime).toHaveBeenCalledWith(
      expect.closeTo(0.025, 5),
      0
    );
    expect(createdGains[3].gain.setValueAtTime).toHaveBeenCalledWith(
      expect.closeTo(0.02, 5),
      0
    );

    // Moving music channel to 0 stops subsequent ticks immediately
    engine.setChannelVolume("music", 0);
    const beforeMute = createdOscillators.length;
    vi.advanceTimersByTime(300);
    expect(createdOscillators.length).toBe(beforeMute);
  });

  it("stops the WorkingWithDuck 2.4-second chord loop when device music is 0 and routes notes to music channel", () => {
    vi.useFakeTimers();
    const { FakeAudioContext } = createFakeAudioContext();
    vi.stubGlobal("AudioContext", FakeAudioContext);
    const engine = getSoundEngine();
    engine.close();
    const playSequenceSpy = vi.spyOn(engine, "playSequence");

    const runningState = {
      ...createInitialDuckGameState(),
      status: "running" as const,
    };

    const { unmount } = render(
      <AudioProvider>
        <WorkingWithDuck initialState={runningState} />
      </AudioProvider>
    );

    // Let AudioProvider mount sync run so muted === false
    act(() => {
      vi.advanceTimersByTime(10);
    });

    // Advance one chord interval (2400ms) + stagger (200ms)
    act(() => {
      vi.advanceTimersByTime(2600);
    });

    const countMusicCalls = () =>
      playSequenceSpy.mock.calls.filter((call) => {
        const opts = call[1];
        return (
          typeof opts === "object" && opts !== null && opts.channel === "music"
        );
      }).length;

    const musicCallsBefore = countMusicCalls();
    expect(musicCallsBefore).toBeGreaterThan(0);

    // Setting music to 0 stops the scheduler and halts all further music chords
    change({ music: 0 });
    const countAfterMute = countMusicCalls();

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    const countLater = countMusicCalls();
    expect(countLater).toBe(countAfterMute);

    unmount();
  });
});
