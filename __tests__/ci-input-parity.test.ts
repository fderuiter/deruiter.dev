// @vitest-environment node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkCiInputParity } from "../lib/dx/doctor";
import { checkCiInputsDrift } from "../scripts/check-drift";
import {
  CI_INPUTS_MANIFEST_RELATIVE_PATH,
  PIP_AUDIT_REQUIREMENTS_RELATIVE_PATH,
  PYTHON_REQUIREMENTS_RELATIVE_PATH,
  STUDY_DATA_CORE_CONSTRAINTS_RELATIVE_PATH,
  renderPythonRequirementsFromConstraints,
  syncCiInputsToDisk,
  workflowPathToScopeBranch,
} from "../scripts/generate-ci-inputs";

/**
 * Builds a lightweight isolated workspace populated with the real CI workflows,
 * manifests, and minimal representative TS/Playwright sources so mutation and
 * `doctor:fix` auto-remediation cases run deterministically in milliseconds.
 */
function createFixtureWorkspace(repoRoot: string): string {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ci-input-parity-"));

  const writeRel = (relPath: string, content: string) => {
    const absPath = path.join(tmpDir, relPath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, content, "utf8");
  };

  const copyFromRepo = [
    ".github/dependabot.yml",
    ".github/workflows/ci.yml",
    ".github/workflows/scheduled-security-audit.yml",
    ".github/workflows/study-data-core.yml",
    ".github/workflows/weekly-train.yml",
    "adr/0063-weekly-release-train.md",
    "lib/arcade/registry.ts",
    "playwright.config.ts",
    "scripts/ci-run-policy.mjs",
    STUDY_DATA_CORE_CONSTRAINTS_RELATIVE_PATH,
    "__tests__/e2e/helpers/standby-fit.ts",
    "__tests__/e2e/arcade-standby-phone.spec.ts",
    "__tests__/e2e/arcade-standby-tablet.spec.ts",
    "__tests__/e2e/phone-kit.spec.ts",
    "__tests__/e2e/tablet-kit.spec.ts",
    "__tests__/e2e/site-chrome-touch-targets-phone.spec.ts",
  ];

  for (const relPath of copyFromRepo) {
    const srcAbs = path.join(repoRoot, relPath);
    const dstAbs = path.join(tmpDir, relPath);
    fs.mkdirSync(path.dirname(dstAbs), { recursive: true });
    fs.copyFileSync(srcAbs, dstAbs);
  }

  writeRel(
    "package.json",
    JSON.stringify(
      {
        name: "fixture-workspace",
        private: true,
        scripts: {
          prebuild: "npx tsx scripts/generate-theme.ts",
          build: "node scripts/build.js",
        },
      },
      null,
      2
    )
  );
  writeRel("scripts/generate-theme.ts", "export const themeReady = true;\n");
  writeRel(
    "scripts/build.js",
    'const theme = require("./generate-theme");\nmodule.exports = { theme };\n'
  );
  writeRel(
    "scripts/vercel-shaped-build.sh",
    "#!/usr/bin/env bash\nnpm run build\n"
  );

  writeRel("lib/study-data/index.ts", "export const studyData = 1;\n");
  writeRel("lib/crf/index.ts", "export const crf = 1;\n");
  writeRel("lib/clinical-standards/index.ts", "export const standards = 1;\n");
  writeRel("lib/randomization/index.ts", "export const rand = 1;\n");
  writeRel(
    "scripts/study-data-core.ts",
    [
      'import "../lib/study-data/index";',
      'import "../lib/crf/index";',
      'import "../lib/clinical-standards/index";',
      'import "../lib/randomization/index";',
      "",
    ].join("\n")
  );

  writeRel("lib/dx/utils.ts", "export const dxUtil = true;\n");
  writeRel("lib/oss-credits/index.ts", "export const credits = true;\n");
  for (const auditScript of [
    "scripts/deps-fix.ts",
    "scripts/license-audit.ts",
    "scripts/overrides-audit.ts",
    "scripts/security-audit.ts",
    "scripts/triage-security-issue.ts",
  ]) {
    writeRel(
      auditScript,
      'import "../lib/dx/utils";\nimport "../lib/oss-credits/index";\n'
    );
  }

  writeRel(
    "__tests__/e2e/helpers/settle.ts",
    "export async function waitForLayoutReady() {}\n"
  );
  writeRel(
    "__tests__/e2e/mobile-harness.ts",
    'import "./helpers/settle";\nexport const harness = true;\n'
  );

  syncCiInputsToDisk(tmpDir);
  return tmpDir;
}

