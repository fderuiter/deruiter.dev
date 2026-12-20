import type { NextRequest, NextResponse } from "next/server";
// Relative so next.config.ts can load this module without path aliases.
import { getEnv } from "./env";
import { TRUSTED_TYPES_ALLOWLIST } from "./trusted-types";

// A publishable key contains the instance hostname; never allow every Clerk tenant.
function clerkOrigin(): string {
  const key = getEnv().NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  if (!key) return "";
  try {
    const encoded = key.match(/^pk_(?:test|live)_(.+)$/)?.[1];
    if (!encoded) return "";
    const hostname = atob(encoded).replace(/\$$/, "");
    return /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(hostname)
      ? `https://${hostname}`
      : "";
  } catch {
    return "";
  }
}

const authOrigin = clerkOrigin();

// Public visitor journeys never load the Clerk browser SDK, so Clerk's script/connect/frame
// allowances are scoped to the admin surface only rather than widening every route's CSP.
const ADMIN_SURFACE_PATTERN = /^\/(?:admin|api\/admin)(?:\/|$)/;

function isAdminSurface(pathname: string): boolean {
  return ADMIN_SURFACE_PATTERN.test(pathname);
}

/**
 * Builds the Content-Security-Policy for the public or admin surface.
 *
 * The policy is identical for every request, so `next.config.ts` serves it in
 * front of static and ISR pages. A per-request nonce made the root layout read
 * request headers, which rendered every page on demand and spent Vercel
 * function CPU on each view (#1900). Without a nonce, the inline bootstrap
 * scripts Next.js emits need `'unsafe-inline'`; script sources stay limited to
 * this origin and the named hosts.
 *
 * @param admin - Whether the policy is for the admin surface, which also
 *   allows the configured Clerk origin.
 * @param wasm - Whether the policy also allows WebAssembly compilation
 *   (`'wasm-unsafe-eval'`), which `WASM_POLICY_SOURCES` lists the paths for.
 *   It lets the page compile WebAssembly and never lets it evaluate
 *   JavaScript.
 */
export function buildContentSecurityPolicy(
  admin: boolean,
  wasm = false
): string {
  const scriptSrc = [
    "'self'",
    "'unsafe-inline'",
    ...(wasm ? ["'wasm-unsafe-eval'"] : []),
    "https://va.vercel-scripts.com",
  ];
  const connectSrc = ["'self'", "https://vitals.vercel-insights.com"];
  const imgSrc = ["'self'", "data:"];
  const frameSrc = ["'self'"];
  const formAction = ["'self'"];

  if (admin && authOrigin) {
    scriptSrc.push(
      authOrigin,
      "https://challenges.cloudflare.com",
      "https://*.protect.clerk.com"
    );
    connectSrc.push(
      authOrigin,
      "https://clerk-telemetry.com",
      "https://*.clerk-telemetry.com",
      "https://*.protect.clerk.com:*"
    );
    imgSrc.push("https://img.clerk.com");
    formAction.push(authOrigin);
    frameSrc.push(
      "https://challenges.cloudflare.com",
      "https://*.protect.clerk.com"
    );
  }

  return (
    [
      "default-src 'self'",
      `script-src ${scriptSrc.join(" ")}`,
      `connect-src ${connectSrc.join(" ")}`,
      "style-src 'self' 'unsafe-inline'",
      `img-src ${imgSrc.join(" ")}`,
      `frame-src ${frameSrc.join(" ")}`,
      "worker-src 'self' blob:",
      // Baseline directives from the web security guidance (#3974): no
      // plugins, no <base> rewrites, forms post only to this origin (and the
      // auth host on the admin surface), and no framing by any site.
      "object-src 'none'",
      "base-uri 'self'",
      `form-action ${formAction.join(" ")}`,
      "frame-ancestors 'none'",
      "require-trusted-types-for 'script'",
      `trusted-types ${TRUSTED_TYPES_ALLOWLIST.join(" ")}`,
    ].join("; ") + ";"
  );
}

/**
 * Derives the Sentry Security Policy Reporting endpoint URL from a DSN.
 *
 * Returns `null` when the DSN is empty, non-HTTPS, missing its public key, or
 * missing a numeric project identifier, so invalid configuration fails closed
 * without emitting report headers (#4071).
 *
 * @param dsn - Sentry DSN (`https://<publicKey>@<host>/<projectId>`).
 * @param environment - Sentry environment tag to attach to incoming reports.
 */
