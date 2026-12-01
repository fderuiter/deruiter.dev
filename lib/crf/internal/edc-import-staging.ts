/**
 * Pure, clock-free clinical import staging and commit engine for CRF Studio.
 *
 * Computes cell-level field, Data Lock, simulated electronic signature, and SDV
 * diffs before mutating simulation state, reconciles foreign CDISC ODM-XML
 * schemas via Match Scheduled Forms or Replace Study Schema, enforces the
 * Part 11-style role capability matrix, and appends audit trail entries upon
 * authorized commit.
 */

import { cloneDeep, formatBytes } from "../../utils";
import type {
  AuditTrailEntry,
  ClinicalDataCsvKind,
  CommitStagedEdcImportInput,
  CommitStagedEdcImportResult,
  CRFField,
  CRFForm,
  EDCQuery,
  EdcImportRoleGate,
  EdcImportSchemaScope,
  EdcImportStagingPlan,
  EdcParsedImportPayload,
  EdcSimulationState,
  EdcStagedFieldDiff,
  EdcStagedLockDiff,
  EdcStagedSdvDiff,
  EdcStagedSignatureDiff,
  EdcUserRole,
  ElectronicSignature,
  StageEdcClinicalImportInput,
  StudyProtocol,
  StudyVisit,
} from "../types";
import {
  detectClinicalCsvKind,
  importClinicalCsvIntoSimulationState,
} from "./clinical-data-csv";
import {
  evaluateDerivedFormValues,
  getEdcRolePermissions,
  getScheduledFormsForVisit,
} from "./edc-simulation-engine";
import { importStudyFromCdiscOdmXml } from "./odm-xml-parser";
import { generateEngineId } from "./precision-date";
import {
  DEFAULT_REPEAT_KEY,
  buildSimulationCellKey,
  buildStudyFieldDirectory,
  splitSimulationCellKeyRepeat,
} from "./repeat-keys";
import { parseSimulationFormValues } from "./simulation-records";

/**
 * Maximum upload or pasted payload size staged on the main thread for
 * clinical EDC import review, in bytes (5 MB).
 */
export const MAX_EDC_IMPORT_FILE_SIZE_BYTES = 5 * 1024 * 1024;

/**
 * Formats a clear user-facing error message when an uploaded or pasted
 * clinical import exceeds {@link MAX_EDC_IMPORT_FILE_SIZE_BYTES}.
 */
export function formatEdcImportSizeLimitError(
  fileName: string,
  actualBytes: number,
  maxBytes: number = MAX_EDC_IMPORT_FILE_SIZE_BYTES
): string {
  const trimmedName = fileName.trim();
  const nameSegment = trimmedName ? `"${trimmedName}" ` : "";
  return `Import file ${nameSegment}(${formatBytes(actualBytes)}) exceeds the ${formatBytes(maxBytes)} clinical staging limit. Split or filter the ODM-XML or CSV payload before importing.`;
}

function measureEdcImportPayloadBytes(rawText: string): number {
  if (rawText.length > MAX_EDC_IMPORT_FILE_SIZE_BYTES) {
    return rawText.length;
  }
  if (
    rawText.length > Math.floor(MAX_EDC_IMPORT_FILE_SIZE_BYTES / 3) &&
    typeof TextEncoder !== "undefined"
  ) {
    return new TextEncoder().encode(rawText).byteLength;
  }
  return rawText.length;
}

/**
 * Returns true when `query` targets a visit or form that is not scheduled in
 * the active Schedule of Activities (`getScheduledFormsForVisit`).
 */
export function isUnscheduledEdcQuery(
  study: StudyProtocol,
  query: EDCQuery
): boolean {
  const visitExists = (study.visits || []).some((v) => v.id === query.visitId);
  if (!visitExists) return true;
  const scheduled = getScheduledFormsForVisit(study, query.visitId);
  return !scheduled.some((form) => form.id === query.formId);
}

/**
 * Parses an uploaded or pasted ODM-XML or RFC 4180 clinical CSV file without
 * mutating study or simulation state.
 */
