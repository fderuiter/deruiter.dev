// @vitest-environment node
import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  collectProbeResults,
  computeProbeCounts,
  formatOutcomeBanner,
  formatProbeSummary,
  main,
  markdownTableCell,
} from "../scripts/summarize-synthetic-probes.mjs";

const tempDirs: string[] = [];

const makeTempDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "synthetic-summary-"));
  tempDirs.push(dir);
  return dir;
};

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("summarize-synthetic-probes.mjs", () => {
  const sampleReport = {
    stats: {
      expected: 1,
      unexpected: 1,
      flaky: 1,
      skipped: 1,
    },
    suites: [
      {
        title: "synthetic-probes.spec.ts",
        file: "synthetic-probes.spec.ts",
        suites: [
          {
            title: "Headless Synthetic User Probes & Journey Monitoring",
            specs: [
              {
                title: "Probe 1: Landing Page Pretext Layout",
                tests: [
                  {
                    status: "expected",
                    results: [{ status: "passed", duration: 1240 }],
                  },
                ],
              },
              {
                title: "Probe 2: Command Palette | Pipe & `Code`",
                tests: [
                  {
                    status: "flaky",
                    results: [
                      { status: "failed", duration: 2500 },
                      { status: "passed", duration: 900 },
                    ],
                  },
                ],
              },
              {
                title: "Probe 3: Proof Studio Engine",
                tests: [
                  {
                    status: "unexpected",
                    results: [
                      { status: "timedOut", duration: 30000 },
                      { status: "timedOut", duration: 30000 },
                    ],
                  },
                ],
              },
              {
                title: "Probe 4: Skipped Probe",
                tests: [
                  {
                    status: "skipped",
                    results: [{ status: "skipped", duration: 0 }],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };

  it("renders pass, fail, flaky, and skipped counts plus a per-probe table", () => {
    const rows = collectProbeResults(sampleReport);
    expect(rows).toHaveLength(4);
    expect(computeProbeCounts(sampleReport, rows)).toEqual({
      passed: 1,
      failed: 1,
      flaky: 1,
      skipped: 1,
      total: 4,
    });

    const markdown = formatProbeSummary({
      target: "https://deruiter.dev",
      outcome: "failure",
      checkedAt: "Thu, 24 Dec 2026 23:00:00 GMT",
      report: sampleReport,
    });

    expect(markdown).toContain(
      "1 passed · 1 failed · 1 flaky · 1 skipped (4 total)"
    );
    expect(markdown).toContain(
      "| Probe 1: Landing Page Pretext Layout | ✅ Passed | 1 | 1.2s |"
    );
    expect(markdown).toContain(
      "| Probe 2: Command Palette \\| Pipe & \\`Code\\` | ⚠️ Flaky | 2 | 3.4s |"
    );
    expect(markdown).toContain(
      "| Probe 3: Proof Studio Engine | ❌ Failed | 2 | 60.0s |"
    );
    expect(markdown).toContain(
      "| Probe 4: Skipped Probe | ⏭️ Skipped | 1 | 0ms |"
    );
  });

  it("distinguishes success, failure, cancelled, and skipped outcomes", () => {
    const successBanner = formatOutcomeBanner("success");
    const failureBanner = formatOutcomeBanner("failure");
    const cancelledBanner = formatOutcomeBanner("cancelled");
    const skippedBanner = formatOutcomeBanner("skipped");

    expect(successBanner).toContain("healthy");
    expect(failureBanner).toContain("failed");
    expect(cancelledBanner).toContain("cancelled or timed out");
    expect(cancelledBanner).not.toEqual(failureBanner);
    expect(skippedBanner).toContain("skipped");
  });

  it("falls back gracefully when the Playwright JSON report is missing", () => {
    const dir = makeTempDir();
    const summaryPath = path.join(dir, "step-summary.md");
    const missingReport = path.join(dir, "does-not-exist.json");

    const { exitCode, markdown } = main(
      {
        PROBE_TARGET: "https://deruiter.dev",
        PROBES_OUTCOME: "cancelled",
        PROBE_REPORT_PATH: missingReport,
        GITHUB_STEP_SUMMARY: summaryPath,
      },
      { now: () => "Thu, 24 Dec 2026 23:00:00 GMT" }
    );

    expect(exitCode).toBe(0);
    const written = fs.readFileSync(summaryPath, "utf8");
    expect(written).toBe(markdown);
    expect(written).toContain("`cancelled`");
    expect(written).toContain("cancelled or timed out");
    expect(written).toContain("Playwright JSON report was unavailable");
  });

  it("falls back gracefully when the Playwright JSON report is malformed", () => {
    const dir = makeTempDir();
    const summaryPath = path.join(dir, "step-summary.md");
    const malformedReport = path.join(dir, "synthetic-probes.json");
    fs.writeFileSync(malformedReport, "{not valid json", "utf8");

    const { exitCode } = main(
      {
        PROBE_TARGET: "https://deruiter.dev",
        PROBES_OUTCOME: "failure",
        PROBE_REPORT_PATH: malformedReport,
        GITHUB_STEP_SUMMARY: summaryPath,
      },
      { now: () => "Thu, 24 Dec 2026 23:00:00 GMT" }
    );

    expect(exitCode).toBe(0);
    const written = fs.readFileSync(summaryPath, "utf8");
    expect(written).toContain("failed to parse");
    expect(written).toContain("`failure`");
  });

  it("derives counts from rows when stats is absent and writes summary on success", () => {
    const dir = makeTempDir();
    const summaryPath = path.join(dir, "step-summary.md");
    const reportPath = path.join(dir, "synthetic-probes.json");
    fs.writeFileSync(
      reportPath,
      JSON.stringify({ suites: sampleReport.suites }),
      "utf8"
    );

    const { exitCode } = main(
      {
        PROBE_TARGET: "https://deruiter.dev",
        PROBES_OUTCOME: "success",
        PROBE_REPORT_PATH: reportPath,
        GITHUB_STEP_SUMMARY: summaryPath,
      },
      { now: () => "Thu, 24 Dec 2026 23:00:00 GMT" }
    );

    expect(exitCode).toBe(0);
    const written = fs.readFileSync(summaryPath, "utf8");
    expect(written).toContain("✅ All probed journeys healthy");
    expect(written).toContain(
      "1 passed · 1 failed · 1 flaky · 1 skipped (4 total)"
    );
  });

  it("escapes newlines and pipes in Markdown table cells", () => {
    expect(markdownTableCell("Line 1\nLine 2 | `code`")).toBe(
      "Line 1 Line 2 \\| \\`code\\`"
    );
  });
});
