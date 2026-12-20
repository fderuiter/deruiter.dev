import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-30",
  slug: "bounding-github-actions-runner-budgets-for-coding-agents",
  title: "Bounding GitHub Actions runner budgets for coding agents",
  dek: "How I bound GitHub Actions runner usage across 16 workflows using event-aware concurrency groups, zero-runner closed-PR cancellers, a fail-closed merge gate, CodeQL Advanced Setup, and Vitest policy tests.",
  pillar: "agent-first-dx",
  tags: "agents, ci, github-actions, concurrency, codeql, vitest, runner-budget, developer-experience",
  published: true,
  reading_time_minutes: 9,
  hero_image_url: null,
  created_at: new Date("2026-12-17T23:00:00.000Z"),
  updated_at: new Date("2026-12-17T23:00:00.000Z"),
  body: `
<p>On 2026-09-13, fourteen merges to <code>main</code> in one active day exhausted this repository's private GitHub Actions allowance. At the time, <code>.github/workflows/ci.yml</code> set <code>cancel-in-progress</code> only for pull requests, so consecutive pushes to <code>main</code> queued fourteen full runs back to back against a 2,000-minute monthly budget. Two weeks later, on 2026-09-29, 32 of the 45 queued or running workflow runs belonged to pull requests that were already closed or merged.</p>
<p>The repository became public on 2026-09-23, which made standard hosted-runner minutes free, yet unbounded workflows still hurt. Stale runs clog the shared concurrency pool, stretch pull request turnaround times, and leave coding agents waiting behind jobs for commits nobody cares about anymore. Earlier posts in this pillar covered <a href="/blog/what-agent-first-tooling-actually-requires">wiring repository conventions into executable checks</a>, <a href="/blog/four-lanes-one-merge-slot">serializing merges across parallel agent lanes</a>, and <a href="/blog/supply-chain-ci-for-coding-agents">supply-chain CI controls</a>. On 2026-12-17, seven pull requests on <code>main</code> closed the remaining runner-budget leaks: commits <code>25250668</code> (#4372), <code>be3f74bd</code> (#4373), <code>2bf8dd46</code> (#4374), <code>d8104a40</code> (#4375), <code>26cd913e</code> (#4378), <code>bbcfc18b</code> (#4379), and <code>2ed80ca9</code> (#4380).</p>

<h2>Concurrency group algebra across four triggers</h2>
<p>GitHub Actions allows at most one running job and one pending job per concurrency group, as described in the <a href="https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency">GitHub Docs guide to workflow concurrency</a>. Picking the wrong group string either lets stale runs pile up or makes unrelated events cancel each other.</p>
<p>In <code>.github/workflows/ci.yml</code>, three separate event bugs had to be untangled:</p>
<ul>
  <li>Label churn: <code>pull_request.types</code> previously included <code>labeled</code>, so adding a triage label could interrupt an in-flight pull request run or spawn a skipped run. Commit <code>25250668</code> (#4372) reduced the list to <code>[opened, synchronize, reopened, ready_for_review]</code>.</li>
  <li>Accumulating <code>main</code> pushes: disabling <code>cancel-in-progress</code> on <code>push: main</code> meant every rapid merge ran to completion even after a newer commit landed. Commit <code>25250668</code> (#4372) restored unconditional <code>cancel-in-progress: true</code> because only the newest commit on <code>main</code> matters and the workflow writes commit-keyed and content-keyed caches.</li>
  <li>Manual dispatches colliding with <code>main</code>: a <code>workflow_dispatch</code> run targeting <code>main</code> (such as the 70-minute <code>cross-device-matrix</code> job) resolves <code>github.ref</code> to <code>refs/heads/main</code>. Sharing the <code>main</code> group meant a manual run cancelled an active <code>push: main</code> run, and the next merge cancelled the manual run. Commit <code>26cd913e</code> (#4378) routed <code>workflow_dispatch</code> into its own per-run group using <code>github.run_id</code>.</li>
</ul>

<pre><code class="language-yaml">on:
  push:
    branches: ["main"]
  pull_request:
    branches: ["main"]
    types: [opened, synchronize, reopened, ready_for_review]
  workflow_dispatch:
    inputs:
      cross_device_matrix:
        description: "Run the full four-device Playwright matrix on demand"
        type: boolean
        default: false

concurrency:
  group: \${{ github.event_name == 'workflow_dispatch' &amp;&amp; format('ci-{0}-dispatch-{1}', github.workflow, github.run_id) || format('ci-{0}-{1}', github.workflow, github.event.pull_request.number || github.ref) }}
  cancel-in-progress: true</code></pre>

<p>Scheduled workflows have a different collision hazard when one YAML file holds multiple cron expressions. <code>.github/workflows/scheduled-security-audit.yml</code> runs a daily vulnerability audit at <code>0 6 * * *</code> and a monthly npm override re-audit on the 3rd at <code>17 6 3 * *</code>. If both crons share a group keyed only on <code>github.ref</code>, the 06:17 monthly run cancels a slow 06:00 daily run on the 3rd of the month. Commit <code>2ed80ca9</code> (#4380) keyed the group by schedule expression and event name:</p>

<pre><code class="language-yaml">concurrency:
  group: scheduled-security-audit-\${{ github.event.schedule || github.event_name }}-\${{ github.ref }}
  cancel-in-progress: true</code></pre>

<p>With that key, a second daily run supersedes a stuck daily run, a monthly run stays isolated from the daily run, and a manual <code>workflow_dispatch</code> stays isolated from both crons.</p>

<h2>Zero-runner closed-PR cancellation workflows</h2>
<p>A workflow's concurrency group cancels an older run when a newer commit arrives on the same pull request, yet closing or merging a pull request does not fire <code>synchronize</code>. Left alone, the pull request's Playwright shards, CodeQL matrix, and CDISC CORE checks keep burning runners after the branch is dead.</p>
<p>The fix takes advantage of when GitHub evaluates workflow-level <code>concurrency</code>: cancellation happens as soon as the run is created, before any job requests a runner. By creating a companion workflow triggered on <code>pull_request: types: [closed]</code> that joins the exact same concurrency group with <code>cancel-in-progress: true</code>, <code>permissions: {}</code>, and a single job gated with <code>if: false</code>, the companion cancels the stale run and finishes as skipped with zero runner minutes consumed:</p>

<pre><code class="language-yaml">name: Cancel Closed PR Study Data CORE

on:
  pull_request:
    types: [closed]

concurrency:
  group: study-data-core-\${{ github.event.pull_request.number }}
  cancel-in-progress: true

permissions: {}

jobs:
  cancel-superseded-study-data-core:
    name: Cancel Study Data CORE for closed PR
    if: false
    runs-on: ubuntu-slim
    timeout-minutes: 1
    steps:
      - name: Report
        run: echo "Skipped by design; the concurrency group above does the cancelling."</code></pre>

<p>Three heavy workflows now have matching zero-runner cancellers:</p>
<ul>
  <li><code>.github/workflows/cancel-closed-pr-ci.yml</code> targets <code>branches: ["main"]</code> and joins <code>ci-CI Pipeline-\${{ github.event.pull_request.number }}</code>.</li>
  <li><code>.github/workflows/cancel-closed-pr-codeql.yml</code> (commit <code>be3f74bd</code>, #4373) targets <code>branches: ["main"]</code> and joins <code>codeql-CodeQL-\${{ github.event.pull_request.number }}</code>.</li>
  <li><code>.github/workflows/cancel-closed-pr-study-data-core.yml</code> (commit <code>d8104a40</code>, #4375) omits the branch filter to match <code>study-data-core.yml</code> and joins <code>study-data-core-\${{ github.event.pull_request.number }}</code> on <code>ubuntu-slim</code>.</li>
</ul>
<p>Because the canceller relies on an exact string match with the target workflow's <code>name:</code> and <code>concurrency.group</code>, a silent rename would break cleanup. <code>__tests__/ci-cancel-closed-pr.test.ts</code> parses each pair of workflow files and asserts that the group templates match, <code>cancel-in-progress: true</code> is set, <code>permissions: {}</code> holds zero scopes, and the canceller declares exactly one job skipped with <code>if: false</code>.</p>

<h2>Fail-closed merge-gate and the skip-is-a-pass hazard</h2>
<p>Aggressive cancellation interacts subtly with required status checks. In this repository, branch ruleset <code>main v2</code> requires a single summary check from <code>ci.yml</code>: <code>Merge Gate (Required Checks Summary)</code>, backed by the <code>merge-gate</code> job. As documented in <code>docs/how-to/monitor-github-actions-minutes.md</code>, requiring conditional browser jobs directly does not work because GitHub treats a <code>skipped</code> conclusion as satisfied when evaluating required status checks.</p>
<p>That skip-is-a-pass behavior also ruled out an earlier event carve-out on <code>merge-gate</code> itself (<code>if: always() &amp;&amp; github.event_name != 'workflow_dispatch'</code>). If <code>merge-gate</code> skips on an unsupported trigger, it posts a <code>skipped</code> conclusion, which satisfies a required-check rule in any head-commit evaluation path. Instead, <code>merge-gate</code> runs <code>node scripts/ci-run-policy.mjs --merge-gate</code> with no event carve-out and fails closed on any event other than <code>pull_request</code> and <code>push</code>.</p>
<p>Using bare <code>if: always()</code> had one remaining cost: when a newer commit or a closed-PR canceller cancelled an in-flight workflow run, <code>always()</code> still scheduled <code>merge-gate</code> on a fresh runner just to report failure for a superseded commit. Following the <a href="https://docs.github.com/en/actions/reference/workflows-and-actions/expressions">GitHub Docs expressions reference</a>, commit <code>bbcfc18b</code> (#4379) changed the condition to <code>always() &amp;&amp; !cancelled()</code>:</p>

<pre><code class="language-yaml">  merge-gate:
    name: Merge Gate (Required Checks Summary)
    needs:
      [
        changes,
        docs-gate,
        static-gate,
        unit-gate,
        unit-coverage,
        mutation-gate,
        security-gate,
        build,
        heavy-gate,
        bench-gate,
        heavy-gate-report,
        device-gate,
      ]
    if: \${{ always() &amp;&amp; !cancelled() }}
    runs-on: ubuntu-slim
    timeout-minutes: 5
    permissions:
      contents: read</code></pre>

<p>If <code>static-gate</code> or a Playwright shard fails, the workflow run is not cancelled, so <code>always() &amp;&amp; !cancelled()</code> evaluates to <code>true</code> and <code>merge-gate</code> runs and fails closed. If the workflow run itself is cancelled by a superseding push or a closed pull request, <code>!cancelled()</code> evaluates to <code>false</code> and <code>merge-gate</code> exits without allocating a runner.</p>

<h2>Migrating CodeQL from Default Setup to Advanced Setup</h2>
<p>GitHub's CodeQL Default Setup (<code>dynamic/github-code-scanning/codeql</code>) lives outside the repository. That convenience comes with three blind spots for runner budgets: you cannot attach a YAML <code>concurrency</code> group, you cannot skip docs-only pull requests with <code>paths-ignore</code>, and you cannot pair it with a closed-PR canceller.</p>
<p>Commit <code>be3f74bd</code> (#4373) replaced Default Setup with an explicit Advanced Setup workflow at <code>.github/workflows/codeql.yml</code>, following the <a href="https://docs.github.com/en/code-security/how-tos/find-and-fix-code-vulnerabilities/configure-code-scanning/configuring-advanced-setup-for-code-scanning">GitHub Docs guide to CodeQL Advanced Setup</a>:</p>

<pre><code class="language-yaml">on:
  push:
    branches: ["main"]
  pull_request:
    branches: ["main"]
    paths-ignore:
      - "docs/**"
      - "adr/**"
      - "**/*.md"
      - ".github/ISSUE_TEMPLATE/**"
      - ".agents/**"
      - ".claude/**"
  schedule:
    - cron: "27 4 * * 1"
  workflow_dispatch:

concurrency:
  group: codeql-\${{ github.workflow }}-\${{ github.event.pull_request.number || github.ref }}
  cancel-in-progress: true

permissions: {}

jobs:
  analyze:
    name: Analyze (\${{ matrix.language }})
    runs-on: ubuntu-latest
    timeout-minutes: 45
    permissions:
      actions: read
      contents: read
      security-events: write
    strategy:
      fail-fast: false
      matrix:
        language:
          - javascript-typescript
          - actions
    steps:
      - name: Checkout repository
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - name: Initialize CodeQL
        uses: github/codeql-action/init@536ab0cf61cdc964bbc218ac93b5274e7c297b2c # v4.39.7
        with:
          languages: \${{ matrix.language }}
          build-mode: none
      - name: Perform CodeQL Analysis
        uses: github/codeql-action/analyze@536ab0cf61cdc964bbc218ac93b5274e7c297b2c # v4.39.7
        with:
          category: "/language:\${{ matrix.language }}"</code></pre>

<p>Using <code>build-mode: none</code> skips a redundant application build during static analysis for <code>javascript-typescript</code> and <code>actions</code>. Bounding the job with <code>timeout-minutes: 45</code> caps any stalled database extraction, <code>paths-ignore</code> keeps documentation and skill edits off the analysis queue, and the workflow concurrency group lets <code>cancel-closed-pr-codeql.yml</code> cancel stale PR scans immediately.</p>
<p>There is one operational guardrail that lives outside git, recorded in <code>docs/how-to/monitor-github-actions-minutes.md</code>: CodeQL Default Setup must stay disabled under repository Code Scanning settings before <code>codeql.yml</code> runs on <code>main</code>. If Default Setup and Advanced Setup run together, GitHub Code Scanning rejects the duplicate SARIF upload.</p>

<h2>Enforcing concurrency and timeout-minutes across all 16 workflows</h2>
<p>According to the <a href="https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax">GitHub Actions workflow syntax reference</a>, any job that omits <code>timeout-minutes</code> inherits the default cap of 360 minutes. One hung test or stalled network call on a single job can hold a runner for six hours.</p>
<p>Writing timeout bounds into <code>ci.yml</code> alone leaves the other fifteen workflows unprotected whenever a coding agent adds a new scheduled check or maintenance script. Commit <code>2bf8dd46</code> (#4374) extended <code>__tests__/ci-execution-policy.test.ts</code> so Vitest checks every <code>.yml</code> file under <code>.github/workflows/</code> on every pull request:</p>

<pre><code class="language-typescript">it("declares a positive timeout-minutes on every non-reusable job across all workflow files", () =&gt; {
  expect(workflowFiles.length).toBeGreaterThanOrEqual(13);
  for (const file of workflowFiles) {
    const text = fs.readFileSync(path.join(workflowsDir, file), "utf8");
    const { jobsSectionStart: sectionStart, jobs } = parseWorkflowJobs(text);
    expect(sectionStart, \`\${file} missing jobs: section\`).toBeGreaterThan(-1);
    expect(jobs.length, \`\${file} has no jobs\`).toBeGreaterThan(0);

    for (const { name, block } of jobs) {
      if (field(block, "uses")) {
        continue;
      }
      const rawTimeout = field(block, "timeout-minutes");
      const cleaned = rawTimeout?.replace(/\\s*#.*\$/, "").trim();
      const value = Number(cleaned);
      expect(
        Number.isFinite(value) &amp;&amp; value &gt; 0,
        \`\${file}:\${name} must declare a positive numeric timeout-minutes\`
      ).toBe(true);
    }
  }
});</code></pre>

<p>The same file asserts three companion invariants: <code>merge-gate</code> must carry <code>if: \${{ always() &amp;&amp; !cancelled() }}</code>, <code>ci.yml</code> must set <code>cancel-in-progress: true</code> with the per-run <code>dispatch-&lt;run_id&gt;</code> isolation expression, and all 16 workflow files under <code>.github/workflows/</code> must declare a <code>concurrency:</code> block with an explicit <code>group:</code>.</p>

<h2>Trade-offs and operational limits</h2>
<p>None of this is free to maintain. Splitting cancellation across companion workflows means every new heavy pull-request workflow needs a matching closed-PR canceller and a test entry in <code>__tests__/ci-cancel-closed-pr.test.ts</code>, or renaming a workflow's <code>name:</code> field will silently break cancellation. Moving CodeQL into git gives us concurrency and path filters, while adding a repository setting dependency (keeping Default Setup off) that a unit test cannot read offline.</p>
<p>The timeout bounds themselves (from 1 minute on cancellers and 5 minutes on <code>merge-gate</code> up to 45 minutes on CodeQL and <code>device-gate</code> shards) are upper bounds, not measured runtimes. They stop a hung process from burning six hours, and they still need periodic review against actual run durations so the caps stay tight without causing false timeouts. Even with those caveats, turning concurrency algebra, closed-PR cleanup, and timeout bounds into Vitest assertions means a coding agent cannot open a pull request with an unbounded job or an unguarded merge gate without tripping a local test in seconds.</p>
`.trim(),
};
