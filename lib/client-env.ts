/**
 * Zero-dependency client-safe environment accessors.
 *
 * Browser and shared client modules read browser-inlined variables from this
 * module instead of `lib/env.ts`, keeping Zod and the full server environment
 * schema out of initial browser chunks.
 */

export type ClientNodeEnv = "development" | "production" | "test";

/**
 * Browser-visible environment values inlined at build time plus test harness
 * detection.
 */
export interface ClientRuntimeEnv {
  NODE_ENV: ClientNodeEnv;
  NEXT_PUBLIC_APP_URL: string | undefined;
  NEXT_PUBLIC_SENTRY_DSN: string | undefined;
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: string | undefined;
  VITEST: string | undefined;
}

interface InlinedClientEnv {
  NODE_ENV: string | undefined;
  NEXT_PUBLIC_APP_URL: string | undefined;
  NEXT_PUBLIC_SENTRY_DSN: string | undefined;
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: string | undefined;
}

/**
 * The variables a browser bundle can see, each written out as
 * `process.env.NAME` so Next.js inlines them at build time.
 *
 * Kept synchronized with `clientEnvSchema` in `lib/env.ts` by
 * `__tests__/browser-env-inlining.test.ts`.
 */
function inlinedClientEnv(): InlinedClientEnv {
  return {
    NODE_ENV: process.env.NODE_ENV,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN,
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:
      process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
  };
}

function resolveNodeEnv(raw: string | undefined): ClientNodeEnv {
  if (raw === "production" || raw === "test" || raw === "development") {
    return raw;
  }
  return "development";
}

/**
 * Reads browser-visible environment values without invoking Zod validation.
 */
export function getClientEnv(): ClientRuntimeEnv {
  const inlined = inlinedClientEnv();
  return {
    NODE_ENV: resolveNodeEnv(inlined.NODE_ENV),
    NEXT_PUBLIC_APP_URL: inlined.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_SENTRY_DSN: inlined.NEXT_PUBLIC_SENTRY_DSN,
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:
      inlined.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
    VITEST: typeof process !== "undefined" ? process.env?.VITEST : undefined,
  };
}

/**
 * Snapshot of browser-visible environment values captured at module evaluation.
 */
export const clientEnv: ClientRuntimeEnv = getClientEnv();

/**
 * Reports whether the current runtime is a Vercel production deployment.
 *
 * On server and edge runtimes `VERCEL_ENV` reflects the deployment target. In
 * browser bundles `VERCEL_ENV` is intentionally not inlined, so this returns
 * `false` unless explicitly set in a test runtime.
 */
export function isProductionEnvironment(): boolean {
  return (
    typeof process !== "undefined" && process.env?.VERCEL_ENV === "production"
  );
}

/**
 * Reports whether this is a production build, in the browser as on the server.
 */
export function isProductionBuild(): boolean {
  return process.env.NODE_ENV === "production";
}

/**
 * Reads the configured number of trusted reverse-proxy hops (`TRUSTED_PROXY_HOPS`)
 * without pulling `lib/env.ts` or Zod into client-shared utility graphs.
 *
 * On server and edge runtimes `TRUSTED_PROXY_HOPS` reflects the deployment
 * configuration (positive integer, defaulting to `1`). In browser bundles it is
 * intentionally not inlined and always resolves to `1`.
 */
export function getTrustedProxyHops(): number {
  const raw =
    typeof process !== "undefined"
      ? process.env?.TRUSTED_PROXY_HOPS
      : undefined;
  if (typeof raw !== "string") return 1;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return 1;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : 1;
}
