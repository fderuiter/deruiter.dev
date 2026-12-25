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
   * #1769: the old key (`nextjs-<branch>-<lockfile>`) had no source hash, so
   * a branch's first entry was hit exactly on every later push and never
   * refreshed, and nothing wrote the `main` fallback. The key now carries a
   * source hash with a lockfile-scoped prefix fallback; pull requests only
   * restore, and the cache-warm job saves from each main push.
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
    const prefixKey = "nextjs-${{ hashFiles('package-lock.json') }}-";
    const weeklyTrainContent = fs.readFileSync(
      path.join(process.cwd(), ".github/workflows/weekly-train.yml"),
      "utf8"
    );

    const nextSections = content
      .split("- name:")
      .filter((section) =>
        section.includes("path: ${{ github.workspace }}/.next/cache")
      );

    it("restores the webpack cache in the PR build and weekly-train rc-build and saves it only from cache-warm", () => {
      // build: restore; cache-warm: restore + save.
      expect(nextSections.length).toBe(3);
      for (const section of nextSections) {
        expect(section).toContain(`key: ${sourceKey}`);
        expect(section).not.toMatch(/uses: actions\/cache@/);
      }
      expect(weeklyTrainContent).toContain(`key: ${sourceKey}`);
      const saves = nextSections.filter((s) => /actions\/cache\/save@/.test(s));
      expect(saves).toHaveLength(1);
      expect(saves[0]).toContain("Save Next.js Cache");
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

    it("falls back only to a lockfile-scoped prefix", () => {
      const restores = nextSections.filter((s) =>
        /actions\/cache\/restore@/.test(s)
      );
      expect(restores).toHaveLength(2);
      for (const section of restores) {
        const restoreKeys = section
          .match(/restore-keys:\s*\|((?:\n\s{12,}\S.*)+)/)?.[1]
          .trim()
          .split("\n")
          .map((k) => k.trim());
        expect(restoreKeys).toEqual([prefixKey]);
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
   * #1769: cache-warm writes the `main` webpack cache from each main push.
   * It warms nothing else: browsers ship in the Playwright image (#1771).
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

    it("saves the Next.js cache (with VERCEL=1) and refreshes main's ESLint/Prettier incremental cache without browser caching", () => {
      const saves = [...block.matchAll(/uses: actions\/cache\/save@/g)];
      expect(saves).toHaveLength(2);
      expect(block).toMatch(/run: npm run build\n/);
      expect(block).toContain('VERCEL: "1"');
      expect(block).not.toContain("VERCEL_ENV:");
      expect(block).toContain("path: ${{ github.workspace }}/.next/cache");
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

    it("disables setup-node auto-caching on every non-caching step and preserves the cold-miss npm cache fallback", () => {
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
  });
});
