import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fromPartial } from "@total-typescript/shoehorn";
import { SoundEngine } from "@/lib/audio";
import {
  createDuckFoleyRng,
  createDuckMusicScheduler,
  duckXToPan,
  playDuckSoundCue,
} from "@/components/working-with-duck/duck-audio";
import type { SoundCue } from "@/lib/working-with-duck-engine";

const ALL_DUCK_SOUND_CUES: readonly SoundCue[] = [
  "tippy-tap",
  "squeak",
  "bark",
  "belly-rub",
  "whistle",
  "snore",
  "ding",
  "fail",
  "door-knock",
  "squirrel-chirp",
  "hiccup",
  "combo-fanfare",
  "trick-chime",
  "paw-clap",
  "spin-whoosh",
  "bath-soap",
  "bath-rinse",
  "water-lap",
  "crunch-kibble",
  "code-type",
  "frisbee-throw",
  "cone-bonk",
];

interface MockOscillator {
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
}

interface MockBufferSource {
  buffer: AudioBuffer | null;
  loop: boolean;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  addEventListener: ReturnType<typeof vi.fn>;
}

interface MockPanner {
  pan: {
    value: number;
    setValueAtTime: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

interface MockFilter {
  type: BiquadFilterType;
  frequency: {
    value: number;
    setValueAtTime: ReturnType<typeof vi.fn>;
    linearRampToValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  };
  Q: {
    value: number;
    setValueAtTime: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

function createMockAudioEnv() {
  const oscillators: MockOscillator[] = [];
  const bufferSources: MockBufferSource[] = [];
  const panners: MockPanner[] = [];
  const filters: MockFilter[] = [];

  const mockCtx = {
    state: "running" as AudioContextState,
    currentTime: 0,
    sampleRate: 44100,
    destination: {},
    resume: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    createOscillator: vi.fn(() => {
      const osc: MockOscillator = {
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
    createStereoPanner: vi.fn(() => {
      const panner: MockPanner = {
        pan: { value: 0, setValueAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      panners.push(panner);
      return panner;
    }),
    createBiquadFilter: vi.fn(() => {
      const filter: MockFilter = {
        type: "lowpass",
        frequency: {
          value: 1000,
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        Q: { value: 1, setValueAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      filters.push(filter);
      return filter;
    }),
    createBuffer: vi.fn(
      (channels: number, length: number, sampleRate: number) => {
        const data = new Float32Array(length);
        return fromPartial<AudioBuffer>({
          numberOfChannels: channels,
          length,
          sampleRate,
          duration: length / sampleRate,
          getChannelData: vi.fn().mockReturnValue(data),
        });
      }
    ),
    createBufferSource: vi.fn(() => {
      const src: MockBufferSource = {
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

  const engine = new SoundEngine({
    initialMuted: false,
    initialVolume: 0.6,
    storage: null,
    audioContext: fromPartial<AudioContext>(mockCtx),
  });

  return { mockCtx, engine, oscillators, bufferSources, panners, filters };
}

describe("Working With Duck procedural audio (components/working-with-duck/duck-audio)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    if (typeof window !== "undefined") {
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        value: vi.fn().mockImplementation((query: string) => ({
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
    }
  });

  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("maps duckX coordinates to bounded stereo pan positions", () => {
    expect(duckXToPan(0, 800)).toBeCloseTo(-0.8, 5);
    expect(duckXToPan(400, 800)).toBeCloseTo(0, 5);
    expect(duckXToPan(800, 800)).toBeCloseTo(0.8, 5);
    expect(duckXToPan(-200, 800)).toBe(-0.8);
    expect(duckXToPan(1200, 800)).toBe(0.8);
    expect(duckXToPan(Number.NaN, 800)).toBe(0);
  });

  it.each(ALL_DUCK_SOUND_CUES)(
    "synthesizes procedural foley for '%s' with zero Math.random() calls",
    (cue) => {
      const randomSpy = vi.spyOn(Math, "random");
      const { engine, oscillators, bufferSources, panners } =
        createMockAudioEnv();
      const rng = createDuckFoleyRng("test-seed");

      playDuckSoundCue(cue, { duckX: 200, canvasWidth: 800, rng, engine });

      expect(randomSpy).not.toHaveBeenCalled();
      expect(oscillators.length + bufferSources.length).toBeGreaterThan(0);
      expect(panners.length).toBeGreaterThan(0);
      const panValues = panners.map(
        (p) => p.pan.setValueAtTime.mock.calls[0]?.[0] as number
      );
      expect(panValues.some((val) => Math.abs(val - -0.4) < 0.01)).toBe(true);
    }
  );

  it("reuses a single cached noise buffer across all noise-bearing foley cues", () => {
    const { mockCtx, engine } = createMockAudioEnv();
    const rng = createDuckFoleyRng("cache-seed");

    for (const cue of ALL_DUCK_SOUND_CUES) {
      playDuckSoundCue(cue, { duckX: 400, rng, engine });
    }

    expect(mockCtx.createBuffer).toHaveBeenCalledTimes(1);
  });

  it("produces deterministic pitch variation from its isolated cosmetic RNG", () => {
    const envA = createMockAudioEnv();
    const envB = createMockAudioEnv();

    const rngA = createDuckFoleyRng("same-seed");
    const rngB = createDuckFoleyRng("same-seed");

    playDuckSoundCue("tippy-tap", {
      duckX: 400,
      rng: rngA,
      engine: envA.engine,
    });
    playDuckSoundCue("bark", { duckX: 400, rng: rngA, engine: envA.engine });

    playDuckSoundCue("tippy-tap", {
      duckX: 400,
      rng: rngB,
      engine: envB.engine,
    });
    playDuckSoundCue("bark", { duckX: 400, rng: rngB, engine: envB.engine });

    expect(
      envA.oscillators[0].frequency.setValueAtTime.mock.calls[0][0]
    ).toBeCloseTo(
      envB.oscillators[0].frequency.setValueAtTime.mock.calls[0][0],
      6
    );
    expect(
      envA.oscillators[1].frequency.setValueAtTime.mock.calls[0][0]
    ).toBeCloseTo(
      envB.oscillators[1].frequency.setValueAtTime.mock.calls[0][0],
      6
    );
  });

  it("silences all foley cues and lo-fi music under prefers-reduced-motion", () => {
    if (typeof window !== "undefined") {
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        value: vi.fn().mockImplementation((query: string) => ({
          matches: query.includes("prefers-reduced-motion"),
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        })),
      });
    }

    const { engine, oscillators, bufferSources } = createMockAudioEnv();
    for (const cue of ALL_DUCK_SOUND_CUES) {
      playDuckSoundCue(cue, { duckX: 400, engine });
    }

    const scheduler = createDuckMusicScheduler({ engine });
    scheduler.start();
    vi.advanceTimersByTime(3000);
    scheduler.stop();

    expect(oscillators.length).toBe(0);
    expect(bufferSources.length).toBe(0);
  });

  it("schedules warm filtered lo-fi chords on the music channel using Web Audio clock offsets and cancels cleanly", () => {
    const { mockCtx, engine, oscillators, filters } = createMockAudioEnv();
    const scheduler = createDuckMusicScheduler({ engine });

    scheduler.start();

    // First chord (4 notes) scheduled immediately at t=0
    expect(oscillators.length).toBe(4);
    expect(filters.length).toBe(4);
    expect(oscillators.every((osc) => osc.type !== "square")).toBe(true);
    expect(oscillators[0].type).toBe("sine");
    expect(oscillators[1].type).toBe("triangle");
    expect(filters.every((f) => f.type === "lowpass")).toBe(true);

    // Advance Web Audio clock to just before the 2.4s lookahead window
    mockCtx.currentTime = 2.25;
    vi.advanceTimersByTime(100);

    // Second chord scheduled on exact Web Audio clock offset (2.4s) without drift
    expect(oscillators.length).toBe(8);
    expect(oscillators[4].start).toHaveBeenCalledWith(expect.closeTo(2.4, 5));

    // Stopping cancels scheduled notes immediately and prevents further chords
    scheduler.stop();
    expect(oscillators[4].stop).toHaveBeenCalledWith(2.25);
    expect(oscillators[4].disconnect).toHaveBeenCalled();

    mockCtx.currentTime = 5.0;
    vi.advanceTimersByTime(500);
    expect(oscillators.length).toBe(8);
  });

  it("respects music channel volume being muted independently of sfx", () => {
    const { engine, oscillators } = createMockAudioEnv();
    engine.setChannelVolume("music", 0);

    const scheduler = createDuckMusicScheduler({ engine });
    scheduler.start();
    vi.advanceTimersByTime(500);
    scheduler.stop();

    expect(oscillators.length).toBe(0);

    // SFX still plays normally
    playDuckSoundCue("ding", { duckX: 400, engine });
    expect(oscillators.length).toBeGreaterThan(0);
  });
});
