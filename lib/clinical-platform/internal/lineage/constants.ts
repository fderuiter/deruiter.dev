/**
 * Leaf constants for column-level lineage. Zero runtime dependencies so
 * client governance and lineage entry points can read stage ordering and
 * dataset names without pulling warehouse schemas or portfolio pipelines.
 */
import type { LineageStage } from "../../types";

/** Stages in the order data flows through them. */
export const LINEAGE_STAGES: readonly LineageStage[] = Object.freeze([
  "collected",
  "sdtm",
  "adam",
  "bronze",
  "silver",
  "gold",
  "metric",
  "measure",
  "report",
] as const satisfies readonly LineageStage[]);

/** Dataset of the metric nodes. */
export const METRICS_DATASET = "semantic.metrics";
/** Dataset of the Power BI measure nodes, one per metric. */
export const MEASURES_DATASET = "powerbi.governed_metrics";
/** Dataset of the report nodes. */
export const REPORTS_DATASET = "reporting.reports";
