# Watch and upgrade the clinical standards

Every CDISC standard the site cites has one pinned version, in
`CLINICAL_STANDARDS_PROFILE` (`lib/clinical-standards/profile.ts`). The
standards bill of materials (`lib/clinical-standards/bom.ts`, #2992) adds,
for each one:

- the official page or repository where CDISC publishes it;
- the newest version published there;
- the checks in this repository that hold the site to the pinned version,
  each marked as CDISC's own engine (CORE), an official schema, local rules,
  or terminology;
- when the site deliberately stays behind, the reason (`hold`);
- its publisher, family, artifact type and lifecycle, the pinned
  standards it builds on (`dependsOn`), what the site can do with it
  (`capabilities`, each `yes` or `subset` with the rest implied `no`) and
  what part of it the site covers (`coverage`).

These are the first fields of the standards registry Protocol Studio will
read. Their names follow the registry proposal in the Clinical Study Studio
plan. Applicability, access and evidence dimensions, and entries for
standards outside the profile, come later.

It does the same for the three NCI EVS terminology packages the CT subset
comes from, and for the pinned CDISC CORE engine.

## The weekly watch

`.github/workflows/standards-watch.yml` runs every Monday and on demand. It
runs `scripts/standards-watch.ts refresh`, which reads:

- the version tables on the cdisc.org standard pages;
- release tags of `cdisc-org/DDF-RA` (USDM),
  `cdisc-org/analysis-results-standard` (ARS) and
  `cdisc-org/cdisc-rules-engine` (CORE);
- the release date in the header of each current NCI EVS terminology
  ODM-XML.

Every source is public, so the job uses no CDISC Library key.

When anything moved, the job mints a short-lived installation token from a
repository-scoped GitHub App (`vars.BOT_PR_APP_CLIENT_ID` and
`secrets.BOT_PR_APP_PRIVATE_KEY`, granted write access only to contents,
pull requests, and issues, with no Actions permission). It commits the new
`lib/clinical-standards/standards-latest.json` on a
`chore/standards-watch-<hash>` branch and opens a pull request whose body
lists what moved and which pins now have an upgrade available. It closes
any older standards-watch pull request it supersedes. Opening the pull
request with the GitHub App token triggers native `pull_request` runs for
both `CI Pipeline` (`ci.yml`) and `Study Data CDISC CORE`
(`study-data-core.yml`) automatically.

In a fork or environment where `vars.BOT_PR_APP_CLIENT_ID` is not set, the
workflow falls back cleanly to `github.token` without dispatching `ci.yml`,
and the pull request body tells the maintainer to close and reopen the pull
request to start native `pull_request` checks.

If the repository does not allow GitHub Actions to open pull requests
(Settings → Actions → General → Workflow permissions), the job comments on
or opens an issue titled "Standards watch: newer CDISC versions published"
instead, naming the branch.

When a source cannot be read, for example because a page was redesigned,
the job keeps that entry's committed value, lists the source in the
summary and fails, so the scheduled run shows red.

Run it locally:

```sh
npx tsx scripts/standards-watch.ts refresh   # rewrites standards-latest.json
npx tsx scripts/standards-watch.ts check     # offline: validates the file
```

Never edit `standards-latest.json` by hand.

## ADaM metadata from the CDISC Library

ADaMIG variable metadata is not public, so it comes from the CDISC Library
API with the `CDISC_LIBRARY_API_KEY` GitHub Actions secret.
`.github/workflows/cdisc-library-sync.yml` runs every Monday and on demand,
never on a pull request. It runs `scripts/cdisc-library-adam.ts sync`, which
reads the pinned ADaMIG and ADaM OCCDS and writes
`lib/study-data/internal/conformance/adam-library-metadata.json`: each data
structure's variable names, core designations, data types and codelist
codes, and no IG text. When that file changes, the workflow records it on a
`chore/cdisc-library-sync-<hash>` pull request the same way the standards
watch does (`scripts/open-bot-pr.sh`).

A free CDISC Library key allows five calls a day, so the sync builds the
two product paths from the pinned versions and makes at most four calls
(`MAX_LIBRARY_CALLS`). A 401 or 403 means the key was not accepted, and a
429 means the day's calls are used up.

The key is passed only to the step that reads the Library. The site, its
build and its tests read the committed file, so none of them need the key.

## Recording is not upgrading

Merging a standards-watch pull request only records that a newer version
exists. Every pin stays where it is, and the bill of materials marks the
gap: `upgrade-available` when nothing holds the pin, `held` when its entry
explains why the site stays.

Moving a pin is a controlled upgrade (ADR 0065), in its own pull request:

1. Change the version in `CLINICAL_STANDARDS_PROFILE`, or `CDISC_CORE_PIN`
   and the `CORE_TAG` and `CORE_COMMIT` of `study-data-core.yml` for CORE,
   or the CT release with `scripts/cdisc-ct-subset.ts` for terminology.
2. Update the vendored schema or rules the entry's checks name.
3. Run the full gate and the `Study Data CDISC CORE` workflow, and refresh
   the recorded findings ([Refresh the recorded CDISC CORE
   findings](refresh-cdisc-core-findings.md)).
4. In the pull request, report what the upgrade changed in the exports and
   findings.

To stay on an older version on purpose, add a `hold` to the standard's
entry in `bom.ts` saying why.

Two pins stay behind by decision
([ADR 0076](../../adr/0076-backlog-decisions-and-scope-freeze.md)): CDASHIG 2.2
and ADaM OCCDS 1.0. The newer guides need a CDISC sign-in to download. Upgrade
only from CDISC's own release package, never from an unofficial mirror or a
release summary.
