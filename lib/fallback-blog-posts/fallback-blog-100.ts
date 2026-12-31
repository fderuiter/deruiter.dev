import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-100",
  slug: "incremental-mutation-caching-policy-scoped-ci-and-staged-contracts",
  title:
    "Incremental Mutation Caching, Policy-Scoped R Parity, and 18-Matcher Staged Contracts",
  dek: "How split incremental mutation caching, manifest-driven cross-language CI scoping, 18 non-importable staged test matchers under a 40-suite cap, and local-to-CI quality gate parity keep feedback loops fast and trustworthy for coding agents.",
  pillar: "agent-first-dx",
  tags: "agent-first-dx, mutation-testing, stryker, github-actions, ci-cd, vitest, pre-commit, developer-experience, quality-gates",
  published: true,
  reading_time_minutes: 11,
  hero_image_url: null,
  created_at: new Date("2026-12-29T14:00:00.000Z"),
  updated_at: new Date("2026-12-31T18:50:00.000Z"),
  body: `
<p>CI pipelines and local hooks fail from two opposite directions. When a check is too expensive, teams either raise its timeout until a weekly workflow eats hours of runner budget or drop it from pull requests altogether. When a check is too narrow, edits to shell hooks, workflow YAML, or lockfiles slip past local verification because nothing imports them into the JavaScript module graph.</p>

<p>Both failure modes show up faster when coding agents open small, steady pull requests. A coding agent will run whatever local script the repository exposes and rely on whatever CI gate actually executes. If the local quality command omits a check that CI enforces, or if a pre-commit hook silently ignores a modified shell script, the mismatch turns into avoidable retry loops.</p>

<p>Earlier posts on this site already covered parts of this foundation, so I will not repeat their territory here. <a href="/blog/coverage-counts-what-ran">Coverage Counts What Ran. Mutants Count What Was Checked.</a> explains mutation testing fundamentals and why each derivation file carries its own score floor. <a href="/blog/client-bundle-isolation-build-memory-and-staged-test-guards">Isolating Next.js client bundles, build memory, and staged tests for coding agents</a> covers the earlier 7-row staged routing table and documentation gate parity.</p>

<p>This guide walks through four operational patterns that close the remaining gaps across weekly mutation runs, selective cross-language parity in pull requests, expanded staged contract routing, and local quality gate parity.</p>

<table>
  <thead>
    <tr>
      <th>Pipeline layer</th>
      <th>Failure mode addressed</th>
      <th>Operational invariant</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Weekly mutation testing</td>
      <td>Full recomputation burning runner minutes and opaque floor failures buried in raw logs.</td>
      <td>Split incremental cache restore and default-branch save, manual force-full baseline escape hatch, 14-day report artifacts, and Markdown step summary tables.</td>
    </tr>
    <tr>
      <td>Cross-language parity in CI</td>
      <td>Installing pinned R runtimes on every unrelated UI or content pull request.</td>
      <td>Centralized run-policy manifest covering 46 exact input paths and 2 directory prefixes, fail-safe on empty diffs, and explicit PR skip notices.</td>
    </tr>
    <tr>
      <td>Pre-commit staged test routing</td>
      <td>Shell scripts, Git hooks, workflows, actions, and lockfiles escaping import-graph test discovery.</td>
      <td>18 explicit non-importable path matchers resolving bounded contract suites under a 40-suite ceiling, while excluding slow CI-only fingerprint tests locally.</td>
    </tr>
    <tr>
      <td>Local quality gate parity</td>
      <td>Local quality command passing while CI fails on typecheck budgets, R lockfiles, or package overrides.</td>
      <td>Single local quality command matching CI ordering verbatim, locked down by a contract test parsing manifest scripts directly.</td>
    </tr>
  </tbody>
</table>

<h2>1. Incremental weekly mutation caching and step summaries</h2>

<p>Whole-codebase mutation testing runs into wall-clock limits quickly. In <a href="https://research.google/pubs/practical-mutation-testing-at-scale-a-view-from-google/">Practical Mutation Testing at Scale: A view from Google</a> (IEEE Transactions on Software Engineering, 2021), Petrovic, Fraser, Ivankovic, and Just show that mutating an entire repository on every change is computationally intractable at industrial scale and requires incremental scoping over changed code. Even in a single repository, weekly mutation scopes grow into thousands of mutants: around 2,420 mutants in game engines, roughly 4,500 covered mutants in the watch rule engine, and 2,688 mutants across clinical study-data derivations.</p>

<p>Running every mutant from scratch on every weekly schedule tick burns runner minutes, and diagnosing a per-file floor breach previously required combing through raw runner logs. Pairing strict runner argument validation with incremental caching and structured step summaries fixes both issues together.</p>

<h3>Strict scope validation and Markdown step summaries</h3>

<p>The mutation runner wrapper restricts accepted flags to five explicit modes (incremental caching, forced full recomputation, game engines, watch engine, and study-data derivations), rejects unknown options, prevents combining incompatible weekly scopes in one invocation, and ignores a force flag unless incremental mode is active. After execution, the runner evaluates every file against its configured mutation score floor and appends a GitHub Flavored Markdown table directly to the workflow step summary file following the <a href="https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands">GitHub Actions workflow commands reference</a>. Even when the mutator exits with a non-zero status before writing its JSON report, the summary writer still emits an explicit missing-report diagnostic instead of leaving the run page blank.</p>

<h3>Split cache restore, default-branch save, and the force-full escape hatch</h3>

<p>The weekly workflow partitions execution into four job groups: the pull-request gate scope refreshed with a full baseline, the game engines scope (90-minute timeout), the watch engine scope (120-minute timeout), and a matrixed study-data job across SDTM, ADaM, and TLF layers with non-fail-fast execution and a 150-minute timeout per layer. Each weekly scope splits cache restore from cache save:</p>

<ul>
  <li>Before running mutants, the job restores its scope-specific incremental report using an exact commit-SHA key backed by a scope-prefix fallback key.</li>
  <li>After a successful run on the default branch, a separate cache save step writes the updated report under a unique key combining commit SHA and run identifier so future runs inherit the newest baseline.</li>
  <li>Regardless of whether a score floor tripped, an artifact upload step guarded against cancellation archives both HTML and JSON mutation reports for 14 days.</li>
</ul>

<p>This split pattern relies directly on the prefix matching behavior documented in the <a href="https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching">GitHub Actions dependency caching reference</a>: when an exact key misses, prefix restore keys scan sequentially and return the most recently created matching cache. Restricting cache writes to the default branch ensures experimental feature branches cannot poison the shared baseline.</p>

<p>Incremental caching has a real blind spot that cannot be ignored. As the <a href="https://stryker-mutator.io/docs/stryker-js/incremental/">StrykerJS incremental mode documentation</a> explains, incremental execution uses full test-location reporting to reuse results for unchanged killed mutants and unaffected unkilled mutants, yet it cannot detect changes outside the mutated source files and test files. An edit in a shared helper module, an upgraded dependency, or a changed environment variable will not invalidate cached mutant results on its own. That is why the weekly workflow exposes a manual dispatch boolean to force a full baseline: when enabled, every weekly scope skips cache restoration and recomputes every mutant from scratch before writing a fresh baseline cache on the default branch.</p>

<h2>2. Policy-scoped R parity in pull requests</h2>

<p>Cross-language parity verification for the randomization engine checks that generated Python and R scripts match the TypeScript implementation. Running that check requires validating the R lockfile offline, installing a pinned R runtime package via APT, and executing both Python and R parity assertions. Previously, every code pull request paid for that R installation and parity execution even when the diff only touched a React component or a blog post, adding runner latency and exposing unrelated pull requests to transient package-mirror hiccups.</p>

<p>Moving that decision into a centralized CI run-policy engine backed by a generated input manifest solved the waste safely. The manifest tracks two frozen collections: 46 exact repository paths covering CI workflow files, dependency manifests, the R lockfile, and the transitive import graph of the R audit and parity scripts, plus two directory prefixes covering the randomization library and R helper scripts so newly added files trigger parity immediately before the manifest is regenerated.</p>

<p>On pull requests, the policy fails safe to running parity whenever the changed-file list is empty or unavailable, and otherwise checks whether any normalized changed path matches the tracked inputs or directory prefixes. On non-PR events, manual workflow dispatches always run full Python and R parity while default-branch pushes focus on refreshing the incremental mutation baseline. When a pull request touches no matching inputs, the three R steps skip cleanly and a lightweight notice step logs why they were bypassed, confirming that randomization changes and manual dispatches still execute them. Contract tests pin both the workflow guard expression and the skip notice so neither can drift silently.</p>

<h2>3. Expanded 18-matcher staged contract routing</h2>

<p>Local pre-commit hooks face a different scoping problem. Running related unit tests via Vitest keeps commits fast by walking the module import graph from staged TypeScript files to their tests. That graph stops cold at files nothing imports: shell scripts, Git hooks, GitHub workflow YAML, composite actions, lockfiles, and architectural boundary configurations.</p>

<p>Expanding the staged runner's non-importable coverage map to 18 explicit path matchers routes operational edits directly to the contract suites that protect them:</p>

<ul>
  <li>Shell and hook matchers route shell scripts to shell linting suites, coding-agent hooks to shell lint and git guardrail suites, and Git hooks to five contract patterns covering hook wiring, git guardrails, commit validation, gate ordering, and shell linting.</li>
  <li>GitHub automation matchers pair a shared workflow-and-action rule with dedicated rules for workflows (adding deployment config, standards bill-of-materials, public readiness, and coverage floor suites) and composite actions (adding shell lint coverage).</li>
  <li>Configuration and lockfile matchers route package lockfiles to toolchain-pinning checks, architectural boundary configs to dependency-cruiser tests, generated CI input manifests to cache and policy tests, mutation configs to mutation-gate wiring tests, plus targeted rules for coverage floors, security audit waivers, the R lockfile, staged-lint configs, agent documentation, and root build configs.</li>
</ul>

<p>Two guardrails keep this routing table practical during daily commits. First, an explicit exclusion list keeps slow CI-only fingerprint verification out of pre-commit: refreshing recorded clinical conformance fingerprints takes roughly 25 minutes locally or arrives via a CI artifact, so failing pre-commit on stale fingerprints would block the very commit needed to trigger the CI refresh. CI still keeps that check required before merge.</p>

<p>Second, a dedicated staged-scope contract test asserts both exact suite lists and a hard ceiling of fewer than 40 test files per staged category. Staging the main CI workflow resolves exactly 16 workflow contract suites, staging a composite action resolves exactly 13 action contract suites, staging a pre-push hook resolves 5 suites, and staging a coding-agent hook resolves 2 suites. Combining overlapping paths deduplicates the set before invoking Vitest so pre-commit stays bounded even in multi-file infrastructure commits.</p>

<h2>4. Local quality gate parity</h2>

<p>Selective CI and fast pre-commit hooks only work smoothly when an engineer or coding agent has one local command that mirrors the full CI quality bar before pushing. Previously, the top-level local quality script delegated to a shorter check alias that ran plain typechecking instead of budgeted typechecking and skipped both R lockfile verification and package override checks. A branch could pass locally and still fail in GitHub Actions on a TypeScript performance budget breach or an unverified dependency override.</p>

<p>Replacing that shorthand alias with the exact ordered sequence CI runs (budgeted typecheck, linting, formatting, boundary checks, documentation and README checks, docs-drift verification, license and security audits, R lockfile validation, override checks, secret scanning, accessibility checks, production page benchmarks, and full verification) eliminated local-versus-CI surprises. To keep the script from drifting out of sync again, a gate-ordering contract test parses the package manifest directly and asserts that every required check is present, that the old shorthand alias is not substituted back in, that schema generation precedes budgeted typechecking, and that page benchmarks run before final verification.</p>

<h2>Operational trade-offs worth keeping visible</h2>

<p>None of these four patterns is free, and hiding their limits makes them harder to maintain six months later:</p>

<ul>
  <li>Incremental mutation caching speeds up weekly runs when most files are unchanged, yet helper-module or dependency edits can leave stale cached mutant results behind. Keep a periodic full baseline or a documented manual force-full habit, especially after upgrading Vitest, TypeScript, or shared utility modules.</li>
  <li>Policy-scoped R parity saves runner time on unrelated pull requests at the cost of maintaining a generated CI input manifest. If a new script imports a module outside the tracked prefixes and nobody regenerates the manifest, the policy could skip a needed parity check. Contract tests that fail on manifest drift are mandatory for this pattern.</li>
  <li>Pattern-based routing for non-importable files is explicit and readable, yet it is coupled to test file naming conventions. Renaming a contract test without updating its matcher silently drops it from pre-commit unless a scope test pins exact expected filenames.</li>
  <li>Making the top-level local quality command match every CI gate makes the full run heavier locally because it includes browser accessibility checks and production page benchmarking. In practice, day-to-day iteration relies on staged hooks and targeted verification commands, reserving the full quality sweep for pre-push verification or CI.</li>
</ul>

<h2>Incremental adoption checklist for peer engineers</h2>

<p>You do not need to adopt all four pieces in one change. A practical rollout order builds trust in the fast paths before narrowing CI:</p>

<ol>
  <li>Add per-file summary formatting and step summary output to your mutation runner first so every weekly run surfaces scores, floors, and missing-report failures without log digging.</li>
  <li>Split weekly mutation caching into separate restore (with prefix fallbacks) and default-branch-only save steps, and wire a manual force-full dispatch toggle on the same day so you always have a clean baseline escape hatch.</li>
  <li>Generate a checked-in CI input manifest for your heaviest non-JavaScript runtime step (such as R or Python parity), add directory prefixes for new files, fail safe to running on empty diffs, and print an explicit skip notice on pull requests that bypass the step.</li>
  <li>Audit which scripts, hooks, workflows, and config files nothing imports in your test suite, map them to bounded contract suites in your staged test runner, and add a unit test that pins both exact suite names and a hard suite-count ceiling.</li>
  <li>Align your top-level local quality script with the exact commands and ordering CI runs, then lock that alignment with a contract test against your package manifest and workflow YAML so local and remote gates cannot drift apart quietly.</li>
</ol>

<h2>References</h2>

<ul>
  <li>Petrovic, Fraser, Ivankovic, and Just (2021), <a href="https://research.google/pubs/practical-mutation-testing-at-scale-a-view-from-google/">Practical Mutation Testing at Scale: A view from Google</a> (IEEE Transactions on Software Engineering, demonstrating why industrial mutation testing requires incremental scoping over changed code).</li>
  <li><a href="https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands">GitHub Actions Workflow Commands Reference</a> (documents appending GitHub Flavored Markdown tables to per-step workflow summaries).</li>
  <li><a href="https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching">GitHub Actions Dependency Caching Reference</a> (documents exact-key lookup and sequential prefix fallback matching for incremental caches).</li>
  <li><a href="https://stryker-mutator.io/docs/stryker-js/incremental/">StrykerJS Incremental Mode Documentation</a> (documents reusing unchanged mutant results via test-location reporting and the boundary where external helper or dependency changes require forced recomputation).</li>
</ul>
`.trim(),
};