export function parseEdcImportPayload(
  rawText: string,
  fileName: string,
  study: StudyProtocol,
  fallbackCsvKind?: ClinicalDataCsvKind,
  fileSizeBytes?: number
): EdcParsedImportPayload {
  if (
    typeof fileSizeBytes === "number" &&
    fileSizeBytes > MAX_EDC_IMPORT_FILE_SIZE_BYTES
  ) {
    throw new Error(formatEdcImportSizeLimitError(fileName, fileSizeBytes));
  }

  const measuredBytes = measureEdcImportPayloadBytes(rawText);
  if (measuredBytes > MAX_EDC_IMPORT_FILE_SIZE_BYTES) {
    throw new Error(formatEdcImportSizeLimitError(fileName, measuredBytes));
  }

  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error("Selected import file is empty.");
  }

  const lowerName = fileName.toLowerCase();
  const isXml =
    lowerName.endsWith(".xml") ||
    lowerName.endsWith(".odm") ||
    trimmed.startsWith("<");

  if (isXml) {
    const importedStudy = importStudyFromCdiscOdmXml(rawText);
    if (!importedStudy.simulationState) {
      throw new Error(
        "The selected ODM-XML file contains study metadata only (no ClinicalData block)."
      );
    }
    return {
      fileName,
      sourceFormat: "odm_xml",
      rawText,
      importedStudy,
    };
  }

  const detectedKind = detectClinicalCsvKind(rawText) || fallbackCsvKind;
  if (!detectedKind) {
    throw new Error(
      "Unrecognized Clinical Data CSV headers. Expected SNAPSHOT_RECORD_TYPE, SUBJECT_ID, QUERY_ID, or AUDIT_ID columns."
    );
  }

  return {
    fileName,
    sourceFormat: detectedKind,
    rawText,
  };
}

interface IndexedStudyLookup {
  visitById: Map<string, StudyVisit>;
  visitByAlias: Map<string, StudyVisit>;
  formById: Map<string, CRFForm>;
  formByDomain: Map<string, CRFForm>;
  fieldById: Map<string, { form: CRFForm; field: CRFField }>;
  fieldByFormAndVar: Map<string, { form: CRFForm; field: CRFField }>;
}

function buildStudyLookup(study: StudyProtocol): IndexedStudyLookup {
  const visitById = new Map<string, StudyVisit>();
  const visitByAlias = new Map<string, StudyVisit>();
  for (const visit of study.visits || []) {
    visitById.set(visit.id, visit);
    visitByAlias.set(visit.id.toUpperCase(), visit);
    if (visit.oid) visitByAlias.set(visit.oid.toUpperCase(), visit);
    visitByAlias.set(visit.name.toUpperCase(), visit);
  }

  const formById = new Map<string, CRFForm>();
  const formByDomain = new Map<string, CRFForm>();
  const fieldById = buildStudyFieldDirectory(study);
  const fieldByFormAndVar = new Map<
    string,
    { form: CRFForm; field: CRFField }
  >();

  for (const form of study.forms || []) {
    formById.set(form.id, form);
    if (form.domain && !formByDomain.has(form.domain.toUpperCase())) {
      formByDomain.set(form.domain.toUpperCase(), form);
    }
  }
  for (const entry of fieldById.values()) {
    const { form, field } = entry;
    if (field.variableName) {
      fieldByFormAndVar.set(
        `${form.id}::${field.variableName.toUpperCase()}`,
        entry
      );
    }
  }

  return {
    visitById,
    visitByAlias,
    formById,
    formByDomain,
    fieldById,
    fieldByFormAndVar,
  };
}

function detectForeignOdmSchema(
  currentStudy: StudyProtocol,
  importedStudy: StudyProtocol
): boolean {
  if (
    importedStudy.protocolNumber &&
    currentStudy.protocolNumber &&
    importedStudy.protocolNumber !== currentStudy.protocolNumber
  ) {
    return true;
  }

  const currentLookup = buildStudyLookup(currentStudy);
  for (const visit of importedStudy.visits || []) {
    if (!currentLookup.visitById.has(visit.id)) return true;
  }
  for (const form of importedStudy.forms || []) {
    if (!currentLookup.formById.has(form.id)) return true;
  }
  return [...buildStudyFieldDirectory(importedStudy).keys()].some(
    (fieldId) => !currentLookup.fieldById.has(fieldId)
  );
}

function splitLockKey(
  lockKey: string,
  study: StudyProtocol
): { subjectId: string; visitId: string; formId: string } | null {
  for (const form of study.forms || []) {
    if (!lockKey.endsWith(`_${form.id}`)) continue;
    const prefix = lockKey.slice(0, -(form.id.length + 1));
    for (const visit of study.visits || []) {
      if (!prefix.endsWith(`_${visit.id}`)) continue;
      const subjectId = prefix.slice(0, -(visit.id.length + 1));
      if (subjectId) {
        return { subjectId, visitId: visit.id, formId: form.id };
      }
    }
  }
  return null;
}

function normalizeComparableValue(
  val: string | number | boolean | null | undefined
): string | number | boolean | null {
  if (val === undefined || val === null || val === "") return null;
  return val;
}

function coerceValueForTargetField(
  val: string | number | boolean | null,
  field: CRFField
): string | number | boolean | null {
  if (val === null || val === undefined || val === "") return null;
  if (typeof val === "string") {
    if (
      field.dataType === "integer" ||
      field.dataType === "number" ||
      field.dataType === "calculated" ||
      field.dataType === "vas_scale" ||
      field.dataType === "nrs_scale"
    ) {
      const n = Number(val);
      if (Number.isFinite(n)) return n;
    } else if (
      field.dataType === "checkbox" &&
      (val === "true" || val === "false")
    ) {
      return val === "true";
    }
  }
  return val;
}

