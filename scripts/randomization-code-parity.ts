/**
 * Code export parity runner (tickets #4013, #4014, RND-CODE-010,
 * RND-CODE-011).
 *
 * For every language, every mode that language offers and every reference
 * plan in `RANDOMIZATION_PARITY_PROFILES`, this builds the code package,
 * unpacks it into a temporary folder and runs its companion tests with a
 * real runtime. It prints one machine-readable JSON report.
 *
 * A result is `match` only when the runtime ran and the companion test
 * reported success. A runtime that isn't configured or can't be started
 * gives `unexecuted`, never a pass, so a missing licensed runtime can't
 * qualify SAS or Stata. The run exits with status 1 on any `mismatch`, and
 * with `--require` it also exits 1 when a named language went unexecuted.
 *
 * Runtimes come from the environment and nothing is committed or fetched:
 * `RANDOMIZATION_PARITY_PYTHON` (default `python3`),
 * `RANDOMIZATION_PARITY_RSCRIPT` (default `Rscript`),
 * `RANDOMIZATION_PARITY_SAS` and `RANDOMIZATION_PARITY_STATA` (no default;
 * the SAS and Stata executables of a licensed install).
 *
 * Usage: `npx tsx scripts/randomization-code-parity.ts [--out report.json]
 * [--languages python,r] [--require python,r]`
 */

import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";
import {
  RANDOMIZATION_CODE_CAPABILITIES,
  RANDOMIZATION_CODE_LANGUAGES,
  RANDOMIZATION_CONTRACT_VERSION,
  buildImmutableArtifact,
  generateBlockSchedule,
  type RandomizationArtifact,
  type RandomizationCodeLanguage,
  type RandomizationCodeMode,
} from "../lib/randomization";
import {
  DYNAMIC_PYTHON_COMPANION_FILE,
  DYNAMIC_R_COMPANION_FILE,
  RANDOMIZATION_CODE_GENERATOR_VERSION,
  RANDOMIZATION_DYNAMIC_GENERATOR_VERSION,
  RANDOMIZATION_PARITY_PROFILES,
  prepareRandomizationCodePackage,
} from "../lib/randomization/code-generation";

/** The outcome of one companion test run. */
export type ParityStatus = "match" | "mismatch" | "unexecuted";

/** One language, mode and profile. */
export interface ParityResult {
  readonly language: RandomizationCodeLanguage;
  readonly mode: Exclude<RandomizationCodeMode, "both">;
  readonly profile: string;
  readonly rows: number;
  readonly status: ParityStatus;
  /** The command that ran, or why nothing ran. */
  readonly detail: string;
}

/** The machine-readable report. */
export interface ParityReport {
  readonly reportVersion: 1;
  readonly generatedAtIso: string;
  readonly contractVersion: number;
  readonly staticGeneratorVersion: number;
  readonly dynamicGeneratorVersion: number;
  readonly runtimes: Readonly<
    Record<
      RandomizationCodeLanguage,
      { readonly executable: string | null; readonly version: string | null }
    >
  >;
  readonly results: readonly ParityResult[];
  readonly summary: Readonly<Record<ParityStatus, number>>;
}

/** How to run each language's companion tests. */
interface Runtime {
  readonly executable: string | null;
  readonly versionArgs: readonly string[];
  readonly run: (
    executable: string,
    file: string,
    directory: string
  ) => { readonly ok: boolean; readonly detail: string };
}

const STRICT_ENV = { ...process.env, LANG: "C", LC_ALL: "C" };

function spawnOk(
  executable: string,
  args: readonly string[],
  directory: string,
  marker: RegExp
): { ok: boolean; detail: string } {
  const result = spawnSync(executable, [...args], {
    cwd: directory,
    encoding: "utf8",
    env: STRICT_ENV,
  });
  const command = [path.basename(executable), ...args].join(" ");
  if (result.error)
    return { ok: false, detail: `${command}: ${result.error.message}` };
  const ok = result.status === 0 && marker.test(result.stdout);
  return { ok, detail: `${command} exited ${result.status}` };
}

