import type { StudyLensFinding, StudyLensRule } from "../../types";
import {
  asRecord,
  entityIdOf,
  isPopulatedText,
  iterateScheduleTimelines,
} from "./traversal";

/** CDISC CORE rule identifier for DDF00080. */
export const DDF00080_CORE_ID = "CORE-000870";

/** Canonical CDISC CORE message for DDF00080 (CORE-000870). */
export const DDF00080_MESSAGE =
  "The scheduled activity instance is in the main timeline but does not refer to an epoch.";

/**
 * Evaluates CDISC CORE rule DDF00080 (CORE-000870): flags any
 * `ScheduledActivityInstance` in a `mainTimeline` that does not reference an
 * epoch (`epochId` is missing or empty).
 */
export function evaluateDdf00080(doc: unknown): readonly StudyLensFinding[] {
  const findings: StudyLensFinding[] = [];

  for (const { timeline, path: timelinePath } of iterateScheduleTimelines(
    doc
  )) {
    if (timeline.mainTimeline !== true) continue;

    const instances = timeline.instances;
    if (!Array.isArray(instances)) continue;

    for (let index = 0; index < instances.length; index += 1) {
      const instance = asRecord(instances[index]);
      if (!instance) continue;
      if (instance.instanceType !== "ScheduledActivityInstance") continue;

      if (!isPopulatedText(instance.epochId)) {
        findings.push({
          ruleId: "DDF00080",
          coreId: DDF00080_CORE_ID,
          severity: "error",
          message: DDF00080_MESSAGE,
          path: `${timelinePath}.instances.${index}`,
          entityId: entityIdOf(instance),
          entityType: "ScheduledActivityInstance",
        });
      }
    }
  }

  return findings;
}

export const DDF00080_RULE: StudyLensRule = {
  ruleId: "DDF00080",
  coreId: DDF00080_CORE_ID,
  message: DDF00080_MESSAGE,
  evaluate: evaluateDdf00080,
};
