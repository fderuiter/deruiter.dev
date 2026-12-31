import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEV_TURBOPACK_WORKER_SOURCES,
  SECURITY_HEADERS,
  securityHeaderRules,
} from "@/lib/security-headers";
import {
  createTrustedHTML,
  createTrustedMermaidSvg,
  createTrustedScriptURL,
  initTrustedTypes,
  resetTrustedTypesForTesting,
  TRUSTED_TYPES_POLICY_NAMES,
  type TrustedTypePolicyFactoryLike,
  type TrustedTypePolicyLike,
} from "@/lib/trusted-types";

interface MockTrustedValue {
  readonly __brand: string;
  readonly value: string;
  toString(): string;
}

function createMockTrustedTypesFactory(): {
  factory: TrustedTypePolicyFactoryLike;
  policies: Map<string, TrustedTypePolicyLike>;
} {
  const policies = new Map<string, TrustedTypePolicyLike>();

  const factory: TrustedTypePolicyFactoryLike = {
    createPolicy(name, options) {
      const policy: TrustedTypePolicyLike = {
        name,
        ...(options.createHTML
          ? {
              createHTML: (input: string): MockTrustedValue => ({
                __brand: `TrustedHTML:${name}`,
                value: options.createHTML!(input),
                toString() {
                  return this.value;
                },
              }),
            }
          : {}),
        ...(options.createScript
          ? {
              createScript: (input: string): MockTrustedValue => ({
                __brand: `TrustedScript:${name}`,
                value: options.createScript!(input),
                toString() {
                  return this.value;
                },
              }),
            }
          : {}),
        ...(options.createScriptURL
          ? {
              createScriptURL: (input: string): MockTrustedValue => ({
                __brand: `TrustedScriptURL:${name}`,
                value: options.createScriptURL!(input),
                toString() {
                  return this.value;
                },
              }),
            }
          : {}),
      };
      policies.set(name, policy);
      return policy;
    },
  };

  return { factory, policies };
}

function setWindowTrustedTypes(
  factory: TrustedTypePolicyFactoryLike | undefined
) {
  Object.defineProperty(window, "trustedTypes", {
    configurable: true,
    writable: true,
    value: factory,
  });
}