function logOk(
  executable: string,
  args: readonly string[],
  directory: string,
  log: string,
  pass: RegExp,
  fail: RegExp
): { ok: boolean; detail: string } {
  const result = spawnSync(executable, [...args], {
    cwd: directory,
    encoding: "utf8",
  });
  const command = [path.basename(executable), ...args].join(" ");
  if (result.error)
    return { ok: false, detail: `${command}: ${result.error.message}` };
  const file = path.join(directory, log);
  const text = existsSync(file) ? readFileSync(file, "utf8") : "";
  const ok = pass.test(text) && !fail.test(text);
  return { ok, detail: `${command} exited ${result.status}, log ${log}` };
}

function runtimes(): Record<RandomizationCodeLanguage, Runtime> {
  const env = process.env;
  return {
    python: {
      executable: env.RANDOMIZATION_PARITY_PYTHON || "python3",
      versionArgs: ["--version"],
      run: (exe, file, dir) => spawnOk(exe, ["-I", file], dir, /^OK: /m),
    },
    r: {
      executable: env.RANDOMIZATION_PARITY_RSCRIPT || "Rscript",
      versionArgs: ["--version"],
      run: (exe, file, dir) => spawnOk(exe, [file], dir, /^OK: /m),
    },
    sas: {
      executable: env.RANDOMIZATION_PARITY_SAS || null,
      versionArgs: ["-nodms", "-version"],
      run: (exe, file, dir) => {
        const log = file.replace(/\.sas$/, ".log");
        return logOk(
          exe,
          ["-encoding", "utf8", "-nodms", "-sysin", file, "-log", log],
          dir,
          log,
          /NOTE: randomization_schedule matches test_data\.csv\./,
          /^ERROR/m
        );
      },
    },
    stata: {
      executable: env.RANDOMIZATION_PARITY_STATA || null,
      versionArgs: ["-q", "-b", "about"],
      run: (exe, file, dir) =>
        logOk(
          exe,
          ["-q", "-b", "do", file],
          dir,
          file.replace(/\.do$/, ".log"),
          /OK: rows match test_data\.csv/,
          /^r\(\d+\);/m
        ),
    },
  };
}

function versionOf(runtime: Runtime): string | null {
  if (!runtime.executable) return null;
  const result = spawnSync(runtime.executable, [...runtime.versionArgs], {
    encoding: "utf8",
  });
  if (result.error || result.status !== 0) return null;
  return (result.stdout || result.stderr).trim().split("\n")[0] || "unknown";
}

function artifactOf(
  plan: ReturnType<(typeof RANDOMIZATION_PARITY_PROFILES)[number]["plan"]>
): RandomizationArtifact {
  const generated = generateBlockSchedule(plan);
  if (!generated.ok) {
    throw new Error(`Reference plan ${plan.id} did not generate.`);
  }
  return buildImmutableArtifact({
    request: plan,
    reducedRatios: generated.reducedRatios,
    rows: generated.rows,
    now: () => new Date("2026-11-29T00:00:00.000Z"),
  });
}

const GATE = {
  lifecycle: "promoted",
  disclosure: "full",
  fullDisclosureAcknowledged: true,
  useNoticeAcknowledged: true,
} as const;

const STUDY = { protocolId: "PARITY", studyName: "Parity", phase: "Phase II" };

const DYNAMIC_COMPANIONS: Partial<Record<RandomizationCodeLanguage, string>> = {
  python: DYNAMIC_PYTHON_COMPANION_FILE,
  r: DYNAMIC_R_COMPANION_FILE,
};

