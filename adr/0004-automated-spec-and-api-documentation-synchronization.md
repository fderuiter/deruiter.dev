# 0004. Automated Technical Specifications & API Documentation Synchronization

Date: 2026-08-15

## Status

Accepted

## Context

As the portfolio application expands with multiple API endpoints (`/api/telemetry`, `/api/telemetry/sync`, `/api/case-studies`), complex systems engineering modules, and public developer reference materials, documentation drift poses significant risks. When route parameters, return types, or internal architectural invariants shift without corresponding documentation updates, technical debt accumulates, onboarding friction increases, and client-server schema mismatches occur.

Simultaneously, intermediate agent scratchpads, informal brainstorming notes, and temporary logs can pollute formal documentation directories if boundaries are not strictly defined and enforced.

## Decision

We establish an automated, zero-drift technical documentation and API specification workflow across four foundational pillars:

### 1. Schema-Driven API Registry & 100% Route Coverage

- All API endpoints declare their request, query, and response contracts using centralized Zod schemas in `lib/schemas.ts`.
- The programmatic OpenAPI generator (`scripts/generate-openapi.ts`) outputs `openapi.json` directly from these contracts.
- Automated route discovery scans `app/api/**/route.ts` to guarantee that 100% of API endpoints are documented in `openapi.json`. Any undocumented API route causes CI and developer verification to fail immediately.

### 2. Lockstep TypeDoc Markdown Compilation

- Code-level library, hook, and type documentation is compiled into markdown files in `docs/` via `typedoc` and `typedoc-plugin-markdown`.
- `scripts/check-drift.ts` verifies that `docs/` is perfectly synchronized with git status. If any uncommitted modifications or untracked documentation files exist, the check fails.
- Re-compilation is tied directly into build and DX workflows via `npm run compile-docs` and `npm run doctor:fix`.

### 3. Tiered DX Invariant Verification & Auto-Remediation

- The DX Doctor suite (`scripts/dx.ts` and `lib/dx/doctor.ts`) verifies documentation parity, route indexing, and OpenAPI synchronization as core repository invariants.
- Running `npm run doctor:fix` automatically synchronizes `openapi.json` and recompiles TypeDoc documentation.
- The `npm run quality` command bundles TypeScript checks, markdown linting, doc drift verification, and architectural invariant checks into a single gate for pre-commit (`.husky/pre-commit`) and CI (`.github/workflows/ci.yml`).

### 4. Strict Documentation Hygiene & Scratchpad Isolation

- Formal documentation is strictly partitioned into `docs/`, `adr/`, `ARCHITECTURE.md`, `AGENTS.md`, and `README.md`.
- Informal scratchpads, intermediate agent traces, and temporary brainstorming artifacts (`.scratch/`, `scratch/`, `tmp/`) are explicitly excluded from markdown linting and git tracking. Curated agent skills in `.agents/skills/` are tracked configuration.

## Invariant Compliance

- **AGENTS.md Invariant 5 (Hygiene)**: Intermediate agent tracking files and scratch notes are isolated and excluded.
- **AGENTS.md Invariant 6 (DX & Quality)**: Every architectural invariant reported by DX Doctor, plus TypeDoc parity and OpenAPI synchronization, passes via `npm run quality` and `npm run verify`.

## Consequences

### Positive

- Zero documentation drift between running API handlers, TypeScript types, and published specifications.
- Automated detection of new or altered routes that lack OpenAPI contracts.
- Frictionless one-command developer remediation via `npm run doctor:fix`.
- Clean separation between immutable architectural records, generated reference docs, and informal scratch notes.

### Negative / Trade-offs

- Developers must regenerate `openapi.json` and `docs/` (or run `npm run doctor:fix`) when modifying public library exports or API routes before committing.

## Amendment 2026-11-30: Co-located OpenAPI 3.1.0 route contracts and JSON Schema parity

Maintaining a monolithic route-metadata switch inside `scripts/generate-openapi.ts` decoupled HTTP route handlers from their published OpenAPI metadata and emitted OpenAPI 3.0.3 syntax (`nullable: true`) rather than native JSON Schema Draft 2020-12 (#4206).

- `openapi.json` now targets **OpenAPI 3.1.0** (`jsonSchemaDialect: "https://json-schema.org/draft/2020-12/schema"`), compiled from Zod v4 schemas via `z.toJSONSchema()` in `lib/zod-to-openapi.ts` (`nullable` converted to type arrays or `anyOf` with `{ type: "null" }`, exclusive bounds emitted as numeric `exclusiveMinimum` / `exclusiveMaximum`, and shared schemas registered via `openApiRef` under `#/components/schemas/*`).
- Route metadata is co-located with each handler: `createApiHandler` in `lib/route-wrapper.ts` accepts `openApi` alongside explicit `auth` (`#3472`), and standalone static routes (`app/blog/rss.xml/route.ts`, `app/schemas/**/route.ts`, `app/fixtures/**/route.ts`) use `withOpenApiContract`.
- `scripts/generate-openapi.ts` dynamically imports every `app/**/route.ts` module under `OPENAPI_CONTRACT_INSPECTION=1` (`isOpenApiContractInspection()` skips module-scope cron secret startup checks) to enforce 100% route and method coverage across all 24 HTTP endpoints, security-scheme parity (`ClerkAuth`, `CronSecretAuth`), structural 3.1 validation, and `force-static` route parity for every canonical `https://deruiter.dev/...` `$id` JSON Schema (`config/*.schema.json`, validated with Ajv 2020-12).
