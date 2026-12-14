// @vitest-environment node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import {
  SECRET_DETECTORS,
  SECRET_DETECTOR_FIXTURES,
  formatFinding,
  getDetectorsForSurface,
  isAllowlistedSecretValue,
  scanFile,
  scanHistorySnapshot,
  scanText,
  type SecretDetector,
  type SecretDetectorId,
} from "@/lib/security-scan";
import { checkSecretLeaks } from "@/lib/dx/doctor";

const detectorIds = SECRET_DETECTORS.map((d) => d.id);
const contentGuardDetectors = getDetectorsForSurface("contentGuard");
const historyAuditDetectors = getDetectorsForSurface("historyAudit");

// vitest's it.each/describe.each widen array-derived callback params to
// `string`; these helpers re-narrow at the lookup site instead of casting
// at every call, since the lookups themselves prove the id is valid.
function detector(id: string) {
  const found = SECRET_DETECTORS.find((d) => d.id === id);
  if (!found) throw new Error(`no detector registered for ${id}`);
  return found;
}

function fixturesFor(id: string) {
  return SECRET_DETECTOR_FIXTURES[id as SecretDetectorId];
}

describe("the catalog itself", () => {
  it("has a unique id for every detector", () => {
    expect(new Set(detectorIds).size).toBe(detectorIds.length);
  });

  it("gives every detector a description, gitPattern, and at least one surface", () => {
    for (const d of SECRET_DETECTORS) {
      expect(d.description.length).toBeGreaterThan(5);
      expect(d.gitPattern.length).toBeGreaterThan(0);
      expect(d.appliesTo.length).toBeGreaterThan(0);
    }
  });

  it("has a fixture set for every detector, and no fixtures for unknown detectors", () => {
    expect(Object.keys(SECRET_DETECTOR_FIXTURES).sort()).toEqual(
      [...detectorIds].sort()
    );
  });

  it("gives every detector at least one positive and one negative fixture", () => {
    for (const id of detectorIds) {
      const fixtures = fixturesFor(id);
      expect(fixtures.positive.length).toBeGreaterThan(0);
      expect(fixtures.negative.length).toBeGreaterThan(0);
    }
  });
});

describe("every detector's own regex agrees with its positive fixtures", () => {
  it.each(detectorIds)("%s: regex matches every positive fixture", (id) => {
    const { regex } = detector(id);
    for (const value of fixturesFor(id).positive) {
      regex.lastIndex = 0;
      expect(regex.test(value)).toBe(true);
    }
  });
});

// Negative fixtures are verified at the scanText/scanHistorySnapshot level
// below, not against the raw regex: some are safe only because of
// allowlisting (e.g. a credentialed localhost URL), not because the regex
// fails to match them.

