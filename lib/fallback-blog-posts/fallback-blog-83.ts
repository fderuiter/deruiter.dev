import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-83",
  slug: "commit-bound-build-provenance-and-real-browser-benchmark-gates",
  title:
    "Commit-Bound Build Provenance and Real-Browser Benchmark Gates for Coding Agents",
  dek: "How to bind production builds to clean Git revisions, validate versioned benchmark evidence across 2-hour local and 12-hour CI windows, enforce owned production servers with service workers blocked, and replace regex route filters with a linear-time matcher.",
  pillar: "agent-first-dx",
  tags: "agent-first-dx, build-provenance, slsa, web-vitals, benchmarking, playwright, nextjs, security",
  published: true,
  reading_time_minutes: 13,
  hero_image_url: null,
  created_at: new Date("2026-12-24T06:00:00.000Z"),
  updated_at: new Date("2026-12-31T13:35:00.000Z"),
  body: `
<p>Performance claims from coding agents are only trustworthy when the toolchain binds every measured metric to a clean Git commit, a verified production build identifier, an owned production server, a service-worker-free browser navigation, and an atomically written evidence file. Without those deterministic contracts in place, coding agents will happily reuse stale build directories, benchmark a leftover development server on localhost, or recycle yesterday's JSON numbers while opening a pull request that looks green.</p>

<p>When a coding agent opens a pull request claiming a route loads in 320 milliseconds with zero layout shift, I want four questions answered before I read the diff. Did that measurement run against a real production bundle or a local development server? Was the working tree clean, or did the build compile uncommitted edits that never made it into the commit? Did an already-running process on port 3000 answer the probe instead of the newly built bundle? And were those numbers captured minutes ago on the current commit, or copied from a leftover file generated yesterday?</p>

<p>Every one of those failure modes happened to us while automating page performance checks on <a href="/platform">the platform</a>. As I noted in <a href="/blog/what-agent-first-tooling-actually-requires">what agent-first tooling actually requires</a>, coding agents are fast at running commands, and they are just as fast at reusing whatever happens to sit on disk or on a local port unless the toolchain refuses ambiguous state. Telling an agent in a prompt to always run a fresh production build works until a retry loop times out, a background development server is still listening, or a CI shard waits in a runner queue.</p>

<p>Over several iterations we replaced trust-me benchmark output with four linked deterministic contracts: commit-bound build provenance, a versioned benchmark evidence schema with dual freshness windows, an owned production server runner with real Chromium Web Vitals capture, and a bounded linear-time route filter that eliminates regular-expression backtracking. None of these pieces require external infrastructure, and each one fails closed when a precondition breaks.</p>

<h2>Commit-bound build provenance capture and validation</h2>

<p>Rebuilding a full Next.js application twice in the same CI pipeline wastes minutes, yet blindly trusting whatever files happen to live inside the build output directory is worse. A half-finished build, a stale bundle from a previous branch, or a build that ran while the tree had uncommitted edits will produce misleading performance numbers. To solve that cleanly, we borrowed the conceptual model from the <a href="https://slsa.dev/spec/v1.2/provenance">SLSA Provenance specification</a> (noting that <a href="https://slsa.dev/spec/v1.0/provenance">SLSA v1.0 Provenance</a> is now retired and v1.2 is current). In SLSA, provenance binds output artifacts to a build definition (including resolved dependencies such as an exact source commit) and run details describing how the build executed.</p>

<p>Our local and CI version is intentionally small and zero-dependency. Before compilation begins, the build pipeline snapshots the current Git revision and working-tree cleanliness flag, and immediately deletes any previous provenance file on disk. Deleting the old record up front guarantees that a build failing halfway through can never leave behind a stale provenance file that a downstream step mistakes for a completed build.</p>

<p>After compilation succeeds, the pipeline cleans up any ephemeral build-time telemetry tunnel stubs that third-party integrations may have generated during compilation so the working tree remains clean and downstream typechecking never trips over a dangling route. It then reads Next.js's own build identifier (controlled by <a href="https://nextjs.org/docs/app/api-reference/config/next-config-js/generateBuildId">Next.js generateBuildId</a>), captures the Git state a second time after compilation finishes, and writes a versioned JSON provenance record binding the build command, both before-and-after source revisions and cleanliness flags, the exact build identifier, and an ISO completion timestamp.</p>

<p>One subtle detail keeps provenance capture and downstream verification from disagreeing on what counts as a clean tree. Both the build script and the verification tooling share the exact same path exclusion list when inspecting Git status, and a contract test asserts parity between them. Whenever a benchmark assertion checks whether it can reuse an existing production build on disk, it enforces six strict conditions:</p>

<ul>
  <li>The provenance schema version equals 1 and the recorded command matches the production build command.</li>
  <li>The current working tree is completely clean at verification time.</li>
  <li>Both the pre-build and post-build source revisions match the current Git head commit, and both pre-build and post-build cleanliness flags are clean.</li>
  <li>The recorded build identifier is non-empty and matches the literal build identifier file currently on disk.</li>
  <li>The completion timestamp parses cleanly and does not sit more than 5 minutes ahead of the current clock, catching broken system clocks or forged future timestamps.</li>
  <li>The elapsed age since completion stays within a 12-hour reuse ceiling.</li>
</ul>

<p>If any single check fails, the runner prints the exact validation errors and falls back to executing a fresh production build. The provenance helper also skips all reads and writes whenever unit tests are active, so mocked test runs can never vouch for whatever stale build directory happens to sit on a developer's laptop.</p>

<h2>Versioned benchmark evidence and dual freshness windows</h2>

<p>Build provenance tells you where a compiled bundle came from. A separate contract is needed to prove that a real browser actually measured that bundle against the required routes and met the performance budgets. Every production assertion run emits a versioned JSON evidence artifact alongside a human-readable markdown companion.</p>

<p>That evidence payload binds the run mode (production versus exploratory), capture timestamp, Git source revision and clean flag, full build provenance metadata, owned local server diagnostics, Chromium browser viewport and throttling profile, warmup and measured sample counts, expected routes, and per-route metric summaries.</p>

<p>Two guards protect the evidence boundary before anything is accepted or persisted. First, target validation parses the benchmark URL and rejects anything other than plaintext local HTTP on loopback addresses (localhost, 127.0.0.1, or IPv6 loopback) with a valid integer port between 1 and 65535. That stops a coding agent from pointing an assertion run at a deployed staging domain or a production URL and calling the result local branch evidence. Second, evidence persistence writes to a process-and-timestamp temporary file and atomically renames it into place, so an interrupted run or Ctrl-C can never leave a half-written JSON artifact on disk.</p>

<p>Downstream verification checks the entire contract end to end: schema shape, production mode, clean tree at both capture and verification time, exact commit SHA match, complete fresh production build provenance, owned production server diagnostics, consistent local target metadata, positive integer viewport and sampling counts, enabled budget assertion, zero missing expected routes, zero over-budget routes, a 60-second future clock-skew ceiling, and a maximum age window.</p>

<p>Freshness windows turned out to be the trickiest operational detail to get right. Locally, a 2-hour cap is generous enough to survive a coffee break while still rejecting yesterday's numbers. In GitHub Actions, however, our pipeline runs the benchmark gate early, uploads the evidence artifact, and only invokes the final verification summary after parallel end-to-end test shards (up to 30 minutes each) and hosted runner queues finish. When hosted runners backed up, a valid artifact from the exact same clean commit occasionally aged past 2 hours and broke the merge gate for no engineering reason.</p>

<p>Splitting local and CI freshness windows solved that without weakening revision or clean-tree parity:</p>

<table>
  <thead>
    <tr>
      <th>Evidence contract</th>
      <th>Freshness ceiling</th>
      <th>Future clock-skew ceiling</th>
      <th>When applied</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Build provenance reuse</td>
      <td>12 hours</td>
      <td>5 minutes</td>
      <td>Deciding whether an existing clean production build on disk can be reused.</td>
    </tr>
    <tr>
      <td>Local benchmark evidence</td>
      <td>2 hours</td>
      <td>60 seconds</td>
      <td>All local developer and coding-agent verification runs.</td>
    </tr>
    <tr>
      <td>CI benchmark evidence</td>
      <td>12 hours</td>
      <td>60 seconds</td>
      <td>Only when running inside GitHub Actions with an exact clean-tree commit match.</td>
    </tr>
  </tbody>
</table>

<p>Keeping the exact commit SHA and clean-tree checks non-negotiable in both environments means the 12-hour CI window never lets stale code slip through. It only tolerates CI queue latency on the exact same clean commit.</p>

<h2>Owned production servers and real-browser Web Vitals</h2>

<p>Even with clean build provenance and a strict evidence schema, a benchmark script can still measure the wrong process. Suppose a developer already has a development server running on port 3000. If a benchmark runner tries to launch a production server on port 3000, ignores the address-in-use error, and immediately polls localhost port 3000, the HTTP probe returns 200 OK from the development server and the benchmark happily records dev-mode numbers under a production label.</p>

<p>Closing that loophole requires four explicit runtime guards in the assertion runner:</p>

<ol>
  <li>Validate the local loopback target and inspect Git working-tree cleanliness before building or spawning anything. Dirty trees and external targets fail immediately.</li>
  <li>Resolve the production build by reusing the existing build output only when all six provenance checks pass, unless the caller explicitly requested a forced rebuild.</li>
  <li>Spawn the repository's local production server directly on the target port, capture its stdout and stderr into a rolling diagnostics buffer, and require two independent readiness signals before measuring: the owned child process must emit its own ready banner in stdout, and an HTTP GET probe to the root route must return a non-5xx status. If the owned process emits an address-in-use error or startup failure, the runner aborts immediately instead of accepting a pre-existing server on that port.</li>
  <li>Always terminate the owned child process cleanly in a teardown block (waiting up to 3 seconds for exit), and re-inspect the Git tree after measurement before passing the assembled evidence through full validation.</li>
</ol>

<p>Once the owned production server is ready, headless Chromium drives each route through Playwright. One browser-context setting matters more than almost anything else for repeatability: blocking service workers on every benchmark context. Our production build ships an offline service worker. Leaving service workers enabled during multi-run benchmarks causes background precaching traffic and client-claim races across reused contexts, making run 2 look artificially faster or noisier than run 1.</p>

<p>For each route, the runner navigates until full load (retrying once on transient socket resets), waits 200 milliseconds for layout shifts and Largest Contentful Paint observers to settle, and reads standardized browser performance timelines directly from the page:</p>

<ul>
  <li>From <a href="https://www.w3.org/TR/navigation-timing-2/">W3C Navigation Timing Level 2</a>, it computes Time to First Byte (response start minus request start, falling back to response start minus start time), DOM Content Loaded, full load duration, and transfer size in kilobytes.</li>
  <li>From Paint Timing, it reads First Contentful Paint, falling back to DOM Content Loaded if paint timing did not fire.</li>
  <li>From the performance timeline, it reads the latest Largest Contentful Paint entry and sums layout-shift entries without recent user input to compute Cumulative Layout Shift (CLS).</li>
</ul>

<p>Across the measured samples, the runner computes median, minimum, maximum, and nearest-rank p95 values, comparing per-route medians against explicit budgets: TTFB at or below 800 ms, FCP at or below 2000 ms, LCP at or below 2500 ms, and CLS at or below 0.1. Those LCP and CLS targets align directly with <a href="https://web.dev/articles/vitals">Google's Web Vitals documentation</a>, which defines good Core Web Vitals as LCP within 2.5 seconds and CLS of 0.1 or less, while our FCP rating marks 1800 ms as good and gives a 200 ms margin at 2000 ms for virtualized CI runners.</p>

<h2>Linear-time route filtering and contract testing</h2>

<p>The benchmark CLI accepts a route-filter argument so engineers can profile a subset of routes during debugging. Originally, that argument went straight into a dynamic regular expression constructor. Static security analysis flagged that pattern immediately: even though the input came from CLI arguments rather than untrusted HTTP traffic, compiling arbitrary user-supplied regular expressions exposes the process to polynomial or exponential backtracking (ReDoS) on nested quantifiers.</p>

<p>Rather than suppressing the security alerts or pulling in a heavy third-party regex engine, we replaced dynamic regular expressions with a small, bounded pattern matcher. It keeps every feature operators actually use on the command line: case-insensitive substring matching, pipe-delimited alternatives, start and end anchors, single-character wildcards, and backslash-escaped punctuation. Everything that can trigger backtracking (quantifiers, capture groups, character classes, mid-pattern anchors, trailing backslashes, and non-punctuation escapes) is rejected up front at compile time with an explicit error message naming the offending character.</p>

<p>Because each parsed alternative compiles into a flat array of fixed-length match tokens (either a literal character or a single-character wildcard), matching runs in worst-case time proportional to pattern length times input text length with zero backtracking. Capping filter length at 200 characters keeps runtime strictly linear in the route string length and guarantees that even hostile-looking allowed patterns evaluate 10,000-character inputs in milliseconds.</p>

<p>All four layers of this system are pinned down by fast, offline unit contract suites that run without launching a browser or hitting the network. Throwaway Git repositories in OS temp directories verify clean-tree provenance capture and ephemeral tunnel cleanup. Evidence unit tests exercise every rejection branch (development builds, external servers, stale commits, dirty trees, remote targets, missing routes, over-budget medians, and atomic writes). Runner tests inject mock server handles to confirm that an occupied port returning HTTP 200 still fails when the owned child process never reported ready. Filter security tests verify exact parity on canonical routes and strict rejection of backtracking syntax.</p>

<h2>Honest trade-offs and incremental adoption</h2>

<p>Hardening benchmark gates comes with real day-to-day friction, and it is worth naming the trade-offs plainly before copying this pattern into your own repository.</p>

<p>First, requiring a completely clean Git tree for production assertions is occasionally annoying during active tuning. When you are tweaking a font preload or trimming a layout shift, committing every experiment just to run an asserted benchmark slows you down. That is why we keep an explicit exploratory mode that measures any local URL without writing production-valid evidence, while reserving strict provenance and clean-tree enforcement for assertion runs and CI merge gates.</p>

<p>Second, reusing a production build for up to 12 hours assumes that no ambient environment variable outside Git changed the bundle's runtime behavior between the build and the benchmark. If you flip runtime feature flags or want to rule out any cached build artifact, you have to force a fresh rebuild explicitly.</p>

<p>Third, blocking service workers in headless Chromium gives clean, repeatable cold-navigation numbers, which means it deliberately does not measure repeat-visit service-worker cache latency. If offline cache hit speed is part of your SLA, you need a separate dedicated probe rather than mixing service-worker state into your primary Web Vitals gate.</p>

<p>Fourth, replacing dynamic regular expressions with a bounded linear-time matcher means power users lose full regular-expression syntax when filtering routes. In practice, nobody needed lookaheads or character classes to filter twenty route paths, and getting permanent ReDoS immunity with clear error messages was an easy trade.</p>

<p>If your team wants to stop coding agents from reporting stale or dev-mode benchmarks without building all four layers in one sprint, adopt them in this order:</p>

<ol>
  <li>Write a small build-provenance JSON file at the end of your production build script recording commit SHA, clean-tree status before and after build, framework build ID, and completion timestamp, and delete any stale file before compilation starts.</li>
  <li>Define a versioned benchmark evidence JSON schema that binds measured metrics to that commit SHA, build ID, and local loopback target URL, and write it atomically via temp-file rename so interrupted runs cannot corrupt evidence.</li>
  <li>Enforce owned server startup in your assertion runner: reject non-local URLs and dirty trees up front, require your own child process readiness log alongside an HTTP probe so an address-in-use conflict cannot silently measure a dev server, block service workers in headless browser contexts, and stop the child process in teardown.</li>
  <li>Split local and CI evidence freshness windows if your CI jobs queue behind parallel test shards, keeping exact commit SHA and clean-tree checks strict in both environments.</li>
  <li>Replace any CLI dynamic regex route filter with a length-capped linear-time matcher and lock all four contracts down with fast unit tests.</li>
</ol>

<p>Once these gates sit in your verification pipeline, performance claims in pull requests become verifiable engineering records. Every passing check traces back through a single chain of evidence: a clean commit, a verified production build ID, an owned production server, a service-worker-free browser navigation, and a fresh, atomically written JSON contract.</p>

<h2>References</h2>

<ul>
  <li><a href="https://slsa.dev/spec/v1.2/provenance">SLSA Provenance v1.2 Specification</a> (and retired <a href="https://slsa.dev/spec/v1.0/provenance">SLSA Provenance v1.0</a>): Attestation model binding build artifacts to build definitions, resolved dependencies, and run details.</li>
  <li><a href="https://nextjs.org/docs/app/api-reference/config/next-config-js/generateBuildId">Next.js generateBuildId API Reference</a>: Official documentation for the build identifier written during production compilation to identify the served build.</li>
  <li><a href="https://www.w3.org/TR/navigation-timing-2/">W3C Navigation Timing Level 2</a>: Specification defining navigation performance entries and timestamps read during real-browser benchmarking.</li>
  <li><a href="https://web.dev/articles/vitals">Google Web Vitals Documentation</a>: Core Web Vitals definitions and good thresholds for Largest Contentful Paint (2.5 seconds or less) and Cumulative Layout Shift (0.1 or less).</li>
</ul>
`,
};
