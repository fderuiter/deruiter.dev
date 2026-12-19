import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  ALLOWLIST_FILE,
  CORE_TARGETS,
  CRF_PRESET_IDS,
  CRF_USDM_FILE,
  CORE_VIEWS,
  RECORDED_EXAMPLES_PER_RULE,
  EXPORT_NOTES_FILE,
  GATE_FINDINGS_FILE,
  capLines,
  coreIssues,
  exportCoreInputs,
  exportCrfInputs,
  findingLine,
  gateCounts,
  lineDifference,
  parseAllowlist,
  reconcile,
  reconcileCrf,
  reconcileCrfFolder,
  reconcileFolder,
  recordFindings,
  renderReconciliation,
  substituteCtVersion,
  type AllowlistEntry,
  type CrfIssue,
} from "../scripts/study-data-core";

const root = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "study-data-core-"));

afterAll(() => {
  fs.rmSync(scratch, { recursive: true, force: true });
});

const entry = (overrides: Partial<AllowlistEntry> = {}): AllowlistEntry => ({
  target: "sdtm",
  coreId: "CORE-000001",
  dataset: "DM",
  category: "by-design",
  reason: "Intended.",
  ...overrides,
});

const report = (rows: Record<string, unknown>[]) => ({ Issue_Summary: rows });

