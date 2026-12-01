/**
 * Pure Part 11-style EDC simulation reducer and clinical runtime selectors.
 * Centralizes state hydration, role permissions, electronic Data Lock signatures,
 * signature revocations, source data verification (SDV), 3-tier validation,
 * and derived formula calculations without React effect loops.
 */

import {
  AuditTrailEntry,
  CRFField,
  CRFForm,
  EDCQuery,
  EdcFormSignatureStatus,
  EdcFormValidationResult,
  EdcRolePermissions,
  EdcSimulationAction,
  EdcSimulationActionInput,
  EdcSimulationState,
  EdcUserRole,
  ElectronicSignature,
  RepeatKeyInput,
  StudyProtocol,
  SubjectFormStatus,
} from "../types";
import { cloneDeep } from "../../utils";
import { resolveFormConditionalState } from "./conditional-logic";
import {
  answerSimulationQuery,
  cancelSimulationQuery,
  closeSimulationQuery,
  getEdcRoleActorLabel,
  raiseSimulationQuery,
  reopenSimulationQuery,
} from "./edc-query-lifecycle";
import { evaluateFormula, evaluateRule } from "./expression-evaluator";
import { isCdiscNullFlavor, validatePrecisionDate } from "./precision-date";
import {
  DEFAULT_REPEAT_KEY,
  allocateNextRepeatKey,
  buildRepeatScopeKey,
  buildSimulationCellKey,
  buildStudyFieldDirectory,
  collectFormFieldIds,
  isCellRepeatInstanceRetired,
  listActiveRepeatKeys,
  normalizeRepeatKey,
  splitSimulationCellKeyRepeat,
} from "./repeat-keys";
import { discoverSimulationSubjects } from "./simulation-records";

/**
 * Default simulated subject roster seeded when a study has no recorded subjects.
 */
export const DEFAULT_EDC_SUBJECTS: readonly string[] = [
  "001-101",
  "001-102",
  "001-103",
];

const BASELINE_SEED_SPECS: ReadonlyArray<{
  variableName: string;
  idPrefix: string;
  value: string | number;
}> = [
  { variableName: "BRTHYR", idPrefix: "f_brthyr", value: 1982 },
  { variableName: "AGE", idPrefix: "f_age", value: 44 },
  { variableName: "SEX", idPrefix: "f_sex", value: "M" },
  { variableName: "HEIGHT", idPrefix: "f_height", value: 178 },
  { variableName: "WEIGHT", idPrefix: "f_weight", value: 78 },
  { variableName: "SYSBP", idPrefix: "f_sysbp", value: 132 },
  { variableName: "DIABP", idPrefix: "f_diabp", value: 84 },
  { variableName: "PULSE", idPrefix: "f_pulse", value: 72 },
  { variableName: "TEMP", idPrefix: "f_temp", value: 36.8 },
];

function matchesStandardFieldPrefix(field: CRFField, prefix: string): boolean {
  const lowerId = field.id.toLowerCase();
  const lowerPrefix = prefix.toLowerCase();
  return lowerId === lowerPrefix || lowerId.startsWith(`${lowerPrefix}_`);
}

function isLogOrContinuousForm(form: CRFForm): boolean {
  const upperDomain = (form.domain || "").trim().toUpperCase();
  return (
    Boolean(form.isLogForm) || upperDomain === "AE" || upperDomain === "CM"
  );
}

/**
 * Pure 64-bit deterministic token generator producing lowercase hex suffixes (`[0-9a-f]{12}`).
 * Ensures reducing the same `(study, state, action)` twice produces deep-equal audit,
 * query, and `sim_` Data Lock signature records without wall-clock or PRNG entropy.
 */
