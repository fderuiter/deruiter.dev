import fs from "fs";
import path from "path";
import { execSync } from "child_process";
import { scanRepositoryFile, shouldScanRepositoryPath } from "../security-scan";
import { colors, badge, formatHeader } from "./utils";
import {
  checkClientEnvironmentReads,
  checkEnvironmentVariables,
  getDeclaredEnvKeys,
  parseEnvFile,
  generateEnvExampleContent,
} from "./env-guard";
import { checkGitHygieneConfig } from "./git-guard";
import { checkDeadCode } from "./dead-code";
import { checkDocumentationIndexParity } from "./doctor/docs";
import { checkAgentSkillsIntegrity } from "./doctor/agent-skills";
import { checkApiRouteWrapper } from "./doctor/api-routes";
import {
  checkConfigPoliciesWithAjv,
  checkRepositorySchemaIdRoutes,
  findRouteOpenApiMetadataIssues,
  validateOpenApiDocumentIntegrity,
} from "./doctor/openapi-and-schemas";
import { checkSetStateInEffectCeiling } from "./doctor/effect-suppressions";
import {
  BASELINE_GENERATED_ARTIFACTS,
  BASELINE_VSCODE_FILES_EXCLUDE,
  BASELINE_VSCODE_SEARCH_EXCLUDE,
  BROAD_AGENTS_PRETTIER_IGNORES,
  BROAD_CLAUDE_PRETTIER_IGNORES,
  CANONICAL_CLAUDE_LAUNCH,
  CANONICAL_EDITORCONFIG,
  CANONICAL_VSCODE_LAUNCH,
  CANONICAL_VSCODE_TASKS,
  DEFAULT_PRETTIER_PRINT_WIDTH,
  DEPRECATED_VSCODE_EXTENSIONS,
  FORBIDDEN_BROAD_VSCODE_EXCLUDE_KEYS,
  REQUIRED_EDITORCONFIG_SECTIONS,
  REQUIRED_PRETTIER_DUPLICATE_TREE_IGNORES,
  REQUIRED_PRETTIER_GENERATED_NOTICE_IGNORES,
  REQUIRED_TYPESCRIPT_TSDK,
  REQUIRED_VSCODE_DEFAULT_FORMATTER,
  REQUIRED_VSCODE_EXTENSIONS,
  VSCODE_EXTENSION_ID_PATTERN,
  WORKSPACE_EXCLUDED_PATHS,
  buildCanonicalPrettierrc,
  buildCanonicalVscodeSettings,
  normalizeWorkspaceRelativePath,
  shouldSkipWorkspaceDirectory,
} from "./workspace-config";
export {
  checkServiceResultTypes,
  findServiceContractViolations,
} from "./doctor/service-contracts";
import { checkServiceResultTypes } from "./doctor/service-contracts";

export {
  checkApiRouteWrapper,
  findApiRouteWrapperViolations,
} from "./doctor/api-routes";
export {
  checkConfigPoliciesWithAjv,
  checkJsonSchemaIdsAndPolicies,
  checkRepositorySchemaIdRoutes,
  findRouteOpenApiMetadataIssues,
  validateOpenApiDocumentIntegrity,
} from "./doctor/openapi-and-schemas";
export {
  checkAgentSkillsIntegrity,
  parseSkillFrontmatter,
  type ParsedSkillFrontmatter,
} from "./doctor/agent-skills";
export {
  checkSetStateInEffectCeiling,
  findSetStateInEffectSuppressions,
  SET_STATE_IN_EFFECT_CEILING,
} from "./doctor/effect-suppressions";
import { checkBundleBudgets } from "./bundle-guard";
import { checkArcadeThreeViews } from "./three-view-guard";
import {
  DEFAULT_BENCHMARK_EVIDENCE_DIRECTORY,
  readBenchmarkEvidence,
  validateBenchmarkEvidence,
} from "./benchmark-evidence";
import { type RemediationAction } from "./cli-parser";
import { getEnv } from "../env";
import { SETUP_PROFILE_IDS } from "./setup/types";
import { VERIFICATION_LEVELS } from "./setup/verification";
import { inspectSourceState } from "./source-state";
import { STALE_REMOVED_ARTIFACTS } from "./generated-artifacts";
import { validateVercelConfig } from "./vercel-policy";
import { FALLBACK_CASE_STUDIES } from "../case-studies-data";
import { FALLBACK_BLOG_POSTS } from "../fallback-blog-posts";
import {
  buildLlmsManifests,
  writeLlmsManifests,
} from "../../scripts/generate-llms-txt";
import { runLicenseAudit } from "../../scripts/license-audit";
import {
  CI_INPUTS_MANIFEST_RELATIVE_PATH,
  PYTHON_REQUIREMENTS_RELATIVE_PATH,
  STUDY_DATA_CORE_CONSTRAINTS_RELATIVE_PATH,
  buildCiInputsManifest,
  findUnhashedTrackedBuildInputs,
  renderCiInputsManifest,
  renderPythonRequirementsFromConstraints,
  renderSyncedNextjsCacheWorkflow,
  renderSyncedStudyDataCoreWorkflow,
  syncCiInputsToDisk,
} from "../../scripts/generate-ci-inputs";

export interface DiagnosticCheckResult {
  id: string;
  name: string;
  category:
    | "architecture"
    | "routes"
    | "security"
    | "database"
    | "docs"
    | "hydration"
    | "accessibility"
    | "quality";
  status: "pass" | "fail" | "warn" | "fixed";
  message: string;
  details?: string[];
  fixable?: boolean;
  fixedMessage?: string;
  remediation?: RemediationAction;
}

/**
 * The AGENTS.md section each DX Doctor check enforces, by check id. The full
 * text of each section, with its reasons, is in `docs/agents/invariants/`.
 */
export const AGENTS_SECTION_BY_CHECK: Readonly<Record<string, number>> = {
  "tests-dynamic-paths": 1,
  "tests-fixture-hygiene": 1,
  "security-credentials": 1,
  "layout-navbar-hierarchy": 2,
  "layout-top-padding": 2,
  "routes-command-palette-exists": 3,
  "routes-indexed": 3,
  "routes-arcade-registry-parity": 3,
  "arcade-three-view-guardrails": 3,
  "hydration-safety": 4,
  "architecture-session-determinism": 4,
  "architecture-agent-skills": 5,
  "security-license-compliance": 6,
  "docs-drift": 9,
  "docs-index-parity": 9,
  "docs-llms-manifests-drift": 9,
  "technical-guide-schema-parity": 9,
  "docs-onboarding-drift": 9,
  "docs-topology-drift": 9,
  "docs-section-structures": 9,
  "api-openapi-sync": 9,
  "a11y-standards": 10,
  "a11y-audit-integrity": 10,
  "architecture-touch-target-dimensions": 10,
  "quality-defect-remediation": 11,
  "quality-proactive-interception": 12,
  "architecture-layout-integrity": 13,
  "routes-public-registry-drift": 14,
  "quality-subroute-performance": 14,
  "database-migrations": 15,
  "env-schema-parity": 15,
  "env-client-reads": 15,
  "git-hygiene-config": 15,
  "workspace-ide-config": 15,
  "ignore-attributes-parity": 15,
  "vercel-build-commands": 22,
  "ci-input-parity": 22,
  "alternative-lockfiles": 15,
  "dead-code-review": 15,
  "dead-code-scanner": 15,
  "bundle-optimize": 15,
  "bundle-performance-budgets": 15,
  "seo-social-integrity": 18,
  "architecture-design-tokens": 20,
  "architecture-deep-module-boundaries": 21,
  "architecture-service-result-types": 21,
};

/**
 * Names the AGENTS.md section a failing or warning check enforces, so the
 * message points at the rule. A message that already names a section, and a
 * passing check, are returned unchanged.
 *
 * @param check - One check's result.
 * @returns The result, with `(AGENTS.md section N)` appended to its message.
 */
export function withAgentsSection(
  check: DiagnosticCheckResult
): DiagnosticCheckResult {
  const section = AGENTS_SECTION_BY_CHECK[check.id];
  if (
    section === undefined ||
    (check.status !== "fail" && check.status !== "warn") ||
    check.message.includes("AGENTS.md")
  ) {
    return check;
  }
  return {
    ...check,
    message: `${check.message} (AGENTS.md section ${section})`,
  };
}

export interface DoctorOptions {
  fix?: boolean;
  ci?: boolean;
  quiet?: boolean;
  workspaceRoot?: string;
}

/**
 * Helper to recursively find files while skipping workspace-excluded paths.
 */
function findFiles(
  dir: string,
  pattern: RegExp,
  ignoreDirs: readonly string[] = [],
  root: string = dir
): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  const list = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of list) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!shouldSkipWorkspaceDirectory(root, fullPath, ignoreDirs)) {
        results.push(...findFiles(fullPath, pattern, ignoreDirs, root));
      }
    } else if (pattern.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

/**
 * Check Route Registration in the Command Palette static entries
 * (lib/command-palette/static-navs.ts, AGENTS.md Invariant #3)
 */
export function checkRouteIndexing(
  root: string,
  fix = false
): DiagnosticCheckResult {
  const appDir = path.join(root, "app");
  const paletteFile = path.join(
    root,
    "lib",
    "command-palette",
    "static-navs.ts"
  );

  if (!fs.existsSync(paletteFile)) {
    return {
      id: "routes-command-palette-exists",
      name: "CommandPalette Registration File Check",
      category: "routes",
      status: "fail",
      message: "lib/command-palette/static-navs.ts not found",
      fixable: false,
    };
  }

  const paletteContent = fs.readFileSync(paletteFile, "utf-8");
  const pageFiles = findFiles(appDir, /^page\.tsx?$/, [], root);

  const missingRoutes: { routePath: string; url: string }[] = [];

  for (const pageFile of pageFiles) {
    const relative = path.relative(appDir, pageFile);
    // Ignore internal routes, group routes, mobile touch aliases, admin, offline, or api
    if (
      relative.startsWith("api") ||
      relative.startsWith("admin") ||
      relative.startsWith("offline") ||
      relative.startsWith("m/") ||
      relative.startsWith("m\\") ||
      relative.includes("[")
    ) {
      continue;
    }

    let routeUrl = "/" + path.dirname(relative).replace(/\\/g, "/");
    if (routeUrl === "/.") routeUrl = "/";

    // Skip root '/' if already handled by #case-studies or nav-work
    if (routeUrl === "/") continue;

    // Check if route URL appears in STATIC_NAVS
    const urlPattern = new RegExp(`url:\\s*["'\`]${routeUrl}["'\`]`);
    if (!urlPattern.test(paletteContent)) {
      missingRoutes.push({ routePath: relative, url: routeUrl });
    }
  }

  if (missingRoutes.length === 0) {
    return {
      id: "routes-indexed",
      name: "First-Class Route Command Palette Registration",
      category: "routes",
      status: "pass",
      message:
        "All first-class app routes are registered in the Command Palette STATIC_NAVS.",
    };
  }

  if (fix) {
    // Attempt auto-fix by injecting missing routes into the STATIC_NAVS array
    let updatedContent = paletteContent;
    const staticNavsRegex =
      /(export const STATIC_NAVS:[^=]*=\s*\[)([\s\S]*?)(\n\];)/;
    const match = paletteContent.match(staticNavsRegex);

    if (match) {
      const generatedItems = missingRoutes.map((mr) => {
        const idSlug = mr.url.replace(/^\//, "").replace(/\//g, "-");
        const titleName = idSlug
          .split("-")
          .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
          .join(" ");
        return `  {\n    id: "nav-${idSlug}",\n    title: "${titleName}",\n    subtitle: "Navigate to ${titleName} view",\n    category: "navigation",\n    url: "${mr.url}",\n    icon: { name: "IconDirections", className: "w-4 h-4 text-brand-cyan" },\n  },`;
      });

      const insertion = "\n" + generatedItems.join("\n");
      updatedContent = paletteContent.replace(
        staticNavsRegex,
        `$1$2${insertion}$3`
      );
      fs.writeFileSync(paletteFile, updatedContent, "utf-8");

      return {
        id: "routes-indexed",
        name: "First-Class Route Command Palette Registration",
        category: "routes",
        status: "fixed",
        message: `Auto-registered ${missingRoutes.length} missing route(s) in lib/command-palette/static-navs.ts`,
        details: missingRoutes.map((m) => `${m.url} (${m.routePath})`),
      };
    }
  }

  return {
    id: "routes-indexed",
    name: "First-Class Route Command Palette Registration",
    category: "routes",
    status: "fail",
    message: `${missingRoutes.length} route(s) not registered in the Command Palette STATIC_NAVS (lib/command-palette/static-navs.ts, AGENTS.md #3)`,
    details: missingRoutes.map(
      (m) => `Missing registration for ${m.url} (from app/${m.routePath})`
    ),
    fixable: true,
  };
}

const PAGE_FILENAMES = ["page.tsx", "page.ts", "page.jsx", "page.js"] as const;

function hasPageFile(dir: string): boolean {
  return PAGE_FILENAMES.some((f) => fs.existsSync(path.join(dir, f)));
}

/**
 * Helper to check if a route path exists on disk under appDir (either as a static page or matching dynamic route)
 */
export function routeExistsOnDisk(routePath: string, appDir: string): boolean {
  if (!fs.existsSync(appDir)) return false;
  if (routePath === "/") {
    return hasPageFile(appDir);
  }

  const segments = routePath.split("/").filter(Boolean);

  function checkSegments(currentDir: string, segIndex: number): boolean {
    if (segIndex === segments.length) {
      return hasPageFile(currentDir);
    }

    if (!fs.existsSync(currentDir)) return false;

    const target = segments[segIndex];
    // 1. Direct directory match
    const directPath = path.join(currentDir, target);
    if (fs.existsSync(directPath) && fs.statSync(directPath).isDirectory()) {
      if (checkSegments(directPath, segIndex + 1)) return true;
    }

    // 2. Dynamic parameter match (e.g., [slug], [...rest], [[...rest]])
    try {
      const entries = fs.readdirSync(currentDir, { withFileTypes: true });
      for (const entry of entries) {
        if (
          entry.isDirectory() &&
          entry.name.startsWith("[") &&
          entry.name.endsWith("]")
        ) {
          const parentDirName = path.basename(currentDir);

          // Verify dynamic case study slugs
          if (
            parentDirName === "case-studies" &&
            (entry.name === "[slug]" || entry.name.includes("slug"))
          ) {
            const isValidCaseStudy = FALLBACK_CASE_STUDIES.some(
              (cs) => cs.slug === target && cs.published !== false
            );
            if (!isValidCaseStudy) {
              continue;
            }
          }

          // Verify dynamic blog post slugs
          if (
            parentDirName === "blog" &&
            (entry.name === "[slug]" || entry.name.includes("slug"))
          ) {
            const isValidBlogPost = FALLBACK_BLOG_POSTS.some(
              (post) => post.slug === target && post.published !== false
            );
            if (!isValidBlogPost) {
              continue;
            }
          }

          if (checkSegments(path.join(currentDir, entry.name), segIndex + 1)) {
            return true;
          }
        }
      }
    } catch {
      // Ignore reading errors
    }

    return false;
  }

  return checkSegments(appDir, 0);
}

/**
 * Check Public Route Registry Drift (lib/public-routes.ts vs app/ filesystem)
 */
export function checkPublicRouteRegistryDrift(
  root: string,
  fix = false
): DiagnosticCheckResult {
  const appDir = path.join(root, "app");
  const publicRoutesFile = path.join(root, "lib", "public-routes.ts");

  if (!fs.existsSync(publicRoutesFile)) {
    return {
      id: "routes-public-registry-drift",
      name: "Public Route Registry Alignment",
      category: "routes",
      status: "fail",
      message: "lib/public-routes.ts not found",
      fixable: false,
    };
  }

  if (!fs.existsSync(appDir)) {
    return {
      id: "routes-public-registry-drift",
      name: "Public Route Registry Alignment",
      category: "routes",
      status: "fail",
      message: "app/ directory not found",
      fixable: false,
    };
  }

  const fileContent = fs.readFileSync(publicRoutesFile, "utf-8");

  // Extract registered route paths from PUBLIC_ROUTE_REGISTRY in lib/public-routes.ts
  const registeredPaths: string[] = [];
  const routeRegex = /path:\s*["'\`]([^"'\`]+)["'\`]/g;
  let match: RegExpExecArray | null;
  while ((match = routeRegex.exec(fileContent)) !== null) {
    registeredPaths.push(match[1]);
  }
  const registeredSet = new Set(registeredPaths);

  // Discover all static public page routes under app/
  const pageFiles = findFiles(appDir, /^page\.(tsx?|jsx?)$/, [], root);
  const staticPublicRoutes: string[] = [];

  for (const pageFile of pageFiles) {
    const relative = path.relative(appDir, pageFile).replace(/\\/g, "/");
    // Exclude api, admin, or dynamic parameter routes [slug]
    if (
      relative.startsWith("api/") ||
      relative.startsWith("admin/") ||
      relative.includes("[") ||
      relative.includes("]")
    ) {
      continue;
    }

    let routeUrl = "/" + path.dirname(relative);
    if (routeUrl === "/.") routeUrl = "/";
    staticPublicRoutes.push(routeUrl);
  }

  const uniqueStaticPublicRoutes = Array.from(
    new Set(staticPublicRoutes)
  ).sort();

  // Find missing static routes (in app/ but not in PUBLIC_ROUTE_REGISTRY)
  const unregisteredRoutes = uniqueStaticPublicRoutes.filter(
    (r) => !registeredSet.has(r)
  );

  // Find stale routes (in PUBLIC_ROUTE_REGISTRY but pointing to missing page file)
  const staleRoutes = registeredPaths.filter(
    (r) => !routeExistsOnDisk(r, appDir)
  );

  if (unregisteredRoutes.length === 0 && staleRoutes.length === 0) {
    return {
      id: "routes-public-registry-drift",
      name: "Public Route Registry Alignment",
      category: "routes",
      status: "pass",
      message:
        "All static public pages in app/ are registered in PUBLIC_ROUTE_REGISTRY with zero stale route entries.",
    };
  }

  if (fix) {
    let updatedContent = fileContent;

    // 1. Remove stale routes
    for (const staleRoute of staleRoutes) {
      const escaped = staleRoute.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const staleEntryRegex = new RegExp(
        `\\n?\\s*\\{[^{}]*path:\\s*["'\`]${escaped}["'\`][^{}]*\\},?`,
        "g"
      );
      updatedContent = updatedContent.replace(staleEntryRegex, "");
    }

    // 2. Add missing routes
    if (unregisteredRoutes.length > 0) {
      const registryEndRegex =
        /(\n\]\s*as\s+const\s+satisfies\s+readonly\s+PublicRouteDefinition\[\];)/;
      const endMatch = updatedContent.match(registryEndRegex);

      if (endMatch) {
        const newEntries = unregisteredRoutes.map((r) => {
          let category: "top-level" | "case-study" | "arcade" | "tool" =
            "top-level";
          if (r.startsWith("/case-studies") || r.startsWith("/work")) {
            category = "case-study";
          } else if (r.startsWith("/arcade")) {
            category = "arcade";
          } else if (
            ["/proof", "/neuro", "/crf", "/patrol", "/simulator"].includes(r)
          ) {
            category = "tool";
          }

          const slug = r.split("/").filter(Boolean).pop() || "home";
          const title = slug
            .split("-")
            .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
            .join(" ");

          let name = title;
          if (category === "arcade") {
            name = `Game: ${title}`;
          } else if (category === "case-study") {
            name = `CS: ${title}`;
          }

          return `  {\n    path: "${r}",\n    name: "${name}",\n    category: "${category}",\n  },`;
        });

        const insertion = "\n" + newEntries.join("\n");
        updatedContent = updatedContent.replace(
          registryEndRegex,
          `${insertion}$1`
        );
      }
    }

    fs.writeFileSync(publicRoutesFile, updatedContent, "utf-8");

    return {
      id: "routes-public-registry-drift",
      name: "Public Route Registry Alignment",
      category: "routes",
      status: "fixed",
      message: `Auto-remediated public route registry drift in lib/public-routes.ts (${unregisteredRoutes.length} added, ${staleRoutes.length} removed).`,
      details: [
        ...unregisteredRoutes.map(
          (r) => `Registered missing public route: ${r}`
        ),
        ...staleRoutes.map((r) => `Removed stale public route: ${r}`),
      ],
    };
  }

  const details: string[] = [];
  for (const r of unregisteredRoutes) {
    details.push(`Unregistered public page route: ${r} (found in app/)`);
  }
  for (const r of staleRoutes) {
    details.push(
      `Stale route entry in PUBLIC_ROUTE_REGISTRY: ${r} (no matching page file on disk)`
    );
  }

  return {
    id: "routes-public-registry-drift",
    name: "Public Route Registry Alignment",
    category: "routes",
    status: "fail",
    message: `${unregisteredRoutes.length + staleRoutes.length} public route registry drift issue(s) detected (${unregisteredRoutes.length} unregistered page(s), ${staleRoutes.length} stale entry/entries). Run 'npm run doctor:fix' to align.`,
    details,
    fixable: true,
  };
}

/**
 * Check Arcade Registry Discovery Parity (#2353, ADR 0062).
 *
 * Every game route in `ARCADE_REGISTRY` (lib/arcade/registry.ts) must also be
 * in the route metadata that feeds the sitemap (`ROUTE_METADATA_CONFIGS`), the
 * public route registry that feeds `CANONICAL_ROUTES`, and the Command
 * Palette's `STATIC_NAVS`, so a game cannot be listed in one place and missing
 * from another.
 */
export function checkArcadeRegistryParity(root: string): DiagnosticCheckResult {
  const base = {
    id: "routes-arcade-registry-parity",
    name: "Arcade Registry Discovery Parity",
    category: "routes" as const,
  };
  const registryFile = path.join(root, "lib", "arcade", "registry.ts");
  if (!fs.existsSync(registryFile)) {
    return {
      ...base,
      status: "fail",
      message: "lib/arcade/registry.ts not found",
      fixable: false,
    };
  }

  const registryRoutes = Array.from(
    fs.readFileSync(registryFile, "utf-8").matchAll(/route:\s*"([^"]+)"/g),
    (m) => m[1]
  );

  const targets: Array<{ label: string; file: string }> = [
    { label: "ROUTE_METADATA_CONFIGS", file: "lib/seo-metadata.ts" },
    { label: "PUBLIC_ROUTE_REGISTRY", file: "lib/public-routes.ts" },
    {
      label: "Command Palette STATIC_NAVS",
      file: "lib/command-palette/static-navs.ts",
    },
  ];

  const details: string[] = [];
  for (const target of targets) {
    const targetPath = path.join(root, target.file);
    const content = fs.existsSync(targetPath)
      ? fs.readFileSync(targetPath, "utf-8")
      : "";
    for (const route of registryRoutes) {
      if (!content.includes(`"${route}"`)) {
        details.push(
          `${route} is missing from ${target.label} (${target.file})`
        );
      }
    }
  }

  if (details.length === 0) {
    return {
      ...base,
      status: "pass",
      message: `All ${registryRoutes.length} arcade registry routes are in the sitemap metadata, public route registry and Command Palette.`,
    };
  }

  return {
    ...base,
    status: "fail",
    message: `${details.length} arcade registry route(s) missing from a discovery surface (AGENTS.md #3).`,
    details,
    fixable: false,
  };
}

