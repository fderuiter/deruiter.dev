import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-15",
  slug: "a-check-that-always-fails",
  title:
    "A Check That Always Fails Is Worse Than None: Auditing Redundant CI and Deployment Gates",
  dek: "How a permanently failing deployment check normalized manual overrides for twelve days, why deleting duplicate verification beats raising memory limits, and four questions to audit any quality gate.",
  pillar: "field-notes",
  tags: "deployment, vercel, ci, quality-gates, incidents, engineering-practice, reliability",
  published: true,
  reading_time_minutes: 5,
  hero_image_url: null,
  created_at: new Date("2026-10-26T12:00:00.000Z"),
  updated_at: new Date("2026-12-29T23:00:00.000Z"),
  body: `
<p>A deployment or CI check that fails on every run does more damage than having no check at all. Instead of protecting production, a permanently red gate trains operators to click past failure warnings by reflex, turning emergency overrides into routine release steps. When a gate fails consistently because it duplicates verification already enforced upstream, the right engineering fix is deleting the redundant check rather than throwing larger sandboxes at it.</p>

<p>For twelve consecutive days, every production release of this site followed the same broken routine. The build completed cleanly and marked the deployment ready, yet traffic never moved to the new version. Each release sat idle until I opened the hosting dashboard and clicked Force Promote. One deployment waited nearly an hour in ready state before I noticed. Worse than the delay was my own reaction: clicking Force Promote had quietly become just another step in releasing, no different from merging a pull request.</p>

<h2>Diagnosing a permanently failing deployment check</h2>

<p>Modern hosting platforms can hold a production deployment off live domains until configured Deployment Checks pass. In this project, two provider-side checks were active: linting and type checking, both executed inside a separate post-build sandbox.</p>

<p>The first surprise was how far the written documentation had drifted from reality. The operations runbook, the deployment guide, and the architecture notes all stated confidently that production promotion waited for the GitHub Merge Gate. That check had never actually been configured on the hosting provider. Because the documents sounded certain, nobody opened the provider's settings page to verify what was running.</p>

<p>The logs made the failure mode obvious within two minutes. Linting passed on every release. Type checking printed that generated types had finished, ran for roughly eighty seconds, and terminated with exit code 137. Eight consecutive production deployments had died in the exact same spot.</p>

<p>Exit code 137 indicates a SIGKILL from the operating system's out-of-memory killer. The post-build sandbox was executing the TypeScript compiler with a 3,584 MB heap ceiling right alongside the linter, and the combined footprint exceeded the container's physical RAM. The repository had already bumped the V8 heap ceiling twice during recent codebase growth, and a third bump would have achieved nothing. Raising a JavaScript runtime heap limit moves V8's internal cap, never the physical memory of the host container.</p>

<h2>Why deleting a redundant gate beats fixing it</h2>

<p>Once the crash was understood, three fixes looked immediately tempting: shrink the type-check scope, request a larger sandbox, or disable type checking while keeping linting. Before touching any configuration, I asked a simpler question: what defect could this post-build deployment check catch that nothing earlier in the pipeline already caught?</p>

<p>Tracing the release path gave a clear answer: nothing.</p>

<ul>
  <li>Continuous integration already ran both linting and a cold TypeScript type check on every pull request and every push to the default branch, and branch protection required that static gate to pass before merge.</li>
  <li>The production build itself already ran type checking as a dedicated phase before compiling application bundles. Any type error failed the build outright, meaning broken code could never reach the ready state where a post-build deployment check runs.</li>
</ul>

<p>The deployment check was a third identical copy of the exact same verification, running inside a sandbox too small to hold it. On the rare days it passed, it added zero new signal. On every day it failed, it eroded operator discipline by teaching the person releasing to override red lights. Removing both redundant deployment checks fixed the issue immediately: the next production deployment received live traffic 2.6 seconds after finishing its build.</p>

<h2>Why the obvious replacement gate would have failed differently</h2>

<p>Because the stale documentation had promised a Merge Gate deployment check, wiring that check up looked like the tidy way to bring reality in line with the docs. Walking through how CI actually behaves on a busy day exposed a new deadlock before it shipped.</p>

<p>To keep runner queues short, CI cancels in-progress runs on the default branch whenever a newer merge lands right behind them. A commit whose CI run was cancelled never receives a passing Merge Gate status. On any active afternoon with back-to-back merges, a deployment check waiting on that status would permanently block every commit except the final merge of the day. Instead of wiring a brittle replacement, I updated the runbook and architecture notes to state plainly what is configured on the hosting provider today, which is no redundant deployment check, and why.</p>

<h2>Four questions to audit every CI and deployment gate</h2>

<p>In <a href="/blog/the-cost-of-being-wrong-quietly">The Cost of Being Wrong Quietly</a>, I argued that a green check only counts as evidence when a red check was genuinely possible. The mirror image is equally true: a check that is always red provides zero safety and actively degrades human judgment through normalization of deviance. By the time a genuine production hazard shows up behind that same red banner, clicking Force Promote is already muscle memory.</p>

<p>Four questions now guide every audit of a CI or release gate:</p>

<ul>
  <li>What failure mode does this gate catch that no earlier step already catches? If the answer is none, the gate is pure latency, compute cost, and failure surface.</li>
  <li>When did this check last pass without an override? Any gate that has not passed cleanly in a week has stopped functioning as a control and turned into a ritual people bypass.</li>
  <li>Does the documentation match the live provider settings? Verify the dashboard directly instead of trusting a runbook written months ago.</li>
  <li>Does the failure call for more compute resources or less duplicated work? Raising memory or timeout limits makes sense when the work is unique and necessary. When you are running the third copy of the same check, deletion is the cleaner fix.</li>
</ul>

<p>An emergency override button exists for genuine exceptions, and pressing it should always feel slightly uncomfortable. The moment pressing it feels routine, stop blaming discipline and inspect the broken gate you are overriding.</p>

<p>For related operational lessons on release trains, parallel CI budgets, and executable guardrails, read <a href="/blog/merging-is-not-releasing">Merging Is Not Releasing</a>, <a href="/blog/four-lanes-one-merge-slot">Four Lanes, One Merge Slot</a>, and <a href="/blog/what-agent-first-tooling-actually-requires">What Agent-First Tooling Actually Requires</a>.</p>
`.trim(),
};
