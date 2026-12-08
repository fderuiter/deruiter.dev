import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DEMO_301_STUDY, runPipeline, type Dataset } from "@/lib/study-data";
import { referenceAdslFlags } from "./fixtures/adsl-reference/adsl-flags.mjs";

/**
 * Parity between the pipeline's ADSL population flags and an independent
 * reference written from ADR 0069 alone (#3538). The reference reads
 * randomization from DS and dosing from EX; the pipeline reads the planned
 * arm from DM. Both runs are synthetic DEMO-301 data.
 */

type Row = Record<string, string | number | null>;

const SEED = 301;
const SUBJECTS = 90;

function rows(dataset: Dataset): Row[] {
  return Array.from({ length: dataset.rowCount }, (_, index) =>
    Object.fromEntries(
      dataset.variables.map(({ name }) => [
        name,
        dataset.columns[name][index] as string | number | null,
      ])
    )
  );
}

function pipelineRun(scenarios: readonly "randomized-not-dosed"[] = []) {
  const run = runPipeline(DEMO_301_STUDY, {
    seed: SEED,
    nSubjects: SUBJECTS,
    scenarios,
  });
  const get = (name: string, layer: Dataset["layer"]) => {
    const dataset = run.datasets.find(
      (d) => d.name === name && d.layer === layer
    );
    if (!dataset) throw new Error(`no ${layer} ${name}`);
    return rows(dataset);
  };
  const sdtm = {
    dm: get("DM", "sdtm"),
    ex: get("EX", "sdtm"),
    ds: get("DS", "sdtm"),
  };
  const production = get("ADSL", "adam").map((row) => ({
    USUBJID: String(row.USUBJID),
    SAFFL: row.SAFFL,
    ITTFL: row.ITTFL,
  }));
  return { run, sdtm, production };
}

const plain = pipelineRun();
const scenario = pipelineRun(["randomized-not-dosed"]);
const notDosed = scenario.run.manifest.scenarios?.[0]?.subject ?? null;

describe("ADSL population flags against an independent reference (#3538)", () => {
  it("agree subject by subject on the seed-301 run", () => {
    const reference = referenceAdslFlags(plain.sdtm);
    expect(reference).toEqual(plain.production);
    // Both values of both flags occur, so the comparison can tell them apart.
    for (const flag of ["SAFFL", "ITTFL"] as const) {
      expect(new Set(reference.map((r) => r[flag]))).toEqual(
        new Set(["Y", "N"])
      );
    }
  });

  it("agree on a run with a subject randomized and never dosed", () => {
    expect(notDosed).not.toBeNull();
    const reference = referenceAdslFlags(scenario.sdtm);
    expect(reference).toEqual(scenario.production);
    expect(reference.find((r) => r.USUBJID === notDosed)).toEqual({
      USUBJID: notDosed,
      SAFFL: "N",
      ITTFL: "N",
    });
  });

  it("detects a seeded defect: a randomized subject with no dosing record counted as dosed", () => {
    // The defect a derivation can make when it reads "randomized" as
    // "treated": a missing dosing record is taken as a dose.
    const seeded = referenceAdslFlags(scenario.sdtm, {
      dosed: (_subject, exposure, randomized) =>
        exposure.length > 0 || randomized,
    });
    const disagreements = seeded.filter(
      (row, index) =>
        row.SAFFL !== scenario.production[index].SAFFL ||
        row.ITTFL !== scenario.production[index].ITTFL
    );
    expect(disagreements).toEqual([
      { USUBJID: notDosed, SAFFL: "Y", ITTFL: "Y" },
    ]);
    expect(scenario.production.find((r) => r.USUBJID === notDosed)?.SAFFL).toBe(
      "N"
    );
  });

  it("keeps the reference independent: it imports nothing", () => {
    const source = readFileSync(
      resolve(import.meta.dirname, "fixtures/adsl-reference/adsl-flags.mjs"),
      "utf8"
    );
    expect(source).not.toMatch(/^\s*import\b/m);
    expect(source).not.toMatch(/\brequire\(/);
    expect(source).not.toMatch(/\bimport\s*\(/);
  });
});