describe("CDISC CORE reconciliation (#2603)", () => {
  it("validates the checked-in allowlist and tracks every defect by issue", () => {
    const entries = parseAllowlist(JSON.parse(read(ALLOWLIST_FILE)));
    expect(entries.length).toBeGreaterThan(0);
    for (const value of entries.filter((item) => item.category === "defect")) {
      expect(value.issue, `${value.coreId} ${value.dataset}`).toBeGreaterThan(
        0
      );
    }
  });

  it.each([
    [{ entries: "no" }, /no entries array/],
    [{ entries: [entry({ target: "send" as "sdtm" })] }, /unknown target/],
    [{ entries: [entry({ coreId: "SD-001" })] }, /no CORE rule id/],
    [{ entries: [entry({ dataset: "" })] }, /names no dataset/],
    [{ entries: [entry({ category: "fine" as "defect" })] }, /no known/],
    [{ entries: [entry({ category: "defect" })] }, /no tracking issue/],
    [{ entries: [entry({ reason: " " })] }, /gives no reason/],
    [{ entries: [entry(), entry()] }, /repeats sdtm CORE-000001 DM/],
    [
      { entries: [entry({ presets: ["oncology_recist"] })] },
      /presets on a pipeline target/,
    ],
    [
      { entries: [entry({ target: "crf-usdm", presets: ["no_such_preset"] })] },
      /unknown CRF Studio preset/,
    ],
  ])("rejects a malformed allowlist %#", (json, message) => {
    expect(() => parseAllowlist(json)).toThrow(message);
  });

  it("reads CORE's summary rows for datasets and USDM entities", () => {
    expect(
      coreIssues(
        "usdm",
        report([
          {
            core_id: "CORE-000419",
            entity: "Encounter",
            issues: 14,
            message: "m",
          },
        ])
      )
    ).toEqual([
      {
        target: "usdm",
        coreId: "CORE-000419",
        dataset: "Encounter",
        issues: 14,
        message: "m",
      },
    ]);
    expect(() => coreIssues("sdtm", {})).toThrow(/no Issue_Summary/);
  });

  it("fails an unexplained finding and a stale entry, and ignores targets that did not run", () => {
    const issues = coreIssues(
      "sdtm",
      report([
        { core_id: "CORE-000001", dataset: "DM", issues: 2, message: "known" },
        { core_id: "CORE-000002", dataset: "AE", issues: 1, message: "new" },
      ])
    );
    const allowlist = [
      entry(),
      entry({ coreId: "CORE-000003", dataset: "TS" }),
      entry({ target: "adam", coreId: "CORE-000004", dataset: "ADSL" }),
    ];
    const result = reconcile(issues, allowlist, ["sdtm"]);
    expect(result.explained.map(({ issue }) => issue.coreId)).toEqual([
      "CORE-000001",
    ]);
    expect(result.unexplained.map((issue) => issue.coreId)).toEqual([
      "CORE-000002",
    ]);
    expect(result.stale.map((value) => value.coreId)).toEqual(["CORE-000003"]);
  });

  it("renders the failures, the CT substitution and the per-dataset comparison", () => {
    const issues = coreIssues(
      "sdtm",
      report([
        { core_id: "CORE-000001", dataset: "DM", issues: 2, message: "a|b" },
        { core_id: "CORE-000002", dataset: "AE", issues: 1, message: "new" },
      ])
    );
    const result = reconcile(
      issues,
      [entry({ category: "defect", issue: 42 }), entry({ dataset: "TS" })],
      ["sdtm"]
    );
    const markdown = renderReconciliation({
      notes: { declaredCt: "2026-09-25", validatedCt: "2026-03-27" },
      engine: "CDISC CORE v0",
      skipped: [{ target: "adam", reason: "No rules." }],
      issues,
      result,
      gate: gateCounts({
        findings: [
          { dataset: "AE", ruleId: "SD-033" },
          { dataset: "AE", ruleId: "SD-033" },
        ],
      }),
    });
    expect(markdown).toContain(
      "**1 unexplained CORE finding(s) and 1 stale allowlist entry.**"
    );
    expect(markdown).toContain(
      "validated against 2026-03-27, the newest release in CORE's cache; the pipeline declares 2026-09-25"
    );
    expect(markdown).toContain("- Not run for adam: No rules.");
    expect(markdown).toContain("| sdtm | CORE-000002 | AE | 1 | new |");
    expect(markdown).toContain("- sdtm CORE-000001 TS");
    expect(markdown).toContain("| AE | CORE-000002 (1) | SD-033 (2) |");
    expect(markdown).toContain("| DM | CORE-000001 (2) | none |");
    expect(markdown).toContain("| defect (#42) |");
  });

  it("says plainly when everything is explained", () => {
    const issues = coreIssues(
      "sdtm",
      report([
        { core_id: "CORE-000001", dataset: "DM", issues: 1, message: "m" },
      ])
    );
    const markdown = renderReconciliation({
      notes: { declaredCt: "2026-03-27", validatedCt: "2026-03-27" },
      engine: "CDISC CORE v0",
      skipped: [],
      issues,
      result: reconcile(issues, [entry()], ["sdtm"]),
      gate: new Map(),
    });
    expect(markdown).toContain(
      "Every CORE finding is explained (1 rule and dataset pairs)."
    );
    expect(markdown).toContain("- Controlled terminology: 2026-03-27");
    expect(markdown).not.toContain("## Unexplained findings");
  });

  it("substitutes a cached CT release and rejects one that is not a date", () => {
    expect(
      substituteCtVersion(
        'Version="2026-09-25" OID="STD.CT.SDTM.2026-09-25"',
        "2026-09-25",
        "2026-03-27"
      )
    ).toBe('Version="2026-03-27" OID="STD.CT.SDTM.2026-03-27"');
    expect(() => substituteCtVersion("", "2026-09-25", "latest")).toThrow(
      /YYYY-MM-DD/
    );
  });

  it("exports the SDTM and ADaM Dataset-JSON, both Define-XML files, the USDM fixture and the gate's findings", async () => {
    const out = path.join(scratch, "export");
    const written = await exportCoreInputs(out, { ctVersion: "2026-03-27" });
    for (const target of CORE_TARGETS) {
      if (target.define) expect(written).toContain(target.define);
      expect(
        written.some((file) => file.startsWith(`${target.dataDir}/`))
      ).toBe(true);
    }
    expect(written).toContain("m5/datasets/tabulations/sdtm/dm.json");
    expect(written).toContain("m5/datasets/analysis/adam/adsl.json");
    expect(written.some((file) => file.endsWith(".xpt"))).toBe(false);
    const define = fs.readFileSync(
      path.join(out, "m5/datasets/tabulations/sdtm/define.xml"),
      "utf8"
    );
    expect(define).toContain('Version="2026-03-27"');
    expect(define).not.toContain("2026-09-25");
    expect(
      JSON.parse(fs.readFileSync(path.join(out, EXPORT_NOTES_FILE), "utf8"))
    ).toMatchObject({ declaredCt: "2026-09-25", validatedCt: "2026-03-27" });
    const gate = JSON.parse(
      fs.readFileSync(path.join(out, GATE_FINDINGS_FILE), "utf8")
    );
    expect(Array.isArray(gate.findings)).toBe(true);
  });

  it("reconciles a folder of reports and needs a report or skip note per target", () => {
    const input = path.join(scratch, "export");
    const reports = path.join(scratch, "reports");
    fs.mkdirSync(reports, { recursive: true });
    const allowlist = path.join(scratch, "allowlist.json");
    fs.writeFileSync(allowlist, JSON.stringify({ entries: [entry()] }));
    fs.writeFileSync(
      path.join(reports, "sdtm.json"),
      JSON.stringify(
        report([
          { core_id: "CORE-000001", dataset: "DM", issues: 1, message: "m" },
        ])
      )
    );
    expect(() => reconcileFolder(input, reports, allowlist, "x")).toThrow(
      /No CORE report or skip note for adam/
    );
    fs.writeFileSync(path.join(reports, "adam.skipped"), "No rules.\n");
    fs.writeFileSync(
      path.join(reports, "usdm.json"),
      JSON.stringify(report([]))
    );
    const { markdown, failed } = reconcileFolder(
      input,
      reports,
      allowlist,
      "CDISC CORE test"
    );
    expect(failed).toBe(false);
    expect(markdown).toContain("- Engine: CDISC CORE test");
    expect(markdown).toContain("- Not run for adam: No rules.");
  });
});

