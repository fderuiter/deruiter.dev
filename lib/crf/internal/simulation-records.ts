import {
  CRFForm,
  EdcSimulationState,
  StudyProtocol,
  StudyVisit,
} from "../types";
import {
  DEFAULT_REPEAT_KEY,
  buildStudyFieldDirectory,
  collectFormFieldIds,
  isCellRepeatInstanceRetired,
  splitSimulationCellKeyRepeat,
} from "./repeat-keys";

export interface ParsedSimulationCell {
  key: string;
  subjectId: string;
  visitId: string;
  formId?: string;
  sectionId?: string;
  parentTableFieldId?: string;
  formRepeatKey: string;
  itemGroupRepeatKey: string;
  fieldId: string;
  value: string | number | boolean | null;
}

export interface CapturedFormRow {
  subjectId: string;
  visitId: string;
  visitName: string;
  visitNum: number;
  formRepeatKey: string;
  itemGroupRepeatKey: string;
  dtcInit: string;
  values: Record<string, string | number | boolean | null>;
}

/**
 * Summary counts of repeating form and item-group rows captured in `EdcSimulationState`.
 */
export interface SimulationRepeatMetrics {
  formRepeatRowCount: number;
  itemGroupRepeatRowCount: number;
}

/**
 * Resolves `formValues` keys (`${subjectId}_${visitId}_${fieldId}` for `(1, 1)` and
 * `${subjectId}_${visitId}::rk:${formRepeatKey}:${itemGroupRepeatKey}::${fieldId}` for repeating instances)
 * without splitting naively on underscores.
 */