function reconcileOdmToMatchingForms(
  currentStudy: StudyProtocol,
  importedStudy: StudyProtocol
): { simulationState: EdcSimulationState; unmappedItemCount: number } {
  const incomingSim = importedStudy.simulationState || {};
  const currentLookup = buildStudyLookup(currentStudy);
  const importedLookup = buildStudyLookup(importedStudy);
  let unmappedItemCount = 0;

  const resolveTargetVisit = (
    sourceVisitId: string
  ): StudyVisit | undefined => {
    const direct = currentLookup.visitById.get(sourceVisitId);
    if (direct) return direct;
    const srcVisit = importedLookup.visitById.get(sourceVisitId);
    if (srcVisit) {
      return (
        (srcVisit.oid
          ? currentLookup.visitByAlias.get(srcVisit.oid.toUpperCase())
          : undefined) ||
        currentLookup.visitByAlias.get(srcVisit.name.toUpperCase()) ||
        currentLookup.visitByAlias.get(srcVisit.id.toUpperCase())
      );
    }
    return currentLookup.visitByAlias.get(sourceVisitId.toUpperCase());
  };

  const resolveTargetForm = (
    sourceFormId: string,
    targetVisitId: string
  ): CRFForm | undefined => {
    const srcForm = importedLookup.formById.get(sourceFormId);
    const candidate =
      currentLookup.formById.get(sourceFormId) ||
      (srcForm?.domain
        ? currentLookup.formByDomain.get(srcForm.domain.toUpperCase())
        : undefined);
    if (!candidate) return undefined;

    const scheduled = getScheduledFormsForVisit(currentStudy, targetVisitId);
    if (scheduled.length > 0 && !scheduled.some((f) => f.id === candidate.id)) {
      return undefined;
    }
    return candidate;
  };

  const parsedCells = parseSimulationFormValues(importedStudy, incomingSim);
  const mappedValues: Record<string, string | number | boolean | null> = {};
  const mappedSdv: NonNullable<EdcSimulationState["sdvMap"]> = {};

  for (const cell of parsedCells) {
    const targetVisit = resolveTargetVisit(cell.visitId);
    const srcFieldMeta = importedLookup.fieldById.get(cell.fieldId);
    const srcFormId = cell.formId || srcFieldMeta?.form.id || "";
    const targetForm =
      targetVisit && srcFormId
        ? resolveTargetForm(srcFormId, targetVisit.id)
        : undefined;

    if (!targetVisit || !targetForm) {
      unmappedItemCount += 1;
      continue;
    }

    const directField = currentLookup.fieldById.get(cell.fieldId);
    const matchedField =
      directField && directField.form.id === targetForm.id
        ? directField
        : srcFieldMeta?.field.variableName
          ? currentLookup.fieldByFormAndVar.get(
              `${targetForm.id}::${srcFieldMeta.field.variableName.toUpperCase()}`
            )
          : undefined;

    if (!matchedField) {
      unmappedItemCount += 1;
      continue;
    }

    const targetKey = buildSimulationCellKey(
      cell.subjectId,
      targetVisit.id,
      matchedField.field.id,
      cell.formRepeatKey,
      cell.itemGroupRepeatKey
    );
    mappedValues[targetKey] = coerceValueForTargetField(
      cell.value,
      matchedField.field
    );
    const sdv = incomingSim.sdvMap?.[cell.key];
    if (sdv?.verified) {
      mappedSdv[targetKey] = cloneDeep(sdv);
    }
  }

  const mappedLocks: NonNullable<EdcSimulationState["lockedForms"]> = {};
  for (const [lockKey, lock] of Object.entries(incomingSim.lockedForms || {})) {
    if (!lock?.locked) continue;
    const parts = splitLockKey(lockKey, importedStudy);
    if (!parts) {
      unmappedItemCount += 1;
      continue;
    }
    const targetVisit = resolveTargetVisit(parts.visitId);
    const targetForm = targetVisit
      ? resolveTargetForm(parts.formId, targetVisit.id)
      : undefined;
    if (!targetVisit || !targetForm) {
      unmappedItemCount += 1;
      continue;
    }
    mappedLocks[`${parts.subjectId}_${targetVisit.id}_${targetForm.id}`] =
      cloneDeep(lock);
  }

  const mappedSignatures: ElectronicSignature[] = [];
  for (const sig of incomingSim.signatures || []) {
    const targetVisit = resolveTargetVisit(sig.visitId);
    const targetForm = targetVisit
      ? resolveTargetForm(sig.formId, targetVisit.id)
      : undefined;
    if (!targetVisit || !targetForm) {
      unmappedItemCount += 1;
      continue;
    }
    mappedSignatures.push({
      ...cloneDeep(sig),
      visitId: targetVisit.id,
      formId: targetForm.id,
    });
  }

  const mappedQueries: EDCQuery[] = [];
  for (const q of incomingSim.queries || []) {
    const targetVisit = resolveTargetVisit(q.visitId);
    const targetForm = targetVisit
      ? resolveTargetForm(q.formId, targetVisit.id)
      : undefined;
    if (!targetVisit || !targetForm) {
      unmappedItemCount += 1;
      continue;
    }
    const srcFieldMeta = importedLookup.fieldById.get(q.fieldId);
    const directField = currentLookup.fieldById.get(q.fieldId);
    const matchedField =
      directField && directField.form.id === targetForm.id
        ? directField
        : srcFieldMeta?.field.variableName
          ? currentLookup.fieldByFormAndVar.get(
              `${targetForm.id}::${srcFieldMeta.field.variableName.toUpperCase()}`
            )
          : currentLookup.fieldByFormAndVar.get(
              `${targetForm.id}::${q.fieldName.toUpperCase()}`
            );
    mappedQueries.push({
      ...cloneDeep(q),
      visitId: targetVisit.id,
      formId: targetForm.id,
      fieldId: matchedField?.field.id || q.fieldId,
      fieldName: matchedField?.field.variableName || q.fieldName,
    });
  }

  const mappedAudits: AuditTrailEntry[] = (incomingSim.auditLog || []).map(
    (a) => cloneDeep(a)
  );

  return {
    simulationState: {
      availableSubjects: [...(incomingSim.availableSubjects || [])],
      formValues: mappedValues,
      sdvMap: mappedSdv,
      lockedForms: mappedLocks,
      signatures: mappedSignatures,
      queries: mappedQueries,
      auditLog: mappedAudits,
    },
    unmappedItemCount,
  };
}

