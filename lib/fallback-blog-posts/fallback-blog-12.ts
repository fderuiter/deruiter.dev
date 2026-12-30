import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-12",
  slug: "four-lanes-one-merge-slot",
  title:
    "Four Lanes, One Merge Slot: Coordinating Parallel Coding Agents With a Serialized Merge Queue",
  dek: "Why stacked pull requests fail under parallel coding agents, how a single merge slot eliminates rework and preserves clean git history, and why shared CI memory budgets still need protection.",
  pillar: "agent-first-dx",
  tags: "coding-agents, ci, pull-requests, merge-queue, parallel-work, git-workflow, typescript",
  published: true,
  reading_time_minutes: 6,
  hero_image_url: null,
  created_at: new Date("2026-10-25T02:00:00.000Z"),
  updated_at: new Date("2026-12-29T23:00:00.000Z"),
  body: `
<p>Running multiple coding agents in parallel across a single repository turns merge coordination into the primary bottleneck long before generation speed slows down. The reliable architecture is building in parallel across isolated branches while funneling every pull request through a single serialized merge slot into the default branch. That simple constraint eliminates stacked-branch CI blind spots, keeps git history bisectable, and prevents parallel lanes from burning time resolving the same merge conflicts twice.</p>

<p>On one busy day, 38 squash merges landed on the default branch from four parallel agent lanes working simultaneously on clinical release blockers, the clinical data platform, mobile browser game views, and CI test debt. Each lane worked through its own ordered issue queue while I prioritized scope, made product decisions, and handled the final merge actions only a human operator should trigger. That throughput did not come from faster code generation. It came from enforcing one merge rule learned during a messy evening the day before.</p>

<h2>Why stacked pull requests fail under parallel coding agents</h2>

<p>The evening before adopting the single-slot rule, I tried letting a wave of related changes land as a branch stack, where each pull request targeted the branch immediately beneath it. Stacked branches look tidy on paper when several features touch adjacent areas. In practice, they broke down immediately for four structural reasons that apply to most GitHub Actions repositories:</p>

<ul>
  <li>Continuous integration stopped running on upper branches. Most workflows trigger full verification only for pull requests targeting the default branch. A pull request targeting an intermediate feature branch ran zero required gates, creating green checkmarks that carried no verification evidence at all.</li>
  <li>Squash merges into intermediate branches produced synthetic add-versus-nothing conflicts during downstream rebases. Resolving those conflicts manually under time pressure is one of the easiest ways to drop another lane's change silently.</li>
  <li>Issue-closing keywords only resolve when a pull request merges into the repository's default branch. Completed issues stayed open across the tracker, confusing both human triage and subsequent agent queues.</li>
  <li>Commit history lost its ability to explain itself. When the stack collapsed into the default branch, a commit titled for clinical dataset exports also carried responsive game layout changes and unrelated tests. Anyone running git bisect on a layout regression weeks later would land on a commit whose message talked exclusively about clinical exports.</li>
</ul>

<p>Stacked pull requests can work when a dedicated merge-stack tool manages base retargeting and CI runs on every intermediate branch. Without that machinery, stacking trades a small amount of waiting for a large amount of silent risk and manual untangling.</p>

<h2>How a single serialized merge slot works in practice</h2>

<p>After abandoning stacks, every lane switched to one invariant: every pull request branches directly from the default branch and targets the default branch. No exceptions.</p>

<p>Each coding agent develops on its own branch and keeps its pull request in draft state while running fast local and targeted checks. Only one pull request across the entire repository may hold the active merge slot at any moment. When a lane takes the slot, it follows a strict handoff sequence:</p>

<ol>
  <li>Merge the latest default branch into the active feature branch so the diff reflects the exact integration state.</li>
  <li>Re-run fast local verification if the default branch moved since the last commit.</li>
  <li>Push the updated branch, mark the pull request ready for review so full CI runs once against the current head, and enable auto-merge only after the final commit is pushed.</li>
  <li>Release the slot once the squash merge lands, allowing the next waiting lane to advance.</li>
</ol>

<h3>Locking high-contention hub files before editing</h3>

<p>Every non-trivial web application has a small set of hub files that nearly every new feature touches: route registries, navigation lists, sitemaps, shared metadata catalogs, dependency manifests, CI workflows, and top-level documentation. If two parallel lanes edit a hub file at the same time, the second lane is guaranteed to hit a conflict when it enters the merge slot.</p>

<p>To prevent avoidable rebase loops, lanes claim a lightweight lock in a shared coordination document before editing any named hub file. Because every coding agent reads that coordination document before starting work or opening a pull request, it functions as a lightweight merge queue written in plain text. Individual pull requests wait slightly longer than they would in a free-for-all, yet total daily throughput climbs because almost no work has to be redone or re-verified.</p>

<h2>What a serialized merge queue does not protect</h2>

<p>Serializing merges protects git topology and eliminates racing conflicts, yet it does not serialize shared resource budgets. Two pull requests can each pass every gate independently against the default branch and still break the build the moment both are present together.</p>

<p>That exact failure happened midway through the 38-merge day. Two modest feature pull requests passed every check on their own, then failed together on the cold TypeScript type-check gate. By that point the workspace had grown to roughly 5,800 files. A cold type check required about 2.54 GB of live heap, sitting just under a 2,560 MB CI ceiling. Neither change was unusually heavy. Together they simply pushed the combined program across the line.</p>

<h3>Measure before raising a shared CI budget</h3>

<p>When a shared memory or bundle budget trips, the temptation is to bump the ceiling immediately or refactor whatever looks large at a glance. Measuring first prevented wasted work. Excluding test files from the primary type-check program cut peak memory from roughly 3.0 GB down to 2.0 GB. By contrast, stubbing a 7.6 MB icon declaration file down to only the 262 icons used by the application produced zero measurable improvement above normal run-to-run variance of roughly 300 MB. That single measurement saved a refactoring effort nobody needed.</p>

<p>When both the CI ceiling and the production build ceiling were eventually adjusted upward by 512 MB, the CI budget deliberately stayed 512 MB below the production limit. Keeping that safety margin ensures that future type-graph growth fails a pull request in CI long before it can stall a production deployment. The broader lesson holds for every automated constraint: memory limits, runner timeouts, and JavaScript bundle budgets are shared pools spent by all parallel lanes together, and the pull request that crosses the threshold is rarely the one that contributed most of the growth.</p>

<h2>Two operational traps to avoid with auto-merge</h2>

<p>Two smaller failure modes showed up quickly once parallel throughput accelerated, and both are easy to prevent once named.</p>

<p>First, never enable auto-merge until every commit for that pull request has been pushed. On one change, auto-merge landed the pull request cleanly the moment required checks went green, while a follow-up governance commit was still being drafted locally. Auto-merge did exactly what it was told to do, forcing the remaining work into a brand-new pull request. The fix is procedural: finish the branch completely before turning on auto-merge, or accept that anything added afterward belongs in a fresh pull request.</p>

<p>Second, treat shared type definitions and shared documentation tables as serialized resources even when they do not look like classic hub files. Marking three platform pull requests ready simultaneously when all three appended to the same shared types module and the same architecture table caused each merge to invalidate the other two. Resolving those conflicts additively, keeping both new type blocks, preserving both table rows, and regenerating derived docs, kept the merges safe. Waiting for the single merge slot would have avoided the conflict loop altogether.</p>

<h2>A practical checklist for coordinating parallel coding agents</h2>

<ul>
  <li>Develop in parallel across isolated branches, and merge into the default branch one pull request at a time.</li>
  <li>Avoid stacked pull requests unless your CI workflows execute full required checks on every intermediate base branch.</li>
  <li>Keep lane rules and hub-file locks in a short, dated coordination document that every coding agent reads before acting.</li>
  <li>Treat every CI budget, including heap memory, execution time, and bundle size, as a shared resource across lanes, and profile actual suspects before raising a limit.</li>
  <li>Wait until the final commit is pushed before enabling auto-merge, and resolve unavoidable additive conflicts without dropping adjacent work.</li>
</ul>

<p>For the per-agent guardrails that sit inside each lane, read <a href="/blog/what-agent-first-tooling-actually-requires">What Agent-First Tooling Actually Requires</a>. To see how these merge boundaries connect to CI security, runner budgets, and deployment gates, read <a href="/blog/supply-chain-ci-for-coding-agents">Supply-Chain CI Controls for Coding Agents</a>, <a href="/blog/bounding-github-actions-runner-budgets-for-coding-agents">Bounding GitHub Actions Runner Budgets for Coding Agents</a>, and <a href="/blog/a-check-that-always-fails">A Check That Always Fails Is Worse Than None</a>.</p>
`.trim(),
};