describe("ci-input-parity DX Doctor check and auto-remediation", () => {
  const repoRoot = process.cwd();
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("passes on the live repository with zero drift and idempotent sync", () => {
    const result = checkCiInputParity(repoRoot, false);
    expect(result.status).toBe("pass");

    const driftResult = checkCiInputsDrift(repoRoot);
    expect(driftResult.status).toBe("pass");

    const syncResult = syncCiInputsToDisk(repoRoot);
    expect(syncResult.updatedFiles).toEqual([]);
  });

  it("fails when scripts/study-data-core.ts adds a transitive import and auto-remediates via doctor:fix", () => {
    const tmp = createFixtureWorkspace(repoRoot);
    tempDirs.push(tmp);
    expect(checkCiInputParity(tmp, false).status).toBe("pass");

    fs.writeFileSync(
      path.join(tmp, "lib/custom-clinical-helper.ts"),
      "export const extraHelper = 42;\n"
    );
    fs.appendFileSync(
      path.join(tmp, "scripts/study-data-core.ts"),
      'import "../lib/custom-clinical-helper";\n'
    );

    const failing = checkCiInputParity(tmp, false);
    expect(failing.status).toBe("fail");
    expect(failing.fixable).toBe(true);
    expect(failing.details?.join("\n")).toContain(
      CI_INPUTS_MANIFEST_RELATIVE_PATH
    );
    expect(failing.details?.join("\n")).toContain(
      ".github/workflows/study-data-core.yml"
    );
    expect(checkCiInputsDrift(tmp).status).toBe("fail");

    const fixed = checkCiInputParity(tmp, true);
    expect(fixed.status).toBe("fixed");
    expect(checkCiInputParity(tmp, false).status).toBe("pass");

    const updatedWorkflow = fs.readFileSync(
      path.join(tmp, ".github/workflows/study-data-core.yml"),
      "utf8"
    );
    expect(updatedWorkflow).toContain('- "lib/custom-clinical-helper.ts"');
    expect(updatedWorkflow).toContain("lib/custom-clinical-helper\\.ts$");
  });

  it("fails when a *-phone.spec.ts file declares an unmapped device title", () => {
    const tmp = createFixtureWorkspace(repoRoot);
    tempDirs.push(tmp);

    fs.writeFileSync(
      path.join(tmp, "__tests__/e2e/mystery-unmapped-phone.spec.ts"),
      [
        'import { test } from "@playwright/test";',
        'test.describe("Mystery Unmapped Widget on a phone", () => {',
        '  test("renders", async () => {});',
        "});",
        "",
      ].join("\n")
    );

    const failing = checkCiInputParity(tmp, false);
    expect(failing.status).toBe("fail");
    expect(failing.fixable).toBe(false);
    expect(failing.details?.join("\n")).toContain(
      "Unmapped Playwright device spec title: __tests__/e2e/mystery-unmapped-phone.spec.ts :: Mystery Unmapped Widget on a phone"
    );
  });

  it("fails when scripts/requirements.txt drifts from study-data-core-constraints.txt and restores it on fix", () => {
    const tmp = createFixtureWorkspace(repoRoot);
    tempDirs.push(tmp);

    fs.writeFileSync(
      path.join(tmp, PYTHON_REQUIREMENTS_RELATIVE_PATH),
      "requests==0.0.1\n",
      "utf8"
    );

    const failing = checkCiInputParity(tmp, false);
    expect(failing.status).toBe("fail");
    expect(failing.fixable).toBe(true);
    expect(failing.details?.join("\n")).toContain(
      PYTHON_REQUIREMENTS_RELATIVE_PATH
    );
    expect(checkCiInputsDrift(tmp).status).toBe("fail");

    const fixed = checkCiInputParity(tmp, true);
    expect(fixed.status).toBe("fixed");
    expect(checkCiInputParity(tmp, false).status).toBe("pass");
    expect(checkCiInputsDrift(tmp).status).toBe("pass");
  });

  it("fails when Next.js hashFiles cache globs or ADR-0063 release steps drift", () => {
    const tmp = createFixtureWorkspace(repoRoot);
    tempDirs.push(tmp);

    const ciWfPath = path.join(tmp, ".github/workflows/ci.yml");
    const originalCiWf = fs.readFileSync(ciWfPath, "utf8");
    fs.writeFileSync(
      ciWfPath,
      originalCiWf.replace(
        /key: nextjs-\$\{\{ hashFiles\('package-lock\.json'\) \}\}-\$\{\{ hashFiles\([^\n]*?\) \}\}/,
        "key: nextjs-${{ hashFiles('package-lock.json') }}-${{ hashFiles('app/**') }}"
      ),
      "utf8"
    );

    const cacheDrift = checkCiInputParity(tmp, false);
    expect(cacheDrift.status).toBe("fail");
    expect(cacheDrift.fixable).toBe(true);
    expect(checkCiInputParity(tmp, true).status).toBe("fixed");
    expect(checkCiInputParity(tmp, false).status).toBe("pass");

    const adrPath = path.join(tmp, "adr/0063-weekly-release-train.md");
    const originalAdr = fs.readFileSync(adrPath, "utf8");
    fs.writeFileSync(
      adrPath,
      originalAdr.replace(/rc-browser-report/g, "removed"),
      "utf8"
    );
    const adrDrift = checkCiInputParity(tmp, false);
    expect(adrDrift.status).toBe("fail");
    expect(adrDrift.fixable).toBe(false);
    expect(adrDrift.details?.join("\n")).toContain(
      "adr/0063-weekly-release-train.md"
    );
    fs.writeFileSync(adrPath, originalAdr, "utf8");

    const scheduledPath = path.join(
      tmp,
      ".github/workflows/scheduled-security-audit.yml"
    );
    fs.writeFileSync(
      scheduledPath,
      fs
        .readFileSync(scheduledPath, "utf8")
        .replace(
          "- name: Check requirements.txt matches the CORE constraints\n",
          "- name: Check requirements.txt matches the CORE constraints\n        continue-on-error: true\n"
        ),
      "utf8"
    );
    const scheduledDrift = checkCiInputParity(tmp, false);
    expect(scheduledDrift.status).toBe("fail");
    expect(scheduledDrift.fixable).toBe(false);
    expect(scheduledDrift.details?.join("\n")).toContain(
      ".github/workflows/scheduled-security-audit.yml"
    );
  });

  it("escapes regex metacharacters like + and ( in workflowPathToScopeBranch without changing live study-data-core.yml filters", () => {
    expect(workflowPathToScopeBranch("lib/c++/(v2)/helper.ts")).toBe(
      "lib/c\\+\\+/\\(v2\\)/helper\\.ts$"
    );
    expect(workflowPathToScopeBranch("lib/c++/(v2)/**")).toBe(
      "lib/c\\+\\+/\\(v2\\)/"
    );
    expect(workflowPathToScopeBranch("scripts/study+core(1)*")).toBe(
      "scripts/study\\+core\\(1\\)"
    );

    const regex = new RegExp(
      `^(${workflowPathToScopeBranch("lib/c++/(v2)/helper.ts")})`
    );
    expect(regex.test("lib/c++/(v2)/helper.ts")).toBe(true);
    expect(regex.test("lib/ccc/v2/helperXts")).toBe(false);

    const beforeStudyWf = fs.readFileSync(
      path.join(repoRoot, ".github/workflows/study-data-core.yml"),
      "utf8"
    );
    const syncResult = syncCiInputsToDisk(repoRoot);
    expect(syncResult.updatedFiles).toEqual([]);
    const afterStudyWf = fs.readFileSync(
      path.join(repoRoot, ".github/workflows/study-data-core.yml"),
      "utf8"
    );
    expect(afterStudyWf).toBe(beforeStudyWf);
  });

  it("discovers companion config/*.schema.json policy schemas (such as config/security-audit-ignore.schema.json from #4205) and syncs via doctor:fix", () => {
    const tmp = createFixtureWorkspace(repoRoot);
    tempDirs.push(tmp);
    expect(checkCiInputParity(tmp, false).status).toBe("pass");

    const schemaRel = "config/security-audit-ignore.schema.json";
    const schemaAbs = path.join(tmp, schemaRel);
    fs.mkdirSync(path.dirname(schemaAbs), { recursive: true });
    fs.writeFileSync(
      schemaAbs,
      '{\n  "$schema": "https://json-schema.org/draft/2020-12/schema"\n}\n',
      "utf8"
    );

    const failing = checkCiInputParity(tmp, false);
    expect(failing.status).toBe("fail");
    expect(failing.fixable).toBe(true);
    expect(failing.details?.join("\n")).toContain(
      CI_INPUTS_MANIFEST_RELATIVE_PATH
    );

    const fixed = checkCiInputParity(tmp, true);
    expect(fixed.status).toBe("fixed");
    expect(checkCiInputParity(tmp, false).status).toBe("pass");

    const updatedManifest = JSON.parse(
      fs.readFileSync(path.join(tmp, CI_INPUTS_MANIFEST_RELATIVE_PATH), "utf8")
    ) as { securityAudit: { inputs: string[] } };
    expect(updatedManifest.securityAudit.inputs).toContain(schemaRel);
  });

  it("preserves single-file sparse-checkout execution for scripts/ci-run-policy.mjs --merge-gate", () => {
    const sparseDir = fs.mkdtempSync(path.join(os.tmpdir(), "sparse-merge-"));
    tempDirs.push(sparseDir);

    const dstScript = path.join(sparseDir, "scripts/ci-run-policy.mjs");
    fs.mkdirSync(path.dirname(dstScript), { recursive: true });
    fs.copyFileSync(
      path.join(repoRoot, "scripts/ci-run-policy.mjs"),
      dstScript
    );

    const needs = {
      ...Object.fromEntries(
        [
          "changes",
          "static-gate",
          "security-gate",
          "unit-gate",
          "unit-coverage",
          "mutation-gate",
          "build",
          "heavy-gate",
          "bench-gate",
          "heavy-gate-report",
          "device-gate",
        ].map((job) => [job, { result: "success", outputs: {} }])
      ),
      "docs-gate": { result: "skipped", outputs: {} },
    };

    const output = execFileSync(process.execPath, [dstScript, "--merge-gate"], {
      cwd: sparseDir,
      encoding: "utf8",
      env: {
        ...process.env,
        EVENT_NAME: "pull_request",
        NEEDS_JSON: JSON.stringify(needs),
      },
    });
    expect(output).toContain("device-gate: success");
    expect(output).not.toContain("::error::");
  });

  it("preserves multi-line --hash=sha256: continuations deterministically in renderPythonRequirementsFromConstraints", () => {
    const constraints = [
      "# Header comment",
      "",
      "altgraph==0.17.5 \\",
      "    --hash=sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa \\",
      "    --hash=sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      "# Inline comment",
      "wheel==0.48.0 \\",
      "  --hash=sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      "",
    ].join("\r\n");

    const rendered = renderPythonRequirementsFromConstraints(constraints);
    expect(rendered).toBe(
      [
        "# Generated from scripts/study-data-core-constraints.txt by `npm run doctor:fix` (`scripts/generate-ci-inputs.ts`).",
        "# Provides a GitHub Dependency Graph and Dependabot-supported pip manifest for /scripts; do not edit by hand.",
        "altgraph==0.17.5 \\",
        "    --hash=sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa \\",
        "    --hash=sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        "wheel==0.48.0 \\",
        "    --hash=sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
        "",
      ].join("\n")
    );
  });

  it("registers scripts/pip-audit-requirements.txt in securityAudit.inputs and preserves hashes in live requirements.txt", () => {
    const manifest = JSON.parse(
      fs.readFileSync(
        path.join(repoRoot, CI_INPUTS_MANIFEST_RELATIVE_PATH),
        "utf8"
      )
    ) as { securityAudit: { inputs: string[] } };
    expect(manifest.securityAudit.inputs).toContain(
      PIP_AUDIT_REQUIREMENTS_RELATIVE_PATH
    );

    const liveRequirements = fs.readFileSync(
      path.join(repoRoot, PYTHON_REQUIREMENTS_RELATIVE_PATH),
      "utf8"
    );
    expect(liveRequirements).toContain("    --hash=sha256:");
    expect(liveRequirements).toContain("setuptools==");
    expect(liveRequirements).toContain("wheel==");
  });
});
