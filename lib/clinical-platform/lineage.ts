/**
 * Clinical Data Platform: main-thread lineage traversal and OpenLineage helpers.
 *
 * Focused depth-2 entry point for client lineage views and export controls.
 * Re-exports lineage stage metadata, impact traversal, and OpenLineage
 * serialization without importing warehouse or portfolio generators.
 */
export { LINEAGE_STAGES } from "./internal/lineage/constants";
export { lineageImpact, lineageUpstream } from "./internal/lineage/impact";
export {
  OPENLINEAGE_PRODUCER,
  toOpenLineageEvents,
} from "./internal/lineage/openlineage";