describe("recording CORE findings for every view (#2992)", () => {
  const detail = (overrides: Record<string, unknown> = {}) => ({
    core_id: "CORE-000529",
    dataset: "LB",
    USUBJID: "DEMO-301-0001",
    SEQ: 3,
    row: 7,
    variables: ["LBDY", "LBDTC"],
    values: [4, "2026-01-04"],
    ...overrides,
  });
  const rulesReport = (status = "ISSUE REPORTED") => [
    {
      core_id: "CORE-000529",
      cdisc_rule_id: "CG0006",
      fda_rule_id: "",
      message: "--DY is not correctly calculated.",
      status,
    },
  ];
  const sdtmReport = (details: Record<string, unknown>[], status?: string) => ({
    Conformance_Details: { CORE_Engine_Version: "0.17.1" },
    Issue_Details: details,
    Rules_Report: rulesReport(status),
  });

  it("writes a finding as rule, dataset, subject and sequence, and values", () => {
    expect(findingLine(detail())).toBe(
      "CORE-000529 LB DEMO-301-0001#3 LBDY=4|LBDTC=2026-01-04"
    );
    expect(findingLine(detail({ SEQ: null, values: [null, ""] }))).toBe(
      "CORE-000529 LB DEMO-301-0001#7 LBDY=-|LBDTC=-"
    );
    expect(
      findingLine({
        core_id: "CORE-000419",
        entity: "Activity",
        instance_id: "act_dm",
        attributes: ["nextId"],
        values: ["act_vs"],
      })
    ).toBe("CORE-000419 Activity act_dm nextId=act_vs");
  });

  it("caps the examples per rule and dataset but keeps the full count", () => {
    const lines = Array.from(
      { length: RECORDED_EXAMPLES_PER_RULE + 5 },
      (_, index) =>
        `CORE-000529 LB DEMO-301-${String(index).padStart(4, "0")}#1 -`
    ).reverse();
    const capped = capLines([...lines, "CORE-000001 DM DEMO-301-0001#1 -"]);
    expect(capped.counts).toEqual({
      "CORE-000001 DM": 1,
      "CORE-000529 LB": RECORDED_EXAMPLES_PER_RULE + 5,
    });
    expect(capped.lines).toHaveLength(RECORDED_EXAMPLES_PER_RULE + 1);
    expect(capped.lines).toEqual([...capped.lines].sort());
  });

  it("diffs findings by count, so a duplicate line still counts", () => {
    expect(lineDifference(["a", "b", "b"], ["b", "c"])).toEqual({
      added: ["c"],
      removed: ["a", "b"],
    });
  });

  it("records the default view in full and each scenario as its change", () => {
    const inputs = path.join(scratch, "views-in");
    const reports = path.join(scratch, "views-out");
    for (const view of CORE_VIEWS) {
      fs.mkdirSync(path.join(inputs, view), { recursive: true });
      fs.writeFileSync(
        path.join(inputs, view, EXPORT_NOTES_FILE),
        JSON.stringify({
          view,
          inputSha256: `sha-${view}`,
          declaredCt: "2026-09-25",
          validatedCt: "2026-03-27",
        })
      );
      fs.mkdirSync(path.join(reports, view), { recursive: true });
      const scenario = view === "impossible-date";
      fs.writeFileSync(
        path.join(reports, view, "sdtm.json"),
        JSON.stringify(
          sdtmReport(
            scenario ? [detail(), detail({ SEQ: 4 })] : [detail()],
            scenario ? "ISSUE REPORTED" : "SUCCESS"
          )
        )
      );
    }
    fs.writeFileSync(
      path.join(reports, "default", "usdm.json"),
      JSON.stringify({ Issue_Details: [], Rules_Report: [] })
    );
    const crfInputs = path.join(scratch, "crf-in");
    const crfReports = path.join(scratch, "crf-out");
    for (const preset of CRF_PRESET_IDS) {
      fs.mkdirSync(path.join(crfInputs, preset), { recursive: true });
      fs.writeFileSync(
        path.join(crfInputs, preset, EXPORT_NOTES_FILE),
        JSON.stringify({
          preset,
          inputSha256: `sha-${preset}`,
          declaredCt: "2026-09-25",
          validatedCt: "2026-03-27",
        })
      );
      fs.mkdirSync(path.join(crfReports, preset), { recursive: true });
      fs.writeFileSync(
        path.join(crfReports, preset, "usdm.json"),
        JSON.stringify({
          Conformance_Details: { CORE_Engine_Version: "0.17.1" },
          Issue_Details:
            preset === CRF_PRESET_IDS[0]
              ? [
                  {
                    core_id: "CORE-000419",
                    entity: "Encounter",
                    instance_id: "enc_1",
                    attributes: ["nextId"],
                    values: ["enc_2"],
                  },
                ]
              : [],
          Rules_Report:
            preset === CRF_PRESET_IDS[0]
              ? [{ core_id: "CORE-000419", status: "ISSUE REPORTED" }]
              : [],
        })
      );
    }
    const options = {
      tag: "v0.17.1",
      commit: "a".repeat(40),
      crf: { inputsDir: crfInputs, reportsDir: crfReports },
    };
    expect(() => recordFindings(inputs, reports, options)).toThrow(
      /No CORE report or skip note for the default adam/
    );
    fs.writeFileSync(
      path.join(reports, "default", "adam.skipped"),
      "No ADaMIG rules.\n"
    );
    const recorded = recordFindings(inputs, reports, options);
    expect(recorded.lock).toEqual({
      engine: "CDISC CORE",
      tag: "v0.17.1",
      commit: "a".repeat(40),
      standards: {
        sdtm: "SDTMIG 3.4",
        adam: "not run: No ADaMIG rules.",
        usdm: "USDM 4.0",
      },
      ct: { declared: "2026-09-25", validated: "2026-03-27" },
    });
    expect(recorded.rules.sdtm["CORE-000529"]).toEqual({
      status: "SUCCESS",
      cdisc: "CG0006",
      fda: "",
      message: "--DY is not correctly calculated.",
    });
    expect(recorded.views.default.sdtm.lines).toEqual([
      "CORE-000529 LB DEMO-301-0001#3 LBDY=4|LBDTC=2026-01-04",
    ]);
    expect(recorded.views["impossible-date"]).toEqual({
      inputSha256: "sha-impossible-date",
      added: {
        lines: ["CORE-000529 LB DEMO-301-0001#4 LBDY=4|LBDTC=2026-01-04"],
        counts: { "CORE-000529 LB": 1 },
      },
      removed: { lines: [], counts: {} },
      status: { "CORE-000529": "ISSUE REPORTED" },
    });
    expect(recorded.views["unit-change"]?.added.lines).toEqual([]);
    expect(Object.keys(recorded.crf)).toEqual([...CRF_PRESET_IDS]);
    expect(recorded.crf[CRF_PRESET_IDS[0]]).toEqual({
      inputSha256: `sha-${CRF_PRESET_IDS[0]}`,
      usdm: {
        lines: ["CORE-000419 Encounter enc_1 nextId=enc_2"],
        counts: { "CORE-000419 Encounter": 1 },
      },
      status: { "CORE-000419": "ISSUE REPORTED" },
    });
    expect(recorded.crf[CRF_PRESET_IDS[1]]?.usdm.lines).toEqual([]);

    const notesFile = path.join(
      crfInputs,
      CRF_PRESET_IDS[1],
      EXPORT_NOTES_FILE
    );
    const goodNotes = fs.readFileSync(notesFile, "utf8");
    fs.writeFileSync(
      notesFile,
      JSON.stringify({ ...JSON.parse(goodNotes), validatedCt: "2025-12-19" })
    );
    expect(() => recordFindings(inputs, reports, options)).toThrow(
      /validated against CT 2025-12-19, the pipeline against 2026-03-27/
    );
    fs.writeFileSync(notesFile, goodNotes);

    fs.writeFileSync(
      path.join(reports, "duplicate-record", "sdtm.json"),
      JSON.stringify({
        ...sdtmReport([detail()]),
        Conformance_Details: { CORE_Engine_Version: "0.16.0" },
      })
    );
    expect(() => recordFindings(inputs, reports, options)).toThrow(
      /duplicate-record report is from CORE 0.16.0, not v0.17.1/
    );
  });
});

