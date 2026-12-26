/**
 * Study Data Pipeline: lightweight UI metadata constants (ADR 0065).
 *
 * Pure constants and static scenario metadata with zero runtime engine imports
 * so client components can display package paths, conformance versions, and
 * messy-data scenarios without pulling the pipeline engine into the main thread.
 */
import type { MessyDataScenario } from "./types";

/** Folder of the SDTM tabulation datasets. */
export const SDTM_PACKAGE_DIR = "m5/datasets/tabulations/sdtm";
/** Folder of the ADaM analysis datasets. */
export const ADAM_PACKAGE_DIR = "m5/datasets/analysis/adam";
/** The cSDRG-lite, beside the SDTM datasets it describes. */
export const CSDRG_PATH = `${SDTM_PACKAGE_DIR}/csdrg.html`;
/** The ADRG-lite, beside the ADaM datasets it describes. */
export const ADRG_PATH = `${ADAM_PACKAGE_DIR}/adrg.html`;
/** Version of the package layout and manifest shape. */
export const PACKAGE_FORMAT_VERSION = "1.0";

/** Version of the local SDTMIG and ADaMIG conformance ruleset. */
export const CONFORMANCE_RULES_VERSION = "1.9.1";
/** Canonical CDISC Open Rules Engine (CORE) reference URL. */
export const CDISC_CORE_URL = "https://www.cdisc.org/core";

