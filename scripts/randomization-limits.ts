#!/usr/bin/env node
/**
 * Randomization resource-limit measurements (#4016).
 *
 * Runs the engine, verifier, exports and Monte Carlo QA at the documented
 * resource limits in `RANDOMIZATION_RESOURCE_LIMITS` and records how long
 * each step took and how much memory it used. Every workload is synthetic.
 *
 * Nothing here asserts a latency budget. The report states what was observed
 * on the recorded machine, so the figures in
 * `docs/reference/randomization-rebuild.md` can be reproduced and compared.
 *
 * Usage:
 *   node --import tsx --expose-gc scripts/randomization-limits.ts
 *   node --import tsx --expose-gc scripts/randomization-limits.ts --skip-qa --skip-pdf
 *   node --import tsx --expose-gc scripts/randomization-limits.ts --only=block,scaling
 *
 * Results go to .benchmark-results/randomization/ (git-ignored).
 */

import fs from "fs";
import os from "os";
import path from "path";
import { performance } from "perf_hooks";
import {
  MONTE_CARLO_SIMULATION_VERSION,
  MT19937_BLOCK_ALGORITHM_ID,
  MT19937_MINIMIZATION_ALGORITHM_ID,
  RANDOMIZATION_RESOURCE_LIMITS,
  buildImmutableArtifact,
  createSimulationRunner,
  enumerateStratumIntersections,
  generateBlockSchedule,
  generateMinimizationSchedule,
  prepareRandomizationExport,
  validateRandomizationPlan,
  verifyArtifact,
  type BlockRandomizationRequest,
  type MinimizationRandomizationRequest,
  type RandomizationArtifact,
  type RandomizationExportGate,
  type RandomizationRequest,
  type StratificationFactorSpec,
} from "../lib/randomization";
import {
  prepareRandomizationPdf,
  prepareRandomizationWorkbook,
} from "../lib/randomization/export-documents";

const LIMITS = RANDOMIZATION_RESOURCE_LIMITS;
const OUT_DIR = path.resolve(
  process.cwd(),
  ".benchmark-results",
  "randomization"
);

const GATE: RandomizationExportGate = {
  lifecycle: "promoted",
  disclosure: "full",
  fullDisclosureAcknowledged: true,
  useNoticeAcknowledged: true,
};

const STUDY = {
  protocolId: "SYN-LIMITS",
  studyName: "Synthetic limits study",
  phase: "Phase III Trial",
};

const PROVENANCE = {
  studyId: "study-limits",
  studyVersionId: "v1",
  studyDesignId: "d1",
  workspaceRevisionId: "r1",
  usdmSha256: "0".repeat(64),
};

interface Measurement {
  readonly workload: string;
  readonly step: string;
  readonly outcome: "passed" | "failed" | "refused";
  readonly ms: number;
  /** Heap still in use after a forced collection: what the step retains. */
  readonly retainedHeapMb: number;
  /** Highest resident set size of the whole process so far. */
  readonly peakRssMb: number;
  readonly detail: string;
}

const measurements: Measurement[] = [];
let SKIP_PDF = false;
const ONLY = process.argv
  .find((arg) => arg.startsWith("--only="))
  ?.slice("--only=".length);

const mb = (bytes: number) => Math.round((bytes / 1024 / 1024) * 10) / 10;

function collect() {
  (globalThis as { gc?: () => void }).gc?.();
}

/** Retained heap after a collection, and the process's peak RSS so far. */
function memoryAfter() {
  collect();
  return {
    retainedHeapMb: mb(process.memoryUsage().heapUsed),
    peakRssMb: mb(process.resourceUsage().maxRSS * 1024),
  };
}

async function measure<T>(
  workload: string,
  step: string,
  run: () => T | Promise<T>,
  describe: (value: T) => {
    outcome?: Measurement["outcome"];
    detail: string;
  }
): Promise<T | undefined> {
  collect();
  const start = performance.now();
  try {
    const value = await run();
    const ms = performance.now() - start;
    const memory = memoryAfter();
    const { outcome = "passed", detail } = describe(value);
    measurements.push({
      workload,
      step,
      outcome,
      ms: Math.round(ms),
      ...memory,
      detail,
    });
    console.log(
      `${workload} | ${step} | ${outcome} | ${Math.round(ms)} ms | retained heap ${memory.retainedHeapMb} MB | peak RSS ${memory.peakRssMb} MB | ${detail}`
    );
    return value;
  } catch (error) {
    const ms = performance.now() - start;
    const detail = error instanceof Error ? error.message : String(error);
    measurements.push({
      workload,
      step,
      outcome: "failed",
      ms: Math.round(ms),
      ...memoryAfter(),
      detail,
    });
    console.log(`${workload} | ${step} | failed | ${detail}`);
    return undefined;
  }
}

