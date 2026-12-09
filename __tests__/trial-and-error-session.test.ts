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
  BIOSTAT_OPS_CAMPAIGN,
  DEFAULT_RUN_CHOICE,
  type CustomScenarioSpec,
  type LevelUp,
} from "@/lib/trial-and-error";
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

describe("useTrialAndErrorSession custom scenarios", () => {
  const customSpec: CustomScenarioSpec = {
    title: "Act II Custom Deck",
    summary: "Custom scenario with non-Act-I cards.",
    quota: 800,
    startingCpu: 16,
    rulebook: {
      percentPrecision: 2,
      meanPrecision: 3,
      roundingMode: "HALF_EVEN",
      populationSuit: "ITT",
    },
    cardIds: ACT_II.blinds[0].deck.slice(0, 8).map((c) => c.id),
  };

  it("retains the custom RunPlan across gameplay and restart, and resets on non-custom NEW_RUN", () => {
    const { result } = renderHook(() =>
      useTrialAndErrorSession({
        act: BIOSTAT_OPS_CAMPAIGN,
        seed: "base-seed",
        persist: false,
      })
    );

    act(() => {
      result.current.dispatch({
        type: "NEW_RUN",
        seed: "custom-seed-1",
        origin: { kind: "SEEDED" },
        choice: DEFAULT_RUN_CHOICE,
        customScenario: customSpec,
      });
    });

    expect(result.current.runView.act.title).toBe(customSpec.title);
    expect(result.current.runView.act.count).toBe(1);
    expect(result.current.scenario.blind.quota).toBe(800);
    expect(result.current.scenario.startingCpu).toBe(16);
    expect(result.current.view.rulebook.percentPrecision).toBe(2);
    expect(result.current.view.hand.length).toBeGreaterThan(0);
    expect(
      result.current.view.hand.every((c) =>
        customSpec.cardIds.includes(c.card.id)
      )
    ).toBe(true);
    // Base act remains BIOSTAT_OPS_CAMPAIGN for Codex and save key.
    expect(result.current.act).toBe(BIOSTAT_OPS_CAMPAIGN);

    // Playing a hand evaluates against the custom RunPlan without crashing.
    const firstCardId = result.current.view.hand[0].card.id;
    act(() => {
      result.current.dispatch({ type: "TOGGLE_SELECT", cardId: firstCardId });
      result.current.dispatch({ type: "PLAY_HAND" });
    });
    expect(result.current.view.handsPlayed).toBe(1);
    expect(result.current.runView.act.title).toBe(customSpec.title);

    // Restarting preserves the custom RunPlan and customScenario in the log.
    act(() => {
      result.current.dispatch({ type: "RESTART_RUN", seed: "custom-seed-2" });
    });
    expect(result.current.runView.act.title).toBe(customSpec.title);
    expect(result.current.log.customScenario).toEqual(customSpec);
    expect(result.current.log.actions).toEqual([]);
    expect(result.current.view.handsPlayed).toBe(0);

    // Starting a standard non-custom run restores BIOSTAT_OPS_CAMPAIGN.
    act(() => {
      result.current.dispatch({
        type: "NEW_RUN",
        seed: "campaign-seed",
        origin: { kind: "RANDOM" },
        choice: DEFAULT_RUN_CHOICE,
      });
    });
    expect(result.current.runView.act.count).toBeGreaterThan(1);
    expect(result.current.log.actId).toBe(BIOSTAT_OPS_CAMPAIGN.id);
    expect(result.current.log.customScenario).toBeUndefined();
  });

  it("persists a custom scenario under the base act.id key and resumes it after reload", () => {
    const first = renderHook(() =>
      useTrialAndErrorSession({
        act: BIOSTAT_OPS_CAMPAIGN,
        seed: "initial-seed",
        persist: true,
      })
    );

    act(() => {
      first.result.current.dispatch({
        type: "NEW_RUN",
        seed: "custom-persist-1",
        origin: { kind: "SEEDED" },
        choice: DEFAULT_RUN_CHOICE,
        customScenario: customSpec,
      });
    });

    const cardId = first.result.current.view.hand[0].card.id;
    act(() => {
      first.result.current.dispatch({ type: "TOGGLE_SELECT", cardId });
      first.result.current.dispatch({ type: "PLAY_HAND" });
    });

    const expectedHand = first.result.current.view.hand.map((c) => c.card.id);
    const expectedScore = first.result.current.view.roundScore;
    const expectedCpu = first.result.current.view.cpu;

    const rawSave = safeGetRawItem(`te:run-save:${BIOSTAT_OPS_CAMPAIGN.id}`);
    expect(rawSave).not.toBeNull();
    expect(JSON.parse(rawSave!).version).toBe(6);
    expect(JSON.parse(rawSave!).customScenario).toEqual(customSpec);
    first.unmount();

    // Simulate reload: a fresh session discovers the saved custom run and resumes it.
    const reloaded = renderHook(() =>
      useTrialAndErrorSession({
        act: BIOSTAT_OPS_CAMPAIGN,
        seed: "fresh-seed",
        persist: true,
      })
    );

    expect(reloaded.result.current.offerResume).toBe(true);
    expect(reloaded.result.current.saved).not.toBeNull();
    expect(reloaded.result.current.saved?.act.title).toBe(customSpec.title);

    act(() => {
      reloaded.result.current.setResumeChoice("DONE");
      reloaded.result.current.dispatch({
        type: "LOAD_SAVED",
        saved: reloaded.result.current.saved!,
      });
    });

    expect(reloaded.result.current.runView.act.title).toBe(customSpec.title);
    expect(reloaded.result.current.view.hand.map((c) => c.card.id)).toEqual(
      expectedHand
    );
    expect(reloaded.result.current.view.roundScore).toBe(expectedScore);
    expect(reloaded.result.current.view.cpu).toEqual(expectedCpu);
  });
});
