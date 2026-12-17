import type {
  UsdmV4Document,
  UsdmV4NarrativeContentItem,
  UsdmV4StudyDefinitionDocument,
  UsdmV4StudyDefinitionDocumentVersion,
  VisitConflictSummary,
} from "@/lib/clinical-standards";
import type {
  RandomizationAlgorithmId,
  RandomizationRequest,
  ValidationFinding,
} from "@/lib/randomization";

/**
 * Type contracts for the study workspace: one file that holds a USDM study
 * together with where it came from, which version and design are being
 * worked on, and which revision this is (epic #3071, step 2).
 */

/**
 * Version of the workspace file shape. Bump it when the fields change.
 * Version 2 adds `analyses`, `randomizationPlans` and the revision's
 * `payloadSha256` (#4003, ADR 0073 section 6); version 1 files still open
 * and are read as version 2 with empty collections.
 */
export const STUDY_WORKSPACE_VERSION = 2;

/** Where the study came from. Never edited after import. */
export interface StudyWorkspaceSource {
  /** The file name the person opened, when there was one. */
  readonly fileName: string | null;
  /** SHA-256 of the imported document's canonical JSON. */
  readonly sha256: string;
  /** `systemName` the producing tool wrote, or null. */
  readonly systemName: string | null;
  /** `systemVersion` the producing tool wrote, or null. */
  readonly systemVersion: string | null;
  /** `usdmVersion` of the imported document. */
  readonly usdmVersion: string;
  /** The imported document exactly as parsed. */
  readonly original: unknown;
}

/** The study version and design the workspace works on. */
export interface StudyWorkspaceSelection {
  readonly studyVersionId: string;
  readonly studyDesignId: string;
}

/** One immutable revision of the working study. */
export interface StudyWorkspaceRevision {
  /** `R1` for the import, then `R2`, `R3`, ... */
  readonly id: string;
  /** The revision this one was made from; null for the import. */
  readonly parentId: string | null;
  /** What changed, in the author's words. */
  readonly note: string;
  /** SHA-256 of the working USDM document's canonical JSON. */
  readonly sha256: string;
  /**
   * SHA-256 of the canonical JSON of the whole working payload: `usdm`,
   * `analyses` and `randomizationPlans`. `sha256` keeps the USDM-only
   * meaning version 1 files had, so a plan edit changes this hash only.
   */
  readonly payloadSha256: string;
}

/** Standards versions the workspace was checked against. */
export interface StudyWorkspaceLocks {
  readonly USDM: string;
  readonly ctPackageDate: string;
}

/** Why some content is kept but not edited here. */
export type PreservedReason =
  "other-study-version" | "other-study-design" | "extension-attributes";

/** Content the workspace keeps untouched and writes back on export. */
export interface PreservedItem {
  /** Dotted path into the USDM document, e.g. `study.versions.1`. */
  readonly path: string;
  readonly reason: PreservedReason;
  /** A short human label, e.g. the version identifier or design name. */
  readonly label: string;
}

/** A study open for work. */
export interface StudyWorkspace {
  readonly workspaceVersion: typeof STUDY_WORKSPACE_VERSION;
  readonly source: StudyWorkspaceSource;
  readonly selection: StudyWorkspaceSelection;
  readonly revision: StudyWorkspaceRevision;
  /** The working study definition. */
  readonly usdm: UsdmV4Document;
  readonly locks: StudyWorkspaceLocks;
  readonly preserved: readonly PreservedItem[];
  /**
   * Versioned analysis specifications bound to the selected design (#3423).
   */
  readonly analyses: readonly WorkspaceAnalysisSpec[];
  /** Randomization plans bound to the selected design (#4003). */
  readonly randomizationPlans: readonly StudyRandomizationPlan[];
}

/** One study version and its designs, offered when a choice is needed. */
export interface StudyVersionChoice {
  readonly studyVersionId: string;
  readonly versionIdentifier: string;
  readonly designs: readonly { readonly id: string; readonly name: string }[];
}

/** Counts of what the selected design holds, all read from the file. */
export interface StudyContentCounts {
  readonly arms: number;
  readonly epochs: number;
  readonly encounters: number;
  readonly activities: number;
  readonly objectives: number;
  readonly endpoints: number;
  readonly estimands: number;
  readonly eligibilityCriteria: number;
}

/** What an import found. */
export interface StudyImportReport {
  /** Schema issues as `path: message`; the import still succeeds. */
  readonly schemaIssues: readonly string[];
  readonly counts: StudyContentCounts;
  readonly preserved: readonly PreservedItem[];
}

/** Why a document could not be imported at all. */
export type StudyImportProblem =
  | { readonly code: "not-json"; readonly message: string }
  | { readonly code: "not-usdm-v4"; readonly message: string }
  | { readonly code: "no-study-version"; readonly message: string }
  | { readonly code: "no-study-design"; readonly message: string }
  | { readonly code: "duplicate-id"; readonly message: string }
  | { readonly code: "unknown-selection"; readonly message: string };

/** The result of importing a USDM document. */
export type StudyImportResult =
  | {
      readonly status: "ok";
      readonly workspace: StudyWorkspace;
      readonly report: StudyImportReport;
    }
  | {
      readonly status: "needs-selection";
      readonly choices: readonly StudyVersionChoice[];
    }
  | {
      readonly status: "rejected";
      readonly problems: readonly StudyImportProblem[];
    };

/** Why a saved workspace file could not be opened. */
export type StudyWorkspaceFileProblem =
  | "not-json"
  | "not-a-workspace"
  | "unsupported-version"
  | "revision-hash-mismatch";