/** Every messy-data scenario, in the order they are applied. */
export const MESSY_DATA_SCENARIOS: readonly MessyDataScenario[] = Object.freeze(
  [
    {
      id: "impossible-date",
      title: "Impossible date",
      description:
        "An adverse event onset is recorded as 30 February, a date that does not exist.",
      expected: {
        findings: ["SD-017"],
        derivation:
          "AESTDY stays missing rather than being computed from a rolled-over date, and ADAE leaves ASTDT missing without imputing it.",
      },
    },
    {
      id: "partial-end-date",
      title: "Partial end date",
      description:
        "An adverse event end date is recorded to the month only, as a site might when the day is unknown.",
      expected: {
        findings: [],
        derivation:
          "ADAE imputes AENDT to the end of that month, capped at the last contact date, and flags the imputed day (AENDTF = D).",
      },
    },
    {
      id: "ae-before-first-dose",
      title: "Adverse event before first dose",
      description:
        "A post-dose adverse event is moved to three days before the first dose.",
      expected: {
        findings: ["SD-034"],
        derivation:
          "The event stays in AE with a negative AESTDY and is not treatment-emergent in ADAE (TRTEMFL = N).",
      },
    },
    {
      id: "missing-baseline",
      title: "Missing baseline",
      description:
        "Every vital signs record on or before the first dose is removed, so the subject has no baseline value.",
      expected: {
        findings: [],
        derivation:
          "ADVS keeps the subject's post-baseline records with BASE and CHG missing and no baseline flag; nothing is carried back or imputed.",
      },
    },
    {
      id: "no-post-baseline",
      title: "No post-baseline value",
      description:
        "Every vital signs and laboratory record after the first dose is removed; the visits still happened.",
      expected: {
        findings: [],
        derivation:
          "ADVS and ADLB keep only the baseline records, so the subject has no change from baseline and drops out of by-visit summaries.",
      },
    },
    {
      id: "off-codelist-extensible",
      title: "Off-codelist term, extensible list",
      description:
        "Causality is recorded as UNASSESSABLE, a term the sponsor-defined, extensible AEREL list does not hold.",
      expected: {
        findings: ["SD-023"],
        derivation:
          "The value is kept as collected and flagged as a warning to review as a codelist extension; nothing downstream fails.",
      },
    },
    {
      id: "off-codelist-non-extensible",
      title: "Off-codelist term, non-extensible list",
      description:
        "Sex is recorded as FEMALE, the decode, instead of the submission value F. The SEX codelist is not extensible.",
      expected: {
        findings: ["SD-021"],
        derivation:
          "The value is kept as collected and reported as an error, since a non-extensible codelist admits no other value.",
      },
    },
    {
      id: "duplicate-record",
      title: "Duplicate record",
      description:
        "A post-dose vital signs measurement is entered twice, with the same date, test and result.",
      expected: {
        findings: ["SD-036"],
        derivation:
          "Both records are kept in VS and ADVS, but only one carries ANL01FL at that analysis visit, so the measurement is never summarized twice.",
      },
    },
    {
      id: "unit-change",
      title: "Unit change mid-study",
      description:
        "After the first dose the laboratory reports glucose in mg/dL instead of mmol/L, with values converted at the site.",
      expected: {
        findings: ["SD-039"],
        derivation:
          "SDTM converts LBSTRESN back to mmol/L, so ADLB AVAL, BASE and CHG are the same as if the unit had never changed.",
      },
    },
    {
      id: "lab-retest-same-day",
      title: "Same-day laboratory retest",
      description:
        "A post-dose laboratory test is repeated later the same day and gives a slightly different result.",
      expected: {
        findings: [],
        derivation:
          "Both results are kept in LB and ADLB at the same analysis visit; ANL01FL goes to the first result of the day (the lower LBSEQ) and the retest stays unflagged.",
      },
    },
    {
      id: "unscheduled-visit-in-window",
      title: "Unscheduled visit inside a window",
      description:
        "The day after a scheduled visit held on its target day, the subject returns for an unscheduled visit and vital signs are measured again.",
      expected: {
        findings: [],
        derivation:
          "SDTM keeps the visit as VISITNUM 99 UNSCHEDULED. ADVS assigns its records to the analysis visit whose window contains them, and ANL01FL stays on the scheduled record, which is closer to the target day.",
      },
    },
    {
      id: "rescreened-subject",
      title: "Rescreened subject",
      description:
        "A screen failure is screened again four weeks later and the site records the second screening under the same subject number.",
      expected: {
        findings: ["SD-035", "AD-002"],
        derivation:
          "DM and ADSL each hold two records for the subject. The pipeline keeps both rather than merging them silently, and the run fails conformance until the rescreen is given its own subject number.",
      },
    },
    {
      id: "death-during-treatment",
      title: "Death during treatment",
      description:
        "A subject dies two days after their second post-dose visit, while still on treatment; no later visits take place.",
      expected: {
        findings: [],
        derivation:
          "DM records the death with DTHFL = Y and DTHDTC, the date of the DEATH disposition event. ADSL ends treatment on the date of death (TRTEDT), sets DTHDT to it, and records EOSSTT = DISCONTINUED and DCSREAS = DEATH. ADTTE censors time to discontinuation for an adverse event at the death, as discontinuation for another reason.",
      },
    },
    {
      id: "withdrawal-before-week-12",
      title: "Withdrawal before Week 12",
      description:
        "A subject withdraws consent two days after their second post-dose visit, before the Week 12 primary visit.",
      expected: {
        findings: [],
        derivation:
          "ADSL records EOSSTT = DISCONTINUED and DCSREAS = WITHDRAWAL BY SUBJECT. ADVS carries the last on-treatment value forward to the missed visits as DTYPE = LOCF records, none of them flagged ANL01FL.",
      },
    },
    {
      id: "randomized-not-dosed",
      title: "Randomized, never dosed",
      description:
        "A subject is randomized and withdraws the same day, before the first dose: no exposure record and no later visit.",
      expected: {
        findings: [],
        derivation:
          "DM keeps the randomized arm in ARMCD and ARM, leaves ACTARMCD and ACTARM missing with ARMNRS = ASSIGNED, NOT TREATED, and SE holds only the screening element. ADSL keeps TRT01P as the randomized arm, with SAFFL = N and ITTFL = N, since the Full Analysis Set needs a dose (ADR 0069). CDISC CORE reports RFENDTC missing although ARM is set (CORE-000191): RFENDTC is last exposure, as RFXENDTC is, and filling it would break CORE-000192, which wants RFENDTC blank whenever ARMNRS is set.",
      },
    },
    {
      id: "unplanned-treatment",
      title: "Unplanned treatment",
      description:
        "A subject is dispensed Demoxacin 40 mg, a dose no arm of the protocol plans, for the whole treatment period.",
      expected: {
        findings: [],
        derivation:
          "DM keeps the randomized arm in ARMCD and ARM, leaves ACTARMCD and ACTARM missing with ARMNRS = UNPLANNED TREATMENT and ACTARMUD = the treatment received, and SE records the treatment period as an unplanned element (ETCD = UNPLAN). ADSL keeps TRT01P as the randomized arm and sets TRT01A to the treatment received. The safety tables have a column only for each planned treatment, so they leave the subject out (#3673). CDISC CORE reports RFENDTC set although ARMNRS is (CORE-000192), a rule written for screen failures; an assigned, treated subject needs RFENDTC under CORE-000191.",
      },
    },
    {
      id: "qtcf-outlier",
      title: "QTcF outlier on treatment",
      description:
        "At the first post-dose ECG, the QT interval is raised so that QTcF reaches 530 ms, more than 60 ms above the subject's baseline.",
      expected: {
        findings: ["AD-014"],
        derivation:
          "ADEG derives QTcF from the raised QT and flags the record CRIT1FL = Y (QTcF > 500 ms) and CRIT2FL = Y (increase from baseline > 60 ms), the ICH E14 categorical thresholds. The collected QT is kept as recorded.",
      },
    },
    {
      id: "ecg-missing-rr",
      title: "ECG without an RR interval",
      description:
        "The RR interval of the first post-dose ECG is not recorded; the QT, PR, QRS and heart rate of that ECG are.",
      expected: {
        findings: ["AD-015"],
        derivation:
          "ADEG keeps the ECG's other intervals but derives no QTcF for it, since Fridericia's correction needs RR, and nothing is imputed. The analysis reviewer guide lists the ECG under AD-015 as an injected finding.",
      },
    },
  ]
);
