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
  hostileArtifact,
  minimizationPlan,
} from "./helpers/randomization-code-fixtures";
import {
  prepareRandomizationCode,
  prepareRandomizationCodePackage,
} from "@/lib/randomization/code-generation";
import {
  RANDOMIZATION_CODE_LANGUAGES,
  type RandomizationArtifact,
  type RandomizationCodeLanguage,
} from "@/lib/randomization";

/**
 * Companion packages for static code export (#4012). The Python and R
 * packages are run for real when python3 or Rscript is on the PATH; SAS and
 * Stata are licensed runtimes, so their packages get structure checks only.
 */

function available(command: string, args: string[]): boolean {
  const result = spawnSync(command, args, { encoding: "utf8" });
  return result.status === 0;
}

const HAS_PYTHON = available("python3", ["--version"]);
const HAS_R = available("Rscript", ["--version"]);

const directories: string[] = [];
afterAll(() => {
  for (const directory of directories) {
    rmSync(directory, { recursive: true, force: true });
  }
});

async function unpack(
  artifact: RandomizationArtifact,
  language: RandomizationCodeLanguage
) {
  const prepared = await prepareRandomizationCodePackage({
    artifact,
    study: STUDY,
    gate: GATE,
    language,
    mode: "static",
  });
  if (!prepared.allowed) throw new Error(prepared.code);
  const zip = await JSZip.loadAsync(prepared.content);
  const directory = mkdtempSync(path.join(tmpdir(), `rnd-code-${language}-`));
  directories.push(directory);
  const files: Record<string, string> = {};
  for (const name of Object.keys(zip.files)) {
    files[name] = await zip.file(name)!.async("string");
    writeFileSync(path.join(directory, name), files[name], "utf8");
  }
  return { prepared, zip, files, directory };
}

