import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-25",
  slug: "supply-chain-ci-for-coding-agents",
  title:
    "Supply-Chain CI Controls for Coding Agents: Pinning, Workflow Audits, SBOMs, and SLSA Provenance",
  dek: "How to harden pre-commit hygiene, offline SHA-256 verified workflow linters, unit-tested GitHub Actions policies, CycloneDX SBOMs, SLSA build provenance, and short-lived bot tokens when coding agents open dozens of PRs a week.",
  pillar: "agent-first-dx",
  tags: "agents, ci, supply-chain, github-actions, slsa, zizmor, actionlint, sbom, security",
  published: true,
  reading_time_minutes: 7,
  hero_image_url: null,
  created_at: new Date("2026-12-17T18:00:00.000Z"),
  updated_at: new Date("2026-12-30T14:50:00.000Z"),
  body: `
<p>When coding agents open dozens of pull requests every week, continuous integration stops acting as a passive convenience check and becomes the repository's primary security boundary. High pull-request velocity exposes the pipeline itself to accidental regressions: a coding agent can add a third-party workflow action by mutable version tag, drop a credential-isolation flag, interpolate an untrusted expression into a shell script, or leave stale lint suppressions behind. Enforcing supply-chain invariants through pre-commit hooks, offline digest-verified workflow linters, millisecond policy unit tests, signed release provenance, and scoped bot tokens keeps unsafe changes from reaching the main branch without slowing down legitimate automation.</p>

<p>Two earlier dispatches in this series laid the groundwork: <a href="/blog/what-agent-first-tooling-actually-requires">What Agent-First Tooling Actually Requires</a> explained why repository conventions must become executable checks, and <a href="/blog/four-lanes-one-merge-slot">Four Lanes, One Merge Slot</a> examined how parallel agent branches merge safely one at a time. Hardening the build and release pipeline itself closes the third gap.</p>

<h2>Pre-commit lint hygiene and module-graph CI parity</h2>

<p>Supply-chain hygiene works best when violations fail before a commit ever leaves the local workspace. On every commit, staged files pass through a deterministic local pipeline: generated artifacts are filtered out so their own generators verify them, authored files are formatted first, and static linting runs with zero tolerance for warnings.</p>

<p>Pairing zero-warning enforcement with reporting of unused lint-disable directives stops a quiet habit common in automated pull requests. A coding agent fixes a rule violation, leaves the old suppression comment sitting above the function, and moves on. Treating unused suppressions as errors at commit time ensures stale exemptions fail locally before anyone pushes a branch.</p>

<p>Fast feedback also depends on selective continuous integration, running only the gates affected by a change. The classic failure mode is hand-edited path filters in workflow files drifting away from the real import graph. Generating the CI path-filter manifest directly from the TypeScript module graph alongside explicit lists of security entry points and build configurations eliminates that drift. Both CI path filtering and local repository health checks read the same generated manifest, guaranteeing that edits to security scripts, lockfiles, or workflow definitions always trigger their matching gates.</p>

<h2>Allowlist-safe offline workflow linting with dual digest checks</h2>

<p>One effective way to shrink CI supply-chain exposure is restricting external workflow actions exclusively to first-party platform namespaces owned by GitHub. Keeping third-party marketplace actions out of the runner closes an entire class of upstream compromise, though it also means you cannot rely on community setup actions to install workflow linters.</p>

<p>Instead, a local composite action manages both workflow syntax checking with actionlint and static security auditing with <a href="https://docs.zizmor.sh/">zizmor</a>. The action restores a version-and-digest-keyed cache on Linux runners. On a cache miss, it downloads the pinned release archives over TLS 1.2, verifies each archive against a hardcoded SHA-256 digest before extraction, and unpacks only the two required binaries.</p>

<p>Verifying the downloaded archive once is not enough if a subsequent workflow run trusts a restored cache blindly. A separate unconditional verification step runs on every invocation, cache hit or cache miss, and checks both extracted binaries against their own hardcoded SHA-256 digests before either tool executes. Once verified, actionlint checks workflow syntax and expressions, while zizmor audits all workflow and local composite action definitions in offline mode. Running offline keeps static security checks deterministic and immune to unauthenticated API rate limits, with every security rule active and only a single low-severity local-path style rule disabled for compatibility with local policy tests.</p>

<h2>Enforcing GitHub Actions policy in millisecond unit tests</h2>

<p>General workflow linters catch broad classes of mistakes, while repository-specific security policies belong in fast unit tests that parse every workflow and local action file with strict YAML validation and unique-key enforcement. Running those assertions locally and in CI catches policy drift in milliseconds:</p>

<ul>
  <li>Every external action reference must pin a full 40-character commit SHA accompanied by an inline version comment, aligned with the <a href="https://docs.github.com/en/actions/reference/security/secure-use">GitHub Docs secure use reference for GitHub Actions</a> and the pinned-dependencies check in <a href="https://github.com/ossf/scorecard/blob/main/docs/checks.md">OpenSSF Scorecard</a>.</li>
  <li>External actions must come exclusively from GitHub-owned namespaces, while local composite actions under the repository undergo the exact same audit rules.</li>
  <li>Every container and service image reference must carry a full 64-character SHA-256 digest pin rather than a mutable tag.</li>
  <li>Every repository checkout step must disable persisted credentials so workflow tokens never linger inside on-disk git configuration, and Node package caches must explicitly bind to the committed lockfile.</li>
  <li>Shell run blocks may not interpolate untrusted workflow expressions directly. Inputs, refs, commit SHAs, outputs, variables, and secrets must pass through explicit environment variable mappings, and local composite actions allow zero inline expression interpolation inside shell blocks.</li>
  <li>Every workflow must declare explicit token permissions and concurrency controls, matching the token-permissions check in <a href="https://github.com/ossf/scorecard/blob/main/docs/checks.md">OpenSSF Scorecard</a>. Release workflows lock top-level permissions to empty and pin each job's exact permission map in tests.</li>
</ul>

<p>The same policy suite also locks down automated dependency review on pull requests under read-only content permissions, failing on moderate or higher vulnerabilities and asserting that the workflow's allowed license list stays synchronized with the repository's 17-entry SPDX license policy file. Updating the license policy without updating the workflow fails unit tests immediately.</p>

<h2>Deterministic release archives, CycloneDX SBOMs, and SLSA provenance</h2>

<p>Pull-request gates govern what enters the main branch, whereas release gates govern what gets packaged and published. On the weekly release train, the release-candidate build runs under production-shaped memory limits, enforces bundle size budgets, and generates two supply-chain artifacts: a CycloneDX software bill of materials (SBOM) capturing the exact dependency tree, and a normalized release tarball. Stripping gzip timestamps, sorting archive entry names deterministically, fixing modification times to the Unix epoch, using numeric root ownership, and excluding build caches and local environment files eliminates archive metadata noise.</p>

<p>Three parallel browser test shards then verify that exact release candidate, merging test reports, flagging retry-only flakiness, and executing repository health and accessibility gates. Only after both the release-candidate build and the full browser verification succeed does the dedicated attestation job run. It generates signed build provenance aligned with the <a href="https://slsa.dev/spec/v1.0/">SLSA specification</a> for both the normalized release archive and the CycloneDX SBOM. Policy unit tests assert that this attestation job is the only job in the entire release workflow granted OpenID Connect token and attestation write permissions, before the downstream release job attaches the SBOM to the drafted GitHub Release.</p>

<h2>Short-lived GitHub App tokens for automated maintenance PRs</h2>

<p>Scheduled maintenance workflows that sync external standards data or regenerate manifests face an awkward platform boundary. Pull requests opened with the default workflow token intentionally do not trigger native pull-request CI workflows to prevent infinite recursion. In practice, that leaves automated maintenance pull requests sitting with zero checks until a human closes and reopens them.</p>

<p>Issuing a short-lived GitHub App installation token scoped strictly to contents, pull requests, and issues write permissions solves that cleanly without widening blast radius. Because the token carries zero workflow-modification permission, automated pull requests trigger the full CI and clinical conformance suites natively while remaining unable to alter workflow definitions. The automation hashes regenerated files to create deterministic branch names, closes superseded bot pull requests automatically, and degrades gracefully to the default token in forks without App credentials.</p>

<h2>What these controls prove and what they do not</h2>

<p>No CI configuration makes a repository immune to supply-chain attacks, and passing these gates does not prove formal conformance to any external security framework. Offline workflow auditing intentionally skips checks that require live network queries, and CI release provenance attests the GitHub Actions release-candidate bundle and CycloneDX SBOM rather than the separate production deployment build executed by the hosting provider.</p>

<p>What the architecture delivers is concrete, fast, and verifiable on every pull request. Neither a coding agent nor a human contributor can introduce an unpinned action, a third-party marketplace dependency, a persisted checkout token, a shell-injected workflow expression, an undocumented license, or a stale lint suppression without failing a local hook or unit test in seconds. Putting security invariants into fast executable tests is the only reliable way coding agents see and respect them on every run.</p>

<p>For related engineering notes on agent-first delivery and release safety, read <a href="/blog/bounding-github-actions-runner-budgets-for-coding-agents">Bounding GitHub Actions Runner Budgets for Coding Agents</a>, <a href="/blog/polyglot-ci-hash-pinned-python-caches-and-release-train-hardening">Polyglot CI and Release Train Hardening</a>, and <a href="/blog/merging-is-not-releasing">Merging Is Not Releasing</a>.</p>
`.trim(),
};
