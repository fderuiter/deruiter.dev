#!/usr/bin/env node
/**
 * Stryker Mutation Testing Gateway Runner
 * Directly executes Stryker mutation testing using
 * config/stryker/stryker.config.mjs.
 *
 * Optional flags (#1772), passed through to `stryker run`:
 *   --incremental  Reuse results from reports/stryker-incremental.json for
 *                  mutants whose source and covering tests are unchanged.
 *   --force        Run every mutant even in incremental mode, then rewrite
 *                  the incremental report.
 *   --engines      Run the weekly game engine scope (#2529) from
 *                  config/stryker/stryker.engines.config.mjs instead, then hold every
 *                  mutated file to its own floor in that config's
 *                  `fileBreaks`.
 *   --garmin       Run the weekly Garmin engine scope (#2564) from
 *                  config/stryker/stryker.garmin.config.mjs the same way.
 *   --study-data   Run the weekly study data derivation scope (#2607) from
 *                  config/stryker/stryker.study-data.config.mjs the same way. Pass one
 *                  scope at most. Set STRYKER_STUDY_DATA_LAYER to sdtm-subject-domains,
 *                  sdtm-trial-design, adam-events, adam-core, or tlf to run one shard,
 *                  as each weekly job does.
 * With no flags it runs every mutant, as before. The score threshold in
 * config/stryker/stryker.config.mjs applies identically in every mode.
 */

import { execFileSync } from "child_process";
import fs from "fs";
import path from "path";
import { pathToFileURL } from "url";

const workspaceRoot = path.resolve(__dirname, "..");
const strykerCli = path.resolve(
  workspaceRoot,
  "node_modules/@stryker-mutator/core/bin/stryker.js"
);

/** Flags this runner forwards to Stryker; anything else is rejected. */
export const MUTATION_GATE_FLAGS = [
  "--incremental",
  "--force",
  "--engines",
  "--garmin",
  "--study-data",
] as const;

/** The PR mutation gate's scope, used when no weekly scope is named. */
const BASE_CONFIG = "config/stryker/stryker.config.mjs";

/**
 * Weekly scopes that run from their own config and hold a break per file
 * (#2529). The Garmin engine has its own scope (#2564) because its 4,000
 * mutants would push the shared engine job past its time bound, and the
 * study data derivations (#2607) for the same reason.
 */
const SCOPE_CONFIGS: Record<string, string> = {
  "--engines": "config/stryker/stryker.engines.config.mjs",
  "--garmin": "config/stryker/stryker.garmin.config.mjs",
  "--study-data": "config/stryker/stryker.study-data.config.mjs",
};

/** Validates runner arguments and returns the `stryker run` argv. */
export function buildStrykerArgs(args: readonly string[]): string[] {
  const unknown = args.filter(
    (arg) => !(MUTATION_GATE_FLAGS as readonly string[]).includes(arg)
  );
  if (unknown.length > 0) {
    throw new Error(
      `Unknown mutation gate option(s): ${unknown.join(", ")}. Allowed: ${MUTATION_GATE_FLAGS.join(", ")}.`
    );
  }
  const scopes = Object.keys(SCOPE_CONFIGS).filter((flag) =>
    args.includes(flag)
  );
  if (scopes.length > 1) {
    throw new Error(
      `Pick one mutation scope, not ${scopes.join(" and ")}: each runs as its own job.`
    );
  }
  const config = scopes.length > 0 ? SCOPE_CONFIGS[scopes[0]] : BASE_CONFIG;
  const modes = [...new Set(args)].filter((arg) => !(arg in SCOPE_CONFIGS));
  if (modes.includes("--force") && !modes.includes("--incremental")) {
    // Without --incremental every mutant already runs; --force is a no-op.
    return ["run", config];
  }
  return ["run", config, ...modes];
}

/** The slice of Stryker's JSON report the per-file floors read. */
export interface MutationReport {
  files: Record<string, { mutants: { status: string }[] }>;
}

const DETECTED = new Set(["Killed", "Timeout"]);
const UNDETECTED = new Set(["Survived", "NoCoverage"]);

/**
 * Each file's mutation score as Stryker computes it: detected mutants over
 * valid ones (compile and runtime errors and ignored mutants don't count).
 */
export function fileScores(report: MutationReport): Record<string, number> {
  const scores: Record<string, number> = {};
  for (const [file, { mutants }] of Object.entries(report.files)) {
    const detected = mutants.filter((m) => DETECTED.has(m.status)).length;
    const valid =
      detected + mutants.filter((m) => UNDETECTED.has(m.status)).length;
    scores[file.split(path.sep).join("/")] =
      valid === 0 ? 100 : (detected / valid) * 100;
  }
  return scores;
}

