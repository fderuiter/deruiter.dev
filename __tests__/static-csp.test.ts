// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { NextRequest, NextResponse, type NextFetchEvent } from "next/server";
import { fromPartial } from "@total-typescript/shoehorn";

vi.mock("next/font/google", () => ({
  Lexend: () => ({ variable: "--font-lexend" }),
  Atkinson_Hyperlegible: () => ({ variable: "--font-atkinson" }),
  Geist_Mono: () => ({ variable: "--font-geist-mono" }),
}));

const { headersSpy, clerkProviderSpy } = vi.hoisted(() => ({
  headersSpy: vi.fn(),
  clerkProviderSpy: vi.fn(
    ({ children }: { children: React.ReactNode; nonce?: string }) => children
  ),
}));
vi.mock("next/headers", () => ({ headers: headersSpy }));
vi.mock("@clerk/nextjs", () => ({
  ClerkProvider: clerkProviderSpy,
}));
vi.mock("@clerk/themes", () => ({
  dark: {},
}));

vi.mock("@clerk/nextjs/server", () => ({
  clerkMiddleware:
    (
      handler: (
        auth: { protect: () => Promise<void> },
        req: NextRequest
      ) => Promise<Response> | Response
    ) =>
    (req: NextRequest) =>
      handler({ protect: async () => {} }, req),
  createRouteMatcher:
    (patterns: string[]) => (req: { nextUrl: { pathname: string } }) =>
      patterns.some((pattern) =>
        new RegExp("^" + pattern.replace(/\(\.\*\)/g, ".*") + "$").test(
          req.nextUrl.pathname
        )
      ),
}));

import { proxy, config } from "@/proxy";
import nextConfig from "@/next.config";
import {
  applySecurityHeaders,
  buildContentSecurityPolicy,
  buildSecurityHeaders,
  generateCspNonce,
  PUBLIC_SECURITY_HEADER_SOURCE,
  securityHeaderRules,
  SECURITY_HEADERS,
  WASM_POLICY_SOURCES,
} from "@/lib/security-headers";
import { SITE_BASE_URL } from "@/lib/seo";
import RootLayout from "@/app/layout";
import AdminLayout from "@/app/admin/layout";

const OBSOLETE_VERCEL_TELEMETRY_HOST = "va.vercel-scripts.com";

/**
 * Returns `true` only when `src` resolves to the obsolete external Vercel
 * telemetry host (`va.vercel-scripts.com`) over HTTP(S). Returning `false`
 * for lookalike hosts or non-HTTP(S) schemes means the input is not that
 * specific forbidden host — it does not approve `src` under CSP.
 */
function isObsoleteVercelTelemetrySrc(
  src: unknown,
  baseUrl: string = SITE_BASE_URL
): boolean {
  if (typeof src !== "string") {
    return false;
  }
  const trimmed = src.trim();
  if (trimmed === "") {
    return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed, baseUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return false;
  }
  return parsed.hostname === OBSOLETE_VERCEL_TELEMETRY_HOST;
}

function parseDirectives(policy: string): Record<string, string[]> {
  return Object.fromEntries(
    policy
      .split(";")
      .filter(Boolean)
      .map((d) => {
        const [name, ...sources] = d.trim().split(/\s+/);
        return [name, sources];
      })
  );
}

/** Mirrors Next.js matching for the simple `/segment/:path*` sources the proxy uses. */
function matchesSource(source: string, pathname: string): boolean {
  const base = source.replace(/\/:path\*$/, "");
  return pathname === base || pathname.startsWith(`${base}/`);
}