function deterministicSimId(prefix: string, material: string): string {
  let h1 = 0xdeadbeef ^ material.length;
  let h2 = 0x41c6ce57 ^ material.length;
  for (let i = 0; i < material.length; i++) {
    const ch = material.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hex =
    (h2 >>> 0).toString(16).padStart(8, "0") +
    (h1 >>> 0).toString(16).padStart(8, "0");
  return `${prefix}${hex.slice(0, 12)}`;
}

function stateSequenceKey(state: EdcSimulationState): string {
  return `a${state.auditLog?.length ?? 0}:s${state.signatures?.length ?? 0}:q${state.queries?.length ?? 0}`;
}

/**
 * Stamps a caller-supplied ISO `timestamp` once onto an {@link EdcSimulationActionInput}
 * when omitted by UI callers, returning a strictly-typed {@link EdcSimulationAction}.
 */
export function stampEdcSimulationAction(
  action: EdcSimulationActionInput,
  timestamp: string
): EdcSimulationAction {
  switch (action.type) {
    case "ENROLL_SUBJECT":
    case "REPLACE_SIMULATION_STATE":
    case "SELECT_REPEAT_INSTANCE":
      return action;
    case "SEED_SIMULATION":
    case "UPDATE_FIELD_VALUE":
    case "TOGGLE_SDV":
    case "SAVE_FORM":
    case "ADD_REPEAT_INSTANCE":
    case "RETIRE_REPEAT_INSTANCE":
    case "LOCK_FORM":
    case "UNLOCK_FORM":
      return {
        ...action,
        timestamp: action.timestamp || timestamp,
      };
    case "RAISE_QUERY":
      return {
        type: "RAISE_QUERY",
        input: {
          ...action.input,
          timestamp: action.input.timestamp || timestamp,
        },
      };
    case "ANSWER_QUERY":
      return {
        type: "ANSWER_QUERY",
        input: {
          ...action.input,
          timestamp: action.input.timestamp || timestamp,
        },
      };
    case "CLOSE_QUERY":
      return {
        type: "CLOSE_QUERY",
        input: {
          ...action.input,
          timestamp: action.input.timestamp || timestamp,
        },
      };
    case "CANCEL_QUERY":
      return {
        type: "CANCEL_QUERY",
        input: {
          ...action.input,
          timestamp: action.input.timestamp || timestamp,
        },
      };
    case "REOPEN_QUERY":
      return {
        type: "REOPEN_QUERY",
        input: {
          ...action.input,
          timestamp: action.input.timestamp || timestamp,
        },
      };
  }
}

/**
 * Returns the forms scheduled for `visitId` plus continuous `AE` and `CM` log forms.
 * Falls back to all study forms only when the protocol defines no visits or when
 * none of the visit's assigned form IDs exist in `study.forms`.
 */
export function getScheduledFormsForVisit(
  study: StudyProtocol,
  visitId: string
): CRFForm[] {
  const forms = study.forms || [];
  if (forms.length === 0) return [];

  const visits = study.visits || [];
  if (visits.length === 0) return [...forms];

  const visit = visits.find((v) => v.id === visitId) || visits[0];
  if (!visit) return [...forms];

  const assignedSet = new Set(visit.assignedFormIds || []);
  const studyFormIdSet = new Set(forms.map((f) => f.id));
  const hasAnyValidAssignment = Array.from(assignedSet).some((id) =>
    studyFormIdSet.has(id)
  );
  const anyVisitHasValidAssignment = visits.some((v) =>
    (v.assignedFormIds || []).some((id) => studyFormIdSet.has(id))
  );

  // Synthetic unit-test studies sometimes spread a preset's visits while overriding `forms`.
  if (!hasAnyValidAssignment && !anyVisitHasValidAssignment) {
    return [...forms];
  }

  return forms.filter(
    (form) => assignedSet.has(form.id) || isLogOrContinuousForm(form)
  );
}

/**
 * Resolves lock and electronic signature status for a `(subjectId, visitId, formId)` tuple.
 */
export function getFormSignatureStatus(
  state: EdcSimulationState | undefined,
  subjectId: string,
  visitId: string,
  formId: string
): EdcFormSignatureStatus {
  const lockKey = `${subjectId}_${visitId}_${formId}`;
  const lockEntry = state?.lockedForms?.[lockKey];
  const matchingSignatures = (state?.signatures || []).filter(
    (sig) =>
      sig.subjectId === subjectId &&
      sig.visitId === visitId &&
      sig.formId === formId
  );
  const activeDataLockSignature = [...matchingSignatures]
    .reverse()
    .find((sig) => sig.meaning === "Data Lock");

  const isLocked =
    lockEntry !== undefined
      ? Boolean(lockEntry.locked)
      : Boolean(activeDataLockSignature);

  return {
    isLocked,
    lockedBy: lockEntry?.lockedBy || activeDataLockSignature?.signedBy,
    lockedAt: lockEntry?.timestamp || activeDataLockSignature?.timestamp,
    isSigned: matchingSignatures.length > 0,
    activeDataLockSignature,
    signatures: matchingSignatures,
  };
}

/**
 * Computes the Part 11 role capability matrix and inline read-only guidance banner.
 */
export function getEdcRolePermissions(
  role: EdcUserRole,
  options?: { isLocked?: boolean }
): EdcRolePermissions {
  const isLocked = Boolean(options?.isLocked);
  const actorLabel = getEdcRoleActorLabel(role);
  const canEditUnlockedFields =
    role === "Site Coordinator" || role === "Principal Investigator";
  const canEditActiveForm = canEditUnlockedFields && !isLocked;
  const canToggleSdv = role === "CRA Monitor" && !isLocked;
  const canLockAndSign = role === "Principal Investigator" && !isLocked;
  const canUnlockForm = role === "Principal Investigator" && isLocked;
  const canManageQueries = role === "CRA Monitor" || role === "Data Manager";
  const canRespondToQueries =
    role === "Site Coordinator" || role === "Principal Investigator";

  let readOnlyBanner: string | null = null;
  if (isLocked) {
    readOnlyBanner =
      role === "Principal Investigator"
        ? "This form is locked under a Data Lock signature. Select Unlock Form to record a Part 11 justification and revoke the signature before amending values."
        : "This form is locked by the Principal Investigator under a Data Lock signature. Field edits are read-only.";
  } else if (role === "CRA Monitor") {
    readOnlyBanner =
      "CRA Monitor role is read-only for clinical form values. Verify source records with SDV toggles or raise discrepancy queries.";
  } else if (role === "Data Manager") {
    readOnlyBanner =
      "Data Manager role is read-only for clinical form values and SDV. Review captured records or manage discrepancy queries.";
  }

  return {
    role,
    actorLabel,
    canEditUnlockedFields,
    canEditActiveForm,
    canToggleSdv,
    canLockAndSign,
    canUnlockForm,
    canManageQueries,
    canRespondToQueries,
    readOnlyBanner,
  };
}

/**
 * Collects all top-level fields and nested `repeatingColumns` defined on `form`.
 */
function flattenAllFormFields(form: CRFForm): CRFField[] {
  const result: CRFField[] = [];
  for (const section of form.sections || []) {
    for (const field of section.fields || []) {
      result.push(field);
      if (Array.isArray(field.repeatingColumns)) {
        for (const col of field.repeatingColumns) {
          if (col) result.push(col);
        }
      }
    }
  }
  return result;
}

/**
 * Builds the lookup map of field IDs, variable names, and cross-visit keys for a subject, visit,
 * and optional `(formRepeatKey, itemGroupRepeatKey)` instance.
 */
export function buildSubjectFieldValues(
  form: CRFForm | undefined,
  subjectId: string,
  visitId: string,
  formValues: Record<string, string | number | boolean | null>,
  formRepeatKey?: RepeatKeyInput,
  itemGroupRepeatKey?: RepeatKeyInput
): Record<string, string | number | boolean | null | undefined> {
  const vals: Record<string, string | number | boolean | null | undefined> = {};
  if (!form) return vals;

  const frk = normalizeRepeatKey(formRepeatKey);
  const igrk = normalizeRepeatKey(itemGroupRepeatKey);

  const subjectPrefix = `${subjectId}_`;
  for (const [rawKey, val] of Object.entries(formValues)) {
    const split = splitSimulationCellKeyRepeat(rawKey);
    if (!split.legacyCompositeKey.startsWith(subjectPrefix)) continue;
    const suffix = split.legacyCompositeKey.slice(subjectPrefix.length);
    if (
      split.formRepeatKey === DEFAULT_REPEAT_KEY &&
      split.itemGroupRepeatKey === DEFAULT_REPEAT_KEY
    ) {
      vals[suffix] = val;
    }
  }

  if (frk !== DEFAULT_REPEAT_KEY || igrk !== DEFAULT_REPEAT_KEY) {
    for (const [rawKey, val] of Object.entries(formValues)) {
      const split = splitSimulationCellKeyRepeat(rawKey);
      if (!split.legacyCompositeKey.startsWith(subjectPrefix)) continue;
      if (split.formRepeatKey !== frk) continue;
      const suffix = split.legacyCompositeKey.slice(subjectPrefix.length);
      if (split.itemGroupRepeatKey === DEFAULT_REPEAT_KEY) {
        vals[suffix] = val;
      }
    }
    if (igrk !== DEFAULT_REPEAT_KEY) {
      for (const [rawKey, val] of Object.entries(formValues)) {
        const split = splitSimulationCellKeyRepeat(rawKey);
        if (!split.legacyCompositeKey.startsWith(subjectPrefix)) continue;
        if (split.formRepeatKey === frk && split.itemGroupRepeatKey === igrk) {
          vals[split.legacyCompositeKey.slice(subjectPrefix.length)] = val;
        }
      }
    }
  }

  for (const section of form.sections || []) {
    for (const field of section.fields || []) {
      const exactKey = buildSimulationCellKey(
        subjectId,
        visitId,
        field.id,
        frk,
        igrk
      );
      const fallbackKey = buildSimulationCellKey(
        subjectId,
        visitId,
        field.id,
        frk,
        DEFAULT_REPEAT_KEY
      );
      const resolved =
        formValues[exactKey] !== undefined
          ? formValues[exactKey]
          : !section.isRepeating && igrk !== DEFAULT_REPEAT_KEY
            ? formValues[fallbackKey]
            : undefined;
      vals[field.id] = resolved;
      vals[field.variableName] = resolved;

      if (Array.isArray(field.repeatingColumns)) {
        for (const col of field.repeatingColumns) {
          if (!col) continue;
          const colKey = buildSimulationCellKey(
            subjectId,
            visitId,
            col.id,
            frk,
            igrk
          );
          vals[col.id] = formValues[colKey];
          vals[col.variableName] = formValues[colKey];
        }
      }
    }
  }

  return vals;
}

/**
 * Evaluates all `calculated` fields on `form` for `(subjectId, visitId)` across active repeat instances
 * and returns an updated `formValues` map containing deterministic derived values (such as rounded `BMI`).
 */
export function evaluateDerivedFormValues(
  form: CRFForm | undefined,
  subjectId: string,
  visitId: string,
  formValues: Record<string, string | number | boolean | null>,
  formRepeatKey?: RepeatKeyInput,
  itemGroupRepeatKey?: RepeatKeyInput
): Record<string, string | number | boolean | null> {
  if (!form) return { ...formValues };

  const allFields = flattenAllFormFields(form);
  const calculatedTargets: Array<{
    field: CRFField;
    isRepeatingItemGroup: boolean;
  }> = [];
  for (const section of form.sections || []) {
    for (const field of section.fields || []) {
      if (
        field.dataType === "calculated" &&
        Boolean(field.calculationFormula)
      ) {
        calculatedTargets.push({
          field,
          isRepeatingItemGroup: Boolean(section.isRepeating),
        });
      }
      for (const col of field.repeatingColumns || []) {
        if (col?.dataType === "calculated" && Boolean(col.calculationFormula)) {
          calculatedTargets.push({
            field: col,
            isRepeatingItemGroup: true,
          });
        }
      }
    }
  }

  if (calculatedTargets.length === 0) {
    return { ...formValues };
  }

  const formFieldIds = collectFormFieldIds(form);
  const subjectVisitPrefix = `${subjectId}_${visitId}_`;
  const targetFrk = normalizeRepeatKey(formRepeatKey);
  const targetIgrk = normalizeRepeatKey(itemGroupRepeatKey);

  const repeatTuples = new Map<string, { frk: string; igrk: string }>();
  repeatTuples.set(`${targetFrk}::${targetIgrk}`, {
    frk: targetFrk,
    igrk: targetIgrk,
  });

  for (const rawKey of Object.keys(formValues)) {
    const split = splitSimulationCellKeyRepeat(rawKey);
    if (!split.legacyCompositeKey.startsWith(subjectVisitPrefix)) continue;
    const fieldId = split.legacyCompositeKey.slice(subjectVisitPrefix.length);
    if (!formFieldIds.has(fieldId)) continue;
    repeatTuples.set(`${split.formRepeatKey}::${split.itemGroupRepeatKey}`, {
      frk: split.formRepeatKey,
      igrk: split.itemGroupRepeatKey,
    });
  }

  const nextFormValues = { ...formValues };
  for (const { frk, igrk } of repeatTuples.values()) {
    for (const { field, isRepeatingItemGroup } of calculatedTargets) {
      if (!field.calculationFormula) continue;
      if (!isRepeatingItemGroup && igrk !== DEFAULT_REPEAT_KEY) continue;
      const subjectVals = buildSubjectFieldValues(
        form,
        subjectId,
        visitId,
        nextFormValues,
        frk,
        igrk
      );
      const calculatedVal = evaluateFormula(
        field.calculationFormula,
        subjectVals,
        allFields
      );
      const key = buildSimulationCellKey(
        subjectId,
        visitId,
        field.id,
        frk,
        isRepeatingItemGroup ? igrk : DEFAULT_REPEAT_KEY
      );
      nextFormValues[key] = calculatedVal;
    }
  }

  return nextFormValues;
}

/**
 * Deterministically seeds or normalizes `EdcSimulationState` against actual `StudyProtocol` field IDs.
 * Maps stamped CDASH field IDs (such as `f_brthyr_1`, `f_age_2`, `f_sex_3`, and `VS` vitals)
 * and computes initial derived calculations without mutating partial or imported states.
 */
export function seedEdcSimulationState(
  study: StudyProtocol,
  existingState?: EdcSimulationState,
  timestamp = "2026-08-15T08:30:00Z"
): EdcSimulationState {
  if (existingState !== undefined) {
    const discovered = discoverSimulationSubjects(study, existingState);
    const fallbackSubjects = Array.from(
      new Set([...DEFAULT_EDC_SUBJECTS, ...discovered])
    );
    return {
      availableSubjects: existingState.availableSubjects
        ? [...existingState.availableSubjects]
        : fallbackSubjects,
      formValues: { ...(existingState.formValues || {}) },
      sdvMap: { ...(existingState.sdvMap || {}) },
      lockedForms: { ...(existingState.lockedForms || {}) },
      queries: [...(existingState.queries || [])],
      auditLog: [...(existingState.auditLog || [])],
      signatures: [...(existingState.signatures || [])],
      ...(existingState.repeatInstances &&
      Object.keys(existingState.repeatInstances).length > 0
        ? { repeatInstances: cloneDeep(existingState.repeatInstances) }
        : {}),
      ...(existingState.activeRepeatKeys &&
      Object.keys(existingState.activeRepeatKeys).length > 0
        ? { activeRepeatKeys: { ...existingState.activeRepeatKeys } }
        : {}),
      ...(existingState.retiredRepeatKeys &&
      Object.keys(existingState.retiredRepeatKeys).length > 0
        ? { retiredRepeatKeys: cloneDeep(existingState.retiredRepeatKeys) }
        : {}),
    };
  }

  const seedSubjectId = DEFAULT_EDC_SUBJECTS[0];
  const seedVisitId =
    study.visits?.find((v) => v.id === "v_screen")?.id ||
    study.visits?.[0]?.id ||
    "v_screen";

  let seededValues: Record<string, string | number | boolean | null> = {};
  const allFieldsWithForm = (study.forms || []).flatMap((form) =>
    (form.sections || []).flatMap((section) =>
      (section.fields || []).map((field) => ({ form, field }))
    )
  );

  for (const spec of BASELINE_SEED_SPECS) {
    const match = allFieldsWithForm.find(
      ({ field }) =>
        field.variableName.toUpperCase() === spec.variableName &&
        matchesStandardFieldPrefix(field, spec.idPrefix)
    );
    if (match) {
      seededValues[`${seedSubjectId}_${seedVisitId}_${match.field.id}`] =
        spec.value;
    }
  }

  for (const form of study.forms || []) {
    seededValues = evaluateDerivedFormValues(
      form,
      seedSubjectId,
      seedVisitId,
      seededValues
    );
  }

  const dmForm =
    (study.forms || []).find((f) => f.domain.toUpperCase() === "DM") ||
    study.forms?.[0];
  const brthyrField = dmForm?.sections
    ?.flatMap((s) => s.fields || [])
    .find(
      (f) =>
        f.variableName.toUpperCase() === "BRTHYR" ||
        matchesStandardFieldPrefix(f, "f_brthyr")
    );

  const initialAuditEntry: AuditTrailEntry = {
    id: "aud_init_1",
    timestamp,
    actionType: "FIELD_UPDATE",
    subjectId: seedSubjectId,
    formId: dmForm?.id || "form_dm",
    fieldId: brthyrField?.id || "f_brthyr",
    fieldName: brthyrField?.variableName || "BRTHYR",
    previousValue: null,
    newValue: 1982,
    changedBy: getEdcRoleActorLabel("Site Coordinator"),
    userRole: "Site Coordinator",
    reasonForChange: "Initial baseline data entry from hospital records",
  };

  return {
    availableSubjects: [...DEFAULT_EDC_SUBJECTS],
    formValues: seededValues,
    sdvMap: {},
    lockedForms: {},
    queries: [],
    auditLog: [initialAuditEntry],
    signatures: [],
  };
}

/**
 * Pure 3-tier form submission validator enforcing Hard Stop rules on missing required fields,
 * disallowed CDISC null flavors, out-of-range numbers, and invalid precision dates while
 * collecting deduplicatable Auto-Query tickets.
 */
export function validateEdcFormSubmission(
  study: StudyProtocol,
  form: CRFForm | undefined,
  subjectId: string,
  visitId: string,
  formValues: Record<string, string | number | boolean | null>,
  timestamp: string,
  repeatContext?: {
    formRepeatKey?: RepeatKeyInput;
    itemGroupRepeatKey?: RepeatKeyInput;
  }
): EdcFormValidationResult {
  if (!form) {
    return {
      isValid: true,
      errors: {},
      hardStops: [],
      autoQueries: [],
      queriesToRaise: [],
    };
  }

  const frk = normalizeRepeatKey(repeatContext?.formRepeatKey);
  const igrk = normalizeRepeatKey(repeatContext?.itemGroupRepeatKey);

  const effectiveValues = evaluateDerivedFormValues(
    form,
    subjectId,
    visitId,
    formValues,
    frk,
    igrk
  );
  const fields = flattenAllFormFields(form);
  const subjectVals = buildSubjectFieldValues(
    form,
    subjectId,
    visitId,
    effectiveValues,
    frk,
    igrk
  );
  const conditionalState = resolveFormConditionalState(
    fields,
    form.rules || [],
    subjectVals,
    visitId
  );

  const errors: Record<string, string> = {};
  const hardStops: string[] = [];
  const autoQueries: string[] = [];
  const queriesToRaise: EDCQuery[] = [];

  const checkSingleField = (
    field: CRFField,
    cellIgrk: string,
    overrideRequired?: boolean
  ) => {
    const fieldState = conditionalState.fields[field.id];
    if (fieldState && !fieldState.visible) return;

    const key = buildSimulationCellKey(
      subjectId,
      visitId,
      field.id,
      frk,
      cellIgrk
    );
    const val = effectiveValues[key];
    const hasNullFlavor = isCdiscNullFlavor(val);
    const isEmpty = val === null || val === undefined || val === "";
    const repeatSuffix =
      frk === DEFAULT_REPEAT_KEY && cellIgrk === DEFAULT_REPEAT_KEY
        ? ""
        : `|rk:${frk}:${cellIgrk}`;
    const queryRepeatMeta = {
      ...(frk !== DEFAULT_REPEAT_KEY ? { formRepeatKey: frk } : {}),
      ...(cellIgrk !== DEFAULT_REPEAT_KEY
        ? { itemGroupRepeatKey: cellIgrk }
        : {}),
    };

    // Enforce Hard Stop against disallowed CDISC null flavors when allowNullFlavor is not enabled
    if (hasNullFlavor && field.allowNullFlavor !== true) {
      const code = String(val).trim().toUpperCase();
      errors[field.id] =
        `Null flavor '${code}' is not permitted for '${field.variableName}' (Hard Stop).`;
      hardStops.push(field.variableName);
      return;
    }

    const isRuleRequired =
      overrideRequired ?? fieldState?.required ?? field.required;
    const isHardStop =
      field.requirementTier === "hard_stop" ||
      (!field.requirementTier && isRuleRequired);
    const isAutoQuery = field.requirementTier === "auto_query";

    if (isEmpty && !hasNullFlavor) {
      if (isHardStop) {
        errors[field.id] =
          `Mandatory variable '${field.variableName}' is missing (Hard Stop).`;
        hardStops.push(field.variableName);
      } else if (isAutoQuery) {
        autoQueries.push(field.variableName);
        queriesToRaise.push({
          id: deterministicSimId(
            "qry_",
            `auto_missing|${form.id}|${subjectId}|${visitId}|${field.id}${repeatSuffix}|${timestamp}`
          ),
          fieldId: field.id,
          fieldName: field.variableName,
          ruleId: `rule_auto_query_${field.id}`,
          formId: form.id,
          visitId,
          subjectId,
          ...queryRepeatMeta,
          status: "Open",
          severity: "warning",
          message: `Auto-Query: Required clinical variable '${field.variableName}' (${field.label}) is missing upon form submission.`,
          raisedBy: "3-Tier Missing Data Engine",
          raisedAt: timestamp,
        });
      }
    }

    if (
      !isEmpty &&
      !hasNullFlavor &&
      (field.dataType === "number" || field.dataType === "integer")
    ) {
      const num = Number(val);
      const belowMin = field.minValue !== undefined && num < field.minValue;
      const aboveMax = field.maxValue !== undefined && num > field.maxValue;
      if (Number.isFinite(num) && (belowMin || aboveMax)) {
        const expected =
          field.minValue !== undefined && field.maxValue !== undefined
            ? `between ${field.minValue} and ${field.maxValue}`
            : field.minValue !== undefined
              ? `at least ${field.minValue}`
              : `at most ${field.maxValue}`;
        const rangeMsg = `${field.variableName} is ${num}; expected ${expected}${field.unit ? ` ${field.unit}` : ""}.`;
        if (isHardStop) {
          errors[field.id] = `${rangeMsg} Correct it to save (Hard Stop).`;
          hardStops.push(field.variableName);
        } else {
          autoQueries.push(field.variableName);
          queriesToRaise.push({
            id: deterministicSimId(
              "qry_",
              `auto_range|${form.id}|${subjectId}|${visitId}|${field.id}${repeatSuffix}|${String(val)}|${timestamp}`
            ),
            fieldId: field.id,
            fieldName: field.variableName,
            ruleId: `rule_range_${field.id}`,
            formId: form.id,
            visitId,
            subjectId,
            ...queryRepeatMeta,
            status: "Open",
            severity: "warning",
            message: `Range check: ${rangeMsg} Please confirm or correct.`,
            raisedBy: "Range Check Engine",
            raisedAt: timestamp,
          });
        }
      }
    }

    if (
      !isEmpty &&
      !hasNullFlavor &&
      (field.dataType === "precision_date" ||
        field.dataType === "date" ||
        field.dataType === "partial_date")
    ) {
      const valRes = validatePrecisionDate(String(val), {
        allowPartial:
          field.allowPartial ??
          (field.dataType === "partial_date" ||
            field.dataType === "precision_date"),
        preventFutureDate: field.preventFutureDate,
        allowNullFlavor: field.allowNullFlavor,
        referenceTimestamp: timestamp,
      });
      if (!valRes.isValid) {
        errors[field.id] = valRes.error || "Date validation failed.";
        hardStops.push(field.variableName);
      }
    }
  };

  for (const section of form.sections || []) {
    const sectionIgrk = section.isRepeating ? igrk : DEFAULT_REPEAT_KEY;
    for (const field of section.fields || []) {
      if (field.dataType === "repeating_table") {
        for (const col of field.repeatingColumns || []) {
          if (!col) continue;
          checkSingleField(col, igrk);
        }
        continue;
      }
      checkSingleField(field, sectionIgrk);
    }
  }

  void study;

  return {
    isValid: hardStops.length === 0,
    errors,
    hardStops,
    autoQueries,
    queriesToRaise,
  };
}

/**
 * Computes longitudinal completion, lock, SDV, and open query counts for `(subjectId, visitId, formId)`.
 */
export function getSubjectFormStatus(
  study: StudyProtocol,
  state: EdcSimulationState | undefined,
  subjectId: string,
  visitId: string,
  formId: string
): SubjectFormStatus {
  const sigStatus = getFormSignatureStatus(state, subjectId, visitId, formId);
  const formDef = (study.forms || []).find((f) => f.id === formId);
  const formValues = formDef
    ? evaluateDerivedFormValues(
        formDef,
        subjectId,
        visitId,
        state?.formValues || {}
      )
    : state?.formValues || {};
  const sdvMap = state?.sdvMap || {};

  let hasValues = false;
  let expectedSdvTotal = 0;
  let sdvCount = 0;

  if (formDef) {
    const activeFormKeys = listActiveRepeatKeys(study, state, {
      scope: "form",
      subjectId,
      visitId,
      formId,
    });

    for (const frk of activeFormKeys) {
      for (const section of formDef.sections || []) {
        const activeSecKeys = section.isRepeating
          ? listActiveRepeatKeys(study, state, {
              scope: "section",
              subjectId,
              visitId,
              formId,
              formRepeatKey: frk,
              sectionId: section.id,
            })
          : [DEFAULT_REPEAT_KEY];

        for (const f of section.fields || []) {
          if (f.dataType === "repeating_table") {
            const activeTableKeys = listActiveRepeatKeys(study, state, {
              scope: "table",
              subjectId,
              visitId,
              formId,
              formRepeatKey: frk,
              tableFieldId: f.id,
            });
            for (const tKey of activeTableKeys) {
              for (const col of f.repeatingColumns || []) {
                if (!col) continue;
                expectedSdvTotal++;
                const cKey = buildSimulationCellKey(
                  subjectId,
                  visitId,
                  col.id,
                  frk,
                  tKey
                );
                if (
                  col.dataType !== "calculated" &&
                  formValues[cKey] !== undefined &&
                  formValues[cKey] !== null &&
                  formValues[cKey] !== ""
                ) {
                  hasValues = true;
                }
                if (sdvMap[cKey]?.verified) {
                  sdvCount++;
                }
              }
            }
            continue;
          }

          for (const igrk of activeSecKeys) {
            expectedSdvTotal++;
            const vKey = buildSimulationCellKey(
              subjectId,
              visitId,
              f.id,
              frk,
              igrk
            );
            if (
              f.dataType !== "calculated" &&
              formValues[vKey] !== undefined &&
              formValues[vKey] !== null &&
              formValues[vKey] !== ""
            ) {
              hasValues = true;
            }
            if (sdvMap[vKey]?.verified) {
              sdvCount++;
            }
          }
        }
      }
    }
  }

  const openQueriesCount = (state?.queries || []).filter((q) => {
    if (
      q.subjectId !== subjectId ||
      q.visitId !== visitId ||
      q.formId !== formId ||
      q.status !== "Open"
    ) {
      return false;
    }
    const qFrk = normalizeRepeatKey(q.formRepeatKey);
    const qIgrk = normalizeRepeatKey(q.itemGroupRepeatKey);
    return !isCellRepeatInstanceRetired(state, {
      subjectId,
      visitId,
      formId,
      formRepeatKey: qFrk,
      itemGroupRepeatKey: qIgrk,
    });
  }).length;

  const isSdvVerified = expectedSdvTotal > 0 && sdvCount >= expectedSdvTotal;

  return {
    subjectId,
    visitId,
    formId,
    isComplete: hasValues,
    isLocked: sigStatus.isLocked,
    isSdvVerified,
    openQueriesCount,
  };
}

function collectTriggeredRuleQueries(
  form: CRFForm,
  subjectId: string,
  visitId: string,
  formValues: Record<string, string | number | boolean | null>,
  existingQueries: EDCQuery[],
  timestamp: string,
  formRepeatKey?: RepeatKeyInput,
  itemGroupRepeatKey?: RepeatKeyInput
): EDCQuery[] {
  const frk = normalizeRepeatKey(formRepeatKey);
  const igrk = normalizeRepeatKey(itemGroupRepeatKey);
  const fields = flattenAllFormFields(form);
  const subjectVals = buildSubjectFieldValues(
    form,
    subjectId,
    visitId,
    formValues,
    frk,
    igrk
  );
  const nextQueries = [...existingQueries];
  const repeatSuffix =
    frk === DEFAULT_REPEAT_KEY && igrk === DEFAULT_REPEAT_KEY
      ? ""
      : `|rk:${frk}:${igrk}`;

  for (const rule of form.rules || []) {
    if (rule.actionType !== "raise_query") continue;
    const isTriggered = evaluateRule(rule, subjectVals, fields, visitId);
    if (!isTriggered) continue;

    const alreadyExists = nextQueries.some(
      (q) =>
        q.subjectId === subjectId &&
        q.visitId === visitId &&
        normalizeRepeatKey(q.formRepeatKey) === frk &&
        normalizeRepeatKey(q.itemGroupRepeatKey) === igrk &&
        q.ruleId === rule.id &&
        q.status !== "Cancelled"
    );
    if (alreadyExists) continue;

    const targetField = fields.find((f) => f.id === rule.targetFieldId);
    nextQueries.push({
      id: deterministicSimId(
        "qry_",
        `rule|${nextQueries.length}|${form.id}|${subjectId}|${visitId}|${rule.id}${repeatSuffix}|${timestamp}`
      ),
      fieldId: rule.targetFieldId,
      fieldName: targetField?.variableName || "FIELD",
      ruleId: rule.id,
      formId: form.id,
      visitId,
      subjectId,
      ...(frk !== DEFAULT_REPEAT_KEY ? { formRepeatKey: frk } : {}),
      ...(igrk !== DEFAULT_REPEAT_KEY ? { itemGroupRepeatKey: igrk } : {}),
      status: "Open",
      severity: rule.querySeverity || "warning",
      message: rule.queryMessage || `Edit check ${rule.name} failed.`,
      raisedBy: "CRF Studio Auto-Linter Engine",
      raisedAt: timestamp,
    });
  }

  return nextQueries;
}

/**
 * Pure Part 11-style reducer driving all `EdcSimulationState` transitions.
 */
export function reduceEdcSimulationState(
  study: StudyProtocol,
  state: EdcSimulationState | undefined,
  action: EdcSimulationAction
): EdcSimulationState {
  if (action.type === "REPLACE_SIMULATION_STATE") {
    return seedEdcSimulationState(study, cloneDeep(action.simulationState));
  }

  const base = seedEdcSimulationState(study, state);

  switch (action.type) {
    case "SEED_SIMULATION": {
      return state === undefined
        ? seedEdcSimulationState(study, undefined, action.timestamp)
        : base;
    }

    case "UPDATE_FIELD_VALUE": {
      const sigStatus = getFormSignatureStatus(
        base,
        action.subjectId,
        action.visitId,
        action.formId
      );
      const permissions = getEdcRolePermissions(action.role, {
        isLocked: sigStatus.isLocked,
      });
      if (!permissions.canEditActiveForm) {
        return base;
      }

      const fieldDirectory = buildStudyFieldDirectory(study);
      const dirEntry = fieldDirectory.get(action.fieldId);
      const form =
        (study.forms || []).find((f) => f.id === action.formId) ||
        dirEntry?.form;
      const field =
        dirEntry?.field ||
        form?.sections
          ?.flatMap((s) => s.fields || [])
          .find((f) => f.id === action.fieldId);

      const frk = normalizeRepeatKey(action.formRepeatKey);
      const igrk = normalizeRepeatKey(action.itemGroupRepeatKey);
      const key = buildSimulationCellKey(
        action.subjectId,
        action.visitId,
        action.fieldId,
        frk,
        igrk
      );
      const previousValue = base.formValues?.[key] ?? null;

      if (previousValue === action.value) {
        return base;
      }

      const ts = action.timestamp;
      const updatedValues = evaluateDerivedFormValues(
        form,
        action.subjectId,
        action.visitId,
        {
          ...(base.formValues || {}),
          [key]: action.value,
        },
        frk,
        igrk
      );

      const nextQueries = form
        ? collectTriggeredRuleQueries(
            form,
            action.subjectId,
            action.visitId,
            updatedValues,
            base.queries || [],
            ts,
            frk,
            igrk
          )
        : [...(base.queries || [])];

      const hasExistingNonEmpty =
        previousValue !== null &&
        previousValue !== undefined &&
        previousValue !== "";
      const resolvedReason =
        action.reasonForChange?.trim() ||
        (hasExistingNonEmpty
          ? "Transcription correction against source chart"
          : "Initial Entry");

      const repeatSuffix =
        frk === DEFAULT_REPEAT_KEY && igrk === DEFAULT_REPEAT_KEY
          ? ""
          : `|rk:${frk}:${igrk}`;

      const auditEntry: AuditTrailEntry = {
        id: deterministicSimId(
          "aud_",
          `${stateSequenceKey(base)}|FIELD_UPDATE|${action.subjectId}|${action.visitId}|${action.formId}|${action.fieldId}${repeatSuffix}|${String(action.value)}|${ts}`
        ),
        timestamp: ts,
        actionType: "FIELD_UPDATE",
        subjectId: action.subjectId,
        formId: action.formId,
        fieldId: action.fieldId,
        fieldName: field?.variableName || action.fieldId,
        ...(frk !== DEFAULT_REPEAT_KEY ? { formRepeatKey: frk } : {}),
        ...(igrk !== DEFAULT_REPEAT_KEY ? { itemGroupRepeatKey: igrk } : {}),
        previousValue,
        newValue: action.value,
        changedBy: permissions.actorLabel,
        userRole: action.role,
        reasonForChange: resolvedReason,
      };

      const subjects = base.availableSubjects || [];
      const availableSubjects = subjects.includes(action.subjectId)
        ? [...subjects]
        : [...subjects, action.subjectId];

      return {
        ...base,
        availableSubjects,
        formValues: updatedValues,
        queries: nextQueries,
        auditLog: [auditEntry, ...(base.auditLog || [])],
      };
    }

    case "TOGGLE_SDV": {
      const sigStatus = getFormSignatureStatus(
        base,
        action.subjectId,
        action.visitId,
        action.formId
      );
      const permissions = getEdcRolePermissions(action.role, {
        isLocked: sigStatus.isLocked,
      });
      if (!permissions.canToggleSdv) {
        return base;
      }

      const fieldDirectory = buildStudyFieldDirectory(study);
      const dirEntry = fieldDirectory.get(action.fieldId);
      const form =
        (study.forms || []).find((f) => f.id === action.formId) ||
        dirEntry?.form;
      const field =
        dirEntry?.field ||
        form?.sections
          ?.flatMap((s) => s.fields || [])
          .find((f) => f.id === action.fieldId);
      const fieldLabel =
        action.fieldName?.trim() || field?.variableName || action.fieldId;
      const frk = normalizeRepeatKey(action.formRepeatKey);
      const igrk = normalizeRepeatKey(action.itemGroupRepeatKey);
      const key = buildSimulationCellKey(
        action.subjectId,
        action.visitId,
        action.fieldId,
        frk,
        igrk
      );
      const isAlreadyVerified = Boolean(base.sdvMap?.[key]?.verified);
      const newVerified = !isAlreadyVerified;
      const ts = action.timestamp;
      const repeatSuffix =
        frk === DEFAULT_REPEAT_KEY && igrk === DEFAULT_REPEAT_KEY
          ? ""
          : `|rk:${frk}:${igrk}`;

      const auditEntry: AuditTrailEntry = {
        id: deterministicSimId(
          "aud_",
          `${stateSequenceKey(base)}|TOGGLE_SDV|${action.subjectId}|${action.visitId}|${action.formId}|${action.fieldId}${repeatSuffix}|${newVerified}|${ts}`
        ),
        timestamp: ts,
        actionType: newVerified ? "SDV_VERIFY" : "SDV_REVOKE",
        subjectId: action.subjectId,
        formId: action.formId,
        fieldId: action.fieldId,
        fieldName: fieldLabel,
        ...(frk !== DEFAULT_REPEAT_KEY ? { formRepeatKey: frk } : {}),
        ...(igrk !== DEFAULT_REPEAT_KEY ? { itemGroupRepeatKey: igrk } : {}),
        previousValue: isAlreadyVerified ? "SDV Verified" : "Unverified",
        newValue: newVerified ? "SDV Verified" : "Unverified",
        changedBy: permissions.actorLabel,
        userRole: action.role,
        reasonForChange: newVerified
          ? "Source Data Verification (SDV) against medical records completed"
          : "SDV verification revoked",
      };

      return {
        ...base,
        sdvMap: {
          ...(base.sdvMap || {}),
          [key]: {
            verified: newVerified,
            timestamp: ts,
            auditedBy: permissions.actorLabel,
          },
        },
        auditLog: [auditEntry, ...(base.auditLog || [])],
      };
    }

    case "ADD_REPEAT_INSTANCE": {
      const sigStatus = getFormSignatureStatus(
        base,
        action.subjectId,
        action.visitId,
        action.formId
      );
      const permissions = getEdcRolePermissions(action.role, {
        isLocked: sigStatus.isLocked,
      });
      if (!permissions.canEditActiveForm) {
        return base;
      }

      const form = (study.forms || []).find((f) => f.id === action.formId);
      const query = {
        scope: action.scope,
        subjectId: action.subjectId,
        visitId: action.visitId,
        formId: action.formId,
        formRepeatKey: action.formRepeatKey,
        sectionId: action.sectionId,
        tableFieldId: action.tableFieldId,
      };
      const activeKeys = listActiveRepeatKeys(study, base, query);

      if (action.scope === "section" && action.sectionId) {
        const sec = form?.sections?.find((s) => s.id === action.sectionId);
        if (
          sec?.repeatMax !== undefined &&
          sec.repeatMax > 0 &&
          activeKeys.length >= sec.repeatMax
        ) {
          return base;
        }
      }

      const scopeKey = buildRepeatScopeKey(query);
      const retiredList = base.retiredRepeatKeys?.[scopeKey] || [];
      const nextKey =
        action.repeatKey !== undefined
          ? normalizeRepeatKey(action.repeatKey)
          : allocateNextRepeatKey([...activeKeys, ...retiredList]);

      if (retiredList.includes(nextKey)) {
        return base;
      }

      const updatedList = Array.from(new Set([...activeKeys, nextKey]));
      const ts = action.timestamp;
      const frk =
        action.scope === "form"
          ? nextKey
          : normalizeRepeatKey(action.formRepeatKey);
      const igrk = action.scope === "form" ? DEFAULT_REPEAT_KEY : nextKey;
      const targetLabel =
        action.scope === "form"
          ? form?.domain || action.formId
          : action.scope === "section"
            ? form?.sections?.find((s) => s.id === action.sectionId)?.title ||
              action.sectionId ||
              action.formId
            : form?.sections
                ?.flatMap((s) => s.fields || [])
                .find((f) => f.id === action.tableFieldId)?.variableName ||
              action.tableFieldId ||
              action.formId;

      const auditEntry: AuditTrailEntry = {
        id: deterministicSimId(
          "aud_",
          `${stateSequenceKey(base)}|INSTANCE_ADD|${scopeKey}|${nextKey}|${ts}`
        ),
        timestamp: ts,
        actionType: "INSTANCE_ADD",
        targetId: action.tableFieldId || action.sectionId || action.formId,
        targetType:
          action.scope === "form"
            ? "form"
            : action.scope === "section"
              ? "section"
              : "field",
        subjectId: action.subjectId,
        formId: action.formId,
        fieldId: action.tableFieldId || action.sectionId || action.formId,
        fieldName: targetLabel,
        ...(frk !== DEFAULT_REPEAT_KEY ? { formRepeatKey: frk } : {}),
        ...(igrk !== DEFAULT_REPEAT_KEY ? { itemGroupRepeatKey: igrk } : {}),
        previousValue: null,
        newValue: nextKey,
        changedBy: permissions.actorLabel,
        userRole: action.role,
        reasonForChange: `Added ${action.scope} repeat instance #${nextKey}`,
      };

      const subjects = base.availableSubjects || [];
      const availableSubjects = subjects.includes(action.subjectId)
        ? [...subjects]
        : [...subjects, action.subjectId];

      return {
        ...base,
        availableSubjects,
        repeatInstances: {
          ...(base.repeatInstances || {}),
          [scopeKey]: updatedList,
        },
        activeRepeatKeys: {
          ...(base.activeRepeatKeys || {}),
          [scopeKey]: nextKey,
        },
        auditLog: [auditEntry, ...(base.auditLog || [])],
      };
    }

    case "SELECT_REPEAT_INSTANCE": {
      const query = {
        scope: action.scope,
        subjectId: action.subjectId,
        visitId: action.visitId,
        formId: action.formId,
        formRepeatKey: action.formRepeatKey,
        sectionId: action.sectionId,
        tableFieldId: action.tableFieldId,
      };
      const scopeKey = buildRepeatScopeKey(query);
      const targetKey = normalizeRepeatKey(action.repeatKey);
      if ((base.retiredRepeatKeys?.[scopeKey] || []).includes(targetKey)) {
        return base;
      }
      if (base.activeRepeatKeys?.[scopeKey] === targetKey) {
        return base;
      }

      return {
        ...base,
        activeRepeatKeys: {
          ...(base.activeRepeatKeys || {}),
          [scopeKey]: targetKey,
        },
      };
    }

    case "RETIRE_REPEAT_INSTANCE": {
      const sigStatus = getFormSignatureStatus(
        base,
        action.subjectId,
        action.visitId,
        action.formId
      );
      const permissions = getEdcRolePermissions(action.role, {
        isLocked: sigStatus.isLocked,
      });
      if (!permissions.canEditActiveForm) {
        return base;
      }

      const query = {
        scope: action.scope,
        subjectId: action.subjectId,
        visitId: action.visitId,
        formId: action.formId,
        formRepeatKey: action.formRepeatKey,
        sectionId: action.sectionId,
        tableFieldId: action.tableFieldId,
      };
      const scopeKey = buildRepeatScopeKey(query);
      const targetKey = normalizeRepeatKey(action.repeatKey);
      const prevRetired = base.retiredRepeatKeys?.[scopeKey] || [];
      if (prevRetired.includes(targetKey)) {
        return base;
      }

      const nextRetiredMap = {
        ...(base.retiredRepeatKeys || {}),
        [scopeKey]: [...prevRetired, targetKey],
      };
      const interimState: EdcSimulationState = {
        ...base,
        retiredRepeatKeys: nextRetiredMap,
      };
      const remainingActive = listActiveRepeatKeys(study, interimState, query);
      const nextActiveKey = remainingActive[0] || DEFAULT_REPEAT_KEY;

      const form = (study.forms || []).find((f) => f.id === action.formId);
      const frk =
        action.scope === "form"
          ? targetKey
          : normalizeRepeatKey(action.formRepeatKey);
      const igrk = action.scope === "form" ? DEFAULT_REPEAT_KEY : targetKey;
      const targetLabel =
        action.scope === "form"
          ? form?.domain || action.formId
          : action.scope === "section"
            ? form?.sections?.find((s) => s.id === action.sectionId)?.title ||
              action.sectionId ||
              action.formId
            : form?.sections
                ?.flatMap((s) => s.fields || [])
                .find((f) => f.id === action.tableFieldId)?.variableName ||
              action.tableFieldId ||
              action.formId;
      const ts = action.timestamp;

      const auditEntry: AuditTrailEntry = {
        id: deterministicSimId(
          "aud_",
          `${stateSequenceKey(base)}|INSTANCE_RETIRE|${scopeKey}|${targetKey}|${ts}`
        ),
        timestamp: ts,
        actionType: "INSTANCE_RETIRE",
        targetId: action.tableFieldId || action.sectionId || action.formId,
        targetType:
          action.scope === "form"
            ? "form"
            : action.scope === "section"
              ? "section"
              : "field",
        subjectId: action.subjectId,
        formId: action.formId,
        fieldId: action.tableFieldId || action.sectionId || action.formId,
        fieldName: targetLabel,
        ...(frk !== DEFAULT_REPEAT_KEY ? { formRepeatKey: frk } : {}),
        ...(igrk !== DEFAULT_REPEAT_KEY ? { itemGroupRepeatKey: igrk } : {}),
        previousValue: targetKey,
        newValue: "Retired",
        changedBy: permissions.actorLabel,
        userRole: action.role,
        reasonForChange:
          action.reasonForChange?.trim() ||
          `Retired ${action.scope} repeat instance #${targetKey}`,
      };

      return {
        ...base,
        repeatInstances: {
          ...(base.repeatInstances || {}),
          [scopeKey]: remainingActive,
        },
        activeRepeatKeys: {
          ...(base.activeRepeatKeys || {}),
          [scopeKey]: nextActiveKey,
        },
        retiredRepeatKeys: nextRetiredMap,
        auditLog: [auditEntry, ...(base.auditLog || [])],
      };
    }

    case "SAVE_FORM": {
      const form = (study.forms || []).find((f) => f.id === action.formId);
      if (!form) return base;
      const ts = action.timestamp;
      const frk = normalizeRepeatKey(action.formRepeatKey);
      const igrk = normalizeRepeatKey(action.itemGroupRepeatKey);
      const validation = validateEdcFormSubmission(
        study,
        form,
        action.subjectId,
        action.visitId,
        base.formValues || {},
        ts,
        { formRepeatKey: frk, itemGroupRepeatKey: igrk }
      );

      const updatedFormValues = evaluateDerivedFormValues(
        form,
        action.subjectId,
        action.visitId,
        base.formValues || {},
        frk,
        igrk
      );

      let nextQueries = [...(base.queries || [])];
      if (validation.queriesToRaise.length > 0) {
        const existingKeys = new Set(
          nextQueries
            .filter((q) => q.status !== "Cancelled")
            .map(
              (q) =>
                `${q.subjectId}_${q.visitId}_${normalizeRepeatKey(q.formRepeatKey)}_${normalizeRepeatKey(q.itemGroupRepeatKey)}_${q.fieldId}_${q.ruleId}`
            )
        );
        for (const q of validation.queriesToRaise) {
          const dedupKey = `${q.subjectId}_${q.visitId}_${normalizeRepeatKey(q.formRepeatKey)}_${normalizeRepeatKey(q.itemGroupRepeatKey)}_${q.fieldId}_${q.ruleId}`;
          if (!existingKeys.has(dedupKey)) {
            existingKeys.add(dedupKey);
            nextQueries.push(q);
          }
        }
      }

      nextQueries = collectTriggeredRuleQueries(
        form,
        action.subjectId,
        action.visitId,
        updatedFormValues,
        nextQueries,
        ts,
        frk,
        igrk
      );

      return {
        ...base,
        formValues: updatedFormValues,
        queries: nextQueries,
      };
    }

    case "ENROLL_SUBJECT": {
      const trimmed = action.subjectId.trim();
      if (!trimmed) return base;
      const existing = base.availableSubjects || [];
      if (existing.includes(trimmed)) return base;

      return {
        ...base,
        availableSubjects: [...existing, trimmed],
      };
    }

    case "LOCK_FORM": {
      const sigStatus = getFormSignatureStatus(
        base,
        action.subjectId,
        action.visitId,
        action.formId
      );
      const permissions = getEdcRolePermissions(action.role, {
        isLocked: sigStatus.isLocked,
      });
      if (!permissions.canLockAndSign) {
        return base;
      }

      const ts = action.timestamp;
      const seqKey = stateSequenceKey(base);
      const lockKey = `${action.subjectId}_${action.visitId}_${action.formId}`;
      const form = (study.forms || []).find((f) => f.id === action.formId);
      const digest =
        action.digest ||
        deterministicSimId("sim_", `${seqKey}|DIGEST|${lockKey}|${ts}`);

      const signature: ElectronicSignature = {
        id:
          action.signatureId ||
          deterministicSimId("sig_", `${seqKey}|SIG|${lockKey}|${ts}`),
        subjectId: action.subjectId,
        formId: action.formId,
        visitId: action.visitId,
        signedBy: permissions.actorLabel,
        userRole: "Principal Investigator",
        timestamp: ts,
        meaning: "Data Lock",
        digest,
      };

      const auditEntry: AuditTrailEntry = {
        id: deterministicSimId("aud_", `${seqKey}|FORM_LOCK|${lockKey}|${ts}`),
        timestamp: ts,
        actionType: "FORM_LOCK",
        targetId: action.formId,
        targetType: "form",
        subjectId: action.subjectId,
        formId: action.formId,
        fieldId: action.formId,
        fieldName: form?.domain || action.formId,
        previousValue: "Unlocked",
        newValue: "Locked & Signed",
        changedBy: permissions.actorLabel,
        userRole: "Principal Investigator",
        reasonForChange: `Data Lock electronic signature applied (${digest})`,
      };

      return {
        ...base,
        lockedForms: {
          ...(base.lockedForms || {}),
          [lockKey]: {
            locked: true,
            lockedBy: permissions.actorLabel,
            timestamp: ts,
          },
        },
        signatures: [...(base.signatures || []), signature],
        auditLog: [auditEntry, ...(base.auditLog || [])],
      };
    }

    case "UNLOCK_FORM": {
      const reason = action.reasonForChange.trim();
      if (!reason) {
        return base;
      }

      const sigStatus = getFormSignatureStatus(
        base,
        action.subjectId,
        action.visitId,
        action.formId
      );
      const permissions = getEdcRolePermissions(action.role, {
        isLocked: sigStatus.isLocked,
      });
      if (!permissions.canUnlockForm) {
        return base;
      }

      const ts = action.timestamp;
      const lockKey = `${action.subjectId}_${action.visitId}_${action.formId}`;
      const form = (study.forms || []).find((f) => f.id === action.formId);
      const revokedToken = sigStatus.activeDataLockSignature?.digest;

      // Remove active Data Lock signatures for this (subjectId, visitId, formId)
      const remainingSignatures = (base.signatures || []).filter(
        (sig) =>
          !(
            sig.subjectId === action.subjectId &&
            sig.visitId === action.visitId &&
            sig.formId === action.formId &&
            sig.meaning === "Data Lock"
          )
      );

      const auditEntry: AuditTrailEntry = {
        id: deterministicSimId(
          "aud_",
          `${stateSequenceKey(base)}|FORM_UNLOCK|${lockKey}|${reason}|${ts}`
        ),
        timestamp: ts,
        actionType: "FORM_UNLOCK",
        targetId: action.formId,
        targetType: "form",
        subjectId: action.subjectId,
        formId: action.formId,
        fieldId: action.formId,
        fieldName: form?.domain || action.formId,
        previousValue: revokedToken
          ? `Locked & Signed (${revokedToken})`
          : "Locked & Signed",
        newValue: "Unlocked",
        changedBy: permissions.actorLabel,
        userRole: "Principal Investigator",
        reasonForChange: reason,
      };

      return {
        ...base,
        lockedForms: {
          ...(base.lockedForms || {}),
          [lockKey]: {
            locked: false,
            lockedBy: permissions.actorLabel,
            timestamp: ts,
          },
        },
        signatures: remainingSignatures,
        auditLog: [auditEntry, ...(base.auditLog || [])],
      };
    }

    case "RAISE_QUERY": {
      const role = action.input.userRole as EdcUserRole;
      if (!getEdcRolePermissions(role).canManageQueries) {
        return base;
      }
      const seqKey = stateSequenceKey(base);
      const qFrk = normalizeRepeatKey(action.input.formRepeatKey);
      const qIgrk = normalizeRepeatKey(action.input.itemGroupRepeatKey);
      const qRepeatSuffix =
        qFrk === DEFAULT_REPEAT_KEY && qIgrk === DEFAULT_REPEAT_KEY
          ? ""
          : `|rk:${qFrk}:${qIgrk}`;
      const seedBase = `${seqKey}|RAISE_QUERY|${action.input.subjectId}|${action.input.visitId}|${action.input.formId}|${action.input.fieldId}${qRepeatSuffix}|${action.input.message}|${action.input.timestamp}`;
      return raiseSimulationQuery(
        base,
        {
          ...action.input,
          actor: action.input.actor?.trim() || getEdcRoleActorLabel(role),
        },
        study,
        {
          defaultQueryId: deterministicSimId("q_man_", seedBase),
          auditId: deterministicSimId("aud_q_", seedBase),
        }
      );
    }

    case "ANSWER_QUERY": {
      const role = action.input.userRole as EdcUserRole;
      if (!getEdcRolePermissions(role).canRespondToQueries) {
        return base;
      }
      const auditId = deterministicSimId(
        "aud_q_",
        `${stateSequenceKey(base)}|ANSWER_QUERY|${action.input.queryId}|${action.input.response}|${action.input.timestamp}`
      );
      return answerSimulationQuery(
        base,
        {
          ...action.input,
          actor: action.input.actor?.trim() || getEdcRoleActorLabel(role),
        },
        { auditId }
      );
    }

    case "CLOSE_QUERY": {
      const role = action.input.userRole as EdcUserRole;
      if (!getEdcRolePermissions(role).canManageQueries) {
        return base;
      }
      const auditId = deterministicSimId(
        "aud_q_",
        `${stateSequenceKey(base)}|CLOSE_QUERY|${action.input.queryId}|${action.input.resolutionReason ?? ""}|${action.input.timestamp}`
      );
      return closeSimulationQuery(
        base,
        {
          ...action.input,
          actor: action.input.actor?.trim() || getEdcRoleActorLabel(role),
        },
        { auditId }
      );
    }

    case "CANCEL_QUERY": {
      const role = action.input.userRole as EdcUserRole;
      if (!getEdcRolePermissions(role).canManageQueries) {
        return base;
      }
      const auditId = deterministicSimId(
        "aud_q_",
        `${stateSequenceKey(base)}|CANCEL_QUERY|${action.input.queryId}|${action.input.resolutionReason ?? ""}|${action.input.timestamp}`
      );
      return cancelSimulationQuery(
        base,
        {
          ...action.input,
          actor: action.input.actor?.trim() || getEdcRoleActorLabel(role),
        },
        { auditId }
      );
    }

    case "REOPEN_QUERY": {
      const role = action.input.userRole as EdcUserRole;
      if (!getEdcRolePermissions(role).canManageQueries) {
        return base;
      }
      const auditId = deterministicSimId(
        "aud_q_",
        `${stateSequenceKey(base)}|REOPEN_QUERY|${action.input.queryId}|${action.input.reason ?? ""}|${action.input.timestamp}`
      );
      return reopenSimulationQuery(
        base,
        {
          ...action.input,
          actor: action.input.actor?.trim() || getEdcRoleActorLabel(role),
        },
        { auditId }
      );
    }

    default:
      return base;
  }
}