describe("contentGuard surface: scanText/scanFile (DX Doctor + pre-commit guard)", () => {
  it.each(contentGuardDetectors.map((d) => d.id))(
    "%s: scanText reports it for every positive fixture from an arbitrary file",
    (id) => {
      for (const value of fixturesFor(id).positive) {
        const findings = scanText(value, "some/random/file.ts");
        expect(findings.some((f) => f.detectorId === id)).toBe(true);
      }
    }
  );

  it.each(contentGuardDetectors.map((d) => d.id))(
    "%s: scanText never reports it for that detector's negative fixtures",
    (id) => {
      for (const value of fixturesFor(id).negative) {
        const findings = scanText(value, "some/random/file.ts");
        expect(findings.every((f) => f.detectorId !== id)).toBe(true);
      }
    }
  );

  it("every contentGuard detector is reachable through scanFile too", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "security-scan-file-"));
    try {
      for (const d of contentGuardDetectors) {
        const file = path.join(dir, "leak.txt");
        fs.writeFileSync(file, fixturesFor(d.id).positive[0] + "\n");
        const findings = scanFile(file, "leak.txt");
        expect(findings.some((f) => f.detectorId === d.id)).toBe(true);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("historyAudit surface: scanHistorySnapshot (reachable-history audit)", () => {
  it.each(historyAuditDetectors.map((d) => d.id))(
    "%s: scanHistorySnapshot reports it for every positive fixture",
    (id) => {
      for (const value of fixturesFor(id).positive) {
        const findings = scanHistorySnapshot(value, {
          commit: "0".repeat(40),
          file: "some/random/file.ts",
        });
        expect(findings.some((f) => f.detectorId === id)).toBe(true);
      }
    }
  );

  it.each(historyAuditDetectors.map((d) => d.id))(
    "%s: scanHistorySnapshot never reports it for that detector's negative fixtures",
    (id) => {
      for (const value of fixturesFor(id).negative) {
        const findings = scanHistorySnapshot(value, {
          commit: "0".repeat(40),
          file: "some/random/file.ts",
        });
        expect(findings.every((f) => f.detectorId !== id)).toBe(true);
      }
    }
  );
});

describe("historyAudit surface: gitPattern is a real, working git-log -G pickaxe pattern", () => {
  let repoDir: string;

  function git(args: string[]): string {
    return execFileSync("git", args, { cwd: repoDir, encoding: "utf8" });
  }

  beforeAll(() => {
    repoDir = fs.mkdtempSync(path.join(os.tmpdir(), "security-scan-pickaxe-"));
    git(["init", "-q"]);
    git(["config", "user.email", "fixture-bot@example.com"]);
    git(["config", "user.name", "Fixture Bot"]);

    for (const d of historyAuditDetectors) {
      const fileName = `${d.id}.txt`;
      fs.writeFileSync(
        path.join(repoDir, fileName),
        fixturesFor(d.id).positive.join("\n") + "\n"
      );
      git(["add", fileName]);
      git(["commit", "-q", "-m", `add ${d.id} fixture`]);
    }
  });

  afterAll(() => {
    fs.rmSync(repoDir, { recursive: true, force: true });
  });

  it.each(historyAuditDetectors.map((d) => d.id))(
    "%s: git log -G<gitPattern> finds the commit that introduced its fixture",
    (id) => {
      const output = git([
        "log",
        "--all",
        `-G${detector(id).gitPattern}`,
        "--format=%s",
        "--",
        `${id}.txt`,
      ]);
      expect(output).toContain(`add ${id} fixture`);
    }
  );
});

describe("DX Doctor's checkSecretLeaks consumes the same catalog", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "security-scan-doctor-"));
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it.each(contentGuardDetectors.map((d) => d.id))(
    "%s: a repository file containing its positive fixture fails the doctor check",
    (id) => {
      fs.writeFileSync(
        path.join(tempDir, "leaked.ts"),
        `const value = "leak"; // ${fixturesFor(id).positive[0]}\n`
      );
      const result = checkSecretLeaks(tempDir);
      expect(result.status).toBe("fail");
    }
  );

  it("passes cleanly on a repository with no secret-shaped content", () => {
    fs.writeFileSync(
      path.join(tempDir, "clean.ts"),
      'export const greeting = "hello world";\n'
    );
    const result = checkSecretLeaks(tempDir);
    expect(result.status).toBe("pass");
  });
});

describe("redaction: formatFinding never carries a candidate value", () => {
  it.each(detectorIds)(
    "%s: the formatted line never contains the positive fixture text",
    (id) => {
      const d = detector(id);
      for (const value of fixturesFor(id).positive) {
        const output = formatFinding({
          detectorId: id,
          category: d.description,
          file: "some/file.ts",
          line: 1,
        });
        expect(output).not.toContain(value);
      }
    }
  );

  it("formats a history finding with a truncated commit and no value", () => {
    const output = formatFinding({
      detectorId: "github-token",
      category: "GitHub token",
      file: "src/config.ts",
      line: 12,
      commit: "abcdef0123456789abcdef0123456789abcdef01",
    });
    expect(output).toBe(
      "  - src/config.ts:12 at abcdef012345 [GitHub token] (value redacted)"
    );
  });
});

