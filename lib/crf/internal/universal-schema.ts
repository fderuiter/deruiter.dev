/**
 * Universal CRF Specification & Schema Engine
 * Declarative, portable, and machine-verifiable clinical protocol schema
 * CDISC CDASH 2.2 • ODM-XML 1.3.2 • 21 CFR Part 11 • HL7 FHIR
 */

import { z } from "zod";
import { resolveBaseUrl } from "@/lib/domain";
import type { StudyProtocol, CRFForm, CRFField } from "../types";
import { formatPosixCommand } from "./cli-argv";
import { toCanonicalCrfDocument } from "./codecs/canonical-document";
import { parseYaml } from "./codecs/yaml-lexer";

const UNIVERSAL_CRF_SCHEMA_PATH = "/schemas/crf/v1/universal-crf.schema.json";

export function getUniversalCrfSchemaUrl(): string {
  return `${resolveBaseUrl()}${UNIVERSAL_CRF_SCHEMA_PATH}`;
}

/**
 * Reports whether a `$schema` value names the Universal CRF schema.
 * Matches on the schema path rather than the full URL, so files exported
 * from a preview or local host are still recognised as native.
 */
export function isUniversalCrfSchemaUrl(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const withoutQuery = value.trim().split(/[?#]/)[0];
  return withoutQuery.endsWith(UNIVERSAL_CRF_SCHEMA_PATH);
}

// 1. Clinical Data Types
export const UniversalClinicalDataTypeSchema = z.enum([
  "text",
  "textarea",
  "number",
  "integer",
  "date",
  "partial_date",
  "precision_date",
  "time",
  "datetime",
  "single_select",
  "multi_select",
  "radio",
  "checkbox",
  "vas_scale",
  "nrs_scale",
  "calculated",
  "repeating_table",
  "signature",
]);
export type UniversalClinicalDataType = z.infer<
  typeof UniversalClinicalDataTypeSchema
>;

// 2. Codelists & Controlled Terminology
export const CodelistOptionSchema = z.object({
  code: z.string().min(1),
  label: z.string().min(1),
  nciCode: z.string().optional(),
  order: z.number().int().default(1),
});
export type UniversalCodelistOption = z.infer<typeof CodelistOptionSchema>;

export const CodelistDefinitionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  nciCodelistCode: z.string().optional(),
  options: z.array(CodelistOptionSchema).default([]),
  isStandard: z.boolean().optional(),
});
export type UniversalCodelist = z.infer<typeof CodelistDefinitionSchema>;

// 3. CDASH & SDTM Metadata
export const CdashVariableMetadataSchema = z.object({
  domain: z.string().max(64).default(""),
  sdtmVariable: z.string().min(1).max(128),
  cdashLabel: z.string().min(1),
  nciConceptId: z.string().optional(),
  codelistId: z.string().optional(),
  core: z.enum(["HR", "O", "R", "R/C"]),
  acrfAnnotation: z.string().min(1),
  dataCategory: z.string().optional(),
});
export type UniversalCdashMetadata = z.infer<
  typeof CdashVariableMetadataSchema
>;

// 4. AST Conditions & Logic Rules
export const AstConditionSchema = z.object({
  fieldId: z.string().min(1),
  crossVisitId: z.string().optional(),
  operator: z.enum([
    "eq",
    "neq",
    "gt",
    "gte",
    "lt",
    "lte",
    "in",
    "contains",
    "is_empty",
    "is_not_empty",
  ]),
  value: z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]),
  compareFieldId: z.string().optional(),
});
export type UniversalAstCondition = z.infer<typeof AstConditionSchema>;

export const ConditionGroupSchema = z.object({
  id: z.string().min(1),
  logicalOperator: z.enum(["AND", "OR"]),
  conditions: z.array(AstConditionSchema),
});

export const EditCheckRuleSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().default(""),
  triggerFieldIds: z.array(z.string()).min(1),
  actionType: z.enum([
    "show_field",
    "hide_field",
    "require_field",
    "raise_query",
    "set_value",
  ]),
  targetFieldId: z.string().min(1),
  // Calculation and set_value rules carry a formula and no conditions.
  conditions: z.array(AstConditionSchema),
  logicalOperator: z.enum(["AND", "OR"]).default("AND"),
  conditionGroups: z.array(ConditionGroupSchema).optional(),
  groupLogicalOperator: z.enum(["AND", "OR"]).optional(),
  querySeverity: z.enum(["info", "warning", "error"]).optional(),
  queryMessage: z.string().optional(),
  formulaExpression: z.string().optional(),
  unsupportedExpression: z
    .object({ raw: z.unknown(), reason: z.string() })
    .optional(),
});
export type UniversalEditCheckRule = z.infer<typeof EditCheckRuleSchema>;

// 5. Study Arms, Epochs, Cohorts & Biomedical Concepts
export const StudyArmSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  type: z.string().default("Experimental"),
  description: z.string().optional(),
  epochIds: z.array(z.string()).optional(),
});
export type UniversalStudyArm = z.infer<typeof StudyArmSchema>;

