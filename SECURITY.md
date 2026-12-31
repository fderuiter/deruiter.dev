# Security Policy

## Supported Versions

Security fixes are applied to the current `main` branch and the production
release deployed from it. Historical tags and branches are not maintained as
separate supported release lines.

## Reporting a Vulnerability

Do not open a public issue for a suspected vulnerability or include secrets,
personal data, exploit details, or production identifiers in a public report.
Use GitHub's private **Report a vulnerability** flow on the repository Security
tab. If that flow is unavailable, email `fpderuiter@gmail.com` with a concise
description and reproduction. Please allow a reasonable remediation window
before public disclosure.

Reports should include the affected route or component, impact, reproduction
steps, and whether a credential or user record may have been exposed. Never
include a live credential; identify its provider and scope, then revoke or
rotate it.

## Layout Engine & Core Framework (`@chenglou/pretext`)

This project relies on the `@chenglou/pretext` library as its core text layout engine to achieve high performance. Since this library processes user-facing and dynamically injected text, it is important to understand its security posture.

- The `pretext` library maintains specific security boundaries and policies regarding vulnerabilities, such as Denial-of-Service (DoS) behaviors that could theoretically stem from processing extremely long or maliciously crafted text inputs.
- If you discover or suspect any upstream vulnerabilities within the layout engine itself, **do not** open public issues. Instead, report them privately through the official GitHub vulnerability reporting flow for the [pretext repository](https://github.com/chenglou/pretext).
- In the event that local security auditing detects a dependency vulnerability affecting `@chenglou/pretext` or related layout core components, the audit tool raises an immediate security alert and halts the pipeline. These issues require private disclosure and core framework mitigation rather than standard third-party override suppression.

## Automated Vulnerability Audits & Local CLI

The repository features an automated vulnerability audit tool that evaluates lockfile dependencies against known advisory databases.

### Local Audit Execution

Developers can run local security audits using the following CLI command:

```bash
npm run audit:security
npm run audit:secrets
```

The first command parses `npm audit --package-lock-only --json` (invoked without
a shell) and enforces dependency-vulnerability policy directly against
`package-lock.json`. The second performs a redacted scan of every reachable Git
commit for high-confidence credential patterns. Neither command prints matched
secret values.

### Severity Thresholds

The security audit CLI evaluates vulnerability severity levels and enforces the following policy:

- **High & Critical Severities:** Automatically trigger failure of the security check unless matched by a valid, active vulnerability override rule in `config/security-audit-ignore.json`.
- **Low & Moderate Severities:** Do not block a default `npm run audit:security` run (including `.husky/pre-commit`), where moderate advisories and pre-expiration warnings remain report-only so upstream moderate advisory churn never blocks routine local commits.
- **Strict Quality & CI Security Gate:** `npm run quality`, `.github/workflows/ci.yml` (`security-gate`), and `.github/workflows/scheduled-security-audit.yml` run `npm run audit:security -- --fail-on-warning --severity=moderate`, so unhandled moderate advisories and overrides inside their pre-expiration warning window fail `quality` and CI.
- **Withdrawn Advisory Verification:** When `npm audit --json` reports an unhandled blocking advisory with a `GHSA-*` identifier, `scripts/security-audit.ts` (and `scripts/triage-security-issue.ts`) cross-checks `GET /advisories/<GHSA-ID>` in the GitHub Advisory Database. Advisories whose `withdrawn_at` timestamp is set are logged and excluded so npm registry cache lag after a withdrawal cannot cause false-positive failures. Any API, network, or timeout error fails closed and keeps the advisory blocking.

## CI Pipeline Security Gate Enforcement

Automated security checks are enforced across continuous integration and release workflows:

- **Pre-Commit Hook Gate:** Local commits run plain `npm run audit:security` in `.husky/pre-commit` before remote push, keeping moderate advisories and pre-expiration warnings report-only while leaving the strict `--fail-on-warning --severity=moderate` gate to `npm run quality` and CI.
- **Pull Request & Branch CI Gate:** In `.github/workflows/ci.yml`, the `security-gate` job runs unconditionally on every push to `main` and pull request targeting `main`. Lockfile license verification (`npm run audit:licenses`) and reachable Git-history secret scanning (`npm run audit:secrets`) run on every PR and push. The live npm vulnerability audit (`npm run audit:security -- --fail-on-warning --severity=moderate`) and override re-audit (`npm run audit:overrides -- --check` on human PRs/pushes, or `--check --allow-removable` when `github.event.pull_request.user.login == 'dependabot[bot]'`) run on every push to `main`, daily in `.github/workflows/scheduled-security-audit.yml` (alongside `npm run audit:licenses -- --fail-on-expiring` and `pip-audit` against `scripts/study-data-core-constraints.txt`), and on pull requests that touch dependencies or supply-chain policy/scripts (`package.json`, `package-lock.json`, `SECURITY.md`, `.github/dependabot.yml`, `.github/workflows/ci.yml`, `.github/workflows/scheduled-security-audit.yml`, `.github/workflows/study-data-core.yml`, `.github/workflows/neon-backup.yml`, `infra/docker/postgres/Dockerfile`, `config/security-audit-ignore.json`, `config/security-audit-ignore.schema.json`, `config/license-policy.json`, `config/license-policy.schema.json`, `scripts/security-audit.ts`, `scripts/license-audit.ts`, `scripts/overrides-audit.ts`, `scripts/deps-fix.ts`, `scripts/triage-security-issue.ts`, `scripts/ci-run-policy.mjs`, `scripts/study-data-core-constraints.txt`), or when changed files cannot be determined (fail-safe). This prevents unrelated PRs and required checks from freezing on upstream advisory churn while preserving continuous monitoring across npm, Docker, and Python dependencies.
- **Production Build Gate:** Vercel’s production build of `main` runs the offline migration integrity checks, applies migrations through the environment-guarded block in `scripts/build.js`, and then compiles the application. Dependency and secret audits remain mandatory CI and pre-commit gates; production database credentials remain confined to Vercel.

## Vulnerability Override Governance Rules

When a critical, high, or moderate third-party vulnerability cannot be immediately resolved upstream (e.g., dev-only dependencies or non-exploitable utility modules), temporary suppressions can be configured in `config/security-audit-ignore.json` (validated against `config/security-audit-ignore.schema.json`, published at `/schemas/security-audit-ignore.schema.json`).

### Mandatory Override Parameters

All suppression rules in `config/security-audit-ignore.json` must strictly adhere to the following governance requirements:

1. **Advisory Identifier (`advisory` / `advisoryId` / `cve` / `ghsa` / `id`):** Must specify a valid advisory identifier (e.g., `GHSA-c2qf-rxjj-4v5w` or `CVE-XXXX-XXXX`). Entries missing an advisory ID are invalid and rejected by the audit tool.
2. **Severity Classification (`severity`):** Specifies the vulnerability severity (`critical`, `high` or `moderate`). If omitted, rules default to Critical severity validation limits (**14 days**) to fail closed.
3. **Business Justification (`reason` / `justification`):** Must contain a clear description of why the vulnerability is non-actionable or safe in the current deployment context (e.g., dev-only tool, build-time utility with no production runtime exposure).
4. **Risk Owner & Follow-Up Ticket (`owner` & `followUp`):** Must designate a responsible risk owner and linked follow-up issue/ticket.
5. **Expiration Date & Tiered Lifespan Limits (`expiresAt` / `expires`):** Must provide a valid ISO timestamp specifying when the override expires. Overrides are capped based on severity:
   - **Critical Severity:** Capped at a maximum lifespan of **14 days**.
   - **High Severity:** Capped at a maximum lifespan of **30 days**.
   - **Moderate Severity:** Capped at a maximum lifespan of **90 days**.
     Overrides exceeding their severity duration limit or creation threshold are flagged as invalid and fail the audit.
6. **Target Package Scope (`package` / `name`):** Optional parameter to restrict the override to a specific package name.

### Override Validation, Pre-Expiration Warnings & Automated Triage Escalation

During local, CI, or scheduled daily execution, the audit tool validates all active override rules and enforces reporting policies:

- **Expired Rules:** Rules whose expiration date has passed (`expiresAt <= now`) are rejected and cause the security audit to fail.
- **Invalid Rules:** Rules missing required fields, containing invalid severity values, or exceeding severity lifespan limits (14 days for Critical, 30 days for High, 90 days for Moderate) trigger explicit validation errors and fail the audit.
- **Tiered Pre-Expiration Warnings:** Pre-expiration warnings are logged prior to expiration:
  - **Critical Overrides:** Warning triggered when **7 days** or fewer remain.
  - **High Overrides:** Warning triggered when **14 days** or fewer remain.
  - **Moderate Overrides:** Warning triggered when **14 days** or fewer remain.
- **Categorized Reporting:** CLI console logs and GitHub Step Summaries categorize vulnerabilities and overrides into distinct Critical, High, and Moderate severity reporting tables.
- **Automated Issue Triage Escalation:** Daily scheduled audit or license-expiry failures in `.github/workflows/scheduled-security-audit.yml` invoke `scripts/triage-security-issue.ts`. Following `docs/how-to/issue-governance.md`, triage halts immediately without creating or updating public issues if `@chenglou/pretext` is affected, defaults to report-first dry-run unless repository variable `SECURITY_TRIAGE_APPLY` is `true`, applies `type:chore`, `needs-triage`, `area:security`, and `security-triage` labels (never priority heuristics), deduplicates issues and comments via hidden HTML markers, and never auto-closes open issues.

## npm Package Overrides

The `overrides` block in `package.json` pins transitive dependencies that an upstream package would otherwise resolve to a vulnerable or incompatible version. Every pin runs a package against a dependency version its author didn't choose, so pins are kept few, narrow and temporary.

### Practices

- **Upgrade the parent first.** A pin is the last resort, for when no release of the parent depends on a fixed version by itself.
- **Scope the pin to the parent that needs it.** Write `parent > child` (`{ "parent": { "child": range } }`) rather than a global pin, so packages that already resolve a fixed version aren't forced onto one. A scoped pin applies to the parent's whole subtree.
- **Pin a floor, not an exact version.** A security pin is a range such as `^x.y.z` from the first fixed release. An exact pin needs a stated reason in this section.
- **Give every pin an exit.** Each row names the upstream change after which the pin goes.
- **Re-audit when a parent is upgraded, and at least monthly.** `npm run audit:overrides` removes each pin in a scratch copy, regenerates the lockfile with `npm install --package-lock-only`, runs `npm audit --package-lock-only` and compares the result with the committed tree per installed copy, since an advisory already waived for one copy of a package says nothing about a second copy. It reports each pin as needed, to drop, to review, or kept for the reason its row states (a row whose "Effect of removing it" begins "no new advisories"). `npm run audit:overrides -- --check` exits `1` on removable (`no-effect`, `no-new-advisory`) or errored pins for human pull requests, pushes to `main`, and `npm run deps:fix`, while `dependabot[bot]` pull requests run `npm run audit:overrides -- --check --allow-removable` so upstream releases that satisfy a pin pass CI until a human PR retires the pin and updates the table below; the `overrides-audit` job in `.github/workflows/scheduled-security-audit.yml` also runs it on the third of each month and opens an issue, or comments on the open one, when an upstream release makes a pin removable between dependency PRs. Drop a pin whose removal adds no vulnerable copy and changes nothing it was kept for, and narrow one whose vulnerable copies sit under a single parent.

### Current pins

Re-audited on 2026-10-31 (#3671) by the method above. Eight global pins added nothing once removed, because their parents now resolve fixed releases by themselves, so they were dropped: `deepmerge-ts`, `mysql2`, `lodash-es`, `source-map-js`, `sharp`, `shell-quote` and `fast-uri` resolve to the same versions without a pin, and without the `browserslist` pin `@serwist/next` resolves its own browserslist 4.29.5. The rest were scoped to the parents that pull the vulnerable copies.

Serwist 9.5.15 declares supported Zod 4.6.7 and glob 14.0.6 ranges in
its Next.js adapter and build package. The two `@serwist/next` overrides
were removed after verifying the lockfile and rechecking the audit.

| Override                            | Pinned to  | Pulled in by                                               | Resolves to without the pin | Effect of removing it                                                | Drop it when                                                                                    |
| ----------------------------------- | ---------- | ---------------------------------------------------------- | --------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `typed-rest-client > qs`            | `^6.16.1`  | Stryker through `typed-rest-client` 2.3                    | 6.15.1                      | 4 new moderate advisories                                            | Stryker depends on `typed-rest-client` 3, which requires qs `^6.16.0`                           |
| `isomorphic-dompurify > jsdom`      | `26.1.0`   | `isomorphic-dompurify`                                     | a second copy at 31.3.0     | no new advisories; kept for runtime compatibility (see below)        | a deployed check of the routes that sanitize HTML passes on jsdom 27 or later                   |
| `micromark-extension-math > katex`  | `^0.19.1`  | `markdownlint-cli` through `markdownlint`                  | 0.16.47                     | 1 new low advisory (GHSA-238p-pmpm-9mq7)                             | `micromark-extension-math` depends on katex 0.19.1 or later                                     |
| `@stryker-mutator/core > minimatch` | `^11.0.25` | Stryker                                                    | 10.2.6                      | 2 new moderate advisories (GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4) | `@stryker-mutator/core` depends on minimatch 11.0.25 or later (10.2.0 asks for `~10.2.4`)       |
| `@prisma/config > effect`           | `^3.22.1`  | `prisma` through `@prisma/config` 7.10.1                   | 3.20.0 (exact pin)          | 1 new high advisory (GHSA-7589-6fvf-x4pw)                            | `@prisma/config` depends on effect 3.22.1 or later                                              |
| `prisma > mysql2`                   | `^3.25.0`  | `prisma` 7.10.1                                            | 3.24.4 (exact pin)          | 1 new high advisory (GHSA-f763-mv98-7rv9)                            | `prisma` depends on mysql2 3.25.0 or later                                                      |
| `parse5`                            | `^8.1.1`   | `jsdom` 26.1.0 (pinned for #995)                           | 7.3.0                       | 1 new high advisory (GHSA-wp8c-jm64-5g84)                            | `jsdom` is lifted to 27 or later (which depends on parse5 8.1.1+)                               |
| `@sentry/bundler-plugins > glob`    | `^15.0.14` | `@sentry/nextjs` through `@sentry/bundler-plugins` 11.29.0 | 14.0.9                      | 2 new advisories (GHSA-ph72-6qx5-m2gq, GHSA-w4g8-mp59-hhc3)          | `@sentry/bundler-plugins` depends on glob 15.0.14 or later (11.29.0 asks for `^14.0.6`)         |
| `@serwist/next > glob`              | `^15.0.14` | `@serwist/next` 9.6.0 and `@serwist/build` 9.6.0           | 14.0.9                      | 2 new advisories (GHSA-ph72-6qx5-m2gq, GHSA-w4g8-mp59-hhc3)          | `@serwist/next` and `@serwist/build` depend on glob 15.0.14 or later (9.6.0 asks for `~14.0.6`) |
| `@serwist/next > semver`            | `^7.8.6`   | `@serwist/next` 9.6.0                                      | 7.8.5 (exact pin)           | 1 new moderate advisory (GHSA-rfgr-cjwv-66j6)                        | `@serwist/next` depends on semver 7.8.6 or later                                                |

The `effect` pin answers a high ReDoS advisory in `Schema.TemplateLiteral` (GHSA-7589-6fvf-x4pw, #4064), which affects effect `<=3.22.0`. `@prisma/config` 7.10.1, the newest Prisma 7 release, pins effect `3.20.0` exactly, and the next Prisma release line is 8, a major migration. effect 3.22 is a minor release inside the same major line. The copy runs only in the Prisma CLI (`prisma generate`, `prisma validate` and migrations), which is a development dependency and never ships to the site.

The `prisma > mysql2` pin answers a high SQL injection advisory under `NO_BACKSLASH_ESCAPES` (GHSA-f763-mv98-7rv9), which affects mysql2 `<=3.24.6`. `prisma` 7.10.1 pins mysql2 `3.24.4` exactly inside the same major 3.x line, and the site uses PostgreSQL rather than MySQL. The `parse5` pin answers a high denial-of-service advisory in low-surrogate pairing (GHSA-wp8c-jm64-5g84), which affects parse5 `>=7.0.0 <8.1.1`. Because `jsdom` is pinned at `26.1.0` both as a direct devDependency and under `isomorphic-dompurify` (#995), a top-level `parse5` floor upgrades `jsdom`'s copy to `8.1.1` while `@types/jsdom` already resolves `8.1.1`.

The `qs` pin was exact (`6.16.1`) with no stated reason; it is now a floor at the same release. `typed-rest-client` is its only consumer.

The `fast-glob` → `tinyglobby` swap for `@next/eslint-plugin-next` (#1783) was removed on 2026-10-31. It kept `braces` out of the tree for GHSA-vfj7-8cjw-p6xm, which has since been withdrawn as not practically exploitable, so the plugin now gets the `fast-glob` it declares.

The scoped `glob` pins (`@sentry/bundler-plugins > glob` and `@serwist/next > glob` at `^15.0.14`) answer moderate advisories GHSA-ph72-6qx5-m2gq (`>=10.4.0 <=15.0.4`) and GHSA-w4g8-mp59-hhc3 (`>=9.2.0 <15.0.14`). Both `@sentry/bundler-plugins` 11.29.0 (`^14.0.6`) and `@serwist/next` / `@serwist/build` 9.6.0 (`~14.0.6`) still declare `glob` 14; `glob` 15 preserves the `glob`, `globSync`, `escape`, and `Ignore` APIs they call during build-time sourcemap and precache-manifest generation, and brings `minimatch` `^11.0.31` alongside `@isaacs/nonrecursive-glob-match` `^1.1.14`. The `@stryker-mutator/core > minimatch` floor was raised to `^11.0.25` to cover the subsequent `minimatch` 11.x advisories (GHSA-p9q2-3w37-w9wr, GHSA-49wm-jrhm-7jr8, GHSA-2mvf-44v5-7m6v, GHSA-69rp-mmxg-f33g, and GHSA-x3pc-7mcg-p4r2).

The scoped `minimatch` pins answer a moderate advisory published on 2026-10-31 (#3670), moving the minimatch 10 copies whose packages call nothing minimatch 11 removed (the former `@typescript-eslint/typescript-estree > minimatch` pin was retired once upstream releases depended on minimatch 11 directly). The [current GHSA-g3hv-75wg-m249 advisory](https://github.com/advisories/GHSA-g3hv-75wg-m249) affects minimatch `>=7.0.0 <11.0.1`; the minimatch 3 copies used by ESLint and the Next plugins are outside that range. As rechecked on 2026-12-25, `npm audit --package-lock-only` reports only TypeDoc's minimatch 10.2.6 copy and its documentation-tooling dependents. TypeDoc 0.28.20 remains the latest stable release and calls `Minimatch.matchOne`, which minimatch 11 removed. It runs only during documentation generation on repository-controlled globs. The later [GHSA-c859-jr93-m5j4 advisory](https://github.com/advisories/GHSA-c859-jr93-m5j4) (minimatch `>=7.4.0 <=11.0.7`) hits the same TypeDoc copy once the root minimatch moved to 11.x, so both carry matching 30-day exceptions renewed on 2026-12-25 and expiring on 2027-01-24.

[The exception file](config/security-audit-ignore.json) is the source of truth for this moderate-only waiver's dates, owner and follow-up (#3667). Renewals for this advisory are limited to 30 days after checking the current advisory and supported TypeDoc releases. CI's `--fail-on-warning` starts failing when 14 days remain, so review before that window, not just before expiry. Remove the waiver when a supported TypeDoc release resolves a fixed minimatch. Next's separate supported lint-toolchain review remains in #3671.

The three `markdownlint-cli` pins (`js-yaml`, `minimatch` and `smol-toml`) were removed on 2026-12-01. `markdownlint-cli` 0.50.1 depends on fixed releases of all three, and js-yaml 5.5 brings `argparse` 3, whose PSF-2.0 license is now in `config/license-policy.json` (#4202). `npm run audit:overrides -- --check` reported each pin as having no effect or adding no advisory.

The `jsdom` pin is not a vulnerability fix, and it is exact on purpose. jsdom 27 and later depend on the ESM-only `@exodus/bytes`, which made serverless functions fail with `ERR_REQUIRE_ESM` (#995). `next.config.ts` keeps those packages out of the server bundle and `__tests__/deploy-config.test.ts` guards that, but lifting the pin also needs a deployed check of the routes that sanitize HTML, so it stays until that check is done. The project's own jsdom (the Vitest environment) is a direct dependency at the same release.

`__tests__/package-overrides-documented.test.ts` fails when an override is added without a row here.

## Trusted Types (Enforced)

All public, WASM, and admin routes emit enforced Trusted Types directives directly inside the static `Content-Security-Policy` header through `buildContentSecurityPolicy()` in `lib/security-headers.ts` (`next.config.ts`), preserving static/ISR page caching without per-request nonces (#1902, #4071). The temporary `Content-Security-Policy-Report-Only` and `Reporting-Endpoints` headers were retired after completing the production violation inventory.

- **Review completed:** `2026-12-15` (closing the 7-day report-only review window originally targeted for `2026-12-07`).
- **Status:** Enforced across all routes (`require-trusted-types-for 'script'`; no report-only header or Sentry CSP reporting endpoint active, protecting Sentry free-tier quota under ADR 0036).
- **Production violation inventory:**
  - `PORTFOLIO-E` (`require-trusted-types-for`): Resolved by registering a fail-closed `default` policy at root client startup (`instrumentation-client.ts` -> `lib/trusted-types.ts`) for `@vercel/analytics/next`, `@vercel/speed-insights/next`, `/_next/static/*`, `/sw.js`, and benign empty/feature-detection probes, routing Service Worker and Web Worker URLs through `portfolio-script-url`, routing `DOMParser.parseFromString` and HTML/SVG sinks through `portfolio-html` and `portfolio-mermaid`, and replacing unnecessary `innerHTML = ""` clearing with `replaceChildren()`.
  - `PORTFOLIO-F` (`trusted-types` policy allowlist): Resolved by allowlisting `dompurify` (created by `isomorphic-dompurify`) alongside the named first-party policies. Browser-injected Mobile Safari `decodeHTMLEntitiesPolicy` events are intentionally excluded from the allowlist.
- **Active policy allowlist (`trusted-types` directive):**
  - `default`: fail-closed root bootstrap policy allowing only validated same-origin `/_next/static/`, `/sw.js`, `/_vercel/insights/`, `/_vercel/speed-insights/`, and `https://va.vercel-scripts.com/v1/` script URLs, verified empty/`return this` feature probes, tag-free strings (no `<` characters, required for Mermaid's internal `<style>` rules and entity decoding), and React DOM's exact inert `<script></script>` element-creation literal; rejects cross-origin scripts, arbitrary `createScript` strings, and all other HTML element markup.
  - `nextjs#bundler`: Next.js webpack runtime chunk and bundled module-worker (`new Worker(new URL(..., import.meta.url))`) loader via `output.trustedTypes`.
  - `dompurify`: `isomorphic-dompurify` sanitization policy.
  - `portfolio-html`: sanitized first-party HTML sinks (`components/RichNarrative.tsx`, `components/study-data/ReviewerGuidePanel.tsx`, `components/ui/FAQAccordion.tsx`).
  - `portfolio-mermaid`: validated Mermaid SVG output (`components/MermaidDiagram.tsx`).
  - `portfolio-script-url`: validated same-origin Service Worker and runtime Web Worker script URLs (`components/providers/SerwistRegister.tsx` and `components/platform/sql/sql-engine.ts`).
  - `'allow-duplicates'`: permits idempotent policy registration across chunk boundaries and HMR.
