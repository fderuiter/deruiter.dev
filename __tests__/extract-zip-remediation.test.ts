// @vitest-environment node
import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { DEFAULT_IGNORE_LIST } from "../scripts/security-audit";

interface PackageLock {
  packages?: Record<string, { dependencies?: Record<string, string> }>;
}

interface AuditIgnoreRule {
  advisory?: string;
  package?: string;
}

const repositoryRoot = path.resolve(__dirname, "..");
const extractZipAdvisories = new Set([
  "GHSA-jmr9-qjv8-65gv",
  "GHSA-7pqw-9j4j-h8q3",
]);

function readJson<T>(relativePath: string): T {
  return JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, relativePath), "utf-8")
  ) as T;
}

describe("extract-zip remediation", () => {
  it("removes the vulnerable extractor and its legacy Lighthouse CI owner", () => {
    const packageManifest = readJson<{
      devDependencies?: Record<string, string>;
    }>("package.json");
    const lockfile = readJson<PackageLock>("package-lock.json");

    expect(packageManifest.devDependencies).not.toHaveProperty("@lhci/cli");
    expect(lockfile.packages).not.toHaveProperty("node_modules/extract-zip");
    expect(lockfile.packages).not.toHaveProperty("node_modules/@lhci/cli");
  });

  it("does not invoke Lighthouse CI through the build pipeline", () => {
    const ciWorkflow = fs.readFileSync(
      path.join(repositoryRoot, ".github/workflows/ci.yml"),
      "utf-8"
    );

    expect(ciWorkflow).not.toContain("lhci");
    expect(ciWorkflow).not.toContain("lighthouse");
  });

  it("does not silently accept either extract-zip advisory", () => {
    const ignoreSources: AuditIgnoreRule[][] = [
      readJson<AuditIgnoreRule[]>("config/security-audit-ignore.json"),
      ...(fs.existsSync(path.join(repositoryRoot, "security-audit-ignore.json"))
        ? [readJson<AuditIgnoreRule[]>("security-audit-ignore.json")]
        : []),
      ...(fs.existsSync(
        path.join(repositoryRoot, "scripts/security-audit-ignore.json")
      )
        ? [readJson<AuditIgnoreRule[]>("scripts/security-audit-ignore.json")]
        : []),
      DEFAULT_IGNORE_LIST,
    ];

    for (const rules of ignoreSources) {
      expect(
        rules.filter(
          (rule) =>
            rule.package === "extract-zip" &&
            extractZipAdvisories.has(rule.advisory ?? "")
        )
      ).toEqual([]);
    }
  });
});
