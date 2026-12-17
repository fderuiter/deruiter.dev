// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
} from "@testing-library/react";
import { fromAny, fromPartial } from "@total-typescript/shoehorn";
import {
  getSoundEngine,
  type NoiseOptions,
  type SequenceNote,
  type SoundEngine,
  type ToneOptions,
} from "@/lib/audio/sound-engine";
import {
  ACT_I,
  ACT_I_SHOP,
  CSR_LOCK_SCENARIO,
  DEMOGRAPHICS_SCENARIO,
  DOSE_ESCALATION_SCENARIO,
  SPONSOR_SAFETY_SCENARIO,
  evaluateHand,
  scoreTimeline,
  type Act,
  type CrisisView,
  type ShopCatalog,
  type TimelineStep,
} from "@/lib/trial-and-error";
import * as haptics from "@/lib/haptics";
import {
  CUE_RECIPES,
  TE_CUES,
  TeMusicLoop,
  cueForStep,
} from "@/components/trial-and-error/teAudio";
import {
  useTeMusic,
  useTeSound,
} from "@/components/trial-and-error/useTeSound";
import { LoudLayer } from "@/components/trial-and-error/LoudLayer";
import { CardTable } from "@/components/trial-and-error/CardTable";
import { CrisisPanel } from "@/components/trial-and-error/CrisisPanel";
import {
  PackOpening,
  type RevealCard,
} from "@/components/trial-and-error/PackOpening";
import { ScorePlayer } from "@/components/trial-and-error/ScorePlayer";
import { AUTHORED_CAMPAIGN } from "./utils/trial-and-error-authored";

vi.mock("@/hooks/useAnnouncer", () => ({
  useAnnouncer: () => ({ announce: () => {} }),
}));
vi.mock("@/components/FieldManualButton", () => ({
  FieldManualButton: () => <button type="button">Manual</button>,
}));

// A minimal Web Audio stand-in that records every node it creates.
const param = () => ({
  value: 0,
  setValueAtTime: vi.fn(),
  linearRampToValueAtTime: vi.fn(),
  exponentialRampToValueAtTime: vi.fn(),
  setTargetAtTime: vi.fn(),
  cancelScheduledValues: vi.fn(),
});
const node = (kind: string, log: string[]) => {
  log.push(kind);
  return {
    kind,
    connect: vi.fn(),
    disconnect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    addEventListener: vi.fn(),
    frequency: param(),
    gain: param(),
    Q: param(),
    pan: param(),
    detune: param(),
    type: "",
    buffer: null,
    context: null as unknown,
  };
};
class FakeAudioContext {
  static instances = 0;
  static nodes: string[] = [];
  currentTime = 0;
  state = "running";
  sampleRate = 44100;
  destination = node("destination", []);
  constructor() {
    FakeAudioContext.instances += 1;
  }
  resume() {
    return Promise.resolve();
  }
  close() {
    return Promise.resolve();
  }
  createOscillator() {
    return node("osc", FakeAudioContext.nodes);
  }
  createGain() {
    const gain = node("gain", FakeAudioContext.nodes);
    gain.context = this;
    return gain;
  }
  createBiquadFilter() {
    return node("filter", FakeAudioContext.nodes);
  }
  createStereoPanner() {
    return node("pan", FakeAudioContext.nodes);
  }
  createBuffer(_channels: number, length: number) {
    return { getChannelData: () => new Float32Array(length) };
  }
  createBufferSource() {
    return node("noise", FakeAudioContext.nodes);
  }
}

function mockMedia({ reduced = false, compact = false } = {}) {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    writable: true,
    value: compact ? 375 : 1024,
  });
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches:
        (query.includes("reduce") && reduced) ||
        (query.includes("max-width") && compact),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
  });
}

let visibility: DocumentVisibilityState = "visible";
Object.defineProperty(document, "visibilityState", {
  configurable: true,
  get: () => visibility,
});

