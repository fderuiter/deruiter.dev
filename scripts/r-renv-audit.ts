#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { colors } from "../lib/dx/utils";
import {
  WARN_THRESHOLD_DAYS,
  loadIgnoreList,
  matchAdvisoryRule,
  type Advisory,
  type ParsedIgnoreRule,
  type Severity,
} from "./security-audit";

export const DEFAULT_RENV_LOCK_RELATIVE_PATH = "scripts/r/renv.lock";
export const DEFAULT_OSV_API_BASE_URL = "https://api.osv.dev/v1";
export const DEFAULT_OSV_TIMEOUT_MS = 15_000;
export const DEFAULT_OSV_BATCH_SIZE = 500;

/**
 * Minimum supported R minor series for `scripts/r/win-ratio-reference.R` and
 * `scripts/r/renv.lock`. Earlier series (3.x, 4.0, 4.1, 4.2) are EOL.
 */
export const MIN_SUPPORTED_R_MAJOR = 4;
export const MIN_SUPPORTED_R_MINOR = 3;

/**
 * Explicit end-of-life dates (UTC ISO YYYY-MM-DD) per R minor release line.
 * R 4.3 is tracked to Ubuntu 24.04 LTS (noble) standard security maintenance
 * (2029-05-31), where `r-base-core 4.3.3` receives security backports.
 */
export const R_MINOR_EOL_DATES: Readonly<Record<string, string>> = {
  "4.0": "2022-04-22",
  "4.1": "2023-04-21",
  "4.2": "2024-04-24",
  "4.3": "2029-05-31",
  "4.4": "2027-04-30",
  "4.5": "2028-04-30",
  "4.6": "2029-04-30",
};

const R_VERSION_PATTERN = /^(\d+)\.(\d+)\.(\d+)$/;
const R_PACKAGE_VERSION_PATTERN = /^[0-9]+([.-][0-9]+)*$/;
const MD5_HEX_PATTERN = /^[0-9a-f]{32}$/i;

export interface RenvPackageEntry {
  readonly name: string;
  readonly version: string;
  readonly source: string;
  readonly repository: string;
  readonly hash: string;
}

export interface RVersionSupportStatus {
  readonly version: string;
  readonly supported: boolean;
  readonly eolDate?: string;
  readonly reason?: string;
}

export interface RenvLockValidationResult {
  readonly valid: boolean;
  readonly rVersion: string | null;
  readonly rSupport: RVersionSupportStatus | null;
  readonly packages: readonly RenvPackageEntry[];
  readonly errors: readonly string[];
}

export interface OsvBatchVulnSummary {
  readonly id: string;
  readonly modified?: string;
  readonly summary?: string;
  readonly details?: string;
  readonly aliases?: readonly string[];
  readonly severity?: ReadonlyArray<{
    readonly type?: string;
    readonly score?: string;
  }>;
  readonly database_specific?: {
    readonly severity?: string;
  };
  readonly references?: ReadonlyArray<{
    readonly type?: string;
    readonly url?: string;
  }>;
}

export interface OsvPackageFinding {
  readonly packageName: string;
  readonly packageVersion: string;
  readonly id: string;
  readonly aliases: readonly string[];
  readonly summary: string;
  readonly severity: Severity;
  readonly url: string;
  readonly advisory: Advisory;
}

export interface RenvAuditOptions {
  readonly lockfilePath?: string;
  readonly schemaOnly?: boolean;
  readonly now?: Date;
  readonly failOnWarning?: boolean;
  readonly warnThresholdDays?: number;
  readonly timeoutMs?: number;
  readonly batchSize?: number;
  readonly osvApiBaseUrl?: string;
  readonly fetchImpl?: typeof fetch;
  readonly ignoreRules?: ParsedIgnoreRule[];
  readonly throwOnError?: boolean;
  readonly quiet?: boolean;
}

