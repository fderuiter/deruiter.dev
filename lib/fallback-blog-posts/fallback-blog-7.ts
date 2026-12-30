import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-7",
  slug: "what-agent-first-tooling-actually-requires",
  title:
    "What Agent-First Tooling Actually Requires: Wired Guardrails, Executable Errors, and Safe Test Scoping",
  dek: "Why written repository conventions fail coding agents, how to verify that every guardrail is genuinely wired into hooks and CI, and why scoped test runners need explicit blind-spot overrides.",
  pillar: "agent-first-dx",
  tags: "coding-agents, developer-experience, tooling, ci, conventions, guardrails, static-analysis",
  published: true,
  reading_time_minutes: 6,
  hero_image_url: null,
  created_at: new Date("2026-09-19T00:00:00.000Z"),
  updated_at: new Date("2026-12-29T22:15:00.000Z"),
  body: `
<p>Most repositories that describe themselves as ready for coding agents have written down their conventions in Markdown files and wired almost none of them into executable checks. A coding agent reads the written rule, assumes the repository enforces it, and builds on top of that assumption until a silent gap ships to production. Real agent-first tooling requires three structural properties: every rule is provably wired into hooks or CI, every failure message prints the exact command that fixes the problem, and every scoped test optimization declares the files it is never allowed to skip.</p>

<p>Long-tenured human engineers survive loose conventions through tribal memory. They know which rules CI actually rejects, which warnings everyone ignores, and which scripts break quietly when refactored. Coding agents have only the artifacts in front of them, which exposes every gap between what a repository claims to enforce and what it actually executes.</p>

<h2>The three states of a repository convention</h2>

<p>Every engineering rule in a codebase lives in one of three states: written down in documentation, implemented in a helper or script, or actively enforced on commits, pushes, and pull requests. Teams routinely confuse the first two states with the third.</p>

<p>I hit this exact failure mode on a branch-naming rule in my own workspace. The convention was documented clearly in contributor guides. A dedicated validator existed to parse branch names and reject invalid prefixes. A unit test exercised that validator against valid and invalid strings and passed on every single run. Yet nothing in the git hooks or CI workflow ever invoked the validator. The rule was written, implemented, and unit-tested, while remaining completely unenforced for months.</p>

<p>For coding agents, that kind of gap is much sharper than it is for humans. When a coding agent sees both documentation and passing unit tests for a convention, it treats the invariant as guaranteed by the platform. If the control fails open silently, the agent has no social intuition telling it to double-check whether the hook is really connected.</p>

<h2>Verifying that guardrails are wired, in addition to testing their logic</h2>

<p>Standard testing advice encourages testing behavior through public interfaces rather than inspecting how pieces are wired together. For repository guardrails, you need both. A unit test proving that a branch validator rejects a malformed string confirms the parsing logic is accurate, while telling you nothing about whether any hook or workflow calls it.</p>

<p>A wiring test closes that loop by asserting structural facts about the repository itself: checking that the pre-push hook invokes the branch validator, that the CI workflow runs the required security and prose gates, and that removing a hook line immediately turns the test red. Structural assertions feel blunt compared to pure unit tests, and that bluntness is their value. They assert a property of the delivery system rather than an isolated function, and the delivery system is where controls quietly disconnect during refactors.</p>

<p>A quick way to audit any guardrail is to disable it temporarily on a local branch and run your test suite. If every test still passes while the guardrail is disconnected, you have a unit-tested utility sitting beside an unprotected workflow.</p>

<h2>Why failure messages must name the exact remediation command</h2>

<p>When an automated gate fails during an agent-assisted session, the error text printed to standard output is the entire user interface. A coding agent reads that message literally and acts on it immediately. Vague error copy forces the agent into a multi-step guessing loop, searching docs, reading package scripts, and burning tokens trying to infer how the repository wants a problem repaired.</p>

<p>Compare two failure outputs for drifted generated documentation. A message that simply says documentation is out of sync sends the agent hunting across configuration files and scripts to discover which generator owns which artifact. A message that states which contract drifted and prints the exact local repair command lets the agent resolve the issue in a single step and re-run verification.</p>

<p>In almost every codebase I have audited, the repair script already exists. Teams just forget to print its invocation at the point of failure. Naming the exact fix command inside every linter, schema check, and drift detector pays back immediately on every subsequent pull request, whether the author is a coding agent or a human contributor working late.</p>

<h2>Import-graph test scoping has a dangerous blind spot</h2>

<p>Running only the tests related to changed files is a sensible way to keep pre-commit checks fast. The catch is that most test runners compute relatedness by walking static module imports. That graph covers application source files well, while missing anything that nothing imports directly.</p>

<p>Build scripts, environment loaders, database seeders, workflow files, and configuration templates often sit completely outside the application import graph. When a change touches one of those files, a naive related-test runner finds zero dependent modules, runs zero tests, and exits cleanly with a green checkmark. In this repository, that exact blind spot once allowed a change to slip past local hooks and print a live credential value during test output. The hook behaved exactly according to its import-graph rules, and the rules were incomplete.</p>

<p>Scoped testing is still worth keeping, provided you treat scope selection as a correctness boundary rather than a pure speed trick. Maintain an explicit list of high-impact paths, such as build scripts, configuration files, schema definitions, and shared tooling, that automatically widen the run to targeted integration or contract tests regardless of what the import graph reports.</p>

<h2>A practical checklist for agent-ready repositories</h2>

<p>Before assuming a codebase is safe for frequent pull requests from coding agents, walk through five concrete checks:</p>

<ul>
  <li>Pair every documented convention with the exact hook or CI job that enforces it, and demote anything unenforced to a clearly labeled guideline until it is wired.</li>
  <li>Add a structural wiring test for every critical guardrail, and prove the test catches regressions by temporarily disconnecting the hook and watching it fail.</li>
  <li>Audit every custom check's failure output so it includes the exact command required to repair or inspect the violation.</li>
  <li>List every file category that your scoped pre-commit runner skips by default, and add explicit fallback triggers for scripts, schemas, and configuration files.</li>
  <li>Replace silent fallbacks with loud non-zero exits anywhere a coding agent might interpret a zero exit code as proof of correctness.</li>
</ul>

<h2>Trade-offs of strict executable guardrails</h2>

<p>Wiring every convention into hooks and CI adds real maintenance work. Structural wiring tests can break when you intentionally reorganize workflows, and overly slow pre-commit hooks tempt developers into bypassing them entirely. The balance is keeping fast, deterministic checks in local hooks while moving heavier verification to pull-request CI, and keeping every check's runtime bounded so nobody feels pushed toward skipping gates.</p>

<p>None of these practices are exclusive to coding agents. Human teams benefit from self-healing error messages and wired controls too. Coding agents simply remove the informal slack that used to hide broken guardrails, turning every unwired convention into a repeatable failure until you close the loop.</p>

<p>For the monorepo boundary design that keeps scoped checks fast and predictable, see the <a href="/case-studies/hono-kiln">Hono Kiln case study</a>. You can also read how these controls extend into multi-lane merges and CI security in <a href="/blog/four-lanes-one-merge-slot">Four Lanes, One Merge Slot</a> and <a href="/blog/supply-chain-ci-for-coding-agents">Supply-Chain CI for Coding Agents</a>.</p>
`.trim(),
};
