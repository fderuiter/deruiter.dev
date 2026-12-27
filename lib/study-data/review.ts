/**
 * Study Data Pipeline: recorded CORE findings and SDTM suggestion review
 * entry point (ADR 0065).
 *
 * Exports lightweight client-safe helpers for viewing recorded CDISC CORE
 * findings and reviewing recorded SDTM mapping suggestions without pulling in
 * the full SDTM/ADaM/Define-XML/XPT/TLF pipeline engine.
 */
export {
  CORE_EXAMPLES_SHOWN,
  coreViewReport,
  loadRecordedCoreFindings,
  recordedCoreView,
} from "./internal/core/recorded";
export type {
  CoreFinding,
  CoreFindingExample,
  CoreView,
  CoreViewReport,
  RecordedCrfPreset,
  RecordedDefaultView,
  RecordedExplanation,
  RecordedFindings,
  RecordedLines,
  RecordedLock,
  RecordedRule,
  RecordedScenarioView,
  RecordedTwin,
} from "./internal/core/recorded";
export {
  buildRecordedSuggestionKey,
  loadRecordedSdtmSuggestions,
} from "./internal/suggestions/recorded-suggestions";
export {
  buildAcceptedMappingTable,
  countSuggestionReviewStatuses,
  createSuggestionReviewState,
  deriveSdtmFromAcceptedMappings,
  suggestionReviewReducer,
} from "./internal/suggestion-review";
export {
  buildDecisionLogExport,
  replayDecisionLog,
  serializeDecisionLog,
} from "./internal/decision-log";