/** The result of opening a saved workspace file. */
export type OpenStudyWorkspaceResult =
  | { readonly status: "ok"; readonly workspace: StudyWorkspace }
  | { readonly status: "invalid"; readonly problem: StudyWorkspaceFileProblem };

/** A value a blank study holds only because the USDM v4 schema needs it. */
export interface BlankStudyPlaceholder {
  /** Dotted path into the USDM document, e.g. `study.versions.0.titles`. */
  readonly path: string;
  /** A short human label for the studio to show. */
  readonly label: string;
  /** The value filled in, as the studio shows it. */
  readonly value: string;
}

/** A workspace started from a blank study (#3399). */
export interface BlankStudyWorkspace {
  readonly workspace: StudyWorkspace;
  /** Schema issues of the blank document; empty unless this module is wrong. */
  readonly schemaIssues: readonly string[];
  /** Every value filled in only to satisfy the schema, for the studio to show. */
  readonly placeholders: readonly BlankStudyPlaceholder[];
}

/**
 * One RFC 6902 JSON Patch operation on the working USDM document. `path` is
 * an RFC 6901 JSON Pointer such as `/study/versions/0/studyDesigns/0/name`.
 */
export type StudyPatchOperation =
  | { readonly op: "add"; readonly path: string; readonly value: unknown }
  | { readonly op: "remove"; readonly path: string }
  | { readonly op: "replace"; readonly path: string; readonly value: unknown };

/**
 * A reversible edit: the patch, the patch that undoes it, and its note.
 * Paths are rooted at the USDM document, or with `scope: "payload"` at the
 * working payload `{ usdm, analyses, randomizationPlans }`.
 */
export interface StudyEdit {
  readonly note: string;
  readonly scope?: "usdm" | "payload";
  /**
   * The revision the edit was made on. `applyStudyEdit` refuses the edit
   * on any other revision, so an edit from a stale view never lands.
   */
  readonly madeOn?: string;
  readonly forward: readonly StudyPatchOperation[];
  readonly inverse: readonly StudyPatchOperation[];
}

/** Edits that can be undone and redone, most recent last. */
export interface StudyEditHistory {
  readonly undo: readonly StudyEdit[];
  readonly redo: readonly StudyEdit[];
}

/** The result of a validating USDM export. */
export type ValidatedStudyExport =
  | {
      readonly status: "ok";
      /** Canonical JSON: sorted keys, no whitespace. */
      readonly json: string;
      /** SHA-256 of `json`, the current revision's hash. */
      readonly sha256: string;
    }
  | { readonly status: "invalid"; readonly issues: readonly string[] };

/** A coded term the design view shows: its NCI code and decode. */
/** An intervention the selected design uses (#3406). */
export interface StudyInterventionView {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /** The coded role, or null when the study leaves it out. */
  readonly role: StudyDesignTerm | null;
  /** The coded type, or null when the study leaves it out. */
  readonly type: StudyDesignTerm | null;
  /** Whether the design's `studyInterventionIds` lists it. */
  readonly listed: boolean;
  /** The design's elements that give it. */
  readonly elementIds: readonly string[];
}

export interface StudyDesignTerm {
  readonly code: string;
  readonly decode: string;
}

/** One arm of the design grid, keyed by its USDM id. */
export interface StudyDesignArm {
  readonly id: string;
  readonly name: string;
  /** The arm type, or null when the study leaves it out. */
  readonly type: StudyDesignTerm | null;
  /** The data origin type, or null when the study leaves it out. */
  readonly dataOrigin: StudyDesignTerm | null;
}

/** One epoch of the design grid, keyed by its USDM id. */
export interface StudyDesignEpoch {
  readonly id: string;
  readonly name: string;
  /** The epoch type, or null when the study leaves it out. */
  readonly type: StudyDesignTerm | null;
}

/** A study element placed in a cell. */
export interface StudyDesignElement {
  readonly id: string;
  readonly name: string;
}

/** The cell at one arm and epoch. `cellId` is null when there is none. */
export interface StudyDesignGridCell {
  readonly armId: string;
  readonly epochId: string;
  readonly cellId: string | null;
  readonly elements: readonly StudyDesignElement[];
}

/** One row of the grid: an arm and its cell in each epoch, in epoch order. */
export interface StudyDesignGridRow {
  readonly arm: StudyDesignArm;
  readonly cells: readonly StudyDesignGridCell[];
}

/** What the design view found the study leaves out or gets wrong. */
export type StudyDesignFindingKind =
  | "missing-cell"
  | "duplicate-cell"
  | "orphan-cell"
  | "unknown-element"
  | "epoch-order";

/** A finding, with the USDM ids it is about. */
export interface StudyDesignFinding {
  readonly kind: StudyDesignFindingKind;
  readonly message: string;
  readonly ids: readonly string[];
}

/** The arms-by-epochs view of the selected study design. */
export interface StudyDesignGrid {
  readonly designId: string;
  readonly arms: readonly StudyDesignArm[];
  /** Epochs in study order: the `previousId`/`nextId` chain when it holds. */
  readonly epochs: readonly StudyDesignEpoch[];
  readonly rows: readonly StudyDesignGridRow[];
  readonly findings: readonly StudyDesignFinding[];
}

/** An arm and epoch pair that names one cell. */
export interface StudyDesignCellRef {
  readonly armId: string;
  readonly epochId: string;
}

