import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-37",
  slug: "client-bundle-isolation-build-memory-and-staged-test-guards",
  title:
    "Isolating Next.js Client Bundles, Build Memory, and Staged Tests for Coding Agents",
  dek: "How a shared utility barrel leaks 130 kB of Node polyfills into every App Router route, why production webpack caching exhausts an 8 GB build container, and how staged-test routing tables and docs-gate parity keep fast feedback honest.",
  pillar: "agent-first-dx",
  tags: "agents, nextjs, webpack, bundle-size, memory, vitest, pre-commit, github-actions, developer-experience",
  published: true,
  reading_time_minutes: 12,
  hero_image_url: null,
  created_at: new Date("2026-12-19T01:00:00.000Z"),
  updated_at: new Date("2026-12-30T19:15:00.000Z"),
  body: `
<p>Fast feedback loops fail in quiet ways. A shared helper gains one server-side import and silently adds 130 kB of Node polyfills to every client route. A production webpack build compiles cleanly on a 32 GB laptop and gets killed by the kernel inside an 8 GB Linux container. A pre-commit hook switches to affected-file test selection so commits finish in seconds, then lets broken build scripts and workflow edits walk straight past it because nothing imports them. A docs-only CI fast path skips formatting and invariant checks to save runner time, and the next code pull request inherits the drift.</p>

<p>Every one of those failure modes gets worse when coding agents open small, frequent pull requests. Coding agents follow the exact guardrails the repository executes. If an invariant only lives in a human reviewer's memory, it will eventually be violated at 2 a.m. Earlier posts in this pillar covered <a href="/blog/what-agent-first-tooling-actually-requires">turning repository conventions into executable checks</a> and <a href="/blog/bounding-github-actions-runner-budgets-for-coding-agents">bounding GitHub Actions runner budgets</a>. Here I walk through four complementary techniques that protect the other side of the loop: client bundle isolation, production bundler memory containment, explicit staged-test graph coverage, and docs-only CI parity.</p>

<h2>How one shared barrel poisons every App Router client bundle</h2>

<p>In Next.js App Router applications, utility modules sit in an awkward middle ground. Both Server Components and Client Components can import from the same shared utilities file. As the <a href="https://nextjs.org/docs/app/getting-started/server-and-client-components#preventing-environment-poisoning">Next.js Server and Client Components guide on preventing environment poisoning</a> explains, sharing JavaScript modules across the server and client boundary makes it easy to pull server-only code into a client bundle by accident.</p>

<p>That exact leak hit this site in an ordinary-looking way. A shared utility barrel exported standard client helpers alongside two unused request-privacy wrappers that imported a server-side privacy module. Inside that privacy module, a synchronous hashing helper loaded Node's built-in crypto module through CommonJS. Neither wrapper had a single production caller left, yet because root-layout client components imported from the shared barrel and the re-export chain carried an impure Node module edge, webpack bundled browser crypto, stream, and Buffer polyfills into the initial shared JavaScript loaded on every prerendered route.</p>

<p>Tree shaking does not rescue you automatically here. As the <a href="https://webpack.js.org/guides/tree-shaking/#mark-the-file-as-side-effect-free">Webpack Tree Shaking guide</a> documents, the bundler can only drop unused re-exports safely when modules and packages are explicitly side-effect-free and free of impure CommonJS edges. A single dynamic or CommonJS crypto load behind a shared barrel is enough to pull roughly 130 kB of gzipped polyfill weight into the shared client graph.</p>

<p>Removing those unused privacy wrappers and severing the server-only import dropped initial shared JavaScript from roughly 415 kB gzip to 290 kB gzip, saving about 125 kB gzip on every route. Once the headroom existed, leaving the bundle budget ceiling at its old 525 kB limit would have invited the next refactor to eat the savings silently. Tightening the initial shared JavaScript ceiling down to 400 kB gzip left breathing room for legitimate UI growth while guaranteeing that a 130 kB polyfill regression trips the strict bundle check immediately. Keeping separate ceilings for root main files (220 kB), any single chunk (350 kB), and mobile-specific phone view chunks (150 kB) prevents a heavy route-specific view from hiding inside the aggregate average.</p>

<h2>A two-layer regression guard for client bundle isolation</h2>

<p>Size budgets catch regressions only after a full production build completes. When a coding agent is iterating locally, waiting three minutes for a production build to reveal that an import in the navigation bar pulled in a schema validator or Node crypto is too slow. On the other hand, checking only static imports misses transitive CommonJS dependencies or third-party packages that pull in polyfills behind the scenes.</p>

<p>Splitting the guard into two layers covers both feedback speeds:</p>

<ol>
  <li>Static import walk (runs in milliseconds during unit tests): starting from the root-layout client entrypoints (client instrumentation, navigation bar, footer, newsletter form, service worker registration, shared layout hooks, client error sanitization, and root error and not-found boundaries), the check strips comments, extracts static ES import and re-export specifiers while skipping type-only imports, resolves local modules recursively, and fails if any path reaches forbidden server-only targets such as runtime schema validators, Node crypto, environment validation, moderation, or privacy modules.</li>
  <li>Built-chunk marker scan (runs after a production build exists): a second check inspects every initial shared JavaScript chunk emitted by the build and scans its source for distinctive markers from forbidden packages and server-only modules, such as browser crypto polyfills, stream polyfills, schema error classes, or environment-validation strings.</li>
</ol>

<p>The static walk reports the exact offending import chain in under a second, so a developer or coding agent knows which edge to sever without opening a bundle analyzer. The built-chunk scan acts as ground truth in CI after compilation, catching anything a static import walker could never see, such as a third-party upgrade that starts pulling in stream polyfills. Pairing server-only module markers with a fast import-graph test makes the boundary enforceable even when you want to avoid extra runtime wrapper packages.</p>

<h2>Keeping production webpack builds inside an 8 GB Linux container</h2>

<p>Cutting client bundle size solves what ships to the browser, yet the build itself can still run out of memory on constrained cloud runners. A standard 8 GB RAM, 2-core build container leaves very little slack, so enforcing an 85 percent CI ceiling (6.80 GiB of peak anonymous memory) keeps production deploys from getting surprised by the Linux out-of-memory killer.</p>

<p>What caught me off guard when profiling peak resident memory during a production Next.js build was where the largest spike came from. V8's JavaScript heap was only part of the story. By default, Next.js enables webpack's persistent filesystem pack cache for production builds. As documented in the <a href="https://webpack.js.org/configuration/cache/#cachestore">Webpack Cache configuration reference</a>, the filesystem pack store serializes all cached items into a single pack file when the compiler goes idle. On a medium-sized App Router project with source maps enabled, that serialization step allocates roughly 2.0 GiB of in-memory native buffers for the server compile and another 1.7 GiB for the client compile right at the end of each pass.</p>

<p>Because Node Buffer allocations live in off-heap native memory, raising or lowering V8's old-space heap limit does nothing to stop webpack's pack serializer from blowing past 6.80 GiB. Even worse, on ephemeral CI runners and clean production deploys, paying a multi-gigabyte memory spike to write a pack cache that is frequently invalidated or discarded makes little sense. Disabling webpack's filesystem cache only for production builds removes the pack-serialization spike while leaving persistent caching enabled for local development.</p>

<p>Turning off the production pack cache handles the biggest off-heap spike, yet two other memory traps still bite Linux builds: inherited heap limits and glibc arena fragmentation.</p>

<p>First, never let a build wrapper silently inherit whatever heap limit flag happened to be in the caller's shell. Earlier on this project, local laptops and CI ran with a 4096 MB heap limit while cloud builds died near 3.4 GB of resident memory. Because webpack's resident set runs well above V8's old-space limit, setting too large a V8 cap trades a predictable heap failure for an abrupt kernel kill from the container. Pinning the production build heap cap explicitly at 3072 MB and stripping both hyphenated and underscored spellings of the heap flag before launching Node ensures the same memory envelope applies everywhere.</p>

<p>Second, capping glibc's allocation arenas to two per process on Linux build runners bounds per-thread native fragmentation across Node, libuv, and SWC worker threads. Without that cap, multi-threaded native allocations fragment virtual and resident memory across extra arenas without changing a single byte of build output. Combined with disabling the production pack cache and running TypeScript type-checking in its own phase before bundling (so TypeScript and webpack never hold their heaps at the same time), peak memory stays comfortably below the 6.80 GiB ceiling across CI and cloud deploys.</p>

<p>There is an honest trade-off here: disabling webpack's production pack cache means warm incremental production rebuilds take slightly longer when nothing changed in a cached layer. For a repository where CI builds run in clean containers and production deploys happen on a deliberate release cadence rather than every thirty seconds, trading a bit of warm-rebuild speed for deterministic, out-of-memory-free builds under 8 GB is an easy call.</p>

<h2>Closing the affected-file test blind spot in pre-commit hooks</h2>

<p>Once builds and bundles are guarded, the next bottleneck is commit-time testing. Running a full unit test suite (thousands of tests across hundreds of files) inside a pre-commit hook takes minutes per commit. Even worse, when a verification step expects a clean working tree (such as validating recorded benchmark evidence against git status), running it inside a pre-commit hook creates a paradox: staged changes make the tree dirty by definition, so valid commits get rejected.</p>

<p>Replacing the full-suite pre-commit run with affected-file test selection makes normal commits fast again, and it introduces a subtle failure mode documented right in the <a href="https://vitest.dev/guide/cli#vitest-related">Vitest CLI reference for related test execution</a>: affected-file discovery works strictly by walking static imports. It cannot follow dynamic paths, spawned processes, or files that are read from disk rather than imported.</p>

<p>Operational files live almost entirely outside the static import graph. Nothing imports a build script, a Git hook, a CI workflow YAML file, or a generated CI input manifest. As a result, staging an edit to a build script selected zero tests at commit time, skipping the very test suite written to verify the build script. That blind spot once let a build-script regression slip onto the main branch.</p>

<p>The fix is a small, explicit routing table that maps non-importable path classes to their corresponding contract test suites:</p>

<table>
  <thead>
    <tr>
      <th>Staged path class</th>
      <th>Why static import graphs miss it</th>
      <th>Contract test coverage</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Build and tooling scripts</td>
      <td>Executed via Node or package scripts, rarely imported</td>
      <td>Build, script, developer-experience, guardrail, drift, OpenAPI, and doc-compilation suites</td>
    </tr>
    <tr>
      <td>Git hook scripts</td>
      <td>Shell hooks invoked by Git and checked by file-reading tests</td>
      <td>Hook-wiring, guardrail, commit-workflow, and gate-ordering suites</td>
    </tr>
    <tr>
      <td>Agent instruction docs</td>
      <td>Markdown rules checked by index-parity tests</td>
      <td>Agent rule index parity suite</td>
    </tr>
    <tr>
      <td>Test runner configuration</td>
      <td>Sits in every test graph and must stay bounded</td>
      <td>Test config ESM and coverage-policy governance suites</td>
    </tr>
    <tr>
      <td>Root toolchain manifests</td>
      <td>Read by toolchains and parsed as JSON or text in tests</td>
      <td>Package-manager config, gate-ordering, and tooling contract suites</td>
    </tr>
    <tr>
      <td>CI workflows and composite actions</td>
      <td>YAML workflows parsed by CI contract suites</td>
      <td>CI workflow, issue-hygiene, and backup-workflow contract suites</td>
    </tr>
    <tr>
      <td>Generated CI input manifests</td>
      <td>Generated JSON read by CI policy suites</td>
      <td>CI cache, input-parity, and run-policy suites</td>
    </tr>
  </tbody>
</table>

<p>Staging a CI workflow or composite action now selects all 12 workflow contract suites, while staging the generated CI input manifest selects its 3 contract suites. When both are staged together, the resolver deduplicates the list, and a dedicated scope test asserts that every non-importable path class stays strictly below a 40-suite cap so pre-commit never silently degrades back into a full-suite run.</p>

<p>Two implementation details are worth adopting verbatim if you build this pattern:</p>

<ol>
  <li>Exclude the test runner configuration file from the list handed to affected-file graph traversal. Because the test config participates in every test's dependency graph, passing it directly selects the entire test suite and blows past the pre-commit time budget. Filtering it out of the graph walk and letting its dedicated routing-table entry run its config and coverage-policy tests keeps commits fast while still catching bad config edits.</li>
  <li>Strip Git's hook-injected local environment variables before spawning child test processes. When Git invokes a pre-commit hook, it exports checkout-local variables pointing at the live repository directory and index file. Those variables are needed while listing staged files, yet if they leak into child test processes, any unit test that creates a temporary repository in a temp directory will accidentally write to your live checkout's index. Querying Git for its authoritative list of local environment variables and removing those keys from the child process environment prevents subtle index corruption.</li>
</ol>

<p>The maintenance trade-off with a non-importable routing table is straightforward: whenever you introduce a new category of non-imported operational files (such as infrastructure templates or a new generated manifest), you need to add one row to the table and one assertion to its scope test. That small registry cost is far cheaper than debugging why a broken workflow file passed pre-commit without running a single test.</p>

<h2>Keeping docs-only CI fast without letting formatting or invariants drift</h2>

<p>The fourth leak shows up in CI path filtering. Skipping database containers, browser test shards, and production webpack builds on docs-only pull requests saves significant runner capacity. Routing non-code edits to a lightweight docs gate on a slim Linux runner with a 10-minute timeout keeps documentation changes moving quickly.</p>

<p>Early on, our docs gate ran documentation drift, Markdown linting, and README checks, while leaving code formatting and repository invariant verification to the main static gate. That asymmetry meant a docs-only pull request could merge an unformatted Markdown file or break a structural invariant, and nobody noticed until the next unrelated code pull request failed in the main static gate.</p>

<p>Closing that parity gap did not require turning the docs gate into a slow runner. First, the docs gate restores the main branch's incremental formatter cache read-only (never writing PR-scoped caches that would pollute or evict shared entries) and runs the formatter check against that cache. Second, it runs the repository's structural and architectural invariant verifier in a mode that skips only the production benchmark check requiring a compiled build artifact.</p>

<p>Everything still fits comfortably on a slim runner within the 10-minute timeout, and docs-only pull requests now face the exact same formatting and invariant bar as code pull requests. When a coding agent updates an architecture note, a runbook, or a README, it cannot sneak unformatted prose or broken invariant references onto the main branch through the fast lane.</p>

<h2>Putting the four guardrails together</h2>

<p>Looked at individually, these four fixes look like unrelated housekeeping: deleting two unused helpers, turning off a production bundler cache, adding a routing table to a pre-commit runner, and adding two steps to a docs workflow. In practice, they form one continuous boundary around automated engineering work (and you can see the broader governance model summarized on the <a href="/platform">platform overview</a>). Static import walks and built-chunk markers keep server-only Node polyfills out of every browser route. Disabling production pack serialization, pinning the build heap at 3072 MB, and bounding glibc allocation arenas keeps container builds predictable under 8 GB. Explicit non-importable path mappings and stripped Git hook environment variables keep pre-commit tests fast without leaving scripts and workflows unverified. Read-only cached formatting checks and structural invariant checks keep docs-only fast paths aligned with the main static gate.</p>

<p>If you maintain a Next.js repository where humans and coding agents ship daily, you do not need an elaborate platform team to add these checks. Start with the leak that bit you most recently, turn the invariant into a fast test or config cap, and make sure the fast path enforces the same contract as the slow path. For related CI hardening patterns, see <a href="/blog/supply-chain-ci-for-coding-agents">supply-chain CI controls for coding agents</a>.</p>
`.trim(),
};