export interface RenvAuditResult {
  readonly ok: boolean;
  readonly schemaOnly: boolean;
  readonly rVersion: string | null;
  readonly packageCount: number;
  readonly validationErrors: readonly string[];
  readonly unhandledFindings: readonly OsvPackageFinding[];
  readonly ignoredFindings: ReadonlyArray<{
    readonly finding: OsvPackageFinding;
    readonly rule: ParsedIgnoreRule;
  }>;
  readonly error?: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Checks whether an R version string (`X.Y.Z`) is within a supported non-EOL
 * release window at `now`.
 */
export function checkRVersionSupport(
  version: string,
  now: Date = new Date()
): RVersionSupportStatus {
  const match = R_VERSION_PATTERN.exec(version.trim());
  if (!match) {
    return {
      version,
      supported: false,
      reason: `Malformed R.Version "${version}". Expected semantic version X.Y.Z (e.g. 4.3.3).`,
    };
  }

  const major = Number(match[1]);
  const minor = Number(match[2]);
  const minorKey = `${major}.${minor}`;
  const eolDate = R_MINOR_EOL_DATES[minorKey];

  if (
    major < MIN_SUPPORTED_R_MAJOR ||
    (major === MIN_SUPPORTED_R_MAJOR && minor < MIN_SUPPORTED_R_MINOR)
  ) {
    return {
      version,
      supported: false,
      eolDate,
      reason: eolDate
        ? `R ${version} (${minorKey}.x) reached end-of-life on ${eolDate} and is unsupported (minimum required: ${MIN_SUPPORTED_R_MAJOR}.${MIN_SUPPORTED_R_MINOR}.0).`
        : `R ${version} is end-of-life and unsupported (minimum required: ${MIN_SUPPORTED_R_MAJOR}.${MIN_SUPPORTED_R_MINOR}.0).`,
    };
  }

  if (eolDate) {
    const eolCutoffMs = Date.parse(`${eolDate}T23:59:59Z`);
    if (!Number.isNaN(eolCutoffMs) && now.getTime() > eolCutoffMs) {
      return {
        version,
        supported: false,
        eolDate,
        reason: `R ${version} (${minorKey}.x) reached end-of-life on ${eolDate}. Upgrade scripts/r/renv.lock to a supported R release.`,
      };
    }
  }

  return {
    version,
    supported: true,
    eolDate,
  };
}

/**
 * Validates the parsed JSON structure of `scripts/r/renv.lock`:
 * - `R.Version` must be a valid supported non-EOL `X.Y.Z` string.
 * - `R.Repositories` (if present) must declare a CRAN HTTPS repository.
 * - Every package in `Packages` must have `Source === "Repository"`,
 *   `Repository === "CRAN"`, matching `Package` key, valid `Version`, and a
 *   32-character hexadecimal MD5 `Hash`.
 */
export function validateRenvLockfile(
  lockData: unknown,
  now: Date = new Date()
): RenvLockValidationResult {
  const errors: string[] = [];
  const packages: RenvPackageEntry[] = [];

  if (!isPlainObject(lockData)) {
    return {
      valid: false,
      rVersion: null,
      rSupport: null,
      packages: [],
      errors: ["renv.lock root must be a JSON object."],
    };
  }

  const rSection = lockData.R;
  let rVersion: string | null = null;
  let rSupport: RVersionSupportStatus | null = null;

  if (!isPlainObject(rSection)) {
    errors.push('renv.lock is missing a valid "R" object section.');
  } else {
    if (
      typeof rSection.Version !== "string" ||
      rSection.Version.trim().length === 0
    ) {
      errors.push('renv.lock is missing a valid "R.Version" string.');
    } else {
      rVersion = rSection.Version.trim();
      rSupport = checkRVersionSupport(rVersion, now);
      if (!rSupport.supported) {
        errors.push(rSupport.reason ?? `Unsupported R version: ${rVersion}`);
      }
    }

    if (rSection.Repositories !== undefined) {
      if (!Array.isArray(rSection.Repositories)) {
        errors.push('renv.lock "R.Repositories" must be an array.');
      } else {
        const hasHttpsCran = rSection.Repositories.some(
          (repo) =>
            isPlainObject(repo) &&
            repo.Name === "CRAN" &&
            typeof repo.URL === "string" &&
            repo.URL.startsWith("https://")
        );
        if (!hasHttpsCran) {
          errors.push(
            'renv.lock "R.Repositories" must include a CRAN entry using an https:// URL.'
          );
        }
      }
    }
  }

  const packagesSection = lockData.Packages;
  if (!isPlainObject(packagesSection)) {
    errors.push('renv.lock is missing a valid "Packages" object section.');
  } else {
    const entries = Object.entries(packagesSection);
    if (entries.length === 0) {
      errors.push('renv.lock "Packages" must contain at least one package.');
    }

    for (const [key, rawPkg] of entries) {
      if (!isPlainObject(rawPkg)) {
        errors.push(`Package entry "${key}" must be an object.`);
        continue;
      }

      const pkgName =
        typeof rawPkg.Package === "string" ? rawPkg.Package.trim() : "";
      const pkgVersion =
        typeof rawPkg.Version === "string" ? rawPkg.Version.trim() : "";
      const pkgSource =
        typeof rawPkg.Source === "string" ? rawPkg.Source.trim() : "";
      const pkgRepo =
        typeof rawPkg.Repository === "string" ? rawPkg.Repository.trim() : "";
      const pkgHash = typeof rawPkg.Hash === "string" ? rawPkg.Hash.trim() : "";

      if (!pkgName) {
        errors.push(`Package "${key}" is missing a valid "Package" name.`);
      } else if (pkgName !== key) {
        errors.push(
          `Package key "${key}" does not match Package field "${pkgName}".`
        );
      }

      if (!pkgVersion || !R_PACKAGE_VERSION_PATTERN.test(pkgVersion)) {
        errors.push(
          `Package "${key}" has an invalid or missing Version ("${pkgVersion}").`
        );
      }

      if (pkgSource !== "Repository") {
        errors.push(
          `Package "${key}" has disallowed Source "${pkgSource || "missing"}". Only CRAN Repository packages are permitted.`
        );
      }

      if (pkgRepo !== "CRAN") {
        errors.push(
          `Package "${key}" has disallowed Repository "${pkgRepo || "missing"}". Only CRAN packages are permitted.`
        );
      }

      if (!pkgHash || !MD5_HEX_PATTERN.test(pkgHash)) {
        errors.push(
          `Package "${key}" has a missing or malformed MD5 Hash ("${pkgHash}"). Expected 32 hex characters.`
        );
      }

      if (
        pkgName &&
        pkgName === key &&
        pkgVersion &&
        R_PACKAGE_VERSION_PATTERN.test(pkgVersion) &&
        pkgSource === "Repository" &&
        pkgRepo === "CRAN" &&
        MD5_HEX_PATTERN.test(pkgHash)
      ) {
        packages.push({
          name: pkgName,
          version: pkgVersion,
          source: pkgSource,
          repository: pkgRepo,
          hash: pkgHash,
        });
      }
    }
  }

  return {
    valid: errors.length === 0,
    rVersion,
    rSupport,
    packages,
    errors,
  };
}

function normalizeOsvSeverity(vuln: OsvBatchVulnSummary): Severity {
  const dbSev = vuln.database_specific?.severity?.trim().toLowerCase();
  if (dbSev === "critical") return "critical";
  if (dbSev === "high") return "high";
  if (dbSev === "moderate" || dbSev === "medium") return "moderate";
  // Fail closed: treat unspecified OSV severity as high so unrated advisories
  // cannot bypass moderate/high ignore policies.
  return "high";
}

function extractOsvUrl(vuln: OsvBatchVulnSummary): string {
  const advisoryRef = vuln.references?.find(
    (ref) =>
      typeof ref.url === "string" &&
      ref.url.startsWith("https://") &&
      (ref.type === "ADVISORY" || ref.type === "WEB")
  );
  if (advisoryRef?.url) return advisoryRef.url;
  const anyRef = vuln.references?.find(
    (ref) => typeof ref.url === "string" && ref.url.startsWith("https://")
  );
  if (anyRef?.url) return anyRef.url;
  return `https://osv.dev/vulnerability/${encodeURIComponent(vuln.id)}`;
}

async function fetchOsvVulnerabilityDetails(
  id: string,
  osvApiBaseUrl: string,
  timeoutMs: number,
  fetchImpl: typeof fetch
): Promise<OsvBatchVulnSummary | null> {
  try {
    const response = await fetchImpl(
      `${osvApiBaseUrl}/vulns/${encodeURIComponent(id)}`,
      {
        method: "GET",
        headers: {
          Accept: "application/json",
          "User-Agent": "deruiter.dev-r-renv-audit",
        },
        signal: AbortSignal.timeout(timeoutMs),
      }
    );
    if (!response.ok) {
      return null;
    }
    const body: unknown = await response.json();
    if (isPlainObject(body) && typeof body.id === "string") {
      return body as unknown as OsvBatchVulnSummary;
    }
    return null;
  } catch {
    return null;
  }
}

function toOsvPackageFinding(
  pkg: RenvPackageEntry,
  vuln: OsvBatchVulnSummary
): OsvPackageFinding {
  const aliases = Array.isArray(vuln.aliases)
    ? vuln.aliases.filter(
        (a): a is string => typeof a === "string" && a.trim().length > 0
      )
    : [];
  const severity = normalizeOsvSeverity(vuln);
  const url = extractOsvUrl(vuln);
  const summary =
    typeof vuln.summary === "string" && vuln.summary.trim().length > 0
      ? vuln.summary.trim()
      : vuln.id;

  const advisory: Advisory & { id: string[] } = {
    source: vuln.id,
    id: [vuln.id, ...aliases],
    name: pkg.name,
    dependency: pkg.name,
    title: summary,
    url,
    severity,
    range: pkg.version,
  };

  return {
    packageName: pkg.name,
    packageVersion: pkg.version,
    id: vuln.id,
    aliases,
    summary,
    severity,
    url,
    advisory,
  };
}

/**
 * Queries the OSV batch API (`POST /v1/querybatch`) for the `CRAN` ecosystem.
 * Fails closed by throwing on non-200 HTTP responses, timeouts, network errors,
 * or malformed/mismatched batch responses.
 */
export async function queryOsvCranBatch(
  packages: readonly RenvPackageEntry[],
  options: {
    readonly osvApiBaseUrl?: string;
    readonly timeoutMs?: number;
    readonly batchSize?: number;
    readonly fetchImpl?: typeof fetch;
  } = {}
): Promise<OsvPackageFinding[]> {
  if (packages.length === 0) {
    return [];
  }

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    throw new Error("Global fetch is unavailable; cannot query OSV API.");
  }

