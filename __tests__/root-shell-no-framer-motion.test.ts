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

function collectFramerNamedImports(source: string): string[] {
  const names: string[] = [];
  const pattern =
    /^\s*import\s+(?!type\b)\{([\s\S]*?)\}\s+from\s+["']framer-motion(?:\/[^"']*)?["']/gm;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source)) !== null) {
    for (const part of match[1].split(",")) {
      const cleaned = part
        .trim()
        .replace(/\s+as\s+\w+$/, "")
        .trim();
      if (cleaned) names.push(cleaned);
    }
  }
  return names;
}

describe("root shell static import graph", () => {
  it("keeps framer-motion animation primitives out of app/layout.tsx and allows only MotionConfig in A11yProvider", () => {
    const { visited, framerImporters } = walkStaticGraph("app/layout.tsx");

    // Confirm the five root shell components and A11yProvider are traversed.
    expect(visited.has("components/Navbar.tsx")).toBe(true);
    expect(visited.has("components/ui/Tooltip.tsx")).toBe(true);
    expect(visited.has("components/providers/ToastProvider.tsx")).toBe(true);
    expect(visited.has("components/nav/DesktopNavMenu.tsx")).toBe(true);
    expect(visited.has("components/FooterStatusTicker.tsx")).toBe(true);
    expect(visited.has("components/providers/A11yProvider.tsx")).toBe(true);

    // Only A11yProvider may import framer-motion, and strictly for the
    // lightweight MotionConfig context provider (reducedMotion="user").
    const unexpectedImporters = framerImporters.filter(
      (entry) => entry.file !== "components/providers/A11yProvider.tsx"
    );
    expect(unexpectedImporters).toEqual([]);

    const a11ySource = readFileSync(
      path.join(ROOT, "components/providers/A11yProvider.tsx"),
      "utf8"
    );
    expect(collectFramerNamedImports(a11ySource)).toEqual(["MotionConfig"]);
  });
});
