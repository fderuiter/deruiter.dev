import type {
  AcceptedMappingRow,
  CellValue,
  Dataset,
  RecordedSdtmSuggestion,
  RecordedSdtmSuggestionSet,
  SuggestionDecisionAction,
  SuggestionDecisionContext,
  SuggestionReviewAction,
  SuggestionReviewCounts,
  SuggestionReviewEntry,
  SuggestionReviewError,
  SuggestionReviewState,
  VariableMeta,
} from "../types";
import { buildRecordedSuggestionKey } from "./suggestions/recorded-suggestions";

function suggestionKeyOf(suggestion: RecordedSdtmSuggestion): string {
  return buildRecordedSuggestionKey({
    studyId: suggestion.studyId,
    rawColumn: suggestion.rawColumn,
    suggestedVariable: suggestion.suggestedVariable,
    suggesterVersion: suggestion.suggesterVersion,
  });
}

function makeError(
  code: SuggestionReviewError["code"],
  key: string,
  message: string
): SuggestionReviewError {
  return Object.freeze({ code, key, message });
}

function findSuggestion(
  state: SuggestionReviewState,
  key: string
): RecordedSdtmSuggestion | undefined {
  return state.suggestions.find(
    (suggestion) => suggestionKeyOf(suggestion) === key
  );
}

/**
 * Creates the initial review state for a recorded SDTM suggestion set.
 * Every suggestion starts in the `pending` state, keyed deterministically by
 * `buildRecordedSuggestionKey`, and original suggestion records are never
 * mutated.
 */
export function createSuggestionReviewState(
  suggestionSet: RecordedSdtmSuggestionSet
): SuggestionReviewState {
  const entries: Record<string, SuggestionReviewEntry> = {};
  for (const suggestion of suggestionSet.suggestions) {
    const key = suggestionKeyOf(suggestion);
    entries[key] = Object.freeze({
      key,
      status: "pending",
      targetDomain: suggestion.domain,
      targetVariable: suggestion.suggestedVariable,
      reason: null,
    });
  }
  return Object.freeze({
    studyId: suggestionSet.studyId,
    suggestions: suggestionSet.suggestions,
    entries: Object.freeze(entries),
    lastError: null,
    log: Object.freeze([]),
  });
}

const LOGGED_ACTION = {
  accepted: "accepted",
  edited: "edited",
  rejected: "rejected",
  pending: "reset",
} as const satisfies Record<
  SuggestionReviewEntry["status"],
  SuggestionDecisionAction
>;

const valueOf = (entry: SuggestionReviewEntry) =>
  Object.freeze({
    status: entry.status,
    targetDomain: entry.targetDomain,
    targetVariable: entry.targetVariable,
  });

/** Stores a decision and appends its one log entry. */
function decide(
  state: SuggestionReviewState,
  prior: SuggestionReviewEntry,
  next: SuggestionReviewEntry,
  context: SuggestionDecisionContext
): SuggestionReviewState {
  return Object.freeze({
    ...state,
    entries: Object.freeze({ ...state.entries, [next.key]: next }),
    lastError: null,
    log: Object.freeze([
      ...state.log,
      Object.freeze({
        suggestionId: next.key,
        action: LOGGED_ACTION[next.status],
        reviewerRole: context.reviewerRole,
        reason: next.reason,
        timestamp: context.decidedAt,
        priorValue: valueOf(prior),
        newValue: valueOf(next),
      }),
    ]),
  });
}

/**
 * Pure reducer for reviewing recorded SDTM mapping suggestions.
 *
 * Transitions enforce owner review rules:
 * - `accept` succeeds with no reason and restores the original suggested target domain and variable.
 * - `edit` updates only the target `domain` and target `variable` and requires a non-empty reason.
 * - `reject` requires a non-empty reason and excludes the suggestion from derived output.
 * - `reset` returns a reviewed suggestion to `pending`.
 * - Validation failures leave `entries` and `log` unchanged and record a structured `lastError`.
 * - Every applied decision appends exactly one entry to `log` (#3533), stamped with the caller's `decidedAt`.
 */
