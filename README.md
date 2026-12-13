<!-- markdownlint-disable MD033 -->
<!-- The hero, feature table and collapsible sections need GitHub's HTML subset. MD033 stays on for every other Markdown file. -->

<div align="center">

<a href="https://deruiter.dev"><img src="docs/assets/banner.svg" width="100%" alt="deruiter.dev banner: clinical data tools, logic studios and an arcade that run in your browser on synthetic data, with a USDM to SDTM to ADaM to tables pipeline drawn on the right"></a>

<h1>deruiter.dev</h1>

<p>The source for Fred de Ruiter's site: clinical data tools, logic studios and an arcade that run in your browser.</p>

<p>
<a href="https://github.com/fderuiter/deruiter.dev/actions/workflows/ci.yml?query=branch%3Amain"><img src="https://github.com/fderuiter/deruiter.dev/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status on main"></a>
<a href="https://github.com/fderuiter/deruiter.dev/actions/workflows/study-data-core.yml?query=branch%3Amain"><img src="https://github.com/fderuiter/deruiter.dev/actions/workflows/study-data-core.yml/badge.svg?branch=main" alt="CDISC CORE check status on main"></a>
<a href="https://github.com/fderuiter/deruiter.dev/releases/latest"><img src="https://img.shields.io/github/v/release/fderuiter/deruiter.dev?label=release&amp;color=f59e0b" alt="Latest release"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-475569" alt="License: Apache-2.0"></a>
<a href="https://deruiter.dev"><img src="https://img.shields.io/badge/live-deruiter.dev-10b981" alt="Live site: deruiter.dev"></a>
</p>

<p>
<a href="#quick-start">Quick start</a> ·
<a href="#whats-inside">What's inside</a> ·
<a href="#architecture">Architecture</a> ·
<a href="docs/README.md">Docs</a> ·
<a href="CONTRIBUTING.md">Contributing</a>
</p>

</div>

<a href="https://deruiter.dev"><img src="docs/assets/screens/home.webp" width="100%" alt="The deruiter.dev home page: the headline &quot;Hi, I'm Fred. I make complicated things usable.&quot; beside a photo carousel about Duck, a golden retriever, with buttons to explore the work, the arcade and the source on GitHub"></a>

Most of what's here runs in your browser, so you can try it. Design a case
report form, then follow one synthetic study from its protocol definition to
the tables of a study report, and click any number to see the records it
came from. Build a logic proof one step at a time. When you've had enough of
that, there are twelve games, several of them about clinical data and one
about setting up a wedding bought mostly at Costco.

Everything heavy runs on your machine: the study data pipeline in a Web
Worker, SQL in DuckDB-WASM, the games on canvas. The server mostly hands out
static pages.

## What's inside

The top bar groups the site into Clinical, Labs, Arcade, Writing and About
([ADR 0058](adr/0058-site-navigation-information-architecture.md)). These
are the parts worth opening first.