export const StudyEpochSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  sequenceNumber: z.number().int().default(1),
  type: z.string().optional(),
  description: z.string().optional(),
});
export type UniversalStudyEpoch = z.infer<typeof StudyEpochSchema>;

export const StudyCohortSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  armIds: z.array(z.string()).optional(),
  targetSize: z.number().optional(),
});
export type UniversalStudyCohort = z.infer<typeof StudyCohortSchema>;

// Planned population, eligibility, objectives and interventions (#3051)
export const StudyPopulationPlanSchema = z.object({
  description: z.string().optional(),
  plannedSex: z.array(z.enum(["Female", "Male"])).optional(),
  plannedAgeYears: z
    .object({ min: z.number().min(0), max: z.number().min(0) })
    .optional(),
  includesHealthySubjects: z.boolean().optional(),
});

export const StudyEligibilityCriterionSchema = z.object({
  id: z.string().min(1),
  category: z.enum(["Inclusion", "Exclusion"]),
  name: z.string().min(1),
  text: z.string().min(1),
});

const StudyObjectiveLevelSchema = z.enum([
  "Primary",
  "Secondary",
  "Exploratory",
]);

export const StudyObjectiveSchema = z.object({
  id: z.string().min(1),
  level: StudyObjectiveLevelSchema,
  name: z.string().min(1),
  text: z.string().min(1),
  endpoints: z
    .array(
      z.object({
        id: z.string().min(1),
        level: StudyObjectiveLevelSchema,
        name: z.string().min(1),
        text: z.string().min(1),
        purpose: z.string().min(1),
      })
    )
    .default([]),
});

export const StudyInterventionPlanSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  role: z.enum(["Experimental Intervention", "Active Comparator", "Placebo"]),
  type: z.enum(["Drug", "Biologic", "Device"]),
  armIds: z.array(z.string()).optional(),
  administrationFormIds: z.array(z.string()).optional(),
  procedure: z
    .object({ name: z.string().min(1), code: z.string().min(1) })
    .optional(),
});

export const BiomedicalConceptPropertySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  code: z.string().optional(),
  datatype: z.string().optional(),
});
export type UniversalBiomedicalConceptProperty = z.infer<
  typeof BiomedicalConceptPropertySchema
>;

export const BiomedicalConceptSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  conceptId: z.string().optional(),
  code: z.string().optional(),
  domain: z.string().optional(),
  synonyms: z.array(z.string()).optional(),
  properties: z
    .union([
      z.array(BiomedicalConceptPropertySchema),
      z.record(z.string(), z.unknown()),
    ])
    .optional(),
  variableName: z.string().optional(),
  dataType: z.string().optional(),
  label: z.string().optional(),
  unit: z.string().optional(),
});
export type UniversalBiomedicalConcept = z.infer<
  typeof BiomedicalConceptSchema
>;

// 6. Recursive CRF Field Schema
export const BaseCRFFieldSchema = z.object({
  id: z.string().min(1),
  conceptId: z.string().optional(),
  variableName: z.string().min(1).max(128),
  label: z.string().min(1),
  description: z.string().optional(),
  dataType: UniversalClinicalDataTypeSchema,
  columnSpan: z.number().int().min(1).max(12).default(6),
  required: z.boolean().default(false),
  readOnly: z.boolean().optional(),
  placeholder: z.string().optional(),
  unit: z.string().optional(),
  unitOptions: z.array(z.string()).optional(),
  minValue: z.number().optional(),
  maxValue: z.number().optional(),
  defaultValue: z.union([z.string(), z.number(), z.boolean()]).optional(),
  codelistId: z.string().optional(),
  customOptions: z.array(CodelistOptionSchema).optional(),
  calculationFormula: z.string().optional(),
  cdashMetadata: CdashVariableMetadataSchema.optional(),
  scaleMinLabel: z.string().optional(),
  scaleMaxLabel: z.string().optional(),
  allowPartial: z.boolean().optional(),
  preventFutureDate: z.boolean().optional(),
  allowNullFlavor: z.boolean().optional(),
  requirementTier: z.enum(["optional", "hard_stop", "auto_query"]).optional(),
  requiresSdv: z.boolean().optional(),
  isBlinded: z.boolean().optional(),
  nullFlavorValue: z.string().optional(),
  sdvVerified: z.boolean().optional(),
  sdvTimestamp: z.string().optional(),
  sdvAuditedBy: z.string().optional(),
});

export type UniversalCrfField = z.infer<typeof BaseCRFFieldSchema> & {
  repeatingColumns?: UniversalCrfField[];
};

export const UniversalCrfFieldSchema: z.ZodType<UniversalCrfField> =
  BaseCRFFieldSchema.extend({
    repeatingColumns: z.lazy(() => z.array(UniversalCrfFieldSchema).optional()),
  });

// 6. Section & Form Schema
export const UniversalCrfSectionSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  description: z.string().optional(),
  collapsible: z.boolean().optional(),
  isRepeating: z.boolean().optional(),
  repeatMax: z.number().optional(),
  fields: z.array(UniversalCrfFieldSchema).default([]),
});
export type UniversalCrfSection = z.infer<typeof UniversalCrfSectionSchema>;

