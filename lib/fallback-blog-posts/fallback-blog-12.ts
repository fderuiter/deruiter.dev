import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-12",
  slug: "four-lanes-one-merge-slot",
  title: "Four Lanes, One Merge Slot",
  dek: "Thirty-eight pull requests reached main in one day from four parallel agent lanes. What made it work was a plain rule: only one of them merges at a time.",
  pillar: "agent-first-dx",
  tags: "agents, ci, pull-requests, merge-queue, parallel-work, typescript",
  published: true,
  reading_time_minutes: 7,
  hero_image_url: null,
  created_at: new Date("2026-10-25T02:00:00.000Z"),
  updated_at: new Date("2026-10-25T02:00:00.000Z"),
  body: `
<h2>The day in numbers</h2>
<p>On 24 October, main took 38 squash merges. They came from four lanes running in parallel: clinical release blockers, the clinical data platform, the arcade's phone work, and CI and test debt. Each lane is a coding agent working through its own queue of issues. I set the queues, make the product calls, and press the buttons only a person should press.</p>
<p>The throughput came from a rule about how their work reaches main, and the rule came from a bad evening the day before.</p>

<h2>What stacking cost</h2>
<p>That evening I let one wave of work land as a stack: each pull request based on the branch of the one below it, so they would merge in order. It looks tidy. It went badly, for reasons that are specific to this repository's setup and are probably true of yours:</p>
<ul>
  <li>Nothing above the bottom of the stack got CI. The workflow runs for pull requests into <code>main</code>. A pull request into another branch ran no gates at all, so the stack was green the way an empty test suite is green.</li>
  <li>Squash merges into intermediate branches leave add-versus-nothing conflicts that have to be resolved by hand, and every resolution is a chance to drop someone's change.</li>
  <li>Closing keywords only fire on a merge into the default branch, so issues stayed open after their work had merged.</li>
  <li>The history stopped describing itself. When the stack collapsed, the commit on main titled for Dataset-JSON, CSV and XPT exports also carried the arcade's stage-fitting layout and its tests. Anyone bisecting a layout regression later lands on a commit whose message is about clinical exports.</li>
</ul>

<h2>The rule: one slot</h2>
<p>Since then every pull request is cut from main and targets main. Work stays in draft until its quick checks pass. Only one pull request at a time may be marked ready: the one holding the slot. Whoever takes the slot merges the current main into their branch, reruns the fast checks if main moved, pushes, marks it ready and turns on auto-merge once. When it lands, the next one moves up.</p>
<p>A few files are touched by nearly every feature: the command palette, the navigation data, the sitemap, the route metadata, <code>package.json</code>, the CI workflow and the README. Those take a lock in the lane file before anyone edits them, so two lanes never find the conflict at merge time.</p>
<p>In effect it is a merge queue written in Markdown, and every agent reads it before any pull request action. Each pull request waits longer than it would in a free-for-all, but the day goes faster, because almost nothing has to be done twice.</p>

<h2>What the slot does not protect</h2>
<p>Serialising merges does not serialise <em>resources</em>. Two pull requests that day, Duck's Halloween mode and the new study data page, each passed every gate on its own and failed together. The cold type check needed about 2.54 GB of live heap, and CI's budget was 2,560 MB. Neither change was large. The program was around 5,800 files by then, and those two happened to be the pair that crossed the line.</p>
<p>Both ceilings went up by 512 MB, with the CI budget still 512 MB below the production build's, so growth still fails a pull request before it can reach a deploy. Before raising anything, the obvious suspects were measured. Leaving the tests out of the program dropped memory from about 3.0 GB to 2.0 GB. Stubbing a 7.6 MB icon declaration file down to the 262 icons actually used made no difference that rose above the run-to-run noise of about 300 MB. That second result saved a refactor nobody needed.</p>
<p>A budget gate is a shared resource. Parallel lanes spend it together, and the lane that crosses it is rarely the one that grew it most.</p>

<h2>Two smaller lessons</h2>
<p>First, push everything before you turn on auto-merge. The metric registry merged while its governance commit was still being written, because auto-merge does exactly what it says. The follow-up became its own pull request from main. Now a branch is finished before auto-merge goes on, or the next change is a fresh pull request.</p>
<p>Second, a shared types file is a serial resource too. Every platform pull request added to the same types file and the same table in the architecture decision record. One evening I marked three of them ready and turned on auto-merge for all three at once. Each merge forced the other two to merge main again and resolve the same two files. Resolving additively (keep both type blocks, keep both table rows, regenerate the docs) made it safe. Following my own rule would have made it unnecessary.</p>

<h2>What I would tell someone starting</h2>
<ul>
  <li>Build in parallel and merge one at a time. Agents in separate lanes are cheap, and merges that race cost rework.</li>
  <li>Do not stack branches unless CI runs on every base. Check that before you trust a green tick.</li>
  <li>Write the lane rules where the agents read them before acting, and keep each edit small and dated.</li>
  <li>Treat every budget CI enforces, whether memory, time or bundle size, as shared by every lane, and measure before you raise one.</li>
  <li>Name the files everyone touches, and lock them.</li>
</ul>

<p><a href="/blog/what-agent-first-tooling-actually-requires">What Agent-First Tooling Actually Requires</a> covers the guardrails each agent works inside. This post is about what happens when several of them work at once.</p>
`.trim(),
};
