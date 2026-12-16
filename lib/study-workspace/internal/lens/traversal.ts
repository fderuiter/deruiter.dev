/**
 * Safe traversal helpers for evaluating CDISC CORE lens rules against an
 * arbitrary working USDM v4 document. Never throws on partial or malformed
 * documents because lens rules run alongside schema validation during edits.
 */

export type JsonRecord = Readonly<Record<string, unknown>>;

export interface TimelineVisit {
  readonly timeline: JsonRecord;
  readonly path: string;
}

export function asRecord(value: unknown): JsonRecord | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;
}

export function isPopulatedText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function entityIdOf(record: JsonRecord): string | null {
  return isPopulatedText(record.id) ? record.id : null;
}

/**
 * Yields every `ScheduleTimeline` across all study versions and study designs
 * in `doc`, paired with its dotted path (matching `validateUsdmV4Document`).
 */
export function* iterateScheduleTimelines(
  doc: unknown
): Generator<TimelineVisit> {
  const root = asRecord(doc);
  const study = asRecord(root?.study);
  if (!study || !Array.isArray(study.versions)) return;

  for (let vIndex = 0; vIndex < study.versions.length; vIndex += 1) {
    const version = asRecord(study.versions[vIndex]);
    if (!version || !Array.isArray(version.studyDesigns)) continue;

    for (let dIndex = 0; dIndex < version.studyDesigns.length; dIndex += 1) {
      const design = asRecord(version.studyDesigns[dIndex]);
      if (!design || !Array.isArray(design.scheduleTimelines)) continue;

      for (
        let tIndex = 0;
        tIndex < design.scheduleTimelines.length;
        tIndex += 1
      ) {
        const timeline = asRecord(design.scheduleTimelines[tIndex]);
        if (!timeline) continue;
        yield {
          timeline,
          path: `study.versions.${vIndex}.studyDesigns.${dIndex}.scheduleTimelines.${tIndex}`,
        };
      }
    }
  }
}
