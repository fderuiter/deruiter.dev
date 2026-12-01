import type {
  CRFField,
  CRFForm,
  CRFSection,
  EdcRepeatScope,
  EdcSimulationState,
  RepeatKeyInput,
  StudyProtocol,
} from "../types";

/**
 * Default repeat instance key representing the first form or item-group occurrence.
 */
export const DEFAULT_REPEAT_KEY = "1";

const REPEAT_KEY_TOKEN_PREFIX = "::rk:";
const REPEAT_KEY_TOKEN_SUFFIX = "::";

/**
 * Escapes `::rk` sequences inside an identifier segment (`subjectId`, `visitId`, or `fieldId`)
 * using a prefix-free tilde stuffing bijection (`::r~` -> `::r~~`, `::rk` -> `::r~k`) that
 * leaves normal identifiers untouched while guaranteeing `::rk:` never appears in any escaped segment.
 */
export function escapeRepeatKeySegment(segment: string): string {
  return segment.replace(/::r(~+)/g, "::r~$1").replace(/::rk/g, "::r~k");
}

/**
 * Reverses `escapeRepeatKeySegment`, restoring literal `::rk` and `::r~` sequences.
 */
export function unescapeRepeatKeySegment(segment: string): string {
  return segment.replace(/::r~k/g, "::rk").replace(/::r~(~+)/g, "::r$1");
}

function encodeRepeatTokenComponent(value: string): string {
  return value.replace(/%/g, "%25").replace(/:/g, "%3A");
}

function decodeRepeatTokenComponent(encoded: string): string {
  return encoded.replace(/%3A/gi, ":").replace(/%25/g, "%");
}

/**
 * Normalizes a caller-supplied or imported repeat key into a non-empty string.
 * Empty values, `0`, `null`, and `undefined` normalize to `"1"`.
 */
export function normalizeRepeatKey(value?: RepeatKeyInput): string {
  if (value === null || value === undefined) {
    return DEFAULT_REPEAT_KEY;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) {
      return DEFAULT_REPEAT_KEY;
    }
    return String(Math.trunc(value));
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed === "0") {
    return DEFAULT_REPEAT_KEY;
  }
  return trimmed;
}

/**
 * Returns true when both `formRepeatKey` and `itemGroupRepeatKey` resolve to the default `("1", "1")` instance.
 */
export function isDefaultRepeatTuple(
  formRepeatKey?: RepeatKeyInput,
  itemGroupRepeatKey?: RepeatKeyInput
): boolean {
  return (
    normalizeRepeatKey(formRepeatKey) === DEFAULT_REPEAT_KEY &&
    normalizeRepeatKey(itemGroupRepeatKey) === DEFAULT_REPEAT_KEY
  );
}

/**
 * Builds the canonical simulation storage key for `(subjectId, visitId, formRepeatKey, itemGroupRepeatKey, fieldId)`.
 * Maps the default instance `(1, 1)` to `${subjectId}_${visitId}_${fieldId}` for backward compatibility
 * while escaping any literal `::rk` sequence inside identifier segments to prevent repeat-token collisions.
 */
export function buildSimulationCellKey(
  subjectId: string,
  visitId: string,
  fieldId: string,
  formRepeatKey?: RepeatKeyInput,
  itemGroupRepeatKey?: RepeatKeyInput
): string {
  const frk = normalizeRepeatKey(formRepeatKey);
  const igrk = normalizeRepeatKey(itemGroupRepeatKey);
  const escSubject = escapeRepeatKeySegment(subjectId);
  const escVisit = escapeRepeatKeySegment(visitId);
  const escField = escapeRepeatKeySegment(fieldId);
  if (frk === DEFAULT_REPEAT_KEY && igrk === DEFAULT_REPEAT_KEY) {
    return `${escSubject}_${escVisit}_${escField}`;
  }
  return `${escSubject}_${escVisit}${REPEAT_KEY_TOKEN_PREFIX}${encodeRepeatTokenComponent(frk)}:${encodeRepeatTokenComponent(igrk)}${REPEAT_KEY_TOKEN_SUFFIX}${escField}`;
}

/**
 * Decodes an optional repeat token from a simulation `formValues` or `sdvMap` key,
 * returning the equivalent `${subjectId}_${visitId}_${fieldId}` composite key for prefix/suffix resolution.
 */