/** Files below their floor, or missing from the report, one line each. */
export function fileBreakFailures(
  scores: Record<string, number>,
  breaks: Record<string, number>
): string[] {
  return Object.entries(breaks).flatMap(([file, floor]) => {
    const score = scores[file];
    if (score === undefined) return [`${file}: not in the report`];
    return score < floor
      ? [`${file}: ${score.toFixed(2)}% is below its break of ${floor}%`]
      : [];
  });
}

/** Escapes workflow command data per GitHub Actions toolkit conventions. */
function escapeWorkflowCommandData(value: string): string {
  return value.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}

/** Escapes workflow command property values (e.g. `file=`). */
function escapeWorkflowCommandProperty(value: string): string {
  return escapeWorkflowCommandData(value)
    .replace(/:/g, "%3A")
    .replace(/,/g, "%2C");
}

/**
 * Formats GitHub Actions `::error file=<path>::` workflow commands for every
 * file that dropped below its mutation floor or is missing from the report.
 */
export function formatFileBreakAnnotations(
  scores: Record<string, number>,
  breaks: Record<string, number>
): string[] {
  return Object.entries(breaks).flatMap(([file, floor]) => {
    const score = scores[file];
    const escapedFile = escapeWorkflowCommandProperty(file);
    if (score === undefined) {
      const msg = escapeWorkflowCommandData(
        `${file}: missing from mutation report (required floor: ${floor}%)`
      );
      return [`::error file=${escapedFile}::${msg}`];
    }
    if (score < floor) {
      const msg = escapeWorkflowCommandData(
        `${file}: mutation score ${score.toFixed(2)}% is below required floor of ${floor}%`
      );
      return [`::error file=${escapedFile}::${msg}`];
    }
    return [];
  });
}

/** Input for formatting a Markdown mutation summary table. */
export interface MutationSummaryInput {
  scopeLabel: string;
  scores: Record<string, number>;
  breaks: Record<string, number>;
  strykerFailed?: boolean;
  reportMissing?: boolean;
}

/**
 * Formats a Markdown job summary with a top-of-summary failing-files callout
 * and a per-file score, floor, and status table.
 */
export function formatMutationSummary({
  scopeLabel,
  scores,
  breaks,
  strykerFailed = false,
  reportMissing = false,
}: MutationSummaryInput): string {
  const lines: string[] = [`### Mutation Testing Summary (${scopeLabel})`, ""];

  const breakEntries = Object.entries(breaks);
  if (breakEntries.length > 0 && !reportMissing) {
    const failingEntries = breakEntries.filter(([file, floor]) => {
      const score = scores[file];
      return score === undefined || score < floor;
    });
    if (failingEntries.length > 0) {
      lines.push(
        `> **Failing mutation floors (${failingEntries.length}):**`,
        ...failingEntries.map(([file, floor]) => {
          const score = scores[file];
          return score === undefined
            ? `> - \`${file}\`: **missing** (required floor: **${floor}%**)`
            : `> - \`${file}\`: **${score.toFixed(2)}%** (required floor: **${floor}%**)`;
        }),
        ""
      );
    }
  }

  if (strykerFailed) {
    lines.push(
      reportMissing
        ? "Stryker exited with a non-zero status before writing a JSON report."
        : "Stryker exited with a non-zero status (threshold breach or execution error).",
      ""
    );
  }

  if (breakEntries.length > 0 && !reportMissing) {
    lines.push("| File | Score | Floor | Status |");
    lines.push("| --- | ---: | ---: | --- |");
    for (const [file, floor] of breakEntries) {
      const score = scores[file];
      if (score === undefined) {
        lines.push(`| \`${file}\` | missing | ${floor}% | FAIL (missing) |`);
      } else {
        const status = score < floor ? "FAIL" : "PASS";
        lines.push(
          `| \`${file}\` | ${score.toFixed(2)}% | ${floor}% | ${status} |`
        );
      }
    }
    lines.push("");
  } else if (!reportMissing && !strykerFailed) {
    lines.push("Status: PASS", "");
  }

  return `${lines.join("\n")}\n`;
}

/**
 * Appends Markdown content to GITHUB_STEP_SUMMARY when configured.
 * Returns true if written, false when no summary path is set.
 */
export function appendStepSummary(
  markdown: string,
  summaryPath: string | undefined = process.env.GITHUB_STEP_SUMMARY
): boolean {
  const trimmedPath = summaryPath?.trim();
  if (!trimmedPath) return false;
  const content = markdown.endsWith("\n") ? markdown : `${markdown}\n`;
  fs.appendFileSync(trimmedPath, content, "utf8");
  return true;
}

