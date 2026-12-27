import { describe, expect, it } from "vitest";
import {
  DEFAULT_SEED,
  DEMO_301_STUDY,
  buildAcceptedMappingTable,
  buildRecordedSuggestionKey,
  countSuggestionReviewStatuses,
  createSuggestionReviewState,
  deriveSdtmFromAcceptedMappings,
  loadRecordedSdtmSuggestions,
  runPipeline,
  suggestionReviewReducer,
} from "@/lib/study-data";

const DECISION = {
  decidedAt: "2026-12-01T09:00:00.000Z",
  reviewerRole: "Study data reviewer",
};

function requireDemo301Suggestions() {
  const loaded = loadRecordedSdtmSuggestions("DEMO-301");
  if (!loaded) {
    throw new Error("Expected DEMO-301 recorded suggestions fixture to load.");
  }
  return loaded;
}

describe("suggestion review reducer and standalone derive module (#3532)", () => {
  it("initializes every DEMO-301 suggestion as pending keyed by buildRecordedSuggestionKey", () => {
    const fixture = requireDemo301Suggestions();
    const state = createSuggestionReviewState(fixture);

    expect(state.studyId).toBe("DEMO-301");
    expect(state.lastError).toBeNull();
    expect(state.suggestions).toHaveLength(fixture.suggestions.length);

    const counts = countSuggestionReviewStatuses(state);
    expect(counts).toEqual({
      total: fixture.suggestions.length,
      pending: fixture.suggestions.length,
      accepted: 0,
      edited: 0,
      rejected: 0,
      approved: 0,
    });

    for (const suggestion of fixture.suggestions) {
      const key = buildRecordedSuggestionKey({
        studyId: suggestion.studyId,
        rawColumn: suggestion.rawColumn,
        suggestedVariable: suggestion.suggestedVariable,
        suggesterVersion: suggestion.suggesterVersion,
      });
      expect(state.entries[key]).toEqual({
        key,
        status: "pending",
        targetDomain: suggestion.domain,
        targetVariable: suggestion.suggestedVariable,
        reason: null,
      });
    }
  });

  it("allows accept transitions without a reason and rejects empty reasons on edit and reject", () => {
    const fixture = requireDemo301Suggestions();
    const consentSuggestion = fixture.suggestions.find(
      (item) => item.rawColumn === "DM.CONSENTDTC"
    );
    expect(consentSuggestion).toBeDefined();
    if (!consentSuggestion) return;

    const initial = createSuggestionReviewState(fixture);

    // Accept without a reason succeeds
    const accepted = suggestionReviewReducer(initial, {
      type: "accept",
      ...DECISION,
      key: consentSuggestion.key,
    });
    expect(accepted.lastError).toBeNull();
    expect(accepted.entries[consentSuggestion.key]).toEqual({
      key: consentSuggestion.key,
      status: "accepted",
      targetDomain: consentSuggestion.domain,
      targetVariable: consentSuggestion.suggestedVariable,
      reason: null,
    });

    // Edit with blank reason fails and leaves entries unchanged
    const failedEdit = suggestionReviewReducer(accepted, {
      type: "edit",
      ...DECISION,
      key: consentSuggestion.key,
      targetDomain: "DS",
      targetVariable: "DSSTDTC",
      reason: "   ",
    });
    expect(failedEdit.lastError).toEqual({
      code: "REASON_REQUIRED",
      key: consentSuggestion.key,
      message: expect.stringMatching(/reason/i),
    });
    expect(failedEdit.entries[consentSuggestion.key]).toEqual(
      accepted.entries[consentSuggestion.key]
    );

    // Edit with empty target domain or target variable also fails
    const failedDomainEdit = suggestionReviewReducer(accepted, {
      type: "edit",
      ...DECISION,
      key: consentSuggestion.key,
      targetDomain: "  ",
      targetVariable: "DSSTDTC",
      reason: "Domain check",
    });
    expect(failedDomainEdit.lastError?.code).toBe("TARGET_DOMAIN_REQUIRED");
    expect(failedDomainEdit.entries[consentSuggestion.key].status).toBe(
      "accepted"
    );

    const failedVariableEdit = suggestionReviewReducer(accepted, {
      type: "edit",
      ...DECISION,
      key: consentSuggestion.key,
      targetDomain: "DS",
      targetVariable: "",
      reason: "Variable check",
    });
    expect(failedVariableEdit.lastError?.code).toBe("TARGET_VARIABLE_REQUIRED");

    // Reject with blank reason fails and leaves entries unchanged
    const failedReject = suggestionReviewReducer(accepted, {
      type: "reject",
      ...DECISION,
      key: consentSuggestion.key,
      reason: "",
    });
    expect(failedReject.lastError).toEqual({
      code: "REASON_REQUIRED",
      key: consentSuggestion.key,
      message: expect.stringMatching(/reason/i),
    });
    expect(failedReject.entries[consentSuggestion.key].status).toBe("accepted");

    // Clear error resets lastError
    const cleared = suggestionReviewReducer(failedReject, {
      type: "clearError",
    });
    expect(cleared.lastError).toBeNull();

    // Unknown suggestion key returns UNKNOWN_SUGGESTION_KEY
    const unknownKey = suggestionReviewReducer(cleared, {
      type: "accept",
      ...DECISION,
      key: "DEMO-301:DOES.NOTEXIST:NONE:1.0.0",
    });
    expect(unknownKey.lastError?.code).toBe("UNKNOWN_SUGGESTION_KEY");
  });

  it("enforces edit scope to target domain and variable only without mutating original suggestions", () => {
    const fixture = requireDemo301Suggestions();
    const consentSuggestion = fixture.suggestions.find(
      (item) => item.rawColumn === "DM.CONSENTDTC"
    );
    expect(consentSuggestion).toBeDefined();
    if (!consentSuggestion) return;

    const initial = createSuggestionReviewState(fixture);
    const edited = suggestionReviewReducer(initial, {
      type: "edit",
      ...DECISION,
      key: consentSuggestion.key,
      targetDomain: "  DS ",
      targetVariable: " DSSTDTC ",
      reason: "  Align consent milestone with disposition start date  ",
    });

    expect(edited.lastError).toBeNull();
    expect(edited.entries[consentSuggestion.key]).toEqual({
      key: consentSuggestion.key,
      status: "edited",
      targetDomain: "DS",
      targetVariable: "DSSTDTC",
      reason: "Align consent milestone with disposition start date",
    });

    // Original suggestion record stays completely unchanged
    const originalRecord = edited.suggestions.find(
      (item) => item.key === consentSuggestion.key
    );
    expect(originalRecord?.domain).toBe("DM");
    expect(originalRecord?.suggestedVariable).toBe("RFICDTC");
    expect(originalRecord?.rawColumn).toBe("DM.CONSENTDTC");

    // Accepting an edited suggestion restores original suggested domain/variable
    const reAccepted = suggestionReviewReducer(edited, {
      type: "accept",
      ...DECISION,
      key: consentSuggestion.key,
    });
    expect(reAccepted.entries[consentSuggestion.key]).toEqual({
      key: consentSuggestion.key,
      status: "accepted",
      targetDomain: "DM",
      targetVariable: "RFICDTC",
      reason: null,
    });

    // Rejecting and then resetting to pending works cleanly
    const rejected = suggestionReviewReducer(reAccepted, {
      type: "reject",
      ...DECISION,
      key: consentSuggestion.key,
      reason: "Out of scope for this submission",
    });
    expect(rejected.entries[consentSuggestion.key].status).toBe("rejected");
    expect(rejected.entries[consentSuggestion.key].reason).toBe(
      "Out of scope for this submission"
    );

    const reset = suggestionReviewReducer(rejected, {
      type: "reset",
      ...DECISION,
      key: consentSuggestion.key,
    });
    expect(reset.entries[consentSuggestion.key]).toEqual({
      key: consentSuggestion.key,
      status: "pending",
      targetDomain: "DM",
      targetVariable: "RFICDTC",
      reason: null,
    });
  });

  it("excludes pending and rejected suggestions from both the accepted mapping table and derived SDTM datasets", () => {
    const fixture = requireDemo301Suggestions();
    const run = runPipeline(DEMO_301_STUDY, {
      seed: DEFAULT_SEED,
      nSubjects: 8,
    });
    const collected = run.datasets.filter(
      (dataset) => dataset.layer === "collected"
    );
    const collectedDm = collected.find((dataset) => dataset.name === "DM");
    expect(collectedDm).toBeDefined();
    if (!collectedDm) return;

    const originalConsentSnapshot = [...collectedDm.columns.CONSENTDTC];
    const originalAgeSnapshot = [...collectedDm.columns.AGE];

    const siteSuggestion = fixture.suggestions.find(
      (item) => item.rawColumn === "DM.SITEID"
    );
    const consentSuggestion = fixture.suggestions.find(
      (item) => item.rawColumn === "DM.CONSENTDTC"
    );
    const ageSuggestion = fixture.suggestions.find(
      (item) => item.rawColumn === "DM.AGE"
    );
    const sexSuggestion = fixture.suggestions.find(
      (item) => item.rawColumn === "DM.SEX"
    );
    expect(siteSuggestion).toBeDefined();
    expect(consentSuggestion).toBeDefined();
    expect(ageSuggestion).toBeDefined();
    expect(sexSuggestion).toBeDefined();
    if (
      !siteSuggestion ||
      !consentSuggestion ||
      !ageSuggestion ||
      !sexSuggestion
    ) {
      return;
    }

    // Initially all pending -> accepted mapping table and derived SDTM datasets are empty
    const initial = createSuggestionReviewState(fixture);
    expect(buildAcceptedMappingTable(initial)).toEqual([]);
    expect(
      deriveSdtmFromAcceptedMappings(
        collected,
        buildAcceptedMappingTable(initial)
      )
    ).toEqual([]);

    // Accept DM.SITEID (DM.SITEID), edit DM.CONSENTDTC -> DS.DSSTDTC, reject DM.AGE, leave DM.SEX pending
    let state = suggestionReviewReducer(initial, {
      type: "accept",
      ...DECISION,
      key: siteSuggestion.key,
    });
    state = suggestionReviewReducer(state, {
      type: "edit",
      ...DECISION,
      key: consentSuggestion.key,
      targetDomain: "DS",
      targetVariable: "DSSTDTC",
      reason: "Map consent date to disposition start date",
    });
    state = suggestionReviewReducer(state, {
      type: "reject",
      ...DECISION,
      key: ageSuggestion.key,
      reason: "Excluded from this review slice",
    });

    const counts = countSuggestionReviewStatuses(state);
    expect(counts.accepted).toBe(1);
    expect(counts.edited).toBe(1);
    expect(counts.rejected).toBe(1);
    expect(counts.approved).toBe(2);
    expect(counts.pending).toBe(fixture.suggestions.length - 3);

    const acceptedTable = buildAcceptedMappingTable(state);
    expect(acceptedTable).toHaveLength(2);
    expect(acceptedTable.map((row) => row.key)).toEqual([
      siteSuggestion.key,
      consentSuggestion.key,
    ]);
    expect(acceptedTable.some((row) => row.key === ageSuggestion.key)).toBe(
      false
    );
    expect(acceptedTable.some((row) => row.key === sexSuggestion.key)).toBe(
      false
    );
    expect(acceptedTable[1]).toMatchObject({
      rawColumn: "DM.CONSENTDTC",
      targetDomain: "DS",
      targetVariable: "DSSTDTC",
      reviewStatus: "edited",
      reason: "Map consent date to disposition start date",
    });

    const derived = deriveSdtmFromAcceptedMappings(collected, acceptedTable);
    expect(derived.map((dataset) => dataset.name)).toEqual(["DM", "DS"]);

    const derivedDm = derived.find((dataset) => dataset.name === "DM");
    const derivedDs = derived.find((dataset) => dataset.name === "DS");
    expect(derivedDm).toBeDefined();
    expect(derivedDs).toBeDefined();
    if (!derivedDm || !derivedDs) return;

    // Only accepted DM.SITEID is in derived DM; rejected AGE and pending SEX are absent
    expect(derivedDm.layer).toBe("sdtm");
    expect(derivedDm.variables.map((v) => v.name)).toEqual(["SITEID"]);
    expect(derivedDm.columns.SITEID).toEqual(collectedDm.columns.SITEID);
    expect(derivedDm.columns.AGE).toBeUndefined();
    expect(derivedDm.columns.SEX).toBeUndefined();
    expect(derivedDm.columns.RFICDTC).toBeUndefined();

    // Edited DM.CONSENTDTC appears in derived DS.DSSTDTC with unmodified raw collected values
    expect(derivedDs.layer).toBe("sdtm");
    expect(derivedDs.variables.map((v) => v.name)).toEqual(["DSSTDTC"]);
    expect(derivedDs.columns.DSSTDTC).toEqual(originalConsentSnapshot);
    expect(derivedDs.columns.DSSTDTC).not.toBe(collectedDm.columns.CONSENTDTC);

    // Collected raw values were never mutated
    expect(collectedDm.columns.CONSENTDTC).toEqual(originalConsentSnapshot);
    expect(collectedDm.columns.AGE).toEqual(originalAgeSnapshot);
  });
});