describe("Static CSP keeps public pages cacheable (#1900)", () => {
  const dummyEvent = fromPartial<NextFetchEvent>({});

  it("builds the same policy on every call, with no nonce or strict-dynamic", () => {
    const first = buildContentSecurityPolicy(false);
    expect(buildContentSecurityPolicy(false)).toBe(first);

    const scriptSrc = parseDirectives(first)["script-src"];
    expect(scriptSrc).toContain("'self'");
    expect(scriptSrc).toContain("https://va.vercel-scripts.com");
    expect(scriptSrc).not.toContain("'strict-dynamic'");
    expect(scriptSrc).not.toContain("'unsafe-eval'");
    expect(scriptSrc.some((s) => s.startsWith("'nonce-"))).toBe(false);
    expect(scriptSrc).not.toContain("https:");
    expect(scriptSrc).not.toContain("*");
  });

  it("does not emit an x-nonce header", () => {
    expect(SECURITY_HEADERS).not.toHaveProperty("x-nonce");
    const res = applySecurityHeaders(
      NextResponse.next(),
      new NextRequest("http://localhost:3000/")
    );
    expect(res.headers.get("x-nonce")).toBeNull();
    expect(res.headers.get("Content-Security-Policy")).toBe(
      SECURITY_HEADERS["Content-Security-Policy"]
    );
  });

  it("serves headers for public routes from next.config without emitting static CSP on /admin/*", () => {
    const rules = securityHeaderRules();
    expect(rules[0].source).toBe(PUBLIC_SECURITY_HEADER_SOURCE);
    expect(rules.slice(1).map((r) => r.source)).toEqual([
      ...WASM_POLICY_SOURCES,
      "/admin/:path*",
      "/api/admin/:path*",
    ]);
    const publicKeys = rules[0].headers.map((h) => h.key);
    expect(publicKeys).toEqual(
      expect.arrayContaining([
        "Content-Security-Policy",
        "Strict-Transport-Security",
        "X-Frame-Options",
        "X-Content-Type-Options",
        "Referrer-Policy",
      ])
    );

    const adminPageRule = rules.find((r) => r.source === "/admin/:path*")!;
    const adminPageKeys = adminPageRule.headers.map((h) => h.key);
    expect(adminPageKeys).not.toContain("Content-Security-Policy");
    expect(adminPageKeys).toContain("Cross-Origin-Opener-Policy");
    expect(adminPageKeys).toContain("X-Frame-Options");
  });

  it("allows WebAssembly only on the SQL workbench and its engine worker (#2633)", () => {
    const csp = (source: string) =>
      securityHeaderRules()
        .find((rule) => rule.source === source)!
        .headers.find((h) => h.key === "Content-Security-Policy")!.value;

    expect(
      parseDirectives(csp(PUBLIC_SECURITY_HEADER_SOURCE))["script-src"]
    ).not.toContain("'wasm-unsafe-eval'");
    expect(WASM_POLICY_SOURCES).toEqual([
      "/platform/sql",
      expect.stringMatching(
        /^\/_next\/static\/media\/:file\(duckdb-browser-eh/
      ),
    ]);
    for (const source of WASM_POLICY_SOURCES) {
      const policy = csp(source);
      const scriptSrc = parseDirectives(policy)["script-src"];
      expect(scriptSrc).toContain("'wasm-unsafe-eval'");
      // WebAssembly compilation only: JavaScript eval stays refused.
      expect(scriptSrc).not.toContain("'unsafe-eval'");
      // Otherwise the public policy, word for word.
      expect(policy.replace(" 'wasm-unsafe-eval'", "")).toBe(
        SECURITY_HEADERS["Content-Security-Policy"]
      );
    }
    expect(buildContentSecurityPolicy(true, true)).toContain(
      "'wasm-unsafe-eval'"
    );
  });

  it("runs the proxy only where it is needed, not on public pages", () => {
    const matcher = config.matcher;
    const matched = (path: string) =>
      matcher.some((source) => matchesSource(source, path));

    for (const path of [
      "/admin",
      "/admin/blog",
      "/api/admin/case-studies",
      "/api/case-studies",
      "/api/case-studies/x",
    ]) {
      expect(matched(path), path).toBe(true);
    }
    // Public API routes, and the studios whose phone redirects moved into
    // next.config.ts (#3204), no longer invoke the proxy (#3205).
    for (const path of [
      "/api/telemetry",
      "/api/contact",
      "/api/newsletter",
      "/api/blog/reactions",
      "/proof",
      "/crf",
      "/neuro/scan",
      "/patrol",
      "/",
      "/blog",
      "/blog/some-post",
      "/case-studies/x",
      "/arcade/laser-loon",
      "/m/proof",
      "/proofs",
    ]) {
      expect(matched(path), path).toBe(false);
    }
  });

  it("serves /api/telemetry its security headers from next.config.ts now that the proxy skips it (#3205)", async () => {
    expect(
      config.matcher.some((source) => matchesSource(source, "/api/telemetry"))
    ).toBe(false);
    const rules = await nextConfig.headers!();
    const forAll = rules.find(
      (rule) => rule.source === PUBLIC_SECURITY_HEADER_SOURCE
    )!;
    const value = (key: string) =>
      forAll.headers.find((h) => h.key === key)?.value;
    expect(value("Content-Security-Policy")).toBe(
      SECURITY_HEADERS["Content-Security-Policy"]
    );
    expect(value("X-Content-Type-Options")).toBe("nosniff");
    expect(value("Strict-Transport-Security")).toBeTruthy();
  });

  it("still decorates API responses with security headers", async () => {
    const res = await proxy(
      new NextRequest("http://localhost:3000/api/case-studies"),
      dummyEvent
    );
    expect(res!.headers.get("Content-Security-Policy")).toBe(
      SECURITY_HEADERS["Content-Security-Policy"]
    );
    expect(res!.headers.get("x-nonce")).toBeNull();
  });

  it("issues unique per-request nonces and omits unsafe-inline in script-src on /admin/*", async () => {
    const first = await proxy(
      new NextRequest("http://localhost:3000/admin"),
      dummyEvent
    );
    const second = await proxy(
      new NextRequest("http://localhost:3000/admin"),
      dummyEvent
    );
    const login = await proxy(
      new NextRequest("http://localhost:3000/admin/login"),
      dummyEvent
    );

    for (const res of [first, second, login]) {
      expect(res).toBeDefined();
      const responseCsp = res!.headers.get("Content-Security-Policy")!;
      const forwardedNonce = res!.headers.get("x-middleware-request-x-nonce");
      const forwardedCsp = res!.headers.get(
        "x-middleware-request-content-security-policy"
      );
      expect(forwardedNonce).toBeTruthy();
      expect(forwardedCsp).toBe(responseCsp);
      expect(res!.headers.get("x-nonce")).toBeNull();

      const directives = parseDirectives(responseCsp);
      expect(directives["script-src"]).toContain(`'nonce-${forwardedNonce}'`);
      expect(directives["script-src"]).not.toContain("'unsafe-inline'");
      expect(directives["style-src"]).toContain("'unsafe-inline'");
      expect(directives["require-trusted-types-for"]).toEqual(["'script'"]);
    }

    const firstNonce = first!.headers.get("x-middleware-request-x-nonce");
    const secondNonce = second!.headers.get("x-middleware-request-x-nonce");
    expect(firstNonce).not.toBe(secondNonce);
  });

  it("ignores nonces for public policies and rejects malformed admin nonce tokens", () => {
    const nonce = generateCspNonce();
    expect(buildContentSecurityPolicy(false, false, nonce)).toBe(
      buildContentSecurityPolicy(false)
    );
    expect(buildSecurityHeaders(false, false, nonce)).toEqual(SECURITY_HEADERS);
    expect(() =>
      buildContentSecurityPolicy(true, false, "bad'; script-src *")
    ).toThrow("Invalid CSP nonce token.");
  });

  it("propagates x-nonce from request headers to ClerkProvider in AdminLayout", async () => {
    const nonce = generateCspNonce();
    headersSpy.mockResolvedValueOnce(new Headers({ "x-nonce": nonce }));
    clerkProviderSpy.mockClear();

    const result = await AdminLayout({ children: "Admin Child" });
    expect(headersSpy).toHaveBeenCalledTimes(1);
    expect(result.props.nonce).toBe(nonce);
  });

  it("renders the root layout without reading request headers, inline executable scripts, or hand-written telemetry tags", async () => {
    headersSpy.mockClear();
    const layoutJsx = await RootLayout({ children: "Test Child" });
    expect(headersSpy).not.toHaveBeenCalled();
    expect(layoutJsx.type).toBe("html");

    const head = layoutJsx.props.children.find(
      (child: { type: string }) => child?.type === "head"
    );
    const headChildren = head.props.children.flat(Infinity);

    // Every executable script in <head> must load externally via 'self' so
    // /admin/* nonce CSP never blocks RootLayout scripts. Only non-executable
    // JSON-LD data blocks stay inline.
    const scriptTags = headChildren.filter(
      (c: { type?: string }) => c?.type === "script"
    );
    const inlineExecutableScripts = scriptTags.filter(
      (c: { props?: { type?: string; dangerouslySetInnerHTML?: unknown } }) =>
        c?.props?.dangerouslySetInnerHTML !== undefined &&
        c?.props?.type !== "application/ld+json"
    );
    expect(inlineExecutableScripts).toEqual([]);
    expect(
      scriptTags.some(
        (c: { props?: { src?: string } }) =>
          c?.props?.src === "/scripts/theme-bootstrap.js"
      )
    ).toBe(true);
    expect(
      scriptTags.some(
        (c: { props?: { type?: string } }) =>
          c?.props?.type === "application/ld+json"
      )
    ).toBe(true);

    // Analytics and Speed Insights load through <Analytics /> and
    // <SpeedInsights />, which serve their scripts from /_vercel on the site's
    // own origin. A hand-written tag for the unversioned va.vercel-scripts.com
    // URL with a pinned integrity hash broke when Vercel updated the file in
    // place (#2969), so none may come back.
    const vercelScriptTags = headChildren.filter(
      (c: { props?: { src?: unknown } }) =>
        isObsoleteVercelTelemetrySrc(c?.props?.src)
    );
    expect(vercelScriptTags).toEqual([]);
    for (const child of headChildren) {
      expect(child?.props?.nonce).toBeUndefined();
    }
  });

  it("detects obsolete Vercel telemetry URLs strictly by parsed hostname (#3845)", () => {
    for (const obsoleteSrc of [
      "https://va.vercel-scripts.com/v1/script.debug.js",
      "http://va.vercel-scripts.com/v1/script.js",
      "//va.vercel-scripts.com/v1/script.js",
      "https://VA.Vercel-Scripts.COM/v1/script.js",
      "https://va.vercel-scripts.com:443/v1/script.js?debug=1",
    ]) {
      expect(isObsoleteVercelTelemetrySrc(obsoleteSrc), obsoleteSrc).toBe(true);
    }

    // Same-origin /_vercel and local scripts are not the obsolete external host.
    for (const sameOriginSrc of [
      "/_vercel/insights/script.js",
      "/_vercel/speed-insights/script.js",
      "/scripts/app.js",
    ]) {
      expect(isObsoleteVercelTelemetrySrc(sameOriginSrc), sameOriginSrc).toBe(
        false
      );
    }

    // Lookalike hosts are not va.vercel-scripts.com; returning false only means
    // this negative-assertion helper did not match that host (not CSP approval).
    for (const lookalikeSrc of [
      "https://va.vercel-scripts.com.evil.invalid/v1/script.js",
      "https://evil-va.vercel-scripts.com/v1/script.js",
      "https://evil.invalid/https://va.vercel-scripts.com",
      "https://evil.invalid/?src=https://va.vercel-scripts.com",
    ]) {
      expect(isObsoleteVercelTelemetrySrc(lookalikeSrc), lookalikeSrc).toBe(
        false
      );
    }

    for (const invalidOrNonHttp of [
      "http://[::1",
      "",
      "   ",
      null,
      undefined,
      "javascript:alert(1)",
      "data:text/javascript,alert(1)",
    ]) {
      expect(
        isObsoleteVercelTelemetrySrc(invalidOrNonHttp),
        String(invalidOrNonHttp)
      ).toBe(false);
    }
  });
});

describe("baseline CSP directives and isolation headers (#3974)", () => {
  it("blocks plugins, base rewrites, foreign form posts and all framing", async () => {
    const { buildContentSecurityPolicy } =
      await import("@/lib/security-headers");
    for (const admin of [false, true]) {
      const policy = buildContentSecurityPolicy(admin);
      expect(policy).toContain("object-src 'none'");
      expect(policy).toContain("base-uri 'self'");
      expect(policy).toMatch(/form-action 'self'/);
      expect(policy).toContain("frame-ancestors 'none'");
    }
  });

  it("sends COOP and drops the obsolete X-XSS-Protection header", async () => {
    const { SECURITY_HEADERS, ADMIN_SECURITY_HEADERS } =
      await import("@/lib/security-headers");
    expect(SECURITY_HEADERS["Cross-Origin-Opener-Policy"]).toBe("same-origin");
    expect(ADMIN_SECURITY_HEADERS["Cross-Origin-Opener-Policy"]).toBe(
      "same-origin-allow-popups"
    );
    expect(SECURITY_HEADERS).not.toHaveProperty("X-XSS-Protection");
  });

  it("turns off the X-Powered-By header", async () => {
    const { default: config } = await import("../next.config");
    expect(config.poweredByHeader).toBe(false);
  });
});

describe("Trusted Types enforcement and retired report-only headers (#4071)", () => {
  const SAMPLE_DSN = "https://abc123def456@o123456.ingest.us.sentry.io/7890123";
  const EXPECTED_ENDPOINT =
    "https://o123456.ingest.us.sentry.io/api/7890123/security/?sentry_key=abc123def456&sentry_environment=production";

  it("enforces require-trusted-types-for and the exact trusted-types allowlist on public, WASM, and admin surfaces", async () => {
    const { buildContentSecurityPolicy } =
      await import("@/lib/security-headers");
    const { TRUSTED_TYPES_ALLOWLIST } = await import("@/lib/trusted-types");

    for (const [admin, wasm] of [
      [false, false],
      [false, true],
      [true, false],
      [true, true],
    ] as const) {
      const directives = parseDirectives(
        buildContentSecurityPolicy(admin, wasm)
      );
      expect(directives["require-trusted-types-for"]).toEqual(["'script'"]);
      expect(directives["trusted-types"]).toEqual([...TRUSTED_TYPES_ALLOWLIST]);
      expect(directives["trusted-types"]).toContain("default");
      expect(directives["trusted-types"]).toContain("nextjs#bundler");
      expect(directives["trusted-types"]).toContain("dompurify");
      expect(directives["trusted-types"]).toContain("portfolio-html");
      expect(directives["trusted-types"]).toContain("portfolio-mermaid");
      expect(directives["trusted-types"]).toContain("portfolio-script-url");
    }
  });

  it("derives the Sentry security endpoint from a valid DSN and rejects invalid inputs", async () => {
    const { buildSentrySecurityEndpoint } =
      await import("@/lib/security-headers");
    expect(buildSentrySecurityEndpoint(SAMPLE_DSN, "production")).toBe(
      EXPECTED_ENDPOINT
    );
    expect(buildSentrySecurityEndpoint("", "production")).toBeNull();
    expect(buildSentrySecurityEndpoint("not-a-url", "production")).toBeNull();
    expect(
      buildSentrySecurityEndpoint(
        "http://abc123@o123456.ingest.us.sentry.io/7890123",
        "production"
      )
    ).toBeNull();
    expect(
      buildSentrySecurityEndpoint(
        "https://o123456.ingest.us.sentry.io/7890123",
        "production"
      )
    ).toBeNull();
    expect(
      buildSentrySecurityEndpoint(
        "https://abc123@o123456.ingest.us.sentry.io/",
        "production"
      )
    ).toBeNull();
  });

  it("retires the temporary report-only Trusted Types and Reporting-Endpoints headers", async () => {
    const { buildSecurityHeaders, buildContentSecurityPolicy } =
      await import("@/lib/security-headers");
    const baselineCsp = buildContentSecurityPolicy(false);

    const prevVercelEnv = process.env.VERCEL_ENV;
    const prevDsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
    try {
      for (const envName of ["production", "preview", "development"] as const) {
        process.env.VERCEL_ENV = envName;
        process.env.NEXT_PUBLIC_SENTRY_DSN = SAMPLE_DSN;
        const headers = buildSecurityHeaders(false);
        expect(headers["Content-Security-Policy"]).toBe(baselineCsp);
        expect(headers).not.toHaveProperty(
          "Content-Security-Policy-Report-Only"
        );
        expect(headers).not.toHaveProperty("Reporting-Endpoints");
      }
    } finally {
      if (prevVercelEnv === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = prevVercelEnv;
      if (prevDsn === undefined) delete process.env.NEXT_PUBLIC_SENTRY_DSN;
      else process.env.NEXT_PUBLIC_SENTRY_DSN = prevDsn;
    }
  });
});
