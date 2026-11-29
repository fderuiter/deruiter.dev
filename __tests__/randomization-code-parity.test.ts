// @vitest-environment node
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import { RANDOMIZATION_PARITY_PROFILES } from "@/lib/randomization/code-generation";
import { runRandomizationCodeParity } from "../scripts/randomization-code-parity";

/**
 * The parity runner (#4013, #4014): a configured runtime that runs and
 * passes gives `match`; a missing or unstartable runtime gives
 * `unexecuted`, never a pass.
 */

function present(command: string): boolean {
  return spawnSync(command, ["--version"], { encoding: "utf8" }).status === 0;
}

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

describe("randomization code parity runner", () => {
  it("reports SAS and Stata as unexecuted when no licensed runtime is configured", async () => {
    delete process.env.RANDOMIZATION_PARITY_SAS;
    delete process.env.RANDOMIZATION_PARITY_STATA;
    const report = await runRandomizationCodeParity({
      languages: ["sas", "stata"],
    });
    expect(report.results).toHaveLength(
      2 * RANDOMIZATION_PARITY_PROFILES.length
    );
    expect(report.results.every((r) => r.status === "unexecuted")).toBe(true);
    // SAS and Stata have no dynamic script, so only static is listed.
    expect(new Set(report.results.map((r) => r.mode))).toEqual(
      new Set(["static"])
    );
    expect(report.summary.match).toBe(0);
  });

  it("never counts a runtime that can't start as a pass", async () => {
    process.env.RANDOMIZATION_PARITY_PYTHON = "/nonexistent/python3";
    const report = await runRandomizationCodeParity({ languages: ["python"] });
    expect(report.runtimes.python.version).toBeNull();
    expect(report.results.length).toBe(
      2 * RANDOMIZATION_PARITY_PROFILES.length
    );
    expect(report.results.every((r) => r.status === "unexecuted")).toBe(true);
  });

  it.skipIf(!present("python3"))(
    "matches every Python profile, static and dynamic",
    async () => {
      const report = await runRandomizationCodeParity({
        languages: ["python"],
      });
      expect(report.runtimes.python.version).toMatch(/^Python 3\./);
      expect(report.summary).toEqual({
        match: 2 * RANDOMIZATION_PARITY_PROFILES.length,
        mismatch: 0,
        unexecuted: 0,
      });
    }
  );

  it.skipIf(!present("Rscript"))(
    "matches every R profile, static and dynamic",
    async () => {
      const report = await runRandomizationCodeParity({ languages: ["r"] });
      expect(report.summary).toEqual({
        match: 2 * RANDOMIZATION_PARITY_PROFILES.length,
        mismatch: 0,
        unexecuted: 0,
      });
    },
    60_000
  );
});