describe("isAllowlistedSecretValue: allowlisting rules", () => {
  // CodeQL alert 1 (#3823): fingerprints identify known rotated values in one
  // file each. They never vouch for a new value, or for any value elsewhere.
  it("does not allow an unknown value in a file that holds fingerprints", () => {
    const candidate = ["ghp_", "Zq7".repeat(12)].join("");
    for (const file of [
      "__tests__/dx-tooling.test.ts",
      "__tests__/email-service.test.ts",
      "__tests__/triage-security-issue.test.ts",
      "lib/security-scan/internal/allowlist.ts",
    ]) {
      expect(isAllowlistedSecretValue(candidate, file)).toBe(false);
    }
    expect(isAllowlistedSecretValue(candidate, "src/config.ts")).toBe(false);
    expect(isAllowlistedSecretValue(candidate)).toBe(false);
  });

  it("allows localhost and 127.0.0.1 hosts", () => {
    expect(isAllowlistedSecretValue("postgresql://u:p@localhost:5432/db")).toBe(
      true
    );
    expect(isAllowlistedSecretValue("postgresql://u:p@127.0.0.1:5432/db")).toBe(
      true
    );
  });

  it("allows *.example.com hosts but not other remote hosts", () => {
    expect(isAllowlistedSecretValue("postgresql://u:p@db.example.com/db")).toBe(
      true
    );
    const remoteHostValue = [
      "postgresql",
      "://u:p@db.prod.acme.internal/db",
    ].join("");
    expect(isAllowlistedSecretValue(remoteHostValue)).toBe(false);
  });

  it("allows well-known global safe literals", () => {
    expect(isAllowlistedSecretValue("AKIAIOSFODNN7EXAMPLE")).toBe(true);
    expect(isAllowlistedSecretValue("sk_test_example_secret_key")).toBe(true);
    expect(isAllowlistedSecretValue("example_dev_token")).toBe(true);
  });

  it("scopes migration-replay fixtures to their known files only", () => {
    const value = [
      "postgresql",
      "://admin:secret@ep-live.neon.tech/portfolio",
    ].join("");
    expect(
      isAllowlistedSecretValue(value, "__tests__/migration-replay.test.ts")
    ).toBe(true);
    expect(isAllowlistedSecretValue(value, "app/random-file.ts")).toBe(false);
  });

  it("evaluates allowlist results for non-URL candidate strings without protocol schemes", () => {
    expect(isAllowlistedSecretValue("AKIAIOSFODNN7EXAMPLE")).toBe(true);
    expect(
      isAllowlistedSecretValue(
        ["ghp_", "123456789012345678901234567890123456"].join("")
      )
    ).toBe(false);
    expect(isAllowlistedSecretValue(["npg_", "SecretPass1234"].join(""))).toBe(
      false
    );
    expect(
      isAllowlistedSecretValue(
        ["re_", "123456789012345678901234567890"].join("")
      )
    ).toBe(false);
    expect(
      isAllowlistedSecretValue(["sk-ant-", "12345678901234567890"].join(""))
    ).toBe(false);
    expect(isAllowlistedSecretValue("random_token_without_scheme")).toBe(false);
  });

  it("safely catches malformed candidate values with protocol markers without throwing", () => {
    // Built from parts so the literal URLs never appear in a diff or in the
    // Playwright report that embeds it, where the scanner would flag them.
    const scheme = (name: string) => [name, "://"].join("");
    expect(isAllowlistedSecretValue(scheme("postgresql"))).toBe(false);
    expect(isAllowlistedSecretValue(scheme("https") + ":invalid-host")).toBe(
      false
    );
    expect(
      isAllowlistedSecretValue(scheme("custom-scheme") + "[invalid-ipv6")
    ).toBe(false);
  });
});

