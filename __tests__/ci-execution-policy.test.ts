// @vitest-environment node
import { describe, it, expect } from "vitest";
import { fromPartial } from "@total-typescript/shoehorn";
import { spawnSync } from "child_process";
import fs from "fs";
import path from "path";
import {
  GATE_SCOPE,
  MERGE_GATE_JOBS,
  NON_GATE_JOBS,
} from "../scripts/ci-run-policy.mjs";

/**
 * CI-02 (#733 follow-up): before this policy existed, the targeted
 * non-chromium visual/touch coverage (`visual.spec.ts`, `touch-controls.spec.ts`
 * against Tablet Safari / Mobile Safari / Mobile Chrome) ran only in a
 * `push`-only job (`post-merge-device-smoke`), *after* a squash-merge had
 * already landed the change on `main`. These tests pin the fix: that coverage
 * must be part of the pull_request execution graph, and a single required
 * job (`merge-gate`) must be unable to report success unless every job that
 * gates the merge actually succeeded -- not merely "didn't block" by being
 * skipped or cancelled.
 *
 * CI-03 (#779 follow-up): `merge-gate` originally excluded itself on
 * `workflow_dispatch`, which is the same skip-is-a-pass hazard one level up.
 * The "merge-gate verdict" describe block below does not just check
 * substrings: it reads the evaluate step's `run:` command and `env:`
 * mapping, supplies the `toJSON(needs)` context the way GitHub does, and
 * executes `scripts/ci-run-policy.mjs --merge-gate`, asserting on the real
 * exit code for pull_request, push, workflow_dispatch, and unrecognized
 * events. #3601 moved the verdict out of inline bash and into the run-scope
 * table (`MERGE_GATE_JOBS`), which the "#3601" block holds to ci.yml.
 *
 * #1767 split the old fast/heavy gates into parallel jobs, and #1773 added
 * the docs-only, draft and bot-branch policies. The script tests cover each:
 * a skipped browser gate passes only for a docs-only change that `changes`
 * itself reported successfully; a draft and an unpromoted bot PR always fail.
 *
 * No YAML parser is used here (js-yaml is present only as a transitive
 * `overrides` pin for eslint, not a direct dependency this repo can rely on
 * having types for), so job blocks are located the same way the sibling
 * ci-*.test.ts files do: by their literal 2-space-indented header line under
 * `jobs:`.
 */
