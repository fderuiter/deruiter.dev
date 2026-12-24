#!/usr/bin/env node
/**
 * Generates a GitHub Actions step summary for `.github/workflows/synthetic-probes.yml`
 * from Playwright's JSON reporter output (`playwright-report/synthetic-probes.json`).
 *
 * Dependency-free so it can run with plain Node inside the Playwright container
 * even if earlier steps failed or were cancelled. Never exits non-zero on a
 * missing or malformed JSON report so the summary step cannot mask the real
 * probe outcome.
 */

import fs from "node:fs";
import { pathToFileURL } from "node:url";

/**
 * Serializes text as a single literal Markdown table cell.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function markdownTableCell(value) {
  return String(value ?? "")
    .replace(/\r\n|\r|\n/g, " ")
    .replace(/[\\|`]/g, "\\$&");
}

/**
 * Formats a duration in milliseconds into a compact human-readable string.
 *
 * @param {number} durationMs
 * @returns {string}
 */
export function formatDuration(durationMs) {
  if (!Number.isFinite(durationMs) || durationMs < 0) return "—";
  if (durationMs < 1000) return `${Math.round(durationMs)}ms`;
  return `${(durationMs / 1000).toFixed(1)}s`;
}

/**
 * Maps a Playwright test status to a display badge.
 *
 * @param {string} status
 * @returns {string}
 */
function formatProbeStatus(status) {
  switch (status) {
    case "expected":
      return "✅ Passed";
    case "flaky":
      return "⚠️ Flaky";
    case "unexpected":
      return "❌ Failed";
    case "skipped":
      return "⏭️ Skipped";
    default:
      return `❓ ${status || "unknown"}`;
  }
}

/**
 * Maps `steps.probes.outcome` to a clear summary banner, distinguishing
 * `success`, `failure`, `cancelled`, and `skipped`.
 *
 * @param {string} outcome
 * @returns {string}
 */
export function formatOutcomeBanner(outcome) {
  switch (outcome) {
    case "success":
      return "✅ All probed journeys healthy";
    case "cancelled":
      return "⏹️ Probe run was cancelled or timed out before completing";
    case "skipped":
      return "⏭️ Probe step was skipped (an earlier setup step failed)";
    case "failure":
      return "❌ Probe run failed — inspect the uploaded blob-report artifact and job log";
    default:
      return `❌ Probe run ended with outcome "${outcome || "unknown"}" — see the job log`;
  }
}

/**
 * @typedef {object} ProbeResultRow
 * @property {string} title
 * @property {string} status
 * @property {number} attempts
 * @property {number} durationMs
 */

/**
 * Walks nested Playwright JSON suites and returns one row per test execution.
 *
 * @param {Record<string, unknown>} report
 * @returns {ProbeResultRow[]}
 */
export function collectProbeResults(report) {
  /** @type {ProbeResultRow[]} */
  const rows = [];

  /**
   * @param {Record<string, unknown>} suite
   * @param {string[]} titles
   */
  const visit = (suite, titles) => {
    const suiteTitle = typeof suite.title === "string" ? suite.title : "";
    const suiteFile = typeof suite.file === "string" ? suite.file : "";
    const nextTitles =
      suiteTitle && suiteTitle !== suiteFile ? [...titles, suiteTitle] : titles;

    const specs = Array.isArray(suite.specs) ? suite.specs : [];
    for (const spec of specs) {
      if (!spec || typeof spec !== "object") continue;
      const specTitle = typeof spec.title === "string" ? spec.title : "";
      const tests = Array.isArray(spec.tests) ? spec.tests : [];
      for (const testEntry of tests) {
        if (!testEntry || typeof testEntry !== "object") continue;
        const results = Array.isArray(testEntry.results)
          ? testEntry.results
          : [];
        const durationMs = results.reduce((sum, result) => {
          const d =
            result && typeof result === "object" ? Number(result.duration) : 0;
          return Number.isFinite(d) && d > 0 ? sum + d : sum;
        }, 0);
        const title =
          specTitle ||
          nextTitles.filter(Boolean).join(" › ") ||
          "Unnamed probe";
        rows.push({
          title,
          status:
            typeof testEntry.status === "string" ? testEntry.status : "unknown",
          attempts: results.length,
          durationMs,
        });
      }
    }

    const childSuites = Array.isArray(suite.suites) ? suite.suites : [];
    for (const child of childSuites) {
      if (child && typeof child === "object") {
        visit(child, nextTitles);
      }
    }
  };

  const topSuites = Array.isArray(report.suites) ? report.suites : [];
  for (const suite of topSuites) {
    if (suite && typeof suite === "object") {
      visit(suite, []);
    }
  }

  return rows;
}

/**
 * Computes pass/fail/flaky/skipped counts from `report.stats`, falling back
 * to the collected probe rows when `stats` is absent.
 *
 * @param {Record<string, unknown>} report
 * @param {ProbeResultRow[]} rows
 * @returns {{ passed: number, failed: number, flaky: number, skipped: number, total: number }}
 */