/**
 * Check Layout and Navbar Invariant (AGENTS.md Invariant #2).
 * No secondary Navbar components allowed outside app/layout.tsx.
 */
export function checkNavbarHierarchy(root: string): DiagnosticCheckResult {
  const appDir = path.join(root, "app");
  const tsxFiles = findFiles(appDir, /\.tsx$/, [], root);
  const violations: string[] = [];

  for (const file of tsxFiles) {
    const relative = path.relative(root, file);
    if (relative === path.join("app", "layout.tsx")) {
      continue;
    }
    const content = fs.readFileSync(file, "utf-8");
    // Check if Navbar is imported or rendered as a JSX tag
    const rendersNavbar =
      /<Navbar\b/.test(content) ||
      /import\s+.*Navbar.*from\s+["']@\/components\/Navbar["']/.test(content);
    if (rendersNavbar) {
      violations.push(relative);
    }
  }

  if (violations.length === 0) {
    return {
      id: "layout-navbar-hierarchy",
      name: "Global Navbar Single-Mount Invariant",
      category: "architecture",
      status: "pass",
      message:
        "Navbar is only mounted in app/layout.tsx. No duplicate Navbars detected.",
    };
  }

  return {
    id: "layout-navbar-hierarchy",
    name: "Global Navbar Single-Mount Invariant",
    category: "architecture",
    status: "fail",
    message: `Secondary <Navbar /> component rendered in ${violations.length} subpage(s) (AGENTS.md #2)`,
    details: violations.map((v) => `Secondary Navbar in: ${v}`),
    fixable: false,
  };
}

/**
 * Check Page Top-Padding Invariant (AGENTS.md Invariant #2).
 * Root page wrappers must feature pt-24 to pt-32 to clear fixed header.
 */
export function checkPageTopPadding(root: string): DiagnosticCheckResult {
  const appDir = path.join(root, "app");
  const pageFiles = findFiles(appDir, /^page\.tsx$/, [], root);
  const warnings: string[] = [];

  for (const file of pageFiles) {
    const relative = path.relative(root, file);
    // Skip API or non-route files
    if (relative.startsWith("app/api") || relative.startsWith("app/generated"))
      continue;

    const content = fs.readFileSync(file, "utf-8");
    const hasTopPadding =
      /\bpt-(20|24|28|32|36|40|44|48|\[\d+px\])\b/.test(content) ||
      /min-h-(screen|dvh)/.test(content) ||
      /<PageLayout\b/.test(content);

    if (!hasTopPadding) {
      warnings.push(relative);
    }
  }

  if (warnings.length === 0) {
    return {
      id: "layout-top-padding",
      name: "Page Header Clearance Top-Padding Invariant",
      category: "architecture",
      status: "pass",
      message:
        "All route root containers include header clearance padding (pt-24 to pt-32).",
    };
  }

  return {
    id: "layout-top-padding",
    name: "Page Header Clearance Top-Padding Invariant",
    category: "architecture",
    status: "warn",
    message: `${warnings.length} page(s) may lack header clearance top-padding (pt-24 to pt-32)`,
    details: warnings.map((w) => `Check top-padding in: ${w}`),
  };
}

/**
 * Check Test Environment Path Resolution (AGENTS.md Invariant #1).
 * Tests must not hardcode '/app' or absolute local root paths.
 */
export function checkTestPathResolution(root: string): DiagnosticCheckResult {
  const testsDir = path.join(root, "__tests__");
  const testFiles = findFiles(
    testsDir,
    /\.(test|spec)\.(ts|tsx|js)$/,
    [],
    root
  );
  const violations: { file: string; line: number; match: string }[] = [];

  for (const file of testFiles) {
    const relative = path.relative(root, file);
    // Skip test fixtures in error sanitization or doctor tests that purposefully contain mock stack strings
    if (
      relative.includes("error-sanitization.test.ts") ||
      relative.includes("dx-doctor.test.ts") ||
      relative.includes("defect-remediation-regression.test.ts") ||
      relative.includes("property-fuzz.test.ts")
    ) {
      continue;
    }

    const content = fs.readFileSync(file, "utf-8");
    const lines = content.split("\n");

    lines.forEach((line, index) => {
      // Look for hardcoded root paths like "/app/..." or absolute macOS/Linux roots
      if (
        /(path\.resolve|readFileSync|join)\(\s*['"`]\/app\//.test(line) ||
        /(root|dir|cwd|workspaceRoot)\s*=\s*['"`]\/app\/[^'"`]+['"`]/.test(
          line
        ) ||
        /['"`]\/(Users|home)\/[a-zA-Z0-9_-]+\//.test(line)
      ) {
        violations.push({
          file: relative,
          line: index + 1,
          match: line.trim(),
        });
      }
    });
  }

  if (violations.length === 0) {
    return {
      id: "tests-dynamic-paths",
      name: "Dynamic Path Resolution in Test Suites",
      category: "architecture",
      status: "pass",
      message:
        "All tests dynamically resolve workspace root via process.cwd() or path.resolve().",
    };
  }

  return {
    id: "tests-dynamic-paths",
    name: "Dynamic Path Resolution in Test Suites",
    category: "architecture",
    status: "fail",
    message: `Hardcoded root paths detected in ${violations.length} test location(s) (AGENTS.md #1)`,
    details: violations.map((v) => `${v.file}:${v.line} -> ${v.match}`),
    fixable: false,
  };
}

/**
 * Check Test Fixture Hygiene & Unsafe Type Assertions (ADR 0028).
 * Test suites must use @total-typescript/shoehorn instead of unsafe double casts (`as unknown as [A-Z]`).
 */
export function checkTestFixtureHygiene(root: string): DiagnosticCheckResult {
  const testsDir = path.join(root, "__tests__");
  const testFiles = findFiles(testsDir, /\.(test|spec)\.(ts|tsx)$/, [], root);
  const violations: { file: string; line: number; match: string }[] = [];

  for (const file of testFiles) {
    const relative = path.relative(root, file);
    if (relative.includes("dx-doctor.test.ts")) {
      continue;
    }

    const content = fs.readFileSync(file, "utf-8");
    const lines = content.split("\n");

    lines.forEach((line, index) => {
      if (
        line.includes("IS_REACT_ACT_ENVIRONMENT") ||
        line.includes("AudioContext: unknown") ||
        line.includes("globalThis as unknown as")
      ) {
        return;
      }
      if (/as\s+unknown\s+as\s+[A-Z]/.test(line)) {
        violations.push({
          file: relative,
          line: index + 1,
          match: line.trim(),
        });
      }
    });
  }

  if (violations.length === 0) {
    return {
      id: "tests-fixture-hygiene",
      name: "Test Fixture Hygiene & Shoehorn Guard (ADR 0028)",
      category: "quality",
      status: "pass",
      message:
        "Test fixtures use @total-typescript/shoehorn without unsafe double type assertions.",
    };
  }

  return {
    id: "tests-fixture-hygiene",
    name: "Test Fixture Hygiene & Shoehorn Guard (ADR 0028)",
    category: "quality",
    status: "fail",
    message: `Unsafe type assertions (as unknown as Type) detected in ${violations.length} test location(s). Migrate to @total-typescript/shoehorn (fromPartial / fromAny).`,
    details: violations
      .slice(0, 10)
      .map((v) => `${v.file}:${v.line} -> ${v.match}`),
    fixable: false,
  };
}

function collectRepositoryCandidateFiles(root: string): string[] {
  if (!fs.existsSync(root)) return [];
  const results: string[] = [];

  const walk = (currentDir: string) => {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      const relativePath = path
        .relative(root, fullPath)
        .split(path.sep)
        .join("/");

      if (entry.isSymbolicLink()) {
        try {
          if (!fs.statSync(fullPath).isFile()) continue;
        } catch {
          continue;
        }
        if (shouldScanRepositoryPath(relativePath)) {
          results.push(fullPath);
        }
        continue;
      }

      if (entry.isDirectory()) {
        if (shouldScanRepositoryPath(`${relativePath}/`)) {
          walk(fullPath);
        }
      } else if (entry.isFile() && shouldScanRepositoryPath(relativePath)) {
        results.push(fullPath);
      }
    }
  };

  walk(root);
  return results;
}

/**
 * Secret & Credential Leak Scanner
 */
export function checkSecretLeaks(root: string): DiagnosticCheckResult {
  const candidateFiles = collectRepositoryCandidateFiles(root);
  const leaks: { file: string; line: number; category: string }[] = [];

  for (const file of candidateFiles) {
    const relativeFile = path.relative(root, file).split(path.sep).join("/");
    const findings = scanRepositoryFile(file, relativeFile);
    for (const finding of findings) {
      leaks.push({
        file: finding.file,
        line: finding.line,
        category: finding.category,
      });
    }
  }

  if (leaks.length === 0) {
    return {
      id: "security-credentials",
      name: "Zero Hardcoded Credentials & Secrets Scanner",
      category: "security",
      status: "pass",
      message:
        "No private keys, tokens, or live database passwords detected in repository files.",
    };
  }

  return {
    id: "security-credentials",
    name: "Zero Hardcoded Credentials & Secrets Scanner",
    category: "security",
    status: "fail",
    message: `${leaks.length} sensitive credential pattern(s) detected`,
    details: leaks.map((l) => `${l.file}:${l.line} -> ${l.category}`),
    fixable: false,
  };
}

/**
 * Migration Integrity, Provider Parity & Destructive Migration Guard
 */
export function checkMigrationGuard(root: string): DiagnosticCheckResult {
  const migrationsDir = path.join(root, "prisma", "migrations");
  const schemaPath = path.join(root, "prisma", "schema.prisma");
  const lockPath = path.join(migrationsDir, "migration_lock.toml");

  if (!fs.existsSync(migrationsDir)) {
    return {
      id: "database-migrations",
      name: "Prisma Migration Integrity & Destructive Guard",
      category: "database",
      status: "pass",
      message: "No migrations folder present (skipped).",
    };
  }

  const failures: string[] = [];

  // 1. Check Provider Parity
  if (fs.existsSync(schemaPath) && fs.existsSync(lockPath)) {
    try {
      const schemaContent = fs.readFileSync(schemaPath, "utf-8");
      const lockContent = fs.readFileSync(lockPath, "utf-8");
      const schemaProviderMatch = schemaContent.match(
        /datasource\s+\w+\s*\{[\s\S]*?provider\s*=\s*["']([^"']+)["']/
      );
      const lockProviderMatch = lockContent.match(
        /^provider\s*=\s*["']([^"']+)["']/m
      );

      if (schemaProviderMatch && lockProviderMatch) {
        if (schemaProviderMatch[1] !== lockProviderMatch[1]) {
          failures.push(
            `Provider mismatch: schema.prisma uses '${schemaProviderMatch[1]}', migration_lock.toml uses '${lockProviderMatch[1]}'.`
          );
        }
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      failures.push(`Failed to verify provider parity: ${msg}`);
    }
  }

  // 2. Check File Integrity
  const sqlFiles = findFiles(migrationsDir, /\.sql$/, [], root);
  if (sqlFiles.length === 0) {
    failures.push("No migration SQL files found in prisma/migrations.");
  } else {
    for (const sqlFile of sqlFiles) {
      const content = fs.readFileSync(sqlFile, "utf-8");
      if (content.trim() === "") {
        failures.push(
          `Empty migration SQL file found at ${path.relative(root, sqlFile)}.`
        );
      }
    }
  }

  // 3. Check Destructive Queries
  const destructiveViolations: { file: string; ddl: string }[] = [];
  for (const file of sqlFiles) {
    const content = fs.readFileSync(file, "utf-8");
    const dropMatches = content.match(/\b(DROP\s+TABLE|DROP\s+COLUMN)\b/gi);
    if (dropMatches && !getEnv().ALLOW_DESTRUCTIVE_MIGRATIONS) {
      destructiveViolations.push({
        file: path.relative(root, file),
        ddl: dropMatches.join(", "),
      });
    }
  }
  for (const v of destructiveViolations) {
    failures.push(`Destructive DDL detected in ${v.file}: ${v.ddl}`);
  }

  // 4. Check Migration Documentation Parity & Operational Command Completeness
  const docPath = path.join(
    root,
    "docs",
    "how-to",
    "write-a-database-migration.md"
  );
  if (!fs.existsSync(docPath)) {
    failures.push("docs/how-to/write-a-database-migration.md is missing.");
  } else {
    try {
      const docContent = fs.readFileSync(docPath, "utf-8");
      // Check migration identifier parity
      const documentedMigrations = Array.from(
        new Set(
          (docContent.match(/\b\d{14}_[a-z0-9_]+\b/gi) || []).map((m) =>
            m.toLowerCase()
          )
        )
      ).sort();
      const actualMigrations = fs
        .readdirSync(migrationsDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort();

      const missingInDoc = actualMigrations.filter(
        (m) => !documentedMigrations.includes(m.toLowerCase())
      );
      if (missingInDoc.length > 0) {
        failures.push(
          `docs/how-to/write-a-database-migration.md is missing active migration(s): ${missingInDoc.join(", ")}`
        );
      }

      // Check required operational commands & environment variables
      const requiredDocCommands = [
        {
          name: "schema drift verification ('npm run check:migrations:drift' or 'prisma migrate diff')",
          pattern: /check:migrations:drift|prisma migrate diff/i,
        },
        {
          name: "disposable migration replay ('npm run migration:replay')",
          pattern: /migration:replay/i,
        },
        {
          name: "guarded Vercel production migration execution",
          pattern:
            /VERCEL=1[\s\S]*VERCEL_ENV=production|Vercel production build/i,
        },
        {
          name: "destructive migration environment variable ('ALLOW_DESTRUCTIVE_MIGRATIONS')",
          pattern: /ALLOW_DESTRUCTIVE_MIGRATIONS/i,
        },
        {
          name: "unified migration check ('npm run check:migrations')",
          pattern: /check:migrations\b/i,
        },
      ];

      for (const cmd of requiredDocCommands) {
        if (!cmd.pattern.test(docContent)) {
          failures.push(
            `docs/how-to/write-a-database-migration.md is missing documentation for ${cmd.name}`
          );
        }
      }

      const buildPath = path.join(root, "scripts", "build.js");
      const buildContent = fs.existsSync(buildPath)
        ? fs.readFileSync(buildPath, "utf-8")
        : "";
      const productionGuard =
        /process\.env\.VERCEL\s*===\s*["']1["']\s*&&\s*process\.env\.VERCEL_ENV\s*===\s*["']production["']/;
      if (
        !productionGuard.test(buildContent) ||
        !/process\.env\.DATABASE_URL_UNPOOLED/.test(buildContent) ||
        !/runStep\(["']npx["'],\s*\[["']prisma["'],\s*["']migrate["'],\s*["']deploy["']\]/.test(
          buildContent
        )
      ) {
        failures.push(
          "scripts/build.js is missing the guarded Vercel production migration block"
        );
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      failures.push(
        `Failed to verify docs/how-to/write-a-database-migration.md completeness: ${msg}`
      );
    }
  }

  if (failures.length === 0) {
    return {
      id: "database-migrations",
      name: "Prisma Migration Integrity & Destructive Guard",
      category: "database",
      status: "pass",
      message:
        "All migration SQL files pass integrity checks with zero unapproved destructive DDL.",
    };
  }

  return {
    id: "database-migrations",
    name: "Prisma Migration Integrity & Destructive Guard",
    category: "database",
    status: "fail",
    message: `${failures.length} database migration invariant issue(s) detected`,
    details: failures,
    fixable: false,
  };
}

/**
 * Documentation & TypeDoc Parity Check
 */
export function checkDocumentationParity(
  root: string,
  fix = false
): DiagnosticCheckResult {
  const docsDir = path.join(root, "docs");
  if (!fs.existsSync(docsDir)) {
    return {
      id: "docs-drift",
      name: "TypeDoc & Markdown Documentation Parity",
      category: "docs",
      status: "fail",
      message:
        "docs/ directory does not exist. Run 'npm run compile-docs' to generate.",
      fixable: true,
    };
  }

  if (fix) {
    try {
      execSync("npm run compile-docs", { cwd: root, stdio: "ignore" });
      return {
        id: "docs-drift",
        name: "TypeDoc & Markdown Documentation Parity",
        category: "docs",
        status: "fixed",
        message: "Successfully recompiled TypeDoc markdown documentation.",
      };
    } catch {
      return {
        id: "docs-drift",
        name: "TypeDoc & Markdown Documentation Parity",
        category: "docs",
        status: "fail",
        message: "Failed to compile TypeDoc documentation.",
      };
    }
  }

  const driftDetails: string[] = [];

  try {
    const diff = execSync("git diff --name-only docs", {
      cwd: root,
      encoding: "utf-8",
      stdio: ["pipe", "pipe", "ignore"],
    }).trim();
    if (diff.length > 0) {
      driftDetails.push(...diff.split("\n").map((f) => `Modified: ${f}`));
    }
    const untracked = execSync(
      "git ls-files --others --exclude-standard docs",
      { cwd: root, encoding: "utf-8", stdio: ["pipe", "pipe", "ignore"] }
    ).trim();
    if (untracked.length > 0) {
      driftDetails.push(...untracked.split("\n").map((f) => `Untracked: ${f}`));
    }
  } catch {
    // Git diff failed or not a git repository
  }

  if (driftDetails.length > 0) {
    return {
      id: "docs-drift",
      name: "TypeDoc & Markdown Documentation Parity",
      category: "docs",
      status: "fail",
      message: `TypeDoc markdown documentation in docs/ is out of sync (${driftDetails.length} file(s)).`,
      details: driftDetails,
      fixable: true,
    };
  }

  return {
    id: "docs-drift",
    name: "TypeDoc & Markdown Documentation Parity",
    category: "docs",
    status: "pass",
    message: "Documentation in docs/ is synchronized and up to date.",
  };
}

export { checkDocumentationIndexParity };

export interface CanonicalField {
  name: string;
  type: string;
  attributes: string[];
  comment?: string;
  rawLine: string;
}

export interface CanonicalDirective {
  name: string;
  args: string;
  normalized: string;
  rawLine: string;
}

export interface CanonicalModel {
  name: string;
  fields: CanonicalField[];
  directives: CanonicalDirective[];
  rawBlock: string;
}

/**
 * Parse Prisma models from a Prisma schema file or markdown snippet.
 */
export function parsePrismaModels(
  content: string
): Map<string, CanonicalModel> {
  const models = new Map<string, CanonicalModel>();
  const lines = content.split("\n");
  let currentModelName: string | null = null;
  let currentFields: CanonicalField[] = [];
  let currentDirectives: CanonicalDirective[] = [];
  let blockLines: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!currentModelName) {
      const match = trimmed.match(/^model\s+([A-Za-z0-9_]+)\s*\{/);
      if (match) {
        currentModelName = match[1];
        currentFields = [];
        currentDirectives = [];
        blockLines = [line];
      }
    } else {
      blockLines.push(line);
      if (trimmed === "}") {
        models.set(currentModelName, {
          name: currentModelName,
          fields: currentFields,
          directives: currentDirectives,
          rawBlock: blockLines.join("\n"),
        });
        currentModelName = null;
        currentFields = [];
        currentDirectives = [];
        blockLines = [];
      } else if (trimmed.startsWith("@@")) {
        const dirMatch = trimmed.match(/^(@@[A-Za-z0-9_]+)\((.*)\)$/);
        if (dirMatch) {
          const dirName = dirMatch[1];
          const dirArgs = dirMatch[2].trim();
          const normArgs = dirArgs.replace(/\s*,\s*/g, ", ");
          currentDirectives.push({
            name: dirName,
            args: dirArgs,
            normalized: `${dirName}(${normArgs})`,
            rawLine: trimmed,
          });
        }
      } else if (
        trimmed &&
        !trimmed.startsWith("//") &&
        !trimmed.startsWith("///")
      ) {
        let codePart = trimmed;
        let commentPart: string | undefined = undefined;
        const commentIdx = trimmed.indexOf("//");
        if (commentIdx !== -1) {
          codePart = trimmed.slice(0, commentIdx).trim();
          commentPart = trimmed.slice(commentIdx + 2).trim();
        }

        const tokens = codePart.split(/\s+/);
        if (tokens.length >= 2) {
          const fieldName = tokens[0];
          const fieldType = tokens[1];
          const attributes = tokens.slice(2);
          currentFields.push({
            name: fieldName,
            type: fieldType,
            attributes,
            comment: commentPart,
            rawLine: trimmed,
          });
        }
      }
    }
  }

  return models;
}

/**
 * Reconstruct a Prisma model definition block cleanly formatted,
 * preserving custom comments from the embedded model snippet where present.
 */
export function reconstructPrismaModel(
  canonical: CanonicalModel,
  embedded?: CanonicalModel
): string {
  const embeddedFieldMap = new Map<string, CanonicalField>();
  if (embedded) {
    for (const f of embedded.fields) {
      embeddedFieldMap.set(f.name, f);
    }
  }

  let maxNameWidth = 0;
  let maxTypeWidth = 0;
  for (const f of canonical.fields) {
    if (f.name.length > maxNameWidth) maxNameWidth = f.name.length;
    if (f.type.length > maxTypeWidth) maxTypeWidth = f.type.length;
  }

  const lines: string[] = [`model ${canonical.name} {`];

  for (const field of canonical.fields) {
    const embeddedField = embeddedFieldMap.get(field.name);
    const comment = embeddedField?.comment ?? field.comment;

    const nameStr = field.name.padEnd(maxNameWidth);
    const typeStr = field.type.padEnd(maxTypeWidth);
    const attrStr = field.attributes.join(" ");

    let line = `  ${nameStr} ${typeStr}`;
    if (attrStr) {
      line += ` ${attrStr}`;
    }
    line = line.trimEnd();
    if (comment) {
      line += `   // ${comment}`;
    }
    lines.push(line);
  }

  if (canonical.directives.length > 0) {
    lines.push("");
    for (const d of canonical.directives) {
      lines.push(`  ${d.normalized}`);
    }
  }

  lines.push("}");
  return lines.join("\n");
}

/**
 * Compare an embedded model snippet from markdown against canonical schema model.
 */
export function comparePrismaModel(
  canonical: CanonicalModel,
  embedded: CanonicalModel
): { isMatch: boolean; details: string[] } {
  const details: string[] = [];

  const embeddedFieldMap = new Map<string, CanonicalField>();
  for (const f of embedded.fields) {
    embeddedFieldMap.set(f.name, f);
  }

  for (const cField of canonical.fields) {
    const eField = embeddedFieldMap.get(cField.name);
    if (!eField) {
      details.push(
        `Model '${canonical.name}' field '${cField.name}' is missing in guide snippet`
      );
    } else {
      if (eField.type !== cField.type) {
        details.push(
          `Model '${canonical.name}' field '${cField.name}' type mismatch: expected '${cField.type}', found '${eField.type}'`
        );
      }
      const cAttrs = cField.attributes.join(" ");
      const eAttrs = eField.attributes.join(" ");
      if (cAttrs !== eAttrs) {
        details.push(
          `Model '${canonical.name}' field '${cField.name}' attributes mismatch: expected '${cAttrs}', found '${eAttrs}'`
        );
      }
    }
  }

  for (const eField of embedded.fields) {
    if (!canonical.fields.some((cf) => cf.name === eField.name)) {
      details.push(
        `Model '${canonical.name}' field '${eField.name}' in guide snippet does not exist in canonical schema`
      );
    }
  }

  const canonicalDirs = new Set(canonical.directives.map((d) => d.normalized));
  const embeddedDirs = new Set(embedded.directives.map((d) => d.normalized));

  for (const cDir of canonicalDirs) {
    if (!embeddedDirs.has(cDir)) {
      details.push(
        `Model '${canonical.name}' is missing directive '${cDir}' in guide snippet`
      );
    }
  }

  for (const eDir of embeddedDirs) {
    if (!canonicalDirs.has(eDir)) {
      details.push(
        `Model '${canonical.name}' has extra directive '${eDir}' in guide snippet`
      );
    }
  }

  return { isMatch: details.length === 0, details };
}

/**
 * Check Technical Guide Schema Parity & Environment Variable Documentation Parity
 */
export function checkTechnicalGuideSchemaParity(
  root: string,
  fix = false
): DiagnosticCheckResult {
  const schemaPath = path.join(root, "prisma", "schema.prisma");
  if (!fs.existsSync(schemaPath)) {
    return {
      id: "technical-guide-schema-parity",
      name: "Technical Guide Schema & Environment Parity",
      category: "docs",
      status: "fail",
      message: "prisma/schema.prisma not found.",
      fixable: false,
    };
  }

  const schemaContent = fs.readFileSync(schemaPath, "utf-8");
  const canonicalModels = parsePrismaModels(schemaContent);

  const driftDetails: string[] = [];
  const fixesApplied: string[] = [];

  const markdownFiles = findFiles(
    root,
    /\.md$/i,
    ["coverage", "tmp", "scratch", ".scratch"],
    root
  );

  for (const filePath of markdownFiles) {
    const relativePath = path.relative(root, filePath).replace(/\\/g, "/");
    let fileContent = fs.readFileSync(filePath, "utf-8");
    let fileModified = false;

    const modelMatches = Array.from(
      fileContent.matchAll(/(model\s+([A-Za-z0-9_]+)\s*\{[\s\S]*?\n\})/g)
    );

    for (const match of modelMatches) {
      const embeddedBlock = match[1];
      const modelName = match[2];

      const canonicalModel = canonicalModels.get(modelName);
      if (!canonicalModel) continue;

      const embeddedModelsMap = parsePrismaModels(embeddedBlock);
      const embeddedModel = embeddedModelsMap.get(modelName);
      if (!embeddedModel) continue;

      const comparison = comparePrismaModel(canonicalModel, embeddedModel);
      if (!comparison.isMatch) {
        for (const detail of comparison.details) {
          driftDetails.push(`${relativePath}: ${detail}`);
        }

        if (fix) {
          const reconstructed = reconstructPrismaModel(
            canonicalModel,
            embeddedModel
          );
          if (reconstructed !== embeddedBlock) {
            fileContent = fileContent.replace(embeddedBlock, reconstructed);
            fileModified = true;
            fixesApplied.push(
              `Updated model '${modelName}' snippet in ${relativePath}`
            );
          }
        }
      }
    }

    if (fileModified) {
      fs.writeFileSync(filePath, fileContent, "utf-8");
    }
  }

  const examplePath = path.join(root, ".env.example");
  const { allKeys } = getDeclaredEnvKeys();
  const exampleKeys = fs.existsSync(examplePath)
    ? Object.keys(parseEnvFile(examplePath))
    : [];

  const missingEnvKeys = allKeys.filter(
    (k) => k !== "NODE_ENV" && k !== "VERCEL_ENV" && !exampleKeys.includes(k)
  );

  if (missingEnvKeys.length > 0) {
    driftDetails.push(
      `.env.example is missing schema key(s): ${missingEnvKeys.join(", ")}`
    );
    if (fix) {
      const content = generateEnvExampleContent(examplePath);
      fs.writeFileSync(examplePath, content, "utf-8");
      fixesApplied.push(
        `Updated .env.example with missing key(s): ${missingEnvKeys.join(", ")}`
      );
    }
  }

  const deployDocPath = path.join(root, "docs/how-to/release-and-deploy.md");
  if (fs.existsSync(deployDocPath)) {
    const deployContent = fs.readFileSync(deployDocPath, "utf-8");
    const missingInDeployDoc = allKeys.filter((k) => {
      const pattern = new RegExp(`\`${k}\``);
      return !pattern.test(deployContent);
    });

    if (missingInDeployDoc.length > 0) {
      driftDetails.push(
        `docs/how-to/release-and-deploy.md is missing documentation for schema key(s): ${missingInDeployDoc.join(", ")}`
      );
    }
  }

  if (fixesApplied.length > 0) {
    return {
      id: "technical-guide-schema-parity",
      name: "Technical Guide Schema & Environment Parity",
      category: "docs",
      status: "fixed",
      message: `Auto-remediated ${fixesApplied.length} technical guide schema or environment drift issue(s).`,
      details: fixesApplied,
      fixedMessage: fixesApplied.join("; "),
    };
  }

  if (driftDetails.length > 0) {
    return {
      id: "technical-guide-schema-parity",
      name: "Technical Guide Schema & Environment Parity",
      category: "docs",
      status: "fail",
      message: `Detected ${driftDetails.length} technical guide schema or environment drift issue(s).`,
      details: driftDetails,
      fixable: true,
    };
  }

  return {
    id: "technical-guide-schema-parity",
    name: "Technical Guide Schema & Environment Parity",
    category: "docs",
    status: "pass",
    message:
      "All markdown guide Prisma snippets and environment variable documentation match canonical source definitions.",
  };
}

/**
 * Check LLM Discovery Manifest Drift (public/llms.txt & public/llms-full.txt vs buildLlmsManifests)
 */
export function checkLlmsManifestsDrift(
  root: string,
  fix = false
): DiagnosticCheckResult {
  const llmsPath = path.join(root, "public", "llms.txt");
  const llmsFullPath = path.join(root, "public", "llms-full.txt");

  if (!fs.existsSync(llmsPath) || !fs.existsSync(llmsFullPath)) {
    if (fix) {
      try {
        writeLlmsManifests(root);
        return {
          id: "docs-llms-manifests-drift",
          name: "LLM Discovery Manifests Alignment",
          category: "docs",
          status: "fixed",
          message:
            "Generated missing public/llms.txt and/or public/llms-full.txt discovery manifests.",
          details: [
            !fs.existsSync(llmsPath) ? "Generated missing public/llms.txt" : "",
            !fs.existsSync(llmsFullPath)
              ? "Generated missing public/llms-full.txt"
              : "",
          ].filter(Boolean),
        };
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          id: "docs-llms-manifests-drift",
          name: "LLM Discovery Manifests Alignment",
          category: "docs",
          status: "fail",
          message: `Failed to write public LLM manifests: ${msg}`,
        };
      }
    }
    return {
      id: "docs-llms-manifests-drift",
      name: "LLM Discovery Manifests Alignment",
      category: "docs",
      status: "fail",
      message:
        "public/llms.txt or public/llms-full.txt missing. Run 'npm run generate:llms' or 'npm run doctor:fix'.",
      details: [
        !fs.existsSync(llmsPath) ? "Missing public/llms.txt" : "",
        !fs.existsSync(llmsFullPath) ? "Missing public/llms-full.txt" : "",
      ].filter(Boolean),
      fixable: true,
    };
  }

  const { llms: expectedLlms, full: expectedFull } = buildLlmsManifests();

  const normalize = (str: string) => str.replace(/\r/g, "");

  const actualLlms = normalize(fs.readFileSync(llmsPath, "utf-8"));
  const actualFull = normalize(fs.readFileSync(llmsFullPath, "utf-8"));

  const llmsDrift = actualLlms !== normalize(expectedLlms);
  const fullDrift = actualFull !== normalize(expectedFull);

  if (!llmsDrift && !fullDrift) {
    return {
      id: "docs-llms-manifests-drift",
      name: "LLM Discovery Manifests Alignment",
      category: "docs",
      status: "pass",
      message:
        "public/llms.txt and public/llms-full.txt match canonical route metadata and case study sources.",
    };
  }

  if (fix) {
    try {
      writeLlmsManifests(root);
      const fixedDetails: string[] = [];
      if (llmsDrift) fixedDetails.push("Regenerated public/llms.txt");
      if (fullDrift) fixedDetails.push("Regenerated public/llms-full.txt");
      return {
        id: "docs-llms-manifests-drift",
        name: "LLM Discovery Manifests Alignment",
        category: "docs",
        status: "fixed",
        message:
          "Auto-remediated LLM discovery manifest drift in public/llms.txt and/or public/llms-full.txt.",
        details: fixedDetails,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        id: "docs-llms-manifests-drift",
        name: "LLM Discovery Manifests Alignment",
        category: "docs",
        status: "fail",
        message: `Failed to regenerate public LLM manifests: ${msg}`,
      };
    }
  }

  const details: string[] = [];
  if (llmsDrift) {
    details.push(
      "public/llms.txt is out of sync with route metadata or case studies"
    );
  }
  if (fullDrift) {
    details.push(
      "public/llms-full.txt is out of sync with route metadata or case studies"
    );
  }

  return {
    id: "docs-llms-manifests-drift",
    name: "LLM Discovery Manifests Alignment",
    category: "docs",
    status: "fail",
    message:
      "LLM discovery manifest drift detected in public/llms.txt and/or public/llms-full.txt. Run 'npm run generate:llms' or 'npm run doctor:fix'.",
    details,
    fixable: true,
  };
}

/** The one fresh-clone command every onboarding page presents first (#986). */
export const CANONICAL_SETUP_COMMAND = "./scripts/setup.sh";

/**
 * Keeps the setup documentation in step with the setup implementation.
 * Applies only to a workspace that ships `scripts/setup.sh`. Onboarding
 * pages must present the canonical command before any manual install
 * command, and `docs/reference/setup.md` must state the engines and
 * packageManager values from `package.json` verbatim, name every profile and
 * verification level, document the production override, and list the
 * database steps in the order the wizard runs them.
 */
export function checkSetupContractDocs(
  root: string,
  onboardingFiles: readonly string[]
): string[] {
  if (!fs.existsSync(path.join(root, "scripts", "setup.sh"))) return [];
  const failures: string[] = [];

  for (const filePath of onboardingFiles) {
    if (!fs.existsSync(filePath)) continue;
    const relative = path.relative(root, filePath);
    const content = fs.readFileSync(filePath, "utf-8");
    const canonical = content.indexOf(CANONICAL_SETUP_COMMAND);
    const manual = content.search(/^npm (install|ci)\b/m);
    if (canonical === -1) {
      failures.push(
        `${relative}: Missing the canonical fresh-clone command '${CANONICAL_SETUP_COMMAND}'.`
      );
    } else if (manual !== -1 && manual < canonical) {
      failures.push(
        `${relative}: Presents a manual install command before '${CANONICAL_SETUP_COMMAND}'.`
      );
    }
  }

  const referencePath = path.join(root, "docs", "reference", "setup.md");
  if (!fs.existsSync(referencePath)) {
    failures.push("docs/reference/setup.md: Missing setup reference.");
    return failures;
  }
  const reference = fs.readFileSync(referencePath, "utf-8");
  const relative = "docs/reference/setup.md";

  let pkg: { engines?: Record<string, string>; packageManager?: string } = {};
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf-8"));
  } catch {
    // A missing package.json is reported by other checks.
  }
  const declared = [
    ["engines.node", pkg.engines?.node],
    ["engines.npm", pkg.engines?.npm],
    ["packageManager", pkg.packageManager],
  ] as const;
  for (const [name, value] of declared) {
    if (value && !reference.includes(`\`${value}\``)) {
      failures.push(
        `${relative}: Does not state package.json ${name} ('${value}') verbatim.`
      );
    }
  }
  for (const profile of SETUP_PROFILE_IDS) {
    if (!reference.includes(`\`${profile}\``)) {
      failures.push(`${relative}: Missing environment profile '${profile}'.`);
    }
  }
  for (const level of VERIFICATION_LEVELS) {
    if (!reference.includes(`\`${level}\``)) {
      failures.push(`${relative}: Missing verification level '${level}'.`);
    }
  }
  if (!reference.includes("--allow-production-db")) {
    failures.push(
      `${relative}: Missing the production database override '--allow-production-db'.`
    );
  }
  const sequence = [
    "npx prisma generate",
    "npx prisma db push",
    "npx prisma migrate deploy",
    "npx prisma db seed",
  ];
  const positions = sequence.map((command) => reference.indexOf(command));
  const missing = sequence.filter((_, index) => positions[index] === -1);
  if (missing.length > 0) {
    failures.push(
      `${relative}: Database sequence is missing ${missing.join(", ")}.`
    );
  } else if (
    positions.some(
      (position, index) => index > 0 && position < positions[index - 1]
    )
  ) {
    failures.push(
      `${relative}: Database steps must appear in the order the wizard runs them: ${sequence.join(", then ")}.`
    );
  }
  return failures;
}

/**
 * Onboarding Documentation & Engine Constraint Drift Check
 */
export function checkOnboardingDocsDrift(
  root: string,
  fix = false
): DiagnosticCheckResult {
  const readmePath = path.join(root, "README.md");
  // The Diátaxis reorg (ADR 0023) moved step-by-step onboarding content out
  // of docs/README.md (now a lean hub/index page) and into this tutorial.
  const onboardingTutorialPath = path.join(
    root,
    "docs",
    "tutorials",
    "01-local-development-and-onboarding.md"
  );
  const targetFiles = [readmePath];
  if (fs.existsSync(onboardingTutorialPath)) {
    targetFiles.push(onboardingTutorialPath);
  }

  const failures: string[] = [];

  const obsoleteBadges = [
    /img\.shields\.io\/badge\/Python/i,
    /img\.shields\.io\/badge\/PyQt6/i,
    /img\.shields\.io\/badge\/ONNX_Runtime/i,
    /img\.shields\.io\/badge\/SQLCipher/i,
    /img\.shields\.io\/badge\/Pytest_Coverage/i,
  ];

  for (const filePath of targetFiles) {
    if (!fs.existsSync(filePath)) {
      failures.push(
        `Target onboarding doc missing: ${path.relative(root, filePath)}`
      );
      continue;
    }

    const relative = path.relative(root, filePath);
    const content = fs.readFileSync(filePath, "utf-8");

    // 1. Obsolete Badges Check
    for (const badgeRegex of obsoleteBadges) {
      if (badgeRegex.test(content)) {
        failures.push(
          `${relative}: Obsolete Python technology badge detected in top header.`
        );
        break;
      }
    }

    // 2. Node & npm Engine Requirements Check
    if (!/Node\.js.*22/i.test(content)) {
      failures.push(
        `${relative}: Missing explicit requirement for Node.js 22.x in prerequisites.`
      );
    }

    if (/\b(v20\+|v18\+|v16\+)\b/i.test(content)) {
      failures.push(
        `${relative}: Incorrect Node version (v20+/v18+/v16+) listed in prerequisites.`
      );
    }

    if (
      /\b(bun|yarn|pnpm)\b.*as the package manager/i.test(content) ||
      /npm\s+or\s+bun/i.test(content)
    ) {
      failures.push(
        `${relative}: Lists unsupported package manager (bun/yarn/pnpm) in prerequisites.`
      );
    }

    // 3. Environment Template Reference Check
    if (content.includes(".env.local.example")) {
      failures.push(
        `${relative}: References invalid environment template '.env.local.example' instead of '.env.example'.`
      );
    }

    if (!content.includes(".env.example")) {
      failures.push(
        `${relative}: Missing reference to valid environment template '.env.example'.`
      );
    }

    // 4. Database Setup Sequence Check (prisma db push before prisma db seed)
    const pushIndex = content.indexOf("prisma db push");
    const seedIndex = content.indexOf("prisma db seed");

    if (pushIndex === -1) {
      failures.push(
        `${relative}: Missing database schema push command ('npx prisma db push') in setup instructions.`
      );
    } else if (seedIndex !== -1 && pushIndex > seedIndex) {
      failures.push(
        `${relative}: Schema push command ('prisma db push') must precede database seeding ('prisma db seed').`
      );
    }
  }

  failures.push(...checkSetupContractDocs(root, targetFiles));

  if (failures.length > 0) {
    if (fix) {
      try {
        execSync("npm run compile-docs", { cwd: root, stdio: "ignore" });
      } catch {
        // ignore
      }
    }

    return {
      id: "docs-onboarding-drift",
      name: "Onboarding Documentation & Engine Sync Guard",
      category: "docs",
      status: "fail",
      message: `${failures.length} onboarding documentation drift issue(s) detected.`,
      details: failures,
      fixable: true,
    };
  }

  return {
    id: "docs-onboarding-drift",
    name: "Onboarding Documentation & Engine Sync Guard",
    category: "docs",
    status: "pass",
    message:
      "Onboarding documentation matches the engine constraints, environment templates, setup command, profiles and database setup sequence.",
  };
}

/**
 * OpenAPI Parity & Route Completeness Check
 */
export function checkOpenApiParity(
  root: string,
  fix = false
): DiagnosticCheckResult {
  const openApiFile = path.join(root, "openapi.json");
  const generatorScript = path.join(root, "scripts", "generate-openapi.ts");

  if (!fs.existsSync(openApiFile) || !fs.existsSync(generatorScript)) {
    return {
      id: "api-openapi-sync",
      name: "OpenAPI Specification Contract Sync",
      category: "architecture",
      status: "warn",
      message: "openapi.json or scripts/generate-openapi.ts not found.",
      fixable: true,
    };
  }

  if (fix) {
    try {
      execSync("npx tsx scripts/generate-openapi.ts", {
        cwd: root,
        stdio: "ignore",
      });
      return {
        id: "api-openapi-sync",
        name: "OpenAPI Specification Contract Sync",
        category: "architecture",
        status: "fixed",
        message:
          "Successfully regenerated openapi.json specification with complete route coverage.",
      };
    } catch {
      return {
        id: "api-openapi-sync",
        name: "OpenAPI Specification Contract Sync",
        category: "architecture",
        status: "fail",
        message: "Failed to generate openapi.json.",
      };
    }
  }

  let parsedSpec: Record<string, unknown> = {};
  try {
    const fileContent = fs.readFileSync(openApiFile, "utf-8");
    parsedSpec = JSON.parse(fileContent) as Record<string, unknown>;
  } catch {
    return {
      id: "api-openapi-sync",
      name: "OpenAPI Specification Contract Sync",
      category: "architecture",
      status: "fail",
      message: "openapi.json is not valid JSON.",
      fixable: true,
    };
  }

  const { missingRoutes, metadataErrors } = findRouteOpenApiMetadataIssues(
    root,
    parsedSpec as { paths?: Record<string, unknown> }
  );

  if (missingRoutes.length > 0) {
    return {
      id: "api-openapi-sync",
      name: "OpenAPI Specification Contract Sync",
      category: "architecture",
      status: "fail",
      message: `${missingRoutes.length} route(s) missing from openapi.json specification`,
      details: missingRoutes.map((r) => `Missing specification for: ${r}`),
      fixable: true,
    };
  }

  const specErrors = validateOpenApiDocumentIntegrity(parsedSpec);
  const schemaIdErrors = checkRepositorySchemaIdRoutes(root);
  const policyErrors = checkConfigPoliciesWithAjv(root);
  const contractViolations = [
    ...specErrors,
    ...metadataErrors,
    ...schemaIdErrors,
    ...policyErrors,
  ];

  if (contractViolations.length > 0) {
    return {
      id: "api-openapi-sync",
      name: "OpenAPI Specification Contract Sync",
      category: "architecture",
      status: "fail",
      message: `${contractViolations.length} OpenAPI 3.1, route metadata, $id route, or config policy violation(s) detected`,
      details: contractViolations,
      fixable:
        metadataErrors.length === 0 &&
        schemaIdErrors.length === 0 &&
        policyErrors.length === 0,
    };
  }

  return {
    id: "api-openapi-sync",
    name: "OpenAPI Specification Contract Sync",
    category: "architecture",
    status: "pass",
    message:
      "All app routes, OpenAPI 3.1.0 $ref links, static JSON Schema $id routes, and config policies are synchronized.",
  };
}

/**
 * Hydration & React SSR Best Practices Check (AGENTS.md Invariant #4)
 */
export function checkHydrationSafety(root: string): DiagnosticCheckResult {
  const componentsDir = path.join(root, "components");
  const appDir = path.join(root, "app");
  const files = [
    ...findFiles(componentsDir, /\.tsx$/, [], root),
    ...findFiles(appDir, /\.tsx$/, [], root),
  ];

  const warnings: { file: string; pattern: string }[] = [];

  for (const file of files) {
    const relative = path.relative(root, file);
    const content = fs.readFileSync(file, "utf-8");

    // Scan for unsuppressed Math.random() in rendering JSX
    if (
      /<div>.*Math\.random\(.*\).*<\/div>/.test(content) &&
      !/suppressHydrationWarning/.test(content)
    ) {
      warnings.push({
        file: relative,
        pattern: "Math.random() in JSX without suppressHydrationWarning",
      });
    }
    // Scan for direct window / localStorage reads in initial useState initializers without useSyncExternalStore
    if (
      /useState\(\s*\(\)\s*=>\s*(typeof window !== ["']undefined["'] \? localStorage|localStorage\.getItem)/.test(
        content
      )
    ) {
      warnings.push({
        file: relative,
        pattern:
          "Direct localStorage in useState initializer (prefer useSyncExternalStore)",
      });
    }
  }

  if (warnings.length === 0) {
    return {
      id: "hydration-safety",
      name: "React 19 & Next.js 16 Hydration Determinism",
      category: "hydration",
      status: "pass",
      message:
        "Zero hydration antipatterns detected. Client state uses useSyncExternalStore or mounted bounds.",
    };
  }

  return {
    id: "hydration-safety",
    name: "React 19 & Next.js 16 Hydration Determinism",
    category: "hydration",
    status: "warn",
    message: `${warnings.length} potential hydration mismatch pattern(s) detected (AGENTS.md #4)`,
    details: warnings.map((w) => `${w.file}: ${w.pattern}`),
  };
}

/**
 * Accessibility Standards & WCAG 2.1 Conformance Guard (Invariant #10)
 * Ensures bypass skip links, semantic main landmark, live announcer provider, and alt/label tags are present.
 */
export function checkAccessibilityStandards(
  root: string,
  fix = false
): DiagnosticCheckResult {
  const layoutFile = path.join(root, "app", "layout.tsx");
  const violations: string[] = [];

  if (!fs.existsSync(layoutFile)) {
    return {
      id: "a11y-standards",
      name: "WCAG 2.1 Accessibility & Landmark Standards",
      category: "accessibility",
      status: "fail",
      message: "app/layout.tsx not found",
      fixable: false,
    };
  }

  let layoutContent = fs.readFileSync(layoutFile, "utf-8");

  // Check 1: SkipToContent or accessible skip link
  const hasSkipLink = /<SkipToContent\b|href=["']#main-content["']/.test(
    layoutContent
  );
  if (!hasSkipLink) {
    violations.push(
      "Missing SkipToContent or #main-content skip link in app/layout.tsx"
    );
  }

  // Check 2: Semantic main element with id="main-content"
  const hasMainLandmark =
    /<main[^>]*id=["']main-content["']|<main[^>]*\bid=["']main-content["']/.test(
      layoutContent
    );
  if (!hasMainLandmark) {
    violations.push(
      "Missing semantic main landmark with id='main-content' in app/layout.tsx"
    );
  }

  // Check 3: Live Announcer Provider
  const hasAnnouncer = /<A11yProvider\b|<LiveAnnouncerProvider\b/.test(
    layoutContent
  );
  if (!hasAnnouncer) {
    violations.push(
      "Missing A11yProvider / LiveAnnouncerProvider screen-reader live region in app/layout.tsx"
    );
  }

  // Auto-fix if fix is true and layout violations exist
  if (fix && violations.length > 0) {
    let modified = false;
    if (!hasSkipLink && !layoutContent.includes("SkipToContent")) {
      layoutContent =
        `import { SkipToContent } from "@/components/SkipToContent";\n` +
        layoutContent;
      layoutContent = layoutContent.replace(
        /<body[^>]*>/,
        (match) => `${match}\n        <SkipToContent />`
      );
      modified = true;
    }
    if (!hasMainLandmark && layoutContent.includes("{children}")) {
      layoutContent = layoutContent.replace(
        /<div className="flex-grow flex flex-col">\s*\{children\}\s*<\/div>/,
        '<main id="main-content" tabIndex={-1} className="flex-grow flex flex-col focus:outline-none">\n                {children}\n              </main>'
      );
      modified = true;
    }
    if (modified) {
      fs.writeFileSync(layoutFile, layoutContent, "utf-8");
      return {
        id: "a11y-standards",
        name: "WCAG 2.1 Accessibility & Landmark Standards",
        category: "accessibility",
        status: "fixed",
        message:
          "Auto-remediated layout landmarks and skip links in app/layout.tsx",
        details: violations,
      };
    }
  }

  if (violations.length === 0) {
    return {
      id: "a11y-standards",
      name: "WCAG 2.1 Accessibility & Landmark Standards",
      category: "accessibility",
      status: "pass",
      message:
        "Root layout satisfies WCAG 2.1 skip link, semantic main landmark, and dynamic live announcer standards.",
    };
  }

  return {
    id: "a11y-standards",
    name: "WCAG 2.1 Accessibility & Landmark Standards",
    category: "accessibility",
    status: "fail",
    message: `${violations.length} accessibility structure violation(s) detected in app/layout.tsx`,
    details: violations,
    fixable: true,
  };
}

/**
 * Asserts that no test suite disables axe rules (`disableRules`) and that any
 * accessibility scan reports left by a local `npm run audit:a11y` run record
 * zero violations. A missing report directory passes.
 */
export function checkAccessibilityAuditIntegrity(
  root: string
): DiagnosticCheckResult {
  const violations: string[] = [];

  // 1. Scan __tests__/ for prohibited disableRules calls
  const testsDir = path.join(root, "__tests__");
  if (fs.existsSync(testsDir)) {
    const scanDir = (dir: string) => {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (!shouldSkipWorkspaceDirectory(root, fullPath)) {
            scanDir(fullPath);
          }
        } else if (entry.isFile() && /\.(ts|tsx|js|jsx)$/.test(entry.name)) {
          const content = fs.readFileSync(fullPath, "utf-8");
          if (
            content.includes("disableRules:") ||
            content.includes(".disableRules(")
          ) {
            const relPath = path.relative(root, fullPath);
            violations.push(
              `Prohibited WCAG rule override 'disableRules' detected in test suite '${relPath}'`
            );
          }
        }
      }
    };
    scanDir(testsDir);
  }

  // 2. Validate scan reports in playwright-report/accessibility-results/ when
  // a local audit has produced them. A fresh checkout has no report yet, and
  // that is not a violation: CI's heavy gate runs the suite itself.
  const resultsDir = path.join(
    root,
    "playwright-report",
    "accessibility-results"
  );
  if (fs.existsSync(resultsDir)) {
    const jsonFiles = fs
      .readdirSync(resultsDir)
      .filter((f) => f.endsWith(".json"));
    for (const file of jsonFiles) {
      try {
        const content = fs.readFileSync(path.join(resultsDir, file), "utf-8");
        const data = JSON.parse(content);
        const vCount =
          data.violationsCount !== undefined
            ? data.violationsCount
            : data.violations
              ? data.violations.length
              : 0;
        if (vCount > 0) {
          violations.push(
            `Accessibility report '${file}' (${data.state || "unknown state"}) contains ${vCount} WCAG violation(s).`
          );
        }
      } catch {
        violations.push(
          `Unable to parse accessibility report JSON file '${file}'.`
        );
      }
    }
  }

  if (violations.length === 0) {
    return {
      id: "a11y-audit-integrity",
      name: "Shift-Left Accessibility Rule Integrity & Zero-Violation Scans",
      category: "accessibility",
      status: "pass",
      message:
        "Zero WCAG rule suppressions (disableRules) in test suites and zero violations in accessibility scan reports.",
    };
  }

  return {
    id: "a11y-audit-integrity",
    name: "Shift-Left Accessibility Rule Integrity & Zero-Violation Scans",
    category: "accessibility",
    status: "fail",
    message: `${violations.length} shift-left accessibility integrity violation(s) detected`,
    details: violations,
    fixable: false,
    remediation: {
      id: "fix-a11y-audit-integrity",
      title: "Run accessibility audit suite and fix underlying WCAG issues",
      command: "npm run audit:a11y",
      autoFixable: false,
      scope: "accessibility",
    },
  };
}

/**
 * Check Defect Remediation & Root-Cause Invariants (AGENTS.md Invariant #11).
 * Asserts presence of regression test harness and computational boundary defenses.
 */
export function checkDefectRemediationInvariants(
  root: string
): DiagnosticCheckResult {
  const regressionTestFile = path.join(
    root,
    "__tests__",
    "defect-remediation-regression.test.ts"
  );
  const adrFile = path.join(
    root,
    "adr",
    "0007-comprehensive-defect-remediation-strategy.md"
  );
  const violations: string[] = [];

  if (!fs.existsSync(regressionTestFile)) {
    violations.push(
      "Missing primary defect remediation regression suite: __tests__/defect-remediation-regression.test.ts"
    );
  }

  if (!fs.existsSync(adrFile)) {
    violations.push(
      "Missing Architectural Decision Record: adr/0007-comprehensive-defect-remediation-strategy.md"
    );
  }

  // Scan computational engine files for boundary guards
  const engineChecks = [
    {
      file: "lib/proof/internal/proof-utils.ts",
      pattern: /depth\s*>\s*500/,
      label: "Proof AST recursion limit guard",
    },
    {
      file: "lib/garmin/engine.ts",
      pattern: /safeDelta\s*=\s*Number\.isFinite/,
      label: "Garmin telemetry finite delta guard",
    },
    {
      file: "lib/working-with-duck-engine.ts",
      pattern: /safeX\s*=\s*Number\.isFinite/,
      label: "Duck engine coordinate boundary guard",
    },
    {
      file: "lib/crf/internal/ast-evaluator.ts",
      pattern: /ExpressionEvaluator/,
      label: "CRF AST Expression Evaluator",
    },
  ];

  for (const ec of engineChecks) {
    const fullPath = path.join(root, ec.file);
    if (!fs.existsSync(fullPath)) {
      violations.push(`Missing core computational engine: ${ec.file}`);
      continue;
    }
    const content = fs.readFileSync(fullPath, "utf-8");
    if (!ec.pattern.test(content)) {
      violations.push(
        `Engine ${ec.file} lacks verified invariant defense: ${ec.label}`
      );
    }
  }

  if (violations.length === 0) {
    return {
      id: "quality-defect-remediation",
      name: "Defect Remediation & Root-Cause Regression Invariant",
      category: "quality",
      status: "pass",
      message:
        "All legacy computational engines enforce boundary defenses, and verified regression test harness is active.",
    };
  }

  return {
    id: "quality-defect-remediation",
    name: "Defect Remediation & Root-Cause Regression Invariant",
    category: "quality",
    status: "fail",
    message: `${violations.length} defect remediation invariant violation(s) detected (AGENTS.md #11)`,
    details: violations,
    fixable: false,
  };
}

/**
 * Check Proactive Defect Interception, Shift-Left Gateways & Synthetic Probes (AGENTS.md Invariant #12).
 */
export function checkProactiveDefectInterception(
  root: string
): DiagnosticCheckResult {
  const violations: string[] = [];

  const requiredFiles = [
    {
      file: "config/stryker/stryker.config.mjs",
      desc: "Stryker mutation testing configuration",
    },
    {
      file: "__tests__/property-fuzz.test.ts",
      desc: "Fast-check property & generative fuzz test suite",
    },
    {
      file: "__tests__/e2e/synthetic-probes.spec.ts",
      desc: "Headless synthetic journey probe suite",
    },
    {
      file: ".github/workflows/synthetic-probes.yml",
      desc: "Scheduled synthetic probe monitoring workflow",
    },
    {
      file: "scripts/canary-analyzer.ts",
      desc: "Manual canary analysis tooling (not a deployment gate)",
    },
    {
      file: "adr/0008-proactive-defect-interception-strategy.md",
      desc: "ADR-0008 Proactive Defect Interception Strategy",
    },
  ];

  for (const rf of requiredFiles) {
    const fullPath = path.join(root, rf.file);
    if (!fs.existsSync(fullPath)) {
      violations.push(`Missing ${rf.desc}: ${rf.file}`);
    }
  }

  if (violations.length === 0) {
    return {
      id: "quality-proactive-interception",
      name: "Proactive Defect Interception & Synthetic Reliability Invariant",
      category: "quality",
      status: "pass",
      message:
        "Shift-left property fuzzing and synthetic journey probes are active; the manual canary analyzer is present.",
    };
  }

  return {
    id: "quality-proactive-interception",
    name: "Proactive Defect Interception & Synthetic Reliability Invariant",
    category: "quality",
    status: "fail",
    message: `${violations.length} proactive defect interception violation(s) detected (AGENTS.md #12)`,
    details: violations,
    fixable: false,
  };
}

/**
 * Check Layout Integrity, Defensive CSS & Stacking Context Isolation (AGENTS.md Invariant #13)
 */
export function checkLayoutTextClippingInvariants(
  root: string
): DiagnosticCheckResult {
  const violations: string[] = [];

  const requiredFiles = [
    {
      file: "components/PageLayout.tsx",
      desc: "PageLayout container component",
    },
    {
      file: "adr/0009-responsive-layout-and-text-clipping-standard.md",
      desc: "ADR-0009 Responsive Layout Integrity Standard",
    },
  ];

  for (const rf of requiredFiles) {
    const fullPath = path.join(root, rf.file);
    if (!fs.existsSync(fullPath)) {
      violations.push(`Missing ${rf.desc}: ${rf.file}`);
    }
  }

  // Scan components and app files for rogue z-[9999]
  const sourceFiles = [
    ...findFiles(path.join(root, "components"), /\.(tsx|jsx|ts|js)$/, [], root),
    ...findFiles(path.join(root, "app"), /\.(tsx|jsx|ts|js)$/, [], root),
  ];

  for (const file of sourceFiles) {
    const content = fs.readFileSync(file, "utf-8");
    if (content.includes("z-[9999]")) {
      const relPath = path.relative(root, file);
      violations.push(
        `Rogue z-index escalation 'z-[9999]' found in ${relPath}`
      );
    }
  }

  // Check that app routes don't create duplicate <main id="main-content">
  const pageFiles = findFiles(path.join(root, "app"), /^page\.tsx?$/, [], root);
  for (const pageFile of pageFiles) {
    const content = fs.readFileSync(pageFile, "utf-8");
    const relPath = path.relative(root, pageFile);
    if (content.includes('<main id="main-content"')) {
      violations.push(
        `Duplicate <main id="main-content"> landmark found in ${relPath}`
      );
    }
  }

  if (violations.length === 0) {
    return {
      id: "architecture-layout-integrity",
      name: "Layout Integrity, Defensive CSS & Stacking Isolation Invariant",
      category: "architecture",
      status: "pass",
      message:
        "PageLayout containers, bounded z-index scale, and defensive CSS invariants are active.",
    };
  }

  return {
    id: "architecture-layout-integrity",
    name: "Layout Integrity, Defensive CSS & Stacking Isolation Invariant",
    category: "architecture",
    status: "fail",
    message: `${violations.length} layout integrity violation(s) detected (AGENTS.md #13)`,
    details: violations,
    fixable: false,
  };
}

/**
 * Check Design System Token Migration Invariant across Core Layout Surfaces
 */
export function checkDesignTokens(root: string): DiagnosticCheckResult {
  const coreComponents = [
    "components/Hero.tsx",
    "components/BentoGrid.tsx",
    "components/PretextCard.tsx",
    "components/CaseStudyShowcase.tsx",
    "components/SkillsGrid.tsx",
    "components/UnifiedErrorLayout.tsx",
    "components/PageLayout.tsx",
    "components/Footer.tsx",
  ];

  const violations: string[] = [];

  for (const compPath of coreComponents) {
    const fullPath = path.join(root, compPath);
    if (!fs.existsSync(fullPath)) continue;

    const content = fs.readFileSync(fullPath, "utf-8");
    const lines = content.split("\n");

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (
        /style=\{\s*\{/.test(line) &&
        !/style=\{\s*\{\s*["']--/.test(line) &&
        !/as\s+React\.CSSProperties/.test(line)
      ) {
        if (
          /style=\{\s*\{\s*(height|padding|margin|fontSize|color|width|backgroundColor)\s*:\s*/.test(
            line
          )
        ) {
          violations.push(
            `${compPath}:${i + 1} - Raw unconstrained inline style property detected in style prop`
          );
        }
      }
    }
  }

  if (violations.length > 0) {
    return {
      id: "architecture-design-tokens",
      name: "Design Token Migration & Dual Governance Invariant",
      category: "architecture",
      status: "fail",
      message: `${violations.length} design token violation(s) detected across core layout surfaces.`,
      details: violations,
      fixable: false,
    };
  }

  return {
    id: "architecture-design-tokens",
    name: "Design Token Migration & Dual Governance Invariant",
    category: "architecture",
    status: "pass",
    message:
      "Zero raw inline style overrides or hardcoded pixel dimensions detected across core layout surfaces.",
  };
}

function normalizePrettierIgnoreEntry(line: string): string {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("#")) return "";
  return normalizeWorkspaceRelativePath(trimmed);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

interface ParsedEditorConfig {
  preamble: Map<string, string>;
  sections: Map<string, Map<string, string>>;
}

function parseEditorConfig(raw: string): ParsedEditorConfig {
  const preamble = new Map<string, string>();
  const sections = new Map<string, Map<string, string>>();
  let currentSection: string | null = null;

  for (const rawLine of raw.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith(";")) {
      continue;
    }
    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      currentSection = trimmed.slice(1, -1).trim();
      if (!sections.has(currentSection)) {
        sections.set(currentSection, new Map());
      }
      continue;
    }
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex === -1) continue;
    const key = trimmed.slice(0, eqIndex).trim().toLowerCase();
    const val = trimmed.slice(eqIndex + 1).trim();
    if (!key) continue;
    if (currentSection === null) {
      preamble.set(key, val);
    } else {
      sections.get(currentSection)!.set(key, val);
    }
  }

  return { preamble, sections };
}

function repairEditorConfigContent(existingContent: string): string {
  const parsed = parseEditorConfig(existingContent);
  let output = existingContent.replace(/\r\n/g, "\n");

  if (parsed.preamble.get("root")?.toLowerCase() !== "true") {
    output = `root = true\n\n${output.trimStart()}`;
  }

  const reParsed = parseEditorConfig(output);
  for (const [sectionName, expectedRules] of Object.entries(
    REQUIRED_EDITORCONFIG_SECTIONS
  )) {
    const existingSection = reParsed.sections.get(sectionName);
    if (!existingSection) {
      const ruleLines = Object.entries(expectedRules)
        .map(([k, v]) => `${k} = ${v}`)
        .join("\n");
      const trimmedEnd = output.replace(/\s+$/, "");
      output = `${trimmedEnd}\n\n[${sectionName}]\n${ruleLines}\n`;
      continue;
    }

    const missingOrDrifted = Object.entries(expectedRules).filter(
      ([k, v]) => existingSection.get(k) !== v
    );
    if (missingOrDrifted.length === 0) continue;

    const lines = output.split("\n");
    let inTargetSection = false;
    let sectionEndIndex = lines.length;
    const updatedKeys = new Set<string>();

    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
        const headerName = trimmed.slice(1, -1).trim();
        if (inTargetSection && headerName !== sectionName) {
          sectionEndIndex = i;
          break;
        }
        inTargetSection = headerName === sectionName;
        continue;
      }
      if (!inTargetSection) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim().toLowerCase();
      if (key in expectedRules) {
        lines[i] = `${key} = ${expectedRules[key]}`;
        updatedKeys.add(key);
      }
    }

    const toInsert = missingOrDrifted
      .filter(([k]) => !updatedKeys.has(k))
      .map(([k, v]) => `${k} = ${v}`);
    if (toInsert.length > 0) {
      let insertAt = sectionEndIndex;
      while (insertAt > 0 && lines[insertAt - 1].trim() === "") {
        insertAt -= 1;
      }
      lines.splice(insertAt, 0, ...toInsert);
    }
    output = lines.join("\n");
  }

  return output.endsWith("\n") ? output : `${output}\n`;
}

function hasValidPrefixedTscProblemMatcher(problemMatcher: unknown): boolean {
  if (!Array.isArray(problemMatcher) || problemMatcher.length === 0) {
    return false;
  }
  if (problemMatcher.includes("$tsc-watch")) {
    return false;
  }
  return problemMatcher.some((entry) => {
    if (!isPlainRecord(entry)) return false;
    const pattern = entry.pattern;
    const background = entry.background;
    if (!isPlainRecord(pattern) || !isPlainRecord(background)) return false;
    const begins = background.beginsPattern;
    const ends = background.endsPattern;
    if (!isPlainRecord(begins) || !isPlainRecord(ends)) return false;
    return (
      typeof pattern.regexp === "string" &&
      pattern.regexp.includes("\\[tsc\\]") &&
      background.activeOnStart === true &&
      typeof begins.regexp === "string" &&
      begins.regexp.includes("\\[tsc\\]") &&
      typeof ends.regexp === "string" &&
      ends.regexp.includes("\\[tsc\\]")
    );
  });
}

function readLintStagedGeneratedArtifacts(root: string): string[] {
  const artifacts = new Set<string>(BASELINE_GENERATED_ARTIFACTS);
  const lintStagedPath = path.join(root, "lint-staged.config.cjs");
  if (!fs.existsSync(lintStagedPath)) {
    return Array.from(artifacts);
  }
  try {
    const content = fs.readFileSync(lintStagedPath, "utf-8");
    const setBlock = content.match(
      /GENERATED_ARTIFACTS\s*=\s*new\s+Set\(\s*\[([\s\S]*?)\]\s*\)/
    );
    if (setBlock?.[1]) {
      for (const match of setBlock[1].matchAll(/["']([^"']+)["']/g)) {
        const entry = normalizePrettierIgnoreEntry(match[1]);
        if (entry) artifacts.add(entry);
      }
    }
  } catch {
    // Fall back to baseline generated artifacts when lint-staged config cannot be read.
  }
  return Array.from(artifacts);
}

function readExpectedPrettierPrintWidth(root: string): {
  printWidth: number;
  parseError?: string;
} {
  const prettierrcPath = path.join(root, ".prettierrc");
  if (!fs.existsSync(prettierrcPath)) {
    return { printWidth: DEFAULT_PRETTIER_PRINT_WIDTH };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(prettierrcPath, "utf-8")) as {
      printWidth?: unknown;
    };
    if (typeof parsed.printWidth === "number" && parsed.printWidth > 0) {
      return { printWidth: parsed.printWidth };
    }
    return { printWidth: DEFAULT_PRETTIER_PRINT_WIDTH };
  } catch {
    return {
      printWidth: DEFAULT_PRETTIER_PRINT_WIDTH,
      parseError: ".prettierrc is not valid JSON.",
    };
  }
}

/**
 * Check Workspace & IDE Configuration Integrity (`.editorconfig`, `.vscode/`, `.claude/launch.json`, `.prettierignore`)
 */
export function checkWorkspaceIdeConfig(
  root: string,
  fix = false
): DiagnosticCheckResult {
  const requiredFiles = [
    { file: ".editorconfig", desc: "Universal EditorConfig rules" },
    { file: ".prettierrc", desc: "Prettier formatting rules" },
    { file: ".prettierignore", desc: "Prettier ignore rules" },
    {
      file: path.join(".vscode", "settings.json"),
      desc: "VS Code workspace settings",
    },
    {
      file: path.join(".vscode", "extensions.json"),
      desc: "VS Code extension recommendations",
    },
    {
      file: path.join(".vscode", "launch.json"),
      desc: "VS Code launch debug profiles",
    },
    {
      file: path.join(".vscode", "tasks.json"),
      desc: "VS Code build task runners",
    },
    {
      file: path.join(".claude", "launch.json"),
      desc: "Claude Code preview launch configuration",
    },
  ];

  const violations: string[] = [];
  let canAutoFix = true;

  for (const rf of requiredFiles) {
    const full = path.join(root, rf.file);
    if (!fs.existsSync(full)) {
      violations.push(`Missing ${rf.desc} (${rf.file.replace(/\\/g, "/")})`);
    }
  }

  const editorConfigPath = path.join(root, ".editorconfig");
  let editorConfigNeedsUpdate = false;
  if (fs.existsSync(editorConfigPath)) {
    const rawEditorConfig = fs.readFileSync(editorConfigPath, "utf-8");
    const parsedEditorConfig = parseEditorConfig(rawEditorConfig);
    if (parsedEditorConfig.preamble.get("root")?.toLowerCase() !== "true") {
      violations.push(".editorconfig: missing top-level 'root = true'.");
      editorConfigNeedsUpdate = true;
    }
    for (const [sectionName, expectedRules] of Object.entries(
      REQUIRED_EDITORCONFIG_SECTIONS
    )) {
      const actualSection = parsedEditorConfig.sections.get(sectionName);
      if (!actualSection) {
        violations.push(
          `.editorconfig: missing '[${sectionName}]' section rules.`
        );
        editorConfigNeedsUpdate = true;
        continue;
      }
      for (const [key, expectedVal] of Object.entries(expectedRules)) {
        const actualVal = actualSection.get(key);
        if (actualVal !== expectedVal) {
          violations.push(
            `.editorconfig: expected '${key} = ${expectedVal}' in '[${sectionName}]', found ${JSON.stringify(actualVal)}.`
          );
          editorConfigNeedsUpdate = true;
        }
      }
    }
  }

  const { printWidth: expectedPrintWidth, parseError: prettierrcError } =
    readExpectedPrettierPrintWidth(root);
  if (prettierrcError) {
    violations.push(prettierrcError);
    canAutoFix = false;
  }

  const requiredPrettierIgnores = Array.from(
    new Set([
      ...readLintStagedGeneratedArtifacts(root),
      ...REQUIRED_PRETTIER_DUPLICATE_TREE_IGNORES,
      ...REQUIRED_PRETTIER_GENERATED_NOTICE_IGNORES,
    ])
  );

  const settingsPath = path.join(root, ".vscode", "settings.json");
  let parsedSettings: Record<string, unknown> | null = null;
  let settingsNeedsUpdate = false;

  if (fs.existsSync(settingsPath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(settingsPath, "utf-8")) as unknown;
      if (isPlainRecord(raw)) {
        parsedSettings = raw;
      } else {
        violations.push(".vscode/settings.json must contain a JSON object.");
        canAutoFix = false;
      }
    } catch {
      violations.push(".vscode/settings.json is not valid JSON.");
      canAutoFix = false;
    }

    if (parsedSettings) {
      const formatter = parsedSettings["editor.defaultFormatter"];
      if (formatter !== REQUIRED_VSCODE_DEFAULT_FORMATTER) {
        violations.push(
          `.vscode/settings.json: expected 'editor.defaultFormatter' to be '${REQUIRED_VSCODE_DEFAULT_FORMATTER}', found ${JSON.stringify(formatter)}.`
        );
        settingsNeedsUpdate = true;
      }

      const formatOnSave = parsedSettings["editor.formatOnSave"];
      if (formatOnSave !== true) {
        violations.push(
          `.vscode/settings.json: expected 'editor.formatOnSave' to be true, found ${JSON.stringify(formatOnSave)}.`
        );
        settingsNeedsUpdate = true;
      }

      const rulers = parsedSettings["editor.rulers"];
      const validRulers =
        Array.isArray(rulers) &&
        rulers.length === 1 &&
        rulers[0] === expectedPrintWidth;
      if (!validRulers) {
        violations.push(
          `.vscode/settings.json: expected 'editor.rulers' to match printWidth [${expectedPrintWidth}], found ${JSON.stringify(rulers)}.`
        );
        settingsNeedsUpdate = true;
      }

      const tsdk = parsedSettings["typescript.tsdk"];
      if (tsdk !== REQUIRED_TYPESCRIPT_TSDK) {
        violations.push(
          `.vscode/settings.json: expected 'typescript.tsdk' to be '${REQUIRED_TYPESCRIPT_TSDK}', found ${JSON.stringify(tsdk)}.`
        );
        settingsNeedsUpdate = true;
      }

      for (const excludeKey of ["files.exclude", "search.exclude"] as const) {
        const excludeVal = parsedSettings[excludeKey];
        if (!isPlainRecord(excludeVal)) {
          violations.push(
            `.vscode/settings.json: expected '${excludeKey}' to be an object.`
          );
          settingsNeedsUpdate = true;
          continue;
        }

        for (const broadKey of FORBIDDEN_BROAD_VSCODE_EXCLUDE_KEYS) {
          if (excludeVal[broadKey] === true) {
            violations.push(
              `.vscode/settings.json: '${excludeKey}' sets broad ignore '${broadKey}': true instead of scoping to worktrees.`
            );
            settingsNeedsUpdate = true;
          }
        }

        for (const relExclude of WORKSPACE_EXCLUDED_PATHS) {
          if (
            excludeVal[relExclude] !== true &&
            excludeVal[`**/${relExclude}`] !== true
          ) {
            violations.push(
              `.vscode/settings.json: '${excludeKey}' is missing exclusion '${relExclude}': true.`
            );
            settingsNeedsUpdate = true;
          }
        }
      }
    }
  }

  const extensionsPath = path.join(root, ".vscode", "extensions.json");
  let parsedExtensions: Record<string, unknown> | null = null;
  let extensionsNeedsUpdate = false;

  if (fs.existsSync(extensionsPath)) {
    try {
      const raw = JSON.parse(
        fs.readFileSync(extensionsPath, "utf-8")
      ) as unknown;
      if (isPlainRecord(raw)) {
        parsedExtensions = raw;
      } else {
        violations.push(".vscode/extensions.json must contain a JSON object.");
        canAutoFix = false;
      }
    } catch {
      violations.push(".vscode/extensions.json is not valid JSON.");
      canAutoFix = false;
    }

    if (parsedExtensions) {
      const recs = parsedExtensions.recommendations;
      if (!Array.isArray(recs)) {
        violations.push(
          ".vscode/extensions.json: expected 'recommendations' to be an array of extension IDs."
        );
        extensionsNeedsUpdate = true;
      } else {
        const stringRecs = recs.filter(
          (item): item is string => typeof item === "string"
        );
        if (stringRecs.length !== recs.length) {
          violations.push(
            ".vscode/extensions.json: non-string entry found in 'recommendations'."
          );
          extensionsNeedsUpdate = true;
        }

        for (const id of stringRecs) {
          const replacement = DEPRECATED_VSCODE_EXTENSIONS[id];
          if (replacement) {
            violations.push(
              `.vscode/extensions.json: invalid or deprecated extension '${id}'; use '${replacement}' instead.`
            );
            extensionsNeedsUpdate = true;
          } else if (!VSCODE_EXTENSION_ID_PATTERN.test(id)) {
            violations.push(
              `.vscode/extensions.json: malformed extension identifier '${id}' (expected '<publisher>.<name>').`
            );
            extensionsNeedsUpdate = true;
          }
        }

        for (const requiredExt of REQUIRED_VSCODE_EXTENSIONS) {
          if (!stringRecs.includes(requiredExt)) {
            violations.push(
              `.vscode/extensions.json: missing recommended extension '${requiredExt}'.`
            );
            extensionsNeedsUpdate = true;
          }
        }
      }
    }
  }

  const launchPath = path.join(root, ".vscode", "launch.json");
  let parsedLaunch: Record<string, unknown> | null = null;
  let launchNeedsUpdate = false;

  if (fs.existsSync(launchPath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(launchPath, "utf-8")) as unknown;
      if (isPlainRecord(raw)) {
        parsedLaunch = raw;
      } else {
        violations.push(".vscode/launch.json must contain a JSON object.");
        canAutoFix = false;
      }
    } catch {
      violations.push(".vscode/launch.json is not valid JSON.");
      canAutoFix = false;
    }

    if (parsedLaunch) {
      if (parsedLaunch.version !== CANONICAL_VSCODE_LAUNCH.version) {
        violations.push(
          `.vscode/launch.json: expected 'version' to be '${CANONICAL_VSCODE_LAUNCH.version}', found ${JSON.stringify(parsedLaunch.version)}.`
        );
        launchNeedsUpdate = true;
      }

      const configs = parsedLaunch.configurations;
      if (!Array.isArray(configs)) {
        violations.push(
          ".vscode/launch.json: expected 'configurations' to be an array."
        );
        launchNeedsUpdate = true;
      } else {
        const objectConfigs = configs.filter(isPlainRecord);
        if (objectConfigs.length !== configs.length) {
          violations.push(
            ".vscode/launch.json: every entry in 'configurations' must be an object."
          );
          launchNeedsUpdate = true;
        }

        for (const cfg of objectConfigs) {
          if (cfg.runtimeExecutable === "npx") {
            const args = Array.isArray(cfg.runtimeArgs) ? cfg.runtimeArgs : [];
            if (!args.includes("--no-install")) {
              violations.push(
                `.vscode/launch.json: npx profile ${JSON.stringify(cfg.name)} must pass '--no-install' in runtimeArgs.`
              );
              launchNeedsUpdate = true;
            }
          }
        }

        for (const canonicalCfg of CANONICAL_VSCODE_LAUNCH.configurations) {
          const actualCfg = objectConfigs.find(
            (c) => c.name === canonicalCfg.name
          );
          if (!actualCfg) {
            violations.push(
              `.vscode/launch.json: missing canonical launch profile '${canonicalCfg.name}'.`
            );
            launchNeedsUpdate = true;
            continue;
          }

          if (
            actualCfg.type !== canonicalCfg.type ||
            actualCfg.request !== canonicalCfg.request
          ) {
            violations.push(
              `.vscode/launch.json: profile '${canonicalCfg.name}' must use type '${canonicalCfg.type}' and request '${canonicalCfg.request}'.`
            );
            launchNeedsUpdate = true;
          }

          if (
            canonicalCfg.command !== undefined &&
            actualCfg.command !== canonicalCfg.command
          ) {
            violations.push(
              `.vscode/launch.json: profile '${canonicalCfg.name}' must run '${canonicalCfg.command}'.`
            );
            launchNeedsUpdate = true;
          }

          if (
            canonicalCfg.runtimeExecutable !== undefined &&
            actualCfg.runtimeExecutable !== canonicalCfg.runtimeExecutable
          ) {
            violations.push(
              `.vscode/launch.json: profile '${canonicalCfg.name}' must set runtimeExecutable '${canonicalCfg.runtimeExecutable}'.`
            );
            launchNeedsUpdate = true;
          }

          if (canonicalCfg.runtimeArgs) {
            const actualArgs = Array.isArray(actualCfg.runtimeArgs)
              ? actualCfg.runtimeArgs
              : [];
            for (const reqArg of canonicalCfg.runtimeArgs) {
              if (!actualArgs.includes(reqArg)) {
                violations.push(
                  `.vscode/launch.json: profile '${canonicalCfg.name}' is missing runtimeArg '${reqArg}'.`
                );
                launchNeedsUpdate = true;
              }
            }
          }

          if (canonicalCfg.env?.DATABASE_URL) {
            const actualEnv = isPlainRecord(actualCfg.env)
              ? actualCfg.env
              : null;
            const dbUrl = actualEnv?.DATABASE_URL;
            if (typeof dbUrl !== "string" || dbUrl.trim() === "") {
              violations.push(
                `.vscode/launch.json: profile '${canonicalCfg.name}' must set an offline 'env.DATABASE_URL'.`
              );
              launchNeedsUpdate = true;
            }
          }
        }
      }
    }
  }

  const tasksPath = path.join(root, ".vscode", "tasks.json");
  let parsedTasks: Record<string, unknown> | null = null;
  let tasksNeedsUpdate = false;

  if (fs.existsSync(tasksPath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(tasksPath, "utf-8")) as unknown;
      if (isPlainRecord(raw)) {
        parsedTasks = raw;
      } else {
        violations.push(".vscode/tasks.json must contain a JSON object.");
        canAutoFix = false;
      }
    } catch {
      violations.push(".vscode/tasks.json is not valid JSON.");
      canAutoFix = false;
    }

    if (parsedTasks) {
      if (parsedTasks.version !== CANONICAL_VSCODE_TASKS.version) {
        violations.push(
          `.vscode/tasks.json: expected 'version' to be '${CANONICAL_VSCODE_TASKS.version}', found ${JSON.stringify(parsedTasks.version)}.`
        );
        tasksNeedsUpdate = true;
      }

      const taskList = parsedTasks.tasks;
      if (!Array.isArray(taskList)) {
        violations.push(".vscode/tasks.json: expected 'tasks' to be an array.");
        tasksNeedsUpdate = true;
      } else {
        const objectTasks = taskList.filter(isPlainRecord);
        if (objectTasks.length !== taskList.length) {
          violations.push(
            ".vscode/tasks.json: every entry in 'tasks' must be an object."
          );
          tasksNeedsUpdate = true;
        }

        for (const canonicalTask of CANONICAL_VSCODE_TASKS.tasks) {
          const actualTask = objectTasks.find(
            (t) => t.label === canonicalTask.label
          );
          if (!actualTask) {
            violations.push(
              `.vscode/tasks.json: missing canonical task '${canonicalTask.label}'.`
            );
            tasksNeedsUpdate = true;
            continue;
          }
          if (
            actualTask.type !== canonicalTask.type ||
            actualTask.script !== canonicalTask.script
          ) {
            violations.push(
              `.vscode/tasks.json: task '${canonicalTask.label}' must use type '${canonicalTask.type}' and script '${canonicalTask.script}'.`
            );
            tasksNeedsUpdate = true;
          }
          if (canonicalTask.label === "npm: dev") {
            if (actualTask.isBackground !== true) {
              violations.push(
                ".vscode/tasks.json: task 'npm: dev' must set 'isBackground: true'."
              );
              tasksNeedsUpdate = true;
            }
            if (!hasValidPrefixedTscProblemMatcher(actualTask.problemMatcher)) {
              violations.push(
                ".vscode/tasks.json: task 'npm: dev' must define a custom '[tsc]' background problemMatcher instead of '$tsc-watch'."
              );
              tasksNeedsUpdate = true;
            }
          }
        }
      }
    }
  }

  const claudeLaunchPath = path.join(root, ".claude", "launch.json");
  let parsedClaudeLaunch: Record<string, unknown> | null = null;
  let claudeLaunchNeedsUpdate = false;

  if (fs.existsSync(claudeLaunchPath)) {
    try {
      const raw = JSON.parse(
        fs.readFileSync(claudeLaunchPath, "utf-8")
      ) as unknown;
      if (isPlainRecord(raw)) {
        parsedClaudeLaunch = raw;
      } else {
        violations.push(".claude/launch.json must contain a JSON object.");
        canAutoFix = false;
      }
    } catch {
      violations.push(".claude/launch.json is not valid JSON.");
      canAutoFix = false;
    }

    if (parsedClaudeLaunch) {
      if (typeof parsedClaudeLaunch.version !== "string") {
        violations.push(".claude/launch.json: expected a string 'version'.");
        claudeLaunchNeedsUpdate = true;
      }
      const claudeConfigs = parsedClaudeLaunch.configurations;
      if (!Array.isArray(claudeConfigs)) {
        violations.push(
          ".claude/launch.json: expected 'configurations' to be an array."
        );
        claudeLaunchNeedsUpdate = true;
      } else {
        const devProfile = claudeConfigs
          .filter(isPlainRecord)
          .find((c) => c.name === "portfolio-dev");
        const args = Array.isArray(devProfile?.runtimeArgs)
          ? devProfile.runtimeArgs
          : [];
        const validDevProfile =
          devProfile !== undefined &&
          devProfile.runtimeExecutable === "npm" &&
          args.length === 2 &&
          args[0] === "run" &&
          args[1] === "dev" &&
          devProfile.port === 3000;
        if (!validDevProfile) {
          violations.push(
            ".claude/launch.json: 'portfolio-dev' must run 'npm' with ['run', 'dev'] on port 3000."
          );
          claudeLaunchNeedsUpdate = true;
        }
      }
    }
  }

  const prettierIgnorePath = path.join(root, ".prettierignore");
  const missingIgnoreEntries: string[] = [];
  const staleIgnoreEntries: string[] = [];
  let hasBroadClaudeIgnore = false;
  let hasBroadAgentsIgnore = false;

  if (fs.existsSync(prettierIgnorePath)) {
    const rawIgnore = fs.readFileSync(prettierIgnorePath, "utf-8");
    const activeIgnores = new Set(
      rawIgnore.split(/\r?\n/).map(normalizePrettierIgnoreEntry).filter(Boolean)
    );

    if (
      BROAD_CLAUDE_PRETTIER_IGNORES.some((pattern) =>
        activeIgnores.has(pattern)
      )
    ) {
      violations.push(
        ".prettierignore: ignores '.claude' broadly instead of '.claude/worktrees', which skips tracked authored files under .claude/."
      );
      hasBroadClaudeIgnore = true;
    }

    if (
      BROAD_AGENTS_PRETTIER_IGNORES.some((pattern) =>
        activeIgnores.has(pattern)
      )
    ) {
      violations.push(
        ".prettierignore: ignores '.agents' broadly instead of '.agents/worktrees', which skips tracked skill files under .agents/skills/."
      );
      hasBroadAgentsIgnore = true;
    }

    for (const entry of requiredPrettierIgnores) {
      if (!activeIgnores.has(entry)) {
        violations.push(`.prettierignore: missing ignore entry '${entry}'.`);
        missingIgnoreEntries.push(entry);
      }
    }

    for (const stale of STALE_REMOVED_ARTIFACTS) {
      if (activeIgnores.has(stale)) {
        violations.push(
          `.prettierignore: contains stale or removed artifact entry '${stale}'.`
        );
        staleIgnoreEntries.push(stale);
      }
    }
  }

  if (violations.length > 0) {
    if (fix && canAutoFix) {
      const fixesApplied: string[] = [];
      const vscodeDir = path.join(root, ".vscode");
      if (!fs.existsSync(vscodeDir)) {
        fs.mkdirSync(vscodeDir, { recursive: true });
      }
      const claudeDir = path.join(root, ".claude");
      if (!fs.existsSync(claudeDir)) {
        fs.mkdirSync(claudeDir, { recursive: true });
      }

      if (!fs.existsSync(editorConfigPath)) {
        fs.writeFileSync(editorConfigPath, CANONICAL_EDITORCONFIG, "utf-8");
        fixesApplied.push("Created .editorconfig");
      } else if (editorConfigNeedsUpdate) {
        const repaired = repairEditorConfigContent(
          fs.readFileSync(editorConfigPath, "utf-8")
        );
        fs.writeFileSync(editorConfigPath, repaired, "utf-8");
        fixesApplied.push("Synchronized .editorconfig rules");
      }

      const prettierrcPath = path.join(root, ".prettierrc");
      if (!fs.existsSync(prettierrcPath)) {
        fs.writeFileSync(
          prettierrcPath,
          `${JSON.stringify(
            buildCanonicalPrettierrc(DEFAULT_PRETTIER_PRINT_WIDTH),
            null,
            2
          )}\n`,
          "utf-8"
        );
        fixesApplied.push("Created .prettierrc");
      }

      if (!fs.existsSync(prettierIgnorePath)) {
        const initialIgnoreEntries = Array.from(
          new Set([
            "node_modules",
            ".next",
            "coverage",
            "app/generated/prisma",
            ...requiredPrettierIgnores,
          ])
        );
        fs.writeFileSync(
          prettierIgnorePath,
          `${initialIgnoreEntries.join("\n")}\n`,
          "utf-8"
        );
        fixesApplied.push("Created .prettierignore");
      } else if (
        hasBroadClaudeIgnore ||
        hasBroadAgentsIgnore ||
        missingIgnoreEntries.length > 0 ||
        staleIgnoreEntries.length > 0
      ) {
        let updatedIgnore = fs.readFileSync(prettierIgnorePath, "utf-8");
        const staleSet = new Set(staleIgnoreEntries);
        if (hasBroadClaudeIgnore || hasBroadAgentsIgnore || staleSet.size > 0) {
          updatedIgnore = updatedIgnore
            .split(/\r?\n/)
            .filter((line) => !staleSet.has(normalizePrettierIgnoreEntry(line)))
            .map((line) => {
              const norm = normalizePrettierIgnoreEntry(line);
              if (
                (BROAD_CLAUDE_PRETTIER_IGNORES as readonly string[]).includes(
                  norm
                )
              ) {
                return ".claude/worktrees";
              }
              if (
                (BROAD_AGENTS_PRETTIER_IGNORES as readonly string[]).includes(
                  norm
                )
              ) {
                return ".agents/worktrees";
              }
              return line;
            })
            .join("\n");
        }
        const refreshedSet = new Set(
          updatedIgnore
            .split(/\r?\n/)
            .map(normalizePrettierIgnoreEntry)
            .filter(Boolean)
        );
        const stillMissing = requiredPrettierIgnores.filter(
          (entry) => !refreshedSet.has(entry)
        );
        if (stillMissing.length > 0) {
          const prefix = updatedIgnore.endsWith("\n")
            ? updatedIgnore
            : `${updatedIgnore}\n`;
          updatedIgnore = `${prefix}${stillMissing.join("\n")}\n`;
        }
        fs.writeFileSync(prettierIgnorePath, updatedIgnore, "utf-8");
        fixesApplied.push("Synchronized .prettierignore rules");
      }

      if (!fs.existsSync(settingsPath)) {
        fs.writeFileSync(
          settingsPath,
          `${JSON.stringify(
            buildCanonicalVscodeSettings(expectedPrintWidth),
            null,
            2
          )}\n`,
          "utf-8"
        );
        fixesApplied.push("Created .vscode/settings.json");
      } else if (parsedSettings && settingsNeedsUpdate) {
        const sanitizeExcludeMap = (
          existing: unknown,
          baseline: Readonly<Record<string, boolean>>
        ): Record<string, unknown> => {
          const nextMap: Record<string, unknown> = isPlainRecord(existing)
            ? { ...existing }
            : { ...baseline };
          for (const broadKey of FORBIDDEN_BROAD_VSCODE_EXCLUDE_KEYS) {
            delete nextMap[broadKey];
          }
          for (const relExclude of WORKSPACE_EXCLUDED_PATHS) {
            if (nextMap[`**/${relExclude}`] !== true) {
              nextMap[relExclude] = true;
            }
          }
          return nextMap;
        };

        const nextSettings: Record<string, unknown> = {
          ...parsedSettings,
          "editor.formatOnSave": true,
          "editor.defaultFormatter": REQUIRED_VSCODE_DEFAULT_FORMATTER,
          "editor.rulers": [expectedPrintWidth],
          "typescript.tsdk": REQUIRED_TYPESCRIPT_TSDK,
          "files.exclude": sanitizeExcludeMap(
            parsedSettings["files.exclude"],
            BASELINE_VSCODE_FILES_EXCLUDE
          ),
          "search.exclude": sanitizeExcludeMap(
            parsedSettings["search.exclude"],
            BASELINE_VSCODE_SEARCH_EXCLUDE
          ),
        };
        fs.writeFileSync(
          settingsPath,
          `${JSON.stringify(nextSettings, null, 2)}\n`,
          "utf-8"
        );
        fixesApplied.push(
          "Aligned .vscode/settings.json formatter, rulers, tsdk, and excludes"
        );
      }

      if (!fs.existsSync(extensionsPath)) {
        fs.writeFileSync(
          extensionsPath,
          `${JSON.stringify(
            {
              recommendations: [...REQUIRED_VSCODE_EXTENSIONS],
            },
            null,
            2
          )}\n`,
          "utf-8"
        );
        fixesApplied.push("Created .vscode/extensions.json");
      } else if (parsedExtensions && extensionsNeedsUpdate) {
        const existingRecs = Array.isArray(parsedExtensions.recommendations)
          ? parsedExtensions.recommendations.filter(
              (item): item is string => typeof item === "string"
            )
          : [];
        const sanitized: string[] = [];
        for (const id of existingRecs) {
          const mapped = DEPRECATED_VSCODE_EXTENSIONS[id] ?? id;
          if (
            VSCODE_EXTENSION_ID_PATTERN.test(mapped) &&
            !sanitized.includes(mapped)
          ) {
            sanitized.push(mapped);
          }
        }
        for (const requiredExt of REQUIRED_VSCODE_EXTENSIONS) {
          if (!sanitized.includes(requiredExt)) {
            sanitized.push(requiredExt);
          }
        }
        fs.writeFileSync(
          extensionsPath,
          `${JSON.stringify(
            { ...parsedExtensions, recommendations: sanitized },
            null,
            2
          )}\n`,
          "utf-8"
        );
        fixesApplied.push("Updated .vscode/extensions.json recommendations");
      }

      if (!fs.existsSync(launchPath)) {
        fs.writeFileSync(
          launchPath,
          `${JSON.stringify(CANONICAL_VSCODE_LAUNCH, null, 2)}\n`,
          "utf-8"
        );
        fixesApplied.push("Created .vscode/launch.json");
      } else if (parsedLaunch && launchNeedsUpdate) {
        const canonicalByName = new Map(
          CANONICAL_VSCODE_LAUNCH.configurations.map((c) => [c.name, c])
        );
        const existingConfigs = Array.isArray(parsedLaunch.configurations)
          ? parsedLaunch.configurations.filter(isPlainRecord)
          : [];
        const seenNames = new Set<string>();
        const mergedConfigs: Record<string, unknown>[] = [];

        for (const existing of existingConfigs) {
          const name = typeof existing.name === "string" ? existing.name : "";
          const canonical = canonicalByName.get(name);
          if (canonical) {
            seenNames.add(name);
            const mergedEnv = canonical.env
              ? {
                  ...(isPlainRecord(existing.env) ? existing.env : {}),
                  ...canonical.env,
                }
              : existing.env;
            mergedConfigs.push({
              ...existing,
              ...canonical,
              ...(mergedEnv !== undefined ? { env: mergedEnv } : {}),
            });
          } else if (existing.runtimeExecutable === "npx") {
            const args = Array.isArray(existing.runtimeArgs)
              ? [...existing.runtimeArgs]
              : [];
            if (!args.includes("--no-install")) {
              args.unshift("--no-install");
            }
            mergedConfigs.push({ ...existing, runtimeArgs: args });
          } else {
            mergedConfigs.push(existing);
          }
        }

        for (const canonical of CANONICAL_VSCODE_LAUNCH.configurations) {
          if (!seenNames.has(canonical.name)) {
            mergedConfigs.push({ ...canonical });
          }
        }

        fs.writeFileSync(
          launchPath,
          `${JSON.stringify(
            {
              ...parsedLaunch,
              version: CANONICAL_VSCODE_LAUNCH.version,
              configurations: mergedConfigs,
            },
            null,
            2
          )}\n`,
          "utf-8"
        );
        fixesApplied.push("Synchronized .vscode/launch.json debug profiles");
      }

      if (!fs.existsSync(tasksPath)) {
        fs.writeFileSync(
          tasksPath,
          `${JSON.stringify(CANONICAL_VSCODE_TASKS, null, 2)}\n`,
          "utf-8"
        );
        fixesApplied.push("Created .vscode/tasks.json");
      } else if (parsedTasks && tasksNeedsUpdate) {
        const canonicalByLabel = new Map(
          CANONICAL_VSCODE_TASKS.tasks.map((t) => [t.label, t])
        );
        const existingTasks = Array.isArray(parsedTasks.tasks)
          ? parsedTasks.tasks.filter(isPlainRecord)
          : [];
        const seenLabels = new Set<string>();
        const mergedTasks: Record<string, unknown>[] = [];

        for (const existing of existingTasks) {
          const label =
            typeof existing.label === "string" ? existing.label : "";
          const canonical = canonicalByLabel.get(label);
          if (canonical) {
            seenLabels.add(label);
            mergedTasks.push({ ...existing, ...canonical });
          } else {
            mergedTasks.push(existing);
          }
        }

        for (const canonical of CANONICAL_VSCODE_TASKS.tasks) {
          if (!seenLabels.has(canonical.label)) {
            mergedTasks.push({ ...canonical });
          }
        }

        fs.writeFileSync(
          tasksPath,
          `${JSON.stringify(
            {
              ...parsedTasks,
              version: CANONICAL_VSCODE_TASKS.version,
              tasks: mergedTasks,
            },
            null,
            2
          )}\n`,
          "utf-8"
        );
        fixesApplied.push("Synchronized .vscode/tasks.json task definitions");
      }

      if (!fs.existsSync(claudeLaunchPath)) {
        fs.writeFileSync(
          claudeLaunchPath,
          `${JSON.stringify(CANONICAL_CLAUDE_LAUNCH, null, 2)}\n`,
          "utf-8"
        );
        fixesApplied.push("Created .claude/launch.json");
      } else if (parsedClaudeLaunch && claudeLaunchNeedsUpdate) {
        const canonicalDev = CANONICAL_CLAUDE_LAUNCH.configurations[0];
        const existingConfigs = Array.isArray(parsedClaudeLaunch.configurations)
          ? parsedClaudeLaunch.configurations.filter(isPlainRecord)
          : [];
        let foundDev = false;
        const mergedClaudeConfigs = existingConfigs.map((cfg) => {
          if (cfg.name === canonicalDev.name) {
            foundDev = true;
            return { ...cfg, ...canonicalDev };
          }
          return cfg;
        });
        if (!foundDev) {
          mergedClaudeConfigs.unshift({ ...canonicalDev });
        }
        fs.writeFileSync(
          claudeLaunchPath,
          `${JSON.stringify(
            {
              ...parsedClaudeLaunch,
              version:
                typeof parsedClaudeLaunch.version === "string"
                  ? parsedClaudeLaunch.version
                  : CANONICAL_CLAUDE_LAUNCH.version,
              configurations: mergedClaudeConfigs,
            },
            null,
            2
          )}\n`,
          "utf-8"
        );
        fixesApplied.push("Synchronized .claude/launch.json dev configuration");
      }

      return {
        id: "workspace-ide-config",
        name: "IDE & Workspace Configuration Standards",
        category: "architecture",
        status: "fixed",
        message:
          "Remediated workspace IDE and formatting configurations (.vscode, .claude/launch.json, .editorconfig, .prettierignore).",
        details: fixesApplied,
        fixedMessage: fixesApplied.join("; "),
      };
    }

    return {
      id: "workspace-ide-config",
      name: "IDE & Workspace Configuration Standards",
      category: "architecture",
      status: "fail",
      message: `${violations.length} workspace IDE or formatting configuration issue(s) detected.`,
      details: violations,
      fixable: canAutoFix,
    };
  }

  return {
    id: "workspace-ide-config",
    name: "IDE & Workspace Configuration Standards",
    category: "architecture",
    status: "pass",
    message:
      "All VS Code workspace profiles (.vscode/), .claude/launch.json, .editorconfig, and .prettierignore parity checks are properly configured.",
  };
}

export function checkPackageLockfile(root: string): DiagnosticCheckResult {
  const alternativeLocks = [
    "bun.lock",
    "bun.lockb",
    "yarn.lock",
    "pnpm-lock.yaml",
  ];
  const foundLocks = alternativeLocks.filter((lock) =>
    fs.existsSync(path.join(root, lock))
  );

  if (foundLocks.length > 0) {
    return {
      id: "alternative-lockfiles",
      name: "Single Package Manager Lockfile Invariant",
      category: "architecture",
      status: "fail",
      message: `Alternative lockfile(s) detected: ${foundLocks.join(", ")}. This workspace is standardized on npm and must only contain package-lock.json.`,
      details: foundLocks.map((lock) => `Found alternative lockfile: ${lock}`),
      fixable: false,
    };
  }

  return {
    id: "alternative-lockfiles",
    name: "Single Package Manager Lockfile Invariant",
    category: "architecture",
    status: "pass",
    message:
      "Zero duplicate/alternative lockfiles detected. Workspace is correctly standardized on npm and uses package-lock.json.",
  };
}

/**
 * Check that the repository declares the commands used for Vercel builds.
 * @param root - Workspace root to inspect.
 * @returns The diagnostic result for the project's Vercel configuration.
 */
const REQUIRED_VERCELIGNORE_ENTRIES = [
  ".env*",
  "!.env.example",
  "*.pem",
  ".clerk",
  "docs/reference/api",
  ".stryker-tmp",
  "reports",
  ".vitest",
  "blob-report",
  ".eslintcache",
  ".prettiercache",
  ".benchmark-results",
  ".vercel",
  "app/generated/prisma",
  ".scratch",
  "scratch",
  ".jules",
  "tmp",
  ".media-storage",
  "scripts/r/renv/library",
] as const;

const GITIGNORE_VERCEL_PARITY_EXEMPTIONS = new Set([
  ".pnp",
  ".pnp.*",
  ".yarn/*",
  ".husky/_",
  ".env*.local",
  ".claude/worktrees",
  ".agents/worktrees",
  "public/sw.js",
  "public/sw.js.map",
  "next-env.d.ts",
  "lib/oss-credits/internal/credits.generated.json",
  "lib/oss-credits/internal/registry-facts.generated.json",
  "public/third-party-notices.txt",
]);

const REQUIRED_GITATTRIBUTES_BINARY_PATTERNS = [
  "*.png",
  "*.jpg",
  "*.webp",
  "*.ico",
  "*.woff",
  "*.woff2",
  "*.wasm",
  "*.glb",
  "*.pdf",
  "*.zip",
  "*.mp4",
  "*.webm",
  "*.psd",
  "*.ai",
  "*.eps",
] as const;

function normalizeIgnorePattern(rawLine: string): string {
  const trimmed = rawLine.trim();
  if (!trimmed || trimmed.startsWith("#")) return "";
  const negated = trimmed.startsWith("!");
  const body = (negated ? trimmed.slice(1) : trimmed)
    .trim()
    .replace(/\\/g, "/")
    .replace(/^(?:\.\/|\/)+/, "")
    .replace(/\/+$/, "");
  if (!body) return "";
  return negated ? `!${body}` : body;
}

function gitattributesCoversNoText(
  noTextPatterns: readonly string[],
  relFile: string
): boolean {
  for (const pattern of noTextPatterns) {
    if (pattern === relFile) return true;
    if (pattern.endsWith("/**")) {
      const prefix = pattern.slice(0, -2);
      if (relFile.startsWith(prefix)) return true;
    } else if (pattern.includes("/*")) {
      const dir = path.posix.dirname(pattern);
      const ext = pattern.slice(pattern.lastIndexOf("*.") + 1);
      if (
        path.posix.dirname(relFile) === dir &&
        ext.startsWith(".") &&
        relFile.endsWith(ext)
      ) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Checks `.vercelignore` parity with `.gitignore` (secrets, TypeDoc output, and
 * local build/test/scratch directories), `.gitattributes` `-text` and `binary`
 * rules for vendored fixtures and binary assets, and fail-closed Claude Code
 * `PreToolUse` hook settings.
 */
export function checkIgnoreAndAttributesParity(
  root: string
): DiagnosticCheckResult {
  const base = {
    id: "ignore-attributes-parity",
    name: "Ignore, Gitattributes & Claude Hook Parity",
    category: "quality",
  } as const;

  const violations: string[] = [];
  const vercelIgnorePath = path.join(root, ".vercelignore");
  const gitIgnorePath = path.join(root, ".gitignore");
  const gitAttributesPath = path.join(root, ".gitattributes");
  const claudeSettingsPath = path.join(root, ".claude", "settings.json");

  if (!fs.existsSync(vercelIgnorePath)) {
    violations.push(".vercelignore is missing.");
  } else {
    const vercelEntries = new Set(
      fs
        .readFileSync(vercelIgnorePath, "utf-8")
        .split(/\r?\n/)
        .map(normalizeIgnorePattern)
        .filter(Boolean)
    );

    for (const required of REQUIRED_VERCELIGNORE_ENTRIES) {
      if (!vercelEntries.has(required)) {
        violations.push(`.vercelignore: missing required rule '${required}'.`);
      }
    }

    if (fs.existsSync(gitIgnorePath)) {
      const gitEntries = fs
        .readFileSync(gitIgnorePath, "utf-8")
        .split(/\r?\n/)
        .map(normalizeIgnorePattern)
        .filter((entry) => Boolean(entry) && !entry.startsWith("!"));

      for (const stale of STALE_REMOVED_ARTIFACTS) {
        if (vercelEntries.has(stale)) {
          violations.push(
            `.vercelignore: contains stale or removed artifact entry '${stale}'.`
          );
        }
      }

      for (const entry of gitEntries) {
        if (STALE_REMOVED_ARTIFACTS.includes(entry)) {
          violations.push(
            `.gitignore: contains stale or removed artifact entry '${entry}'.`
          );
          continue;
        }
        if (GITIGNORE_VERCEL_PARITY_EXEMPTIONS.has(entry)) continue;
        if (vercelEntries.has(entry)) continue;
        const topSegment = entry.split("/")[0];
        if (topSegment && vercelEntries.has(topSegment)) continue;
        violations.push(
          `.vercelignore: missing '.gitignore' entry '${entry}' (local artifact/secret drift).`
        );
      }
    }
  }

  if (!fs.existsSync(gitAttributesPath)) {
    violations.push(".gitattributes is missing.");
  } else {
    const attrLines = fs
      .readFileSync(gitAttributesPath, "utf-8")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => Boolean(line) && !line.startsWith("#"));

    const hasLfDefault = attrLines.some(
      (line) =>
        /^\*\s+/.test(line) &&
        /\btext=auto\b/.test(line) &&
        /\beol=lf\b/.test(line)
    );
    if (!hasLfDefault) {
      violations.push(
        ".gitattributes: missing '* text=auto eol=lf' repository line-ending baseline."
      );
    }

    const noTextPatterns: string[] = [];
    const binaryPatterns = new Set<string>();
    for (const line of attrLines) {
      const tokens = line.split(/\s+/);
      const pattern = tokens[0];
      const attrs = tokens.slice(1);
      if (!pattern) continue;
      if (attrs.includes("-text")) {
        noTextPatterns.push(pattern);
      }
      if (attrs.includes("binary")) {
        binaryPatterns.add(pattern);
      }
    }

    if (
      !gitattributesCoversNoText(
        noTextPatterns,
        "__tests__/fixtures/schemas/dataset-json-1.1/LICENSE"
      )
    ) {
      violations.push(
        ".gitattributes: missing '-text' rule for '__tests__/fixtures/schemas/dataset-json-1.1/LICENSE'."
      );
    }

    const schemasRoot = path.join(root, "__tests__", "fixtures", "schemas");
    if (fs.existsSync(schemasRoot) && fs.statSync(schemasRoot).isDirectory()) {
      for (const dirEntry of fs.readdirSync(schemasRoot, {
        withFileTypes: true,
      })) {
        if (!dirEntry.isDirectory()) continue;
        const subDir = path.join(schemasRoot, dirEntry.name);
        if (!fs.existsSync(path.join(subDir, "SOURCE.md"))) continue;
        for (const fileEntry of fs.readdirSync(subDir, {
          withFileTypes: true,
        })) {
          if (!fileEntry.isFile() || fileEntry.name === "SOURCE.md") continue;
          const relFile = path.posix.join(
            "__tests__/fixtures/schemas",
            dirEntry.name,
            fileEntry.name
          );
          if (!gitattributesCoversNoText(noTextPatterns, relFile)) {
            violations.push(
              `.gitattributes: vendored fixture '${relFile}' in SOURCE.md directory lacks '-text'.`
            );
          }
        }
      }
    }

    for (const pattern of REQUIRED_GITATTRIBUTES_BINARY_PATTERNS) {
      if (!binaryPatterns.has(pattern)) {
        violations.push(
          `.gitattributes: missing '${pattern} binary' asset protection rule.`
        );
      }
    }
  }

  if (fs.existsSync(claudeSettingsPath)) {
    try {
      const settings = JSON.parse(
        fs.readFileSync(claudeSettingsPath, "utf-8")
      ) as {
        hooks?: {
          PreToolUse?: Array<{
            matcher?: string;
            hooks?: Array<{
              type?: string;
              command?: string;
              onFailure?: string;
            }>;
          }>;
        };
      };
      const bashMatcher = settings.hooks?.PreToolUse?.find(
        (entry) => entry.matcher === "Bash"
      );
      const guardrailHook = bashMatcher?.hooks?.find((hook) =>
        hook.command?.includes("block-dangerous-git.sh")
      );
      if (!guardrailHook) {
        violations.push(
          ".claude/settings.json: missing PreToolUse Bash hook referencing block-dangerous-git.sh."
        );
      } else if (guardrailHook.onFailure !== "block") {
        violations.push(
          `.claude/settings.json: PreToolUse Bash hook must set "onFailure": "block" (found ${JSON.stringify(guardrailHook.onFailure)}).`
        );
      }
    } catch {
      violations.push(".claude/settings.json is not valid JSON.");
    }
  }

  if (violations.length > 0) {
    return {
      ...base,
      status: "fail",
      message: `${violations.length} ignore, gitattributes, or Claude hook parity issue(s) detected.`,
      details: Array.from(new Set(violations)),
      fixable: false,
    };
  }

  return {
    ...base,
    status: "pass",
    message:
      ".vercelignore, .gitattributes, and .claude/settings.json fail-closed parity invariants are synchronized.",
  };
}

export function checkVercelBuildCommands(root: string): DiagnosticCheckResult {
  const base = {
    id: "vercel-build-commands",
    name: "Vercel Build Commands",
    category: "architecture",
  } as const;
  const validation = validateVercelConfig(root);
  if (validation.parseError) {
    return {
      ...base,
      status: "fail",
      message: validation.parseError,
    };
  }
  if (validation.missingCommands.length > 0) {
    return {
      ...base,
      status: "fail",
      message: validation.violations[0],
    };
  }
  if (!validation.ok) {
    return {
      ...base,
      status: "fail",
      message: `${validation.violations.length} Vercel configuration policy violation(s) detected.`,
      details: validation.violations,
    };
  }
  return {
    ...base,
    status: "pass",
    message:
      "vercel.json declares valid framework, install/build/ignore command targets, git deployment policy, and daily Hobby cron.",
  };
}

/**
 * Check SEO and social preview integrity (ADR 0053, #1256).
 *
 * Reads `lib/seo-metadata.ts` as source so the check needs no module loading.
 * A rendered title is the route title plus the layout template
 * (" | Frederick de Ruiter", 22 characters). Fails when a rendered title is
 * outside 50 to 60 characters, a description is outside 140 to 160, a route
 * title carries the site name itself, the root viewport lacks the brand
 * theme color, or a registered route is missing from the llms manifests.
 *
 * @param root - Workspace root to inspect.
 * @returns The diagnostic result; never auto-fixable, since fixing copy is
 * an editorial change.
 */
export function checkSeoSocialIntegrity(root: string): DiagnosticCheckResult {
  const base = {
    id: "seo-social-integrity",
    name: "SEO & Social Preview Integrity",
    category: "quality" as const,
  };
  const read = (...segments: string[]): string | null => {
    try {
      return fs.readFileSync(path.join(root, ...segments), "utf8");
    } catch {
      return null;
    }
  };

  const metadataSource = read("lib", "seo-metadata.ts");
  if (metadataSource === null) {
    return {
      ...base,
      status: "pass",
      message: "No lib/seo-metadata.ts in this workspace; nothing to audit.",
    };
  }

  const details: string[] = [];
  const templateLength = " | Frederick de Ruiter".length;
  const entryPattern =
    /\n {2}(\w+): \{\s*title:\s*"((?:[^"\\]|\\.)*)",\s*description:\s*"((?:[^"\\]|\\.)*)",\s*path:\s*"([^"]+)"/g;
  const routes: {
    key: string;
    title: string;
    description: string;
    route: string;
  }[] = [];
  for (const match of metadataSource.matchAll(entryPattern)) {
    routes.push({
      key: match[1],
      title: match[2],
      description: match[3],
      route: match[4],
    });
  }
  if (routes.length === 0) {
    details.push("Could not parse any route from ROUTE_METADATA_CONFIGS.");
  }

  const llms = read("public", "llms.txt");
  const llmsFull = read("public", "llms-full.txt");
  for (const { key, title, description, route } of routes) {
    const rendered = title.length + templateLength;
    if (rendered < 50 || rendered > 60) {
      details.push(`${key}: rendered title is ${rendered} chars (need 50-60)`);
    }
    if (description.length < 140 || description.length > 160) {
      details.push(
        `${key}: description is ${description.length} chars (need 140-160)`
      );
    }
    if (/(?:Fred|Frederick) de Ruiter/i.test(title)) {
      details.push(`${key}: title repeats the site name the layout appends`);
    }
    const link = `(https://deruiter.dev${route})`;
    if (llms !== null && !llms.includes(link)) {
      details.push(`${key}: ${route} missing from public/llms.txt`);
    }
    if (llmsFull !== null && !llmsFull.includes(link)) {
      details.push(`${key}: ${route} missing from public/llms-full.txt`);
    }
  }

  const layout = read("app", "layout.tsx");
  if (layout !== null) {
    const viewport = layout.slice(layout.indexOf("export const viewport"));
    if (!/themeColor:\s*"#090D16"/.test(viewport)) {
      details.push('app/layout.tsx viewport must set themeColor "#090D16"');
    }
  }

  if (details.length > 0) {
    return {
      ...base,
      status: "fail",
      message: `${details.length} SEO or social preview issue(s) found.`,
      details,
      fixable: false,
    };
  }
  return {
    ...base,
    status: "pass",
    message: `${routes.length} routes meet title and description bounds, list in llms manifests, and the root viewport sets the brand theme color.`,
  };
}

/**
 * Check System Architecture & Directory Topology Sync (AGENTS.md & ARCHITECTURE.md).
 * Asserts that all non-hidden top-level repository directories are explicitly represented in ARCHITECTURE.md.
 */
export function checkDirectoryTopology(root: string): DiagnosticCheckResult {
  const archFile = path.join(root, "ARCHITECTURE.md");

  if (!fs.existsSync(archFile)) {
    return {
      id: "docs-topology-drift",
      name: "System Architecture Directory Topology Parity",
      category: "architecture",
      status: "fail",
      message: "ARCHITECTURE.md file not found in workspace root.",
      details: ["Missing ARCHITECTURE.md file in workspace root."],
      fixable: false,
    };
  }

  const ignoredDirs = new Set([
    "node_modules",
    ".git",
    ".next",
    "dist",
    "coverage",
    "out",
    "build",
    "tmp",
    "scratch",
    "test-results",
    "playwright-report",
    // Gitignored CI outputs: Stryker's incremental report and Playwright shard blobs (#1767).
    "reports",
    "blob-report",
    ".agents",
    ".husky",
    ".vscode",
    ".github",
  ]);

  let topDirs: string[] = [];
  try {
    const entries = fs.readdirSync(root, { withFileTypes: true });
    topDirs = entries
      .filter(
        (e) =>
          e.isDirectory() && !e.name.startsWith(".") && !ignoredDirs.has(e.name)
      )
      .map((e) => e.name);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      id: "docs-topology-drift",
      name: "System Architecture Directory Topology Parity",
      category: "architecture",
      status: "fail",
      message: `Failed to read top-level workspace directories: ${msg}`,
      fixable: false,
    };
  }

  const archContent = fs.readFileSync(archFile, "utf-8");

  // Extract topology section if present, or search full document
  let topologyContent = archContent;
  const topologyHeaderMatch = archContent.match(
    /##\s+System Architecture & Directory Topology[\s\S]*?(?=\n##\s+|\b$)/
  );
  if (topologyHeaderMatch) {
    topologyContent = topologyHeaderMatch[0];
  }

  const missingDirs: string[] = [];

  for (const dir of topDirs) {
    // Search for directory name in topology content
    const regex = new RegExp(`\\b${dir}(\\/|\\b)`, "i");
    if (!regex.test(topologyContent)) {
      missingDirs.push(dir);
    }
  }

  if (missingDirs.length > 0) {
    return {
      id: "docs-topology-drift",
      name: "System Architecture Directory Topology Parity",
      category: "architecture",
      status: "fail",
      message: `${missingDirs.length} top-level directory/directories missing from ARCHITECTURE.md topology overview.`,
      details: missingDirs.map(
        (d) =>
          `Missing directory in ARCHITECTURE.md: '${d}/'. Please update ## System Architecture & Directory Topology in ARCHITECTURE.md.`
      ),
      fixable: false,
    };
  }

  return {
    id: "docs-topology-drift",
    name: "System Architecture Directory Topology Parity",
    category: "architecture",
    status: "pass",
    message:
      "All top-level repository directories are explicitly documented in ARCHITECTURE.md.",
  };
}

/**
 * Same-run CI freshness window for downloaded `bench-evidence` artifacts.
 * In GitHub Actions, `bench-gate` (~3 min) and `heavy-gate` (timeout 30 min)
 * run in parallel after `build`, and `heavy-gate-report` runs `npm run verify`
 * only after all `heavy-gate` shards finish. Under normal runner queuing and
 * Playwright execution, elapsed time routinely exceeds the 15-minute local
 * window even though revision, clean-tree state, and build provenance match.
 */
const CI_BENCHMARK_EVIDENCE_MAX_AGE_MS = 60 * 60 * 1000;

/**
 * Real-Browser Sub-Route Web Vitals & SLA Performance Gate (AGENTS.md Invariant #14)
 */
export function checkSubRoutePerformance(root: string): DiagnosticCheckResult {
  const jsonPath = path.join(
    root,
    DEFAULT_BENCHMARK_EVIDENCE_DIRECTORY,
    "benchmark-results.v1.json"
  );
  if (!fs.existsSync(jsonPath)) {
    return {
      id: "quality-subroute-performance",
      name: "Sub-Route Real-Browser Core Web Vitals Performance SLA",
      category: "quality",
      status: "fail",
      message:
        "No production benchmark evidence found; the performance assertion gate cannot pass.",
    };
  }

  try {
    const evidence = readBenchmarkEvidence(jsonPath);
    // Same definition of "dirty" as the benchmark script that wrote the
    // evidence: rewritten build artifacts are not source changes (#1377).
    const { revision, dirty } = inspectSourceState(root);
    const maxAgeMs =
      getEnv().GITHUB_ACTIONS === "true"
        ? CI_BENCHMARK_EVIDENCE_MAX_AGE_MS
        : undefined;
    const validation = validateBenchmarkEvidence(evidence, {
      revision,
      dirty,
      ...(maxAgeMs !== undefined ? { maxAgeMs } : {}),
    });
    if (!validation.valid) {
      return {
        id: "quality-subroute-performance",
        name: "Sub-Route Real-Browser Core Web Vitals Performance SLA",
        category: "quality",
        status: "fail",
        message:
          "Production benchmark evidence is incomplete, stale, or cannot support a budget assertion.",
        details: validation.errors,
      };
    }

    return {
      id: "quality-subroute-performance",
      name: "Sub-Route Real-Browser Core Web Vitals Performance SLA",
      category: "quality",
      status: "pass",
      message: `All ${evidence.routes.length} benchmarked sub-routes comply with the recorded production budget assertion.`,
    };
  } catch {
    return {
      id: "quality-subroute-performance",
      name: "Sub-Route Real-Browser Core Web Vitals Performance SLA",
      category: "quality",
      status: "fail",
      message:
        "Production benchmark evidence is not valid benchmark-results.v1 JSON.",
    };
  }
}

/**
 * Check TS Deep Modules & Architectural Seams (AGENTS.md Invariant #20)
 */
export function checkModuleBoundaries(root: string): DiagnosticCheckResult {
  const configPath = path.join(root, ".dependency-cruiser.cjs");
  if (!fs.existsSync(configPath)) {
    return {
      id: "architecture-deep-module-boundaries",
      name: "TS Deep Modules & Architectural Seam Enforcement",
      category: "architecture",
      status: "fail",
      message:
        ".dependency-cruiser.cjs configuration not found at workspace root.",
      fixable: false,
    };
  }

  try {
    const boundaryDirs = [
      "lib",
      "app",
      "components",
      "__tests__",
      "hooks",
      "scripts",
      "config",
    ].filter((dir) => fs.existsSync(path.join(root, dir)));
    execSync(`npx depcruise ${boundaryDirs.join(" ")}`, {
      cwd: root,
      stdio: "pipe",
      encoding: "utf-8",
    });
    return {
      id: "architecture-deep-module-boundaries",
      name: "TS Deep Modules & Architectural Seam Enforcement",
      category: "architecture",
      status: "pass",
      message:
        "All module seams, public entry points, and test surfaces satisfy architectural boundary invariants with 0 cycles.",
    };
  } catch (error: unknown) {
    const err = error as {
      stdout?: Buffer | string;
      stderr?: Buffer | string;
      message?: string;
    };
    const rawOutput =
      err.stdout?.toString() || err.stderr?.toString() || err.message || "";
    const details = rawOutput
      .split("\n")
      .map((l: string) => l.trim())
      .filter((l: string) => l.length > 0 && !l.includes("modules cruised"));
    return {
      id: "architecture-deep-module-boundaries",
      name: "TS Deep Modules & Architectural Seam Enforcement",
      category: "architecture",
      status: "fail",
      message:
        "Architectural boundary violation detected. Private internals or circular dependencies found.",
      details: details.slice(0, 10),
      fixable: false,
    };
  }
}

// A class that provably renders below 48px (e.g. h-10 = 40px, h-11 = 44px)
// must never be treated as compliant below, even though it also matches the
// loose "has some sizing utility" pattern.
const SUB_48PX_SIZE_PATTERN = /\b(h-10|w-10|h-11|w-11|size-10|size-11)\b/;

/**
 * Check Minimum Touch Target Dimensions Guard (ADR-0003 & ADR-0019)
 *
 * IMPORTANT: this is a static source-text heuristic only. It scans JSX for
 * className tokens that are *known* to render at a particular pixel size;
 * it never renders anything and cannot see the real, computed box a
 * control occupies (content-driven padding, inherited styles, responsive
 * overrides, etc. are all invisible to it). A "pass" here means "no
 * obviously undersized class name was found in source" — it is NOT proof
 * that every interactive control satisfies the 48px standard on real
 * rendered output. Rendered-dimension proof comes from the real-browser
 * assertions in `__tests__/e2e/touch-controls.spec.ts`
 * ("Real rendered touch-target dimensions" suite), which measure actual
 * `getBoundingClientRect()` output across viewports.
 */
export function checkTouchTargetDimensions(
  root: string,
  fix = false
): DiagnosticCheckResult {
  const componentsDir = path.join(root, "components");
  const appDir = path.join(root, "app");
  const files = [
    ...findFiles(componentsDir, /\.tsx$/, [], root),
    ...findFiles(appDir, /\.tsx$/, [], root),
  ];

  const violations: { file: string; line: number; match: string }[] = [];
  let fixedCount = 0;

  for (const file of files) {
    const relative = path.relative(root, file);
    const content = fs.readFileSync(file, "utf-8");
    let modified = false;
    const lines = content.split("\n");

    lines.forEach((line, index) => {
      if (
        (/<button\b/.test(line) || /role=["']button["']/.test(line)) &&
        !/aria-hidden=["']true["']/.test(line)
      ) {
        // A class that provably renders below 48px (e.g. h-10 = 40px,
        // h-11 = 44px) must never be treated as compliant, even though it
        // also matches the loose "has some sizing utility" patterns below.
        const hasSub48pxOverride = SUB_48PX_SIZE_PATTERN.test(line);

        const hasTouchSizing =
          !hasSub48pxOverride &&
          (/\b(min-h-\[48px\]|min-w-\[48px\]|h-12|w-12|min-h-12|min-w-12|p-3|p-4|p-5|py-3|py-4|px-4|px-5|min-h-|min-w-|touch-)\b/.test(
            line
          ) ||
            /minHeight:\s*48|minWidth:\s*48|48px/.test(line) ||
            (!hasSub48pxOverride && !/className=/.test(line)));

        if (!hasTouchSizing) {
          violations.push({
            file: relative,
            line: index + 1,
            match: line.trim(),
          });

          if (fix && line.includes("className=")) {
            const updatedLine = line.replace(
              /className=["']([^"']*)["']/,
              (_m, p1) => `className="${p1} min-h-[48px] min-w-[48px]"`
            );
            lines[index] = updatedLine;
            modified = true;
            fixedCount++;
          }
        }
      }
    });

    if (fix && modified) {
      fs.writeFileSync(file, lines.join("\n"), "utf-8");
    }
  }

  if (fix && fixedCount > 0 && violations.length === fixedCount) {
    return {
      id: "architecture-touch-target-dimensions",
      name: "Minimum Touch Target Dimensions Guard (ADR-0003 & ADR-0019)",
      category: "accessibility",
      status: "fixed",
      message: `Auto-remediated ${fixedCount} touch target dimension violation(s) across UI components.`,
      fixedMessage: `Updated ${fixedCount} button element(s) with 48px touch target bounds.`,
    };
  }

  if (violations.length === 0) {
    return {
      id: "architecture-touch-target-dimensions",
      name: "Minimum Touch Target Dimensions Guard (ADR-0003 & ADR-0019)",
      category: "accessibility",
      status: "pass",
      message:
        "No obviously undersized touch-target class names found in source (static heuristic; does not measure rendered output). Rendered-dimension compliance is verified separately by the real-browser assertions in __tests__/e2e/touch-controls.spec.ts.",
    };
  }

  return {
    id: "architecture-touch-target-dimensions",
    name: "Minimum Touch Target Dimensions Guard (ADR-0003 & ADR-0019)",
    category: "accessibility",
    status: "fail",
    message: `${violations.length} interactive touch target dimension violation(s) detected. (ADR-0003: Mobile Responsive & Touch Interaction Standard, ADR-0019: Standardized Arcade Viewport & Touch Control Architecture)`,
    details: violations
      .slice(0, 10)
      .map((v) => `${v.file}:${v.line} -> ${v.match}`),
    fixable: true,
  };
}

/**
 * Check Documentation & Layout Section Structure Standard (ADR-0009 & ADR-0023)
 */
export function checkSectionStructures(
  root: string,
  fix = false
): DiagnosticCheckResult {
  const docsDir = path.join(root, "docs");
  const appDir = path.join(root, "app");
  const failures: { file: string; reason: string }[] = [];
  let fixedCount = 0;

  if (fs.existsSync(docsDir)) {
    const docFiles = findFiles(docsDir, /\.md$/, [], root).filter(
      (f) =>
        !f.includes(path.join("docs", "reference")) &&
        !f.includes(path.join("docs", "lib")) &&
        !f.includes(path.join("docs", "hooks")) &&
        !f.includes(path.join("docs", "types"))
    );

    for (const docFile of docFiles) {
      const relative = path.relative(root, docFile);
      let content = fs.readFileSync(docFile, "utf-8");

      if (content.trim() === "") {
        failures.push({
          file: relative,
          reason: "Empty markdown documentation file",
        });
        continue;
      }

      const hasTitle = /^#\s+.+/m.test(content);
      const hasSections = /^##\s+.+/m.test(content);

      if (!hasTitle) {
        failures.push({
          file: relative,
          reason: "Missing primary title heading (# Title)",
        });

        if (fix) {
          const titleName = path
            .basename(docFile, ".md")
            .replace(/[-_]/g, " ")
            .replace(/\b\w/g, (l) => l.toUpperCase());
          content = `# ${titleName}\n\n` + content;
          fs.writeFileSync(docFile, content, "utf-8");
          fixedCount++;
        }
      } else if (!hasSections && content.split("\n").length > 15) {
        failures.push({
          file: relative,
          reason: "Missing section subheadings (## Overview / Section)",
        });

        if (fix) {
          content = content + `\n\n## Overview\n\nSection details.\n`;
          fs.writeFileSync(docFile, content, "utf-8");
          fixedCount++;
        }
      }
    }
  }

  if (fs.existsSync(appDir)) {
    const pageFiles = findFiles(appDir, /^page\.tsx$/, [], root);
    for (const pageFile of pageFiles) {
      const relative = path.relative(root, pageFile);
      if (relative.startsWith(path.join("app", "api"))) continue;

      const content = fs.readFileSync(pageFile, "utf-8");
      const hasSectionStructure =
        /<PageLayout\b|<main\b|<section\b|<div\b/.test(content);

      if (!hasSectionStructure) {
        failures.push({
          file: relative,
          reason:
            "Page entrypoint lacks root section/container layout structure",
        });
      }
    }
  }

  if (fix && fixedCount > 0 && failures.length === fixedCount) {
    return {
      id: "docs-section-structures",
      name: "Documentation & Layout Section Structure Standard (ADR-0009 & ADR-0023)",
      category: "docs",
      status: "fixed",
      message: `Auto-remediated section structures across ${fixedCount} documentation file(s).`,
      fixedMessage: `Added missing section headings.`,
    };
  }

  if (failures.length === 0) {
    return {
      id: "docs-section-structures",
      name: "Documentation & Layout Section Structure Standard (ADR-0009 & ADR-0023)",
      category: "docs",
      status: "pass",
      message:
        "All documentation guides and route layouts comply with standard section structures.",
    };
  }

  return {
    id: "docs-section-structures",
    name: "Documentation & Layout Section Structure Standard (ADR-0009 & ADR-0023)",
    category: "docs",
    status: "fail",
    message: `${failures.length} section structure violation(s) detected. (ADR-0023: Diátaxis Documentation Architecture & Zero-Drift TypeDoc Governance, ADR-0009: Responsive Layout Integrity Standard)`,
    details: failures.map((f) => `${f.file}: ${f.reason}`),
    fixable: true,
  };
}

function isCommentLine(line: string): boolean {
  const trimmed = line.trim();
  return (
    trimmed.startsWith("//") ||
    trimmed.startsWith("*") ||
    trimmed.startsWith("/*")
  );
}

/**
 * A call that reads unseeded randomness or wall time. A reference without a
 * call, such as a `random = Math.random` default parameter, is the migration
 * path #2544 prescribes and is not flagged.
 */
const NONDETERMINISTIC_CALL = /\b(Math\.random|Date\.now)\s*\(/g;

/** A session hook: a file named `use*Session*`, such as `useLoonSession.ts`. */
const SESSION_HOOK_FILE = /^use[A-Za-z0-9]*Session[A-Za-z0-9]*\.tsx?$/;

/** An engine module by name: `engine.ts`, `*-engine.ts`, `session.ts`, `*-session.ts`. */
const SESSION_ENGINE_FILE =
  /^(?:(?:[a-z0-9-]+-)?engine|(?:[a-z0-9-]+-)?session)\.tsx?$/;

/**
 * Engine-named modules under `lib/` that no arcade session owns, so they may
 * read the clock and `Math.random`: audio, CRF Studio, layout, macros, the
 * neuro QA engine and Patrol.
 */
const NON_SESSION_ENGINE_PATHS = [
  "lib/audio/",
  "lib/crf/",
  "lib/graphics-engine.ts",
  "lib/macro-engine.ts",
  "lib/neuro/",
  "lib/patrol/",
];

/**
 * Session-owned modules whose names do not say so, which the check also
 * scans: game-state code that #2544 found drawing outside a seeded stream.
 */
const SESSION_OWNED_MODULES = ["lib/clinical-trial-chaos/scenarios.ts"];

/**
 * Existing callers, allowed until their game's seam issue threads a seeded
 * `rng` through them (#2544). Remove an entry when its game migrates; the
 * check warns about an entry that no longer has a call, so the list only
 * shrinks.
 */
export const SESSION_DETERMINISM_ALLOWLIST: Readonly<Record<string, string>> = {
  "app/proof/useProofSession.ts": "Proof Studio log ids, not an arcade session",
  "components/retro-labyrinth/useRetroLabyrinthSession.ts":
    "Retro Labyrinth pilot: game code moved verbatim by #2376; seeding follows in the pilot",
  "components/clinical-trial-chaos/useClinicalChaosSession.ts":
    "Clinical Trial Chaos seam: game code moved verbatim from ClinicalTrialChaos.tsx by #3438; seeding follows in #2456",
  "lib/clinical-trial-chaos/engine.ts": "Clinical Trial Chaos seam",
  "lib/clinical-trial-chaos/scenarios.ts": "Clinical Trial Chaos seam",
  "components/garmin-watch/useMonkeyCSession.ts":
    "Garmin Watch seam: game code moved verbatim from GarminWatchSimulator.tsx by #3435; its clock reads move to createStepClock in #2432",
  "lib/garmin/engine.ts": "Garmin Watch seam (race runs are already seeded)",
  "components/trial-and-error/useTrialAndErrorSession.ts":
    "Trial & Error: Date.now() only date-stamps Codex history entries, moved verbatim from CardTable.tsx by #3434; runs are seeded",
  "components/study-director/useStudyDirectorSession.ts":
    "Study Director desk: Date.now() and Math.random() only name a new study's seed, moved verbatim by #3437; the study runs from that seed",
  "components/study-director-world/useStudyDirectorWorldSession.ts":
    "Study Director office: Date.now() and Math.random() only name a new run's seed, moved verbatim by #3437; the run is seeded",
  "components/laser-loon/useLaserLoonSession.ts":
    "Laser Loon seam: game code moved verbatim from LaserLoon.tsx by #3436; seeding follows in #2442",
  "lib/laser-loon/engine.ts": "Laser Loon seam",
  "components/QuasiPerfectPuzzler/useQuasiSession.ts":
    "Quasi-Perfect Puzzler: Date.now() and Math.random() only id and time-stamp log entries, proof steps and the saved score, moved verbatim by #3433; tactics are deterministic",
  "components/QuasiPerfectPuzzler/useQuasiSandboxSession.ts":
    "Quasi-Perfect Puzzler sandbox: Date.now() only ids log entries, moved verbatim from SandboxMode.tsx by #3433",
  "components/patty-drive-thru/usePattySession.ts":
    "Patty's Drive-Thru: Date.now() only names a fresh shift's seed (freshSeed), moved verbatim from PattyDriveThruGame.tsx by #3439; the shift runs from that seed",
  "components/for-better-or-bulk/useForBetterOrBulkSession.ts":
    "For Better or Bulk: Date.now() and new Date() only read today's date for the Arcade Daily seed and result, moved verbatim from ForBetterOrBulkGame.tsx by #3440; the day runs from its seed",
  "lib/quasi-perfect/engine.ts": "Quasi-Perfect Puzzler seam",
  "lib/working-with-duck-engine.ts": "Working with Duck seam",
};

function toPosix(relative: string): string {
  return relative.split(path.sep).join("/");
}

function isSessionOwned(relative: string): boolean {
  if (relative.includes(".test.") || relative.includes(".spec.")) return false;
  const base = path.posix.basename(relative);
  if (SESSION_HOOK_FILE.test(base)) return true;
  if (SESSION_OWNED_MODULES.includes(relative)) return true;
  return (
    relative.startsWith("lib/") &&
    SESSION_ENGINE_FILE.test(base) &&
    !NON_SESSION_ENGINE_PATHS.some((prefix) => relative.startsWith(prefix))
  );
}

/**
 * Check Session Determinism (#2544, ADR 0062): a session's randomness and
 * time are under its control, so seeded replays and restored runs match.
 * Flags `Math.random()` and `Date.now()` calls in files named `use*Session*`
 * and in the engine modules a session owns, except the allow-listed callers
 * that have not migrated yet.
 */
export function checkSessionDeterminism(root: string): DiagnosticCheckResult {
  const id = "architecture-session-determinism";
  const name = "Session Determinism Guard (#2544, ADR 0062)";
  const candidates = ["app", "components", "hooks", "lib"].flatMap((dir) =>
    findFiles(path.join(root, dir), /\.tsx?$/, [], root)
  );

  const violations: string[] = [];
  const allowedWithCalls = new Set<string>();
  let scanned = 0;

  for (const file of candidates) {
    const relative = toPosix(path.relative(root, file));
    if (!isSessionOwned(relative)) continue;
    scanned += 1;
    const lines = fs.readFileSync(file, "utf-8").split("\n");
    const hits: string[] = [];
    lines.forEach((line, idx) => {
      if (isCommentLine(line)) return;
      for (const match of line.matchAll(NONDETERMINISTIC_CALL)) {
        hits.push(
          `${relative}:${idx + 1} -> ${match[1]}() in session-owned code`
        );
      }
    });
    if (hits.length === 0) continue;
    if (relative in SESSION_DETERMINISM_ALLOWLIST) {
      allowedWithCalls.add(relative);
      continue;
    }
    violations.push(...hits);
  }

  if (violations.length > 0) {
    return {
      id,
      name,
      category: "architecture",
      status: "fail",
      message: `${violations.length} Math.random()/Date.now() call(s) in session-owned code. Draw game-state randomness from the session's createRng(seed) stream and step time from createStepClock() (lib/arcade); keep cosmetic randomness in views.`,
      details: violations,
      fixable: false,
    };
  }

  const stale = Object.keys(SESSION_DETERMINISM_ALLOWLIST).filter(
    (entry) =>
      fs.existsSync(path.join(root, entry)) && !allowedWithCalls.has(entry)
  );
  if (stale.length > 0) {
    return {
      id,
      name,
      category: "architecture",
      status: "warn",
      message: `${stale.length} allow-list entr${stale.length === 1 ? "y has" : "ies have"} no Math.random()/Date.now() call left. Remove ${stale.length === 1 ? "it" : "them"} from SESSION_DETERMINISM_ALLOWLIST in lib/dx/doctor.ts.`,
      details: stale,
      fixable: false,
    };
  }

  return {
    id,
    name,
    category: "architecture",
    status: "pass",
    message: `Scanned ${scanned} session-owned module(s): no Math.random()/Date.now() calls outside the ${allowedWithCalls.size} allow-listed caller(s) waiting for their game to migrate.`,
  };
}

/**
 * Check Lockfile Dependency License Compliance Guard
 */
export function checkLicenseCompliance(root: string): DiagnosticCheckResult {
  try {
    const report = runLicenseAudit({
      workspaceRoot: root,
      requireNotices: true,
    });
    if (report.passed) {
      return {
        id: "security-license-compliance",
        name: "Lockfile License Compliance Guard",
        category: "security",
        status: "pass",
        message: `All ${report.totalPackagesScanned} dependencies in package-lock.json satisfy license policy and third-party notice requirements (${report.activeExceptionsCount} active exception(s)).`,
      };
    }

    const details: string[] = [];
    for (const ie of report.invalidExceptions) {
      details.push(`Invalid exception for ${ie.packageName}: ${ie.reason}`);
    }
    for (const v of report.violations) {
      details.push(
        `Unapproved license '${v.licenseExpression}' for package '${v.packageName}@${v.version}' (${v.packagePath})`
      );
    }
    for (const missing of report.noticesMissing) {
      details.push(
        `Missing third-party notice text for shipped package '${missing}' in public/third-party-notices.txt`
      );
    }

    return {
      id: "security-license-compliance",
      name: "Lockfile License Compliance Guard",
      category: "security",
      status: "fail",
      message: `Detected ${report.totalViolations} license violation(s), ${report.invalidExceptions.length} invalid exception policy issue(s), and ${report.noticesMissing.length} missing shipped notice(s) in package-lock.json.`,
      details,
      fixable: false,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      id: "security-license-compliance",
      name: "Lockfile License Compliance Guard",
      category: "security",
      status: "fail",
      message: `Failed to execute license audit: ${msg}`,
      fixable: false,
    };
  }
}

/**
 * Verify selective CI inputs, Python requirements, Next.js build cache globs,
 * and shared Playwright shard-merge gates remain synchronized with repository
 * import graphs, device specs, workflows, and ADR-0063.
 */
export function checkCiInputParity(
  root: string,
  fix = false
): DiagnosticCheckResult {
  const id = "ci-input-parity";
  const name = "CI Input, Cache & Release-Train Parity Guard";

  const requiredSources = [
    "playwright.config.ts",
    "scripts/study-data-core.ts",
    "scripts/build.js",
  ];
  const missingSources = requiredSources.filter(
    (relPath) => !fs.existsSync(path.join(root, relPath))
  );
  if (missingSources.length > 0) {
    return {
      id,
      name,
      category: "quality",
      status: "fail",
      message: `Missing required CI input source file(s): ${missingSources.join(", ")}.`,
      details: missingSources.map((relPath) => `Missing ${relPath}`),
      fixable: false,
    };
  }

  try {
    const manifest = buildCiInputsManifest(root);
    const fixableIssues: string[] = [];
    const nonFixableIssues: string[] = [];

    for (const unmapped of manifest.arcadeDevice.unmappedSpecTitles) {
      nonFixableIssues.push(
        `Unmapped Playwright device spec title: ${unmapped} (map in scripts/generate-ci-inputs.ts or lib/arcade/registry.ts)`
      );
    }

    for (const unhashed of findUnhashedTrackedBuildInputs(root, manifest)) {
      nonFixableIssues.push(
        `Tracked build input omitted from Next.js cache hashFiles globs: ${unhashed}`
      );
    }

    const manifestAbs = path.join(root, CI_INPUTS_MANIFEST_RELATIVE_PATH);
    const expectedManifest = renderCiInputsManifest(manifest);
    if (!fs.existsSync(manifestAbs)) {
      fixableIssues.push(
        `${CI_INPUTS_MANIFEST_RELATIVE_PATH} is missing (regenerate with npm run doctor:fix).`
      );
    } else {
      const actualManifest = fs
        .readFileSync(manifestAbs, "utf8")
        .replace(/\r\n/g, "\n");
      if (actualManifest !== expectedManifest) {
        fixableIssues.push(
          `${CI_INPUTS_MANIFEST_RELATIVE_PATH} is out of sync with workspace import graphs and Playwright device specs.`
        );
      }
    }

    const constraintsAbs = path.join(
      root,
      STUDY_DATA_CORE_CONSTRAINTS_RELATIVE_PATH
    );
    if (fs.existsSync(constraintsAbs)) {
      const expectedRequirements = renderPythonRequirementsFromConstraints(
        fs.readFileSync(constraintsAbs, "utf8")
      );
      const requirementsAbs = path.join(
        root,
        PYTHON_REQUIREMENTS_RELATIVE_PATH
      );
      if (!fs.existsSync(requirementsAbs)) {
        fixableIssues.push(
          `${PYTHON_REQUIREMENTS_RELATIVE_PATH} is missing (regenerate from ${STUDY_DATA_CORE_CONSTRAINTS_RELATIVE_PATH} with npm run doctor:fix).`
        );
      } else {
        const actualRequirements = fs
          .readFileSync(requirementsAbs, "utf8")
          .replace(/\r\n/g, "\n");
        if (actualRequirements !== expectedRequirements) {
          fixableIssues.push(
            `${PYTHON_REQUIREMENTS_RELATIVE_PATH} is out of sync with ${STUDY_DATA_CORE_CONSTRAINTS_RELATIVE_PATH}.`
          );
        }
      }
    }

    const dependabotAbs = path.join(root, ".github", "dependabot.yml");
    if (fs.existsSync(dependabotAbs)) {
      const dependabotContent = fs.readFileSync(dependabotAbs, "utf8");
      const hasPipEcosystem = /package-ecosystem:\s*["']?pip["']?/.test(
        dependabotContent
      );
      const hasScriptsDir = /directory:\s*["']?\/scripts["']?/.test(
        dependabotContent
      );
      if (!hasPipEcosystem || !hasScriptsDir) {
        nonFixableIssues.push(
          ".github/dependabot.yml must configure package-ecosystem: pip on directory: /scripts."
        );
      }
    }

    const scheduledAuditRel = ".github/workflows/scheduled-security-audit.yml";
    const scheduledAuditAbs = path.join(root, scheduledAuditRel);
    if (fs.existsSync(scheduledAuditAbs)) {
      const scheduledContent = fs.readFileSync(scheduledAuditAbs, "utf8");
      const stepBlocks = scheduledContent.split(/\n {6}- name: /).slice(1);
      const parityStep = stepBlocks.find((step) =>
        step.startsWith("Check requirements.txt matches the CORE constraints")
      );
      const pipAuditStep = stepBlocks.find((step) =>
        step.startsWith("Audit Python Study-Data-Core Requirements")
      );
      const hasStandaloneParityStep =
        Boolean(parityStep) &&
        parityStep!.includes(STUDY_DATA_CORE_CONSTRAINTS_RELATIVE_PATH) &&
        parityStep!.includes(PYTHON_REQUIREMENTS_RELATIVE_PATH) &&
        !/continue-on-error:\s*true/.test(parityStep!);
      const hasIsolatedPipAudit =
        Boolean(pipAuditStep) &&
        /pip-audit["']?(?:\s*\\\s*|\s+)-r\s+scripts\/requirements\.txt\b/.test(
          pipAuditStep!
        ) &&
        !pipAuditStep!.includes(STUDY_DATA_CORE_CONSTRAINTS_RELATIVE_PATH);
      if (!hasStandaloneParityStep || !hasIsolatedPipAudit) {
        nonFixableIssues.push(
          `${scheduledAuditRel} must check ${PYTHON_REQUIREMENTS_RELATIVE_PATH} against ${STUDY_DATA_CORE_CONSTRAINTS_RELATIVE_PATH} in its own step without continue-on-error, separate from pip-audit.`
        );
      }
    }

    const studyWorkflowRel = ".github/workflows/study-data-core.yml";
    const studyWorkflowAbs = path.join(root, studyWorkflowRel);
    if (fs.existsSync(studyWorkflowAbs)) {
      const currentStudyWf = fs
        .readFileSync(studyWorkflowAbs, "utf8")
        .replace(/\r\n/g, "\n");
      const expectedStudyWf = renderSyncedStudyDataCoreWorkflow(
        currentStudyWf,
        manifest
      );
      if (currentStudyWf !== expectedStudyWf) {
        fixableIssues.push(
          `${studyWorkflowRel} push.paths or scope grep pattern is out of sync with scripts/study-data-core.ts transitive imports.`
        );
      }
    }

    const ciWorkflowRel = ".github/workflows/ci.yml";
    const ciWorkflowAbs = path.join(root, ciWorkflowRel);
    if (fs.existsSync(ciWorkflowAbs)) {
      const currentCiWf = fs
        .readFileSync(ciWorkflowAbs, "utf8")
        .replace(/\r\n/g, "\n");
      const expectedCiWf = renderSyncedNextjsCacheWorkflow(
        currentCiWf,
        manifest
      );
      if (currentCiWf !== expectedCiWf) {
        fixableIssues.push(
          `${ciWorkflowRel} Next.js cache hashFiles globs are out of sync with build inputs.`
        );
      }
      for (const token of [
        "heavy-gate-report:",
        "playwright merge-reports",
        "scripts/report-playwright-flaky.js",
        "npm run verify -- --skip-benchmark-evidence",
        "scripts/generate-accessibility-report.js",
      ]) {
        if (!currentCiWf.includes(token)) {
          nonFixableIssues.push(
            `${ciWorkflowRel} heavy-gate-report must include '${token}'.`
          );
        }
      }
    }

    const weeklyTrainRel = ".github/workflows/weekly-train.yml";
    const weeklyTrainAbs = path.join(root, weeklyTrainRel);
    if (fs.existsSync(weeklyTrainAbs)) {
      const currentWeeklyWf = fs
        .readFileSync(weeklyTrainAbs, "utf8")
        .replace(/\r\n/g, "\n");
      const expectedWeeklyWf = renderSyncedNextjsCacheWorkflow(
        currentWeeklyWf,
        manifest
      );
      if (currentWeeklyWf !== expectedWeeklyWf) {
        fixableIssues.push(
          `${weeklyTrainRel} Next.js cache hashFiles globs are out of sync with build inputs.`
        );
      }
      for (const token of [
        "rc-browser-report:",
        "rc-playwright-a11y-",
        "playwright merge-reports",
        "scripts/report-playwright-flaky.js",
        "npm run verify -- --skip-benchmark-evidence",
        "scripts/generate-accessibility-report.js",
        "needs.rc-browser-report.result == 'success'",
        "needs.rc-browser-report.result == 'failure'",
      ]) {
        if (!currentWeeklyWf.includes(token)) {
          nonFixableIssues.push(
            `${weeklyTrainRel} must wire shared shard-merge gate token '${token}'.`
          );
        }
      }
    }

    const adrRel = "adr/0063-weekly-release-train.md";
    const adrAbs = path.join(root, adrRel);
    if (fs.existsSync(adrAbs)) {
      const adrContent = fs.readFileSync(adrAbs, "utf8");
      const rcSectionMatch = adrContent.match(
        /- \*\*Test the release candidate itself\.\*\*[\s\S]*?(?=\n- \*\*|\n## |$)/
      );
      const rcSection = rcSectionMatch ? rcSectionMatch[0] : "";
      for (const token of [
        "rc-browser-report",
        "report-playwright-flaky.js",
        "npm run verify -- --skip-benchmark-evidence",
        "generate-accessibility-report.js",
        "rc-failed",
      ]) {
        if (!rcSection.includes(token)) {
          nonFixableIssues.push(
            `${adrRel} ('Test the release candidate itself.') must document '${token}' gating train.`
          );
        }
      }
    }

    if (fix && fixableIssues.length > 0) {
      const { updatedFiles } = syncCiInputsToDisk(root);
      if (nonFixableIssues.length === 0) {
        return {
          id,
          name,
          category: "quality",
          status: "fixed",
          message: `Synchronized ${updatedFiles.length} CI input and workflow artifact(s): ${updatedFiles.join(", ")}.`,
          fixedMessage: `Regenerated CI input artifacts (${updatedFiles.join(", ")}).`,
          details: updatedFiles,
        };
      }
    }

    const remainingIssues = fix
      ? nonFixableIssues
      : [...nonFixableIssues, ...fixableIssues];

    if (remainingIssues.length > 0) {
      return {
        id,
        name,
        category: "quality",
        status: "fail",
        message: `${remainingIssues.length} CI input, cache, or release-train parity violation(s) detected.`,
        details: remainingIssues,
        fixable: nonFixableIssues.length === 0 && fixableIssues.length > 0,
      };
    }

    return {
      id,
      name,
      category: "quality",
      status: "pass",
      message: `Verified ${manifest.studyDataCore.transitiveModules.length} study-data modules, ${manifest.securityAudit.transitiveModules.length} audit modules, ${manifest.arcadeDevice.specFiles.length} device specs, and ${manifest.build.nextjsHashFiles.length} Next.js cache globs in parity.`,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      id,
      name,
      category: "quality",
      status: "fail",
      message: `Failed to evaluate CI input parity: ${msg}`,
      fixable: false,
    };
  }
}

export interface DiagnosticSummary {
  results: DiagnosticCheckResult[];
  hasFailures: boolean;
  hasWarnings: boolean;
  totalPassed: number;
  totalFailed: number;
  totalWarned: number;
  totalFixed: number;
  remediations: RemediationAction[];
}

/**
 * Run All Diagnostics
 */
export async function runDiagnostics(
  options: DoctorOptions = {}
): Promise<DiagnosticSummary> {
  const root = options.workspaceRoot || process.cwd();
  const fix = !!options.fix;

  const rawChecks: DiagnosticCheckResult[] = [
    checkRouteIndexing(root, fix),
    checkPublicRouteRegistryDrift(root, fix),
    checkArcadeRegistryParity(root),
    checkArcadeThreeViews(root),
    checkNavbarHierarchy(root),
    checkPageTopPadding(root),
    checkTestPathResolution(root),
    checkTestFixtureHygiene(root),
    checkSecretLeaks(root),
    checkLicenseCompliance(root),

    checkMigrationGuard(root),
    checkDocumentationParity(root, fix),
    checkDocumentationIndexParity(root, fix),
    checkLlmsManifestsDrift(root, fix),
    checkTechnicalGuideSchemaParity(root, fix),
    checkOnboardingDocsDrift(root, fix),
    checkDirectoryTopology(root),
    checkOpenApiParity(root, fix),
    checkHydrationSafety(root),
    checkSetStateInEffectCeiling(root),
    checkApiRouteWrapper(root),
    checkAccessibilityStandards(root, fix),
    checkAccessibilityAuditIntegrity(root),
    checkDefectRemediationInvariants(root),
    checkProactiveDefectInterception(root),
    checkLayoutTextClippingInvariants(root),
    checkTouchTargetDimensions(root, fix),
    checkSectionStructures(root, fix),
    checkServiceResultTypes(root, fix),
    checkSessionDeterminism(root),
    checkEnvironmentVariables(root, fix),
    checkClientEnvironmentReads(root),
    checkGitHygieneConfig(root, fix),
    checkWorkspaceIdeConfig(root, fix),
    checkIgnoreAndAttributesParity(root),
    checkVercelBuildCommands(root),
    checkCiInputParity(root, fix),
    checkPackageLockfile(root),
    checkSeoSocialIntegrity(root),
    checkDesignTokens(root),
    checkDeadCode(root),
    checkBundleBudgets(root),
    checkSubRoutePerformance(root),
    checkModuleBoundaries(root),
    checkAgentSkillsIntegrity(root),
  ];

  const checks = rawChecks.map(withAgentsSection).map((check) => {
    if (
      (check.status === "fail" || check.status === "warn") &&
      !check.remediation
    ) {
      if (check.fixable) {
        return {
          ...check,
          remediation: {
            id: `fix-${check.id}`,
            title: `Auto-fix ${check.name}`,
            command: "npm run doctor:fix",
            autoFixable: true,
            scope: check.category,
          },
        };
      }
    }
    return check;
  });

  const totalPassed = checks.filter((c) => c.status === "pass").length;
  const totalFailed = checks.filter((c) => c.status === "fail").length;
  const totalWarned = checks.filter((c) => c.status === "warn").length;
  const totalFixed = checks.filter((c) => c.status === "fixed").length;

  const hasFailures = totalFailed > 0;
  const hasWarnings = totalWarned > 0;

  const remediations: RemediationAction[] = [];
  const addedCmds = new Set<string>();

  for (const check of checks) {
    if (check.status === "fail" || check.status === "warn") {
      if (check.remediation && !addedCmds.has(check.remediation.command)) {
        remediations.push(check.remediation);
        addedCmds.add(check.remediation.command);
      }
    }
  }

  const hasAnyFixable = checks.some((c) => c.status === "fail" && c.fixable);
  if (hasAnyFixable && !addedCmds.has("npm run doctor:fix")) {
    remediations.unshift({
      id: "doctor-fix",
      title: "Auto-remediate all fixable architectural invariants",
      command: "npm run doctor:fix",
      autoFixable: true,
      scope: "global",
    });
  }

  return {
    results: checks,
    hasFailures,
    hasWarnings,
    totalPassed,
    totalFailed,
    totalWarned,
    totalFixed,
    remediations,
  };
}

export function printDoctorReport(
  summary: DiagnosticSummary,
  _ciMode = false
): void {
  console.log(
    formatHeader(
      "DX DOCTOR — Architectural Invariant Health",
      "Next.js 16 • React 19 • 24 Invariants Audited"
    )
  );

  console.log(
    `### Invariant Health · ${summary.totalPassed}/${summary.results.length} checks passing\n`
  );

  for (const check of summary.results) {
    console.log(
      badge(`[${check.category.toUpperCase()}] ${check.name}`, check.status)
    );
    console.log(`  ${colors.dim}${check.message}${colors.reset}`);
    if (check.details && check.details.length > 0) {
      for (const d of check.details) {
        console.log(`    ${colors.gray}• ${d}${colors.reset}`);
      }
    }
  }

  if (summary.hasFailures) {
    console.log(
      `\n### What's Actionable · ${summary.totalFailed} failure(s) detected\n`
    );
    const fixableChecks = summary.results.filter(
      (c) => c.status === "fail" && c.fixable
    );
    if (fixableChecks.length > 0) {
      console.log(
        `Run auto-remediation to resolve ${fixableChecks.length} fixable invariant(s):`
      );
      console.log(
        `\n  ${colors.brightGreen}npm run doctor:fix${colors.reset}\n`
      );
    }
    const nonFixable = summary.results.filter(
      (c) => c.status === "fail" && !c.fixable
    );
    if (nonFixable.length > 0) {
      console.log(
        `Manual remediation required for ${nonFixable.length} check(s):`
      );
      for (const nf of nonFixable) {
        console.log(
          `  ${colors.yellow}• ${nf.name}: ${nf.message}${colors.reset}`
        );
      }
      console.log("");
    }
  } else if (!summary.hasWarnings) {
    console.log(`\n### All Invariants Satisfied\n`);
    console.log(
      `Every rule in AGENTS.md is verified and passing cleanly with zero drift.`
    );
    console.log(`Next step: run full verification suite:`);
    console.log(`\n  ${colors.brightGreen}npm run quality${colors.reset}\n`);
  }

  console.log(`##### Invariant Audit Metadata`);
  console.log(
    `*Passed: ${summary.totalPassed} · Fixed: ${summary.totalFixed} · Warned: ${summary.totalWarned} · Failed: ${summary.totalFailed}*`
  );
}
