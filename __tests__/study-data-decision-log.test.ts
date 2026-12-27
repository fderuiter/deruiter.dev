import { describe, expect, it } from "vitest";
import {
  buildDecisionLogExport,
  createSuggestionReviewState,
  loadRecordedSdtmSuggestions,
  serializeDecisionLog,
  suggestionReviewReducer,
} from "@/lib/study-data";
import type {
  SuggestionReviewAction,
  SuggestionReviewState,
} from "@/lib/study-data/types";

const set = loadRecordedSdtmSuggestions("DEMO-301")!;
const keyOf = (rawColumn: string) =>
  set.suggestions.find((item) => item.rawColumn === rawColumn)!.key;
const CONSENT = keyOf("DM.CONSENTDTC");
const at = (minute: number) => ({
  decidedAt: `2026-12-01T09:0${minute}:00.000Z`,
  reviewerRole: "Study data reviewer",
});
const review = (
  actions: readonly SuggestionReviewAction[],
  from: SuggestionReviewState = createSuggestionReviewState(set)
) => actions.reduce(suggestionReviewReducer, from);

const SUGGESTED = { targetDomain: "DM", targetVariable: "RFICDTC" };
const EDITED = { targetDomain: "DS", targetVariable: "DSSTDTC" };

describe("suggestion decision log (#3533)", () => {
  it("appends one complete entry per decision, in order", () => {
    const state = review([
      { type: "accept", key: CONSENT, ...at(1) },
      {
        type: "edit",
        key: CONSENT,
        ...EDITED,
        reason: " Disposition start ",
        ...at(2),
      },
      { type: "reject", key: CONSENT, reason: "Not collected", ...at(3) },
      { type: "reset", key: CONSENT, ...at(4) },
    ]);
    const entry = (
      action: string,
      minute: number,
      reason: string | null,
      priorValue: object,
      newValue: object
    ) => ({
      suggestionId: CONSENT,
      action,
      reviewerRole: "Study data reviewer",
      reason,
      timestamp: at(minute).decidedAt,
      priorValue,
      newValue,
    });
    const pending = { status: "pending", ...SUGGESTED };
    const accepted = { status: "accepted", ...SUGGESTED };
    const edited = { status: "edited", ...EDITED };
    const rejected = { status: "rejected", ...SUGGESTED };
    expect(state.log).toEqual([
      entry("accepted", 1, null, pending, accepted),
      entry("edited", 2, "Disposition start", accepted, edited),
      entry("rejected", 3, "Not collected", edited, rejected),
      entry("reset", 4, null, rejected, pending),
    ]);
  });

  it("logs nothing when a decision is refused for a missing reason", () => {
    for (const action of [
      { type: "edit", key: CONSENT, ...EDITED, reason: " ", ...at(1) },
      { type: "reject", key: CONSENT, reason: "", ...at(1) },
    ] as const) {
      const state = review([action]);
      expect(state.lastError?.code).toBe("REASON_REQUIRED");
      expect(state.log).toEqual([]);
    }
  });

  it("exports the same bytes every time, with its synthetic header", () => {
    const state = review([
      { type: "accept", key: CONSENT, ...at(1) },
      { type: "reject", key: keyOf("DM.AGE"), reason: "Derived", ...at(2) },
    ]);
    const text = serializeDecisionLog(set, state);
    expect(serializeDecisionLog(set, state)).toBe(text);
    expect(JSON.parse(text)).toEqual(buildDecisionLogExport(set, state));
    expect(Object.keys(JSON.parse(text))).toEqual([
      "synthetic",
      "studyId",
      "suggesterVersion",
      "entries",
    ]);
    expect(JSON.parse(text)).toMatchObject({
      synthetic: true,
      studyId: "DEMO-301",
      suggesterVersion: set.suggesterVersion,
    });
  });

  it("does not depend on the key order the entries were built with", () => {
    const state = review([{ type: "accept", key: CONSENT, ...at(1) }]);
    const reversed = Object.fromEntries(
      Object.entries(state.log[0]).reverse()
    ) as unknown as (typeof state.log)[number];
    expect(serializeDecisionLog(set, { ...state, log: [reversed] })).toBe(
      serializeDecisionLog(set, state)
    );
  });
});
