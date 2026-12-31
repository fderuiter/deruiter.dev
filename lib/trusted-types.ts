/**
 * Centralized client Trusted Types policies and sink wrappers.
 *
 * Kept free of runtime imports so it can bootstrap in `instrumentation-client.ts`
 * and `SerwistRegister.tsx` without pulling heavy modules into the root layout
 * initial bundle, and so `lib/security-headers.ts` can share the exact policy
 * allowlist with zero drift.
 *
 * Browsers without `window.trustedTypes` (such as Firefox and older Safari)
 * still run the same URL and markup validation and return plain strings so
 * callers behave consistently across engines.
 */

/** Minimal structural type for a browser `TrustedHTML` value. */
export interface TrustedHTMLValue {
  toString(): string;
}

/** Minimal structural type for a browser `TrustedScript` value. */
export interface TrustedScriptValue {
  toString(): string;
}

/** Minimal structural type for a browser `TrustedScriptURL` value. */
export interface TrustedScriptURLValue {
  toString(): string;
}

/** Minimal structural type for a browser `TrustedTypePolicy`. */
export interface TrustedTypePolicyLike {
  readonly name: string;
  createHTML?(input: string): TrustedHTMLValue;
  createScript?(input: string): TrustedScriptValue;
  createScriptURL?(input: string): TrustedScriptURLValue;
}

/** Minimal structural type for `window.trustedTypes`. */
export interface TrustedTypePolicyFactoryLike {
  createPolicy(
    policyName: string,
    policyOptions: {
      createHTML?: (input: string) => string;
      createScript?: (input: string) => string;
      createScriptURL?: (input: string) => string;
    }
  ): TrustedTypePolicyLike;
  isHTML?(value: unknown): value is TrustedHTMLValue;
  isScript?(value: unknown): value is TrustedScriptValue;
  isScriptURL?(value: unknown): value is TrustedScriptURLValue;
}

/** Named first-party Trusted Types policies registered by this application. */
export const TRUSTED_TYPES_POLICY_NAMES = {
  DEFAULT: "default",
  HTML: "portfolio-html",
  MERMAID: "portfolio-mermaid",
  SCRIPT_URL: "portfolio-script-url",
} as const;

/**
 * Exact `trusted-types` CSP allowlist shared between client policy registration
 * and `buildContentSecurityPolicy` in `lib/security-headers.ts`.
 */
export const TRUSTED_TYPES_ALLOWLIST = [
  TRUSTED_TYPES_POLICY_NAMES.DEFAULT,
  "nextjs#bundler",
  "dompurify",
  TRUSTED_TYPES_POLICY_NAMES.HTML,
  TRUSTED_TYPES_POLICY_NAMES.MERMAID,
  TRUSTED_TYPES_POLICY_NAMES.SCRIPT_URL,
  "'allow-duplicates'",
] as const;

const VERCEL_TELEMETRY_ORIGIN = "https://va.vercel-scripts.com";

const DEFAULT_SAME_ORIGIN_SCRIPT_PREFIXES = [
  "/_next/static/",
  "/_vercel/insights/",
  "/_vercel/speed-insights/",
] as const;

const DEFAULT_SAME_ORIGIN_SCRIPT_PATHS = new Set<string>([
  "/sw.js",
  "/scripts/theme-bootstrap.js",
]);

/**
 * Benign empty and global-object feature-detection probes used by third-party
 * bundles. All other `createScript` strings are rejected fail-closed.
 */
const ALLOWED_DEFAULT_SCRIPT_PROBES = new Set<string>(["", "return this"]);

let cachedDefaultPolicy: TrustedTypePolicyLike | null = null;
let cachedHtmlPolicy: TrustedTypePolicyLike | null = null;
let cachedMermaidPolicy: TrustedTypePolicyLike | null = null;
let cachedScriptUrlPolicy: TrustedTypePolicyLike | null = null;
let defaultPolicyInitialized = false;

function getTrustedTypesFactory(): TrustedTypePolicyFactoryLike | null {
  const candidate = (
    globalThis as unknown as { trustedTypes?: TrustedTypePolicyFactoryLike }
  ).trustedTypes;
  if (!candidate || typeof candidate.createPolicy !== "function") {
    return null;
  }
  return candidate;
}

function getBaseOrigin(): string {
  const location = (
    globalThis as unknown as { location?: { origin?: unknown } }
  ).location;
  if (
    location &&
    typeof location.origin === "string" &&
    location.origin !== "null" &&
    location.origin.length > 0
  ) {
    return location.origin;
  }
  return "https://deruiter.dev";
}

function parseHttpOrHttpsUrl(rawInput: string, baseOrigin: string): URL {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new TypeError("Trusted Types rejected an empty script URL.");
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed, baseOrigin);
  } catch {
    throw new TypeError(
      `Trusted Types rejected malformed script URL: ${rawInput}`
    );
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new TypeError(
      `Trusted Types rejected non-HTTP(S) script URL protocol: ${parsed.protocol}`
    );
  }
  return parsed;
}

