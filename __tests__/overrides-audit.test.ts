// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { fromAny } from "@total-typescript/shoehorn";
import { describe, expect, it, vi } from "vitest";
import {
  advisories,
  classifyPin,
  documentedPins,
  listPins,
  main,
  parseAuditReport,
  placements,
  removable,
  renderSummary,
  versionsOf,
  withoutPin,
  type PinResult,
} from "../scripts/overrides-audit";

/**
 * The npm overrides re-audit (#3671). The scratch installs need the
 * registry, so these tests cover the pure parts: reading pins, removing one,
 * comparing per installed copy, and the report. A live run is
 * `npm run audit:overrides`.
 */

const OVERRIDES = {
  qs: "^6.16.1",
  "markdownlint-cli": { "js-yaml": "~5.4.3", minimatch: "^11.0.1" },
  "@serwist/next": { zod: "$zod" },
};

describe("reading and removing pins", () => {
  it("lists global and scoped pins under SECURITY.md's names", () => {
    expect(listPins(OVERRIDES).map((pin) => pin.label)).toEqual([
      "qs",
      "markdownlint-cli > js-yaml",
      "markdownlint-cli > minimatch",
      "@serwist/next > zod",
    ]);
  });

  it("removes one scoped pin and keeps its siblings", () => {
    const [, yaml] = listPins(OVERRIDES);
    expect(withoutPin(OVERRIDES, yaml)).toEqual({
      qs: "^6.16.1",
      "markdownlint-cli": { minimatch: "^11.0.1" },
      "@serwist/next": { zod: "$zod" },
    });
  });

  it("drops a parent whose last pin is removed, and leaves the input alone", () => {
    const zod = listPins(OVERRIDES).at(-1)!;
    const before = structuredClone(OVERRIDES);
    expect(withoutPin(OVERRIDES, zod)).not.toHaveProperty("@serwist/next");
    expect(OVERRIDES).toEqual(before);
  });
});

describe("comparing per installed copy", () => {
  const lock = {
    packages: {
      "": {},
      "node_modules/minimatch": { version: "3.1.5" },
      "node_modules/typedoc/node_modules/minimatch": { version: "10.2.6" },
      "node_modules/markdownlint-cli/node_modules/minimatch": {
        version: "11.0.3",
      },
      "node_modules/minimatch-extra": { version: "1.0.0" },
    },
  };

  it("lists every copy of a package by path and version", () => {
    expect(placements(lock, "minimatch")).toEqual([
      "node_modules/markdownlint-cli/node_modules/minimatch@11.0.3",
      "node_modules/minimatch@3.1.5",
      "node_modules/typedoc/node_modules/minimatch@10.2.6",
    ]);
    expect(versionsOf(placements(lock, "minimatch"))).toEqual([
      "10.2.6",
      "11.0.3",
      "3.1.5",
    ]);
  });

  it("names each vulnerable copy, and only a package's own advisories", () => {
    const audit = {
      vulnerabilities: {
        minimatch: {
          via: [
            {
              name: "minimatch",
              url: "https://github.com/advisories/GHSA-g3hv-75wg-m249",
              severity: "moderate",
            },
          ],
          nodes: [
            "node_modules/minimatch",
            "node_modules/typedoc/node_modules/minimatch",
          ],
        },
        typedoc: { via: ["minimatch"], nodes: ["node_modules/typedoc"] },
      },
    };
    expect(advisories(audit)).toEqual([
      "GHSA-g3hv-75wg-m249 moderate at node_modules/minimatch",
      "GHSA-g3hv-75wg-m249 moderate at node_modules/typedoc/node_modules/minimatch",
    ]);
  });

  it("counts a new vulnerable copy as needed even when the advisory is already waived elsewhere", () => {
    const baseline = ["GHSA-g3hv-75wg-m249 moderate at node_modules/minimatch"];
    const without = [
      ...baseline,
      "GHSA-g3hv-75wg-m249 moderate at node_modules/markdownlint-cli/node_modules/minimatch",
    ];
    expect(classifyPin(baseline, without, [], [])).toBe("needed");
  });

  it("calls a pin that changes nothing no-effect, and one that moves versions no-new-advisory", () => {
    const placed = ["node_modules/qs@6.16.1"];
    expect(classifyPin([], [], placed, placed)).toBe("no-effect");
    expect(classifyPin([], [], placed, ["node_modules/qs@6.17.1"])).toBe(
      "no-new-advisory"
    );
  });
});

