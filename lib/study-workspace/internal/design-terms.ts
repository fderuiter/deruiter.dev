import { CLINICAL_STANDARDS_PROFILE } from "@/lib/clinical-standards";
import type { StudyDesignTerm } from "../types";

/**
 * Coded terms the design grid offers when the person adds an arm or an
 * epoch. Each code is a CDISC term from the pinned CT package
 * (`CLINICAL_STANDARDS_PROFILE.CT`), checked by the CT subset test. None is
 * picked for the person: adding an arm or epoch names its type.
 */

/** Arm types: the Arm Type codelist terms. */
export const STUDY_ARM_TYPES: readonly StudyDesignTerm[] = [
  { code: "C174266", decode: "Experimental Arm" },
  { code: "C174267", decode: "Active Comparator Arm" },
  { code: "C174268", decode: "Placebo Comparator Arm" },
  { code: "C174269", decode: "Sham Comparator Arm" },
  { code: "C174270", decode: "No Intervention Arm" },
];

/** Trial phases: the Trial Phase Response codelist terms. */
export const STUDY_PHASE_TYPES: readonly StudyDesignTerm[] = [
  { code: "C15600", decode: "Phase I Trial" },
  { code: "C15693", decode: "Phase I/II Trial" },
  { code: "C15601", decode: "Phase II Trial" },
  { code: "C15602", decode: "Phase III Trial" },
  { code: "C15603", decode: "Phase IV Trial" },
];

/** Sponsor organization type term used when creating a study identifier scope. */
export const CLINICAL_STUDY_SPONSOR: StudyDesignTerm = {
  code: "C70793",
  decode: "Clinical Study Sponsor",
};

/**
 * Epoch types: the terms of the SDTM Epoch codelist (C99079), in the
 * order a study usually runs through them.
 */
export const STUDY_EPOCH_TYPES: readonly StudyDesignTerm[] = [
  { code: "C199844", decode: "Pre-Screening" },
  { code: "C202487", decode: "Screening" },
  { code: "C98779", decode: "Run-In" },
  { code: "C125938", decode: "Baseline" },
  { code: "C42872", decode: "Washout" },
  { code: "C101526", decode: "Treatment" },
  { code: "C102255", decode: "Blinded Treatment" },
  { code: "C102256", decode: "Open Label Treatment" },
  { code: "C123453", decode: "Induction Treatment" },
  { code: "C123452", decode: "Continuation Treatment" },
  { code: "C209541", decode: "Intervention" },
  { code: "C210380", decode: "Product Exposure" },
  { code: "C165873", decode: "Observation" },
  { code: "C202578", decode: "Follow-Up" },
  { code: "C202577", decode: "Long-Term Follow-Up" },
];

/** Intervention roles: the Study Intervention Role codelist (C207417). */
export const STUDY_INTERVENTION_ROLES: readonly StudyDesignTerm[] = [
  { code: "C41161", decode: "Experimental Intervention" },
  { code: "C68609", decode: "Active Comparator" },
  { code: "C753", decode: "Placebo" },
  { code: "C18020", decode: "Diagnostic" },
  { code: "C165822", decode: "Background Treatment" },
  { code: "C207614", decode: "Additional Required Treatment" },
  { code: "C165835", decode: "Rescue Medicine" },
  { code: "C158128", decode: "Challenge Agent" },
];

/** Intervention types: the Intervention Type codelist (C99078). */
export const STUDY_INTERVENTION_TYPES: readonly StudyDesignTerm[] = [
  { code: "C1909", decode: "Drug" },
  { code: "C307", decode: "Biologic" },
  { code: "C923", decode: "Vaccine" },
  { code: "C54696", decode: "Combination Product" },
  { code: "C16830", decode: "Medical Device" },
  { code: "C15238", decode: "Genetic" },
  { code: "C1505", decode: "Dietary Supplement" },
  { code: "C15184", decode: "Behavioral Therapy" },
  { code: "C98769", decode: "Procedure" },
  { code: "C15329", decode: "Surgery" },
  { code: "C218507", decode: "Non-Surgical Procedure" },
  { code: "C15313", decode: "Radiation" },
  { code: "C18020", decode: "Diagnostic Test" },
];

/** Encounter types: the USDM Encounter Type codelist (C188728). */
export const STUDY_ENCOUNTER_TYPES: readonly StudyDesignTerm[] = [
  { code: "C25716", decode: "Visit" },
];

/** Objective levels: the USDM Objective Level codelist (C188725). */
export const STUDY_OBJECTIVE_LEVELS: readonly StudyDesignTerm[] = [
  { code: "C85826", decode: "Primary Objective" },
  { code: "C85827", decode: "Secondary Objective" },
  { code: "C163559", decode: "Exploratory Objective" },
];