function resolveScopeLabel(scopeFlag: string | undefined): string {
  if (!scopeFlag) return "base";
  const name = scopeFlag.replace(/^--/, "");
  if (scopeFlag === "--study-data" && process.env.STRYKER_STUDY_DATA_LAYER) {
    return `${name} (${process.env.STRYKER_STUDY_DATA_LAYER})`;
  }
  return name;
}

/** Optional overrides for testing `runMutationGate` without spawning Stryker. */
export interface RunMutationGateOptions {
  cwd?: string;
  summaryPath?: string;
  execStryker?: (strykerArgs: readonly string[]) => void;
  loadScopeConfig?: (config: string) => Promise<{
    fileBreaks: Record<string, number>;
    ENGINES_JSON_REPORT: string;
  }>;
  exit?: (code: number) => never;
}

async function checkScopeFileBreaks(
  config: string,
  scopeLabel: string,
  strykerFailed: boolean,
  options: Pick<
    RunMutationGateOptions,
    "cwd" | "summaryPath" | "loadScopeConfig"
  > = {}
): Promise<boolean> {
  const rootDir = options.cwd ?? workspaceRoot;
  const loadConfig =
    options.loadScopeConfig ??
    (async (cfg: string) =>
      (await import(pathToFileURL(path.join(rootDir, cfg)).href)) as {
        fileBreaks: Record<string, number>;
        ENGINES_JSON_REPORT: string;
      });
  const { fileBreaks, ENGINES_JSON_REPORT } = await loadConfig(config);
  const reportPath = path.join(rootDir, ENGINES_JSON_REPORT);

  if (!fs.existsSync(reportPath)) {
    appendStepSummary(
      formatMutationSummary({
        scopeLabel,
        scores: {},
        breaks: fileBreaks,
        strykerFailed,
        reportMissing: true,
      }),
      options.summaryPath
    );
    if (!strykerFailed) {
      console.error(`\n❌ Expected mutation report missing at ${reportPath}.`);
    }
    return true;
  }

  const report = JSON.parse(
    fs.readFileSync(reportPath, "utf8")
  ) as MutationReport;
  const scores = fileScores(report);
  for (const file of Object.keys(fileBreaks)) {
    console.log(
      `  ${file}: ${scores[file]?.toFixed(2) ?? "missing"}% (break ${fileBreaks[file]})`
    );
  }

  const failures = fileBreakFailures(scores, fileBreaks);
  const annotations = formatFileBreakAnnotations(scores, fileBreaks);
  appendStepSummary(
    formatMutationSummary({
      scopeLabel,
      scores,
      breaks: fileBreaks,
      strykerFailed,
    }),
    options.summaryPath
  );

  if (failures.length > 0) {
    for (const annotation of annotations) {
      console.error(annotation);
    }
    console.error(
      `\n❌ Per-file mutation breaks failed:\n${failures.join("\n")}`
    );
    return true;
  }
  return false;
}

export async function runMutationGate(
  args: readonly string[] = [],
  options: RunMutationGateOptions = {}
): Promise<void> {
  const strykerArgs = buildStrykerArgs(args);
  const rootDir = options.cwd ?? workspaceRoot;
  const exitFn = options.exit ?? ((code: number) => process.exit(code));
  const execStryker =
    options.execStryker ??
    ((cliArgs: readonly string[]) => {
      execFileSync(process.execPath, [strykerCli, ...cliArgs], {
        cwd: rootDir,
        stdio: "inherit",
        env: process.env,
      });
    });

  console.log(
    `\n🧬 Executing Stryker Mutation Testing Gate (stryker ${strykerArgs.join(" ")})...`
  );

  let strykerFailed = false;
  try {
    execStryker(strykerArgs);
  } catch {
    strykerFailed = true;
    console.error(
      "\n❌ Stryker mutation testing failed or fell below threshold."
    );
  }

  const scope = Object.keys(SCOPE_CONFIGS).find((flag) => args.includes(flag));
  const scopeLabel = resolveScopeLabel(scope);

  if (scope) {
    const breakFailed = await checkScopeFileBreaks(
      SCOPE_CONFIGS[scope],
      scopeLabel,
      strykerFailed,
      options
    );
    if (strykerFailed || breakFailed) {
      exitFn(1);
    }
  } else {
    appendStepSummary(
      formatMutationSummary({
        scopeLabel,
        scores: {},
        breaks: {},
        strykerFailed,
      }),
      options.summaryPath
    );
    if (strykerFailed) {
      exitFn(1);
    }
  }

  console.log("\n✅ Stryker Mutation Testing Gate passed.\n");
}

if (require.main === module) {
  runMutationGate(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