/**
 * Validates that a script URL is same-origin HTTP(S) for first-party worker
 * and service worker sinks.
 */
function validateSameOriginScriptUrl(rawInput: string): string {
  const baseOrigin = getBaseOrigin();
  const parsed = parseHttpOrHttpsUrl(rawInput, baseOrigin);
  if (parsed.origin !== baseOrigin) {
    throw new TypeError(
      `Trusted Types rejected cross-origin script URL: ${parsed.origin}`
    );
  }
  // Preserve leading-slash relative paths so callers and tests observing
  // relative paths like `/sw.js` see the exact path they passed.
  const trimmed = rawInput.trim();
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }
  return parsed.href;
}

/**
 * Validates script URLs passed through the fail-closed `default` policy.
 * Allows only same-origin Next.js static chunks, `/sw.js`,
 * `/scripts/theme-bootstrap.js`, same-origin Vercel telemetry endpoints, and
 * `https://va.vercel-scripts.com/v1/*`.
 */
function validateDefaultScriptUrl(rawInput: string): string {
  const baseOrigin = getBaseOrigin();
  const parsed = parseHttpOrHttpsUrl(rawInput, baseOrigin);

  if (parsed.origin === baseOrigin) {
    if (
      DEFAULT_SAME_ORIGIN_SCRIPT_PATHS.has(parsed.pathname) ||
      DEFAULT_SAME_ORIGIN_SCRIPT_PREFIXES.some((prefix) =>
        parsed.pathname.startsWith(prefix)
      )
    ) {
      // Preserve leading-slash relative paths so Next.js / Turbopack chunk
      // loaders matching `document.currentScript.getAttribute("src")` against
      // relative chunk keys resolve dynamic imports cleanly.
      const trimmed = rawInput.trim();
      if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
        return trimmed;
      }
      return parsed.href;
    }
    throw new TypeError(
      `Trusted Types default policy rejected same-origin script path: ${parsed.pathname}`
    );
  }

  if (
    parsed.origin === VERCEL_TELEMETRY_ORIGIN &&
    parsed.pathname.startsWith("/v1/")
  ) {
    return parsed.href;
  }

  throw new TypeError(
    `Trusted Types default policy rejected cross-origin script URL: ${parsed.origin}`
  );
}

/**
 * Validates script strings passed through the fail-closed `default` policy.
 */
function validateDefaultScript(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (ALLOWED_DEFAULT_SCRIPT_PROBES.has(trimmed)) {
    return rawInput;
  }
  throw new TypeError(
    "Trusted Types default policy rejected arbitrary script string."
  );
}

/**
 * Validates HTML sink assignments routed through the fail-closed `default`
 * policy. Allows only tag-free strings (no `<` characters, such as empty
 * clears, Mermaid's internal `<style>` rules, and percent-escaped entity
 * decoding) and React DOM's inert `<script></script>` element-creation literal
 * used during client-side navigation when mounting `<script type="application/ld+json">`
 * nodes, while rejecting all other HTML element injection.
 */
function validateDefaultHtml(rawInput: string): string {
  if (rawInput === "<script></script>") {
    return rawInput;
  }
  if (rawInput.includes("<")) {
    throw new TypeError(
      "Trusted Types default policy rejected HTML markup; use a named policy."
    );
  }
  return rawInput;
}

/**
 * Validates Mermaid SVG output before assigning it to an isolated host element.
 */
function validateMermaidSvg(svg: string): string {
  if (!svg.includes("<svg")) {
    throw new TypeError(
      "Trusted Types Mermaid policy requires an SVG payload."
    );
  }
  if (/<script\b/i.test(svg) || /\bjavascript\s*:/i.test(svg)) {
    throw new TypeError(
      "Trusted Types Mermaid policy rejected unsafe script content in SVG."
    );
  }
  return svg;
}

function getHtmlPolicy(): TrustedTypePolicyLike | null {
  if (cachedHtmlPolicy) return cachedHtmlPolicy;
  const factory = getTrustedTypesFactory();
  if (!factory) return null;
  try {
    cachedHtmlPolicy = factory.createPolicy(TRUSTED_TYPES_POLICY_NAMES.HTML, {
      createHTML: (input: string) => input,
    });
  } catch {
    return null;
  }
  return cachedHtmlPolicy;
}

function getMermaidPolicy(): TrustedTypePolicyLike | null {
  if (cachedMermaidPolicy) return cachedMermaidPolicy;
  const factory = getTrustedTypesFactory();
  if (!factory) return null;
  try {
    cachedMermaidPolicy = factory.createPolicy(
      TRUSTED_TYPES_POLICY_NAMES.MERMAID,
      {
        createHTML: validateMermaidSvg,
      }
    );
  } catch {
    return null;
  }
  return cachedMermaidPolicy;
}