/** Binary factors whose product is `2 ** count` stratum intersections. */
function binaryFactors(count: number): StratificationFactorSpec[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `f${i + 1}`,
    code: `F${i + 1}`,
    label: `Factor ${i + 1}`,
    levels: [
      { id: `f${i + 1}-1`, code: "L1", label: "Level 1" },
      { id: `f${i + 1}-2`, code: "L2", label: "Level 2" },
    ],
  }));
}

function sites(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    id: `site-${i + 1}`,
    code: `S${String(i + 1).padStart(3, "0")}`,
    label: `Site ${i + 1}`,
    recruitmentWeight: 1,
  }));
}

function arms(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    id: `arm-${i + 1}`,
    code: `A${i + 1}`,
    label: `Arm ${i + 1}`,
    allocationRatio: 1,
  }));
}

const FACTOR_COUNT = Math.log2(LIMITS.maxIntersections);

/**
 * Block plan at the row and intersection limits: 4 arms, 256 sites, 12
 * binary factors (4,096 intersections) and 100,000 rows split across the
 * intersections by proportional caps.
 */
function blockAtLimits(): BlockRandomizationRequest {
  const factors = binaryFactors(FACTOR_COUNT);
  return {
    contractVersion: 1,
    planSchemaVersion: 1,
    id: "plan-limits-block",
    name: "Synthetic block plan at the limits",
    provenance: PROVENANCE,
    method: "BLOCK",
    algorithmId: MT19937_BLOCK_ALGORITHM_ID,
    arms: arms(4),
    sites: sites(LIMITS.maxSites),
    factors,
    seed: { value: "LimitsBlock2026", source: "custom" },
    subjectIdMask: { pattern: "{SITE}-{SEQ:6}" },
    enrollmentTarget: LIMITS.maxRows,
    caps: {
      strategy: "proportional",
      capScope: "study-wide",
      totalEnrollment: LIMITS.maxRows,
      factorLevelPercentages: Object.fromEntries(
        factors.map((factor) => [
          factor.id,
          { [factor.levels[0].id]: 50, [factor.levels[1].id]: 50 },
        ])
      ),
    },
    blockSettings: {
      defaultRule: { mode: "random-pool", sizes: [4, 8] },
      trackingScope: "per-intersection",
      allowPartialFinalBlock: true,
    },
  } as BlockRandomizationRequest;
}

/** Minimization plan with 4 arms and `rows` subjects. */
function minimizationPlan(
  rows: number,
  siteCount: number,
  factorCount: number
): MinimizationRandomizationRequest {
  return {
    contractVersion: 1,
    planSchemaVersion: 1,
    id: "plan-limits-min",
    name: "Synthetic minimization plan at the limits",
    provenance: PROVENANCE,
    method: "MINIMIZATION",
    algorithmId: MT19937_MINIMIZATION_ALGORITHM_ID,
    arms: arms(4),
    sites: sites(siteCount),
    factors: binaryFactors(factorCount),
    seed: { value: "LimitsMin2026", source: "custom" },
    subjectIdMask: { pattern: "{SITE}-{SEQ:6}" },
    enrollmentTarget: rows,
    caps: {
      strategy: "marginal",
      capScope: "study-wide",
      levelCaps: [],
      totalEnrollment: rows,
    },
    minimizationSettings: {
      virtualCohortSize: rows,
      biasedCoinProbability: 0.8,
    },
  };
}

function artifactOf(
  request: RandomizationRequest,
  generated: { reducedRatios: readonly number[]; rows: readonly unknown[] }
): RandomizationArtifact {
  return buildImmutableArtifact({
    request,
    reducedRatios: generated.reducedRatios,
    rows: generated.rows,
    now: () => new Date("2026-12-08T00:00:00.000Z"),
  } as Parameters<typeof buildImmutableArtifact>[0]);
}