describe("failing closed on npm audit errors", () => {
  it("accepts exit 0 with empty vulnerabilities and exit 1 with populated vulnerabilities", () => {
    const clean = parseAuditReport({
      stdout: JSON.stringify({ vulnerabilities: {} }),
      status: 0,
    });
    expect(advisories(clean)).toEqual([]);

    const vulnerable = parseAuditReport({
      stdout: JSON.stringify({
        vulnerabilities: {
          qs: {
            via: [
              {
                name: "qs",
                url: "https://github.com/advisories/GHSA-1234-5678-90ab",
                severity: "high",
              },
            ],
            nodes: ["node_modules/qs"],
          },
        },
      }),
      status: 1,
    });
    expect(advisories(vulnerable)).toEqual([
      "GHSA-1234-5678-90ab high at node_modules/qs",
    ]);
  });

  it("rejects registry error JSON with message or error.summary and no vulnerabilities", () => {
    const withMessage = JSON.stringify({
      message:
        "request to https://registry.npmjs.org/-/npm/v1/security/audits/quick failed",
      error: { summary: "", detail: "" },
    });
    expect(() => parseAuditReport({ stdout: withMessage, status: 1 })).toThrow(
      /request to https:\/\/registry\.npmjs\.org/
    );

    const withSummary = JSON.stringify({
      error: {
        code: "EAUDITNOPJSON",
        summary: "audit endpoint returned an error",
        detail: "503 Service Unavailable",
      },
    });
    expect(() => parseAuditReport({ stdout: withSummary, status: 1 })).toThrow(
      /audit endpoint returned an error/
    );
  });

  it("rejects invalid JSON and non-object JSON payloads", () => {
    expect(() =>
      parseAuditReport({
        stdout: "",
        stderr: "npm ERR! network error",
        status: 1,
      })
    ).toThrow(/invalid JSON.*network error/i);

    expect(() => parseAuditReport({ stdout: "{not-json", status: 1 })).toThrow(
      /invalid JSON/i
    );

    for (const payload of ["null", "[]", '"ok"', "42"]) {
      expect(() => parseAuditReport({ stdout: payload, status: 0 })).toThrow(
        /non-object JSON payload/
      );
    }
  });

  it("rejects missing or non-object vulnerabilities", () => {
    for (const payload of [
      {},
      { vulnerabilities: null },
      { vulnerabilities: [] },
      { vulnerabilities: "none" },
    ]) {
      expect(() =>
        parseAuditReport({ stdout: JSON.stringify(payload), status: 0 })
      ).toThrow(/missing valid vulnerabilities object/);
    }
  });

  it("rejects signal-terminated runs, exit code 2, and exit code 1 with empty vulnerabilities", () => {
    expect(() =>
      parseAuditReport({
        stdout: JSON.stringify({ vulnerabilities: {} }),
        status: null,
        signal: "SIGTERM",
      })
    ).toThrow(/SIGTERM/);

    expect(() =>
      parseAuditReport({
        stdout: JSON.stringify({
          vulnerabilities: { qs: { via: [], nodes: ["node_modules/qs"] } },
        }),
        status: 2,
      })
    ).toThrow(/status 2/);

    expect(() =>
      parseAuditReport({
        stdout: JSON.stringify({ vulnerabilities: {} }),
        status: 1,
      })
    ).toThrow(/exited 1 with empty vulnerabilities/);

    expect(() =>
      parseAuditReport({
        stdout: JSON.stringify({ vulnerabilities: {} }),
        status: null,
      })
    ).toThrow(/status null/);
  });

  it("throws from advisories() when given an error payload or invalid vulnerabilities", () => {
    expect(() =>
      advisories(
        fromAny({
          message: "registry unreachable",
          error: { summary: "", detail: "" },
        })
      )
    ).toThrow(/registry unreachable/);

    expect(() =>
      advisories(
        fromAny({
          error: { summary: "audit failed" },
          vulnerabilities: {},
        })
      )
    ).toThrow(/audit failed/);

    expect(() => advisories(fromAny({}))).toThrow(
      /missing valid vulnerabilities object/
    );
    expect(() => advisories(fromAny({ vulnerabilities: null }))).toThrow(
      /missing valid vulnerabilities object/
    );
    expect(() => advisories(fromAny({ vulnerabilities: [] }))).toThrow(
      /missing valid vulnerabilities object/
    );
  });
});

