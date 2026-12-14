import fs from "node:fs";
import path from "node:path";
import { logger } from "@/lib/logger";
import { SECRET_DETECTORS } from "./catalog";
import { isAllowlistedSecretValue } from "./allowlist";
import type {
  HistoryFinding,
  ScanFinding,
  ScannerSurface,
  SecretDetector,
} from "../types";

const DATABASE_URL_SCHEME_BEFORE_SEP =
  /(?:postgres|postgresql|mongodb(?:\+srv)?|redis|rediss|mysql)$/i;
const MAX_DATABASE_URL_SCHEME_LENGTH = "mongodb+srv".length;

function hasDatabaseUrlScheme(text: string): boolean {
  let idx = text.indexOf("://");
  while (idx !== -1) {
    const start =
      idx > MAX_DATABASE_URL_SCHEME_LENGTH
        ? idx - MAX_DATABASE_URL_SCHEME_LENGTH
        : 0;
    if (DATABASE_URL_SCHEME_BEFORE_SEP.test(text.slice(start, idx))) {
      return true;
    }
    idx = text.indexOf("://", idx + 3);
  }
  return false;
}

interface SubstringGuardSpec {
  readonly key: string;
  readonly matches: (text: string) => boolean;
}

const DATABASE_URL_GUARD: SubstringGuardSpec = {
  key: "://",
  matches: hasDatabaseUrlScheme,
};

const PEM_HEADER_GUARD: SubstringGuardSpec = {
  key: "-----",
  matches: (text) => text.includes("-----"),
};

const DETECTOR_SUBSTRING_GUARDS: Readonly<Record<string, SubstringGuardSpec>> =
  {
    "database-url-credentialed": DATABASE_URL_GUARD,
    "database-url-bare": DATABASE_URL_GUARD,
    "private-key-pem": PEM_HEADER_GUARD,
  };

interface CompiledDetectorPrefilter {
  readonly detector: SecretDetector;
  readonly prefilterRegex: RegExp;
  readonly substringGuard: SubstringGuardSpec | null;
  readonly bypassWholeText: boolean;
  readonly hasEndAnchor: boolean;
  readonly isCaseInsensitive: boolean;
}

interface GuardedPrefilterGroup {
  readonly guard: SubstringGuardSpec;
  readonly combinedRegex: RegExp;
  readonly entries: readonly CompiledDetectorPrefilter[];
}

interface CompiledSurface {
  readonly detectors: readonly SecretDetector[];
  readonly entries: readonly CompiledDetectorPrefilter[];
  readonly guardedGroups: readonly GuardedPrefilterGroup[];
  readonly unguardedCaseSensitive: RegExp | null;
  readonly unguardedCaseInsensitive: RegExp | null;
}

function analyzeLineAnchors(regex: RegExp): {
  readonly hasStartAnchor: boolean;
  readonly hasEndAnchor: boolean;
} {
  const source = regex.source;
  let hasStartAnchor = false;
  let hasEndAnchor = false;
  let escaped = false;
  let inCharClass = false;

  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      escaped = true;
      continue;
    }
    if (inCharClass) {
      if (ch === "]") inCharClass = false;
      continue;
    }
    if (ch === "[") {
      inCharClass = true;
      continue;
    }
    if (ch === "^") hasStartAnchor = true;
    else if (ch === "$") hasEndAnchor = true;
  }

  return { hasStartAnchor, hasEndAnchor };
}

function compileDetectorPrefilter(
  detector: SecretDetector,
  allowBuiltInGuard: boolean
): CompiledDetectorPrefilter {
  const flags = detector.regex.flags.replace(/[gy]/g, "");
  const prefilterRegex = new RegExp(detector.regex.source, flags);
  const { hasStartAnchor, hasEndAnchor } = analyzeLineAnchors(detector.regex);
  const bypassWholeText =
    !detector.regex.multiline && (hasStartAnchor || hasEndAnchor);

  return {
    detector,
    prefilterRegex,
    substringGuard: allowBuiltInGuard
      ? (DETECTOR_SUBSTRING_GUARDS[detector.id] ?? null)
      : null,
    bypassWholeText,
    hasEndAnchor,
    isCaseInsensitive: detector.regex.ignoreCase,
  };
}

function buildCombinedRegex(
  entries: readonly CompiledDetectorPrefilter[],
  flags: string
): RegExp | null {
  if (entries.length === 0) return null;
  if (entries.length === 1) return entries[0].prefilterRegex;
  return new RegExp(
    entries.map((entry) => `(?:${entry.detector.regex.source})`).join("|"),
    flags
  );
}