export const UniversalCrfFormSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  domain: z.string().max(64).default(""),
  description: z.string().default(""),
  version: z.string().default("1.0"),
  sections: z.array(UniversalCrfSectionSchema).default([]),
  rules: z.array(EditCheckRuleSchema).default([]),
  isLogForm: z.boolean().optional(),
  isLocked: z.boolean().optional(),
  lockedBy: z.string().optional(),
  lockedAt: z.string().optional(),
  needsReview: z.boolean().optional(),
});
export type UniversalCrfForm = z.infer<typeof UniversalCrfFormSchema>;

// 7. Schedule of Activities (SoA) Visits
export const UniversalCrfVisitSchema = z.object({
  id: z.string().min(1),
  oid: z.string().optional(),
  name: z.string().min(1),
  visitType: z
    .enum(["Scheduled", "Unscheduled", "Common"])
    .default("Scheduled"),
  targetDay: z.number().default(0),
  timepointDays: z.number().optional(),
  windowBefore: z.number().default(0),
  windowAfter: z.number().default(0),
  assignedFormIds: z.array(z.string()).default([]),
  formIds: z.array(z.string()).optional(),
  isRepeating: z.boolean().optional(),
  repeatMax: z.number().optional(),
  epochId: z.string().optional(),
  armIds: z.array(z.string()).optional(),
  armFormAssignments: z.record(z.string(), z.array(z.string())).optional(),
});
export type UniversalCrfVisit = z.infer<typeof UniversalCrfVisitSchema>;

// 8. Branding & Organization Profile
export const UniversalCrfBrandingSchema = z.object({
  organizationName: z.string().default("Clinical Research Organization"),
  logoBase64: z.string().optional(),
  logoUrl: z.string().optional(),
  primaryColor: z.string().default("#0284c7"),
  accentColor: z.string().default("#9333ea"),
  tableHeaderColor: z.string().optional(),
  headerText: z.string().optional(),
  footerText: z.string().optional(),
  confidentialityNotice: z.string().optional(),
  watermarkText: z.string().optional(),
  showPageNumbers: z.boolean().default(true),
  showTableOfContents: z.boolean().default(true),
});
export type UniversalCrfBranding = z.infer<typeof UniversalCrfBrandingSchema>;

// 8b. Named Test Scenarios (#677)
export const ScenarioExpectationSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("field_visible"),
    fieldId: z.string().min(1),
    expected: z.boolean(),
  }),
  z.object({
    kind: z.literal("field_required"),
    fieldId: z.string().min(1),
    expected: z.boolean(),
  }),
  z.object({
    kind: z.literal("calculation"),
    fieldId: z.string().min(1),
    expectedStatus: z.enum([
      "success",
      "missing_inputs",
      "division_by_zero",
      "invalid_unit",
      "cyclic_dependency",
      "syntax_error",
    ]),
    expectedValue: z.number().nullable().optional(),
  }),
  z.object({
    kind: z.literal("rule_result"),
    ruleId: z.string().min(1),
    expected: z.enum(["true", "false", "missing", "incompatible"]),
  }),
]);

export const ScenarioRunEvidenceSchema = z.object({
  ranAt: z.string(),
  formFingerprint: z.string(),
  results: z
    .array(
      z.object({
        expectation: ScenarioExpectationSchema,
        satisfied: z.boolean(),
        expectedLabel: z.string(),
        actualLabel: z.string(),
        subjectId: z.string(),
        subjectKind: z.enum(["field", "rule"]),
      })
    )
    .default([]),
  passed: z.number().default(0),
  failed: z.number().default(0),
  dependencies: z
    .object({
      version: z.number(),
      fingerprints: z.record(z.string(), z.string()),
    })
    .optional(),
});

export const TestScenarioSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  formId: z.string().min(1),
  scope: z.object({
    subjectId: z.string().min(1),
    visitId: z.string().min(1),
  }),
  inputs: z
    .record(
      z.string(),
      z.union([z.string(), z.number(), z.boolean(), z.null()])
    )
    .default({}),
  expectations: z.array(ScenarioExpectationSchema).default([]),
  lastRun: ScenarioRunEvidenceSchema.optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type UniversalTestScenario = z.infer<typeof TestScenarioSchema>;

const StudyReviewActorSchema = z.object({
  name: z.string().min(1),
  role: z.enum([
    "Data Manager",
    "Medical Monitor",
    "Biostatistician",
    "Clinical Reviewer",
  ]),
});

const StudyReviewTargetSchema = z.object({
  fieldId: z.string().min(1),
  formId: z.string().min(1),
  formName: z.string(),
  variableName: z.string(),
  label: z.string(),
});

const StudyReviewEventBaseSchema = z.object({
  id: z.string().min(1),
  at: z.iso.datetime(),
  author: StudyReviewActorSchema,
});