/** Runs every language, mode and profile, and returns the report. */
export async function runRandomizationCodeParity(
  options: { readonly languages?: readonly RandomizationCodeLanguage[] } = {}
): Promise<ParityReport> {
  const languages = options.languages ?? RANDOMIZATION_CODE_LANGUAGES;
  const all = runtimes();
  const versions = Object.fromEntries(
    RANDOMIZATION_CODE_LANGUAGES.map((language) => [
      language,
      languages.includes(language)
        ? {
            executable: all[language].executable,
            version: versionOf(all[language]),
          }
        : { executable: null, version: null },
    ])
  ) as ParityReport["runtimes"];
  const results: ParityResult[] = [];
  for (const language of languages) {
    const runtime = all[language];
    const cap = RANDOMIZATION_CODE_CAPABILITIES[language];
    const modes: Exclude<RandomizationCodeMode, "both">[] = [
      "static",
      ...(cap.modes.dynamic.available ? (["dynamic"] as const) : []),
    ];
    for (const mode of modes) {
      for (const profile of RANDOMIZATION_PARITY_PROFILES) {
        const artifact = artifactOf(profile.plan());
        const base = {
          language,
          mode,
          profile: profile.id,
          rows: artifact.rows.length,
        };
        const version = versions[language].version;
        if (!runtime.executable || !version) {
          results.push({
            ...base,
            status: "unexecuted",
            detail: runtime.executable
              ? `${runtime.executable} could not be started`
              : `no ${language} runtime configured`,
          });
          continue;
        }
        const prepared = await prepareRandomizationCodePackage({
          artifact,
          study: STUDY,
          gate: GATE,
          language,
          mode,
        });
        if (!prepared.allowed) {
          results.push({ ...base, status: "mismatch", detail: prepared.code });
          continue;
        }
        const directory = mkdtempSync(
          path.join(tmpdir(), `rnd-parity-${language}-`)
        );
        try {
          const zip = await JSZip.loadAsync(prepared.content);
          for (const name of Object.keys(zip.files)) {
            writeFileSync(
              path.join(directory, name),
              await zip.file(name)!.async("uint8array")
            );
          }
          const companion =
            mode === "dynamic"
              ? DYNAMIC_COMPANIONS[language]!
              : cap.companionFile;
          const outcome = runtime.run(runtime.executable, companion, directory);
          results.push({
            ...base,
            status: outcome.ok ? "match" : "mismatch",
            detail: outcome.detail,
          });
        } finally {
          rmSync(directory, { recursive: true, force: true });
        }
      }
    }
  }
  const summary = { match: 0, mismatch: 0, unexecuted: 0 };
  for (const result of results) summary[result.status] += 1;
  return {
    reportVersion: 1,
    generatedAtIso: new Date().toISOString(),
    contractVersion: RANDOMIZATION_CONTRACT_VERSION,
    staticGeneratorVersion: RANDOMIZATION_CODE_GENERATOR_VERSION,
    dynamicGeneratorVersion: RANDOMIZATION_DYNAMIC_GENERATOR_VERSION,
    runtimes: versions,
    results,
    summary,
  };
}

function listArg(
  args: readonly string[],
  flag: string
): RandomizationCodeLanguage[] | undefined {
  const index = args.indexOf(flag);
  if (index < 0) return undefined;
  const values = (args[index + 1] ?? "").split(",").filter(Boolean);
  for (const value of values) {
    if (!(RANDOMIZATION_CODE_LANGUAGES as readonly string[]).includes(value)) {
      throw new Error(`Unknown language "${value}".`);
    }
  }
  return values as RandomizationCodeLanguage[];
}

async function main(args: readonly string[]): Promise<number> {
  const languages = listArg(args, "--languages");
  const required = listArg(args, "--require") ?? [];
  const report = await runRandomizationCodeParity({ languages });
  const json = `${JSON.stringify(report, null, 2)}\n`;
  const out = args.indexOf("--out");
  if (out >= 0 && args[out + 1]) writeFileSync(args[out + 1], json);
  else process.stdout.write(json);
  const missing = report.results.filter(
    (r) => r.status === "unexecuted" && required.includes(r.language)
  );
  return report.summary.mismatch > 0 || missing.length > 0 ? 1 : 0;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exit(1);
    }
  );
}