async function scheduleWorkload(
  name: string,
  request: RandomizationRequest
): Promise<void> {
  const generated = await measure(
    name,
    "generate",
    () =>
      request.method === "BLOCK"
        ? generateBlockSchedule(request as BlockRandomizationRequest)
        : generateMinimizationSchedule(
            request as MinimizationRandomizationRequest
          ),
    (result) =>
      result.ok
        ? { detail: `${result.rows.length} rows` }
        : {
            outcome: "failed",
            detail: result.findings.map((f) => f.code).join(", "),
          }
  );
  if (!generated || !generated.ok) return;

  const artifact = await measure(
    name,
    "build artifact and digest",
    () => artifactOf(request, generated),
    (value) => ({ detail: `digest ${value.digest.hex.slice(0, 12)}` })
  );
  if (!artifact) return;

  let file: string | undefined;
  for (const kind of ["csv", "allocation-json"] as const) {
    await measure(
      name,
      `export ${kind}`,
      () =>
        prepareRandomizationExport(kind, {
          artifact,
          study: STUDY,
          gate: GATE,
        }),
      (result) => {
        if (!result.allowed) return { outcome: "refused", detail: result.code };
        if (kind === "allocation-json") file = result.content;
        return { detail: `${mb(Buffer.byteLength(result.content))} MB` };
      }
    );
  }

  // Verify the allocation JSON file exactly as a user downloads it.
  if (file) {
    const text = file;
    const bytes = Buffer.byteLength(text);
    const perRow = bytes / generated.rows.length;
    await measure(
      name,
      "verify the download at the default import limit",
      () => verifyArtifact(text),
      (report) => ({
        outcome: report.outcome === "verified" ? "passed" : "refused",
        detail: `${report.outcome}; ${Math.round(perRow)} bytes per row, so about ${Math.floor(
          LIMITS.maxImportBytes / perRow
        )} rows fit in ${mb(LIMITS.maxImportBytes)} MB`,
      })
    );
    await measure(
      name,
      "verify the download with the import limit raised to fit",
      () =>
        verifyArtifact(text, {
          limits: { ...LIMITS, maxImportBytes: bytes + 1 },
        }),
      (report) => ({
        outcome: report.outcome === "verified" ? "passed" : "failed",
        detail: `${report.outcome}, ${report.rowCount} rows`,
      })
    );
  }

  await measure(
    name,
    "export workbook (xlsx)",
    () => prepareRandomizationWorkbook({ artifact, study: STUDY, gate: GATE }),
    (result) =>
      result.allowed
        ? { detail: `${mb(result.content.byteLength)} MB` }
        : { outcome: "refused", detail: result.code }
  );
  if (SKIP_PDF) return;
  await measure(
    name,
    "export PDF report",
    () => prepareRandomizationPdf({ artifact, study: STUDY, gate: GATE }),
    (result) =>
      result.allowed
        ? { detail: `${mb(result.content.byteLength)} MB` }
        : { outcome: "refused", detail: result.code }
  );
}

async function preflightWorkload(): Promise<void> {
  const over = {
    ...minimizationPlan(LIMITS.maxRows, 2, 1),
    enrollmentTarget: LIMITS.maxRows + 1,
  };
  await measure(
    "preflight",
    `refuse ${LIMITS.maxRows + 1} rows`,
    () => validateRandomizationPlan(over),
    (result) => ({
      outcome: result.ok ? "failed" : "refused",
      detail: result.findings
        .filter((f) => f.code === "RESOURCE_LIMIT_EXCEEDED")
        .map((f) => f.fieldPath)
        .join(", "),
    })
  );
  const wide = {
    ...minimizationPlan(100, 2, 1),
    factors: binaryFactors(FACTOR_COUNT + 1),
  };
  await measure(
    "preflight",
    `refuse ${2 ** (FACTOR_COUNT + 1)} intersections`,
    () => validateRandomizationPlan(wide),
    (result) => ({
      outcome: result.ok ? "failed" : "refused",
      detail: result.findings
        .filter((f) => f.code === "RESOURCE_LIMIT_EXCEEDED")
        .map((f) => f.fieldPath)
        .join(", "),
    })
  );
  await measure(
    "preflight",
    `enumerate ${LIMITS.maxIntersections} intersections`,
    () => enumerateStratumIntersections(binaryFactors(FACTOR_COUNT)),
    (list) => ({ detail: `${list.length} intersections` })
  );
}

/** QA plan shape: small, so the aggregate-row limit is reachable in minutes. */
const QA_SITES = 2;
const QA_FACTORS = 1;

/**
 * Minimization cost per subject as the number of stratum intersections
 * grows. Each subject scans every open intersection at every site, so the
 * cost grows with sites x intersections; the row limit alone does not bound
 * the work.
 */
async function minimizationScaling(): Promise<void> {
  for (const siteCount of [2, LIMITS.maxSites]) {
    for (const factorCount of [1, 4, 8, FACTOR_COUNT]) {
      // Fewer subjects where each one costs seconds.
      const subjects = siteCount * 2 ** factorCount > 100_000 ? 10 : 200;
      const request = minimizationPlan(subjects, siteCount, factorCount);
      await measure(
        "minimization scaling",
        `${subjects} subjects, ${siteCount} sites, ${2 ** factorCount} intersections`,
        () => generateMinimizationSchedule(request),
        (result) => {
          if (!result.ok) {
            return {
              outcome: "failed",
              detail: result.findings.map((f) => f.code).join(", "),
            };
          }
          return { detail: `${result.rows.length} rows` };
        }
      );
      const last = measurements[measurements.length - 1];
      const perSubject = last.ms / subjects;
      console.log(
        `   ${perSubject.toFixed(2)} ms per subject; ${LIMITS.maxRows} rows would take about ${Math.round(
          (perSubject * LIMITS.maxRows) / 1000
        )} s`
      );
    }
  }
}

