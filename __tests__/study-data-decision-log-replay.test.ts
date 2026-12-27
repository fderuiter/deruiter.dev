// @vitest-environment node
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_SEED,
  DEMO_301_STUDY,
  loadRecordedSdtmSuggestions,
  replayDecisionLog,
  runPipeline,
} from "@/lib/study-data";
import type { SuggestionDecisionLogExport } from "@/lib/study-data/types";

const DIR = path.join(import.meta.dirname, "fixtures/study-data/decision-log");
const read = (name: string) => readFileSync(path.join(DIR, name), "utf8");
const readLog = () =>
  JSON.parse(read("synthetic-log.json")) as SuggestionDecisionLogExport;

const set = loadRecordedSdtmSuggestions("DEMO-301")!;
const collected = runPipeline(DEMO_301_STUDY, {
  seed: DEFAULT_SEED,
  nSubjects: 8,
}).datasets.filter((dataset) => dataset.layer === "collected");

/** The derived datasets as the bytes the golden file holds. */
const replay = (log: SuggestionDecisionLogExport) =>
  `${JSON.stringify(replayDecisionLog(log, set, collected), null, 2)}\n`;
const sha256 = (text: string) =>
  createHash("sha256").update(text).digest("hex");

describe("decision log replay (#3534)", () => {
  it("rebuilds the derived dataset byte for byte", () => {
    const expected = sha256(read("seed-301-replay.json"));
    expect(sha256(replay(readLog()))).toBe(expected);
    expect(sha256(replay(readLog()))).toBe(expected);
  });

  it("covers an accept, an edit and a reject, and leaves the rejected column out", () => {
    const log = readLog();
    expect(log.synthetic).toBe(true);
    expect(log.entries.map((entry) => entry.action)).toEqual([
      "accepted",
      "edited",
      "rejected",
    ]);
    const rejected = set.suggestions.find(
      (item) => item.key === log.entries[2].suggestionId
    )!;
    const variables = replayDecisionLog(log, set, collected).flatMap((d) =>
      d.variables.map((v) => ({ source: v.source, name: v.name }))
    );
    expect(variables).toHaveLength(2);
    expect(variables.map((v) => v.source)).not.toContain(rejected.rawColumn);
    expect(variables.map((v) => v.name)).not.toContain(
      rejected.suggestedVariable
    );
  });

  it("gives the same bytes when only a reviewer reason changes", () => {
    const log = readLog();
    const changed = {
      ...log,
      entries: log.entries.map((entry) =>
        entry.action === "edited"
          ? { ...entry, reason: "A different reason" }
          : entry
      ),
    };
    expect(changed).not.toEqual(log);
    expect(replay(changed)).toBe(replay(log));
  });

  it("follows a reset back to pending", () => {
    const log = readLog();
    const [first] = log.entries;
    const reset = {
      ...first,
      action: "reset" as const,
      priorValue: first.newValue,
      newValue: first.priorValue,
    };
    expect(
      replayDecisionLog({ ...log, entries: [first, reset] }, set, collected)
    ).toEqual([]);
  });

  it("refuses a log for another study, version or suggestion", () => {
    const log = readLog();
    expect(() =>
      replayDecisionLog({ ...log, studyId: "OTHER" }, set, collected)
    ).toThrow(/OTHER/);
    expect(() =>
      replayDecisionLog({ ...log, suggesterVersion: "9.9.9" }, set, collected)
    ).toThrow(/9\.9\.9/);
    expect(() =>
      replayDecisionLog(
        { ...log, entries: [{ ...log.entries[0], suggestionId: "missing" }] },
        set,
        collected
      )
    ).toThrow(/entry 1/);
  });
});
