// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import JSZip from "jszip";
import { afterAll, describe, expect, it } from "vitest";
import {
  GATE,
  STUDY,
  artifactOf,
  blockPlan,
  minimizationPlan,
} from "./helpers/randomization-code-fixtures";
import {
  DYNAMIC_PRNG_VECTOR_LENGTH,
  DYNAMIC_PYTHON_COMPANION_FILE,
  DYNAMIC_PYTHON_SCRIPT_FILE,
  DYNAMIC_R_COMPANION_FILE,
  DYNAMIC_R_SCRIPT_FILE,
  buildTestDataCsv,
  buildCodeTable,
  prepareRandomizationCode,
  prepareRandomizationCodePackage,
} from "@/lib/randomization/code-generation";
import {
  RANDOMIZATION_CODE_CAPABILITIES,
  checkDynamicPlanSupport,
  createMt19937Stream,
  decideRandomizationCodeExport,
  type BlockRandomizationRequest,
  type RandomizationArtifact,
  type RandomizationCodeLanguage,
  type RandomizationCodeMode,
} from "@/lib/randomization";

/**
 * Dynamic Python and R block scripts (#4013). Each profile's package is
 * unpacked and its companion test run with python3 or Rscript: the script
 * checks both PRNG vectors, recomputes the schedule from the seed and must
 * write CSV equal to test_data.csv byte for byte. Without a runtime, its
 * parity cases are skipped and reported as unverified, never as passing.
 */

function version(command: string): string | null {
  const result = spawnSync(command, ["--version"], { encoding: "utf8" });
  return result.status === 0 ? (result.stdout || result.stderr).trim() : null;
}

