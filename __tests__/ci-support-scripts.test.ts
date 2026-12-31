// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import ts from "typescript";
import {
  BENCHMARK_EVIDENCE_CHECK_ID,
  withoutBenchmarkEvidenceCheck,
} from "../scripts/dx";
import {
  appendStepSummary,
  buildStrykerArgs,
  fileBreakFailures,
  fileScores,
  formatFileBreakAnnotations,
  formatMutationSummary,
  runMutationGate,
} from "../scripts/run-mutation-tests";
import type { DiagnosticSummary } from "../lib/dx/doctor";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const flaky = require("../scripts/report-playwright-flaky.js") as {
  collectFlakyTests: (report: unknown) => Array<{
    title: string;
    file: string;
    attempts: number;
  }>;
  formatAnnotation: (test: FlakyTest) => string;
  formatSummaryRow: (test: FlakyTest) => string;
  main: (argv: string[]) => number;
};

interface FlakyTest {
  title: string;
  file: string;
  line: number;
  attempts: number;
}

/** Support scripts the #1767 CI jobs call. */
describe("CI support scripts (#1767)", () => {
  describe("verify --skip-benchmark-evidence", () => {
    const summary = (
      results: Array<{ id: string; status: "pass" | "fail" | "warn" }>
    ): DiagnosticSummary => ({
      results: results.map((r) => ({
        ...r,
        name: r.id,
        category: "quality",
        message: r.id,
      })),
      hasFailures: results.some((r) => r.status === "fail"),
      hasWarnings: results.some((r) => r.status === "warn"),
      totalPassed: results.filter((r) => r.status === "pass").length,
      totalFailed: results.filter((r) => r.status === "fail").length,
      totalWarned: results.filter((r) => r.status === "warn").length,
      totalFixed: 0,
      remediations: [],
    });

    it("drops only the benchmark evidence check", () => {
      const filtered = withoutBenchmarkEvidenceCheck(
        summary([
          { id: BENCHMARK_EVIDENCE_CHECK_ID, status: "fail" },
          { id: "docs-parity", status: "pass" },
        ])
      );
      expect(filtered.results.map((r) => r.id)).toEqual(["docs-parity"]);
      expect(filtered.hasFailures).toBe(false);
      expect(filtered.totalFailed).toBe(0);
      expect(filtered.totalPassed).toBe(1);
    });

    it("still fails on any other failing or warning check", () => {
      const filtered = withoutBenchmarkEvidenceCheck(
        summary([
          { id: BENCHMARK_EVIDENCE_CHECK_ID, status: "fail" },
          { id: "docs-parity", status: "fail" },
          { id: "hydration", status: "warn" },
        ])
      );
      expect(filtered.hasFailures).toBe(true);
      expect(filtered.hasWarnings).toBe(true);
      expect(filtered.totalFailed).toBe(1);
    });

    it("names the check the doctor actually emits", () => {
      const doctor = fs.readFileSync(
        path.join(process.cwd(), "lib/dx/doctor.ts"),
        "utf8"
      );
      expect(doctor).toContain(`id: "${BENCHMARK_EVIDENCE_CHECK_ID}"`);
    });
  });

  describe("mutation gate arguments", () => {
    const BASE = "config/stryker/stryker.config.mjs";

    it("runs every mutant by default", () => {
      expect(buildStrykerArgs([])).toEqual(["run", BASE]);
    });

    it("passes --incremental and --force through", () => {
      expect(buildStrykerArgs(["--incremental"])).toEqual([
        "run",
        BASE,
        "--incremental",
      ]);
      expect(buildStrykerArgs(["--incremental", "--force"])).toEqual([
        "run",
        BASE,
        "--incremental",
        "--force",
      ]);
    });

    it("treats --force alone as the full run it already is", () => {
      expect(buildStrykerArgs(["--force"])).toEqual(["run", BASE]);
    });

    it("rejects anything that could change thresholds or scope", () => {
      expect(() => buildStrykerArgs(["--thresholds.break", "0"])).toThrow(
        /Unknown mutation gate option/
      );
      expect(() => buildStrykerArgs(["--mutate", "lib/x.ts"])).toThrow();
    });

    it("runs the weekly engine scope from its own config (#2529)", () => {
      expect(buildStrykerArgs(["--engines"])).toEqual([
        "run",
        "config/stryker/stryker.engines.config.mjs",
      ]);
      expect(buildStrykerArgs(["--engines", "--incremental"])).toEqual([
        "run",
        "config/stryker/stryker.engines.config.mjs",
        "--incremental",
      ]);
      expect(buildStrykerArgs(["--force", "--engines"])).toEqual([
        "run",
        "config/stryker/stryker.engines.config.mjs",
      ]);
    });

    it("runs the weekly Garmin scope from its own config (#2564)", () => {
      expect(buildStrykerArgs(["--garmin"])).toEqual([
        "run",
        "config/stryker/stryker.garmin.config.mjs",
      ]);
      expect(buildStrykerArgs(["--garmin", "--incremental"])).toEqual([
        "run",
        "config/stryker/stryker.garmin.config.mjs",
        "--incremental",
      ]);
      expect(() => buildStrykerArgs(["--engines", "--garmin"])).toThrow(
        /Pick one mutation scope/
      );
    });

    it("runs the weekly study data scope from its own config (#2607)", () => {
      expect(buildStrykerArgs(["--study-data"])).toEqual([
        "run",
        "config/stryker/stryker.study-data.config.mjs",
      ]);
      expect(() => buildStrykerArgs(["--garmin", "--study-data"])).toThrow(
        /Pick one mutation scope/
      );
    });
  });

  describe("per-file mutation breaks (#2529)", () => {
    const mutants = (statuses: string[]) => ({
      mutants: statuses.map((status) => ({ status })),
    });
    const report = {
      files: {
        "lib/a.ts": mutants(["Killed", "Timeout", "Survived", "NoCoverage"]),
        "lib/b.ts": mutants(["Killed", "CompileError", "Ignored"]),
        "lib/c.ts": mutants(["RuntimeError"]),
      },
    };

    it("scores detected over valid mutants, as Stryker does", () => {
      expect(fileScores(report)).toEqual({
        "lib/a.ts": 50,
        "lib/b.ts": 100,
        "lib/c.ts": 100,
      });
    });

    it("fails a file below its break or missing from the report", () => {
      const scores = fileScores(report);
      expect(fileBreakFailures(scores, { "lib/a.ts": 50 })).toEqual([]);
      expect(fileBreakFailures(scores, { "lib/a.ts": 51 })).toEqual([
        "lib/a.ts: 50.00% is below its break of 51%",
      ]);
      expect(fileBreakFailures(scores, { "lib/z.ts": 0 })).toEqual([
        "lib/z.ts: not in the report",
      ]);
    });

    it("formats GitHub Actions ::error file=...:: annotations for failing and missing files", () => {
      const scores = fileScores(report);
      expect(formatFileBreakAnnotations(scores, { "lib/a.ts": 50 })).toEqual(
        []
      );
      expect(
        formatFileBreakAnnotations(scores, {
          "lib/a.ts": 51,
          "lib/b.ts": 90,
          "lib/missing.ts": 80,
        })
      ).toEqual([
        "::error file=lib/a.ts::lib/a.ts: mutation score 50.00%25 is below required floor of 51%25",
        "::error file=lib/missing.ts::lib/missing.ts: missing from mutation report (required floor: 80%25)",
      ]);
      expect(
        formatFileBreakAnnotations(
          { "lib/a,b:c.ts": 40 },
          { "lib/a,b:c.ts": 50 }
        )
      ).toEqual([
        "::error file=lib/a%2Cb%3Ac.ts::lib/a,b:c.ts: mutation score 40.00%25 is below required floor of 50%25",
      ]);
    });

    it("formats a Markdown job summary with a top-of-summary failing-files callout and full table", () => {
      const scores = fileScores(report);
      const md = formatMutationSummary({
        scopeLabel: "engines",
        scores,
        breaks: {
          "lib/a.ts": 51,
          "lib/b.ts": 90,
          "lib/missing.ts": 80,
        },
        strykerFailed: true,
      });

      expect(md).toContain("### Mutation Testing Summary (engines)");
      expect(md).toContain("> **Failing mutation floors (2):**");
      expect(md).toContain(
        "> - `lib/a.ts`: **50.00%** (required floor: **51%**)"
      );
      expect(md).toContain(
        "> - `lib/missing.ts`: **missing** (required floor: **80%**)"
      );
      expect(md.indexOf("> **Failing mutation floors (2):**")).toBeLessThan(
        md.indexOf("| File | Score | Floor | Status |")
      );
      expect(md).toContain("Stryker exited with a non-zero status");
      expect(md).toContain("| File | Score | Floor | Status |");
      expect(md).toContain("| `lib/a.ts` | 50.00% | 51% | FAIL |");
      expect(md).toContain("| `lib/b.ts` | 100.00% | 90% | PASS |");
      expect(md).toContain(
        "| `lib/missing.ts` | missing | 80% | FAIL (missing) |"
      );

      const passingMd = formatMutationSummary({
        scopeLabel: "garmin",
        scores,
        breaks: { "lib/a.ts": 50, "lib/b.ts": 90 },
      });
      expect(passingMd).not.toContain("Failing mutation floors");
    });

    it("appends Markdown summaries only when GITHUB_STEP_SUMMARY is set", () => {
      const tmpDir = fs.mkdtempSync(
        path.join(os.tmpdir(), "mutation-summary-")
      );
      const originalStepSummary = process.env.GITHUB_STEP_SUMMARY;
      delete process.env.GITHUB_STEP_SUMMARY;
      try {
        const summaryFile = path.join(tmpDir, "step-summary.md");
        expect(appendStepSummary("ignored")).toBe(false);
        expect(appendStepSummary("ignored", undefined)).toBe(false);
        expect(appendStepSummary("ignored", "")).toBe(false);
        expect(appendStepSummary("ignored", "   ")).toBe(false);
        expect(appendStepSummary("### Summary\n", summaryFile)).toBe(true);
        expect(fs.readFileSync(summaryFile, "utf8")).toBe("### Summary\n");

        process.env.GITHUB_STEP_SUMMARY = summaryFile;
        expect(appendStepSummary("More\n")).toBe(true);
        expect(fs.readFileSync(summaryFile, "utf8")).toBe(
          "### Summary\nMore\n"
        );
      } finally {
        if (originalStepSummary === undefined) {
          delete process.env.GITHUB_STEP_SUMMARY;
        } else {
          process.env.GITHUB_STEP_SUMMARY = originalStepSummary;
        }
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it("reads the JSON report, emits ::error annotations, and writes GITHUB_STEP_SUMMARY even after a Stryker threshold exit", async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mutation-gate-"));
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const reportRel = ".stryker-tmp/garmin-mutation-report.json";
        const reportAbs = path.join(tmpDir, reportRel);
        fs.mkdirSync(path.dirname(reportAbs), { recursive: true });
        fs.writeFileSync(reportAbs, JSON.stringify(report), "utf8");
        const summaryFile = path.join(tmpDir, "step-summary.md");

        let exitCode: number | null = null;
        await expect(
          runMutationGate(["--garmin", "--incremental"], {
            cwd: tmpDir,
            summaryPath: summaryFile,
            execStryker: () => {
              throw new Error("Stryker exited with code 1");
            },
            loadScopeConfig: async () => ({
              fileBreaks: { "lib/a.ts": 51, "lib/b.ts": 90 },
              ENGINES_JSON_REPORT: reportRel,
            }),
            exit: (code: number) => {
              exitCode = code;
              throw new Error(`EXIT_${code}`);
            },
          })
        ).rejects.toThrow("EXIT_1");

        expect(exitCode).toBe(1);
        const stderrLines = errorSpy.mock.calls.map((args) => String(args[0]));
        expect(stderrLines).toContain(
          "::error file=lib/a.ts::lib/a.ts: mutation score 50.00%25 is below required floor of 51%25"
        );
        const written = fs.readFileSync(summaryFile, "utf8");
        expect(written).toContain("### Mutation Testing Summary (garmin)");
        expect(written).toContain("> **Failing mutation floors (1):**");
        expect(written).toContain(
          "> - `lib/a.ts`: **50.00%** (required floor: **51%**)"
        );
        expect(
          written.indexOf("> **Failing mutation floors (1):**")
        ).toBeLessThan(written.indexOf("| File | Score | Floor | Status |"));
        expect(written).toContain("Stryker exited with a non-zero status");
        expect(written).toContain("| `lib/a.ts` | 50.00% | 51% | FAIL |");
        expect(written).toContain("| `lib/b.ts` | 100.00% | 90% | PASS |");
      } finally {
        errorSpy.mockRestore();
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it.each([
      "config/stryker/stryker.engines.config.mjs",
      "config/stryker/stryker.garmin.config.mjs",
      "config/stryker/stryker.study-data.config.mjs",
    ])("never lets a %s floor sit at zero once measured", async (config) => {
      const { fileBreaks } = (await import(
        path.join(process.cwd(), config)
      )) as { fileBreaks: Record<string, number> };
      expect(Object.keys(fileBreaks).length).toBeGreaterThan(0);
      for (const [file, floor] of Object.entries(fileBreaks)) {
        expect(fs.existsSync(path.join(process.cwd(), file)), file).toBe(true);
        expect(floor, file).toBeGreaterThan(0);
      }
    });

    it("keeps the weekly scopes' files and reports apart (#2564, #2607)", async () => {
      const load = async (config: string) =>
        (await import(path.join(process.cwd(), config))) as {
          fileBreaks: Record<string, number>;
          ENGINES_JSON_REPORT: string;
          default: { incrementalFile: string };
        };
      const scopes = await Promise.all(
        [
          "config/stryker/stryker.engines.config.mjs",
          "config/stryker/stryker.garmin.config.mjs",
          "config/stryker/stryker.study-data.config.mjs",
        ].map(load)
      );
      const files = scopes.flatMap((scope) => Object.keys(scope.fileBreaks));
      expect(new Set(files).size).toBe(files.length);
      const reports = scopes.map((scope) => scope.ENGINES_JSON_REPORT);
      expect(new Set(reports).size).toBe(scopes.length);
      const incremental = scopes.map((scope) => scope.default.incrementalFile);
      expect(new Set(incremental).size).toBe(scopes.length);
    });
  });

  describe("weekly study data mutation shards", () => {
    const config = path.join(
      process.cwd(),
      "config/stryker/stryker.study-data.config.mjs"
    );
    /** The config as a fresh process loads it with one layer named. */
    const load = (layer: string) =>
      JSON.parse(
        execFileSync(
          process.execPath,
          [
            "--input-type=module",
            "-e",
            `const m = await import(${JSON.stringify(
              `file://${config}`
            )}); console.log(JSON.stringify({ layers: m.STUDY_DATA_LAYERS, files: Object.keys(m.fileBreaks), mutate: m.default.mutate, report: m.ENGINES_JSON_REPORT, incremental: m.default.incrementalFile }));`,
          ],
          {
            encoding: "utf8",
            stdio: ["ignore", "pipe", "pipe"],
            env: { ...process.env, STRYKER_STUDY_DATA_LAYER: layer },
          }
        )
      ) as {
        layers: string[];
        files: string[];
        mutate: string[];
        report: string;
        incremental: string;
      };

    it("splits every floor between the 5 shards, once each, with unique report and incremental paths (#2607)", () => {
      const all = load("");
      expect(all.layers).toEqual([
        "sdtm-subject-domains",
        "sdtm-trial-design",
        "adam-events",
        "adam-core",
        "tlf",
      ]);
      const shards = all.layers.map(load);
      const sharded = shards.flatMap((shard) => shard.files);
      expect(new Set(sharded).size).toBe(sharded.length);
      expect(sharded.sort()).toEqual([...all.files].sort());
      all.layers.forEach((layer, index) => {
        const shard = shards[index];
        const expectedDir = layer.split("-")[0];
        expect(shard.files.length, layer).toBeGreaterThan(0);
        expect(shard.mutate).toEqual(shard.files);
        for (const file of shard.files) {
          expect(file).toMatch(
            new RegExp(`^lib/study-data/internal/${expectedDir}/`)
          );
        }
      });
      const reports = [all, ...shards].map((shard) => shard.report);
      expect(new Set(reports).size).toBe(reports.length);
      const incremental = [all, ...shards].map((shard) => shard.incremental);
      expect(new Set(incremental).size).toBe(incremental.length);
    });

    it("runs one weekly job per shard with bounded jsdom concurrency and 4 Node workers for study-data", () => {
      const weekly = fs.readFileSync(
        path.join(process.cwd(), ".github/workflows/mutation-weekly.yml"),
        "utf8"
      );
      const { layers } = load("");
      expect(weekly).toMatch(/^permissions: \{\}$/m);
      expect(weekly).toContain('NODE_OPTIONS: "--max-old-space-size=4096"');
      expect(weekly).toContain('STRYKER_CONCURRENCY: "2"');
      expect(weekly).toContain('STRYKER_CONCURRENCY: "4"');
      expect(weekly).toMatch(
        new RegExp(`layer:\\s*\\[${layers.join(", ")}\\]`)
      );
      expect(weekly).toContain("STRYKER_STUDY_DATA_LAYER: ${{ matrix.layer }}");
      expect(weekly).toContain("fail-fast: false");
    });

    it("refuses a shard it does not know", () => {
      expect(() => load("bogus")).toThrow(
        /must be one of sdtm-subject-domains, sdtm-trial-design, adam-events, adam-core, tlf/
      );
    });

    it("scopes Vitest suites per study-data shard while preserving all 8 suites when unset", () => {
      const vitestConfigPath = path.join(
        process.cwd(),
        "config/stryker/vitest.stryker-study-data.config.mts"
      );
      const loadVitestInclude = (layer: string): string[] =>
        JSON.parse(
          execFileSync(
            process.execPath,
            [
              "--import",
              "tsx",
              "-e",
              `const m = await import(${JSON.stringify(
                `file://${vitestConfigPath}`
              )}); console.log(JSON.stringify(m.default.test.include));`,
            ],
            {
              encoding: "utf8",
              stdio: ["ignore", "pipe", "pipe"],
              env: { ...process.env, STRYKER_STUDY_DATA_LAYER: layer },
            }
          )
        ) as string[];

      const allIncludes = loadVitestInclude("");
      expect(allIncludes).toHaveLength(8);

      const sdtmSubject = loadVitestInclude("sdtm-subject-domains");
      expect(sdtmSubject).toEqual([
        "**/__tests__/study-data-subject-domains.test.ts",
        "**/__tests__/study-data.test.ts",
      ]);
      expect(sdtmSubject).not.toContain("**/__tests__/study-data-tlf.test.ts");

      const sdtmTrial = loadVitestInclude("sdtm-trial-design");
      expect(sdtmTrial).toEqual([
        "**/__tests__/study-data-trial-design.test.ts",
        "**/__tests__/study-data.test.ts",
      ]);

      const adamEvents = loadVitestInclude("adam-events");
      expect(adamEvents).toEqual([
        "**/__tests__/study-data-adam-events.test.ts",
        "**/__tests__/study-data-adam-edges.test.ts",
        "**/__tests__/study-data.test.ts",
      ]);

      const adamCore = loadVitestInclude("adam-core");
      expect(adamCore).toEqual([
        "**/__tests__/study-data-adam-core.test.ts",
        "**/__tests__/study-data-adam-edges.test.ts",
        "**/__tests__/study-data.test.ts",
      ]);

      const tlf = loadVitestInclude("tlf");
      expect(tlf).toEqual([
        "**/__tests__/study-data-km.test.ts",
        "**/__tests__/study-data-tlf.test.ts",
        "**/__tests__/study-data.test.ts",
      ]);

      expect(() => loadVitestInclude("bogus")).toThrow(
        /STRYKER_STUDY_DATA_LAYER must be one of/
      );
    });

    it("runs study-data suites in Node without vitest.setup.ts or eager pipeline derivations", () => {
      const vitestConfigPath = path.join(
        process.cwd(),
        "config/stryker/vitest.stryker-study-data.config.mts"
      );
      const vitestConfig = fs.readFileSync(vitestConfigPath, "utf8");
      expect(vitestConfig).toMatch(/environment:\s*["']node["']/);
      expect(vitestConfig).not.toContain("vitest.setup.ts");

      const includedFiles = [
        ...new Set(
          [
            ...vitestConfig.matchAll(/"\*\*\/(__tests__\/[^"]+\.test\.ts)"/g),
          ].map((match) => match[1])
        ),
      ];
      expect(includedFiles.length).toBeGreaterThanOrEqual(8);

      const eagerCalls: string[] = [];
      const EAGER_FUNCTIONS = new Set(["runPipeline", "buildTlfOutputs"]);
      const EAGER_CALLBACK_OWNERS = new Set(["describe", "beforeAll"]);

      const callbackOwnerName = (node: ts.Node): string | null => {
        const parent = node.parent;
        if (!ts.isCallExpression(parent)) return null;
        const expr = parent.expression;
        if (ts.isIdentifier(expr)) return expr.text;
        if (
          ts.isPropertyAccessExpression(expr) &&
          ts.isIdentifier(expr.expression)
        ) {
          return expr.expression.text;
        }
        return null;
      };

      const isEagerScope = (node: ts.Node): boolean => {
        let current: ts.Node | undefined = node.parent;
        while (current) {
          if (
            ts.isFunctionDeclaration(current) ||
            ts.isFunctionExpression(current) ||
            ts.isArrowFunction(current) ||
            ts.isMethodDeclaration(current)
          ) {
            const owner = callbackOwnerName(current);
            return owner !== null && EAGER_CALLBACK_OWNERS.has(owner);
          }
          current = current.parent;
        }
        return true;
      };

      for (const relPath of includedFiles) {
        const fullPath = path.join(process.cwd(), relPath);
        const sourceText = fs.readFileSync(fullPath, "utf8");
        const sourceFile = ts.createSourceFile(
          fullPath,
          sourceText,
          ts.ScriptTarget.Latest,
          true
        );
        const visit = (node: ts.Node) => {
          if (
            ts.isCallExpression(node) &&
            ts.isIdentifier(node.expression) &&
            EAGER_FUNCTIONS.has(node.expression.text) &&
            isEagerScope(node)
          ) {
            const { line } = sourceFile.getLineAndCharacterOfPosition(
              node.getStart(sourceFile)
            );
            eagerCalls.push(`${relPath}:${line + 1} ${node.expression.text}()`);
          }
          ts.forEachChild(node, visit);
        };
        visit(sourceFile);
      }

      expect(eagerCalls).toEqual([]);
    });
  });

  describe("flaky Playwright report", () => {
    const report = {
      stats: { expected: 2, unexpected: 0, flaky: 1, skipped: 0 },
      suites: [
        {
          title: "a.spec.ts",
          file: "a.spec.ts",
          specs: [
            {
              title: "stable",
              file: "a.spec.ts",
              line: 3,
              tests: [{ status: "expected", results: [{}] }],
            },
          ],
          suites: [
            {
              title: "group",
              specs: [
                {
                  title: "retried",
                  file: "a.spec.ts",
                  line: 9,
                  tests: [
                    {
                      status: "flaky",
                      projectName: "chromium",
                      results: [{}, {}],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    it("lists tests that passed only on retry, including nested suites", () => {
      expect(flaky.collectFlakyTests(report)).toEqual([
        expect.objectContaining({
          title: "a.spec.ts › group › retried",
          file: "a.spec.ts",
          attempts: 2,
        }),
      ]);
    });

    // CodeQL alert 13: titles and paths come from the PR under test.
    const hostile: FlakyTest = {
      title: "a\\|b | c\r\n[link](https://evil.invalid) `code` <img src=x>",
      file: "e2e/a,b:c.spec.ts",
      line: 7,
      attempts: 3,
    };

    it("keeps a hostile title and path on one literal summary row", () => {
      const row = flaky.formatSummaryRow(hostile);
      expect(row).not.toMatch(/[\r\n]/);
      // Exactly the four column separators: every pipe in the data is escaped.
      expect(row.match(/(?<!\\)\|/g)).toHaveLength(4);
      expect(row).not.toContain("[link](");
      // Raw HTML and code spans only open on an unescaped delimiter.
      expect(row).not.toMatch(/(?<!\\)[<`]/);
      expect(row).toContain("\\[link\\]\\(https");
      expect(row.endsWith(" | 3 |")).toBe(true);
    });

    // The escapes are invisible once GitHub renders the summary.
    it("keeps an ordinary title readable", () => {
      expect(
        flaky.formatSummaryRow({
          title: "home loads",
          file: "e2e/home.spec.ts",
          line: 12,
          attempts: 2,
        })
      ).toBe("| home loads | e2e\\/home\\.spec\\.ts\\:12 | 2 |");
    });

    it("encodes annotations so test metadata cannot start another workflow command", () => {
      const line = flaky.formatAnnotation({
        ...hostile,
        title: "t\n::error::injected 100%",
      });
      expect(line.split("\n")).toHaveLength(1);
      expect(line).toBe(
        "::warning file=e2e/a%2Cb%3Ac.spec.ts,line=7::Passed only on retry (3 attempts): t%0A::error::injected 100%25"
      );
    });

    it("passes with a valid report and fails when the merged report is missing or empty", () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flaky-report-"));
      try {
        const good = path.join(dir, "good.json");
        fs.writeFileSync(good, JSON.stringify(report));
        const empty = path.join(dir, "empty.json");
        fs.writeFileSync(empty, JSON.stringify({ stats: {}, suites: [] }));
        const previous = process.env.GITHUB_STEP_SUMMARY;
        process.env.GITHUB_STEP_SUMMARY = path.join(dir, "summary.md");
        try {
          expect(flaky.main([good])).toBe(0);
          expect(flaky.main([empty])).toBe(1);
          expect(flaky.main([path.join(dir, "missing.json")])).toBe(1);
          expect(
            fs.readFileSync(process.env.GITHUB_STEP_SUMMARY, "utf8")
          ).toContain("retried");
        } finally {
          if (previous === undefined) delete process.env.GITHUB_STEP_SUMMARY;
          else process.env.GITHUB_STEP_SUMMARY = previous;
        }
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });
  });
});