/** Study-level metadata projected from the selected version and design. */
export interface StudyMetadataView {
  readonly protocolId: string;
  readonly studyName: string;
  /** The coded study phase on the selected design, or null when omitted. */
  readonly phase: StudyDesignTerm | null;
  /** The coded masking (Trial Blinding Schema), or null when omitted. */
  readonly blinding: StudyDesignTerm | null;
  /** The coded trial intents (Trial Intent Type), in document order. */
  readonly intents: readonly StudyDesignTerm[];
  /** True for an interventional design, the only kind that records masking and intent. */
  readonly interventional: boolean;
}

/** Changes accepted by `updateStudyMetadata`. */
export interface StudyMetadataChanges {
  readonly protocolId?: string;
  readonly studyName?: string;
  /** CDISC Trial Phase code from `STUDY_PHASE_TYPES`, or null to clear. */
  readonly phaseCode?: string | null;
  /** CDISC Trial Blinding Schema code from `STUDY_BLINDING_SCHEMAS`, or null to clear. */
  readonly blindingCode?: string | null;
  /** CDISC Trial Intent Type codes from `STUDY_INTENT_TYPES`; an empty list clears them. */
  readonly intentCodes?: readonly string[];
}

/** One visit (encounter) column in the schedule of activities view. */
export interface StudyScheduleVisit {
  readonly id: string;
  readonly name: string;
  readonly type: StudyDesignTerm | null;
  readonly scheduledInstanceId: string | null;
  readonly epochId: string | null;
  /** Planned study day (Day 1 = anchor, no Day 0), or null when untimed. */
  readonly targetDay: number | null;
  readonly windowBefore: number;
  readonly windowAfter: number;
  /** True when this visit carries the timeline's Fixed Reference timing. */
  readonly isAnchor: boolean;
  /** True when this visit represents an unscheduled/repeat event visit. */
  readonly isUnscheduled: boolean;
}

/** One clinical activity row in the schedule of activities view. */
export interface StudyScheduleActivity {
  readonly id: string;
  readonly name: string;
  /** Optional SDTM domain code carried on the USDM extension attribute. */
  readonly sdtmDomain: string | null;
}

/** One visit-by-activity cell in the schedule matrix. */
export interface StudyScheduleCell {
  readonly encounterId: string;
  readonly activityId: string;
  readonly scheduled: boolean;
}

/** One row of the schedule matrix: an activity and its cell at each visit. */
export interface StudyScheduleRow {
  readonly activity: StudyScheduleActivity;
  readonly cells: readonly StudyScheduleCell[];
}

/** What the schedule view found missing or inconsistent in the study. */
export type StudyScheduleFindingKind =
  | "missing-timeline"
  | "missing-anchor-timing"
  | "unscheduled-encounter"
  | "missing-encounter-timing"
  | "encounter-order"
  | "activity-order"
  | "unknown-encounter"
  | "unknown-activity";

/** A finding reported by the schedule view, naming the USDM ids involved. */
export interface StudyScheduleFinding {
  readonly kind: StudyScheduleFindingKind;
  readonly message: string;
  readonly ids: readonly string[];
}

/** A contiguous band of visit columns sharing the same study epoch. */
export interface StudyScheduleEpochBand {
  /** Epoch id, or null for visits not assigned to an epoch. */
  readonly epochId: string | null;
  /** Epoch name, or "Unassigned" when no epoch is linked. */
  readonly name: string;
  /** Number of contiguous visit columns covered by this band. */
  readonly colSpan: number;
}

/** One target cell update in an atomic schedule block edit. */
export interface StudyScheduledActivityCellUpdate {
  readonly encounterId: string;
  readonly activityId: string;
  readonly scheduled: boolean;
}

/** The visits-by-activities schedule projection of the selected study design. */
export interface StudyScheduleGrid {
  readonly designId: string;
  readonly timelineId: string | null;
  readonly anchorEncounterId: string | null;
  /** Contiguous epoch column bands aligned to `visits` order. */
  readonly epochBands: readonly StudyScheduleEpochBand[];
  /** Visits ordered by planned study day ascending, with untimed visits last. */
  readonly visits: readonly StudyScheduleVisit[];
  /** Activities in `previousId`/`nextId` chain order when intact. */
  readonly activities: readonly StudyScheduleActivity[];
  readonly rows: readonly StudyScheduleRow[];
  /** Total count of scheduled `(visit, activity)` links on the main timeline. */
  readonly scheduledLinkCount: number;
  /** Real-time visit window overlap evaluation for timed visits. */
  readonly windowConflicts: VisitConflictSummary;
  readonly findings: readonly StudyScheduleFinding[];
}

/** One endpoint nested under an objective in the narrative view. */
export interface StudyEndpointView {
  readonly id: string;
  readonly objectiveId: string;
  readonly name: string;
  readonly text: string;
  readonly purpose: string;
  readonly level: StudyDesignTerm | null;
}

/** One study objective and its nested endpoints in the narrative view. */
export interface StudyObjectiveView {
  readonly id: string;
  readonly name: string;
  readonly text: string;
  readonly level: StudyDesignTerm | null;
  readonly endpoints: readonly StudyEndpointView[];
}

/** One eligibility criterion paired with its resolved text item. */
export interface StudyCriterionView {
  readonly id: string;
  readonly name: string;
  readonly identifier: string;
  readonly category: StudyDesignTerm | null;
  readonly criterionItemId: string;
  readonly itemName: string;
  readonly text: string;
  /** False when `criterionItemId` does not resolve to an item on the version. */
  readonly hasCriterionItem: boolean;
}

