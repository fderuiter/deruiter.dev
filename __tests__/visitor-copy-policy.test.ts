// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();

interface ForbiddenCopyRule {
  readonly id: string;
  readonly pattern: RegExp;
  readonly message: string;
  readonly excludeFiles?: readonly string[];
}

const FORBIDDEN_VISITOR_COPY_RULES: readonly ForbiddenCopyRule[] = [
  {
    id: "github-issue-url",
    pattern: /https:\/\/github\.com\/fderuiter\/deruiter\.dev\/issues\//,
    message:
      "Do not expose internal GitHub issue URLs in visitor-facing copy or same-tab links.",
  },
  {
    id: "issue-label",
    pattern: /\b(?:Planned in #|Issue #|issue #)/,
    message:
      "Replace internal issue tracker labels with plain-language planned status copy.",
  },
  {
    id: "raw-adr-number",
    pattern: /\bADR\s+\d{4}\b/,
    message:
      "Do not expose raw ADR numbers in visitor-facing strings; keep them in code comments or docs/.",
  },
  {
    id: "lifecycle-reducer",
    pattern: /\blifecycle reducer\b/i,
    message:
      "Replace implementation jargon ('lifecycle reducer') with plain clinical governance copy.",
  },
  {
    id: "inert-typed-patches",
    pattern: /\binert typed patches\b/i,
    message:
      "Replace implementation jargon ('inert typed patches') with plain clinical governance copy.",
  },
  {
    id: "internal-module-path",
    pattern: /["'`][^"'`]*@\/lib\/clinical-platform[^"'`]*["'`]/,
    message:
      "Do not expose internal TypeScript module paths ('@/lib/clinical-platform') in visitor-facing copy.",
  },
  {
    id: "architectural-boundary-block",
    pattern: /\bBlocked at architectural boundary\b/i,
    message:
      "Replace implementation jargon ('Blocked at architectural boundary') with plain clinical governance copy.",
  },
  {
    id: "validated-hero-media",
    pattern: /\bValidated hero media\b/i,
    message:
      "Replace QA-style alt text ('Validated hero media') with a descriptive image alt.",
  },
  {
    id: "easter-egg",
    pattern: /\bEaster Egg\b/i,
    message:
      "Remove 'Easter Egg' banners from non-arcade visitor-facing pages.",
    excludeFiles: ["components/CommandPalette.tsx"],
  },
  {
    id: "rate-limited",
    pattern: /\bRate-Limited\b/i,
    message:
      "Replace backend 'Rate-Limited' badge copy with visitor-friendly language.",
  },
  {
    id: "queued-in-memory",
    pattern: /\bqueued in memory\b/i,
    message:
      "Replace backend storage jargon ('queued in memory') with plain offline-saving copy.",
  },
  {
    id: "durable-storage",
    pattern: /\bdurable storage\b/i,
    message:
      "Replace backend storage jargon ('durable storage') with plain offline-saving copy.",
  },
  {
    id: "post-mortem",
    pattern: /\bpost-mortem\b/i,
    message:
      "Replace 'post-mortem' in visitor-facing feedback UI with 'case study'.",
  },
  {
    id: "content-pillar",
    pattern: /\bcontent pillar\b/i,
    message:
      "Replace internal taxonomy jargon ('content pillar') with plain editorial copy.",
  },
  {
    id: "dispatch-not-found",
    pattern: /\bDISPATCH_NOT_FOUND\b/,
    message:
      "Replace robotic error code ('DISPATCH_NOT_FOUND') with plain 'ERROR 404' copy.",
  },
  {
    id: "case-not-found",
    pattern: /\bCASE_NOT_FOUND\b/,
    message:
      "Replace robotic error code ('CASE_NOT_FOUND') with plain 'ERROR 404' copy.",
  },
  {
    id: "dispatch-unresolved",
    pattern: /\bDispatch Unresolved\b/i,
    message:
      "Replace robotic heading ('Dispatch Unresolved') with plain blog-post recovery copy.",
  },
  {
    id: "case-study-unresolved",
    pattern: /\bCase Study Unresolved\b/i,
    message:
      "Replace robotic heading ('Case Study Unresolved') with plain case-study recovery copy.",
  },
  {
    id: "dispatch-not-found-title",
    pattern: /\bDispatch Not Found\b/i,
    message:
      "Replace internal metadata title ('Dispatch Not Found') with plain 'Blog Post Not Found' copy.",
  },
  {
    id: "database-partition",
    pattern: /\bdatabase partition\b/i,
    message:
      "Replace backend infrastructure jargon ('database partition') with plain-language copy.",
  },
  {
    id: "core-feed",
    pattern: /\bCore Feed\b/i,
    message:
      "Replace robotic navigation label ('Core Feed') with plain-language destination copy.",
  },
  {
    id: "system-labyrinth-exe",
    pattern: /\bSYSTEM_LABYRINTH\.EXE\b/,
    message:
      "Replace terminal filename jargon ('SYSTEM_LABYRINTH.EXE') with plain arcade label copy.",
  },
  {
    id: "idle-standby",
    pattern: /\bIDLE_STANDBY\b/,
    message:
      "Replace robotic status token ('IDLE_STANDBY') with plain arcade status copy.",
  },
];

/**
 * Strips TypeScript/JSX comments and import/export module specifiers so
 * internal ADR/issue comments and module imports are allowed while
 * visitor-facing strings are checked.
 */
function stripCommentsAndImports(source: string): string {
  const withoutComments = source
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, (match) => match.replace(/[^\n]/g, " "))
    .replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, " "))
    .replace(/(^|[^:\\])\/\/.*$/gm, "$1");

  return withoutComments
    .split("\n")
    .map((line) =>
      /^\s*(?:import|export|\})?\s*.*\bfrom\s+["']@\/lib\/clinical-platform/.test(
        line
      )
        ? ""
        : line
    )
    .join("\n");
}