export function buildSentrySecurityEndpoint(
  dsn: string | undefined,
  environment: string
): string | null {
  if (!dsn) return null;
  let parsed: URL;
  try {
    parsed = new URL(dsn.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  const publicKey = parsed.username;
  const projectId = parsed.pathname.replace(/^\/+|\/+$/g, "");
  if (!publicKey || !/^\d+$/.test(projectId)) return null;
  const params = new URLSearchParams({
    sentry_key: publicKey,
    sentry_environment: environment,
  });
  return `https://${parsed.host}/api/${projectId}/security/?${params.toString()}`;
}

/**
 * Builds the standard security header set for the public or admin surface.
 *
 * @param admin - Whether the headers are for the admin surface.
 * @param wasm - Whether the policy also allows WebAssembly compilation.
 */
export function buildSecurityHeaders(
  admin: boolean,
  wasm = false
): Record<string, string> {
  return {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    // Isolates the browsing context from cross-origin windows it opens or is
    // opened by. The admin surface keeps popups so Clerk sign-in still works.
    "Cross-Origin-Opener-Policy": admin
      ? "same-origin-allow-popups"
      : "same-origin",
    "Content-Security-Policy": buildContentSecurityPolicy(admin, wasm),
  };
}

/** Baseline security headers for public visitor routes; never grants Clerk resource access. */
export const SECURITY_HEADERS: Record<string, string> =
  buildSecurityHeaders(false);

/** Security headers for the `/admin` and `/api/admin` surface, additionally scoped to the configured Clerk origin. */
export const ADMIN_SECURITY_HEADERS: Record<string, string> =
  buildSecurityHeaders(true);

/**
 * The only paths whose policy allows WebAssembly compilation: the SQL
 * workbench (#2633) and the DuckDB worker it starts, which compiles the
 * engine. Browsers have disagreed on whether a dedicated worker takes the
 * policy of its own script's response or of the page that started it, so
 * both carry it. Every other route keeps a policy that refuses WebAssembly.
 */
export const WASM_POLICY_SOURCES: readonly string[] = [
  "/platform/sql",
  "/_next/static/media/:file(duckdb-browser-eh\\.worker\\.[^/]+\\.js)",
];

/**
 * Development-only Turbopack worker chunk paths whose responses omit
 * `require-trusted-types-for 'script'` so Turbopack's dev worker runtime
 * (`importScripts`) executes cleanly in `WorkerGlobalScope`. Never emitted in
 * production or test builds; HTML documents still enforce Trusted Types.
 */
export const DEV_TURBOPACK_WORKER_SOURCES: readonly string[] = [
  "/_next/static/chunks/:path*",
];

function buildDevTurbopackWorkerContentSecurityPolicy(): string {
  return (
    [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' https://va.vercel-scripts.com",
      "connect-src 'self' https://vitals.vercel-insights.com",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:",
      "frame-src 'self'",
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; ") + ";"
  );
}

function buildDevTurbopackWorkerHeaders(): Record<string, string> {
  return {
    ...SECURITY_HEADERS,
    "Content-Security-Policy": buildDevTurbopackWorkerContentSecurityPolicy(),
  };
}

/** One `next.config.ts` header rule: a route source and the headers it receives. */
export interface SecurityHeaderRule {
  source: string;
  headers: { key: string; value: string }[];
}

function toHeaderList(
  headers: Record<string, string>
): SecurityHeaderRule["headers"] {
  return Object.entries(headers).map(([key, value]) => ({ key, value }));
}

/**
 * Header rules for `next.config.ts`, so every route, including static and ISR
 * pages the proxy never runs on, receives the security headers. The narrower
 * rules come after the catch-all because Next.js lets a later rule override the
 * same header key; the admin rules come last.
 */
export function securityHeaderRules(options?: {
  dev?: boolean;
}): SecurityHeaderRule[] {
  const isDev = options?.dev ?? getEnv().NODE_ENV === "development";
  const admin = toHeaderList(ADMIN_SECURITY_HEADERS);
  const wasm = toHeaderList(buildSecurityHeaders(false, true));
  const devTurbopackWorker = isDev
    ? toHeaderList(buildDevTurbopackWorkerHeaders())
    : null;
  return [
    { source: "/:path*", headers: toHeaderList(SECURITY_HEADERS) },
    ...(devTurbopackWorker
      ? DEV_TURBOPACK_WORKER_SOURCES.map((source) => ({
          source,
          headers: devTurbopackWorker,
        }))
      : []),
    ...WASM_POLICY_SOURCES.map((source) => ({ source, headers: wasm })),
    { source: "/admin/:path*", headers: admin },
    { source: "/api/admin/:path*", headers: admin },
  ];
}

/**
 * Applies standard HTTP security headers to a NextResponse. When `req` resolves to the admin
 * surface (`/admin`, `/api/admin`), the Content-Security-Policy additionally allows the
 * configured Clerk origin and its supporting resources; every other route — and any call
 * without a request context — receives the narrower public-surface policy.
 */
export function applySecurityHeaders(
  res: NextResponse,
  req?: NextRequest
): NextResponse {
  const admin = isAdminSurface(req?.nextUrl.pathname ?? "");
  const headers = admin ? ADMIN_SECURITY_HEADERS : SECURITY_HEADERS;
  Object.entries(headers).forEach(([key, value]) => {
    res.headers.set(key, value);
  });
  return res;
}
