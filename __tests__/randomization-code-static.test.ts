// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  GATE,
  HOSTILE,
  STUDY,
  artifactOf,
  blockPlan,
  hostileArtifact,
  minimizationPlan,
} from "./helpers/randomization-code-fixtures";
import {
  RANDOMIZATION_CODE_CAPABILITIES,
  RANDOMIZATION_CODE_LANGUAGES,
  decideRandomizationCodeExport,
} from "@/lib/randomization";
import {
  buildCodeTable,
  buildTestDataCsv,
  prepareRandomizationCode,
  pythonString,
  rString,
  sasString,
  stataString,
} from "@/lib/randomization/code-generation";

/** Static R, Python, SAS and Stata scripts (#4012). */

describe("string literals", () => {
  it("leave only letters, digits, space, dot, dash and underscore bare", () => {
    for (const value of HOSTILE) {
      for (const literal of [pythonString(value), rString(value)]) {
        const body = literal.slice(1, -1);
        expect(body).toMatch(/^[A-Za-z0-9 ._\\{}-]*$/);
      }
      expect(sasString(value)).toMatch(/^"([0-9A-F]{2})+"x$/);
      expect(stataString(value)).toMatch(
        /^(ustrunescape\("[A-Za-z0-9 ._\\-]*"\)|"[A-Za-z0-9 ._-]*")$/
      );
    }
  });

  it("escapes astral characters and keeps hex digits out of R escapes", () => {
    expect(pythonString("🧪")).toBe('"\\U0001F9EA"');
    expect(rString("éA")).toBe('"\\u{00E9}A"');
    expect(rString("🧪")).toBe('"\\U{0001F9EA}"');
    expect(stataString("plain")).toBe('"plain"');
    expect(stataString("é")).toBe('ustrunescape("\\u00E9")');
    expect(sasString("é")).toBe('"C3A9"x');
    expect(sasString("")).toBe('" "');
  });
});

describe("static table", () => {
  it("has exactly the artifact's rows, in order, with every mapped column", () => {
    const artifact = artifactOf(blockPlan());
    const table = buildCodeTable(artifact);
    expect(table.columns.map((c) => c.name)).toEqual([
      "SubjectID",
      "Site",
      "Treatment",
      "BlockNumber",
      "BlockSize",
      "StratumCode",
      "Factor1",
      "Factor2",
    ]);
    // Colliding labels ("Risk!" and "Risk?") get separate positional columns.
    expect(table.factors.map((f) => [f.column, f.factorId])).toEqual([
      ["Factor1", "risk"],
      ["Factor2", "risk-2"],
    ]);
    expect(table.rows).toHaveLength(artifact.rows.length);
    artifact.rows.forEach((row, index) => {
      expect(table.rows[index]).toEqual([
        row.subjectId,
        row.siteId === "site-1" ? "007" : "008",
        row.armCode,
        row.blockIndex,
        row.blockSize,
        row.stratumKey,
        row.stratumLevels.risk,
        row.stratumLevels["risk-2"],
      ]);
    });
  });

  it("keeps a small cohort at its real size, never padded", () => {
    const artifact = artifactOf(blockPlan(), (rows) => rows.slice(0, 4));
    const csv = buildTestDataCsv(buildCodeTable(artifact));
    expect(csv.split("\r\n").filter(Boolean)).toHaveLength(5);
    const prepared = prepareRandomizationCode({
      artifact,
      study: STUDY,
      gate: GATE,
      language: "python",
      mode: "static",
    });
    expect(prepared.allowed && prepared.manifest.rowCount).toBe(4);
  });

  it("matches site-weighted minimization rows exactly", () => {
    const artifact = artifactOf(minimizationPlan());
    const table = buildCodeTable(artifact);
    expect(table.rows.map((row) => row[0])).toEqual(
      artifact.rows.map((row) => row.subjectId)
    );
    expect(table.rows.map((row) => row[2])).toEqual(
      artifact.rows.map((row) => row.armCode)
    );
    expect(table.rows.every((row) => row[3] === null && row[4] === null)).toBe(
      true
    );
  });
});