const StudyReviewEventSchema = z.discriminatedUnion("type", [
  StudyReviewEventBaseSchema.extend({
    type: z.literal("comment"),
    body: z.string().min(1),
  }),
  StudyReviewEventBaseSchema.extend({
    type: z.enum(["resolved", "reopened"]),
  }),
  StudyReviewEventBaseSchema.extend({
    type: z.literal("target-renamed"),
    previousVariableName: z.string(),
    nextVariableName: z.string(),
    previousLabel: z.string(),
    nextLabel: z.string(),
  }),
  StudyReviewEventBaseSchema.extend({
    type: z.literal("target-deleted"),
    target: StudyReviewTargetSchema,
  }),
]);

const StudyReviewThreadSchema = z.object({
  id: z.string().min(1),
  target: StudyReviewTargetSchema,
  events: z.array(StudyReviewEventSchema).min(1),
});

export const AuditTrailEntrySchema = z.object({
  id: z.string().min(1),
  timestamp: z.string(),
  changedBy: z.string().default("System Auditor"),
  actionType: z.string().optional(),
  action: z.string().optional(),
  targetId: z.string().optional(),
  targetType: z.string().optional(),
  subjectId: z.string().optional(),
  formId: z.string().optional(),
  fieldId: z.string().optional(),
  fieldName: z.string().optional(),
  formRepeatKey: z.string().optional(),
  itemGroupRepeatKey: z.string().optional(),
  previousValue: z.unknown().optional(),
  newValue: z.unknown().optional(),
  userRole: z.string().optional(),
  reasonForChange: z.string().optional(),
  diagnosticId: z.string().optional(),
  details: z.unknown().optional(),
});
export type UniversalAuditTrailEntry = z.infer<typeof AuditTrailEntrySchema>;

export const ElectronicSignatureSchema = z.object({
  id: z.string().min(1),
  subjectId: z.string().min(1),
  formId: z.string().min(1),
  visitId: z.string().min(1),
  signedBy: z.string(),
  userRole: z.string(),
  timestamp: z.string(),
  meaning: z.enum([
    "Author",
    "Investigator Approval",
    "Data Lock",
    "Monitor Verification",
  ]),
  digest: z.string(),
});

export const EDCQuerySchema = z.object({
  id: z.string().min(1),
  fieldId: z.string().min(1),
  fieldName: z.string(),
  ruleId: z.string().optional(),
  formId: z.string().min(1),
  visitId: z.string().min(1),
  subjectId: z.string().min(1),
  formRepeatKey: z.string().optional(),
  itemGroupRepeatKey: z.string().optional(),
  status: z.enum(["Open", "Answered", "Closed", "Cancelled"]),
  severity: z.enum(["info", "warning", "error"]),
  message: z.string(),
  raisedBy: z.string(),
  raisedAt: z.string(),
  response: z.string().optional(),
  respondedBy: z.string().optional(),
  respondedAt: z.string().optional(),
  resolvedBy: z.string().optional(),
  resolvedAt: z.string().optional(),
  resolutionReason: z.string().optional(),
});

export const EdcSimulationStateSchema = z.object({
  auditLog: z.array(AuditTrailEntrySchema).optional(),
  signatures: z.array(ElectronicSignatureSchema).optional(),
  formValues: z
    .record(
      z.string(),
      z.union([z.string(), z.number(), z.boolean(), z.null()])
    )
    .optional(),
  sdvMap: z
    .record(
      z.string(),
      z.object({
        verified: z.boolean(),
        timestamp: z.string(),
        auditedBy: z.string(),
      })
    )
    .optional(),
  lockedForms: z
    .record(
      z.string(),
      z.object({
        locked: z.boolean(),
        lockedBy: z.string(),
        timestamp: z.string(),
      })
    )
    .optional(),
  queries: z.array(EDCQuerySchema).optional(),
  availableSubjects: z.array(z.string()).optional(),
  repeatInstances: z.record(z.string(), z.array(z.string())).optional(),
  activeRepeatKeys: z.record(z.string(), z.string()).optional(),
  retiredRepeatKeys: z.record(z.string(), z.array(z.string())).optional(),
});
export type UniversalEdcSimulationState = z.infer<
  typeof EdcSimulationStateSchema
>;

export const StudyProvenanceSchema = z.object({
  derivedFromBaselineId: z.string().optional(),
  derivedFromVersionTag: z.string().optional(),
  restoredAt: z.string().optional(),
  restoredBy: z.string().optional(),
  notes: z.string().optional(),
  sourceFormat: z.string().optional(),
  sourceVersion: z.string().optional(),
  importedAt: z.string().optional(),
  importedBy: z.string().optional(),
  timestamp: z.string().optional(),
  author: z.string().optional(),
});
export type UniversalStudyProvenance = z.infer<typeof StudyProvenanceSchema>;

