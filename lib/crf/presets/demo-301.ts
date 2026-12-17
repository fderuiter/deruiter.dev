import { DEMO_301_USDM } from "@/lib/study-data/presets";
import type {
  BiomedicalConcept,
  CdashVariableMetadata,
  CRFField,
  CRFForm,
  StudyProtocol,
} from "../types";
import {
  CDASH_STANDARD_VARIABLES,
  PRESET_ID_STAMP,
  STANDARD_CODELISTS,
  scaffoldCdashDomain,
} from "../internal/cdisc-cdash-library";
import { importStudyFromUsdm } from "../internal/usdm-adapter";

type ScaffoldableDemoDomain = "DM" | "EX" | "AE" | "DS";

const SCAFFOLDABLE_DEMO_DOMAINS: ReadonlySet<string> = new Set<string>([
  "DM",
  "EX",
  "AE",
  "DS",
]);

const TESTED_DEMO_DOMAINS: ReadonlySet<string> = new Set<string>([
  "VS",
  "LB",
  "EG",
]);

function cdashMetadataForField(
  domain: string,
  field: CRFField
): CdashVariableMetadata {
  const stdVars = CDASH_STANDARD_VARIABLES[domain] ?? [];
  const matched = stdVars.find((v) => v.sdtmVariable === field.variableName);
  if (matched) return matched;
  return {
    domain,
    sdtmVariable: `${domain}ORRES`,
    cdashLabel: field.label,
    core: "HR",
    acrfAnnotation: `${domain}.${domain}ORRES [${domain}TESTCD=${field.variableName}]`,
    dataCategory: "Result",
  };
}

function buildDemo301Preset(): StudyProtocol {
  const imported = importStudyFromUsdm(DEMO_301_USDM);
  const conceptMetadata = new Map<
    string,
    { domain: string; field: CRFField }
  >();

  const forms: CRFForm[] = imported.forms.map((form) => {
    if (
      form.sections.length === 0 &&
      SCAFFOLDABLE_DEMO_DOMAINS.has(form.domain)
    ) {
      const scaffolded = scaffoldCdashDomain(
        form.domain as ScaffoldableDemoDomain,
        PRESET_ID_STAMP
      );
      return {
        ...scaffolded,
        id: form.id,
        name: form.name,
        domain: form.domain,
        description: form.description || scaffolded.description,
      };
    }

    if (TESTED_DEMO_DOMAINS.has(form.domain)) {
      return {
        ...form,
        sections: form.sections.map((section) => ({
          ...section,
          fields: section.fields.map((field) => {
            const enriched: CRFField = {
              ...field,
              cdashMetadata:
                field.cdashMetadata ??
                cdashMetadataForField(form.domain, field),
            };
            if (enriched.conceptId) {
              conceptMetadata.set(enriched.conceptId, {
                domain: form.domain,
                field: enriched,
              });
            }
            return enriched;
          }),
        })),
      };
    }

    return form;
  });

  const biomedicalConcepts: BiomedicalConcept[] = (
    imported.biomedicalConcepts ?? []
  ).map((bc) => {
    const entry = conceptMetadata.get(bc.id);
    if (!entry) return bc;
    return {
      ...bc,
      domain: entry.domain,
      properties: {
        dataType: entry.field.dataType,
        required: entry.field.required,
        cdashMetadata: entry.field.cdashMetadata,
        unit: entry.field.unit,
      },
    };
  });

  return {
    ...imported,
    therapeuticArea: "Cardiovascular / Hypertension",
    lastModified: "2026-10-27",
    codelists: [...STANDARD_CODELISTS],
    forms,
    biomedicalConcepts,
  };
}

/**
 * CRF Studio preset for the fictional DEMO-301 hypertension study, built
 * deterministically from {@link DEMO_301_USDM} so CRF forms and the Study Data
 * Pipeline describe the same study.
 */
export const DEMO_301_PRESET: StudyProtocol = buildDemo301Preset();