function evaluateImportRoleGate(params: {
  role: EdcUserRole;
  sourceFormat: EdcParsedImportPayload["sourceFormat"];
  schemaScope: EdcImportSchemaScope;
  fieldDiffCount: number;
  lockDiffCount: number;
  signatureDiffCount: number;
  sdvDiffCount: number;
  lockedConflictCount: number;
}): EdcImportRoleGate {
  const {
    role,
    sourceFormat,
    schemaScope,
    fieldDiffCount,
    lockDiffCount,
    signatureDiffCount,
    sdvDiffCount,
    lockedConflictCount,
  } = params;

  const unlockedPerms = getEdcRolePermissions(role, { isLocked: false });
  const lockedPerms = getEdcRolePermissions(role, { isLocked: true });

  if (lockedConflictCount > 0) {
    if (!lockedPerms.canUnlockForm) {
      return {
        role,
        actorLabel: unlockedPerms.actorLabel,
        allowed: false,
        requiresUnlockConfirmation: true,
        lockedConflictCount,
        blockingReason: `${role} cannot unlock or overwrite forms sealed under a Data Lock signature. Switch to Principal Investigator to confirm lock revocation and record an audit reason.`,
      };
    }
    return {
      role,
      actorLabel: unlockedPerms.actorLabel,
      allowed: true,
      requiresUnlockConfirmation: true,
      lockedConflictCount,
      blockingReason: null,
    };
  }

  if (
    schemaScope === "replace_schema" ||
    lockDiffCount > 0 ||
    signatureDiffCount > 0
  ) {
    if (!unlockedPerms.canLockAndSign) {
      return {
        role,
        actorLabel: unlockedPerms.actorLabel,
        allowed: false,
        requiresUnlockConfirmation: false,
        lockedConflictCount: 0,
        blockingReason: `${role} cannot modify form Data Lock states, electronic signatures, or study schema definitions. Switch to Principal Investigator to commit this import.`,
      };
    }
  }

  if (
    fieldDiffCount > 0 ||
    sourceFormat === "odm_xml" ||
    sourceFormat === "snapshot" ||
    sourceFormat === "subjects"
  ) {
    if (!unlockedPerms.canEditUnlockedFields) {
      if (
        sourceFormat !== "odm_xml" &&
        sourceFormat !== "snapshot" &&
        fieldDiffCount === 0 &&
        sdvDiffCount > 0 &&
        unlockedPerms.canToggleSdv
      ) {
        return {
          role,
          actorLabel: unlockedPerms.actorLabel,
          allowed: true,
          requiresUnlockConfirmation: false,
          lockedConflictCount: 0,
          blockingReason: null,
        };
      }
      return {
        role,
        actorLabel: unlockedPerms.actorLabel,
        allowed: false,
        requiresUnlockConfirmation: false,
        lockedConflictCount: 0,
        blockingReason:
          unlockedPerms.readOnlyBanner ||
          `${role} is read-only for clinical form values and cannot commit clinical subject imports.`,
      };
    }
  }

  if (
    sourceFormat === "queries" &&
    !unlockedPerms.canManageQueries &&
    role !== "Principal Investigator"
  ) {
    return {
      role,
      actorLabel: unlockedPerms.actorLabel,
      allowed: false,
      requiresUnlockConfirmation: false,
      lockedConflictCount: 0,
      blockingReason: `${role} cannot import discrepancy query datasets. Switch to CRA Monitor, Data Manager, or Principal Investigator.`,
    };
  }

  if (sourceFormat === "audits" && role !== "Principal Investigator") {
    return {
      role,
      actorLabel: unlockedPerms.actorLabel,
      allowed: false,
      requiresUnlockConfirmation: false,
      lockedConflictCount: 0,
      blockingReason: `${role} cannot overwrite or merge external audit trail datasets. Switch to Principal Investigator.`,
    };
  }

  return {
    role,
    actorLabel: unlockedPerms.actorLabel,
    allowed: true,
    requiresUnlockConfirmation: false,
    lockedConflictCount: 0,
    blockingReason: null,
  };
}

