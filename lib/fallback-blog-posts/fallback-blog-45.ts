import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-45",
  slug: "typescript-7-migration-parity-audit-and-go-memory-budgets",
  title:
    "Migrating to TypeScript 7 While Keeping TypeScript 6 Alive for the Ecosystem",
  dek: "How to move a 6,297-file codebase onto the TypeScript 7 Go compiler with side-by-side package aliasing, verify diagnostic parity across 13,810 stricter-flag errors, tune checker concurrency to two, and replace V8 heap caps with a Go memory budget gate.",
  pillar: "agent-first-dx",
  tags: "typescript, typescript-7, compiler, developer-experience, performance, memory, ci, coding-agents, testing",
  published: true,
  reading_time_minutes: 13,
  hero_image_url: null,
  created_at: new Date("2026-12-19T19:00:00.000Z"),
  updated_at: new Date("2026-12-30T22:28:00.000Z"),
  body: `
<p>A two-minute cold type check quietly warps how a team works. On a 6,297-file TypeScript codebase, TypeScript 6.0.3 took 130 seconds from a cold start and peaked at 3.33 GB of resident memory. Every pre-commit hook felt heavy, CI static gates burned minutes waiting on one serial process, and coding agents running local verification loops spent more time waiting on the compiler than editing code. Worse than the wall time was the memory ceiling: our production deployment platform's native type-check step kept getting killed with out-of-memory exit 137 until we disabled it and moved type checking into a standalone build phase.</p>

<p>When Microsoft shipped TypeScript 7.0 on July 8, 2026 as a native Go port of the compiler (developed in <a href="https://github.com/microsoft/typescript-go">microsoft/typescript-go</a>), the headline promise of 8x to 12x speedups on full builds was tempting. Moving a real repository onto 7.0, however, turned out to involve four practical engineering problems that a quick version bump would miss: keeping TypeScript 6 alive for tools that still need the JavaScript API, proving that 7.0 catches the same errors as 6.0 instead of trusting a green build, choosing a checker concurrency count that stays fast without spiking memory, and enforcing a CI memory cap now that V8 heap flags do nothing to a Go binary.</p>

<p>This retrospective walks through the migration pattern we shipped on this site in October 2026, the benchmarks we measured on a 4-vCPU container, and the guardrails that keep both humans and coding agents from accidentally falling back to the old compiler. It pairs directly with our earlier notes on <a href="/blog/what-agent-first-tooling-actually-requires">what agent-first tooling actually requires</a> and <a href="/blog/client-bundle-isolation-build-memory-and-staged-test-guards">build memory isolation and staged test guards</a>.</p>

<h2>The TypeScript 7.0 JavaScript API gap and dual-package aliasing</h2>

<p>One architectural constraint shapes every TypeScript 7.0 migration today. As Microsoft explains in <a href="https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/">Announcing TypeScript 7.0</a>, the 7.0 release ships the native Go compiler and language server, while the programmatic JavaScript API is planned for TypeScript 7.1. If a tool imports the compiler programmatically against 7.0, it receives little more than a version string.</p>

<p>Before touching our package manifest, I audited every tool in the repository to see which ones actually load TypeScript as a JavaScript library and which ones only parse syntax or run independently:</p>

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
      <td>TypeScript ESLint (via Next.js lint config)</td>
      <td>Yes</td>
      <td>Peer dependency range stops below 6.1 and needs the 6.0 library API.</td>
    </tr>
    <tr>
      <td>TypeDoc API documentation generator</td>
      <td>Yes</td>
      <td>Walks the TypeScript program graph directly to emit API reference docs.</td>
    </tr>
    <tr>
      <td>Next.js route type generation and build setup</td>
      <td>Yes</td>
      <td>Imports TypeScript to generate route types and inspect configuration.</td>
    </tr>
    <tr>
      <td>Dependency-cruiser architecture boundary checks</td>
      <td>Yes</td>
      <td>Loads TypeScript to parse module specifiers and path aliases.</td>
    </tr>
    <tr>
      <td>VS Code built-in TypeScript and Next.js plugin</td>
      <td>Yes</td>
      <td>Requires the JavaScript language server for fallback editing and legacy plugins.</td>
    </tr>
    <tr>
      <td>tsx, Vitest, Stryker, Prisma</td>
      <td>No</td>
      <td>Use esbuild, oxc, Babel, or standalone engines rather than the TypeScript JS API.</td>
    </tr>
  </tbody>
</table>

<p>Because linting, documentation generation, Next.js route type generation, and architecture boundary checks all still depend on the 6.0 API, replacing the primary TypeScript dependency directly with 7.0 breaks half the toolchain immediately. The clean workaround recommended in Microsoft's 7.0 announcement is side-by-side npm aliasing: keep the primary TypeScript package aliased to Microsoft's TypeScript 6 compatibility wrapper, while installing the native 7.0 compiler under a separate scoped alias right beside it.</p>

<p>Under that layout, the compatibility wrapper re-exports a real TypeScript 6 installation, so every package that loads TypeScript as a JavaScript library keeps working without patches or peer-dependency overrides. Meanwhile, the native Go compiler sits cleanly next to it for CLI type checking, watch mode, and CI gates.</p>

<h3>Why a bare compiler invocation silently runs TypeScript 6</h3>

<p>The first trap with dual-package aliasing shows up the moment someone invokes the bare compiler binary in a terminal. Both the native 7.0 alias and the compatibility 6.0 package declare the same compiler executable name, and npm links the default binary slot to the compatibility package, which is still TypeScript 6. Running a bare compiler command therefore checks the codebase with the old JavaScript compiler and takes over two minutes while making you wonder why nothing got faster.</p>

<p>The fix is boring and explicit: never call the bare compiler binary in workspace scripts, git hooks, or CI workflows. Every automated check invokes the native TypeScript 7 entry point directly by its scoped package path, running Next.js route type generation first so generated App Router route types are present before the Go compiler validates the rest of the workspace. Keeping the TypeScript 6 binary reachable under an explicit alias is also genuinely useful when you want to compare an unfamiliar diagnostic against TypeScript 6 on the spot.</p>

<h3>Editor ergonomics and the language-server fallback trade-off</h3>

<p>CLI speed helps CI and pre-commit hooks, yet engineers spend most of their day inside an editor. Recommending the official TypeScript native preview extension prompts contributors in VS Code to enable the TypeScript 7 language server, matching editor diagnostics to the CLI type-check gate.</p>

<p>There is one honest trade-off in the editor today. The TypeScript 7.0 language server does not run legacy JavaScript language-service plugins yet, which means Next.js editor hints (such as warnings around client-component boundaries) disappear while the 7.0 language server is active. If someone wants those hints back temporarily, they can disable the TypeScript 7 language server from the VS Code command palette and fall back to TypeScript 6.</p>

<p>That fallback had a subtle bug on the first try. Microsoft's TypeScript 6 compatibility wrapper does not ship its own language server script directly inside its top-level library directory, so pointing the editor at the default package path fails to start the fallback server. Pointing the workspace TypeScript SDK setting directly at the hoisted TypeScript 6 library directory solves it cleanly.</p>

<h3>Enforcing the toolchain layout with policy tests</h3>

<p>Dual-package setups are fragile if they rely on tribal knowledge. A developer or coding agent tidying up package scripts might simplify the explicit native compiler path back to a bare compiler call, or bump the primary TypeScript dependency to 7.0 and break ESLint and TypeDoc in one commit.</p>

<p>To prevent quiet regressions, a fast policy test suite encodes five toolchain invariants in unit tests:</p>

<ul>
  <li>The package manifest must pin the native alias to TypeScript 7 and the primary TypeScript dependency to the TypeScript 6 compatibility wrapper.</li>
  <li>The main type-check script and the CI type-check job must stay pinned to route type generation followed by the native TypeScript 7 binary with two concurrent checkers.</li>
  <li>No script anywhere in the package manifest may invoke a bare compiler command.</li>
  <li>Workspace editor settings must point the fallback SDK to the hoisted TypeScript 6 library directory, and the fallback language server file must actually exist on disk.</li>
  <li>The memory budget gate must invoke TypeScript 7 with incremental caching disabled, extended diagnostics enabled, and two concurrent checkers.</li>
</ul>

<p>Checking those rules takes only a few milliseconds and produces immediate, specific failure messages before a broken toolchain change ever reaches CI.</p>

<h2>Measured benchmarks and why two checkers beat four</h2>

<p>Before settling on concurrency settings, I benchmarked cold whole-program runs (with incremental caching disabled) across all 6,297 files inside a single 4-vCPU, 15 GB cloud container on October 27, 2026. Rather than accepting the default of four concurrent type checkers, I tested one, two, and four checkers side by side against TypeScript 6.0.3:</p>

<table>
  <thead>
    <tr>
      <th>Compiler run</th>
      <th>Cold wall time</th>
      <th>Peak RSS</th>
      <th>Compiler reported memory</th>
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
      <td>TypeScript 7.0.2 (4 checkers)</td>
      <td>26 to 30 s</td>
      <td>3.81 to 3.88 GB</td>
      <td>2.95 to 2.98 GB</td>
    </tr>
    <tr>
      <td>TypeScript 7.0.2 (2 checkers)</td>
      <td>24 to 28 s</td>
      <td>3.03 GB</td>
      <td>2.42 to 2.45 GB</td>
    </tr>
    <tr>
      <td>TypeScript 7.0.2 (1 checker)</td>
      <td>32 to 42 s</td>
      <td>2.64 to 2.73 GB</td>
      <td>2.17 GB</td>
    </tr>
  </tbody>
</table>

<p>The result that surprised me most was two checkers beating four checkers on both speed and memory. On a 4-vCPU container, running four concurrent checkers pushed peak resident memory up to 3.81 to 3.88 GB (roughly 500 MB higher than TypeScript 6.0.3) and actually ran slightly slower (26 to 30 seconds) because of memory bandwidth contention and Go garbage collection pressure across four full checker states. Dropping to two checkers brought cold wall time down to 24 to 28 seconds while cutting peak RSS to 3.03 GB and compiler-reported memory to 2.42 to 2.45 GB, saving roughly 800 MB of peak resident memory compared to the default.</p>

<p>Warm incremental runs tell an even better story for day-to-day work. TypeScript 7.0 reads and writes the standard incremental build info file just like 6.0 did, and a warm incremental check on 7.0.2 finished in 4.3 seconds. For pre-commit hooks and coding agents iterating on a feature branch (a workflow we also tune in <a href="/blog/bounding-github-actions-runner-budgets-for-coding-agents">bounding CI runner budgets for coding agents</a>), dropping a cold check from 130 seconds to around 25 seconds and a warm check to 4.3 seconds changes the entire rhythm of verification: running the real type checker after every small edit stops feeling like a penalty.</p>

<p>Pinning concurrency to two checkers explicitly across local scripts, git hooks, CI, and production builds has a second benefit beyond memory headroom. Microsoft's TypeScript 7.0 announcement notes that specifying a fixed checker count helps ensure consistent results across build environments because rare edge cases can depend on checker scheduling order. Fixing the count to two guarantees that a 2-core deployment container, a 4-core GitHub Actions runner, and a 12-core laptop all execute the same checker concurrency.</p>

<h2>Auditing diagnostic parity beyond a green build</h2>

<p>Both TypeScript 6.0.3 and TypeScript 7.0.2 reported zero errors on the repository's normal compiler configuration. That sounds reassuring right up until you think about what a green build proves: almost nothing. A broken compiler that silently skipped half your files would also report zero errors.</p>

<p>To test whether TypeScript 7.0 actually enforced the same type rules as 6.0 across all 6,297 files, I ran both compilers against a temporary configuration that turned on six stricter compiler options we do not currently enable: unchecked indexed access, exact optional property types, unused locals, unused parameters, implicit returns, and index-signature property access.</p>

<p>Turning on those six strict rules flooded the output with real diagnostics across the entire repository, giving us a dense surface area to diff. TypeScript 6.0.3 emitted 13,810 diagnostics, while TypeScript 7.0.2 emitted 13,817 diagnostics. Keying every diagnostic by file path, line number, and error code produced four clean buckets:</p>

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
      <td>Same file, line, and code, with 7.0 pointing at the unused identifier instead of the start of the import statement.</td>
    </tr>
    <tr>
      <td>Error code remappings</td>
      <td>6</td>
      <td>Six type-assignment mismatches in a simulation runner and its test moved from generic TS2322 to the more specific TS2719 ("two different types with this name exist").</td>
    </tr>
    <tr>
      <td>New diagnostics in 7.0</td>
      <td>8</td>
      <td>All TS2488 catches when destructuring an indexed array element made possibly undefined by unchecked indexed access.</td>
    </tr>
  </tbody>
</table>

<p>The 8 new TS2488 errors were the most interesting finding in the audit. Under unchecked indexed access, destructuring an array element from a curve lookup can fail at runtime if the index is out of bounds and evaluates to undefined. TypeScript 6.0 missed those 8 non-iterable destructuring sites, whereas TypeScript 7.0 caught all 8. Meanwhile, the 312 column shifts were strictly improvements in diagnostic precision, and the 6 TS2719 versus TS2322 differences reported the same assignment mismatch with a more specific code.</p>

<p>If you are planning a TypeScript 7 migration on your own codebase, run a stricter-flag parity diff like this before trusting the cutover. It takes a few minutes, requires no production code changes, and gives you concrete evidence instead of faith that the new compiler is checking the same program.</p>

<h2>Replacing V8 heap caps with a Go memory budget gate</h2>

<p>Solving wall time was only half of our original problem. Under TypeScript 6, our CI memory gate worked by capping Node's V8 old-space heap at 3,072 MB. If a pull request introduced a recursive conditional type or blew up generic instantiations across a shared module, V8 hit the 3,072 MB heap limit and failed the pull request before it could reach production.</p>

<p>Once the compiler is a native Go binary, Node's V8 heap flag no longer reaches it at all. The thin JavaScript wrapper simply spawns the Go executable, which manages its own heap through the Go runtime. Leaving the old Node heap flag in CI would have left us with a silent no-op and no warning when type-check memory crept upward.</p>

<p>Instead, we built a dedicated memory budget gate that reads the compiler's own telemetry. As documented on the <a href="https://github.com/microsoft/TypeScript/wiki/Performance">Microsoft TypeScript Performance Wiki</a>, enabling extended diagnostics makes the compiler print phase timings along with a kilobyte total for reported memory used at the end of the run. Disabling incremental caching is essential here, because an incremental check reuses cached build state and hides most of the real whole-program memory footprint.</p>

<p>The budget stays at 3,072 MB (matching the old TypeScript 6 heap ceiling) while the measured baseline on October 27, 2026 sits around 2,420 to 2,450 MB reported memory (about 2,395 MiB when dividing 2,452,909 kilobytes by 1,024). That leaves roughly 600 MB of headroom for normal codebase growth while guaranteeing that an accidental type-level explosion fails CI immediately with a clear diagnostic.</p>

<p>Parsing compiler output is easy to get subtly wrong if a future release changes formatting or prints a similarly named field. Focused unit tests lock down the parser contract: converting reported kilobytes into rounded megabytes, returning null when the memory line is absent so the gate fails closed instead of silently passing, refusing to match memory allocation counts as memory size, and pinning the 3,072 MB budget ceiling.</p>

<h3>Isolating type checking before bundling in production builds</h3>

<p>A fast, bounded type checker still causes out-of-memory crashes if it runs at the wrong moment in a constrained build container. On an 8 GB cloud build machine, letting Next.js run its built-in type check inside the main production build started the checker while the build process was already holding roughly 5.7 GB of webpack compilation state. Adding even 2.7 to 3.0 GB for type checking pushed total container memory past 8 GB and triggered the Linux out-of-memory killer.</p>

<p>To keep type checking and bundling from ever overlapping in RAM, the build configuration skips Next.js's in-build type check and our build orchestrator runs type checking in its own standalone child process before migrations and before webpack starts. Two small details in that standalone phase are worth copying if you adopt this pattern. First, deleting stale generated route types before running route type generation prevents leftover files from a deleted route from breaking a fresh check. Second, invoking route type generation and the TypeScript 7 binary directly avoids triggering duplicate pre-check code-generation hooks that already ran earlier in the build. When the standalone type-check phase exits, the operating system reclaims the entire 3.0 GB Go process before webpack allocates a single byte.</p>

<h2>Honest trade-offs, rollback, and the exit plan for TypeScript 7.1</h2>

<p>Running two TypeScript compilers side by side is a temporary bridge, and it comes with real maintenance costs you should accept with your eyes open:</p>

<ul>
  <li>Two compiler versions live in the package manifest until TypeScript 7.1 ships its JavaScript API. Updating the native 7.x alias does not update the 6.x compatibility package, and vice versa.</li>
  <li>Contributors who disable the TypeScript 7 VS Code extension to use the Next.js language service plugin see diagnostics from TypeScript 6.0 in the editor while CI runs 7.0.</li>
  <li>Every developer and coding agent has to remember that a bare compiler command still runs TypeScript 6, which is why the automated policy tests and operator documentation matter as much as the configuration itself.</li>
</ul>

<p>The upside of keeping the separation clean is that rolling back is cheap. Nothing in our build, test, or lint pipeline depends on the checker being 7.0. If a TypeScript 7 compiler bug ever blocks a release or disagrees with 6.0 on production code, reverting is a small configuration change back to TypeScript 6.</p>

<p>Once TypeScript 7.1 ships its JavaScript API and ESLint, TypeDoc, Next.js, and dependency-cruiser adopt it, the exit plan is just as clean: remove the side-by-side alias and the TypeScript 6 compatibility package, point the primary TypeScript dependency directly at 7.x, drop the explicit native binary path in scripts, and remove the fallback editor SDK override. Until then, side-by-side aliasing with two concurrent checkers, a stricter-flag parity audit, an extended-diagnostics memory budget, and standalone build isolation give us a four-times-faster cold check and a 4.3-second warm loop without waiting on the rest of the ecosystem to catch up.</p>
`.trim(),
};
