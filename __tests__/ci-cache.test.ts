// @vitest-environment node
import { describe, it, expect } from "vitest";
import crypto from "node:crypto";
import fs from "fs";
import os from "node:os";
import path from "path";
import yaml from "yaml";

describe("CI Workflow Dual Caching and Isolation Suite", () => {
  const workflowPath = path.join(process.cwd(), ".github/workflows/ci.yml");

  it("should have the ci.yml workflow file present", () => {
    expect(fs.existsSync(workflowPath)).toBe(true);
  });

  const content = fs.readFileSync(workflowPath, "utf8");

  const workflowDir = path.join(process.cwd(), ".github/workflows");
  const workflowFiles = fs
    .readdirSync(workflowDir)
    .filter((file) => file.endsWith(".yml") || file.endsWith(".yaml"))
    .sort();

  interface WorkflowStep {
    name?: string;
    uses?: string;
    with?: Record<string, unknown>;
    run?: string;
  }

  interface WorkflowJob {
    needs?: string | string[];
    "runs-on"?: string;
    "timeout-minutes"?: number;
    permissions?: Record<string, string>;
    container?: {
      image?: string;
      options?: string;
    };
    defaults?: {
      run?: {
        shell?: string;
      };
    };
    steps?: WorkflowStep[];
  }

  interface WorkflowDoc {
    jobs?: Record<string, WorkflowJob>;
  }

  const parseWorkflow = (file: string): WorkflowDoc =>
    yaml
      .parseDocument(fs.readFileSync(path.join(workflowDir, file), "utf8"), {
        strict: true,
        uniqueKeys: true,
      })
      .toJS() as WorkflowDoc;

  /**
   * #1771: browser caches never warmed (PR caches are scoped to
   * refs/pull/N/merge, and nothing wrote the `main` fallback), so a new PR's
   * Device Gate downloaded Chromium and WebKit and ran apt, once for 18
   * minutes. The browser jobs now run in the official Playwright image,
   * pinned by digest, so there is no browser cache to key or restore.
   */
  describe("Playwright browsers come from the pinned image (#1771)", () => {
    it.each(workflowFiles)(
      "%s keeps no browser cache and installs no browser",
      (file) => {
        const text = fs.readFileSync(path.join(workflowDir, file), "utf8");
        expect(text).not.toMatch(/ms-playwright/);
        expect(text).not.toMatch(/key:\s*playwright-/);
        expect(text).not.toMatch(/playwright install/);
      }
    );

    it.each(workflowFiles)(
      "%s never restores a cache through an unscoped playwright- prefix",
      (file) => {
        const text = fs.readFileSync(path.join(workflowDir, file), "utf8");
        expect(text).not.toMatch(/^\s+playwright-[a-z-]*\s*$/m);
      }
    );

    it("runs every workflow job that invokes Playwright inside the same pinned image as ci.yml", () => {
      const ciImage = content.match(
        /image: (mcr\.microsoft\.com\/playwright:\S+)/
      )?.[1];
      expect(ciImage).toMatch(/@sha256:[0-9a-f]{64}$/);

      const playwrightJobs: string[] = [];
      for (const file of workflowFiles) {
        const doc = parseWorkflow(file);
        for (const [jobName, job] of Object.entries(doc.jobs ?? {})) {
          const runsPlaywright = (job.steps ?? []).some((step) =>
            /(?:^|\s)(?:playwright\s+test|tsx\s+scripts\/capture-readme-assets\.ts)\b/m.test(
              step.run ?? ""
            )
          );
          if (!runsPlaywright) continue;
          const jobRef = `${file}:${jobName}`;
          playwrightJobs.push(jobRef);
          expect(job.container?.image, jobRef).toBe(ciImage);
          expect(job.container?.options, jobRef).toContain("--user 1001");
          expect(job.container?.options, jobRef).toContain("--ipc=host");
        }
      }

      expect(playwrightJobs).toEqual(
        expect.arrayContaining([
          "weekly-train.yml:rc-browser",
          "synthetic-probes.yml:synthetic-probe-run",
          "readme-maintenance.yml:screenshots",
        ])
      );

      for (const [file, jobName] of [
        ["weekly-train.yml", "rc-browser"],
        ["synthetic-probes.yml", "synthetic-probe-run"],
        ["readme-maintenance.yml", "screenshots"],
      ] as const) {
        const doc = parseWorkflow(file);
        expect(
          doc.jobs?.[jobName]?.defaults?.run?.shell,
          `${file}:${jobName}`
        ).toBe("bash");
      }
    });

    it("splits readme-maintenance.yml screenshots capture from ubuntu-latest PR creation", () => {
      const doc = parseWorkflow("readme-maintenance.yml");
      const screenshots = doc.jobs?.screenshots;
      const screenshotsPr = doc.jobs?.["screenshots-pr"];

      expect(screenshots).toBeDefined();
      expect(screenshots?.permissions).toEqual({ contents: "read" });
      expect(
        (screenshots?.steps ?? []).some(
          (step) => step.uses === "./.github/actions/setup-node-workspace"
        )
      ).toBe(true);
      expect(
        (screenshots?.steps ?? []).some(
          (step) =>
            step.uses?.startsWith("actions/upload-artifact@") &&
            step.with?.name === "readme-assets"
        )
      ).toBe(true);
      expect(
        (screenshots?.steps ?? []).some((step) =>
          (step.run ?? "").includes("scripts/open-bot-pr.sh")
        )
      ).toBe(false);

      expect(screenshotsPr).toBeDefined();
      expect(screenshotsPr?.["runs-on"]).toBe("ubuntu-latest");
      expect(screenshotsPr?.container).toBeUndefined();
      const needs = Array.isArray(screenshotsPr?.needs)
        ? screenshotsPr.needs
        : [screenshotsPr?.needs];
      expect(needs).toContain("screenshots");
      expect(screenshotsPr?.permissions).toEqual({
        contents: "write",
        "pull-requests": "write",
        issues: "write",
      });
      expect(screenshotsPr?.["timeout-minutes"]).toBeGreaterThan(0);

      const prSteps = screenshotsPr?.steps ?? [];
      expect(
        prSteps.some(
          (step) =>
            step.uses?.startsWith("actions/checkout@") &&
            step.with?.["persist-credentials"] === false
        )
      ).toBe(true);
      expect(
        prSteps.some(
          (step) =>
            step.uses?.startsWith("actions/download-artifact@") &&
            step.with?.name === "readme-assets" &&
            step.with?.path === "docs/assets/"
        )
      ).toBe(true);
      expect(
        prSteps.some((step) =>
          step.uses?.startsWith("actions/create-github-app-token@")
        )
      ).toBe(true);
      expect(
        prSteps.some(
          (step) =>
            (step.run ?? "").includes("gh auth setup-git") &&
            (step.run ?? "").includes("scripts/open-bot-pr.sh")
        )
      ).toBe(true);
    });
  });

  /**
   * Production webpack builds disable the persistent filesystem cache
   * (`config.cache = false` in `next.config.ts`) to stay below Vercel's 8 GB
   * memory limit, so workflows must never save or restore `.next/cache`.
   * Build artifacts and release tarballs still exclude `.next/cache` metadata.
   */
  describe("Next.js Build Caching Config", () => {
    const manifest = JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), "config/ci-inputs.generated.json"),
        "utf8"
      )
    ) as {
      build: {
        nextjsHashFiles: string[];
        nextjsCacheKey: string;
        buildScripts: string[];
      };
    };
    const sourceKey = manifest.build.nextjsCacheKey;
    const weeklyTrainContent = fs.readFileSync(
      path.join(process.cwd(), ".github/workflows/weekly-train.yml"),
      "utf8"
    );

    const nextSections = content
      .split("- name:")
      .filter((section) =>
        section.includes("path: ${{ github.workspace }}/.next/cache")
      );

    it("never saves or restores .next/cache in ci.yml or weekly-train.yml while preserving artifact exclusions", () => {
      expect(nextSections).toHaveLength(0);
      expect(content).not.toContain(
        "path: ${{ github.workspace }}/.next/cache"
      );
      expect(content).not.toContain("key: nextjs-");
      expect(content).not.toContain("Save Next.js Cache");
      expect(content).not.toContain("Restore Next.js Cache");
      expect(content).not.toContain("name: Next.js Cache");
      expect(weeklyTrainContent).not.toContain(
        "path: ${{ github.workspace }}/.next/cache"
      );
      expect(weeklyTrainContent).not.toContain("key: nextjs-");
      expect(weeklyTrainContent).not.toContain("name: Next.js Cache");
      expect(content).toContain("!.next/cache/");
      expect(weeklyTrainContent).toContain("!.next/cache/");
      expect(weeklyTrainContent).toContain("--exclude='.next/cache'");
    });

    it("hashes every tracked Next.js build input and build script (0 unhashed build inputs)", async () => {
      const { buildCiInputsManifest, findUnhashedTrackedBuildInputs } =
        await import("../scripts/generate-ci-inputs");
      const liveManifest = buildCiInputsManifest(process.cwd());
      expect(liveManifest.build.nextjsCacheKey).toBe(sourceKey);
      expect(
        findUnhashedTrackedBuildInputs(process.cwd(), liveManifest)
      ).toEqual([]);
      for (const requiredGlob of [
        "app/**",
        "assets/**",
        "components/**",
        "hooks/**",
        "lib/**",
        "prisma/**",
        "public/**",
        "types/**",
        "*.config.*",
        "instrumentation*.ts",
        "openapi.json",
        "package.json",
        "proxy.ts",
        "tsconfig.json",
        "typedoc.json",
        ...liveManifest.build.buildScripts,
      ]) {
        expect(liveManifest.build.nextjsHashFiles).toContain(requiredGlob);
      }
    });

    it("never restores a cache whose key ignores the lockfile", () => {
      expect(content).not.toMatch(/^\s+nextjs-\s*$/m);
      expect(content).not.toMatch(
        /nextjs-\$\{\{\s*github\.(head_ref|ref_name)/
      );
    });
  });

  /**
   * #1769: cache-warm warms `node_modules`, `oss-credits` (via
   * `setup-node-workspace`), and `static-incremental-*` (`.eslintcache` /
   * `.prettiercache`) caches from each main push without running `npm run build`
   * or caching `.next/cache`. Browsers ship in the Playwright image (#1771).
   */
  describe("cache-warm (#1769)", () => {
    const lines = content.split("\n");
    const start = lines.findIndex((line) => line === "  cache-warm:");
    const end = lines.findIndex(
      (line, index) => index > start && /^ {2}[a-z][a-z0-9-]*:$/.test(line)
    );
    const block = lines
      .slice(start, end === -1 ? lines.length : end)
      .join("\n");

    it("runs only on a push to main", () => {
      expect(start).toBeGreaterThan(-1);
      expect(block).toMatch(
        /if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'/
      );
    });

    it("warms setup-node-workspace and main's ESLint/Prettier incremental cache without running npm run build or caching .next/cache", () => {
      const saves = [...block.matchAll(/uses: actions\/cache\/save@/g)];
      expect(saves).toHaveLength(1);
      expect(block).toContain("uses: ./.github/actions/setup-node-workspace");
      expect(block).not.toContain("npm run build");
      expect(block).not.toContain('VERCEL: "1"');
      expect(block).not.toContain(".next/cache");
      expect(block).toContain(".eslintcache");
      expect(block).toContain(".prettiercache");
    });
  });

  describe("Synthetic Probes Workflow (#1771)", () => {
    const syntheticWorkflowPath = path.join(
      process.cwd(),
      ".github/workflows/synthetic-probes.yml"
    );

    it("should have the synthetic-probes.yml workflow file present", () => {
      expect(fs.existsSync(syntheticWorkflowPath)).toBe(true);
    });

    it("runs the probes in the same pinned Playwright image as ci.yml", () => {
      const syntheticContent = fs.readFileSync(syntheticWorkflowPath, "utf8");
      const image = /image: (mcr\.microsoft\.com\/playwright:\S+)/;
      const ciImage = content.match(image)?.[1];
      expect(ciImage).toMatch(/@sha256:[0-9a-f]{64}$/);
      expect(syntheticContent.match(image)?.[1]).toBe(ciImage);
      expect(syntheticContent.indexOf("container:")).toBeLessThan(
        syntheticContent.indexOf("playwright test")
      );
    });
  });

  describe("Static Incremental Lint & Format Caching Config", () => {
    const staticSections = content
      .split("- name:")
      .filter(
        (section) =>
          section.includes("path: |") &&
          section.includes(".eslintcache") &&
          section.includes(".prettiercache")
      );
    const expectedHashExpr =
      "hashFiles('package-lock.json', 'eslint.config.mjs', '.prettierrc', '.prettierignore')";
    const expectedKey = `key: static-incremental-\${{ ${expectedHashExpr} }}-\${{ github.sha }}`;
    const expectedRestorePrefix = `static-incremental-\${{ ${expectedHashExpr} }}-`;

    it("restores lint/prettier caches on PRs (docs-gate and static-gate) and saves only from main pushes (cache-warm)", () => {
      // docs-gate: restore; static-gate: restore; cache-warm: restore + save.
      expect(staticSections).toHaveLength(4);
      const restores = staticSections.filter((s) =>
        /uses: actions\/cache\/restore@[0-9a-f]{40}/.test(s)
      );
      const saves = staticSections.filter((s) =>
        /uses: actions\/cache\/save@[0-9a-f]{40}/.test(s)
      );
      expect(restores).toHaveLength(3);
      expect(saves).toHaveLength(1);
      expect(restores[0]).toContain(
        "if: github.event_name != 'workflow_dispatch'"
      );
      expect(restores[1]).toContain(
        "if: github.event_name != 'workflow_dispatch'"
      );
      expect(saves[0]).toContain(
        "if: github.event_name == 'push' && github.ref == 'refs/heads/main'"
      );
    });

    it("hashes lockfile alongside eslint and prettier configs in every static-incremental key and restore-keys prefix", () => {
      expect(staticSections).toHaveLength(4);
      for (const section of staticSections) {
        expect(section).toContain(expectedKey);
      }
      const restores = staticSections.filter((s) =>
        /uses: actions\/cache\/restore@[0-9a-f]{40}/.test(s)
      );
      expect(restores).toHaveLength(3);
      for (const section of restores) {
        expect(section).toMatch(
          /restore-keys:\s*\|\n\s+static-incremental-\$\{\{ hashFiles\('package-lock\.json', 'eslint\.config\.mjs', '\.prettierrc', '\.prettierignore'\) \}\}-/
        );
        expect(section).toContain(expectedRestorePrefix);
      }
    });
  });

  describe("Restore-Only Pull Request Caching", () => {
    const workflowDir = path.join(process.cwd(), ".github/workflows");
    const workflowFiles = fs
      .readdirSync(workflowDir)
      .filter((file) => file.endsWith(".yml") || file.endsWith(".yaml"));

    it.each(workflowFiles)(
      "%s never uses combined actions/cache@ (all custom caches split restore from main-only save)",
      (file) => {
        const text = fs.readFileSync(path.join(workflowDir, file), "utf8");
        expect(text).not.toMatch(/uses:\s*actions\/cache@/);
      }
    );
  });

  describe("Shared setup-node-workspace composite action", () => {
    const actionPath = path.join(
      process.cwd(),
      ".github/actions/setup-node-workspace/action.yml"
    );

    interface CompositeStep {
      name?: string;
      id?: string;
      if?: string;
      uses?: string;
      with?: Record<string, unknown>;
      env?: Record<string, string>;
      run?: string;
    }

    interface CompositeActionDoc {
      inputs?: Record<string, unknown>;
      runs?: {
        using?: string;
        steps?: CompositeStep[];
      };
    }

    const parseCompositeAction = (): CompositeActionDoc =>
      yaml
        .parseDocument(fs.readFileSync(actionPath, "utf8"), {
          strict: true,
          uniqueKeys: true,
        })
        .toJS() as CompositeActionDoc;

    /**
     * Minimal faithful evaluator for GitHub Actions `hashFiles(...)` patterns
     * used in `.github/actions/setup-node-workspace/action.yml`.
     */
    const expandHashFilesPatterns = (
      rootDir: string,
      patterns: string[]
    ): string[] => {
      const matched = new Set<string>();
      const walk = (dir: string, relPrefix: string) => {
        if (!fs.existsSync(dir)) return;
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            walk(full, rel);
          } else if (entry.isFile()) {
            for (const pattern of patterns) {
              const regex = new RegExp(
                "^" +
                  pattern
                    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
                    .replace(/\*\*\//g, "(?:.+/)?")
                    .replace(/\*/g, "[^/]*") +
                  "$"
              );
              if (regex.test(rel)) {
                matched.add(rel);
              }
            }
          }
        }
      };
      walk(rootDir, "");
      return [...matched].sort();
    };

    const computeHashFiles = (rootDir: string, patterns: string[]): string => {
      const files = expandHashFilesPatterns(rootDir, patterns);
      const combined = crypto.createHash("sha256");
      for (const rel of files) {
        const fileHash = crypto
          .createHash("sha256")
          .update(fs.readFileSync(path.join(rootDir, rel)))
          .digest();
        combined.update(fileHash);
      }
      return combined.digest("hex");
    };

    const extractHashFilesPatterns = (keyExpr: string): string[] => {
      const match = keyExpr.match(/hashFiles\(([^)]+)\)/);
      expect(
        match,
        `expected hashFiles(...) in key: ${keyExpr}`
      ).not.toBeNull();
      return [...match![1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    };

    it("namespaces node_modules cache by OS, architecture, resolved Node version/ABI, and lockfile hash", () => {
      expect(fs.existsSync(actionPath)).toBe(true);
      const doc = parseCompositeAction();
      const steps = doc.runs?.steps ?? [];

      expect(doc.inputs).toHaveProperty("node-version");
      expect(doc.inputs).toHaveProperty("install-mode");
      expect(doc.inputs).toHaveProperty("cache-oss-credits");

      const setupNodeIdx = steps.findIndex((s) =>
        s.uses?.startsWith("actions/setup-node@")
      );
      const runtimeIdx = steps.findIndex((s) => s.id === "node-runtime");
      const nodeModulesIdx = steps.findIndex(
        (s) => s.id === "node-modules-cache"
      );

      expect(setupNodeIdx).toBeGreaterThanOrEqual(0);
      expect(runtimeIdx).toBeGreaterThan(setupNodeIdx);
      expect(nodeModulesIdx).toBeGreaterThan(runtimeIdx);

      const runtimeStep = steps[runtimeIdx];
      expect(runtimeStep.run).toContain("process.version");
      expect(runtimeStep.run).toContain("process.versions.modules");

      const cacheKey = String(steps[nodeModulesIdx].with?.key ?? "");
      expect(cacheKey).toContain("${{ runner.os }}");
      expect(cacheKey).toContain("${{ runner.arch }}");
      expect(cacheKey).toContain("${{ steps.node-runtime.outputs.version }}");
      expect(cacheKey).toContain("${{ steps.node-runtime.outputs.abi }}");
      expect(cacheKey).toContain("${{ hashFiles('package-lock.json') }}");
    });

    it("preserves repository and allowlisted tool lifecycle setup across cold and warm installs", () => {
      const doc = parseCompositeAction();
      const steps = doc.runs?.steps ?? [];

      const installStep = steps.find(
        (s) => s.name === "Install Dependencies (Cache Miss Fallback)"
      );
      expect(installStep).toBeDefined();
      expect(installStep?.run?.trim()).toBe("npm ci");
      expect(installStep?.run).not.toContain("--ignore-scripts");
      expect(installStep?.env?.SKIP_OSS_CREDITS).toBe("1");

      const warmPolicyStep = steps.find(
        (s) => s.name === "Verify Repository Install Policy (Warm Cache Hit)"
      );
      expect(warmPolicyStep).toBeDefined();
      expect(warmPolicyStep?.if).toContain(
        "steps.node-modules-cache.outputs.cache-hit == 'true'"
      );
      expect(warmPolicyStep?.run?.trim()).toBe("node scripts/enforce-npm.js");

      const generateStep = steps.find(
        (s) => s.name === "Generate Prisma Client and Design Theme"
      );
      expect(generateStep).toBeDefined();
      expect(generateStep?.run).toContain("npx --no-install prisma generate");
      expect(generateStep?.run).toContain(
        "npx --no-install tsx scripts/generate-theme.ts"
      );
    });

    it("keys OSS credits cache on all generator sources without generated outputs or a broad restore prefix, and forces regeneration on source edits", () => {
      const doc = parseCompositeAction();
      const steps = doc.runs?.steps ?? [];

      const ossCacheStep = steps.find((s) => s.id === "oss-credits-cache");
      const ossGenerateStep = steps.find(
        (s) => s.name === "Generate OSS Credits"
      );
      expect(ossCacheStep).toBeDefined();
      expect(ossGenerateStep).toBeDefined();

      // No broad restore-keys fallback prefix that could restore stale facts on generator edits.
      expect(ossCacheStep?.with?.["restore-keys"]).toBeUndefined();

      const cachePaths = String(ossCacheStep?.with?.path ?? "");
      const generatedOutputs = [
        "lib/oss-credits/internal/credits.generated.json",
        "lib/oss-credits/internal/registry-facts.generated.json",
        "public/third-party-notices.txt",
      ];
      for (const output of generatedOutputs) {
        expect(cachePaths).toContain(output);
      }

      expect(ossGenerateStep?.if).toContain(
        "steps.oss-credits-cache.outputs.cache-hit != 'true'"
      );
      expect(ossGenerateStep?.run?.trim()).toBe(
        "npx --no-install tsx scripts/oss-credits.ts"
      );

      const patterns = extractHashFilesPatterns(
        String(ossCacheStep?.with?.key ?? "")
      );

      // Copy real repository inputs into an isolated temp workspace to simulate cache keying.
      const tempRoot = fs.mkdtempSync(
        path.join(os.tmpdir(), "oss-credits-cache-key-")
      );
      try {
        const generatorSourceFiles = [
          "package.json",
          "package-lock.json",
          "scripts/oss-credits.ts",
          "scripts/oss-credits-fetch.ts",
          "lib/oss-credits/index.ts",
          "lib/oss-credits/presets.ts",
          "lib/oss-credits/types.ts",
          "lib/oss-credits/internal/build.ts",
          "lib/oss-credits/internal/facts.ts",
          "lib/oss-credits/internal/notices.ts",
          "lib/oss-credits/internal/urls.ts",
          "lib/clinical-standards/profile.ts",
        ];

        for (const rel of generatorSourceFiles) {
          const dest = path.join(tempRoot, rel);
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.copyFileSync(path.join(process.cwd(), rel), dest);
        }

        const matchedFiles = expandHashFilesPatterns(tempRoot, patterns);
        for (const rel of generatorSourceFiles) {
          expect(
            matchedFiles,
            `${rel} must be included in OSS credits cache hashFiles(...)`
          ).toContain(rel);
        }

        const baselineHash = computeHashFiles(tempRoot, patterns);

        // Generated outputs must never influence the cache input hash.
        for (const output of generatedOutputs) {
          const outFile = path.join(tempRoot, output);
          fs.mkdirSync(path.dirname(outFile), { recursive: true });
          fs.writeFileSync(outFile, "generated-content-v1\n");
        }
        expect(computeHashFiles(tempRoot, patterns)).toBe(baselineHash);

        for (const output of generatedOutputs) {
          fs.writeFileSync(
            path.join(tempRoot, output),
            "generated-content-v2-mutated\n"
          );
        }
        expect(computeHashFiles(tempRoot, patterns)).toBe(baselineHash);

        // Editing any generator source file must change the cache key (forcing regeneration).
        for (const sourceRel of [
          "scripts/oss-credits.ts",
          "scripts/oss-credits-fetch.ts",
          "lib/oss-credits/presets.ts",
          "lib/oss-credits/internal/build.ts",
          "lib/oss-credits/internal/facts.ts",
          "lib/oss-credits/internal/notices.ts",
          "lib/oss-credits/internal/urls.ts",
          "lib/clinical-standards/profile.ts",
        ]) {
          const filePath = path.join(tempRoot, sourceRel);
          const original = fs.readFileSync(filePath, "utf8");
          fs.writeFileSync(
            filePath,
            `${original}\n// cache-invalidation-test\n`
          );
          const mutatedHash = computeHashFiles(tempRoot, patterns);
          expect(
            mutatedHash,
            `editing ${sourceRel} must invalidate the oss-credits cache key and force regeneration`
          ).not.toBe(baselineHash);
          fs.writeFileSync(filePath, original);
        }
      } finally {
        fs.rmSync(tempRoot, { recursive: true, force: true });
      }
    });

    it.each(workflowFiles)(
      "%s never runs bare npm ci outside setup-node-workspace",
      (file) => {
        const doc = parseWorkflow(file);
        for (const [jobName, job] of Object.entries(doc.jobs ?? {})) {
          for (const step of job.steps ?? []) {
            expect(
              step.run ?? "",
              `${file}:${jobName} (${step.name ?? "unnamed step"})`
            ).not.toMatch(/(?:^|[\s;&|])npm\s+ci(?:\s|$)/m);
          }
        }
      }
    );

    it("standardizes all Node dependency-installing jobs across workflows on setup-node-workspace", () => {
      let totalWorkspaceUsages = 0;
      const directSetupNodeJobs: string[] = [];
      const workflowsWithWorkspace = new Set<string>();

      for (const file of workflowFiles) {
        const doc = parseWorkflow(file);
        for (const [jobName, job] of Object.entries(doc.jobs ?? {})) {
          const steps = job.steps ?? [];
          const usesWorkspace = steps.some(
            (step) => step.uses === "./.github/actions/setup-node-workspace"
          );
          const usesDirectSetupNode = steps.some((step) =>
            step.uses?.startsWith("actions/setup-node@")
          );
          if (usesWorkspace) {
            totalWorkspaceUsages += 1;
            workflowsWithWorkspace.add(file);
            expect(
              usesDirectSetupNode,
              `${file}:${jobName} must not duplicate actions/setup-node alongside setup-node-workspace`
            ).toBe(false);
          } else if (usesDirectSetupNode) {
            directSetupNodeJobs.push(`${file}:${jobName}`);
          }
        }
      }

      expect(totalWorkspaceUsages).toBe(29);
      expect([...workflowsWithWorkspace].sort()).toEqual(
        [
          "cdisc-library-sync.yml",
          "ci.yml",
          "dsql-load.yml",
          "mutation-weekly.yml",
          "readme-maintenance.yml",
          "scheduled-security-audit.yml",
          "standards-watch.yml",
          "study-data-core.yml",
          "synthetic-probes.yml",
          "weekly-train.yml",
        ].sort()
      );
      expect(directSetupNodeJobs.sort()).toEqual([
        "ci.yml:changes",
        "ci.yml:merge-gate",
        "weekly-train.yml:gate",
      ]);
    });

    it("removes duplicate prisma generate and generate-theme steps from weekly-train.yml jobs using setup-node-workspace", () => {
      const doc = parseWorkflow("weekly-train.yml");
      for (const jobName of ["rc-build", "rc-browser", "rc-browser-report"]) {
        const steps = doc.jobs?.[jobName]?.steps ?? [];
        expect(
          steps.some(
            (step) => step.uses === "./.github/actions/setup-node-workspace"
          ),
          `weekly-train.yml:${jobName}`
        ).toBe(true);
        for (const step of steps) {
          expect(
            step.run ?? "",
            `weekly-train.yml:${jobName} (${step.name ?? "unnamed step"})`
          ).not.toMatch(/prisma generate|scripts\/generate-theme\.ts/);
        }
      }
    });

    it("disables setup-node auto-caching on every non-caching step and preserves the cold-miss npm cache fallback on main only", () => {
      const compositeDoc = parseCompositeAction();
      const compositeSteps = compositeDoc.runs?.steps ?? [];

      const fallbackStep = compositeSteps.find(
        (step) => step.name === "Setup Node.js (npm Cache Fallback)"
      );
      expect(fallbackStep).toBeDefined();
      expect(fallbackStep?.uses?.startsWith("actions/setup-node@")).toBe(true);
      expect(fallbackStep?.with?.cache).toBe("npm");
      expect(fallbackStep?.with?.["cache-dependency-path"]).toBe(
        "package-lock.json"
      );
      expect(fallbackStep?.if).toContain("github.ref == 'refs/heads/main'");
      expect(fallbackStep?.if).toContain(
        "steps.node-modules-cache.outputs.cache-hit != 'true'"
      );

      let nonCachingSetupNodeSteps = 0;

      for (const step of compositeSteps) {
        if (!step.uses?.startsWith("actions/setup-node@")) continue;
        if (step.with?.cache === "npm") continue;
        nonCachingSetupNodeSteps += 1;
        expect(
          step.with?.["package-manager-cache"],
          `setup-node-workspace/action.yml (${step.name ?? "unnamed step"}) must set package-manager-cache: false`
        ).toBe(false);
      }

      for (const file of workflowFiles) {
        const doc = parseWorkflow(file);
        for (const [jobName, job] of Object.entries(doc.jobs ?? {})) {
          for (const step of job.steps ?? []) {
            if (!step.uses?.startsWith("actions/setup-node@")) continue;
            if (step.with?.cache === "npm") continue;
            nonCachingSetupNodeSteps += 1;
            expect(
              step.with?.["package-manager-cache"],
              `${file}:${jobName} (${step.name ?? "unnamed step"}) must set package-manager-cache: false`
            ).toBe(false);
          }
        }
      }

      expect(nonCachingSetupNodeSteps).toBeGreaterThanOrEqual(4);
    });

    it("splits node_modules and OSS credits caches into restore on all refs and main-only save on miss", () => {
      const actionRaw = fs.readFileSync(actionPath, "utf8");
      expect(actionRaw).not.toMatch(/uses:\s*actions\/cache@/);

      const doc = parseCompositeAction();
      const steps = doc.runs?.steps ?? [];

      const expectedCacheSha = "55cc8345863c7cc4c66a329aec7e433d2d1c52a9";
      const expectedSetupNodeSha = "8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce";

      const restoreNodeModulesIdx = steps.findIndex(
        (s) => s.id === "node-modules-cache"
      );
      const installIdx = steps.findIndex(
        (s) => s.name === "Install Dependencies (Cache Miss Fallback)"
      );
      const saveNodeModulesIdx = steps.findIndex(
        (s) => s.name === "Save node_modules Cache"
      );

      expect(restoreNodeModulesIdx).toBeGreaterThan(-1);
      expect(installIdx).toBeGreaterThan(restoreNodeModulesIdx);
      expect(saveNodeModulesIdx).toBeGreaterThan(installIdx);

      const restoreNodeModules = steps[restoreNodeModulesIdx];
      const saveNodeModules = steps[saveNodeModulesIdx];
      expect(restoreNodeModules.uses).toBe(
        `actions/cache/restore@${expectedCacheSha}`
      );
      expect(restoreNodeModules.if).not.toContain("refs/heads/main");
      expect(saveNodeModules.uses).toBe(
        `actions/cache/save@${expectedCacheSha}`
      );
      expect(saveNodeModules.if).toContain("inputs.install-mode == 'full'");
      expect(saveNodeModules.if).toContain("github.ref == 'refs/heads/main'");
      expect(saveNodeModules.if).toContain(
        "steps.node-modules-cache.outputs.cache-hit != 'true'"
      );
      expect(saveNodeModules.with?.path).toBe(restoreNodeModules.with?.path);
      expect(saveNodeModules.with?.key).toBe(restoreNodeModules.with?.key);

      const restoreOssIdx = steps.findIndex(
        (s) => s.id === "oss-credits-cache"
      );
      const generateOssIdx = steps.findIndex(
        (s) => s.name === "Generate OSS Credits"
      );
      const saveOssIdx = steps.findIndex(
        (s) => s.name === "Save OSS Credits Cache"
      );

      expect(restoreOssIdx).toBeGreaterThan(-1);
      expect(generateOssIdx).toBeGreaterThan(restoreOssIdx);
      expect(saveOssIdx).toBeGreaterThan(generateOssIdx);

      const restoreOss = steps[restoreOssIdx];
      const saveOss = steps[saveOssIdx];
      expect(restoreOss.uses).toBe(`actions/cache/restore@${expectedCacheSha}`);
      expect(restoreOss.if).not.toContain("refs/heads/main");
      expect(saveOss.uses).toBe(`actions/cache/save@${expectedCacheSha}`);
      expect(saveOss.if).toContain("inputs.install-mode == 'full'");
      expect(saveOss.if).toContain("inputs.cache-oss-credits == 'true'");
      expect(saveOss.if).toContain("github.ref == 'refs/heads/main'");
      expect(saveOss.if).toContain(
        "steps.oss-credits-cache.outputs.cache-hit != 'true'"
      );
      expect(saveOss.with?.path).toBe(restoreOss.with?.path);
      expect(saveOss.with?.key).toBe(restoreOss.with?.key);

      const setupNodeSteps = steps.filter((s) =>
        s.uses?.startsWith("actions/setup-node@")
      );
      expect(setupNodeSteps.length).toBeGreaterThanOrEqual(2);
      for (const step of setupNodeSteps) {
        expect(step.uses).toBe(`actions/setup-node@${expectedSetupNodeSha}`);
      }
    });
  });

  describe("Prune Closed PR Caches Workflow", () => {
    const pruneWorkflowPath = path.join(
      process.cwd(),
      ".github/workflows/prune-closed-pr-caches.yml"
    );

    interface PruneWorkflowDoc {
      name?: string;
      on?: {
        pull_request?: {
          types?: string[];
        };
        schedule?: Array<{ cron?: string }>;
        workflow_dispatch?: unknown;
      };
      permissions?: Record<string, string>;
      concurrency?: {
        group?: string;
        "cancel-in-progress"?: boolean | string;
      };
      jobs?: Record<
        string,
        WorkflowJob & {
          env?: Record<string, string>;
        }
      >;
    }

    const parsePruneWorkflow = (): PruneWorkflowDoc =>
      yaml
        .parseDocument(fs.readFileSync(pruneWorkflowPath, "utf8"), {
          strict: true,
          uniqueKeys: true,
        })
        .toJS() as PruneWorkflowDoc;

    it("triggers on pull_request close, daily schedule, and workflow_dispatch", () => {
      expect(fs.existsSync(pruneWorkflowPath)).toBe(true);
      const doc = parsePruneWorkflow();
      expect(doc.on?.pull_request?.types).toEqual(["closed"]);
      expect(Array.isArray(doc.on?.schedule)).toBe(true);
      expect(doc.on?.schedule?.length).toBeGreaterThan(0);
      expect(doc.on?.schedule?.[0]?.cron).toMatch(/^\d+\s+\d+\s+\*\s+\*\s+\*$/);
      expect(doc.on && "workflow_dispatch" in doc.on).toBe(true);
    });

    it("enforces least-privilege permissions, ubuntu-slim runner, explicit timeout, and zero third-party actions", () => {
      const doc = parsePruneWorkflow();
      expect(doc.permissions).toEqual({});

      const jobEntries = Object.entries(doc.jobs ?? {});
      expect(jobEntries).toHaveLength(1);
      const [, job] = jobEntries[0];

      expect(job["runs-on"]).toBe("ubuntu-slim");
      expect(job["timeout-minutes"]).toBeGreaterThan(0);
      expect(job["timeout-minutes"]).toBeLessThanOrEqual(10);
      expect(job.permissions).toEqual({
        actions: "write",
        "pull-requests": "read",
      });

      const steps = job.steps ?? [];
      expect(steps.length).toBeGreaterThan(0);
      for (const step of steps) {
        expect(step.uses).toBeUndefined();
      }
    });

    it("binds event fields and tokens via env:, validates PR_NUMBER, avoids ${{ }} in run:, and handles 403/404 cleanly", () => {
      const doc = parsePruneWorkflow();
      const [, job] = Object.entries(doc.jobs ?? {})[0];

      expect(job.env?.GH_TOKEN).toBe("${{ github.token }}");
      expect(job.env?.REPO).toBe("${{ github.repository }}");
      expect(job.env?.EVENT_NAME).toBe("${{ github.event_name }}");
      expect(job.env?.PR_NUMBER).toBe(
        "${{ github.event.pull_request.number }}"
      );

      const runScript = (job.steps ?? [])
        .map((step) => step.run ?? "")
        .join("\n");
      expect(runScript).not.toContain("${{");
      expect(runScript).toContain("^[0-9]+$");
      expect(runScript).toContain("refs/pull/${PR_NUMBER}/merge");
      expect(runScript).toContain("^refs/pull/[0-9]+/merge$");
      expect(runScript).toContain("gh api");
      expect(runScript).toContain("HTTP 403");
      expect(runScript).toContain("HTTP 404");
      expect(runScript).toContain("::notice::");
    });

    it("isolates schedule, workflow_dispatch, and pull_request concurrency groups", () => {
      const doc = parsePruneWorkflow();
      const group = doc.concurrency?.group ?? "";
      expect(group).toContain("github.event_name == 'workflow_dispatch'");
      expect(group).toContain("github.run_id");
      expect(group).toContain("github.event_name == 'schedule'");
      expect(group).toContain("github.ref");
      expect(group).toContain("github.event.pull_request.number");
      expect(doc.concurrency?.["cancel-in-progress"]).toBe(false);
    });
  });
});
