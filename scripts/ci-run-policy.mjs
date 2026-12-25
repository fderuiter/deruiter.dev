#!/usr/bin/env node
/**
 * CI run policy for `.github/workflows/ci.yml` (#1773).
 *
 * The `changes` job runs this file with plain Node before anything is
 * installed, so it has no dependencies. It decides, for one workflow run,
 * which gate groups execute:
 *
 * - `run_docs`: the `docs-gate` fast path on `ubuntu-slim`. On only for
 *   docs-only pull requests (`app_changed == false`), skipping `static-gate`,
 *   `security-gate`, `unit-gate`, `unit-coverage`, `mutation-gate`, and the
 *   browser gates.
 * - `run_static`: `static-gate` (Postgres migration replay, typecheck, lint,
 *   verify). On for code PRs (including drafts and unpromoted bot PRs); off on
 *   `push: main` (PRs already gate merge).
 * - `run_security`: `security-gate`. Off for pure docs PRs, unpromoted bot
 *   PRs (bot drafts, which run lightweight `static-gate` only until they are
 *   marked ready), and `push: main` (daily `scheduled-security-audit.yml`
 *   audits `main`).
 * - `run_unit`: the Vitest shards and merged coverage floor enforcement. Off
 *   for drafts, unpromoted bot PRs, pure docs PRs, and `push: main`.
 * - `run_mutation`: the Stryker mutation gate. On for ready code PRs,
 *   `push: main` (saves the incremental baseline), and `workflow_dispatch`.
 * - `run_browser`: the build, the Playwright shards, the device gate and the
 *   Web Vitals bench.
 * - `auto_promote`: a bot PR is ready for review and lacks `ci:full`. The run
 *   treats it as promoted, and the `label-ready-bot-pr` job applies the label
 *   so the PR shows it and later pushes carry it in their payload.
 *
 * Merge Gate stays the single required check and reads the same outputs, so
 * a skipped gate is only ever accepted where this policy says it may be.
 * Merge Gate runs this file too (`--merge-gate`, #3601): its verdict comes
 * from the run-scope table `MERGE_GATE_JOBS` below.
 *
 * The draft flag comes from the pull request as it is when this job runs,
 * not from the event payload (#3185). See `readLiveDraft()`.
 *
 * The bot branch prefixes live here and nowhere else.
 * `__tests__/ci-run-policy.test.ts` ties them to `validateBranchName()` in
 * `lib/dx/git-guard.ts`, so a prefix added to the guard has to be classified
 * as a human or a bot prefix before the tests pass.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { pathToFileURL } from "node:url";

/** Branch prefixes opened by bot tools. Their PRs run quick checks only. */
export const BOT_BRANCH_PREFIXES = Object.freeze(["stitch/", "jules/"]);

/**
 * Conventional development branch prefixes. Listed so that every
 * prefix `validateBranchName()` accepts is classified exactly once.
 */
export const HUMAN_BRANCH_PREFIXES = Object.freeze([
  "feat/",
  "fix/",
  "chore/",
  "refactor/",
  "docs/",
  "perf/",
  "dx/",
  "test/",
  "ci/",
  "dev/",
]);

/**
 * Records full-suite promotion on a bot PR. `label-ready-bot-pr` in ci.yml
 * applies this label when a bot pull request is ready for review; label edits
 * do not trigger `ci.yml`.
 */
export const FULL_SUITE_LABEL = "ci:full";

/**
 * Top-level directories whose Markdown can reach the running app or its
 * build. A Markdown change there counts as a code change.
 */
const APP_SOURCE_ROOTS = new Set([
  "app",
  "components",
  "hooks",
  "lib",
  "prisma",
  "public",
  "types",
]);

/** Exact non-code paths outside the Markdown rule. */
const NON_CODE_FILES = new Set([
  "LICENSE",
  "NOTICE",
  ".github/CODEOWNERS",
  ".github/pull_request_template.md",
]);

/** Directory prefixes whose every file is prose or agent configuration. */
const NON_CODE_DIRECTORIES = Object.freeze([
  "adr/",
  "docs/",
  ".github/ISSUE_TEMPLATE/",
]);

/**
 * True only for paths on the explicit non-code allowlist. Anything else,
 * including a path this list has never heard of, counts as code, so the
 * filter fails safe.
 *
 * @param {string} file Repository-relative path, forward slashes.
 * @returns {boolean}
 */