/** Planned age range projected from `StudyDesignPopulation.plannedAge`. */
export interface StudyPopulationAgeRangeView {
  readonly minValue: number | null;
  readonly maxValue: number | null;
  readonly unit: StudyDesignTerm | null;
  readonly isApproximate: boolean;
}

/** Target study design population projected from `design.population`. */
export interface StudyPopulationView {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly includesHealthySubjects: boolean;
  readonly plannedSex: readonly StudyDesignTerm[];
  readonly plannedAge: StudyPopulationAgeRangeView | null;
  readonly criterionIds: readonly string[];
}

/** Changes accepted by `updateStudyPopulation`. */
export interface StudyPopulationChanges {
  readonly name?: string;
  readonly description?: string;
  readonly includesHealthySubjects?: boolean;
  /** CDISC Sex codes from `STUDY_SEX_TYPES`; an empty list clears `plannedSex`. */
  readonly plannedSexCodes?: readonly string[];
  /**
   * Planned age range (`minValue` less than or equal to `maxValue` with a CDISC
   * Age Unit code from `STUDY_AGE_UNITS`), or `null` to clear `plannedAge`.
   */
  readonly plannedAge?: {
    readonly minValue: number;
    readonly maxValue: number;
    readonly unitCode: string;
    readonly isApproximate?: boolean;
  } | null;
}

/** What the narrative view found missing or inconsistent in the study. */
export type StudyNarrativeFindingKind =
  | "missing-population"
  | "missing-population-name"
  | "invalid-population-age"
  | "missing-objective-text"
  | "missing-objective-level"
  | "missing-endpoint-text"
  | "missing-endpoint-purpose"
  | "missing-endpoint-level"
  | "criterion-order"
  | "missing-criterion-item"
  | "missing-criterion-text"
  | "missing-criterion-category"
  | "unlisted-population-criterion";

/** A finding reported by the narrative view, naming the USDM ids involved. */
export interface StudyNarrativeFinding {
  readonly kind: StudyNarrativeFindingKind;
  readonly message: string;
  readonly ids: readonly string[];
}

/** Objectives, nested endpoints, population and eligibility criteria of the selected design. */
export interface StudyNarrativeView {
  readonly designId: string;
  readonly population: StudyPopulationView | null;
  readonly objectives: readonly StudyObjectiveView[];
  readonly endpointCount: number;
  readonly criteria: readonly StudyCriterionView[];
  readonly findings: readonly StudyNarrativeFinding[];
}

/** One analysis population defined on the selected design. */
export interface StudyAnalysisPopulationView {
  readonly id: string;
  readonly name: string;
  readonly label: string;
  readonly text: string;
  readonly subsetOfIds: readonly string[];
}

/** One intercurrent event and handling strategy inside an estimand. */
export interface StudyIntercurrentEventView {
  readonly id: string;
  readonly estimandId: string;
  readonly name: string;
  readonly text: string;
  readonly strategy: string;
}

/** An endpoint offered as a target variable of interest for estimands. */
export interface StudyAnalysisEndpointOption {
  readonly id: string;
  readonly objectiveId: string;
  readonly objectiveName: string;
  readonly name: string;
  readonly text: string;
  readonly level: StudyDesignTerm | null;
}

/** An intervention offered for linking to estimands. */
export interface StudyAnalysisInterventionOption {
  readonly id: string;
  readonly name: string;
  readonly role: StudyDesignTerm | null;
}

/** One ICH E9(R1) estimand projected from the selected design. */
export interface StudyEstimandView {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly populationSummary: string;
  readonly analysisPopulationId: string;
  /** Resolved population name, or null when `analysisPopulationId` is broken. */
  readonly analysisPopulationName: string | null;
  readonly variableOfInterestId: string;
  /** Resolved target endpoint name, or null when `variableOfInterestId` is broken. */
  readonly endpointName: string | null;
  readonly interventionIds: readonly string[];
  readonly intercurrentEvents: readonly StudyIntercurrentEventView[];
}

/** What the analysis-intent view found missing or broken in the study. */
export type StudyAnalysisFindingKind =
  | "missing-endpoint-link"
  | "missing-population-link"
  | "missing-intervention-link"
  | "unknown-intervention-link"
  | "missing-population-summary"
  | "missing-intercurrent-events"
  | "missing-intercurrent-event-details"
  | "unknown-population-subset";

/** A finding reported by the analysis-intent view, naming the USDM ids involved. */
export interface StudyAnalysisFinding {
  readonly kind: StudyAnalysisFindingKind;
  readonly message: string;
  readonly ids: readonly string[];
}

/** Estimands, analysis populations and link catalogs of the selected design. */
export interface StudyAnalysisIntentView {
  readonly designId: string;
  readonly estimands: readonly StudyEstimandView[];
  readonly analysisPopulations: readonly StudyAnalysisPopulationView[];
  readonly availableEndpoints: readonly StudyAnalysisEndpointOption[];
  readonly availableInterventions: readonly StudyAnalysisInterventionOption[];
  readonly findings: readonly StudyAnalysisFinding[];
}

/**
 * Where a randomization plan stands. None of these means clinical approval:
 * "acknowledged-reference" only records that someone marked the plan as the
 * one to compare against (RND-WORKS-009).
 */
export type StudyRandomizationPlanState =
  "draft" | "exploration" | "acknowledged-reference";

/** One USDM arm in a plan, by its USDM id, with its allocation ratio. */
export interface StudyRandomizationPlanArm {
  readonly armId: string;
  /** The short code shown in schedules, such as "A". */
  readonly code: string;
  readonly allocationRatio: number;
}