export function splitSimulationCellKeyRepeat(rawKey: string): {
  legacyCompositeKey: string;
  formRepeatKey: string;
  itemGroupRepeatKey: string;
  hasExplicitRepeatToken: boolean;
} {
  const markerIdx = rawKey.indexOf(REPEAT_KEY_TOKEN_PREFIX);
  if (markerIdx <= 0) {
    return {
      legacyCompositeKey: unescapeRepeatKeySegment(rawKey),
      formRepeatKey: DEFAULT_REPEAT_KEY,
      itemGroupRepeatKey: DEFAULT_REPEAT_KEY,
      hasExplicitRepeatToken: false,
    };
  }

  const payloadStart = markerIdx + REPEAT_KEY_TOKEN_PREFIX.length;
  const closeIdx = rawKey.indexOf(REPEAT_KEY_TOKEN_SUFFIX, payloadStart);
  if (closeIdx === -1) {
    return {
      legacyCompositeKey: unescapeRepeatKeySegment(rawKey),
      formRepeatKey: DEFAULT_REPEAT_KEY,
      itemGroupRepeatKey: DEFAULT_REPEAT_KEY,
      hasExplicitRepeatToken: false,
    };
  }

  const tokenPayload = rawKey.slice(payloadStart, closeIdx);
  const colonIdx = tokenPayload.indexOf(":");
  if (colonIdx === -1) {
    return {
      legacyCompositeKey: unescapeRepeatKeySegment(rawKey),
      formRepeatKey: DEFAULT_REPEAT_KEY,
      itemGroupRepeatKey: DEFAULT_REPEAT_KEY,
      hasExplicitRepeatToken: false,
    };
  }

  const subjectVisitPart = rawKey.slice(0, markerIdx);
  const fieldPart = rawKey.slice(closeIdx + REPEAT_KEY_TOKEN_SUFFIX.length);
  if (!subjectVisitPart || !fieldPart) {
    return {
      legacyCompositeKey: unescapeRepeatKeySegment(rawKey),
      formRepeatKey: DEFAULT_REPEAT_KEY,
      itemGroupRepeatKey: DEFAULT_REPEAT_KEY,
      hasExplicitRepeatToken: false,
    };
  }

  const frk = normalizeRepeatKey(
    decodeRepeatTokenComponent(tokenPayload.slice(0, colonIdx))
  );
  const igrk = normalizeRepeatKey(
    decodeRepeatTokenComponent(tokenPayload.slice(colonIdx + 1))
  );

  return {
    legacyCompositeKey: `${unescapeRepeatKeySegment(subjectVisitPart)}_${unescapeRepeatKeySegment(fieldPart)}`,
    formRepeatKey: frk,
    itemGroupRepeatKey: igrk,
    hasExplicitRepeatToken: true,
  };
}

/**
 * Decoded components of a simulation storage cell key.
 */
export interface DecodedSimulationCellKey {
  subjectId: string;
  visitId: string;
  fieldId: string;
  formRepeatKey: string;
  itemGroupRepeatKey: string;
  hasExplicitRepeatToken: boolean;
}

/**
 * Encodes `(subjectId, visitId, fieldId, formRepeatKey, itemGroupRepeatKey)` into a collision-safe simulation cell key.
 */
export const encodeSimulationCellKey = buildSimulationCellKey;

/**
 * Decodes a simulation cell key back into `{ subjectId, visitId, fieldId, formRepeatKey, itemGroupRepeatKey }`.
 * Pass `knownScope` when `subjectId` or `visitId` may themselves contain underscores.
 */
export function decodeSimulationCellKey(
  rawKey: string,
  knownScope?: { subjectId: string; visitId: string }
): DecodedSimulationCellKey | null {
  const split = splitSimulationCellKeyRepeat(rawKey);
  if (knownScope) {
    const expectedPrefix = `${knownScope.subjectId}_${knownScope.visitId}_`;
    if (!split.legacyCompositeKey.startsWith(expectedPrefix)) {
      return null;
    }
    const fieldId = split.legacyCompositeKey.slice(expectedPrefix.length);
    if (!fieldId) return null;
    return {
      subjectId: knownScope.subjectId,
      visitId: knownScope.visitId,
      fieldId,
      formRepeatKey: split.formRepeatKey,
      itemGroupRepeatKey: split.itemGroupRepeatKey,
      hasExplicitRepeatToken: split.hasExplicitRepeatToken,
    };
  }
  const firstIdx = split.legacyCompositeKey.indexOf("_");
  if (firstIdx <= 0) return null;
  const secondIdx = split.legacyCompositeKey.indexOf("_", firstIdx + 1);
  if (
    secondIdx <= firstIdx + 1 ||
    secondIdx >= split.legacyCompositeKey.length - 1
  ) {
    return null;
  }
  return {
    subjectId: split.legacyCompositeKey.slice(0, firstIdx),
    visitId: split.legacyCompositeKey.slice(firstIdx + 1, secondIdx),
    fieldId: split.legacyCompositeKey.slice(secondIdx + 1),
    formRepeatKey: split.formRepeatKey,
    itemGroupRepeatKey: split.itemGroupRepeatKey,
    hasExplicitRepeatToken: split.hasExplicitRepeatToken,
  };
}