  const osvApiBaseUrl = (
    options.osvApiBaseUrl ?? DEFAULT_OSV_API_BASE_URL
  ).replace(/\/$/, "");
  const timeoutMs = options.timeoutMs ?? DEFAULT_OSV_TIMEOUT_MS;
  const batchSize = Math.max(1, options.batchSize ?? DEFAULT_OSV_BATCH_SIZE);

  const findings: OsvPackageFinding[] = [];
  const detailCache = new Map<string, OsvBatchVulnSummary | null>();

  for (let offset = 0; offset < packages.length; offset += batchSize) {
    const chunk = packages.slice(offset, offset + batchSize);
    const payload = {
      queries: chunk.map((pkg) => ({
        package: { name: pkg.name, ecosystem: "CRAN" },
        version: pkg.version,
      })),
    };

    let response: Response;
    try {
      response = await fetchImpl(`${osvApiBaseUrl}/querybatch`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "User-Agent": "deruiter.dev-r-renv-audit",
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(`OSV querybatch request failed: ${reason}`);
    }

    if (!response.ok) {
      throw new Error(
        `OSV querybatch API returned HTTP ${response.status} ${response.statusText || ""}`.trim()
      );
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(`OSV querybatch returned invalid JSON: ${reason}`);
    }

    if (
      !isPlainObject(body) ||
      !Array.isArray(body.results) ||
      body.results.length !== chunk.length
    ) {
      throw new Error(
        `OSV querybatch returned malformed results (expected ${chunk.length} entries).`
      );
    }

    for (let i = 0; i < chunk.length; i++) {
      const pkg = chunk[i];
      const entry: unknown = body.results[i];
      if (!isPlainObject(entry)) {
        throw new Error(
          `OSV querybatch result at index ${offset + i} for package "${pkg.name}" is not an object.`
        );
      }

      if (entry.vulns === undefined) continue;
      if (!Array.isArray(entry.vulns)) {
        throw new Error(
          `OSV querybatch vulns field for package "${pkg.name}" is not an array.`
        );
      }

      for (const rawVuln of entry.vulns) {
        if (
          !isPlainObject(rawVuln) ||
          typeof rawVuln.id !== "string" ||
          !rawVuln.id.trim()
        ) {
          throw new Error(
            `OSV querybatch returned a malformed vulnerability entry for package "${pkg.name}".`
          );
        }

        let vuln = rawVuln as unknown as OsvBatchVulnSummary;
        const needsEnrichment =
          vuln.summary === undefined &&
          vuln.aliases === undefined &&
          vuln.database_specific === undefined;

        if (needsEnrichment) {
          if (!detailCache.has(vuln.id)) {
            const enriched = await fetchOsvVulnerabilityDetails(
              vuln.id,
              osvApiBaseUrl,
              timeoutMs,
              fetchImpl
            );
            detailCache.set(vuln.id, enriched);
          }
          const enriched = detailCache.get(vuln.id);
          if (enriched) {
            vuln = enriched;
          }
        }

        findings.push(toOsvPackageFinding(pkg, vuln));
      }
    }
  }

  return findings;
}

function parseCliArgs(argv: readonly string[]): {
  schemaOnly: boolean;
  failOnWarning: boolean;
  lockfilePath?: string;
  timeoutMs?: number;
} {
  let schemaOnly = false;
  let failOnWarning = false;
  let lockfilePath: string | undefined;
  let timeoutMs: number | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--schema-only") {
      schemaOnly = true;
    } else if (arg === "--fail-on-warning") {
      failOnWarning = true;
    } else if (arg.startsWith("--lockfile=")) {
      lockfilePath = arg.slice("--lockfile=".length);
    } else if (arg === "--lockfile" && i + 1 < argv.length) {
      lockfilePath = argv[++i];
    } else if (arg.startsWith("--timeout-ms=")) {
      const parsed = Number(arg.slice("--timeout-ms=".length));
      if (Number.isFinite(parsed) && parsed > 0) timeoutMs = parsed;
    } else if (arg === "--timeout-ms" && i + 1 < argv.length) {
      const parsed = Number(argv[++i]);
      if (Number.isFinite(parsed) && parsed > 0) timeoutMs = parsed;
    }
  }

  return { schemaOnly, failOnWarning, lockfilePath, timeoutMs };
}