export function computeProbeCounts(report, rows) {
  const stats =
    report.stats &&
    typeof report.stats === "object" &&
    !Array.isArray(report.stats)
      ? /** @type {Record<string, unknown>} */ (report.stats)
      : null;

  const hasNumericStats =
    stats !== null &&
    ["expected", "unexpected", "flaky", "skipped"].some(
      (key) => typeof stats[key] === "number"
    );

  if (hasNumericStats) {
    const passed = Number(stats.expected) || 0;
    const failed = Number(stats.unexpected) || 0;
    const flaky = Number(stats.flaky) || 0;
    const skipped = Number(stats.skipped) || 0;
    return {
      passed,
      failed,
      flaky,
      skipped,
      total: passed + failed + flaky + skipped,
    };
  }

  let passed = 0;
  let failed = 0;
  let flaky = 0;
  let skipped = 0;
  for (const row of rows) {
    if (row.status === "expected") passed += 1;
    else if (row.status === "flaky") flaky += 1;
    else if (row.status === "skipped") skipped += 1;
    else failed += 1;
  }
  return {
    passed,
    failed,
    flaky,
    skipped,
    total: rows.length,
  };
}

/**
 * Renders the complete Markdown step summary.
 *
 * @param {object} options
 * @param {string} options.target
 * @param {string} options.outcome
 * @param {string} options.checkedAt
 * @param {Record<string, unknown> | null} options.report
 * @param {string | null} [options.reportError]
 * @returns {string}
 */
export function formatProbeSummary({
  target,
  outcome,
  checkedAt,
  report,
  reportError = null,
}) {
  const lines = [
    "# 🛰️ Synthetic Journey Monitoring Report",
    "",
    `- **Target:** ${target || "(unresolved)"}`,
    `- **Checked:** ${checkedAt}`,
    `- **Outcome:** \`${outcome || "unknown"}\``,
    `- **Result:** ${formatOutcomeBanner(outcome)}`,
    "",
  ];

  if (!report) {
    lines.push(
      `> Playwright JSON report was unavailable (${reportError || "file not found"}). Inspect the job log and any uploaded \`synthetic-probes-blob-report\` artifact for details.`
    );
    lines.push("");
    return `${lines.join("\n")}\n`;
  }

  const rows = collectProbeResults(report);
  const counts = computeProbeCounts(report, rows);

  lines.push(
    `**Counts:** ${counts.passed} passed · ${counts.failed} failed · ${counts.flaky} flaky · ${counts.skipped} skipped (${counts.total} total)`
  );
  lines.push("");

  if (rows.length === 0) {
    lines.push(
      "> Playwright JSON report contained no probe entries. Inspect the job log for setup or filtering errors."
    );
    lines.push("");
    return `${lines.join("\n")}\n`;
  }

  lines.push("| Probe | Status | Attempts | Duration |");
  lines.push("| --- | --- | --- | --- |");
  for (const row of rows) {
    lines.push(
      `| ${markdownTableCell(row.title)} | ${formatProbeStatus(row.status)} | ${row.attempts} | ${formatDuration(row.durationMs)} |`
    );
  }
  lines.push("");

  return `${lines.join("\n")}\n`;
}

/**
 * Reads the Playwright JSON report if present, builds the Markdown summary,
 * and appends it to `GITHUB_STEP_SUMMARY` (or writes it to stdout when unset).
 *
 * @param {Record<string, string | undefined>} [env]
 * @param {{ now?: () => string }} [options]
 * @returns {{ exitCode: number, markdown: string }}
 */
export function main(env = process.env, options = {}) {
  const reportPath =
    env.PROBE_REPORT_PATH || "playwright-report/synthetic-probes.json";
  const target = env.PROBE_TARGET || "";
  const outcome = env.PROBES_OUTCOME || "unknown";
  const checkedAt = options.now ? options.now() : new Date().toUTCString();

  /** @type {Record<string, unknown> | null} */
  let report = null;
  /** @type {string | null} */
  let reportError = null;

  if (!fs.existsSync(reportPath)) {
    reportError = `missing ${reportPath}`;
  } else {
    try {
      const parsed = JSON.parse(fs.readFileSync(reportPath, "utf8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        report = /** @type {Record<string, unknown>} */ (parsed);
      } else {
        reportError = `unexpected JSON root in ${reportPath}`;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      reportError = `failed to parse ${reportPath}: ${message}`;
    }
  }

  const markdown = formatProbeSummary({
    target,
    outcome,
    checkedAt,
    report,
    reportError,
  });

  if (env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(env.GITHUB_STEP_SUMMARY, markdown, "utf8");
  } else {
    process.stdout.write(markdown);
  }

  return { exitCode: 0, markdown };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { exitCode } = main();
  process.exitCode = exitCode;
}
