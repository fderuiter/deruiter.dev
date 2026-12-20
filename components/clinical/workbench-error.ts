/**
 * Shared plain-language error formatter for clinical workbenches.
 *
 * Maps raw browser, Web Worker, Trusted Types, module-loading, and JavaScript
 * runtime exceptions into concise copy so internal stack traces and raw
 * `Uncaught TypeError` / `TrustedScriptURL` strings never leak into visible
 * workbench UI, while preserving clean domain-level error sentences.
 */

const TRUSTED_TYPES_PATTERN =
  /trusted\s*types|trustedscripturl|trustedhtml|trustedscript|require-trusted-types-for/i;

const WORKER_STARTUP_PATTERN =
  /importscripts|workerglobalscope|failed to construct ['"]?worker|worker.*script|dedicatedworkerglobalscope/i;

const CHUNK_LOAD_PATTERN =
  /chunkloaderror|loading chunk|failed to fetch dynamically imported module|importing a module script failed/i;

const RAW_RUNTIME_PATTERN =
  /\b(?:uncaught\s+\w*error|typeerror|referenceerror|syntaxerror|rangeerror|urierror|evalerror|domexception|script error)\b|failed to execute ['"]|cannot read propert|is not a function|is not defined|https?:\/\/\S+|\bat\s+\S+\s*\(/i;

const DEFAULT_FALLBACK_MESSAGE =
  "Something went wrong while running this step. Select Retry to try again.";

interface FormatWorkbenchErrorOptions {
  /** Context-specific plain-language fallback used when raw internals are hidden. */
  readonly fallback?: string;
}

/**
 * Formats an unknown thrown value into concise, plain-language copy safe for
 * direct display inside clinical workbench alerts.
 */
export function formatWorkbenchError(
  error: unknown,
  options: FormatWorkbenchErrorOptions = {}
): string {
  const fallback = options.fallback ?? DEFAULT_FALLBACK_MESSAGE;
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "";

  const normalized = raw.trim();
  if (!normalized) {
    return fallback;
  }

  if (TRUSTED_TYPES_PATTERN.test(normalized)) {
    return "A browser security policy blocked the background engine. Select Retry to try again.";
  }

  if (WORKER_STARTUP_PATTERN.test(normalized)) {
    return "The background engine could not start in this browser tab. Select Retry to try again.";
  }

  if (CHUNK_LOAD_PATTERN.test(normalized)) {
    return "A required application module could not be loaded. Select Retry to try again.";
  }

  if (RAW_RUNTIME_PATTERN.test(normalized)) {
    return fallback;
  }

  // Keep clean domain messages concise and single-line (strip any accidental stack lines).
  const firstLine =
    normalized
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? "";

  if (!firstLine || firstLine.length > 240) {
    return fallback;
  }

  return firstLine;
}
