#!/usr/bin/env tsx
/**
 * Re-audits the npm overrides in package.json (#3671).
 *
 * For each pin, a scratch copy of package.json and package-lock.json drops
 * that pin, regenerates the lockfile with `npm install --package-lock-only`
 * and runs `npm audit --package-lock-only`. The result is compared with the
 * committed tree per installed copy, not per package: an advisory already
 * waived for one copy of a package says nothing about a second copy the
 * removal would add.
 *
 * - `needed`: removing it adds a vulnerable copy. Keep it.
 * - `no-effect`: removing it adds no vulnerable copy and installs the pinned
 *   package at the same places and versions. It does nothing, so drop it.
 * - `no-new-advisory`: removing it adds no vulnerable copy but installs other
 *   versions. Drop it, unless it is `documented`.
 * - `documented`: as `no-new-advisory`, but its SECURITY.md row says removing
 *   it adds "no new advisories" and gives the reason it stays (the jsdom pin
 *   is one). SECURITY.md is the one place that reason lives.
 *
 * It reads the registry and writes only into temporary folders, never the
 * checkout. Without `--check`, it reports and does not fail:
 * `.github/workflows/scheduled-security-audit.yml` (`overrides-audit` job) runs it monthly and opens an issue
 * when a pin can go. With `--check`, it exits `1` when any pin is removable
 * (`no-effect`, `no-new-advisory`) or errored (`error`).
 *
 * Usage: tsx scripts/overrides-audit.ts [--check] [--summary <file>] [--json <file>]
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

type Overrides = Record<string, string | Record<string, string>>;

/** One pin: a global one names the package, a scoped one its parent too. */
export interface OverridePin {
  /** `qs`, or `parent > child` for a scoped pin, as SECURITY.md names it. */
  readonly label: string;
  /** The parent of a scoped pin. */
  readonly parent?: string;
  /** The package the pin sets. */
  readonly name: string;
  /** The range or alias it sets. */
  readonly range: string;
}

/** What the audit found for one pin. */
export interface PinResult {
  readonly pin: OverridePin;
  readonly status:
    "needed" | "no-effect" | "no-new-advisory" | "documented" | "error";
  /** Vulnerable copies the removal adds, as `GHSA-id severity at path`. */
  readonly addedAdvisories: readonly string[];
  /** Distinct versions of the pinned package with and without the pin. */
  readonly versionsWith: readonly string[];
  readonly versionsWithout: readonly string[];
  /** Why the scratch install failed, for `error`. */
  readonly error?: string;
}

/** Every pin in an overrides block, in its order. */
export function listPins(overrides: Overrides): OverridePin[] {
  return Object.entries(overrides).flatMap(([key, value]) =>
    typeof value === "string"
      ? [{ label: key, name: key, range: value }]
      : Object.entries(value).map(([child, range]) => ({
          label: `${key} > ${child}`,
          parent: key,
          name: child,
          range,
        }))
  );
}

/** The overrides block with one pin removed, and an emptied parent dropped. */
export function withoutPin(overrides: Overrides, pin: OverridePin): Overrides {
  const next: Overrides = structuredClone(overrides);
  if (pin.parent === undefined) {
    delete next[pin.name];
    return next;
  }
  const scoped = { ...(next[pin.parent] as Record<string, string>) };
  delete scoped[pin.name];
  if (Object.keys(scoped).length === 0) delete next[pin.parent];
  else next[pin.parent] = scoped;
  return next;
}

interface LockShape {
  readonly packages?: Record<string, { readonly version?: string }>;
}

/** Every installed copy of a package in a lockfile, as `path@version`, sorted. */
export function placements(lock: LockShape, name: string): string[] {
  return Object.entries(lock.packages ?? {})
    .filter(
      ([key, entry]) =>
        key.split("node_modules/").at(-1) === name && Boolean(entry.version)
    )
    .map(([key, entry]) => `${key}@${entry.version}`)
    .sort();
}

/** The distinct versions among placements, sorted, for the report. */
export function versionsOf(placed: readonly string[]): string[] {
  return [
    ...new Set(placed.map((item) => item.slice(item.lastIndexOf("@") + 1))),
  ].sort();
}

interface AuditVia {
  readonly name?: string;
  readonly url?: string;
  readonly severity?: string;
}

export interface AuditShape {
  readonly vulnerabilities: Record<
    string,
    {
      readonly via?: readonly (string | AuditVia)[];
      readonly nodes?: readonly string[];
    }
  >;
}

