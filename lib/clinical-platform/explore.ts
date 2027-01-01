/**
 * Clinical Data Platform: main-thread self-service explorer helpers.
 *
 * Focused depth-2 entry point for the browser exploration UI, URL hash
 * encoding, and export helpers without importing warehouse or portfolio
 * generators.
 */
export {
  EXPLORATION_AUDIENCE,
  EXPLORATION_OWNER,
  EXPLORATION_PURPOSE,
  EXPLORATION_REFRESH_SLA_HOURS,
  EXPLORATION_VERSION,
  EXPLORER_MAX_BARS,
  EXPLORER_MAX_DIMENSIONS,
  EXPLORER_VISUALS,
  checkExploration,
  explorationChoices,
  explorationSpec,
  explorerMetrics,
  normalizeExploration,
  startExploration,
  suggestVisual,
} from "./internal/explore/model";
export {
  EXPLORATION_HASH_MAX_LENGTH,
  decodeExploration,
  encodeExploration,
} from "./internal/explore/hash";
export { explorationCsv, promotionSteps } from "./internal/explore/output";
export { METRIC_DIMENSIONS } from "./internal/semantic/dimensions";
