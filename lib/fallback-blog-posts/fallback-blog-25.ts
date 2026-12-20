import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-25",
  slug: "supply-chain-ci-for-coding-agents",
  title: "Supply-chain CI controls for coding agents",
  dek: "How this repository enforces pre-commit lint rules, offline SHA-256 verified workflow audits, GitHub Actions policy tests, CycloneDX SBOMs, and SLSA build provenance without slowing down coding agents.",
  pillar: "agent-first-dx",
  tags: "agents, ci, supply-chain, github-actions, slsa, zizmor, actionlint, sbom, security",
  published: true,
  reading_time_minutes: 8,
  hero_image_url: null,
  created_at: new Date("2026-12-17T18:00:00.000Z"),
  updated_at: new Date("2026-12-17T18:00:00.000Z"),
  body: `
<p>When coding agents open dozens of pull requests a week, CI stops being a background convenience and becomes the security boundary. Two earlier posts in this pillar covered the first halves of that setup: <a href="/blog/what-agent-first-tooling-actually-requires">What Agent-First Tooling Actually Requires</a> explained why every convention needs an executable check, and <a href="/blog/four-lanes-one-merge-slot">Four Lanes, One Merge Slot</a> covered how parallel agent lanes merge into <code>main</code> one at a time.</p>
<p>High pull request volume exposes a third surface: the CI pipeline itself. A coding agent can edit a workflow file, add a third-party GitHub Action by mutable tag, drop a <code>persist-credentials: false</code> flag, or leave a stale lint suppression comment behind. If the pipeline trusts those edits, the build environment becomes the weakest link in the repository. Over the past few weeks I wired supply-chain checks across the whole lifecycle on <code>main</code>, from pre-commit hooks to weekly release provenance, so unsafe workflow changes fail locally or in fast static checks instead of waiting for manual review.</p>

<h2>Pre-commit lint guardrails and selective CI parity</h2>
<p>Supply-chain hygiene starts before a commit leaves the workspace. In <code>lint-staged.config.cjs</code>, staged files go through one ordered task: generated artifacts listed in <code>lib/dx/generated-artifacts.ts</code> are filtered out so they are verified by their own generators, Prettier formats authored files first, and then ESLint runs on staged code files with <code>--fix --no-warn-ignored --max-warnings=0</code>.</p>
<p>Pairing <code>--max-warnings=0</code> with <code>linterOptions: { reportUnusedDisableDirectives: "warn" }</code> in <code>eslint.config.mjs</code> closes a habit I kept seeing in automated pull requests. A coding agent fixes a rule violation, leaves the old <code>eslint-disable</code> comment in place, and moves on. With unused disable directives reported as warnings and warnings treated as errors at commit time, stale suppressions fail before they can be pushed.</p>
<p>Fast pull requests also depend on selective CI: running only the gates whose inputs changed. The catch is that path filters in workflow YAML drift away from the actual import graph. <code>scripts/generate-ci-inputs.ts</code> computes <code>config/ci-inputs.generated.json</code> from the TypeScript module graph and explicit non-module lists such as <code>SECURITY_AUDIT_ENTRYPOINTS</code>, <code>STATIC_SECURITY_AUDIT_INPUTS</code>, and <code>BASE_NEXTJS_BUILD_GLOBS</code>. Both CI path filtering and DX Doctor read that generated manifest, so a change to a security script, a lockfile, or a workflow definition triggers the matching gate instead of slipping past a hand-edited glob.</p>

<h2>Allowlist-safe workflow linting with actionlint and zizmor</h2>
<p>This repository restricts external <code>uses:</code> references to GitHub-owned actions under <code>actions/*</code> and <code>github/*</code>. That rule keeps third-party marketplace code out of the runner, and it also means I cannot drop in a community setup action to run workflow linters.</p>
<p>The workaround is a local composite action at <code>.github/actions/workflow-security-lint/action.yml</code>, wired into <code>static-gate</code> in <code>.github/workflows/ci.yml</code>. It restores <code>~/.cache/workflow-security-lint</code> through a SHA-pinned <code>actions/cache</code> step keyed on runner OS, architecture, and the pinned versions and digest prefixes of <code>actionlint</code> 1.7.12 and <code>zizmor</code> 1.33.1. On a cache miss, it checks for a Linux <code>x86_64</code> runner, downloads both release tarballs over TLS 1.2, verifies each archive against a hardcoded SHA-256 digest with <code>sha256sum -c -</code>, and extracts only the two binaries:</p>

<pre><code class="language-bash">actionlint_archive="actionlint_\${ACTIONLINT_VERSION}_linux_amd64.tar.gz"
curl --proto '=https' --tlsv1.2 -fsSL --retry 3 --retry-all-errors --connect-timeout 15 --max-time 60 \\
  "https://github.com/rhysd/actionlint/releases/download/v\${ACTIONLINT_VERSION}/\${actionlint_archive}" \\
  -o "\${tmp_dir}/\${actionlint_archive}"
printf '%s  %s\\n' "\$ACTIONLINT_SHA256" "\${tmp_dir}/\${actionlint_archive}" | sha256sum -c -
tar -xzf "\${tmp_dir}/\${actionlint_archive}" -C "\$cache_dir" actionlint</code></pre>

<p>Checking the tarball on download is not enough if a later run trusts the restored cache blindly. A separate unconditional step runs on every invocation, cache hit or cache miss, and checks the extracted <code>actionlint</code> and <code>zizmor</code> binaries against their own hardcoded digests (<code>ACTIONLINT_BIN_SHA256</code> and <code>ZIZMOR_BIN_SHA256</code>) with <code>sha256sum -c -</code> before either binary executes.</p>
<p>Once verified, <code>actionlint</code> validates workflow syntax and expressions (with <code>-shellcheck=</code>, <code>-pyflakes=</code>, and <code>-ignore 'constant expression "false" in condition'</code>), and <a href="https://docs.zizmor.sh/">zizmor</a> audits both <code>.github/workflows</code> and <code>.github/actions</code> offline with <code>--no-online-audits</code>. Running offline keeps static checks deterministic and avoids unauthenticated API rate limits. In <code>.github/zizmor.yml</code>, only one rule is disabled: <code>self-repository</code>, a low-severity style suggestion that prefers <code>$/...</code> over <code>./.github/...</code>, because local policy tests and backwards compatibility require <code>./.github/...</code>. Every security audit rule stays active.</p>

<h2>Enforcing workflow policy with unit tests</h2>
<p>Linters catch general GitHub Actions bugs, while repository-specific rules belong in tests that run in milliseconds under Vitest. <code>__tests__/ci-action-pinning.test.ts</code> parses every file under <code>.github/workflows</code> and <code>.github/actions</code> with strict YAML parsing and unique keys, then asserts the repository's supply-chain invariants:</p>
<ul>
  <li>Every external <code>uses:</code> reference must pin a full 40-character commit SHA with an inline version comment, following the <a href="https://docs.github.com/en/actions/reference/security/secure-use">GitHub Docs Secure use reference for GitHub Actions</a> and the <code>Pinned-Dependencies</code> check in <a href="https://github.com/ossf/scorecard/blob/main/docs/checks.md">OpenSSF Scorecard</a>.</li>
  <li>External actions must come only from <code>actions/*</code> or <code>github/*</code>; local composite actions under <code>./.github/actions/*</code> are allowed and audited by the same test suite.</li>
  <li>Every container and service image must include a full 64-character <code>@sha256:</code> digest pin.</li>
  <li>Every <code>actions/checkout</code> step must set <code>persist-credentials: false</code> so the git config on disk never retains the workflow token, and every <code>actions/setup-node</code> step with <code>cache: "npm"</code> must set <code>cache-dependency-path: "package-lock.json"</code>.</li>
  <li>Shell scripts inside <code>run:</code> blocks may not interpolate untrusted <code>\${{ }}</code> expressions. In workflows, only static <code>matrix.shard</code> and <code>needs.&lt;job&gt;.result</code> pass; every input, ref, SHA, output, variable, and secret must pass through <code>env:</code>. In composite actions, zero <code>\${{ }}</code> expressions are allowed inside <code>run:</code>.</li>
  <li>Every workflow must declare explicit <code>permissions</code> and <code>concurrency</code> controls, matching the <code>Token-Permissions</code> check in <a href="https://github.com/ossf/scorecard/blob/main/docs/checks.md">OpenSSF Scorecard</a>. For <code>weekly-train.yml</code>, top-level permissions must be empty (<code>permissions: {}</code>), and every job's exact permission map is pinned in the test.</li>
</ul>
<p>The same suite also pins <code>actions/dependency-review-action</code> inside <code>ci.yml</code>'s <code>security-gate</code> job. On pull requests, the step runs under read-only <code>contents: read</code> permissions with <code>fail-on-severity: moderate</code> and <code>comment-summary-in-pr: never</code>. Its <code>allow-licenses</code> list is asserted against the 17 SPDX entries in <code>config/license-policy.json</code>, so changing the license policy without updating the workflow fails unit tests immediately.</p>

<h2>CycloneDX SBOMs and SLSA release provenance</h2>
<p>Pull request checks guard what reaches <code>main</code>. Release checks guard what gets published. In <code>.github/workflows/weekly-train.yml</code>, the <code>rc-build</code> job builds the release candidate under Vercel-shaped limits, runs strict bundle budget checks, and produces two supply-chain artifacts:</p>

<pre><code class="language-bash">mkdir -p release-artifacts
npm sbom --sbom-format=cyclonedx &gt; release-artifacts/sbom.cdx.json
GZIP=-n tar --sort=name --mtime='UTC 1970-01-01' --owner=0 --group=0 --numeric-owner \\
  -czf release-artifacts/release-bundle.tar.gz \\
  --exclude='.next/cache' \\
  --exclude='.env*' \\
  .next public/sw.js public/sw.js.map package.json package-lock.json</code></pre>

<p>Normalising the tarball with <code>GZIP=-n</code>, sorted entry names, a fixed epoch timestamp, and numeric root ownership removes archive metadata noise while excluding build caches and local environment files. Next, the three Playwright browser shards test that release candidate, and <code>rc-browser-report</code> gates on <code>success() &amp;&amp; needs.gate.outputs.rc == 'true'</code> to merge the shard blob reports, flag retry-only tests, and run DX Doctor and the accessibility gate.</p>
<p>Only after both <code>rc-build</code> and <code>rc-browser-report</code> succeed does <code>attest-release</code> run. It downloads the supply-chain artifacts and calls <code>actions/attest-build-provenance</code> on both <code>release-bundle.tar.gz</code> and <code>sbom.cdx.json</code>, generating signed provenance aligned with the <a href="https://slsa.dev/spec/v1.0/">SLSA v1.0 specification</a>. In <code>weekly-train.yml</code>, <code>attest-release</code> is the only job granted <code>id-token: write</code> and <code>attestations: write</code>, and <code>__tests__/ci-action-pinning.test.ts</code> asserts that no other job in the workflow holds either permission. The downstream <code>train</code> job depends on <code>attest-release</code> and attaches <code>sbom.cdx.json</code> to the drafted GitHub Release.</p>

<h2>Short-lived GitHub App tokens for automated pull requests</h2>
<p>Scheduled workflows such as <code>standards-watch.yml</code> and <code>cdisc-library-sync.yml</code> regenerate data files and open pull requests through <code>scripts/open-bot-pr.sh</code>. In GitHub Actions, pull requests opened with the default <code>github.token</code> do not trigger native <code>pull_request</code> workflows, which is a deliberate anti-recursion limit. In practice it meant bot pull requests sat there with no CI checks until a human closed and reopened them.</p>
<p><code>scripts/open-bot-pr.sh</code> solves that by expecting <code>GH_TOKEN</code> to be a short-lived GitHub App installation token scoped to <code>contents</code>, <code>pull-requests</code>, and <code>issues</code> write, with no <code>actions</code> permission. A bot pull request opened with that token triggers <code>ci.yml</code> and <code>study-data-core.yml</code> natively without granting the bot permission to modify workflows. The script hashes the regenerated files to build a deterministic branch name, closes superseded pull requests from the same prefix, and falls back to <code>github.token</code> in forks without App credentials while noting that the pull request needs a manual close and reopen to start checks.</p>

<h2>What this setup does and does not prove</h2>
<p>None of these controls make a repository immune to supply-chain attacks, and I avoid claiming that passing them proves conformance to any external framework. Offline <code>zizmor</code> skips checks that require live API queries. SLSA provenance in <code>weekly-train.yml</code> attests the CI release candidate bundle and CycloneDX SBOM built in GitHub Actions, while production serving still builds through the Vercel Deploy Hook.</p>
<p>What the setup does buy is concrete and fast to verify. A coding agent cannot introduce an unpinned action, a third-party marketplace dependency, a persisted checkout token, an interpolated shell expression, an undocumented license, or a stale ESLint disable directive without tripping a local hook or a unit test in seconds. The rules live in code and tests that run on every pull request, which is the only place an agent reliably sees them.</p>
`.trim(),
};
