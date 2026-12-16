import { USDM_TIMING_FIXED_REFERENCE } from "@/lib/clinical-standards";
import type { StudyLensFinding, StudyLensRule } from "../../types";
import {
  asRecord,
  entityIdOf,
  isPopulatedText,
  iterateScheduleTimelines,
} from "./traversal";

/** CDISC CORE rule identifier for DDF00007. */
export const DDF00007_CORE_ID = "CORE-000403";

/** Canonical CDISC CORE message for DDF00007 (CORE-000403). */
export const DDF00007_MESSAGE =
  'The Timing type is "Fixed Reference" (type.code=C201358) but it does not point to only one scheduled instance - relativeToScheduledInstanceId is not missing and does not contain the same value as relativeFromScheduledInstanceId.';

/**
 * Evaluates CDISC CORE rule DDF00007 (CORE-000403): flags any Fixed Reference
 * `Timing` (`type.code === "C201358"`) whose `relativeToScheduledInstanceId`
 * is populated and differs from `relativeFromScheduledInstanceId`.
 */
export function evaluateDdf00007(doc: unknown): readonly StudyLensFinding[] {
  const findings: StudyLensFinding[] = [];

  for (const { timeline, path: timelinePath } of iterateScheduleTimelines(
    doc
  )) {
    const timings = timeline.timings;
    if (!Array.isArray(timings)) continue;

    for (let index = 0; index < timings.length; index += 1) {
      const timing = asRecord(timings[index]);
      if (!timing) continue;

      const type = asRecord(timing.type);
      if (type?.code !== USDM_TIMING_FIXED_REFERENCE) continue;

      const relativeTo = timing.relativeToScheduledInstanceId;
      if (!isPopulatedText(relativeTo)) continue;

      const relativeFrom = timing.relativeFromScheduledInstanceId;
      if (relativeTo !== relativeFrom) {
        findings.push({
          ruleId: "DDF00007",
          coreId: DDF00007_CORE_ID,
          severity: "error",
          message: DDF00007_MESSAGE,
          path: `${timelinePath}.timings.${index}`,
          entityId: entityIdOf(timing),
          entityType: "Timing",
        });
      }
    }
  }

  return findings;
}

export const DDF00007_RULE: StudyLensRule = {
  ruleId: "DDF00007",
  coreId: DDF00007_CORE_ID,
  message: DDF00007_MESSAGE,
  evaluate: evaluateDdf00007,
};
