/**
 * Public entry point for the Clinical Study Studio randomization engine
 * (epic #3997, ADR 0073), built in tickets #3998 to #4007. The paragraph
 * below says which ticket added what.
 *
 * Pure, framework-free contracts, compatibility metadata, ratio reduction,
 * overflow-safe resource preflight, plan validation, deterministic MT19937
 * seeds/streams, structural stratum and subject ID masks, and canonical
 * immutable artifact integrity. Permuted-block schedules, actual-profile
 * block sessions and manual or proportional capacities come from #4000;
 * marginal (factor-level) caps and their site policies from #4001;
 * ratio-normalized minimization cohorts and sessions from #4002.
 * Display masking, the single export disclosure gate and code-only error
 * reports come from #4005. Plan digests that bind worker answers to their
 * request come from #4004, and reproducible Monte Carlo allocation QA
 * comes from #4007. Read-only result projections (paged and sorted rows,
 * grouped blocks, categorical counts and the descriptive balance report)
 * come from #4008. Local reverification of an artifact file (shape and
 * version support, digest integrity, full regeneration with row diffs,
 * invariants and provenance) comes from #4009. Canonical JSON interchange,
 * CSV schedules, validation manifests and the methodology narrative they
 * share come from #4010; the workbook and PDF report are the lazy entry
 * point `./export-documents` (#4011). Static R, Python, SAS and Stata scripts are the
 * lazy entry point `./code-generation`; their capability table and export decision are
 * here (#4012). The work area's Simple, Standard and Complex UI
 * presets are a separate entry point, `./presets` (#4006).
 */
