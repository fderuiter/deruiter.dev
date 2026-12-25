# Monitor GitHub Actions Minutes

Last verified: 2026-12-17 against GitHub repository metadata and current
workflow configuration (including CodeQL Advanced Setup with concurrency and
closed-PR cancellation). The repository is public; standard hosted-runner
minutes are free for public repositories.

Governing policy: [ADR 0039](../../adr/0039-github-pro-plan-capabilities-and-actions-minutes-governance.md).

## Why this exists

The repository is public, so standard GitHub-hosted runner minutes are free.
Keep using standard runner labels: larger runners are billable, and artifact
and cache storage have separate limits. Workflow timeouts, bounded device
coverage and avoiding duplicate gating runs still matter. On 2026-09-13 the previous single-job `.github/workflows/ci.yml`
design (full four-device Playwright matrix on every PR push, repeated
identically on the post-merge `main` push) exhausted the private-repository
allowance during one active day of iteration. #733 restructured the workflow
to reduce duplicate and unnecessary work. This page tracks workflow usage,
storage, and run duration, mirroring
[monitor-vercel-headroom.md](./monitor-vercel-headroom.md).

**Correction 2026-09-18:** this page previously stated that Actions billing
usage was not readable through the API and that checking it was a dashboard
action. That is wrong. The enhanced billing endpoint reads it directly, given
a token carrying the `user` scope (`gh auth refresh -h github.com -s user`):

```bash
gh api "/users/fderuiter/settings/billing/usage?year=2026&month=9"
```

The legacy `/settings/billing/actions` endpoint now returns `410 Gone` and
must not be used.

Two properties of the response matter and are easy to get wrong:

- **Only private repositories draw on the allowance.** Public repositories
  appear in the same response with their minutes fully discounted. Summing
  every `usageItems` entry overstates use several times over. September 2026
  totalled 19,955 minutes across all repositories, but only 2,433 counted
  against the allowance. Filter to private repositories before summing.
- **`netAmount` is not a usage signal.** It stays `0.00` both when usage is
  comfortably inside the allowance and when the allowance is exhausted with
  a $0 spending limit, because in the latter case GitHub refuses the jobs
  rather than billing them. Measure `quantity` against the allowance; do not
  infer headroom from cost.

## Check before a heavy iteration day

Before merging or dispatching anything expected to trigger several CI runs in
one day (a run of follow-up PRs, several `workflow_dispatch` cross-device
runs, repeated pushes while chasing a flaky test):

1. Open **Settings → Billing → Actions minutes** for the account owning
   `fderuiter/deruiter.dev` (organization or personal account billing settings,
   whichever holds this repository).
2. Confirm standard GitHub-hosted runners remain selected. Public-repository
   runner minutes are free; larger runners and artifact/cache storage may
   still incur costs or hit separate limits.
3. Prefer `heavy-gate`'s single-device PR shards over dispatching
   `cross-device-matrix` unless the change specifically needs the full matrix.
   Validate speculative fixes locally first (`npm run typecheck && npm run
   lint && npx playwright test --project=chromium <file>`).
4. Review run duration and storage separately from minutes. Free
   standard-runner minutes do not make an unbounded job or a growing pile of
   artifacts safe.

## What changed to reduce cost (ADR 0039 / #733 / #1767)

Issue #1767 cut the pull request critical path from about 33 minutes to a target
of 13 to 16 by running work in parallel and building once, without removing
a gate or lowering a threshold:

- `changes` (Change Detection & Run Policy) runs
  `scripts/ci-run-policy.mjs` first, with no install. It decides whether the
  PR changes code, whether it is a draft, and whether it comes from a bot
  branch (#1773). It reads the draft flag from the live pull request, not
  from the event payload, so a push run that GitHub queues after "Ready for
  review" still runs every gate (#3185).
- `static-gate` (migration replay, schema drift, docs drift, `lint:docs`,
  typecheck, lint, and `npm run verify -- --skip-benchmark-evidence`) runs on
  every trigger with the Postgres service. It caches `tsconfig.tsbuildinfo`
  and `.eslintcache`; both are content-keyed, so a stale entry only skips
  unchanged files.
- `unit-gate` runs Vitest with coverage in three shards (`npm run
  test:ci:shard`), each with Chromium for the Mermaid corpus suite (#954).
  `unit-coverage` merges their blobs (`npm run test:ci:merge`) and enforces
  the `vitest.config.mts` thresholds on the combined result. It then holds
  every file under `lib/` and `hooks/` to a floor of its own, 60% statements
  and 50% branches, with `scripts/check-coverage-file-floors.ts` (#3486). The
  files below that floor when the check landed are listed in
  `config/coverage-file-floors.json` (validated against
  `config/coverage-file-floors.schema.json`, published at
  `/schemas/coverage-file-floors.schema.json`) at their coverage then; none may slip,
  and an entry goes once its file reaches the floor. Property fuzzing runs
  inside this suite.
- `mutation-gate` runs Stryker. PRs and `main` pushes run incrementally
  against the newest report a `main` push saved; a PR that changes Stryker's
  configuration or the lockfile forces a full run, and
  `mutation-weekly.yml` runs every mutant weekly (#1772). The same workflow
  mutates the game engines (Trial & Error scoring and validation, the Duck
  engine) in a separate `mutation-engines` job, bounded at 75 minutes, with
  a break per file in `config/stryker/stryker.engines.config.mjs`; PRs never run it
  (#2529). The Garmin engine runs the same way in its own
  `mutation-garmin` job, bounded at 90 minutes, with its breaks in
  `config/stryker/stryker.garmin.config.mjs` (#2564). The study data SDTM, ADaM and TLF
  derivations run in `mutation-study-data`, one job per layer (`sdtm`, `adam`,
  `tlf`, set by `STRYKER_STUDY_DATA_LAYER`), each bounded at 150 minutes, with
  their breaks in `config/stryker/stryker.study-data.config.mjs` (#2607).
- `study-data-core.yml` is a separate workflow, not a gate in `ci.yml`, and
  its CORE job is the ruleset's second required check. It
  runs the CDISC Rules Engine (CORE) on the Study Data Pipeline's seed-301
  SDTM and the USDM fixture, and fails on any finding that
  `scripts/study-data-core-allowlist.json` does not explain (#2603). It
  also runs CORE over all 16 "Inject an issue" scenarios and fails when the
  committed findings are stale (#2992), four views at a time. It starts on
  every pull request, but a `scope` job of a few seconds skips CORE unless
  the pull request changes `lib/study-data/**`, `lib/crf/**`,
  `lib/clinical-standards/**` or its own files. It also runs on those
  changes to `main` and weekly, bounded at 45 minutes.
- `security-gate` (vulnerability, license and secret audits) runs on every
  trigger.
- `codeql.yml` (CodeQL Advanced Setup, named `CodeQL`) runs static analysis for
  `javascript-typescript` and `actions` with `build-mode: none`, bounded at
  `timeout-minutes: 45`, on `push` to `main`, `pull_request` targeting `main`
  (with `paths-ignore` skipping docs-only edits), weekly `schedule`, and
  `workflow_dispatch`. It declares top-level `permissions: {}` with
  job-scoped `actions: read`, `contents: read`, and `security-events: write`,
  and uses workflow-level concurrency
  (`codeql-${{ github.workflow }}-${{ github.event.pull_request.number || github.ref }}`
  with `cancel-in-progress: true`) so superseding `main` pushes and duplicate
  PR revisions cancel older in-flight runs. Its companion
  `cancel-closed-pr-codeql.yml` joins the PR's concurrency group on
  `pull_request: [closed]` into `main` with `permissions: {}` and a single
  `if: false` (`timeout-minutes: 1`) job, cancelling active CodeQL runs without
  allocating a runner. **Migration guardrail (PR #4350):** GitHub CodeQL
  Default Setup (`dynamic/github-code-scanning/codeql`) must remain disabled in
  **Settings -> Code security -> Code scanning** before merging or running
  `.github/workflows/codeql.yml`, because GitHub Code Scanning rejects
  duplicate SARIF uploads when Default Setup and Advanced Setup are active
  together.
- `build` runs `npm run build` once per PR, in parallel with `static-gate`
  (#2542), checks the bundle budgets, and uploads the build as an artifact
  (#1769).
- `heavy-gate` runs the full chromium e2e suite in three shards against that
  artifact (#1770). `bench-gate` measures Web Vitals on the same build:
  `bench:pages --assert` validates `.next/build-provenance.json` instead of
  rebuilding, then runs the full `npm run verify` while that evidence is
  minutes old. `heavy-gate-report` merges the shard reports, lists tests
  that passed only on retry, and applies the accessibility gate.
- The browser jobs (`unit-gate` for the Mermaid corpus suite, the
  `heavy-gate` shards, `bench-gate`, `device-gate`, `cross-device-matrix`)
  run in `mcr.microsoft.com/playwright`, pinned by digest to the locked
  `@playwright/test` version, so none of them downloads a browser or runs
  apt (#1771). `__tests__/ci-toolchain-pinning.test.ts` fails when the image
  tag and the lockfile disagree, so bump them together.
- `device-gate` runs the two device-engine-dependent specs
  (`visual.spec.ts`, `touch-controls.spec.ts`) against the three non-chromium
  projects, on the same artifact, plus the arcade tablet and phone specs for
  the games a PR touches (#2517). It runs as four shards (#2722), because a PR
  that touches the shared tablet kit selects every game.
- `cache-warm` runs only on `main` pushes and is not a gate. It warms the
  `main` `node_modules`, `oss-credits` (via `setup-node-workspace`), and
  `static-incremental-*` (`.eslintcache`, `.prettiercache`) caches that PR runs
  fall back to, because a PR's own caches are invisible to other PRs (#1769).
  Production builds disable the persistent webpack cache in `next.config.ts` to
  stay within Vercel's 8 GB memory budget, so `cache-warm` does not run
  `npm run build` or save `.next/cache`.
- `merge-gate` is the required-checks summary job: it `needs:` every gate
  above and fails unless each one that should run for the event reported
  success. See the [required check
  contract](#required-check-contract-for-branch-protection-732) below.
- `cross-device-matrix` (the full four-device matrix against the full suite)
  is `workflow_dispatch`-only, for a release or a device-sensitive change
  that specifically warrants it.
- The one-time Jules consolidation PR (#1029) used the same required pre-merge
  gates as other changes and has landed. All work targets `main`; the retired
  `dev` branch is not a CI target (see [ADR 0050](../../adr/0050-jules-consolidation-release.md)).

### Which gates run for which pull request (#1773)

| Pull request | Runs | Merge Gate |
| --- | --- | --- |
| Code change, ready for review | Every gate | Green when every gate passes |
| Docs-only change | Every gate except `build`, `heavy-gate`, `bench-gate`, `heavy-gate-report`, `device-gate` | Green when the rest pass |
| Draft | Static and security gates only (#2541) | Red ("PR is a draft; mark it ready for review to run every gate") until marked ready, which re-runs everything |
| Bot branch (`stitch/`, `jules/`), draft | Static gate only | Red: "PR is a draft; mark it ready for review to run every gate" |
| Bot branch, ready for review | Every gate the change needs; CI applies `ci:full` | Green when they pass |

A change is docs-only when every changed file is on the explicit allowlist
in `scripts/ci-run-policy.mjs`: Markdown outside the app source directories,
`adr/`, `docs/`, `.github/ISSUE_TEMPLATE/`, and a few
named files. Any other path counts as code. A bot PR promotes itself once it
is ready for review: marking it ready triggers `ready_for_review`, `changes`
runs it with every gate, and the `label-ready-bot-pr` job applies the `ci:full`
label on same-repo PRs (fork PRs still run the full suite and pass Merge Gate
even though `label-ready-bot-pr` skips when the token is read-only). Label edits
never trigger or cancel `CI Pipeline` runs, so adding triage labels or editing
`ci:full` does not interrupt an in-progress run or spawn skipped runs. To keep a
bot PR on quick checks, convert it to a draft; removing the label alone does
not, because the next push or `ready_for_review` event promotes it again. The
bot prefix list lives in `scripts/ci-run-policy.mjs`, and
`__tests__/ci-run-policy.test.ts` ties it to `validateBranchName()`.

## CI-02: targeted device coverage gates pull requests to `main`

Before this change, `device-gate` was `post-merge-device-smoke`: it ran only
on the `push` to `main` after a squash-merge, so a device-engine regression
(a pixel-diff drift or a touch-only interaction bug) could land on `main`
before anything caught it. The PR's own `heavy-gate` run only exercised
`chromium`. `device-gate` now runs on the pull request itself, alongside
`heavy-gate`, so both the full-suite `chromium` run and the targeted
`Tablet Safari` / `Mobile Safari` / `Mobile Chrome` run of `visual.spec.ts`
and `touch-controls.spec.ts` gate the merge. Nothing now re-runs that
targeted suite a second time on the post-merge push. The reduced-scope split
from #733/#775 (one four-device matrix run per merge, not per push and per PR)
is unchanged. It only moved from after the merge to before it.

`main`-push confirmation stays deliberately bounded to `changes`,
`static-gate`, `unit-gate`, `unit-coverage`, `mutation-gate` and
`security-gate`, as a safety net for a direct push that bypasses PR review.
The non-gating `cache-warm` job also runs on `main` pushes.
The `main` ruleset (which replaced classic branch protection on 2026-10-20)
is described in [Main Branch Protection](release-and-deploy.md#main-branch-protection).
The bounded push jobs are not a repeat of the build/Playwright work the merged
PR already did. The full
four-device matrix remains a one-click `workflow_dispatch` job
(`cross-device-matrix`); nothing here changes when or how often that runs
automatically (it doesn't).

### Required check contract for branch protection (#732)

`.github/workflows/ci.yml` exposes one job whose sole purpose is to be the
required status check: **`Merge Gate (Required Checks Summary)`** (the
`merge-gate` job's `name:`). Require exactly that check for `main` under
the `main` ruleset's "Require status checks to pass" rule, bound to the
GitHub Actions app (integration ID `15368`). The ruleset has required exactly
that check since 2026-10-20 (classic branch protection required it from
2026-09-28 until then); see [Main Branch Protection](release-and-deploy.md#main-branch-protection). The retired `dev` → `main` consolidation PR (#1029) was gated on the
same `main` rule.

This replaces the two check names #732 originally listed
(`Rigor Ecosystem (Logic, Visual, Performance)` and
`Security Gate (Vulnerability Audit)`). The first has not existed under that
name since #775 split it, and #1767 split it further. Requiring the
individual job names directly does not work correctly here: the browser
gates carry `if:` conditions (pull requests only, and only when the run
policy allows them), and GitHub's required-status-checks rule treats a
job skipped by its own `if:` (or skipped as a side effect of a failed
`needs:` predecessor) the same as a job that never applied: a "skipped"
conclusion satisfies the requirement instead of blocking it. `merge-gate` runs
with `if: ${{ always() && !cancelled() }}` so it is never skipped on a
non-cancelled run (exiting only when the workflow run itself is cancelled), then
inspects `needs.<job>.result` for every job that should have run for the
current event and fails unless each one is literally `"success"`, so a
cancelled Playwright shard, a failed `static-gate`, or an unexpectedly
skipped `device-gate` cannot produce a passing `merge-gate`, and requiring
that one check is sufficient. The one skip it accepts is a browser gate on a
pull request that `changes` itself classified, successfully, as docs-only;
if `changes` failed or was skipped, every gate is required. A matrix job
(`unit-gate`, `heavy-gate`) reports success only when every shard did.

`security-gate` remains unconditional (no `if:`), so its `"Security Gate
(Vulnerability Audit)"` check name is safe to require directly as well if the
repo owner wants defense-in-depth beyond `merge-gate` alone, but `merge-gate`
failing already implies `security-gate` failed or was skipped, so it is not
required for correctness.

### CI-03: manual (`workflow_dispatch`) and unrecognized triggers now fail closed

`merge-gate` originally carried `if: always() && github.event_name !=
'workflow_dispatch'` at the job level. That exclusion made the *entire job*
skip on a manual dispatch. Why that matters comes down to how GitHub evaluates
required status checks on pull requests and on head commits, as GitHub's guide
to
[Troubleshooting required status checks](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks)
describes:

1. **Test-merge versus head check evaluation**: When a pull request triggers a
   workflow via `pull_request`, GitHub creates a temporary test merge commit
   (`refs/pull/<number>/merge`). GitHub displays "Showing checks for the merge
   commit" in the pull request status checks box, and the checks associated with
   that test merge commit determine whether the PR can be merged. GitHub only
   falls back to evaluating checks reported on the head commit SHA if no checks
   exist for the test merge commit. A check run reported on the head commit
   does not replace an existing test-merge check run.
2. **Evaluated event scopes**: GitHub evaluates workflow jobs for pull request
   status checks only when triggered by specific events: `push`, `pull_request`,
   `pull_request_review`, `pull_request_target`, `deployment`, or `deployment_status`.
   Checks created by `workflow_dispatch` do not appear in the pull request's
   status checks section and cannot satisfy a required status check in a branch ruleset.
3. **The skip-is-a-pass hazard**: If `merge-gate` were skipped via `if:`,
   GitHub would report its conclusion as "skipped". In any evaluation context
   where checks are assessed against a commit directly (such as direct branch pushes
   or head-check fallback when merge checks are absent), GitHub's required-status-checks
   rule treats "skipped" as satisfied rather than blocking. That could allow an
   unsupported trigger to post a passing conclusion without running the gates.

To close this gap, `merge-gate` runs with `if: ${{ always() && !cancelled() }}`
(still with no event carve-out, exiting only when the workflow run is cancelled),
and its script dispatches explicitly on `github.event_name`:

- `pull_request`: requires `changes`, `static-gate`, `security-gate`,
  `unit-gate`, `unit-coverage` and `mutation-gate`, plus every browser gate
  (`build`, `heavy-gate`, `bench-gate`, `heavy-gate-report`,
  `device-gate`) unless the change is docs-only. It fails on a draft and on
  an unpromoted bot PR (a bot PR is promoted by `ci:full` or by being ready
  for review).
- `push`: requires `changes`, `static-gate`, `unit-gate`, `unit-coverage`,
  `mutation-gate` and `security-gate` (the bounded main-push confirmation,
  since PR review already validated the browser gates).
- `*` (default): any other event, including `workflow_dispatch` and any
  trigger this workflow does not have yet, hits an explicit default branch
  that fails the job outright (`echo "::error::..."; fail=1`).

A manual or unrecognized trigger can therefore never produce a "skipped" conclusion
(satisfied by default) or an accidental "success" for this required check name.

### Implementation evidence, server settings, and runtime measurements

The private-repository minutes outage described in older revisions ended as a
current constraint when the repository became public on 2026-09-23. This
section records the historical outage separately from controls that still
need verification:

- **Local implementation evidence**: Offline tests check the workflow's job
  dependencies (`needs:`) and the Merge Gate verdict
  (`__tests__/ci-execution-policy.test.ts`, `__tests__/ci-run-policy.test.ts`
  and `__tests__/ci-gate-ordering.test.ts`). Since #3601 the verdict comes
  from one run-scope table, `MERGE_GATE_JOBS` in `scripts/ci-run-policy.mjs`,
  which says for each gate job whether it is required, skippable or absent on
  each event. The tests fail when the `merge-gate` `needs:` list or a job's
  `if:` drifts from the table, and they run the `--merge-gate` command against
  simulated events and job results (`pull_request`, `push`,
  `workflow_dispatch`, `success`, `failure`, `cancelled`, `skipped`).
- **Server-side protection is verified**: GitHub currently reports this
  repository as public. The `main` ruleset, with Merge Gate as the only
  required check, has governed `main` since 2026-10-20; see
  [Main Branch Protection](release-and-deploy.md#main-branch-protection). Client-side guardrails remain defense-in-depth. Since
  [ADR 0049](../../adr/0049-deploy-main-on-green-ci.md), no GitHub workflow or
  environment deploys. The weekly release train only POSTs a Vercel Deploy Hook;
  Vercel builds Production ([ADR 0063](../../adr/0063-weekly-release-train.md)).
  Its release-candidate suite adds about 35 runner minutes a week.
- **Runtime measurements**: The `timeout-minutes` values (`changes` 5,
  `static-gate` 20, `unit-gate` 20 per shard, `unit-coverage` 10,
  `mutation-gate` 20, `security-gate` 15, `build` 25, `heavy-gate` 30 per
  shard, `bench-gate` 20, `heavy-gate-report` 15, `device-gate` 45 per shard,
  `merge-gate` 5, `cache-warm` 30) remain upper bounds, not measured runtimes.
  The #1767 baseline (run 37025796528) took about 33 minutes to Merge Gate. Review successful GitHub run
  durations before tightening them; standard public-runner minutes are free,
  while larger runners and artifact/cache storage have separate billing.
- **Historical outage**: The private-repository allowance was exhausted in
  September 2026. On 2026-09-22, the then-current `main`, PR #886, and scheduled
  synthetic-probe runs failed with zero executed steps. The repository became
  public on 2026-09-23, so this is no longer a reason to stop or defer GitHub
  Actions runs. Check current run results after each release update; Vercel
  preview availability is tracked separately.

## Refresh this page

After checking workflow runner labels, run durations, artifact/cache usage, or
after further restructuring
`.github/workflows/ci.yml`, update this page's "Last verified" line and the
list above, then run:

```bash
npm run lint:docs
```