describe("CORE on CRF Studio USDM exports (#3051)", () => {
  const crfEntry = (overrides: Partial<AllowlistEntry> = {}): AllowlistEntry =>
    entry({
      target: "crf-usdm",
      coreId: "CORE-000419",
      dataset: "Encounter",
      category: "core-limitation",
      ...overrides,
    });
  const crfIssue = (preset: string, dataset = "Encounter"): CrfIssue => ({
    target: "usdm",
    coreId: "CORE-000419",
    dataset,
    issues: 2,
    message: "next and previous ids do not chain.",
    preset,
  });

  it("explains a finding on the presets an entry names, or on all of them", () => {
    const presets = ["a", "b"];
    const all = reconcileCrf(
      [crfIssue("a"), crfIssue("b")],
      [crfEntry()],
      presets
    );
    expect(all.explained).toHaveLength(2);
    expect(all.unexplained).toEqual([]);
    expect(all.stale).toEqual([]);

    const narrow = reconcileCrf(
      [crfIssue("a"), crfIssue("b")],
      [crfEntry({ presets: ["a"] })],
      presets
    );
    expect(narrow.unexplained).toEqual([crfIssue("b")]);
  });

  it("calls an entry stale on each preset it covers that no longer reports it", () => {
    const result = reconcileCrf(
      [crfIssue("a")],
      [crfEntry(), entry()],
      ["a", "b"]
    );
    expect(result.stale).toEqual([{ entry: crfEntry(), presets: ["b"] }]);
  });

  it("ignores pipeline entries and findings on another entity", () => {
    const result = reconcileCrf(
      [crfIssue("a", "Activity")],
      [entry({ target: "usdm", coreId: "CORE-000419", dataset: "Activity" })],
      ["a"]
    );
    expect(result.unexplained).toHaveLength(1);
    expect(result.stale).toEqual([]);
  });

  it("exports every preset with notes and reconciles a folder of reports", async () => {
    const inputs = path.join(scratch, "crf-export");
    await exportCrfInputs(inputs, { ctVersion: "2026-03-27" });
    for (const preset of CRF_PRESET_IDS) {
      const notes = JSON.parse(
        fs.readFileSync(path.join(inputs, preset, EXPORT_NOTES_FILE), "utf8")
      );
      expect(notes.preset).toBe(preset);
      expect(notes.validatedCt).toBe("2026-03-27");
      expect(fs.existsSync(path.join(inputs, preset, CRF_USDM_FILE))).toBe(
        true
      );
    }

    const reports = path.join(scratch, "crf-reports");
    for (const preset of CRF_PRESET_IDS) {
      fs.mkdirSync(path.join(reports, preset), { recursive: true });
      fs.writeFileSync(
        path.join(reports, preset, "usdm.json"),
        JSON.stringify(report([]))
      );
    }
    const allowlist = path.join(scratch, "crf-allowlist.json");
    fs.writeFileSync(allowlist, JSON.stringify({ entries: [crfEntry()] }));
    const stale = reconcileCrfFolder(inputs, reports, allowlist, "CORE test");
    expect(stale.failed).toBe(true);
    expect(stale.markdown).toContain("## Stale allowlist entries");

    fs.writeFileSync(allowlist, JSON.stringify({ entries: [] }));
    const clean = reconcileCrfFolder(inputs, reports, allowlist, "CORE test");
    expect(clean.failed).toBe(false);
    expect(clean.markdown).toContain(
      `Every CORE finding on the ${CRF_PRESET_IDS.length} preset exports is explained`
    );
    expect(clean.markdown).toContain("validated against 2026-03-27");
  });
});