export * from "./types";
export {
  checkResourcePreflight,
  describeAlgorithmCompatibility,
  isSupportedContractVersion,
  reduceAllocationRatios,
} from "./internal/contracts";
export { validateRandomizationPlan } from "./internal/validate-plan";
export { createMt19937Stream } from "./internal/engines/mt19937";
export {
  createRandomizationStreams,
  deriveSeedComponents,
  generateRandomSeed,
  validateSeedValue,
} from "./internal/engines/seed";
export {
  formatStratumHumanCode,
  serializeStructuralStratumKey,
} from "./internal/identity/stratum-identity";
export {
  computeRandomizationCheckDigit,
  createSubjectIdGenerator,
  migrateLegacySubjectIdMask,
  parseSubjectIdMask,
  previewSubjectIdMask,
} from "./internal/identity/subject-id";
export {
  buildImmutableArtifact,
  canonicalizeAuditValue,
  computeContentDigest,
  computeEventProvenanceDigest,
  computePlanDigest,
} from "./internal/integrity/canonical-digest";
export {
  allocateLargestRemainder,
  enumerateStratumIntersections,
  isProportionalMatrixCurrent,
  resolveBlockCapacities,
} from "./internal/engines/caps";
export type {
  CapResolutionResult,
  ResolvedIntersectionCap,
  StratumIntersection,
} from "./internal/engines/caps";
export {
  buildPermutedBlock,
  createBlockAllocationSession,
  generateBlockSchedule,
  previewBlockComposition,
} from "./internal/engines/block";
export type {
  BlockAllocationSession,
  BlockAllocationSessionResult,
  BlockCapacities,
  BlockCompositionPreview,
  BlockScheduleResult,
  MarginalScheduleSummary,
  MarginalStopReason,
  PartialBlockRecord,
} from "./internal/engines/block";
export {
  MARGINAL_SITE_POLICIES,
  resolveMarginalCaps,
} from "./internal/engines/marginal";
export {
  createMinimizationSession,
  generateMinimizationSchedule,
} from "./internal/engines/minimization";
export type { ResolvedCapacities } from "./internal/engines/capacity";
export type {
  MinimizationAllocationSession,
  MinimizationAllocationSessionResult,
  MinimizationDecision,
  MinimizationScheduleResult,
  MinimizationScheduleSummary,
  MinimizationStopReason,
} from "./internal/engines/minimization";
export type {
  MarginalCapResolution,
  ResolvedLevelCap,
} from "./internal/engines/marginal";
export {
  ANONYMOUS_SYNTHETIC_CAPABILITIES,
  BLINDED_TREATMENT_MARKER,
  DEFAULT_DISPLAY_PROFILE,
  DISPLAY_PERSONAS,
  DISPLAY_SEGMENTS,
  MAX_DISPLAY_LABEL_LENGTH,
  RANDOMIZATION_DISCLOSURE_POLICY_VERSION,
  RANDOMIZATION_EXPORT_KINDS,
  RANDOMIZATION_USE_POLICY_VERSION,
  assessVerificationEvidence,
  decideRandomizationExport,
  normalizeDisplayProfile,
  presentAllocationRows,
  presentTreatmentSummary,
  presentTreatmentValue,
  requestPromotion,
  resolvePresentation,
  sanitizeDisplayLabel,
} from "./internal/disclosure/policy";
export type {
  DisclosureDenialCode,
  DisclosureLabel,
  DisclosureMode,
  DisplayPersona,
  DisplayProfile,
  DisplaySegment,
  HostRandomizationCapabilities,
  PresentationReason,
  PromotionDecision,
  PromotionRequest,
  RandomizationDisclosureMetadata,
  RandomizationExportDecision,
  RandomizationExportKind,
  RandomizationExportRequest,
  RandomizationLifecycle,
  ResolvedPresentation,
  TreatmentSummaryEntry,
  VerificationEvidenceAssessment,
} from "./internal/disclosure/policy";
export {
  RandomizationError,
  toReportableRandomizationError,
  toSafeRandomizationErrorReport,
} from "./internal/disclosure/privacy";
export type {
  RandomizationRuntimeErrorCode,
  RandomizationSafeErrorCode,
  SafeRandomizationErrorReport,
} from "./internal/disclosure/privacy";
export {
  DEFAULT_SIMULATION_REPETITIONS,
  MAX_SIMULATION_ATTRITION_PERCENT,
  MONTE_CARLO_SIMULATION_VERSION,
  RETAINED_DEVIATION_WARNING,
  createSimulationRunner,
  deriveRepetitionSeeds,
  isSimulationReportCurrent,
  reproduceRepetitionRequest,
  validateSimulationRequest,
} from "./internal/simulation/monte-carlo";
export type {
  ArmCountStatistics,
  DeviationBand,
  RepetitionSeeds,
  SimulationArmReport,
  SimulationInterpretation,
  SimulationRepetitionFailure,
  SimulationReport,
  SimulationReportIdentity,
  SimulationRequest,
  SimulationRunner,
  SimulationRunnerResult,
} from "./internal/simulation/monte-carlo";
export {
  MAX_RESULT_FILTER_LENGTH,
  MAX_RESULT_GROUPS_PER_PAGE,
  groupAllocationBlocks,
  queryAllocationRows,
  summarizeAllocationResults,
} from "./internal/results/projection";
export type {
  AllocationBalanceReport,
  AllocationBlockGroup,
  AllocationBlockGroupPage,
  AllocationCategoryDimension,
  AllocationCategoryEntry,
  AllocationCategoryFilter,
  AllocationCategorySummary,
  AllocationColumnFilters,
  AllocationProjectionOptions,
  AllocationQuery,
  AllocationQueryPage,
  AllocationSort,
  AllocationSortColumn,
  AllocationSummaryProjection,
  ArmBalance,
  BalanceGroup,
  MarginalBalanceGroup,
} from "./internal/results/projection";
export {
  MAX_VERIFICATION_DIFFS,
  MAX_VERIFICATION_FINDINGS,
  VERIFICATION_REPORT_VERSION,
  verifyArtifact,
} from "./internal/verification/verify-artifact";
export type {
  VerificationCheckStatus,
  VerificationFinding,
  VerificationFindingCode,
  VerificationOutcome,
  VerificationRejectionCode,
  VerificationReport,
  VerificationRowDiff,
  VerificationRowField,
  VerifyArtifactOptions,
} from "./internal/verification/verify-artifact";
export {
  MAX_EXPORT_FILENAME_STEM,
  RANDOMIZATION_DATA_EXPORT_KINDS,
  RANDOMIZATION_EXPORT_FORMAT_VERSION,
  RANDOMIZATION_EXPORT_USE_STATEMENT,
  RANDOMIZATION_INTERCHANGE_FORMAT_ID,
  RANDOMIZATION_MANIFEST_FORMAT_ID,
  buildRandomizationCsv,
  buildRandomizationInterchange,
  buildRandomizationValidationManifest,
  buildScheduleTable,
  computeRandomizationExportIdentities,
  describeExportMetadata,
  decideRandomizationDataExport,
  prepareRandomizationExport,
  protectSpreadsheetText,
  randomizationExportFilename,
} from "./internal/exports/export-data";
export type {
  PreparedRandomizationExport,
  RandomizationDataExportKind,
  RandomizationExportGate,
  RandomizationExportIdentities,
  RandomizationExportInput,
  RandomizationExportMetadataEntry,
  RandomizationExportRefusal,
  RandomizationExportStudy,
  RandomizationInterchange,
  RandomizationScheduleTable,
  RandomizationValidationManifest,
} from "./internal/exports/export-data";
export {
  CODE_SCRIPT_BASENAME,
  MAX_SAS_VALUE_BYTES,
  RANDOMIZATION_CODE_CAPABILITIES,
  RANDOMIZATION_CODE_LANGUAGES,
  RANDOMIZATION_CODE_MODES,
  RANDOMIZATION_DYNAMIC_PLAN_ISSUE_TEXT,
  checkDynamicPlanSupport,
  decideRandomizationCodeExport,
} from "./internal/exports/code/capabilities";
export type {
  RandomizationCodeCapability,
  RandomizationCodeEvidence,
  RandomizationCodeInput,
  RandomizationCodeLanguage,
  RandomizationCodeMode,
  RandomizationCodeModeStatus,
  RandomizationCodeRefusal,
  RandomizationDynamicPlanIssue,
} from "./internal/exports/code/capabilities";
export {
  RANDOMIZATION_METHODOLOGY_VERSION,
  describeRandomizationMethodology,
} from "./internal/exports/methodology";
export type {
  MethodologyOptions,
  RandomizationMethodology,
  RandomizationMethodologySpecification,
} from "./internal/exports/methodology";
