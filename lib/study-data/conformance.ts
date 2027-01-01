/**
 * Study Data Pipeline: focused conformance rule definitions (ADR 0065).
 *
 * Depth-2 entry point exposing the static SDTMIG/ADaMIG conformance rule
 * catalog without pulling the synthetic subject generator or full pipeline
 * engine into main-thread client bundles.
 */
export {
  CONFORMANCE_RULES,
  type ConformanceRule,
} from "./internal/conformance/rules";
