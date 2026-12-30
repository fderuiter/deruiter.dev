import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-30",
  slug: "bounding-github-actions-runner-budgets-for-coding-agents",
  title:
    "Bounding GitHub Actions Runner Budgets for High-Velocity Coding Agents",
  dek: "How event-aware concurrency groups, zero-runner closed-PR cancellation workflows, a fail-closed merge gate, CodeQL Advanced Setup, and unit-tested timeout policies stop coding agents from exhausting CI capacity.",
  pillar: "agent-first-dx",
  tags: "agents, ci, github-actions, concurrency, codeql, runner-budget, developer-experience",
  published: true,
  reading_time_minutes: 7,
  hero_image_url: null,
  created_at: new Date("2026-12-17T23:00:00.000Z"),
  updated_at: new Date("2026-12-30T17:50:00.000Z"),
  body: `
<p>Fourteen merges to the main branch in a single busy day once exhausted this repository's entire 2,000-minute monthly private GitHub Actions allowance. At the time, workflow cancellation applied only to pull requests, so fourteen consecutive main-branch pushes queued fourteen full test runs back to back. Two weeks later, a snapshot of the queue showed 32 out of 45 running or pending workflow runs belonged to pull requests that were already closed or merged.</p>

<p>Making the repository public later made standard hosted minutes free, yet unbounded CI workflows still hurt every day. Stale runs clog the shared runner concurrency pool, inflate pull-request turnaround times, and leave coding agents waiting behind builds for commits nobody cares about anymore. Earlier posts in this pillar covered <a href="/blog/what-agent-first-tooling-actually-requires">turning repository conventions into executable checks</a>, <a href="/blog/four-lanes-one-merge-slot">serializing merges across parallel agent lanes</a>, and <a href="/blog/supply-chain-ci-for-coding-agents">supply-chain CI controls for coding agents</a>. Bounding runner budgets across all sixteen workflows required five complementary mechanisms enforced by fast local policy tests.</p>

<h2>Event-aware concurrency group algebra across four triggers</h2>

<p>As documented in the <a href="https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency">GitHub Docs guide to workflow concurrency</a>, each concurrency group permits at most one running workflow and one pending workflow at a time. Choosing a sloppy group key either allows stale builds to pile up or causes unrelated triggers to cancel each other mid-flight.</p>

<p>Untangling concurrency on the primary CI pipeline meant fixing three separate event collisions:</p>

<ul>
  <li>Noisy pull-request label events previously triggered the main workflow, so applying a triage label could interrupt an active test run or spawn a wasted skipped run. Restricting pull-request triggers strictly to opened, synchronize, reopened, and ready-for-review events removed label churn entirely.</li>
  <li>Accumulating main-branch pushes kept older builds alive long after newer commits landed. Enabling unconditional in-progress cancellation on main pushes ensures only the newest commit on the default branch keeps consuming runners, which stays safe because build and dependency caches are keyed by commit and lockfile content.</li>
  <li>Manual workflow dispatches targeting the default branch resolve to the exact same branch ref as a push to main. Sharing a group key meant launching an on-demand 70-minute cross-device matrix cancelled an active main-branch build, and the very next merge cancelled the manual matrix. Routing manual dispatches into their own per-run concurrency group keyed by the unique run identifier isolates them completely from push traffic.</li>
</ul>

<p>Scheduled security workflows hide a fourth collision hazard whenever one file defines multiple cron schedules. A daily vulnerability scan at 06:00 UTC and a monthly dependency override audit at 06:17 UTC on the third of the month will collide if both share a group keyed only on the branch reference: the monthly job cancels a slow daily run before it finishes. Keying scheduled concurrency groups by both the active cron expression and the event name guarantees that a second daily run supersedes a stuck daily run while keeping monthly audits and manual dispatches isolated.</p>

<h2>Zero-runner closed-PR cancellation workflows</h2>

<p>A workflow's concurrency group automatically cancels an older run when a new commit pushes to the same pull request. Closing or merging a pull request does not fire a synchronize event, so heavy browser test shards, static security scans, and standards validation suites keep burning runner capacity long after the branch is dead.</p>

<p>The clean solution exploits the exact moment GitHub evaluates workflow-level concurrency: cancellation triggers as soon as the new run is created, before any job requests a virtual machine. Pairing each heavy pull-request workflow with a tiny companion workflow triggered on pull-request closure solves the leak with zero compute cost. The companion joins the exact same concurrency group key with in-progress cancellation enabled, declares empty token permissions, and defines a single job gated to never execute. The instant a pull request closes or merges, the companion cancels the stale run and finishes as skipped without allocating a runner for a single second.</p>

<p>Three expensive pull-request pipelines use this pattern: the main CI pipeline, CodeQL static analysis, and the clinical standards validation suite. Because the trick depends on an exact string match between the target workflow's name and concurrency group template and its companion canceller, a casual rename would silently break cleanup. An automated policy test parses every paired workflow file and asserts matching group keys, enabled cancellation, empty permissions, and a single unconditionally skipped job.</p>

<h2>Fail-closed merge gates and the skip-is-a-pass hazard</h2>

<p>Aggressive cancellation interacts subtly with branch protection rules. On this repository, branch rules require a single summary status check backed by a dedicated merge-gate job rather than requiring dozens of conditional path-filtered jobs directly. Requiring conditional browser or clinical jobs directly fails in practice because GitHub treats a skipped conclusion as satisfied when evaluating required status checks.</p>

<p>That same skip-is-a-pass rule also forbids adding an event carve-out condition to the merge-gate job itself. If the summary gate skips on an unexpected trigger, it reports a skipped conclusion, which satisfies the branch rule instead of blocking. Instead, the merge gate evaluates every upstream job result inside a fail-closed policy script that accepts only pull-request and push events and exits non-zero on any missing or failed required gate.</p>

<p>Running the merge gate unconditionally on every completion left one last runner leak: whenever a newer commit or a closed-PR canceller cancelled an in-flight pull request, an unconditional gate still spun up a fresh runner just to report failure for a superseded commit. Following the <a href="https://docs.github.com/en/actions/reference/workflows-and-actions/expressions">GitHub Docs expressions reference</a>, guarding the merge gate so it runs always unless the workflow itself was cancelled solves both halves of the problem. Genuine test or lint failures are not cancellations, so the gate runs and fails closed. Superseded commits and closed pull requests are cancellations, so the gate exits immediately without booting a runner.</p>

<h2>Migrating CodeQL from Default Setup to Advanced Setup</h2>

<p>GitHub's platform-managed CodeQL Default Setup is convenient to toggle on, yet living outside git creates three blind spots for runner budgets: you cannot attach a workflow concurrency group, you cannot skip documentation-only pull requests with path filters, and you cannot pair it with a closed-PR canceller.</p>

<p>Migrating to an explicit workflow file following the <a href="https://docs.github.com/en/code-security/how-tos/find-and-fix-code-vulnerabilities/configure-code-scanning/configuring-advanced-setup-for-code-scanning">GitHub Docs guide to CodeQL Advanced Setup</a> brings static security analysis under the exact same budget controls as the rest of CI. Running JavaScript, TypeScript, and GitHub Actions analysis in no-build mode avoids duplicating an expensive application build inside the scanner. Ignoring documentation, architecture decision records, Markdown files, and agent instruction directories keeps prose edits off the security queue. Bounding analysis jobs with a 45-minute timeout caps stalled database extractions, and sharing a predictable concurrency group lets the closed-PR companion cancel dead scans immediately.</p>

<p>One operational invariant still lives outside version control: repository Code Scanning settings must keep Default Setup disabled before the Advanced Setup workflow runs on the main branch. Leaving both active causes GitHub Code Scanning to reject duplicate SARIF uploads.</p>

<h2>Enforcing explicit timeouts and concurrency across every workflow</h2>

<p>According to the <a href="https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax">GitHub Actions workflow syntax reference</a>, any job that omits an explicit timeout inherits a default ceiling of 360 minutes. A single hung test process or stalled HTTP call can lock a runner for six full hours.</p>

<p>Hardening the main CI file alone leaves scheduled maintenance jobs, release workflows, and audit scripts unprotected whenever a coding agent adds a new automation file. Encoding workflow execution policy inside fast local unit tests closes that gap permanently. On every pull request, the test suite parses every workflow file in the repository and asserts four invariants: every non-reusable job declares a positive numeric timeout, every workflow declares an explicit concurrency group, the main pipeline keeps in-progress cancellation and per-run manual dispatch isolation intact, and the merge gate preserves its always-and-not-cancelled condition.</p>

<h2>Operational trade-offs and maintenance limits</h2>

<p>None of these guardrails is completely free. Splitting closed-PR cancellation into companion workflows means every new heavy pull-request pipeline needs a matching canceller and a policy test entry, otherwise a workflow rename breaks cleanup silently. Moving CodeQL into git enables concurrency and path filtering while introducing a repository setting dependency that offline unit tests cannot inspect. Timeout ceilings (ranging from one minute on cancellers and five minutes on the merge gate up to 45 minutes on CodeQL and multi-device shards) are safety caps rather than measured runtimes, so they still need occasional tuning as suites grow.</p>

<p>Even with those caveats, turning concurrency algebra, closed-PR cleanup, and timeout ceilings into fast executable tests changes how coding agents interact with CI. An agent cannot open a pull request with an unbounded six-hour job or an unguarded merge gate without tripping a local check in seconds. For related agent-first CI architecture notes, read <a href="/blog/supply-chain-ci-for-coding-agents">Supply-Chain CI Controls for Coding Agents</a>, <a href="/blog/client-bundle-isolation-build-memory-and-staged-test-guards">Client Bundle Isolation, Build Memory, and Staged Test Guards</a>, and <a href="/blog/isolating-github-actions-bot-pr-jobs-and-step-scoped-secrets">Isolating GitHub Actions Bot PR Jobs and Step-Scoped Secrets</a>.</p>
`.trim(),
};