describe("package contents", () => {
  it("holds the script, companion, fixture, readme and manifest with exact names", async () => {
    for (const language of RANDOMIZATION_CODE_LANGUAGES) {
      const { prepared, files } = await unpack(
        artifactOf(blockPlan()),
        language
      );
      const cap = prepared.prepared.manifest.capability;
      expect(Object.keys(files).sort()).toEqual(
        [
          "README.txt",
          "manifest.json",
          "test_data.csv",
          cap.scriptFile,
          cap.companionFile,
        ].sort()
      );
      expect(prepared.filename).toMatch(
        new RegExp(`-full-${language}-static-code\\.zip$`)
      );
      // Every file the companion or README names is in the package.
      expect(files[cap.companionFile]).toContain(cap.scriptFile);
      expect(files[cap.companionFile]).toContain("test_data.csv");
      expect(files["README.txt"]).toContain(cap.testCommand);
    }
  });

  it("binds the full identity and file hashes in the manifest", async () => {
    const artifact = artifactOf(blockPlan());
    const { files, prepared } = await unpack(artifact, "python");
    const manifest = JSON.parse(files["manifest.json"]);
    expect(manifest.identities.contentDigest).toBe(artifact.digest.hex);
    expect(manifest.identities.planDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(manifest.identities.algorithmId).toBe(
      artifact.provenance.algorithmId
    );
    expect(manifest.identities.planSchemaVersion).toBe(1);
    expect(manifest.plan).toMatchObject({ id: "plan-code", method: "BLOCK" });
    expect(manifest.rowCount).toBe(artifact.rows.length);
    expect(manifest.columns.map((c: { name: string }) => c.name)).toContain(
      "Factor2"
    );
    expect(manifest.factors[1]).toMatchObject({
      column: "Factor2",
      factorId: "risk-2",
    });
    expect(manifest.mode).toBe("static");
    expect(manifest.dynamic).toBeUndefined();
    for (const entry of manifest.files) {
      expect(entry.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(Object.keys(files)).toContain(entry.path);
    }
    // The preview text is byte for byte the packaged script.
    expect(files[prepared.prepared.scriptFile]).toBe(prepared.prepared.script);
  });

  it("is deterministic", async () => {
    const artifact = artifactOf(blockPlan());
    const input = {
      artifact,
      study: STUDY,
      gate: GATE,
      language: "r" as const,
      mode: "static" as const,
    };
    const a = await prepareRandomizationCodePackage(input);
    const b = await prepareRandomizationCodePackage(input);
    expect(a.allowed && b.allowed).toBe(true);
    if (a.allowed && b.allowed) {
      expect(Buffer.from(a.content)).toEqual(Buffer.from(b.content));
    }
    expect(prepareRandomizationCode(input)).toEqual(
      prepareRandomizationCode(input)
    );
  });

  it("refuses an unqualified mode at the package boundary too", async () => {
    expect(
      await prepareRandomizationCodePackage({
        artifact: artifactOf(blockPlan()),
        study: STUDY,
        gate: GATE,
        language: "stata",
        mode: "dynamic",
      })
    ).toEqual({ allowed: false, code: "CODE_MODE_NOT_QUALIFIED" });
  });
});

describe.skipIf(!HAS_PYTHON)("Python package, executed", () => {
  for (const [name, make] of [
    ["block plan", () => artifactOf(blockPlan())],
    ["weighted minimization", () => artifactOf(minimizationPlan())],
    ["hostile text", hostileArtifact],
    [
      "four-row cohort",
      () => artifactOf(blockPlan(), (rows) => rows.slice(0, 4)),
    ],
    ["empty schedule", () => artifactOf(blockPlan(), () => [])],
  ] as const) {
    it(`passes its companion test and rewrites test_data.csv exactly: ${name}`, async () => {
      const { directory } = await unpack(make(), "python");
      const test = spawnSync("python3", ["-I", "test_randomization.py"], {
        cwd: directory,
        encoding: "utf8",
      });
      expect(test.stderr).toBe("");
      expect(test.status).toBe(0);
      expect(test.stdout).toMatch(/^OK: \d+ rows match test_data\.csv/);
      const run = spawnSync(
        "python3",
        ["-I", "randomization_schedule.py", "out.csv"],
        { cwd: directory, encoding: "utf8" }
      );
      expect(run.status).toBe(0);
      expect(readFileSync(path.join(directory, "out.csv"))).toEqual(
        readFileSync(path.join(directory, "test_data.csv"))
      );
    });
  }

  it("fails its companion test when a row is missing or changed", async () => {
    const { directory, files } = await unpack(
      artifactOf(blockPlan()),
      "python"
    );
    const lines = files["test_data.csv"].split("\r\n");
    writeFileSync(
      path.join(directory, "test_data.csv"),
      lines.slice(0, -2).concat("").join("\r\n")
    );
    const short = spawnSync("python3", ["-I", "test_randomization.py"], {
      cwd: directory,
      encoding: "utf8",
    });
    expect(short.status).toBe(1);
    expect(short.stdout).toContain("expected");
    lines[1] = lines[1].replace(/,A,|,P,/, (arm) =>
      arm === ",A," ? ",P," : ",A,"
    );
    writeFileSync(path.join(directory, "test_data.csv"), lines.join("\r\n"));
    const changed = spawnSync("python3", ["-I", "test_randomization.py"], {
      cwd: directory,
      encoding: "utf8",
    });
    expect(changed.status).toBe(1);
    expect(changed.stdout).toContain("row 1 differs");
  });
});

describe.skipIf(!HAS_R)("R package, executed", () => {
  it("passes its companion test with hostile text", async () => {
    const { directory } = await unpack(hostileArtifact(), "r");
    const test = spawnSync("Rscript", ["test_randomization.R"], {
      cwd: directory,
      encoding: "utf8",
    });
    expect(test.status).toBe(0);
    expect(test.stdout).toMatch(/^OK: \d+ rows match test_data\.csv/);
  });
});

describe("SAS and Stata packages, structure only", () => {
  it("reads every column of test_data.csv in the companion", async () => {
    const artifact = artifactOf(blockPlan());
    const sas = await unpack(artifact, "sas");
    expect(sas.files["test_randomization.sas"]).toContain(
      "input SubjectID $ Site $ Treatment $ BlockNumber BlockSize StratumCode $ Factor1 $ Factor2 $;"
    );
    expect(sas.files["test_randomization.sas"]).toContain(
      "proc compare base=randomization_schedule compare=expected error;"
    );
    const stata = await unpack(artifact, "stata");
    expect(stata.files["test_randomization.do"]).toContain(
      "destring BlockNumber BlockSize, replace"
    );
    expect(stata.files["test_randomization.do"]).toContain("cf _all using");
    expect(stata.files["README.txt"]).toContain(
      "Stata was not run on this package"
    );
  });
});
