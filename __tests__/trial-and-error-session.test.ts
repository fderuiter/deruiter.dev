import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import {
  sessionEvents,
  useTrialAndErrorSession,
  type SessionMoment,
  type TrialAndErrorEvent,
} from "@/components/trial-and-error/useTrialAndErrorSession";
import { fromPartial } from "@total-typescript/shoehorn";
import {
  ACT_II,
  ACT_III,
  BIOSTAT_OPS_CAMPAIGN,
  DEMOGRAPHICS_SCENARIO,
  RUN_SAVE_VERSION,
  createRunState,
  dailySeed,
  defaultUnlocks,
  getAllCodexCards,
  replayRun,
  type CustomScenarioSpec,
  type LevelUp,
  type RunPlan,
} from "@/lib/trial-and-error";
import * as dailyStore from "@/lib/arcade/daily-store";
import { safeClear, safeGetRawItem } from "@/lib/safe-storage";
import { playBlind } from "./utils/trial-and-error-bot";

/**
 * The Trial & Error session hook on its own (#3434): its named events for a
 * scored hand and a cleared Blind, played through the session's dispatch by
 * the balance bot, and the rules that derive every event from a move.
 */

beforeEach(() => safeClear());
afterEach(() => cleanup());

/** A session on the campaign at a seed the balance bot wins (as in the release replay). */
function renderCampaign(onEvent: (event: TrialAndErrorEvent) => void) {
  return renderHook(() =>
    useTrialAndErrorSession({
      act: BIOSTAT_OPS_CAMPAIGN,
      seed: "bravo",
      persist: false,
      onEvent,
    })
  );
}

describe("useTrialAndErrorSession events", () => {
  it("emits handScored for a played hand, with the hand's score", () => {
    const events: TrialAndErrorEvent[] = [];
    const { result } = renderCampaign((e) => events.push(e));
    const plan = playBlind(
      result.current.scenario,
      result.current.tableState,
      "PERFECT"
    ).actions;
    const firstPlay = plan.findIndex((a) => a.type === "PLAY_HAND");
    expect(firstPlay).toBeGreaterThanOrEqual(0);
    for (const action of plan.slice(0, firstPlay + 1)) {
      if (action.type === "RESET") continue;
      act(() => result.current.dispatch(action));
    }

    const scored = events.filter((e) => e.type === "handScored");
    expect(scored).toHaveLength(1);
    expect(scored[0]).toEqual({
      type: "handScored",
      score: result.current.view.roundScore,
    });
  });

  it("emits blindCleared once when the bot clears the first Blind", () => {
    const events: TrialAndErrorEvent[] = [];
    const { result } = renderCampaign((e) => events.push(e));
    const plan = playBlind(
      result.current.scenario,
      result.current.tableState,
      "PERFECT"
    ).actions;
    for (const action of plan) {
      if (result.current.view.status !== "REVIEWING") break;
      if (action.type === "RESET") continue;
      act(() => result.current.dispatch(action));
    }

    expect(result.current.runView.phase).toBe("BLIND_CLEARED");
    const cleared = events.filter((e) => e.type === "blindCleared");
    expect(cleared).toEqual([
      {
        type: "blindCleared",
        roundScore: result.current.view.roundScore,
        quota: result.current.view.quota,
      },
    ]);
    expect(events.some((e) => e.type === "blindFailed")).toBe(false);
    expect(events.filter((e) => e.type === "handScored").length).toBe(
      result.current.view.handsPlayed
    );
  });

  it("emits nothing when the table only re-renders", () => {
    const onEvent = vi.fn();
    const { rerender } = renderCampaign(onEvent);
    rerender();
    rerender();
    expect(onEvent).not.toHaveBeenCalled();
  });
});

/** A moment at event `sequence` of `kind`, with everything else quiet. */
function moment(
  sequence: number,
  kind: NonNullable<SessionMoment["event"]>["kind"],
  patch: Partial<SessionMoment> = {}
): SessionMoment {
  return {
    event: { kind, message: kind, sequence },
    outcome: null,
    timeline: null,
    roundScore: 0,
    quota: 300,
    blindKey: "bravo:0:0:small",
    bossIntro: false,
    actions: [],
    ...patch,
  };
}