function writeStepSummary(result: RenvAuditResult): void {
  const summaryFile = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryFile) return;

  const lines: string[] = [
    "## R renv.lock CRAN Security Audit",
    "",
    `- **Mode:** ${result.schemaOnly ? "schema-only (offline)" : "full (schema + OSV CRAN batch)"}`,
    `- **R Version:** ${result.rVersion ?? "unknown"}`,
    `- **Packages Audited:** ${result.packageCount}`,
    `- **Status:** ${result.ok ? "Passed" : "Failed"}`,
    "",
  ];

  if (result.validationErrors.length > 0) {
    lines.push("### Lockfile Validation Errors", "");
    for (const err of result.validationErrors) {
      lines.push(`- ${err}`);
    }
    lines.push("");
  }

  if (result.error) {
    lines.push(
      "### Audit Execution Error",
      "",
      `\`\`\`\n${result.error}\n\`\`\``,
      ""
    );
  }

  if (result.unhandledFindings.length > 0) {
    lines.push(
      "### Unhandled CRAN Advisories",
      "",
      "| Package | Version | Advisory ID | Severity | Summary | Link |",
      "| --- | --- | --- | --- | --- | --- |"
    );
    for (const finding of result.unhandledFindings) {
      lines.push(
        `| \`${finding.packageName}\` | \`${finding.packageVersion}\` | \`${finding.id}\` | ${finding.severity.toUpperCase()} | ${finding.summary} | [OSV](${finding.url}) |`
      );
    }
    lines.push("");
  }

  try {
    fs.appendFileSync(summaryFile, `${lines.join("\n")}\n`, "utf8");
  } catch {
    // Non-fatal: stdout/stderr already carry the full diagnostic.
  }
}