beforeEach(() => {
  vi.stubGlobal("AudioContext", FakeAudioContext);
  visibility = "visible";
  window.localStorage.clear();
  mockMedia();
  getSoundEngine().close();
  // Unmuting eagerly resumes (and so creates) a context; start counting after.
  getSoundEngine().setMuted(false);
  getSoundEngine().close();
  FakeAudioContext.instances = 0;
  FakeAudioContext.nodes = [];
});
afterEach(() => {
  cleanup();
  getSoundEngine().close();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("useTeSound", () => {
  // Runs first: the gesture flag is page-wide and sticks once set.
  it("makes no sound, and no AudioContext, before a user gesture", () => {
    const { result } = renderHook(() => useTeSound());
    result.current.play("chipTick");
    expect(FakeAudioContext.instances).toBe(0);
    fireEvent.pointerDown(window);
    result.current.play("chipTick");
    expect(FakeAudioContext.instances).toBe(1);
    expect(FakeAudioContext.nodes).toContain("osc");
  });

  it("does no AudioContext work at all while sound is muted", () => {
    getSoundEngine().setMuted(true);
    const { result } = renderHook(() => useTeSound());
    for (const cue of TE_CUES) result.current.play(cue);
    expect(FakeAudioContext.instances).toBe(0);
    expect(FakeAudioContext.nodes).toEqual([]);
  });

  it("stays silent under reduced motion, the engine's accessibility bypass", () => {
    mockMedia({ reduced: true });
    const { result } = renderHook(() => useTeSound());
    result.current.play("zeroSlam");
    expect(FakeAudioContext.instances).toBe(0);
  });

  it("makes every named cue callable and audible", () => {
    const { result } = renderHook(() => useTeSound());
    for (const cue of TE_CUES) {
      const before = FakeAudioContext.nodes.length;
      result.current.play(cue);
      expect(FakeAudioContext.nodes.length, cue).toBeGreaterThan(before);
    }
  });

  it("raises chipTick's pitch with each consecutive chip step", () => {
    const tone = vi.spyOn(getSoundEngine(), "playTone");
    const { result } = renderHook(() => useTeSound());
    [0, 1, 2, 20].forEach((step) => result.current.play("chipTick", { step }));
    // playTone is overloaded; every cue uses the options form.
    const freqs = tone.mock.calls.map(
      ([arg]) => fromAny<ToneOptions, unknown>(arg).frequency
    );
    expect(freqs[1]).toBeGreaterThan(freqs[0]);
    expect(freqs[2]).toBeGreaterThan(freqs[1]);
    // Clamped at an octave (~1760 Hz +/- bounded cosmetic pitch jitter) so long hands do not climb out of range.
    expect(Math.abs(freqs[3] - 1760)).toBeLessThan(20);
  });

  it("persists the SFX and Music switches, and SFX off silences cues", () => {
    const { result } = renderHook(() => useTeSound());
    expect(result.current).toMatchObject({
      sfxEnabled: true,
      musicEnabled: false,
    });
    act(() => result.current.setSfxEnabled(false));
    expect(window.localStorage.getItem("te:audio")).toBe("sfx=0;music=0");
    expect(result.current.sfxEnabled).toBe(false);
    result.current.play("chipTick");
    expect(FakeAudioContext.instances).toBe(0);
    act(() => result.current.setMusicEnabled(true));
    expect(window.localStorage.getItem("te:audio")).toBe("sfx=0;music=1");
  });

  it("ignores invalid stored settings and survives unavailable storage", () => {
    window.localStorage.setItem("te:audio", "garbage");
    const { result } = renderHook(() => useTeSound());
    expect(result.current.sfxEnabled).toBe(true);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const { result: blocked } = renderHook(() => useTeSound());
    expect(blocked.current.musicEnabled).toBe(false);
    expect(() =>
      act(() => blocked.current.setMusicEnabled(true))
    ).not.toThrow();
    // The switch holds for the page (#925); a successful write hands it
    // back to storage so later tests start from the defaults.
    expect(blocked.current.musicEnabled).toBe(true);
    vi.restoreAllMocks();
    act(() => blocked.current.setMusicEnabled(false));
    expect(blocked.current.musicEnabled).toBe(false);
  });
});

describe("cueForStep", () => {
  const steps: TimelineStep[] = scoreTimeline(
    evaluateHand({
      handType: "TLF_PAIR",
      cards: [
        { id: "T", chips: 30, mult: 1 },
        { id: "L", chips: 20, mult: 0 },
      ],
      ruleResults: [
        {
          ruleId: "R-CHIP",
          passed: true,
          chipsDelta: 12,
          multDelta: 0,
          evidence: "e",
        },
        {
          ruleId: "R-PEN",
          passed: false,
          chipsDelta: 0,
          multDelta: -1,
          evidence: "e",
        },
        {
          ruleId: "R-BON",
          passed: true,
          chipsDelta: 0,
          multDelta: 2,
          evidence: "e",
        },
        {
          ruleId: "R-X",
          passed: true,
          chipsDelta: 0,
          multDelta: 0,
          multMultiplier: 2,
          evidence: "e",
        },
      ],
      modifiers: [
        { sourceId: "RELIC-X", label: "x", chips: 0, plusMult: 0, xMult: 1.5 },
        { sourceId: "RELIC-M", label: "m", chips: 0, plusMult: 3, xMult: 1 },
        { sourceId: "RELIC-C", label: "c", chips: 5, plusMult: 0, xMult: 1 },
      ],
    }),
    { roundScoreBefore: 0, target: 100 }
  );
  const cues = steps.map((_, i) => cueForStep(steps, i));

  it("maps every step kind to its cue, climbing through the chip steps", () => {
    const byKind = (kind: TimelineStep["kind"]) =>
      steps.flatMap((s, i) => (s.kind === kind ? [cues[i]] : []));
    expect(byKind("HAND_BASE")).toEqual([{ cue: "chipTick", step: 0 }]);
    expect(byKind("CARD_SCORED")).toEqual([
      { cue: "chipTick", step: 1 },
      { cue: "chipTick", step: 2 },
    ]);
    expect(byKind("RULE")).toEqual([
      { cue: "chipTick", step: 3 },
      { cue: "cardDeselect" },
      { cue: "multThunk" },
    ]);
    const relicCue = (id: string) =>
      cues[steps.findIndex((st) => st.kind === "RELIC" && st.relicId === id)];
    expect(relicCue("RELIC-X")).toEqual({ cue: "xMultFlare" });
    expect(relicCue("RELIC-M")).toEqual({ cue: "multThunk" });
    expect(relicCue("RELIC-C")).toMatchObject({ cue: "chipTick" });
    // ×2 and ×1.5 flare; the relics' ×1 factors are no step at all.
    expect(byKind("X_MULT")).toEqual([
      { cue: "xMultFlare" },
      { cue: "xMultFlare" },
    ]);
    expect(byKind("TOTAL")).toEqual([null]);
    expect(byKind("BLIND_PROGRESS")).toEqual([{ cue: "fireIgnite" }]);
    expect(cueForStep(steps, 999)).toBeNull();
  });

  it("slams on a zero rule, shows no ×1 step, and is quiet for a Blind not crossed", () => {
    const zeroed = scoreTimeline(
      evaluateHand({
        handType: "HIGH_TABLE",
        cards: [{ id: "T", chips: 30, mult: 1 }],
        ruleResults: [
          {
            ruleId: "Z",
            passed: false,
            chipsDelta: 0,
            multDelta: 0,
            multMultiplier: 0,
            evidence: "e",
          },
        ],
        modifiers: [
          { sourceId: "R1", label: "r", chips: 0, plusMult: 0, xMult: 1 },
        ],
      }),
      { roundScoreBefore: 0, target: 300 }
    );
    const mapped = zeroed.map((s, i) => [
      s.kind,
      cueForStep(zeroed, i)?.cue ?? null,
    ]);
    expect(mapped).toContainEqual(["ZERO_RULE", "zeroSlam"]);
    expect(mapped.map(([kind]) => kind)).not.toContain("X_MULT");
    expect(mapped).toContainEqual(["BLIND_PROGRESS", null]);
  });
});

describe("TeMusicLoop", () => {
  const engineWith = (allowed: () => boolean) => {
    const ctx = new FakeAudioContext();
    const engine = {
      isSoundAllowed: allowed,
      getAudioContext: () => ctx,
      getVolume: () => 1,
      trackSource: <T,>(s: T) => s,
    };
    return { ctx, engine: fromPartial<SoundEngine>(engine) };
  };

  it("schedules beats on the audio clock and stops cleanly", () => {
    vi.useFakeTimers();
    const { ctx, engine } = engineWith(() => true);
    const loop = new TeMusicLoop(engine);
    loop.start();
    expect(loop.running).toBe(true);
    act(() => vi.advanceTimersByTime(40));
    const oscillators = FakeAudioContext.nodes.filter(
      (n) => n === "osc"
    ).length;
    expect(oscillators).toBeGreaterThan(0);
    ctx.currentTime = 1;
    act(() => vi.advanceTimersByTime(40));
    expect(
      FakeAudioContext.nodes.filter((n) => n === "osc").length
    ).toBeGreaterThan(oscillators);
    loop.stop();
    expect(loop.running).toBe(false);
    const after = FakeAudioContext.nodes.length;
    ctx.currentTime = 5;
    act(() => vi.advanceTimersByTime(200));
    expect(FakeAudioContext.nodes.length).toBe(after);
  });

  it("does not start when sound is not allowed, and stops itself on mute", () => {
    vi.useFakeTimers();
    let allowed = false;
    const { engine } = engineWith(() => allowed);
    const loop = new TeMusicLoop(engine);
    loop.start();
    expect(loop.running).toBe(false);
    allowed = true;
    loop.start(true);
    expect(loop.running).toBe(true);
    allowed = false;
    act(() => vi.advanceTimersByTime(40));
    expect(loop.running).toBe(false);
  });

  it("opens the filter in boss Blinds and ducks under resolution", () => {
    const { ctx, engine } = engineWith(() => true);
    const loop = new TeMusicLoop(engine);
    const filters: { frequency: { value: number } }[] = [];
    const gains: ReturnType<typeof param>[] = [];
    const makeFilter = ctx.createBiquadFilter.bind(ctx);
    ctx.createBiquadFilter = () => {
      const f = makeFilter();
      filters.push(f);
      return f;
    };
    const makeGain = ctx.createGain.bind(ctx);
    ctx.createGain = () => {
      const g = makeGain();
      gains.push(g.gain);
      return g;
    };
    loop.start(true);
    expect(filters[0].frequency.value).toBe(1800);
    loop.duck(true);
    expect(gains[0].setTargetAtTime).toHaveBeenCalledWith(0.02, 0, 0.08);
    loop.duck(false);
    expect(gains[0].setTargetAtTime).toHaveBeenLastCalledWith(0.06, 0, 0.08);
    loop.stop();
    expect(() => loop.duck(true)).not.toThrow();
  });
});

describe("useTeMusic", () => {
  it("plays only when enabled and unmuted, pauses when hidden, stops on unmount, with no re-render per beat", () => {
    vi.useFakeTimers();
    let renders = 0;
    const { rerender, unmount } = renderHook(
      (props: { enabled: boolean; siteMuted: boolean }) => {
        renders += 1;
        useTeMusic({ ...props, boss: false, ducked: false });
      },
      { initialProps: { enabled: false, siteMuted: false } }
    );
    act(() => vi.advanceTimersByTime(200));
    expect(FakeAudioContext.instances).toBe(0);

    rerender({ enabled: true, siteMuted: true });
    act(() => vi.advanceTimersByTime(200));
    expect(FakeAudioContext.instances).toBe(0);

    rerender({ enabled: true, siteMuted: false });
    const rendersAtStart = renders;
    act(() => vi.advanceTimersByTime(300));
    expect(FakeAudioContext.nodes).toContain("osc");
    expect(renders).toBe(rendersAtStart);

    visibility = "hidden";
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    const hidden = FakeAudioContext.nodes.length;
    act(() => vi.advanceTimersByTime(300));
    expect(FakeAudioContext.nodes.length).toBe(hidden);

    visibility = "visible";
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    unmount();
    const unmounted = FakeAudioContext.nodes.length;
    act(() => vi.advanceTimersByTime(300));
    expect(FakeAudioContext.nodes.length).toBe(unmounted);
  });
});

describe("LoudLayer", () => {
  it("renders nothing at rest, below 768px or under reduced motion", () => {
    expect(render(<LoudLayer loud={false} enabled />).container.innerHTML).toBe(
      ""
    );
    expect(render(<LoudLayer loud enabled={false} />).container.innerHTML).toBe(
      ""
    );
    const { container } = render(<LoudLayer loud enabled />);
    expect(
      Array.from(container.querySelectorAll("[data-te-loud-layer]")).map((el) =>
        el.getAttribute("data-te-loud-layer")
      )
    ).toEqual(["swirl", "crt"]);
    for (const el of container.querySelectorAll("[data-te-loud-layer]")) {
      expect(el.getAttribute("aria-hidden")).toBe("true");
      expect(el.className).toContain("pointer-events-none");
    }
  });

  // The shake itself is the Arcade Kit's useArcadeFx (#1524), which caps it
  // at ARCADE_FX_MAX_SHAKE_PX; arcade-fx-and-hud.test.tsx covers the cap.
});

describe("the Card Table's cues and loud layer", () => {
  const card = (id: string) =>
    document.querySelector<HTMLButtonElement>(`[data-card-id="${id}"]`)!;

  it("plays card cues, scoring cues and the loud layer only during resolution", () => {
    vi.useFakeTimers();
    const spies = Object.fromEntries(
      (
        [
          "cardSelect",
          "cardDeselect",
          "discardWhoosh",
          "cardDeal",
          "chipTick",
          "zeroSlam",
        ] as const
      ).map((cue) => [cue, vi.spyOn(CUE_RECIPES, cue)])
    );
    render(<CardTable act={AUTHORED_CAMPAIGN} />);
    fireEvent.click(card("C-T14.1.2"));
    expect(spies.cardSelect).toHaveBeenCalledTimes(1);
    fireEvent.click(card("C-T14.1.2"));
    expect(spies.cardDeselect).toHaveBeenCalledTimes(1);
    fireEvent.click(card("C-T14.1.2"));
    fireEvent.click(screen.getByRole("button", { name: /Discard/ }));
    expect(spies.discardWhoosh).toHaveBeenCalledTimes(1);
    expect(spies.cardDeal).toHaveBeenCalledTimes(1);

    expect(document.querySelector("[data-te-loud-layer]")).toBeNull();
    fireEvent.click(card("C-T14.1.1-A"));
    fireEvent.click(card("C-L16.2.4"));
    fireEvent.click(screen.getByRole("button", { name: /Play Hand/ }));
    expect(document.querySelectorAll("[data-te-loud-layer]")).toHaveLength(2);
    for (let t = 0; t < 5000; t += 10) act(() => vi.advanceTimersByTime(10));
    expect(spies.chipTick.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(spies.zeroSlam).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[data-te-loud-layer]")).toBeNull();
  });

  it("offers the cabinet audio switches and a site unmute", () => {
    render(<CardTable act={AUTHORED_CAMPAIGN} />);
    const sfx = screen.getByRole("button", { name: "SFX" });
    expect(sfx.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(sfx);
    expect(sfx.getAttribute("aria-pressed")).toBe("false");
    const music = screen.getByRole("button", { name: "Music" });
    expect(music.getAttribute("aria-pressed")).toBe("false");
    // Without an AudioProvider the site reads as muted.
    expect(screen.getByRole("button", { name: /Unmute/ })).toBeTruthy();
  });
});

describe("teAudio procedural foley & isolated cosmetic RNG", () => {
  it("executes all 19 TE_CUES with layered synthesis, valid stereo pan in [-1, 1], and zero Math.random calls", () => {
    const engine = getSoundEngine();
    const mathRandomSpy = vi.spyOn(Math, "random");

    for (const cue of TE_CUES) {
      const toneSpy = vi.spyOn(engine, "playTone");
      const noiseSpy = vi.spyOn(engine, "playNoise");
      const seqSpy = vi.spyOn(engine, "playSequence");

      CUE_RECIPES[cue](engine, { step: 2 });

      const toneOpts = toneSpy.mock.calls.map(([arg]) =>
        fromAny<ToneOptions, unknown>(arg)
      );
      const noiseOpts = noiseSpy.mock.calls.map(([arg]) =>
        fromAny<NoiseOptions, unknown>(arg)
      );
      const seqNotes = seqSpy.mock.calls.flatMap(([notes]) =>
        fromAny<SequenceNote[], unknown>(notes)
      );
      const totalLayers = toneOpts.length + noiseOpts.length + seqNotes.length;
      expect(
        totalLayers,
        `${cue} should render layered synthesis`
      ).toBeGreaterThanOrEqual(2);

      const pans = [
        ...toneOpts.map((o) => o.pan),
        ...noiseOpts.map((o) => o.pan),
        ...seqNotes.map((n) => n.pan),
      ].filter((p): p is number => typeof p === "number");
      expect(pans.length, `${cue} should pass stereo pan`).toBeGreaterThan(0);
      for (const pan of pans) {
        expect(pan, `${cue} pan ${pan}`).toBeGreaterThanOrEqual(-1);
        expect(pan, `${cue} pan ${pan}`).toBeLessThanOrEqual(1);
      }

      toneSpy.mockRestore();
      noiseSpy.mockRestore();
      seqSpy.mockRestore();
    }

    expect(mathRandomSpy).not.toHaveBeenCalled();
  });

  it("applies bounded cosmetic pitch jitter across repeated cue plays without touching Math.random", () => {
    const engine = getSoundEngine();
    const mathRandomSpy = vi.spyOn(Math, "random");
    const toneSpy = vi.spyOn(engine, "playTone");

    for (let i = 0; i < 6; i++) {
      CUE_RECIPES.chipTick(engine, { step: 0 });
    }
    const freqs = toneSpy.mock.calls.map(
      ([arg]) => fromAny<ToneOptions, unknown>(arg).frequency
    );
    expect(new Set(freqs).size).toBeGreaterThan(1);
    for (const freq of freqs) {
      expect(Math.abs(freq - 880)).toBeLessThan(10);
    }
    expect(mathRandomSpy).not.toHaveBeenCalled();
  });
});

describe("shop and pack cue wiring on CardTable", () => {
  const relic = ACT_I_SHOP.entries.find((e) => e.kind === "RELIC")!;
  const guidance = ACT_I_SHOP.entries.find((e) => e.kind === "GUIDANCE")!;
  const SHOP: ShopCatalog = {
    entries: [
      { ...relic, price: 1 },
      { ...guidance, price: 1 },
    ],
    packs: ACT_I_SHOP.packs
      .filter((p) => p.kind !== "RELIC")
      .map((p) => ({ ...p, price: 1 })),
    sites: ACT_I_SHOP.sites,
  };
  const SHOP_ACT: Act = {
    ...ACT_I,
    blinds: [
      {
        ...DEMOGRAPHICS_SCENARIO,
        blind: { ...DEMOGRAPHICS_SCENARIO.blind, quota: 1 },
      },
      SPONSOR_SAFETY_SCENARIO,
    ],
    crisisDeck: undefined,
    shop: SHOP,
  };
  const card = (id: string) =>
    document.querySelector<HTMLButtonElement>(`[data-card-id="${id}"]`)!;

  it("triggers shopBell on shop entry, buy on item and pack purchase, reroll on reroll, and packTear on pack reveal", () => {
    vi.useFakeTimers();
    const hapticSpy = vi.spyOn(haptics, "triggerHaptic");
    const spies = {
      shopBell: vi.spyOn(CUE_RECIPES, "shopBell"),
      packTear: vi.spyOn(CUE_RECIPES, "packTear"),
      reroll: vi.spyOn(CUE_RECIPES, "reroll"),
      buy: vi.spyOn(CUE_RECIPES, "buy"),
    };

    render(<CardTable act={SHOP_ACT} seed="sound-shop" />);
    fireEvent.click(card("C-T14.1.1-C"));
    fireEvent.click(screen.getByRole("button", { name: /Play Hand/ }));
    for (let t = 0; t < 5000; t += 10) act(() => vi.advanceTimersByTime(10));

    expect(spies.shopBell).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Cash out \$\d+k$/ }));
    expect(spies.shopBell).toHaveBeenCalledTimes(1);

    // Reroll plays reroll cue and tap haptic.
    fireEvent.click(screen.getByTestId("shop-reroll"));
    expect(spies.reroll).toHaveBeenCalledTimes(1);

    // Buying an available relic item plays buy cue; clicking the sold slot again does not.
    const buyButtons = screen.getAllByTestId("shop-buy");
    const buyRelic = buyButtons.find((b) =>
      b.textContent?.includes(relic.kind === "RELIC" ? relic.relic.name : "")
    )!;
    fireEvent.click(buyRelic);
    expect(spies.buy).toHaveBeenCalledTimes(1);
    fireEvent.click(buyRelic);
    expect(spies.buy).toHaveBeenCalledTimes(1);

    // Buying a pack plays buy cue and mounts PackOpening, which plays packTear and heavy haptic.
    const packButton = screen
      .getByTestId("shop-packs")
      .querySelector<HTMLButtonElement>('[data-testid="shop-buy"]')!;
    fireEvent.click(packButton);
    expect(spies.buy).toHaveBeenCalledTimes(2);
    expect(spies.packTear).toHaveBeenCalledTimes(1);
    expect(hapticSpy).toHaveBeenCalledWith("tap");
    expect(hapticSpy).toHaveBeenCalledWith("heavy");
    for (const call of hapticSpy.mock.calls) {
      expect(call[1]).toBeUndefined();
    }
  });
});

describe("tactile FX (useArcadeFx) and haptics across components", () => {
  const stubAnimate = () => {
    const animate = vi.fn(
      (_keyframes: Keyframe[], _options?: KeyframeAnimationOptions) =>
        fromPartial<Animation>({})
    );
    Object.defineProperty(HTMLElement.prototype, "animate", {
      configurable: true,
      writable: true,
      value: animate,
    });
    return {
      animate,
      restore: () => {
        delete (HTMLElement.prototype as { animate?: unknown }).animate;
      },
      targetsOf: () => animate.mock.contexts,
    };
  };

  const samplePackCards: RevealCard[] = [
    {
      id: "pack-c1",
      kind: "Guidance",
      name: "ICH E9",
      description: "Boosts TLF Pair.",
      picked: false,
      refusal: null,
      warning: null,
    },
  ];

  const sampleCrisis: CrisisView = {
    crisis: {
      id: "CR-TEST",
      name: "Audit Query",
      description: "Sponsor requested a spot check.",
      choices: [],
    },
    choices: [
      {
        choice: {
          id: "CH-1",
          label: "Respond now",
          consequence: "Spend 1 CPU.",
          effect: { cpu: -1 },
        },
        refusal: null,
      },
    ],
  };

  it("fires useArcadeFx shake/flash on PackOpening tear when loud, suppresses on reduced motion and <768px, and fires haptics", () => {
    const { animate, restore, targetsOf } = stubAnimate();
    const hapticSpy = vi.spyOn(haptics, "triggerHaptic");
    const tearSpy = vi.spyOn(CUE_RECIPES, "packTear");
    try {
      const onPick = vi.fn();
      render(
        <PackOpening
          title="Guidance Pack"
          picksLeft={1}
          cards={samplePackCards}
          onPick={onPick}
          animate
          loud
        />
      );
      const stage = screen.getByTestId("pack-opening-stage");
      const flash = screen.getByTestId("pack-opening-flash");
      expect(targetsOf()).toContain(stage);
      expect(targetsOf()).toContain(flash);
      expect(tearSpy).toHaveBeenCalledTimes(1);
      expect(hapticSpy).toHaveBeenCalledWith("heavy");

      fireEvent.click(screen.getByTestId("pack-card"));
      expect(hapticSpy).toHaveBeenCalledWith("tap");
      cleanup();
      animate.mockClear();
      hapticSpy.mockClear();

      // Below 768px: shake and flash stay silent, haptics still fire.
      mockMedia({ compact: true });
      render(
        <PackOpening
          title="Guidance Pack"
          picksLeft={1}
          cards={samplePackCards}
          onPick={onPick}
          animate
          loud={false}
        />
      );
      expect(targetsOf()).not.toContain(
        screen.getByTestId("pack-opening-stage")
      );
      expect(targetsOf()).not.toContain(
        screen.getByTestId("pack-opening-flash")
      );
      expect(hapticSpy).toHaveBeenCalledWith("heavy");
      cleanup();
      animate.mockClear();

      // Reduced motion: shake and flash stay silent.
      mockMedia({ reduced: true });
      render(
        <PackOpening
          title="Guidance Pack"
          picksLeft={1}
          cards={samplePackCards}
          onPick={onPick}
          animate={false}
          loud={false}
        />
      );
      expect(targetsOf()).not.toContain(
        screen.getByTestId("pack-opening-stage")
      );
      expect(targetsOf()).not.toContain(
        screen.getByTestId("pack-opening-flash")
      );
    } finally {
      restore();
    }
  });

  it("fires useArcadeFx shake/flash on CrisisPanel slam when loud, suppresses on reduced motion and <768px, and fires warning/tap haptics", () => {
    const { animate, restore, targetsOf } = stubAnimate();
    const hapticSpy = vi.spyOn(haptics, "triggerHaptic");
    try {
      const onChoose = vi.fn();
      render(
        <CrisisPanel
          view={sampleCrisis}
          animate
          loud
          onChoose={onChoose}
          firstChoiceRef={null}
        />
      );
      expect(targetsOf()).toContain(screen.getByTestId("crisis-stage"));
      expect(targetsOf()).toContain(screen.getByTestId("crisis-flash"));
      expect(hapticSpy).toHaveBeenCalledWith("warning");

      fireEvent.click(screen.getByTestId("crisis-choice"));
      expect(hapticSpy).toHaveBeenCalledWith("tap");
      cleanup();
      animate.mockClear();
      hapticSpy.mockClear();

      // Mobile (<768px): visual FX silent, warning haptic still fires.
      mockMedia({ compact: true });
      render(
        <CrisisPanel
          view={sampleCrisis}
          animate
          loud={false}
          onChoose={onChoose}
          firstChoiceRef={null}
        />
      );
      expect(targetsOf()).not.toContain(screen.getByTestId("crisis-stage"));
      expect(targetsOf()).not.toContain(screen.getByTestId("crisis-flash"));
      expect(hapticSpy).toHaveBeenCalledWith("warning");
      cleanup();
      animate.mockClear();

      // Reduced motion: visual FX silent.
      mockMedia({ reduced: true });
      render(
        <CrisisPanel
          view={sampleCrisis}
          animate={false}
          loud={false}
          onChoose={onChoose}
          firstChoiceRef={null}
        />
      );
      expect(targetsOf()).not.toContain(screen.getByTestId("crisis-stage"));
      expect(targetsOf()).not.toContain(screen.getByTestId("crisis-flash"));
    } finally {
      restore();
    }
  });

  it("fires useArcadeFx and warning haptic on Boss Blind intro when loud, and suppresses visual FX below 768px", () => {
    const { animate, restore, targetsOf } = stubAnimate();
    const hapticSpy = vi.spyOn(haptics, "triggerHaptic");
    const bossSpy = vi.spyOn(CUE_RECIPES, "bossStinger");
    try {
      render(<CardTable scenario={DOSE_ESCALATION_SCENARIO} />);
      expect(bossSpy).toHaveBeenCalledTimes(1);
      expect(targetsOf()).toContain(screen.getByTestId("card-table-stage"));
      expect(targetsOf()).toContain(screen.getByTestId("card-table-flash"));
      expect(hapticSpy).toHaveBeenCalledWith("warning");
      cleanup();
      animate.mockClear();
      hapticSpy.mockClear();

      mockMedia({ compact: true });
      render(<CardTable scenario={DOSE_ESCALATION_SCENARIO} />);
      expect(targetsOf()).not.toContain(screen.getByTestId("card-table-stage"));
      expect(targetsOf()).not.toContain(screen.getByTestId("card-table-flash"));
      expect(hapticSpy).toHaveBeenCalledWith("warning");
    } finally {
      restore();
    }
  });

  it("fires useArcadeFx and success haptic on CSR lock, and fail haptic on Blind failure", () => {
    vi.useFakeTimers();
    const { animate, restore, targetsOf } = stubAnimate();
    const hapticSpy = vi.spyOn(haptics, "triggerHaptic");
    const card = (id: string) =>
      document.querySelector<HTMLButtonElement>(`[data-card-id="${id}"]`)!;
    try {
      // CSR Lock outcome
      render(<CardTable scenario={CSR_LOCK_SCENARIO} />);
      fireEvent.click(screen.getByTestId("boss-intro-start"));
      animate.mockClear();
      hapticSpy.mockClear();

      // Inspect C-T14.3.1-H to clean it before locking the CSR Straight.
      act(() => card("C-T14.3.1-H").focus());
      fireEvent.keyDown(card("C-T14.3.1-H"), { key: "i" });
      for (const cell of screen.getAllByRole("gridcell")) {
        fireEvent.click(cell);
      }
      fireEvent.click(screen.getByRole("button", { name: /Close Inspect/ }));
      for (const id of [
        "C-T14.1.2",
        "C-T14.1.1",
        "C-T14.2.1",
        "C-T14.3.1-H",
        "C-L16.2.7",
      ]) {
        fireEvent.click(card(id));
      }
      fireEvent.click(screen.getByRole("button", { name: /Play Hand/ }));
      for (let t = 0; t < 6000; t += 10) act(() => vi.advanceTimersByTime(10));

      expect(targetsOf()).toContain(screen.getByTestId("card-table-stage"));
      expect(targetsOf()).toContain(screen.getByTestId("card-table-flash"));
      expect(hapticSpy).toHaveBeenCalledWith("success");
      cleanup();
      animate.mockClear();
      hapticSpy.mockClear();

      // Blind failure outcome (1-hand scenario that fails to reach quota)
      const failScenario = {
        ...DEMOGRAPHICS_SCENARIO,
        blind: { ...DEMOGRAPHICS_SCENARIO.blind, quota: 999999 },
        table: { ...DEMOGRAPHICS_SCENARIO.table, startingCpu: 2 },
      };
      render(<CardTable scenario={failScenario} />);
      fireEvent.click(card("C-T14.1.1-A"));
      fireEvent.click(screen.getByRole("button", { name: /Play Hand/ }));
      for (let t = 0; t < 6000; t += 10) act(() => vi.advanceTimersByTime(10));

      expect(targetsOf()).toContain(screen.getByTestId("card-table-stage"));
      expect(targetsOf()).toContain(screen.getByTestId("card-table-flash"));
      expect(hapticSpy).toHaveBeenCalledWith("fail");
    } finally {
      restore();
    }
  });

  it("fires ScorePlayer haptics (heavy, tap, success) even on compact mobile viewports below 768px", () => {
    mockMedia({ compact: true });
    const hapticSpy = vi.spyOn(haptics, "triggerHaptic");
    const steps: TimelineStep[] = [
      {
        kind: "X_MULT",
        source: "REL-1",
        factor: 2,
        text: "REL-1: x2 Mult.",
        running: { chips: 40, mult: 4, xMult: 2 },
      },
      {
        kind: "ZERO_RULE",
        ruleId: "R-ZERO",
        evidence: "Denominator mismatch",
        label: "DENOMINATOR ERROR",
        text: "Zeroed.",
        running: { chips: 40, mult: 0, xMult: 0 },
      },
      {
        kind: "BLIND_PROGRESS",
        before: 0,
        after: 500,
        target: 300,
        crossed: true,
        text: "Cleared.",
        running: { chips: 40, mult: 4, xMult: 2 },
      },
    ];
    const { rerender } = render(
      <ScorePlayer
        steps={steps}
        shown={1}
        cards={[]}
        loudEffectsEnabled={false}
        onSkip={() => {}}
      />
    );
    expect(hapticSpy).toHaveBeenCalledWith("tap");
    rerender(
      <ScorePlayer
        steps={steps}
        shown={2}
        cards={[]}
        loudEffectsEnabled={false}
        onSkip={() => {}}
      />
    );
    expect(hapticSpy).toHaveBeenCalledWith("heavy");
    rerender(
      <ScorePlayer
        steps={steps}
        shown={3}
        cards={[]}
        loudEffectsEnabled={false}
        onSkip={() => {}}
      />
    );
    expect(hapticSpy).toHaveBeenCalledWith("success");
    for (const call of hapticSpy.mock.calls) {
      expect(call[1]).toBeUndefined();
    }
  });
});