/** Endpoint levels: the USDM Endpoint Level codelist (C188726). */
export const STUDY_ENDPOINT_LEVELS: readonly StudyDesignTerm[] = [
  { code: "C94496", decode: "Primary Endpoint" },
  { code: "C139173", decode: "Secondary Endpoint" },
  { code: "C170559", decode: "Exploratory Endpoint" },
];

/** Eligibility criterion categories: the SDTM IECAT codelist (C66797). */
export const STUDY_CRITERION_CATEGORIES: readonly StudyDesignTerm[] = [
  { code: "C25532", decode: "Inclusion Criteria" },
  { code: "C25370", decode: "Exclusion Criteria" },
];

/** Planned sex terms: the SDTM Sex codelist (C66731). */
export const STUDY_SEX_TYPES: readonly StudyDesignTerm[] = [
  { code: "C16576", decode: "Female" },
  { code: "C20197", decode: "Male" },
  { code: "C45908", decode: "Intersex" },
  { code: "C17998", decode: "Unknown" },
];

/** Planned age unit terms: verified SDTM Age Unit codelist terms (C66781). */
export const STUDY_AGE_UNITS: readonly StudyDesignTerm[] = [
  { code: "C29848", decode: "Year" },
  { code: "C29844", decode: "Week" },
  { code: "C25301", decode: "Day" },
];

/** ICH E9(R1) strategies for addressing intercurrent events in an estimand. */
export const STUDY_INTERCURRENT_EVENT_STRATEGIES: readonly string[] = [
  "Treatment policy",
  "Composite variable",
  "While on treatment",
  "Hypothetical",
  "Principal stratum",
];

/** Timing type terms from the USDM Timing Type codelist (C201264). */
export const TIMING_FIXED_REFERENCE_TERM: StudyDesignTerm = {
  code: "C201358",
  decode: "Fixed Reference",
};
export const TIMING_BEFORE_TERM: StudyDesignTerm = {
  code: "C201357",
  decode: "Before",
};
export const TIMING_AFTER_TERM: StudyDesignTerm = {
  code: "C201356",
  decode: "After",
};

/** Timing anchor relationship term from Timing Relative To From (C201265). */
export const TIMING_START_TO_START_TERM: StudyDesignTerm = {
  code: "C201355",
  decode: "Start to Start",
};

/**
 * The data origin the schema requires on every arm. A new arm gets
 * "Data Generated Within Study", the term both reference studies use; the
 * grid shows it on the arm so the person can see it.
 */
export const DATA_GENERATED_WITHIN_STUDY: StudyDesignTerm = {
  code: "C188866",
  decode: "Data Generated Within Study",
};

/** The description written with that data origin. */
export const DATA_ORIGIN_DESCRIPTION = "Data collected in this study";

/** A USDM `Code` object for a term. */
export function usdmCode(id: string, term: StudyDesignTerm) {
  return {
    id,
    code: term.code,
    codeSystem: "http://www.cdisc.org",
    codeSystemVersion: CLINICAL_STANDARDS_PROFILE.CT.packageDate,
    decode: term.decode,
    instanceType: "Code" as const,
  };
}

/**
 * Masking: the Trial Blinding Schema codelist (C66735), written to the
 * design's `blindingSchema`.
 */
export const STUDY_BLINDING_SCHEMAS: readonly StudyDesignTerm[] = [
  { code: "C49659", decode: "Open Label Study" },
  { code: "C28233", decode: "Single Blind Study" },
  { code: "C15228", decode: "Double Blind Study" },
  { code: "C187674", decode: "Observer Blind Study" },
  {
    code: "C156592",
    decode: "Open Label to Treatment and Double Blind to IMP Dose",
  },
];

/**
 * Trial intent: the Trial Intent Type codelist (C66736), written to the
 * design's `intentTypes`. A design can have more than one intent.
 */
export const STUDY_INTENT_TYPES: readonly StudyDesignTerm[] = [
  { code: "C49656", decode: "Treatment Study" },
  { code: "C49657", decode: "Prevention Study" },
  { code: "C49653", decode: "Diagnosis Study" },
  { code: "C71485", decode: "Screening Study" },
  { code: "C71486", decode: "Supportive Care Study" },
  { code: "C49654", decode: "Cure Study" },
  { code: "C49655", decode: "Adverse Effect Mitigation Study" },
  { code: "C170629", decode: "Disease Modifying Treatment Study" },
  { code: "C15245", decode: "Health Services Research" },
  { code: "C15714", decode: "Basic Science" },
  { code: "C139174", decode: "Device Feasibility Study" },
];
