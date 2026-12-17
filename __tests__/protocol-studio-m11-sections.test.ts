import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  validateUsdmV4Document,
  type UsdmV4Document,
} from "@/lib/clinical-standards";
import { DEMO_301_USDM } from "@/lib/study-data";
import {
  M11_SECTION_CODE_SYSTEM,
  M11_SECTION_HEADINGS,
  createBlankStudyWorkspace,
  generateM11ProtocolSections,
  getM11SectionHeading,
  importUsdmStudy,
  type M11SectionHeading,
} from "@/lib/study-workspace";

const GOLDEN_PATH = path.resolve(
  process.cwd(),
  "__tests__/fixtures/protocol-studio/demo-301-m11.json"
);

/**
 * Expected HL7 M11 level-1 and level-2 section codes and canonical titles
 * from the ICH M11 CeSHarP template.
 */
const EXPECTED_HL7_M11_HEADINGS: readonly M11SectionHeading[] = [
  {
    code: "1",
    sectionNumber: "1",
    title: "Protocol Summary",
    level: 1,
    parentCode: null,
  },
  {
    code: "1.1",
    sectionNumber: "1.1",
    title: "Protocol Synopsis",
    level: 2,
    parentCode: "1",
  },
  {
    code: "1.2",
    sectionNumber: "1.2",
    title: "Trial Schema",
    level: 2,
    parentCode: "1",
  },
  {
    code: "1.3",
    sectionNumber: "1.3",
    title: "Schedule of Activities",
    level: 2,
    parentCode: "1",
  },
  {
    code: "2",
    sectionNumber: "2",
    title: "Introduction",
    level: 1,
    parentCode: null,
  },
  {
    code: "2.1",
    sectionNumber: "2.1",
    title: "Purpose of Trial",
    level: 2,
    parentCode: "2",
  },
  {
    code: "2.2",
    sectionNumber: "2.2",
    title: "Assessment of Risks and Benefits",
    level: 2,
    parentCode: "2",
  },
  {
    code: "3",
    sectionNumber: "3",
    title: "Trial Objectives and Associated Estimands",
    level: 1,
    parentCode: null,
  },
  {
    code: "3.1",
    sectionNumber: "3.1",
    title: "Primary Objective(s) and Associated Estimand(s)",
    level: 2,
    parentCode: "3",
  },
  {
    code: "3.2",
    sectionNumber: "3.2",
    title: "Secondary Objective(s) and Associated Estimand(s)",
    level: 2,
    parentCode: "3",
  },
  {
    code: "3.3",
    sectionNumber: "3.3",
    title: "Exploratory Objective(s) and Associated Estimand(s)",
    level: 2,
    parentCode: "3",
  },
  {
    code: "4",
    sectionNumber: "4",
    title: "Trial Design",
    level: 1,
    parentCode: null,
  },
  {
    code: "4.1",
    sectionNumber: "4.1",
    title: "Description of Trial Design",
    level: 2,
    parentCode: "4",
  },
  {
    code: "4.2",
    sectionNumber: "4.2",
    title: "Rationale for Trial Design",
    level: 2,
    parentCode: "4",
  },
  {
    code: "4.3",
    sectionNumber: "4.3",
    title: "Access to Trial Intervention After End of Trial",
    level: 2,
    parentCode: "4",
  },
  {
    code: "4.4",
    sectionNumber: "4.4",
    title: "Start of Trial and End of Trial",
    level: 2,
    parentCode: "4",
  },
  {
    code: "5",
    sectionNumber: "5",
    title: "Trial Population",
    level: 1,
    parentCode: null,
  },
  {
    code: "5.1",
    sectionNumber: "5.1",
    title: "Description of Trial Population and Rationale",
    level: 2,
    parentCode: "5",
  },
  {
    code: "5.2",
    sectionNumber: "5.2",
    title: "Inclusion Criteria",
    level: 2,
    parentCode: "5",
  },
  {
    code: "5.3",
    sectionNumber: "5.3",
    title: "Exclusion Criteria",
    level: 2,
    parentCode: "5",
  },
  {
    code: "5.4",
    sectionNumber: "5.4",
    title: "Contraception",
    level: 2,
    parentCode: "5",
  },
  {
    code: "5.5",
    sectionNumber: "5.5",
    title: "Lifestyle Restrictions",
    level: 2,
    parentCode: "5",
  },
  {
    code: "5.6",
    sectionNumber: "5.6",
    title: "Screen Failure and Rescreening",
    level: 2,
    parentCode: "5",
  },
  {
    code: "6",
    sectionNumber: "6",
    title: "Trial Intervention and Concomitant Therapy",
    level: 1,
    parentCode: null,
  },
  {
    code: "6.1",
    sectionNumber: "6.1",
    title: "Description of Investigational Trial Intervention",
    level: 2,
    parentCode: "6",
  },
  {
    code: "6.2",
    sectionNumber: "6.2",
    title: "Rationale for Investigational Trial Intervention Dose and Regimen",
    level: 2,
    parentCode: "6",
  },
  {
    code: "6.3",
    sectionNumber: "6.3",
    title: "Trial Intervention Administration",
    level: 2,
    parentCode: "6",
  },
  {
    code: "6.4",
    sectionNumber: "6.4",
    title: "Trial Intervention Dose Modification",
    level: 2,
    parentCode: "6",
  },
  {
    code: "6.5",
    sectionNumber: "6.5",
    title: "Management of Trial Intervention Overdose",
    level: 2,
    parentCode: "6",
  },
  {
    code: "6.6",
    sectionNumber: "6.6",
    title:
      "Preparation, Storage, Handling and Accountability of Trial Intervention",
    level: 2,
    parentCode: "6",
  },
  {
    code: "6.7",
    sectionNumber: "6.7",
    title: "Trial Intervention Assignment, Randomisation and Blinding",
    level: 2,
    parentCode: "6",
  },
  {
    code: "6.8",
    sectionNumber: "6.8",
    title: "Trial Intervention Adherence",
    level: 2,
    parentCode: "6",
  },
  {
    code: "6.9",
    sectionNumber: "6.9",
    title: "Concomitant Therapy",
    level: 2,
    parentCode: "6",
  },
  {
    code: "7",
    sectionNumber: "7",
    title:
      "Participant Discontinuation of Trial Intervention and Discontinuation or Withdrawal from Trial",
    level: 1,
    parentCode: null,
  },
  {
    code: "7.1",
    sectionNumber: "7.1",
    title: "Discontinuation of Trial Intervention for Individual Participants",
    level: 2,
    parentCode: "7",
  },
  {
    code: "7.2",
    sectionNumber: "7.2",
    title: "Participant Withdrawal from the Trial",
    level: 2,
    parentCode: "7",
  },
  {
    code: "7.3",
    sectionNumber: "7.3",
    title: "Management of Loss to Follow-Up",
    level: 2,
    parentCode: "7",
  },
  {
    code: "8",
    sectionNumber: "8",
    title: "Trial Assessments and Procedures",
    level: 1,
    parentCode: null,
  },
  {
    code: "8.1",
    sectionNumber: "8.1",
    title: "Screening/Baseline Assessments and Procedures",
    level: 2,
    parentCode: "8",
  },
  {
    code: "8.2",
    sectionNumber: "8.2",
    title: "Efficacy Assessments and Procedures",
    level: 2,
    parentCode: "8",
  },
  {
    code: "8.3",
    sectionNumber: "8.3",
    title: "Safety Assessments and Procedures",
    level: 2,
    parentCode: "8",
  },
  {
    code: "8.4",
    sectionNumber: "8.4",
    title: "Pharmacokinetics",
    level: 2,
    parentCode: "8",
  },
  {
    code: "8.5",
    sectionNumber: "8.5",
    title: "Genetics",
    level: 2,
    parentCode: "8",
  },
  {
    code: "8.6",
    sectionNumber: "8.6",
    title: "Biomarkers",
    level: 2,
    parentCode: "8",
  },
  {
    code: "8.7",
    sectionNumber: "8.7",
    title: "Immunogenicity Assessments",
    level: 2,
    parentCode: "8",
  },
  {
    code: "8.8",
    sectionNumber: "8.8",
    title: "Medical Resource Utilisation and Health Economics",
    level: 2,
    parentCode: "8",
  },
  {
    code: "9",
    sectionNumber: "9",
    title:
      "Adverse Events, Serious Adverse Events, Product Complaints, Pregnancy and Postpartum Information, and Special Safety Situations",
    level: 1,
    parentCode: null,
  },
  {
    code: "9.1",
    sectionNumber: "9.1",
    title: "Definitions",
    level: 2,
    parentCode: "9",
  },
  {
    code: "9.2",
    sectionNumber: "9.2",
    title: "Timing and Procedures for Collection and Reporting",
    level: 2,
    parentCode: "9",
  },
  {
    code: "9.3",
    sectionNumber: "9.3",
    title:
      "Safety Reporting to Regulatory Authorities, Ethics Committees, and Investigators",
    level: 2,
    parentCode: "9",
  },
  {
    code: "9.4",
    sectionNumber: "9.4",
    title: "Safety Monitoring",
    level: 2,
    parentCode: "9",
  },
  {
    code: "10",
    sectionNumber: "10",
    title: "Statistical Considerations",
    level: 1,
    parentCode: null,
  },
  {
    code: "10.1",
    sectionNumber: "10.1",
    title: "General Considerations",
    level: 2,
    parentCode: "10",
  },
  {
    code: "10.2",
    sectionNumber: "10.2",
    title: "Analysis Sets",
    level: 2,
    parentCode: "10",
  },
  {
    code: "10.3",
    sectionNumber: "10.3",
    title: "Analyses of Demographics and Other Baseline Variables",
    level: 2,
    parentCode: "10",
  },
  {
    code: "10.4",
    sectionNumber: "10.4",
    title: "Analyses Associated with the Primary Objective(s)",
    level: 2,
    parentCode: "10",
  },
  {
    code: "10.5",
    sectionNumber: "10.5",
    title: "Analyses Associated with the Secondary Objective(s)",
    level: 2,
    parentCode: "10",
  },
  {
    code: "10.6",
    sectionNumber: "10.6",
    title: "Analyses Associated with the Exploratory Objective(s)",
    level: 2,
    parentCode: "10",
  },
  {
    code: "10.7",
    sectionNumber: "10.7",
    title: "Safety Analyses",
    level: 2,
    parentCode: "10",
  },
  {
    code: "10.8",
    sectionNumber: "10.8",
    title: "Other Analyses",
    level: 2,
    parentCode: "10",
  },
  {
    code: "10.9",
    sectionNumber: "10.9",
    title: "Interim Analyses",
    level: 2,
    parentCode: "10",
  },
  {
    code: "10.10",
    sectionNumber: "10.10",
    title: "Multiplicity Adjustments",
    level: 2,
    parentCode: "10",
  },
  {
    code: "10.11",
    sectionNumber: "10.11",
    title: "Sample Size Determination",
    level: 2,
    parentCode: "10",
  },
  {
    code: "11",
    sectionNumber: "11",
    title: "Trial Oversight",
    level: 1,
    parentCode: null,
  },
  {
    code: "11.1",
    sectionNumber: "11.1",
    title: "Quality Management",
    level: 2,
    parentCode: "11",
  },
  {
    code: "11.2",
    sectionNumber: "11.2",
    title: "Data Management",
    level: 2,
    parentCode: "11",
  },
  {
    code: "11.3",
    sectionNumber: "11.3",
    title: "Record Retention",
    level: 2,
    parentCode: "11",
  },
  {
    code: "11.4",
    sectionNumber: "11.4",
    title: "Dissemination of Clinical Trial Data",
    level: 2,
    parentCode: "11",
  },
  {
    code: "11.5",
    sectionNumber: "11.5",
    title: "Publication Policy",
    level: 2,
    parentCode: "11",
  },
  {
    code: "11.6",
    sectionNumber: "11.6",
    title: "Trial Discontinuation or Closure",
    level: 2,
    parentCode: "11",
  },
  {
    code: "12",
    sectionNumber: "12",
    title: "Ethical and Regulatory Considerations",
    level: 1,
    parentCode: null,
  },
  {
    code: "12.1",
    sectionNumber: "12.1",
    title: "Ethical Conduct of the Trial",
    level: 2,
    parentCode: "12",
  },
  {
    code: "12.2",
    sectionNumber: "12.2",
    title: "Regulatory and Ethical Approvals",
    level: 2,
    parentCode: "12",
  },
  {
    code: "12.3",
    sectionNumber: "12.3",
    title: "Informed Consent Process",
    level: 2,
    parentCode: "12",
  },
  {
    code: "12.4",
    sectionNumber: "12.4",
    title: "Data Protection",
    level: 2,
    parentCode: "12",
  },
  {
    code: "12.5",
    sectionNumber: "12.5",
    title: "Committees",
    level: 2,
    parentCode: "12",
  },
  {
    code: "12.6",
    sectionNumber: "12.6",
    title: "Insurance and Indemnity",
    level: 2,
    parentCode: "12",
  },
  {
    code: "13",
    sectionNumber: "13",
    title: "Appendix: Supporting Documentation and Operational Considerations",
    level: 1,
    parentCode: null,
  },
  {
    code: "13.1",
    sectionNumber: "13.1",
    title: "Clinical Laboratory Tests",
    level: 2,
    parentCode: "13",
  },
  {
    code: "13.2",
    sectionNumber: "13.2",
    title: "Country/Region-Specific Differences",
    level: 2,
    parentCode: "13",
  },
  {
    code: "13.3",
    sectionNumber: "13.3",
    title: "Prior Protocol Amendments",
    level: 2,
    parentCode: "13",
  },
  {
    code: "13.4",
    sectionNumber: "13.4",
    title: "Abbreviations",
    level: 2,
    parentCode: "13",
  },
  {
    code: "14",
    sectionNumber: "14",
    title: "Glossary of Terms",
    level: 1,
    parentCode: null,
  },
  {
    code: "15",
    sectionNumber: "15",
    title: "References",
    level: 1,
    parentCode: null,
  },
];