describe("SECURITY.md and the report", () => {
  it("reads the pins SECURITY.md keeps for a reason that is not a vulnerability", () => {
    const security = fs.readFileSync(
      path.resolve(process.cwd(), "SECURITY.md"),
      "utf8"
    );
    expect([...documentedPins(security)]).toEqual([
      "isomorphic-dompurify > jsdom",
    ]);
  });

  it("lists every pin and counts the ones that could go", () => {
    const pins = listPins(OVERRIDES);
    const results: PinResult[] = [
      {
        pin: pins[0],
        status: "needed",
        addedAdvisories: ["GHSA-x moderate at node_modules/qs"],
        versionsWith: ["6.16.1"],
        versionsWithout: ["6.15.1"],
      },
      {
        pin: pins[2],
        status: "no-effect",
        addedAdvisories: [],
        versionsWith: ["11.0.3"],
        versionsWithout: ["11.0.3"],
      },
      {
        pin: pins[3],
        status: "documented",
        addedAdvisories: [],
        versionsWith: ["4.6.7"],
        versionsWithout: ["4.6.5", "4.6.7"],
      },
    ];
    expect(removable(results).map((result) => result.pin.label)).toEqual([
      "markdownlint-cli > minimatch",
    ]);
    const summary = renderSummary(results);
    expect(summary).toContain("3 pins checked; 1 could go.");
    expect(summary).toContain(
      "| `markdownlint-cli > minimatch` | `^11.0.1` | **drop: no effect** | 11.0.3 | none |"
    );
    expect(summary).toContain("kept: reason in SECURITY.md");
  });

  it("exits 1 under --check on removable or errored pins and 0 on clean pins", () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const pins = listPins(OVERRIDES);
    const neededAndDocumented: PinResult[] = [
      {
        pin: pins[0],
        status: "needed",
        addedAdvisories: ["GHSA-x moderate at node_modules/qs"],
        versionsWith: ["6.16.1"],
        versionsWithout: ["6.15.1"],
      },
      {
        pin: pins[3],
        status: "documented",
        addedAdvisories: [],
        versionsWith: ["4.6.7"],
        versionsWithout: ["4.6.5"],
      },
    ];
    try {
      expect(main(["--check"], () => neededAndDocumented)).toBe(0);
      expect(
        main(["--check"], () => [
          ...neededAndDocumented,
          {
            pin: pins[2],
            status: "no-effect",
            addedAdvisories: [],
            versionsWith: ["11.0.3"],
            versionsWithout: ["11.0.3"],
          },
        ])
      ).toBe(1);
      expect(
        main(["--check"], () => [
          ...neededAndDocumented,
          {
            pin: pins[1],
            status: "no-new-advisory",
            addedAdvisories: [],
            versionsWith: ["5.4.3"],
            versionsWithout: ["5.4.4"],
          },
        ])
      ).toBe(1);
      expect(
        main(["--check"], () => [
          ...neededAndDocumented,
          {
            pin: pins[1],
            status: "error",
            addedAdvisories: [],
            versionsWith: ["5.4.3"],
            versionsWithout: [],
            error: "registry timeout",
          },
        ])
      ).toBe(1);
      // Without --check, monthly reporting exits 0 even when a pin can go.
      expect(
        main([], () => [
          {
            pin: pins[2],
            status: "no-effect",
            addedAdvisories: [],
            versionsWith: ["11.0.3"],
            versionsWithout: ["11.0.3"],
          },
        ])
      ).toBe(0);
      // With --check --allow-removable (Dependabot PRs), removable pins exit 0,
      // while audit errors still exit 1.
      expect(
        main(["--check", "--allow-removable"], () => [
          {
            pin: pins[2],
            status: "no-effect",
            addedAdvisories: [],
            versionsWith: ["11.0.3"],
            versionsWithout: ["11.0.3"],
          },
        ])
      ).toBe(0);
      expect(
        main(["--check", "--allow-removable"], () => [
          {
            pin: pins[0],
            status: "error",
            addedAdvisories: [],
            versionsWith: ["6.16.1"],
            versionsWithout: [],
            error: "registry unavailable",
          },
        ])
      ).toBe(1);
    } finally {
      logSpy.mockRestore();
    }
  });
});