export function suggestionReviewReducer(
  state: SuggestionReviewState,
  action: SuggestionReviewAction
): SuggestionReviewState {
  if (action.type === "clearError") {
    if (state.lastError === null) return state;
    return Object.freeze({ ...state, lastError: null });
  }

  const suggestion = findSuggestion(state, action.key);
  const existing = state.entries[action.key];
  if (!suggestion || !existing) {
    return Object.freeze({
      ...state,
      lastError: makeError(
        "UNKNOWN_SUGGESTION_KEY",
        action.key,
        `Suggestion key "${action.key}" does not exist in ${state.studyId}.`
      ),
    });
  }

  switch (action.type) {
    case "accept": {
      const trimmedReason = action.reason?.trim() ?? "";
      const nextEntry: SuggestionReviewEntry = Object.freeze({
        key: existing.key,
        status: "accepted",
        targetDomain: suggestion.domain,
        targetVariable: suggestion.suggestedVariable,
        reason: trimmedReason.length > 0 ? trimmedReason : null,
      });
      return decide(state, existing, nextEntry, action);
    }

    case "edit": {
      const targetDomain = action.targetDomain.trim();
      if (targetDomain.length === 0) {
        return Object.freeze({
          ...state,
          lastError: makeError(
            "TARGET_DOMAIN_REQUIRED",
            existing.key,
            "Target domain is required when editing a mapping suggestion."
          ),
        });
      }
      const targetVariable = action.targetVariable.trim();
      if (targetVariable.length === 0) {
        return Object.freeze({
          ...state,
          lastError: makeError(
            "TARGET_VARIABLE_REQUIRED",
            existing.key,
            "Target variable is required when editing a mapping suggestion."
          ),
        });
      }
      const reason = action.reason.trim();
      if (reason.length === 0) {
        return Object.freeze({
          ...state,
          lastError: makeError(
            "REASON_REQUIRED",
            existing.key,
            "A non-empty reason is required to save an edited mapping."
          ),
        });
      }
      const nextEntry: SuggestionReviewEntry = Object.freeze({
        key: existing.key,
        status: "edited",
        targetDomain,
        targetVariable,
        reason,
      });
      return decide(state, existing, nextEntry, action);
    }

    case "reject": {
      const reason = action.reason.trim();
      if (reason.length === 0) {
        return Object.freeze({
          ...state,
          lastError: makeError(
            "REASON_REQUIRED",
            existing.key,
            "A non-empty reason is required to reject a mapping suggestion."
          ),
        });
      }
      const nextEntry: SuggestionReviewEntry = Object.freeze({
        key: existing.key,
        status: "rejected",
        targetDomain: suggestion.domain,
        targetVariable: suggestion.suggestedVariable,
        reason,
      });
      return decide(state, existing, nextEntry, action);
    }

    case "reset": {
      const nextEntry: SuggestionReviewEntry = Object.freeze({
        key: existing.key,
        status: "pending",
        targetDomain: suggestion.domain,
        targetVariable: suggestion.suggestedVariable,
        reason: null,
      });
      return decide(state, existing, nextEntry, action);
    }
  }
}

/**
 * Computes live counts of recorded suggestions by review status.
 */
export function countSuggestionReviewStatuses(
  state: SuggestionReviewState
): SuggestionReviewCounts {
  let pending = 0;
  let accepted = 0;
  let edited = 0;
  let rejected = 0;

  for (const suggestion of state.suggestions) {
    const key = suggestionKeyOf(suggestion);
    const status = state.entries[key]?.status ?? "pending";
    switch (status) {
      case "pending":
        pending += 1;
        break;
      case "accepted":
        accepted += 1;
        break;
      case "edited":
        edited += 1;
        break;
      case "rejected":
        rejected += 1;
        break;
    }
  }

  return Object.freeze({
    total: state.suggestions.length,
    pending,
    accepted,
    edited,
    rejected,
    approved: accepted + edited,
  });
}

/**
 * Builds the accepted mapping table from a review state.
 * Includes only `accepted` and `edited` suggestions in deterministic fixture
 * order; all `pending` and `rejected` suggestions are excluded.
 */
export function buildAcceptedMappingTable(
  state: SuggestionReviewState
): readonly AcceptedMappingRow[] {
  const rows: AcceptedMappingRow[] = [];

  for (const suggestion of state.suggestions) {
    const key = suggestionKeyOf(suggestion);
    const entry = state.entries[key];
    if (!entry) continue;
    if (entry.status !== "accepted" && entry.status !== "edited") continue;

    rows.push(
      Object.freeze({
        key,
        studyId: suggestion.studyId,
        rawColumn: suggestion.rawColumn,
        sourceDataset: suggestion.sourceDataset,
        sourceColumn: suggestion.sourceColumn,
        targetDomain: entry.targetDomain,
        targetVariable: entry.targetVariable,
        origin: suggestion.suggestedOrigin,
        reviewStatus: entry.status,
        reason: entry.reason,
        method: suggestion.method,
        suggesterVersion: suggestion.suggesterVersion,
      })
    );
  }

  return Object.freeze(rows);
}