export function parseSimulationFormValues(
  study: StudyProtocol,
  simulationState?: EdcSimulationState
): ParsedSimulationCell[] {
  const formValues = simulationState?.formValues;
  if (!formValues || Object.keys(formValues).length === 0) {
    return [];
  }

  const visits = study.visits || [];
  const fieldDirectory = buildStudyFieldDirectory(study);

  // Sort known subjects and visits longest-first so prefix matching is unambiguous.
  const knownSubjects = Array.from(
    new Set([
      ...(simulationState?.availableSubjects || []),
      ...(simulationState?.auditLog || [])
        .map((a) => a.subjectId)
        .filter((s): s is string => Boolean(s)),
      ...(simulationState?.signatures || [])
        .map((s) => s.subjectId)
        .filter((s): s is string => Boolean(s)),
      ...(simulationState?.queries || [])
        .map((q) => q.subjectId)
        .filter((s): s is string => Boolean(s)),
    ])
  ).sort((a, b) => b.length - a.length);

  const sortedVisits = [...visits].sort((a, b) => b.id.length - a.id.length);
  const sortedFieldIds = Array.from(fieldDirectory.keys()).sort(
    (a, b) => b.length - a.length
  );

  // Prebuild suffix index `_${visit.id}_${field.id}` sorted longest-first for unknown subjects.
  const suffixPatterns: Array<{
    suffix: string;
    visitId: string;
    fieldId: string;
    formId: string;
    sectionId: string;
    parentTableFieldId?: string;
  }> = [];
  for (const visit of sortedVisits) {
    for (const fieldId of sortedFieldIds) {
      const owner = fieldDirectory.get(fieldId)!;
      suffixPatterns.push({
        suffix: `_${visit.id}_${fieldId}`,
        visitId: visit.id,
        fieldId,
        formId: owner.form.id,
        sectionId: owner.section.id,
        parentTableFieldId: owner.parentTableField?.id,
      });
    }
  }
  suffixPatterns.sort((a, b) => b.suffix.length - a.suffix.length);

  const cells: ParsedSimulationCell[] = [];

  for (const [rawKey, value] of Object.entries(formValues)) {
    if (value === undefined) continue;

    const { legacyCompositeKey, formRepeatKey, itemGroupRepeatKey } =
      splitSimulationCellKeyRepeat(rawKey);

    let matched: ParsedSimulationCell | null = null;

    // Strategy A: Match known subject + known visit + known field (or remaining fieldId)
    for (const subj of knownSubjects) {
      const prefix = `${subj}_`;
      if (!legacyCompositeKey.startsWith(prefix)) continue;
      const afterSubject = legacyCompositeKey.slice(prefix.length);

      for (const visit of sortedVisits) {
        const vPrefix = `${visit.id}_`;
        if (!afterSubject.startsWith(vPrefix)) continue;
        const fieldId = afterSubject.slice(vPrefix.length);
        if (!fieldId) continue;
        const owner = fieldDirectory.get(fieldId);
        matched = {
          key: rawKey,
          subjectId: subj,
          visitId: visit.id,
          formId: owner?.form.id,
          sectionId: owner?.section.id,
          ...(owner?.parentTableField
            ? { parentTableFieldId: owner.parentTableField.id }
            : {}),
          formRepeatKey,
          itemGroupRepeatKey,
          fieldId,
          value,
        };
        if (owner) break;
      }
      if (matched) break;
    }

    // Strategy B: Match known `_${visit.id}_${field.id}` suffix for ad-hoc subjects
    if (!matched) {
      for (const pat of suffixPatterns) {
        if (
          legacyCompositeKey.endsWith(pat.suffix) &&
          legacyCompositeKey.length > pat.suffix.length
        ) {
          const subjectId = legacyCompositeKey.slice(
            0,
            legacyCompositeKey.length - pat.suffix.length
          );
          matched = {
            key: rawKey,
            subjectId,
            visitId: pat.visitId,
            formId: pat.formId,
            sectionId: pat.sectionId,
            ...(pat.parentTableFieldId
              ? { parentTableFieldId: pat.parentTableFieldId }
              : {}),
            formRepeatKey,
            itemGroupRepeatKey,
            fieldId: pat.fieldId,
            value,
          };
          break;
        }
      }
    }

    // Strategy C: Fallback first/last underscore split if custom IDs not in protocol
    if (!matched) {
      const firstIdx = legacyCompositeKey.indexOf("_");
      const lastIdx = legacyCompositeKey.lastIndexOf("_");
      if (
        firstIdx > 0 &&
        lastIdx > firstIdx &&
        lastIdx < legacyCompositeKey.length - 1
      ) {
        const subjectId = legacyCompositeKey.slice(0, firstIdx);
        const visitId = legacyCompositeKey.slice(firstIdx + 1, lastIdx);
        const fieldId = legacyCompositeKey.slice(lastIdx + 1);
        const owner = fieldDirectory.get(fieldId);
        matched = {
          key: rawKey,
          subjectId,
          visitId,
          formId: owner?.form.id,
          sectionId: owner?.section.id,
          ...(owner?.parentTableField
            ? { parentTableFieldId: owner.parentTableField.id }
            : {}),
          formRepeatKey,
          itemGroupRepeatKey,
          fieldId,
          value,
        };
      }
    }

    if (
      matched &&
      !isCellRepeatInstanceRetired(simulationState, {
        subjectId: matched.subjectId,
        visitId: matched.visitId,
        formId: matched.formId,
        sectionId: matched.sectionId,
        tableFieldId: matched.parentTableFieldId,
        formRepeatKey: matched.formRepeatKey,
        itemGroupRepeatKey: matched.itemGroupRepeatKey,
      })
    ) {
      cells.push(matched);
    }
  }

  return cells;
}

/**
 * Counts distinct active repeating form rows (`FormRepeatKey`) and repeating item-group rows (`ItemGroupRepeatKey`).
 */
export function countSimulationRepeatMetrics(
  study: StudyProtocol,
  simulationState?: EdcSimulationState
): SimulationRepeatMetrics {
  const cells = parseSimulationFormValues(study, simulationState);
  const formById = new Map((study.forms || []).map((f) => [f.id, f]));
  const sectionById = new Map<string, { isRepeating: boolean }>();
  for (const form of study.forms || []) {
    for (const sec of form.sections || []) {
      sectionById.set(`${form.id}::${sec.id}`, {
        isRepeating: Boolean(sec.isRepeating),
      });
    }
  }

  const formRepeatTuples = new Set<string>();
  const igRepeatTuples = new Set<string>();

  for (const cell of cells) {
    const form = cell.formId ? formById.get(cell.formId) : undefined;
    if (form?.isLogForm || cell.formRepeatKey !== DEFAULT_REPEAT_KEY) {
      formRepeatTuples.add(
        `${cell.subjectId}|${cell.visitId}|${cell.formId || ""}|${cell.formRepeatKey}`
      );
    }
    const secInfo =
      cell.formId && cell.sectionId
        ? sectionById.get(`${cell.formId}::${cell.sectionId}`)
        : undefined;
    if (
      secInfo?.isRepeating ||
      Boolean(cell.parentTableFieldId) ||
      cell.itemGroupRepeatKey !== DEFAULT_REPEAT_KEY
    ) {
      const groupId = cell.parentTableFieldId || cell.sectionId || "";
      igRepeatTuples.add(
        `${cell.subjectId}|${cell.visitId}|${cell.formId || ""}|${cell.formRepeatKey}|${groupId}|${cell.itemGroupRepeatKey}`
      );
    }
  }

  return {
    formRepeatRowCount: formRepeatTuples.size,
    itemGroupRepeatRowCount: igRepeatTuples.size,
  };
}

