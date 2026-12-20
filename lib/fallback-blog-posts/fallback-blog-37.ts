import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-37",
  slug: "client-bundle-isolation-build-memory-and-staged-test-guards",
  title:
    "Isolating Next.js client bundles, build memory, and staged tests for coding agents",
  dek: "How a shared utility barrel leaked 130 kB of Node polyfills into every App Router route, why production webpack caching can exhaust an 8 GB build container, and how explicit staged-test mappings and docs-gate parity keep fast feedback honest.",
  pillar: "agent-first-dx",
  tags: "agents, nextjs, webpack, bundle-size, memory, vitest, pre-commit, github-actions, developer-experience",
  published: true,
  reading_time_minutes: 10,
  hero_image_url: null,
  created_at: new Date("2026-12-19T01:00:00.000Z"),
  updated_at: new Date("2026-12-19T01:00:00.000Z"),
  body: `
<p>Fast feedback loops fail in quiet ways. A shared helper gains one server-side import and silently adds 130 kB of Node polyfills to every client route. A production webpack build compiles cleanly on a 32 GB laptop and gets SIGKILLed inside an 8 GB Linux container. A pre-commit hook switches to affected-file test selection so commits finish in seconds, then lets broken build scripts and workflow edits walk straight past it because nothing imports them. A docs-only CI fast path skips formatting and invariant checks to save runner time, and the next code pull request inherits the drift.</p>
<p>Every one of those failure modes gets worse when coding agents open small, frequent pull requests. Coding agents follow the exact guardrails the repository executes; if an invariant only lives in a human reviewer's memory, it will eventually be violated at 2 a.m. Earlier posts in this pillar covered <a href="/blog/what-agent-first-tooling-actually-requires">turning repository conventions into executable checks</a> and <a href="/blog/bounding-github-actions-runner-budgets-for-coding-agents">bounding GitHub Actions runner budgets</a>. Here I want to walk through four complementary techniques that protect the other side of the loop: client bundle isolation, production webpack memory containment, explicit staged-test graph coverage, and docs-only CI parity.</p>

<h2>How one shared barrel poisons every App Router client bundle</h2>
<p>In Next.js App Router applications, utility modules sit in an awkward middle ground. Both Server Components and Client Components can import from a shared file like <code>lib/utils.ts</code>. As the <a href="https://nextjs.org/docs/app/getting-started/server-and-client-components#preventing-environment-poisoning">Next.js Server and Client Components guide on preventing environment poisoning</a> explains, sharing JavaScript modules across the server and client boundary makes it easy to pull server-only code into a client bundle by accident.</p>
<p>That exact leak hit this site in an ordinary-looking way. <code>lib/utils.ts</code> exported standard client helpers alongside two unused request-privacy wrappers (<code>getClientIp</code> and <code>getAnonymousDeviceHash</code>) that imported from <code>lib/privacy.ts</code>. Inside <code>lib/privacy.ts</code>, a synchronous hashing helper called <code>require("crypto")</code>. Neither wrapper had a single production caller left, yet because root-layout client components imported <code>lib/utils.ts</code> and the re-export chain carried an impure Node module edge, webpack bundled <code>crypto-browserify</code>, <code>readable-stream</code>, and <code>Buffer</code> polyfills into the initial shared JavaScript loaded on every prerendered route.</p>
<p>Tree shaking does not rescue you automatically here. As the <a href="https://webpack.js.org/guides/tree-shaking/#mark-the-file-as-side-effect-free">Webpack Tree Shaking guide</a> documents, the bundler can only drop unused re-exports safely when modules and packages are explicitly side-effect-free and free of impure CommonJS edges. A single dynamic or CommonJS <code>require("crypto")</code> behind a shared barrel is enough to pull roughly 130.19 kB of gzipped polyfill weight into the shared client graph.</p>
<p>Removing those unused privacy wrappers and the <code>@/lib/privacy</code> import from <code>lib/utils.ts</code> (commit <code>a44f66f6</code>, PR #4419) dropped initial shared JavaScript from 415.42 kB gzip to 290.0 kB gzip, saving roughly 125.4 kB gzip on every route. Once the headroom existed, leaving the budget ceiling at its old 525 kB limit would have invited the next refactor to eat the savings silently. Tightening <code>DEFAULT_BUDGETS</code> in <code>lib/dx/bundle-guard.ts</code> locked the new baseline in place:</p>

<pre><code class="language-typescript">export const DEFAULT_BUDGETS = {
  maxRootMainFilesGzip: 220 * 1024, // 220 KB
  maxInitialSharedGzip: 400 * 1024, // 400 KB
  maxSingleChunkGzip: 350 * 1024, // 350 KB
  maxPhoneViewChunkGzip: 150 * 1024, // 150 KB
};</code></pre>

<p>Lowering <code>maxInitialSharedGzip</code> from 525 kB to 400 kB leaves breathing room for legitimate UI growth while guaranteeing that a 130 kB polyfill regression trips the strict bundle check immediately. Keeping separate ceilings for <code>maxRootMainFilesGzip</code> (220 kB), <code>maxSingleChunkGzip</code> (350 kB), and <code>maxPhoneViewChunkGzip</code> (150 kB) prevents a heavy route-specific view from hiding inside the aggregate average.</p>

<h2>A two-layer regression guard for client bundle isolation</h2>
<p>Size budgets catch regressions only after a full production build completes. When a coding agent is iterating locally, waiting three minutes for <code>next build</code> to tell it that an import in <code>components/Navbar.tsx</code> pulled in <code>zod</code> or <code>node:crypto</code> is too slow. On the other hand, checking only static imports misses transitive CommonJS dependencies or third-party packages that pull in polyfills behind the scenes.</p>
<p>Splitting the guard into two layers inside one test file (<code>__tests__/root-layout-bundle-isolation.test.ts</code>) covers both feedback speeds:</p>
<ol>
  <li>Static import walk (runs in milliseconds during unit tests): Starting from 16 <code>ROOT_LAYOUT_CLIENT_ENTRYPOINTS</code> (<code>instrumentation-client.ts</code>, <code>components/Navbar.tsx</code>, <code>components/Footer.tsx</code>, <code>components/NewsletterForm.tsx</code>, <code>components/providers/SerwistRegister.tsx</code>, shared layout hooks, client logging and error sanitization modules, and the root error and not-found boundaries), the test strips comments, extracts static ES <code>import</code> and <code>export ... from</code> specifiers while skipping <code>import type</code> and <code>export type</code>, resolves local modules recursively, and fails if any path reaches 7 <code>FORBIDDEN_STATIC_TARGETS</code>: <code>zod</code>, <code>crypto</code>, <code>node:crypto</code>, <code>lib/env.ts</code>, <code>lib/schemas.ts</code>, <code>lib/moderation.ts</code>, or <code>lib/privacy.ts</code>.</li>
  <li>Built-chunk marker scan (runs after <code>next build</code> when <code>.next</code> exists): Using <code>inspectBundleChunks</code>, the second test reads every initial shared chunk emitted under <code>.next</code> and scans its JavaScript source against 6 forbidden markers: <code>ZodError</code>, <code>crypto-browserify</code>, <code>ReadableState</code>, and distinctive string literals from <code>lib/env.ts</code>, <code>lib/schemas.ts</code>, and <code>lib/moderation.ts</code>.</li>
</ol>

<pre><code class="language-typescript">const FORBIDDEN_STATIC_TARGETS = new Set([
  "zod",
  "crypto",
  "node:crypto",
  "lib/env.ts",
  "lib/schemas.ts",
  "lib/moderation.ts",
  "lib/privacy.ts",
]);

const forbiddenMarkers: Array&lt;{ name: string; pattern: RegExp }&gt; = [
  { name: "zod", pattern: /\\bZodError\\b/ },
  { name: "crypto-browserify", pattern: /crypto-browserify/ },
  { name: "readable-stream", pattern: /\\bReadableState\\b/ },
  { name: "lib/env.ts", pattern: /ENV VALIDATION WARNING|UPSTASH_REDIS_REST_URL/ },
  { name: "lib/schemas.ts", pattern: /Please enter a valid email address\\./ },
  { name: "lib/moderation.ts", pattern: /Content violates community tone standards/ },
];</code></pre>

<p>The static walk reports the exact offending import chain (for example, <code>components/Navbar.tsx -&gt; lib/utils.ts -&gt; lib/privacy.ts</code>) in under a second, so a developer or coding agent knows which edge to sever without opening a bundle analyzer. The built-chunk scan acts as ground truth in CI after compilation, catching anything the static regex parser could never see, such as a third-party upgrade that starts pulling in <code>readable-stream</code>. Marking server-only files with a clear comment or Next.js's <code>server-only</code> package helps, and pairing that with a fast import-graph test makes the boundary enforceable even for files that do not pull in an extra runtime dependency.</p>

<h2>Keeping production webpack builds inside an 8 GB Linux container</h2>
<p>Cutting client bundle size solves what ships to the browser, yet the build itself can still run out of memory on constrained cloud runners. Vercel's Hobby build container provides 8 GB of RAM and 2 cores, and our CI build-memory guard enforces an 85 percent ceiling (6.80 GiB of peak anonymous memory) so a production deploy never gets surprised by the Linux OOM killer.</p>
<p>What caught me off guard when profiling peak RSS during <code>next build</code> was where the largest spike came from. It was not V8's JavaScript heap alone. By default, Next.js enables webpack's persistent filesystem pack cache for production builds. As documented in the <a href="https://webpack.js.org/configuration/cache/#cachestore">Webpack Cache configuration reference</a>, <code>cache.type: "filesystem"</code> with <code>cache.store: "pack"</code> serializes all cached items into a single pack file when the compiler goes idle. On a medium-sized App Router project with source maps enabled, that serialization step allocates roughly 2.0 GiB of in-memory <code>Buffer</code> objects for the server compile and another 1.7 GiB for the client compile right at the end of each pass.</p>
<p>Because Node <code>Buffer</code> allocations live in off-heap native memory, raising or lowering V8's <code>--max-old-space-size</code> does nothing to stop webpack's pack serializer from blowing past 6.80 GiB. Even worse, on ephemeral CI runners and clean production deploys, paying a multi-gigabyte RSS spike to write a pack cache that is frequently invalidated or discarded makes little sense. Disabling webpack's cache only for production builds in <code>next.config.ts</code> removes the pack-serialization spike while leaving persistent caching on for <code>next dev</code>:</p>

<pre><code class="language-typescript">webpack: (config, { dev, isServer }) =&gt; {
  if (!dev) {
    config.cache = false;
  }
  return config;
},</code></pre>

<p>Turning off the production pack cache handles the biggest off-heap spike, yet two other memory traps still bite Linux builds: inherited heap limits and glibc arena fragmentation.</p>
<p>First, never let a build script silently inherit whatever <code>--max-old-space-size</code> happened to be in the caller's shell. Earlier on this project, local laptops and CI ran with a 4096 MB heap limit while Vercel's build died near 3.4 GB of resident memory. Because webpack's resident set runs well above V8's old-space limit, setting too large a V8 cap trades a predictable heap failure for an abrupt SIGKILL from the container. In <code>scripts/build.js</code>, we pin <code>BUILD_HEAP_MB = 3072</code> and strip both <code>--max-old-space-size</code> and <code>--max_old_space_size</code> (Node accepts both spellings, and cloud build environments sometimes inject the underscore form) before appending the fixed cap:</p>

<pre><code class="language-javascript">const BUILD_HEAP_MB = 3072;
const HEAP_FLAG = /^--max[-_]old[-_]space[-_]size(=|$)/;

function withBuildHeapCap(nodeOptions) {
  const kept = (nodeOptions || "")
    .split(/\\s+/)
    .filter((flag) =&gt; flag &amp;&amp; !HEAP_FLAG.test(flag));
  return [...kept, \`--max-old-space-size=\${BUILD_HEAP_MB}\`].join(" ");
}

function applyBuildMemoryCaps(env) {
  env.NODE_OPTIONS = withBuildHeapCap(env.NODE_OPTIONS);
  if (!env.MALLOC_ARENA_MAX) {
    env.MALLOC_ARENA_MAX = "2";
  }
}</code></pre>

<p>Second, defaulting <code>MALLOC_ARENA_MAX=2</code> on Linux build runners bounds glibc's per-thread allocation arenas across Node, libuv, and SWC worker threads. Without that cap, multi-threaded native allocations fragment virtual and resident memory across extra arenas without changing a single byte of build output. Combined with <code>config.cache = false</code> in production and running <code>tsc</code> in its own phase before <code>next build</code> (so TypeScript and webpack never hold their heaps at the same time), peak memory stays comfortably below the 6.80 GiB ceiling on both CI and Vercel.</p>
<p>There is an honest trade-off here: disabling webpack's production pack cache means warm incremental <code>next build</code> runs take slightly longer when nothing changed in a cached layer. For a repo where CI builds run in clean containers and production deploys happen on a weekly train rather than every thirty seconds, trading a bit of warm-rebuild speed for deterministic, OOM-free builds under 8 GB is an easy call.</p>

<h2>Closing the vitest related blind spot in pre-commit hooks</h2>
<p>Once builds and bundles are guarded, the next bottleneck is commit-time testing. Running a full test suite (over 2,300 tests across more than 280 files) inside <code>.husky/pre-commit</code> takes minutes per commit. Even worse, when a verification step expects a clean working tree (such as validating recorded benchmark evidence against <code>git status --porcelain</code>), running it inside a pre-commit hook creates a paradox: staged changes make the tree dirty by definition, so valid commits get rejected.</p>
<p>In ADR 0033 (<code>adr/0033-bounded-pre-commit-test-scope.md</code>), we replaced the full-suite pre-commit run with <code>scripts/test-staged.ts</code>, which queries <code>git diff --cached --name-only --diff-filter=ACMR</code> and passes staged code files to <code>vitest related --run --passWithNoTests</code>. That made normal commits fast again, and it introduced a subtle failure mode documented right in the <a href="https://vitest.dev/guide/cli#vitest-related">Vitest CLI reference for <code>vitest related</code></a>: <code>vitest related</code> discovers tests strictly by walking static imports (such as <code>import index from './index.js'</code> or <code>import('./index.js')</code>). It cannot follow dynamic paths, spawned processes, or files that are read from disk rather than imported.</p>
<p>Operational files live almost entirely outside the static import graph. Nothing imports <code>scripts/build.js</code>, <code>.husky/pre-push</code>, <code>.github/workflows/ci.yml</code>, or <code>config/ci-inputs.generated.json</code>. As a result, staging an edit to <code>scripts/build.js</code> selected zero tests at commit time, skipping the very test suite written to verify the build script. That blind spot let a regression in the build script reach <code>main</code> and print a live connection string on failure.</p>
<p>The fix is a small, explicit routing table (<code>NON_IMPORTABLE_COVERAGE</code> in <code>scripts/test-staged.ts</code>) that maps seven non-importable path classes to filename patterns under <code>__tests__/</code>:</p>

<table>
  <thead>
    <tr>
      <th>Staged path class</th>
      <th>Why static import graphs miss it</th>
      <th>Selected contract test patterns</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>scripts/</code></td>
      <td>Executed via Node or npm scripts, rarely imported</td>
      <td><code>/^build/</code>, <code>/script/</code>, <code>/^dx-/</code>, <code>/guardrail/</code>, <code>/drift/</code>, <code>/openapi/</code>, <code>/compile-docs/</code></td>
    </tr>
    <tr>
      <td><code>.husky/</code></td>
      <td>Shell hooks read by Git and verified by file-reading tests</td>
      <td><code>/hook-wiring/</code>, <code>/guardrail/</code>, <code>/commit-wizard/</code>, <code>/gate-ordering/</code></td>
    </tr>
    <tr>
      <td><code>docs/agents/</code></td>
      <td>Markdown rules checked by index-parity tests</td>
      <td><code>/^agents-rule-index/</code></td>
    </tr>
    <tr>
      <td><code>vitest.config.*</code></td>
      <td>Config sits in every test graph and must stay bounded</td>
      <td><code>/^vitest-config-esm/</code>, <code>/^coverage-policy-governance/</code></td>
    </tr>
    <tr>
      <td>Root configs (<code>package.json</code>, <code>next.config.ts</code>, <code>tsconfig.json</code>, <code>eslint.config.*</code>, <code>prisma.config.ts</code>)</td>
      <td>Read by toolchains and parsed as JSON or text in tests</td>
      <td><code>/package-manager-config/</code>, <code>/gate-ordering/</code>, <code>/dx-tooling/</code></td>
    </tr>
    <tr>
      <td><code>.github/workflows/</code> and <code>.github/actions/</code></td>
      <td>YAML workflows parsed by 12 CI contract suites</td>
      <td><code>/^ci-/</code>, <code>/^issue-hygiene-workflow/</code>, <code>/^neon-backup-workflow/</code></td>
    </tr>
    <tr>
      <td><code>config/ci-inputs.generated.json</code></td>
      <td>Generated JSON manifest read by 3 CI input suites</td>
      <td><code>/^ci-cache/</code>, <code>/^ci-input-parity/</code>, <code>/^ci-run-policy/</code></td>
    </tr>
  </tbody>
</table>

<p>PR #4410 (commit <code>27145307</code>) added the last two rows after workflow and CI-input edits kept bypassing local tests. Staging <code>.github/workflows/ci.yml</code> or a composite action now selects all 12 workflow contract suites, while staging <code>config/ci-inputs.generated.json</code> selects its 3 contract suites (<code>ci-cache</code>, <code>ci-input-parity</code>, and <code>ci-run-policy</code>). When both are staged together, the resolver deduplicates the list to 12 suites, and <code>__tests__/staged-test-scope.test.ts</code> asserts that every non-importable path class stays strictly below a 40-suite cap so pre-commit never silently degrades back into a full-suite run.</p>
<p>Two implementation details in <code>scripts/test-staged.ts</code> are worth copying verbatim if you adopt this pattern:</p>
<ol>
  <li>Exclude <code>vitest.config.*</code> from the file list handed to <code>vitest related</code>. Because the Vitest config file participates in every test's dependency graph, passing <code>vitest.config.mts</code> directly to <code>vitest related</code> selects the entire test suite and blows past the pre-commit time budget. Filtering it out of <code>graphFiles</code> and letting its dedicated <code>NON_IMPORTABLE_COVERAGE</code> entry select its config and coverage-policy tests keeps the commit fast and still catches bad config edits.</li>
  <li>Strip Git's hook-injected local environment variables before spawning Vitest. When Git invokes <code>.husky/pre-commit</code>, it exports checkout-local variables such as <code>GIT_DIR</code> and <code>GIT_INDEX_FILE</code>. Those variables are needed while running <code>git diff --cached</code>, yet if they leak into child test processes, any unit test that creates a temporary repository with <code>git init</code> and <code>git add</code> in <code>os.tmpdir()</code> will accidentally write to your live checkout's index. Asking Git itself for the authoritative list via <code>git rev-parse --local-env-vars</code> and deleting those keys from the child environment prevents subtle index corruption:</li>
</ol>

<pre><code class="language-typescript">const graphFiles = staged.filter(
  (file) =&gt; CODE_FILE.test(file) &amp;&amp; !/^vitest\\.config\\.[cm]?ts$/u.test(file)
);
const nonImportable = resolveNonImportableTests(cwd, staged);
const files = Array.from(new Set([...graphFiles, ...nonImportable]));

function buildIsolatedTestEnv(
  baseEnv: NodeJS.ProcessEnv,
  cwd: string
): NodeJS.ProcessEnv {
  const testEnv: NodeJS.ProcessEnv = { ...baseEnv };
  const gitLocalVariables = execFileSync(
    "git",
    ["rev-parse", "--local-env-vars"],
    { cwd, encoding: "utf8" }
  );
  for (const key of gitLocalVariables.trim().split(/\\r?\\n/u)) {
    delete testEnv[key];
  }
  return testEnv;
}</code></pre>

<p>The maintenance trade-off with <code>NON_IMPORTABLE_COVERAGE</code> is straightforward: whenever you introduce a new category of non-imported operational files (say, Terraform configs or a new generated manifest), you need to add one row to the table and one assertion to <code>__tests__/staged-test-scope.test.ts</code>. That small registry cost is far cheaper than debugging why a broken workflow file passed pre-commit without running a single test.</p>

<h2>Keeping docs-only CI fast without letting formatting or invariants drift</h2>
<p>The fourth leak shows up in CI path filtering. Skipping Postgres, Playwright shards, and production webpack builds on docs-only pull requests saves significant runner capacity. In <code>.github/workflows/ci.yml</code>, when the <code>changes</code> classifier sees only non-code edits, it routes the pull request to <code>docs-gate</code> on <code>ubuntu-slim</code> with a 10-minute timeout instead of running the full pipeline.</p>
<p>Early on, <code>docs-gate</code> ran documentation drift, Markdown linting, and README checks, while leaving Prettier formatting and repository invariant verification to <code>static-gate</code>. That asymmetry meant a docs-only PR could merge an unformatted Markdown file or break an ADR invariant checked by <code>npm run verify</code>, and nobody noticed until the next unrelated code PR failed in <code>static-gate</code>.</p>
<p>PR #4412 (commit <code>3d3589a9</code>) closed that parity gap without turning <code>docs-gate</code> into a slow runner. First, it restores <code>main</code>'s incremental <code>.prettiercache</code> read-only using <code>actions/cache/restore</code> (never writing PR-scoped caches that would pollute or evict shared entries) and runs <code>npm run format:check -- --cache --cache-location .prettiercache</code>. Second, it runs <code>npm run verify -- --skip-benchmark-evidence</code>, which executes the repository's structural and ADR invariant checks while skipping only the production benchmark check that requires a built artifact:</p>

<pre><code class="language-yaml">  docs-gate:
    name: Docs Gate (Drift, Markdown, README, Format, Invariants)
    needs: changes
    if: github.event_name == 'pull_request' &amp;&amp; needs.changes.outputs.run_docs == 'true'
    runs-on: ubuntu-slim
    timeout-minutes: 10
    permissions:
      contents: read
    steps:
      - name: Restore Prettier Incremental State
        id: prettier-cache
        if: github.event_name != 'workflow_dispatch'
        uses: actions/cache/restore@55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6.1.0
        with:
          path: |
            .eslintcache
            .prettiercache
          key: static-incremental-\${{ hashFiles('package-lock.json') }}-\${{ github.sha }}
          restore-keys: |
            static-incremental-\${{ hashFiles('package-lock.json') }}-

      - name: Check Formatting (Prettier)
        run: npm run format:check -- --cache --cache-location .prettiercache

      - name: Verify ADR Invariants (Without Benchmark Evidence)
        run: npm run verify -- --skip-benchmark-evidence</code></pre>

<p>Everything still fits comfortably on <code>ubuntu-slim</code> within the 10-minute timeout, and docs-only pull requests now face the exact same formatting and invariant bar as code pull requests. When a coding agent updates an ADR, a runbook, or a README, it cannot sneak unformatted prose or broken invariant references onto <code>main</code> through the fast lane.</p>

<h2>Putting the four guardrails together</h2>
<p>Looked at individually, these four fixes look like unrelated housekeeping: deleting two unused helpers, setting <code>config.cache = false</code> in production, adding a regex table to a pre-commit script, and adding two steps to a docs workflow. In practice, they form one continuous boundary around automated engineering work. Static import walks and built-chunk markers keep server-only Node polyfills out of every browser route. Disabling production webpack pack serialization and pinning <code>BUILD_HEAP_MB = 3072</code> with <code>MALLOC_ARENA_MAX = "2"</code> keeps container builds predictable under 8 GB. Explicit non-importable path mappings and stripped Git hook environment variables keep pre-commit tests fast without leaving scripts and workflows unverified. Read-only cached Prettier checks and <code>verify -- --skip-benchmark-evidence</code> keep docs-only fast paths aligned with the main static gate.</p>
<p>If you maintain a Next.js repository where humans and coding agents ship daily, you do not need an elaborate platform team to add these checks. Start with the leak that bit you most recently, turn the invariant into a fast test or config cap, and make sure the fast path enforces the same contract as the slow path.</p>
`.trim(),
};
