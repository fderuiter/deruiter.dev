// @vitest-environment node
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import {
  GATE,
  HOSTILE,
  artifactOf,
  blockPlan,
} from "./helpers/randomization-code-fixtures";
import { prepareRandomizationExportBundle } from "@/lib/randomization/export-documents";

/** Multi-format export bundle (#4176). */

const EVIL = '"; import os; os.system("x") #\n*/ %sysexec x; $HOME `id`';

function hostilePlan() {
  const plan = blockPlan();
  return {
    ...plan,
    name: `${EVIL} plan`,
    arms: plan.arms.map((arm, index) => ({
      ...arm,
      label: `${HOSTILE[index]} ${EVIL}`,
    })),
    sites: plan.sites.map((site) => ({ ...site, label: EVIL })),
    factors: plan.factors.map((factor) => ({
      ...factor,
      label: `${factor.label} ${EVIL}`,
      levels: factor.levels.map((level) => ({
        ...level,
        label: `${level.label} ${EVIL}`,
      })),
    })),
  };
}

const STUDY = { protocolId: EVIL, studyName: EVIL, phase: EVIL };

async function open(gate = GATE) {
  const prepared = await prepareRandomizationExportBundle({
    artifact: artifactOf(hostilePlan()),
    study: STUDY,
    gate,
  });
  if (!prepared.allowed) throw new Error(prepared.code);
  const zip = await JSZip.loadAsync(prepared.content);
  return { prepared, zip, names: Object.keys(zip.files).sort() };
}

describe("export bundle", () => {
  it("holds all six formats under full disclosure, with an index of hashes", async () => {
    const { prepared, zip, names } = await open();
    expect(prepared.filename).toMatch(/-full-export-bundle\.zip$/);
    expect(prepared.index.omitted).toEqual([]);
    expect(prepared.index.included.map((entry) => entry.format)).toEqual(
      expect.arrayContaining([
        "csv",
        "allocation-json",
        "validation-manifest",
        "xlsx",
        "pdf",
        "code-python",
      ])
    );
    expect(names).toEqual(
      expect.arrayContaining([
        "bundle-index.json",
        "code/python/randomization_schedule.py",
        "code/python/test_randomization.py",
        "code/python/test_data.csv",
        "code/python/manifest.json",
      ])
    );
    expect(names.some((name) => name.endsWith("-schedule.xlsx"))).toBe(true);
    expect(names.some((name) => name.endsWith("-report.pdf"))).toBe(true);
    const index = JSON.parse(
      await zip.file("bundle-index.json")!.async("string")
    );
    expect(index.identities.contentDigest).toBe(
      prepared.index.identities.contentDigest
    );
    for (const entry of index.included) {
      expect(names).toContain(entry.path);
      expect(entry.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("never puts free text into code or comments", async () => {
    const { zip } = await open();
    for (const name of ["randomization_schedule.py", "test_randomization.py"]) {
      const code = await zip.file(`code/python/${name}`)!.async("string");
      for (const fragment of ['"; import', "%sysexec", "$HOME", "`id`", "*/"]) {
        expect(code).not.toContain(fragment);
      }
    }
  });

  it("leaves the allocation-sensitive formats out of a masked bundle, and says so", async () => {
    const { prepared, names } = await open({
      ...GATE,
      disclosure: "masked",
      fullDisclosureAcknowledged: false,
    });
    expect(prepared.filename).toMatch(/-masked-export-bundle\.zip$/);
    expect(prepared.index.omitted).toEqual([
      { format: "allocation-json", code: "FULL_DISCLOSURE_REQUIRED" },
      { format: "code-python", code: "FULL_DISCLOSURE_REQUIRED" },
    ]);
    expect(names.some((name) => name.startsWith("code/"))).toBe(false);
    expect(names.some((name) => name.endsWith("-interchange.json"))).toBe(
      false
    );
    expect(names.some((name) => name.endsWith("-schedule.csv"))).toBe(true);
  });

  it("is refused for an exploration and deterministic otherwise", async () => {
    expect(
      await prepareRandomizationExportBundle({
        artifact: artifactOf(hostilePlan()),
        study: STUDY,
        gate: { ...GATE, lifecycle: "exploration" },
      })
    ).toEqual({ allowed: false, code: "EXPLORATION_EXPORT_BLOCKED" });
    const a = await open();
    const b = await open();
    expect(Buffer.from(a.prepared.content)).toEqual(
      Buffer.from(b.prepared.content)
    );
  });
});