export function isNonCodePath(file) {
  const normalized = file.replace(/\\/g, "/").replace(/^\.\//, "");
  if (normalized === "" || normalized.includes("..")) return false;
  if (NON_CODE_FILES.has(normalized)) return true;
  if (NON_CODE_DIRECTORIES.some((dir) => normalized.startsWith(dir))) {
    return true;
  }
  if (normalized.toLowerCase().endsWith(".md")) {
    const [first] = normalized.split("/");
    return !(normalized.includes("/") && APP_SOURCE_ROOTS.has(first));
  }
  return false;
}

/**
 * True when the PR head branch belongs to a bot tool.
 *
 * @param {string | undefined | null} headRef
 * @returns {boolean}
 */
export function isBotBranch(headRef) {
  const ref = (headRef ?? "").trim();
  return BOT_BRANCH_PREFIXES.some((prefix) => ref.startsWith(prefix));
}

/**
 * @typedef {object} RunPolicyInput
 * @property {string} eventName `github.event_name`.
 * @property {string} [headRef] `github.head_ref` on pull_request.
 * @property {boolean} [draft] `github.event.pull_request.draft`.
 * @property {string[]} [labels] PR label names.
 * @property {string[] | null} [changedFiles] Files the PR changes, or null
 *   when they could not be determined.
 */

/**
 * @typedef {object} RunPolicy
 * @property {boolean} appChanged
 * @property {boolean} botPr
 * @property {boolean} promoted
 * @property {boolean} draft
 * @property {boolean} runDocs
 * @property {boolean} runStatic
 * @property {boolean} runSecurity
 * @property {boolean} runUnit
 * @property {boolean} runMutation
 * @property {boolean} runBrowser
 * @property {boolean} runSecurityAudit
 * @property {boolean} runRandomizationParity
 * @property {boolean} autoPromote A ready bot PR without `ci:full`: CI
 *   applies the label.
 * @property {boolean} strykerForce
 * @property {string} arcadeDeviceGrep `--grep` for the arcade device specs
 *   `device-gate` runs; empty runs none.
 * @property {string} reason
 */

/** Files whose change invalidates Stryker's incremental report (#1772). */
const STRYKER_INPUTS = [
  "config/stryker/stryker.config.mjs",
  "config/stryker/vitest.stryker.config.mts",
  "package.json",
  "package-lock.json",
];

/**
 * Reads `config/ci-inputs.generated.json` outside `--merge-gate` (`merge-gate`
 * uses a single-file sparse checkout of `scripts/ci-run-policy.mjs` and reads
 * only `MERGE_GATE_JOBS`).
 */
function loadCiInputsManifest() {
  if (process.argv.includes("--merge-gate")) {
    return null;
  }
  const manifestUrl = new URL(
    "../config/ci-inputs.generated.json",
    import.meta.url
  );
  if (!fs.existsSync(manifestUrl)) {
    throw new Error(
      "Missing config/ci-inputs.generated.json; regenerate with `npm run doctor:fix`."
    );
  }
  return JSON.parse(fs.readFileSync(manifestUrl, "utf8"));
}

const CI_INPUTS_MANIFEST = loadCiInputsManifest();

/**
 * Files whose change requires running the live npm vulnerability audit on a PR.
 * Derived in `config/ci-inputs.generated.json` from static policy files and the
 * transitive import graph of the audit scripts; empty under `--merge-gate`.
 */
export const SECURITY_AUDIT_INPUTS = Object.freeze(
  CI_INPUTS_MANIFEST ? [...CI_INPUTS_MANIFEST.securityAudit.inputs] : []
);

/**
 * Files whose change requires running the R renv.lock validation and Python/R
 * randomization code parity steps in `mutation-gate`. Derived in
 * `config/ci-inputs.generated.json` from static policy/lockfile inputs and the
 * transitive import graph of the parity scripts; empty under `--merge-gate`.
 */
export const RANDOMIZATION_PARITY_INPUTS = Object.freeze(
  CI_INPUTS_MANIFEST ? [...CI_INPUTS_MANIFEST.randomizationParity.inputs] : []
);

/**
 * Directory prefixes whose any added or modified file requires running the
 * randomization code parity steps in `mutation-gate`; empty under `--merge-gate`.
 */
export const RANDOMIZATION_PARITY_PREFIXES = Object.freeze(
  CI_INPUTS_MANIFEST ? [...CI_INPUTS_MANIFEST.randomizationParity.prefixes] : []
);

/**
 * Arcade games by the display name their device specs' `describe` titles
 * carry ("Laser Loon on a tablet"), with the generated path regex for each
 * (#2517).
 */
export const ARCADE_DEVICE_GAMES = Object.freeze(
  CI_INPUTS_MANIFEST
    ? CI_INPUTS_MANIFEST.arcadeDevice.games.map((game) =>
        Object.freeze([game.name, new RegExp(game.pattern, game.flags)])
      )
    : []
);

const ARCADE_SUITE_RULES = Object.freeze(
  CI_INPUTS_MANIFEST
    ? CI_INPUTS_MANIFEST.arcadeDevice.suiteRules.map((rule) =>
        Object.freeze({
          grepTitles: Object.freeze([...rule.grepTitles]),
          regex: new RegExp(rule.pattern, rule.flags),
        })
      )
    : []
);

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Unit and component tests (`__tests__/` outside `e2e/`) run in Vitest and
 * cannot change what a device spec sees, so they select no game (#2531). A
 * test-only sweep that names many games otherwise queued every game's
 * device specs, about 1,100 tests, and ran device-gate into its timeout.
 */
const UNIT_TEST_PATH = /^__tests__\/(?!e2e\/)/;

/**
 * Documentation, including the TypeDoc reference generated from `lib/`, is
 * never served to a device spec. A tooling bump that regenerates the
 * reference names a dozen games by path and otherwise queued their device
 * specs and ran device-gate into its timeout (#2511).
 */
const DOCS_PATH = /^docs\//;

/**
 * The Playwright `--grep` pattern for the device specs a change set touches.
 * Empty when it touches no device-covered code; `.` (everything) when the
 * change set is unknown, so the filter fails safe.
 *
 * @param {string[] | null | undefined} files
 * @returns {string}
 */
export function arcadeDeviceGrep(files) {
  if (!Array.isArray(files) || files.length === 0) return ".";
  const relevant = files.filter(
    (file) => !UNIT_TEST_PATH.test(file) && !DOCS_PATH.test(file)
  );
  const titles = [];
  const addTitle = (title) => {
    if (!titles.includes(title)) titles.push(title);
  };
  for (const rule of ARCADE_SUITE_RULES) {
    if (relevant.some((file) => rule.regex.test(file))) {
      for (const title of rule.grepTitles) addTitle(title);
    }
  }
  for (const [name, paths] of ARCADE_DEVICE_GAMES) {
    if (relevant.some((file) => paths.test(file))) addTitle(name);
  }
  return titles.map(escapeRegExp).join("|");
}

/**
 * Decides which gate groups run. Pure, so the tests can drive every case.
 *
 * @param {RunPolicyInput} input
 * @returns {RunPolicy}
 */
export function computeRunPolicy(input) {
  const { eventName } = input;
  if (eventName !== "pull_request") {
    // push to main and workflow_dispatch: only mutation-gate runs (saving the
    // Stryker incremental baseline on main, alongside non-gating cache-warm).
    // PRs already pass Merge Gate before squash-merge, and weekly-train.yml
    // re-verifies main HEAD before release.
    return {
      appChanged: true,
      botPr: false,
      promoted: false,
      draft: false,
      runDocs: false,
      runStatic: false,
      runSecurity: false,
      runUnit: false,
      runMutation: true,
      runBrowser: false,
      runSecurityAudit: false,
      runRandomizationParity: eventName === "workflow_dispatch",
      autoPromote: false,
      strykerForce: false,
      arcadeDeviceGrep: "",
      reason: `${eventName}: mutation-gate baseline refresh only (plus cache-warm on main); PR gates are pull_request only.`,
    };
  }

  const files = input.changedFiles;
  // Unknown change set: assume code changed.
  const appChanged =
    !Array.isArray(files) ||
    files.length === 0 ||
    files.some((file) => !isNonCodePath(file));
  const botPr = isBotBranch(input.headRef);
  const labeled = (input.labels ?? []).includes(FULL_SUITE_LABEL);
  const draft = input.draft === true;
  // A bot PR that is ready for review promotes itself: this run gets every
  // gate, and `label-ready-bot-pr` applies the label it lacks. A label added
  // with GITHUB_TOKEN starts no new run, so the full suite runs once. A bot
  // draft stays on quick checks until it is marked ready.
  const autoPromote = botPr && !draft && !labeled;
  const promoted = labeled || autoPromote;
  // #2541: a draft runs quick checks too. The full local suite is required
  // before every push, and on the 20-job free runner pool the draft's unit
  // shards only delay the one ready PR in the merge lane.
  const quickOnly = (botPr && !promoted) || draft;
  const runDocs = !appChanged;
  const runStatic = appChanged;
  const runSecurity = appChanged && !(botPr && !promoted);
  const runUnit = !quickOnly && appChanged;
  const runMutation = !quickOnly && appChanged;
  const runBrowser = !quickOnly && appChanged;
  const runSecurityAudit =
    !Array.isArray(files) ||
    files.length === 0 ||
    files.some((file) => SECURITY_AUDIT_INPUTS.includes(file));
  const runRandomizationParity =
    !Array.isArray(files) ||
    files.length === 0 ||
    files.some((file) => {
      const normalized = file.replace(/\\/g, "/").replace(/^\.\//, "");
      return (
        RANDOMIZATION_PARITY_INPUTS.includes(normalized) ||
        RANDOMIZATION_PARITY_PREFIXES.some((prefix) =>
          normalized.startsWith(prefix)
        )
      );
    });
  const strykerForce =
    !Array.isArray(files) ||
    files.some((file) => STRYKER_INPUTS.includes(file));

  let reason;
  if (botPr && !promoted) {
    reason = appChanged
      ? `bot draft PR (${input.headRef}): static checks only until it is marked ready, when CI applies '${FULL_SUITE_LABEL}'.`
      : `bot draft PR (${input.headRef}): docs-gate only until it is marked ready, when CI applies '${FULL_SUITE_LABEL}'.`;
  } else if (draft) {
    reason = appChanged
      ? "draft PR: static and security checks only; every gate runs once the PR is marked ready."
      : "draft PR: docs-gate only; merge gate passes once the PR is marked ready.";
  } else if (!appChanged) {
    reason =
      "docs-only PR: docs-gate fast path only; static, security, unit and browser gates skipped.";
  } else {
    reason = "code change: every gate runs.";
  }
  if (autoPromote) {
    reason += ` Ready bot PR (${input.headRef}): CI applies '${FULL_SUITE_LABEL}'.`;
  }

  return {
    appChanged,
    botPr,
    promoted,
    draft,
    runDocs,
    runStatic,
    runSecurity,
    runUnit,
    runMutation,
    runBrowser,
    runSecurityAudit,
    runRandomizationParity,
    autoPromote,
    strykerForce,
    arcadeDeviceGrep: runBrowser ? arcadeDeviceGrep(files) : "",
    reason,
  };
}

/**
 * Reads the pull request's draft flag from the REST API (#3185).
 *
 * The event payload records the flag as it was when the event fired. A push
 * to a draft followed seconds later by "Ready for review" starts two runs in
 * the same concurrency group, and GitHub does not always queue them in the
 * order they happened. When the push run is queued last it cancels the ready
 * run, keeps `draft: true` from its payload, skips the unit and browser gates
 * and fails Merge Gate on a PR that is ready (#2559, #2810). Asking the API
 * instead means whichever run survives sees the PR as it is now.
 *
 * Returns null when the flag cannot be read (no token, a network error, a
 * non-2xx status or an unexpected body), and the caller keeps the payload's
 * value. Merge Gate still fails a real draft either way.
 *
 * @param {object} options
 * @param {string | undefined} options.apiUrl `GITHUB_API_URL`.
 * @param {string | undefined} options.repository `owner/name`.
 * @param {string | undefined} options.prNumber The pull request number.
 * @param {string | undefined} options.token A token that can read the PR.
 * @param {typeof fetch} [options.fetchImpl] Injected for tests.
 * @returns {Promise<boolean | null>}
 */
export async function readLiveDraft({
  apiUrl,
  repository,
  prNumber,
  token,
  fetchImpl = globalThis.fetch,
}) {
  if (!apiUrl || !repository || !/^\d+$/.test(prNumber ?? "") || !token) {
    return null;
  }
  try {
    const response = await fetchImpl(
      `${apiUrl}/repos/${repository}/pulls/${prNumber}`,
      {
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${token}`,
          "X-GitHub-Api-Version": "2022-11-28",
        },
        signal: AbortSignal.timeout(10_000),
      }
    );
    if (!response.ok) return null;
    const body = await response.json();
    return typeof body?.draft === "boolean" ? body.draft : null;
  } catch {
    return null;
  }
}

/**
 * How Merge Gate treats one gate job's result for an event (#3601).
 *
 * - `required`: only `success` passes.
 * - `required-when-docs-only`: only `success` passes when `changes` succeeded
 *   and reported a docs-only change; otherwise `skipped` (or `success`) passes.
 * - `skippable-when-docs-only`: `success` passes; `skipped` also passes, but
 *   only when `changes` itself succeeded and reported a docs-only change.
 *   Otherwise the job is required.
 * - `absent`: not required for the event. The result is logged, never judged.
 */
export const GATE_SCOPE = Object.freeze({
  REQUIRED: "required",
  REQUIRED_WHEN_DOCS_ONLY: "required-when-docs-only",
  SKIPPABLE_WHEN_DOCS_ONLY: "skippable-when-docs-only",
  ABSENT: "absent",
});

/**
 * @typedef {object} MergeGateJob
 * @property {string} job Job id in `.github/workflows/ci.yml`.
 * @property {"run_docs" | "run_static" | "run_security" | "run_unit" | "run_mutation" | "run_browser" | null} runFlag
 *   The `changes` output the job's own `if:` reads, or null when it runs on
 *   every non-ignored trigger.
 * @property {string} pullRequest Its `GATE_SCOPE` on `pull_request`.
 * @property {string} push Its `GATE_SCOPE` on `push` to `main`.
 */

const required = GATE_SCOPE.REQUIRED;
const skippableWhenDocsOnly = GATE_SCOPE.SKIPPABLE_WHEN_DOCS_ONLY;
const browserGate = (job) =>
  Object.freeze({
    job,
    runFlag: "run_browser",
    pullRequest: skippableWhenDocsOnly,
    push: GATE_SCOPE.ABSENT,
  });

/**
 * The run-scope table (#3601): every job Merge Gate waits for, in its
 * `needs:` order, and when each is required, skippable or absent. Merge
 * Gate's verdict comes from this table (`evaluateMergeGate()`), and
 * `__tests__/ci-execution-policy.test.ts` fails when ci.yml's `needs:` list
 * or a job's `if:` drifts from it.
 *
 * Code gates are skippable on a pull request only when `changes` succeeded and
 * classified the PR as docs-only (in which case `docs-gate` is required).
 * Drafts and unpromoted bot PRs fail Merge Gate on their own.
 *
 * @type {ReadonlyArray<Readonly<MergeGateJob>>}
 */
export const MERGE_GATE_JOBS = Object.freeze([
  Object.freeze({
    job: "changes",
    runFlag: null,
    pullRequest: required,
    push: required,
  }),
  Object.freeze({
    job: "docs-gate",
    runFlag: "run_docs",
    pullRequest: GATE_SCOPE.REQUIRED_WHEN_DOCS_ONLY,
    push: GATE_SCOPE.ABSENT,
  }),
  Object.freeze({
    job: "static-gate",
    runFlag: "run_static",
    pullRequest: skippableWhenDocsOnly,
    push: GATE_SCOPE.ABSENT,
  }),
  Object.freeze({
    job: "unit-gate",
    runFlag: "run_unit",
    pullRequest: skippableWhenDocsOnly,
    push: GATE_SCOPE.ABSENT,
  }),
  Object.freeze({
    job: "unit-coverage",
    runFlag: "run_unit",
    pullRequest: skippableWhenDocsOnly,
    push: GATE_SCOPE.ABSENT,
  }),
  Object.freeze({
    job: "mutation-gate",
    runFlag: "run_mutation",
    pullRequest: skippableWhenDocsOnly,
    push: required,
  }),
  Object.freeze({
    job: "security-gate",
    runFlag: "run_security",
    pullRequest: skippableWhenDocsOnly,
    push: GATE_SCOPE.ABSENT,
  }),
  browserGate("build"),
  browserGate("heavy-gate"),
  browserGate("bench-gate"),
  browserGate("heavy-gate-report"),
  browserGate("device-gate"),
]);

/**
 * The other jobs in ci.yml, with the reason Merge Gate does not wait for
 * them. A new job has to land in this list or in `MERGE_GATE_JOBS`.
 */
export const NON_GATE_JOBS = Object.freeze({
  "merge-gate": "the required summary itself",
  "cross-device-matrix": "workflow_dispatch only, on demand",
  "cache-warm": "main push cache refresh, not a gate (#1769)",
  "label-ready-bot-pr":
    "records the ci:full promotion `changes` already applied to this run",
});

/**
 * @typedef {object} MergeGateVerdict
 * @property {boolean} passed
 * @property {string[]} lines Log lines; failures carry `::error::`.
 */

/**
 * Merge Gate's verdict for one run, from the run-scope table.
 *
 * Fails closed: an event with no scope, a draft, an unpromoted bot PR, and
 * a gate missing from `needs` all fail.
 *
 * @param {object} input
 * @param {string} input.eventName `github.event_name`.
 * @param {Record<string, { result?: string, outputs?: Record<string, string> }>} input.needs
 *   GitHub's `needs` context, as `toJSON(needs)` renders it.
 * @returns {MergeGateVerdict}
 */
export function evaluateMergeGate({ eventName, needs }) {
  const lines = [];
  let passed = true;
  const fail = (message) => {
    lines.push(`::error::${message}`);
    passed = false;
  };

  const scopeKey =
    eventName === "pull_request"
      ? "pullRequest"
      : eventName === "push"
        ? "push"
        : null;
  if (scopeKey === null) {
    // CI-03: workflow_dispatch and any unrecognized trigger.
    fail(
      `Merge Gate has no defined validation for event '${eventName}'; failing closed so this required check can never be satisfied by an unsupported trigger.`
    );
    return { passed, lines };
  }

  const changes = needs?.changes ?? {};
  const outputs = changes.outputs ?? {};
  if (scopeKey === "pullRequest") {
    // #3185: `changes` read the live draft flag, not the event payload.
    if (outputs.draft === "true") {
      fail(
        "PR is a draft; mark it ready for review to run every gate. This is not a test failure: a draft runs only the static and security gates."
      );
    }
    if (outputs.bot_pr === "true" && outputs.promoted !== "true") {
      fail(
        `bot PR: full suite runs when marked ready (CI applies the '${FULL_SUITE_LABEL}' label).`
      );
    }
  }
  // A failed `changes` job has no trustworthy outputs, so it never excuses
  // a skip.
  const docsOnly =
    changes.result === "success" && outputs.app_changed === "false";

  for (const row of MERGE_GATE_JOBS) {
    const scope = row[scopeKey];
    const result = needs?.[row.job]?.result ?? "missing";
    if (scope === GATE_SCOPE.ABSENT) {
      lines.push(`${row.job}: ${result} (not required for ${eventName})`);
    } else if (scope === GATE_SCOPE.REQUIRED_WHEN_DOCS_ONLY) {
      if (docsOnly) {
        lines.push(`${row.job}: ${result} (docs-only fast path)`);
        if (result !== "success") {
          fail(`Required job '${row.job}' did not succeed (result: ${result})`);
        }
      } else {
        lines.push(`${row.job}: ${result} (code change: skipped accepted)`);
        if (result !== "success" && result !== "skipped") {
          fail(`Job '${row.job}' did not succeed (result: ${result})`);
        }
      }
    } else if (scope === GATE_SCOPE.SKIPPABLE_WHEN_DOCS_ONLY && docsOnly) {
      lines.push(`${row.job}: ${result} (docs-only change: skipped accepted)`);
      if (result !== "success" && result !== "skipped") {
        fail(`Job '${row.job}' did not succeed (result: ${result})`);
      }
    } else {
      lines.push(`${row.job}: ${result}`);
      if (result !== "success") {
        fail(`Required job '${row.job}' did not succeed (result: ${result})`);
      }
    }
  }
  return { passed, lines };
}

/**
 * Merge Gate mode: reads `EVENT_NAME` and `NEEDS_JSON` (`toJSON(needs)`),
 * prints the verdict and exits 1 unless it passed.
 */
function runMergeGate() {
  let needs = null;
  try {
    needs = JSON.parse(process.env.NEEDS_JSON ?? "");
  } catch {
    needs = null;
  }
  if (needs === null || typeof needs !== "object" || Array.isArray(needs)) {
    console.log(
      "::error::Merge Gate could not read the needs context (NEEDS_JSON); failing closed."
    );
    process.exitCode = 1;
    return;
  }
  const verdict = evaluateMergeGate({
    eventName: process.env.EVENT_NAME ?? "",
    needs,
  });
  for (const line of verdict.lines) console.log(line);
  process.exitCode = verdict.passed ? 0 : 1;
}

/**
 * Formats a policy as `key=value` lines for `$GITHUB_OUTPUT`.
 *
 * @param {RunPolicy} policy
 * @returns {string}
 */
export function formatOutputs(policy) {
  const flag = (value) => (value ? "true" : "false");
  return [
    `app_changed=${flag(policy.appChanged)}`,
    `bot_pr=${flag(policy.botPr)}`,
    `promoted=${flag(policy.promoted)}`,
    `draft=${flag(policy.draft)}`,
    `run_docs=${flag(policy.runDocs)}`,
    `run_static=${flag(policy.runStatic)}`,
    `run_security=${flag(policy.runSecurity)}`,
    `run_unit=${flag(policy.runUnit)}`,
    `run_mutation=${flag(policy.runMutation)}`,
    `run_browser=${flag(policy.runBrowser)}`,
    `run_security_audit=${flag(policy.runSecurityAudit)}`,
    `run_randomization_parity=${flag(policy.runRandomizationParity)}`,
    `auto_promote=${flag(policy.autoPromote)}`,
    `stryker_force=${flag(policy.strykerForce)}`,
    `arcade_device_grep=${policy.arcadeDeviceGrep}`,
    "",
  ].join("\n");
}

/**
 * Files the checked-out pull_request merge commit changes against its base
 * (the merge commit's first parent). Null when git cannot answer, or when
 * HEAD is not the test-merge commit of the expected PR head, so a plain
 * commit's own diff is never mistaken for the whole PR.
 *
 * @param {string | undefined} prHeadSha `github.event.pull_request.head.sha`.
 * @returns {string[] | null}
 */
function readChangedFiles(prHeadSha) {
  try {
    const parents = execFileSync(
      "git",
      ["rev-list", "--parents", "-n", "1", "HEAD"],
      { encoding: "utf-8" }
    )
      .trim()
      .split(/\s+/);
    if (parents.length !== 3) return null;
    if (prHeadSha && parents[2] !== prHeadSha) return null;
    const out = execFileSync(
      "git",
      ["diff", "--name-only", "--no-renames", "HEAD^1", "HEAD"],
      { encoding: "utf-8" }
    );
    return out
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
  } catch {
    return null;
  }
}

async function main() {
  const eventName = process.env.EVENT_NAME ?? "";
  let labels = [];
  try {
    labels = JSON.parse(process.env.PR_LABELS || "[]");
  } catch {
    labels = [];
  }
  const changedFiles =
    eventName === "pull_request"
      ? readChangedFiles(process.env.PR_HEAD_SHA)
      : [];
  const payloadDraft = process.env.PR_DRAFT === "true";
  const liveDraft =
    eventName === "pull_request"
      ? await readLiveDraft({
          apiUrl: process.env.GITHUB_API_URL,
          repository: process.env.GITHUB_REPOSITORY,
          prNumber: process.env.PR_NUMBER,
          token: process.env.GITHUB_TOKEN,
        })
      : null;
  const policy = computeRunPolicy({
    eventName,
    headRef: process.env.HEAD_REF,
    draft: liveDraft ?? payloadDraft,
    labels: Array.isArray(labels) ? labels.map(String) : [],
    changedFiles,
  });

  if (eventName === "pull_request") {
    console.log(
      liveDraft === null
        ? `Draft state: ${payloadDraft} (event payload; the live PR could not be read)`
        : `Draft state: ${liveDraft} (live PR; the event payload said ${payloadDraft})`
    );
  }
  console.log(`Run policy: ${policy.reason}`);
  console.log(
    `Arcade device specs: ${policy.arcadeDeviceGrep ? `--grep "${policy.arcadeDeviceGrep}"` : "none"}`
  );
  if (Array.isArray(changedFiles) && eventName === "pull_request") {
    console.log(`Changed files (${changedFiles.length}):`);
    for (const file of changedFiles) {
      console.log(`  ${isNonCodePath(file) ? "docs" : "code"}  ${file}`);
    }
  } else if (changedFiles === null) {
    console.log(
      "Could not list changed files; treating the PR as a code change."
    );
  }

  const output = formatOutputs(policy);
  process.stdout.write(output);
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, output);
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `### CI run policy\n\n${policy.reason}\n`
    );
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  if (process.argv.includes("--merge-gate")) {
    runMergeGate();
  } else {
    await main();
  }
}
