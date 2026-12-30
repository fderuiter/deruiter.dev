import { afterEach, describe, expect, it, vi } from "vitest";
import { fromPartial } from "@total-typescript/shoehorn";
import {
  ARCADE_FOLEY_CATEGORIES,
  ARCADE_FOLEY_PRESETS,
  ARCADE_FOLEY_PRESETS_BY_CATEGORY,
  buildFoleySequenceNotes,
  playArcadeFoley,
  playFoleyChime,
  playFoleyImpact,
  playFoleyNoiseBurst,
  playFoleySequence,
  type ArcadeFoleyPreset,
} from "@/lib/arcade";
import { getSoundEngine, SoundEngine } from "@/lib/audio";
import { playSfx } from "@/components/for-better-or-bulk/sfx";
import type { SoundKey } from "@/components/for-better-or-bulk/messages";
import {
  cueFor,
  HEADSET_PAN,
  KITCHEN_PAN,
  playShiftEvents,
  REGISTER_PAN,
} from "@/components/patty-drive-thru/booth-audio";
import {
  playWorldCue,
  WORLD_SOUND_CUES,
} from "@/components/study-director-world/world-sound";

function createMockAudioContext() {
  const oscillators: Array<{
    type: OscillatorType;
    frequency: {
      value: number;
      setValueAtTime: ReturnType<typeof vi.fn>;
      linearRampToValueAtTime: ReturnType<typeof vi.fn>;
      exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
    };
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    addEventListener: ReturnType<typeof vi.fn>;
  }> = [];

  const bufferSources: Array<{
    buffer: unknown;
    loop: boolean;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    addEventListener: ReturnType<typeof vi.fn>;
  }> = [];

  const audioContext = {
    state: "running" as AudioContextState,
    currentTime: 10,
    sampleRate: 44100,
    destination: {},
    resume: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    createOscillator: vi.fn(() => {
      const osc = {
        type: "sine" as OscillatorType,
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
      oscillators.push(osc);
      return osc;
    }),
    createGain: vi.fn(() => ({
      gain: {
        value: 1,
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createBiquadFilter: vi.fn(() => ({
      type: "bandpass" as BiquadFilterType,
      frequency: {
        value: 1000,
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      Q: {
        value: 1,
        setValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createStereoPanner: vi.fn(() => ({
      pan: {
        value: 0,
        setValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createBuffer: vi.fn((_channels: number, length: number) => ({
      getChannelData: () => new Float32Array(length),
    })),
    createBufferSource: vi.fn(() => {
      const src = {
        buffer: null,
        loop: false,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        addEventListener: vi.fn(),
      };
      bufferSources.push(src);
      return src;
    }),
  };

  return {
    audioContext: fromPartial<AudioContext>(audioContext),
    oscillators,
    bufferSources,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("shared arcade procedural foley kit (lib/arcade/foley.ts)", () => {
  it("exposes categorized presets while keeping all 7 legacy office presets backward compatible", () => {
    expect(ARCADE_FOLEY_CATEGORIES).toEqual([
      "office",
      "retro-cyber",
      "counter-service",
      "tactile-ui",
    ]);

    const legacyPresets: readonly ArcadeFoleyPreset[] = [
      "paperTick",
      "paperStamp",
      "auditPing",
      "crisisAlert",
      "protocolDeviation",
      "dayRollover",
      "closeoutFanfare",
    ];
    for (const preset of legacyPresets) {
      expect(ARCADE_FOLEY_PRESETS_BY_CATEGORY.office).toContain(preset);
      expect(ARCADE_FOLEY_PRESETS).toContain(preset);
    }

    const totalCategorized = ARCADE_FOLEY_CATEGORIES.reduce(
      (sum, category) =>
        sum + ARCADE_FOLEY_PRESETS_BY_CATEGORY[category].length,
      0
    );
    expect(ARCADE_FOLEY_PRESETS).toHaveLength(totalCategorized);
  });

  it("synthesizes layered audio for every preset when sound is allowed", () => {
    const engine = getSoundEngine();
    vi.spyOn(engine, "isSoundAllowed").mockReturnValue(true);
    const playTone = vi.spyOn(engine, "playTone").mockImplementation(() => {});
    const playNoise = vi
      .spyOn(engine, "playNoise")
      .mockImplementation(() => {});

    for (const preset of ARCADE_FOLEY_PRESETS) {
      playTone.mockClear();
      playNoise.mockClear();

      const played = playArcadeFoley(preset, { seed: `test-${preset}` });
      expect(played, preset).toBe(true);
      expect(playTone, `${preset} should play tone layer`).toHaveBeenCalled();
      expect(
        playTone.mock.calls.length + playNoise.mock.calls.length,
        `${preset} should synthesize multiple layers`
      ).toBeGreaterThanOrEqual(2);
    }
  });

  it("stays silent and returns false when muted or bypassed", () => {
    const engine = getSoundEngine();
    vi.spyOn(engine, "isSoundAllowed").mockReturnValue(false);
    const playTone = vi.spyOn(engine, "playTone").mockImplementation(() => {});
    const playNoise = vi
      .spyOn(engine, "playNoise")
      .mockImplementation(() => {});

    for (const preset of ARCADE_FOLEY_PRESETS) {
      expect(playArcadeFoley(preset, { seed: "muted" })).toBe(false);
    }
    expect(playTone).not.toHaveBeenCalled();
    expect(playNoise).not.toHaveBeenCalled();
  });

  it("stays silent when volume scale is zero", () => {
    const engine = getSoundEngine();
    vi.spyOn(engine, "isSoundAllowed").mockReturnValue(true);
    const playTone = vi.spyOn(engine, "playTone").mockImplementation(() => {});

    expect(playArcadeFoley("paperStamp", { volume: 0 })).toBe(false);
    expect(playTone).not.toHaveBeenCalled();
  });

  it("uses deterministic seeded variation without calling Math.random()", () => {
    const mathRandomSpy = vi.spyOn(Math, "random");
    const engine = new SoundEngine({ initialMuted: false, storage: null });
    vi.spyOn(engine, "isSoundAllowed").mockReturnValue(true);
    const playTone = vi.spyOn(engine, "playTone").mockImplementation(() => {});
    const playNoise = vi
      .spyOn(engine, "playNoise")
      .mockImplementation(() => {});

    const presets: readonly ArcadeFoleyPreset[] = [
      "paperStamp",
      "crisisAlert",
      "protocolDeviation",
      "dayRollover",
      "closeoutFanfare",
      "cyberCriticalHit",
      "headsetOrder",
      "tactileCeremony",
    ];

    for (const preset of presets) {
      playTone.mockClear();
      playNoise.mockClear();
      playArcadeFoley(preset, { seed: "deterministic-seed-42", engine });
      const firstTones = [...playTone.mock.calls];
      const firstNoises = [...playNoise.mock.calls];

      playTone.mockClear();
      playNoise.mockClear();
      playArcadeFoley(preset, { seed: "deterministic-seed-42", engine });
      expect(playTone.mock.calls, preset).toEqual(firstTones);
      expect(playNoise.mock.calls, preset).toEqual(firstNoises);
    }

    expect(mathRandomSpy).not.toHaveBeenCalled();
  });

  it("respects explicit stereo pan overrides on presets and primitives", () => {
    const engine = new SoundEngine({ initialMuted: false, storage: null });
    vi.spyOn(engine, "isSoundAllowed").mockReturnValue(true);
    const playTone = vi.spyOn(engine, "playTone").mockImplementation(() => {});
    const playNoise = vi
      .spyOn(engine, "playNoise")
      .mockImplementation(() => {});

    playArcadeFoley("headsetOrder", {
      seed: "pan-check",
      pan: HEADSET_PAN,
      engine,
    });
    for (const [opts] of playTone.mock.calls) {
      expect((opts as { pan?: number }).pan).toBe(HEADSET_PAN);
    }
    for (const [opts] of playNoise.mock.calls) {
      expect(opts.pan).toBe(HEADSET_PAN);
    }
  });

  it("never throws if SoundEngine synthesis throws", () => {
    const engine = getSoundEngine();
    vi.spyOn(engine, "isSoundAllowed").mockReturnValue(true);
    vi.spyOn(engine, "playTone").mockImplementation(() => {
      throw new Error("synth error");
    });
    vi.spyOn(engine, "playNoise").mockImplementation(() => {
      throw new Error("noise error");
    });

    for (const preset of ARCADE_FOLEY_PRESETS) {
      expect(() => playArcadeFoley(preset)).not.toThrow();
      expect(playArcadeFoley(preset)).toBe(false);
    }
  });

  it("supports reusable foley primitives with deterministic jitter, ADSR, and stopAll cancellation", () => {
    const { audioContext, oscillators, bufferSources } =
      createMockAudioContext();
    const engine = new SoundEngine({
      initialMuted: false,
      initialVolume: 0.5,
      storage: null,
      audioContext,
    });
    vi.spyOn(engine, "isSoundAllowed").mockReturnValue(true);

    expect(
      playFoleyImpact(
        {
          body: { frequency: 180, endFrequency: 70, duration: 0.1 },
          accent: { frequency: 360, duration: 0.04, delay: 0.01 },
          noise: {
            duration: 0.05,
            filterType: "bandpass",
            filterFrequency: 1400,
          },
        },
        { seed: "impact-1", pan: -0.5, engine }
      )
    ).toBe(true);

    expect(
      playFoleyNoiseBurst(
        {
          duration: 0.08,
          filterType: "highpass",
          filterFrequency: 2000,
          filterEndFrequency: 3400,
        },
        { seed: "noise-1", pan: 0.5, engine }
      )
    ).toBe(true);

    expect(
      playFoleyChime(
        {
          frequency: 660,
          duration: 0.12,
          overtoneRatio: 2,
          overtoneVolume: 0.3,
        },
        { seed: "chime-1", engine }
      )
    ).toBe(true);

    const handle = playFoleySequence(
      [
        { frequency: 440, duration: 0.08, delay: 0 },
        { frequency: 554.37, duration: 0.08, delay: 0.08 },
        { frequency: 659.25, duration: 0.1, delay: 0.16 },
      ],
      { seed: "seq-1", pan: KITCHEN_PAN, engine }
    );
    expect(typeof handle.cancel).toBe("function");

    // All scheduled sources (including delayed sequence notes) are tracked immediately.
    expect(oscillators.length).toBeGreaterThanOrEqual(7);
    expect(bufferSources.length).toBe(2);

    // Calling stopAll() immediately stops and disconnects every scheduled source.
    engine.stopAll();
    for (const osc of oscillators) {
      expect(osc.stop).toHaveBeenCalledWith(10);
      expect(osc.disconnect).toHaveBeenCalled();
    }
    for (const src of bufferSources) {
      expect(src.stop).toHaveBeenCalledWith(10);
      expect(src.disconnect).toHaveBeenCalled();
    }
  });

  it("silences all foley primitives when SoundEngine.isSoundAllowed() returns false", () => {
    const engine = new SoundEngine({ initialMuted: true, storage: null });
    vi.spyOn(engine, "isSoundAllowed").mockReturnValue(false);
    const playTone = vi.spyOn(engine, "playTone");
    const playNoise = vi.spyOn(engine, "playNoise");
    const playSequence = vi.spyOn(engine, "playSequence");

    expect(
      playFoleyImpact({ body: { frequency: 200, duration: 0.1 } }, { engine })
    ).toBe(false);
    expect(playFoleyNoiseBurst({ duration: 0.1 }, { engine })).toBe(false);
    expect(playFoleyChime({ frequency: 440, duration: 0.1 }, { engine })).toBe(
      false
    );
    playFoleySequence([{ frequency: 440, duration: 0.1 }], { engine });

    expect(playTone).not.toHaveBeenCalled();
    expect(playNoise).not.toHaveBeenCalled();
    expect(playSequence).not.toHaveBeenCalled();
  });

  it("migrates For Better or Bulk SFX to shared foley presets with deterministic jitter and mute governance", () => {
    const engine = new SoundEngine({ initialMuted: false, storage: null });
    vi.spyOn(engine, "isSoundAllowed").mockReturnValue(true);
    const playTone = vi.spyOn(engine, "playTone").mockImplementation(() => {});
    const playNoise = vi
      .spyOn(engine, "playNoise")
      .mockImplementation(() => {});

    const keys: readonly SoundKey[] = [
      "place",
      "category",
      "cooked",
      "burnt",
      "brothers",
      "fred",
      "finish",
      "refused",
    ];

    for (const key of keys) {
      playTone.mockClear();
      playNoise.mockClear();
      playSfx(key, { seed: `bulk-${key}`, engine });
      const firstTones = [...playTone.mock.calls];
      const firstNoises = [...playNoise.mock.calls];
      expect(firstTones.length, key).toBeGreaterThanOrEqual(1);
      expect(
        firstTones.length + firstNoises.length,
        key
      ).toBeGreaterThanOrEqual(2);

      playTone.mockClear();
      playNoise.mockClear();
      playSfx(key, { seed: `bulk-${key}`, engine });
      expect(playTone.mock.calls, key).toEqual(firstTones);
      expect(playNoise.mock.calls, key).toEqual(firstNoises);
    }

    vi.spyOn(engine, "isSoundAllowed").mockReturnValue(false);
    playTone.mockClear();
    playNoise.mockClear();
    for (const key of keys) {
      playSfx(key, { engine });
    }
    expect(playTone).not.toHaveBeenCalled();
    expect(playNoise).not.toHaveBeenCalled();
  });

  it("preserves Patty Drive-Thru stereo pan constants, ADSR envelopes, and mute governance", () => {
    const headsetNotesA = cueFor(
      { type: "order-arrived", orderId: 1 },
      { seed: "patty-seed" }
    );
    const headsetNotesB = cueFor(
      { type: "order-arrived", orderId: 1 },
      { seed: "patty-seed" }
    );
    expect(headsetNotesA).toEqual(headsetNotesB);
    expect(headsetNotesA?.every((n) => n.pan === HEADSET_PAN)).toBe(true);
    expect(
      headsetNotesA?.every(
        (n) =>
          typeof n.attack === "number" &&
          typeof n.decay === "number" &&
          typeof n.sustain === "number" &&
          typeof n.release === "number"
      )
    ).toBe(true);

    const registerNotes = cueFor(
      { type: "item-rung", orderId: 1, itemId: "fries" },
      { seed: "patty-seed" }
    );
    expect(registerNotes?.every((n) => n.pan === REGISTER_PAN)).toBe(true);

    const kitchenNotes = cueFor(
      { type: "manager-yell" },
      { seed: "patty-seed" }
    );
    expect(kitchenNotes?.every((n) => n.pan === KITCHEN_PAN)).toBe(true);

    const mutedEngine = new SoundEngine({ initialMuted: true, storage: null });
    vi.spyOn(mutedEngine, "isSoundAllowed").mockReturnValue(false);
    const playSequence = vi.spyOn(mutedEngine, "playSequence");
    const playNoise = vi.spyOn(mutedEngine, "playNoise");
    playShiftEvents(
      [{ type: "order-arrived", orderId: 1 }, { type: "wiped" }],
      mutedEngine
    );
    expect(playSequence).not.toHaveBeenCalled();
    expect(playNoise).not.toHaveBeenCalled();
  });

  it("routes all ten Study Director World cues through shared foley with ADSR envelopes", () => {
    const engine = new SoundEngine({ initialMuted: false, storage: null });
    vi.spyOn(engine, "isSoundAllowed").mockReturnValue(true);
    const playTone = vi.spyOn(engine, "playTone").mockImplementation(() => {});
    const playNoise = vi
      .spyOn(engine, "playNoise")
      .mockImplementation(() => {});

    for (const cue of WORLD_SOUND_CUES) {
      playTone.mockClear();
      playNoise.mockClear();
      playWorldCue(cue, { seed: `sdw-${cue}`, engine });
      expect(playTone, cue).toHaveBeenCalled();
      expect(
        playTone.mock.calls.length + playNoise.mock.calls.length,
        cue
      ).toBeGreaterThanOrEqual(2);
      const firstTone = playTone.mock.calls[0]?.[0] as {
        attack?: number;
        release?: number;
      };
      expect(typeof firstTone.attack, `${cue} attack`).toBe("number");
      expect(typeof firstTone.release, `${cue} release`).toBe("number");
    }

    const shaped = buildFoleySequenceNotes(
      [{ frequency: 440, duration: 0.1 }],
      { seed: "fixed", pan: 0.25 }
    );
    expect(shaped[0]?.pan).toBe(0.25);
    expect(typeof shaped[0]?.attack).toBe("number");
  });
});