/**
 * Computes a pure, deterministic `EdcImportStagingPlan` comparing the active
 * simulation state against an incoming ODM-XML or RFC 4180 CSV payload.
 */
export function stageEdcClinicalImport(
  input: StageEdcClinicalImportInput
): EdcImportStagingPlan {
  const { study, payload, role } = input;
  const currentSim: EdcSimulationState = input.currentSimulationState ??
    study.simulationState ?? {
      availableSubjects: [],
      formValues: {},
      sdvMap: {},
      lockedForms: {},
      signatures: [],
      queries: [],
      auditLog: [],
    };

  const schemaScope: EdcImportSchemaScope =
    payload.sourceFormat === "odm_xml"
      ? input.schemaScope || "match_forms"
      : "match_forms";

  let targetStudy: StudyProtocol = study;
  let candidateSim: EdcSimulationState;
  let hasForeignSchema = false;
  let unmappedItemCount = 0;

  if (payload.sourceFormat === "odm_xml" && payload.importedStudy) {
    hasForeignSchema = detectForeignOdmSchema(study, payload.importedStudy);
    if (schemaScope === "replace_schema") {
      targetStudy = cloneDeep(payload.importedStudy);
      candidateSim = cloneDeep(
        payload.importedStudy.simulationState || {
          availableSubjects: [],
          formValues: {},
          sdvMap: {},
          lockedForms: {},
          signatures: [],
          queries: [],
          auditLog: [],
        }
      );
    } else {
      const reconciled = reconcileOdmToMatchingForms(
        study,
        payload.importedStudy
      );
      candidateSim = reconciled.simulationState;
      unmappedItemCount = reconciled.unmappedItemCount;
    }
  } else {
    const csvKind =
      payload.sourceFormat === "odm_xml" ? "subjects" : payload.sourceFormat;
    const imported = importClinicalCsvIntoSimulationState(
      payload.rawText,
      study,
      currentSim,
      csvKind
    );
    candidateSim = imported.simulationState;
  }

  const currentLookup = buildStudyLookup(study);
  const targetLookup = buildStudyLookup(targetStudy);

  const currentCells = parseSimulationFormValues(study, currentSim);
  const incomingCells = parseSimulationFormValues(targetStudy, candidateSim);
  const currentCellMap = new Map(currentCells.map((c) => [c.key, c]));
  const incomingCellMap = new Map(incomingCells.map((c) => [c.key, c]));
  const allCellKeys = new Set<string>([
    ...currentCellMap.keys(),
    ...incomingCellMap.keys(),
  ]);

  const currentLockedForms = currentSim.lockedForms || {};
  const nextLockedForms: NonNullable<EdcSimulationState["lockedForms"]> = {
    ...(candidateSim.lockedForms || {}),
  };
  let nextSignatures: ElectronicSignature[] = [
    ...(candidateSim.signatures || []),
  ];

  const fieldDiffs: EdcStagedFieldDiff[] = [];
  const amendedWhileLockedKeys = new Set<string>();

  for (const key of allCellKeys) {
    const prevCell = currentCellMap.get(key);
    const nextCell = incomingCellMap.get(key);
    const prevVal = normalizeComparableValue(prevCell?.value);
    const nextVal = normalizeComparableValue(nextCell?.value);
    if (prevVal === nextVal) continue;

    const subjectId = nextCell?.subjectId || prevCell?.subjectId || "";
    const visitId = nextCell?.visitId || prevCell?.visitId || "";
    const fieldId = nextCell?.fieldId || prevCell?.fieldId || "";
    const fieldMeta =
      targetLookup.fieldById.get(fieldId) ||
      currentLookup.fieldById.get(fieldId);
    const formId =
      nextCell?.formId || prevCell?.formId || fieldMeta?.form.id || "";
    const visit =
      targetLookup.visitById.get(visitId) ||
      currentLookup.visitById.get(visitId);
    const lockKey = formId ? `${subjectId}_${visitId}_${formId}` : "";
    const isTargetFormLocked = Boolean(
      lockKey && currentLockedForms[lockKey]?.locked
    );

    if (isTargetFormLocked && lockKey) {
      amendedWhileLockedKeys.add(lockKey);
    }

    fieldDiffs.push({
      key,
      subjectId,
      visitId,
      visitName: visit?.name || visitId,
      formId,
      formDomain: fieldMeta?.form.domain || "CRF",
      formName: fieldMeta?.form.name || formId || "Clinical Form",
      fieldId,
      formRepeatKey:
        nextCell?.formRepeatKey ??
        prevCell?.formRepeatKey ??
        DEFAULT_REPEAT_KEY,
      itemGroupRepeatKey:
        nextCell?.itemGroupRepeatKey ??
        prevCell?.itemGroupRepeatKey ??
        DEFAULT_REPEAT_KEY,
      variableName: fieldMeta?.field.variableName || fieldId,
      fieldLabel: fieldMeta?.field.label || fieldId,
      previousValue: prevVal,
      newValue: nextVal,
      isTargetFormLocked,
    });
  }

  // Amending values on a currently locked form revokes its existing lock & Data Lock signature unless explicitly re-signed by a new signature
  const currentSigById = new Map(
    (currentSim.signatures || []).map((s) => [s.id, s])
  );
  for (const lockKey of amendedWhileLockedKeys) {
    const parts =
      splitLockKey(lockKey, study) || splitLockKey(lockKey, targetStudy);
    const hasFreshReplacementSig =
      parts &&
      nextSignatures.some(
        (sig) =>
          sig.meaning === "Data Lock" &&
          sig.subjectId === parts.subjectId &&
          sig.visitId === parts.visitId &&
          sig.formId === parts.formId &&
          (!currentSigById.has(sig.id) ||
            currentSigById.get(sig.id)?.digest !== sig.digest)
      );
    if (!hasFreshReplacementSig) {
      delete nextLockedForms[lockKey];
      if (parts) {
        nextSignatures = nextSignatures.filter(
          (sig) =>
            !(
              sig.meaning === "Data Lock" &&
              sig.subjectId === parts.subjectId &&
              sig.visitId === parts.visitId &&
              sig.formId === parts.formId
            )
        );
      }
    }
  }

  const allLockKeys = new Set<string>([
    ...Object.keys(currentLockedForms),
    ...Object.keys(nextLockedForms),
    ...amendedWhileLockedKeys,
  ]);
  const lockDiffs: EdcStagedLockDiff[] = [];
  const lockedConflictForms: EdcImportStagingPlan["lockedConflictForms"] = [];

  for (const lockKey of allLockKeys) {
    const prevLock = currentLockedForms[lockKey];
    const nextLock = nextLockedForms[lockKey];
    const prevLocked = Boolean(prevLock?.locked);
    const nextLocked = Boolean(nextLock?.locked);
    const wasAmended = amendedWhileLockedKeys.has(lockKey);

    if (prevLocked === nextLocked && !wasAmended) continue;

    const parts =
      splitLockKey(lockKey, targetStudy) || splitLockKey(lockKey, study);
    const subjectId = parts?.subjectId || "";
    const visitId = parts?.visitId || "";
    const formId = parts?.formId || lockKey;
    const visit =
      targetLookup.visitById.get(visitId) ||
      currentLookup.visitById.get(visitId);
    const form =
      targetLookup.formById.get(formId) || currentLookup.formById.get(formId);

    const reason: EdcStagedLockDiff["reason"] = wasAmended
      ? "amended_while_locked"
      : prevLocked && !nextLocked
        ? "unlocked_by_import"
        : "locked_by_import";

    lockDiffs.push({
      lockKey,
      subjectId,
      visitId,
      visitName: visit?.name || visitId,
      formId,
      formDomain: form?.domain || "CRF",
      formName: form?.name || formId,
      previousLocked: prevLocked,
      previousLockedBy: prevLock?.lockedBy,
      newLocked: nextLocked,
      newLockedBy: nextLock?.lockedBy,
      reason,
    });

    if (prevLocked && (!nextLocked || wasAmended)) {
      lockedConflictForms.push({
        lockKey,
        subjectId,
        visitId,
        visitName: visit?.name || visitId,
        formId,
        formDomain: form?.domain || "CRF",
        formName: form?.name || formId,
        lockedBy: prevLock?.lockedBy,
      });
    }
  }

  // Compute signature diffs keyed by `${subjectId}::${visitId}::${formId}::${meaning}`
  const sigSlotKey = (s: ElectronicSignature) =>
    `${s.subjectId}::${s.visitId}::${s.formId}::${s.meaning}`;
  const prevSigMap = new Map<string, ElectronicSignature>();
  for (const sig of currentSim.signatures || []) {
    prevSigMap.set(sigSlotKey(sig), sig);
  }
  const nextSigMap = new Map<string, ElectronicSignature>();
  for (const sig of nextSignatures) {
    nextSigMap.set(sigSlotKey(sig), sig);
  }
  const allSigSlots = new Set<string>([
    ...prevSigMap.keys(),
    ...nextSigMap.keys(),
  ]);
  const signatureDiffs: EdcStagedSignatureDiff[] = [];

  for (const slot of allSigSlots) {
    const prevSig = prevSigMap.get(slot);
    const nextSig = nextSigMap.get(slot);
    if (prevSig?.digest === nextSig?.digest) continue;

    const ref = nextSig || prevSig!;
    const visit =
      targetLookup.visitById.get(ref.visitId) ||
      currentLookup.visitById.get(ref.visitId);
    const form =
      targetLookup.formById.get(ref.formId) ||
      currentLookup.formById.get(ref.formId);

    signatureDiffs.push({
      id: ref.id,
      subjectId: ref.subjectId,
      visitId: ref.visitId,
      visitName: visit?.name || ref.visitId,
      formId: ref.formId,
      formDomain: form?.domain || "CRF",
      formName: form?.name || ref.formId,
      previousDigest: prevSig?.digest ?? null,
      previousSignedBy: prevSig?.signedBy,
      newDigest: nextSig?.digest ?? null,
      newSignedBy: nextSig?.signedBy,
      transition: !prevSig ? "added" : !nextSig ? "revoked" : "replaced",
    });
  }

  // Compute SDV diffs
  const prevSdvMap = currentSim.sdvMap || {};
  const nextSdvMap = candidateSim.sdvMap || {};
  const allSdvKeys = new Set<string>([
    ...Object.keys(prevSdvMap),
    ...Object.keys(nextSdvMap),
  ]);
  const sdvDiffs: EdcStagedSdvDiff[] = [];
  for (const cellKey of allSdvKeys) {
    const prevVer = Boolean(prevSdvMap[cellKey]?.verified);
    const nextVer = Boolean(nextSdvMap[cellKey]?.verified);
    if (prevVer === nextVer) continue;
    const cell = incomingCellMap.get(cellKey) || currentCellMap.get(cellKey);
    const { formRepeatKey, itemGroupRepeatKey } =
      splitSimulationCellKeyRepeat(cellKey);
    const fieldMeta = cell
      ? targetLookup.fieldById.get(cell.fieldId) ||
        currentLookup.fieldById.get(cell.fieldId)
      : undefined;
    const visit = cell
      ? targetLookup.visitById.get(cell.visitId) ||
        currentLookup.visitById.get(cell.visitId)
      : undefined;
    sdvDiffs.push({
      cellKey,
      formRepeatKey,
      itemGroupRepeatKey,
      subjectId: cell?.subjectId || "",
      visitId: cell?.visitId || "",
      visitName: visit?.name || cell?.visitId || "",
      formId: fieldMeta?.form.id || cell?.formId || "",
      formDomain: fieldMeta?.form.domain || "CRF",
      variableName: fieldMeta?.field.variableName || cell?.fieldId || cellKey,
      previousVerified: prevVer,
      newVerified: nextVer,
    });
  }

  const prevQueryIds = new Set((currentSim.queries || []).map((q) => q.id));
  const addedQueryCount = (candidateSim.queries || []).filter(
    (q) => !prevQueryIds.has(q.id)
  ).length;

  const prevAuditIds = new Set((currentSim.auditLog || []).map((a) => a.id));
  const addedAuditCount = (candidateSim.auditLog || []).filter(
    (a) => !prevAuditIds.has(a.id)
  ).length;

  const stagedSimulationState: EdcSimulationState = {
    ...candidateSim,
    lockedForms: nextLockedForms,
    signatures: nextSignatures,
  };

  const roleGate = evaluateImportRoleGate({
    role,
    sourceFormat: payload.sourceFormat,
    schemaScope,
    fieldDiffCount: fieldDiffs.length,
    lockDiffCount: lockDiffs.length,
    signatureDiffCount: signatureDiffs.length,
    sdvDiffCount: sdvDiffs.length,
    lockedConflictCount: lockedConflictForms.length,
  });

  return {
    fileName: payload.fileName,
    sourceFormat: payload.sourceFormat,
    schemaScope,
    supportsSchemaScopeToggle: Boolean(
      payload.sourceFormat === "odm_xml" && payload.importedStudy
    ),
    hasForeignSchema,
    unmappedItemCount,
    incomingSubjectCount: stagedSimulationState.availableSubjects?.length ?? 0,
    incomingSignatureCount: stagedSimulationState.signatures?.length ?? 0,
    incomingQueryCount: stagedSimulationState.queries?.length ?? 0,
    incomingAuditCount: stagedSimulationState.auditLog?.length ?? 0,
    addedQueryCount,
    addedAuditCount,
    fieldDiffs,
    lockDiffs,
    signatureDiffs,
    sdvDiffs,
    lockedConflictForms,
    roleGate,
    targetStudy,
    stagedSimulationState,
  };
}