describe("lib/trusted-types", () => {
  beforeEach(() => {
    resetTrustedTypesForTesting();
    setWindowTrustedTypes(undefined);
  });

  afterEach(() => {
    resetTrustedTypesForTesting();
    setWindowTrustedTypes(undefined);
    vi.restoreAllMocks();
  });

  describe("when window.trustedTypes is unavailable (Firefox / older Safari)", () => {
    it("gracefully no-ops initTrustedTypes and returns validated strings", () => {
      expect(initTrustedTypes()).toBeNull();
      expect(createTrustedHTML("<p>Safe</p>")).toBe("<p>Safe</p>");
      expect(createTrustedMermaidSvg("<svg><g /></svg>")).toBe(
        "<svg><g /></svg>"
      );
      expect(createTrustedScriptURL("/sw.js")).toBe("/sw.js");
      expect(
        createTrustedScriptURL(
          new URL("/_next/static/chunks/worker.js", window.location.origin)
        )
      ).toBe(`${window.location.origin}/_next/static/chunks/worker.js`);
    });

    it("still rejects cross-origin and javascript: URLs even without browser Trusted Types", () => {
      for (const badUrl of [
        "https://evil.example/worker.js",
        "//evil.example/worker.js",
        "javascript:alert(1)",
        "data:text/javascript,alert(1)",
        "file:///etc/passwd",
        "",
        "   ",
      ]) {
        expect(() => createTrustedScriptURL(badUrl), badUrl).toThrow(TypeError);
      }
    });
  });

  describe("when window.trustedTypes is available", () => {
    it("accepts valid same-origin worker and service worker paths through portfolio-script-url", () => {
      const { factory, policies } = createMockTrustedTypesFactory();
      setWindowTrustedTypes(factory);

      const swUrl = createTrustedScriptURL("/sw.js") as MockTrustedValue;
      expect(swUrl.__brand).toBe(
        `TrustedScriptURL:${TRUSTED_TYPES_POLICY_NAMES.SCRIPT_URL}`
      );
      expect(swUrl.toString()).toBe("/sw.js");

      const workerUrl = createTrustedScriptURL(
        new URL(
          "/_next/static/media/duckdb-browser-eh.worker.abc123.js",
          window.location.origin
        )
      ) as MockTrustedValue;
      expect(workerUrl.__brand).toBe(
        `TrustedScriptURL:${TRUSTED_TYPES_POLICY_NAMES.SCRIPT_URL}`
      );
      expect(workerUrl.toString()).toBe(
        `${window.location.origin}/_next/static/media/duckdb-browser-eh.worker.abc123.js`
      );
      expect(policies.has(TRUSTED_TYPES_POLICY_NAMES.SCRIPT_URL)).toBe(true);
    });

    it("rejects cross-origin, javascript:, data:, and malformed script URLs", () => {
      const { factory } = createMockTrustedTypesFactory();
      setWindowTrustedTypes(factory);

      for (const badUrl of [
        "https://evil.example/worker.js",
        "http://evil.example/worker.js",
        "//evil.example/worker.js",
        "javascript:alert(1)",
        "JAVASCRIPT:alert(1)",
        "data:text/javascript,alert(1)",
        "blob:https://evil.example/1234",
        "vbscript:msgbox(1)",
        "http://[::1",
        "",
      ]) {
        expect(() => createTrustedScriptURL(badUrl), badUrl).toThrow(TypeError);
      }
    });

    it("registers a fail-closed default policy allowing only Next static chunks, /sw.js, /scripts/theme-bootstrap.js, and Vercel telemetry scripts", () => {
      const { factory } = createMockTrustedTypesFactory();
      setWindowTrustedTypes(factory);

      const defaultPolicy = initTrustedTypes();
      expect(defaultPolicy).not.toBeNull();
      expect(defaultPolicy?.name).toBe(TRUSTED_TYPES_POLICY_NAMES.DEFAULT);
      // Fail-closed for HTML element markup; allows only tag-free strings
      // (empty clears, Mermaid CSS rules, percent-escaped entity decode) and
      // React DOM's exact inert `<script></script>` element-creation literal.
      expect(() => defaultPolicy?.createHTML?.("")).not.toThrow();
      expect(() =>
        defaultPolicy?.createHTML?.("#mermaid-1 > g { fill: #fff; }")
      ).not.toThrow();
      expect(defaultPolicy?.createHTML?.("<script></script>")?.toString()).toBe(
        "<script></script>"
      );
      for (const badHtml of [
        "<img src=x onerror=alert(1)>",
        "<script>alert(1)</script>",
        "<script src='/evil.js'></script>",
        "<script> </script>",
        "<div>raw html</div>",
        "<svg onload=alert(1)>",
      ]) {
        expect(() => defaultPolicy?.createHTML?.(badHtml), badHtml).toThrow(
          TypeError
        );
      }

      for (const relativeUrl of [
        "/sw.js",
        "/scripts/theme-bootstrap.js",
        "/_next/static/chunks/main-123.js",
        "/_vercel/insights/script.js",
        "/_vercel/speed-insights/script.js",
      ]) {
        expect(
          defaultPolicy?.createScriptURL?.(relativeUrl)?.toString(),
          relativeUrl
        ).toBe(relativeUrl);
      }

      for (const absoluteUrl of [
        "https://va.vercel-scripts.com/v1/script.debug.js",
        "https://va.vercel-scripts.com/v1/speed-insights/script.js",
      ]) {
        expect(
          defaultPolicy?.createScriptURL?.(absoluteUrl)?.toString(),
          absoluteUrl
        ).toBe(absoluteUrl);
      }

      for (const blockedUrl of [
        "/api/contact",
        "/arbitrary-script.js",
        "/scripts/unlisted.js",
        "//evil.example/_next/static/chunks/main.js",
        "https://evil.example/_next/static/chunks/main.js",
        "https://va.vercel-scripts.com.evil.example/v1/script.js",
        "https://va.vercel-scripts.com/other/script.js",
        "javascript:alert(1)",
        "data:text/javascript,alert(1)",
      ]) {
        expect(
          () => defaultPolicy?.createScriptURL?.(blockedUrl),
          blockedUrl
        ).toThrow(TypeError);
      }

      // Benign empty/feature-detection probes allowed; arbitrary scripts rejected
      expect(() => defaultPolicy?.createScript?.("")).not.toThrow();
      expect(() => defaultPolicy?.createScript?.("return this")).not.toThrow();
      for (const badScript of [
        "alert(1)",
        "return window.location",
        "fetch('https://evil.example')",
      ]) {
        expect(
          () => defaultPolicy?.createScript?.(badScript),
          badScript
        ).toThrow(TypeError);
      }
    });

    it("wraps sanitized HTML and validates Mermaid SVG payloads", () => {
      const { factory } = createMockTrustedTypesFactory();
      setWindowTrustedTypes(factory);

      const html = createTrustedHTML("<p>Hello</p>") as MockTrustedValue;
      expect(html.__brand).toBe(
        `TrustedHTML:${TRUSTED_TYPES_POLICY_NAMES.HTML}`
      );
      expect(html.toString()).toBe("<p>Hello</p>");

      const svg = createTrustedMermaidSvg(
        '<svg viewBox="0 0 10 10"><rect /></svg>'
      ) as MockTrustedValue;
      expect(svg.__brand).toBe(
        `TrustedHTML:${TRUSTED_TYPES_POLICY_NAMES.MERMAID}`
      );

      expect(() => createTrustedMermaidSvg("<div>not svg</div>")).toThrow(
        TypeError
      );
      expect(() =>
        createTrustedMermaidSvg("<svg><script>alert(1)</script></svg>")
      ).toThrow(TypeError);
      expect(() =>
        createTrustedMermaidSvg('<svg><a href="javascript:alert(1)"></a></svg>')
      ).toThrow(TypeError);
    });
  });

  describe("in WorkerGlobalScope (globalThis.trustedTypes without window)", () => {
    it("initializes the default policy and validates script URLs when window is undefined", () => {
      const { factory } = createMockTrustedTypesFactory();
      const originalWindow = globalThis.window;
      const originalLocation = globalThis.location;
      const originalTrustedTypes = (
        globalThis as { trustedTypes?: TrustedTypePolicyFactoryLike }
      ).trustedTypes;

      try {
        Object.defineProperty(globalThis, "window", {
          configurable: true,
          writable: true,
          value: undefined,
        });
        Object.defineProperty(globalThis, "location", {
          configurable: true,
          writable: true,
          value: { origin: "https://deruiter.dev" },
        });
        Object.defineProperty(globalThis, "trustedTypes", {
          configurable: true,
          writable: true,
          value: factory,
        });

        const policy = initTrustedTypes();
        expect(policy).not.toBeNull();
        expect(policy?.name).toBe(TRUSTED_TYPES_POLICY_NAMES.DEFAULT);
        expect(
          policy
            ?.createScriptURL?.("/_next/static/chunks/worker-chunk.js")
            ?.toString()
        ).toBe("/_next/static/chunks/worker-chunk.js");
        expect(() =>
          policy?.createScriptURL?.("https://evil.example/worker.js")
        ).toThrow(TypeError);
      } finally {
        Object.defineProperty(globalThis, "window", {
          configurable: true,
          writable: true,
          value: originalWindow,
        });
        Object.defineProperty(globalThis, "location", {
          configurable: true,
          writable: true,
          value: originalLocation,
        });
        Object.defineProperty(globalThis, "trustedTypes", {
          configurable: true,
          writable: true,
          value: originalTrustedTypes,
        });
      }
    });
  });

  describe("dev-only Turbopack worker header scope", () => {
    it("emits the Turbopack worker chunk override only in development without relaxing production CSP", () => {
      const prodRules = securityHeaderRules({ dev: false });
      expect(
        prodRules.some((rule) =>
          DEV_TURBOPACK_WORKER_SOURCES.includes(rule.source)
        )
      ).toBe(false);

      const devRules = securityHeaderRules({ dev: true });
      const workerRule = devRules.find((rule) =>
        DEV_TURBOPACK_WORKER_SOURCES.includes(rule.source)
      );
      expect(workerRule).toBeDefined();
      const workerCsp = workerRule!.headers.find(
        (h) => h.key === "Content-Security-Policy"
      )!.value;
      expect(workerCsp).not.toContain("require-trusted-types-for");
      expect(workerCsp).toContain("object-src 'none'");

      // Document catch-all still enforces Trusted Types even in development.
      const catchAllCsp = devRules[0].headers.find(
        (h) => h.key === "Content-Security-Policy"
      )!.value;
      expect(catchAllCsp).toBe(SECURITY_HEADERS["Content-Security-Policy"]);
    });
  });
});
