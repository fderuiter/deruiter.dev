// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { execFileSync } from "child_process";
import path from "path";
import fs from "fs";
import os from "os";
import {
  checkRouteIndexing,
  checkNavbarHierarchy,
  checkPageTopPadding,
  checkTestPathResolution,
  checkSecretLeaks,
  checkMigrationGuard,
  checkHydrationSafety,
  checkAccessibilityStandards,
  checkDocumentationParity,
  checkDocumentationIndexParity,
  checkDirectoryTopology,
  checkOpenApiParity,
  checkDefectRemediationInvariants,
  checkDesignTokens,
  checkTouchTargetDimensions,
  checkSectionStructures,
  checkServiceResultTypes,
  checkSessionDeterminism,
  checkSubRoutePerformance,
  SESSION_DETERMINISM_ALLOWLIST,
  checkSeoSocialIntegrity,
  runDiagnostics,
  printDoctorReport,
  checkSetStateInEffectCeiling,
  findSetStateInEffectSuppressions,
  SET_STATE_IN_EFFECT_CEILING,
  checkVercelBuildCommands,
  checkIgnoreAndAttributesParity,
} from "@/lib/dx/doctor";
import { expectWithinTimingBudget } from "./helpers/timing-budget";

describe("DX Invariant Doctor Engine", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "dx-doctor-test-"));
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  describe("checkVercelBuildCommands", () => {
    const commands: Record<string, string> = {
      installCommand: "npm ci",
      buildCommand: "npm run build",
      ignoreCommand: "node scripts/vercel-ignore-build.js",
    };

    function writeValidVercelFixture(
      overrides: Record<string, unknown> = {}
    ): void {
      fs.mkdirSync(path.join(tempDir, "scripts"), { recursive: true });
      fs.mkdirSync(path.join(tempDir, "app", "api", "cron", "maintenance"), {
        recursive: true,
      });
      fs.writeFileSync(
        path.join(tempDir, "package.json"),
        JSON.stringify({ scripts: { build: "node scripts/build.js" } })
      );
      fs.writeFileSync(path.join(tempDir, "scripts", "build.js"), "// build\n");
      fs.writeFileSync(
        path.join(tempDir, "scripts", "vercel-ignore-build.js"),
        "// ignore\n"
      );
      fs.writeFileSync(
        path.join(tempDir, "app", "api", "cron", "maintenance", "route.ts"),
        "export async function GET() {}\n"
      );
      fs.writeFileSync(
        path.join(tempDir, "vercel.json"),
        JSON.stringify({
          framework: "nextjs",
          ...commands,
          git: { deploymentEnabled: false },
          crons: [{ path: "/api/cron/maintenance", schedule: "0 0 * * *" }],
          ...overrides,
        })
      );
    }

    it("passes on the repository root and on a valid workspace fixture", () => {
      expect(checkVercelBuildCommands(process.cwd()).status).toBe("pass");
      writeValidVercelFixture();
      expect(checkVercelBuildCommands(tempDir).status).toBe("pass");
    });

    it.each(Object.keys(commands))("fails without %s", (key) => {
      writeValidVercelFixture();
      const current = JSON.parse(
        fs.readFileSync(path.join(tempDir, "vercel.json"), "utf8")
      ) as Record<string, unknown>;
      delete current[key];
      fs.writeFileSync(
        path.join(tempDir, "vercel.json"),
        JSON.stringify(current)
      );
      expect(checkVercelBuildCommands(tempDir)).toMatchObject({
        status: "fail",
        message: expect.stringContaining(key),
      });
    });

    it("fails when a command is blank", () => {
      writeValidVercelFixture({ buildCommand: "  " });
      expect(checkVercelBuildCommands(tempDir).status).toBe("fail");
    });

    it("fails when framework, git.deploymentEnabled, cron schedule, or script targets drift", () => {
      writeValidVercelFixture({ framework: "vite" });
      expect(checkVercelBuildCommands(tempDir).status).toBe("fail");

      writeValidVercelFixture({ git: { deploymentEnabled: true } });
      const gitFail = checkVercelBuildCommands(tempDir);
      expect(gitFail.status).toBe("fail");
      expect(gitFail.details?.join("\n")).toContain("git.deploymentEnabled");

      writeValidVercelFixture({
        crons: [{ path: "/api/cron/maintenance", schedule: "0 */6 * * *" }],
      });
      const cronFail = checkVercelBuildCommands(tempDir);
      expect(cronFail.status).toBe("fail");
      expect(cronFail.details?.join("\n")).toContain("0 0 * * *");

      writeValidVercelFixture();
      fs.rmSync(path.join(tempDir, "scripts", "vercel-ignore-build.js"));
      const scriptFail = checkVercelBuildCommands(tempDir);
      expect(scriptFail.status).toBe("fail");
      expect(scriptFail.details?.join("\n")).toContain(
        "scripts/vercel-ignore-build.js"
      );

      writeValidVercelFixture({
        installCommand: "npm install",
        buildCommand: "npx next build",
        ignoreCommand: "exit 0",
        crons: [],
      });
      const commandMismatch = checkVercelBuildCommands(tempDir);
      expect(commandMismatch.status).toBe("fail");
      expect(commandMismatch.details?.join("\n")).toContain("installCommand");
      expect(commandMismatch.details?.join("\n")).toContain("buildCommand");
      expect(commandMismatch.details?.join("\n")).toContain("ignoreCommand");
      expect(commandMismatch.details?.join("\n")).toContain("1 cron entry");

      writeValidVercelFixture({
        crons: [{ path: "/api/cron/other", schedule: "0 0 * * *" }],
      });
      expect(checkVercelBuildCommands(tempDir).details?.join("\n")).toContain(
        "/api/cron/maintenance"
      );

      writeValidVercelFixture();
      fs.rmSync(
        path.join(tempDir, "app", "api", "cron", "maintenance", "route.ts")
      );
      fs.rmSync(path.join(tempDir, "scripts", "build.js"));
      fs.writeFileSync(
        path.join(tempDir, "package.json"),
        JSON.stringify({ scripts: { build: "next build" } })
      );
      const missingTargets = checkVercelBuildCommands(tempDir);
      expect(missingTargets.status).toBe("fail");
      expect(missingTargets.details?.join("\n")).toContain("scripts.build");
      expect(missingTargets.details?.join("\n")).toContain("scripts/build.js");
      expect(missingTargets.details?.join("\n")).toContain(
        "app/api/cron/maintenance/route.ts"
      );

      fs.writeFileSync(path.join(tempDir, "vercel.json"), "[]");
      expect(checkVercelBuildCommands(tempDir).status).toBe("fail");
      fs.writeFileSync(path.join(tempDir, "vercel.json"), "{broken");
      expect(checkVercelBuildCommands(tempDir).status).toBe("fail");
    });
  });

  describe("checkIgnoreAndAttributesParity", () => {
    it("passes on the repository root", () => {
      expect(checkIgnoreAndAttributesParity(process.cwd()).status).toBe("pass");
    });

    it("detects missing .vercelignore exclusions, missing .gitattributes rules, and missing Claude hook onFailure block", () => {
      fs.writeFileSync(
        path.join(tempDir, ".gitignore"),
        ".prettiercache\n.custom-local-cache\n",
        "utf-8"
      );
      fs.writeFileSync(path.join(tempDir, ".vercelignore"), ".next\n", "utf-8");
      fs.writeFileSync(
        path.join(tempDir, ".gitattributes"),
        "* text=auto eol=lf\n__tests__/fixtures/schemas/dataset-json-1.1/dataset.schema.json -text\n",
        "utf-8"
      );
      fs.mkdirSync(path.join(tempDir, ".claude"), { recursive: true });
      fs.writeFileSync(
        path.join(tempDir, ".claude", "settings.json"),
        JSON.stringify({
          hooks: {
            PreToolUse: [
              {
                matcher: "Bash",
                hooks: [
                  {
                    type: "command",
                    command:
                      '"$CLAUDE_PROJECT_DIR"/.claude/hooks/block-dangerous-git.sh',
                  },
                ],
              },
            ],
          },
        }),
        "utf-8"
      );

      const result = checkIgnoreAndAttributesParity(tempDir);
      expect(result.status).toBe("fail");
      const details = result.details?.join("\n") ?? "";
      expect(details).toContain("docs/reference/api");
      expect(details).toContain(".env*");
      expect(details).toContain(".custom-local-cache");
      expect(details).toContain(
        "__tests__/fixtures/schemas/dataset-json-1.1/LICENSE"
      );
      expect(details).toContain("*.png binary");
      expect(details).toContain('"onFailure": "block"');
    });

    it("rejects stale app/theme.css entries in .gitignore or .vercelignore", () => {
      fs.copyFileSync(
        path.join(process.cwd(), ".gitattributes"),
        path.join(tempDir, ".gitattributes")
      );
      fs.copyFileSync(
        path.join(process.cwd(), ".vercelignore"),
        path.join(tempDir, ".vercelignore")
      );
      fs.writeFileSync(
        path.join(tempDir, ".gitignore"),
        `${fs.readFileSync(path.join(process.cwd(), ".gitignore"), "utf8")}\napp/theme.css\n`,
        "utf8"
      );
      const result = checkIgnoreAndAttributesParity(tempDir);
      expect(result.status).toBe("fail");
      expect(result.details?.join("\n")).toContain("app/theme.css");
    });
  });

  describe("checkRouteIndexing", () => {
    it("fails when a route page is not registered in STATIC_NAVS", () => {
      // Setup fake workspace with app/arcade/cyber-dash/page.tsx and un-indexed STATIC_NAVS
      const appArcadeDir = path.join(tempDir, "app", "arcade", "cyber-dash");
      fs.mkdirSync(appArcadeDir, { recursive: true });
      fs.writeFileSync(
        path.join(appArcadeDir, "page.tsx"),
        "export default function Page() { return null; }"
      );

      const compDir = path.join(tempDir, "lib", "command-palette");
      fs.mkdirSync(compDir, { recursive: true });
      fs.writeFileSync(
        path.join(compDir, "static-navs.ts"),
        'export const STATIC_NAVS: readonly StaticNavEntry[] = [\n  { id: "nav-work", url: "/#work" },\n];'
      );

      const result = checkRouteIndexing(tempDir, false);
      expect(result.status).toBe("fail");
      expect(result.message).toContain("1 route(s) not registered");
      expect(result.details?.[0]).toContain("/arcade/cyber-dash");
    });

    it("auto-fixes missing route registrations when fix=true", () => {
      const appArcadeDir = path.join(tempDir, "app", "arcade", "cyber-dash");
      fs.mkdirSync(appArcadeDir, { recursive: true });
      fs.writeFileSync(
        path.join(appArcadeDir, "page.tsx"),
        "export default function Page() { return null; }"
      );

      const compDir = path.join(tempDir, "lib", "command-palette");
      fs.mkdirSync(compDir, { recursive: true });
      fs.writeFileSync(
        path.join(compDir, "static-navs.ts"),
        'export const STATIC_NAVS: readonly StaticNavEntry[] = [\n  { id: "nav-work", url: "/#work" },\n];'
      );

      const fixResult = checkRouteIndexing(tempDir, true);
      expect(fixResult.status).toBe("fixed");

      // Verify file was written
      const updatedPalette = fs.readFileSync(
        path.join(compDir, "static-navs.ts"),
        "utf-8"
      );
      expect(updatedPalette).toContain('url: "/arcade/cyber-dash"');
    });

    it("ignores internal routes like admin and offline", () => {
      const appOfflineDir = path.join(tempDir, "app", "offline");
      const appAdminDir = path.join(tempDir, "app", "admin");
      fs.mkdirSync(appOfflineDir, { recursive: true });
      fs.mkdirSync(appAdminDir, { recursive: true });
      fs.writeFileSync(
        path.join(appOfflineDir, "page.tsx"),
        "export default function OfflinePage() { return null; }"
      );
      fs.writeFileSync(
        path.join(appAdminDir, "page.tsx"),
        "export default function AdminPage() { return null; }"
      );

      const compDir = path.join(tempDir, "lib", "command-palette");
      fs.mkdirSync(compDir, { recursive: true });
      fs.writeFileSync(
        path.join(compDir, "static-navs.ts"),
        'export const STATIC_NAVS: readonly StaticNavEntry[] = [\n  { id: "nav-work", url: "/case-studies" },\n];'
      );

      const result = checkRouteIndexing(tempDir, false);
      expect(result.status).toBe("pass");
    });
  });

  describe("checkSetStateInEffectCeiling", () => {
    const suppression =
      "  // eslint-disable-next-line react-hooks/set-state-in-effect\n  setReady(true);\n";

    function seed(count: number) {
      const dir = path.join(tempDir, "components");
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        path.join(dir, "Seeded.tsx"),
        `export function useSeeded() {\n${suppression.repeat(count)}}\n/* eslint-enable react-hooks/set-state-in-effect */\n`
      );
    }

    it("passes on main at the recorded ceiling", () => {
      const result = checkSetStateInEffectCeiling(process.cwd());
      expect(result.status).toBe("pass");
      expect(
        findSetStateInEffectSuppressions(process.cwd()).length
      ).toBeLessThanOrEqual(SET_STATE_IN_EFFECT_CEILING);
    });

    it("passes at the ceiling and fails one above it", () => {
      seed(3);
      expect(checkSetStateInEffectCeiling(tempDir, 3).status).toBe("pass");
      const over = checkSetStateInEffectCeiling(tempDir, 2);
      expect(over.status).toBe("fail");
      expect(over.details).toHaveLength(3);
      expect(over.details?.[0]).toMatch(/components[\\/]Seeded\.tsx:2$/);
    });
  });

  describe("checkNavbarHierarchy", () => {
    it("fails if a subpage imports or mounts <Navbar />", () => {
      const appDir = path.join(tempDir, "app", "arcade");
      fs.mkdirSync(appDir, { recursive: true });
      fs.writeFileSync(
        path.join(appDir, "page.tsx"),
        'import { Navbar } from "@/components/Navbar";\nexport default function Page() { return <Navbar />; }'
      );

      const result = checkNavbarHierarchy(tempDir);
      expect(result.status).toBe("fail");
      expect(result.message).toContain("Secondary <Navbar />");
    });

    it("passes when Navbar is only in app/layout.tsx", () => {
      const appDir = path.join(tempDir, "app");
      fs.mkdirSync(appDir, { recursive: true });
      fs.writeFileSync(
        path.join(appDir, "layout.tsx"),
        'import { Navbar } from "@/components/Navbar";\nexport default function Layout() { return <Navbar />; }'
      );
      fs.writeFileSync(
        path.join(appDir, "page.tsx"),
        "export default function Page() { return <main>Content</main>; }"
      );

      const result = checkNavbarHierarchy(tempDir);
      expect(result.status).toBe("pass");
    });
  });

  describe("checkTestPathResolution", () => {
    it("fails if tests contain hardcoded root paths", () => {
      const testsDir = path.join(tempDir, "__tests__");
      fs.mkdirSync(testsDir, { recursive: true });
      fs.writeFileSync(
        path.join(testsDir, "bad.test.ts"),
        "const root = " + '"/app/config.json";'
      );

      const result = checkTestPathResolution(tempDir);
      expect(result.status).toBe("fail");
      expect(result.details?.[0]).toContain("bad.test.ts");
    });

    it("passes when tests use process.cwd() or path.resolve", () => {
      const testsDir = path.join(tempDir, "__tests__");
      fs.mkdirSync(testsDir, { recursive: true });
      fs.writeFileSync(
        path.join(testsDir, "good.test.ts"),
        'const root = path.resolve(process.cwd(), "config.json");'
      );

      const result = checkTestPathResolution(tempDir);
      expect(result.status).toBe("pass");
    });
  });

  describe("checkSecretLeaks", () => {
    it("detects secret patterns", () => {
      const secretFile = path.join(tempDir, "leaked.ts");
      fs.writeFileSync(
        secretFile,
        'const key = "' + "ghp_" + '123456789012345678901234567890123456";'
      );

      const result = checkSecretLeaks(tempDir);
      expect(result.status).toBe("fail");
    });

    it("flags secret patterns in scripts/audit-secret-history.ts too (no more file-path special-casing)", () => {
      const scriptsDir = path.join(tempDir, "scripts");
      fs.mkdirSync(scriptsDir, { recursive: true });
      fs.writeFileSync(
        path.join(scriptsDir, "audit-secret-history.ts"),
        'const fixture = "' + "ghp_" + 'ABCDEFGHIJKLMNOPQRSTUVWXYZ01234";'
      );

      const result = checkSecretLeaks(tempDir);
      expect(result.status).toBe("fail");
    });

    it("skips agent worktrees and Stryker sandboxes, which copy the source tree (#964)", () => {
      const leak =
        'const key = "' + "ghp_" + '123456789012345678901234567890123456";';
      for (const dir of [
        path.join(".claude", "worktrees", "agent-x", "lib"),
        path.join(".stryker-tmp", "sandbox-1", "lib"),
      ]) {
        fs.mkdirSync(path.join(tempDir, dir), { recursive: true });
        fs.writeFileSync(path.join(tempDir, dir, "allowlist.ts"), leak);
      }
      expect(checkSecretLeaks(tempDir).status).toBe("pass");

      // The same content in the real tree is still caught.
      fs.writeFileSync(path.join(tempDir, "leaked.ts"), leak);
      expect(checkSecretLeaks(tempDir).status).toBe("fail");
    });

    it("still ignores known-safe placeholder values from .env.example / env-guard.ts", () => {
      fs.writeFileSync(
        path.join(tempDir, ".env.example"),
        'UPSTASH_REDIS_REST_TOKEN="example_dev_token"'
      );

      const result = checkSecretLeaks(tempDir);
      expect(result.status).toBe("pass");
    });
  });

  describe("checkMigrationGuard", () => {
    it("flags destructive DROP COLUMN statement without override", () => {
      const migDir = path.join(
        tempDir,
        "prisma",
        "migrations",
        "20260814_test"
      );
      fs.mkdirSync(migDir, { recursive: true });
      fs.writeFileSync(
        path.join(migDir, "migration.sql"),
        "ALTER TABLE users DROP COLUMN password;"
      );

      const result = checkMigrationGuard(tempDir);
      expect(result.status).toBe("fail");
      expect(result.details?.[0]).toContain("DROP COLUMN");
    });

    it("flags the migration how-to when missing mandatory release or drift commands", () => {
      const migDir = path.join(
        tempDir,
        "prisma",
        "migrations",
        "20260814000000_init"
      );
      fs.mkdirSync(migDir, { recursive: true });
      fs.writeFileSync(
        path.join(migDir, "migration.sql"),
        "CREATE TABLE users (id INT);"
      );

      // Incomplete documentation without Vercel production migration or drift guidance
      fs.mkdirSync(path.join(tempDir, "docs", "how-to"), { recursive: true });
      fs.writeFileSync(
        path.join(tempDir, "docs", "how-to", "write-a-database-migration.md"),
        "# Migrations\n- `20260814000000_init`\n\nRun `npm run check:migrations`."
      );

      const result = checkMigrationGuard(tempDir);
      expect(result.status).toBe("fail");
      expect(
        result.details?.some((d) => d.includes("schema drift verification"))
      ).toBe(true);
      expect(
        result.details?.some((d) =>
          d.includes("guarded Vercel production migration")
        )
      ).toBe(true);
    });
  });

  describe("checkPageTopPadding", () => {
    it("flags pages missing header clearance top padding", () => {
      const appDir = path.join(tempDir, "app", "demo");
      fs.mkdirSync(appDir, { recursive: true });
      fs.writeFileSync(
        path.join(appDir, "page.tsx"),
        "export default function Page() { return <div>No padding</div>; }"
      );

      const result = checkPageTopPadding(tempDir);
      expect(result.status).toBe("warn");
      expect(result.details?.[0]).toContain("demo");
    });

    it("passes when pages include header clearance top padding", () => {
      const appDir = path.join(tempDir, "app", "demo");
      fs.mkdirSync(appDir, { recursive: true });
      fs.writeFileSync(
        path.join(appDir, "page.tsx"),
        "export default function Page() { return <main className='pt-28'>Content</main>; }"
      );

      const result = checkPageTopPadding(tempDir);
      expect(result.status).toBe("pass");
    });
  });

  describe("checkDocumentationParity", () => {
    it("fails if docs directory is missing", () => {
      const result = checkDocumentationParity(tempDir, false);
      expect(result.status).toBe("fail");
      expect(result.message).toContain("docs/ directory does not exist");
    });

    it("passes when docs directory exists without drift", () => {
      const docsDir = path.join(tempDir, "docs");
      fs.mkdirSync(docsDir, { recursive: true });
      fs.writeFileSync(path.join(docsDir, "README.md"), "# Docs");

      const result = checkDocumentationParity(tempDir, false);
      expect(result.status).toBe("pass");
    });
  });

  describe("checkDocumentationIndexParity", () => {
    it("fails if docs directory is missing", () => {
      const result = checkDocumentationIndexParity(tempDir, false);
      expect(result.status).toBe("fail");
      expect(result.message).toContain("docs/ directory does not exist");
    });

    it("passes when all markdown files have inbound index links", () => {
      const docsDir = path.join(tempDir, "docs");
      fs.mkdirSync(docsDir, { recursive: true });
      fs.writeFileSync(
        path.join(docsDir, "README.md"),
        "# Docs\n\n- [Guide](guide.md)\n"
      );
      fs.writeFileSync(path.join(docsDir, "guide.md"), "# Guide\n");

      const result = checkDocumentationIndexParity(tempDir, false);
      expect(result.status).toBe("pass");
    });

    it("fails when an authored doc has no inbound index links", () => {
      const docsDir = path.join(tempDir, "docs");
      fs.mkdirSync(docsDir, { recursive: true });
      fs.writeFileSync(path.join(docsDir, "README.md"), "# Docs\n");
      fs.writeFileSync(path.join(docsDir, "guide.md"), "# Guide\n");

      const result = checkDocumentationIndexParity(tempDir, false);
      expect(result.status).toBe("fail");
      expect(result.details?.some((d) => d.includes("guide.md"))).toBe(true);
    });
  });

  describe("checkDirectoryTopology", () => {
    it("fails when ARCHITECTURE.md is missing", () => {
      const result = checkDirectoryTopology(tempDir);
      expect(result.status).toBe("fail");
      expect(result.message).toContain("ARCHITECTURE.md file not found");
    });

    it("fails when a top-level directory is missing from ARCHITECTURE.md topology section", () => {
      fs.writeFileSync(
        path.join(tempDir, "ARCHITECTURE.md"),
        `# Architecture\n\n## System Architecture & Directory Topology\n\n\`\`\`text\napp/\ncomponents/\n\`\`\`\n`
      );
      fs.mkdirSync(path.join(tempDir, "app"), { recursive: true });
      fs.mkdirSync(path.join(tempDir, "components"), { recursive: true });
      fs.mkdirSync(path.join(tempDir, "scripts"), { recursive: true });

      const result = checkDirectoryTopology(tempDir);
      expect(result.status).toBe("fail");
      expect(result.message).toContain(
        "1 top-level directory/directories missing"
      );
      expect(result.details?.some((d) => d.includes("scripts/"))).toBe(true);
    });

    it("passes when all top-level repository directories are documented in ARCHITECTURE.md", () => {
      fs.writeFileSync(
        path.join(tempDir, "ARCHITECTURE.md"),
        `# Architecture\n\n## System Architecture & Directory Topology\n\n\`\`\`text\napp/\ncomponents/\nscripts/\n\`\`\`\n`
      );
      fs.mkdirSync(path.join(tempDir, "app"), { recursive: true });
      fs.mkdirSync(path.join(tempDir, "components"), { recursive: true });
      fs.mkdirSync(path.join(tempDir, "scripts"), { recursive: true });

      const result = checkDirectoryTopology(tempDir);
      expect(result.status).toBe("pass");
      expect(result.message).toContain(
        "All top-level repository directories are explicitly documented"
      );
    });
  });

  describe("checkOpenApiParity", () => {
    const validWrappedGetSource = `import { createApiHandler } from "@/lib/route-wrapper";
export const GET = createApiHandler(async () => null as never, {
  auth: "public",
  openApi: { summary: "Test", responses: { 200: { description: "OK" } } },
});
`;

    it("warns if openapi.json or generator script is missing", () => {
      const result = checkOpenApiParity(tempDir, false);
      expect(result.status).toBe("warn");
      expect(result.message).toContain("not found");
    });

    it("fails when an app/api route is missing from openapi.json", () => {
      const apiDir = path.join(tempDir, "app", "api", "metrics");
      fs.mkdirSync(apiDir, { recursive: true });
      fs.writeFileSync(path.join(apiDir, "route.ts"), validWrappedGetSource);

      const scriptsDir = path.join(tempDir, "scripts");
      fs.mkdirSync(scriptsDir, { recursive: true });
      fs.writeFileSync(
        path.join(scriptsDir, "generate-openapi.ts"),
        "// generator"
      );

      fs.writeFileSync(
        path.join(tempDir, "openapi.json"),
        JSON.stringify({
          openapi: "3.1.0",
          paths: { "/api/other": { get: { summary: "Other", responses: {} } } },
        })
      );

      const result = checkOpenApiParity(tempDir, false);
      expect(result.status).toBe("fail");
      expect(result.message).toContain("1 route(s) missing from openapi.json");
      expect(result.details?.[0]).toContain("/api/metrics");
    });

    it("passes when all app routes are documented in OpenAPI 3.1.0 with co-located metadata", () => {
      const apiDir = path.join(tempDir, "app", "api", "telemetry");
      fs.mkdirSync(apiDir, { recursive: true });
      fs.writeFileSync(path.join(apiDir, "route.ts"), validWrappedGetSource);

      const scriptsDir = path.join(tempDir, "scripts");
      fs.mkdirSync(scriptsDir, { recursive: true });
      fs.writeFileSync(
        path.join(scriptsDir, "generate-openapi.ts"),
        "// generator"
      );

      fs.writeFileSync(
        path.join(tempDir, "openapi.json"),
        JSON.stringify({
          openapi: "3.1.0",
          paths: {
            "/api/telemetry": { get: { summary: "Test", responses: {} } },
          },
        })
      );

      const result = checkOpenApiParity(tempDir, false);
      expect(result.status).toBe("pass");
      expect(result.message).toContain("OpenAPI 3.1.0");
    });

    it("normalizes a dynamic route segment from [id] to its OpenAPI {id} path", () => {
      const apiDir = path.join(tempDir, "app", "api", "case-studies", "[id]");
      fs.mkdirSync(apiDir, { recursive: true });
      fs.writeFileSync(path.join(apiDir, "route.ts"), validWrappedGetSource);

      const scriptsDir = path.join(tempDir, "scripts");
      fs.mkdirSync(scriptsDir, { recursive: true });
      fs.writeFileSync(
        path.join(scriptsDir, "generate-openapi.ts"),
        "// generator"
      );

      fs.writeFileSync(
        path.join(tempDir, "openapi.json"),
        JSON.stringify({
          openapi: "3.1.0",
          paths: {
            "/api/case-studies/{id}": {
              get: { summary: "Test", responses: {} },
            },
          },
        })
      );

      expect(checkOpenApiParity(tempDir, false).status).toBe("pass");
    });

    it("converts Next.js bracket parameter syntax to OpenAPI template syntax for admin routes", () => {
      const apiDir = path.join(tempDir, "app", "api", "admin", "blog", "[id]");
      fs.mkdirSync(apiDir, { recursive: true });
      fs.writeFileSync(path.join(apiDir, "route.ts"), validWrappedGetSource);

      const scriptsDir = path.join(tempDir, "scripts");
      fs.mkdirSync(scriptsDir, { recursive: true });
      fs.writeFileSync(
        path.join(scriptsDir, "generate-openapi.ts"),
        "// generator"
      );

      fs.writeFileSync(
        path.join(tempDir, "openapi.json"),
        JSON.stringify({
          openapi: "3.1.0",
          paths: {
            "/api/admin/blog/{id}": {
              get: { summary: "Test", responses: {} },
            },
          },
        })
      );

      const result = checkOpenApiParity(tempDir, false);
      expect(result.status).toBe("pass");
      expect(result.message).toContain("OpenAPI 3.1.0");
    });

    it("fails on broken $ref pointers, orphaned schemas, missing $id routes, or invalid Ajv config policies", () => {
      const apiDir = path.join(tempDir, "app", "api", "telemetry");
      fs.mkdirSync(apiDir, { recursive: true });
      fs.writeFileSync(path.join(apiDir, "route.ts"), validWrappedGetSource);

      const scriptsDir = path.join(tempDir, "scripts");
      fs.mkdirSync(scriptsDir, { recursive: true });
      fs.writeFileSync(
        path.join(scriptsDir, "generate-openapi.ts"),
        "// generator"
      );

      const configDir = path.join(tempDir, "config");
      fs.mkdirSync(configDir, { recursive: true });
      fs.writeFileSync(
        path.join(configDir, "sample.schema.json"),
        JSON.stringify({
          $schema: "https://json-schema.org/draft/2020-12/schema",
          $id: "https://deruiter.dev/schemas/sample.schema.json",
          type: "object",
          required: ["enabled"],
          properties: { enabled: { type: "boolean" } },
        })
      );
      fs.writeFileSync(
        path.join(configDir, "sample.json"),
        JSON.stringify({ enabled: "not-a-boolean" })
      );

      fs.writeFileSync(
        path.join(tempDir, "openapi.json"),
        JSON.stringify({
          openapi: "3.1.0",
          paths: {
            "/api/telemetry": {
              get: {
                summary: "Test",
                responses: {
                  200: {
                    description: "OK",
                    content: {
                      "application/json": {
                        schema: { $ref: "#/components/schemas/MissingTarget" },
                      },
                    },
                  },
                },
              },
            },
          },
          components: {
            schemas: {
              UnusedSchema: { type: "object" },
            },
          },
        })
      );

      const result = checkOpenApiParity(tempDir, false);
      expect(result.status).toBe("fail");
      const joined = (result.details ?? []).join("\n");
      expect(joined).toContain("MissingTarget");
      expect(joined).toContain("UnusedSchema");
      expect(joined).toContain("app/schemas/sample.schema.json/route.ts");
      expect(joined).toContain("config/sample.json failed");
    });

    it("passes on the real repository root", () => {
      const repoRoot = path.resolve(__dirname, "..");
      const result = checkOpenApiParity(repoRoot, false);
      expect(result.status).toBe("pass");
    });
  });

  describe("checkAccessibilityStandards", () => {
    it("fails when app/layout.tsx is missing skip link, main landmark, or announcer provider", () => {
      const appDir = path.join(tempDir, "app");
      fs.mkdirSync(appDir, { recursive: true });
      fs.writeFileSync(
        path.join(appDir, "layout.tsx"),
        "export default function Layout({ children }: { children: React.ReactNode }) { return <div>{children}</div>; }"
      );

      const result = checkAccessibilityStandards(tempDir, false);
      expect(result.status).toBe("fail");
      expect(result.details?.length).toBeGreaterThan(0);
    });

    it("passes when app/layout.tsx satisfies all accessibility landmark requirements", () => {
      const appDir = path.join(tempDir, "app");
      fs.mkdirSync(appDir, { recursive: true });
      fs.writeFileSync(
        path.join(appDir, "layout.tsx"),
        `import { SkipToContent } from "@/components/SkipToContent";
import { A11yProvider } from "@/components/providers/A11yProvider";
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <body>
      <SkipToContent />
      <A11yProvider>
        <main id="main-content">{children}</main>
      </A11yProvider>
    </body>
  );
}`
      );

      const result = checkAccessibilityStandards(tempDir, false);
      expect(result.status).toBe("pass");
    });

    it("auto-fixes missing skip link and main landmarks when fix=true", () => {
      const appDir = path.join(tempDir, "app");
      fs.mkdirSync(appDir, { recursive: true });
      fs.writeFileSync(
        path.join(appDir, "layout.tsx"),
        `import { A11yProvider } from "@/components/providers/A11yProvider";
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <body>
      <A11yProvider>
        <div className="flex-grow flex flex-col">{children}</div>
      </A11yProvider>
    </body>
  );
}`
      );

      const fixResult = checkAccessibilityStandards(tempDir, true);
      expect(fixResult.status).toBe("fixed");

      const updated = fs.readFileSync(path.join(appDir, "layout.tsx"), "utf-8");
      expect(updated).toContain("SkipToContent");
      expect(updated).toContain('id="main-content"');
    });
  });

  describe("checkHydrationSafety", () => {
    it("passes when no hydration anti-patterns are found", () => {
      const compDir = path.join(tempDir, "components");
      fs.mkdirSync(compDir, { recursive: true });
      fs.writeFileSync(
        path.join(compDir, "TestComp.tsx"),
        "export function TestComp() { return <div>Static text</div>; }"
      );

      const result = checkHydrationSafety(tempDir);
      expect(result.status).toBe("pass");
    });

    it("warns when unsuppressed Math.random is found in JSX", () => {
      const compDir = path.join(tempDir, "components");
      fs.mkdirSync(compDir, { recursive: true });
      fs.writeFileSync(
        path.join(compDir, "TestComp.tsx"),
        "export function TestComp() { return <div>{Math.random()}</div>; }"
      );

      const result = checkHydrationSafety(tempDir);
      expect(result.status).toBe("warn");
      expect(result.details?.[0]).toContain("Math.random()");
    });
  });

  describe("checkDefectRemediationInvariants", () => {
    it("fails when regression test suite or ADR 0007 are missing", () => {
      const result = checkDefectRemediationInvariants(tempDir);
      expect(result.status).toBe("fail");
      expect(result.message).toContain(
        "defect remediation invariant violation"
      );
    });

    it("passes when all computational engines and regression suites are verified", () => {
      const workspaceRoot = path.resolve(__dirname, "..");
      const result = checkDefectRemediationInvariants(workspaceRoot);
      expect(result.status).toBe("pass");
      expect(result.category).toBe("quality");
    });
  });

  describe("checkDesignTokens", () => {
    it("passes when no core components contain unconstrained inline style properties", () => {
      const workspaceRoot = path.resolve(__dirname, "..");
      const result = checkDesignTokens(workspaceRoot);
      expect(result.status).toBe("pass");
      expect(result.message).toContain("Zero raw inline style overrides");
    });

    it("detects raw inline style properties in core layout components", () => {
      const compDir = path.join(tempDir, "components");
      fs.mkdirSync(compDir, { recursive: true });
      fs.writeFileSync(
        path.join(compDir, "Hero.tsx"),
        'export function Hero() { return <div style={{ height: "500px" }}>Hero</div>; }'
      );

      const result = checkDesignTokens(tempDir);
      expect(result.status).toBe("fail");
      expect(result.details?.[0]).toContain(
        "Raw unconstrained inline style property detected"
      );
    });
  });

  describe("checkTouchTargetDimensions (ADR-0003 & ADR-0019)", () => {
    it("fails when an interactive button lacks 48px touch target styling", () => {
      const compDir = path.join(tempDir, "components");
      fs.mkdirSync(compDir, { recursive: true });
      fs.writeFileSync(
        path.join(compDir, "SmallButton.tsx"),
        'export function SmallButton() { return <button className="text-xs">Click</button>; }'
      );

      const result = checkTouchTargetDimensions(tempDir, false);
      expect(result.status).toBe("fail");
      expect(result.message).toContain("ADR-0003");
      expect(result.message).toContain("ADR-0019");
    });

    it("auto-fixes missing touch target dimensions when fix=true", () => {
      const compDir = path.join(tempDir, "components");
      fs.mkdirSync(compDir, { recursive: true });
      fs.writeFileSync(
        path.join(compDir, "SmallButton.tsx"),
        'export function SmallButton() { return <button className="text-xs">Click</button>; }'
      );

      const result = checkTouchTargetDimensions(tempDir, true);
      expect(result.status).toBe("fixed");

      const updated = fs.readFileSync(
        path.join(compDir, "SmallButton.tsx"),
        "utf-8"
      );
      expect(updated).toContain("min-h-[48px]");
    });

    it("does not claim universal rendered compliance in its pass message (static heuristic disclaimer)", () => {
      const compDir = path.join(tempDir, "components");
      fs.mkdirSync(compDir, { recursive: true });
      fs.writeFileSync(
        path.join(compDir, "ValidButton.tsx"),
        'export function ValidButton() { return <button className="min-h-[48px] min-w-[48px]">Click</button>; }'
      );

      const result = checkTouchTargetDimensions(tempDir, false);
      expect(result.status).toBe("pass");
      // Must not claim every control "satisfies" the standard on rendered
      // output -- this is a source-text heuristic, not a browser measurement.
      expect(result.message.toLowerCase()).not.toContain("all interactive");
      expect(result.message.toLowerCase()).toContain("static heuristic");
      expect(result.message).toContain("touch-controls.spec.ts");
    });

    it("counterexample: fails a 40px button (h-10) even though it also carries other loosely-matched utilities", () => {
      const compDir = path.join(tempDir, "components");
      fs.mkdirSync(compDir, { recursive: true });
      // h-10 = 2.5rem = 40px, below the 48px standard. Regression coverage
      // for a real bug where h-10/h-11/w-10/w-11 (40px/44px) were previously
      // accepted as if they satisfied the 48px minimum.
      fs.writeFileSync(
        path.join(compDir, "FortyPxButton.tsx"),
        'export function FortyPxButton() { return <button className="h-10 w-10 flex items-center justify-center">X</button>; }'
      );

      const result = checkTouchTargetDimensions(tempDir, false);
      expect(result.status).toBe("fail");
    });

    it("counterexample: fails a 44px button (h-11)", () => {
      const compDir = path.join(tempDir, "components");
      fs.mkdirSync(compDir, { recursive: true });
      fs.writeFileSync(
        path.join(compDir, "FortyFourPxButton.tsx"),
        'export function FortyFourPxButton() { return <button className="h-11 w-11">X</button>; }'
      );

      const result = checkTouchTargetDimensions(tempDir, false);
      expect(result.status).toBe("fail");
    });

    it("passes a control that genuinely declares 48px dimensions", () => {
      const compDir = path.join(tempDir, "components");
      fs.mkdirSync(compDir, { recursive: true });
      fs.writeFileSync(
        path.join(compDir, "FortyEightPxButton.tsx"),
        'export function FortyEightPxButton() { return <button className="h-12 w-12">X</button>; }'
      );

      const result = checkTouchTargetDimensions(tempDir, false);
      expect(result.status).toBe("pass");
    });
  });

  describe("checkSectionStructures (ADR-0009 & ADR-0023)", () => {
    it("fails when a documentation guide lacks title heading", () => {
      const docsDir = path.join(tempDir, "docs");
      fs.mkdirSync(docsDir, { recursive: true });
      fs.writeFileSync(
        path.join(docsDir, "guide.md"),
        "This guide contains raw text without a title heading."
      );

      const result = checkSectionStructures(tempDir, false);
      expect(result.status).toBe("fail");
      expect(result.message).toContain("ADR-0023");
    });

    it("auto-fixes missing title heading when fix=true", () => {
      const docsDir = path.join(tempDir, "docs");
      fs.mkdirSync(docsDir, { recursive: true });
      fs.writeFileSync(
        path.join(docsDir, "guide.md"),
        "This guide contains raw text without a title heading."
      );

      const result = checkSectionStructures(tempDir, true);
      expect(result.status).toBe("fixed");

      const updated = fs.readFileSync(path.join(docsDir, "guide.md"), "utf-8");
      expect(updated).toContain("# Guide");
    });
  });

  describe("checkSessionDeterminism (#2544)", () => {
    const write = (relative: string, body: string) => {
      const file = path.join(tempDir, ...relative.split("/"));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, body);
    };

    it("flags Math.random() and Date.now() in session hooks and session-owned engines", () => {
      write(
        "components/arcade/loon/useLoonSession.ts",
        "export const roll = () => Math.random();\n"
      );
      write(
        "lib/new-game/engine.ts",
        "export const now = () => Date.now();\nexport const r = Math.random() + Math.random();\n"
      );
      write(
        "lib/new-game/internal/spawn-engine.ts",
        "export const r = () => Math.random();\n"
      );

      const result = checkSessionDeterminism(tempDir);
      expect(result.status).toBe("fail");
      expect(result.message).toContain("createRng(seed)");
      expect(result.details).toEqual([
        "components/arcade/loon/useLoonSession.ts:1 -> Math.random() in session-owned code",
        "lib/new-game/engine.ts:1 -> Date.now() in session-owned code",
        "lib/new-game/engine.ts:2 -> Math.random() in session-owned code",
        "lib/new-game/engine.ts:2 -> Math.random() in session-owned code",
        "lib/new-game/internal/spawn-engine.ts:1 -> Math.random() in session-owned code",
      ]);
    });

    it("allows a Math.random default parameter, comments, views, tests and non-session engines", () => {
      write(
        "lib/new-game/engine.ts",
        [
          "/** Rolls with Math.random() unless a seeded rng is passed. */",
          "export function roll(random: () => number = Math.random) {",
          "  // Never Date.now() here.",
          "  return random();",
          "}",
        ].join("\n")
      );
      write(
        "components/arcade/loon/LoonPhoneView.tsx",
        "export const spark = () => Math.random();\n"
      );
      write(
        "components/arcade/loon/useLoonSession.test.ts",
        "export const r = Math.random();\n"
      );
      write("lib/crf/study-engine.ts", "export const t = Date.now();\n");
      write("lib/patrol/engine.ts", "export const t = Date.now();\n");
      write("lib/new-game/scoring.ts", "export const r = Math.random();\n");

      const result = checkSessionDeterminism(tempDir);
      expect(result.status).toBe("pass");
      expect(result.message).toContain("Scanned 1 session-owned module(s)");
    });

    it("allows the existing callers until their game migrates, and warns about a stale entry", () => {
      write("lib/garmin/engine.ts", "export const t = () => Date.now();\n");
      write(
        "components/retro-labyrinth/useRetroLabyrinthSession.ts",
        "export const t = () => Date.now();\n"
      );
      expect(checkSessionDeterminism(tempDir).status).toBe("pass");

      // Garmin migrates: its entry must leave the allow-list.
      write(
        "lib/garmin/engine.ts",
        "export const r = (rng: { next(): number }) => rng.next();\n"
      );
      const result = checkSessionDeterminism(tempDir);
      expect(result.status).toBe("warn");
      expect(result.details).toEqual(["lib/garmin/engine.ts"]);
    });

    it("scans lib/dungeon/ gameplay modules and excludes migrated engines from the allow-list", () => {
      write("lib/dungeon/ai.ts", "export const dir = () => Math.random();\n");
      write(
        "lib/dungeon/hacking.ts",
        "export const cell = () => Math.random();\n"
      );
      write(
        "lib/dungeon/weapons.ts",
        "export const spark = () => Math.random();\n"
      );
      const result = checkSessionDeterminism(tempDir);
      expect(result.status).toBe("fail");
      expect(result.details).toEqual(
        expect.arrayContaining([
          "lib/dungeon/ai.ts:1 -> Math.random() in session-owned code",
          "lib/dungeon/hacking.ts:1 -> Math.random() in session-owned code",
          "lib/dungeon/weapons.ts:1 -> Math.random() in session-owned code",
        ])
      );

      for (const migrated of [
        "lib/working-with-duck/internal/engine.ts",
        "lib/laser-loon/engine.ts",
        "lib/clinical-trial-chaos/engine.ts",
        "lib/clinical-trial-chaos/scenarios.ts",
        "components/study-director/useStudyDirectorSession.ts",
        "components/study-director-world/useStudyDirectorWorldSession.ts",
      ]) {
        expect(SESSION_DETERMINISM_ALLOWLIST).not.toHaveProperty(migrated);
      }
    });

    it("passes on this repository", () => {
      expect(checkSessionDeterminism(process.cwd()).status).toBe("pass");
    });
  });

  describe("checkServiceResultTypes (ADR-0028)", () => {
    it("fails when a service handler lacks ServiceResult envelope structure", () => {
      const serviceDir = path.join(tempDir, "lib", "services", "custom");
      fs.mkdirSync(serviceDir, { recursive: true });
      fs.writeFileSync(
        path.join(serviceDir, "handler.ts"),
        "export class CustomHandler { execute() { return { value: 1 }; } }"
      );

      const result = checkServiceResultTypes(tempDir, false);
      expect(result.status).toBe("fail");
      expect(result.message).toContain("ADR-0028");
    });

    it("passes when a service handler uses ServiceResult envelope pattern", () => {
      const serviceDir = path.join(tempDir, "lib", "services", "custom");
      fs.mkdirSync(serviceDir, { recursive: true });
      fs.writeFileSync(
        path.join(serviceDir, "handler.ts"),
        'import { ServiceResult, createSuccess } from "@/lib/services/service-result";\nexport class CustomHandler { execute(): ServiceResult<number> { return createSuccess(1); } }'
      );

      const result = checkServiceResultTypes(tempDir, false);
      expect(result.status).toBe("pass");
    });

    it("scans every service module for raw throws, with no pending-migration exemption (#1532)", () => {
      const serviceDir = path.join(tempDir, "lib", "services");
      fs.mkdirSync(serviceDir, { recursive: true });
      const body =
        'import type { ServiceResult } from "./service-result";\nexport function run(): ServiceResult<number> { throw new Error("boom"); }\n';
      fs.writeFileSync(path.join(serviceDir, "widget-service.ts"), body);
      // Formerly exempt while it migrated (#1140); the exemption is gone.
      fs.writeFileSync(path.join(serviceDir, "blog-service.ts"), body);

      const result = checkServiceResultTypes(tempDir, false);
      expect(result.status).toBe("fail");
      expect(result.details).toEqual([
        expect.stringContaining(
          `${path.join("lib", "services", "blog-service.ts")}:2`
        ),
        expect.stringContaining(
          `${path.join("lib", "services", "widget-service.ts")}:2`
        ),
      ]);
    });

    it("flags rethrown errors and custom error classes, but not comments (#1532)", () => {
      const serviceDir = path.join(tempDir, "lib", "services");
      fs.mkdirSync(serviceDir, { recursive: true });
      fs.writeFileSync(
        path.join(serviceDir, "queue-service.ts"),
        [
          'import type { ServiceResult } from "./service-result";',
          "/** Never throws: failures are returned as a result. */",
          "export async function run(): Promise<ServiceResult<number>> {",
          "  try {",
          "    return await work();",
          "  } catch (dbErr) {",
          "    throw dbErr;",
          "  }",
          "}",
          'export function bad() { throw new ValidationError("x"); }',
          "// throw err;",
          "",
        ].join("\n")
      );

      const result = checkServiceResultTypes(tempDir, false);
      expect(result.status).toBe("fail");
      expect(result.details).toEqual([
        expect.stringMatching(/queue-service\.ts:7 -> Caught error rethrown/),
        expect.stringMatching(/queue-service\.ts:10 -> Raw exception thrown/),
      ]);
    });

    it("scans non-envelope modules such as the media storage providers (#1532)", () => {
      const serviceDir = path.join(tempDir, "lib", "services");
      fs.mkdirSync(serviceDir, { recursive: true });
      fs.writeFileSync(
        path.join(serviceDir, "media-storage.ts"),
        'export function upload() { throw new Error("Vercel Blob upload failed"); }\n'
      );

      const result = checkServiceResultTypes(tempDir, false);
      expect(result.status).toBe("fail");
      expect(result.details).toEqual([
        expect.stringContaining(
          `${path.join("lib", "services", "media-storage.ts")}:1`
        ),
      ]);
    });

    it("rejects throw-free *-service.ts monoliths, unpaired vertical slices, unguarded awaits, and caller sanitizeError in logger calls", () => {
      const monoDir = path.join(tempDir, "lib", "services");
      const sliceDir = path.join(monoDir, "demo", "run-op");
      const routeDir = path.join(tempDir, "app", "api", "demo");
      fs.mkdirSync(sliceDir, { recursive: true });
      fs.mkdirSync(routeDir, { recursive: true });

      fs.writeFileSync(
        path.join(monoDir, "legacy-service.ts"),
        'import { createSuccess, type ServiceResult } from "./service-result";\nexport function legacyOp(): ServiceResult<number> { return createSuccess(1); }\n'
      );
      fs.writeFileSync(
        path.join(sliceDir, "handler.ts"),
        'import { createSuccess, type ServiceResult } from "../../service-result";\nexport class RunOpHandler { async execute(): Promise<ServiceResult<number>> { await Promise.resolve(1); return createSuccess(1); } }\n'
      );
      fs.writeFileSync(
        path.join(routeDir, "route.ts"),
        'import { logger } from "@/lib/logger";\nimport { sanitizeError } from "@/lib/error-sanitization";\nexport function run(err: unknown) { logger.error("failed", sanitizeError(err)); }\n'
      );

      const result = checkServiceResultTypes(tempDir, false);
      expect(result.status).toBe("fail");
      expect(result.details).toEqual(
        expect.arrayContaining([
          expect.stringContaining("missing spec.ts"),
          expect.stringContaining(
            "must implement its *Spec contract interface"
          ),
          expect.stringContaining("Unguarded await expression in handler.ts"),
          expect.stringContaining("Legacy *-service.ts monolith detected"),
          expect.stringContaining(
            "Caller-side sanitizeError() passed to logger"
          ),
        ])
      );
    });

    it("passes on the repository's own service layer", () => {
      const result = checkServiceResultTypes(process.cwd(), false);
      expect(result.details ?? []).toEqual([]);
      expect(result.status).toBe("pass");
    });
  });

  describe("checkSubRoutePerformance", () => {
    it("rejects missing production evidence at the diagnostic assertion gate", () => {
      const result = checkSubRoutePerformance(tempDir);

      expect(result.status).toBe("fail");
      expect(result.message).toContain("assertion gate cannot pass");
    });

    it("rejects malformed versioned evidence instead of treating it as a pass", () => {
      const evidenceDirectory = path.join(tempDir, ".benchmark-results");
      fs.mkdirSync(evidenceDirectory, { recursive: true });
      fs.writeFileSync(
        path.join(evidenceDirectory, "benchmark-results.v1.json"),
        '{"routes":[]}'
      );

      const result = checkSubRoutePerformance(tempDir);

      expect(result.status).toBe("fail");
      expect(result.message).toContain("not valid");
    });

    it("enforces local 120-minute freshness by default, allows CI cross-job evidence within 12 hours, and honors explicit maxAgeMs overrides", () => {
      const git = (...args: string[]) =>
        execFileSync("git", args, { cwd: tempDir, encoding: "utf-8" });
      git("init", "-q");
      git("config", "user.email", "test@example.com");
      git("config", "user.name", "Test");
      fs.writeFileSync(
        path.join(tempDir, ".gitignore"),
        ".benchmark-results/\n"
      );
      fs.writeFileSync(path.join(tempDir, "README.md"), "# Fixture\n");
      git("add", "-A");
      git("commit", "-q", "-m", "init");
      const revision = git("rev-parse", "HEAD").trim();

      const evidenceDirectory = path.join(tempDir, ".benchmark-results");
      fs.mkdirSync(evidenceDirectory, { recursive: true });
      fs.writeFileSync(
        path.join(evidenceDirectory, "benchmark-results.v1.json"),
        JSON.stringify({
          version: 1,
          mode: "production",
          capturedAt: "2026-12-16T19:37:00.000Z",
          source: { revision, dirty: false },
          build: {
            mode: "production",
            fresh: true,
            sourceRevision: revision,
            sourceDirty: false,
            buildId: "build-id",
            command: "npm run build",
            completedAt: "2026-12-16T19:30:00.000Z",
          },
          target: {
            url: "http://127.0.0.1:3210/",
            hostname: "127.0.0.1",
            port: 3210,
            ownership: "benchmark",
            serverMode: "production",
            startupDiagnostics: "ready",
          },
          browser: {
            engine: "chromium",
            headless: true,
            viewport: { width: 1280, height: 800 },
            isMobile: false,
            hasTouch: false,
          },
          sampling: { warmupRuns: 1, measuredRuns: 3 },
          assertion: { budgetEnabled: true, expectedRoutes: ["/"] },
          routes: [
            {
              route: { path: "/", name: "Home", category: "top-level" },
              runs: 3,
              ttfb: { median: 100, min: 90, max: 110, p95: 110 },
              fcp: { median: 250, min: 200, max: 300, p95: 300 },
              lcp: { median: 500, min: 450, max: 550, p95: 550 },
              cls: { median: 0, min: 0, max: 0, p95: 0 },
              domContentLoaded: { median: 200, min: 180, max: 220, p95: 220 },
              loadDuration: { median: 600, min: 550, max: 650, p95: 650 },
              transferSizeKb: { median: 120, min: 110, max: 130, p95: 130 },
              ratings: { ttfb: "good", fcp: "good", lcp: "good", cls: "good" },
              passedBudget: true,
            },
          ],
        })
      );

      const previousGithubActions = process.env.GITHUB_ACTIONS;
      const overTwoHoursLater = new Date("2026-12-16T21:38:00.000Z");
      const overTwelveHoursLater = new Date("2026-12-17T07:38:00.000Z");
      try {
        delete process.env.GITHUB_ACTIONS;
        const localResult = checkSubRoutePerformance(tempDir, {
          now: overTwoHoursLater,
        });
        expect(localResult.status).toBe("fail");
        expect(localResult.details).toContain(
          "Evidence is older than 120 minutes."
        );

        process.env.GITHUB_ACTIONS = "true";
        const ciResult = checkSubRoutePerformance(tempDir, {
          now: overTwoHoursLater,
        });
        expect(ciResult.status).toBe("pass");

        const ciExpiredResult = checkSubRoutePerformance(tempDir, {
          now: overTwelveHoursLater,
        });
        expect(ciExpiredResult.status).toBe("fail");
        expect(ciExpiredResult.details).toContain(
          "Evidence is older than 720 minutes."
        );

        const explicitOverrideResult = checkSubRoutePerformance(tempDir, {
          now: overTwoHoursLater,
          maxAgeMs: 15 * 60 * 1000,
        });
        expect(explicitOverrideResult.status).toBe("fail");
        expect(explicitOverrideResult.details).toContain(
          "Evidence is older than 15 minutes."
        );
      } finally {
        if (previousGithubActions === undefined) {
          delete process.env.GITHUB_ACTIONS;
        } else {
          process.env.GITHUB_ACTIONS = previousGithubActions;
        }
      }
    });
  });

  describe("Full Workspace Health Diagnostic", () => {
    // Runs against a small fixture workspace rather than the repository
    // (#937). A whole-repo run spawned depcruise over every source directory
    // and walked ignored build and benchmark artifacts, so it took ~20s under
    // load and its result depended on what happened to be on disk locally.
    const writeFixture = (relative: string, contents: string) => {
      const file = path.join(tempDir, relative);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, contents);
    };

    const snapshotTree = (dir: string): Record<string, string> => {
      const tree: Record<string, string> = {};
      const walk = (current: string) => {
        for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
          const full = path.join(current, entry.name);
          if (entry.isDirectory()) walk(full);
          else tree[path.relative(dir, full)] = fs.readFileSync(full, "utf-8");
        }
      };
      walk(dir);
      return tree;
    };

    beforeEach(() => {
      writeFixture(
        "package.json",
        JSON.stringify({ name: "doctor-fixture", private: true }, null, 2)
      );
      writeFixture(
        "app/page.tsx",
        'export default function Home() {\n  return <main className="min-h-dvh pt-24">Home</main>;\n}\n'
      );
      writeFixture(
        "__tests__/example.test.ts",
        'import path from "path";\nexport const root = path.resolve(__dirname, "..");\n'
      );
      writeFixture(".env.example", "DATABASE_URL=\n");
    });

    it("runs every check against a workspace and reports a consistent summary", async () => {
      const before = snapshotTree(tempDir);
      const startedAt = performance.now();

      const summary = await runDiagnostics({
        workspaceRoot: tempDir,
        fix: false,
        ci: true,
      });

      // A slow check creeping back in (a spawned tool, a whole-tree walk)
      // shows here when budgets are enforced; the test's timeout is the
      // backstop under load (#2791).
      expectWithinTimingBudget(
        "runDiagnostics on a fixture workspace",
        performance.now() - startedAt,
        5000
      );

      const ids = summary.results.map((result) => result.id);
      expect(summary.results.length).toBeGreaterThan(20);
      expect(new Set(ids).size).toBe(ids.length);
      for (const result of summary.results) {
        expect(result.name.length).toBeGreaterThan(0);
        expect(["pass", "fail", "warn", "fixed"]).toContain(result.status);
      }

      const count = (status: string) =>
        summary.results.filter((result) => result.status === status).length;
      expect(summary.totalPassed).toBe(count("pass"));
      expect(summary.totalFailed).toBe(count("fail"));
      expect(summary.totalWarned).toBe(count("warn"));
      expect(summary.totalFixed).toBe(count("fixed"));
      expect(summary.totalPassed).toBeGreaterThan(0);
      expect(summary.hasFailures).toBe(summary.totalFailed > 0);
      expect(summary.hasWarnings).toBe(summary.totalWarned > 0);

      // Every failing auto-fixable check points at the fix command.
      for (const result of summary.results) {
        if (result.status === "fail" && result.fixable) {
          expect(result.remediation?.command).toBe("npm run doctor:fix");
        }
      }

      // Every failing or warning check names the AGENTS.md section it enforces.
      for (const result of summary.results) {
        if (result.status === "fail" || result.status === "warn") {
          expect(result.message, result.id).toMatch(/AGENTS\.md/);
        }
      }

      // A read-only run never writes to the workspace.
      expect(snapshotTree(tempDir)).toEqual(before);

      expect(() => printDoctorReport(summary, true)).not.toThrow();
    });

    it("prints a report containing failures and fixes", () => {
      const summary = {
        results: [
          {
            id: "fake-check",
            name: "Fake Invariant",
            category: "routes" as const,
            status: "fail" as const,
            message: "Missing mock route",
            details: ["/mock/path"],
          },
        ],
        hasFailures: true,
        hasWarnings: true,
        totalPassed: 0,
        totalFailed: 1,
        totalWarned: 1,
        totalFixed: 1,
        remediations: [],
      };
      expect(() => printDoctorReport(summary, false)).not.toThrow();
    });
  });

  describe("checkSeoSocialIntegrity", () => {
    const title = "A Route Title That Fits Well"; // 28 + 22 template = 50
    const description = "d".repeat(140);

    const writeWorkspace = (
      overrides: {
        title?: string;
        description?: string;
        llms?: string;
        layout?: string;
      } = {}
    ) => {
      fs.mkdirSync(path.join(tempDir, "lib"), { recursive: true });
      fs.mkdirSync(path.join(tempDir, "app"), { recursive: true });
      fs.mkdirSync(path.join(tempDir, "public"), { recursive: true });
      fs.writeFileSync(
        path.join(tempDir, "lib", "seo-metadata.ts"),
        `export const ROUTE_METADATA_CONFIGS = {\n  demo: {\n    title: "${overrides.title ?? title}",\n    description:\n      "${overrides.description ?? description}",\n    path: "/demo",\n  },\n};\n`
      );
      const manifest =
        overrides.llms ?? "- [Demo](https://deruiter.dev/demo): text\n";
      fs.writeFileSync(path.join(tempDir, "public", "llms.txt"), manifest);
      fs.writeFileSync(path.join(tempDir, "public", "llms-full.txt"), manifest);
      fs.writeFileSync(
        path.join(tempDir, "app", "layout.tsx"),
        overrides.layout ??
          'export const viewport = { themeColor: "#090D16", colorScheme: "dark" };\n'
      );
    };

    it("passes when bounds, manifests and theme color hold", () => {
      writeWorkspace();
      expect(checkSeoSocialIntegrity(tempDir).status).toBe("pass");
    });

    it("passes when the workspace has no route metadata", () => {
      expect(checkSeoSocialIntegrity(tempDir).status).toBe("pass");
    });

    it("fails on short or long titles and descriptions", () => {
      writeWorkspace({ title: "Short", description: "d".repeat(161) });
      const result = checkSeoSocialIntegrity(tempDir);
      expect(result.status).toBe("fail");
      expect(result.details?.join("\n")).toMatch(/rendered title is 27/);
      expect(result.details?.join("\n")).toMatch(/description is 161/);
    });

    it("fails on a title that carries the site name", () => {
      writeWorkspace({ title: "Book a Chat With Frederick de Ruiter" });
      expect(checkSeoSocialIntegrity(tempDir).details?.join("\n")).toMatch(
        /repeats the site name/
      );
    });

    it("fails when a route is missing from the llms manifests", () => {
      writeWorkspace({ llms: "- [Other](https://deruiter.dev/other): text\n" });
      expect(checkSeoSocialIntegrity(tempDir).details?.join("\n")).toMatch(
        /\/demo missing from public\/llms\.txt/
      );
    });

    it("fails when the viewport loses the brand theme color", () => {
      writeWorkspace({
        layout: 'export const viewport = { themeColor: "#000" };\n',
      });
      expect(checkSeoSocialIntegrity(tempDir).details?.join("\n")).toMatch(
        /themeColor/
      );
    });
  });
});