/**
 * Validates role permissions, Principal Investigator unlock confirmation, and
 * audit justification, then commits a staged clinical import and appends
 * per-field and lock-revocation `AuditTrailEntry` rows.
 */
export function commitStagedEdcImport(
  input: CommitStagedEdcImportInput
): CommitStagedEdcImportResult {
  const { plan, role, timestamp } = input;
  const trimmedReason = input.reasonForChange.trim();
  if (!trimmedReason) {
    throw new Error(
      "A non-empty audit justification is required before committing a staged clinical import."
    );
  }

  const freshGate = evaluateImportRoleGate({
    role,
    sourceFormat: plan.sourceFormat,
    schemaScope: plan.schemaScope,
    fieldDiffCount: plan.fieldDiffs.length,
    lockDiffCount: plan.lockDiffs.length,
    signatureDiffCount: plan.signatureDiffs.length,
    sdvDiffCount: plan.sdvDiffs.length,
    lockedConflictCount: plan.lockedConflictForms.length,
  });

  if (!freshGate.allowed) {
    throw new Error(
      freshGate.blockingReason ||
        `Role '${role}' is not authorized to commit this staged import.`
    );
  }

  if (freshGate.requiresUnlockConfirmation && !input.confirmUnlock) {
    throw new Error(
      "Principal Investigator confirmation is required to revoke active Data Lock signatures before committing this import."
    );
  }

  const actorName = input.actorName?.trim() || freshGate.actorLabel;
  const nextSim: EdcSimulationState = cloneDeep(plan.stagedSimulationState);
  let nextValues: Record<string, string | number | boolean | null> = {
    ...(nextSim.formValues || {}),
  };

  for (const subjectId of nextSim.availableSubjects || []) {
    for (const visit of plan.targetStudy.visits || []) {
      for (const form of plan.targetStudy.forms || []) {
        nextValues = evaluateDerivedFormValues(
          form,
          subjectId,
          visit.id,
          nextValues
        );
      }
    }
  }
  nextSim.formValues = nextValues;

  const appendedAuditEntries: AuditTrailEntry[] = [];

  for (const conflict of plan.lockedConflictForms) {
    appendedAuditEntries.push({
      id: generateEngineId("aud_imp_unlock"),
      timestamp,
      actionType: "FORM_UNLOCK",
      subjectId: conflict.subjectId,
      formId: conflict.formId,
      fieldId: "FORM_LOCK",
      fieldName: `${conflict.formDomain} Data Lock`,
      previousValue: "Locked (Data Lock)",
      newValue: "Unlocked (Staged Import)",
      changedBy: actorName,
      userRole: role,
      reasonForChange: trimmedReason,
    });
  }

  for (const diff of plan.fieldDiffs) {
    appendedAuditEntries.push({
      id: generateEngineId("aud_imp_fld"),
      timestamp,
      actionType: "FIELD_UPDATE",
      subjectId: diff.subjectId,
      formId: diff.formId,
      fieldId: diff.fieldId,
      fieldName: diff.variableName,
      ...(diff.formRepeatKey !== DEFAULT_REPEAT_KEY
        ? { formRepeatKey: diff.formRepeatKey }
        : {}),
      ...(diff.itemGroupRepeatKey !== DEFAULT_REPEAT_KEY
        ? { itemGroupRepeatKey: diff.itemGroupRepeatKey }
        : {}),
      previousValue: diff.previousValue,
      newValue: diff.newValue,
      changedBy: actorName,
      userRole: role,
      reasonForChange: trimmedReason,
    });
  }

  if (appendedAuditEntries.length === 0) {
    appendedAuditEntries.push({
      id: generateEngineId("aud_imp_sync"),
      timestamp,
      actionType: "CLINICAL_IMPORT",
      subjectId: nextSim.availableSubjects?.[0] || "PROTOCOL",
      formId: plan.targetStudy.forms?.[0]?.id || "",
      fieldId: "CLINICAL_IMPORT",
      fieldName: `Staged Import (${plan.sourceFormat})`,
      previousValue: null,
      newValue: plan.fileName,
      changedBy: actorName,
      userRole: role,
      reasonForChange: trimmedReason,
    });
  }

  nextSim.auditLog = [...appendedAuditEntries, ...(nextSim.auditLog || [])];

  const replacedSchema = plan.schemaScope === "replace_schema";
  const nextStudy: StudyProtocol = {
    ...cloneDeep(plan.targetStudy),
    simulationState: nextSim,
  };

  return {
    study: nextStudy,
    simulationState: nextSim,
    replacedSchema,
    appendedAuditEntries,
  };
}