/**
 * Discovers all distinct simulated subjects in deterministic order.
 */
export function discoverSimulationSubjects(
  study: StudyProtocol,
  simulationState?: EdcSimulationState
): string[] {
  if (!simulationState) return [];
  const seen = new Set<string>();
  const ordered: string[] = [];

  const push = (subj?: string) => {
    const trimmed = subj?.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      ordered.push(trimmed);
    }
  };

  for (const subj of simulationState.availableSubjects || []) {
    push(subj);
  }
  for (const cell of parseSimulationFormValues(study, simulationState)) {
    push(cell.subjectId);
  }
  for (const sig of simulationState.signatures || []) {
    push(sig.subjectId);
  }
  for (const q of simulationState.queries || []) {
    push(q.subjectId);
  }
  for (const aud of simulationState.auditLog || []) {
    push(aud.subjectId);
  }

  return ordered;
}

/**
 * Returns true when `study.simulationState` holds at least one captured
 * form value, signature, or locked form record so statistical exporters emit
 * simulated clinical data instead of synthetic `101-1001` placeholder rows.
 */
export function hasSimulationRecords(study: StudyProtocol): boolean {
  const sim = study.simulationState;
  if (!sim) return false;

  if (sim.formValues) {
    for (const val of Object.values(sim.formValues)) {
      if (val !== undefined) {
        return true;
      }
    }
  }

  if (sim.signatures && sim.signatures.length > 0) {
    return true;
  }

  if (sim.lockedForms) {
    for (const lock of Object.values(sim.lockedForms)) {
      if (lock?.locked) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Extracts captured `(subjectId, visit, formRepeatKey, itemGroupRepeatKey)` rows for a given `CRFForm`
 * from `study.simulationState`.
 */
export function extractCapturedFormRows(
  form: CRFForm,
  study: StudyProtocol
): CapturedFormRow[] {
  const sim = study.simulationState;
  if (!sim) return [];

  const formFieldIds = collectFormFieldIds(form);

  const parsedCells = parseSimulationFormValues(study, sim);
  const subjects = discoverSimulationSubjects(study, sim);
  const visits: StudyVisit[] =
    study.visits && study.visits.length > 0
      ? study.visits
      : [
          {
            id: "v_default",
            oid: "SE.DEFAULT",
            name: "Visit 1",
            visitType: "Scheduled",
            targetDay: 1,
            windowBefore: 0,
            windowAfter: 0,
            assignedFormIds: [form.id],
          },
        ];

  interface RepeatBucket {
    formRepeatKey: string;
    itemGroupRepeatKey: string;
    values: Record<string, string | number | boolean | null>;
  }

  // Group cells by `${subjectId}:::${visitId}` -> ordered repeat buckets
  const subjectVisitBuckets = new Map<string, Map<string, RepeatBucket>>();
  const extraVisitIds = new Set<string>();
  const knownVisitIds = new Set(visits.map((v) => v.id));

  for (const cell of parsedCells) {
    if (!formFieldIds.has(cell.fieldId)) continue;
    const svKey = `${cell.subjectId}:::${cell.visitId}`;
    let repeatMap = subjectVisitBuckets.get(svKey);
    if (!repeatMap) {
      repeatMap = new Map();
      subjectVisitBuckets.set(svKey, repeatMap);
    }
    const repeatTupleKey = `${cell.formRepeatKey}:::${cell.itemGroupRepeatKey}`;
    let bucket = repeatMap.get(repeatTupleKey);
    if (!bucket) {
      bucket = {
        formRepeatKey: cell.formRepeatKey,
        itemGroupRepeatKey: cell.itemGroupRepeatKey,
        values: {},
      };
      repeatMap.set(repeatTupleKey, bucket);
    }
    bucket.values[cell.fieldId] = cell.value;
    if (!knownVisitIds.has(cell.visitId)) {
      extraVisitIds.add(cell.visitId);
    }
  }

  const allVisits: Array<{ id: string; name: string; num: number }> = [
    ...visits.map((v, idx) => ({ id: v.id, name: v.name, num: idx + 1 })),
    ...Array.from(extraVisitIds).map((id, idx) => ({
      id,
      name: id,
      num: visits.length + idx + 1,
    })),
  ];

  const rows: CapturedFormRow[] = [];

  for (const subjectId of subjects) {
    for (const visit of allVisits) {
      const svKey = `${subjectId}:::${visit.id}`;
      const repeatMap = subjectVisitBuckets.get(svKey);
      const lockKey = `${subjectId}_${visit.id}_${form.id}`;
      const isLocked = Boolean(sim.lockedForms?.[lockKey]?.locked);
      const matchingSig = (sim.signatures || []).find(
        (s) =>
          s.subjectId === subjectId &&
          s.visitId === visit.id &&
          s.formId === form.id
      );

      if ((!repeatMap || repeatMap.size === 0) && !isLocked && !matchingSig) {
        continue;
      }

      const matchingAudit = (sim.auditLog || []).find(
        (a) => a.subjectId === subjectId && a.formId === form.id
      );
      const rawTs =
        matchingAudit?.timestamp ||
        matchingSig?.timestamp ||
        sim.lockedForms?.[lockKey]?.timestamp;
      const isoDateMatch = rawTs?.match(/^(\d{4}-\d{2}-\d{2})/);
      const dtcInit = isoDateMatch ? isoDateMatch[1] : "2026-03-15";

      if (!repeatMap || repeatMap.size === 0) {
        rows.push({
          subjectId,
          visitId: visit.id,
          visitName: visit.name,
          visitNum: visit.num,
          formRepeatKey: DEFAULT_REPEAT_KEY,
          itemGroupRepeatKey: DEFAULT_REPEAT_KEY,
          dtcInit,
          values: {},
        });
        continue;
      }

      const sortedBuckets = Array.from(repeatMap.values()).sort((a, b) => {
        const aFrk = /^\d+$/.test(a.formRepeatKey)
          ? Number(a.formRepeatKey)
          : Number.MAX_SAFE_INTEGER;
        const bFrk = /^\d+$/.test(b.formRepeatKey)
          ? Number(b.formRepeatKey)
          : Number.MAX_SAFE_INTEGER;
        if (aFrk !== bFrk) return aFrk - bFrk;
        if (a.formRepeatKey !== b.formRepeatKey) {
          return a.formRepeatKey.localeCompare(b.formRepeatKey);
        }
        const aIgrk = /^\d+$/.test(a.itemGroupRepeatKey)
          ? Number(a.itemGroupRepeatKey)
          : Number.MAX_SAFE_INTEGER;
        const bIgrk = /^\d+$/.test(b.itemGroupRepeatKey)
          ? Number(b.itemGroupRepeatKey)
          : Number.MAX_SAFE_INTEGER;
        if (aIgrk !== bIgrk) return aIgrk - bIgrk;
        return a.itemGroupRepeatKey.localeCompare(b.itemGroupRepeatKey);
      });

      // Merge instance-1 form-level fields as baseline context when a row captures item-group repeats (>1)
      for (const bucket of sortedBuckets) {
        const baseFormBucket =
          bucket.itemGroupRepeatKey !== DEFAULT_REPEAT_KEY
            ? repeatMap.get(`${bucket.formRepeatKey}:::${DEFAULT_REPEAT_KEY}`)
            : undefined;
        rows.push({
          subjectId,
          visitId: visit.id,
          visitName: visit.name,
          visitNum: visit.num,
          formRepeatKey: bucket.formRepeatKey,
          itemGroupRepeatKey: bucket.itemGroupRepeatKey,
          dtcInit,
          values: baseFormBucket
            ? { ...baseFormBucket.values, ...bucket.values }
            : bucket.values,
        });
      }
    }
  }

  return rows;
}

/**
 * Evaluates whether a multi-select or checkbox raw value selects `optionCode`.
 */
export function parseMultiSelectValue(
  raw: string,
  optionCode: string
): "Y" | "N" {
  const trimmed = raw.trim();
  if (!trimmed) return "N";
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.map(String).includes(optionCode) ? "Y" : "N";
      }
    } catch {
      // fall through to delimiter split
    }
  }
  const tokens = trimmed
    .split(/[|,;]/)
    .map((t) => t.trim())
    .filter(Boolean);
  return tokens.includes(optionCode) ? "Y" : "N";
}
