import { describe, expect, it } from "vitest";
import {
  STUDY_PRESETS,
  exportStudyToUsdmObject,
  validateUsdmV4Document,
  type UsdmV4Document,
} from "@/lib/crf";
import {
  DEFAULT_SEED,
  DEFAULT_SUBJECT_COUNT,
  DEMO_301_STUDY,
  DEMO_301_USDM,
  prepareStudyHandoff,
  runPipeline,
} from "@/lib/study-data";

function primaryDesign(doc: UsdmV4Document) {
  const design = doc.study.versions?.[0]?.studyDesigns?.[0];
  if (!design) throw new Error("Expected primary study design in USDM v4");
  return design;
}

describe("DEMO-301 CRF Studio preset (#3084)", () => {
  it("registers demo_301 in STUDY_PRESETS without replacing STUDY_PRESETS[0]", () => {
    expect(STUDY_PRESETS[0]?.id).toBe("oncology_recist");
    const preset = STUDY_PRESETS.find((item) => item.id === "demo_301");
    expect(preset).toBeDefined();
    expect(preset?.study.protocolNumber).toBe("DEMO-301");
  });

  it("provides populated forms with deterministic IDs for every scheduled activity", () => {
    const preset = STUDY_PRESETS.find((item) => item.id === "demo_301")!;
    const formIds = new Set(preset.study.forms.map((form) => form.id));

    for (const visit of preset.study.visits) {
      expect(visit.assignedFormIds.length).toBeGreaterThan(0);
      for (const assignedId of visit.assignedFormIds) {
        expect(formIds.has(assignedId)).toBe(true);
      }
    }

    for (const form of preset.study.forms) {
      expect(form.sections.length, form.id).toBeGreaterThan(0);
      const fields = form.sections.flatMap((section) => section.fields);
      expect(fields.length, form.id).toBeGreaterThan(0);
    }

    const firstExport = JSON.stringify(exportStudyToUsdmObject(preset.study));
    const secondExport = JSON.stringify(exportStudyToUsdmObject(preset.study));
    expect(secondExport).toBe(firstExport);
  });

  it("exports a valid USDM v4 document matching DEMO_301_USDM for arms, epochs, encounters, and activities", async () => {
    const preset = STUDY_PRESETS.find((item) => item.id === "demo_301")!;
    const exported = exportStudyToUsdmObject(preset.study);
    expect(await validateUsdmV4Document(exported)).toEqual([]);

    const source = primaryDesign(DEMO_301_USDM);
    const actual = primaryDesign(exported);

    expect(actual.arms?.map((arm) => ({ id: arm.id, name: arm.name }))).toEqual(
      source.arms?.map((arm) => ({ id: arm.id, name: arm.name }))
    );

    expect(
      actual.epochs?.map((epoch) => ({ id: epoch.id, name: epoch.name }))
    ).toEqual(
      source.epochs?.map((epoch) => ({ id: epoch.id, name: epoch.name }))
    );

    expect(
      actual.encounters?.map((enc) => ({ id: enc.id, name: enc.name }))
    ).toEqual(
      source.encounters?.map((enc) => ({ id: enc.id, name: enc.name }))
    );

    expect(
      actual.activities?.map((act) => ({ id: act.id, name: act.name }))
    ).toEqual(
      source.activities?.map((act) => ({ id: act.id, name: act.name }))
    );
  });

  it("hands off all seven DEMO-301 domains and matches DEMO_301_STUDY pipeline output aside from known StudyProtocol structural deltas", () => {
    const preset = STUDY_PRESETS.find((item) => item.id === "demo_301")!;
    const { definition, report } = prepareStudyHandoff(
      exportStudyToUsdmObject(preset.study)
    );

    expect(report.studyId).toBe("DEMO-301");
    expect(report.tabulatedDomains).toEqual([
      "DM",
      "EX",
      "VS",
      "LB",
      "EG",
      "AE",
      "DS",
    ]);
    expect(report.notTabulatedDomains).toEqual([]);
    expect(report.assumptions).toEqual([]);
    expect(report.unplannedEncounters).toEqual([]);
    expect(
      report.activities.flatMap((activity) => activity.skippedConcepts)
    ).toEqual([]);

    const refRun = runPipeline(DEMO_301_STUDY, {
      seed: DEFAULT_SEED,
      nSubjects: DEFAULT_SUBJECT_COUNT,
    });
    const presetRun = runPipeline(definition, {
      seed: DEFAULT_SEED,
      nSubjects: DEFAULT_SUBJECT_COUNT,
    });

    const differingDatasets: string[] = [];
    for (const refDs of refRun.datasets) {
      const presetDs = presetRun.datasets.find(
        (candidate) =>
          candidate.layer === refDs.layer && candidate.name === refDs.name
      );
      expect(presetDs, `${refDs.layer}:${refDs.name}`).toBeDefined();
      if (JSON.stringify(presetDs!.columns) !== JSON.stringify(refDs.columns)) {
        differingDatasets.push(`${refDs.layer}:${refDs.name}`);
      }
    }

    // Known structural deltas from StudyProtocol round-tripping:
    // - collected:RAND, sdtm:DM: arm codes fall back to arm IDs (arm_placebo/arm_low/arm_high vs PBO/DMX10/DMX20)
    // - sdtm:TA, sdtm:TE, sdtm:SE: per-arm/epoch synthesized StudyElements (9 vs 5 shared elements)
    // - sdtm:TS, sdtm:EX: StudyProtocol does not model USDM administrableProducts (PCLAS, EXDOSFRM)
    // All 8 ADaM datasets and all clinical SDTM domains (VS, LB, EG, AE, CM, MH, IE, DS, SV, CO, SUPP*, RELREC, TV, TI) match byte-for-byte.
    expect(differingDatasets.sort()).toEqual([
      "collected:RAND",
      "sdtm:DM",
      "sdtm:EX",
      "sdtm:SE",
      "sdtm:TA",
      "sdtm:TE",
      "sdtm:TS",
    ]);
  });
});