function findForbiddenVisitorCopy(source: string, file?: string): string[] {
  const cleaned = stripCommentsAndImports(source);
  const violations: string[] = [];

  for (const rule of FORBIDDEN_VISITOR_COPY_RULES) {
    if (file && rule.excludeFiles?.includes(file)) continue;
    if (rule.pattern.test(cleaned)) {
      violations.push(`[${rule.id}] ${rule.message}`);
    }
  }

  return violations;
}

const SCANNED_PATHS = [
  "app",
  "components",
  "lib/clinical-ai-governance.ts",
  "lib/platform-architecture.ts",
  "lib/clinical-journey.ts",
];

const EXCLUDED_PREFIXES = [
  "app/api/",
  "app/admin/",
  "components/admin/",
  "components/arcade/",
  "components/retro-labyrinth/",
  "components/RetroLabyrinthSkeleton.tsx",
];

const EXTENSIONS = /\.(?:ts|tsx)$/;

function isExcludedPath(relative: string): boolean {
  return EXCLUDED_PREFIXES.some(
    (prefix) => relative === prefix || relative.startsWith(prefix)
  );
}

function collectFiles(relative: string): string[] {
  if (isExcludedPath(relative)) return [];
  const absolute = path.join(root, relative);
  let stats;
  try {
    stats = statSync(absolute);
  } catch {
    return [];
  }
  if (stats.isFile()) return EXTENSIONS.test(relative) ? [relative] : [];
  return readdirSync(absolute).flatMap((entry) =>
    collectFiles(path.posix.join(relative, entry))
  );
}

const scannedFiles = SCANNED_PATHS.flatMap(collectFiles);

describe("findForbiddenVisitorCopy", () => {
  it("flags forbidden internal jargon in visitor-facing fixtures", () => {
    const forbiddenFixtures = [
      'const href = "https://github.com/fderuiter/deruiter.dev/issues/2974";',
      "<span>Planned in #2776</span>",
      "<a href='/x'>Issue #3209</a>",
      "<a href='/x'>issue #2647</a>",
      'const summary = "Implements ADR 0035 and ADR 0067 provenance gates.";',
      'const note = "Under ADR 0070 only GitHub Actions writes to them.";',
      'const check = "ADR 0065 keeps derivations deterministic.";',
      'const mechanism = "Uses a lifecycle reducer for state transitions.";',
      'const guard = "Restricts proposals to inert typed patches.";',
      'const ref = "scoreVendors in @/lib/clinical-platform.";',
      'const gate = "Blocked at architectural boundary: keep deterministic.";',
      '<img alt="Validated hero media for CRF.xl" />',
      "<span>Fluent Design Accent Active (Easter Egg)</span>",
      "<span>Anonymous • Rate-Limited</span>",
      'const msg = "Your feedback is queued in memory until durable storage recovers.";',
      'const placeholder = "Observations from reading this post-mortem...";',
      "<p>Matched by architecture domain, content pillar, and tags.</p>",
      'const badge = "DISPATCH_NOT_FOUND";',
      'const badge = "CASE_NOT_FOUND";',
      'const title = "Dispatch Unresolved";',
      'const title = "Case Study Unresolved";',
      'const meta = { title: "Dispatch Not Found" };',
      'const desc = "Not published to the active database partition.";',
      'const cta = "Return to Core Feed";',
      "<span>SYSTEM_LABYRINTH.EXE</span>",
      "<span>IDLE_STANDBY</span>",
    ];

    for (const fixture of forbiddenFixtures) {
      expect(findForbiddenVisitorCopy(fixture), fixture).not.toEqual([]);
    }
  });

  it("allows plain visitor copy, module imports, and internal code comments", () => {
    const allowedFixtures = [
      "// Internal note: ADR 0035, ADR 0065, ADR 0067, ADR 0070, Issue #2974",
      "/* Planned in #2776 and https://github.com/fderuiter/deruiter.dev/issues/2776 */",
      "{/* CRF.xl comment referencing ADR 0067 and issue #2647 */}",
      'import { scoreVendors } from "@/lib/clinical-platform";',
      'const label = "Planned";',
      'const status = "Your feedback is saved on this device and will send automatically once your connection returns.";',
      'const badge = "No sign-in required";',
      'const link = "Inspect the stack";',
    ];

    for (const fixture of allowedFixtures) {
      expect(findForbiddenVisitorCopy(fixture), fixture).toEqual([]);
    }
  });
});

describe("visitor-facing surfaces contain no internal jargon or same-tab issue links", () => {
  it("scans the expected visitor-facing clinical, platform, writing, and footer files", () => {
    expect(scannedFiles.length).toBeGreaterThan(20);
  });

  it.each(scannedFiles)("%s", (file) => {
    const source = readFileSync(path.join(root, file), "utf8");
    expect(findForbiddenVisitorCopy(source, file)).toEqual([]);
  });
});