describe("CI Execution Policy", () => {
  const ciPath = path.join(process.cwd(), ".github/workflows/ci.yml");
  const ci = fs.readFileSync(ciPath, "utf8");
  /** Parses a workflow's `jobs:` section into `{ name, block }` entries. */
  const parseWorkflowJobs = (
    text: string
  ): {
    jobsSectionStart: number;
    jobs: Array<{ name: string; block: string }>;
  } => {
    const workflowLines = text.split(/\r?\n/);
    const jobsSectionStart = workflowLines.findIndex(
      (line) => line === "jobs:"
    );
    if (jobsSectionStart === -1) {
      return { jobsSectionStart, jobs: [] };
    }

    const nextTopLevelOffset = workflowLines
      .slice(jobsSectionStart + 1)
      .findIndex((line) => /^[a-zA-Z0-9_-]+:/.test(line));
    const jobsSectionEnd =
      nextTopLevelOffset === -1
        ? workflowLines.length
        : jobsSectionStart + 1 + nextTopLevelOffset;

    const headers = workflowLines
      .slice(jobsSectionStart + 1, jobsSectionEnd)
      .map((line, offset) => ({ line, index: jobsSectionStart + 1 + offset }))
      .filter(({ line }) => /^ {2}[a-zA-Z0-9_-]+:\s*(?:#.*)?$/.test(line))
      .map(({ line, index }) => ({
        name: line.trim().replace(/:.*$/, ""),
        index,
      }));

    const jobs = headers.map((header, i) => {
      const end =
        i + 1 < headers.length ? headers[i + 1].index : jobsSectionEnd;
      return {
        name: header.name,
        block: workflowLines.slice(header.index, end).join("\n"),
      };
    });

    return { jobsSectionStart, jobs };
  };

  const { jobsSectionStart, jobs: ciJobs } = parseWorkflowJobs(ci);
  const ciJobBlocks = new Map(ciJobs.map((job) => [job.name, job.block]));

  it("finds the jobs: section and at least one job in it", () => {
    expect(jobsSectionStart).toBeGreaterThan(-1);
    expect(ciJobs.length).toBeGreaterThan(0);
  });

  /** Raw text of one job block, from its header to the next job's header. */
  const jobBlock = (name: string): string => ciJobBlocks.get(name) ?? "";

  /** The single-line value of a `key:` field at 4-space indent in a block. */
  const field = (block: string, key: string): string | undefined =>
    block.match(new RegExp(`^ {4}${key}:\\s*(.+)$`, "m"))?.[1].trim();

  /** Normalizes a `needs:` field (bare id, `[a, b]`, or a wrapped list). */
  const needsList = (block: string): string[] => {
    const match = block.match(/^ {4}needs:\s*([\s\S]*?)\n {4}[a-z-]+:/m);
    if (!match) return [];
    return match[1]
      .replace(/[[\]\s]/g, "")
      .split(",")
      .filter(Boolean);
  };

  const DEVICE_SPECS = [
    "__tests__/e2e/visual.spec.ts",
    "__tests__/e2e/touch-controls.spec.ts",
  ];

  const NON_CHROMIUM_PROJECTS = [
    '--project="Tablet Safari"',
    '--project="Mobile Safari"',
    '--project="Mobile Chrome"',
  ];

  const BROWSER_GATE_IF =
    "github.event_name == 'pull_request' && needs.changes.outputs.run_browser == 'true'";

  const jobNames = ciJobs.map((job) => job.name);

  describe("regression: targeted device coverage is present on pull_request", () => {
    it("finds at least one job that runs both device-engine dependent specs", () => {
      const deviceSpecJobs = jobNames.filter((name) => {
        const block = jobBlock(name);
        return DEVICE_SPECS.every((spec) => block.includes(spec));
      });

      expect(deviceSpecJobs.length).toBeGreaterThan(0);
    });

    it("requires every job running those specs against the non-chromium projects to trigger on pull_request", () => {
      const deviceSpecJobs = jobNames.filter((name) => {
        if (name === "cross-device-matrix") return false;
        const block = jobBlock(name);
        return (
          DEVICE_SPECS.every((spec) => block.includes(spec)) &&
          NON_CHROMIUM_PROJECTS.every((proj) => block.includes(proj))
        );
      });

      expect(deviceSpecJobs.length).toBeGreaterThan(0);
      for (const name of deviceSpecJobs) {
        const ifCondition = field(jobBlock(name), "if");
        expect(
          ifCondition,
          `job "${name}" carries the targeted device suite but does not gate on pull_request`
        ).toMatch(/\bpull_request\b/);
      }
    });

    it("does not leave a duplicate push-triggered run of the same targeted device suite", () => {
      const pushTriggeredDuplicates = jobNames.filter((name) => {
        if (name === "cross-device-matrix") return false;
        const block = jobBlock(name);
        const hasDeviceSuite = DEVICE_SPECS.every((spec) =>
          block.includes(spec)
        );
        const ifCondition = field(block, "if");
        const runsOnPush =
          ifCondition === undefined || /\bpush\b/.test(ifCondition);
        return hasDeviceSuite && runsOnPush;
      });

      expect(pushTriggeredDuplicates).toEqual([]);
    });
  });

  describe("device-gate", () => {
    const block = jobBlock("device-gate");

    it("exists, needs the run policy, the static checks and the shared build, and gates on pull_request", () => {
      expect(block).not.toBe("");
      // #2542: static-gate is a direct need now that build runs beside it.
      expect(needsList(block)).toEqual(["changes", "static-gate", "build"]);
      expect(field(block, "if")).toBe(BROWSER_GATE_IF);
    });

    it("scopes to the three non-chromium projects, not chromium", () => {
      for (const proj of NON_CHROMIUM_PROJECTS) {
        expect(block).toContain(proj);
      }
      expect(block).not.toMatch(/--project="?chromium"?/);
    });

    it("declares a timeout so a hang cannot run unbounded", () => {
      const timeout = Number(field(block, "timeout-minutes"));
      expect(timeout).toBeGreaterThan(0);
    });

    // #2722 / Step 3 (expanded to 4 shards): shard both Playwright steps
    // across a four-way matrix with fail-fast enabled so arcade PR device
    // coverage finishes alongside heavy-gate-report without dropping coverage.
    it("shards both Playwright steps across the same four-way matrix with fail-fast", () => {
      expect(block).toMatch(/fail-fast: true/);
      expect(block).toMatch(/shard: \[1, 2, 3, 4\]/);
      const shardFlags = block.match(/--shard=\$\{\{ matrix\.shard \}\}\/4/g);
      expect(shardFlags).toHaveLength(2);
    });
  });

  describe("heavy-gate keeps full chromium PR coverage", () => {
    const block = jobBlock("heavy-gate");

    it("still gates on pull_request only, after the shared build", () => {
      expect(field(block, "if")).toBe(BROWSER_GATE_IF);
      expect(needsList(block)).toEqual(["changes", "static-gate", "build"]);
    });

    it("still runs the full e2e suite against chromium", () => {
      expect(block).toMatch(/playwright test --project=chromium\b/);
    });
  });

  describe("#1768: the old fast gate is three parallel jobs", () => {
    it("removes fast-gate", () => {
      expect(jobNames).not.toContain("fast-gate");
    });

    it("docs-gate runs on ubuntu-slim without Postgres for docs-only PRs", () => {
      const block = jobBlock("docs-gate");
      expect(block).not.toBe("");
      expect(field(block, "runs-on")).toBe("ubuntu-slim");
      expect(needsList(block)).toEqual(["changes"]);
      expect(field(block, "if")).toBe(
        "github.event_name == 'pull_request' && needs.changes.outputs.run_docs == 'true'"
      );
      expect(block).not.toMatch(/services:/);
      expect(block).not.toContain("npm run build");
      expect(block).not.toMatch(/uses:\s*actions\/cache\/save@/);
      expect(block).not.toMatch(/uses:\s*actions\/cache@/);
      expect(block).toMatch(/uses:\s*actions\/cache\/restore@[0-9a-f]{40}/);
      expect(block).toMatch(
        /key: static-incremental-\$\{\{ hashFiles\('package-lock\.json', 'eslint\.config\.mjs', '\.prettierrc', '\.prettierignore'\) \}\}-\$\{\{ github\.sha \}\}/
      );
      for (const command of [
        "npm run check-docs-drift",
        "npm run lint:docs",
        "npm run lint:readme",
        "npm run format:check -- --cache --cache-location .prettiercache",
        "npm run verify -- --skip-benchmark-evidence",
      ]) {
        expect(block, command).toContain(command);
      }
    });

    it("static-gate runs on pull_request when run_static is true, needs changes, and owns the drift, docs, typecheck and lint checks", () => {
      const block = jobBlock("static-gate");
      expect(field(block, "if")).toBe(
        "github.event_name == 'pull_request' && needs.changes.outputs.run_static == 'true'"
      );
      expect(needsList(block)).toEqual(["changes"]);
      for (const command of [
        "npm run migration:replay",
        "npm run check:migrations:drift",
        "npm run check-docs-drift",
        "npm run lint:docs",
        "npm run typecheck",
        "npm run lint",
        "npm run format:check",
        "npm run verify -- --skip-benchmark-evidence",
      ]) {
        expect(block, command).toContain(command);
      }
      expect(block).toMatch(/services:\s*\n\s+postgres:/);
    });

    it("unit-gate runs on pull_request when run_unit is true and mutation-gate runs when run_mutation is true", () => {
      const unitBlock = jobBlock("unit-gate");
      expect(needsList(unitBlock)).toEqual(["changes"]);
      expect(field(unitBlock, "if")).toBe(
        "github.event_name == 'pull_request' && needs.changes.outputs.run_unit == 'true'"
      );
      const mutationBlock = jobBlock("mutation-gate");
      expect(needsList(mutationBlock)).toEqual(["changes"]);
      expect(field(mutationBlock, "if")).toBe(
        "needs.changes.outputs.run_mutation == 'true'"
      );
      expect(mutationBlock).toContain("npm run test:mutation");
    });

    it("#4013: runs Python and R randomization code parity once, and requires both runtimes", () => {
      const block = jobBlock("mutation-gate");
      expect(block).toContain("r-base-core");
      expect(block).toContain(
        "scripts/randomization-code-parity.ts --languages python,r --require python,r"
      );
      // One gate only: no other job runs the parity script.
      const runs = ci.split("scripts/randomization-code-parity.ts").length - 1;
      expect(runs).toBe(1);
    });

    it("scopes the three R validation, install, and randomization parity steps in mutation-gate on run_randomization_parity with a PR skip notice", () => {
      const block = jobBlock("mutation-gate");
      const expectedGuard =
        "if: (github.event_name == 'pull_request' || github.event_name == 'workflow_dispatch') && needs.changes.outputs.run_randomization_parity == 'true'";
      for (const stepName of [
        "Validate R renv.lock Integrity (Offline)",
        "Install Pinned R for Randomization Code Parity",
        "Randomization Code Parity (Python and R)",
      ]) {
        expect(block, stepName).toContain(
          `- name: ${stepName}\n        ${expectedGuard}`
        );
      }
      expect(block).toContain(
        "- name: Note Skipped Randomization Code Parity\n        if: github.event_name == 'pull_request' && needs.changes.outputs.run_randomization_parity != 'true'"
      );
    });

    it("bounds per-attempt APT timeouts and falls back to archive.ubuntu.com when installing pinned R", () => {
      const block = jobBlock("mutation-gate");
      expect(block).toContain("Acquire::ForceIPv4=true");
      expect(block).toContain("Acquire::http::Timeout=15");
      expect(block).toContain("Acquire::https::Timeout=15");
      expect(block).toContain("Acquire::Languages=none");
      expect(block).toContain("timeout 60 apt-get update");
      expect(block).toContain("timeout 120 apt-get install");
      expect(block).toContain("--download-only");
      expect(block).toContain("--no-download");
      expect(block).toContain("archive.ubuntu.com");
    });

    it("runs property fuzzing inside the unit suite rather than as a second step", () => {
      expect(ci).not.toContain("npm run test:fuzz");
      const config = fs.readFileSync(
        path.join(process.cwd(), "vitest.config.mts"),
        "utf8"
      );
      expect(config).toContain(
        'include: ["__tests__/**/*.{test,spec}.{ts,tsx}"]'
      );
      expect(
        fs.existsSync(
          path.join(process.cwd(), "__tests__/property-fuzz.test.ts")
        )
      ).toBe(true);
    });

    it("keeps lint and format incremental only through a content-keyed cache", () => {
      const block = jobBlock("static-gate");
      expect(block).not.toContain("tsconfig.tsbuildinfo");
      expect(block).toContain(".eslintcache");
      expect(block).toContain(".prettiercache");
      expect(block).toContain(
        "npm run lint -- --cache --cache-strategy content --cache-location .eslintcache"
      );
      expect(block).toContain(
        "npm run format:check -- --cache --cache-location .prettiercache"
      );
      expect(block).toMatch(
        /key: static-incremental-\$\{\{ hashFiles\('package-lock\.json', 'eslint\.config\.mjs', '\.prettierrc', '\.prettierignore'\) \}\}-\$\{\{ github\.sha \}\}/
      );
    });
  });

  describe("#1772: Stryker runs incrementally without weakening the gate", () => {
    const block = jobBlock("mutation-gate");

    it("restores main's incremental report and saves only from a main push", () => {
      expect(block).toMatch(
        /uses: actions\/cache\/restore@[0-9a-f]{40} # v6\.1\.0\n\s+with:\n\s+path: reports\/stryker-incremental\.json\n\s+key: stryker-incremental-\$\{\{ github\.sha \}\}\n\s+restore-keys: \|\n\s+stryker-incremental-\n/
      );
      const save = block.slice(
        block.indexOf("Save Stryker Incremental Report")
      );
      expect(save).toMatch(
        /if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'/
      );
      expect(save).toMatch(/uses: actions\/cache\/save@/);
      // No step in this job uses the combined restore+save action, which
      // would save a PR-scoped (possibly fork-written) report.
      expect(block).not.toMatch(/uses: actions\/cache@/);
    });

    it("runs incrementally except on manual dispatch, and forces a full run when Stryker's inputs change", () => {
      expect(block).toContain(
        'if [ "${EVENT_NAME}" != "workflow_dispatch" ]; then'
      );
      expect(block).toContain("args+=(--incremental)");
      expect(block).toContain("args+=(--force)");
      expect(block).toContain('npm run test:mutation -- "${args[@]}"');
      expect(block).toContain('if [ "${STRYKER_FORCE}" = "true" ]; then');
      expect(block).toContain(
        "STRYKER_FORCE: ${{ needs.changes.outputs.stryker_force }}"
      );
    });

    it("keeps a weekly and on-demand full run that refreshes the baseline", () => {
      const weekly = fs.readFileSync(
        path.join(process.cwd(), ".github/workflows/mutation-weekly.yml"),
        "utf8"
      );
      expect(weekly).toMatch(/schedule:\s*\n\s+- cron: /);
      expect(weekly).toMatch(/workflow_dispatch:/);
      expect(weekly).toContain(
        "npm run test:mutation -- --incremental --force"
      );
      expect(weekly).toMatch(/timeout-minutes: \d+/);
    });

    it("mutates the game engines weekly only, never in the PR gate (#2529)", () => {
      const weekly = fs.readFileSync(
        path.join(process.cwd(), ".github/workflows/mutation-weekly.yml"),
        "utf8"
      );
      expect(weekly).toContain("npm run test:mutation -- --engines");
      expect(weekly).toContain("npm run test:mutation -- --garmin");
      expect(weekly).toContain("npm run test:mutation -- --study-data");
      expect(block).not.toContain("--engines");
      expect(block).not.toContain("--garmin");
      expect(block).not.toContain("--study-data");
    });

    it("caches weekly scope incremental reports with split restore/save and supports force_full dispatch", () => {
      const weekly = fs.readFileSync(
        path.join(process.cwd(), ".github/workflows/mutation-weekly.yml"),
        "utf8"
      );
      const { jobs: weeklyJobs } = parseWorkflowJobs(weekly);
      const weeklyJobBlock = (name: string): string => {
        const entry = weeklyJobs.find((job) => job.name === name);
        expect(
          entry,
          `missing job ${name} in mutation-weekly.yml`
        ).toBeDefined();
        return entry!.block;
      };

      expect(weekly).toMatch(
        /workflow_dispatch:\s*\n\s+inputs:\s*\n\s+force_full:\s*\n[\s\S]*?type: boolean\s*\n\s+default: false/
      );
      expect(weekly).not.toMatch(/uses:\s*actions\/cache@/);

      const scopeExpectations = [
        {
          job: "mutation-engines",
          flag: "--engines",
          incrementalFile: "reports/stryker-engines-incremental.json",
          saveIf:
            "if: ${{ !cancelled() && github.ref == 'refs/heads/main' && hashFiles('reports/stryker-engines-incremental.json') != '' }}",
          artifactName: "stryker-incremental-engines",
          prefix: "stryker-engines-incremental-",
        },
        {
          job: "mutation-garmin",
          flag: "--garmin",
          incrementalFile: "reports/stryker-garmin-incremental.json",
          saveIf:
            "if: ${{ !cancelled() && github.ref == 'refs/heads/main' && hashFiles('reports/stryker-garmin-incremental.json') != '' }}",
          artifactName: "stryker-incremental-garmin",
          prefix: "stryker-garmin-incremental-",
        },
        {
          job: "mutation-study-data",
          flag: "--study-data",
          incrementalFile:
            "reports/stryker-study-data-${{ matrix.layer }}-incremental.json",
          saveIf:
            "if: ${{ !cancelled() && github.ref == 'refs/heads/main' && hashFiles(format('reports/stryker-study-data-{0}-incremental.json', matrix.layer)) != '' }}",
          artifactName: "stryker-incremental-study-data-${{ matrix.layer }}",
          prefix: "stryker-study-data-${{ matrix.layer }}-incremental-",
        },
      ];

      const fullJob = weeklyJobBlock("mutation-full");
      expect(fullJob, "mutation-full").toContain(
        "if: ${{ !cancelled() && github.ref == 'refs/heads/main' && hashFiles('reports/stryker-incremental.json') != '' }}"
      );
      expect(fullJob, "mutation-full").toContain(
        "name: stryker-incremental-full"
      );

      for (const scope of scopeExpectations) {
        const jobText = weeklyJobBlock(scope.job);
        expect(jobText, scope.job).toMatch(
          /uses: actions\/cache\/restore@[0-9a-f]{40} # v6\.1\.0/
        );
        expect(jobText, scope.job).toMatch(
          /uses: actions\/cache\/save@[0-9a-f]{40} # v6\.1\.0/
        );
        expect(jobText, scope.job).toContain(`path: ${scope.incrementalFile}`);
        expect(jobText, scope.job).toContain(scope.prefix);
        expect(jobText, scope.job).toContain(scope.saveIf);
        expect(jobText, scope.job).toContain(`name: ${scope.artifactName}`);
        expect(jobText, scope.job).toContain(
          "Restore Stryker Incremental Report Fallback (Artifact)"
        );
        expect(jobText, scope.job).toContain(
          `npm run test:mutation -- ${scope.flag} --incremental`
        );
        expect(jobText, scope.job).toContain(
          "FORCE_FULL: ${{ inputs.force_full }}"
        );
        expect(jobText, scope.job).toContain(
          'if [ "${FORCE_FULL}" = "true" ]; then'
        );
      }
    });

    it("alerts maintainers on scheduled failures via a least-privilege deduplicated notify-failure job", () => {
      const weekly = fs.readFileSync(
        path.join(process.cwd(), ".github/workflows/mutation-weekly.yml"),
        "utf8"
      );
      const { jobs: weeklyJobs } = parseWorkflowJobs(weekly);
      const notify = weeklyJobs.find((job) => job.name === "notify-failure");
      expect(
        notify,
        "missing notify-failure job in mutation-weekly.yml"
      ).toBeDefined();
      const jobText = notify!.block;
      expect(needsList(jobText)).toEqual([
        "mutation-full",
        "mutation-engines",
        "mutation-garmin",
        "mutation-study-data",
      ]);
      expect(jobText).toContain("timeout-minutes: 5");
      expect(jobText).toContain("github.event_name == 'schedule'");
      expect(jobText).toContain("always()");
      expect(jobText).toContain("issues: write");
      expect(jobText).not.toContain("contents:");
      expect(jobText).not.toContain("./.github/actions/setup-node-workspace");
      expect(jobText).toContain("gh issue list");
      expect(jobText).toContain("gh issue comment");
      expect(jobText).toContain("gh issue create");
    });

    it("uploads distinct Stryker report artifacts with hidden-file flags on every weekly job", () => {
      const weekly = fs.readFileSync(
        path.join(process.cwd(), ".github/workflows/mutation-weekly.yml"),
        "utf8"
      );
      const { jobs: weeklyJobs } = parseWorkflowJobs(weekly);
      const expectedArtifacts = new Map<
        string,
        { name: string; paths: string[] }
      >([
        [
          "mutation-full",
          {
            name: "mutation-report-full",
            paths: [".stryker-tmp/mutation-report.html"],
          },
        ],
        [
          "mutation-engines",
          {
            name: "mutation-report-engines",
            paths: [
              ".stryker-tmp/engines-mutation-report.html",
              ".stryker-tmp/engines-mutation-report.json",
            ],
          },
        ],
        [
          "mutation-garmin",
          {
            name: "mutation-report-garmin",
            paths: [
              ".stryker-tmp/garmin-mutation-report.html",
              ".stryker-tmp/garmin-mutation-report.json",
            ],
          },
        ],
        [
          "mutation-study-data",
          {
            name: "mutation-report-study-data-${{ matrix.layer }}",
            paths: [
              ".stryker-tmp/study-data-${{ matrix.layer }}-mutation-report.html",
              ".stryker-tmp/study-data-${{ matrix.layer }}-mutation-report.json",
            ],
          },
        ],
      ]);

      const seenNames = new Set<string>();
      for (const [jobName, expected] of expectedArtifacts) {
        const entry = weeklyJobs.find((job) => job.name === jobName);
        expect(entry, `missing job ${jobName}`).toBeDefined();
        const uploadBlock = entry!.block.slice(
          entry!.block.indexOf("Upload Mutation Report Artifact")
        );
        expect(uploadBlock, jobName).toContain("if: ${{ !cancelled() }}");
        expect(uploadBlock, jobName).toMatch(
          /uses: actions\/upload-artifact@[0-9a-f]{40} # v\d+\.\d+\.\d+/
        );
        expect(uploadBlock, jobName).toContain(`name: ${expected.name}`);
        expect(uploadBlock, jobName).toContain("include-hidden-files: true");
        expect(uploadBlock, jobName).toContain("if-no-files-found: ignore");
        expect(uploadBlock, jobName).toContain("retention-days: 14");
        for (const reportPath of expected.paths) {
          expect(uploadBlock, jobName).toContain(reportPath);
        }
        seenNames.add(expected.name);
      }

      expect(seenNames.size).toBe(expectedArtifacts.size);
    });
  });

  describe("cross-device-matrix retains manual full-matrix capability", () => {
    const block = jobBlock("cross-device-matrix");

    it("stays gated behind workflow_dispatch and the cross_device_matrix input", () => {
      expect(field(block, "if")).toBe(
        "github.event_name == 'workflow_dispatch' && inputs.cross_device_matrix"
      );
    });

    it("runs the full suite with no project filter", () => {
      expect(block).toContain("npx --no-install playwright test");
      expect(block).not.toMatch(
        /npx --no-install playwright test[^\n]*--project=/
      );
    });
  });

  /** Every job merge-gate must wait for, in `needs:` order. */
  const GATES = [
    "changes",
    "docs-gate",
    "static-gate",
    "unit-gate",
    "unit-coverage",
    "mutation-gate",
    "security-gate",
    "build",
    "heavy-gate",
    "bench-gate",
    "heavy-gate-report",
    "device-gate",
  ] as const;
  type Gate = (typeof GATES)[number];
  const DOCS_GATES: Gate[] = ["docs-gate"];
  const BROWSER_GATES: Gate[] = [
    "build",
    "heavy-gate",
    "bench-gate",
    "heavy-gate-report",
    "device-gate",
  ];
  const UNIT_GATES: Gate[] = ["unit-gate", "unit-coverage", "mutation-gate"];
  const CODE_GATES: Gate[] = [
    "static-gate",
    "security-gate",
    ...UNIT_GATES,
    ...BROWSER_GATES,
  ];

  /**
   * #3601: `MERGE_GATE_JOBS` in scripts/ci-run-policy.mjs is the one place
   * that says which job Merge Gate waits for and when each may be skipped.
   * GitHub cannot compute `needs:` at run time, so these cases fail the
   * moment ci.yml and the table disagree.
   */
  describe("#3601: the run-scope table matches ci.yml", () => {
    const tableJobs = MERGE_GATE_JOBS.map((row) => row.job);

    it("lists the gates in merge-gate's needs: order, and nothing else", () => {
      expect(needsList(jobBlock("merge-gate"))).toEqual(tableJobs);
      // An independent literal, so a job dropped from both sides still fails.
      expect(tableJobs).toEqual([...GATES]);
    });

    it("classifies every job in ci.yml as a gate or a named non-gate", () => {
      const classified = [...tableJobs, ...Object.keys(NON_GATE_JOBS)];
      expect([...jobNames].sort()).toEqual([...classified].sort());
      expect(tableJobs.filter((job) => job in NON_GATE_JOBS)).toEqual([]);
    });

    it.each(MERGE_GATE_JOBS.map((row) => [row.job, row]))(
      "%s runs under the flag the table names",
      (job, row) => {
        const condition = field(jobBlock(job), "if");
        if (row.runFlag === null) {
          expect(condition).toBeUndefined();
        } else {
          expect(condition).toContain(
            `needs.changes.outputs.${row.runFlag} == 'true'`
          );
          expect(needsList(jobBlock(job))).toContain("changes");
        }
      }
    );

    it("lets a job be skipped only where its own if: can skip it", () => {
      for (const row of MERGE_GATE_JOBS) {
        if (row.pullRequest === GATE_SCOPE.SKIPPABLE_WHEN_DOCS_ONLY) {
          expect(
            [
              "run_static",
              "run_security",
              "run_unit",
              "run_mutation",
              "run_browser",
            ],
            row.job
          ).toContain(row.runFlag);
        }
        if (row.pullRequest === GATE_SCOPE.REQUIRED_WHEN_DOCS_ONLY) {
          expect(row.runFlag, row.job).toBe("run_docs");
          expect(field(jobBlock(row.job), "if"), row.job).toContain(
            "github.event_name == 'pull_request'"
          );
          expect(row.push, row.job).toBe(GATE_SCOPE.ABSENT);
        }
        if (row.runFlag === "run_browser") {
          expect(field(jobBlock(row.job), "if"), row.job).toContain(
            "github.event_name == 'pull_request'"
          );
          expect(row.push, row.job).toBe(GATE_SCOPE.ABSENT);
        }
      }
    });

    it("requires the policy job itself on every supported event", () => {
      const changes = MERGE_GATE_JOBS.find((row) => row.job === "changes");
      expect(changes).toMatchObject({
        pullRequest: GATE_SCOPE.REQUIRED,
        push: GATE_SCOPE.REQUIRED,
      });
    });
  });

  describe("merge-gate aggregates every job required for a passing merge", () => {
    const block = jobBlock("merge-gate");

    it("exists and needs every gating job", () => {
      expect(block).not.toBe("");
      expect(needsList(block).sort()).toEqual([...GATES].sort());
    });

    it("runs with if: ${{ always() && !cancelled() }} (no event carve-out; skips only on cancellation)", () => {
      expect(field(block, "if")).toBe("${{ always() && !cancelled() }}");
    });

    it("hands GitHub's whole needs context to the run policy instead of restating each result (#3601)", () => {
      expect(block).toContain("NEEDS_JSON: ${{ toJSON(needs) }}");
      expect(block).toContain(
        "run: node scripts/ci-run-policy.mjs --merge-gate"
      );
      expect(block).not.toContain("check_required");
      expect(block).not.toMatch(/needs\.[a-z-]+\.result/);
    });

    it("checks out only the policy script, so the summary job stays seconds long", () => {
      expect(block).toMatch(
        /uses: actions\/checkout@[0-9a-f]{40} # v\d+\.\d+\.\d+\n\s+with:\n\s+sparse-checkout: scripts\/ci-run-policy\.mjs\n\s+sparse-checkout-cone-mode: false/
      );
      expect(block).not.toContain("npm ci");
    });

    it("passes values through env, never interpolating ${{ }} into a run: line", () => {
      expect(block).not.toMatch(/run: .*\$\{\{/);
    });

    it("declares a timeout so the summary step itself cannot hang unbounded", () => {
      const timeout = Number(field(block, "timeout-minutes"));
      expect(timeout).toBeGreaterThan(0);
    });
  });

  describe("merge-gate verdict: real execution against controlled event/result inputs", () => {
    const block = jobBlock("merge-gate");

    /** The evaluate step's `env:` mapping: variable name -> GitHub expression. */
    const extractEnv = (jobBlockText: string): Record<string, string> => {
      const step = jobBlockText.slice(
        jobBlockText.indexOf("- name: Evaluate required job results")
      );
      const env: Record<string, string> = {};
      for (const match of step.matchAll(
        /^ {10}([A-Z_]+): \$\{\{ (.+?) \}\}$/gm
      )) {
        env[match[1]] = match[2];
      }
      return env;
    };

    /** The evaluate step's single-line `run:` command. */
    const runCommand = block
      .slice(block.indexOf("- name: Evaluate required job results"))
      .match(/^ {8}run: (.+)$/m)?.[1];
    const envMapping = extractEnv(block);

    it("runs the run policy's Merge Gate mode with only the event and the needs context", () => {
      expect(runCommand).toBe("node scripts/ci-run-policy.mjs --merge-gate");
      expect(envMapping).toEqual({
        EVENT_NAME: "github.event_name",
        NEEDS_JSON: "toJSON(needs)",
      });
    });

    type ResultsMap = Record<Gate, string>;

    const ALL_SUCCESS = Object.fromEntries(
      GATES.map((gate) => [gate, "success"])
    ) as ResultsMap;

    interface Scenario {
      event: string;
      results: ResultsMap;
      draft?: string;
      appChanged?: string;
      botPr?: string;
      promoted?: string;
    }

    const policyScript = path.join(process.cwd(), "scripts/ci-run-policy.mjs");

    /** Runs the evaluate step's command with the environment GitHub gives it. */
    const runVerdict = (
      env: Record<string, string>
    ): { status: number | null; stdout: string } => {
      const result = spawnSync(
        process.execPath,
        ["--no-warnings", policyScript, "--merge-gate"],
        {
          encoding: "utf-8",
          env: fromPartial<NodeJS.ProcessEnv>({
            PATH: process.env.PATH ?? "/usr/bin:/bin",
            ...env,
          }),
        }
      );
      if (result.error) {
        throw result.error;
      }
      return { status: result.status, stdout: result.stdout };
    };

    /** Builds `toJSON(needs)` the way GitHub shapes it. */
    const runScript = ({
      event,
      results,
      draft = "false",
      appChanged = "true",
      botPr = "false",
      promoted = "false",
    }: Scenario): { status: number | null; stdout: string } => {
      const needs = Object.fromEntries(
        GATES.map((gate) => [
          gate,
          {
            result: results[gate],
            outputs:
              gate === "changes"
                ? {
                    draft,
                    app_changed: appChanged,
                    bot_pr: botPr,
                    promoted,
                  }
                : {},
          },
        ])
      );
      return runVerdict({
        EVENT_NAME: event,
        NEEDS_JSON: JSON.stringify(needs),
      });
    };

    const FAILURE_MODES = ["failure", "cancelled", "skipped"] as const;

    const CODE_PR_SUCCESS = {
      ...ALL_SUCCESS,
      "docs-gate": "skipped",
    } as ResultsMap;

    const BROWSER_SKIPPED = {
      ...ALL_SUCCESS,
      ...Object.fromEntries(
        [...DOCS_GATES, ...BROWSER_GATES].map((gate) => [gate, "skipped"])
      ),
    } as ResultsMap;

    const DOCS_ONLY_SUCCESS = {
      ...ALL_SUCCESS,
      ...Object.fromEntries(CODE_GATES.map((gate) => [gate, "skipped"])),
    } as ResultsMap;

    describe("pull_request: code change", () => {
      it("exits 0 when every required predecessor succeeded and docs-gate was skipped", () => {
        expect(
          runScript({ event: "pull_request", results: CODE_PR_SUCCESS }).status
        ).toBe(0);
      });

      it.each(
        (["changes", ...CODE_GATES] as Gate[]).flatMap((job) =>
          FAILURE_MODES.map((mode) => [job, mode])
        )
      )("exits 1 (never 0) when %s reports %s", (job, result) => {
        const results = { ...CODE_PR_SUCCESS, [job]: result } as ResultsMap;
        expect(runScript({ event: "pull_request", results }).status).toBe(1);
      });

      it.each([
        ["no NEEDS_JSON at all", undefined],
        ["an empty NEEDS_JSON", ""],
        ["a NEEDS_JSON that is not JSON", "{not json"],
        ["a NEEDS_JSON that is not an object", "[]"],
      ])("exits 1 when the step receives %s", (_label, needsJson) => {
        const env: Record<string, string> = { EVENT_NAME: "pull_request" };
        if (needsJson !== undefined) env.NEEDS_JSON = needsJson;
        const outcome = runVerdict(env);
        expect(outcome.status).toBe(1);
      });
    });

    describe("pull_request: docs-only change (#1773)", () => {
      it("exits 0 when docs-gate succeeded and code gates were skipped by the docs-only policy", () => {
        expect(
          runScript({
            event: "pull_request",
            results: DOCS_ONLY_SUCCESS,
            appChanged: "false",
          }).status
        ).toBe(0);
      });

      it.each(CODE_GATES)(
        "still exits 1 when %s failed on a docs-only change",
        (job) => {
          const results = {
            ...DOCS_ONLY_SUCCESS,
            [job]: "failure",
          } as ResultsMap;
          expect(
            runScript({ event: "pull_request", results, appChanged: "false" })
              .status
          ).toBe(1);
        }
      );

      it.each(["changes", "docs-gate"] as Gate[])(
        "still requires %s on a docs-only change",
        (job) => {
          for (const mode of FAILURE_MODES) {
            const results = {
              ...DOCS_ONLY_SUCCESS,
              [job]: mode,
            } as ResultsMap;
            expect(
              runScript({ event: "pull_request", results, appChanged: "false" })
                .status
            ).toBe(1);
          }
        }
      );

      it.each(["failure", "cancelled", "skipped"])(
        "requires every code gate when the changes job itself reported %s",
        (mode) => {
          // Outputs of a failed job are empty, but even a stale "false"
          // must not excuse a skipped gate.
          const results = {
            ...DOCS_ONLY_SUCCESS,
            changes: mode,
          } as ResultsMap;
          expect(
            runScript({ event: "pull_request", results, appChanged: "false" })
              .status
          ).toBe(1);
          const unknown = runScript({
            event: "pull_request",
            results: {
              ...DOCS_ONLY_SUCCESS,
              changes: "success",
            } as ResultsMap,
            appChanged: "",
          });
          expect(unknown.status).toBe(1);
        }
      );
    });

    describe("pull_request: draft (#1773)", () => {
      it("fails on a draft even when every gate that ran passed", () => {
        const outcome = runScript({
          event: "pull_request",
          results: BROWSER_SKIPPED,
          draft: "true",
        });
        expect(outcome.status).toBe(1);
        // #3185: the message names the draft state, so a draft's red Merge
        // Gate is not read as a failing test.
        expect(outcome.stdout).toContain(
          "PR is a draft; mark it ready for review to run every gate."
        );
        expect(outcome.stdout).toContain("This is not a test failure");
      });

      it("fails on a draft even if every gate somehow succeeded", () => {
        expect(
          runScript({
            event: "pull_request",
            results: ALL_SUCCESS,
            draft: "true",
          }).status
        ).toBe(1);
      });
    });

    describe("pull_request: bot branch (#1773)", () => {
      const QUICK_ONLY = {
        ...CODE_PR_SUCCESS,
        ...Object.fromEntries(
          ["security-gate", ...UNIT_GATES, ...BROWSER_GATES].map((gate) => [
            gate,
            "skipped",
          ])
        ),
      } as ResultsMap;

      it("fails an unpromoted bot PR with the documented message", () => {
        const outcome = runScript({
          event: "pull_request",
          results: QUICK_ONLY,
          botPr: "true",
        });
        expect(outcome.status).toBe(1);
        expect(outcome.stdout).toContain(
          "bot PR: full suite runs when marked ready"
        );
      });

      it("fails an unpromoted bot PR even if every gate somehow succeeded", () => {
        expect(
          runScript({
            event: "pull_request",
            results: CODE_PR_SUCCESS,
            botPr: "true",
          }).status
        ).toBe(1);
      });

      it("fails an unpromoted docs-only bot PR", () => {
        expect(
          runScript({
            event: "pull_request",
            results: DOCS_ONLY_SUCCESS,
            botPr: "true",
            appChanged: "false",
          }).status
        ).toBe(1);
      });

      it("passes a promoted bot PR once the full suite succeeded", () => {
        expect(
          runScript({
            event: "pull_request",
            results: CODE_PR_SUCCESS,
            botPr: "true",
            promoted: "true",
          }).status
        ).toBe(0);
      });

      it("fails a promoted bot PR whose unit gate was skipped", () => {
        expect(
          runScript({
            event: "pull_request",
            results: { ...CODE_PR_SUCCESS, "unit-gate": "skipped" },
            botPr: "true",
            promoted: "true",
          }).status
        ).toBe(1);
      });
    });

    describe("push", () => {
      const PUSH_SUCCESS = {
        ...ALL_SUCCESS,
        ...Object.fromEntries(
          [
            ...DOCS_GATES,
            "static-gate",
            "security-gate",
            "unit-gate",
            "unit-coverage",
            ...BROWSER_GATES,
          ].map((gate) => [gate, "skipped"])
        ),
      } as ResultsMap;

      it("exits 0 when changes and mutation-gate succeed even though PR-only gates are skipped", () => {
        expect(runScript({ event: "push", results: PUSH_SUCCESS }).status).toBe(
          0
        );
      });

      const pushRequiredJobs: Gate[] = ["changes", "mutation-gate"];

      it.each(
        pushRequiredJobs.flatMap((job) =>
          FAILURE_MODES.map((mode) => [job, mode])
        )
      )(
        "exits 1 (never 0) when %s reports %s, regardless of PR-only gates",
        (job, result) => {
          const results = { ...PUSH_SUCCESS, [job]: result } as ResultsMap;
          expect(runScript({ event: "push", results }).status).toBe(1);
        }
      );
    });

    describe("workflow_dispatch (manual execution) -- CI-03 regression", () => {
      it("fails closed (exit 1, never skipped/0) even when every job that ran actually succeeded", () => {
        expect(
          runScript({ event: "workflow_dispatch", results: BROWSER_SKIPPED })
            .status
        ).toBe(1);
      });

      it("fails closed even when every job improbably reports success", () => {
        expect(
          runScript({ event: "workflow_dispatch", results: ALL_SUCCESS }).status
        ).toBe(1);
      });
    });

    describe("unsupported/unrecognized events", () => {
      it.each(["schedule", "repository_dispatch", "made_up_event"])(
        "fails closed (exit 1) for event '%s' even when every job succeeded",
        (event) => {
          expect(runScript({ event, results: ALL_SUCCESS }).status).toBe(1);
        }
      );
    });

    it("never lets every-job-failed exit 0 on the event with the most required predecessors", () => {
      const results = Object.fromEntries(
        GATES.map((gate) => [gate, "failure"])
      ) as ResultsMap;
      expect(runScript({ event: "pull_request", results }).status).toBe(1);
    });
  });

  describe("ready bot PRs get ci:full without a maintainer", () => {
    const block = jobBlock("label-ready-bot-pr");

    it("runs after changes, only when the policy asks and only for same-repo PRs", () => {
      expect(block).not.toBe("");
      expect(needsList(block)).toEqual(["changes"]);
      expect(field(block, "if")).toBe(
        "github.event_name == 'pull_request' && needs.changes.outputs.auto_promote == 'true' && github.event.pull_request.head.repo.full_name == github.repository"
      );
      expect(jobBlock("changes")).toContain(
        "auto_promote: ${{ steps.policy.outputs.auto_promote }}"
      );
    });

    it("holds the only write grant in ci.yml, scoped to pull requests, and runs no PR code", () => {
      expect(block).toMatch(
        /^ {4}permissions:\n {6}pull-requests: write\n {6}contents: read$/m
      );
      for (const name of jobNames.filter((n) => n !== "label-ready-bot-pr")) {
        expect(jobBlock(name), name).not.toMatch(/: write$/m);
      }
      expect(block).not.toContain("actions/checkout");
      expect(block).not.toContain("uses:");
      expect(block).not.toMatch(/run: .*\$\{\{/);
      expect(block).toContain("-f 'labels[]=ci:full'");
    });

    it("is not a gate, so a failed label call never blocks a merge", () => {
      expect(needsList(jobBlock("merge-gate"))).not.toContain(
        "label-ready-bot-pr"
      );
    });
  });

  describe("#1773: triggers and policy wiring", () => {
    it("runs pull requests on the activity types that can change the verdict", () => {
      expect(ci).toMatch(
        /pull_request:\n\s+branches: \["main"\]\n(?:\s+#.*\n)*\s+types: \[opened, synchronize, reopened, ready_for_review\]/
      );
    });

    it("runs the policy before installing anything, with untrusted values passed through env", () => {
      const block = jobBlock("changes");
      expect(block).toContain("run: node scripts/ci-run-policy.mjs");
      expect(block).not.toContain("npm ci");
      expect(block).toMatch(/fetch-depth: 2/);
      expect(block).toContain("HEAD_REF: ${{ github.head_ref }}");
      expect(block).not.toMatch(/run: .*\$\{\{/);
    });

    it.each(["build", "heavy-gate", "bench-gate", "device-gate"])(
      "%s runs only when the policy allows browser work",
      (job) => {
        expect(field(jobBlock(job), "if")).toBe(BROWSER_GATE_IF);
      }
    );
  });

  describe("main-push confirmation stays bounded", () => {
    it("static-gate and security-gate run on pull_request via run_static/run_security and do not duplicate work on push: main", () => {
      expect(field(jobBlock("static-gate"), "if")).toBe(
        "github.event_name == 'pull_request' && needs.changes.outputs.run_static == 'true'"
      );
      expect(field(jobBlock("security-gate"), "if")).toBe(
        "github.event_name == 'pull_request' && needs.changes.outputs.run_security == 'true'"
      );
    });

    it("security-gate scopes only the live npm audit and overrides steps on pull_request while keeping licenses and secrets unconditional", () => {
      const block = jobBlock("security-gate");
      expect(needsList(block)).toEqual(["changes"]);
      expect(block).toContain(
        "if: github.event_name != 'pull_request' || needs.changes.outputs.run_security_audit == 'true'"
      );
      expect(block).toContain("GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}");
      expect(block).toContain("run: npm run audit:overrides -- --check");
      expect(block).toContain(
        "run: npm run audit:overrides -- --check --allow-removable"
      );
      expect(block).toContain(
        "github.event.pull_request.user.login != 'dependabot[bot]'"
      );
      expect(block).toContain(
        "github.event.pull_request.user.login == 'dependabot[bot]'"
      );
      expect(block).not.toContain("github.actor");
      expect(block).toContain("run: npm run audit:licenses");
      expect(block).toContain("run: npm run audit:secrets");
    });

    it("no job runs the build+Playwright heavy path on a bare push, including non-gating cache-warm", () => {
      const heavyOnPush = jobNames.filter((name) => {
        if (name === "cross-device-matrix") return false;
        const block = jobBlock(name);
        const ifCondition = field(block, "if");
        const runsOnPush =
          ifCondition === undefined || /\bpush\b/.test(ifCondition);
        return runsOnPush && block.includes("npm run build");
      });
      expect(heavyOnPush).toEqual([]);
      expect(field(jobBlock("cache-warm"), "if")).toBe(
        "github.event_name == 'push' && github.ref == 'refs/heads/main'"
      );
      expect(jobBlock("cache-warm")).not.toContain("playwright test");
      expect(needsList(jobBlock("merge-gate"))).not.toContain("cache-warm");
    });
  });

  /**
   * ADR 0039 concurrency policy: superseded runs cancel automatically on both
   * `pull_request` and `push: main`, using a single per-PR or per-ref group
   * with no `ci-ignored-label-` split, while `workflow_dispatch` runs are
   * isolated in a per-run `dispatch-<run_id>` group.
   */
  describe("redundant runs supersede rather than accumulate", () => {
    const concurrency = ci.slice(
      ci.indexOf("\nconcurrency:"),
      ci.indexOf("\npermissions:")
    );

    it("cancels superseded runs on both pull_request and push to main", () => {
      expect(concurrency).toMatch(/^\s+cancel-in-progress: true$/m);
    });

    it("isolates workflow_dispatch per run while keying pull_request and push per PR or ref without label isolation", () => {
      expect(concurrency).toMatch(
        /^\s+group: \$\{\{ github\.event_name == 'workflow_dispatch' && format\('ci-\{0\}-dispatch-\{1\}', github\.workflow, github\.run_id\) \|\| format\('ci-\{0\}-\{1\}', github\.workflow, github\.event\.pull_request\.number \|\| github\.ref\) \}\}$/m
      );
      expect(concurrency).toContain(
        "github.event_name == 'workflow_dispatch' && format('ci-{0}-dispatch-{1}', github.workflow, github.run_id)"
      );
      expect(concurrency).toContain(
        "format('ci-{0}-{1}', github.workflow, github.event.pull_request.number || github.ref)"
      );
      expect(concurrency).not.toContain("ci-ignored-label-");
    });
  });

  /**
   * ADR 0039 requires every job to declare a `timeout-minutes` bound so one
   * hang cannot consume a large fraction of the monthly allowance, on a
   * standard hosted runner.
   */
  describe("every job bounds its own cost", () => {
    const SLIM_JOBS = new Set([
      "changes",
      "docs-gate",
      "merge-gate",
      "label-ready-bot-pr",
    ]);

    it.each(jobNames)(
      "%s declares timeout-minutes on a standard hosted runner",
      (name) => {
        const timeout = field(jobBlock(name), "timeout-minutes");
        expect(timeout).toBeDefined();
        expect(Number(timeout)).toBeGreaterThan(0);
        expect(field(jobBlock(name), "runs-on")).toBe(
          SLIM_JOBS.has(name) ? "ubuntu-slim" : "ubuntu-latest"
        );
      }
    );
  });

  describe("workflow hardening: least-privilege credentials, concurrency, and safe expressions", () => {
    const workflowsDir = path.join(process.cwd(), ".github/workflows");
    const workflowFiles = fs
      .readdirSync(workflowsDir)
      .filter((file) => file.endsWith(".yml") || file.endsWith(".yaml"))
      .sort();

    it.each(jobNames)(
      "%s declares explicit job-level contents: read permission",
      (name) => {
        expect(jobBlock(name)).toMatch(
          /^ {4}permissions:\n(?: {6}[a-z-]+: [a-z]+\n)* {6}contents: read$/m
        );
      }
    );

    it.each([
      "ci.yml",
      "study-data-core.yml",
      "synthetic-probes.yml",
      "scheduled-security-audit.yml",
    ])(
      "%s sets persist-credentials: false on every actions/checkout step",
      (file) => {
        const text = fs.readFileSync(path.join(workflowsDir, file), "utf8");
        const stepBlocks = text
          .split(/\n {6}- /)
          .slice(1)
          .filter((step) => step.includes("uses: actions/checkout@"));
        expect(stepBlocks.length).toBeGreaterThan(0);
        for (const step of stepBlocks) {
          expect(step).toContain("persist-credentials: false");
        }
      }
    );

    it("configures concurrency controls across every workflow file", () => {
      expect(workflowFiles.length).toBeGreaterThanOrEqual(13);
      for (const file of workflowFiles) {
        const text = fs.readFileSync(path.join(workflowsDir, file), "utf8");
        expect(text, file).toMatch(/^(?: {4})?concurrency:\n {2,6}group: /m);
      }
    });

    it("declares a positive timeout-minutes on every non-reusable job across all workflow files", () => {
      expect(workflowFiles.length).toBeGreaterThanOrEqual(13);
      for (const file of workflowFiles) {
        const text = fs.readFileSync(path.join(workflowsDir, file), "utf8");
        const { jobsSectionStart: sectionStart, jobs } =
          parseWorkflowJobs(text);
        expect(sectionStart, `${file} missing jobs: section`).toBeGreaterThan(
          -1
        );
        expect(jobs.length, `${file} has no jobs`).toBeGreaterThan(0);

        for (const { name, block } of jobs) {
          if (field(block, "uses")) {
            continue;
          }
          const rawTimeout = field(block, "timeout-minutes");
          const location = `${file}:${name}`;
          expect(
            rawTimeout,
            `${location} must declare timeout-minutes`
          ).toBeDefined();
          const cleaned = rawTimeout?.replace(/\s*#.*$/, "").trim();
          const value = Number(cleaned);
          expect(
            Number.isFinite(value) && value > 0,
            `${location} must declare a positive numeric timeout-minutes (got ${rawTimeout})`
          ).toBe(true);
        }
      }
    });

    it.each(["synthetic-probes.yml", "scheduled-security-audit.yml"])(
      "%s never interpolates ${{ }} into run: blocks",
      (file) => {
        const text = fs.readFileSync(path.join(workflowsDir, file), "utf8");
        const stepBlocks = text.split(/\n {6}- /).slice(1);
        for (const step of stepBlocks) {
          const singleLineRun = step.match(/(?:^|\n) {0,8}run: (?!\|)(.+)/);
          if (singleLineRun) {
            expect(
              singleLineRun[1],
              `${file}: ${step.split("\n")[0]}`
            ).not.toContain("${{");
          }
          const blockRun = step.match(
            /(?:^|\n) {0,8}run: \|\n((?: {10,}.*\n|\n)*)/
          );
          if (blockRun) {
            expect(
              blockRun[1],
              `${file}: ${step.split("\n")[0]}`
            ).not.toContain("${{");
          }
        }
      }
    );
  });

  describe("synthetic-probes.yml reliability, trace upload, and dynamic summary", () => {
    const syntheticPath = path.join(
      process.cwd(),
      ".github/workflows/synthetic-probes.yml"
    );
    const syntheticText = fs.readFileSync(syntheticPath, "utf8");
    const { jobs: syntheticJobs } = parseWorkflowJobs(syntheticText);
    const syntheticJobBlock =
      syntheticJobs.find((job) => job.name === "synthetic-probe-run")?.block ??
      "";

    it("declares timeout-minutes of at least 15 on synthetic-probe-run", () => {
      const rawTimeout = field(syntheticJobBlock, "timeout-minutes");
      expect(rawTimeout).toBeDefined();
      const timeout = Number(rawTimeout?.replace(/\s*#.*$/, "").trim());
      expect(timeout).toBeGreaterThanOrEqual(15);
    });

    it("bounds retries to 1 and emits github, blob, and json reports", () => {
      expect(syntheticText).toContain("--retries=1");
      expect(syntheticText).toContain("--reporter=github,blob,json");
      expect(syntheticText).toContain(
        "PLAYWRIGHT_JSON_OUTPUT_NAME: playwright-report/synthetic-probes.json"
      );
    });

    it("uploads blob-report/ via SHA-pinned actions/upload-artifact with if-no-files-found: ignore", () => {
      const stepBlocks = syntheticText.split(/\n {6}- /).slice(1);
      const uploadStep = stepBlocks.find((step) =>
        step.includes("actions/upload-artifact@")
      );
      expect(uploadStep).toBeDefined();
      expect(uploadStep).toMatch(
        /uses:\s+actions\/upload-artifact@[a-f0-9]{40}\b/i
      );
      expect(uploadStep).toContain("if: ${{ !cancelled() }}");
      expect(uploadStep).toContain("path: blob-report/");
      expect(uploadStep).toContain("if-no-files-found: ignore");
    });

    it("derives the step summary dynamically and removes the stale Warm Service Worker Navigation row", () => {
      expect(syntheticText).not.toContain("Warm Service Worker Navigation");
      expect(syntheticText).toContain(
        "node scripts/summarize-synthetic-probes.mjs"
      );
    });
  });
});