describe("documentation and generated-file false-positive avoidance", () => {
  it("accepts historical hook fixtures only in their two source files", () => {
    const password = ["npg_", "SecretPass1234"].join("");
    const url = [
      "postgresql",
      "://user:",
      password,
      "@ep-cool-lake-123456.us-east-2.aws.neon.tech/neondb",
    ].join("");
    const historicalFiles = [
      "__tests__/husky-hook-wiring.test.ts",
      "lib/security-scan/internal/allowlist.ts",
    ];
    for (const file of historicalFiles) {
      expect(scanHistorySnapshot(url, { commit: "fixture", file })).toEqual([]);
      expect(
        scanHistorySnapshot(password, { commit: "fixture", file })
      ).toEqual([]);
      expect(scanText(password.replace("1234", "5678"), file)).not.toEqual([]);
    }
    for (const file of [
      "app/config.ts",
      "__tests__/migration-replay.test.ts",
    ]) {
      expect(scanHistorySnapshot(url, { commit: "fixture", file })).not.toEqual(
        []
      );
      expect(scanText(password, file)).not.toEqual([]);
    }
  });

  it("does not flag the local-dev .env.example connection string", () => {
    const line =
      'DATABASE_URL="postgresql://local_user:local_secret@localhost:5432/portfolio_dev?sslmode=disable"';
    expect(scanText(line, ".env.example")).toEqual([]);
  });

  it("does not flag Clerk's public test publishable key", () => {
    const line =
      "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_ZXhhbXBsZS5jbGVyay5hY2NvdW50cy5kZXYk";
    expect(scanText(line, "docs/how-to/configure-integrations.md")).toEqual([]);
  });

  it("does not flag the AWS-published example access key in a doc", () => {
    const line = "Example: AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE";
    expect(scanText(line, "README.md")).toEqual([]);
  });

  it("does not flag the Neon migration-replay fixture inside its own test, but still flags a copy elsewhere", () => {
    const line = [
      "postgres",
      "://admin:p%40ss%3Aword!@ep-cool-lake-123456.us-east-2.aws.neon.tech/neondb?sslmode=require",
    ].join("");
    expect(scanText(line, "__tests__/migration-replay.test.ts")).toEqual([]);
    expect(scanText(line, "docs/leak.md")).not.toEqual([]);
  });

  it("flags a bare Neon role password, including a new one in the file that once held a rotated value", () => {
    // Joined so this file never holds a contiguous npg_ literal itself.
    const line = `expect(generated).not.toContain("${["npg_", "AbCdEfGh5678"].join("")}");`;
    for (const file of ["docs/leak.md", "__tests__/dx-tooling.test.ts"]) {
      expect(scanText(line, file).map((f) => f.detectorId)).toEqual([
        "neon-role-password",
      ]);
    }
  });

  it("does not flag TypeDoc-generated markdown that only names env vars, never values", () => {
    const generated =
      "`CLERK_SECRET_KEY`: `ZodOptional`\\<`ZodString`\\>; `UPSTASH_REDIS_REST_TOKEN`: `ZodOptional`\\<`ZodString`\\>";
    expect(
      scanText(
        generated,
        "docs/reference/api/lib/env/variables/serverEnvSchema.md"
      )
    ).toEqual([]);
  });

  it("the fixtures module itself is inert when scanned for real (self-referential allowlisting)", () => {
    const findings = scanFile(
      path.join(process.cwd(), "lib/security-scan/internal/fixtures.ts"),
      "lib/security-scan/internal/fixtures.ts"
    );
    expect(findings).toEqual([]);
  });
});