interface ResolvedMapping {
  readonly row: AcceptedMappingRow;
  readonly sourceDataset: Dataset;
  readonly sourceValues: readonly CellValue[];
  readonly sourceMeta: VariableMeta | undefined;
}

/**
 * Derives standalone SDTM datasets from collected datasets using only the
 * approved rows in an accepted mapping table (`accepted` and `edited`
 * suggestions). Pending and rejected suggestions never enter the output, and
 * collected raw datasets and values are never mutated.
 */
export function deriveSdtmFromAcceptedMappings(
  collectedDatasets: readonly Dataset[],
  acceptedMappings: readonly AcceptedMappingRow[]
): readonly Dataset[] {
  const collectedByName = new Map<string, Dataset>();
  for (const dataset of collectedDatasets) {
    if (dataset.layer === "collected") {
      collectedByName.set(dataset.name, dataset);
    }
  }

  const byTargetDomain = new Map<string, ResolvedMapping[]>();

  for (const row of acceptedMappings) {
    if (row.reviewStatus !== "accepted" && row.reviewStatus !== "edited") {
      continue;
    }
    const sourceDataset = collectedByName.get(row.sourceDataset);
    if (!sourceDataset) continue;
    const sourceValues = sourceDataset.columns[row.sourceColumn];
    if (!sourceValues) continue;
    const sourceMeta = sourceDataset.variables.find(
      (variable) => variable.name === row.sourceColumn
    );

    const existing = byTargetDomain.get(row.targetDomain);
    const resolved: ResolvedMapping = {
      row,
      sourceDataset,
      sourceValues,
      sourceMeta,
    };
    if (existing) {
      existing.push(resolved);
    } else {
      byTargetDomain.set(row.targetDomain, [resolved]);
    }
  }

  const derivedDatasets: Dataset[] = [];

  for (const [targetDomain, mappings] of byTargetDomain.entries()) {
    const rowCount = mappings.reduce(
      (maxRows, item) => Math.max(maxRows, item.sourceDataset.rowCount),
      0
    );
    const variables: VariableMeta[] = [];
    const variableIndexByName = new Map<string, number>();
    const columns: Record<string, CellValue[]> = {};

    for (const { row, sourceValues, sourceMeta } of mappings) {
      const targetName = row.targetVariable;
      const existingValues = columns[targetName];

      if (existingValues) {
        for (let index = 0; index < rowCount; index += 1) {
          if (existingValues[index] === null && index < sourceValues.length) {
            existingValues[index] = sourceValues[index] ?? null;
          }
        }
        const metaIndex = variableIndexByName.get(targetName);
        if (metaIndex !== undefined) {
          const prevMeta = variables[metaIndex];
          const combinedSource = prevMeta.source
            ? `${prevMeta.source}, ${row.rawColumn}`
            : row.rawColumn;
          variables[metaIndex] = Object.freeze({
            ...prevMeta,
            source: combinedSource,
          });
        }
        continue;
      }

      const copiedValues: CellValue[] = new Array<CellValue>(rowCount);
      for (let index = 0; index < rowCount; index += 1) {
        copiedValues[index] =
          index < sourceValues.length ? (sourceValues[index] ?? null) : null;
      }
      columns[targetName] = copiedValues;
      variableIndexByName.set(targetName, variables.length);
      variables.push(
        Object.freeze({
          name: targetName,
          label: sourceMeta?.label ?? targetName,
          type: sourceMeta?.type ?? "text",
          ...(sourceMeta?.length !== undefined
            ? { length: sourceMeta.length }
            : {}),
          origin: row.origin,
          source: row.rawColumn,
        })
      );
    }

    const frozenColumns: Record<string, readonly CellValue[]> = {};
    for (const [name, values] of Object.entries(columns)) {
      frozenColumns[name] = Object.freeze(values);
    }

    derivedDatasets.push(
      Object.freeze({
        name: targetDomain,
        label: `Derived ${targetDomain} (from accepted mappings)`,
        layer: "sdtm" as const,
        class: "Derived from Accepted Mappings",
        structure: "One record per mapped collected row",
        keys: frozenColumns.USUBJID
          ? Object.freeze(["USUBJID"])
          : Object.freeze([]),
        variables: Object.freeze(variables),
        columns: Object.freeze(frozenColumns),
        rowCount,
      })
    );
  }

  return Object.freeze(derivedDatasets);
}