/** Lineage of a personal-library block inside a study (#681). */
export const StudyLibraryUseSchema = z.object({
  id: z.string().min(1),
  entryId: z.string().min(1),
  entryName: z.string(),
  entryVersion: z.number(),
  insertedAt: z.string(),
  formId: z.string(),
  sectionId: z.string(),
  idMap: z.record(z.string(), z.string()),
  variableMap: z.record(z.string(), z.string()),
  upgradeHistory: z
    .array(
      z.object({
        fromVersion: z.number(),
        toVersion: z.number(),
        appliedAt: z.string(),
        previousIdMap: z.record(z.string(), z.string()),
        previousVariableMap: z.record(z.string(), z.string()),
        resolutions: z.record(z.string(), z.enum(["current", "incoming"])),
        incomingChangeCount: z.number(),
        localCustomizationCount: z.number(),
        conflictCount: z.number(),
      })
    )
    .optional(),
});

// 9. Root Universal Study Protocol Schema
export const UniversalCrfProtocolSchema = z.object({
  $schema: z.string().optional(),
  schemaVersion: z.string().default("1.0.0"),
  id: z.string().min(1),
  protocolNumber: z.string().min(1).optional(),
  protocolId: z.string().min(1).optional(),
  studyName: z.string().optional(),
  title: z.string().optional(),
  phase: z.string().default("Phase III"),
  sponsor: z.string().default("Clinical Sponsor"),
  therapeuticArea: z.string().default("General Medicine"),
  version: z.string().default("1.0"),
  lastModified: z.string().default("1970-01-01T00:00:00.000Z"),
  forms: z.array(UniversalCrfFormSchema).default([]),
  visits: z.array(UniversalCrfVisitSchema).default([]),
  codelists: z.array(CodelistDefinitionSchema).default([]),
  rules: z.array(EditCheckRuleSchema).optional(),
  branding: UniversalCrfBrandingSchema.optional(),
  arms: z.array(StudyArmSchema).default([]),
  epochs: z.array(StudyEpochSchema).default([]),
  cohorts: z.array(StudyCohortSchema).default([]),
  population: StudyPopulationPlanSchema.optional(),
  eligibilityCriteria: z.array(StudyEligibilityCriterionSchema).optional(),
  objectives: z.array(StudyObjectiveSchema).optional(),
  interventions: z.array(StudyInterventionPlanSchema).optional(),
  biomedicalConcepts: z.array(BiomedicalConceptSchema).default([]),
  testScenarios: z.array(TestScenarioSchema).default([]),
  reviewThreads: z.array(StudyReviewThreadSchema).optional(),
  simulationState: EdcSimulationStateSchema.optional(),
  provenance: StudyProvenanceSchema.optional(),
  auditTrail: z.array(AuditTrailEntrySchema).optional(),
  auditLog: z.array(AuditTrailEntrySchema).optional(),
  libraryUses: z.array(StudyLibraryUseSchema).optional(),
});
export type UniversalCrfProtocol = z.infer<typeof UniversalCrfProtocolSchema>;
export const UniversalStudyProtocolSchema = UniversalCrfProtocolSchema;
export type UniversalStudyProtocol = UniversalCrfProtocol;

// 10. Validation & Serialization Utilities

/**
 * Fills the identifiers a StudyProtocol always has but an older or
 * hand-written file may omit, the same way the USDM import names them.
 */
function toStudyProtocol(data: UniversalCrfProtocol): StudyProtocol {
  const protocolNumber = data.protocolNumber ?? data.protocolId ?? data.id;
  return {
    ...data,
    protocolNumber,
    studyName: data.studyName ?? data.title ?? protocolNumber,
    visits: data.visits.map((visit) => ({
      ...visit,
      oid: visit.oid ?? `SE.${visit.id.toUpperCase()}`,
    })),
  };
}

export interface UniversalCrfValidationResult {
  success: boolean;
  study?: StudyProtocol;
  errors: Array<{ path: string; message: string; code?: string }>;
}

/**
 * Validates any JSON object against the Universal CRF Protocol specification.
 */
export function validateUniversalCrf(
  data: unknown
): UniversalCrfValidationResult {
  const result = UniversalCrfProtocolSchema.safeParse(data);
  if (result.success) {
    return {
      success: true,
      study: toStudyProtocol(result.data),
      errors: [],
    };
  }

  return {
    success: false,
    errors: result.error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
      code: issue.code,
    })),
  };
}

/**
 * Parses raw JSON string or object into a typed StudyProtocol.
 * Throws a descriptive Error on schema or canonical invariant violation.
 */
export function parseUniversalCrf(raw: string | object): StudyProtocol {
  const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
  const validation = validateUniversalCrf(parsed);
  if (!validation.success) {
    const errorDetails = validation.errors
      .slice(0, 5)
      .map((e) => `[${e.path}]: ${e.message}`)
      .join(", ");
    throw new Error(`Universal CRF validation failed: ${errorDetails}`);
  }
  toCanonicalCrfDocument(validation.study!, { mode: "strict" });
  return validation.study!;
}

/**
 * Parses a Universal CRF YAML (`.yaml` / `.yml`) document via the pure AST lexer
 * and validates both schema and `CanonicalCrfDocument` invariants.
 */
