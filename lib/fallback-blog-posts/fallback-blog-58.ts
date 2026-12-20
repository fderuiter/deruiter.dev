import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-58",
  slug: "polyglot-ci-hash-pinned-python-caches-and-release-train-hardening",
  title:
    "Hardening polyglot CI: hash-pinned Python installs, config-hashed caches, and release-train gates",
  dek: "How to lock down Python tooling inside a TypeScript repository with SHA-256 hash-pinned installs and normalized pip-audit triage, keep lint config edits from restoring stale CI caches, and harden weekly release trains with fallback gates, checksum verification, and bounded curl timeouts.",
  pillar: "agent-first-dx",
  tags: "agents, ci, supply-chain, python, pip-audit, github-actions, caching, release-engineering, security",
  published: true,
  reading_time_minutes: 12,
  hero_image_url: null,
  created_at: new Date("2026-12-20T08:00:00.000Z"),
  updated_at: new Date("2026-12-20T08:00:00.000Z"),
  body: `
<p>Most TypeScript repositories eventually pick up a second language in CI. In my case, a Next.js and TypeScript codebase runs Python in GitHub Actions to execute the open-source CDISC CORE conformance engine against exported SDTM, USDM, and Define-XML fixtures. Earlier, in <a href="/blog/supply-chain-ci-for-coding-agents">Supply-chain CI controls for coding agents</a>, I covered the JavaScript and workflow layer: pre-commit ESLint and Prettier gates, offline SHA-256 verified <code>actionlint</code> and <code>zizmor</code> runs, workflow policy tests, CycloneDX SBOMs, and SLSA build provenance. Once that baseline was in place, three quieter failure modes stood out across the pipeline.</p>
<p>First, Python dependencies still installed without cryptographic hashes, and PyPI advisories lived outside the repository's automated security triage path. Second, incremental ESLint and Prettier caches hashed only <code>package-lock.json</code>, so any pull request that edited lint or formatting rules restored stale cache state from <code>main</code>. Third, the weekly release train needed stronger checks across job boundaries: enforcing the path-filtered CDISC CORE gate without blocking unrelated commits, verifying downloaded artifact digests before attestation or release creation, and bounding every <code>curl</code> call without retrying a non-idempotent deploy webhook. When coding agents open pull requests every day, each of those three gaps turns into a repeatable failure mode unless it is encoded directly in workflow configuration and regression tests.</p>
<p>Each pattern below stands on its own and transfers cleanly to any mixed TypeScript and Python repository on GitHub Actions, illustrated with the exact shipped rules from commits <code>8546a60e</code>, <code>9535703c</code>, and <code>81adc9c8</code> on <code>main</code>.</p>

<h2>Hash-pinned Python installs and offline local builds</h2>
<p>In a polyglot repository, the secondary language is usually where supply-chain discipline erodes first. Teams lock Node dependencies with <code>package-lock.json</code> and <code>npm ci</code>, then drop a plain <code>pip install -r requirements.txt</code> into one workflow step because Python only runs for a single validation tool. Pinning exact versions with <code>==</code> stops routine drift, yet a compromised wheel or tampered mirror can still serve different bytes under the same version string.</p>
<p>The <a href="https://github.com/pypa/pip/blob/main/docs/html/topics/secure-installs.md">PyPA pip Secure Installs documentation</a> specifies Hash-Checking Mode for this exact threat: every package in a requirements file carries explicit <code>--hash=sha256:...</code> entries, and invoking <code>pip install --require-hashes</code> refuses to install any package without a verified digest. Pairing <code>--require-hashes</code> with <code>--no-deps</code> goes one step further by disabling dependency resolution during install, so <code>pip</code> can only install the closed graph already reviewed in the lockfile.</p>
<p>In commit <code>8546a60e</code> (PR #4437), I split the Python tooling into two hash-pinned lockfiles with exact parity checks:</p>
<ul>
  <li><code>scripts/pip-audit-requirements.txt</code> pins 28 packages with 59 SHA-256 hashes for the <code>pip-audit</code> scanner virtual environment itself, so the vulnerability scanner never installs unverified code into CI.</li>
  <li><code>scripts/study-data-core-constraints.txt</code> and <code>scripts/requirements.txt</code> each pin 57 packages with 116 SHA-256 hashes for the CDISC CORE runtime environment.</li>
</ul>
<p>Three workflows consume those pinned files with <code>--require-hashes --no-deps</code>: <code>.github/workflows/ci.yml</code> (the pull request audit gate), <code>.github/workflows/study-data-core.yml</code> (the conformance runner), and <code>.github/workflows/scheduled-security-audit.yml</code> (the scheduled audit and triage run). Keeping <code>scripts/requirements.txt</code> identical to <code>scripts/study-data-core-constraints.txt</code> lets Dependabot and GitHub Dependency Graph inspect the same Python graph that CORE executes. Both <code>ci.yml</code> and <code>scheduled-security-audit.yml</code> enforce that parity on every run with a plain <code>diff -u</code> after stripping comments and blank lines.</p>
<p>Installing a local checkout alongside a hash-pinned environment introduces a subtle trap. In <code>.github/workflows/study-data-core.yml</code>, the runner clones the pinned <code>cdisc-rules-engine</code> tag, verifies <code>git rev-parse HEAD</code> against the expected commit SHA, installs the 57 hash-pinned dependencies into a fresh virtual environment, and then installs the local checkout:</p>

<pre><code class="language-bash">"$PYTHON" -m venv "$RUNNER_TEMP/core-venv"
"$RUNNER_TEMP/core-venv/bin/pip" install --quiet \
  --require-hashes --no-deps \
  -r scripts/study-data-core-constraints.txt
"$RUNNER_TEMP/core-venv/bin/pip" install --quiet \
  --no-deps --no-build-isolation \
  "$RUNNER_TEMP/core"</code></pre>

<p>That <code>--no-build-isolation</code> flag on the second command matters more than it looks. By default, PEP 517 builds create an isolated temporary environment and fetch build backends such as <code>setuptools</code> or <code>wheel</code> from PyPI, completely bypassing the hash-pinned requirements file. Following the PyPA Secure Installs guidance for local projects, passing <code>--no-deps --no-build-isolation</code> forces the local package install to use only the build and runtime dependencies already hash-verified inside <code>$RUNNER_TEMP/core-venv</code>. If a build backend is missing, the install fails loudly instead of silently reaching out to PyPI.</p>
<p>Multi-line hash files also break naive lockfile generators. Previously, <code>scripts/generate-ci-inputs.ts</code> generated <code>scripts/requirements.txt</code> from <code>scripts/study-data-core-constraints.txt</code> by trimming every line and filtering out comments. Once SHA-256 hashes wrapped across multiple lines with trailing backslashes, stripping indentation collapsed continuation lines into unreadable output. The fix in <code>renderPythonRequirementsFromConstraints</code> tracks backslash continuations explicitly and preserves four-space indentation on every continuation and <code>--hash=</code> line:</p>

<pre><code class="language-ts">export function renderPythonRequirementsFromConstraints(
  constraintsText: string
): string {
  const lines = constraintsText.replace(/\r\n/g, "\n").split("\n");
  const pins: string[] = [];
  let inContinuation = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) {
      continue;
    }
    if (inContinuation || trimmed.startsWith("--hash=")) {
      pins.push(\`    \${trimmed}\`);
    } else {
      pins.push(trimmed);
    }
    inContinuation = trimmed.endsWith("\\");
  }
  return [headerComment, ...pins, ""].join("\n");
}</code></pre>

<p>The trade-off with full hash pinning is maintenance friction. Updating a single Python package requires regenerating SHA-256 hashes for every wheel and source archive needed on the target platform, and <code>--no-build-isolation</code> requires listing build backends explicitly in the constraints file. For a 57-package validation environment that changes only on deliberate bumps, that cost is small compared to eliminating unverified PyPI downloads from CI.</p>

<h2>Pull request pip-audit gating and normalized PyPI triage</h2>
<p>Locking Python installs prevents silent package tampering, while auditing those pinned versions catches newly disclosed vulnerabilities. As documented in the <a href="https://github.com/pypa/pip-audit/blob/main/README.md">PyPA pip-audit README</a>, <code>pip-audit</code> checks Python requirements against the PyPI JSON API and OSV advisory database, supports <code>--no-deps</code> and <code>--disable-pip</code> to audit a fully pinned requirements file without invoking <code>pip</code> resolution, and emits structured JSON reports containing vulnerability IDs, fix versions, and alias lists.</p>
<p>Two complementary gates run <code>pip-audit</code> in this setup:</p>
<ul>
  <li>On pull requests that touch security or Python inputs, <code>.github/workflows/ci.yml</code> installs <code>pip-audit</code> from <code>scripts/pip-audit-requirements.txt</code> with <code>--require-hashes --no-deps</code> and runs <code>pip-audit -r scripts/requirements.txt --no-deps --disable-pip</code>. Any unpatched advisory fails the pull request immediately.</li>
  <li>On the weekly schedule, <code>.github/workflows/scheduled-security-audit.yml</code> runs the same command with <code>--format json --output "$RUNNER_TEMP/pip-audit.json"</code> and passes that report path into <code>scripts/triage-security-issue.ts</code>.</li>
</ul>
<p>The subtle part of polyglot security triage is advisory identity. A single Python vulnerability often arrives with multiple identifiers across PyPI, OSV, and GitHub: a <code>PYSEC-YYYY-NNNN</code> primary ID alongside a <code>GHSA-xxxx-xxxx-xxxx</code> alias and a <code>CVE-YYYY-NNNN</code> alias, sometimes in mixed casing. If the triage script keys deduplication or ignore-list matching on whichever raw string appeared first, the same advisory can open duplicate issues or bypass a time-bounded waiver in <code>config/security-audit-ignore.json</code>.</p>
<p>In <code>scripts/triage-security-issue.ts</code>, <code>selectPipAuditAdvisoryIds</code> collects <code>vuln.id</code> and every entry in <code>vuln.aliases</code>, deduplicates them case-insensitively, canonicalizes each identifier family, and picks a deterministic primary ID in priority order (<code>GHSA</code>, then <code>PYSEC</code>, then <code>CVE</code>, then the first remaining ID):</p>

<pre><code class="language-ts">for (const id of allIds) {
  if (!ghsaId && /^ghsa-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/i.test(id)) {
    ghsaId = \`GHSA-\${id.slice(5).toLowerCase()}\`;
  } else if (!pysecId && /^pysec-\d{4}-\d+$/i.test(id)) {
    pysecId = id.toUpperCase();
  } else if (!cveId && /^cve-\d{4}-\d+$/i.test(id)) {
    cveId = id.toUpperCase();
  }
}

const primaryId = ghsaId || pysecId || cveId || allIds[0] || "Unknown";</code></pre>

<p>From there, <code>collectPipAuditTriageItems</code> builds a normalized advisory object carrying all aliases in <code>id</code>, formats the affected range with fix versions when present, links <code>GHSA</code> findings to GitHub Advisories and non-GHSA findings to OSV, and checks every rule in the shared ignore list before emitting unhandled triage items. Missing, empty, or malformed report files log a sanitized warning and return an empty array rather than crashing the rest of the triage run. Because every alias is preserved on the advisory object, an ignore rule written against a CVE still matches when <code>pip-audit</code> reports a PYSEC or GHSA identifier first.</p>

<h2>Config-hashed incremental CI caches and restore-only pull requests</h2>
<p>Incremental caching for ESLint and Prettier saves real time on every pull request, and it is also one of the easiest places to introduce silent false greens. The <a href="https://github.com/actions/cache/blob/main/caching-strategies.md">GitHub actions/cache caching strategies documentation</a> recommends keying caches on <code>hashFiles()</code> over every input that invalidates cached state, using <code>restore-keys</code> prefixes for partial fallbacks, and separating cache writes from read-only restores.</p>
<p>Before commit <code>9535703c</code> (PR #4444), the four <code>static-incremental-*</code> cache steps in <code>.github/workflows/ci.yml</code> hashed only <code>package-lock.json</code> plus <code>github.sha</code>. That meant a pull request changing a rule in <code>eslint.config.mjs</code>, adjusting formatting in <code>.prettierrc</code>, or editing <code>.prettierignore</code> without changing <code>package-lock.json</code> matched the prefix fallback from <code>main</code> and restored <code>.eslintcache</code> and <code>.prettiercache</code> built under the old configuration. A file that should have failed under a stricter lint rule could be skipped by a stale cache entry.</p>
<p>The fix hashes all four invalidation inputs together in both <code>key</code> and <code>restore-keys</code> across every single <code>static-incremental-*</code> step in <code>docs-gate</code>, <code>static-gate</code>, and <code>cache-warm</code>:</p>

<pre><code class="language-yaml">- name: Restore ESLint &amp; Prettier Incremental State
  id: eslint-cache
  if: github.event_name != 'workflow_dispatch'
  uses: actions/cache/restore@55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6.1.0
  with:
    path: |
      .eslintcache
      .prettiercache
    key: static-incremental-\${{ hashFiles('package-lock.json', 'eslint.config.mjs', '.prettierrc', '.prettierignore') }}-\${{ github.sha }}
    restore-keys: |
      static-incremental-\${{ hashFiles('package-lock.json', 'eslint.config.mjs', '.prettierrc', '.prettierignore') }}-</code></pre>

<p>Just as important is write isolation. When coding agents open frequent pull requests, letting pull request workflows run <code>actions/cache</code> (which both restores and saves) causes two problems: untrusted or experimental branches write cache entries that crowd out the 10 GB repository cache budget, and unrelated PRs churn cache keys constantly. Instead, <code>docs-gate</code> and <code>static-gate</code> use <code>actions/cache/restore</code> exclusively. The sole writer is the <code>cache-warm</code> workflow job on pushes to <code>main</code>, gated by <code>github.event_name == 'push' &amp;&amp; github.ref == 'refs/heads/main' &amp;&amp; steps.eslint-cache.outputs.cache-hit != 'true'</code> and calling <code>actions/cache/save</code>.</p>
<p>That split gives predictable behavior in both directions. Ordinary code pull requests restore <code>main</code>'s warm cache in seconds without writing anything back. Any pull request that edits <code>eslint.config.mjs</code>, <code>.prettierrc</code>, <code>.prettierignore</code>, or <code>package-lock.json</code> computes a new hash prefix, misses the cache cleanly, and runs a cold lint and format check against the entire repository. Once merged to <code>main</code>, <code>cache-warm</code> populates the new prefix once for all subsequent pull requests.</p>
<p>To keep workflow edits from regressing this contract, two Vitest policy suites lock it down offline:</p>
<ul>
  <li><code>__tests__/ci-cache.test.ts</code> parses <code>.github/workflows/ci.yml</code> and asserts that all four <code>static-incremental-*</code> cache steps exist (three <code>actions/cache/restore</code> steps and one <code>main</code>-only <code>actions/cache/save</code> step) and that every <code>key</code> and <code>restore-keys</code> prefix contains the exact four-file <code>hashFiles('package-lock.json', 'eslint.config.mjs', '.prettierrc', '.prettierignore')</code> expression.</li>
  <li><code>__tests__/ci-execution-policy.test.ts</code> asserts the same key structure inside the <code>docs-gate</code> and <code>static-gate</code> job blocks alongside the broader merge-gate execution rules.</li>
</ul>
<p>The trade-off here is deliberate: even a one-line comment change in <code>.prettierignore</code> forces a full cold lint and format pass on that pull request. Paying an extra thirty seconds on rare config PRs is far cheaper than debugging a lint regression that slipped past a stale cache.</p>

<h2>Release-train gates, checksum verification, and safe webhook timeouts</h2>
<p>CI hardening stops short if the release workflow that turns <code>main</code> into a production deployment trusts upstream state blindly. Commit <code>81adc9c8</code> (PR #4448) closed three release-train gaps in <code>.github/workflows/weekly-train.yml</code> and pinned all three in <code>__tests__/deploy-config.test.ts</code>.</p>

<h3>Path-filtered CDISC CORE gate with push-run fallback</h3>
<p>Selective CI creates a classic release-gate problem. The <code>study-data-core.yml</code> workflow runs CDISC CORE checks over exported SDTMIG and USDM artifacts, and path filters skip it on commits that only edit unrelated documentation or UI copy. If the weekly release train only checked <code>Merge Gate</code> on <code>main</code> HEAD, a broken CORE run on an earlier commit could ship unnoticed. Conversely, if the train demanded a fresh CORE check run on every single commit SHA, any docs-only commit at <code>main</code> HEAD would stall the train indefinitely.</p>
<p>The <code>gate</code> workflow job in <code>.github/workflows/weekly-train.yml</code> resolves that tension with a two-step lookup inside its 45-minute polling loop. After <code>Merge Gate</code> reaches <code>completed success</code> on the candidate commit SHA, the gate queries check runs on that exact commit for the CDISC CORE check. When CORE ran on the candidate commit, the gate waits until it reaches <code>completed success</code> (re-polling if a newer merge cancelled it, and exiting non-zero on failure). When path filters skipped CORE on that commit, the gate falls back to the latest <code>push</code> workflow run of <code>study-data-core.yml</code> on <code>main</code>:</p>

<pre><code class="language-bash">if [ -n "$core_run" ]; then
  case "$core_run" in
    "completed success") break ;;
    "completed cancelled") ;;
    "completed "*)
      echo "::error::CDISC CORE on main HEAD \${candidate:0:7} finished as '\${core_run#completed }'; nothing shipped this week."
      exit 1
      ;;
  esac
else
  core_workflow_run=$(gh api \
    "repos/$GH_REPO/actions/workflows/study-data-core.yml/runs?branch=main&amp;event=push&amp;per_page=1" \
    --jq '(.workflow_runs[0]) // empty | "\(.status) \(.conclusion)"')
  case "$core_workflow_run" in
    "completed success") break ;;
    "completed "*)
      echo "::error::Latest study-data-core.yml push run on main finished as '\${core_workflow_run#completed }'; nothing shipped this week."
      exit 1
      ;;
    "")
      echo "::error::No study-data-core.yml push run found on main; nothing shipped this week."
      exit 1
      ;;
  esac
fi</code></pre>

<p>If no push run exists or the most recent push run failed, the train aborts before creating a release candidate. Every shipped commit therefore has either a passing CORE check on HEAD itself or an unbroken passing CORE push run on <code>main</code> covering the last time study-data inputs changed.</p>

<h3>Checksum verification across job boundaries</h3>
<p>In GitHub Actions, artifacts travel between jobs through the artifact storage service. A release bundle, CycloneDX SBOM, and <code>SHA256SUMS.txt</code> manifest built in one job are downloaded into fresh runners in both <code>attest-release</code> (which signs SLSA build provenance) and <code>train</code> (which creates the GitHub Release). Treating downloaded files as implicitly intact leaves a blind spot between upload and consumption.</p>
<p>Both <code>attest-release</code> and <code>train</code> now run <code>(cd ... &amp;&amp; sha256sum -c SHA256SUMS.txt)</code> immediately after <code>actions/download-artifact</code> completes. In <code>attest-release</code>, verification runs before <code>actions/attest-build-provenance</code> signs the bundle, SBOM, and checksum file. In <code>train</code>, verification runs before <code>gh release create</code> uploads them to the draft release. Any truncated download or mismatched byte fails the job immediately instead of attesting or publishing corrupted artifacts.</p>

<h3>Bounded curl timeouts without retries on non-idempotent POSTs</h3>
<p>Unbounded <code>curl</code> calls in a 60-minute release job can hang until the runner times out, leaving release state half-finished. At the same time, slapping <code>--retry 3</code> onto every HTTP call is dangerous when one of those calls triggers a production deployment.</p>
<p>Every <code>curl</code> invocation in <code>.github/workflows/weekly-train.yml</code> now sets <code>--connect-timeout 10 --max-time 30</code>. Read-only GET probes to <code>$SITE/api/version</code> keep <code>--retry 3</code> (or sit inside a bounded 40-minute confirmation loop), because repeating a GET is idempotent. The production deploy hook call deliberately omits <code>--retry</code>:</p>

<pre><code class="language-bash">head=$(gh api "repos/$GH_REPO/commits/main" --jq '.sha')
if [ "$head" != "$CANDIDATE" ]; then
  echo "::error::main moved to \${head:0:7} while the release candidate \${CANDIDATE:0:7} was being tested, and the hook can only build HEAD; nothing shipped. Run the workflow again."
  exit 1
fi
curl -fsS --connect-timeout 10 --max-time 30 -X POST "$HOOK" -o /dev/null</code></pre>

<p>If a deploy webhook accepts the request and stalls before returning HTTP 200, retrying the POST can fire a second overlapping production build. Failing fast after 30 seconds and letting an operator inspect the deployment avoids duplicate builds. Checking that <code>main</code> HEAD still matches <code>$CANDIDATE</code> right before firing the hook closes one more race: because the webhook builds whatever is on <code>main</code> HEAD at trigger time, the train refuses to fire if a new commit landed while browser smoke tests and attestation were running.</p>
<p>All three release-train invariants are enforced in <code>__tests__/deploy-config.test.ts</code>: the test suite verifies that the <code>gate</code> job references both the CDISC CORE gate and <code>study-data-core.yml</code>, checks the exact step ordering from artifact download to <code>sha256sum -c SHA256SUMS.txt</code> to attestation and <code>gh release create</code>, asserts that every <code>curl</code> line sets <code>--connect-timeout</code> and <code>--max-time</code>, and asserts that the <code>-X POST "$HOOK"</code> line never includes <code>--retry</code>.</p>

<h2>How the three hardening layers fit together</h2>
<p>Each layer closes a distinct failure mode while staying cheap enough to verify on every pull request in Vitest:</p>

<table>
  <thead>
    <tr>
      <th>Hardening layer</th>
      <th>Primary mechanism</th>
      <th>Failure mode prevented</th>
      <th>Regression tests</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Python supply chain (<code>8546a60e</code>)</td>
      <td>SHA-256 hash-pinned lockfiles (28 packages / 59 hashes for <code>pip-audit</code>, 57 packages / 116 hashes for CORE), <code>--require-hashes --no-deps</code>, <code>--no-build-isolation</code>, PR <code>pip-audit</code> gate, and GHSA/PYSEC/CVE alias normalization.</td>
      <td>Tampered wheels, transitive install drift, PEP 517 build-isolation fetches from PyPI, broken continuation formatting, and duplicate or missed PyPI triage issues.</td>
      <td><code>__tests__/ci-input-parity.test.ts</code>, <code>__tests__/study-data-core.test.ts</code>, <code>__tests__/triage-security-issue.test.ts</code></td>
    </tr>
    <tr>
      <td>Incremental CI caches (<code>9535703c</code>)</td>
      <td>Four-file <code>hashFiles</code> over <code>package-lock.json</code>, <code>eslint.config.mjs</code>, <code>.prettierrc</code>, and <code>.prettierignore</code> in all four <code>static-incremental-*</code> keys, with restore-only PRs and <code>main</code>-only <code>cache-warm</code> saves.</td>
      <td>Lint or formatting rule changes restoring stale <code>.eslintcache</code> or <code>.prettiercache</code> state from <code>main</code>, and PR cache churn or poisoning.</td>
      <td><code>__tests__/ci-cache.test.ts</code>, <code>__tests__/ci-execution-policy.test.ts</code></td>
    </tr>
    <tr>
      <td>Weekly release train (<code>81adc9c8</code>)</td>
      <td>CDISC CORE gate with <code>study-data-core.yml</code> push-run fallback, <code>sha256sum -c SHA256SUMS.txt</code> before attestation and release creation, HEAD re-check, and <code>--connect-timeout 10 --max-time 30</code> without POST retries.</td>
      <td>Shipping past a failed path-filtered conformance run, attesting or publishing corrupted artifacts, stalled release jobs, and duplicate production webhook builds.</td>
      <td><code>__tests__/deploy-config.test.ts</code>, <code>__tests__/ci-action-pinning.test.ts</code></td>
    </tr>
  </tbody>
</table>

<h2>Applying these patterns without slowing down daily merges</h2>
<p>The common thread across all three commits is keeping security and reliability checks deterministic and testable offline. Hash-pinned Python lockfiles only pay their regeneration cost when Python versions bump, while <code>--no-deps --disable-pip</code> keeps pull request audits fast. Four-file cache hashing keeps warm cache hits fast on ordinary code pull requests and forces a cold pass only when lint or formatting rules actually change. Release-train checksum checks add less than a second to a weekly workflow while guaranteeing that attested and published artifacts match the built manifest byte for byte.</p>
<p>When coding agents contribute regularly to a polyglot repository, prose checklists in a README fade within a week. Encoding hash checks, cache-key contracts, artifact digest verification, and HTTP timeout rules into workflow YAML and pairing every rule with a fast unit test turns those invariants into permanent guardrails that fail locally or in static CI before anything reaches production.</p>
`,
};
