import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-45",
  slug: "typescript-7-migration-parity-audit-and-go-memory-budgets",
  title:
    "Migrating to TypeScript 7 while keeping TypeScript 6 alive for the ecosystem",
  dek: "How I moved a 6,297-file codebase onto the TypeScript 7 Go compiler via dual-package aliasing, verified diagnostic parity across 13,810 stricter-flag errors, tuned checker concurrency to 2, and replaced V8 heap caps with a Go memory budget gate.",
  pillar: "agent-first-dx",
  tags: "typescript, typescript-7, compiler, developer-experience, performance, memory, ci, coding-agents, testing",
  published: true,
  reading_time_minutes: 10,
  hero_image_url: null,
  created_at: new Date("2026-12-19T19:00:00.000Z"),
  updated_at: new Date("2026-12-19T19:00:00.000Z"),
  body: `
<p>A two-minute cold type check quietly warps how a team works. On a 6,297-file TypeScript codebase, TypeScript 6.0.3 took 130 seconds from a cold start and peaked at 3.33 GB of resident memory. Every pre-commit hook felt heavy, CI static gates burned minutes waiting on one serial process, and coding agents running local verification loops spent more time waiting on <code>tsc</code> than editing code. Worse than the wall time was the memory ceiling: Vercel's native Typecheck deployment check kept getting killed with exit 137 on production deploys until we had to disable it and move type checking into a standalone build phase.</p>
<p>When Microsoft shipped TypeScript 7.0 on July 8, 2026 as a native Go port of the compiler (developed in <a href="https://github.com/microsoft/typescript-go">microsoft/typescript-go</a>), the headline promise of 8x to 12x speedups on full builds was tempting. Moving a real repository onto 7.0, however, turned out to involve four practical engineering problems that a quick version bump would miss: keeping TypeScript 6 alive for tools that still need the JavaScript API, proving that 7.0 catches the same errors as 6.0 instead of trusting a green build, choosing a checker concurrency count that stays fast without spiking memory, and enforcing a CI memory cap now that V8 heap flags do nothing to a Go binary.</p>
<p>This retrospective walks through the exact migration pattern we shipped on <code>deruiter.dev</code> (recorded in <code>adr/0072-typescript-7-compiler.md</code> on October 27, 2026), the numbers we measured on a 4-vCPU container, and the guardrails that keep both humans and coding agents from accidentally falling back to the old compiler.</p>

<h2>The TypeScript 7.0 JavaScript API gap and dual-package aliasing</h2>
<p>One architectural constraint shapes every TypeScript 7.0 migration today. As Microsoft explains in <a href="https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/">Announcing TypeScript 7.0</a>, the 7.0 release ships the native Go compiler and language server, while the programmatic JavaScript API is planned for TypeScript 7.1. If a tool runs <code>require("typescript")</code> against 7.0, it receives little more than a version string.</p>
<p>Before changing anything in <code>package.json</code>, I audited every tool in the repository to see which ones actually load TypeScript as a JavaScript library and which ones only parse syntax or run independently:</p>

<table>
  <thead>
    <tr>
      <th>Tool</th>
      <th>Loads the TypeScript JS API</th>
      <th>Notes</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>typescript-eslint</code> (via <code>eslint-config-next</code>)</td>
      <td>Yes</td>
      <td>Peer dependency range stops below 6.1 and needs the 6.0 library API.</td>
    </tr>
    <tr>
      <td>TypeDoc (<code>npm run compile-docs</code>)</td>
      <td>Yes</td>
      <td>Walks the TypeScript program graph directly to emit API reference docs.</td>
    </tr>
    <tr>
      <td>Next.js (<code>next typegen</code>, <code>next build</code> setup)</td>
      <td>Yes</td>
      <td>Imports TypeScript to generate route types and inspect configuration.</td>
    </tr>
    <tr>
      <td><code>dependency-cruiser</code> (<code>npm run lint:boundaries</code>)</td>
      <td>Yes</td>
      <td>Loads TypeScript to parse module specifiers and path aliases.</td>
    </tr>
    <tr>
      <td>VS Code built-in TypeScript and Next.js plugin</td>
      <td>Yes</td>
      <td>Requires <code>tsserver.js</code> for fallback editing and tsserver plugins.</td>
    </tr>
    <tr>
      <td><code>tsx</code>, Vitest, Stryker, Prisma</td>
      <td>No</td>
      <td>Use esbuild, oxc, Babel, or standalone engines rather than the TS API.</td>
    </tr>
  </tbody>
</table>

<p>Because linting, documentation generation, Next.js route typegen, and architecture boundary checks all still depend on the 6.0 API, replacing <code>typescript</code> directly with <code>^7.0.2</code> breaks half the toolchain immediately. The clean workaround recommended in Microsoft's 7.0 announcement is side-by-side npm aliasing in <code>package.json</code>:</p>

<pre><code class="language-json">{
  "devDependencies": {
    "@typescript/native": "npm:typescript@^7.0.2",
    "typescript": "npm:@typescript/typescript6@^6.0.2"
  }
}</code></pre>

<p>Under this layout, <code>@typescript/typescript6</code> re-exports a real TypeScript 6 installation (hoisted by npm to <code>node_modules/@typescript/old</code>), so every package that calls <code>require("typescript")</code> or imports from <code>typescript</code> keeps working without patches or peer-dependency overrides. Meanwhile, the native Go compiler sits right beside it under <code>node_modules/@typescript/native</code>.</p>

<h3>Why npx tsc silently runs TypeScript 6</h3>
<p>The first trap with dual-package aliasing shows up the moment someone types <code>npx tsc --noEmit</code> in a terminal. Both <code>@typescript/native</code> and <code>typescript</code> declare a <code>tsc</code> binary, and npm links <code>node_modules/.bin/tsc</code> to the <code>typescript</code> package, which is still TypeScript 6. Running a bare <code>tsc</code> or <code>npx tsc</code> therefore checks the codebase with the old compiler and takes over two minutes while making you wonder why nothing got faster.</p>
<p>The fix is boring and explicit: never call a bare <code>tsc</code> in scripts, hooks, or CI. Every script invokes the TypeScript 7 entry point by its direct path inside <code>node_modules</code>:</p>

<pre><code class="language-json">{
  "scripts": {
    "dev": "concurrently -n \"turbo,tsc\" -c \"cyan,magenta\" \"next dev --turbo\" \"node node_modules/@typescript/native/bin/tsc --noEmit --watch --checkers 2\"",
    "typecheck": "next typegen &amp;&amp; node node_modules/@typescript/native/bin/tsc --noEmit --checkers 2",
    "typecheck:budget": "next typegen &amp;&amp; tsx scripts/typecheck-budget.ts"
  }
}</code></pre>

<p>Notice that <code>npm run typecheck</code> still runs <code>next typegen</code> first so the Go compiler checks the generated App Router route types before validating the rest of the workspace. Keeping <code>npx tsc6</code> around is also genuinely useful when you want to compare an unfamiliar diagnostic against TypeScript 6 on the spot, as we documented in <code>docs/how-to/type-check-the-project.md</code>.</p>

<h3>Editor ergonomics and the tsserver fallback trade-off</h3>
<p>CLI speed helps CI and pre-commit hooks, yet engineers spend most of their day inside an editor. We added <code>TypeScriptTeam.native-preview</code> to <code>.vscode/extensions.json</code> so VS Code prompts contributors to enable the TypeScript 7 language server, matching editor diagnostics to <code>npm run typecheck</code>.</p>
<p>There is one honest trade-off in the editor today. The TypeScript 7.0 language server does not run legacy <code>tsserver</code> plugins yet, which means Next.js language service hints (such as warnings around <code>"use client"</code> boundaries) disappear while the 7.0 language server is active. If someone wants those hints back temporarily, they can run "Disable TypeScript 7 Language Server" from the VS Code command palette and fall back to TypeScript 6.</p>
<p>That fallback had a subtle bug on the first try. The compatibility wrapper <code>@typescript/typescript6</code> does not ship its own <code>tsserver.js</code>, so pointing VS Code at <code>node_modules/typescript/lib</code> fails to start the fallback server. Pointing <code>typescript.tsdk</code> in <code>.vscode/settings.json</code> directly at the hoisted 6.0 copy solves it:</p>

<pre><code class="language-json">{
  "typescript.tsdk": "node_modules/@typescript/old/lib",
  "typescript.enablePromptUseWorkspaceTsdk": true
}</code></pre>

<h3>Enforcing the toolchain layout with policy tests</h3>
<p>Dual-package setups are fragile if they rely on tribal knowledge. A developer or coding agent cleaning up <code>package.json</code> might simplify <code>node node_modules/@typescript/native/bin/tsc</code> back to <code>tsc --noEmit</code>, or bump <code>typescript</code> to <code>^7.0.2</code> and break ESLint and TypeDoc in one commit.</p>
<p>To prevent quiet regressions, <code>__tests__/ci-toolchain-pinning.test.ts</code> encodes five invariants as fast unit tests:</p>
<ul>
  <li><code>package.json</code> must pin <code>@typescript/native</code> to <code>^7.x</code> and <code>typescript</code> to <code>npm:@typescript/typescript6@^6.x</code>.</li>
  <li>The <code>typecheck</code> script must stay pinned to <code>next typegen &amp;&amp; node node_modules/@typescript/native/bin/tsc --noEmit --checkers 2</code>, and the CI workflow's Type Check step must call <code>npm run typecheck</code> instead of a bare <code>tsc</code>.</li>
  <li>No script anywhere in <code>package.json</code> may invoke a bare <code>tsc</code> binary.</li>
  <li><code>.vscode/settings.json</code> must point <code>typescript.tsdk</code> to <code>node_modules/@typescript/old/lib</code>, and <code>tsserver.js</code> must actually exist at that path on disk.</li>
  <li><code>npm run typecheck:budget</code> must run through <code>scripts/typecheck-budget.ts</code> with <code>--incremental false</code>, <code>--extendedDiagnostics</code>, and <code>--checkers 2</code>.</li>
</ul>
<p>Checking these rules in Vitest takes a few milliseconds and gives immediate, specific failure messages before a broken toolchain change ever reaches CI.</p>

<h2>Measured benchmarks and why two checkers beat four</h2>
<p>Before settling on flags, I benchmarked cold whole-program runs (<code>--incremental false</code>) on 6,297 files at commit <code>0545d221</code> inside a single 4-vCPU, 15 GB cloud container on October 27, 2026. Rather than accepting the default of 4 concurrent type checkers, I tested 1, 2, and 4 checkers side by side against TypeScript 6.0.3:</p>

<table>
  <thead>
    <tr>
      <th>Compiler run</th>
      <th>Cold wall time</th>
      <th>Peak RSS</th>
      <th>Compiler "Memory used"</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>TypeScript 6.0.3</td>
      <td>130 s</td>
      <td>3.33 GB</td>
      <td>3.13 GB</td>
    </tr>
    <tr>
      <td>TypeScript 7.0.2 (<code>--checkers 4</code>)</td>
      <td>26 to 30 s</td>
      <td>3.81 to 3.88 GB</td>
      <td>2.95 to 2.98 GB</td>
    </tr>
    <tr>
      <td>TypeScript 7.0.2 (<code>--checkers 2</code>)</td>
      <td>24 to 28 s</td>
      <td>3.03 GB</td>
      <td>2.42 to 2.45 GB</td>
    </tr>
    <tr>
      <td>TypeScript 7.0.2 (<code>--checkers 1</code>)</td>
      <td>32 to 42 s</td>
      <td>2.64 to 2.73 GB</td>
      <td>2.17 GB</td>
    </tr>
  </tbody>
</table>

<p>The result that surprised me most was <code>--checkers 2</code> beating <code>--checkers 4</code> on both speed and memory. On a 4-vCPU container, running four concurrent checkers pushed peak RSS up to 3.81 to 3.88 GB (roughly 500 MB higher than TypeScript 6.0.3) and actually ran slightly slower (26 to 30 seconds) because of memory bandwidth contention and Go garbage collection pressure across four full checker states. Dropping to <code>--checkers 2</code> brought cold wall time down to 24 to 28 seconds while cutting peak RSS to 3.03 GB and compiler "Memory used" to 2.42 to 2.45 GB, saving roughly 800 MB of peak resident memory compared to the default.</p>
<p>Warm incremental runs tell an even better story for day-to-day work. TypeScript 7.0 reads and writes <code>tsconfig.tsbuildinfo</code> just like 6.0 did, and a warm incremental check on 7.0.2 finished in 4.3 seconds. For pre-commit hooks and coding agents iterating on a feature branch, dropping a cold check from 130 seconds to around 25 seconds (and a warm check to 4.3 seconds) changes the entire rhythm of verification: running the real type checker after every small edit stops feeling like a penalty.</p>
<p>Pinning <code>--checkers 2</code> explicitly across local scripts, Husky hooks, CI, and production builds has a second benefit beyond memory headroom. Microsoft's TypeScript 7.0 announcement notes that specifying a fixed <code>--checkers</code> count helps ensure consistent results across build environments because rare edge cases can depend on checker scheduling order. Fixing the count to 2 guarantees that a 2-core Vercel container, a 4-core GitHub Actions runner, and a 12-core laptop all execute the same checker concurrency.</p>

<h2>Auditing diagnostic parity beyond a green build</h2>
<p>Both TypeScript 6.0.3 and TypeScript 7.0.2 reported zero errors on the repository's normal <code>tsconfig.json</code>. That sounds reassuring right up until you think about what a green build proves: almost nothing. A broken compiler that silently skipped half your files would also report zero errors.</p>
<p>To test whether TypeScript 7.0 actually enforced the same type rules as 6.0 across all 6,297 files, I ran both compilers against a temporary configuration that turned on six stricter flags we do not currently enable:</p>
<ul>
  <li><code>noUncheckedIndexedAccess</code></li>
  <li><code>exactOptionalPropertyTypes</code></li>
  <li><code>noUnusedLocals</code></li>
  <li><code>noUnusedParameters</code></li>
  <li><code>noImplicitReturns</code></li>
  <li><code>noPropertyAccessFromIndexSignature</code></li>
</ul>
<p>Turning on those six flags flooded the output with real diagnostics across the entire repository, giving us a dense surface area to diff. TypeScript 6.0.3 emitted 13,810 diagnostics; TypeScript 7.0.2 emitted 13,817 diagnostics. Keying every diagnostic by file path, line number, and error code produced three clean buckets:</p>

<table>
  <thead>
    <tr>
      <th>Parity category</th>
      <th>Count</th>
      <th>What actually differed</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Missed 6.0 diagnostics in 7.0</td>
      <td>0</td>
      <td>Every single diagnostic reported by TypeScript 6.0.3 also fired in 7.0.2.</td>
    </tr>
    <tr>
      <td>Column-span shifts</td>
      <td>312</td>
      <td>Same file, line, and code; 7.0 points at the unused identifier instead of the start of the import statement.</td>
    </tr>
    <tr>
      <td>Error code remappings</td>
      <td>6</td>
      <td>Lines in <code>lib/trial-and-error/internal/run.ts</code> and its test mapped TS2322 against TS2719 ("two different types with this name exist").</td>
    </tr>
    <tr>
      <td>New diagnostics in 7.0</td>
      <td>8</td>
      <td>All TS2488 catches when destructuring an indexed element made possibly <code>undefined</code> by <code>noUncheckedIndexedAccess</code>.</td>
    </tr>
  </tbody>
</table>

<p>The 8 new TS2488 errors were the most interesting finding in the audit. Under <code>noUncheckedIndexedAccess</code>, destructuring an array element such as <code>const [x, y] = shown.curve[rise]</code> in <code>lib/trial-and-error/internal/km.ts</code> can fail at runtime if the index is out of bounds and evaluates to <code>undefined</code>. TypeScript 6.0 missed those 8 non-iterable destructuring sites; TypeScript 7.0 caught all 8. Meanwhile, the 312 column shifts were strictly improvements in diagnostic precision, and the 6 TS2719 versus TS2322 differences reported the same assignment mismatch with a more specific code.</p>
<p>If you are planning a TypeScript 7 migration on your own codebase, run a stricter-flag parity diff like this before trusting the cutover. It takes a few minutes, requires no production code changes, and gives you concrete evidence instead of faith that the new compiler is checking the same program.</p>

<h2>Replacing V8 heap caps with a Go memory budget gate</h2>
<p>Solving wall time was only half of our original problem. Under TypeScript 6, our CI memory gate worked by passing <code>--max-old-space-size=3072</code> to Node. If a PR introduced a recursive conditional type or blew up generic instantiations across a shared module, V8 hit the 3,072 MB heap limit and failed the pull request before it could reach production.</p>
<p>Once the compiler is a native Go binary, Node's <code>--max-old-space-size</code> flag no longer reaches it at all. The Node wrapper script in <code>node_modules/@typescript/native/bin/tsc</code> simply spawns the Go executable, which manages its own heap through the Go runtime. Leaving the old Node heap flag in CI would have left us with a silent no-op and no warning when type-check memory crept upward.</p>
<p>Instead, we built a dedicated memory gate in <code>scripts/typecheck-budget.ts</code> that reads the compiler's own memory telemetry. As documented on the <a href="https://github.com/microsoft/TypeScript/wiki/Performance">Microsoft TypeScript Performance Wiki</a>, passing <code>--extendedDiagnostics</code> makes the compiler print phase timings along with a <code>Memory used</code> kilobyte total at the end of the run. Running with <code>--incremental false</code> is essential here, because an incremental check reuses cached state from <code>tsconfig.tsbuildinfo</code> and hides most of the real whole-program memory footprint:</p>

<pre><code class="language-ts">export const TYPECHECK_MEMORY_BUDGET_MB = 3072;

export const TSC7 = path.join(
  "node_modules",
  "@typescript",
  "native",
  "bin",
  "tsc"
);

export const TYPECHECK_BUDGET_ARGS = [
  TSC7,
  "--noEmit",
  "--incremental",
  "false",
  "--checkers",
  "2",
  "--extendedDiagnostics",
];

export function parseMemoryUsedMb(output: string): number | null {
  const match = /^Memory used:\\s+(\\d+)K\\s*$/m.exec(output);
  return match ? Math.round(Number(match[1]) / 1024) : null;
}</code></pre>

<p>The budget stays at 3,072 MB (matching the old TypeScript 6 heap ceiling) while the measured baseline on October 27, 2026 sits around 2,420 to 2,450 MB reported memory (about 2,395 MiB when converting <code>2452909K</code> by 1,024). That leaves roughly 600 MB of headroom for normal codebase growth while guaranteeing that an accidental type-level explosion fails CI immediately with a clear message pointing back to ADR 0072.</p>
<p>Parsing compiler stdout is easy to get subtly wrong if a future release changes formatting or prints a similarly named field. Four focused unit tests in <code>__tests__/typecheck-budget.test.ts</code> lock down the parser contract: converting <code>Memory used:    2452909K</code> into <code>2395</code> MB, returning <code>null</code> when the line is absent (so the gate fails closed instead of silently passing), refusing to match <code>Memory allocs:  18055633</code> as memory, and pinning <code>TYPECHECK_MEMORY_BUDGET_MB</code> to <code>3072</code>.</p>

<h3>Isolating type checking before webpack in production builds</h3>
<p>A fast, bounded type checker still causes OOM crashes if it runs at the wrong moment in a constrained build container. On an 8 GB Vercel build machine, letting Next.js run its built-in type check inside <code>next build</code> started the checker while the build process was already holding roughly 5.7 GB of webpack compilation state. Adding even 2.7 to 3.0 GB for type checking pushed total container memory past 8 GB and triggered the Linux OOM killer.</p>
<p>To keep type checking and bundling from ever overlapping in RAM, <code>next.config.ts</code> skips Next.js's in-build type check and <code>scripts/build.js</code> runs type checking as Phase 1.4 in its own standalone child process before migrations and before webpack starts:</p>

<pre><code class="language-js">await runPhase("Phase 1.4: Type Checking", () =&gt; {
  console.log("\\n--- Phase 1.4: Type Checking (Standalone Process) ---");
  fs.rmSync(path.join(buildCwd, ".next", "types"), {
    recursive: true,
    force: true,
  });
  runStep("npx", ["next", "typegen"]);
  runStep("node", [
    "node_modules/@typescript/native/bin/tsc",
    "--noEmit",
    "--checkers",
    "2",
  ]);
});</code></pre>

<p>Two small details in Phase 1.4 are worth copying if you adopt this pattern. First, deleting <code>.next/types</code> before running <code>next typegen</code> prevents stale route type files from a previous build or deleted route from breaking a fresh check. Second, invoking <code>next typegen</code> and the TypeScript 7 binary directly (rather than calling <code>npm run typecheck</code>) avoids firing npm's <code>pretypecheck</code> hook and running a duplicate <code>prisma generate</code> right after Phase 1 already generated the Prisma client. When Phase 1.4 exits, the OS reclaims the entire 3.0 GB Go process before webpack allocates a single byte.</p>

<h2>Honest trade-offs, rollback, and the exit plan for TypeScript 7.1</h2>
<p>Running two TypeScript compilers side by side is a temporary bridge, and it comes with real maintenance costs you should accept with your eyes open:</p>
<ul>
  <li>Two compiler versions live in <code>package.json</code> until TypeScript 7.1 ships its JavaScript API. Raising <code>@typescript/native</code> does not raise <code>typescript</code>, and vice versa.</li>
  <li>Contributors who disable the TypeScript 7 VS Code extension to use the Next.js language service plugin see diagnostics from TypeScript 6.0 in the editor while CI runs 7.0.</li>
  <li>Every developer and coding agent has to remember that <code>npx tsc</code> still runs TypeScript 6, which is why the policy tests in <code>__tests__/ci-toolchain-pinning.test.ts</code> and the operator note in <code>docs/how-to/type-check-the-project.md</code> matter as much as the config itself.</li>
</ul>
<p>The upside of keeping the separation clean is that rolling back is cheap. Nothing in our build, test, or lint pipeline depends on the checker being 7.0. If a TypeScript 7 compiler bug ever blocks a release or disagrees with 6.0 on production code, reverting is a two-line change in <code>package.json</code>.</p>
<p>Once TypeScript 7.1 ships its JavaScript API and <code>typescript-eslint</code>, TypeDoc, Next.js, and <code>dependency-cruiser</code> adopt it, the exit plan is just as clean: remove the <code>@typescript/native</code> alias and the <code>@typescript/typescript6</code> compatibility package, point <code>typescript</code> directly at <code>7.x</code>, delete the explicit <code>node_modules/@typescript/native/bin/tsc</code> path in scripts, and remove the <code>typescript.tsdk</code> override in <code>.vscode/settings.json</code>. Until then, side-by-side aliasing with <code>--checkers 2</code>, a stricter-flag parity audit, a <code>--extendedDiagnostics</code> memory budget, and standalone build isolation give us a four-times-faster cold check and a 4.3-second warm loop without waiting on the rest of the ecosystem to catch up.</p>
`.trim(),
};
