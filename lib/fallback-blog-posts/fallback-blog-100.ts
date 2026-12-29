import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-100",
  slug: "incremental-mutation-caching-policy-scoped-ci-and-staged-contracts",
  title:
    "Incremental Stryker caching, policy-scoped R parity, and 18-matcher staged contracts",
  dek: "How four merged pull requests (#4539, #4530, #4547, and #4536) keep weekly mutation suites inside runner budgets, skip unnecessary R installs on unrelated PRs, route 18 non-importable path matchers at commit time, and align local quality gates with CI.",
  pillar: "agent-first-dx",
  tags: "agent-first-dx, mutation-testing, stryker, github-actions, ci-cd, vitest, pre-commit, developer-experience, quality-gates",
  published: true,
  reading_time_minutes: 12,
  hero_image_url: null,
  created_at: new Date("2026-12-29T14:00:00.000Z"),
  updated_at: new Date("2026-12-29T14:00:00.000Z"),
  body: `
<p>CI pipelines and local hooks fail from two opposite directions. When a check is too expensive, teams either raise its timeout until a weekly job eats hours of runner budget or drop it from pull requests altogether. When a check is too narrow, edits to shell hooks, workflow YAML, or lockfiles slip past local verification because nothing imports them into the JavaScript module graph.</p>
<p>Both failure modes show up faster when coding agents open small, steady pull requests. A coding agent will run whatever local script the repository exposes and rely on whatever CI gate actually executes. If the local quality command omits a check that CI enforces, or if a pre-commit hook silently ignores a modified shell script, the mismatch turns into avoidable retry loops.</p>
<p>Earlier posts on this site already covered parts of this foundation, so I will not repeat their territory here. <a href="/blog/coverage-counts-what-ran">Coverage Counts What Ran. Mutants Count What Was Checked.</a> explains mutation testing fundamentals and why each derivation file carries its own score floor. <a href="/blog/client-bundle-isolation-build-memory-and-staged-test-guards">Isolating Next.js client bundles, build memory, and staged tests for coding agents</a> covers the earlier 7-row staged routing table and docs-gate parity.</p>
<p>This guide walks through four merged pull requests on <code>main</code> that close the remaining operational gaps across weekly mutation runs, selective R parity in pull requests, expanded staged contract routing, and local quality gate parity.</p>

<table>
  <thead>
    <tr>
      <th>PR and Commit</th>
      <th>Primary files</th>
      <th>Operational gap closed</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>PR #4539 (<code>285cac83c</code>)</td>
      <td><code>scripts/run-mutation-tests.ts</code>, <code>.github/workflows/mutation-weekly.yml</code></td>
      <td>Incremental caching, <code>force_full</code> manual baselines, report artifacts, and per-file <code>GITHUB_STEP_SUMMARY</code> tables</td>
    </tr>
    <tr>
      <td>PR #4530 (<code>9a0bc2c19</code>)</td>
      <td><code>scripts/ci-run-policy.mjs</code>, <code>config/ci-inputs.generated.json</code>, <code>.github/workflows/ci.yml</code></td>
      <td>Policy-scoped R lockfile validation, pinned R installation, and Python/R parity with explicit PR skip notices</td>
    </tr>
    <tr>
      <td>PR #4547 (<code>b17164b37</code>)</td>
      <td><code>scripts/test-staged.ts</code>, <code>__tests__/staged-test-scope.test.ts</code></td>
      <td>18-matcher <code>NON_IMPORTABLE_COVERAGE</code> routing for shell scripts, hooks, actions, lockfiles, and boundary configs under a 40-suite cap</td>
    </tr>
    <tr>
      <td>PR #4536 (<code>a132b4dce</code>)</td>
      <td><code>package.json</code>, <code>__tests__/ci-gate-ordering.test.ts</code></td>
      <td>Aligned local <code>npm run quality</code> script with <code>typecheck:budget</code>, <code>audit:r-renv</code>, and <code>audit:overrides -- --check</code></td>
    </tr>
  </tbody>
</table>

<h2>1. Incremental weekly mutation caching and step summaries (PR #4539)</h2>
<p>Whole-codebase mutation testing runs into wall-clock limits quickly. In <a href="https://research.google/pubs/practical-mutation-testing-at-scale-a-view-from-google/">Practical Mutation Testing at Scale: A view from Google</a> (IEEE Transactions on Software Engineering, 2021), Petrovic, Fraser, Ivankovic, and Just show that mutating an entire repository on every change is computationally intractable at industrial scale and requires incremental scoping over changed code. Even in a single portfolio repository, our weekly scopes grew to thousands of mutants: around 2,420 mutants in game engines, roughly 4,500 covered mutants in the Garmin rule engine, and 2,688 mutants across the study data derivations.</p>
<p>Before PR #4539 (commit <code>285cac83c</code>), weekly jobs in <code>.github/workflows/mutation-weekly.yml</code> ran every mutant from scratch on every schedule tick, and diagnosing a floor breach required combing through raw runner logs. PR #4539 solved both problems together by adding incremental cache reuse with a forced-baseline escape hatch and structured Markdown summaries.</p>

<h3>Validating flags and formatting step summaries in scripts/run-mutation-tests.ts</h3>
<p>The wrapper in <code>scripts/run-mutation-tests.ts</code> controls how Stryker is invoked and how per-file floors are reported. At lines 38 to 44, <code>MUTATION_GATE_FLAGS</code> restricts accepted CLI flags to five explicit values: <code>--incremental</code>, <code>--force</code>, <code>--engines</code>, <code>--garmin</code>, and <code>--study-data</code>. Below it, <code>buildStrykerArgs</code> (lines 62 to 86) rejects unknown flags, prevents combining two weekly scope flags in one invocation, and strips a bare <code>--force</code> when <code>--incremental</code> is not passed because every mutant already runs without incremental mode.</p>
<p>Once Stryker finishes, <code>fileScores</code> and <code>fileBreakFailures</code> evaluate each file against its configured floor in <code>fileBreaks</code>. To surface those numbers directly on the GitHub Actions run page, PR #4539 added <code>formatMutationSummary</code> (lines 138 to 177) and <code>appendStepSummary</code> (lines 183 to 192):</p>

<pre><code class="language-typescript">// scripts/run-mutation-tests.ts (lines 138-192, abbreviated)
export function formatMutationSummary({
  scopeLabel,
  scores,
  breaks,
  strykerFailed = false,
  reportMissing = false,
}: MutationSummaryInput): string {
  const lines: string[] = [\`### Mutation Testing Summary (\${scopeLabel})\`, ""];
  if (strykerFailed) {
    lines.push(
      reportMissing
        ? "Stryker exited with a non-zero status before writing a JSON report."
        : "Stryker exited with a non-zero status (threshold breach or execution error).",
      ""
    );
  }
  const breakEntries = Object.entries(breaks);
  if (breakEntries.length > 0 && !reportMissing) {
    lines.push("| File | Score | Floor | Status |");
    lines.push("| --- | ---: | ---: | --- |");
    for (const [file, floor] of breakEntries) {
      const score = scores[file];
      lines.push(
        score === undefined
          ? \`| \\\`\${file}\\\` | missing | \${floor}% | FAIL (missing) |\`
          : \`| \\\`\${file}\\\` | \${score.toFixed(2)}% | \${floor}% | \${score &lt; floor ? "FAIL" : "PASS"} |\`
      );
    }
    lines.push("");
  }
  return \`\${lines.join("\\n")}\\n\`;
}

export function appendStepSummary(
  markdown: string,
  summaryPath?: string
): boolean {
  const trimmedPath = summaryPath?.trim();
  if (!trimmedPath) return false;
  const content = markdown.endsWith("\\n") ? markdown : \`\${markdown}\\n\`;
  fs.appendFileSync(trimmedPath, content, "utf8");
  return true;
}</code></pre>

<p>When <code>summaryPath</code> is omitted, <code>appendStepSummary</code> defaults to the <code>GITHUB_STEP_SUMMARY</code> environment variable. Appending GitHub Flavored Markdown to that per-step file follows the official <a href="https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands">GitHub Actions workflow commands reference</a>. Even when Stryker exits with a non-zero status before writing its JSON report, <code>checkScopeFileBreaks</code> still calls <code>appendStepSummary</code> with <code>reportMissing: true</code> so the workflow summary states why no score table appeared instead of staying blank.</p>

<h3>Split restore, default-branch save, and the force_full escape hatch</h3>
<p>In <code>.github/workflows/mutation-weekly.yml</code> (lines 14 to 260), the weekly workflow runs four job groups: <code>mutation-full</code> (the PR gate scope refreshed with <code>--incremental --force</code>), <code>mutation-engines</code> (90-minute timeout), <code>mutation-garmin</code> (120-minute timeout), and a matrixed <code>mutation-study-data</code> job across <code>layer: [sdtm, adam, tlf]</code> with <code>fail-fast: false</code> and a 150-minute timeout per layer.</p>
<p>Each of the three weekly scope jobs separates cache restore from cache save using <code>actions/cache/restore</code> and <code>actions/cache/save</code>:</p>
<ul>
  <li>Before running Stryker, the job restores its scope-specific incremental report (for example <code>reports/stryker-engines-incremental.json</code> or <code>reports/stryker-study-data-sdtm-incremental.json</code>) using an exact key containing <code>github.sha</code> and a prefix fallback in <code>restore-keys</code> such as <code>stryker-engines-incremental-</code>.</li>
  <li>After a successful run on <code>refs/heads/main</code>, the job saves the updated JSON report under a unique key combining <code>github.sha</code> and <code>github.run_id</code> so future runs pick up the newest baseline.</li>
  <li>Regardless of whether a threshold failed, an <code>actions/upload-artifact</code> step guarded by <code>if: \${{ !cancelled() }}</code> uploads the HTML and JSON mutation reports with a 14-day retention window.</li>
</ul>
<p>This split pattern relies directly on the prefix matching behavior documented in the <a href="https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching">GitHub Actions dependency caching reference</a>: when an exact key misses, <code>restore-keys</code> scans prefixes sequentially and returns the most recently created matching cache. Restricting <code>actions/cache/save</code> to <code>github.ref == 'refs/heads/main'</code> ensures branch experiments cannot poison the default branch baseline.</p>
<p>Incremental caching has a real blind spot that cannot be ignored. As the <a href="https://stryker-mutator.io/docs/stryker-js/incremental/">StrykerJS incremental mode documentation</a> explains, <code>--incremental</code> uses Vitest full test-location reporting to reuse results for unchanged killed mutants and unaffected unkilled mutants, but it cannot detect changes outside the mutated source files and test files. A modification in a shared helper module, an upgraded dependency, or a changed environment variable will not invalidate cached mutant results on its own. That is why <code>mutation-weekly.yml</code> exposes a boolean <code>workflow_dispatch</code> input named <code>force_full</code> (lines 16 to 19, default <code>false</code>). When triggered with <code>force_full: true</code>, each weekly scope job skips <code>actions/cache/restore</code> and passes <code>--incremental --force</code> to <code>npm run test:mutation</code>, recomputing every mutant from scratch and writing a fresh baseline cache on <code>main</code>.</p>

<h2>2. Policy-scoped R parity in mutation-gate (PR #4530)</h2>
<p>In <code>.github/workflows/ci.yml</code>, the <code>mutation-gate</code> job also owns cross-language parity verification for the randomization engine, checking that generated Python and R scripts match the TypeScript implementation. Running that check requires validating <code>scripts/r/renv.lock</code> offline, installing a pinned <code>r-base-core</code> package via APT, and executing <code>scripts/randomization-code-parity.ts --languages python,r --require python,r</code>.</p>
<p>Before PR #4530 (commit <code>9a0bc2c19</code>), every code pull request paid for that R installation and parity execution even when the diff only touched a React component or a blog post. Installing R packages on hosted Ubuntu runners adds latency and exposes unrelated pull requests to transient APT mirror hiccups.</p>
<p>PR #4530 moved the decision into the centralized policy engine in <code>scripts/ci-run-policy.mjs</code> (lines 215 to 225 and 303 to 412). The policy script loads two frozen arrays from <code>config/ci-inputs.generated.json</code>:</p>
<ul>
  <li><code>RANDOMIZATION_PARITY_INPUTS</code> lists 46 exact repository paths derived from static policy files (<code>.github/workflows/ci.yml</code>, <code>config/ci-inputs.generated.json</code>, <code>package.json</code>, <code>package-lock.json</code>, <code>scripts/ci-run-policy.mjs</code>, <code>scripts/r/renv.lock</code>) plus the transitive import graph of <code>scripts/r-renv-audit.ts</code> and <code>scripts/randomization-code-parity.ts</code>.</li>
  <li><code>RANDOMIZATION_PARITY_PREFIXES</code> lists two directory prefixes, <code>lib/randomization/</code> and <code>scripts/r/</code>, so newly added files under either directory trigger parity automatically before the manifest is regenerated.</li>
</ul>
<p>Inside <code>computeRunPolicy</code>, <code>runRandomizationParity</code> follows two clear rules. On a <code>pull_request</code> event, it fails safe to <code>true</code> whenever the changed-file list is empty or unavailable, and otherwise checks whether any normalized changed path matches <code>RANDOMIZATION_PARITY_INPUTS</code> or starts with a prefix in <code>RANDOMIZATION_PARITY_PREFIXES</code>. On non-PR events, it evaluates <code>eventName === "workflow_dispatch"</code>, which means manual workflow dispatches always run full Python and R parity while pushes to <code>main</code> focus strictly on refreshing the Stryker incremental baseline.</p>

<pre><code class="language-javascript">// scripts/ci-run-policy.mjs (lines 359-370)
const runRandomizationParity =
  !Array.isArray(files) ||
  files.length === 0 ||
  files.some((file) => {
    const normalized = file.replace(/\\\\/g, "/").replace(/^\\.\\//, "");
    return (
      RANDOMIZATION_PARITY_INPUTS.includes(normalized) ||
      RANDOMIZATION_PARITY_PREFIXES.some((prefix) =>
        normalized.startsWith(prefix)
      )
    );
  });</code></pre>

<p>In <code>.github/workflows/ci.yml</code> (lines 467 to 548), the three R steps (<code>Validate R renv.lock Integrity (Offline)</code>, <code>Install Pinned R for Randomization Code Parity</code>, and <code>Randomization Code Parity (Python and R)</code>) share one guard: <code>(github.event_name == 'pull_request' || github.event_name == 'workflow_dispatch') &amp;&amp; needs.changes.outputs.run_randomization_parity == 'true'</code>. When a pull request does not touch any matching input, a lightweight fourth step (<code>Note Skipped Randomization Code Parity</code>) prints a clear notice explaining why the R steps were skipped and confirming that randomization PRs and manual dispatches still execute them. Both the guard expression and the skip notice are pinned by <code>__tests__/ci-execution-policy.test.ts</code> (lines 304 to 320).</p>

<h2>3. Expanded 18-matcher staged contract routing (PR #4547)</h2>
<p>Local pre-commit hooks face a different scoping problem. Running <code>vitest related --run --passWithNoTests</code> keeps commits fast by walking the module import graph from staged TypeScript files to their unit tests. That graph stops cold at files nothing imports: shell scripts, Git hooks, GitHub workflow YAML, composite actions, lockfiles, and dependency-cruiser configs.</p>
<p>In PR #4547 (commit <code>b17164b37</code>), I expanded <code>NON_IMPORTABLE_COVERAGE</code> in <code>scripts/test-staged.ts</code> (lines 15 to 122) to 18 explicit path matchers so staging operational files runs the exact contract suites that protect them:</p>
<ul>
  <li>Shell and hook matchers route <code>scripts/*.sh</code> to <code>/^lint-shell/u</code>, <code>.claude/hooks/</code> to <code>/^lint-shell/u</code> and <code>/^git-guardrail/u</code>, and <code>.husky/</code> to five contract patterns covering hook wiring, git guardrails, the commit wizard, gate ordering, and shell linting.</li>
  <li>GitHub automation matchers pair a shared <code>.github/(?:workflows|actions)/</code> rule with dedicated rules for <code>.github/workflows/</code> (adding deploy config, standards BOM, public readiness, and coverage floor suites) and <code>.github/actions/</code> (adding shell lint coverage).</li>
  <li>Configuration and lockfile matchers route <code>package-lock.json</code> to <code>/^ci-toolchain-pinning/u</code>, <code>.dependency-cruiser.cjs</code> to <code>/^dependency-cruiser-boundaries/u</code>, <code>config/ci-inputs.generated.json</code> to CI cache, input parity, and run policy tests, <code>config/stryker/</code> and <code>scripts/run-mutation-tests.ts</code> to mutation gate wiring and Vitest ESM config tests, plus targeted rules for <code>config/coverage-file-floors.json</code>, <code>config/security-audit-ignore.json</code>, <code>scripts/r/renv.lock</code>, <code>lint-staged.config.cjs</code>, <code>docs/agents/</code>, and root build configs.</li>
</ul>
<p>Two guardrails keep this routing table practical during daily commits. First, <code>CI_ONLY_TESTS</code> (lines 133 to 135) excludes <code>__tests__/study-data-core-recorded.test.ts</code> via <code>--exclude</code> in <code>stagedVitestArgs</code>. Refreshing recorded CDISC CORE fingerprints takes roughly 25 minutes locally or comes from a CI artifact, so failing pre-commit on stale fingerprints would block the very commit needed to trigger the CI refresh. CI still keeps that test required before merge.</p>
<p>Second, <code>__tests__/staged-test-scope.test.ts</code> (lines 38 to 214) asserts both exact suite lists and a hard ceiling of fewer than 40 test files per staged category. Staging <code>.github/workflows/ci.yml</code> resolves exactly 16 workflow contract suites. Staging <code>.github/actions/setup-node-workspace/action.yml</code> resolves exactly 13 action contract suites. Staging <code>.husky/pre-push</code> resolves 5 suites, and staging a hook under <code>.claude/hooks/</code> resolves 2 suites. Combining overlapping paths deduplicates the set before passing it to Vitest so pre-commit stays bounded even in multi-file infrastructure commits.</p>

<h2>4. Local quality gate parity (PR #4536)</h2>
<p>Selective CI and fast pre-commit hooks only work smoothly when a developer or coding agent has one local command that mirrors the full CI quality bar before pushing. Before PR #4536 (commit <code>a132b4dce</code>), <code>scripts.quality</code> in <code>package.json</code> called the shorthand <code>npm run check</code>, which ran plain <code>npm run typecheck</code> instead of <code>npm run typecheck:budget</code> and skipped both <code>npm run audit:r-renv</code> and <code>npm run audit:overrides -- --check</code>. A branch could pass <code>npm run quality</code> locally and still fail in GitHub Actions on a TypeScript typecheck budget breach or an unverified package override.</p>
<p>PR #4536 replaced <code>npm run check</code> inside <code>package.json</code> (line 35) with the explicit sequence CI runs:</p>

<pre><code class="language-json">"quality": "npm run typecheck:budget && npm run lint && npm run format:check && npm run lint:boundaries && npm run lint:docs && npm run lint:readme && npm run check-docs-drift && npm run audit:licenses && npm run audit:security -- --fail-on-warning --severity=moderate && npm run audit:r-renv && npm run audit:overrides -- --check && npm run audit:secrets && npm run audit:a11y && npm run bench:pages -- --assert && npm run verify"</code></pre>

<p>To prevent <code>package.json</code> from drifting out of sync with CI again, <code>__tests__/ci-gate-ordering.test.ts</code> (lines 114 to 139) parses <code>package.json</code> directly, splits <code>scripts.quality</code> on <code>&amp;&amp;</code>, and asserts that <code>npm run typecheck:budget</code>, <code>npm run lint</code>, <code>npm run format:check</code>, <code>npm run lint:boundaries</code>, <code>npm run audit:r-renv</code>, and <code>npm run audit:overrides -- --check</code> are all present, that <code>npm run check</code> is not substituted in their place, that <code>pretypecheck:budget</code> runs <code>prisma generate</code>, and that <code>bench:pages</code> runs before <code>verify</code>.</p>

<h2>Operational trade-offs worth keeping visible</h2>
<p>None of these four patterns is free, and hiding their limits makes them harder to maintain six months later:</p>
<ul>
  <li>Incremental mutation caching speeds up weekly runs when most files are unchanged, but helper-module or dependency edits can leave stale cached mutant results behind. Keep a periodic full baseline or a documented <code>force_full</code> dispatch habit, especially after upgrading Vitest, TypeScript, or shared utility modules.</li>
  <li>Policy-scoped R parity saves runner time on unrelated PRs at the cost of maintaining <code>config/ci-inputs.generated.json</code>. If a new script imports a module outside the tracked prefixes and nobody refreshes the manifest via <code>npm run doctor:fix</code>, the policy could skip a needed parity check. Contract tests that fail on manifest drift are mandatory for this pattern.</li>
  <li>Regex routing in <code>NON_IMPORTABLE_COVERAGE</code> is explicit and readable, but it is coupled to test file naming conventions. Renaming a contract test without updating its matcher silently drops it from pre-commit unless a scope test pins exact expected filenames like <code>__tests__/staged-test-scope.test.ts</code> does.</li>
  <li>Making <code>npm run quality</code> match every CI gate makes the full command heavier to run locally, because it includes Playwright accessibility checks and production page benchmarking. In practice, day-to-day iteration relies on staged hooks and targeted commands like <code>npm run verify -- --skip-benchmark-evidence</code>, reserving the full <code>npm run quality</code> run for pre-push verification or CI.</li>
</ul>

<h2>Incremental adoption checklist for peer engineers</h2>
<p>You do not need to adopt all four pieces in one pull request. A practical rollout order builds trust in the fast paths before narrowing CI:</p>
<ol>
  <li>Add per-file summary formatting and <code>GITHUB_STEP_SUMMARY</code> output to your mutation runner first so every weekly run surfaces scores, floors, and missing-report failures without log digging.</li>
  <li>Split weekly mutation caching into <code>actions/cache/restore</code> with prefix <code>restore-keys</code> and default-branch-only <code>actions/cache/save</code>, and wire a <code>workflow_dispatch</code> <code>force_full</code> boolean input on the same day so you always have a clean baseline escape hatch.</li>
  <li>Generate a checked-in CI input manifest for your heaviest non-JavaScript runtime step (such as R or Python parity), add directory prefixes for new files, fail safe to running on empty diffs, and print an explicit skip notice on PRs that bypass the step.</li>
  <li>Audit which scripts, hooks, workflows, and config files nothing imports in your test suite, map them to bounded contract suites in your staged test runner, and add a unit test that pins both exact suite names and a hard suite-count ceiling.</li>
  <li>Align your top-level local quality script with the exact commands and ordering CI runs, then lock that alignment with a contract test against <code>package.json</code> and your workflow YAML so local and remote gates cannot drift apart quietly.</li>
</ol>
`.trim(),
};