describe("sessionEvents", () => {
  it("emits nothing before a previous moment or for the same event", () => {
    expect(sessionEvents(null, moment(1, "PLAYED"))).toEqual([]);
    expect(sessionEvents(moment(1, "PLAYED"), moment(1, "PLAYED"))).toEqual([]);
  });

  it("emits nothing for a refused move", () => {
    expect(sessionEvents(moment(1, "SELECTED"), moment(2, "REFUSED"))).toEqual(
      []
    );
  });

  it("adds fatalError when a zero rule slams the hand", () => {
    const events = sessionEvents(
      moment(1, "SELECTED"),
      moment(2, "PLAYED", {
        timeline: [
          { kind: "ZERO_RULE", ruleId: "r", evidence: "e", label: "FAS N" },
          { kind: "TOTAL", chips: 40, mult: 0, score: 0 },
        ] as SessionMoment["timeline"],
      })
    );
    expect(events).toEqual([
      { type: "handScored", score: 0 },
      { type: "fatalError", label: "FAS N" },
    ]);
  });

  it("emits blindFailed, and csrLocked after blindCleared on a lock", () => {
    expect(
      sessionEvents(
        moment(1, "SELECTED"),
        moment(2, "DISCARDED", { outcome: "FAILED", roundScore: 120 })
      )
    ).toEqual([{ type: "blindFailed", roundScore: 120, quota: 300 }]);
    expect(
      sessionEvents(
        moment(1, "SELECTED"),
        moment(2, "PLAYED", { outcome: "LOCKED", roundScore: 400 })
      ).map((e) => e.type)
    ).toEqual(["handScored", "blindCleared", "csrLocked"]);
  });

  it("emits levelUp, sealApplied, purchase and bossIntro from their moves", () => {
    const levelUp = fromPartial<LevelUp>({
      guidanceName: "ICH E9",
      from: { level: 1, chips: 10, mult: 2 },
      to: { level: 2, chips: 25, mult: 3 },
    });
    expect(
      sessionEvents(moment(1, "SHOP"), {
        ...moment(2, "LEVELED_UP"),
        event: { kind: "LEVELED_UP", message: "", sequence: 2, levelUp },
      })
    ).toEqual([{ type: "levelUp", levelUp }]);
    expect(sessionEvents(moment(1, "SHOP"), moment(2, "SEALED"))).toEqual([
      { type: "sealApplied" },
    ]);
    expect(
      sessionEvents(
        moment(1, "SHOP"),
        moment(2, "SHOP", { actions: [{ type: "BUY_PACK", slot: 1 }] })
      )
    ).toEqual([{ type: "purchase", slot: 1, pack: true }]);
    expect(
      sessionEvents(
        moment(1, "SHOP"),
        moment(2, "BLIND_STARTED", {
          blindKey: "bravo:0:2:boss",
          bossIntro: true,
        })
      )
    ).toEqual([{ type: "bossIntro", blindKey: "bravo:0:2:boss" }]);
  });
});

function nonActOneCustomSpec(
  overrides: Partial<CustomScenarioSpec> = {}
): CustomScenarioSpec {
  const act1Ids = new Set(DEMOGRAPHICS_SCENARIO.deck.map((c) => c.id));
  const lateActCards = getAllCodexCards().filter((c) => !act1Ids.has(c.id));
  return {
    id: "custom-session-test",
    title: "Act II/III Custom Protocol",
    quota: 777,
    startingCpu: 16,
    rulebook: {
      percentPrecision: 2,
      meanPrecision: 3,
      roundingMode: "HALF_EVEN",
      populationSuit: "ITT",
    },
    cardIds: lateActCards.slice(0, 8).map((c) => c.id),
    ...overrides,
  };
}