const COMPILED_DETECTOR_CACHE = new WeakMap<
  SecretDetector,
  CompiledDetectorPrefilter
>();

function getCompiledDetector(
  detector: SecretDetector
): CompiledDetectorPrefilter {
  let compiled = COMPILED_DETECTOR_CACHE.get(detector);
  if (!compiled) {
    compiled = compileDetectorPrefilter(detector, false);
    COMPILED_DETECTOR_CACHE.set(detector, compiled);
  }
  return compiled;
}

for (const detector of SECRET_DETECTORS) {
  COMPILED_DETECTOR_CACHE.set(
    detector,
    compileDetectorPrefilter(detector, true)
  );
}

function compileSurface(detectors: readonly SecretDetector[]): CompiledSurface {
  const entries = detectors.map((detector) => getCompiledDetector(detector));
  const groupedByGuard = new Map<
    string,
    { guard: SubstringGuardSpec; entries: CompiledDetectorPrefilter[] }
  >();
  const unguardedCS: CompiledDetectorPrefilter[] = [];
  const unguardedCI: CompiledDetectorPrefilter[] = [];

  for (const entry of entries) {
    if (entry.substringGuard !== null) {
      let bucket = groupedByGuard.get(entry.substringGuard.key);
      if (!bucket) {
        bucket = { guard: entry.substringGuard, entries: [] };
        groupedByGuard.set(entry.substringGuard.key, bucket);
      }
      bucket.entries.push(entry);
    } else if (entry.isCaseInsensitive) {
      unguardedCI.push(entry);
    } else {
      unguardedCS.push(entry);
    }
  }

  const guardedGroups: GuardedPrefilterGroup[] = [];
  for (const { guard, entries: groupEntries } of groupedByGuard.values()) {
    const groupFlags = groupEntries.some((entry) => entry.isCaseInsensitive)
      ? "i"
      : "";
    const combinedRegex = buildCombinedRegex(groupEntries, groupFlags);
    if (combinedRegex) {
      guardedGroups.push({
        guard,
        combinedRegex,
        entries: groupEntries,
      });
    }
  }

  return {
    detectors,
    entries,
    guardedGroups,
    unguardedCaseSensitive: buildCombinedRegex(unguardedCS, ""),
    unguardedCaseInsensitive: buildCombinedRegex(unguardedCI, "i"),
  };
}

const SURFACE_DETECTORS: Readonly<
  Record<ScannerSurface, readonly SecretDetector[]>
> = {
  contentGuard: Object.freeze(
    SECRET_DETECTORS.filter((detector) =>
      (detector.appliesTo as readonly ScannerSurface[]).includes("contentGuard")
    )
  ),
  historyAudit: Object.freeze(
    SECRET_DETECTORS.filter((detector) =>
      (detector.appliesTo as readonly ScannerSurface[]).includes("historyAudit")
    )
  ),
};

const COMPILED_SURFACES = new Map<readonly SecretDetector[], CompiledSurface>([
  [
    SURFACE_DETECTORS.contentGuard,
    compileSurface(SURFACE_DETECTORS.contentGuard),
  ],
  [
    SURFACE_DETECTORS.historyAudit,
    compileSurface(SURFACE_DETECTORS.historyAudit),
  ],
]);

function matchesWholeText(
  text: string,
  entry: CompiledDetectorPrefilter
): boolean {
  if (entry.bypassWholeText) return true;
  if (entry.hasEndAnchor && text.includes("\r")) return true;
  if (entry.substringGuard !== null && !entry.substringGuard.matches(text)) {
    return false;
  }
  return entry.prefilterRegex.test(text);
}

function prefilterDetectors(
  text: string,
  detectors: readonly SecretDetector[]
): readonly SecretDetector[] {
  if (detectors.length === 0) return [];

  const compiledSurface = COMPILED_SURFACES.get(detectors);
  if (compiledSurface) {
    let matchedGuards: Set<string> | null = null;
    for (const group of compiledSurface.guardedGroups) {
      if (group.guard.matches(text) && group.combinedRegex.test(text)) {
        if (!matchedGuards) matchedGuards = new Set<string>();
        matchedGuards.add(group.guard.key);
      }
    }

    const csMatched =
      compiledSurface.unguardedCaseSensitive !== null &&
      compiledSurface.unguardedCaseSensitive.test(text);
    const ciMatched =
      compiledSurface.unguardedCaseInsensitive !== null &&
      compiledSurface.unguardedCaseInsensitive.test(text);

    if (matchedGuards === null && !csMatched && !ciMatched) {
      return [];
    }

    const matched: SecretDetector[] = [];
    for (const entry of compiledSurface.entries) {
      if (entry.substringGuard !== null) {
        if (
          matchedGuards !== null &&
          matchedGuards.has(entry.substringGuard.key) &&
          entry.prefilterRegex.test(text)
        ) {
          matched.push(entry.detector);
        }
      } else if (entry.isCaseInsensitive) {
        if (ciMatched && entry.prefilterRegex.test(text)) {
          matched.push(entry.detector);
        }
      } else if (csMatched && entry.prefilterRegex.test(text)) {
        matched.push(entry.detector);
      }
    }
    return matched;
  }

  const matched: SecretDetector[] = [];
  for (const detector of detectors) {
    if (matchesWholeText(text, getCompiledDetector(detector))) {
      matched.push(detector);
    }
  }
  return matched;
}