export interface AuditCommandResult {
  readonly stdout: string;
  readonly stderr?: string;
  readonly status: number | null;
  readonly signal?: NodeJS.Signals | null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function lastNonEmptyLine(text: string | undefined): string | undefined {
  return text
    ?.split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .at(-1);
}

function extractAuditErrorDetail(
  payload: Record<string, unknown>,
  stderr?: string
): string {
  const err = payload.error;
  if (isPlainObject(err)) {
    if (typeof err.summary === "string" && err.summary.trim()) {
      return err.summary.trim().replace(/\s+/g, " ");
    }
  }
  if (typeof payload.message === "string" && payload.message.trim()) {
    return payload.message.trim().replace(/\s+/g, " ");
  }
  if (isPlainObject(err)) {
    if (typeof err.detail === "string" && err.detail.trim()) {
      return err.detail.trim().replace(/\s+/g, " ");
    }
    if (typeof err.code === "string" && err.code.trim()) {
      return err.code.trim();
    }
  }
  if (typeof err === "string" && err.trim()) {
    return err.trim().replace(/\s+/g, " ");
  }
  return lastNonEmptyLine(stderr) ?? "unknown npm audit error";
}

function validateAuditPayload(payload: unknown, stderr?: string): AuditShape {
  if (!isPlainObject(payload)) {
    throw new Error("npm audit returned a non-object JSON payload");
  }
  if ("error" in payload) {
    throw new Error(
      `npm audit failed: ${extractAuditErrorDetail(payload, stderr)}`
    );
  }
  if (!isPlainObject(payload.vulnerabilities)) {
    const detail = lastNonEmptyLine(stderr);
    throw new Error(
      detail
        ? `npm audit report missing valid vulnerabilities object: ${detail}`
        : "npm audit report missing valid vulnerabilities object"
    );
  }
  return payload as unknown as AuditShape;
}

/**
 * Parses and validates an `npm audit --package-lock-only --json` run.
 * Fails closed on signals, malformed JSON, error payloads, missing
 * `vulnerabilities`, or non-zero exit codes other than `1` with at least one
 * reported vulnerability.
 */
export function parseAuditReport(result: AuditCommandResult): AuditShape {
  if (result.signal) {
    const detail = lastNonEmptyLine(result.stderr);
    throw new Error(
      detail
        ? `npm audit terminated by signal ${result.signal}: ${detail}`
        : `npm audit terminated by signal ${result.signal}`
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(result.stdout);
  } catch (error) {
    const detail = lastNonEmptyLine(result.stderr) ?? (error as Error).message;
    throw new Error(`npm audit returned invalid JSON: ${detail}`);
  }

  const report = validateAuditPayload(parsed, result.stderr);
  const vulnerabilityCount = Object.keys(report.vulnerabilities).length;

  if (
    result.status !== 0 &&
    (result.status !== 1 || vulnerabilityCount === 0)
  ) {
    const detail = lastNonEmptyLine(result.stderr);
    const reason =
      result.status === 1
        ? "exited 1 with empty vulnerabilities"
        : `exited with status ${String(result.status)}`;
    throw new Error(
      detail ? `npm audit ${reason}: ${detail}` : `npm audit ${reason}`
    );
  }

  return report;
}

/**
 * Every vulnerable copy an `npm audit --json` report names, as
 * `GHSA-id severity at path`. Only a package's own advisories count; one it
 * reaches through a dependency belongs to that dependency's copies.
 */
export function advisories(audit: AuditShape): string[] {
  const validated = validateAuditPayload(audit);
  const found = new Set<string>();
  for (const [name, entry] of Object.entries(validated.vulnerabilities)) {
    for (const via of entry.via ?? []) {
      if (typeof via !== "object" || via.name !== name) continue;
      const id = via.url?.split("/").pop() ?? "unknown";
      for (const node of entry.nodes ?? [`node_modules/${name}`]) {
        found.add(`${id} ${via.severity ?? "?"} at ${node}`);
      }
    }
  }
  return [...found].sort();
}

/**
 * The pins SECURITY.md keeps for a reason that is not a vulnerability: rows
 * of its "npm Package Overrides" table whose "Effect of removing it" begins
 * "no new advisories".
 */
export function documentedPins(security: string): Set<string> {
  const section = security.split("## npm Package Overrides")[1] ?? "";
  const pins = new Set<string>();
  for (const line of section.split("\n")) {
    const cells = line.split("|").map((cell) => cell.trim());
    const label = /^`(.+)`$/.exec(cells[1] ?? "")?.[1];
    if (label && /^no new advisories/i.test(cells[5] ?? "")) pins.add(label);
  }
  return pins;
}

/** Sorts a pin by what its removal changes. */
export function classifyPin(
  baseline: readonly string[],
  without: readonly string[],
  placedWith: readonly string[],
  placedWithout: readonly string[]
): Exclude<PinResult["status"], "error" | "documented"> {
  const known = new Set(baseline);
  if (without.some((advisory) => !known.has(advisory))) return "needed";
  const same =
    placedWith.length === placedWithout.length &&
    placedWith.every((item, index) => item === placedWithout[index]);
  return same ? "no-effect" : "no-new-advisory";
}

const STATUS_TEXT: Record<PinResult["status"], string> = {
  needed: "needed",
  "no-effect": "**drop: no effect**",
  "no-new-advisory": "**review: no new advisory**",
  documented: "kept: reason in SECURITY.md",
  error: "**error**",
};

/** Pins the audit says could go. */
export function removable(results: readonly PinResult[]): PinResult[] {
  return results.filter(
    (result) =>
      result.status === "no-effect" || result.status === "no-new-advisory"
  );
}

/** The Markdown report: one row per pin, and what to do. */
export function renderSummary(results: readonly PinResult[]): string {
  const rows = results.map((result) => {
    const cells = [
      `\`${result.pin.label}\``,
      `\`${result.pin.range}\``,
      STATUS_TEXT[result.status],
      result.status === "error"
        ? (result.error ?? "")
        : result.versionsWithout.join(", ") || "not in the tree",
      result.addedAdvisories.join("; ") || "none",
    ].map((cell) => cell.replaceAll("|", "\\|"));
    return `| ${cells.join(" | ")} |`;
  });
  return [
    "# npm overrides re-audit",
    "",
    `${results.length} pins checked; ${removable(results).length} could go. A pin is dropped only when removing it adds no vulnerable copy and SECURITY.md states no other reason to keep it.`,
    "",
    "| Override | Pinned to | Result | Versions without the pin | Vulnerable copies its removal adds |",
    "| --- | --- | --- | --- | --- |",
    ...rows,
    "",
  ].join("\n");
}

function npm(cwd: string, args: readonly string[]): string {
  return execFileSync("npm", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function scratchCopy(root: string, overrides: Overrides): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "overrides-audit-"));
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, "package.json"), "utf8")
  );
  fs.writeFileSync(
    path.join(dir, "package.json"),
    `${JSON.stringify({ ...pkg, overrides }, null, 2)}\n`
  );
  for (const file of ["package-lock.json", ".npmrc"]) {
    const source = path.join(root, file);
    if (fs.existsSync(source)) fs.copyFileSync(source, path.join(dir, file));
  }
  return dir;
}

