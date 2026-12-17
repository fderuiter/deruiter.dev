import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ARCADE_FOLEY_PRESETS,
  playArcadeFoley,
  type ArcadeFoleyPreset,
} from "@/lib/arcade";
import { getSoundEngine, SoundEngine } from "@/lib/audio";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("shared arcade procedural foley kit (lib/arcade/foley.ts)", () => {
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
});