/**
 * Ownership metadata for any top-level CRF field or `repeating_table` column field.
 */
export interface StudyFieldDirectoryEntry {
  form: CRFForm;
  section: CRFSection;
  field: CRFField;
  parentTableField?: CRFField;
}

/**
 * Builds a lookup map of all top-level fields and nested `repeatingColumns` across a study.
 */
export function buildStudyFieldDirectory(
  study: StudyProtocol
): Map<string, StudyFieldDirectoryEntry> {
  const map = new Map<string, StudyFieldDirectoryEntry>();
  for (const form of study.forms || []) {
    for (const section of form.sections || []) {
      for (const field of section.fields || []) {
        if (!map.has(field.id)) {
          map.set(field.id, { form, section, field });
        }
        if (Array.isArray(field.repeatingColumns)) {
          for (const col of field.repeatingColumns) {
            if (col && col.id && !map.has(col.id)) {
              map.set(col.id, {
                form,
                section,
                field: col,
                parentTableField: field,
              });
            }
          }
        }
      }
    }
  }
  return map;
}

/**
 * Collects all field IDs belonging to a form, including nested `repeatingColumns`.
 */
export function collectFormFieldIds(form: CRFForm): Set<string> {
  const ids = new Set<string>();
  for (const section of form.sections || []) {
    for (const field of section.fields || []) {
      ids.add(field.id);
      if (Array.isArray(field.repeatingColumns)) {
        for (const col of field.repeatingColumns) {
          if (col?.id) ids.add(col.id);
        }
      }
    }
  }
  return ids;
}

/**
 * Parameters identifying a repeat instance collection scope.
 */
export interface RepeatScopeQuery {
  scope: EdcRepeatScope;
  subjectId: string;
  visitId: string;
  formId: string;
  formRepeatKey?: RepeatKeyInput;
  sectionId?: string;
  tableFieldId?: string;
}

/**
 * Deterministic map key for storing repeat instance lists and active selections in `EdcSimulationState`.
 */
export function buildRepeatScopeKey(query: RepeatScopeQuery): string {
  const frk = normalizeRepeatKey(query.formRepeatKey);
  switch (query.scope) {
    case "form":
      return `form::${query.subjectId}::${query.visitId}::${query.formId}`;
    case "section":
      return `section::${query.subjectId}::${query.visitId}::${query.formId}::${frk}::${query.sectionId || ""}`;
    case "table":
      return `table::${query.subjectId}::${query.visitId}::${query.formId}::${frk}::${query.tableFieldId || ""}`;
  }
}

/**
 * Sorts repeat keys deterministically: positive integer keys sort numerically ascending,
 * followed by non-numeric external ODM repeat keys in insertion order.
 */
export function sortRepeatKeys(keys: Iterable<string>): string[] {
  const unique = Array.from(new Set(keys));
  const indexed = unique.map((key, idx) => ({
    key,
    idx,
    num: /^\d+$/.test(key) ? Number(key) : null,
  }));
  indexed.sort((a, b) => {
    if (a.num !== null && b.num !== null) {
      return a.num - b.num;
    }
    if (a.num !== null) return -1;
    if (b.num !== null) return 1;
    return a.idx - b.idx;
  });
  return indexed.map((entry) => entry.key);
}

/**
 * Allocates the next monotonic numeric repeat key without reusing retired sequence numbers.
 */
export function allocateNextRepeatKey(
  existingAndRetiredKeys: Iterable<string>
): string {
  let maxNumeric = 1;
  for (const raw of existingAndRetiredKeys) {
    const normalized = normalizeRepeatKey(raw);
    if (/^\d+$/.test(normalized)) {
      const parsed = Number(normalized);
      if (Number.isFinite(parsed) && parsed > maxNumeric) {
        maxNumeric = parsed;
      }
    }
  }
  return String(maxNumeric + 1);
}

/**
 * Checks whether a specific `(formRepeatKey, itemGroupRepeatKey)` cell is retired in `state`.
 */
