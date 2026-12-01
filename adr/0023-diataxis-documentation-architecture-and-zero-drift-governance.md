# ADR 0023: Diátaxis Documentation Architecture & Zero-Drift TypeDoc Governance

## Status

Accepted

## Context

As the portfolio has expanded across clinical trial systems, formal verification engines, embedded Garmin emulators, and transactional notification services, our documentation ecosystem required structural clarity.
Previously, generated TypeDoc markdown reference files, human onboarding guides, architectural explanations, and runbooks were intermingled within a flat `docs/` folder. This created cognitive friction for contributors, made discovering how-to guides difficult, and risked accidental drift between machine-compiled reference docs and authored conceptual guides.

## Decision

We adopt the **Diátaxis Documentation Framework**, partitioning all repository documentation into four distinct, non-overlapping quadrants with dedicated directories under `docs/`:

1. **Tutorials (`docs/tutorials/`)**: Learning-oriented, step-by-step onboarding journeys for new engineers (e.g. setting up the local development environment, seeding the hybrid database, running full verification suites).
2. **How-To Guides (`docs/how-to/`)**: Goal-oriented recipes for solving specific engineering problems (e.g. adding a new case study, adding an API route with `createApiHandler`, provisioning Resend credentials, running synthetic probes).
3. **Reference (`docs/reference/`)**: Information-oriented, machine-compiled specifications and API contracts:
   - `docs/reference/api/`: Machine-generated TypeDoc markdown reference compiled strictly from `lib/`, `hooks/`, and `types/`.
   - `openapi.json`: Single source of truth for REST API endpoints.
   - CLI command syntaxes and schema catalogs.
4. **Explanation (`docs/explanation/`)**: Understanding-oriented discussions of architectural decisions, formal verification theory, CDISC protocol compilation, and browser graphics lifecycle.

### TypeDoc & Drift Governance

- `package.json` compile scripts (`compile-docs`) are re-targeted to output exclusively into `docs/reference/api/`.
- `scripts/check-drift.ts` and `npm run check-docs-drift` are updated to enforce zero uncommitted drift within `docs/reference/api/` while validating internal cross-link integrity across all four Diátaxis quadrants.

## Consequences

- **Positive**:
  - Provides clear mental models for developers and autonomous agents navigating repository documentation.
  - Isolates machine-generated TypeDoc files from human-written documentation, preventing accidental overwrite or merge conflicts.
  - Enforces zero-drift automated verification across pre-commit hooks and CI.
- **Negative**:
  - Requires updating legacy file paths and references in `AGENTS.md` and `README.md`.

## Amendment 2026-10-28: the TypeDoc reference is built, not committed

Committing `docs/reference/api/` made it 8,096 of the repository's 11,641
tracked files. Between 2026-10-12 and 2026-10-26, 220 of 352 commits touched it, and every
public-export change carried a generated diff for review. Nothing in the
application reads those files. Decided by the owner on 2026-10-26 (#2991).

- `docs/reference/api/` is git-ignored. The rest of `docs/reference/` is
  authored and stays tracked.
- `npm run compile-docs` still writes the reference for local browsing.
- `npm run check-docs-drift` compiles it into a scratch directory with
  `--treatWarningsAsErrors`, so a broken `{@link}` or doc comment still fails
  pre-commit and CI. Warnings that a type is used but not exported are turned
  off: in a deep module that is a design choice, not a broken comment.
- The check no longer compares generated pages, so the literal-union
  normalisation from #951 (`scripts/docs-union-order.ts`) is removed.
- `openapi.json` stays committed, with its 100% route-coverage check.

## Amendment 2026-11-14: Documentation index parity is a hard gate

Adding documentation guides without discoverable inbound navigation links in root or quadrant
indexes causes documentation fragmentation. `scripts/check-drift.ts` (invoked via pre-commit
and `npm run check-docs-drift` in CI) now enforces documentation index parity as a hard gate (#3930, #3900).

- Every authored markdown guide in `docs/` must have an inbound index link in root `docs/README.md`
  or quadrant/local `README.md` index files.
- Internal agent invariant documents under `docs/agents/invariants/` must be indexed in
  `docs/agents/invariants/README.md`.
- Auto-generated TypeDoc files in `docs/reference/api/` and agent-tooling documentation outside
  Diátaxis quadrants are excluded.
- Any unindexed documentation guide or filesystem failure encountered while checking index parity
  fails `check-drift` with exit code 1 and actionable remediation instructions.

## Amendment 2026-11-30: Shared `typedoc.json` configuration and deep-module barrel resolution

Passing TypeDoc CLI flags inline in `package.json` and `scripts/check-drift.ts` risked drift between `npm run compile-docs`, `npx typedoc`, and CI drift checks, and directory expansion risked surfacing private deep-module internals (#4206).

- TypeDoc options live in root [`typedoc.json`](../typedoc.json) (`entryPointStrategy: "resolve"`, `readme: "none"`, `treatWarningsAsErrors: true`, `plugin: ["typedoc-plugin-markdown"]`), shared by `npx typedoc`, `npm run compile-docs`, and `scripts/check-drift.ts`.
- Public deep-module packages under `lib/` are documented strictly through their `lib/<pkg>/index.ts` barrel entry points alongside root `lib/*.ts` modules, `hooks/`, and `types/`, keeping `internal/`, `core/`, and `presets/` subfolders private. DX Doctor (`typedoc-barrel-coverage`) verifies that every `lib/` package has an `index.ts` barrel listed in `typedoc.json`.