describe("study-data-core.yml (#2603)", () => {
  const workflow = read(".github/workflows/study-data-core.yml");

  it("pins CORE to a tag and the commit it must resolve to", () => {
    expect(workflow).toMatch(/CORE_TAG: v\d+\.\d+\.\d+/);
    expect(workflow).toMatch(/CORE_COMMIT: [0-9a-f]{40}/);
    expect(workflow).toContain('if [ "$actual" != "$CORE_COMMIT" ]; then');
    expect(workflow).toContain("--require-hashes --no-deps");
    expect(workflow).toContain("-r scripts/study-data-core-constraints.txt");
    expect(workflow).toContain("--no-deps --no-build-isolation");
  });

  // #3706: CORE v1.0.0, like v0.17.1, refuses any Python but 3.12, and ubuntu-latest moved
  // to 3.14, so the job pins the interpreter and builds the venv from it.
  it("builds the CORE venv on a pinned Python 3.12, not the image's python3", () => {
    expect(workflow).toMatch(
      /uses: actions\/setup-python@[0-9a-f]{40} # v\d+\.\d+\.\d+\n\s+with:\n\s+python-version: "3\.12"\n/
    );
    expect(workflow).toContain(
      "PYTHON: ${{ steps.python.outputs.python-path }}"
    );
    expect(workflow).toContain('"$PYTHON" -m venv "$RUNNER_TEMP/core-venv"');
    expect(workflow).not.toMatch(/^\s*python3 /m);
  });

  it("configures pip caching keyed on the CORE constraints file under Setup Python", () => {
    const setupPythonStep = workflow
      .split(/\n\s+-\s+name:\s+/)
      .find((step) => step.startsWith("Setup Python"));
    expect(setupPythonStep).toBeDefined();
    expect(setupPythonStep).toMatch(/uses: actions\/setup-python@/);
    expect(setupPythonStep).toContain('cache: "pip"');
    expect(setupPythonStep).toContain(
      'cache-dependency-path: "scripts/study-data-core-constraints.txt"'
    );
    expect(setupPythonStep).toMatch(
      /with:\n\s+python-version: "3\.12"\n\s+cache: "pip"\n\s+cache-dependency-path: "scripts\/study-data-core-constraints\.txt"/
    );
  });

  it("runs on study data changes and weekly, bounded, and outside ci.yml", () => {
    expect(workflow).toContain('- "lib/study-data/**"');
    expect(workflow).toMatch(/schedule:\n\s+- cron:/);
    expect(workflow).toMatch(/timeout-minutes: \d+/);
    expect(workflow).toContain("permissions:\n  contents: read");
    // ci.yml may check manifest parity for scripts/study-data-core-constraints.txt
    // in security-gate, but must never invoke the CORE workflow or runner scripts.
    expect(read(".github/workflows/ci.yml")).not.toMatch(
      /study-data-core(?!-constraints\.txt\b)/
    );
  });

  it("runs CORE over every view and fails when the recorded findings are stale", () => {
    expect(workflow).toContain("study-data-core.ts export-views");
    expect(workflow).toContain("scripts/study-data-core-views.sh");
    expect(workflow).toContain("study-data-core.ts record");
    expect(workflow).toContain("study-data-core.ts export-crf");
    expect(workflow).toContain("study-data-core.ts reconcile-crf");
    expect(workflow).toContain('- "lib/crf/**"');
    expect(workflow).toContain('git diff --quiet -- "$file"');
    expect(workflow).toContain("name: study-data-core-recorded-findings");
  });

  const triggers = () =>
    workflow.slice(
      workflow.indexOf("\non:\n"),
      workflow.indexOf("\nconcurrency:")
    );
  const pushPaths = () => {
    const push = triggers().slice(
      triggers().indexOf("  push:"),
      triggers().indexOf("  pull_request:")
    );
    return [...push.matchAll(/- "(.*)"/g)].map((match) => match[1]);
  };
  /** The path prefixes the scope job's pattern matches, as push globs. */
  const scopePaths = () => {
    const pattern = /grep -qE '\^\((.*)\)'/.exec(workflow)?.[1] ?? "";
    return pattern
      .split("|")
      .map((entry) =>
        entry.endsWith("$")
          ? entry.slice(0, -1).replace(/\\\./g, ".")
          : entry.endsWith("/")
            ? `${entry}**`
            : `${entry}*`
      );
  };

  // #3090: lib/clinical-standards holds the profile, USDM schema and CT both
  // exports build on, so a change there must run CORE on the PR and on main.
  it("runs on every module the validated exports are built from (0 omitted transitive imports)", async () => {
    const { buildStudyDataCoreInputs, matchesCiGlob } =
      await import("../scripts/generate-ci-inputs");
    const derived = buildStudyDataCoreInputs(process.cwd());
    const push = pushPaths();
    const scope = scopePaths();
    const scopeRegex = new RegExp(
      /grep -qE '(\^\(.*\))'/.exec(workflow)?.[1] ?? "(?!)"
    );

    for (const paths of [push, scope]) {
      for (const dir of [
        "lib/study-data",
        "lib/crf",
        "lib/clinical-standards",
        "lib/randomization",
        "lib/utils",
      ]) {
        expect(paths).toContain(`${dir}/**`);
      }
    }

    const omittedFromPush = derived.transitiveModules.filter(
      (mod) => !push.some((glob) => matchesCiGlob(mod, glob))
    );
    const omittedFromScope = derived.transitiveModules.filter(
      (mod) => !scopeRegex.test(mod)
    );
    expect(omittedFromPush).toEqual([]);
    expect(omittedFromScope).toEqual([]);
  });

  // The ruleset requires this check (ADR 0039, amendment 2026-11-02). A
  // required check that never starts blocks the merge, so pull requests are
  // not path-filtered: the scope job skips CORE instead, and a skipped
  // required job counts as passing.
  it("reports the required check on every pull request", () => {
    const pullRequest = triggers().slice(
      triggers().indexOf("  pull_request:"),
      triggers().indexOf("  schedule:")
    );
    expect(pullRequest).not.toMatch(/paths/);
    expect(workflow).toContain("name: CDISC CORE (SDTMIG 3.4, USDM 4.0)");
    expect(workflow).toContain("needs: scope");
    // Only an explicit "false" from the scope job skips CORE.
    expect(workflow).toContain(
      "if: ${{ !cancelled() && needs.scope.outputs.run != 'false' }}"
    );
  });

  // #3189: two PRs can each match the recorded findings on their own branch
  // and still make main stale once both are squash-merged, because the
  // ruleset does not require branches to be up to date. The check therefore
  // also runs on every main push the exports can change on, and a failure
  // names the command that refreshes the file.
  it("checks the recorded findings on main as on pull requests", () => {
    const push = triggers().slice(
      triggers().indexOf("  push:"),
      triggers().indexOf("  pull_request:")
    );
    expect(push).toContain("branches: [main]");
    expect(pushPaths().length).toBeGreaterThan(0);
    // A pull request runs CORE on exactly the paths a main push does.
    expect(scopePaths().sort()).toEqual(pushPaths().sort());
    // No CORE step is limited to pull requests, so main runs the whole check.
    const core = workflow.slice(workflow.indexOf("\n  core:\n"));
    expect(core).not.toMatch(/github\.event_name/);
    const check = workflow.slice(
      workflow.indexOf("- name: Check the Recorded Findings Are Current"),
      workflow.indexOf("- name: Publish Job Summary")
    );
    expect(check).toContain("study-data-core.ts record");
    expect(check).toContain('git diff --quiet -- "$file"');
  });

  it("names the refresh command when the recorded findings are stale", () => {
    const check = workflow.slice(
      workflow.indexOf("- name: Check the Recorded Findings Are Current"),
      workflow.indexOf("- name: Publish Job Summary")
    );
    expect(check).toContain('>> "$GITHUB_STEP_SUMMARY"');
    expect(check).toContain("npx tsx scripts/study-data-core.ts record");
    expect(check).toContain("docs/how-to/refresh-cdisc-core-findings.md");
  });

  it("reconciles, publishes the summary and uploads the reports", () => {
    expect(workflow).toContain(
      "npx --no-install tsx scripts/study-data-core.ts reconcile"
    );
    expect(workflow).toContain('>> "$GITHUB_STEP_SUMMARY"');
    expect(workflow).toContain("name: study-data-core-reports");
  });

  it("freezes every Python package it installs and syncs scripts/requirements.txt for Dependabot", () => {
    const constraints = read("scripts/study-data-core-constraints.txt")
      .split("\n")
      .filter((line) => line.trim() !== "" && !line.startsWith("#"));
    const requirements = read("scripts/requirements.txt")
      .split("\n")
      .filter((line) => line.trim() !== "" && !line.startsWith("#"));
    expect(constraints.length).toBeGreaterThan(0);

    let packageCount = 0;
    let expectingHash = false;
    let hashesForCurrentPackage = 0;

    for (const line of constraints) {
      if (!expectingHash) {
        expect(line).toMatch(/^[\w.-]+==[\w.]+\s+\\$/);
        packageCount += 1;
        expectingHash = true;
        hashesForCurrentPackage = 0;
      } else {
        expect(line).toMatch(/^\s+--hash=sha256:[0-9a-f]{64}(?:\s+\\)?$/);
        hashesForCurrentPackage += 1;
        if (!line.trimEnd().endsWith("\\")) {
          expect(hashesForCurrentPackage).toBeGreaterThan(0);
          expectingHash = false;
        }
      }
    }

    expect(packageCount).toBeGreaterThan(0);
    expect(expectingHash).toBe(false);
    expect(requirements).toEqual(constraints);
  });
});
