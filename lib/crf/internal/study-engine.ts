/**
 * CRF Studio Unified Clinical Protocol Business Logic Engine
 * Pure, framework-agnostic functional service providing high-assurance protocol mutations,
 * CDASH 2.2 invariants, Schedule of Activities synchronization, AST rule dependency management,
 * and multi-standard exports across both Web Studio and CLI environments.
 */

import {
  StudyProtocol,
  CRFForm,
  StudyBaseline,
  StudyBaselineActor,
  StudyProvenance,
  RaiseEdcQueryInput,
  AnswerEdcQueryInput,
  CloseEdcQueryInput,
  CancelEdcQueryInput,
  ReopenEdcQueryInput,
  ExportClinicalCsvOptions,
  EdcSimulationState,
  EdcSimulationActionInput,
  EdcUserRole,
  EdcRolePermissions,
  EdcFormSignatureStatus,
  EdcFormValidationResult,
  SubjectFormStatus,
} from "../types";
import {
  saveStudyBaseline,
  listStudyBaselines,
  getStudyBaseline,
  restoreBaselineAsDraft,
  deleteStudyBaseline,
  clearStudyBaselines,
  exportBaselinesBundle,
  importBaselinesBundle,
  listStudyBaselinesAsync,
  getStudyBaselineAsync,
  saveStudyBaselineAsync,
  restoreBaselineAsDraftAsync,
  deleteStudyBaselineAsync,
  clearStudyBaselinesAsync,
  exportBaselinesBundleAsync,
  importBaselinesBundleAsync,
  getBaselinesStorageSummary,
  getBaselinesStorageSummaryAsync,
  hasIndexedDBSupport,
  incrementStudyVersion,
  computeStudyChecksum,
  STUDY_BASELINES_STORAGE_KEY,
  STUDY_BASELINES_CORRUPT_BACKUP_KEY,
  STUDY_BASELINES_MAX_COUNT,
  STUDY_BASELINES_DB_NAME,
  STUDY_BASELINES_DB_VERSION,
  STUDY_BASELINES_STORE_NAME,
  StudyBaselinesStoreError,
  type BaselinePersistenceBackend,
  type StudyBaselinesStoreErrorCode,
  type StudyBaselinesStoreOptions,
  type BaselinesStorageSummary,
  type SaveStudyBaselineOptions,
  type SaveStudyBaselineResult,
  type RestoreStudyBaselineOptions,
  type RestoreStudyBaselineResult,
  type BaselinesExportBundle,
  type ImportBaselinesBundleResult,
} from "./study-baselines";
import { cloneDeep } from "../../utils";
import { exportStudyToCdiscOdmXml } from "./odm-xml-serializer";
import { exportStudyToFhirQuestionnaire } from "./fhir-questionnaire";
import { exportStudyToSas } from "./export-sas";
import { exportStudyToR } from "./export-r";
import { exportStudyToUsdm } from "./usdm-adapter";
import {
  exportUniversalCrfJson,
  exportUniversalCrfYaml,
} from "./universal-schema";
import {
  raiseSimulationQuery,
  answerSimulationQuery,
  closeSimulationQuery,
  cancelSimulationQuery,
  reopenSimulationQuery,
} from "./edc-query-lifecycle";
import {
  exportSimulationSubjectsCsv,
  exportSimulationQueriesCsv,
  exportSimulationAuditsCsv,
  exportSimulationSnapshotCsv,
  importSimulationSubjectsCsv,
  importSimulationQueriesCsv,
  importSimulationAuditsCsv,
  importSimulationSnapshotCsv,
} from "./clinical-data-csv";
import {
  DEFAULT_EDC_SUBJECTS,
  buildSubjectFieldValues,
  evaluateDerivedFormValues,
  getEdcRolePermissions,
  getFormSignatureStatus,
  getScheduledFormsForVisit,
  getSubjectFormStatus,
  reduceEdcSimulationState,
  seedEdcSimulationState,
  stampEdcSimulationAction,
  validateEdcFormSubmission,
} from "./edc-simulation-engine";
import { dispatchEdcSimulationAction } from "./edc-dispatch";
import {
  StudyProtocolCoreEngine,
  CDASH_DOMAIN_CATALOG,
  appendProtocolAuditEntry,
  type ValidationIssue,
  type ProtocolValidationResult,
  type DomainMetadata,
  type FieldReferenceLocation,
  type FieldImpactPreview,
  type SectionImpactPreview,
  type ActorContext,
  type ProtocolAuditEntryInput,
} from "./study-core-engine";

