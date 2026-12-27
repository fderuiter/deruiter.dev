import type {
  Dataset,
  RecordedSdtmSuggestionSet,
  SuggestionDecisionLogEntry,
  SuggestionDecisionLogExport,
  SuggestionDecisionValue,
  SuggestionReviewAction,
  SuggestionReviewState,
} from "../types";
import {
  buildAcceptedMappingTable,
  createSuggestionReviewState,
  deriveSdtmFromAcceptedMappings,
  suggestionReviewReducer,
} from "./suggestion-review";

const exportedValue = (
  value: SuggestionDecisionValue
): SuggestionDecisionValue => ({
  status: value.status,
  targetDomain: value.targetDomain,
  targetVariable: value.targetVariable,
});

/**
 * Builds the exportable decision log for a review (#3533). Keys are written
 * in one fixed order, whatever order the entries were built in.
 *
 * @param suggestionSet - The recorded suggestions that were reviewed.
 * @param state - The review whose log to export.
 * @returns The log with its synthetic marker, study and suggester version.
 */
export function buildDecisionLogExport(
  suggestionSet: RecordedSdtmSuggestionSet,
  state: SuggestionReviewState
): SuggestionDecisionLogExport {
  return {
    synthetic: true,
    studyId: suggestionSet.studyId,
    suggesterVersion: suggestionSet.suggesterVersion,
    entries: state.log.map((entry) => ({
      suggestionId: entry.suggestionId,
      action: entry.action,
      reviewerRole: entry.reviewerRole,
      reason: entry.reason,
      timestamp: entry.timestamp,
      priorValue: exportedValue(entry.priorValue),
      newValue: exportedValue(entry.newValue),
    })),
  };
}

/**
 * Serializes a review's decision log as JSON. The same log always gives the
 * same bytes: timestamps are the ones stored when each decision was made.
 *
 * @param suggestionSet - The recorded suggestions that were reviewed.
 * @param state - The review whose log to export.
 * @returns The JSON text, ending in a newline.
 */
export function serializeDecisionLog(
  suggestionSet: RecordedSdtmSuggestionSet,
  state: SuggestionReviewState
): string {
  return `${JSON.stringify(buildDecisionLogExport(suggestionSet, state), null, 2)}\n`;
}

/** The reducer action that repeats a logged decision. */
function toReviewAction(
  entry: SuggestionDecisionLogEntry
): SuggestionReviewAction {
  const context = {
    key: entry.suggestionId,
    decidedAt: entry.timestamp,
    reviewerRole: entry.reviewerRole,
  };
  const reason = entry.reason ?? "";
  switch (entry.action) {
    case "accepted":
      return { type: "accept", reason, ...context };
    case "edited":
      return {
        type: "edit",
        reason,
        targetDomain: entry.newValue.targetDomain,
        targetVariable: entry.newValue.targetVariable,
        ...context,
      };
    case "rejected":
      return { type: "reject", reason, ...context };
    case "reset":
      return { type: "reset", ...context };
  }
}

/**
 * Replays an exported decision log over the recorded suggestions and derives
 * the SDTM datasets from the result (#3534). Rejected and pending
 * suggestions never enter the output.
 *
 * @param log - A log exported by `buildDecisionLogExport`.
 * @param suggestionSet - The recorded suggestions the log was made against.
 * @param collectedDatasets - The study's collected datasets.
 * @returns The derived datasets, the same for the same inputs.
 * @throws Error when the log belongs to another study or suggester version,
 *   or when a logged decision cannot be applied.
 */
export function replayDecisionLog(
  log: SuggestionDecisionLogExport,
  suggestionSet: RecordedSdtmSuggestionSet,
  collectedDatasets: readonly Dataset[]
): readonly Dataset[] {
  if (
    log.studyId !== suggestionSet.studyId ||
    log.suggesterVersion !== suggestionSet.suggesterVersion
  ) {
    throw new Error(
      `The log reviews ${log.studyId} v${log.suggesterVersion}, not ${suggestionSet.studyId} v${suggestionSet.suggesterVersion}.`
    );
  }
  const state = log.entries.reduce((current, entry, index) => {
    const next = suggestionReviewReducer(current, toReviewAction(entry));
    if (next.lastError !== null) {
      throw new Error(`Log entry ${index + 1}: ${next.lastError.message}`);
    }
    return next;
  }, createSuggestionReviewState(suggestionSet));
  return deriveSdtmFromAcceptedMappings(
    collectedDatasets,
    buildAcceptedMappingTable(state)
  );
}