export async function runRenvAudit(
  options: RenvAuditOptions = {}
): Promise<RenvAuditResult> {
  const log = options.quiet ? () => {} : console.log;
  const warn = options.quiet ? () => {} : console.warn;
  const errorLog = options.quiet ? () => {} : console.error;

  const schemaOnly = options.schemaOnly ?? false;
  const lockfilePath =
    options.lockfilePath ??
    path.resolve(process.cwd(), DEFAULT_RENV_LOCK_RELATIVE_PATH);
  const now = options.now ?? new Date();
  const warnThresholdDays = options.warnThresholdDays ?? WARN_THRESHOLD_DAYS;
  const failOnWarning = options.failOnWarning ?? false;

  log(
    `${colors.bold}${colors.cyan}R renv.lock CRAN Security Audit${colors.reset} (${schemaOnly ? "schema-only" : "OSV batch"})`
  );

  if (!fs.existsSync(lockfilePath)) {
    const message = `Lockfile not found at ${lockfilePath}.`;
    errorLog(`${colors.brightRed}FAIL: ${message}${colors.reset}`);
    const result: RenvAuditResult = {
      ok: false,
      schemaOnly,
      rVersion: null,
      packageCount: 0,
      validationErrors: [message],
      unhandledFindings: [],
      ignoredFindings: [],
      error: message,
    };
    writeStepSummary(result);
    if (options.throwOnError) throw new Error(message);
    return result;
  }

  let parsedLock: unknown;
  try {
    parsedLock = JSON.parse(fs.readFileSync(lockfilePath, "utf8"));
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    const message = `Failed to parse ${lockfilePath} as JSON: ${reason}`;
    errorLog(`${colors.brightRed}FAIL: ${message}${colors.reset}`);
    const result: RenvAuditResult = {
      ok: false,
      schemaOnly,
      rVersion: null,
      packageCount: 0,
      validationErrors: [message],
      unhandledFindings: [],
      ignoredFindings: [],
      error: message,
    };
    writeStepSummary(result);
    if (options.throwOnError) throw new Error(message);
    return result;
  }

  const validation = validateRenvLockfile(parsedLock, now);
  if (!validation.valid) {
    for (const err of validation.errors) {
      errorLog(`${colors.brightRed}FAIL: ${err}${colors.reset}`);
    }
    const result: RenvAuditResult = {
      ok: false,
      schemaOnly,
      rVersion: validation.rVersion,
      packageCount: validation.packages.length,
      validationErrors: validation.errors,
      unhandledFindings: [],
      ignoredFindings: [],
    };
    writeStepSummary(result);
    if (options.throwOnError) {
      throw new Error(
        `renv.lock validation failed: ${validation.errors.join("; ")}`
      );
    }
    return result;
  }

  if (schemaOnly) {
    log(
      `${colors.brightGreen}PASS: Validated R ${validation.rVersion} and ${validation.packages.length} CRAN packages (offline schema-only mode).${colors.reset}`
    );
    const result: RenvAuditResult = {
      ok: true,
      schemaOnly: true,
      rVersion: validation.rVersion,
      packageCount: validation.packages.length,
      validationErrors: [],
      unhandledFindings: [],
      ignoredFindings: [],
    };
    writeStepSummary(result);
    return result;
  }

  const ignoreRules =
    options.ignoreRules ?? loadIgnoreList(now, warnThresholdDays);

  let findings: OsvPackageFinding[];
  try {
    findings = await queryOsvCranBatch(validation.packages, {
      osvApiBaseUrl: options.osvApiBaseUrl,
      timeoutMs: options.timeoutMs,
      batchSize: options.batchSize,
      fetchImpl: options.fetchImpl,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    errorLog(
      `${colors.brightRed}FAIL (fail-closed): ${message}${colors.reset}`
    );
    const result: RenvAuditResult = {
      ok: false,
      schemaOnly: false,
      rVersion: validation.rVersion,
      packageCount: validation.packages.length,
      validationErrors: [],
      unhandledFindings: [],
      ignoredFindings: [],
      error: message,
    };
    writeStepSummary(result);
    if (options.throwOnError) throw new Error(message);
    return result;
  }

  const unhandledFindings: OsvPackageFinding[] = [];
  const ignoredFindings: Array<{
    finding: OsvPackageFinding;
    rule: ParsedIgnoreRule;
  }> = [];
  let warningFailure = false;

  for (const finding of findings) {
    const matchedRule = ignoreRules.find((rule) =>
      matchAdvisoryRule(rule, finding.advisory, finding.packageName)
    );
    if (matchedRule) {
      ignoredFindings.push({ finding, rule: matchedRule });
      if (matchedRule.isApproachingExpiration) {
        warn(
          `${colors.brightYellow}WARNING: Override for ${finding.packageName} / ${finding.id} expires in ${matchedRule.remainingDays} days (${matchedRule.expiresAt}).${colors.reset}`
        );
        if (failOnWarning) {
          warningFailure = true;
        }
      } else {
        log(
          `${colors.gray}INFO: Overriding ${finding.packageName}@${finding.packageVersion} / ${finding.id} via ${matchedRule.advisory} (expires ${matchedRule.expiresAt}).${colors.reset}`
        );
      }
    } else {
      unhandledFindings.push(finding);
    }
  }

  if (unhandledFindings.length > 0) {
    errorLog(
      `${colors.brightRed}${colors.bold}FAIL: Found ${unhandledFindings.length} unhandled CRAN vulnerability advisory(ies):${colors.reset}`
    );
    for (const finding of unhandledFindings) {
      errorLog(
        `  - ${finding.packageName}@${finding.packageVersion}: ${finding.id} (${finding.severity.toUpperCase()}) - ${finding.summary} (${finding.url})`
      );
    }
  }

  const ok = unhandledFindings.length === 0 && !warningFailure;
  const result: RenvAuditResult = {
    ok,
    schemaOnly: false,
    rVersion: validation.rVersion,
    packageCount: validation.packages.length,
    validationErrors: [],
    unhandledFindings,
    ignoredFindings,
  };

  writeStepSummary(result);

  if (!ok) {
    if (options.throwOnError) {
      throw new Error(
        warningFailure
          ? "R renv.lock audit failed due to expiring ignore rule (--fail-on-warning)."
          : `R renv.lock audit failed with ${unhandledFindings.length} unhandled CRAN advisory(ies).`
      );
    }
    return result;
  }

  log(
    `${colors.brightGreen}PASS: R ${validation.rVersion} and ${validation.packages.length} CRAN packages passed OSV audit (${ignoredFindings.length} waived).${colors.reset}`
  );
  return result;
}

if (
  typeof process.env.VITEST === "undefined" &&
  (require.main === module ||
    (process.argv[1] && process.argv[1].includes("r-renv-audit")))
) {
  const cli = parseCliArgs(process.argv.slice(2));
  void runRenvAudit({
    schemaOnly: cli.schemaOnly,
    failOnWarning: cli.failOnWarning,
    lockfilePath: cli.lockfilePath,
    timeoutMs: cli.timeoutMs,
  }).then((result) => {
    process.exit(result.ok ? 0 : 1);
  });
}