function auditIn(dir: string): string[] {
  const result = spawnSync("npm", ["audit", "--package-lock-only", "--json"], {
    cwd: dir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 20 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  return advisories(
    parseAuditReport({
      stdout: result.stdout ?? "",
      stderr: result.stderr ?? "",
      status: result.status,
      signal: result.signal,
    })
  );
}

/** Runs the re-audit against the checkout at `root`. */
export function auditOverrides(root: string): PinResult[] {
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, "package.json"), "utf8")
  );
  const overrides: Overrides = pkg.overrides ?? {};
  const committedLock: LockShape = JSON.parse(
    fs.readFileSync(path.join(root, "package-lock.json"), "utf8")
  );
  const baseDir = scratchCopy(root, overrides);
  let baseline: string[];
  try {
    baseline = auditIn(baseDir);
  } finally {
    fs.rmSync(baseDir, { recursive: true, force: true });
  }
  const known = new Set(baseline);
  const securityFile = path.join(root, "SECURITY.md");
  const documented = documentedPins(
    fs.existsSync(securityFile) ? fs.readFileSync(securityFile, "utf8") : ""
  );
  return listPins(overrides).map((pin): PinResult => {
    const placedWith = placements(committedLock, pin.name);
    const dir = scratchCopy(root, withoutPin(overrides, pin));
    try {
      npm(dir, [
        "install",
        "--package-lock-only",
        "--ignore-scripts",
        "--no-audit",
        "--no-fund",
      ]);
      const without = auditIn(dir);
      const placedWithout = placements(
        JSON.parse(
          fs.readFileSync(path.join(dir, "package-lock.json"), "utf8")
        ),
        pin.name
      );
      const status = classifyPin(baseline, without, placedWith, placedWithout);
      return {
        pin,
        status:
          status === "no-new-advisory" && documented.has(pin.label)
            ? "documented"
            : status,
        addedAdvisories: without.filter((advisory) => !known.has(advisory)),
        versionsWith: versionsOf(placedWith),
        versionsWithout: versionsOf(placedWithout),
      };
    } catch (error) {
      const detail = String(
        (error as { stderr?: string }).stderr || (error as Error).message
      );
      return {
        pin,
        status: "error",
        addedAdvisories: [],
        versionsWith: versionsOf(placedWith),
        versionsWithout: [],
        error: detail.split("\n").filter(Boolean).at(-1),
      };
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}

export function main(
  argv: readonly string[],
  runAudit: (root: string) => readonly PinResult[] = auditOverrides
): number {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const check = argv.includes("--check");
  const allowRemovable = argv.includes("--allow-removable");
  const option = (name: string) => {
    const at = argv.indexOf(name);
    return at >= 0 ? argv[at + 1] : undefined;
  };
  const results = runAudit(root);
  const summary = renderSummary(results);
  const summaryFile = option("--summary");
  const jsonFile = option("--json");
  if (summaryFile) fs.writeFileSync(summaryFile, summary);
  if (jsonFile) {
    fs.writeFileSync(jsonFile, `${JSON.stringify(results, null, 2)}\n`);
  }
  console.log(summary);
  if (check) {
    if (results.some((result) => result.status === "error")) {
      return 1;
    }
    const removablePins = removable(results);
    if (removablePins.length > 0) {
      if (allowRemovable) {
        console.log(
          `overrides-audit: ${removablePins.length} pin(s) now removable (--allow-removable); drop from package.json and SECURITY.md in a follow-up.`
        );
        return 0;
      }
      return 1;
    }
  }
  return 0;
}

if (
  typeof process.env.VITEST === "undefined" &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = main(process.argv.slice(2));
}
