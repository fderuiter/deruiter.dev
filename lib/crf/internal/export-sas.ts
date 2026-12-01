/**
 * Automated SAS Export Script Generator for CRF Studio
 * Generates CDASH-modelled SAS programs (.sas) including:
 * 1. Comprehensive Header Metadata & Study Specifications
 * 2. PROC FORMAT libraries for NCI Thesaurus & Custom Codelists
 * 3. Modular DATA steps per Form/Domain with explicit ATTRIB definitions
 * 4. Synthetic Clinical Test Records for immediate validation
 * 5. Diagnostic PROC CONTENTS, PROC FREQ, and PROC PRINT steps
 */

import { standardCitation } from "@/lib/clinical-standards";
import {
  StudyProtocol,
  CRFForm,
  CRFField,
  CodelistDefinition,
  ExportSasOptions,
  CodelistOption,
} from "../types";
import { consultationUrl } from "./export-annotations";
import {
  allocateUniqueIdentifier,
  getFieldOptions,
  lookupStudyCodelist,
  NY_CODELIST,
  prepareExportContext,
  type PreparedExportContext,
  resolveFieldOptions,
  resolveStudyCodelist,
} from "./export-common";
import {
  type CapturedFormRow,
  discoverSimulationSubjects,
  extractCapturedFormRows,
  hasSimulationRecords,
  parseMultiSelectValue,
} from "./simulation-records";

/**
 * Sanitizes a string into a valid SAS variable or dataset name.
 * - Maximum 32 characters
 * - Must start with letter or underscore
 * - May contain letters, numbers, underscores
 * - Converted to uppercase
 */
export function sanitizeSasName(name: string, maxLength = 32): string {
  if (!name) return "VAR";
  let cleaned = name.trim().replace(/[^A-Za-z0-9_]/g, "_");
  if (!/^[A-Za-z_]/.test(cleaned)) {
    cleaned = `V_${cleaned}`;
  }
  return cleaned.substring(0, maxLength).toUpperCase();
}

/**
 * Formats a format name for PROC FORMAT.
 * Character formats start with $, numeric do not.
 */
export function getSasFormatName(
  codelistIdOrName: string,
  isCharacter: boolean
): string {
  const base = sanitizeSasName(codelistIdOrName.replace(/^CL_/, ""), 28);
  const suffix = "F";
  const name = `${base}${suffix}`;
  return isCharacter ? `$${name}` : name;
}

/**
 * Escapes single quotes for SAS string literals.
 */
