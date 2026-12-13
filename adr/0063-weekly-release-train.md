# ADR 0063: Weekly Release Train

## Status

Accepted on 2026-10-27; proposed on 2026-10-26, under
[#1168](https://github.com/fderuiter/deruiter.dev/issues/1168) and the owner
checklist [#2889](https://github.com/fderuiter/deruiter.dev/issues/2889). The
operator asked for weekly automatic production releases with automatic
versioning on 2026-10-26 and chose Sunday 7 PM Central. This ADR amends the
trigger in [ADR 0049](0049-deploy-main-on-green-ci.md) and supersedes
[ADR 0051](0051-manual-production-releases.md). It replaces the nightly
cadence in the 2026-10-19 release pipeline design.

The operator's first manual run released v1.0.0 on 2026-10-27
([run 40436481576](https://github.com/fderuiter/deruiter.dev/actions/runs/40436481576)):
every gate passed, the Deploy Hook built Production while
`git.deploymentEnabled` is `false` (#2539), `/api/version` reported the
release commit and the smoke test passed before the Release was published.
The operator then set `WEEKLY_TRAIN` to `on`.

## Context

Production ships only when the operator presses **Create Deployment** in the
Vercel Dashboard. About 14 commits reach `main` a day, the operator released
five times between 2026-10-04 and 2026-10-19, and the last version tag is
v0.4.1 from 2026-09-30. Nothing records which version is live beyond the
commit SHA that `/api/version` reports, and `CHANGELOG.md` stopped at
"Unreleased".

The operator wants merges never to deploy, and one release a week that is
versioned, tagged, described and shipped without a person. Vercel's native
Deployment Checks were removed on 2026-10-26 (#2899), so a READY production
build takes the domains straight away: the release gate has to run before
the build starts.

## Decision

- `.github/workflows/weekly-train.yml` runs every Sunday at 19:00 UTC (1 PM
  Central Standard Time, 2 PM during daylight saving time; moved from
  Monday 01:00 UTC on 2026-12-13, see Amendment) and on
  **Run workflow**. It never migrates or holds a Vercel token, and its own
  build only tests the release candidate; Vercel builds what ships.
- **Gates, in order.** Scheduled runs exit unless the repository variable
  `WEEKLY_TRAIN` is `on`. Every run exits while an open issue carries the
  `release:hold` label. The candidate is `main` HEAD; the run exits when the
  live site already serves it, unless `force` is set. **Merge Gate (Required
  Checks Summary)** must have passed on the candidate (the run waits up to 45
  minutes and follows HEAD if a newer merge lands). `scripts/check-migration-safety.ts`
  must find no destructive migration between the live commit and the
  candidate; a finding opens a `release:hold` issue for a manual release.
- **Test the release candidate itself.** PRs pass the browser suite before
  they merge, but a squash merge makes a new commit and `main` push CI skips
  the browser jobs. The train builds the candidate with the same entrypoint
  and bundle budgets as CI's `build` job, runs the full chromium Playwright
  suite on it in three shards in the same digest-pinned image (#2536), and
  merges the shard reports in `rc-browser-report`, which runs
  `report-playwright-flaky.js`, DX Doctor
  (`npm run verify -- --skip-benchmark-evidence`), and
  `generate-accessibility-report.js --enforce` before `train` can run. These
  jobs get a read-only token. A build, browser shard, DX Doctor, or
  accessibility regression failure on the release candidate blocks `train`,
  ships nothing, and opens the failed-candidate issue (`rc-failed`) for the
  operator, without `release:hold`, since production is unchanged. An
  `rc_only` input runs just this stage on `main` HEAD.
- **Versioning.** Semantic Versioning from the Conventional Commits since the
  last `v*` tag: a `feat` bumps the minor version, otherwise the patch; a
  breaking change bumps the major version, or the minor version before 1.0.0.
  A manual run may set the version, for example 1.0.0. The release notes
  group the commit subjects into Features, Fixes, Performance and Other
  changes, with a compare link. GitHub Releases are the changelog from here
  on; `CHANGELOG.md` points to them.
- **Ship exactly the release commit.** The run drafts the GitHub Release
  against the candidate, re-checks that `main` HEAD still equals it, then
  POSTs the Vercel Deploy Hook stored in the secret `VERCEL_DEPLOY_HOOK_MAIN`.
  The hook builds `main` and can do nothing else.
- **Confirm, smoke-test, then publish.** The run waits up to 40 minutes for
  `/api/version` to report the candidate, runs the synthetic probes
  (`synthetic-probes.yml` through `workflow_call`) against deruiter.dev,
  and only then publishes the Release, which creates the tag. Otherwise the
  Release stays a draft and the run opens a `release:hold` issue assigned to
  the operator, which pauses the next week. A `dry_run` input probes the
  live site without drafting or firing anything.
- `vercel.json` keeps `git.deploymentEnabled: false`, so merges and branch
  pushes never build. **Create Deployment** stays the break-glass path and
  **Instant Rollback** stays the rollback.

## Invariant Compliance

- GitHub holds one production-adjacent value, the hook URL, which can only
  rebuild `main`. Production credentials stay in Vercel.
- The workflow asks for `contents: write` (tags and Releases), `checks: read`
  and `issues: write`, uses no `environment:`, and runs on a standard runner
  with `timeout-minutes`.
- `__tests__/deploy-config.test.ts` pins the triggers, permissions, gates and
  the absence of any build, migration or Vercel CLI call.

## Consequences

- One deployment record a week, far inside Vercel Hobby's 100 a day; a
  release adds build minutes, not Fluid Compute.
- Each week ships as one numbered, described batch, so a regression maps to a
  Release and its compare link.
- The Deploy Hook builds `main` HEAD when it fires. A merge in the seconds
  between the re-check and Vercel's fetch would ship an untagged commit; the
  confirm stage sees the mismatch, leaves the Release a draft and holds the
  train. If that ever happens, move the trigger to a `production` branch that
  the train fast-forwards to the tag.
- A Deploy Hook builds Production while `git.deploymentEnabled` is `false`.
  Vercel does not document this; the v1.0.0 run established it (#2539). If
  Vercel ever changes it, move the trigger to the `production` branch above.
- The release candidate suite adds about 35 minutes of standard runner time
  a week and widens the window in which a merge can move `main` past the
  candidate. When that happens the run stops before firing and ships
  nothing; run it again, or move to the `production` branch described above
  if it recurs.

## Acceptance

Accepted on 2026-10-27, after the operator created the hook and secret,
lifted the hold and saw v1.0.0 go live through a manual run. The same change
superseded ADR 0051 and reconciled AGENTS.md, DEPLOYMENT.md, the runbooks and
`scripts/git-guardrail.sh` (#2540).

## Amendment (2026-12-13): Sunday afternoon slot

The operator moved the train from Monday 01:00 UTC (Sunday 7 PM Central) to
Sunday 19:00 UTC (Sunday 1 PM Central, 2 PM in daylight time), so a release
lands while there is still time in the day to watch it. The Neon backup
moved with it, from Sunday 23:00 UTC to Sunday 17:00 UTC, to stay two hours
ahead of the train. Nothing else about the train changed.