describe("useTrialAndErrorSession custom scenarios", () => {
  it("retains the active custom RunPlan across moves, restart, and resets on non-custom NEW_RUN", () => {
    const spec = nonActOneCustomSpec();
    const { result } = renderHook(() =>
      useTrialAndErrorSession({
        act: BIOSTAT_OPS_CAMPAIGN,
        seed: "bravo",
        persist: false,
      })
    );

    act(() =>
      result.current.dispatch({
        type: "NEW_RUN",
        seed: "custom-1",
        origin: { kind: "SEEDED" },
        choice: result.current.runView.choice,
        customScenario: spec,
      })
    );

    expect(result.current.act).toBe(BIOSTAT_OPS_CAMPAIGN);
    expect(result.current.runView.act.title).toBe("Act II/III Custom Protocol");
    expect(result.current.runView.act.count).toBe(1);
    expect(result.current.view.quota).toBe(777);
    expect(result.current.view.cpu.available).toBe(16);
    expect(result.current.view.hand.length).toBeGreaterThan(0);
    expect(
      result.current.view.hand.every((h) => spec.cardIds.includes(h.card.id))
    ).toBe(true);

    // Playing a hand evaluates against the custom RunPlan without crashing.
    const firstCardId = result.current.view.hand[0].card.id;
    act(() =>
      result.current.dispatch({ type: "TOGGLE_SELECT", cardId: firstCardId })
    );
    act(() => result.current.dispatch({ type: "PLAY_HAND" }));
    expect(result.current.view.handsPlayed).toBe(1);
    expect(result.current.runView.act.title).toBe("Act II/III Custom Protocol");
    expect(result.current.log.customScenario).toEqual(spec);

    // RESTART_RUN preserves the active custom RunPlan and its customScenario spec.
    act(() =>
      result.current.dispatch({ type: "RESTART_RUN", seed: "custom-2" })
    );
    expect(result.current.runView.act.title).toBe("Act II/III Custom Protocol");
    expect(result.current.view.quota).toBe(777);
    expect(result.current.view.handsPlayed).toBe(0);
    expect(result.current.log.customScenario).toEqual(spec);

    // A non-custom NEW_RUN resets back to the base BIOSTAT_OPS_CAMPAIGN.
    act(() =>
      result.current.dispatch({
        type: "NEW_RUN",
        seed: "campaign-1",
        origin: { kind: "RANDOM" },
        choice: result.current.runView.choice,
      })
    );
    expect(result.current.runView.act.count).toBe(
      BIOSTAT_OPS_CAMPAIGN.acts.length
    );
    expect(result.current.log.actId).toBe(BIOSTAT_OPS_CAMPAIGN.id);
    expect(result.current.log.customScenario).toBeUndefined();
  });

  it("saves custom scenarios under the base table key and resumes cleanly after reload", () => {
    const spec = nonActOneCustomSpec({ id: "custom-resume-test" });
    const firstMount = renderHook(() =>
      useTrialAndErrorSession({
        act: BIOSTAT_OPS_CAMPAIGN,
        seed: "bravo",
        persist: true,
      })
    );

    act(() =>
      firstMount.result.current.dispatch({
        type: "NEW_RUN",
        seed: "resume-seed",
        origin: { kind: "SEEDED" },
        choice: firstMount.result.current.runView.choice,
        customScenario: spec,
      })
    );

    const playedCardId = firstMount.result.current.view.hand[0].card.id;
    act(() =>
      firstMount.result.current.dispatch({
        type: "TOGGLE_SELECT",
        cardId: playedCardId,
      })
    );
    act(() => firstMount.result.current.dispatch({ type: "PLAY_HAND" }));

    const expectedScore = firstMount.result.current.view.roundScore;
    const expectedCpu = firstMount.result.current.view.cpu.available;
    const expectedHand = firstMount.result.current.view.handIds;

    // Written under the base campaign table's storage key as a v6 save.
    const rawSave = safeGetRawItem(`te:run-save:${BIOSTAT_OPS_CAMPAIGN.id}`);
    expect(rawSave).not.toBeNull();
    const parsedRaw = JSON.parse(rawSave!);
    expect(parsedRaw.version).toBe(RUN_SAVE_VERSION);
    expect(parsedRaw.customScenario).toEqual(spec);

    firstMount.unmount();

    // Simulate a page reload on the same table.
    const reloaded = renderHook(() =>
      useTrialAndErrorSession({
        act: BIOSTAT_OPS_CAMPAIGN,
        seed: "fresh-seed",
        persist: true,
      })
    );

    expect(reloaded.result.current.offerResume).toBe(true);
    expect(reloaded.result.current.saved).not.toBeNull();
    expect(reloaded.result.current.saved?.act.title).toBe(spec.title);

    act(() => {
      reloaded.result.current.setResumeChoice("DONE");
      reloaded.result.current.dispatch({
        type: "LOAD_SAVED",
        saved: reloaded.result.current.saved!,
      });
    });

    expect(reloaded.result.current.offerResume).toBe(false);
    expect(reloaded.result.current.runView.act.title).toBe(spec.title);
    expect(reloaded.result.current.view.quota).toBe(777);
    expect(reloaded.result.current.view.roundScore).toBe(expectedScore);
    expect(reloaded.result.current.view.cpu.available).toBe(expectedCpu);
    expect(reloaded.result.current.view.handIds).toEqual(expectedHand);
  });

  it("skips campaign unlocks and Arcade Daily recording when winning a custom deck", () => {
    const dailySpy = vi.spyOn(dailyStore, "recordArcadeDailyResult");
    const today = "2026-09-30";
    const spec = nonActOneCustomSpec({
      id: "custom-daily-guard",
      quota: 50,
      startingCpu: 100,
    });
    const { result } = renderHook(() =>
      useTrialAndErrorSession({
        act: BIOSTAT_OPS_CAMPAIGN,
        seed: "bravo",
        persist: true,
      })
    );

    act(() =>
      result.current.dispatch({
        type: "NEW_RUN",
        seed: dailySeed(today),
        origin: { kind: "DAILY", date: today },
        choice: result.current.runView.choice,
        customScenario: spec,
      })
    );

    const plan = playBlind(
      result.current.scenario,
      result.current.tableState,
      "PERFECT"
    ).actions;
    for (const action of plan) {
      if (result.current.view.status !== "REVIEWING") break;
      if (action.type === "RESET") continue;
      act(() => result.current.dispatch(action));
    }

    expect(result.current.runView.phase).toBe("RUN_WON");
    expect(result.current.runOver).toBe(true);
    expect(result.current.codex.history).toHaveLength(1);
    expect(result.current.codex.history[0].campaignWon).toBe(false);
    expect(result.current.codex.unlocks).toEqual(defaultUnlocks());
    expect(dailySpy).not.toHaveBeenCalled();

    dailySpy.mockRestore();
  });
});