export function escapeSasString(text: string): string {
  if (!text) return "";
  return text.replace(/'/g, "''");
}

/**
 * Determines if a codelist contains strictly numeric codes.
 */
function isNumericCodelist(codelist: CodelistDefinition): boolean {
  if (!codelist.options || codelist.options.length === 0) return false;
  return codelist.options.every(
    (opt) => !isNaN(Number(opt.code)) && opt.code.trim() !== ""
  );
}

/**
 * Maps a ClinicalDataType to SAS Variable Attributes (Type, Length, Format, Informat).
 */
export interface SasFieldAttributes {
  sasVarName: string;
  isNumeric: boolean;
  length: string;
  label: string;
  format?: string;
  informat?: string;
  codelistRef?: CodelistDefinition;
}

export interface ExpandedSasField {
  field: CRFField;
  attrs: SasFieldAttributes;
  optionCode?: string;
}

function buildFieldSasAttributes(
  field: CRFField,
  codelist: CodelistDefinition | undefined,
  nyCodelist: CodelistDefinition | undefined
): SasFieldAttributes {
  const sasVarName = sanitizeSasName(field.variableName || field.id);
  const label = escapeSasString(
    field.cdashMetadata?.cdashLabel || field.label || sasVarName
  );
  const hasCodelist = !!codelist && codelist.options.length > 0;

  switch (field.dataType) {
    case "integer":
    case "number":
    case "calculated":
    case "vas_scale":
    case "nrs_scale":
      return {
        sasVarName,
        isNumeric: true,
        length: "8",
        label,
        format: "BEST12.",
        informat: "BEST12.",
      };

    case "date":
    case "partial_date":
    case "precision_date":
      return {
        sasVarName,
        isNumeric: false,
        length: "$10",
        label,
        format: "$10.",
        informat: "$10.",
      };

    case "time":
      return {
        sasVarName,
        isNumeric: false,
        length: "$8",
        label,
        format: "$8.",
        informat: "$8.",
      };

    case "datetime":
      return {
        sasVarName,
        isNumeric: false,
        length: "$19",
        label,
        format: "$19.",
        informat: "$19.",
      };

    case "textarea":
      return {
        sasVarName,
        isNumeric: false,
        length: "$2000",
        label,
        format: "$2000.",
        informat: "$2000.",
      };

    case "signature":
      return {
        sasVarName,
        isNumeric: false,
        length: "$64",
        label,
        format: "$64.",
        informat: "$64.",
      };

    case "single_select":
    case "radio":
      if (hasCodelist) {
        const isNum = isNumericCodelist(codelist!);
        const formatName = getSasFormatName(
          codelist!.id || codelist!.name,
          !isNum
        );
        return {
          sasVarName,
          isNumeric: isNum,
          length: isNum ? "8" : "$40",
          label,
          format: `${formatName}.`,
          informat: isNum ? "BEST12." : "$40.",
          codelistRef: codelist,
        };
      }
      return {
        sasVarName,
        isNumeric: false,
        length: "$40",
        label,
        format: "$40.",
        informat: "$40.",
      };

    case "multi_select":
    case "checkbox":
      return {
        sasVarName,
        isNumeric: false,
        length: "$1",
        label,
        format: "$NYF.",
        informat: "$1.",
        codelistRef: nyCodelist,
      };

    case "repeating_table":
    case "text":
    default:
      return {
        sasVarName,
        isNumeric: false,
        length: "$200",
        label,
        format: "$200.",
        informat: "$200.",
      };
  }
}

export function getFieldSasAttributes(
  field: CRFField,
  study: StudyProtocol
): SasFieldAttributes {
  return buildFieldSasAttributes(
    field,
    lookupStudyCodelist(study, field.codelistId),
    NY_CODELIST
  );
}

function expandSasFieldsWithOptions(
  field: CRFField,
  options: CodelistOption[],
  studyCodelist: CodelistDefinition | undefined,
  nyCodelist: CodelistDefinition | undefined,
  usedNames: Set<string>
): ExpandedSasField[] {
  if (field.dataType !== "multi_select" && field.dataType !== "checkbox") {
    const attrs = buildFieldSasAttributes(field, studyCodelist, nyCodelist);
    attrs.sasVarName = allocateUniqueIdentifier(
      attrs.sasVarName,
      usedNames,
      sanitizeSasName,
      32
    );
    return [{ field, attrs }];
  }

  const baseVar = sanitizeSasName(field.variableName || field.id);
  const fieldLabel = field.cdashMetadata?.cdashLabel || field.label || baseVar;

  if (options.length === 0) {
    const sasVarName = allocateUniqueIdentifier(
      baseVar,
      usedNames,
      sanitizeSasName,
      32
    );
    return [
      {
        field,
        attrs: {
          sasVarName,
          isNumeric: false,
          length: "$1",
          label: escapeSasString(fieldLabel),
          format: "$NYF.",
          informat: "$1.",
          codelistRef: nyCodelist,
        },
      },
    ];
  }

  const result: ExpandedSasField[] = [];
  options.forEach((opt) => {
    const rawName = `${baseVar}_${opt.code}`;
    const subVarName = allocateUniqueIdentifier(
      rawName,
      usedNames,
      sanitizeSasName,
      32
    );

    const optLabel = opt.label || opt.code;
    const combinedLabel = `${fieldLabel} - ${optLabel}`;

    result.push({
      field,
      optionCode: opt.code,
      attrs: {
        sasVarName: subVarName,
        isNumeric: false,
        length: "$1",
        label: escapeSasString(combinedLabel),
        format: "$NYF.",
        informat: "$1.",
        codelistRef: nyCodelist,
      },
    });
  });

  return result;
}

/**
 * Expands fields, converting multi_select and checkbox fields into individual dichotomous sub-variables.
 */
export function getExpandedSasAttributes(
  field: CRFField,
  study: StudyProtocol,
  usedNames = new Set<string>()
): ExpandedSasField[] {
  return expandSasFieldsWithOptions(
    field,
    getFieldOptions(field, study),
    lookupStudyCodelist(study, field.codelistId),
    NY_CODELIST,
    usedNames
  );
}

/**
 * Generates SAS Header Comments.
 */
function generateSasHeader(study: StudyProtocol, formScope?: string): string {
  const timestamp = new Date().toISOString();
  return `/*=============================================================================
  PROGRAM:      create_raw_${formScope ? formScope.toLowerCase() : "datasets"}.sas
  STUDY:        ${escapeSasString(study.protocolNumber)} (${escapeSasString(study.studyName)})
  SPONSOR:      ${escapeSasString(study.sponsor)}
  PHASE:        ${escapeSasString(study.phase)} | THERAPEUTIC AREA: ${escapeSasString(study.therapeuticArea)}
  GENERATED:    ${timestamp}
  STANDARD:     CDISC ${standardCitation("CDASHIG")} / ${standardCitation("SDTMIG")} Conformance
  DESCRIPTION:  Automated SAS dataset creation program with PROC FORMAT dictionaries,
                explicit ATTRIB specifications, synthetic test records, and
                PROC CONTENTS/FREQ data integrity validation.
  AUTHOR:       CRF Studio Automated Statistical Exporter
  CONSULTATION: Schedule Consultation: ${consultationUrl()}
=============================================================================*/

OPTIONS NODATE NONUMBER LS=132 PS=60 NOFMTERR;
TITLE1 "Study ${escapeSasString(study.protocolNumber)} - Clinical Data Acquisition";
`;
}

function renderSasProcFormat(context: PreparedExportContext): string {
  const relevantCodelists = context.activeCodelists;
  if (relevantCodelists.length === 0) {
    return `/* No codelists defined for this study */\n\n`;
  }

  let output = `/*-----------------------------------------------------------------------------
  STEP 1: PROC FORMAT - Clinical Terminology & Codelist Formats
-----------------------------------------------------------------------------*/\n`;
  output += `PROC FORMAT;\n`;

  relevantCodelists.forEach((cl) => {
    if (!cl.options || cl.options.length === 0) return;
    const isNum = isNumericCodelist(cl);
    const fmtName = getSasFormatName(cl.id || cl.name, !isNum);
    const nciComment = cl.nciCodelistCode
      ? ` | NCI Codelist: ${cl.nciCodelistCode}`
      : "";

    output += `  /* Codelist: ${escapeSasString(cl.name)}${nciComment} */\n`;
    output += `  VALUE ${fmtName}\n`;

    cl.options.forEach((opt) => {
      const escapedLabel = escapeSasString(opt.label);
      if (isNum) {
        output += `    ${opt.code} = '${escapedLabel}'\n`;
      } else {
        const escapedCode = escapeSasString(opt.code);
        output += `    '${escapedCode}' = '${escapedLabel}'\n`;
      }
    });

    if (isNum) {
      output += `    . = 'Missing / Not Done'\n`;
      output += `    OTHER = 'Unknown / Unmapped';\n\n`;
    } else {
      output += `    ' ' = 'Missing / Not Done'\n`;
      output += `    OTHER = 'Unknown / Unmapped';\n\n`;
    }
  });

  output += `RUN;\n\n`;
  return output;
}

/**
 * Generates PROC FORMAT library for study codelists.
 */
export function generateSasProcFormat(
  study: StudyProtocol,
  formsToInclude: CRFForm[]
): string {
  return renderSasProcFormat(
    prepareExportContext(study, { forms: formsToInclude })
  );
}

/**
 * Generates synthetic clinical mock data records for testing.
 */
function generateSyntheticMockData(
  form: CRFForm,
  fieldsWithAttrs: ExpandedSasField[],
  study: StudyProtocol,
  rowCount = 3
): string {
  const rows: string[][] = [];

  const visitNames =
    study.visits && study.visits.length > 0
      ? study.visits.map((v) => v.name)
      : ["Screening", "Visit 1 (Day 1)", "Visit 2 (Day 28)"];

  const discoveredSubjects = hasSimulationRecords(study)
    ? discoverSimulationSubjects(study, study.simulationState)
    : [];

  for (let i = 1; i <= rowCount; i++) {
    const subjid =
      discoveredSubjects.length > 0
        ? discoveredSubjects[(i - 1) % discoveredSubjects.length]!
        : `101-${1000 + i}`;
    const visit = visitNames[(i - 1) % visitNames.length];
    const visitNum = ((i - 1) % visitNames.length) + 1;

    const rowValues: string[] = [
      study.protocolNumber || "STUDY01",
      (form.domain || "CRF").toUpperCase(),
      subjid,
      visit,
      String(visitNum),
      "2026-03-15",
    ];

    fieldsWithAttrs.forEach(({ field, attrs, optionCode }, idx) => {
      if (field.dataType === "multi_select" || field.dataType === "checkbox") {
        const charVal = optionCode ? optionCode.charCodeAt(0) : idx;
        const isYes = (i + charVal) % 2 === 1;
        rowValues.push(isYes ? "Y" : "N");
      } else if (
        field.dataType === "number" ||
        field.dataType === "integer" ||
        field.dataType === "calculated"
      ) {
        if (field.minValue !== undefined && field.maxValue !== undefined) {
          const val = Math.round(
            field.minValue +
              ((field.maxValue - field.minValue) * i) / (rowCount + 1)
          );
          rowValues.push(String(val));
        } else if (
          attrs.sasVarName.includes("AGE") ||
          attrs.sasVarName.includes("YEAR")
        ) {
          rowValues.push(String(45 + i * 5));
        } else if (
          attrs.sasVarName.includes("WEIGHT") ||
          attrs.sasVarName.includes("WT")
        ) {
          rowValues.push(String(70 + i * 3));
        } else if (
          attrs.sasVarName.includes("HEIGHT") ||
          attrs.sasVarName.includes("HT")
        ) {
          rowValues.push(String(170 + i));
        } else if (
          attrs.sasVarName.includes("SYS") ||
          attrs.sasVarName.includes("DIAS")
        ) {
          rowValues.push(String(120 + i * 2));
        } else {
          rowValues.push(String(10 * i));
        }
      } else if (
        field.dataType === "date" ||
        field.dataType === "partial_date" ||
        field.dataType === "precision_date"
      ) {
        rowValues.push(`2026-03-0${i}`);
      } else if (field.dataType === "time") {
        rowValues.push(`08:3${i}:00`);
      } else if (field.dataType === "datetime") {
        rowValues.push(`2026-03-0${i}T08:30:00`);
      } else if (attrs.codelistRef && attrs.codelistRef.options.length > 0) {
        const opt =
          attrs.codelistRef.options[(i - 1) % attrs.codelistRef.options.length];
        rowValues.push(opt.code);
      } else if (
        field.dataType === "vas_scale" ||
        field.dataType === "nrs_scale"
      ) {
        rowValues.push(String(i * 2));
      } else {
        rowValues.push(`TEST_${attrs.sasVarName}_${i}`);
      }
    });

    rows.push(rowValues);
  }

  // Format as DATALINES with DSD CSV
  return formatSasCardsBlock(rows);
}

function formatSasCardsBlock(rows: string[][]): string {
  let datalinesStr = `  CARDS4;\n`;
  rows.forEach((row) => {
    const formattedRow = row
      .map((val) => {
        const strVal = String(val ?? "").replace(/;;;;/g, "; ; ; ;");
        if (
          strVal.includes(",") ||
          strVal.includes(";") ||
          strVal.includes('"') ||
          strVal.includes("\n") ||
          strVal.includes("\r") ||
          strVal.includes(" ") ||
          strVal.includes("'")
        ) {
          return `"${strVal.replace(/"/g, '""')}"`;
        }
        return strVal;
      })
      .join(",");
    datalinesStr += `${formattedRow}\n`;
  });
  datalinesStr += `;;;;\n`;
  return datalinesStr;
}

function generateLiveSimulationData(
  form: CRFForm,
  fieldsWithAttrs: ExpandedSasField[],
  study: StudyProtocol,
  capturedRows: CapturedFormRow[]
): string {
  const rows: string[][] = capturedRows.map((captured) => {
    const rowValues: string[] = [
      study.protocolNumber || "STUDY01",
      (form.domain || "CRF").toUpperCase(),
      captured.subjectId,
      captured.visitName,
      String(captured.visitNum),
      captured.dtcInit,
    ];

    fieldsWithAttrs.forEach(({ field, attrs, optionCode }) => {
      const raw = captured.values[field.id];
      if (field.dataType === "multi_select" || field.dataType === "checkbox") {
        if (optionCode) {
          rowValues.push(
            raw === null || raw === undefined || raw === ""
              ? ""
              : parseMultiSelectValue(String(raw), optionCode)
          );
        } else if (raw === true || raw === "true" || raw === "Y") {
          rowValues.push("Y");
        } else if (raw === false || raw === "false" || raw === "N") {
          rowValues.push("N");
        } else {
          rowValues.push("");
        }
      } else if (attrs.isNumeric) {
        if (raw === null || raw === undefined || raw === "") {
          rowValues.push(".");
        } else {
          const num = Number(raw);
          rowValues.push(Number.isFinite(num) ? String(num) : ".");
        }
      } else if (raw === null || raw === undefined) {
        rowValues.push("");
      } else {
        rowValues.push(
          typeof raw === "object" ? JSON.stringify(raw) : String(raw)
        );
      }
    });

    return rowValues;
  });

  return formatSasCardsBlock(rows);
}

function renderSasDataStepForForm(
  form: CRFForm,
  context: PreparedExportContext,
  options?: ExportSasOptions
): string {
  const { study } = context;
  const domain = sanitizeSasName(form.domain || form.id, 20);
  const prefix = options?.datasetPrefix || "raw_";
  const datasetName = `${prefix}${domain.toLowerCase()}`;
  const includeSample = options?.includeSampleData !== false;
  const includeProcContents = options?.includeProcContents !== false;
  const includeProcFreq = options?.includeProcFreq !== false;

  // Flatten fields in section order and expand multi_select / checkbox fields
  const fields = form.sections.flatMap((s) => s.fields);
  const usedNames = new Set<string>([
    "STUDYID",
    "DOMAIN",
    "USUBJID",
    "VISIT",
    "VISITNUM",
    "DTC_INIT",
  ]);

  const fieldsWithAttrs: ExpandedSasField[] = [];
  fields.forEach((field) => {
    const expanded = expandSasFieldsWithOptions(
      field,
      resolveFieldOptions(context, field),
      resolveStudyCodelist(context, field),
      context.nyCodelist,
      usedNames
    );
    expanded.forEach((item) => fieldsWithAttrs.push(item));
  });

  let code = `/*-----------------------------------------------------------------------------
  DATASET:      ${datasetName}
  FORM:         ${escapeSasString(form.name)} [Domain: ${domain}]
  DESCRIPTION:  CDASH Ingestion & Attribute Assignment Step
-----------------------------------------------------------------------------*/\n`;

  code += `DATA ${datasetName} (LABEL="CDASH Raw - ${escapeSasString(form.name)}");\n`;

  // Standard Header Identifiers ATTRIB
  code += `  /* Standard Clinical Identifiers */\n`;
  code += `  ATTRIB\n`;
  code += `    STUDYID   LENGTH=$40   LABEL="Study Identifier"               FORMAT=$40.\n`;
  code += `    DOMAIN    LENGTH=$8    LABEL="Domain Abbreviation"            FORMAT=$8.\n`;
  code += `    USUBJID   LENGTH=$50   LABEL="Unique Subject Identifier"      FORMAT=$50.\n`;
  code += `    VISIT     LENGTH=$40   LABEL="Visit Name"                     FORMAT=$40.\n`;
  code += `    VISITNUM  LENGTH=8     LABEL="Visit Number"                   FORMAT=BEST12.\n`;
  code += `    DTC_INIT  LENGTH=$10   LABEL="Form Initiation Date (ISO 8601)" FORMAT=$10.\n`;

  // Form Fields ATTRIB
  if (fieldsWithAttrs.length > 0) {
    code += `  /* Form Specific CDASH Variable Attributes */\n`;
    fieldsWithAttrs.forEach(({ attrs, field }) => {
      const formatStr = attrs.format ? ` FORMAT=${attrs.format}` : "";
      const informatStr = attrs.informat ? ` INFORMAT=${attrs.informat}` : "";
      const sdtmComment = field.cdashMetadata?.sdtmVariable
        ? ` /* Mapped to SDTM ${field.cdashMetadata.domain}.${field.cdashMetadata.sdtmVariable} */`
        : "";
      code += `    ${attrs.sasVarName.padEnd(10)} LENGTH=${attrs.length.padEnd(6)} LABEL="${attrs.label}"${formatStr}${informatStr};${sdtmComment}\n`;
    });
  }

  code += `  ;\n\n`;

  if (includeSample) {
    // Variable list for INPUT
    const allInputVars = [
      "STUDYID $",
      "DOMAIN $",
      "USUBJID $",
      "VISIT $",
      "VISITNUM",
      "DTC_INIT $",
      ...fieldsWithAttrs.map(({ attrs }) =>
        attrs.isNumeric ? attrs.sasVarName : `${attrs.sasVarName} $`
      ),
    ];

    code += `  /* Ingestion from Delimited Source / EDC Transfer */\n`;
    code += `  INFILE DATALINES4 DSD DLM=',' TRUNCOVER;\n`;
    code += `  INPUT\n    ${allInputVars.join("\n    ")};\n\n`;
    if (hasSimulationRecords(study)) {
      const capturedRows = extractCapturedFormRows(form, study);
      if (capturedRows.length > 0) {
        code += generateLiveSimulationData(
          form,
          fieldsWithAttrs,
          study,
          capturedRows
        );
      } else if (options?.strictCapturedOnly) {
        code += formatSasCardsBlock([]);
      } else {
        code += generateSyntheticMockData(form, fieldsWithAttrs, study, 3);
      }
    } else {
      code += generateSyntheticMockData(form, fieldsWithAttrs, study, 3);
    }
  }

  code += `RUN;\n\n`;

  // Validation Procedures
  if (includeProcContents) {
    code += `/* Variable Metadata Specification Audit */\n`;
    code += `PROC CONTENTS DATA=${datasetName} ORDER=VARNUM;\n`;
    code += `  TITLE2 "Variable Directory & Structural Attributes - ${datasetName}";\n`;
    code += `RUN;\n\n`;
  }

  if (includeProcFreq) {
    const categoricalVars = fieldsWithAttrs
      .filter(
        ({ attrs }) =>
          attrs.codelistRef || (attrs.format && attrs.format.includes("F."))
      )
      .map(({ attrs }) => attrs.sasVarName);

    if (categoricalVars.length > 0) {
      code += `/* Categorical Frequency Validation */\n`;
      code += `PROC FREQ DATA=${datasetName};\n`;
      code += `  TABLES ${categoricalVars.join(" ")} / MISSING;\n`;
      code += `  TITLE2 "Codelist Categorical Distribution - ${datasetName}";\n`;
      code += `RUN;\n\n`;
    }
  }

  return code;
}

/**
 * Generates a SAS DATA Step for a specific CRFForm.
 */
export function generateSasDataStepForForm(
  form: CRFForm,
  study: StudyProtocol,
  options?: ExportSasOptions
): string {
  const context = prepareExportContext(study, { forms: [form] });
  return renderSasDataStepForForm(form, context, options);
}

/**
 * Exports a single form as a self-contained SAS program.
 */
export function exportFormToSas(
  form: CRFForm,
  study: StudyProtocol,
  options?: ExportSasOptions
): string {
  const context = prepareExportContext(study, { forms: [form] });
  let output = generateSasHeader(study, form.domain || form.id);
  output += renderSasProcFormat(context);
  output += renderSasDataStepForForm(form, context, options);
  output += `/* Schedule Consultation: ${consultationUrl()} */\n`;
  return output;
}

/**
 * Exports all forms in a study into a complete SAS Clinical Program Suite.
 */
export function exportStudyToSas(
  study: StudyProtocol,
  options?: ExportSasOptions
): string {
  const context = prepareExportContext(study, options);
  const formsToExport = context.forms;

  if (formsToExport.length === 0) {
    return (
      generateSasHeader(study) +
      `/* No forms selected or available in study */\n/* Schedule Consultation: ${consultationUrl()} */\n`
    );
  }

  let output = generateSasHeader(study, context.headerScope);
  output += renderSasProcFormat(context);

  formsToExport.forEach((form, idx) => {
    output += `/*=============================================================================
  SECTION ${idx + 1}: ${form.name.toUpperCase()} (DOMAIN: ${(form.domain || form.id).toUpperCase()})
=============================================================================*/\n`;
    output += renderSasDataStepForForm(form, context, options);
  });

  output += `/* Schedule Consultation: ${consultationUrl()} */\n`;
  return output;
}