describe("ICH M11 section headings and generator", () => {
  it("matches the HL7 M11 level-1 and level-2 section codes exactly", () => {
    expect(M11_SECTION_CODE_SYSTEM).toBe(
      "http://hl7.org/fhir/uv/ich-m11/CodeSystem/cs-m11-section"
    );
    expect(M11_SECTION_HEADINGS).toEqual(EXPECTED_HL7_M11_HEADINGS);

    const codes = M11_SECTION_HEADINGS.map((heading) => heading.code);
    expect(new Set(codes).size).toBe(codes.length);

    for (const heading of M11_SECTION_HEADINGS) {
      expect(getM11SectionHeading(heading.code)).toEqual(heading);
      if (heading.level === 2) {
        expect(heading.parentCode).not.toBeNull();
        expect(getM11SectionHeading(heading.parentCode!)).toBeDefined();
      } else {
        expect(heading.parentCode).toBeNull();
      }
    }
    expect(getM11SectionHeading("99.9")).toBeUndefined();
  });

  it("generates all eight M11 sections for DEMO-301 with valid USDM v4 links and schema conformance", async () => {
    const imported = await importUsdmStudy({ document: DEMO_301_USDM });
    expect(imported.status).toBe("ok");
    if (imported.status !== "ok") return;

    const generated = generateM11ProtocolSections(imported.workspace);

    expect(generated.sectionKeys).toEqual([
      "synopsis",
      "trial-schema",
      "schedule-of-activities",
      "objectives-and-estimands",
      "design",
      "population",
      "intervention",
      "assessments",
    ]);

    const contents = generated.documentVersion.contents ?? [];
    expect(contents.length).toBeGreaterThan(0);

    const contentById = new Map(contents.map((node) => [node.id, node]));
    const itemById = new Map(
      generated.narrativeContentItems.map((item) => [item.id, item])
    );

    // Every generated NarrativeContent heading matches the HL7 M11 catalog
    for (const node of contents) {
      expect(node.sectionNumber).toBeTruthy();
      const canonical = getM11SectionHeading(node.sectionNumber!);
      expect(canonical).toBeDefined();
      expect(node.sectionTitle).toBe(canonical?.title);

      if (node.previousId) {
        const prev = contentById.get(node.previousId);
        expect(prev).toBeDefined();
        expect(prev?.nextId).toBe(node.id);
      }
      if (node.nextId) {
        const next = contentById.get(node.nextId);
        expect(next).toBeDefined();
        expect(next?.previousId).toBe(node.id);
      }
      for (const childId of node.childIds ?? []) {
        expect(contentById.has(childId)).toBe(true);
      }
      if (node.contentItemId) {
        expect(itemById.has(node.contentItemId)).toBe(true);
      }
    }

    // Attaching the generated document and narrativeContentItems to DEMO-301 passes USDM v4 schema validation
    const baseVersion = DEMO_301_USDM.study.versions?.[0];
    expect(baseVersion).toBeDefined();
    const augmented: UsdmV4Document = {
      ...DEMO_301_USDM,
      study: {
        ...DEMO_301_USDM.study,
        documentedBy: [generated.document],
        versions: [
          {
            ...baseVersion!,
            narrativeContentItems: [...generated.narrativeContentItems],
          },
        ],
      },
    };
    expect(await validateUsdmV4Document(augmented)).toEqual([]);

    // Generated narrative text contains no regulatory compliance claims
    const compliancePattern =
      /\b(?:fda[- ]compliant|regulatory[- ]compliant|gxp[- ]ready|21 cfr part 11|100% compliant|validated system)\b/i;
    for (const item of generated.narrativeContentItems) {
      expect(item.text).not.toMatch(compliancePattern);
    }
  });

  it("matches the script-generated DEMO-301 golden fixture deterministically", async () => {
    const imported = await importUsdmStudy({ document: DEMO_301_USDM });
    expect(imported.status).toBe("ok");
    if (imported.status !== "ok") return;

    const first = generateM11ProtocolSections(imported.workspace);
    const second = generateM11ProtocolSections(imported.workspace);
    expect(first).toEqual(second);

    const golden = JSON.parse(fs.readFileSync(GOLDEN_PATH, "utf8")) as unknown;
    expect(first).toEqual(golden);
  });

  it("handles a blank study workspace gracefully without throwing", async () => {
    const blank = await createBlankStudyWorkspace({
      name: "Blank Protocol Study",
    });

    const generated = generateM11ProtocolSections(blank.workspace);
    expect(generated.document.templateName).toBe("ICH M11");
    expect(generated.document.label).toBe("ICH M11 Protocol");
    expect(generated.narrativeContentItems.length).toBeGreaterThan(0);
    expect(
      generated.narrativeContentItems.some((item) =>
        item.text.includes("No primary objectives are defined")
      )
    ).toBe(true);
  });
});