export {
  StudyProtocolCoreEngine,
  CDASH_DOMAIN_CATALOG,
  appendProtocolAuditEntry,
  type ValidationIssue,
  type ProtocolValidationResult,
  type DomainMetadata,
  type FieldReferenceLocation,
  type FieldImpactPreview,
  type SectionImpactPreview,
  type ActorContext,
  type ProtocolAuditEntryInput,
};

export class StudyProtocolEngine extends StudyProtocolCoreEngine {
  /**
   * Multi-Format Regulatory Export Compilation
   */
  static exportProtocol(
    study: StudyProtocol,
    format: "json" | "yaml" | "odm" | "fhir" | "sas" | "r" | "usdm"
  ): {
    success: boolean;
    output: string;
    format: string;
    sizeBytes: number;
    error?: string;
  } {
    try {
      let output = "";
      switch (format) {
        case "json":
          output = exportUniversalCrfJson(study);
          break;
        case "yaml":
          output = exportUniversalCrfYaml(study);
          break;
        case "odm":
          output = exportStudyToCdiscOdmXml(study);
          break;
        case "fhir":
          output = JSON.stringify(
            exportStudyToFhirQuestionnaire(study),
            null,
            2
          );
          break;
        case "sas":
          output = exportStudyToSas(study);
          break;
        case "r":
          output = exportStudyToR(study);
          break;
        case "usdm":
          output = exportStudyToUsdm(study);
          break;
        default:
          return {
            success: false,
            output: "",
            format,
            sizeBytes: 0,
            error: `Unsupported format '${format}'`,
          };
      }
      return { success: true, output, format, sizeBytes: output.length };
    } catch (err) {
      return {
        success: false,
        output: "",
        format,
        sizeBytes: 0,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // EDC Discrepancy Query Lifecycle & Clinical CSV Exchange
  // ─────────────────────────────────────────────────────────────────────────────

  /**
   * Raises a discrepancy query in `study.simulationState` and records an `AuditTrailEntry`.
   */
  static raiseQuery(
    study: StudyProtocol,
    input: RaiseEdcQueryInput
  ): StudyProtocol {
    const next = cloneDeep(study);
    next.simulationState = raiseSimulationQuery(
      next.simulationState,
      input,
      next
    );
    return next;
  }

  /**
   * Answers an open discrepancy query in `study.simulationState` and records an `AuditTrailEntry`.
   */
  static answerQuery(
    study: StudyProtocol,
    input: AnswerEdcQueryInput
  ): StudyProtocol {
    const next = cloneDeep(study);
    next.simulationState = answerSimulationQuery(next.simulationState, input);
    return next;
  }

  /**
   * Closes an answered or open discrepancy query in `study.simulationState` and records an `AuditTrailEntry`.
   */
  static closeQuery(
    study: StudyProtocol,
    input: CloseEdcQueryInput
  ): StudyProtocol {
    const next = cloneDeep(study);
    next.simulationState = closeSimulationQuery(next.simulationState, input);
    return next;
  }

  /**
   * Cancels an open discrepancy query in `study.simulationState` and records an `AuditTrailEntry`.
   */
  static cancelQuery(
    study: StudyProtocol,
    input: CancelEdcQueryInput
  ): StudyProtocol {
    const next = cloneDeep(study);
    next.simulationState = cancelSimulationQuery(next.simulationState, input);
    return next;
  }

  /**
   * Reopens an answered, closed, or cancelled discrepancy query in `study.simulationState`
   * and records an `AuditTrailEntry`.
   */
  static reopenQuery(
    study: StudyProtocol,
    input: ReopenEdcQueryInput
  ): StudyProtocol {
    const next = cloneDeep(study);
    next.simulationState = reopenSimulationQuery(next.simulationState, input);
    return next;
  }

  /**
   * Dispatches a pure Part 11-style `EdcSimulationActionInput` against `study.simulationState`,
   * stamping caller `timestamp` once at the dispatch boundary when omitted, and returns an updated `StudyProtocol`.
   */
  static dispatchSimulationAction(
    study: StudyProtocol,
    action: EdcSimulationActionInput,
    nowIso = new Date().toISOString()
  ): StudyProtocol {
    return dispatchEdcSimulationAction(study, action, nowIso);
  }

  /**
   * Deterministically seeds or normalizes `EdcSimulationState` against `study` field IDs.
   */
  static seedSimulationState(
    study: StudyProtocol,
    existingState?: EdcSimulationState,
    timestamp?: string
  ): EdcSimulationState {
    return seedEdcSimulationState(study, existingState, timestamp);
  }

  /**
   * Returns forms scheduled for `visitId` plus continuous `AE` and `CM` log forms.
   */
  static getScheduledFormsForVisit(
    study: StudyProtocol,
    visitId: string
  ): CRFForm[] {
    return getScheduledFormsForVisit(study, visitId);
  }

  /**
   * Resolves the Part 11 role capability matrix and inline read-only banner for `role`.
   */
  static getEdcRolePermissions(
    role: EdcUserRole,
    options?: { isLocked?: boolean }
  ): EdcRolePermissions {
    return getEdcRolePermissions(role, options);
  }

  /**
   * Resolves lock and `Data Lock` electronic signature status for `(subjectId, visitId, formId)`.
   */
  static getFormSignatureStatus(
    state: EdcSimulationState | undefined,
    subjectId: string,
    visitId: string,
    formId: string
  ): EdcFormSignatureStatus {
    return getFormSignatureStatus(state, subjectId, visitId, formId);
  }

  /**
   * Evaluates derived `calculated` field formulas on `form` for `(subjectId, visitId)` and optional repeat keys.
   */
  static evaluateDerivedFormValues(
    form: CRFForm | undefined,
    subjectId: string,
    visitId: string,
    formValues: Record<string, string | number | boolean | null>,
    formRepeatKey?: string | number | null,
    itemGroupRepeatKey?: string | number | null
  ): Record<string, string | number | boolean | null> {
    return evaluateDerivedFormValues(
      form,
      subjectId,
      visitId,
      formValues,
      formRepeatKey,
      itemGroupRepeatKey
    );
  }

  /**
   * Runs 3-tier form submission validation (Hard Stop, Auto-Query, range, date, and null-flavor gates).
   */
  static validateEdcFormSubmission(
    study: StudyProtocol,
    form: CRFForm | undefined,
    subjectId: string,
    visitId: string,
    formValues: Record<string, string | number | boolean | null>,
    timestamp: string,
    repeatContext?: {
      formRepeatKey?: string | number | null;
      itemGroupRepeatKey?: string | number | null;
    }
  ): EdcFormValidationResult {
    return validateEdcFormSubmission(
      study,
      form,
      subjectId,
      visitId,
      formValues,
      timestamp,
      repeatContext
    );
  }

  /**
   * Computes longitudinal completion, lock, SDV, and open query counts for `(subjectId, visitId, formId)`.
   */
  static getSubjectFormStatus(
    study: StudyProtocol,
    state: EdcSimulationState | undefined,
    subjectId: string,
    visitId: string,
    formId: string
  ): SubjectFormStatus {
    return getSubjectFormStatus(study, state, subjectId, visitId, formId);
  }

  /**
   * Exports simulated subjects and captured values to RFC 4180 CSV.
   */
  static exportSubjectsCsv(
    study: StudyProtocol,
    options?: ExportClinicalCsvOptions
  ): string {
    return exportSimulationSubjectsCsv(study, options);
  }

  /**
   * Exports simulated discrepancy queries to RFC 4180 CSV.
   */
  static exportQueriesCsv(
    study: StudyProtocol,
    options?: ExportClinicalCsvOptions
  ): string {
    return exportSimulationQueriesCsv(study, options);
  }

  /**
   * Exports simulated EDC audit trail entries to RFC 4180 CSV.
   */
  static exportAuditsCsv(
    study: StudyProtocol,
    options?: ExportClinicalCsvOptions
  ): string {
    return exportSimulationAuditsCsv(study, options);
  }

  /**
   * Exports a complete Snapshot CSV bundle (subjects, values, SDV, locks, signatures, queries, audits).
   */
  static exportSnapshotCsv(
    study: StudyProtocol,
    options?: ExportClinicalCsvOptions
  ): string {
    return exportSimulationSnapshotCsv(study, options);
  }

  /**
   * Restores a complete Snapshot CSV bundle into a cloned `StudyProtocol`.
   */
  static importSnapshotCsv(
    study: StudyProtocol,
    csvText: string
  ): StudyProtocol {
    const next = cloneDeep(study);
    next.simulationState = importSimulationSnapshotCsv(csvText, next);
    return next;
  }

  /**
   * Imports simulated subjects and captured values from RFC 4180 CSV into a cloned `StudyProtocol`.
   */
  static importSubjectsCsv(
    study: StudyProtocol,
    csvText: string
  ): StudyProtocol {
    const next = cloneDeep(study);
    next.simulationState = importSimulationSubjectsCsv(
      csvText,
      next,
      next.simulationState
    );
    return next;
  }

  /**
   * Imports simulated discrepancy queries from RFC 4180 CSV into a cloned `StudyProtocol`.
   */
  static importQueriesCsv(
    study: StudyProtocol,
    csvText: string
  ): StudyProtocol {
    const next = cloneDeep(study);
    next.simulationState = importSimulationQueriesCsv(
      csvText,
      next.simulationState
    );
    return next;
  }

  /**
   * Imports simulated EDC audit entries from RFC 4180 CSV into a cloned `StudyProtocol`.
   */
  static importAuditsCsv(study: StudyProtocol, csvText: string): StudyProtocol {
    const next = cloneDeep(study);
    next.simulationState = importSimulationAuditsCsv(
      csvText,
      next.simulationState
    );
    return next;
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Study Baselines & Restoration Engine (#672)
  // ─────────────────────────────────────────────────────────────────────────────

  /**
   * Persists an immutable, version-tagged baseline snapshot of the study.
   */
  static saveBaseline(
    study: StudyProtocol,
    options: SaveStudyBaselineOptions,
    storage?: Storage
  ): SaveStudyBaselineResult {
    return saveStudyBaseline(study, options, storage);
  }

  /**
   * Lists all persisted study baselines in reverse chronological order.
   */
  static listBaselines(storage?: Storage): StudyBaseline[] {
    return listStudyBaselines(storage);
  }

  /**
   * Retrieves a single persisted study baseline by its unique ID or exact version tag.
   */
  static getBaseline(
    baselineIdOrTag: string,
    storage?: Storage
  ): StudyBaseline | null {
    return getStudyBaseline(baselineIdOrTag, storage);
  }

  /**
   * Restores an immutable baseline snapshot into a fresh working draft with provenance.
   */
  static restoreBaselineAsDraft(
    baselineOrId: StudyBaseline | string,
    options?: RestoreStudyBaselineOptions,
    storage?: Storage
  ): RestoreStudyBaselineResult {
    return restoreBaselineAsDraft(baselineOrId, options, storage);
  }

  /**
   * Removes a specific baseline from storage by ID.
   */
  static deleteBaseline(baselineId: string, storage?: Storage): boolean {
    return deleteStudyBaseline(baselineId, storage);
  }

  /**
   * Persists an immutable, version-tagged baseline snapshot asynchronously via IndexedDB (with localStorage fallback).
   */
  static saveBaselineAsync(
    study: StudyProtocol,
    options: SaveStudyBaselineOptions,
    storeOptions?: StudyBaselinesStoreOptions
  ): Promise<SaveStudyBaselineResult> {
    return saveStudyBaselineAsync(study, options, storeOptions);
  }

  /**
   * Lists all persisted study baselines asynchronously via IndexedDB (with localStorage fallback).
   */
  static listBaselinesAsync(
    storeOptions?: StudyBaselinesStoreOptions
  ): Promise<StudyBaseline[]> {
    return listStudyBaselinesAsync(storeOptions);
  }

  /**
   * Retrieves a single persisted study baseline asynchronously by ID or exact version tag.
   */
  static getBaselineAsync(
    baselineIdOrTag: string,
    storeOptions?: StudyBaselinesStoreOptions
  ): Promise<StudyBaseline | null> {
    return getStudyBaselineAsync(baselineIdOrTag, storeOptions);
  }

  /**
   * Restores an immutable baseline snapshot asynchronously into a fresh working draft with provenance.
   */
  static restoreBaselineAsDraftAsync(
    baselineOrId: StudyBaseline | string,
    options?: RestoreStudyBaselineOptions,
    storeOptions?: StudyBaselinesStoreOptions
  ): Promise<RestoreStudyBaselineResult> {
    return restoreBaselineAsDraftAsync(baselineOrId, options, storeOptions);
  }

  /**
   * Removes a specific baseline asynchronously by ID.
   */
  static deleteBaselineAsync(
    baselineId: string,
    storeOptions?: StudyBaselinesStoreOptions
  ): Promise<boolean> {
    return deleteStudyBaselineAsync(baselineId, storeOptions);
  }
}

export {
  saveStudyBaseline,
  listStudyBaselines,
  getStudyBaseline,
  restoreBaselineAsDraft,
  deleteStudyBaseline,
  clearStudyBaselines,
  exportBaselinesBundle,
  importBaselinesBundle,
  listStudyBaselinesAsync,
  getStudyBaselineAsync,
  saveStudyBaselineAsync,
  restoreBaselineAsDraftAsync,
  deleteStudyBaselineAsync,
  clearStudyBaselinesAsync,
  exportBaselinesBundleAsync,
  importBaselinesBundleAsync,
  getBaselinesStorageSummary,
  getBaselinesStorageSummaryAsync,
  hasIndexedDBSupport,
  incrementStudyVersion,
  computeStudyChecksum,
  STUDY_BASELINES_STORAGE_KEY,
  STUDY_BASELINES_CORRUPT_BACKUP_KEY,
  STUDY_BASELINES_MAX_COUNT,
  STUDY_BASELINES_DB_NAME,
  STUDY_BASELINES_DB_VERSION,
  STUDY_BASELINES_STORE_NAME,
  StudyBaselinesStoreError,
  type BaselinePersistenceBackend,
  type StudyBaselinesStoreErrorCode,
  type StudyBaselinesStoreOptions,
  type BaselinesStorageSummary,
  type SaveStudyBaselineOptions,
  type SaveStudyBaselineResult,
  type RestoreStudyBaselineOptions,
  type RestoreStudyBaselineResult,
  type BaselinesExportBundle,
  type ImportBaselinesBundleResult,
  type StudyBaseline,
  type StudyBaselineActor,
  type StudyProvenance,
  DEFAULT_EDC_SUBJECTS,
  buildSubjectFieldValues,
  evaluateDerivedFormValues,
  getEdcRolePermissions,
  getFormSignatureStatus,
  getScheduledFormsForVisit,
  getSubjectFormStatus,
  reduceEdcSimulationState,
  seedEdcSimulationState,
  stampEdcSimulationAction,
  validateEdcFormSubmission,
};