function getScriptUrlPolicy(): TrustedTypePolicyLike | null {
  if (cachedScriptUrlPolicy) return cachedScriptUrlPolicy;
  const factory = getTrustedTypesFactory();
  if (!factory) return null;
  try {
    cachedScriptUrlPolicy = factory.createPolicy(
      TRUSTED_TYPES_POLICY_NAMES.SCRIPT_URL,
      {
        createScriptURL: validateSameOriginScriptUrl,
      }
    );
  } catch {
    return null;
  }
  return cachedScriptUrlPolicy;
}

/**
 * Registers the fail-closed `default` Trusted Types policy once during root
 * client startup so third-party telemetry scripts (`@vercel/analytics/next`
 * and `@vercel/speed-insights/next`) are validated against an explicit
 * allowlist while untrusted DOM assignments fail closed.
 *
 * Gracefully no-ops when `window.trustedTypes` is unavailable.
 */
export function initTrustedTypes(): TrustedTypePolicyLike | null {
  if (defaultPolicyInitialized) {
    return cachedDefaultPolicy;
  }
  const factory = getTrustedTypesFactory();
  if (!factory) {
    return null;
  }
  defaultPolicyInitialized = true;
  try {
    cachedDefaultPolicy = factory.createPolicy(
      TRUSTED_TYPES_POLICY_NAMES.DEFAULT,
      {
        createHTML: validateDefaultHtml,
        createScriptURL: validateDefaultScriptUrl,
        createScript: validateDefaultScript,
      }
    );
  } catch {
    cachedDefaultPolicy = null;
  }
  return cachedDefaultPolicy;
}

/**
 * Wraps already-sanitized HTML through the named `portfolio-html` policy for
 * `dangerouslySetInnerHTML` and `DOMParser.parseFromString` sinks.
 */
export function createTrustedHTML(html: string): TrustedHTMLValue | string {
  const policy = getHtmlPolicy();
  if (policy?.createHTML) {
    return policy.createHTML(html);
  }
  return html;
}

/**
 * Validates and wraps Mermaid-rendered SVG markup through the named
 * `portfolio-mermaid` policy.
 */
export function createTrustedMermaidSvg(
  svg: string
): TrustedHTMLValue | string {
  const policy = getMermaidPolicy();
  if (policy?.createHTML) {
    return policy.createHTML(svg);
  }
  return validateMermaidSvg(svg);
}

/**
 * Validates a same-origin script URL and wraps it through the named
 * `portfolio-script-url` policy for Service Worker and Web Worker sinks.
 */
export function createTrustedScriptURL(
  url: string | URL | TrustedScriptURLValue
): TrustedScriptURLValue | string {
  const raw = url instanceof URL ? url.href : String(url);
  const policy = getScriptUrlPolicy();
  if (policy?.createScriptURL) {
    return policy.createScriptURL(raw);
  }
  return validateSameOriginScriptUrl(raw);
}

/**
 * Creates a Web Worker from a runtime string or URL after routing its script
 * URL through the named `portfolio-script-url` policy (for example, DuckDB's
 * `/duckdb/*.worker.js` asset in `components/platform/sql/sql-engine.ts`).
 *
 * Module workers constructed with `new Worker(new URL("./x.worker.ts", import.meta.url))`
 * must keep the literal `new Worker(...)` syntax so Webpack's `WorkerPlugin`
 * compiles them into worker chunks and wraps the URL with Next.js's built-in
 * `nextjs#bundler` Trusted Types policy (`output.trustedTypes`).
 */
export function createTrustedWorker(
  url: URL | string | TrustedScriptURLValue,
  options?: WorkerOptions
): Worker {
  // In Vitest jsdom runs without Trusted Types, `new URL("./x.worker.ts", import.meta.url)`
  // resolves to a local `file://` URL; pass it through to the stubbed Worker.
  const isVitestFileUrl =
    typeof (globalThis as Record<string, unknown>).__vitest_worker__ !==
      "undefined" &&
    url instanceof URL &&
    url.protocol === "file:" &&
    getTrustedTypesFactory() === null;

  const target = isVitestFileUrl ? url : createTrustedScriptURL(url);
  return options !== undefined
    ? new Worker(target as unknown as string | URL, options)
    : new Worker(target as unknown as string | URL);
}

/**
 * Clears cached Trusted Types policy handles. Intended only for unit tests
 * that swap `window.trustedTypes` stubs between cases.
 */
export function resetTrustedTypesForTesting(): void {
  cachedDefaultPolicy = null;
  cachedHtmlPolicy = null;
  cachedMermaidPolicy = null;
  cachedScriptUrlPolicy = null;
  defaultPolicyInitialized = false;
}