<table>
<tr>
<td width="50%" valign="top">
<a href="https://deruiter.dev/study-data"><img src="docs/assets/screens/clinical-study-data.webp" alt="The Study Data Pipeline page: step 3 of 5 in the clinical journey, with tags for synthetic data, runs in your browser and reproducible by seed"></a>
<h3>Study Data Pipeline</h3>
<p>One study, DEMO-301, defined once in USDM and taken through collected data, SDTM, conformance checks, ADaM and Define-XML to demographics, adverse event and change-from-baseline tables and a Kaplan-Meier figure. The same seed always gives the same datasets. You can inject a planted defect and watch where the conformance gate catches it, then export Dataset-JSON, CSV or XPT with generated reviewer guides.</p>
</td>
<td width="50%" valign="top">
<a href="https://deruiter.dev/crf"><img src="docs/assets/screens/clinical-crf-studio.webp" alt="CRF Studio: a Phase III oncology study's visit timeline on the left, a demographics and informed consent form in the middle and its CDASH conformance panel on the right"></a>
<h3>CRF Studio</h3>
<p>Designs case report forms with edit checks, a visit schedule and controlled terminology. Enter data the way a site would, check the form against CDASH, and export the study as USDM so the pipeline can run it.</p>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="https://deruiter.dev/platform/portfolio"><img src="docs/assets/screens/clinical-portfolio.webp" alt="The portfolio dashboard: a risk table that rates each synthetic study on schedule, budget and quality"></a>
<h3>Clinical Data Platform</h3>
<p>Puts DEMO-301 beside seven other synthetic studies. Governed metrics compile to SQL, a read-only SQL workbench runs DuckDB in the browser, and the governance pages hold the catalog, data contracts, lineage and a quality scorecard.</p>
</td>
<td width="50%" valign="top">
<a href="https://deruiter.dev/clinical/standards"><img src="docs/assets/screens/clinical-standards.webp" alt="The Standards conformance page: each CDISC standard the site produces or reads, its pinned version, and rule families with pass, fail and not applicable outcomes"></a>
<h3>Standards conformance</h3>
<p>Lists every CDISC standard the site produces or reads, the version it's pinned to, the newest published version, and the check that holds it there. A CI workflow runs CDISC's open-source <a href="https://github.com/cdisc-org/cdisc-rules-engine">CORE engine</a> over the outputs and commits what it finds. Using CORE implies no endorsement by CDISC.</p>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="https://deruiter.dev/proof"><img src="docs/assets/screens/labs-proof.webp" alt="The Proof Workspace: a gallery of proofs above a canvas of connected premises and a deduction ledger that fills in step by step"></a>
<h3>Labs</h3>
<p>The <a href="https://deruiter.dev/proof">Proof Workspace</a> checks a proof one rule at a time. <a href="https://deruiter.dev/neuro">NeuroRecon Studio</a> repairs defects in a 3D cortical surface. The <a href="https://deruiter.dev/simulator">Incident Simulator</a> is outage triage, and <a href="https://deruiter.dev/patrol">Patrol Shift</a> is a Midwest ski-patrol shift full of judgment calls.</p>
</td>
<td width="50%" valign="top">
<a href="https://deruiter.dev/arcade/trial-and-error"><img src="docs/assets/screens/arcade-trial-and-error.webp" alt="Trial and Error: Biostat Ops, a card game at a QC desk with a hand of table shell cards"></a>
<h3>Arcade</h3>
<p>Twelve cabinets with their own engines, from a biostatistics card game to a loon that shoots mosquitoes with lasers. Each one has a tutorial, keyboard controls and a reset. Screenshots of all twelve are below.</p>
</td>
</tr>
</table>

<details>
<summary><b>All twelve arcade cabinets</b></summary>
<br>

