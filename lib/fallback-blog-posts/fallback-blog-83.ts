import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-83",
  slug: "commit-bound-build-provenance-and-real-browser-benchmark-gates",
  title:
    "Commit-bound build provenance and real-browser benchmark gates for coding agents",
  dek: "How we bind Next.js builds to clean Git revisions in .next/build-provenance.json, validate BenchmarkEvidence v1 across 2-hour local and 12-hour CI windows, run owned next start browsers with service workers blocked, and replace RegExp route filters with a bounded linear-time matcher.",
  pillar: "agent-first-dx",
  tags: "agent-first-dx, build-provenance, slsa, web-vitals, benchmarking, playwright, nextjs, security",
  published: true,
  reading_time_minutes: 12,
  hero_image_url: null,
  created_at: new Date("2026-12-24T06:00:00.000Z"),
  updated_at: new Date("2026-12-24T06:00:00.000Z"),
  body: `
<p>When a coding agent opens a pull request claiming a route loads in 320 milliseconds with zero layout shift, I want to know four things before I read the diff. Did that measurement run against a real production build or a local development server? Was the working tree clean, or did the build compile uncommitted edits that never made it into the commit? Did an already-running process on port 3000 answer the probe instead of the newly built bundle? And were those numbers captured five minutes ago on the current commit, or copied from a leftover JSON file generated yesterday?</p>
<p>Every one of those failure modes happened to us while automating page performance checks on this repository. Coding agents are fast at running commands, and they are just as fast at reusing whatever happens to sit in <code>.next/</code> or on <code>localhost:3000</code> unless the toolchain refuses ambiguous state. Telling an agent in a prompt to always run a fresh production build works until a retry loop times out, a background dev server is still listening, or a CI shard waits in a runner queue.</p>
<p>Over several iterations we replaced trust-me benchmark output with four linked deterministic contracts. First, <code>scripts/build.js</code> captures commit-bound build provenance in <code>.next/build-provenance.json</code> so a benchmark run can reuse a clean build of the exact current commit without rebuilding blindly. Second, <code>lib/dx/benchmark-evidence.ts</code> defines a versioned <code>BenchmarkEvidence</code> v1 artifact written atomically and checked against dual freshness windows (2 hours locally and 12 hours in GitHub Actions). Third, <code>lib/dx/benchmark-runner.ts</code> and <code>scripts/benchmark-pages.ts</code> enforce an owned <code>next start</code> process and collect W3C Navigation Timing Level 2 and Paint Timing metrics in Chromium with service workers blocked. Fourth, <code>lib/dx/route-filter.ts</code> replaces <code>new RegExp</code> CLI filtering with a bounded linear-time matcher so hostile filter arguments cannot trigger backtracking. None of these pieces require external infrastructure, and each one fails closed when a precondition breaks.</p>

<h2>1. Build provenance capture and validation</h2>
<p>Rebuilding a full Next.js application twice in the same CI pipeline wastes minutes, yet blindly trusting whatever files happen to live inside <code>.next/</code> is worse. A half-finished build, a stale bundle from a previous branch, or a build that ran while the tree had uncommitted edits will produce misleading performance numbers. To solve that cleanly, we borrowed the conceptual model from the <a href="https://slsa.dev/spec/v1.2/provenance">SLSA Provenance specification</a> (note that <a href="https://slsa.dev/spec/v1.0/provenance">SLSA v1.0 Provenance</a> is now retired and v1.2 is current). In SLSA, provenance binds output artifacts to a <code>buildDefinition</code> (including <code>resolvedDependencies</code> such as an exact source commit) and <code>runDetails</code> describing how the build ran.</p>
<p>Our local and CI version is intentionally small and zero-dependency. Before any compilation phase runs, <code>scripts/build.js</code> (lines 118 to 126) records whether <code>app/sentry-tunnel</code> already existed, snapshots the Git revision and dirty flag via <code>captureSourceState()</code>, and deletes any old <code>.next/build-provenance.json</code> via <code>clearBuildProvenance()</code>. Deleting the previous record up front guarantees that a build failing halfway through can never leave behind a stale provenance file that a downstream step mistakes for a completed build.</p>
<p>During Phase 2 (<code>scripts/build.js</code>, lines 328 to 356), the pipeline runs <code>npx --no-install next build --webpack</code>, cleans up any ephemeral Sentry tunnel stub in a <code>finally</code> block (and on process <code>exit</code>), compiles the standalone engine assets in Phase 2.5, and finally writes the version 1 provenance record in Phase 3 via <code>writeBuildProvenance(sourceBeforeBuild)</code>. That Sentry cleanup step (<code>cleanEphemeralSentryTunnel</code> in <code>scripts/build-provenance.js</code>, lines 81 to 95) exists because under <code>VERCEL=1</code> the Sentry Next.js integration writes an untracked <code>app/sentry-tunnel</code> directory and a matching <code>.next/types/app/sentry-tunnel</code> stub during <code>next build</code>. Removing both immediately after compilation keeps the working tree clean for provenance capture and prevents downstream typecheck jobs from tripping over a dangling route import.</p>
<p>Inside <code>scripts/build-provenance.js</code> (lines 21 to 129), <code>writeBuildProvenance</code> reads Next.js's own build identifier from <code>.next/BUILD_ID</code> (the file controlled by <a href="https://nextjs.org/docs/app/api-reference/config/next-config-js/generateBuildId">Next.js <code>generateBuildId</code></a>), captures the Git state a second time after compilation finishes, and writes a JSON record binding the build command, both before-and-after source states, the exact <code>buildId</code>, and an ISO completion timestamp:</p>

<pre><code class="language-js">// scripts/build-provenance.js (lines 98-121, excerpt)
function writeBuildProvenance(before, cwd = process.cwd()) {
  if (underTest()) return null;
  try {
    const buildIdPath = path.join(cwd, ".next", "BUILD_ID");
    const buildId = fs.existsSync(buildIdPath)
      ? fs.readFileSync(buildIdPath, "utf-8").trim()
      : "";
    const after = captureSourceState(cwd);
    const record = {
      version: 1,
      command: "npm run build",
      sourceRevision: before.revision,
      sourceDirty: before.dirty,
      sourceRevisionAfterBuild: after.revision,
      sourceDirtyAfterBuild: after.dirty,
      buildId,
      completedAt: new Date().toISOString(),
    };
    fs.writeFileSync(
      path.join(cwd, BUILD_PROVENANCE_FILE),
      \`\${JSON.stringify(record, null, 2)}\\n\`,
      "utf-8"
    );
    return record;
  } catch (error) { /* warn and return null */ }
}</code></pre>

<p>One subtle detail keeps provenance capture and verification from disagreeing on what counts as a clean tree. Both <code>scripts/build-provenance.js</code> and <code>lib/dx/source-state.ts</code> (lines 7 to 34) define <code>GENERATED_BUILD_ARTIFACTS</code> (currently an empty array now that standalone engine bundles live inside <code>.next/standalone-engine/</code>) and pass those exclusions to <code>git status --porcelain</code> via <code>:(exclude)</code> pathspecs. If a future build step ever has to rewrite a tracked file, both modules must list the exact same exclusion list, and <code>__tests__/build-provenance.test.ts</code> asserts parity between the CommonJS build helper and the TypeScript <code>inspectSourceState()</code> module.</p>
<p>When a benchmark assertion checks whether it can reuse an existing build on disk, <code>validateBuildProvenance</code> in <code>lib/dx/benchmark-runner.ts</code> (lines 45 to 137) enforces six strict conditions:</p>
<ul>
  <li>Schema version must equal <code>1</code> and <code>command</code> must equal <code>"npm run build"</code>.</li>
  <li>The current working tree must be clean (<code>context.source.dirty === false</code>).</li>
  <li>Both <code>sourceRevision</code> and <code>sourceRevisionAfterBuild</code> must match the current Git <code>HEAD</code>, and both <code>sourceDirty</code> and <code>sourceDirtyAfterBuild</code> must be <code>false</code>.</li>
  <li>The recorded <code>buildId</code> must be non-empty and match the literal contents of <code>.next/BUILD_ID</code> on disk.</li>
  <li>The <code>completedAt</code> timestamp must parse cleanly and cannot sit more than 5 minutes ahead of the current clock (catching broken system clocks or forged future timestamps).</li>
  <li>The elapsed age since <code>completedAt</code> must stay within <code>BUILD_PROVENANCE_MAX_AGE_MS</code> (12 hours).</li>
</ul>
<p>If any single check fails, <code>resolveProductionBuild</code> prints the exact validation errors and falls back to running a fresh <code>npm run build</code>. Also note that <code>underTest()</code> skips all provenance reads and writes whenever the <code>VITEST</code> environment variable is set, so unit tests with mocked <code>spawnSync</code> calls can never vouch for whatever stale <code>.next/</code> directory happens to sit on a developer's laptop.</p>

<h2>2. BenchmarkEvidence v1 schema and dual freshness windows</h2>
<p>Provenance tells you where a build came from. A separate contract is needed to prove that a real browser actually measured that build against the required routes and met the performance budgets. That contract lives in <code>lib/dx/benchmark-evidence.ts</code> (lines 6 to 26 and 182 to 378) under <code>BENCHMARK_EVIDENCE_VERSION = 1</code>.</p>
<p>Every production assertion run emits <code>.benchmark-results/benchmark-results.v1.json</code> alongside a human-readable markdown companion. The JSON payload binds the run mode (<code>"production"</code> versus <code>"exploratory"</code>), <code>capturedAt</code> timestamp, Git source revision and clean flag, full build provenance metadata (<code>mode</code>, <code>fresh</code>, <code>sourceRevision</code>, <code>sourceDirty</code>, <code>buildId</code>, <code>command</code>, <code>completedAt</code>), owned target details (<code>url</code>, <code>hostname</code>, <code>port</code>, <code>ownership</code>, <code>serverMode</code>, <code>startupDiagnostics</code>), Chromium browser viewport and throttling profile, warmup and measured sample counts, expected routes, and per-route metric summaries.</p>
<p>Two helper functions enforce the boundary before anything is accepted or persisted. First, <code>createBenchmarkTarget</code> (lines 182 to 205) parses the target URL and rejects anything other than plaintext local <code>http:</code> on <code>localhost</code>, <code>127.0.0.1</code>, or <code>::1</code> with a valid integer port between 1 and 65535. That stops a coding agent from pointing an assertion run at a deployed staging domain or a production URL and calling the result local branch evidence. Second, <code>writeBenchmarkEvidence</code> (lines 341 to 378) writes to a PID-and-timestamp temporary file (<code>.benchmark-results.v1.json.&lt;pid&gt;.&lt;now&gt;.tmp</code>) and atomically swaps it into place with <code>fs.renameSync</code>, so an interrupted run or Ctrl-C can never leave a half-written JSON artifact on disk.</p>
<p>Downstream verification calls <code>validateBenchmarkEvidence</code> (lines 208 to 329), which checks the entire contract end to end: schema shape, <code>mode === "production"</code>, clean tree at both capture and verification time, exact commit SHA match, complete fresh production build provenance, owned production server diagnostics, consistent local target metadata, positive integer viewport and sampling counts, enabled budget assertion, zero missing expected routes, zero over-budget routes, a 60-second future clock-skew ceiling, and a maximum age window.</p>
<p>Freshness windows turned out to be the trickiest operational detail to get right. Locally, a 2-hour cap (<code>BENCHMARK_EVIDENCE_MAX_AGE_MS = 2 * 60 * 60 * 1000</code>) is generous enough to survive a coffee break while still rejecting yesterday's numbers. In GitHub Actions, however, our pipeline runs <code>bench-gate</code> early, uploads the evidence artifact, and only invokes <code>npm run verify</code> inside <code>heavy-gate-report</code> after parallel Playwright shards (up to 30 minutes each) and hosted runner queues finish. When hosted runners backed up, a valid artifact from the exact same clean commit occasionally aged past 2 hours and broke the merge gate for no engineering reason.</p>
<p>Commit <code>392473b9a</code> solved that without weakening revision or clean-tree parity. We added <code>CI_BENCHMARK_EVIDENCE_MAX_AGE_MS</code> (12 hours, matching <code>BUILD_PROVENANCE_MAX_AGE_MS</code>) and wired both <code>checkSubRoutePerformance</code> in <code>lib/dx/doctor.ts</code> (lines 4435 to 4495) and <code>handleVerifyCommand</code> in <code>scripts/dx.ts</code> (lines 365 to 389) to select the 12-hour window only when <code>GITHUB_ACTIONS === "true"</code>:</p>

<pre><code class="language-ts">// lib/dx/doctor.ts (lines 4454-4465)
const { revision, dirty } = inspectSourceState(root);
const maxAgeMs =
  options.maxAgeMs ??
  (getEnv().GITHUB_ACTIONS === "true"
    ? CI_BENCHMARK_EVIDENCE_MAX_AGE_MS
    : BENCHMARK_EVIDENCE_MAX_AGE_MS);
const validation = validateBenchmarkEvidence(evidence, {
  revision,
  dirty,
  maxAgeMs,
  ...(options.now ? { now: options.now } : {}),
});</code></pre>

<table>
  <thead>
    <tr>
      <th>Freshness window</th>
      <th>Constant</th>
      <th>Limit</th>
      <th>Where enforced</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Build provenance reuse</td>
      <td><code>BUILD_PROVENANCE_MAX_AGE_MS</code></td>
      <td>12 hours (plus 5-minute future skew limit)</td>
      <td><code>validateBuildProvenance</code> in <code>lib/dx/benchmark-runner.ts</code></td>
    </tr>
    <tr>
      <td>Local benchmark evidence</td>
      <td><code>BENCHMARK_EVIDENCE_MAX_AGE_MS</code></td>
      <td>2 hours (plus 60-second future skew limit)</td>
      <td><code>validateBenchmarkEvidence</code>, <code>lib/dx/doctor.ts</code>, <code>scripts/dx.ts</code></td>
    </tr>
    <tr>
      <td>CI benchmark evidence</td>
      <td><code>CI_BENCHMARK_EVIDENCE_MAX_AGE_MS</code></td>
      <td>12 hours (only when <code>GITHUB_ACTIONS === "true"</code>)</td>
      <td><code>checkSubRoutePerformance</code> in <code>lib/dx/doctor.ts</code> and <code>handleVerifyCommand</code> in <code>scripts/dx.ts</code></td>
    </tr>
  </tbody>
</table>

<p>Keeping the exact commit SHA and clean-tree checks non-negotiable in both environments means the 12-hour CI window never lets stale code slip through. It only tolerates CI queue latency on the exact same clean commit.</p>

<h2>3. Owned production server and real-browser timing</h2>
<p>Even with clean build provenance and a strict evidence schema, a benchmark script can still measure the wrong process. Suppose a developer already has <code>npm run dev</code> running on port 3000. If a script tries to start <code>next start -p 3000</code>, ignores the <code>EADDRINUSE</code> error, and immediately polls <code>http://localhost:3000/</code>, the HTTP probe returns 200 OK from the development server and the benchmark happily records dev-mode numbers under a production label.</p>
<p><code>runProductionBenchmark</code> in <code>lib/dx/benchmark-runner.ts</code> (lines 201 to 325) and the CLI adapter in <code>scripts/benchmark-pages.ts</code> (lines 69 to 182 and 298 to 390) close that loophole with four explicit guards:</p>
<ol>
  <li>Validate the target with <code>createBenchmarkTarget(options.url)</code> and inspect Git state via <code>inspectSource()</code> before building or spawning anything. Dirty trees and external targets fail immediately.</li>
  <li>Resolve the production build via <code>resolveProductionBuild</code>, reusing <code>.next/</code> only when <code>validateBuildProvenance</code> passes (unless <code>--rebuild</code> was explicitly passed to force a fresh build).</li>
  <li>Spawn the repository's local <code>next</code> binary directly with <code>[nextBin, "start", "-p", String(target.port)]</code>, capture stdout and stderr into a rolling diagnostics buffer, and require two independent readiness signals before measuring: the owned child process must emit <code>Ready in</code> in its own output (<code>server.isReady()</code>), and an HTTP GET probe to <code>/</code> must return a status below 500. If the owned process emits <code>EADDRINUSE</code>, <code>Error:</code>, or <code>Failed to start</code>, <code>waitForProductionServer</code> aborts immediately instead of accepting a pre-existing server on that port.</li>
  <li>Always stop the owned child process with <code>SIGTERM</code> inside a <code>finally</code> block (waiting up to 3 seconds for exit), and re-inspect the Git tree after measurement before passing the assembled <code>BenchmarkEvidence</code> object through <code>validateBenchmarkEvidence</code>.</li>
</ol>
<p>Once the owned production server is ready, <code>lib/dx/page-bench.ts</code> (lines 69 to 74, 208 to 313, and 355 to 395) drives headless Chromium through Playwright. One browser-context option matters more than almost anything else for repeatability: <code>buildBenchmarkContextOptions</code> sets <code>serviceWorkers: "block"</code> on every benchmark context. Our production build ships a Serwist service worker (<code>/sw.js</code>) for offline support. Leaving service workers enabled during multi-run benchmarks causes background precaching traffic and <code>clients.claim()</code> races across reused contexts, which makes run 2 look artificially faster or noisier than run 1.</p>
<p>For each route, <code>measurePageRoute</code> navigates with <code>waitUntil: "load"</code> (retrying once on transient socket resets such as <code>ERR_ABORTED</code> or <code>ERR_CONNECTION_RESET</code>), waits 200 milliseconds for layout shifts and LCP observers to settle, and reads standardized browser performance timelines directly inside <code>page.evaluate</code>:</p>
<ul>
  <li>From <a href="https://www.w3.org/TR/navigation-timing-2/">W3C Navigation Timing Level 2</a> (<code>PerformanceNavigationTiming</code> via <code>performance.getEntriesByType("navigation")</code>), it computes TTFB (<code>responseStart - requestStart</code>, falling back to <code>responseStart - startTime</code>), DOM Content Loaded, full load duration, and transfer size in kilobytes.</li>
  <li>From Paint Timing (<code>performance.getEntriesByType("paint")</code>), it reads <code>first-contentful-paint</code>, falling back to <code>domContentLoaded</code> if paint timing did not fire.</li>
  <li>From the performance timeline, it reads the latest <code>largest-contentful-paint</code> entry and sums <code>layout-shift</code> entries where <code>!entry.hadRecentInput</code> to compute Cumulative Layout Shift (CLS).</li>
</ul>
<p>Across the measured runs, <code>calculateSummary</code> computes median, min, max, and nearest-rank p95 values, and budget assertions compare per-route medians against <code>DEFAULT_THRESHOLDS</code> (lines 69 to 74): <code>TTFB &lt;= 800ms</code>, <code>FCP &lt;= 2000ms</code>, <code>LCP &lt;= 2500ms</code>, and <code>CLS &lt;= 0.1</code>. Those LCP and CLS targets align directly with <a href="https://web.dev/articles/vitals">Google's Web Vitals documentation</a>, which defines good Core Web Vitals as LCP within 2.5 seconds and CLS of 0.1 or less, while our <code>rateFcp</code> helper marks 1800ms as good and <code>DEFAULT_THRESHOLDS.maxFcpMs</code> gives a slight 200ms margin at 2000ms for CI virtualized runners.</p>

<h2>4. Linear-time route filter security and Vitest contract suites</h2>
<p>The benchmark CLI accepts a <code>--routes</code> flag so engineers can profile a subset of routes (for example, <code>^/crf$|proof|^/plat.orm</code>). Originally, that argument went straight into <code>new RegExp(pattern, "i")</code>. Static analysis flagged that immediately under CodeQL alerts 31 and 32 (tracked in issues <code>#3821</code> and <code>#3822</code>): even though the input came from CLI arguments rather than untrusted HTTP traffic, compiling arbitrary user-supplied regular expressions exposes the process to polynomial or exponential backtracking (ReDoS) on nested quantifiers like <code>(a+)+$</code>.</p>
<p>Rather than suppressing the alerts or pulling in a third-party regex engine, we wrote a small, bounded pattern language in <code>lib/dx/route-filter.ts</code> (lines 23 to 170). It keeps every feature operators actually used on the command line: case-insensitive substring matching, <code>|</code> alternatives, edge anchors (<code>^</code> at the start of an alternative and <code>$</code> at the end), <code>.</code> single-character wildcards, and backslash-escaped punctuation. Everything that can cause backtracking is rejected up front at compile time with an explicit error message naming the offending character:</p>

<pre><code class="language-ts">// lib/dx/route-filter.ts (lines 23-44 and 130-150, excerpt)
export const MAX_ROUTE_FILTER_LENGTH = 200;

const UNSUPPORTED = new Set(["*", "+", "?", "{", "}", "(", ")", "[", "]"]);
const ESCAPABLE = /^[^A-Za-z0-9]$/;

export function compileRouteFilter(source: string): RouteFilter {
  if (source.length === 0) throw new Error("--routes requires a pattern.");
  if (source.length > MAX_ROUTE_FILTER_LENGTH) {
    throw new Error(
      \`--routes is limited to \${MAX_ROUTE_FILTER_LENGTH} characters (got \${source.length}).\`
    );
  }
  const alternatives = splitAlternatives(source).map(parseAlternative);
  if (alternatives.some((alternative) => alternative.tokens.length === 0)) {
    throw new Error("--routes has an empty alternative.");
  }
  return {
    source,
    test: (text: string) => {
      const lower = text.toLowerCase();
      return alternatives.some((alternative) =>
        alternativeMatches(alternative, lower)
      );
    },
  };
}</code></pre>

<p>Because each parsed alternative is a flat array of fixed-length tokens (either <code>{ kind: "any" }</code> or <code>{ kind: "char", value }</code>), matching runs in worst-case time proportional to pattern length times input text length with zero backtracking. With <code>MAX_ROUTE_FILTER_LENGTH</code> capped at 200 characters, the runtime is strictly linear in the route string length. Quantifiers (<code>*</code>, <code>+</code>, <code>?</code>, <code>{</code>, <code>}</code>), groups (<code>(</code>, <code>)</code>), character classes (<code>[</code>, <code>]</code>), mid-pattern anchors, trailing backslashes, and non-punctuation escapes like <code>\d</code> throw clear errors instead of silently changing meaning.</p>
<p>All four layers of this system are pinned down by dedicated Vitest contract suites that run without launching a browser or hitting the network:</p>
<ul>
  <li><code>__tests__/build-provenance.test.ts</code> spins up throwaway Git repositories in an OS temp directory, verifies that <code>GENERATED_BUILD_ARTIFACTS</code> matches between <code>scripts/build-provenance.js</code> and <code>lib/dx/source-state.ts</code>, tests clean-tree provenance capture and validation, and verifies ephemeral Sentry tunnel cleanup.</li>
  <li><code>__tests__/benchmark-evidence.test.ts</code> exercises every rejection branch of <code>validateBenchmarkEvidence</code> (development builds, external servers, stale commits, dirty trees, remote targets, missing routes, over-budget medians), checks the 2-hour local and 12-hour CI freshness boundaries, and tests atomic writes via <code>writeBenchmarkEvidence</code>.</li>
  <li><code>__tests__/benchmark-runner.test.ts</code> injects mock dependencies into <code>runProductionBenchmark</code> to verify that invalid targets fail before building, that an occupied port returning HTTP 200 is rejected when <code>server.isReady()</code> is false (<code>EADDRINUSE</code>), that provenance reuse skips redundant builds only when valid, and that <code>server.stop()</code> always runs in <code>finally</code>.</li>
  <li><code>__tests__/benchmark-route-filter-security.test.ts</code> confirms parity with plain regexes across <code>CANONICAL_ROUTES</code>, verifies rejection of quantifiers, groups, character classes, and oversize inputs, and asserts that a hostile-looking allowed filter matches 10,000-character inputs in well under a second.</li>
</ul>

<h2>5. Honest trade-offs and incremental adoption</h2>
<p>Hardening benchmark gates comes with real day-to-day friction, and it is worth naming the trade-offs plainly before copying this pattern into your own repository.</p>
<p>First, requiring a completely clean Git tree for production assertions is occasionally annoying during active tuning. When you are tweaking a font preload or trimming a layout shift, committing every experiment just to run <code>bench:pages --assert</code> slows you down. That is why we keep an explicit exploratory mode (running without <code>--assert</code>) that measures any URL without writing production-valid evidence, while reserving strict provenance and clean-tree enforcement for assertion runs and CI merge gates.</p>
<p>Second, reusing a build for up to 12 hours via <code>.next/build-provenance.json</code> assumes that no ambient environment variable outside Git changed the bundle's runtime behavior between the build and the benchmark. If you switch runtime feature flags or want to rule out any cached build artifact, you have to pass <code>--rebuild</code> explicitly to bypass provenance reuse.</p>
<p>Third, blocking service workers in Playwright gives clean, repeatable cold-navigation numbers, which means it deliberately does not measure repeat-visit service-worker cache latency. If offline cache hit speed is part of your SLA, you need a separate dedicated probe rather than mixing service-worker state into your primary Web Vitals gate.</p>
<p>Fourth, replacing <code>new RegExp</code> with a bounded linear-time matcher means power users lose full regular expression syntax on <code>--routes</code>. In practice, nobody needed lookaheads or character classes to filter twenty route paths, and getting permanent ReDoS immunity with clear error messages was an easy trade.</p>
<p>If your team wants to stop coding agents from reporting stale or dev-mode benchmarks without building all four layers in one sprint, adopt them in this order:</p>
<ol>
  <li>Write a small build-provenance JSON file at the end of your production build script recording commit SHA, clean-tree status before and after build, framework build ID, and completion timestamp, and delete any stale file before compilation starts.</li>
  <li>Define a versioned benchmark evidence JSON schema that binds measured metrics to that commit SHA, build ID, and target URL, and write it atomically via temp file rename so interrupted runs cannot corrupt evidence.</li>
  <li>Enforce owned server startup in your assertion runner: reject non-local URLs and dirty trees up front, require your own child process readiness log alongside an HTTP probe so <code>EADDRINUSE</code> cannot silently measure a dev server, block service workers in headless browser contexts, and stop the child process in <code>finally</code>.</li>
  <li>Split local and CI evidence freshness windows if your CI jobs queue behind parallel test shards, keeping exact commit SHA and clean-tree checks strict in both environments.</li>
  <li>Replace any CLI regex route filter with a length-capped linear-time matcher and lock all four contracts down with fast unit tests.</li>
</ol>
<p>Once these gates sit in your verification pipeline, performance claims in pull requests stop being anecdotes. Every passing check traces back through a single chain of evidence: a clean commit, a verified production build ID, an owned production server, a service-worker-free browser navigation, and a fresh, atomically written JSON contract.</p>

<h2>References</h2>
<ul>
  <li><a href="https://slsa.dev/spec/v1.2/provenance">SLSA Provenance v1.2 Specification</a> (and retired <a href="https://slsa.dev/spec/v1.0/provenance">SLSA Provenance v1.0</a>): Attestation model binding build artifacts to <code>buildDefinition</code>, <code>resolvedDependencies</code>, and <code>runDetails</code>.</li>
  <li><a href="https://nextjs.org/docs/app/api-reference/config/next-config-js/generateBuildId">Next.js <code>generateBuildId</code> API Reference</a>: Official documentation for the build identifier written to <code>.next/BUILD_ID</code> to identify the served production build.</li>
  <li><a href="https://www.w3.org/TR/navigation-timing-2/">W3C Navigation Timing Level 2</a>: Specification defining the <code>navigation</code> performance entry and <code>PerformanceNavigationTiming</code> timestamps read during browser benchmarking.</li>
  <li><a href="https://web.dev/articles/vitals">Google Web Vitals Documentation</a>: Core Web Vitals definitions and good thresholds for Largest Contentful Paint (2.5 seconds or less) and Cumulative Layout Shift (0.1 or less).</li>
</ul>
`,
};