export function parseUniversalCrfYaml(raw: string): StudyProtocol {
  if (!raw || typeof raw !== "string" || !raw.trim()) {
    throw new Error("Universal CRF YAML validation failed: Empty YAML payload");
  }
  const parsed = parseYaml(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(
      "Universal CRF YAML validation failed: Root YAML node must be a mapping object"
    );
  }
  return parseUniversalCrf(parsed as object);
}

function buildValidatedUniversalPayload(
  study: StudyProtocol
): Record<string, unknown> {
  if (!study || typeof study !== "object" || Array.isArray(study)) {
    throw new Error(
      "Universal CRF validation failed: Study protocol must be an object"
    );
  }

  const rawRecord = study as unknown as Record<string, unknown>;
  const hasExplicitEmptyProtoNum =
    typeof rawRecord.protocolNumber === "string" &&
    rawRecord.protocolNumber.trim() === "" &&
    typeof rawRecord.protocolId !== "string";

  if (hasExplicitEmptyProtoNum) {
    throw new Error(
      "Universal CRF validation failed: [protocolNumber]: String must contain at least 1 character(s)"
    );
  }

  toCanonicalCrfDocument(study, { mode: "strict" });

  const normalizedProtoNum =
    typeof rawRecord.protocolNumber === "string" &&
    rawRecord.protocolNumber.trim().length > 0
      ? rawRecord.protocolNumber
      : undefined;

  const candidatePayload: Record<string, unknown> = {
    $schema:
      typeof rawRecord.$schema === "string" && rawRecord.$schema.trim()
        ? rawRecord.$schema
        : getUniversalCrfSchemaUrl(),
    schemaVersion:
      typeof rawRecord.schemaVersion === "string" &&
      rawRecord.schemaVersion.trim()
        ? rawRecord.schemaVersion
        : "1.0.0",
    ...study,
    ...(normalizedProtoNum !== undefined
      ? { protocolNumber: normalizedProtoNum }
      : {}),
    lastModified:
      typeof study.lastModified === "string" && study.lastModified.trim()
        ? study.lastModified
        : "1970-01-01T00:00:00.000Z",
  };

  if (normalizedProtoNum === undefined) {
    delete candidatePayload.protocolNumber;
  }

  const validation = validateUniversalCrf(candidatePayload);
  if (!validation.success) {
    const errorDetails = validation.errors
      .slice(0, 5)
      .map((e) => `[${e.path}]: ${e.message}`)
      .join(", ");
    throw new Error(`Universal CRF validation failed: ${errorDetails}`);
  }

  return candidatePayload;
}

/**
 * Serializes a StudyProtocol to Universal CRF JSON string after validating
 * `CanonicalCrfDocument` and `UniversalCrfProtocolSchema` invariants.
 */
export function exportUniversalCrfJson(
  study: StudyProtocol,
  pretty = true
): string {
  const payload = buildValidatedUniversalPayload(study);
  return pretty ? JSON.stringify(payload, null, 2) : JSON.stringify(payload);
}

/**
 * Lossless Zero-dependency YAML Serializer for Universal CRF.
 * Validates `CanonicalCrfDocument` invariants on encode and serializes all study protocol
 * attributes 1:1 without data loss, omitting redundant summary count fields.
 */
