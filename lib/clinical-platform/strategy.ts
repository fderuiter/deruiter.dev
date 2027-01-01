/**
 * Clinical Data Platform: main-thread strategy studio calculations.
 *
 * Focused depth-2 entry point for `/platform/strategy` vendor scoring,
 * build-versus-buy cash flow, sensitivity analysis, roadmap planning, and
 * decision memo formatting without importing warehouse or portfolio generators.
 */
export {
  cashFlow,
  decisionMemo,
  planRoadmap,
  scoreVendors,
  sensitivity,
  tornado,
} from "./internal/strategy/engine";
