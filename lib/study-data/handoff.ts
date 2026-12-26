/**
 * Study Data Pipeline: USDM study handoff entry point (ADR 0065).
 *
 * Pure TypeScript USDM validation and handoff preparation without React, DOM,
 * Worker constructors, or full SDTM/ADaM/TLF pipeline engine imports. Safe to
 * import from shared platform context helpers and Web Workers.
 */
export {
  readStudyDefinition,
  StudyDefinitionError,
} from "./internal/usdm/read-study-definition";
export {
  prepareStudyHandoff,
  HANDOFF_GENERATED_DOMAINS,
  MODELLED_TESTS,
} from "./internal/usdm/handoff";
export type {
  HandoffActivity,
  HandoffAssumption,
  HandoffReport,
  HandoffSkipReason,
  HandoffSkippedConcept,
  HandoffTest,
  StudyHandoff,
} from "./internal/usdm/handoff";
