// @vitest-environment node
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const RESOLVE_EXTENSIONS = [
  "",
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  "/index.ts",
  "/index.tsx",
];

function resolveLocalImport(
  fromFile: string,
  specifier: string
): string | null {
  let base: string;
  if (specifier.startsWith("@/")) {
    base = path.join(ROOT, specifier.slice(2));
  } else if (specifier.startsWith(".")) {
    base = path.resolve(path.dirname(fromFile), specifier);
  } else {
    return null;
  }

  for (const ext of RESOLVE_EXTENSIONS) {
    const candidate = base + ext;
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

function collectStaticImportSpecifiers(source: string): string[] {
  const specifiers: string[] = [];
  const patterns = [
    /^\s*import\s+(?!type\b)(?:[\s\S]*?from\s+)?["']([^"']+)["']/gm,
    /^\s*export\s+(?!type\b)(?:\*|\{[\s\S]*?\})\s+from\s+["']([^"']+)["']/gm,
  ];
  for (const pattern of patterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(source)) !== null) {
      if (match[1]) {
        specifiers.push(match[1]);
      }
    }
  }
  return specifiers;
}

function walkStaticGraph(entryRelPath: string) {
  const visited = new Set<string>();
  const framerImporters: Array<{ file: string; trail: string[] }> = [];

  const visit = (absFile: string, trail: string[]) => {
    if (visited.has(absFile)) return;
    visited.add(absFile);

    const relFile = path.relative(ROOT, absFile).replace(/\\/g, "/");
    const nextTrail = [...trail, relFile];
    const source = readFileSync(absFile, "utf8");

    for (const specifier of collectStaticImportSpecifiers(source)) {
      if (
        specifier === "framer-motion" ||
        specifier.startsWith("framer-motion/")
      ) {
        framerImporters.push({ file: relFile, trail: nextTrail });
      }
      const resolved = resolveLocalImport(absFile, specifier);
      if (resolved) {
        visit(resolved, nextTrail);
      }
    }
  };

  visit(path.join(ROOT, entryRelPath), []);
  return {
    visited: new Set(
      Array.from(visited, (file) =>
        path.relative(ROOT, file).replace(/\\/g, "/")
      )
    ),
    framerImporters,
  };
}

describe("root shell static import graph", () => {
  it("keeps framer-motion out of app/layout.tsx and all static root shell dependencies", () => {
    const { visited, framerImporters } = walkStaticGraph("app/layout.tsx");

    // Confirm the five root shell components are actually traversed.
    expect(visited.has("components/Navbar.tsx")).toBe(true);
    expect(visited.has("components/ui/Tooltip.tsx")).toBe(true);
    expect(visited.has("components/providers/ToastProvider.tsx")).toBe(true);
    expect(visited.has("components/nav/DesktopNavMenu.tsx")).toBe(true);
    expect(visited.has("components/FooterStatusTicker.tsx")).toBe(true);

    expect(framerImporters).toEqual([]);
  });
});