|                  [![Study Director: the CRO floor on the first Monday of a study](docs/assets/screens/arcade-study-director.webp)](https://deruiter.dev/arcade/study-director)                   | [![Trial and Error: Biostat Ops: a hand of table shell cards at the QC desk](docs/assets/screens/arcade-trial-and-error.webp)](https://deruiter.dev/arcade/trial-and-error) | [![Clinical Trial Chaos: CRFs riding a conveyor toward the SDTM bins](docs/assets/screens/arcade-clinical-chaos.webp)](https://deruiter.dev/arcade/clinical-chaos) |
| :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------: | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------: | :----------------------------------------------------------------------------------------------------------------------------------------------------------------: |
|                                                                   [Study Director](https://deruiter.dev/arcade/study-director)                                                                   |                                                  [Trial & Error: Biostat Ops](https://deruiter.dev/arcade/trial-and-error)                                                  |                                                 [Clinical Trial Chaos](https://deruiter.dev/arcade/clinical-chaos)                                                 |
| [![Trial Data Pipeline Simulator: the briefing for study PD-101 over an empty pipeline board](docs/assets/screens/arcade-protocol-drift.webp)](https://deruiter.dev/clinical/pipeline-simulator) |     [![Laser Loon: the front page of the Loon Ledger newspaper that opens act one](docs/assets/screens/arcade-laser-loon.webp)](https://deruiter.dev/arcade/laser-loon)     |    [![Patty's Drive-Thru: a diary page and a choice of shift](docs/assets/screens/arcade-patty-drive-thru.webp)](https://deruiter.dev/arcade/patty-drive-thru)     |
|                                                        [Trial Data Pipeline Simulator](https://deruiter.dev/clinical/pipeline-simulator)                                                         |                                                            [Laser Loon](https://deruiter.dev/arcade/laser-loon)                                                             |                                                 [Patty's Drive-Thru](https://deruiter.dev/arcade/patty-drive-thru)                                                 |
|       [![For Better or Bulk: the wedding budget sheet with roses, food and lanterns](docs/assets/screens/arcade-for-better-or-bulk.webp)](https://deruiter.dev/arcade/for-better-or-bulk)        |         [![Working With Duck: a puppy on a rug in a home office](docs/assets/screens/arcade-working-with-duck.webp)](https://deruiter.dev/arcade/working-with-duck)         |          [![Monkey C Mayhem: a platformer on a round watch face](docs/assets/screens/arcade-garmin-watch.webp)](https://deruiter.dev/arcade/garmin-watch)          |
|                                                               [For Better or Bulk](https://deruiter.dev/arcade/for-better-or-bulk)                                                               |                                                     [Working With Duck](https://deruiter.dev/arcade/working-with-duck)                                                      |                                                    [Monkey C Mayhem](https://deruiter.dev/arcade/garmin-watch)                                                     |
|                  [![Retro Labyrinth: the first room of a green-on-black dungeon](docs/assets/screens/arcade-retro-labyrinth.webp)](https://deruiter.dev/arcade/retro-labyrinth)                  |       [![Quasi-Perfect Puzzler: proving x = x with a hand of tactic cards](docs/assets/screens/arcade-quasi-puzzler.webp)](https://deruiter.dev/arcade/quasi-puzzler)       |                  [![Meme Vault: an eight-pad retro sampler](docs/assets/screens/arcade-meme-vault.webp)](https://deruiter.dev/arcade/meme-vault)                   |
|                                                                  [Retro Labyrinth](https://deruiter.dev/arcade/retro-labyrinth)                                                                  |                                                     [Quasi-Perfect Puzzler](https://deruiter.dev/arcade/quasi-puzzler)                                                      |                                                        [Meme Vault](https://deruiter.dev/arcade/meme-vault)                                                        |

</details>

> [!NOTE]
> Every study, site, subject and vendor on the clinical pages is synthetic.
> No real patient data is involved, and nothing here is a validated system
> or a compliance claim.

## Quick start

You need Node.js 22, 23 or 24 and npm 10 or newer. npm is the only
supported package manager. From a fresh clone, run the setup wizard:

```bash
git clone https://github.com/fderuiter/deruiter.dev.git
cd deruiter.dev
./scripts/setup.sh
npm run dev
```

The wizard checks your toolchain against `package.json`, installs
dependencies with `npm ci`, writes `.env.local` from `.env.example`, and asks
before it touches a database. On a machine with no Postgres yet, it ends like
this, and the site still runs:

```text
✔ PASS [toolchain] completed: git, Node.js v22.23.5 and npm 10.9.9.
✔ PASS [dependencies] completed: Already installed.
▲ WARN [environment] manual: Still needs real values for DATABASE_URL.
ℹ INFO [integrations] skipped: No integrations selected; each runs in its degraded mode.
▲ WARN [database] manual: DATABASE_URL is not a postgres:// URL, so nothing was applied.
Setup finished with manual steps pending (listed above).
```

Then open <http://localhost:3000>. The clinical tools, Labs and the arcade
need no database. Pages that read Postgres, like the blog, fall back to
bundled content without it.

<details>
<summary><b>Set it up by hand</b></summary>
<br>

```bash
npm install
cp .env.example .env.local   # then set DATABASE_URL to a Postgres connection string
npx prisma db push           # create the schema
npx prisma db seed           # load sample case studies
npm run dev                  # http://localhost:3000
```

</details>

<details>
<summary><b>Environment variables and optional services</b></summary>
<br>

Only `DATABASE_URL` matters for local work. Clerk (admin sign-in), Resend
(email), Upstash (cache and rate limits) and Sentry (errors) are optional,
and each runs in a degraded mode without keys. `GITHUB_TOKEN` only avoids
GitHub API rate limits. `npm run env:check` reports what's missing.

For agents and CI, `./scripts/setup.sh --non-interactive --skip-db --json`
runs without prompts. The [setup reference](docs/reference/setup.md) lists
every flag and profile, and the
[onboarding tutorial](docs/tutorials/01-local-development-and-onboarding.md)
walks through the rest.

</details>

<details>
<summary><b>Commands you'll use</b></summary>
<br>

| Command                   | What it does                                                               |
| ------------------------- | -------------------------------------------------------------------------- |
| `npm run dev`             | Dev server with a type checker running alongside                           |
| `npm run typecheck`       | Cold type check of the whole program with TypeScript 7                     |
| `npm test`                | Vitest unit, component and property suites                                 |
| `npm run doctor`          | Checks every repository invariant and prints a fix hint for each           |
| `npm run quality`         | Everything CI's quality gate runs, locally                                 |
| `npm run scaffold <type>` | A new game, API route, ADR or case study, registered everywhere it belongs |
| `npm run lint:readme`     | The prose, link and image checks for this README                           |

</details>

## Architecture

<img src="docs/assets/architecture.svg" width="100%" alt="How the site fits together, in four zones. In your browser: Next.js 16 and React 19 pages, Canvas 2D and Three.js, Web Workers and DuckDB-WASM. On Vercel: static pages regenerated daily, Zod-validated API routes, one daily maintenance cron and the edge proxy. Behind it: Neon Postgres through Prisma 7, Upstash Redis, Clerk, Resend and Sentry. On GitHub: a pull request passes the Merge Gate, lands on main without deploying, and the weekly train tests it and cuts a release.">

It's a Next.js 16 App Router site in React 19 and TypeScript 7 (the Go
compiler, [ADR 0072](adr/0072-typescript-7-compiler.md)), styled with
Tailwind CSS v4. Public pages are statically generated and regenerated once
a day, so a visit doesn't wake the database. Every API route has a Zod schema
and an entry in [`openapi.json`](openapi.json). The whole thing stays inside
free provider tiers, and
[ADR 0036](adr/0036-free-tier-offloading-and-provider-quota-governance.md)
explains how.

Merging to `main` never deploys. Every Sunday at 19:00 UTC (early afternoon in
Minnesota), the weekly train checks that `main` is green, browser-tests the
exact candidate, cuts a versioned GitHub Release and asks Vercel to build
that commit ([ADR 0063](adr/0063-weekly-release-train.md)).

```mermaid
flowchart LR
  M["Merged to main<br/>no deploy"] --> T{"Sunday 19:00 UTC<br/>main green?"}
  T -- yes --> B["Browser-test<br/>the candidate"]
  B --> R["Draft release,<br/>fire deploy hook"]
  R --> S{"Live site<br/>smoke test"}
  S -- passes --> P["Publish<br/>the release"]
  S -- fails --> H["release:hold<br/>issue"]
  T -- no --> W["Wait a week"]
  classDef step fill:#13151a,stroke:#71717a,color:#f4f4f6
  classDef gate fill:#13151a,stroke:#f59e0b,stroke-width:1.5px,color:#f4f4f6
  classDef good fill:#13151a,stroke:#10b981,stroke-width:1.5px,color:#f4f4f6
  classDef bad fill:#13151a,stroke:#ef4444,stroke-width:1.5px,color:#f4f4f6
  class M,B,R,W step
  class T,S gate
  class P good
  class H bad
```

Rollback is Vercel's Instant Rollback, by a person. The runbook is
[`DEPLOYMENT.md`](DEPLOYMENT.md). For the route tree and data flow, read
[`ARCHITECTURE.md`](ARCHITECTURE.md). The [`adr/`](adr/) folder has 75
decision records, including the ones a later record reversed.

### How a change gets checked

A pull request has to pass the Merge Gate before it can merge. That covers
Vitest unit, component and [fast-check](https://github.com/dubzzz/fast-check)
property tests, Playwright end-to-end and visual suites, axe-core against
every public route at WCAG 2.2 AA, a cold type check under a memory budget,
zero ESLint warnings, secret and licence audits, and DX Doctor
(`npm run doctor`), which enforces the repository's own rules. Stryker
mutation tests run weekly on the core engines, and synthetic probes walk the
critical journeys on production every day.
[`CONTRIBUTING.md`](CONTRIBUTING.md) maps each local command to its CI job.

## Status and roadmap

The site ships weekly and the latest version is on the
[Releases](https://github.com/fderuiter/deruiter.dev/releases) page. Work in
progress is tracked in the open:

| Track                                                      | Where it stands                                                                                                                                                                                             |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Clinical Study Studio](https://deruiter.dev/study-studio) | Live and marked in development. Designs a USDM study and its randomization ([#3071](https://github.com/fderuiter/deruiter.dev/issues/3071), [#3997](https://github.com/fderuiter/deruiter.dev/issues/3997)) |
| CDISC CORE coverage                                        | Findings show on the standards page; checking every artifact against official sources continues ([#2992](https://github.com/fderuiter/deruiter.dev/issues/2992))                                            |
| Clinical systems and AI                                    | The [AI governance](https://deruiter.dev/clinical/ai-governance) page is live; review queues and evaluation sets are next ([#3559](https://github.com/fderuiter/deruiter.dev/issues/3559))                  |

Some limits are on purpose. It's a one-person project, so the clinical tools
model one sponsor's view of eight synthetic studies, not a multi-tenant
product. The site has a single dark theme.

### Keeping this README honest

`npm run lint:readme` runs in CI's Static Gate. It fails on dash
punctuation, filler words, image paths or anchors that don't resolve, images
without alt text, and `npm run` commands that don't exist. A weekly
[README maintenance](.github/workflows/readme-maintenance.yml) run checks
every external link. The screenshots come from
[`scripts/capture-readme-assets.ts`](scripts/capture-readme-assets.ts),
which captures the live site at fixed viewports; running that workflow by
hand opens a pull request with fresh pictures.

## Contributing

Issues and pull requests are welcome, from typo fixes to new cabinets.
[`CONTRIBUTING.md`](CONTRIBUTING.md) covers the scaffolding CLI, branch and
commit conventions and the quality gates. Contributors follow the
[Code of Conduct](CODE_OF_CONDUCT.md). Report security issues privately as
[`SECURITY.md`](SECURITY.md) describes, not in a public issue. If something
on the site gets in the way of a keyboard or a screen reader,
[open an issue](https://github.com/fderuiter/deruiter.dev/issues/new/choose).
It counts as a bug.

## License

The repository holds three kinds of material under three sets of terms, and
[`NOTICE`](NOTICE) is the authoritative statement:

| Material                                                                                                                                                          | Terms                               |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| Application source: `app/`, `components/`, `hooks/`, `lib/`, `types/`, `prisma/`, `scripts/`, `__tests__/`, root configuration, generated docs and `openapi.json` | [Apache-2.0](LICENSE)               |
| Laser Loon brand artwork in `public/files/`                                                                                                                       | [CC0 1.0](public/files/LICENSE.txt) |
| Editorial content, biography, resume data, photography, and the `Frederick de Ruiter` and `deruiter.dev` marks                                                    | All rights reserved                 |

Fork the engineering freely. Replace the writing and the branding before you
deploy it.

[Apache-2.0](LICENSE) © Frederick de Ruiter