const RUNTIMES = {
  python: {
    command: "python3",
    version: version("python3"),
    script: DYNAMIC_PYTHON_SCRIPT_FILE,
    companion: DYNAMIC_PYTHON_COMPANION_FILE,
    vector: /ALLOCATION_VECTOR = \((\d+)/,
    vectorName: "ALLOCATION_VECTOR = (",
  },
  r: {
    command: "Rscript",
    version: version("Rscript"),
    script: DYNAMIC_R_SCRIPT_FILE,
    companion: DYNAMIC_R_COMPANION_FILE,
    vector: /randomization_allocation_vector <- c\(\n {2}(\d+)/,
    vectorName: "randomization_allocation_vector <- c(\n  ",
  },
} as const;
const LANGUAGES = ["python", "r"] as const;

for (const language of LANGUAGES) {
  if (!RUNTIMES[language].version) {
    console.warn(
      `${RUNTIMES[language].command} not found: dynamic ${language} parity is unverified.`
    );
  }
}

const directories: string[] = [];
afterAll(() => {
  for (const directory of directories) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function oneFactor(
  overrides: Partial<BlockRandomizationRequest> = {}
): BlockRandomizationRequest {
  const base = blockPlan();
  return blockPlan({
    factors: [base.factors[0]],
    caps: {
      strategy: "manual",
      capScope: "study-wide",
      intersectionCaps: [
        { stratumKey: '[["risk","low"]]', cap: 7 },
        { stratumKey: '[["risk","high"]]', cap: 5 },
      ],
    },
    ...overrides,
  });
}

/** The profiles the dynamic script is qualified on. */
const PROFILES: Record<string, () => BlockRandomizationRequest> = {
  "two sites, two factors, sizes 2 and 4": () => blockPlan(),
  "unequal 2:1 ratio, one site, no factors, past 624 draws on both streams":
    () =>
      blockPlan({
        arms: [
          { id: "arm-a", code: "A", label: "Active", allocationRatio: 4 },
          { id: "arm-p", code: "P", label: "Placebo", allocationRatio: 2 },
        ],
        sites: [
          { id: "site-1", code: "S1", label: "One", recruitmentWeight: 1 },
        ],
        factors: [],
        subjectIdMask: { pattern: "{SITE}-{RND:6}{CHECKSUM}" },
        enrollmentTarget: 700,
        caps: {
          strategy: "manual",
          capScope: "study-wide",
          intersectionCaps: [{ stratumKey: "[]", cap: 700 }],
        },
        blockSettings: {
          defaultRule: { mode: "random-pool", sizes: [3, 6, 9] },
          trackingScope: "global",
          allowPartialFinalBlock: true,
        },
      }),
  "partial tails with study-wide caps shared by sites": () => oneFactor(),
  "per-site caps": () =>
    oneFactor({
      caps: {
        strategy: "manual",
        capScope: "per-site",
        intersectionCaps: [
          { stratumKey: '[["risk","low"]]', siteId: "site-1", cap: 3 },
          { stratumKey: '[["risk","low"]]', siteId: "site-2", cap: 6 },
          { stratumKey: '[["risk","high"]]', siteId: "site-1", cap: 0 },
          { stratumKey: '[["risk","high"]]', siteId: "site-2", cap: 5 },
        ],
      },
    }),
  "proportional caps": () =>
    blockPlan({
      enrollmentTarget: 22,
      caps: {
        strategy: "proportional",
        capScope: "study-wide",
        totalEnrollment: 22,
        factorLevelPercentages: {
          risk: { low: 60, high: 40 },
          "risk-2": { y: 50, n: 50 },
        },
      },
    }),
  "32-character hex seed and a stratum mask with escaped labels": () =>
    oneFactor({
      seed: { value: "0123456789ABCDEFabcdef0123456789", source: "generated" },
      arms: [
        { id: "arm-a", code: 'A"1', label: "x", allocationRatio: 1 },
        { id: "arm-b", code: "B,\\2", label: "y", allocationRatio: 1 },
      ],
      sites: [
        { id: "site-1", code: "S'1", label: "North", recruitmentWeight: 1 },
        { id: "site-2", code: "日本", label: "South", recruitmentWeight: 1 },
      ],
      factors: [
        {
          id: "risk",
          code: "RISK",
          label: "Risk",
          levels: [
            { id: "low", code: "L", label: ' lo"w\n$x' },
            { id: "high", code: "H", label: "<5 years" },
          ],
        },
      ],
      subjectIdMask: { pattern: "R-{SITE}/{STRATUM}-{SEQ:3}{CHECKSUM}" },
    }),
};

async function unpack(
  artifact: RandomizationArtifact,
  mode: RandomizationCodeMode,
  language: RandomizationCodeLanguage = "python"
) {
  const prepared = await prepareRandomizationCodePackage({
    artifact,
    study: STUDY,
    gate: GATE,
    language,
    mode,
  });
  if (!prepared.allowed) throw new Error(prepared.code);
  const zip = await JSZip.loadAsync(prepared.content);
  const directory = mkdtempSync(path.join(tmpdir(), "rnd-dynamic-"));
  directories.push(directory);
  const files: Record<string, string> = {};
  for (const name of Object.keys(zip.files)) {
    files[name] = await zip.file(name)!.async("string");
    writeFileSync(path.join(directory, name), files[name], "utf8");
  }
  return { prepared, files, directory };
}

function run(
  language: (typeof LANGUAGES)[number],
  directory: string,
  file: string
) {
  // A C locale is the hardest case for R; Python reads bytes either way.
  return spawnSync(RUNTIMES[language].command, [file], {
    cwd: directory,
    encoding: "utf8",
    env: { ...process.env, LANG: "C", LC_ALL: "C" },
  });
}

it("really draws past 624 values and cuts partial tails", () => {
  const long = artifactOf(
    PROFILES[
      "unequal 2:1 ratio, one site, no factors, past 624 draws on both streams"
    ]()
  );
  // Each 6-row block draws a size and five swaps; 700 rows need well over
  // 624 allocation draws, and 700 six-character IDs need 4,200.
  expect(long.rows.length).toBe(700);
  const tails = artifactOf(
    PROFILES["partial tails with study-wide caps shared by sites"]()
  );
  const blocks = new Map<string, { size: number; seen: number }>();
  for (const row of tails.rows) {
    const key = `${row.siteId}|${row.stratumKey}|${row.blockIndex}`;
    const entry = blocks.get(key) ?? { size: row.blockSize!, seen: 0 };
    entry.seen += 1;
    blocks.set(key, entry);
  }
  expect([...blocks.values()].some((e) => e.seen < e.size)).toBe(true);
});

for (const language of LANGUAGES) {
  const runtime = RUNTIMES[language];
  describe.skipIf(!runtime.version)(
    `dynamic ${language} parity on real runs`,
    () => {
      for (const [name, plan] of Object.entries(PROFILES)) {
        it(name, async () => {
          const artifact = artifactOf(plan());
          expect(artifact.rows.length).toBeGreaterThan(0);
          const { files, directory } = await unpack(
            artifact,
            "dynamic",
            language
          );
          const result = run(language, directory, runtime.companion);
          expect(result.stderr).toBe("");
          expect(result.stdout).toContain(
            `OK: ${artifact.rows.length} recomputed rows match test_data.csv`
          );
          expect(result.status).toBe(0);
          expect(files["test_data.csv"]).toBe(
            buildTestDataCsv(buildCodeTable(artifact))
          );
        });
      }

      it("writes the same CSV from the command line", async () => {
        const artifact = artifactOf(blockPlan());
        const { files, directory } = await unpack(
          artifact,
          "dynamic",
          language
        );
        const result = run(language, directory, runtime.script);
        expect(result.status).toBe(0);
        const written = readFileSync(
          path.join(directory, "randomization_schedule_dynamic_output.csv"),
          "utf8"
        );
        expect(written).toBe(files["test_data.csv"]);
      });

      it("refuses to allocate when a PRNG vector is wrong", async () => {
        const { files, directory } = await unpack(
          artifactOf(blockPlan()),
          "dynamic",
          language
        );
        const script = files[runtime.script];
        const tampered = script.replace(
          runtime.vector,
          (_m, first: string) => `${runtime.vectorName}${Number(first) ^ 1}`
        );
        expect(tampered).not.toBe(script);
        writeFileSync(path.join(directory, runtime.script), tampered, "utf8");
        const result = run(language, directory, runtime.companion);
        expect(result.status).not.toBe(0);
        expect(result.stderr).toContain("PRNG vector mismatch");
      });

      it("both mode runs the static and dynamic tests", async () => {
        const { files, directory, prepared } = await unpack(
          artifactOf(blockPlan()),
          "both",
          language
        );
        const cap = RANDOMIZATION_CODE_CAPABILITIES[language];
        expect(Object.keys(files).sort()).toEqual(
          [
            "README.txt",
            "manifest.json",
            "test_data.csv",
            cap.scriptFile,
            cap.companionFile,
            runtime.script,
            runtime.companion,
          ].sort()
        );
        expect(prepared.filename).toMatch(
          new RegExp(`${language}-static-dynamic-code\\.zip$`)
        );
        expect(run(language, directory, cap.companionFile).status).toBe(0);
        expect(run(language, directory, runtime.companion).status).toBe(0);
      });
    }
  );
}

describe("dynamic package contents", () => {
  it("carries both 100-value PRNG vectors that match the engine stream", async () => {
    const artifact = artifactOf(blockPlan());
    const { files, prepared } = await unpack(artifact, "dynamic");
    expect(Object.keys(files).sort()).toEqual(
      [
        "README.txt",
        "manifest.json",
        "test_data.csv",
        DYNAMIC_PYTHON_SCRIPT_FILE,
        DYNAMIC_PYTHON_COMPANION_FILE,
      ].sort()
    );
    expect(prepared.filename).toMatch(/python-dynamic-code\.zip$/);
    expect(prepared.prepared.scriptFile).toBe(DYNAMIC_PYTHON_SCRIPT_FILE);
    const manifest = JSON.parse(files["manifest.json"]);
    expect(manifest.mode).toBe("dynamic");
    expect(manifest.staticNote).toBeUndefined();
    const vectors = manifest.dynamic.prngVectors;
    expect(vectors.allocation).toHaveLength(DYNAMIC_PRNG_VECTOR_LENGTH);
    expect(vectors.identifier).toHaveLength(DYNAMIC_PRNG_VECTOR_LENGTH);
    // The reference MT19937 vector for seed 5489 checks the stream itself.
    const reference = createMt19937Stream(5489);
    expect(reference.nextUint32()).toBe(3499211612);
    expect(vectors.allocation).not.toEqual(vectors.identifier);
  });

  it("changes the plan digest when the request changes but the seed doesn't", () => {
    const one = prepareRandomizationCode({
      artifact: artifactOf(blockPlan()),
      study: STUDY,
      gate: GATE,
      language: "python",
      mode: "dynamic",
    });
    const two = prepareRandomizationCode({
      artifact: artifactOf(blockPlan({ name: "Renamed" })),
      study: STUDY,
      gate: GATE,
      language: "python",
      mode: "dynamic",
    });
    if (!one.allowed || !two.allowed) throw new Error("refused");
    expect(one.manifest.identities.planDigest).not.toBe(
      two.manifest.identities.planDigest
    );
  });

  it("keeps plan text out of comments and code", () => {
    for (const language of LANGUAGES) {
      const prepared = prepareRandomizationCode({
        artifact: artifactOf(
          PROFILES[
            "32-character hex seed and a stratum mask with escaped labels"
          ]()
        ),
        study: STUDY,
        gate: GATE,
        language,
        mode: "dynamic",
      });
      if (!prepared.allowed) throw new Error(prepared.code);
      for (const line of prepared.script.split("\n")) {
        expect(line).not.toContain("$x");
        expect(line).not.toContain("日本");
        if (line.startsWith("#")) expect(line).not.toContain('"');
      }
    }
  });
});

describe("dynamic refusals", () => {
  const refused = (
    plan: Parameters<typeof artifactOf>[0],
    code: string,
    mode: RandomizationCodeMode = "dynamic",
    artifact: RandomizationArtifact = artifactOf(plan)
  ) =>
    expect(
      prepareRandomizationCode({
        artifact,
        study: STUDY,
        gate: GATE,
        language: "python",
        mode,
      })
    ).toEqual({ allowed: false, code });

  it("refuses minimization and every unsupported block shape", () => {
    refused(minimizationPlan(), "DYNAMIC_PLAN_UNSUPPORTED");
    refused(minimizationPlan(), "DYNAMIC_PLAN_UNSUPPORTED", "both");
    expect(checkDynamicPlanSupport(minimizationPlan())).toEqual([
      "METHOD_NOT_BLOCK",
    ]);
    const base = blockPlan();
    const fixed = blockPlan({
      blockSettings: {
        ...base.blockSettings,
        defaultRule: { mode: "fixed-sequence", sizes: [2, 4] },
      },
    });
    const limited = blockPlan({
      blockSettings: {
        ...base.blockSettings,
        defaultRule: {
          mode: "random-pool",
          sizes: [2, 4],
          softUsageLimits: [
            {
              blockSize: 2,
              maxUses: 1,
              exhaustionPolicy: "fallback-to-original-pool",
            },
          ],
        },
      },
    });
    const site = blockPlan({
      blockSettings: {
        ...base.blockSettings,
        siteOverrides: [
          { siteId: "site-1", rule: { mode: "random-pool", sizes: [2] } },
        ],
      },
    });
    const intersection = blockPlan({
      blockSettings: {
        ...base.blockSettings,
        intersectionOverrides: [
          {
            stratumKey: '[["risk","low"],["risk-2","y"]]',
            rule: { mode: "random-pool", sizes: [2] },
          },
        ],
      },
    });
    const marginal = blockPlan({
      caps: {
        strategy: "marginal",
        capScope: "study-wide",
        sitePolicy: "round-robin-v1",
        levelCaps: [],
        totalEnrollment: 8,
      },
    });
    expect(checkDynamicPlanSupport(fixed)).toEqual(["FIXED_SEQUENCE_RULE"]);
    expect(checkDynamicPlanSupport(limited)).toEqual(["SOFT_USAGE_LIMITS"]);
    expect(checkDynamicPlanSupport(site)).toEqual(["SITE_OVERRIDES"]);
    expect(checkDynamicPlanSupport(intersection)).toEqual([
      "INTERSECTION_OVERRIDES",
    ]);
    expect(checkDynamicPlanSupport(marginal)).toEqual(["MARGINAL_CAPS"]);
    for (const plan of [fixed, limited, site, intersection, marginal]) {
      refused(plan, "DYNAMIC_PLAN_UNSUPPORTED");
    }
    expect(checkDynamicPlanSupport(blockPlan())).toEqual([]);
  });

  it("refuses an artifact the engine doesn't reproduce", () => {
    const edited = artifactOf(blockPlan(), (rows) =>
      rows.map((row, index) =>
        index === 0 ? { ...row, subjectId: "EDITED" } : row
      )
    );
    refused(blockPlan(), "ARTIFACT_NOT_REPRODUCIBLE", "dynamic", edited);
    // The static script still serializes the reviewed rows.
    expect(
      prepareRandomizationCode({
        artifact: edited,
        study: STUDY,
        gate: GATE,
        language: "python",
        mode: "static",
      }).allowed
    ).toBe(true);
  });

  it("offers dynamic only for Python and R, and never without a plan", () => {
    for (const language of LANGUAGES) {
      expect(
        RANDOMIZATION_CODE_CAPABILITIES[language].modes.dynamic.available
      ).toBe(true);
    }
    for (const language of ["sas", "stata"] as const) {
      const cap = RANDOMIZATION_CODE_CAPABILITIES[language];
      expect(cap.modes.dynamic.available).toBe(false);
      expect(cap.modes.both.available).toBe(false);
      expect(
        decideRandomizationCodeExport({
          language,
          mode: "dynamic",
          gate: GATE,
          request: blockPlan(),
        })
      ).toEqual({ allowed: false, code: "CODE_MODE_NOT_QUALIFIED" });
    }
    expect(
      decideRandomizationCodeExport({
        language: "python",
        mode: "dynamic",
        gate: GATE,
      })
    ).toEqual({ allowed: false, code: "DYNAMIC_PLAN_UNSUPPORTED" });
    expect(
      decideRandomizationCodeExport({
        language: "python",
        mode: "dynamic",
        gate: { ...GATE, disclosure: "masked" },
        request: blockPlan(),
      }).allowed
    ).toBe(false);
  });
});
