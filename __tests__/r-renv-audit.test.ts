// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_RENV_LOCK_RELATIVE_PATH,
  checkRVersionSupport,
  queryOsvCranBatch,
  runRenvAudit,
  validateRenvLockfile,
} from "../scripts/r-renv-audit";
import { parseIgnoreRules } from "../scripts/security-audit";

function createValidLockData(overrides: Record<string, unknown> = {}) {
  return {
    R: {
      Version: "4.3.3",
      Repositories: [
        {
          Name: "CRAN",
          URL: "https://cloud.r-project.org",
        },
      ],
    },
    Packages: {
      WINS: {
        Package: "WINS",
        Version: "1.5.1",
        Source: "Repository",
        Repository: "CRAN",
        Hash: "0123456789abcdef0123456789abcdef",
      },
      jsonlite: {
        Package: "jsonlite",
        Version: "1.8.8",
        Source: "Repository",
        Repository: "CRAN",
        Hash: "abcdef0123456789abcdef0123456789",
      },
    },
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("scripts/r-renv-audit.ts", () => {
  const tempDirs: string[] = [];

  function writeTempLockfile(data: unknown): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "r-renv-audit-"));
    tempDirs.push(dir);
    const filePath = path.join(dir, "renv.lock");
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf8");
    return filePath;
  }

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  describe("lockfile schema, CRAN source, hash, and R version validation", () => {
    it("validates the live scripts/r/renv.lock with R 4.3.3 and 94 CRAN packages", () => {
      const livePath = path.resolve(
        process.cwd(),
        DEFAULT_RENV_LOCK_RELATIVE_PATH
      );
      const raw = JSON.parse(fs.readFileSync(livePath, "utf8")) as unknown;
      const result = validateRenvLockfile(
        raw,
        new Date("2026-12-16T00:00:00Z")
      );

      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
      expect(result.rVersion).toBe("4.3.3");
      expect(result.packages).toHaveLength(94);
    });

    it("rejects malformed or missing MD5 hashes", () => {
      const lock = createValidLockData({
        Packages: {
          WINS: {
            Package: "WINS",
            Version: "1.5.1",
            Source: "Repository",
            Repository: "CRAN",
            Hash: "not-a-valid-md5-hash",
          },
          jsonlite: {
            Package: "jsonlite",
            Version: "1.8.8",
            Source: "Repository",
            Repository: "CRAN",
            Hash: "1234",
          },
        },
      });

      const result = validateRenvLockfile(
        lock,
        new Date("2026-12-16T00:00:00Z")
      );
      expect(result.valid).toBe(false);
      expect(result.errors).toHaveLength(2);
      expect(result.errors[0]).toContain('Package "WINS"');
      expect(result.errors[0]).toContain("MD5 Hash");
      expect(result.errors[1]).toContain('Package "jsonlite"');
    });

    it("blocks non-CRAN sources and repositories", () => {
      const lock = createValidLockData({
        Packages: {
          WINS: {
            Package: "WINS",
            Version: "1.5.1",
            Source: "GitHub",
            Repository: "CRAN",
            Hash: "0123456789abcdef0123456789abcdef",
          },
          jsonlite: {
            Package: "jsonlite",
            Version: "1.8.8",
            Source: "Repository",
            Repository: "Bioconductor",
            Hash: "abcdef0123456789abcdef0123456789",
          },
        },
      });

      const result = validateRenvLockfile(
        lock,
        new Date("2026-12-16T00:00:00Z")
      );
      expect(result.valid).toBe(false);
      expect(result.errors.join("\n")).toContain('disallowed Source "GitHub"');
      expect(result.errors.join("\n")).toContain(
        'disallowed Repository "Bioconductor"'
      );
    });

    it("rejects mismatched Package key and non-HTTPS CRAN repository URLs", () => {
      const lock = createValidLockData({
        R: {
          Version: "4.3.3",
          Repositories: [{ Name: "CRAN", URL: "http://cloud.r-project.org" }],
        },
        Packages: {
          WINS: {
            Package: "OTHER",
            Version: "1.5.1",
            Source: "Repository",
            Repository: "CRAN",
            Hash: "0123456789abcdef0123456789abcdef",
          },
        },
      });

      const result = validateRenvLockfile(
        lock,
        new Date("2026-12-16T00:00:00Z")
      );
      expect(result.valid).toBe(false);
      expect(result.errors.join("\n")).toContain("https:// URL");
      expect(result.errors.join("\n")).toContain(
        'Package key "WINS" does not match Package field "OTHER"'
      );
    });

    it("flags unsupported and EOL R versions", () => {
      const now = new Date("2026-12-16T00:00:00Z");

      expect(checkRVersionSupport("4.3.3", now).supported).toBe(true);
      expect(checkRVersionSupport("4.4.2", now).supported).toBe(true);

      const oldR = checkRVersionSupport("4.2.3", now);
      expect(oldR.supported).toBe(false);
      expect(oldR.reason).toContain("end-of-life");

      const legacyR = checkRVersionSupport("3.6.3", now);
      expect(legacyR.supported).toBe(false);
      expect(legacyR.reason).toContain("end-of-life");

      const malformed = checkRVersionSupport("4.3", now);
      expect(malformed.supported).toBe(false);
      expect(malformed.reason).toContain("Malformed R.Version");

      const futurePastEol = checkRVersionSupport(
        "4.3.3",
        new Date("2029-06-01T00:00:00Z")
      );
      expect(futurePastEol.supported).toBe(false);
      expect(futurePastEol.reason).toContain("2029-05-31");
    });
  });

  describe("offline --schema-only mode", () => {
    it("passes without invoking fetch when lockfile is valid", async () => {
      const lockfilePath = writeTempLockfile(createValidLockData());
      const fetchMock = vi.fn<typeof fetch>();

      const result = await runRenvAudit({
        lockfilePath,
        schemaOnly: true,
        now: new Date("2026-12-16T00:00:00Z"),
        fetchImpl: fetchMock,
        quiet: true,
      });

      expect(result.ok).toBe(true);
      expect(result.schemaOnly).toBe(true);
      expect(result.packageCount).toBe(2);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("fails in --schema-only mode when R version is EOL", async () => {
      const lock = createValidLockData({
        R: {
          Version: "4.1.2",
          Repositories: [{ Name: "CRAN", URL: "https://cloud.r-project.org" }],
        },
      });
      const lockfilePath = writeTempLockfile(lock);
      const fetchMock = vi.fn<typeof fetch>();

      const result = await runRenvAudit({
        lockfilePath,
        schemaOnly: true,
        now: new Date("2026-12-16T00:00:00Z"),
        fetchImpl: fetchMock,
        quiet: true,
      });

      expect(result.ok).toBe(false);
      expect(result.validationErrors.join("\n")).toContain("end-of-life");
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe("OSV CRAN batch scanning and ignore-list integration", () => {
    it("passes when OSV batch API reports zero vulnerabilities", async () => {
      const lockfilePath = writeTempLockfile(createValidLockData());
      const fetchMock = vi.fn<typeof fetch>(async () =>
        jsonResponse({ results: [{}, {}] })
      );

      const result = await runRenvAudit({
        lockfilePath,
        now: new Date("2026-12-16T00:00:00Z"),
        fetchImpl: fetchMock,
        ignoreRules: [],
        quiet: true,
      });

      expect(result.ok).toBe(true);
      expect(result.unhandledFindings).toEqual([]);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("fails on unignored OSV advisories and enriches minimal batch results", async () => {
      const lockfilePath = writeTempLockfile(createValidLockData());
      const fetchMock = vi.fn<typeof fetch>(async (input) => {
        const url = String(input);
        if (url.endsWith("/querybatch")) {
          return jsonResponse({
            results: [
              {},
              {
                vulns: [
                  {
                    id: "GHSA-aaaa-bbbb-cccc",
                    modified: "2026-12-01T00:00:00Z",
                  },
                ],
              },
            ],
          });
        }
        if (url.endsWith("/vulns/GHSA-aaaa-bbbb-cccc")) {
          return jsonResponse({
            id: "GHSA-aaaa-bbbb-cccc",
            aliases: ["CVE-2026-99999"],
            summary: "Prototype parser issue in jsonlite",
            database_specific: { severity: "HIGH" },
            references: [
              {
                type: "ADVISORY",
                url: "https://github.com/advisories/GHSA-aaaa-bbbb-cccc",
              },
            ],
          });
        }
        return jsonResponse({}, 404);
      });

      const result = await runRenvAudit({
        lockfilePath,
        now: new Date("2026-12-16T00:00:00Z"),
        fetchImpl: fetchMock,
        ignoreRules: [],
        quiet: true,
      });

      expect(result.ok).toBe(false);
      expect(result.unhandledFindings).toHaveLength(1);
      expect(result.unhandledFindings[0]).toMatchObject({
        packageName: "jsonlite",
        packageVersion: "1.8.8",
        id: "GHSA-aaaa-bbbb-cccc",
        aliases: ["CVE-2026-99999"],
        severity: "high",
      });
    });

    it("waives matching advisories covered by a valid config/security-audit-ignore.json rule", async () => {
      const now = new Date("2026-12-16T00:00:00Z");
      const lockfilePath = writeTempLockfile(createValidLockData());
      const fetchMock = vi.fn<typeof fetch>(async () =>
        jsonResponse({
          results: [
            {},
            {
              vulns: [
                {
                  id: "OSV-2026-1234",
                  aliases: ["CVE-2026-12345"],
                  summary: "Moderate issue in jsonlite",
                  database_specific: { severity: "MODERATE" },
                },
              ],
            },
          ],
        })
      );

      const ignoreRules = parseIgnoreRules(
        [
          {
            advisory: "CVE-2026-12345",
            package: "jsonlite",
            severity: "moderate",
            createdAt: "2026-12-16",
            expiresAt: "2027-01-15",
            reason: "Offline reference script only; waiting for CRAN patch.",
            owner: "fderuiter",
            followUp: "https://github.com/fderuiter/deruiter.dev/issues/9999",
          },
        ],
        now
      );

      const result = await runRenvAudit({
        lockfilePath,
        now,
        fetchImpl: fetchMock,
        ignoreRules,
        quiet: true,
      });

      expect(result.ok).toBe(true);
      expect(result.unhandledFindings).toEqual([]);
      expect(result.ignoredFindings).toHaveLength(1);
      expect(result.ignoredFindings[0].rule.advisory).toBe("CVE-2026-12345");
    });

    it("rejects expired ignore rules so expired waivers cannot mask advisories", async () => {
      const now = new Date("2026-12-16T00:00:00Z");
      const lockfilePath = writeTempLockfile(createValidLockData());
      const fetchMock = vi.fn<typeof fetch>(async () =>
        jsonResponse({
          results: [
            {},
            {
              vulns: [
                {
                  id: "CVE-2026-12345",
                  summary: "Moderate issue in jsonlite",
                  database_specific: { severity: "MODERATE" },
                },
              ],
            },
          ],
        })
      );

      const expiredRules = parseIgnoreRules(
        [
          {
            advisory: "CVE-2026-12345",
            package: "jsonlite",
            severity: "moderate",
            createdAt: "2026-11-01",
            expiresAt: "2026-12-01",
            reason: "Expired waiver.",
            owner: "fderuiter",
            followUp: "https://github.com/fderuiter/deruiter.dev/issues/9999",
          },
        ],
        now
      );

      const result = await runRenvAudit({
        lockfilePath,
        now,
        fetchImpl: fetchMock,
        ignoreRules: expiredRules,
        quiet: true,
      });

      expect(result.ok).toBe(false);
      expect(result.unhandledFindings).toHaveLength(1);
    });
  });

  describe("fail-closed error handling", () => {
    it("fails closed on non-200 HTTP response from OSV API", async () => {
      const lockfilePath = writeTempLockfile(createValidLockData());
      const fetchMock = vi.fn<typeof fetch>(async () =>
        jsonResponse({ message: "upstream unavailable" }, 503)
      );

      const result = await runRenvAudit({
        lockfilePath,
        now: new Date("2026-12-16T00:00:00Z"),
        fetchImpl: fetchMock,
        ignoreRules: [],
        quiet: true,
      });

      expect(result.ok).toBe(false);
      expect(result.error).toContain("HTTP 503");
    });

    it("fails closed on OSV request timeout / abort error", async () => {
      const lockfilePath = writeTempLockfile(createValidLockData());
      const fetchMock = vi.fn<typeof fetch>(async () => {
        const timeoutErr = new DOMException(
          "The operation was aborted due to timeout",
          "TimeoutError"
        );
        throw timeoutErr;
      });

      const result = await runRenvAudit({
        lockfilePath,
        now: new Date("2026-12-16T00:00:00Z"),
        timeoutMs: 50,
        fetchImpl: fetchMock,
        ignoreRules: [],
        quiet: true,
      });

      expect(result.ok).toBe(false);
      expect(result.error).toContain("OSV querybatch request failed");
    });

    it("throws on malformed OSV batch result count", async () => {
      const packages = [
        {
          name: "WINS",
          version: "1.5.1",
          source: "Repository",
          repository: "CRAN",
          hash: "0123456789abcdef0123456789abcdef",
        },
        {
          name: "jsonlite",
          version: "1.8.8",
          source: "Repository",
          repository: "CRAN",
          hash: "abcdef0123456789abcdef0123456789",
        },
      ];

      await expect(
        queryOsvCranBatch(packages, {
          fetchImpl: async () => jsonResponse({ results: [{}] }),
        })
      ).rejects.toThrow("malformed results");
    });
  });
});