export function exportUniversalCrfYaml(study: StudyProtocol): string {
  const cleanUndefined = (obj: unknown): unknown => {
    if (obj === undefined) {
      return undefined;
    }
    if (obj === null) {
      return null;
    }
    if (Array.isArray(obj)) {
      return obj
        .map((item) => cleanUndefined(item))
        .filter((item) => item !== undefined);
    }
    if (typeof obj === "object") {
      const cleaned: Record<string, unknown> = {};
      for (const [key, val] of Object.entries(obj as Record<string, unknown>)) {
        if (
          key === "formsCount" ||
          key === "visitsCount" ||
          key === "sectionsCount" ||
          key === "fieldsCount" ||
          key === "rulesCount"
        ) {
          continue;
        }
        const cleanedVal = cleanUndefined(val);
        if (cleanedVal !== undefined) {
          cleaned[key] = cleanedVal;
        }
      }
      return cleaned;
    }
    return obj;
  };

  const validatedPayload = buildValidatedUniversalPayload(study);
  const payload = cleanUndefined(validatedPayload);

  const formatYamlKey = (key: string): string => {
    const isSafeBareKey =
      /^[A-Za-z0-9_$][A-Za-z0-9_$.-]*$/.test(key) &&
      !/^(true|false|null|yes|no|on|off)$/i.test(key) &&
      Number.isNaN(Number(key));
    return isSafeBareKey ? key : JSON.stringify(key);
  };

  const toYaml = (obj: unknown, indent = 0): string => {
    const pad = "  ".repeat(indent);
    if (obj === null || obj === undefined) return "null";
    if (typeof obj === "string") {
      const needsQuoting =
        obj.length === 0 ||
        obj.trim() !== obj ||
        /[\x00-\x1f\x7f\u0085\u2028\u2029\ufeff\\`~]/.test(obj) ||
        obj.includes("\n") ||
        obj.includes(":") ||
        obj.includes("#") ||
        obj.includes("[") ||
        obj.includes("]") ||
        obj.includes("{") ||
        obj.includes("}") ||
        obj.includes(",") ||
        obj.includes("*") ||
        obj.includes("&") ||
        obj.includes("!") ||
        obj.includes("|") ||
        obj.includes(">") ||
        obj.includes("'") ||
        obj.includes('"') ||
        obj.includes("%") ||
        obj.includes("@") ||
        obj === "---" ||
        obj === "..." ||
        /^[-?:=]\s/.test(obj) ||
        /^[-?:=]$/.test(obj) ||
        /^(true|false|null|yes|no|on|off)$/i.test(obj) ||
        !isNaN(Number(obj));
      return needsQuoting ? JSON.stringify(obj) : obj;
    }
    if (typeof obj === "number" || typeof obj === "boolean") return String(obj);
    if (Array.isArray(obj)) {
      if (obj.length === 0) return "[]";
      return obj
        .map((item) => {
          if (typeof item === "object" && item !== null) {
            const nested = toYaml(item, indent + 1);
            const lines = nested.split("\n");
            const first = lines[0].trimStart();
            const rest = lines.slice(1).join("\n");
            return `${pad}- ${first}${rest ? `\n${rest}` : ""}`;
          }
          return `${pad}- ${toYaml(item, indent + 1)}`;
        })
        .join("\n");
    }
    if (typeof obj === "object") {
      const keys = Object.keys(obj as Record<string, unknown>).filter(
        (k) => k !== "__proto__" && k !== "constructor" && k !== "prototype"
      );
      if (keys.length === 0) return "{}";
      return keys
        .map((k) => {
          const formattedKey = formatYamlKey(k);
          const val = (obj as Record<string, unknown>)[k];
          if (
            typeof val === "object" &&
            val !== null &&
            (Array.isArray(val) ? val.length > 0 : Object.keys(val).length > 0)
          ) {
            return `${pad}${formattedKey}:\n${toYaml(val, indent + 1)}`;
          }
          return `${pad}${formattedKey}: ${toYaml(val, indent)}`;
        })
        .join("\n");
    }
    return String(obj);
  };

  return `# Universal Clinical Research Form (CRF) Specification v1.0.0\n# Generated by CRF Studio Engine\n\n${toYaml(payload)}`;
}

// 11. CLI Command Generation Helpers

/**
 * Generates the CLI subcommand string to add this field via terminal.
 *
 * Every value is serialized as one literal POSIX shell word, so a label or
 * unit cannot run a substitution or add a second command when the line is
 * pasted into a shell (CodeQL alerts 3 and 4, #3812 and #3813).
 */
export function generateCliCommandForField(
  domain: string,
  field: CRFField
): string {
  const argv = [
    "crf",
    "add",
    "field",
    domain,
    "--var",
    field.variableName,
    "--type",
    field.dataType,
  ];
  if (field.label) {
    argv.push("--label", field.label);
  }
  if (field.required) {
    argv.push("--required");
  }
  if (field.unit) {
    argv.push("--unit", field.unit);
  }
  if (Number.isInteger(field.columnSpan) && field.columnSpan !== 6) {
    argv.push("--span", String(field.columnSpan));
  }
  if (field.calculationFormula) {
    argv.push("--calc", field.calculationFormula);
  }
  return formatPosixCommand(argv);
}

/**
 * Generates the CLI subcommand string to scaffold a form via terminal.
 *
 * The domain and the name each become one literal POSIX shell word through
 * the same serializer as the field command, so an imported form name cannot
 * run a substitution when the line is pasted into a shell (CodeQL alert 5,
 * issue 3814).
 */
export function generateCliCommandForForm(form: CRFForm): string {
  return formatPosixCommand([
    "crf",
    "add",
    "form",
    form.domain,
    "--name",
    form.name,
  ]);
}

// 12. Protocol Semantic Diff Engine

export interface ProtocolDiffSummary {
  protocolNumber: string;
  hasChanges: boolean;
  addedForms: string[];
  removedForms: string[];
  modifiedForms: Array<{
    formId: string;
    domain: string;
    addedFields: string[];
    removedFields: string[];
    modifiedFields: string[];
    addedRules: string[];
    removedRules: string[];
  }>;
  addedVisits: string[];
  removedVisits: string[];
  addedArms: string[];
  removedArms: string[];
  addedEpochs: string[];
  removedEpochs: string[];
  addedCohorts: string[];
  removedCohorts: string[];
  addedConcepts: string[];
  removedConcepts: string[];
}

/**
 * Performs semantic protocol comparison between two StudyProtocol objects.
 */
export function diffUniversalCrfStudies(
  studyA: StudyProtocol,
  studyB: StudyProtocol
): ProtocolDiffSummary {
  const formMapA = new Map(studyA.forms.map((f) => [f.id, f]));
  const formMapB = new Map(studyB.forms.map((f) => [f.id, f]));

  const addedForms: string[] = [];
  const removedForms: string[] = [];
  const modifiedForms: ProtocolDiffSummary["modifiedForms"] = [];

  for (const [id, formB] of formMapB.entries()) {
    if (!formMapA.has(id)) {
      addedForms.push(`${formB.domain} (${formB.name})`);
    } else {
      const formA = formMapA.get(id)!;
      const fieldsA = new Map(
        formA.sections
          .flatMap((s) => s.fields)
          .map((fld) => [fld.variableName, fld])
      );
      const fieldsB = new Map(
        formB.sections
          .flatMap((s) => s.fields)
          .map((fld) => [fld.variableName, fld])
      );

      const addedFields: string[] = [];
      const removedFields: string[] = [];
      const modifiedFields: string[] = [];

      for (const [vName, fB] of fieldsB.entries()) {
        if (!fieldsA.has(vName)) {
          addedFields.push(vName);
        } else {
          const fA = fieldsA.get(vName)!;
          if (
            fA.dataType !== fB.dataType ||
            fA.required !== fB.required ||
            fA.label !== fB.label ||
            fA.unit !== fB.unit ||
            fA.allowPartial !== fB.allowPartial ||
            fA.preventFutureDate !== fB.preventFutureDate ||
            fA.allowNullFlavor !== fB.allowNullFlavor ||
            fA.requirementTier !== fB.requirementTier ||
            fA.requiresSdv !== fB.requiresSdv ||
            fA.isBlinded !== fB.isBlinded
          ) {
            modifiedFields.push(vName);
          }
        }
      }

      for (const vName of fieldsA.keys()) {
        if (!fieldsB.has(vName)) {
          removedFields.push(vName);
        }
      }

      const rulesA = new Set((formA.rules || []).map((r) => r.name || r.id));
      const rulesB = new Set((formB.rules || []).map((r) => r.name || r.id));

      const addedRules = [...rulesB].filter((r) => !rulesA.has(r));
      const removedRules = [...rulesA].filter((r) => !rulesB.has(r));

      if (
        addedFields.length > 0 ||
        removedFields.length > 0 ||
        modifiedFields.length > 0 ||
        addedRules.length > 0 ||
        removedRules.length > 0
      ) {
        modifiedForms.push({
          formId: id,
          domain: formB.domain,
          addedFields,
          removedFields,
          modifiedFields,
          addedRules,
          removedRules,
        });
      }
    }
  }

  for (const [id, formA] of formMapA.entries()) {
    if (!formMapB.has(id)) {
      removedForms.push(`${formA.domain} (${formA.name})`);
    }
  }

  const visitIdsA = new Set((studyA.visits || []).map((v) => v.oid || v.id));
  const visitIdsB = new Set((studyB.visits || []).map((v) => v.oid || v.id));

  const addedVisits = [...visitIdsB].filter((v) => !visitIdsA.has(v));
  const removedVisits = [...visitIdsA].filter((v) => !visitIdsB.has(v));

  // Graph entities diffing
  const armsA = new Set((studyA.arms || []).map((a) => a.id));
  const armsB = new Set((studyB.arms || []).map((a) => a.id));
  const addedArms = [...armsB].filter((a) => !armsA.has(a));
  const removedArms = [...armsA].filter((a) => !armsB.has(a));

  const epochsA = new Set((studyA.epochs || []).map((e) => e.id));
  const epochsB = new Set((studyB.epochs || []).map((e) => e.id));
  const addedEpochs = [...epochsB].filter((e) => !epochsA.has(e));
  const removedEpochs = [...epochsA].filter((e) => !epochsB.has(e));

  const cohortsA = new Set((studyA.cohorts || []).map((c) => c.id));
  const cohortsB = new Set((studyB.cohorts || []).map((c) => c.id));
  const addedCohorts = [...cohortsB].filter((c) => !cohortsA.has(c));
  const removedCohorts = [...cohortsA].filter((c) => !cohortsB.has(c));

  const conceptsA = new Set((studyA.biomedicalConcepts || []).map((c) => c.id));
  const conceptsB = new Set((studyB.biomedicalConcepts || []).map((c) => c.id));
  const addedConcepts = [...conceptsB].filter((c) => !conceptsA.has(c));
  const removedConcepts = [...conceptsA].filter((c) => !conceptsB.has(c));

  const hasChanges =
    addedForms.length > 0 ||
    removedForms.length > 0 ||
    modifiedForms.length > 0 ||
    addedVisits.length > 0 ||
    removedVisits.length > 0 ||
    addedArms.length > 0 ||
    removedArms.length > 0 ||
    addedEpochs.length > 0 ||
    removedEpochs.length > 0 ||
    addedCohorts.length > 0 ||
    removedCohorts.length > 0 ||
    addedConcepts.length > 0 ||
    removedConcepts.length > 0;

  return {
    protocolNumber: studyB.protocolNumber || "STUDY01",
    hasChanges,
    addedForms,
    removedForms,
    modifiedForms,
    addedVisits,
    removedVisits,
    addedArms,
    removedArms,
    addedEpochs,
    removedEpochs,
    addedCohorts,
    removedCohorts,
    addedConcepts,
    removedConcepts,
  };
}