describe("prefiltering equivalence and edge cases", () => {
  it("caches frozen detector arrays per surface across calls", () => {
    const contentGuardA = getDetectorsForSurface("contentGuard");
    const contentGuardB = getDetectorsForSurface("contentGuard");
    const historyAuditA = getDetectorsForSurface("historyAudit");
    const historyAuditB = getDetectorsForSurface("historyAudit");

    expect(contentGuardA).toBe(contentGuardB);
    expect(historyAuditA).toBe(historyAuditB);
    expect(Object.isFrozen(contentGuardA)).toBe(true);
    expect(Object.isFrozen(historyAuditA)).toBe(true);
  });

  it("preserves one-verdict-per-line suppression in catalog precedence order", () => {
    const credUrl = [
      "postgresql",
      "://admin:s3cretPass@db.prod.acme.internal:5432/app",
    ].join("");
    const ghToken = ["ghp_", "AbCdEfGhIjKlMnOpQrStUvWxYz123456"].join("");

    const text = [
      "const safe = true;",
      `const mixed = "${credUrl}" + "${ghToken}";`,
      `const onlyToken = "${ghToken}";`,
    ].join("\n");

    const findings = scanText(text, "src/config.ts");
    expect(findings).toEqual([
      {
        detectorId: "database-url-credentialed",
        category: detector("database-url-credentialed").description,
        file: "src/config.ts",
        line: 2,
      },
      {
        detectorId: "github-token",
        category: detector("github-token").description,
        file: "src/config.ts",
        line: 3,
      },
    ]);
  });

  it("preserves allowlisted-first-match precedence so stricter detectors suppress broader ones", () => {
    const allowlistedUrl =
      "postgresql://local_user:local_secret@localhost:5432/portfolio_dev";
    const ghToken = ["ghp_", "AbCdEfGhIjKlMnOpQrStUvWxYz123456"].join("");

    // Line 1 matches database-url-credentialed (allowlisted) before
    // database-url-bare and github-token; break must suppress both on line 1.
    // Line 2 has only the github-token and must still be reported.
    const text = [
      `DATABASE_URL="${allowlistedUrl}" # ${ghToken}`,
      `GH_TOKEN="${ghToken}"`,
    ].join("\n");

    const findings = scanText(text, "src/config.ts");
    expect(findings).toEqual([
      {
        detectorId: "github-token",
        category: detector("github-token").description,
        file: "src/config.ts",
        line: 2,
      },
    ]);
  });

  it("reports every non-allowlisted match on multi-match lines in scanHistorySnapshot", () => {
    const ghTokenA = ["ghp_", "111111111122222222223333333333444444"].join("");
    const ghTokenB = ["ghp_", "aaaaaaaaaabbbbbbbbbbccccccccccdddddd"].join("");
    const googleKey = ["AIza", "SyA1234567890abcdefGHIJKLMN12345678"].join("");
    const line = `AKIAIOSFODNN7EXAMPLE ${ghTokenA} ${ghTokenB} ${googleKey}`;

    const findings = scanHistorySnapshot(line, {
      commit: "1".repeat(40),
      file: "src/config.ts",
    });

    expect(findings.map((f) => ({ id: f.detectorId, line: f.line }))).toEqual([
      { id: "github-token", line: 1 },
      { id: "github-token", line: 1 },
      { id: "google-api-key", line: 1 },
    ]);
  });

  it("rejects cross-line whitespace false positives for generic-assigned-secret and upstash-rest-token", () => {
    const genericLf = ["const api_key =", '  "abcdefghijklmnop1234";'].join(
      "\n"
    );
    const genericCrlf = ["const password =", '  "abcdefghijklmnop1234";'].join(
      "\r\n"
    );
    const upstashLf = [
      "UPSTASH_REDIS_REST_TOKEN =",
      '"abcdefghijklmnop1234"',
    ].join("\n");
    const upstashCrlf = [
      "UPSTASH_REDIS_REST_TOKEN =",
      '"abcdefghijklmnop1234"',
    ].join("\r\n");

    expect(scanText(genericLf, "src/config.ts")).toEqual([]);
    expect(scanText(genericCrlf, "src/config.ts")).toEqual([]);
    expect(scanText(upstashLf, "src/config.ts")).toEqual([]);
    expect(scanText(upstashCrlf, "src/config.ts")).toEqual([]);
    expect(
      scanHistorySnapshot(upstashLf, {
        commit: "2".repeat(40),
        file: "src/config.ts",
      })
    ).toEqual([]);
    expect(
      scanHistorySnapshot(upstashCrlf, {
        commit: "2".repeat(40),
        file: "src/config.ts",
      })
    ).toEqual([]);
  });

  it("bypasses whole-file prefiltering for custom anchored detectors and resets stateful lastIndex", () => {
    const startAnchored: SecretDetector = {
      id: "custom-start-anchored",
      description: "Custom start-anchored secret",
      regex: /^CUSTOM_SECRET_[0-9]{8}/g,
      gitPattern: "^CUSTOM_SECRET_[0-9]{8}",
      appliesTo: ["contentGuard", "historyAudit"],
    };
    const endAnchored: SecretDetector = {
      id: "custom-end-anchored",
      description: "Custom end-anchored secret",
      regex: /CUSTOM_END_[0-9]{8}$/g,
      gitPattern: "CUSTOM_END_[0-9]{8}$",
      appliesTo: ["contentGuard", "historyAudit"],
    };
    const multilineEndAnchored: SecretDetector = {
      id: "custom-multiline-end-anchored",
      description: "Custom multiline end-anchored secret",
      regex: /CUSTOM_CRLF_[0-9]{8}$/gm,
      gitPattern: "CUSTOM_CRLF_[0-9]{8}$",
      appliesTo: ["contentGuard", "historyAudit"],
    };

    // Pre-advance lastIndex to verify stateful global regexes are safely reset.
    startAnchored.regex.lastIndex = 999;
    endAnchored.regex.lastIndex = 999;
    multilineEndAnchored.regex.lastIndex = 999;

    const text = [
      "first clean line",
      "CUSTOM_SECRET_12345678",
      "prefix CUSTOM_END_87654321",
      "prefix CUSTOM_CRLF_11223344",
      "last clean line",
    ].join("\r\n");

    const customDetectors = [startAnchored, endAnchored, multilineEndAnchored];

    const scanFindings = scanText(text, "src/custom.ts", customDetectors);
    expect(
      scanFindings.map((f) => ({ id: f.detectorId, line: f.line }))
    ).toEqual([
      { id: "custom-start-anchored", line: 2 },
      { id: "custom-end-anchored", line: 3 },
      { id: "custom-multiline-end-anchored", line: 4 },
    ]);

    const historyFindings = scanHistorySnapshot(
      text,
      { commit: "3".repeat(40), file: "src/custom.ts" },
      customDetectors
    );
    expect(
      historyFindings.map((f) => ({ id: f.detectorId, line: f.line }))
    ).toEqual([
      { id: "custom-start-anchored", line: 2 },
      { id: "custom-end-anchored", line: 3 },
      { id: "custom-multiline-end-anchored", line: 4 },
    ]);
  });
});
