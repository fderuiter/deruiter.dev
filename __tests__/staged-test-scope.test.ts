// @vitest-environment node
import { describe, it, expect } from "vitest";
import path from "path";
import fs from "node:fs";
import os from "node:os";
import { execFileSync } from "node:child_process";
import {
  CI_ONLY_TESTS,
  NON_IMPORTABLE_COVERAGE,
  getStagedTestableFiles,
  resolveNonImportableTests,
  stagedVitestArgs,
} from "../scripts/test-staged";

const workspaceRoot = path.resolve(__dirname, "..");

/**
 * `vitest related` resolves tests through the module graph, so a file nothing
 * imports selects nothing. `scripts/build.js` runs on every build and had zero
 * commit-time coverage as a result.
 */
describe("Pre-commit test scope for non-importable paths", () => {
  it("selects the build suite when the build script is staged", () => {
    const selected = resolveNonImportableTests(workspaceRoot, [
      "scripts/build.js",
    ]);
    expect(selected).toContain("__tests__/build.test.ts");
  });

  it("covers the other build-adjacent scripts suites", () => {
    const selected = resolveNonImportableTests(workspaceRoot, [
      "scripts/build.js",
    ]);
    expect(selected).toContain("__tests__/build-script-env-loading.test.ts");
    expect(selected).toContain("__tests__/build-data-source-integrity.test.ts");
  });

  it("selects hook and shell lint coverage when a husky hook is staged", () => {
    const selected = resolveNonImportableTests(workspaceRoot, [
      ".husky/pre-push",
    ]);
    expect(selected).toEqual([
      "__tests__/ci-gate-ordering.test.ts",
      "__tests__/dx-commit-wizard.test.ts",
      "__tests__/git-guardrail.test.ts",
      "__tests__/husky-hook-wiring.test.ts",
      "__tests__/lint-shell.test.ts",
    ]);
    expect(selected).toHaveLength(5);
    expect(selected).toEqual(Array.from(new Set(selected)));
    expect(selected.length).toBeLessThan(40);
  });

  it("selects shell lint and guardrail coverage when Claude hooks are staged", () => {
    const expectedClaudeHookSuites = [
      "__tests__/git-guardrail.test.ts",
      "__tests__/lint-shell.test.ts",
    ];

    for (const stagedPath of [
      ".claude/hooks/block-dangerous-git.sh",
      ".claude/hooks/session-start.sh",
    ]) {
      const selected = resolveNonImportableTests(workspaceRoot, [stagedPath]);
      expect(selected).toEqual(expectedClaudeHookSuites);
      expect(selected.length).toBeLessThan(40);
    }

    const combined = resolveNonImportableTests(workspaceRoot, [
      ".claude/hooks/block-dangerous-git.sh",
      ".claude/hooks/session-start.sh",
      ".husky/pre-push",
    ]);
    expect(combined).toEqual(Array.from(new Set(combined)));
    expect(combined).toHaveLength(5);
    expect(combined.length).toBeLessThan(40);
  });

  it("selects shell lint coverage for shell scripts without expanding non-shell scripts", () => {
    const scriptsBase = resolveNonImportableTests(workspaceRoot, [
      "scripts/build.js",
    ]);
    expect(scriptsBase).not.toContain("__tests__/lint-shell.test.ts");
    expect(scriptsBase.length).toBeLessThan(40);

    const shellSelected = resolveNonImportableTests(workspaceRoot, [
      "scripts/setup.sh",
    ]);
    expect(shellSelected).toEqual(Array.from(new Set(shellSelected)));
    expect(shellSelected).toEqual(
      Array.from(
        new Set([...scriptsBase, "__tests__/lint-shell.test.ts"])
      ).sort()
    );
    expect(shellSelected).toContain("__tests__/lint-shell.test.ts");
    expect(shellSelected.length).toBeLessThan(40);
  });

  it("selects bounded agent doc suites when docs/agents files are staged", () => {
    const selected = resolveNonImportableTests(workspaceRoot, [
      "docs/agents/writing.md",
    ]);
    expect(selected).toContain("__tests__/agents-rule-index.test.ts");
    expect(selected.length).toBeLessThan(40);
  });

  it("selects config coverage when root configuration is staged", () => {
    const selected = resolveNonImportableTests(workspaceRoot, ["package.json"]);
    expect(selected.length).toBeGreaterThan(0);
  });

  it("selects all 16 workflow contract suites and 13 action contract suites when GitHub workflows or actions are staged", () => {
    const expectedWorkflowSuites = [
      "__tests__/ci-action-pinning.test.ts",
      "__tests__/ci-cache.test.ts",
      "__tests__/ci-cancel-closed-pr.test.ts",
      "__tests__/ci-execution-policy.test.ts",
      "__tests__/ci-gate-ordering.test.ts",
      "__tests__/ci-input-parity.test.ts",
      "__tests__/ci-run-policy.test.ts",
      "__tests__/ci-service-isolation.test.ts",
      "__tests__/ci-support-scripts.test.ts",
      "__tests__/ci-toolchain-pinning.test.ts",
      "__tests__/coverage-file-floors.test.ts",
      "__tests__/deploy-config.test.ts",
      "__tests__/issue-hygiene-workflow.test.ts",
      "__tests__/neon-backup-workflow.test.ts",
      "__tests__/public-repository-readiness.test.ts",
      "__tests__/standards-bom.test.ts",
    ];
    const expectedActionSuites = [
      "__tests__/ci-action-pinning.test.ts",
      "__tests__/ci-cache.test.ts",
      "__tests__/ci-cancel-closed-pr.test.ts",
      "__tests__/ci-execution-policy.test.ts",
      "__tests__/ci-gate-ordering.test.ts",
      "__tests__/ci-input-parity.test.ts",
      "__tests__/ci-run-policy.test.ts",
      "__tests__/ci-service-isolation.test.ts",
      "__tests__/ci-support-scripts.test.ts",
      "__tests__/ci-toolchain-pinning.test.ts",
      "__tests__/issue-hygiene-workflow.test.ts",
      "__tests__/lint-shell.test.ts",
      "__tests__/neon-backup-workflow.test.ts",
    ];

    const workflowSelected = resolveNonImportableTests(workspaceRoot, [
      ".github/workflows/ci.yml",
    ]);
    expect(workflowSelected).toEqual(expectedWorkflowSuites);
    expect(workflowSelected).toHaveLength(16);
    expect(workflowSelected).not.toContain(
      "__tests__/setup-provider-workflow.test.ts"
    );
    expect(workflowSelected.length).toBeLessThan(40);

    const actionSelected = resolveNonImportableTests(workspaceRoot, [
      ".github/actions/setup-node-workspace/action.yml",
    ]);
    expect(actionSelected).toEqual(expectedActionSuites);
    expect(actionSelected).toHaveLength(13);
    expect(actionSelected).not.toContain(
      "__tests__/setup-provider-workflow.test.ts"
    );
    expect(actionSelected.length).toBeLessThan(40);
  });

  it("selects CI input contract suites when config/ci-inputs.generated.json is staged and deduplicates with workflow paths", () => {
    const selected = resolveNonImportableTests(workspaceRoot, [
      "config/ci-inputs.generated.json",
    ]);
    expect(selected).toEqual([
      "__tests__/ci-cache.test.ts",
      "__tests__/ci-input-parity.test.ts",
      "__tests__/ci-run-policy.test.ts",
    ]);
    expect(selected).not.toContain("__tests__/setup-provider-workflow.test.ts");

    const combined = resolveNonImportableTests(workspaceRoot, [
      ".github/workflows/ci.yml",
      "config/ci-inputs.generated.json",
    ]);
    expect(combined).toEqual(Array.from(new Set(combined)));
    expect(combined).toHaveLength(16);
    expect(combined).not.toContain("__tests__/setup-provider-workflow.test.ts");
    expect(combined.length).toBeLessThan(40);
  });

  it("selects toolchain pinning coverage when package-lock.json is staged and deduplicates with workflows", () => {
    const selected = resolveNonImportableTests(workspaceRoot, [
      "package-lock.json",
    ]);
    expect(selected).toEqual(["__tests__/ci-toolchain-pinning.test.ts"]);
    expect(selected.length).toBeLessThan(40);

    const combined = resolveNonImportableTests(workspaceRoot, [
      "package-lock.json",
      ".github/workflows/ci.yml",
    ]);
    expect(combined).toEqual(Array.from(new Set(combined)));
    expect(combined).toHaveLength(16);
    expect(combined.length).toBeLessThan(40);
  });

  it("selects dependency-cruiser boundary coverage when .dependency-cruiser.cjs is staged", () => {
    const selected = resolveNonImportableTests(workspaceRoot, [
      ".dependency-cruiser.cjs",
    ]);
    expect(selected).toEqual([
      "__tests__/dependency-cruiser-boundaries.test.ts",
    ]);
    expect(selected).toEqual(Array.from(new Set(selected)));
    expect(selected.length).toBeLessThan(40);
  });

  it("selects mutation and Vitest ESM suites for Stryker configs and runner without duplicates", () => {
    const expectedStrykerSuites = [
      "__tests__/mutation-gate-wiring.test.ts",
      "__tests__/vitest-config-esm.test.ts",
    ];

    for (const stagedPath of [
      "config/stryker/stryker.config.mjs",
      "config/stryker/vitest.stryker.config.mts",
    ]) {
      const selected = resolveNonImportableTests(workspaceRoot, [stagedPath]);
      expect(selected).toEqual(expectedStrykerSuites);
      expect(selected.length).toBeLessThan(40);
    }

    const runnerSelected = resolveNonImportableTests(workspaceRoot, [
      "scripts/run-mutation-tests.ts",
    ]);
    const scriptsBase = resolveNonImportableTests(workspaceRoot, [
      "scripts/build.js",
    ]);
    expect(runnerSelected).toEqual(Array.from(new Set(runnerSelected)));
    expect(runnerSelected).toEqual(
      Array.from(new Set([...scriptsBase, ...expectedStrykerSuites])).sort()
    );
    expect(runnerSelected).toContain("__tests__/mutation-gate-wiring.test.ts");
    expect(runnerSelected).toContain("__tests__/vitest-config-esm.test.ts");

    const combined = resolveNonImportableTests(workspaceRoot, [
      "config/stryker/stryker.config.mjs",
      "vitest.config.mts",
    ]);
    const vitestSelected = resolveNonImportableTests(workspaceRoot, [
      "vitest.config.mts",
    ]);
    expect(combined).toEqual(Array.from(new Set(combined)));
    expect(combined).toEqual(
      Array.from(new Set([...expectedStrykerSuites, ...vitestSelected])).sort()
    );
    expect(combined.length).toBeLessThan(40);
  });

  it("selects coverage floor contract suite when config/coverage-file-floors.json is staged", () => {
    const selected = resolveNonImportableTests(workspaceRoot, [
      "config/coverage-file-floors.json",
    ]);
    expect(selected).toEqual(["__tests__/coverage-file-floors.test.ts"]);
    expect(selected.length).toBeLessThan(40);
  });

  it("selects security audit waiver contract suites when config/security-audit-ignore.json is staged", () => {
    const selected = resolveNonImportableTests(workspaceRoot, [
      "config/security-audit-ignore.json",
    ]);
    expect(selected).toEqual([
      "__tests__/extract-zip-remediation.test.ts",
      "__tests__/minimatch-audit-exception.test.ts",
    ]);
    expect(selected.length).toBeLessThan(40);
  });

  it("selects the R renv audit suite when scripts/r/renv.lock is staged without duplicates", () => {
    const selected = resolveNonImportableTests(workspaceRoot, [
      "scripts/r/renv.lock",
    ]);
    const scriptsBase = resolveNonImportableTests(workspaceRoot, [
      "scripts/build.js",
    ]);
    expect(selected).toEqual(Array.from(new Set(selected)));
    expect(selected).toEqual(
      Array.from(
        new Set([...scriptsBase, "__tests__/r-renv-audit.test.ts"])
      ).sort()
    );
    expect(selected).toContain("__tests__/r-renv-audit.test.ts");
  });

  it("selects lint-staged contract suites and deduplicates when paired with package.json", () => {
    const expectedLintStagedSuites = [
      "__tests__/asset-build-scripts.test.ts",
      "__tests__/dx-tooling.test.ts",
    ];
    const selected = resolveNonImportableTests(workspaceRoot, [
      "lint-staged.config.cjs",
    ]);
    expect(selected).toEqual(expectedLintStagedSuites);
    expect(selected.length).toBeLessThan(40);

    const packageSelected = resolveNonImportableTests(workspaceRoot, [
      "package.json",
    ]);
    const combined = resolveNonImportableTests(workspaceRoot, [
      "lint-staged.config.cjs",
      "package.json",
    ]);
    expect(combined).toEqual(Array.from(new Set(combined)));
    expect(combined).toEqual(
      Array.from(
        new Set([...expectedLintStagedSuites, ...packageSelected])
      ).sort()
    );
    expect(combined.length).toBeLessThan(40);
  });

  it("recognizes staged ESM TypeScript alongside existing source types", () => {
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), "staged-esm-"));
    const env = { ...process.env };
    for (const key of execFileSync("git", ["rev-parse", "--local-env-vars"], {
      encoding: "utf8",
    })
      .trim()
      .split("\n"))
      delete env[key];
    try {
      execFileSync("git", ["init", "-q"], { cwd: repo, env });
      for (const name of [
        "vitest.config.mts",
        "example.ts",
        "example.js",
        "notes.md",
      ])
        fs.writeFileSync(path.join(repo, name), "");
      execFileSync("git", ["add", "."], { cwd: repo, env });
      expect(getStagedTestableFiles(repo).sort()).toEqual([
        "example.js",
        "example.ts",
        "vitest.config.mts",
      ]);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it("selects Vitest configuration and coverage policy checks for the ESM config", () => {
    const selected = resolveNonImportableTests(workspaceRoot, [
      "vitest.config.mts",
    ]);
    expect(selected).toContain("__tests__/vitest-config-esm.test.ts");
    expect(selected).toContain("__tests__/coverage-policy-governance.test.ts");
    expect(selected).toContain("__tests__/ci-gate-ordering.test.ts");
    expect(selected).toContain("__tests__/package-manager-config.test.ts");
    expect(selected).toContain("__tests__/dx-tooling.test.ts");
    expect(selected.length).toBeLessThan(40);
  });

  it("deduplicates tests when vitest.config.mts and other root config files are staged together", () => {
    const selected = resolveNonImportableTests(workspaceRoot, [
      "vitest.config.mts",
      "package.json",
      "tsconfig.json",
    ]);
    const unique = Array.from(new Set(selected));
    expect(selected).toEqual(unique);
    expect(selected).toContain("__tests__/vitest-config-esm.test.ts");
    expect(selected).toContain("__tests__/coverage-policy-governance.test.ts");
    expect(selected).toContain("__tests__/ci-gate-ordering.test.ts");
    expect(selected).toContain("__tests__/package-manager-config.test.ts");
    expect(selected).toContain("__tests__/dx-tooling.test.ts");
  });

  it("stays out of the way for ordinary source changes", () => {
    // The bounded scope from ADR 0033 is the point; this must not become a
    // full-suite run for every commit.
    expect(
      resolveNonImportableTests(workspaceRoot, [
        "app/page.tsx",
        "components/ui/InlineMarkdown.tsx",
        "lib/sentry-policy.ts",
      ])
    ).toEqual([]);
  });

  it("leaves the recorded CORE findings check to npm test and CI (#3664)", () => {
    expect(CI_ONLY_TESTS).toEqual([
      "__tests__/study-data-core-recorded.test.ts",
    ]);
    expect(stagedVitestArgs(["lib/study-data/index.ts"])).toEqual([
      "vitest",
      "related",
      "--run",
      "--passWithNoTests",
      "--exclude",
      "__tests__/study-data-core-recorded.test.ts",
      "lib/study-data/index.ts",
    ]);
  });

  it("keeps every CI-only test in the suite npm test and CI run", () => {
    const config = fs.readFileSync(
      path.join(workspaceRoot, "vitest.config.mts"),
      "utf8"
    );
    for (const test of CI_ONLY_TESTS) {
      expect(fs.existsSync(path.join(workspaceRoot, test))).toBe(true);
      expect(config).not.toContain(path.basename(test));
    }
    const ci = fs.readFileSync(
      path.join(workspaceRoot, ".github/workflows/ci.yml"),
      "utf8"
    );
    expect(ci).not.toMatch(/test:staged|test-staged/u);
  });

  it("keeps the selection bounded well below the full suite", () => {
    const selected = resolveNonImportableTests(workspaceRoot, [
      "scripts/build.js",
    ]);
    expect(selected.length).toBeGreaterThan(0);
    expect(selected.length).toBeLessThan(40);
  });

  it("returns only existing test files", () => {
    const selected = resolveNonImportableTests(workspaceRoot, [
      "scripts/build.js",
      ".husky/pre-commit",
      "package.json",
    ]);
    for (const file of selected) {
      expect(file.startsWith("__tests__/")).toBe(true);
      expect(/\.test\.tsx?$/u.test(file)).toBe(true);
    }
  });

  it("declares coverage for every non-importable path class", () => {
    const patterns = NON_IMPORTABLE_COVERAGE.map((entry) => entry.match.source);
    expect(patterns.some((p) => p.includes("scripts"))).toBe(true);
    expect(patterns.some((p) => p.includes("husky"))).toBe(true);
    expect(patterns.some((p) => p.includes("agents"))).toBe(true);
    expect(patterns.some((p) => p.includes("package"))).toBe(true);
    expect(patterns.some((p) => p.includes(".github"))).toBe(true);
    expect(patterns.some((p) => p.includes("ci-inputs"))).toBe(true);
    expect(patterns.some((p) => p.includes("stryker"))).toBe(true);
    expect(patterns.some((p) => p.includes("coverage-file-floors"))).toBe(true);
    expect(patterns.some((p) => p.includes("security-audit-ignore"))).toBe(
      true
    );
    expect(patterns.some((p) => p.includes("renv"))).toBe(true);
    expect(patterns.some((p) => p.includes("lint-staged"))).toBe(true);
    expect(patterns.some((p) => p.includes(".claude\\/hooks"))).toBe(true);
    expect(patterns.some((p) => p.includes("package-lock"))).toBe(true);
    expect(patterns.some((p) => p.includes(".dependency-cruiser"))).toBe(true);
  });
});