/**
 * A randomization plan kept in the workspace. Arms refer to the selected
 * design by USDM id and take their labels from it. Everything else the
 * engine needs (method, algorithm, sites, factors, caps, seed, subject id
 * mask, enrollment target and settings) is in `mechanics` as written, and
 * is checked when the plan is resolved, never guessed. Sites and
 * recruitment weights are simulation assumptions, not USDM facts.
 */
export interface StudyRandomizationPlan {
  readonly id: string;
  readonly schemaVersion: 1;
  readonly name: string;
  readonly state: StudyRandomizationPlanState;
  readonly studyVersionId: string;
  readonly studyDesignId: string;
  readonly arms: readonly StudyRandomizationPlanArm[];
  readonly mechanics: Readonly<Record<string, unknown>>;
}

/** Why a plan cannot be run yet. */
export type StudyRandomizationPlanFindingCode =
  | "unknown-plan"
  | "different-design"
  | "unknown-arm"
  | "unmapped-arm"
  | "duplicate-arm"
  | "invalid-request";

/** A draft finding on a plan, with the engine's own finding when it has one. */
export interface StudyRandomizationPlanFinding {
  readonly code: StudyRandomizationPlanFindingCode;
  readonly message: string;
  readonly engineFinding?: ValidationFinding;
}

/** A plan resolved against the current workspace revision. */
export type ResolvedStudyRandomizationPlan =
  | {
      readonly status: "ready";
      readonly request: RandomizationRequest;
      /** Digest of the whole request, provenance included. */
      readonly planDigest: string;
      /** Digest of the request without provenance: the numerical inputs. */
      readonly inputsDigest: string;
    }
  | {
      readonly status: "draft";
      readonly findings: readonly StudyRandomizationPlanFinding[];
    };

/**
 * What a randomization artifact was made from. It is kept with the
 * artifact, outside the workspace payload, so it never changes the hash of
 * the revision it names.
 */
export interface StudyRandomizationEvidenceBinding {
  readonly planId: string;
  readonly sourceSha256: string;
  readonly studyVersionId: string;
  readonly studyDesignId: string;
  readonly workspaceRevisionId: string;
  readonly usdmSha256: string;
  readonly payloadSha256: string;
  readonly planDigest: string;
  readonly inputsDigest: string;
  readonly algorithmId: RandomizationAlgorithmId;
  readonly contractVersion: number;
  readonly planSchemaVersion: number;
  readonly artifactSchemaVersion: number;
}

/** Why evidence no longer matches the workspace. */
export type StudyRandomizationStaleReason =
  | "different-source"
  | "different-design"
  | "plan-removed"
  | "plan-not-ready"
  | "inputs-changed"
  | "engine-changed";

/**
 * Whether evidence still matches: `current` when nothing changed,
 * `provenance-changed` when the revision moved on but the numerical inputs
 * are the same, and `stale` with the reasons otherwise.
 */
export type StudyRandomizationEvidenceStatus =
  | { readonly status: "current" }
  | { readonly status: "provenance-changed" }
  | {
      readonly status: "stale";
      readonly reasons: readonly StudyRandomizationStaleReason[];
    };

/** Largest `.usdm.json` or `.study.json` file import accepted (25 MiB). */
export const MAX_STUDY_IMPORT_BYTES = 25 * 1024 * 1024;

/** Where the study repository holds its records in the current browser tab. */
export type StudyRepositoryPersistence = "indexeddb" | "memory";

/** How a study entered the local repository catalog. */
export type StudyRepositoryKind =
  "reference" | "imported" | "authored" | "migrated";