describe("renderers", () => {
  const artifact = hostileArtifact();
  const prepare = (language: (typeof RANDOMIZATION_CODE_LANGUAGES)[number]) => {
    const prepared = prepareRandomizationCode({
      artifact,
      study: STUDY,
      gate: GATE,
      language,
      mode: "static",
    });
    if (!prepared.allowed) throw new Error(prepared.code);
    return prepared;
  };

  it("never writes plan text outside an escaped literal", () => {
    for (const language of RANDOMIZATION_CODE_LANGUAGES) {
      const prepared = prepare(language);
      for (const file of prepared.files.filter((f) => f.role !== "test-data")) {
        for (const value of [...HOSTILE, 'Code "plan"', "Placebo, matched"]) {
          if (/^[A-Za-z0-9 ._-]+$/.test(value)) continue;
          expect(file.content).not.toContain(value);
        }
        expect(file.content).not.toContain("日本");
      }
    }
  });

  it("names the identity in every script and claims no engine parity", () => {
    for (const language of RANDOMIZATION_CODE_LANGUAGES) {
      const { script, manifest } = prepare(language);
      expect(script).toContain(artifact.digest.hex);
      expect(script).toContain(manifest.identities.planDigest);
      expect(script).toContain(
        "does not re-implement the randomization engine"
      );
      expect(script).not.toMatch(
        /parity with|reproduces the MT19937|is validated/i
      );
    }
  });

  it("writes one assignment line per row in SAS and one replace per cell in Stata", () => {
    const sas = prepare("sas").script;
    expect(sas.match(/ output;$/gm)).toHaveLength(
      artifact.rows.length +
        artifact.request.factors.length +
        artifact.request.arms.length
    );
    expect(sas).toMatch(/length SubjectID \$ \d+ Site \$ 3 /);
    const stata = prepare("stata").script;
    expect(stata).toContain(`set obs ${artifact.rows.length}`);
    expect(stata.match(/^replace /gm)).toHaveLength(artifact.rows.length * 8);
    expect(stata).not.toMatch(/[`$]/);
  });

  it("publishes capability metadata, with SAS and Stata syntax-only", () => {
    expect(RANDOMIZATION_CODE_CAPABILITIES.python.modes.static.evidence).toBe(
      "executed-when-runtime-present"
    );
    expect(RANDOMIZATION_CODE_CAPABILITIES.r.scriptFile).toBe(
      "randomization_schedule.R"
    );
    for (const language of ["sas", "stata"] as const) {
      expect(
        RANDOMIZATION_CODE_CAPABILITIES[language].modes.static.evidence
      ).toBe("syntax-only");
    }
    // Only Python and R have a qualified dynamic script (#4013).
    for (const language of RANDOMIZATION_CODE_LANGUAGES) {
      const cap = RANDOMIZATION_CODE_CAPABILITIES[language];
      const qualified = language === "python" || language === "r";
      expect(cap.modes.dynamic.available).toBe(qualified);
      expect(cap.modes.both.available).toBe(qualified);
    }
  });
});

describe("export decision", () => {
  const artifact = artifactOf(blockPlan());
  it("refuses unqualified modes, unknown languages and a masked gate", () => {
    expect(
      decideRandomizationCodeExport({
        language: "stata",
        mode: "dynamic",
        gate: GATE,
        request: artifact.request,
      })
    ).toEqual({ allowed: false, code: "CODE_MODE_NOT_QUALIFIED" });
    expect(
      prepareRandomizationCode({
        artifact,
        study: STUDY,
        gate: GATE,
        language: "sas",
        mode: "both",
      })
    ).toEqual({ allowed: false, code: "CODE_MODE_NOT_QUALIFIED" });
    expect(
      decideRandomizationCodeExport({
        language: "julia",
        mode: "static",
        gate: GATE,
      })
    ).toEqual({ allowed: false, code: "UNKNOWN_CODE_LANGUAGE" });
    expect(
      decideRandomizationCodeExport({
        language: "r",
        mode: "static",
        gate: { ...GATE, disclosure: "masked" },
      })
    ).toMatchObject({ allowed: false, code: "FULL_DISCLOSURE_REQUIRED" });
    expect(
      decideRandomizationCodeExport({
        language: "r",
        mode: "static",
        gate: { ...GATE, lifecycle: "exploration" },
      })
    ).toMatchObject({ allowed: false, code: "EXPLORATION_EXPORT_BLOCKED" });
  });

  it("refuses text no language can hold exactly", () => {
    const bad = artifactOf(blockPlan(), (rows) => [
      { ...rows[0], subjectId: "a\u0000b" },
      ...rows.slice(1),
    ]);
    expect(
      prepareRandomizationCode({
        artifact: bad,
        study: STUDY,
        gate: GATE,
        language: "python",
        mode: "static",
      })
    ).toEqual({ allowed: false, code: "UNREPRESENTABLE_TEXT" });
    const lone = artifactOf(blockPlan(), (rows) => [
      { ...rows[0], subjectId: "x\ud800" },
      ...rows.slice(1),
    ]);
    expect(
      prepareRandomizationCode({
        artifact: lone,
        study: STUDY,
        gate: GATE,
        language: "r",
        mode: "static",
      })
    ).toEqual({ allowed: false, code: "UNREPRESENTABLE_TEXT" });
  });

  it("refuses SAS for a value over its byte limit, and allows the others", () => {
    const long = artifactOf(
      blockPlan({
        arms: [
          {
            id: "arm-a",
            code: "A",
            label: "é".repeat(17_000),
            allocationRatio: 1,
          },
          { id: "arm-p", code: "P", label: "Placebo", allocationRatio: 1 },
        ],
      })
    );
    const input = {
      artifact: long,
      study: STUDY,
      gate: GATE,
      mode: "static" as const,
    };
    expect(prepareRandomizationCode({ ...input, language: "sas" })).toEqual({
      allowed: false,
      code: "VALUE_TOO_LONG_FOR_SAS",
    });
    expect(
      prepareRandomizationCode({ ...input, language: "python" }).allowed
    ).toBe(true);
  });
});