/**
 * Monte Carlo QA at the aggregate-row limit: 200 repetitions of a 50,000-row
 * minimization plan (10,000,000 rows) with 2 sites and one binary factor. The session yields after every
 * repetition, so the longest single step bounds how long a fallback cancel
 * waits.
 */
async function qaWorkload(): Promise<void> {
  const repetitions = LIMITS.maxSimulationRepetitions;
  const rows = Math.floor(LIMITS.maxSimulationAggregateRows / repetitions);
  const opened = createSimulationRunner({
    simulationVersion: MONTE_CARLO_SIMULATION_VERSION,
    masterSeed: "LimitsQa2026",
    repetitions,
    attritionPercent: 0,
    plan: minimizationPlan(rows, QA_SITES, QA_FACTORS),
  });
  if (!opened.ok) {
    measurements.push({
      workload: "qa",
      step: "open",
      outcome: "failed",
      ms: 0,
      retainedHeapMb: 0,
      peakRssMb: 0,
      detail: opened.findings.map((f) => f.code).join(", "),
    });
    return;
  }
  const { runner } = opened;
  let slowest = 0;
  const start = performance.now();
  for (;;) {
    const stepStart = performance.now();
    const done = runner.step(1);
    slowest = Math.max(slowest, performance.now() - stepStart);
    if (done) break;
  }
  const total = performance.now() - start;
  const report = runner.report();
  const memory = memoryAfter();
  measurements.push({
    workload: `qa (${repetitions} x ${rows} rows)`,
    step: "run all repetitions",
    outcome: report.succeeded === repetitions ? "passed" : "failed",
    ms: Math.round(total),
    ...memory,
    detail: `${report.succeeded} succeeded, slowest repetition ${Math.round(slowest)} ms`,
  });
  console.log(
    `qa | ${repetitions} x ${rows} | ${Math.round(total)} ms | slowest step ${Math.round(slowest)} ms | peak RSS ${memory.peakRssMb} MB`
  );

  // Cancelling part-way leaves no result and counts the rest as canceled.
  const again = createSimulationRunner({
    simulationVersion: MONTE_CARLO_SIMULATION_VERSION,
    masterSeed: "LimitsQa2026",
    repetitions,
    attritionPercent: 0,
    plan: minimizationPlan(rows, QA_SITES, QA_FACTORS),
  });
  if (again.ok) {
    again.runner.step(1);
    await measure(
      `qa (${repetitions} x ${rows} rows)`,
      "cancel after one repetition",
      () => {
        again.runner.cancel();
        return again.runner.report();
      },
      (report) => ({
        outcome: report.canceled === repetitions - 1 ? "passed" : "failed",
        detail: `${report.canceled} canceled`,
      })
    );
  }
}

async function main(): Promise<void> {
  const skipQa = process.argv.includes("--skip-qa");
  const skipPdf = process.argv.includes("--skip-pdf");
  SKIP_PDF = skipPdf;
  if (!(globalThis as { gc?: () => void }).gc) {
    console.warn("Run with --expose-gc for comparable heap figures.");
  }
  const run = (section: string) => !ONLY || ONLY.split(",").includes(section);
  if (run("preflight")) await preflightWorkload();
  if (run("block")) await scheduleWorkload("block at limits", blockAtLimits());
  if (run("minimization")) {
    await scheduleWorkload(
      "minimization, 100,000 rows, 256 sites, 16 intersections",
      minimizationPlan(LIMITS.maxRows, LIMITS.maxSites, 4)
    );
  }
  if (run("scaling")) await minimizationScaling();
  if (run("qa") && !skipQa) await qaWorkload();

  const environment = {
    measuredAt: new Date().toISOString(),
    node: process.version,
    platform: `${os.platform()} ${os.release()}`,
    cpu: os.cpus()[0]?.model ?? "unknown",
    cpuCount: os.cpus().length,
    totalMemoryMb: mb(os.totalmem()),
  };
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const file = path.join(
    OUT_DIR,
    `limits${ONLY ? `-${ONLY.replace(/,/g, "-")}` : ""}.json`
  );
  fs.writeFileSync(
    file,
    `${JSON.stringify({ environment, limits: LIMITS, measurements }, null, 2)}\n`
  );
  console.log(`\nEnvironment: ${JSON.stringify(environment)}`);
  console.log(`Wrote ${path.relative(process.cwd(), file)}`);
  if (measurements.some((m) => m.outcome === "failed")) process.exitCode = 1;
}

void main();
