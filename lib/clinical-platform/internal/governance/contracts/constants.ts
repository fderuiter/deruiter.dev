/**
 * Leaf constants for data contracts. Zero runtime dependencies so client
 * governance entry points can read classification ordering without pulling
 * warehouse schemas or study-data generators.
 */
import type { DataClassification } from "../../../types";

/** Classifications from least to most protected. */
export const CLASSIFICATION_ORDER: readonly DataClassification[] =
  Object.freeze([
    "public",
    "internal",
    "confidential",
    "restricted",
  ] as const satisfies readonly DataClassification[]);