/** One persisted study workspace record in the shared browser repository. */
export interface StudyRepositoryRecord {
  readonly studyId: string;
  readonly kind: StudyRepositoryKind;
  readonly title: string;
  readonly protocolCode: string;
  readonly workspace: StudyWorkspace;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Lightweight summary of a repository study for selectors and drawers. */
export interface StudyRepositorySummary {
  readonly studyId: string;
  readonly kind: StudyRepositoryKind;
  readonly title: string;
  readonly protocolCode: string;
  readonly revisionId: string;
  readonly sha256: string;
  readonly selection: StudyWorkspaceSelection;
  readonly activityCount: number;
  readonly encounterCount: number;
  readonly armCount: number;
  readonly epochCount: number;
  readonly updatedAt: string;
}

/** Built-in reference study seed specification. */
export interface StudyRepositorySeed {
  readonly studyId: string;
  readonly title?: string;
  readonly protocolCode?: string;
  readonly usdm: UsdmV4Document;
  readonly selection?: StudyWorkspaceSelection;
}

/** Concurrency options when writing a study record into the repository. */
export interface StudyRepositorySaveOptions {
  /**
   * Expected current `workspace.revision.id` in storage. When set and
   * `force` is not true, a missing or mismatched stored revision rejects with
   * `StudyWorkspaceConflictError`.
   */
  readonly expectedRevisionId?: string;
  /** Explicit user-confirmed overwrite after a concurrent edit conflict. */
  readonly force?: boolean;
}

/** Stable failure codes raised by {@link StudyRepositoryStore}. */
export type StudyRepositoryStoreErrorCode =
  "STORE_UNAVAILABLE" | "QUOTA_EXCEEDED" | "TRANSACTION_ABORTED";

/** Storage engine contract implemented by IndexedDB and in-memory fallback. */
export interface StudyRepositoryStore {
  readonly persistence: StudyRepositoryPersistence;
  list(): Promise<readonly StudyRepositoryRecord[]>;
  get(studyId: string): Promise<StudyRepositoryRecord | null>;
  put(
    record: StudyRepositoryRecord,
    options?: StudyRepositorySaveOptions
  ): Promise<StudyRepositoryRecord>;
  seedIfMissing(seeds: readonly StudyRepositorySeed[]): Promise<void>;
  remove(studyId: string): Promise<void>;
  getActiveStudyId(): Promise<string | null>;
  setActiveStudyId(studyId: string | null): Promise<void>;
  getMeta(key: string): Promise<unknown>;
  setMeta(key: string, value: unknown): Promise<void>;
  close(): void;
}

/** Outcome of opening the IndexedDB study repository store. */
export type OpenStudyRepositoryStoreResult =
  | { readonly ok: true; readonly store: StudyRepositoryStore }
  | { readonly ok: false; readonly code: "STORE_UNAVAILABLE" };

/** Cross-tab synchronization messages sent over `BroadcastChannel`. */
export type StudyRepositorySyncEvent =
  | {
      readonly type: "active-study-changed";
      readonly studyId: string | null;
      readonly tabId: string;
      readonly updatedAt: string;
    }
  | {
      readonly type: "study-saved";
      readonly studyId: string;
      readonly revisionId: string;
      readonly sha256: string;
      readonly tabId: string;
      readonly updatedAt: string;
    }
  | {
      readonly type: "study-imported";
      readonly studyId: string;
      readonly revisionId: string;
      readonly tabId: string;
      readonly updatedAt: string;
    }
  | {
      readonly type: "study-deleted";
      readonly studyId: string;
      readonly nextActiveStudyId: string | null;
      readonly tabId: string;
      readonly updatedAt: string;
    };

/** Minimal `BroadcastChannel` shape accepted for dependency injection in tests. */
export interface BroadcastChannelLike {
  postMessage(message: unknown): void;
  addEventListener(
    type: "message",
    listener: (event: MessageEvent<unknown>) => void
  ): void;
  removeEventListener(
    type: "message",
    listener: (event: MessageEvent<unknown>) => void
  ): void;
  close(): void;
}

/** Connected cross-tab notification handle. */
export interface StudyRepositorySyncHandle {
  readonly tabId: string;
  publish(
    event:
      | Omit<
          Extract<StudyRepositorySyncEvent, { type: "active-study-changed" }>,
          "tabId"
        >
      | Omit<
          Extract<StudyRepositorySyncEvent, { type: "study-saved" }>,
          "tabId"
        >
      | Omit<
          Extract<StudyRepositorySyncEvent, { type: "study-imported" }>,
          "tabId"
        >
      | Omit<
          Extract<StudyRepositorySyncEvent, { type: "study-deleted" }>,
          "tabId"
        >
  ): void;
  subscribe(listener: (event: StudyRepositorySyncEvent) => void): () => void;
  close(): void;
}

/** Input file descriptor for `.usdm.json` or `.study.json` import. */
export interface StudyRepositoryFileInput {
  readonly byteLength: number;
  readonly readText: () => Promise<string> | string;
  readonly fileName?: string | null;
  readonly selection?: StudyWorkspaceSelection;
}

/** Result of importing a `.usdm.json` or `.study.json` payload. */
export type ImportStudyRepositoryFileResult =
  | {
      readonly status: "ok";
      readonly format: "usdm" | "workspace";
      readonly workspace: StudyWorkspace;
      readonly report?: StudyImportReport;
    }
  | {
      readonly status: "needs-selection";
      readonly choices: readonly StudyVersionChoice[];
      readonly document: unknown;
      readonly fileName: string | null;
    }
  | {
      readonly status: "too-large";
      readonly maxBytes: number;
      readonly actualBytes: number;
    }
  | {
      readonly status: "invalid-workspace";
      readonly problem: StudyWorkspaceFileProblem;
    }
  | {
      readonly status: "rejected";
      readonly problems: readonly StudyImportProblem[];
    };

/** Options for reconciling an edited USDM v4 document back into a workspace. */
export interface ReconcileUsdmStudyOptions {
  readonly expectedRevisionId: string;
  readonly note: string;
  /** When true, returns the existing workspace if the canonical USDM hash did not change. */
  readonly skipIfUnchanged?: boolean;
}

/** Identifier of a CDISC CORE lens rule ported to Clinical Study Studio. */
export type StudyLensRuleId = "DDF00006" | "DDF00007" | "DDF00080";

/** Severity level reported for a CDISC CORE lens finding. */
export type StudyLensFindingSeverity = "error" | "warning";

/** One finding raised by a CDISC CORE lens rule against a USDM v4 document. */
export interface StudyLensFinding {
  /** CDISC rule identifier, such as `DDF00006`. */
  readonly ruleId: StudyLensRuleId;
  /** CDISC CORE engine identifier, such as `CORE-000402`. */
  readonly coreId: string;
  readonly severity: StudyLensFindingSeverity;
  /** Canonical CDISC CORE message from `recorded-findings.json`. */
  readonly message: string;
  /** Dotted path into the USDM document, matching `validateUsdmV4Document`. */
  readonly path: string;
  /** USDM `id` of the flagged entity, or null when omitted. */
  readonly entityId: string | null;
  /** USDM `instanceType` of the flagged entity. */
  readonly entityType: string;
}

/** A single CDISC CORE lens rule evaluator. */
export interface StudyLensRule {
  readonly ruleId: StudyLensRuleId;
  readonly coreId: string;
  readonly message: string;
  readonly evaluate: (doc: unknown) => readonly StudyLensFinding[];
}

/** Schema version of `WorkspaceAnalysisSpec` entries stored in the workspace (#3423). */
export const WORKSPACE_ANALYSIS_SPEC_SCHEMA_VERSION = 1;

/** Outcome kind for a component of a win-ratio hierarchical composite. */
export type WorkspaceWinRatioComponentKind =
  "time-to-event" | "continuous" | "binary";

/** Direction indicating which value is clinically better for a component. */
export type WorkspaceWinRatioDirection = "higher" | "lower";

/** Optional comparison horizon on a component, always carrying its explicit unit. */
export interface WorkspaceWinRatioHorizon {
  readonly value: number;
  readonly unit: string;
}

/** One ordered component of a win-ratio hierarchical composite specification. */
export interface WorkspaceWinRatioComponent {
  /** Stable identifier for this component within the specification. */
  readonly id: string;
  /** USDM endpoint id in the selected study design. */
  readonly endpointId: string;
  /** ADHCE parameter code (`PARAMCD`). */
  readonly paramcd: string;
  /** Human-readable component label. */
  readonly label: string;
  readonly kind: WorkspaceWinRatioComponentKind;
  readonly better: WorkspaceWinRatioDirection;
  /** Finite non-negative tie margin; `0` means no tie margin. */
  readonly margin: number;
  /** Stated measurement unit (for example `DAYS`, `mmHg`, `POINTS`). */
  readonly unit: string;
  /** Optional comparison horizon with explicit unit. */
  readonly horizon?: WorkspaceWinRatioHorizon;
}

/** Explicit treatment-versus-control arm comparison without display-order inference. */
export interface WorkspaceWinRatioComparison {
  /** Treatment grouping id (for example `AnlsGrouping_TRT01P`). */
  readonly groupingId: string;
  /** USDM arm id for the treatment group. */
  readonly treatmentGroupId: string;
  /** USDM arm id for the control group. */
  readonly controlGroupId: string;
}

/** Explicit stratification factor reference for a stratified win-ratio analysis. */
export interface WorkspaceWinRatioStratumRef {
  /** Human-readable factor name. */
  readonly factor: string;
  /** ADSL stratification variable name (for example `STRAT1R`). */
  readonly adslVariable: string;
  /** Optional explicit ordered factor levels. */
  readonly levels?: readonly string[];
}

/** Stratum weighting mode for a win-ratio analysis. */
export type WorkspaceWinRatioWeighting =
  "unstratified" | "mantel-haenszel" | "equal";

/** Hypothesis test sidedness for win-ratio p-values. */
export type WorkspaceWinRatioSided = "two-sided" | "one-sided";

/** Variance estimator for the win ratio confidence interval and test. */
export type WorkspaceWinRatioVariance = "restricted" | "unrestricted";

/** Supported missing-outcome handling policies for win-ratio evaluation. */
export type WorkspaceWinRatioMissingOutcomePolicy = "tie-at-component";

/** Common identity fields required on every workspace analysis specification. */
export interface WorkspaceAnalysisSpecBase {
  readonly id: string;
  readonly schemaVersion: typeof WORKSPACE_ANALYSIS_SPEC_SCHEMA_VERSION;
  readonly name?: string;
  readonly studyVersionId: string;
  readonly studyDesignId: string;
  readonly objectiveId: string;
  readonly endpointId: string;
  /** USDM estimand id, or explicit `null` when unavailable. */
  readonly estimandId: string | null;
  readonly analysisSetId: string;
  readonly methodVersion: string;
}

/** Versioned, JSON-serializable win-ratio analysis specification stored in the workspace. */
export interface WorkspaceWinRatioAnalysisSpec extends WorkspaceAnalysisSpecBase {
  readonly kind: "win-ratio";
  readonly comparison: WorkspaceWinRatioComparison;
  /** Ordered hierarchy components; array order defines comparison priority. */
  readonly components: readonly WorkspaceWinRatioComponent[];
  readonly strata: readonly WorkspaceWinRatioStratumRef[];
  readonly weighting: WorkspaceWinRatioWeighting;
  /** Explicit two-sided significance level in `(0, 1)`, or `null` in an incomplete draft. */
  readonly alpha: number | null;
  /** Explicit p-value sidedness, or `null` in an incomplete draft. */
  readonly sided: WorkspaceWinRatioSided | null;
  /** Explicit win-ratio variance estimator, or `null` in an incomplete draft. */
  readonly winRatioVariance: WorkspaceWinRatioVariance | null;
  /** Missing-outcome handling policy; only `"tie-at-component"` is runnable initially. */
  readonly missingOutcomePolicy: WorkspaceWinRatioMissingOutcomePolicy | string;
}

/** Discriminated union of analysis specifications stored in `StudyWorkspace.analyses`. */
export type WorkspaceAnalysisSpec = WorkspaceWinRatioAnalysisSpec;

/** Structured reason a workspace analysis specification cannot be executed yet. */
export type WorkspaceAnalysisFindingCode =
  | "unknown-analysis"
  | "different-design"
  | "unknown-objective"
  | "unknown-endpoint"
  | "unknown-estimand"
  | "unknown-analysis-set"
  | "missing-method-version"
  | "missing-comparison"
  | "unknown-arm"
  | "identical-comparison-groups"
  | "empty-components"
  | "invalid-component"
  | "duplicate-component-id"
  | "duplicate-component-paramcd"
  | "unknown-component-endpoint"
  | "invalid-margin"
  | "missing-unit"
  | "invalid-horizon"
  | "invalid-weighting"
  | "incompatible-strata-weighting"
  | "invalid-stratum"
  | "duplicate-stratum"
  | "unknown-stratum"
  | "missing-inference-option"
  | "invalid-inference-option"
  | "unsupported-option"
  | "unsupported-missing-outcome-policy";

/** A blocking validation finding on a workspace analysis specification. */
export interface WorkspaceAnalysisFinding {
  readonly code: WorkspaceAnalysisFindingCode;
  readonly message: string;
  readonly path?: string;
}

/**
 * Serializable, fully validated win-ratio execution input passed to `lib/study-data`.
 * All nullable draft inference options are guaranteed to be explicit non-null values.
 */
export interface WorkspaceWinRatioExecutionInput extends Omit<
  WorkspaceWinRatioAnalysisSpec,
  "alpha" | "sided" | "winRatioVariance" | "missingOutcomePolicy"
> {
  readonly alpha: number;
  readonly sided: WorkspaceWinRatioSided;
  readonly winRatioVariance: WorkspaceWinRatioVariance;
  readonly missingOutcomePolicy: WorkspaceWinRatioMissingOutcomePolicy;
}

/** Workspace source, selection, revision, and canonical spec provenance for an execution. */
export interface WorkspaceAnalysisProvenance {
  readonly analysisId: string;
  readonly sourceSha256: string;
  readonly studyVersionId: string;
  readonly studyDesignId: string;
  readonly workspaceRevisionId: string;
  readonly usdmSha256: string;
  readonly payloadSha256: string;
  readonly specSha256: string;
}

/** Result of validating and resolving a workspace analysis specification against the current revision. */
export type ResolvedWorkspaceAnalysisSpec =
  | {
      readonly status: "ready";
      readonly spec: WorkspaceWinRatioAnalysisSpec;
      readonly executionInput: WorkspaceWinRatioExecutionInput;
      readonly specSha256: string;
      readonly provenance: WorkspaceAnalysisProvenance;
    }
  | {
      readonly status: "draft";
      readonly findings: readonly WorkspaceAnalysisFinding[];
    };

/**
 * Detached evidence binding recorded alongside an analysis result outside the
 * workspace payload so revision digests stay acyclic.
 */
export interface WorkspaceAnalysisEvidenceBinding {
  readonly analysisId: string;
  readonly kind: WorkspaceAnalysisSpec["kind"];
  readonly schemaVersion: WorkspaceAnalysisSpec["schemaVersion"];
  readonly methodVersion: string;
  readonly sourceSha256: string;
  readonly studyVersionId: string;
  readonly studyDesignId: string;
  readonly workspaceRevisionId: string;
  readonly usdmSha256: string;
  readonly payloadSha256: string;
  readonly specSha256: string;
}

/** Why detached analysis evidence no longer matches the current workspace. */
export type WorkspaceAnalysisStaleReason =
  | "different-source"
  | "different-design"
  | "analysis-removed"
  | "analysis-not-ready"
  | "spec-changed"
  | "study-changed";

/**
 * Result of checking detached analysis evidence against a workspace revision:
 * `current` when source, design, revision, study, and spec all match;
 * `provenance-changed` when only an unrelated part of the workspace payload changed;
 * `stale` when the study, specification, selection, or source changed.
 */
export type WorkspaceAnalysisEvidenceStatus =
  | { readonly status: "current" }
  | { readonly status: "provenance-changed" }
  | {
      readonly status: "stale";
      readonly reasons: readonly WorkspaceAnalysisStaleReason[];
    };

/** Heading depth within the HL7 ICH M11 section hierarchy. */
export type M11HeadingLevel = 1 | 2;

/** One canonical level-1 or level-2 heading from the HL7 M11 section codes list. */
export interface M11SectionHeading {
  /** HL7 M11 section code, matching the canonical section number. */
  readonly code: string;
  /** Canonical M11 section number string (for example `"1"` or `"1.1"`). */
  readonly sectionNumber: string;
  /** Canonical ICH M11 heading title. */
  readonly title: string;
  /** Heading depth in the M11 outline (`1` for top-level, `2` for subsection). */
  readonly level: M11HeadingLevel;
  /** Parent level-1 section code for level-2 headings, or `null` for level-1 headings. */
  readonly parentCode: string | null;
}

/** Identifier for each of the eight ICH M11 narrative sections generated from a workspace. */
export type M11GeneratedSectionKey =
  | "synopsis"
  | "trial-schema"
  | "schedule-of-activities"
  | "objectives-and-estimands"
  | "design"
  | "population"
  | "intervention"
  | "assessments";

/** Deterministic ICH M11 protocol document and narrative content items generated from a study workspace. */
export interface GeneratedM11ProtocolDocument {
  /** USDM v4 `StudyDefinitionDocument` containing the generated document version and section outline. */
  readonly document: UsdmV4StudyDefinitionDocument;
  /** The single generated `StudyDefinitionDocumentVersion` embedded in `document.versions`. */
  readonly documentVersion: UsdmV4StudyDefinitionDocumentVersion;
  /** Linked `NarrativeContentItem` records referenced by `NarrativeContent.contentItemId`. */
  readonly narrativeContentItems: readonly UsdmV4NarrativeContentItem[];
  /** Ordered keys of the eight M11 protocol sections represented in the output. */
  readonly sectionKeys: readonly M11GeneratedSectionKey[];
}
