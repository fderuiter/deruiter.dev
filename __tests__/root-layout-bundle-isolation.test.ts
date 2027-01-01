// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { inspectBundleChunks } from "@/lib/dx/bundle-guard";

const root = process.cwd();

const ROOT_LAYOUT_CLIENT_ENTRYPOINTS = [
  "instrumentation-client.ts",
  "components/Navbar.tsx",
  "components/Footer.tsx",
  "components/NewsletterForm.tsx",
  "components/providers/SerwistRegister.tsx",
  "hooks/useResizeObserver.ts",
  "hooks/useFocusTrap.ts",
  "lib/client-env.ts",
  "lib/client-sentry.ts",
  "lib/sentry-policy.ts",
  "lib/error-sanitization.ts",
  "lib/logger.ts",
  "lib/domain.ts",
  "app/error.tsx",
  "app/global-error.tsx",
  "app/not-found.tsx",
];

const FORBIDDEN_STATIC_TARGETS = new Set([
  "zod",
  "crypto",
  "node:crypto",
  "lib/env.ts",
  "lib/schemas.ts",
  "lib/moderation.ts",
  "lib/moderation-server.ts",
  "lib/privacy.ts",
]);

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function extractStaticSpecifiers(source: string): string[] {
  const cleaned = stripComments(source);
  const specifiers: string[] = [];

  // Static ES imports (excluding `import type ...`)
  const importPattern =
    /^\s*import\s+(?!type\b)(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/gm;
  for (const match of cleaned.matchAll(importPattern)) {
    specifiers.push(match[1]);
  }

  // Static ES re-exports (excluding `export type ...`)
  const exportPattern =
    /^\s*export\s+(?!type\b)[\s\S]*?\s+from\s+["']([^"']+)["']/gm;
  for (const match of cleaned.matchAll(exportPattern)) {
    specifiers.push(match[1]);
  }

  return specifiers;
}

function resolveLocalModule(
  fromRelPath: string,
  specifier: string
): string | null {
  let basePath: string;
  if (specifier.startsWith("@/")) {
    basePath = path.join(root, specifier.slice(2));
  } else if (specifier.startsWith("./") || specifier.startsWith("../")) {
    basePath = path.resolve(
      path.dirname(path.join(root, fromRelPath)),
      specifier
    );
  } else {
    return null;
  }

  const candidates = [
    basePath,
    `${basePath}.ts`,
    `${basePath}.tsx`,
    `${basePath}.js`,
    `${basePath}.jsx`,
    `${basePath}.mjs`,
    path.join(basePath, "index.ts"),
    path.join(basePath, "index.tsx"),
    path.join(basePath, "index.js"),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return path.relative(root, candidate).replace(/\\/g, "/");
    }
  }
  return null;
}

function findForbiddenImportPaths(entrypoints: string[]): string[] {
  const violations: string[] = [];
  const visited = new Set<string>();

  function walk(relPath: string, trail: string[]) {
    if (visited.has(relPath)) return;
    visited.add(relPath);

    const fullPath = path.join(root, relPath);
    if (!fs.existsSync(fullPath)) return;

    const source = fs.readFileSync(fullPath, "utf8");
    for (const specifier of extractStaticSpecifiers(source)) {
      if (
        specifier === "zod" ||
        specifier.startsWith("zod/") ||
        specifier === "crypto" ||
        specifier.startsWith("crypto/") ||
        specifier === "node:crypto" ||
        specifier.startsWith("node:crypto/")
      ) {
        violations.push([...trail, specifier].join(" -> "));
        continue;
      }

      const resolved = resolveLocalModule(relPath, specifier);
      if (!resolved) continue;

      if (FORBIDDEN_STATIC_TARGETS.has(resolved)) {
        violations.push([...trail, resolved].join(" -> "));
        continue;
      }

      walk(resolved, [...trail, resolved]);
    }
  }

  for (const entry of entrypoints) {
    walk(entry, [entry]);
  }

  return violations;
}

describe("Root layout initial bundle isolation", () => {
  it("does not statically import zod, crypto, node:crypto, lib/env.ts, lib/schemas.ts, lib/moderation.ts, or lib/privacy.ts from root layout client entrypoints", () => {
    const violations = findForbiddenImportPaths(ROOT_LAYOUT_CLIENT_ENTRYPOINTS);
    expect(violations).toEqual([]);
  });

  it("keeps zod, Node crypto polyfills, lib/env.ts, lib/schemas.ts, lib/moderation.ts, and lib/privacy.ts out of built initial shared chunks when .next exists", () => {
    const report = inspectBundleChunks(root);
    if (!report.isBuilt) {
      return;
    }

    const initialChunks = report.chunks.filter((chunk) => chunk.isInitial);
    expect(initialChunks.length).toBeGreaterThan(0);

    const forbiddenMarkers: Array<{ name: string; pattern: RegExp }> = [
      { name: "zod", pattern: /\bZodError\b/ },
      { name: "crypto-browserify", pattern: /crypto-browserify/ },
      { name: "readable-stream", pattern: /\bReadableState\b/ },
      {
        name: "lib/env.ts",
        pattern: /ENV VALIDATION WARNING|UPSTASH_REDIS_REST_URL/,
      },
      {
        name: "lib/schemas.ts",
        pattern: /Please enter a valid email address\./,
      },
      {
        name: "lib/moderation.ts",
        pattern: /Content violates community tone standards/,
      },
    ];

    const chunkViolations: string[] = [];
    for (const chunk of initialChunks) {
      const source = fs.readFileSync(
        path.join(root, ".next", chunk.relativePath),
        "utf8"
      );
      for (const marker of forbiddenMarkers) {
        if (marker.pattern.test(source)) {
          chunkViolations.push(`${chunk.relativePath} contains ${marker.name}`);
        }
      }
    }

    expect(chunkViolations).toEqual([]);
  });

  it("keeps Node crypto and stream polyfills out of all built client JS chunks when .next exists", () => {
    const report = inspectBundleChunks(root);
    if (!report.isBuilt) {
      return;
    }

    const clientJsChunks = report.chunks.filter((chunk) =>
      chunk.relativePath.endsWith(".js")
    );
    expect(clientJsChunks.length).toBeGreaterThan(0);

    const forbiddenPolyfillMarkers: Array<{ name: string; pattern: RegExp }> = [
      { name: "crypto-browserify", pattern: /crypto-browserify/ },
      { name: "readable-stream", pattern: /\bReadableState\b/ },
    ];

    const chunkViolations: string[] = [];
    for (const chunk of clientJsChunks) {
      const source = fs.readFileSync(
        path.join(root, ".next", chunk.relativePath),
        "utf8"
      );
      for (const marker of forbiddenPolyfillMarkers) {
        if (marker.pattern.test(source)) {
          chunkViolations.push(`${chunk.relativePath} contains ${marker.name}`);
        }
      }
    }

    expect(chunkViolations).toEqual([]);
  });
});