/** Discards cards until Blind 1 exhausts CPU/deck and the run finishes (RUN_FAILED). */
function finishFirstBlindByExhaustion(
  getSession: () => ReturnType<typeof useTrialAndErrorSession>
) {
  for (let i = 0; i < 40; i++) {
    const current = getSession();
    if (current.runOver) break;
    const card = current.view.hand[0]?.card;
    if (!card) break;
    act(() => current.dispatch({ type: "TOGGLE_SELECT", cardId: card.id }));
    act(() => current.dispatch({ type: "DISCARD" }));
  }
}

/** Finds a deterministic seed that draws a Blind 1 deviation for the given act. */
function seedWithBlind1Deviation(actPlan: RunPlan): string {
  const seed = Array.from({ length: 50 }, (_, i) => `session-dev-${i}`).find(
    (candidate) =>
      createRunState(actPlan, candidate).table.opening.deviation != null
  );
  if (!seed) {
    throw new Error(`No Blind 1 deviation seed found for ${actPlan.id}`);
  }
  return seed;
}

describe("useTrialAndErrorSession restart regressions", () => {
  it("preserves SEEDED and DAILY origins on same-seed RESTART_RUN and records Daily results", () => {
    const dailySpy = vi.spyOn(dailyStore, "recordArcadeDailyResult");
    const today = "2026-10-01";
    const { result } = renderHook(() =>
      useTrialAndErrorSession({
        act: BIOSTAT_OPS_CAMPAIGN,
        seed: "bravo",
        persist: true,
      })
    );

    // Seeded run keeps SEEDED origin on RESTART_RUN without a new seed.
    act(() =>
      result.current.dispatch({
        type: "NEW_RUN",
        seed: "seeded-restart",
        origin: { kind: "SEEDED" },
        choice: result.current.runView.choice,
      })
    );
    expect(result.current.log.origin).toEqual({ kind: "SEEDED" });

    act(() => result.current.dispatch({ type: "RESTART_RUN" }));
    expect(result.current.log.seed).toBe("seeded-restart");
    expect(result.current.log.origin).toEqual({ kind: "SEEDED" });

    // Daily Protocol run keeps DAILY origin on RESTART_RUN without a new seed
    // and records its Arcade Daily result upon completion.
    const todaySeed = dailySeed(today);
    act(() =>
      result.current.dispatch({
        type: "NEW_RUN",
        seed: todaySeed,
        origin: { kind: "DAILY", date: today },
        choice: result.current.runView.choice,
      })
    );
    expect(result.current.log.origin).toEqual({ kind: "DAILY", date: today });

    act(() => result.current.dispatch({ type: "RESTART_RUN" }));
    expect(result.current.log.seed).toBe(todaySeed);
    expect(result.current.log.origin).toEqual({ kind: "DAILY", date: today });

    finishFirstBlindByExhaustion(() => result.current);

    expect(result.current.runOver).toBe(true);
    expect(result.current.codex.history).toHaveLength(1);
    expect(result.current.codex.history[0].origin).toEqual({
      kind: "DAILY",
      date: today,
    });
    expect(dailySpy).toHaveBeenCalledTimes(1);
    expect(dailySpy).toHaveBeenCalledWith(
      "trial-and-error",
      today,
      expect.objectContaining({ score: expect.any(Number) })
    );

    dailySpy.mockRestore();
  });

  it("drops a prior DAILY origin when RESTART_RUN supplies a different seed", () => {
    const dailySpy = vi.spyOn(dailyStore, "recordArcadeDailyResult");
    const today = "2026-10-02";
    const { result } = renderHook(() =>
      useTrialAndErrorSession({
        act: BIOSTAT_OPS_CAMPAIGN,
        seed: "bravo",
        persist: true,
      })
    );

    act(() =>
      result.current.dispatch({
        type: "NEW_RUN",
        seed: dailySeed(today),
        origin: { kind: "DAILY", date: today },
        choice: result.current.runView.choice,
      })
    );
    expect(result.current.log.origin).toEqual({ kind: "DAILY", date: today });

    act(() =>
      result.current.dispatch({ type: "RESTART_RUN", seed: "custom-new-seed" })
    );
    expect(result.current.log.seed).toBe("custom-new-seed");
    expect(result.current.log.origin).toBeUndefined();

    finishFirstBlindByExhaustion(() => result.current);

    expect(result.current.runOver).toBe(true);
    expect(result.current.codex.history).toHaveLength(1);
    expect(result.current.codex.history[0].origin).toBeUndefined();
    expect(dailySpy).not.toHaveBeenCalled();

    dailySpy.mockRestore();
  });

  it("preserves Blind 1 opening deviation on NEW_RUN and RESTART_RUN for Act II and Act III and matches replayRun after reload", () => {
    for (const actPlan of [ACT_II, ACT_III]) {
      safeClear();
      const seed = seedWithBlind1Deviation(actPlan);
      const expectedDeviation = createRunState(actPlan, seed).table.opening
        .deviation!;

      const firstMount = renderHook(() =>
        useTrialAndErrorSession({
          act: actPlan,
          seed: "initial-seed",
          persist: true,
        })
      );

      // NEW_RUN preserves opening deviation.
      act(() =>
        firstMount.result.current.dispatch({
          type: "NEW_RUN",
          seed,
          origin: { kind: "SEEDED" },
          choice: firstMount.result.current.runView.choice,
        })
      );
      expect(firstMount.result.current.tableState.opening.deviation).toEqual(
        expectedDeviation
      );
      expect(firstMount.result.current.tableState.deviation).toEqual(
        expectedDeviation
      );

      // RESTART_RUN preserves opening deviation.
      act(() => firstMount.result.current.dispatch({ type: "RESTART_RUN" }));
      expect(firstMount.result.current.tableState.opening.deviation).toEqual(
        expectedDeviation
      );
      expect(firstMount.result.current.tableState.deviation).toEqual(
        expectedDeviation
      );

      // Play a hand, persist, and verify live state matches replayRun and reloaded save.
      const card = firstMount.result.current.view.hand[0].card;
      act(() =>
        firstMount.result.current.dispatch({
          type: "TOGGLE_SELECT",
          cardId: card.id,
        })
      );
      act(() => firstMount.result.current.dispatch({ type: "PLAY_HAND" }));

      const liveLog = firstMount.result.current.log;
      const liveTable = firstMount.result.current.tableState;
      const replayed = replayRun(actPlan, liveLog);
      expect(liveTable.opening.deviation).toEqual(
        replayed.table.opening.deviation
      );
      expect(liveTable.deviation).toEqual(replayed.table.deviation);
      expect(liveTable.snapshots).toEqual(replayed.table.snapshots);
      expect(liveTable.invalidations).toEqual(replayed.table.invalidations);

      firstMount.unmount();

      const reloaded = renderHook(() =>
        useTrialAndErrorSession({
          act: actPlan,
          seed: "other-seed",
          persist: true,
        })
      );
      expect(reloaded.result.current.saved).not.toBeNull();
      act(() => {
        reloaded.result.current.setResumeChoice("DONE");
        reloaded.result.current.dispatch({
          type: "LOAD_SAVED",
          saved: reloaded.result.current.saved!,
        });
      });

      expect(reloaded.result.current.tableState.opening.deviation).toEqual(
        liveTable.opening.deviation
      );
      expect(reloaded.result.current.tableState.deviation).toEqual(
        liveTable.deviation
      );
      expect(reloaded.result.current.tableState.snapshots).toEqual(
        liveTable.snapshots
      );
      expect(reloaded.result.current.tableState.invalidations).toEqual(
        liveTable.invalidations
      );
      reloaded.unmount();
    }
  });
});
