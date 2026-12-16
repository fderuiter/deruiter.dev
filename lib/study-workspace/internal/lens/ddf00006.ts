import type { StudyLensFinding, StudyLensRule } from "../../types";
import {
  asRecord,
  entityIdOf,
  isPopulatedText,
  iterateScheduleTimelines,
} from "./traversal";

/** CDISC CORE rule identifier for DDF00006. */
export const DDF00006_CORE_ID = "CORE-000402";

/** Canonical CDISC CORE message for DDF00006 (CORE-000402). */
export const DDF00006_MESSAGE =
  "One or more of the window attributes (windowLabel, windowLower, windowUpper) is missing.";

/**
 * Evaluates CDISC CORE rule DDF00006 (CORE-000402): flags any `Timing` whose
 * window attributes (`windowLabel`, `windowLower`, `windowUpper`) are only
 * partially populated.
 */
export function evaluateDdf00006(doc: unknown): readonly StudyLensFinding[] {
  const findings: StudyLensFinding[] = [];

  for (const { timeline, path: timelinePath } of iterateScheduleTimelines(
    doc
  )) {
    const timings = timeline.timings;
    if (!Array.isArray(timings)) continue;

    for (let index = 0; index < timings.length; index += 1) {
      const timing = asRecord(timings[index]);
      if (!timing) continue;

      const populatedCount =
        Number(isPopulatedText(timing.windowLabel)) +
        Number(isPopulatedText(timing.windowLower)) +
        Number(isPopulatedText(timing.windowUpper));

      if (populatedCount > 0 && populatedCount < 3) {
        findings.push({
          ruleId: "DDF00006",
          coreId: DDF00006_CORE_ID,
          severity: "error",
          message: DDF00006_MESSAGE,
          path: `${timelinePath}.timings.${index}`,
          entityId: entityIdOf(timing),
          entityType: "Timing",
        });
      }
    }
  }

  return findings;
}

export const DDF00006_RULE: StudyLensRule = {
  ruleId: "DDF00006",
  coreId: DDF00006_CORE_ID,
  message: DDF00006_MESSAGE,
  evaluate: evaluateDdf00006,
};