export function isCellRepeatInstanceRetired(
  state: EdcSimulationState | undefined,
  params: {
    subjectId: string;
    visitId: string;
    formId?: string;
    sectionId?: string;
    tableFieldId?: string;
    formRepeatKey: string;
    itemGroupRepeatKey: string;
  }
): boolean {
  const retiredMap = state?.retiredRepeatKeys;
  if (!retiredMap || !params.formId) return false;

  const formScopeKey = buildRepeatScopeKey({
    scope: "form",
    subjectId: params.subjectId,
    visitId: params.visitId,
    formId: params.formId,
  });
  if (retiredMap[formScopeKey]?.includes(params.formRepeatKey)) {
    return true;
  }

  if (params.tableFieldId) {
    const tableScopeKey = buildRepeatScopeKey({
      scope: "table",
      subjectId: params.subjectId,
      visitId: params.visitId,
      formId: params.formId,
      formRepeatKey: params.formRepeatKey,
      tableFieldId: params.tableFieldId,
    });
    if (retiredMap[tableScopeKey]?.includes(params.itemGroupRepeatKey)) {
      return true;
    }
  }

  if (params.sectionId) {
    const secScopeKey = buildRepeatScopeKey({
      scope: "section",
      subjectId: params.subjectId,
      visitId: params.visitId,
      formId: params.formId,
      formRepeatKey: params.formRepeatKey,
      sectionId: params.sectionId,
    });
    if (retiredMap[secScopeKey]?.includes(params.itemGroupRepeatKey)) {
      return true;
    }
  }

  return false;
}

/**
 * Lists non-retired repeat keys for a form, repeating section, or `repeating_table` field.
 * Always returns at least one active key (default `"1"` when no instances have been added).
 */
export function listActiveRepeatKeys(
  study: StudyProtocol,
  state: EdcSimulationState | undefined,
  query: RepeatScopeQuery
): string[] {
  const scopeKey = buildRepeatScopeKey(query);
  const explicitKeys = (state?.repeatInstances?.[scopeKey] || []).map((k) =>
    normalizeRepeatKey(k)
  );
  const retiredSet = new Set(
    (state?.retiredRepeatKeys?.[scopeKey] || []).map((k) =>
      normalizeRepeatKey(k)
    )
  );

  const form = (study.forms || []).find((f) => f.id === query.formId);
  const targetFieldIds = new Set<string>();
  if (form) {
    if (query.scope === "form") {
      for (const id of collectFormFieldIds(form)) {
        targetFieldIds.add(id);
      }
    } else if (query.scope === "section" && query.sectionId) {
      const sec = (form.sections || []).find((s) => s.id === query.sectionId);
      for (const fld of sec?.fields || []) {
        if (fld.dataType !== "repeating_table") {
          targetFieldIds.add(fld.id);
        }
      }
    } else if (query.scope === "table" && query.tableFieldId) {
      const tbl = (form.sections || [])
        .flatMap((s) => s.fields || [])
        .find((f) => f.id === query.tableFieldId);
      for (const col of tbl?.repeatingColumns || []) {
        if (col?.id) targetFieldIds.add(col.id);
      }
    }
  }

  const discoveredKeys: string[] = [];
  const prefix = `${query.subjectId}_${query.visitId}`;
  const targetFrk = normalizeRepeatKey(query.formRepeatKey);

  for (const [rawKey, val] of Object.entries(state?.formValues || {})) {
    if (val === undefined) continue;
    const split = splitSimulationCellKeyRepeat(rawKey);
    if (!split.legacyCompositeKey.startsWith(`${prefix}_`)) continue;
    const fieldId = split.legacyCompositeKey.slice(prefix.length + 1);
    if (!targetFieldIds.has(fieldId)) continue;

    if (query.scope === "form") {
      discoveredKeys.push(split.formRepeatKey);
    } else if (split.formRepeatKey === targetFrk) {
      discoveredKeys.push(split.itemGroupRepeatKey);
    }
  }

  const candidates = sortRepeatKeys([
    DEFAULT_REPEAT_KEY,
    ...explicitKeys,
    ...discoveredKeys,
  ]).filter((k) => !retiredSet.has(k));

  if (candidates.length > 0) {
    return candidates;
  }

  // If every existing instance (including "1") was retired, allocate the next clean sequence key.
  return [
    allocateNextRepeatKey([
      DEFAULT_REPEAT_KEY,
      ...explicitKeys,
      ...discoveredKeys,
      ...retiredSet,
    ]),
  ];
}

/**
 * Resolves the currently selected repeat key for `query`, falling back to the first active instance.
 */
export function getActiveRepeatKey(
  study: StudyProtocol,
  state: EdcSimulationState | undefined,
  query: RepeatScopeQuery
): string {
  const activeList = listActiveRepeatKeys(study, state, query);
  const scopeKey = buildRepeatScopeKey(query);
  const selected = state?.activeRepeatKeys?.[scopeKey];
  if (selected) {
    const norm = normalizeRepeatKey(selected);
    if (activeList.includes(norm)) {
      return norm;
    }
  }
  return activeList[0] || DEFAULT_REPEAT_KEY;
}