/** Detectors whose `appliesTo` includes the given scanning surface. */
export function getDetectorsForSurface(
  surface: ScannerSurface
): readonly SecretDetector[] {
  return SURFACE_DETECTORS[surface];
}

function normalizeAllowlistPath(file: string): string {
  const posix = file.replaceAll("\\", "/");
  return path.isAbsolute(posix)
    ? path.relative(process.cwd(), file).replaceAll("\\", "/")
    : posix;
}

/**
 * Scans text against every `contentGuard`-surface detector, reporting at
 * most one finding per line (the first detector to match), mirroring the
 * behavior DX Doctor and the pre-commit guard have always relied on.
 *
 * `file` identifies the source for allowlist purposes (and is echoed back
 * on the returned finding); it may be an absolute path, in which case it is
 * normalized relative to `process.cwd()` before allowlist lookups.
 */
export function scanText(
  text: string,
  file = "",
  detectors: readonly SecretDetector[] = SURFACE_DETECTORS.contentGuard
): ScanFinding[] {
  const activeDetectors = prefilterDetectors(text, detectors);
  if (activeDetectors.length === 0) return [];

  const findings: ScanFinding[] = [];
  const allowlistFile = normalizeAllowlistPath(file);
  const lines = text.split(/\r?\n/);

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    for (const detector of activeDetectors) {
      detector.regex.lastIndex = 0;
      const matches = line.match(detector.regex);
      if (!matches) continue;
      // A line yields at most one verdict: once any detector matches, stop
      // checking the rest even if this match turns out to be allowlisted.
      // Otherwise a broader detector (e.g. the bare-URL pattern) could
      // re-fire on the same credentialed URL a stricter detector just
      // cleared, since it matches a different substring of the same line.
      if (
        matches.some((value) => !isAllowlistedSecretValue(value, allowlistFile))
      ) {
        findings.push({
          detectorId: detector.id,
          category: detector.description,
          file,
          line: index + 1,
        });
      }
      break;
    }
  }

  return findings;
}

/** Reads `filePath` and scans it with {@link scanText}. */
export function scanFile(
  filePath: string,
  reportedFile = filePath
): ScanFinding[] {
  try {
    if (!fs.existsSync(filePath)) return [];
    if (!fs.statSync(filePath).isFile()) return [];
    const content = fs.readFileSync(filePath, "utf-8");
    return scanText(content, reportedFile);
  } catch (error) {
    logger.error(`Error scanning file ${filePath}:`, error);
    return [];
  }
}

/**
 * Scans a single snapshot of file content (a working-tree file, or a file
 * as it existed at a specific commit) against every match of every given
 * detector, reporting every occurrence rather than one-per-line. Defaults
 * to the full `historyAudit`-surface detector set; callers auditing a
 * pickaxe candidate for one specific detector should narrow it explicitly
 * so an unrelated pre-existing match elsewhere in the file isn't
 * re-reported against every commit that merely touches the file.
 */
export function scanHistorySnapshot(
  content: string,
  candidate: { readonly commit: string; readonly file: string },
  detectors: readonly SecretDetector[] = SURFACE_DETECTORS.historyAudit
): HistoryFinding[] {
  const activeDetectors = prefilterDetectors(content, detectors);
  if (activeDetectors.length === 0) return [];

  const findings: HistoryFinding[] = [];
  const allowlistFile = normalizeAllowlistPath(candidate.file);
  const lines = content.split(/\r?\n/);

  for (const [index, line] of lines.entries()) {
    for (const detector of activeDetectors) {
      detector.regex.lastIndex = 0;
      for (const match of line.matchAll(detector.regex)) {
        if (isAllowlistedSecretValue(match[0], allowlistFile)) continue;
        findings.push({
          detectorId: detector.id,
          category: detector.description,
          file: candidate.file,
          line: index + 1,
          commit: candidate.commit,
        });
      }
    }
  }

  return findings;
}
