import { compileTerms } from "./term-compiler";

/**
 * Raw blog post data shape conforming to the BlogPost Prisma model.
 */
export interface BlogPostData {
  id: string;
  slug: string;
  title: string;
  dek: string;
  body: string;
  pillar: string;
  tags: string;
  published: boolean;
  reading_time_minutes: number | null;
  hero_image_url: string | null;
  created_at: Date;
  updated_at: Date;
}

// Review post prose against docs/agents/writing.md before it ships;
// the wording guards in __tests__/ still apply (#3041).
const rawFallbackBlogPosts: BlogPostData[] = [
  {
    id: "fallback-blog-48",
    slug: "callback-registries-and-prisma-summary-projections",
    title:
      "Cutting hidden bytes with callback registries and Prisma summary projections",
    dek: "How inverting a client cache-invalidation import and narrowing an ORM list query stopped shared UI shells and index routes from shipping megabytes of unneeded code and HTML.",
    pillar: "field-notes",
    tags: "nextjs, webpack, prisma, redis, bundle-size, dependency-inversion, caching, performance, architecture",
    published: true,
    reading_time_minutes: 10,
    hero_image_url: null,
    created_at: new Date("2026-12-19T22:00:00.000Z"),
    updated_at: new Date("2026-12-19T22:00:00.000Z"),
    body: `
<p>Most payload bloat in web applications comes from defaults that are completely reasonable on day one and quietly expensive a year later. On the client, an ES module import inside a shared hook tells the bundler to pull the entire transitive dependency tree of that target module into every route that renders the hook. On the server, an ORM query without an explicit column list tells the database driver to return every scalar column on every matching row, even when the calling page only renders titles and dates. Both defaults over-ship bytes until you replace them with explicit boundaries.</p>
<p>I ran into both failure modes on <code>deruiter.dev</code> during the same week. First, a typography toggle hook shared by the global navigation shell was statically importing a text-layout engine and graphics utility module so it could clear four caches when a reader switched fonts. Second, the blog listing service was reading and caching full HTML article bodies from Postgres and Upstash Redis for routes that only needed card metadata or sitemap URLs. Fixing them required two different mechanisms, a 25-line zero-dependency callback registry on the client (PR #4430, commit <code>9f4be856</code>) and a dedicated Prisma <code>select</code> projection paired with multi-key Redis eviction on the server (PR #4428, commit <code>75a4edf4</code>), yet the underlying engineering principle is identical: stop letting convenience edges decide what crosses the wire.</p>

<h2>Why default module graphs and default scalar reads drift</h2>
<p>When a feature is small, direct coupling feels clean. If switching from the default font stack to OpenDyslexic needs to flush canvas and text-measurement caches so layouts reflow cleanly, importing those caches directly in <code>useFontPreference</code> takes five lines and gives you immediate TypeScript autocomplete. Similarly, if your blog has four posts, calling <code>prisma.blogPost.findMany</code> without a <code>select</code> clause keeps one shared TypeScript type across the index page, the sitemap, and the article detail route.</p>
<p>The cost shows up later because neither the bundler nor the ORM knows your architectural intent. In a Next.js App Router application (running <code>next</code> <code>16.5.3</code> here), the <a href="https://nextjs.org/docs/app/getting-started/server-and-client-components">Next.js Server and Client Components documentation</a> explains that every module imported into a Client Component becomes part of that component's client module graph and ships in the client bundle. Once a shared shell component imports a hook, every static import inside that hook rides along on every page.</p>
<p>Tree shaking does not rescue you when the imported module runs setup code at load time. As the <a href="https://webpack.js.org/guides/tree-shaking/">webpack Tree Shaking guide</a> notes, dead-code elimination relies on static ES2015 module syntax and <code>sideEffects</code> metadata. When a graphics module initializes module-level caches and attaches a window resize listener on import, the bundler has to keep that module alive even if the caller only wanted to invoke <code>.clear()</code> on a cache map.</p>
<p>The database side has the same default bias. According to the <a href="https://www.prisma.io/docs/orm/v7/prisma-client/queries/select-fields">Prisma ORM v7 Select fields documentation</a> (we run <code>@prisma/client</code> <code>^7.10.1</code>), Prisma Client returns all scalar fields by default when you query a model, and recommends explicit <code>select</code> objects when you want smaller query results. On a blog table where the <code>body</code> column holds tens of kilobytes of rendered HTML per article, omitting <code>select</code> means every index render, related-posts lookup, and sitemap rebuild drags every article body out of Postgres, serializes it into JSON for Redis, and deserializes it back in memory only to throw the <code>body</code> string away.</p>

<h2>Part 1: inverting client cache invalidation with a zero-dependency registry</h2>
<p>Before commit <code>9f4be856</code>, <code>hooks/useFontPreference.tsx</code> managed the persistent typography preference (default font stack versus OpenDyslexic) and updated the <code>data-font-mode</code> attribute on <code>document.documentElement</code>. To keep measured text heights accurate after a font switch, it imported <code>clearCache</code> from <code>@chenglou/pretext</code> and four LRU caches (<code>cssPropertyCache</code>, <code>fontConfigCache</code>, <code>textPrepareCache</code>, and <code>textLayoutCache</code>) directly from <code>lib/graphics-engine.ts</code>.</p>
<p>The catch is where <code>useFontPreference</code> is called. Four global shell components import that hook: <code>components/Footer.tsx</code>, <code>components/CommandPalette.tsx</code>, <code>components/SkipToContent.tsx</code>, and <code>components/nav/PreferencesMenu.tsx</code>. Because those shells mount across the site, every route inherited a static dependency on <code>@chenglou/pretext</code> and <code>lib/graphics-engine.ts</code>, even plain documentation or blog pages that never mount a canvas or run Pretext layout measurements.</p>
<p>Flipping the direction of that dependency took 25 lines in <code>lib/font-cache-registry.ts</code>:</p>

<pre><code class="language-ts">const invalidators = new Set&lt;() =&gt; void&gt;();

export function registerFontCacheInvalidator(callback: () =&gt; void): () =&gt; void {
  invalidators.add(callback);
  return () =&gt; {
    invalidators.delete(callback);
  };
}

export function invalidateFontCaches(): void {
  for (const invalidate of invalidators) {
    invalidate();
  }
}</code></pre>

<p>The registry has zero imports of its own. It stores callbacks in a <code>Set&lt;() =&gt; void&gt;</code>, which deduplicates identical function references automatically and returns an idempotent unsubscribe closure for callers that need explicit teardown. When no font-dependent feature module has loaded on the current route, <code>invalidateFontCaches()</code> iterates over an empty set and returns immediately.</p>

<h3>Rewiring the hook and self-registering feature modules</h3>
<p>With the registry in place, <code>hooks/useFontPreference.tsx</code> dropped both heavy imports and kept only <code>invalidateFontCaches</code> from <code>@/lib/font-cache-registry</code>:</p>

<pre><code class="language-ts">import { useCallback, useEffect } from "react";
import { usePersistentState } from "@/hooks/usePersistentState";
import { invalidateFontCaches } from "@/lib/font-cache-registry";

// Inside useFontPreference():
const clearAllFontCaches = useCallback(() =&gt; {
  invalidateFontCaches();
}, []);</code></pre>

<p>Now each module that actually owns a font-sensitive cache registers its own cleanup callback when that module loads. In <code>lib/graphics-engine.ts</code>, the four bounded LRU caches and Pretext's <code>clearCache</code> register right below their declarations:</p>

<pre><code class="language-ts">import { registerFontCacheInvalidator } from "./font-cache-registry";

export const textPrepareCache = new LRUCache&lt;string, PreparedText&gt;(500);
export const textLayoutCache = new LRUCache&lt;
  string,
  { height: number; lineCount: number }
&gt;(2000);
export const cssPropertyCache = new LRUCache&lt;string, string&gt;(100);
export const fontConfigCache = new LRUCache&lt;string, unknown&gt;(100);

registerFontCacheInvalidator(() =&gt; {
  cssPropertyCache.clear();
  fontConfigCache.clear();
  textPrepareCache.clear();
  textLayoutCache.clear();
  clearCache();
});</code></pre>

<p>Interactive widgets that talk to Pretext directly follow the same contract. In <code>components/stack/PretextBenchmarkLab.tsx</code>, line 16 calls <code>registerFontCacheInvalidator(clearCache)</code> at module scope. Because the registry is backed by a <code>Set</code>, if both <code>lib/graphics-engine.ts</code> and <code>PretextBenchmarkLab.tsx</code> are loaded in the same session, registering the same <code>clearCache</code> reference is harmless, and if a visitor only loads a route without either module, neither bundle ever downloads.</p>

<h3>Guarding the boundary against accidental regressions</h3>
<p>Dependency inversion is easy to undo by mistake six months later when someone adds a new cache and imports it straight into the preference hook. To stop that edge from creeping back in, <code>__tests__/font-cache-registry.test.ts</code> pairs behavioral tests (empty registry no-op, unsubscribe cleanup, and <code>Set</code> deduplication) with two static source assertions:</p>

<pre><code class="language-ts">it("keeps lib/font-cache-registry.ts free of imports", () =&gt; {
  const registrySource = fs.readFileSync(
    path.join(process.cwd(), "lib/font-cache-registry.ts"),
    "utf8"
  );
  expect(registrySource).not.toMatch(/^\s*import\s+/m);
  expect(registrySource).not.toMatch(/\brequire\s*\(/);
});

it("isolates hooks/useFontPreference.tsx from static Pretext and graphics-engine imports", () =&gt; {
  const hookSource = fs.readFileSync(
    path.join(process.cwd(), "hooks/useFontPreference.tsx"),
    "utf8"
  );
  expect(hookSource).not.toContain("@chenglou/pretext");
  expect(hookSource).not.toContain("@/lib/graphics-engine");
  expect(hookSource).not.toContain("lib/graphics-engine");
  expect(hookSource).toContain("@/lib/font-cache-registry");
});</code></pre>

<p>Reading the source file in a unit test takes a few milliseconds and fails in CI before a bundle regression ever reaches a production build.</p>

<h3>Trade-offs of module-level self-registration</h3>
<p>Self-registration is small and fast, yet it carries real trade-offs that are worth spelling out before you copy the pattern everywhere:</p>
<ul>
  <li>Calling <code>registerFontCacheInvalidator</code> at top-level module scope makes the registering module side-effectful. Bundlers must preserve that side effect whenever the module is imported, which is acceptable for a module that already owns mutable module-level caches, though it would be a poor fit for a pure utility library you expect to tree-shake aggressively.</li>
  <li>Long-lived module singletons outlive individual React component lifecycles. During fast refresh (hot module replacement) in development or across unit tests, stale callbacks can accumulate if a module re-evaluates without clearing its previous registration. In tests, <code>vi.resetModules()</code> in <code>beforeEach</code> isolates the registry cleanly; for component-scoped caches, you should register inside an effect and invoke the returned unsubscribe function during cleanup rather than registering at module top level.</li>
  <li>The indirection hides who listens to a font change if you only read <code>hooks/useFontPreference.tsx</code>. Searching the repository for <code>registerFontCacheInvalidator</code> recovers the full list immediately, which is fine for two or three modules, though a large application with dozens of subscribers would want structured tracing around each invalidator call.</li>
</ul>

<h2>Part 2: narrowing database and Redis payloads with Prisma summary projections</h2>
<p>While the client change cut unnecessary JavaScript out of shared shells, the server side had an analogous default-overfetch problem in the blog read path. Three routes need the full list of published blog posts without ever rendering an article body: <code>app/blog/page.tsx</code> renders the archive cards, <code>app/blog/[slug]/page.tsx</code> computes related posts and static params, and <code>app/sitemap.ts</code> emits canonical URLs and last-modified timestamps.</p>
<p>Previously, all three callers went through <code>getAllPublishedBlogPosts()</code> backed by <code>ListPublishedBlogPostsHandler</code>. That handler queried <code>prisma.blogPost.findMany({ where: { published: true }, orderBy: { created_at: "desc" } })</code> with no <code>select</code> clause and wrote the entire array, complete with every multi-kilobyte HTML <code>body</code>, into the Redis key <code>blog:all_published</code>. Every time a new deep dive landed in the catalog, the Postgres transfer, the Redis payload, and the JSON parse cost grew linearly with total prose length.</p>

<h3>Defining an explicit 11-field Prisma select and dedicated Redis key</h3>
<p>PR #4428 (commit <code>75a4edf4</code>) introduced a dedicated vertical slice in <code>lib/services/blog/list-published-blog-post-summaries/handler.ts</code>. Instead of fetching full rows and stripping <code>body</code> in JavaScript, <code>ListPublishedBlogPostSummariesHandler</code> pushes the projection all the way down to Postgres through <code>BLOG_POST_SUMMARY_SELECT</code>:</p>

<pre><code class="language-ts">export const BLOG_POST_SUMMARY_SELECT = {
  id: true,
  slug: true,
  title: true,
  dek: true,
  pillar: true,
  tags: true,
  published: true,
  reading_time_minutes: true,
  hero_image_url: true,
  created_at: true,
  updated_at: true,
} as const;</code></pre>

<p>Those 11 scalar fields match everything a listing card, related-posts ranker, or sitemap entry needs, while leaving <code>body</code> completely out of the SQL <code>SELECT</code> list. The handler queries Prisma with <code>select: BLOG_POST_SUMMARY_SELECT</code>, merges any published static fallback entries whose slugs are not shadowed by database records, sorts newest-first with deterministic slug tie-breaking, and caches the projected array under a separate scoped Redis key, <code>blog:all_published_summaries</code>, with a 3,600-second TTL and a 1,500 ms timeout guard:</p>

<pre><code class="language-ts">const cacheKey = getScopedRedisKey("blog:all_published_summaries");

// Cache miss path
const records = await this.blogPosts.findMany({
  where: { published: true },
  select: BLOG_POST_SUMMARY_SELECT,
  orderBy: { created_at: "desc" },
});

// After merging non-shadowed fallback summaries and sorting newest-first
await withRedisTimeout(
  redis.set(cacheKey, merged, { ex: 3600 }),
  1500,
  "Redis cache write timeout"
);</code></pre>

<p>In <code>lib/blog/index.ts</code>, <code>getAllPublishedBlogPosts()</code> now delegates directly to <code>new ListPublishedBlogPostSummariesHandler().execute()</code> and maps each record to <code>BlogPostSummary</code>. Because <code>app/blog/page.tsx</code>, <code>app/blog/[slug]/page.tsx</code>, and <code>app/sitemap.ts</code> all call <code>getAllPublishedBlogPosts()</code>, routing that facade to the summary slice updated all three callers in one move while leaving <code>getBlogPostBySlug(slug)</code> (and its single-post cache key <code>blog:slug:&lt;slug&gt;</code>) untouched for full article reads.</p>

<table>
  <thead>
    <tr>
      <th>Read path</th>
      <th>Handler</th>
      <th>Redis key</th>
      <th>Includes HTML body</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Blog archive, related posts, sitemap</td>
      <td><code>ListPublishedBlogPostSummariesHandler</code></td>
      <td><code>blog:all_published_summaries</code></td>
      <td>No (11 scalar fields via <code>BLOG_POST_SUMMARY_SELECT</code>)</td>
    </tr>
    <tr>
      <td>Single article detail page</td>
      <td><code>GetPublishedBlogPostHandler</code></td>
      <td><code>blog:slug:&lt;slug&gt;</code></td>
      <td>Yes (single row by unique slug)</td>
    </tr>
    <tr>
      <td>Full-post list (legacy / full consumers)</td>
      <td><code>ListPublishedBlogPostsHandler</code></td>
      <td><code>blog:all_published</code></td>
      <td>Yes (full rows)</td>
    </tr>
  </tbody>
</table>

<h3>Atomic multi-key Redis eviction</h3>
<p>Splitting read projections into separate Redis keys introduces an obvious consistency hazard: if an editor publishes, updates, or unpublishes a post and you only evict <code>blog:slug:&lt;slug&gt;</code> and <code>blog:all_published</code>, the blog index and sitemap will serve stale metadata from <code>blog:all_published_summaries</code> for up to an hour.</p>
<p><code>EvictBlogCacheHandler</code> in <code>lib/services/blog/evict-blog-cache/handler.ts</code> keeps all three keys synchronized by deleting them together in a single <code>redis.del</code> command inside the 1,500 ms timeout wrapper, followed by Next.js path and tag revalidation:</p>

<pre><code class="language-ts">const cacheKey = getScopedRedisKey(\`blog:slug:\${trimmedSlug}\`);
const allPublishedKey = getScopedRedisKey("blog:all_published");
const allPublishedSummariesKey = getScopedRedisKey(
  "blog:all_published_summaries"
);

if (isRedisConfigured()) {
  await withRedisTimeout(
    redis.del(cacheKey, allPublishedKey, allPublishedSummariesKey),
    1500,
    "Redis cache eviction timeout"
  );
}</code></pre>

<p>Passing all three keys to one <code>redis.del</code> call avoids extra network round-trips against Upstash Redis and guarantees that a single eviction command clears both the detail cache and every list projection at once.</p>

<h3>Testing body exclusion, draft shadowing, and the 15% payload ceiling</h3>
<p>A projection refactor only stays honest when tests pin down both its behavioral edge cases and its byte budget. In <code>__tests__/services/blog/list-published-blog-post-summaries/handler.test.ts</code>, four suites lock those guarantees in place:</p>
<ul>
  <li>Query and cache shape checks assert that <code>findMany</code> receives <code>select: BLOG_POST_SUMMARY_SELECT</code> without a <code>body</code> property, and that every object written to <code>blog:all_published_summaries</code> and returned by the handler has <code>"body" in item === false</code>.</li>
  <li>Cache-hit checks confirm that valid cached summaries skip Postgres completely, preserve deterministic timestamp and slug sorting, and filter out any unpublished records.</li>
  <li>Draft shadowing checks verify that if Postgres holds an unpublished draft whose slug matches a static fallback post, the database slug shadows the fallback entry so an intentionally unpublished draft cannot leak back onto the public index.</li>
  <li>A payload-size regression guard serializes all published fallback posts with and without bodies and asserts that the summary payload stays strictly below 15% of the full post payload:</li>
</ul>

<pre><code class="language-ts">const publishedFallbacks = FALLBACK_BLOG_POSTS.filter((p) =&gt; p.published);
const fullBytes = Buffer.byteLength(JSON.stringify(publishedFallbacks), "utf8");
const summaryRecords = toValidBlogPostSummaries(publishedFallbacks);
const summaryBytes = Buffer.byteLength(JSON.stringify(summaryRecords), "utf8");

expect(summaryRecords.length).toBe(publishedFallbacks.length);
for (const item of summaryRecords) {
  expect("body" in item).toBe(false);
}
expect(summaryBytes).toBeLessThan(fullBytes * 0.15);</code></pre>

<p>Because this test runs against the live <code>FALLBACK_BLOG_POSTS</code> catalog, every new article added to the archive automatically exercises the projection ratio. If someone accidentally adds a large field to <code>BLOG_POST_SUMMARY_SELECT</code> or lets <code>body</code> slip into <code>toValidBlogPostSummaries</code>, the test fails immediately.</p>

<h3>Trade-offs of split read projections</h3>
<p>Separate summary and detail read models cut serialization cost dramatically, though they add maintenance surface that you have to manage deliberately:</p>
<ul>
  <li>Every new projection key creates a new invalidation obligation. Whenever you add another Redis key for a filtered list or RSS feed, you must add it to <code>EvictBlogCacheHandler</code> or accept stale reads until the 3,600-second TTL expires. Centralizing eviction in one handler helps, yet it still relies on discipline and unit tests whenever a new read slice lands.</li>
  <li>You now maintain two TypeScript contracts (<code>BlogPostSummaryRecord</code> and <code>PersistedBlogPostRecord</code>) plus two validator helpers (<code>toValidBlogPostSummaries</code> and <code>toValidBlogPosts</code>). Adding a new metadata column like a co-author or canonical URL means updating <code>BLOG_POST_SUMMARY_SELECT</code>, the Prisma port interface, the summary validator, and the facade mapper in lockstep.</li>
  <li>Keeping <code>ListPublishedBlogPostsHandler</code> around for callers that genuinely need full bodies means two handlers share similar fallback-merging and sorting logic. If the merge semantics change, both handlers need the same update and matching regression tests.</li>
</ul>

<h2>When to draw explicit boundaries</h2>
<p>Neither pattern is worth applying prematurely. If a hook is only used inside one lazy-loaded studio route, a direct import is simpler to read and debug than a callback registry. If a database table holds small rows of a few hundred bytes each, fetching all scalar columns keeps your types and cache keys simpler without measurable cost.</p>
<p>The signal to introduce an explicit seam is fan-out combined with asymmetry. On the client, fan-out happens when a hook sits inside a global shell (navbar, footer, command palette) while its import target belongs to a specialized feature. On the server, fan-out happens when list endpoints (archives, sitemaps, related-item widgets) read from a table dominated by one large text or JSON column. In both cases, replacing the default edge with a small, tested boundary cuts the wasted bytes at the source and keeps future additions from quietly inflating every page load.</p>
`,
  },
  {
    id: "fallback-blog-47",
    slug: "fail-closed-rate-limits-advisory-locks-and-replays",
    title:
      "Fail-closed rate limits, Postgres advisory locks, and idempotent replays",
    dek: "How three separate defenses keep public serverless POST routes safe under concurrent bursts, Redis outages, and offline retries without dropping legitimate writes or sending duplicate emails.",
    pillar: "field-notes",
    tags: "rate-limiting, redis, postgres, advisory-locks, idempotency, serverless, prisma, http, reliability",
    published: true,
    reading_time_minutes: 10,
    hero_image_url: null,
    created_at: new Date("2026-12-19T21:00:00.000Z"),
    updated_at: new Date("2026-12-19T21:00:00.000Z"),
    body: `
<p>Public write endpoints on serverless infrastructure fail in ways that look fine in local testing and quietly fall apart under real traffic. A reader on a flaky train connection clicks submit twice, or an offline queue flushes the same payload after a timeout, and suddenly you have two rows and two notification emails. A script fires ten parallel POST requests at the exact same millisecond, and every request passes your "one submission per hour" query before the first insert commits. Or your managed Redis instance stalls for four seconds, every request times out, and a fail-open fallback waves the whole burst straight into Postgres while burning through your Sentry quota on timeout stack traces.</p>
<p>I hit versions of all three problems while hardening the public write routes on <code>deruiter.dev</code>: case-study feedback, contact inquiries, newsletter signups, newsletter token confirmations, and reactions. None of them could be solved cleanly by a single library call. Rate limiting in Redis cannot close a database race condition between two allowed requests. A Postgres lock cannot stop a flood of malformed 50 KB payloads from chewing through JSON parsing and moderation before the database even sees a query. And a unique constraint alone cannot tell an offline client whether to retry later or stop sending.</p>
<p>What worked was splitting write safety into three distinct layers that each own one failure mode:</p>
<ul>
  <li>Layer 1 runs a fail-closed distributed sliding-window rate limit in Upstash Redis before JSON parsing or moderation, with a local L1 cache, a strict 1,500 ms timeout budget, and HTTP 503 responses during production Redis outages.</li>
  <li>Layer 2 wraps the replay lookup, cooldown check, and row insert inside a Postgres transaction serialized by <code>pg_advisory_xact_lock</code>, which releases automatically on commit or rollback behind a connection pooler.</li>
  <li>Layer 3 validates an <code>Idempotency-Key</code> header, caps payload shapes at both the HTTP boundary and the service boundary, recovers from Prisma <code>P2002</code> unique constraint races, suppresses duplicate notification emails on replays, and preserves offline queue retries when the server returns HTTP 503.</li>
</ul>
<p>This field note walks through all three layers as they run on <code>main</code>, the exact HTTP and database contracts behind them, the trade-offs I accepted, and the unit tests that prove the concurrency behavior without needing a live Redis or Postgres outage.</p>

<h2>Layer 1: fail-closed distributed rate limiting before parsing</h2>
<p>The cheapest request to reject is the one whose body you never parse. On <code>POST /api/case-studies/feedback</code> (<code>app/api/case-studies/feedback/route.ts</code>), the very first thing the handler does after deriving an anonymous <code>connectionHash</code> from the request is call <code>checkDistributedRateLimit</code> with a budget of 10 attempts per 60 seconds (<code>FEEDBACK_RATE_LIMIT_MAX_ATTEMPTS = 10</code>, <code>FEEDBACK_RATE_LIMIT_WINDOW_MS = 60_000</code>). That check executes before <code>req.json()</code>, before Zod schema validation, and before content moderation. If a caller is already blocked, or if the rate limiter itself is down in production, the route exits immediately without touching the body stream.</p>
<p>That same shared helper in <code>lib/rate-limit.ts</code> now sits in front of five public write modules across the codebase:</p>

<table>
  <thead>
    <tr>
      <th>Route module</th>
      <th>Namespace</th>
      <th>Window budget</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>app/api/case-studies/feedback/route.ts</code></td>
      <td><code>ratelimit:case-study-feedback</code></td>
      <td>10 attempts / 60 s</td>
    </tr>
    <tr>
      <td><code>app/api/contact/route.ts</code></td>
      <td><code>ratelimit:contact</code></td>
      <td>5 attempts / 10 min</td>
    </tr>
    <tr>
      <td><code>app/api/newsletter/route.ts</code></td>
      <td><code>ratelimit:newsletter</code></td>
      <td>5 attempts / 10 min</td>
    </tr>
    <tr>
      <td><code>app/api/newsletter/token-rate-limit.ts</code></td>
      <td><code>ratelimit:newsletter:{confirm,unsubscribe}</code> + <code>:token</code></td>
      <td>20 or 30 per connection hash, plus 10 per SHA-256 token hash / 10 min</td>
    </tr>
    <tr>
      <td><code>lib/reaction-route.ts</code></td>
      <td>Per-resource reaction namespace</td>
      <td>Shared sliding window on reaction POST routes</td>
    </tr>
  </tbody>
</table>

<p>Keeping one module in charge of all five routes means every public write endpoint agrees on three details that usually drift when teams copy rate-limit boilerplate: local caching, timeout handling, and outage semantics.</p>

<h3>L1 ephemeral cache and a 1,500 ms Redis timeout budget</h3>
<p>Calling Upstash Redis over HTTP on every blocked request is a quick way to burn free-tier command quotas during a bot burst. To keep warm serverless instances from paying a network round-trip for already-blocked identifiers, <code>getOrCreateSlidingWindowLimiter</code> in <code>lib/rate-limit.ts</code> caches each <code>Ratelimit</code> instance in a module-scoped <code>limiterCache</code> map alongside its own <code>ephemeralCache = new Map&lt;string, number&gt;()</code>. As the <a href="https://upstash.com/docs/redis/sdks/ratelimit-ts/features">Upstash Ratelimit TypeScript SDK caching documentation</a> explains, initializing <code>ephemeralCache</code> outside the request handler lets a warm function instance remember blocked identifiers and their reset timestamps in memory, rejecting repeat hits without issuing another Redis command.</p>
<p>For requests that do hit Redis, <code>checkDistributedRateLimit</code> wraps <code>limiter.limit(identifier)</code> in <code>withRedisTimeout</code> from <code>lib/redis-timeout.ts</code> with <code>DEFAULT_RATE_LIMIT_TIMEOUT_MS = 1500</code>. The timeout helper races the Redis promise against a timer and always clears that timer in a <code>finally</code> block so a resolved Redis call never leaves a dangling handle keeping the Node event loop alive:</p>

<pre><code class="language-ts">export async function withRedisTimeout&lt;T&gt;(
  promise: Promise&lt;T&gt;,
  ms: number,
  message: string
): Promise&lt;T&gt; {
  let timer: ReturnType&lt;typeof setTimeout&gt; | null = null;
  const timeoutPromise = new Promise&lt;never&gt;((_, reject) =&gt; {
    timer = setTimeout(() =&gt; {
      reject(new RedisTimeoutError(message));
    }, ms);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}</code></pre>

<p>When the 1,500 ms budget runs out, <code>withRedisTimeout</code> throws a dedicated <code>RedisTimeoutError</code>. In <code>lib/rate-limit.ts</code>, catching that error branches on its class:</p>

<pre><code class="language-ts">const isProduction = getEnv().VERCEL_ENV === "production";

const logMessage = \`Distributed rate limit Redis check failed for \${namespace}:\`;
if (err instanceof RedisTimeoutError) {
  logger.warn(logMessage, err, { skipTelemetry: true });
} else {
  logger.error(logMessage, err);
}

if (isProduction) {
  const retryAfterSeconds = Math.min(60, windowSeconds);
  return {
    status: "unavailable",
    limit: maxAttempts,
    remaining: 0,
    resetMs: Date.now() + retryAfterSeconds * 1000,
    retryAfterSeconds,
    headers: {
      "Retry-After": String(retryAfterSeconds),
    },
    source: "redis_error",
  };
}

return evaluateMemoryFallback(namespace, identifier, maxAttempts, windowMs);</code></pre>

<p>Notice the <code>{ skipTelemetry: true }</code> flag on <code>RedisTimeoutError</code>. A brief Upstash hiccup or cold network stall can time out dozens of concurrent requests in a few seconds. Logging a warning keeps the event visible in runtime logs, while skipping Sentry telemetry prevents a transient network blip from exhausting the monthly error budget on a single timeout storm. Unexpected non-timeout errors still go through <code>logger.error</code> so genuine configuration or client bugs surface immediately.</p>

<h3>Why production returns HTTP 503 instead of failing open or returning HTTP 429</h3>
<p>When Redis fails in local development or preview deployments, falling back to <code>evaluateMemoryFallback</code> is convenient because a single process is serving a handful of test requests. In production (<code>getEnv().VERCEL_ENV === "production"</code>), falling back to an in-memory map on serverless functions is effectively failing open: traffic spreads across cold and warm isolates that do not share memory, so an automated burst can flood Postgres and outbound email quotas right when your protective layer is blind.</p>
<p>Returning HTTP 429 on a Redis outage is also the wrong answer, even though it feels close. <a href="https://www.rfc-editor.org/rfc/rfc6585.html">IETF RFC 6585 Section 4</a> defines HTTP 429 Too Many Requests specifically for a client that has sent too many requests in a given amount of time, and requires that caches must not store 429 responses. Telling a well-behaved client that it sent too many requests when the real problem is an internal Redis timeout lies about fault ownership and breaks client retry logic that treats 4xx errors as client-side throttling.</p>
<p>Instead, <code>checkDistributedRateLimit</code> returns <code>status: "unavailable"</code> with a capped <code>Retry-After</code> header (<code>Math.min(60, windowSeconds)</code>), and all five route modules map that status to HTTP 503 Service Unavailable. That matches <a href="https://www.rfc-editor.org/rfc/rfc9110.html">IETF RFC 9110 Section 15.6.4</a>, which defines 503 for a server temporarily unable to handle a request due to overload or maintenance expected to clear after a delay, paired with RFC 9110 Section 10.2.3 for <code>Retry-After</code> delay-seconds. When Redis is healthy and the caller actually exceeds its sliding-window allowance, the route returns HTTP 429 along with <code>X-RateLimit-Limit</code>, <code>X-RateLimit-Remaining</code>, <code>X-RateLimit-Reset</code>, and <code>Retry-After</code>. Clients, browser offline queues, and operators can tell the two states apart without guessing.</p>

<h2>Layer 2: transaction-scoped Postgres advisory locks</h2>
<p>Even with a working Redis sliding window, an allowed caller can still send two simultaneous POST requests to <code>/api/case-studies/feedback</code>. The feedback route allows up to 10 attempts per minute at the HTTP layer so a user can fix validation typos or submit feedback on different case studies, while the business rule in <code>SubmitCaseStudyFeedbackHandler</code> enforces a 1-hour cooldown per <code>(caseStudySlug, connectionHash)</code> pair.</p>
<p>Without serialization in the database, that 1-hour cooldown is a textbook time-of-check to time-of-use (TOCTOU) race. Request A and Request B arrive 2 milliseconds apart. Both query <code>CaseStudyFeedback</code> for any row matching <code>(caseStudySlug, connectionHash)</code> with <code>createdAt &gt;= oneHourAgo</code>. Both see zero rows. Both call <code>create</code>. Now the table holds two rows from the same reader inside the same second, and both requests trigger notification emails.</p>

<h3>Serializing the check-and-insert inside prisma.$transaction</h3>
<p><code>SubmitCaseStudyFeedbackHandler</code> in <code>lib/services/case-study/submit-case-study-feedback/handler.ts</code> closes that gap by running the replay lookup, the 1-hour cooldown query, and the row insert inside a single <code>prisma.$transaction</code> guarded by a transaction-scoped PostgreSQL advisory lock:</p>

<pre><code class="language-ts">this.runInTransaction = (fn) =&gt;
  prisma.$transaction((tx) =&gt;
    fn({
      feedback:
        tx.caseStudyFeedback as unknown as SubmitCaseStudyFeedbackPrismaPort,
      acquireLock: (lockKey: string) =&gt;
        tx.$executeRaw\`SELECT pg_advisory_xact_lock(hashtextextended(\${lockKey}, 0))\`.then(
          () =&gt; undefined
        ),
    })
  );</code></pre>

<p>Inside <code>execute</code>, the handler computes a deterministic lock key scoped to the case study and anonymous connection hash, acquires the lock first, and only then runs the read and write steps:</p>

<pre><code class="language-ts">const lockKey = \`case-study-feedback:\${caseStudySlug}:\${connectionHash}\`;

return await this.runInTransaction(async ({ feedback, acquireLock }) =&gt; {
  await acquireLock(lockKey);

  const replay = await findReplay(feedback);
  if (replay) return accepted(replay, true);

  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const existing = await feedback.findFirst({
    where: {
      caseStudySlug,
      connectionHash,
      createdAt: { gte: oneHourAgo },
    },
  });

  if (existing) {
    return createFailure(
      "RATE_LIMITED",
      "Feedback already submitted for this case study. Please try again later.",
      { recoverable: true }
    );
  }

  const created = await feedback.create({
    data: {
      caseStudySlug,
      takeaways: JSON.stringify(takeaways),
      comments,
      connectionHash,
      ...(operationKey ? { operationKey } : {}),
    },
  });
  return accepted(created, false);
});</code></pre>

<p>The <a href="https://www.postgresql.org/docs/current/functions-admin.html#FUNCTIONS-ADVISORY-LOCKS">PostgreSQL System Administration Functions documentation</a> defines <code>pg_advisory_xact_lock(key bigint)</code> as acquiring an exclusive transaction-level advisory lock, waiting if another transaction already holds the same 64-bit key. Passing <code>hashtextextended(\${lockKey}, 0)</code> converts our human-readable string key into a 64-bit <code>bigint</code> with a fixed seed of <code>0</code>, avoiding manual integer registries while keeping the key space wide.</p>
<p>When Request A and Request B arrive together for the same <code>(caseStudySlug, connectionHash)</code>, Postgres lets one transaction hold the lock and blocks the second until the first commits. By the time Request B wakes up and runs its queries, Request A's committed row is already visible. If Request B carried the same <code>operationKey</code>, <code>findReplay</code> finds Request A's row and returns it as a clean replay. If Request B carried a different key (or no key), the 1-hour cooldown query finds Request A's row and returns <code>RATE_LIMITED</code>, which the route maps to HTTP 429. Either way, only one row lands in the table.</p>

<h3>Why transaction-scoped locks matter behind serverless connection poolers</h3>
<p>PostgreSQL offers both session-level advisory locks (<code>pg_advisory_lock</code>) and transaction-level advisory locks (<code>pg_advisory_xact_lock</code>). Choosing the wrong one in a serverless Postgres setup is an easy way to deadlock your own pool.</p>
<p>According to <a href="https://www.postgresql.org/docs/current/explicit-locking.html#ADVISORY-LOCKS">PostgreSQL Explicit Locking Section 13.3.5 (Advisory Locks)</a>, session-level advisory locks do not honor transaction rollback and stay held until the application explicitly releases them or the database session terminates. Behind a connection pooler like PgBouncer or Neon's pooled endpoint, backend sessions live much longer than a single HTTP request. If a serverless function throws an uncaught error, hits a timeout, or returns early before calling <code>pg_advisory_unlock</code>, that session-level lock stays pinned to the pooled connection and blocks unrelated requests that later hash to the same key.</p>
<p>Transaction-level advisory locks eliminate that failure mode by design. PostgreSQL automatically releases <code>pg_advisory_xact_lock</code> when the enclosing transaction commits or rolls back, with no separate cleanup statement to forget or drop during a crash. Every lock has a strict lifetime equal to one short Prisma transaction.</p>

<h2>Layer 3: idempotent replay safety, payload bounds, and offline retries</h2>
<p>Rate limits and advisory locks stop abuse and race conditions, but a public write API still has to behave sensibly when legitimate clients retry. A browser tab can lose connectivity right after the server commits a feedback row and right before the HTTP 201 response reaches the client. When the offline queue flushes that item a minute later, the server has to recognize the retry instead of rejecting it with a 1-hour cooldown HTTP 429 or inserting a duplicate row.</p>

<h3>Validating Idempotency-Key and backing it with a composite unique index</h3>
<p>The <a href="https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/">IETF HTTPAPI Working Group draft for the Idempotency-Key HTTP header</a> (<code>draft-ietf-httpapi-idempotency-key-header</code>) specifies a request header that makes non-idempotent methods like POST fault-tolerant across retries. In <code>app/api/case-studies/feedback/route.ts</code>, the route reads <code>req.headers.get("idempotency-key")</code> right after the rate-limit check and validates it against a tight regular expression before parsing JSON:</p>

<pre><code class="language-ts">const IDEMPOTENCY_KEY = /^[A-Za-z0-9._:-]{1,128}$/;

const rawKey = req.headers.get("idempotency-key");
if (rawKey !== null &amp;&amp; !IDEMPOTENCY_KEY.test(rawKey)) {
  return NextResponse.json(
    { error: "Invalid Idempotency-Key header" },
    { status: 400 }
  );
}
const operationKey = rawKey ?? undefined;</code></pre>

<p>Rejecting whitespace, control characters, and oversized headers up front keeps malformed keys out of Postgres indexes and logs. In <code>prisma/schema.prisma</code>, the <code>CaseStudyFeedback</code> model stores that header value in an optional <code>operationKey</code> column backed by a composite unique index scoped to the caller:</p>

<pre><code class="language-prisma">model CaseStudyFeedback {
  id             String   @id @default(cuid())
  caseStudySlug  String
  takeaways      String
  comments       String
  connectionHash String
  operationKey   String?
  createdAt      DateTime @default(now())

  @@unique([connectionHash, operationKey])
  @@index([caseStudySlug])
  @@index([connectionHash])
  @@index([caseStudySlug, createdAt])
  @@index([caseStudySlug, connectionHash, createdAt])
}</code></pre>

<p>Scoping the unique constraint to <code>[connectionHash, operationKey]</code> matters for two reasons. First, two different readers who happen to generate the same short client key never collide with each other. Second, in PostgreSQL, <code>NULL</code> values in a nullable unique column do not conflict, so callers that omit <code>Idempotency-Key</code> continue to work normally without interfering with keyed submissions.</p>

<h3>Recovering from Prisma P2002 and suppressing duplicate emails</h3>
<p>Inside <code>SubmitCaseStudyFeedbackHandler</code>, the advisory lock key is <code>case-study-feedback:\${caseStudySlug}:\${connectionHash}</code>. What if the same client accidentally reuses an <code>operationKey</code> across two different case study slugs in parallel, or what if a unit test injects a mock port without a transaction lock? The composite unique index <code>@@unique([connectionHash, operationKey])</code> acts as the final backstop. If <code>feedback.create</code> throws a Prisma <code>P2002</code> unique constraint error, the handler catches it using <code>isPrismaUniqueViolation</code> from <code>lib/services/case-study/shared.ts</code>, queries the winning row, and returns it with <code>replayed: true</code>:</p>

<pre><code class="language-ts">catch (dbErr) {
  if (operationKey &amp;&amp; isPrismaUniqueViolation(dbErr)) {
    try {
      const winner = await findReplay(this.feedback);
      if (winner) return accepted(winner, true);
    } catch (replayErr) {
      return createFailure(
        "STORAGE_UNAVAILABLE",
        "Case study feedback storage is temporarily unavailable.",
        { recoverable: true, details: replayErr }
      );
    }
  }
  return createFailure(
    "STORAGE_UNAVAILABLE",
    "Case study feedback storage is temporarily unavailable.",
    { recoverable: true, details: dbErr }
  );
}</code></pre>

<p>That <code>replayed</code> boolean flows straight back to <code>app/api/case-studies/feedback/route.ts</code>, where it controls side effects. Notification emails only fire when a new row was actually stored:</p>

<pre><code class="language-ts">if (!result.data.replayed) {
  new SendFeedbackNotificationHandler()
    .execute({
      caseStudySlug: data.caseStudySlug,
      takeaways: data.takeaways,
      comments: data.comments,
      connectionHash,
      submittedAt: new Date(),
    })
    .catch((err) =&gt; {
      logger.error("Non-blocking feedback email dispatch error:", err);
    });
}</code></pre>

<p>The client still receives HTTP 201 with the stored feedback payload so its offline queue marks the item as delivered, while my inbox and Resend daily email quota only see one message per unique submission.</p>

<h3>Dual-layer payload bounds and offline retry preservation</h3>
<p><a href="https://api-security.owasp.org/editions/2023/en/0xa4-unrestricted-resource-consumption/">OWASP API Security Top 10 API4:2023 (Unrestricted Resource Consumption)</a> highlights how missing rate limits and unbounded request payloads let automated traffic drive CPU, memory, and storage costs up even when every individual field looks syntactically valid. On this endpoint, payload bounds live at two boundaries rather than one:</p>
<ul>
  <li>At the HTTP edge, <code>FeedbackSubmissionSchema</code> in <code>lib/schemas.ts</code> caps <code>caseStudySlug</code> at 120 lowercase kebab-case characters, caps <code>takeaways</code> at 1 to 10 trimmed strings of at most 120 characters each, caps <code>comments</code> at 3 to 2,000 characters, and runs tone moderation via <code>validateConstructiveContent</code>.</li>
  <li>At the domain service boundary, <code>SubmitCaseStudyFeedbackInputSchema</code> in <code>lib/services/case-study/submit-case-study-feedback/spec.ts</code> re-enforces those same structural limits (max 120-character slug, max 10 takeaways of 120 characters, max 2,000-character comments, max 128-character <code>connectionHash</code> and <code>operationKey</code>) so no internal caller can bypass the HTTP route and persist oversized rows.</li>
</ul>
<p>Those three layers also fit cleanly with the browser offline queue. When either Layer 1 (Redis outage) or Layer 2 (Postgres outage) returns HTTP 503, the offline dispatcher classifies 503 as a transient failure, increments the item's retry counter, and leaves the submission queued with the same <code>Idempotency-Key</code>. Once Redis and Postgres recover, the next flush either inserts the row cleanly or replays the existing row if an earlier attempt had already committed before the network dropped.</p>

<h2>How automated tests prove the concurrency contract</h2>
<p>Concurrency bugs are miserable to verify manually because timing depends on network jitter. Instead of hoping two manual curl calls overlap, three Vitest suites in the repository test every failure path deterministically.</p>
<p>First, <code>__tests__/services/case-study/submit-case-study-feedback/handler.test.ts</code> exercises <code>SubmitCaseStudyFeedbackHandler</code> with an injected <code>runInTransaction</code> runner that maintains a per-key promise chain simulating <code>pg_advisory_xact_lock</code>, combined with a 10 ms <code>setTimeout</code> yield inside <code>findFirst</code>. That artificial yield would guarantee a TOCTOU double-insert if lock acquisition were missing or out of order. Firing two concurrent submissions for the same <code>(caseStudySlug, connectionHash)</code> via <code>Promise.all</code> verifies that both acquire <code>case-study-feedback:crf-studio:conn-race</code> before <code>findFirst</code> runs, exactly one row is created, and the second call fails with <code>RATE_LIMITED</code>. Immediately afterward, firing two concurrent submissions with the same <code>operationKey</code> (<code>"op-same"</code>) proves that both succeed, return the exact same feedback ID, produce <code>[false, true]</code> for their <code>replayed</code> flags, and add only one more row to storage.</p>
<p>Second, <code>__tests__/case-study-feedback-api.test.ts</code> tests the HTTP contract end to end: it spies on <code>req.json</code> and <code>validateConstructiveContent</code> to assert that HTTP 429 and fail-closed HTTP 503 responses return before JSON parsing or moderation ever run; it rejects oversized slugs (121 chars), 11 takeaways, oversized takeaway items (121 chars), and malformed <code>Idempotency-Key</code> values containing spaces with HTTP 400; it proves that a replay with <code>feedback_1:0</code> returns HTTP 201 and fires <code>SendFeedbackNotificationHandler</code> exactly once while a second key <code>feedback_2:0</code> hits the 1-hour HTTP 429 cooldown; and it wires a 503 response directly into <code>createOfflineDispatcher</code> to prove the queued item stays pending with <code>retries: 1</code>.</p>
<p>Third, <code>__tests__/email-quota-and-rate-limit.test.ts</code> verifies Layer 1 across routes: it asserts that <code>checkDistributedRateLimit</code> constructs <code>Ratelimit</code> with a <code>Map</code> <code>ephemeralCache</code> and environment-scoped prefix (such as <code>preview:ratelimit:contact</code>), emits HTTP 429 with <code>Retry-After</code> and <code>X-RateLimit-*</code> headers when the sliding window is exhausted, and fails closed with HTTP 503 and <code>Retry-After: 60</code> across <code>/api/case-studies/feedback</code>, <code>/api/contact</code>, and <code>/api/newsletter</code> when <code>VERCEL_ENV</code> is <code>"production"</code> and Redis throws.</p>

<h2>Trade-offs I accepted</h2>
<p>Every defensive layer has a cost, and it is better to name those costs up front than pretend the design is free:</p>
<ul>
  <li>Failing closed with HTTP 503 during a production Redis outage trades short-term write availability for strict write safety. If Upstash goes down for five minutes, legitimate readers cannot submit a contact form or feedback during that window (though the offline queue holds feedback locally and retries). For a personal engineering site running on free-tier database and email quotas, brief 503 downtime is far cheaper than an unthrottled spam burst exhausting Neon or Resend.</li>
  <li>Acquiring <code>pg_advisory_xact_lock</code> per <code>(caseStudySlug, connectionHash)</code> adds a small round-trip inside the transaction and serializes concurrent submits from the same client on the same case study. Because the critical section only runs two indexed lookups and one insert, lock hold time is a few milliseconds, and unrelated visitors never block each other.</li>
  <li>Hashing string lock keys into 64-bit integers with <code>hashtextextended(\${lockKey}, 0)</code> carries a theoretical birthday collision probability across unrelated keys. With 64 bits of output space and low-concurrency public form traffic, the odds of two active transactions colliding on the same integer at the same millisecond are negligible, and the worst-case consequence of a collision is a few milliseconds of extra wait time rather than corrupted data.</li>
</ul>

<h2>Takeaways for serverless write APIs</h2>
<p>If you maintain public POST routes on serverless functions backed by Redis and Postgres, four practices carry over cleanly regardless of framework:</p>
<ul>
  <li>Run distributed rate limiting before parsing request bodies, cache blocked keys in a module-scoped <code>Map</code> on warm instances, and bound Redis calls with an explicit timeout that cleans up its timer in <code>finally</code>.</li>
  <li>Separate client throttling (HTTP 429) from rate-limiter outages (HTTP 503 with <code>Retry-After</code>), and keep routine Redis timeouts out of your error-tracking quota so an infrastructure blip does not blind your alerts.</li>
  <li>When enforcing cooldowns or check-then-insert invariants in Postgres behind a connection pooler, serialize the transaction with <code>pg_advisory_xact_lock</code> rather than session-level advisory locks so locks cannot leak on crashes or early returns.</li>
  <li>Pair an <code>Idempotency-Key</code> header with a caller-scoped composite unique index, recover from unique violations as clean replays, and gate side effects like outbound emails on <code>!replayed</code> so retries stay harmless.</li>
</ul>
    `.trim(),
  },
  {
    id: "fallback-blog-46",
    slug: "live-announcer-state-machine-and-accessible-toasts",
    title:
      "A LiveAnnouncer state machine and a quiet toast stack for screen readers",
    dek: "How I replaced ad-hoc aria-live nodes and noisy toast popups with a zero-React state machine, persistent root live regions via useSyncExternalStore, bounded polite queuing, and a visual toast viewport that never speaks twice.",
    pillar: "accessibility-engineering",
    tags: "accessibility, aria-live, screen-readers, react, state-machine, toasts, wcag, testing, vitest",
    published: true,
    reading_time_minutes: 10,
    hero_image_url: null,
    created_at: new Date("2026-12-19T20:00:00.000Z"),
    updated_at: new Date("2026-12-19T20:00:00.000Z"),
    body: `
<p>Screen reader announcements in React apps tend to break in four boring, repeatable ways. A developer mounts a toast with <code>role="status"</code> right when the message arrives, and VoiceOver or NVDA says nothing at all. A simulation or table filter fires thirty polite status updates in three seconds, and the screen reader spends the next minute reciting history while the user has already moved on. A component announces a clipboard copy through a hook and also pops a toast that carries its own <code>aria-live</code> attribute, so assistive technology reads the same sentence twice. Or a user hovers a toast to read it, clicks the close button while the pointer is still inside the container, and every later toast stays frozen on screen because <code>mouseleave</code> never fires on a removed node.</p>
<p>I ran into all four of those failure modes across the interactive workspaces on <code>deruiter.dev</code>: the proof assistant, the CRF designer, the 3D neuro reconstruction studio, and the card-table simulations. Trying to patch each component with local <code>aria-live</code> spans made the problem worse, because every new feature added another competing live region to the DOM. What finally settled it was splitting the job cleanly into three layers: a framework-agnostic <code>LiveAnnouncer</code> state machine in <code>lib/a11y/announcer.ts</code>, a thin <code>A11yProvider</code> in <code>components/providers/A11yProvider.tsx</code> that mounts two persistent screen-reader-only nodes at the root of the app, and a <code>ToastProvider</code> in <code>components/providers/ToastProvider.tsx</code> that draws visual notifications with zero live-region attributes of its own.</p>
<p>This article walks through each of those four failure modes, the exact code and constants that address them, two real engineering trade-offs I accepted along the way, and the fake-timer Vitest suites that keep the timing contract deterministic.</p>

<h2>Failure mode 1: dynamically mounted live regions stay silent</h2>
<p>When a component renders a brand-new element with <code>aria-live="polite"</code> and populates its text content in the same commit, assistive technology often misses the announcement completely. The reason sits in how browsers and screen readers wire up the accessibility tree. <a href="https://www.w3.org/TR/wai-aria-1.2/#attrs_liveregions">W3C WAI-ARIA 1.2 Section 6.6.2 (Live Region Attributes)</a> defines live regions as subtrees whose mutations the user agent reports to assistive technology. As <a href="https://www.sarasoueidan.com/blog/accessible-notifications-with-aria-live-regions-part-1/">Sara Soueidan documents in her ARIA live regions guide</a>, screen readers monitor changes inside a live region that already exists in the accessibility tree; if the container and its message appear at the exact same moment, several browser and screen reader pairings treat the initial text as static content rather than a mutation.</p>
<p>The <a href="https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html">W3C WCAG 2.2 Understanding SC 4.1.3 (Status Messages)</a> guidance makes the same operational point: status messages need to be programmatically determinable through role or properties without receiving focus, so the container has to be sitting ready in the document before the status changes. Mounting a toast div on demand and slapping <code>role="status"</code> onto it fails that requirement right when it matters most.</p>

<h3>Persistent root containers via useSyncExternalStore</h3>
<p>To guarantee that the accessibility tree registers both live regions on initial page load, <code>app/layout.tsx</code> mounts <code>A11yProvider</code> near the root of the application tree, wrapping <code>ToastProvider</code>, <code>AudioProvider</code>, the navbar, and <code>&lt;main&gt;</code>. Inside <code>components/providers/A11yProvider.tsx</code>, the provider renders two empty <code>sr-only</code> containers on first paint and keeps them mounted for the lifetime of the session:</p>

<pre><code class="language-tsx">export function A11yProvider({
  children,
  announcer = liveAnnouncer,
}: A11yProviderProps) {
  useConsoleArt();
  const state = useSyncExternalStore(
    (cb) =&gt; announcer.subscribe(cb),
    () =&gt; announcer.getSnapshot(),
    () =&gt; initialAnnouncerState
  );

  const value = useMemo&lt;AnnouncerContextType&gt;(
    () =&gt; ({
      announce: (message: string, priority?: Priority) =&gt; {
        announcer.announce(message, priority);
      },
    }),
    [announcer]
  );

  return (
    &lt;AnnouncerContext.Provider value={value}&gt;
      {children}
      &lt;div className="sr-only" aria-live="polite" aria-atomic="true"&gt;
        {state.activePolite?.text || ""}
      &lt;/div&gt;
      &lt;div className="sr-only" aria-live="assertive" aria-atomic="true"&gt;
        {state.activeAssertive?.text || ""}
      &lt;/div&gt;
    &lt;/AnnouncerContext.Provider&gt;
  );
}</code></pre>

<p>A few small details in that thirty-line component do real work. First, both containers set <code>aria-atomic="true"</code> so when text swaps from one status string to another, assistive technology reads the entire node as a coherent phrase instead of trying to diff substrings. Second, polite and assertive announcements live in separate DOM nodes. Sharing one node and toggling its <code>aria-live</code> attribute between <code>"polite"</code> and <code>"assertive"</code> at runtime is notoriously inconsistent across screen readers; keeping two dedicated nodes avoids attribute mutation entirely.</p>
<p>Third, the provider subscribes to the announcer through React's <code>useSyncExternalStore</code> rather than a <code>useEffect</code> plus <code>useState</code> bridge. The <a href="https://react.dev/reference/react/useSyncExternalStore">React useSyncExternalStore reference</a> spells out two contracts that fit this design well: <code>getSnapshot</code> must return a cached reference that satisfies <code>Object.is</code> until the store actually changes, and the third argument, <code>getServerSnapshot</code>, must return an immutable snapshot for server rendering and hydration. Passing <code>() =&gt; initialAnnouncerState</code> as <code>getServerSnapshot</code> guarantees that SSR always emits two empty live regions with zero hydration mismatch, while the client subscribes immediately without waiting for an effect pass.</p>
<p>Fourth, <code>components/providers/A11yProvider.tsx</code> (re-exported through <code>hooks/useAnnouncer.tsx</code>) provides two hooks for callers: <code>useAnnouncer</code>, which falls back to the module-level <code>liveAnnouncer</code> singleton if a component renders outside a provider in an isolated unit test, and <code>useOptionalAnnouncer</code>, which returns <code>null</code> outside a provider. Hooks like <code>useWebGLContextLoss</code> use <code>useOptionalAnnouncer</code> so they can stay completely decoupled from the provider tree when mounted in standalone test harnesses.</p>

<h2>Failure mode 2: unbounded polite queues replay stale history</h2>
<p>Once you have persistent live regions, the next problem arrives as soon as a user triggers rapid state updates. In our card-table simulation and studio filters, a user can generate thirty polite status events in three seconds. If you push every polite announcement into a classic FIFO queue and let each item sit in the live region for three seconds before advancing, thirty events turn into ninety seconds of speech. By the time the screen reader announces event number four, the screen is already showing event thirty.</p>
<p>Keeping the announcement logic inside React state makes burst handling harder to reason about and harder to test, because timer callbacks close over stale renders and trigger extra component work across the tree. Instead, <code>lib/a11y/announcer.ts</code> implements <code>LiveAnnouncer</code> as a plain TypeScript class with zero React imports. It holds its own timers, publishes immutable <code>AnnouncerState</code> snapshots whenever a transition occurs, and exposes <code>subscribe</code> and <code>getSnapshot</code> directly for <code>useSyncExternalStore</code>.</p>

<h3>Bounded polite queuing, dwell time, and assertive preemption</h3>
<p>The state machine separates polite status updates from assertive alerts because they have opposite delivery requirements. For polite updates, only the current message and the newest waiting message matter. Anything queued in between is already superseded by the time the screen reader finishes its current utterance.</p>
<p>In <code>LiveAnnouncer</code>, the constructor configures three defaults:</p>

<table>
  <thead>
    <tr>
      <th>Option</th>
      <th>Default</th>
      <th>Role in the state machine</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>expirationMs</code></td>
      <td><code>3000</code></td>
      <td>Auto-clears an active announcement from the live region after 3,000 ms so stale text is not re-read when a user navigates the DOM later.</td>
    </tr>
    <tr>
      <td><code>minPoliteDwellMs</code></td>
      <td><code>1000</code></td>
      <td>Minimum time an active polite message stays in the live region before a newer waiting polite message can replace it. Clamped to <code>[0, expirationMs]</code>.</td>
    </tr>
    <tr>
      <td><code>sanitizePII</code></td>
      <td><code>true</code></td>
      <td>Runs <code>sanitizePII</code> over every message before it enters state or touches the live-region DOM.</td>
    </tr>
  </tbody>
</table>

<p>When <code>announce(message, "polite")</code> runs, three branches cover every state:</p>

<pre><code class="language-ts">if (
  this.state.activeAssertive === null &amp;&amp;
  this.state.activePolite === null
) {
  this.state = {
    ...this.state,
    activePolite: item,
  };
  this.startPoliteTimers();
} else if (
  this.state.activeAssertive === null &amp;&amp;
  this.politeDwellElapsed
) {
  // The playing polite message has had its minimum dwell: the newer one replaces it now.
  this.state = {
    ...this.state,
    activePolite: item,
    politeQueue: [],
  };
  this.startPoliteTimers();
} else {
  // Only the newest waiting polite message is kept; unplayed older ones are stale.
  this.state = {
    ...this.state,
    politeQueue: [item],
  };
}</code></pre>

<p>Notice how the two timers interact in <code>startPoliteTimers()</code>. The expiration timer runs for <code>expirationMs</code> (3,000 ms), so a lone polite announcement stays in the DOM for three full seconds and then clears to empty. In parallel, a shorter <code>dwellTimer</code> runs for <code>minPoliteDwellMs</code> (1,000 ms). While that dwell window is open, any burst of incoming polite messages overwrites the single slot in <code>politeQueue: [item]</code>, capping the waiting queue at length 1. When <code>handleDwellComplete()</code> fires at 1,000 ms, if a newer polite message is waiting and no assertive alert is active, it promotes <code>politeQueue[0]</code> into <code>activePolite</code> and restarts both timers. If no message was waiting at 1,000 ms, <code>politeDwellElapsed</code> flips to <code>true</code>, so the next polite message that arrives at 1,500 ms replaces the active one immediately without waiting for the 3,000 ms expiration.</p>
<p>Assertive announcements follow a stricter path. When <code>announce(message, "assertive")</code> arrives and <code>activeAssertive === null</code>, the engine cancels both running timers (<code>clearTimer()</code> and <code>clearDwellTimer()</code>), sets <code>activePolite: null</code>, promotes the alert straight into <code>activeAssertive</code>, and starts the 3,000 ms expiration timer. If another assertive alert is already active, the incoming alert appends to <code>assertiveQueue</code> in FIFO order so no critical error is dropped. Once <code>assertiveQueue</code> drains in <code>handleTimerComplete()</code>, the engine checks whether a latest polite message is still sitting in <code>politeQueue</code> and plays it next.</p>

<h3>Masking sensitive identifiers before DOM insertion and cleaning up timers</h3>
<p>Because the live region writes announcement text into the DOM and hands it to OS-level accessibility APIs (which can be logged by assistive tools or braille display buffers), <code>LiveAnnouncer</code> passes every string through <code>sanitizePII(message)</code> by default before creating the <code>AnnounceItem</code>. The helper masks nine-digit Social Security Number patterns matching <code>/\\b\\d{3}[-.\\s]?\\d{2}[-.\\s]?\\d{4}\\b/g</code> with <code>***-**-****</code>, and guards against non-string inputs by returning early from <code>announce</code> with <code>null</code>.</p>
<p>Finally, the class separates <code>clear()</code> from <code>destroy()</code>. Calling <code>clear()</code> cancels both timers, resets the snapshot to empty, and notifies subscribers so the live regions clear on screen. Calling <code>destroy()</code> cancels both timers, resets state, and empties the <code>listeners</code> set without notifying, which keeps test teardown and hot-reload cleanup free of dangling callbacks or stray timer handles.</p>

<h2>Failure mode 3: competing toast live regions cause double speech</h2>
<p>Even with a clean root announcer, toast libraries routinely break accessibility by trying to be self-contained. Most off-the-shelf toast components put <code>role="status"</code>, <code>role="alert"</code>, or <code>aria-live="polite"</code> directly on each toast card or on the toast viewport. In an application that already has an announcer, that creates two bugs immediately.</p>
<p>First, the visual toast viewport and the root announcer compete with each other. If a hook calls <code>announce()</code> and also renders a toast with <code>role="status"</code>, the screen reader speaks the message twice, often overlapping itself. Second, <a href="https://adrianroselli.com/2020/01/defining-toast-messages.html">Adrian Roselli's analysis of toast messages</a> points out that attaching live regions to transient visual popups couples speech timing to visual dismissal and makes it hard to control priority or deduplication across the app.</p>

<h3>A visually present, acoustically silent toast viewport</h3>
<p>In <code>components/providers/ToastProvider.tsx</code>, the toast viewport deliberately carries zero <code>aria-live</code>, <code>role="status"</code>, or <code>role="alert"</code> attributes. Instead, it renders a landmark region (<code>role="region"</code> with <code>aria-label="Notifications"</code>) containing an ordered list of toast items, and routes every spoken announcement through <code>useAnnouncer()</code>:</p>

<pre><code class="language-tsx">function priorityFor(variant: ToastVariant): Priority {
  return variant === "error" ? "assertive" : "polite";
}

function composeAnnouncement(message: string, description?: string): string {
  return description ? \`\${message}. \${description}\` : message;
}</code></pre>

<p>Inside <code>show(variant, message, options)</code>, after updating the visible stack and arming the dismiss timer, the provider checks <code>options?.announce !== false</code> and forwards the composed string to <code>announce(composeAnnouncement(message, item.description), priorityFor(variant))</code>. Errors map to <code>"assertive"</code> so they preempt polite chatter in <code>LiveAnnouncer</code>; <code>success</code>, <code>info</code>, and <code>warning</code> map to <code>"polite"</code>. Even the standalone <code>fallbackApi</code> returned by <code>useToast()</code> outside a mounted <code>ToastProvider</code> preserves that contract: it draws nothing on screen, yet still calls <code>liveAnnouncer.announce(...)</code> when <code>options?.announce !== false</code>.</p>
<p>Inside each visual <code>&lt;li&gt;</code> card, decorative accents and Tabler icons carry <code>aria-hidden</code>, a visually hidden prefix (<code>&lt;p className="sr-only"&gt;{style.label}:&lt;/p&gt;</code>) identifies the variant for users who browse the Notifications landmark directly with a screen reader cursor, and the dismiss button has an explicit <code>aria-label="Dismiss notification"</code>.</p>

<h3>Opting out with announce: false when a hook already spoke</h3>
<p>The <code>announce?: boolean</code> option on <code>ToastOptions</code> solves a subtle duplication bug that shows up as soon as reusable hooks announce their own outcomes. In <code>hooks/useClipboard.ts</code>, calling <code>copy(text)</code> already invokes <code>announce(successMsg, "polite")</code> on line 51 (and <code>announce(errorMsg, "assertive")</code> on line 68 if clipboard access fails), because many copy buttons on the site do not display a visual toast at all.</p>
<p>In workspaces that do want a visual toast alongside the clipboard confirmation, calling <code>toast.success(...)</code> with default options would send the exact same text to <code>LiveAnnouncer</code> a second time. Both <code>components/crf/CRFStudioContainer.tsx</code> and <code>components/neuro/NeuroReconClient.tsx</code> avoid that double announcement by passing <code>{ announce: false }</code>:</p>

<pre><code class="language-tsx">// components/crf/CRFStudioContainer.tsx
const { copy: copyShareLink } = useClipboard({
  successMessage:
    "View link copied. It opens this navigation state, not the authored study; recipients need their own copy of the study data.",
  onSuccess: () =&gt; {
    try {
      playSuccess();
    } catch {}
    // useClipboard already announced successMessage; show it without speaking it twice.
    toast.success(
      "View link copied. It opens this navigation state, not the authored study; recipients need their own copy of the study data.",
      { announce: false }
    );
  },
});</code></pre>

<p><code>NeuroReconClient.tsx</code> follows the exact same pattern when copying a reconstruction share link (<code>toast.success(..., { duration: 3500, announce: false })</code>). Because the visual toast viewport has no live region of its own and <code>ToastProvider</code> respects <code>options?.announce !== false</code>, the user sees the toast card and hears the clipboard confirmation exactly once.</p>

<h2>Failure mode 4: orphaned hover pauses and timing violations</h2>
<p>Auto-dismissing notifications are a classic trap under <a href="https://www.w3.org/WAI/WCAG22/Understanding/timing-adjustable.html">W3C WCAG 2.2 Understanding SC 2.2.1 (Timing Adjustable)</a>. If a notification disappears after a few seconds with no way to pause it, keyboard users, screen magnifier users, and anyone reading slowly can lose error details before they finish reading them. At the same time, capping the visible stack matters so a burst of events does not cover half the viewport.</p>
<p><code>ToastProvider</code> encodes its visual timing defaults as explicit constants:</p>

<table>
  <thead>
    <tr>
      <th>Constant or rule</th>
      <th>Value</th>
      <th>Behavior</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>DEFAULT_MAX_TOASTS</code></td>
      <td><code>3</code></td>
      <td>Maximum visible toasts in the stack; when a fourth arrives, the oldest toast is shifted out and its timer is cleared immediately.</td>
    </tr>
    <tr>
      <td><code>DEFAULT_DURATION_MS</code></td>
      <td><code>4000</code></td>
      <td>Auto-dismiss timeout for <code>success</code>, <code>info</code>, and <code>warning</code> toasts.</td>
    </tr>
    <tr>
      <td><code>DEFAULT_ERROR_DURATION_MS</code></td>
      <td><code>6000</code></td>
      <td>Longer auto-dismiss timeout for <code>error</code> toasts so users have extra reading time.</td>
    </tr>
    <tr>
      <td><code>duration &lt;= 0</code> or non-finite</td>
      <td><code>Infinity</code></td>
      <td><code>resolveDuration</code> converts <code>0</code>, negative numbers, or <code>Infinity</code> to persistent toasts that arm no timer and stay until dismissed.</td>
    </tr>
  </tbody>
</table>

<p>To support pausing without resetting the clock from scratch on every hover, <code>ToastProvider</code> tracks a <code>Map&lt;string, TimerEntry&gt;</code> in <code>timersRef</code> where each entry stores <code>{ handle, remaining, startedAt }</code>. When the user hovers the viewport (<code>onMouseEnter</code>) or moves keyboard focus into any dismiss button inside it (<code>onFocus</code>), <code>pauseTimers()</code> sets <code>pausedRef.current = true</code>, clears each active timeout handle, and subtracts <code>now - entry.startedAt</code> from <code>entry.remaining</code>. When the pointer leaves (<code>onMouseLeave</code>) or focus leaves the entire viewport (checked in <code>handleBlur</code> via <code>!event.currentTarget.contains(event.relatedTarget as Node | null)</code> so tabbing between two toast dismiss buttons does not prematurely resume timers), <code>resumeTimers()</code> re-arms every entry with its saved <code>remaining</code> milliseconds.</p>

<h3>The orphaned hover-pause bug</h3>
<p>That pause/resume mechanism hides one nasty browser edge case. Suppose a single toast is visible, the user moves their mouse over it (triggering <code>onMouseEnter</code>, which sets <code>pausedRef.current = true</code>), and clicks the close button to dismiss it. The toast DOM node disappears from under the cursor. Because the pointer never crossed out of the removed node, the browser never fires <code>onMouseLeave</code>. If <code>pausedRef.current</code> stays <code>true</code>, then the next toast that arrives five minutes later calls <code>armTimer()</code>, sees <code>pausedRef.current === true</code>, stores a <code>TimerEntry</code> with <code>handle: null</code>, and sits on screen forever.</p>
<p>The fix takes one line inside <code>commit(next)</code> in <code>components/providers/ToastProvider.tsx</code>:</p>

<pre><code class="language-ts">const commit = useCallback((next: ToastItem[]) =&gt; {
  toastsRef.current = next;
  // A toast removed from under the pointer never fires mouseleave, so an
  // empty stack must not leave later toasts stuck in the paused state.
  if (next.length === 0) pausedRef.current = false;
  setToasts(next);
}, []);</code></pre>

<p>Whenever the stack transitions to empty, whether via the close button, <code>dismiss(id)</code>, or <code>dismiss()</code> with no arguments, <code>pausedRef.current</code> resets to <code>false</code>. On component unmount, a cleanup <code>useEffect</code> also clears every handle in <code>timersRef.current</code> and empties the map so no delayed callback fires after teardown.</p>

<h2>Two honest engineering trade-offs</h2>
<p>No queue policy is free, and pretending these constants are universally optimal would be dishonest. Two trade-offs sit right in the middle of <code>lib/a11y/announcer.ts</code>, and both are deliberate choices for this application.</p>
<p>First, holding an active polite announcement for <code>minPoliteDwellMs = 1000</code> trades sub-second immediacy for reliable screen reader onset. If a user triggers two polite updates 150 milliseconds apart, the second message waits up to a full second before entering the polite live region. In a twitchy real-time game or live ticker where 200-millisecond latency is everything, a 1,000 ms dwell would feel sluggish. In our interactive studios and card-table simulations, however, swapping the live region text every 100 milliseconds causes several screen readers to drop the first phrase before speech synthesis even starts, or to clip words mid-syllable. A 1,000 ms dwell gives assistive technology enough runway to begin speaking the initial status while still converging on the newest state within about a second after a burst ends.</p>
<p>Second, keeping <code>assertiveQueue</code> as an unbounded FIFO queue preserves every error message at the risk of longer speech tails during error floods. Unlike polite status updates, where "3 items selected" completely supersedes "2 items selected", two distinct validation errors ("Rule cycle detected" followed by "Export schema mismatch") usually cannot overwrite each other without hiding a failure the user needs to fix. The downside is real: if a broken network loop emits ten assertive errors in a row, the announcer will step through all ten at 3,000 ms each (30 seconds of assertive speech) unless the caller deduplicates or invokes <code>clear()</code>. For our workspaces, where errors come from discrete user actions or guarded studio checks, preserving every assertive alert is the safer default, while callers that can fail in loops are expected to debounce before calling <code>toast.error</code>.</p>

<h2>Deterministic verification across four Vitest suites</h2>
<p>Because timing bugs in live regions and toast stacks are painful to catch manually, the subsystem is backed by four focused Vitest suites totaling just over 1,040 lines of deterministic tests:</p>

<table>
  <thead>
    <tr>
      <th>Test suite</th>
      <th>Environment</th>
      <th>What it locks down</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>__tests__/live-announcer.test.ts</code></td>
      <td>Node (fake <code>setTimeout</code> / <code>clearTimeout</code>)</td>
      <td>Immutable <code>getSnapshot()</code> identity, 30-message polite bursts at 100 ms intervals converging to <code>Event 30</code> with <code>politeQueue.length &lt;= 1</code>, 999 ms vs 1,000 ms dwell boundary, clamping custom <code>minPoliteDwellMs</code> to <code>expirationMs</code>, assertive preemption clearing <code>activePolite</code>, PII SSN masking, and <code>clear()</code> / <code>destroy()</code> cleanup.</td>
    </tr>
    <tr>
      <td><code>__tests__/a11y-provider.test.tsx</code></td>
      <td>DOM (Testing Library + fake timers)</td>
      <td>Persistent <code>sr-only</code> polite and assertive <code>div</code> nodes with <code>aria-atomic="true"</code>, assertive preemption clearing the polite DOM node, masked SSN output in the live region, stable <code>announce</code> callback identity across re-renders, and safe fallback outside <code>A11yProvider</code>.</td>
    </tr>
    <tr>
      <td><code>__tests__/toast-provider.test.tsx</code></td>
      <td>DOM (Testing Library + fake <code>Date</code> and timers)</td>
      <td>Zero <code>[aria-live]</code>, <code>[role="status"]</code>, or <code>[role="alert"]</code> attributes inside <code>toast-viewport</code> (only the 2 root nodes from <code>A11yProvider</code> exist), 4,000 ms vs 6,000 ms default durations, eviction beyond <code>maxVisible</code>, persistent <code>Infinity</code> / <code>0</code> toasts, hover pause/resume remaining-time math, <code>pausedRef</code> reset when a hovered stack empties, unmount timer teardown, and <code>{ announce: false }</code> silence.</td>
    </tr>
    <tr>
      <td><code>__tests__/use-optional-announcer.test.tsx</code></td>
      <td>DOM (Testing Library)</td>
      <td><code>useOptionalAnnouncer()</code> returning <code>null</code> outside a provider, dispatching into the polite live region inside <code>LiveAnnouncerProvider</code>, and keeping <code>useWebGLContextLoss</code> working cleanly in standalone component tests.</td>
    </tr>
  </tbody>
</table>

<p>Keeping <code>LiveAnnouncer</code> completely free of React paid its biggest dividend in <code>__tests__/live-announcer.test.ts</code>. Because that file runs under <code>// @vitest-environment node</code> with fake timers, testing a 30-message burst or checking the exact 999 ms versus 1,000 ms dwell transition takes milliseconds and never flakes on jsdom scheduling. Meanwhile, <code>__tests__/toast-provider.test.tsx</code> fakes <code>Date</code> alongside <code>setTimeout</code> so the hover pause test can advance 3,000 ms into a 4,000 ms toast, pause for 10,000 ms, resume, verify the toast is still mounted at 999 ms, and confirm it disappears at the exact 1,000 ms mark.</p>

<h2>Practical rules I keep for accessible notifications</h2>
<p>If you are building or auditing notifications in a React codebase, four small invariants prevent almost every screen reader regression I have seen in production:</p>
<ul>
  <li>Mount one persistent polite region and one persistent assertive region at the application root on initial render, and hydrate them empty via <code>useSyncExternalStore</code> with a static server snapshot.</li>
  <li>Keep announcement queuing and timers in a plain TypeScript state machine outside React, capping waiting polite updates to one item with a short minimum dwell so bursts converge on the latest state.</li>
  <li>Strip <code>aria-live</code>, <code>role="status"</code>, and <code>role="alert"</code> off your visual toast viewport and cards, route speech through the single root announcer, and give callers an <code>announce: false</code> escape hatch when a lower-level hook like <code>useClipboard</code> already spoke.</li>
  <li>Track remaining toast time explicitly across pointer hover and keyboard focus, and always reset your pause flag when the toast stack empties so a dismissed toast under the cursor cannot freeze future notifications.</li>
</ul>
<p>None of these pieces require a heavy dependency or clever metaprogramming. Together, <code>lib/a11y/announcer.ts</code>, <code>components/providers/A11yProvider.tsx</code>, and <code>components/providers/ToastProvider.tsx</code> weigh in at roughly 850 lines of TypeScript, and they give both sighted users and screen reader users a notification system that stays quiet when it should and speaks clearly when it matters.</p>
`.trim(),
  },
  {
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
  },
  {
    id: "fallback-blog-44",
    slug: "worker-marching-cubes-and-webgl-context-loss-recovery",
    title:
      "Off-thread Marching Cubes and automated WebGL context loss recovery in the browser",
    dek: "How I move volumetric isosurface extraction into a zero-dependency TypeScript Web Worker with transferable ArrayBuffers, retire hung workers cleanly onto synchronous fallbacks, and rebuild Three.js renderers after GPU context loss without resetting camera state.",
    pillar: "browser-graphics-engineering",
    tags: "browser-graphics, webgl, marching-cubes, web-workers, transferable-objects, threejs, context-loss, resilience",
    published: true,
    reading_time_minutes: 10,
    hero_image_url: null,
    created_at: new Date("2026-12-19T18:00:00.000Z"),
    updated_at: new Date("2026-12-19T18:00:00.000Z"),
    body: `
<p>Interactive 3D viewers in the browser fail in two mundane, irritating ways. First, the moment you reconstruct a surface from a dense 3D scalar volume on the main thread, pointer drags stall and threshold sliders turn sticky. Second, after a laptop switches between integrated and discrete graphics, wakes from sleep, or suspends a background mobile tab, the browser reclaims the GPU context and leaves the user staring at a blank canvas. Reloading the page fixes the canvas at the cost of wiping the camera angle, active surface settings, and any edits in memory.</p>
<p>I hit both problems back to back while building a browser-based 3D neuroimaging viewer that extracts cortical isosurfaces from volumetric MRI scans and renders them with Three.js. Mesh generation and GPU recovery meet at the exact same boundary: the raw binary geometry buffers sitting between volumetric math and WebGL draw calls. When those buffers are produced in plain TypeScript inside a Web Worker and cached in memory as typed arrays, heavy extraction stays off the UI thread, and a GPU context reset only needs to re-upload existing buffers to a fresh <code>THREE.WebGLRenderer</code> instead of recomputing the volume from scratch.</p>
<p>What follows is a standalone walkthrough of the pipeline: pure TypeScript Marching Cubes with two-slab edge caching, Web Worker isolation with zero-copy <code>Transferable</code> buffers and crash retirement, four-state WebGL context loss recovery, and deterministic testing with <code>WEBGL_lose_context</code>.</p>

<h2>Keeping Marching Cubes pure and framework-free</h2>
<p>The first choice that pays off downstream is refusing to import Three.js, DOM APIs, or canvas globals anywhere near the surface extractor. In <code>lib/neuro/internal/marching-cubes.ts</code>, the entire module depends only on plain TypeScript types and a numeric <code>clamp</code> helper. Because it emits raw <code>Float32Array</code> and <code>Uint32Array</code> arrays inside a <code>RawGeometryBuffer</code> record, the exact same code runs in a dedicated Web Worker, in a synchronous main-thread fallback, and in Node-based Vitest suites without WebGL mocks.</p>

<h3>Adaptive preview stride for live threshold scrubbing</h3>
<p>A 256 by 256 by 256 scalar volume contains 16,777,216 voxels. Running full-resolution Marching Cubes on every pointer move while a user drags an isovalue slider queues work faster than the CPU can finish it. Instead of throttling the slider into something sluggish, <code>computePreviewMarchingCubesStride</code> derives a coarse downsampling stride from the largest volume axis:</p>

<pre><code class="language-ts">export function computePreviewMarchingCubesStride(
  dimensions: VolumeDimensions
): number {
  const maxDim = Math.max(
    dimensions.width,
    dimensions.height,
    dimensions.depth
  );
  return Math.max(2, Math.ceil(maxDim / 48));
}</code></pre>

<p>On a 256-voxel cube, that returns a stride of 6 during active scrubbing, cutting total visited cells by more than two orders of magnitude. When the user releases the slider, the viewer dispatches a full-resolution pass with <code>downsampleStride = 1</code>.</p>

<h3>Anisotropic coordinates and handedness</h3>
<p>Scientific volumes rarely have cubic 1 mm voxels, and their axes rarely match Three.js's Y-up world space. In <code>lib/neuro/internal/marching-cubes.ts</code>, <code>voxelToWorld3D</code> and its inverse <code>world3DToVoxel</code> normalize any rectangular anisotropic volume into a consistent bounding diameter (<code>VOLUME_WORLD_EXTENT = 2.6</code>) while preserving physical spacing ratios. Volume X maps to world X, volume Z maps to world Y, and volume Y maps to world Z:</p>

<pre><code class="language-ts">export function voxelToWorld3D(
  voxel: VoxelCoord,
  dimensions: VolumeDimensions,
  spacing: VoxelSpacing = DEFAULT_SPACING
): { x: number; y: number; z: number } {
  const sx = spacing.x &gt; 0 ? spacing.x : 1;
  const sy = spacing.y &gt; 0 ? spacing.y : 1;
  const sz = spacing.z &gt; 0 ? spacing.z : 1;

  const physW = Math.max(1e-3, dimensions.width * sx);
  const physH = Math.max(1e-3, dimensions.height * sy);
  const physD = Math.max(1e-3, dimensions.depth * sz);
  const scale = VOLUME_WORLD_EXTENT / Math.max(physW, physH, physD);

  return {
    x: (voxel.x - dimensions.width / 2) * sx * scale,
    y: (voxel.z - dimensions.depth / 2) * sz * scale,
    z: (voxel.y - dimensions.height / 2) * sy * scale,
  };
}</code></pre>

<p>Swapping Y and Z flips coordinate handedness. Emitting triangles straight from the canonical Paul Bourke lookup tables (<code>MC_EDGE_TABLE</code> as a 256-entry <code>Uint16Array</code> and <code>MC_TRI_TABLE</code> as a flattened 256 by 16 <code>Int8Array</code> terminated by <code>-1</code>) in <code>(a, b, c)</code> order causes back-face culling to render the surface inside out. Reversing the winding to <code>(a, c, b)</code> in <code>extractMarchingCubesBuffers</code> restores outward counter-clockwise triangles without modifying the tables. Meanwhile, <code>world3DToVoxel</code> inverts the same scale and axis swap (rounding and clamping into <code>0</code> through <code>dimensions - 1</code>) so clicking the 3D surface snaps 2D orthogonal slice crosshairs to the exact voxel.</p>

<h3>Two-slab edge caching, smooth gradient normals, and typed-array growth</h3>
<p>Emitting three unshared vertices per triangle triples vertex memory, breaks smooth shading across shared edges, and forces the vertex shader to transform the same intersection repeatedly. Caching edges across the full 3D grid solves sharing, yet allocating a <code>width * height * depth * 3</code> table wastes megabytes of RAM when the loop marches one Z slice at a time.</p>
<p>Because each cube only touches edges on its current Z slab (<code>cz</code>) and the next Z slab (<code>cz + 1</code>), <code>extractMarchingCubesBuffers</code> keeps just two flat <code>Int32Array</code> slabs: <code>currSlabEdges</code> and <code>nextSlabEdges</code>, each sized to <code>(cellsX + 1) * (cellsY + 1) * 3</code> and filled with <code>-1</code>. Every cube edge ID from 0 to 11 maps to a canonical owner tuple of slab, node X, node Y, and axis (0 for X, 1 for Y, 2 for Z). Edges 0 through 3 live on <code>currSlabEdges</code>, edges 4 through 7 live on <code>nextSlabEdges</code>, and vertical edges 8 through 11 live on <code>currSlabEdges</code> along axis 2. After each Z slice finishes, the loop swaps the two slab references and calls <code>nextSlabEdges.fill(-1)</code> with zero per-slice heap allocation:</p>

<pre><code class="language-ts">const slab = useNextSlab ? nextSlabEdges : currSlabEdges;
const cacheIdx = (ny * gridNodesX + nx) * 3 + axis;
const cached = slab[cacheIdx];
if (cached !== -1) {
  return cached;
}</code></pre>

<p>Each new edge vertex linearly interpolates its position using <code>(isovalue - vA) / (vB - vA)</code> (falling back to <code>0.5</code> when the denominator is below <code>1e-5</code>) and computes a smooth outward normal by interpolating central-difference gradients at the two corner voxels. Since intensity drops outside the tissue boundary, the outward normal points along <code>-grad(S)</code>, scaled by physical spacing <code>(2 * stride * sx)</code> so anisotropic slices do not skew lighting; flat plateaus below <code>1e-6</code> fall back to a radial outward vector. Optional <code>maskData</code> zeroes erased voxels inside <code>sampleScalar</code> so 2D brush edits appear immediately in 3D, and hemisphere filtering (<code>lh</code> or <code>rh</code>) tightens <code>startCellX</code> and <code>endCellX</code> around <code>Math.floor(cellsX / 2)</code> to skip half the volume.</p>
<p>To avoid boxing floats in plain arrays, vertices and indices accumulate inside a local <code>MeshBufferBuilder</code> pre-allocated for 8,192 vertices and 24,576 indices. Capacity doubles via <code>.set()</code> when needed, and <code>build()</code> slices tight <code>Float32Array</code> and <code>Uint32Array</code> outputs so no trailing padding crosses the worker boundary.</p>

<h2>Isolating meshing in a Web Worker without chunk cycles or hung promises</h2>
<p>Moving Marching Cubes off the main thread looks straightforward until bundler graphs and worker crashes appear. I split the worker layer across two files with a strict one-way import rule: <code>lib/neuro/mesh-generator.ts</code> owns the main-thread async API and worker lifecycle, while <code>lib/neuro/mesh-worker.ts</code> owns the worker message handler.</p>

<h3>Avoiding webpack worker chunk cycles</h3>
<p>When a main-thread module spawns a worker with <code>new Worker(new URL("./mesh-worker.ts", import.meta.url))</code>, importing helpers back from that same file creates a webpack runtime chunk cycle where the worker chunk tries to start itself (tracked as <code>#853</code>). The structural fix is importing directly from <code>./internal/mesh-geometry</code> and <code>./internal/marching-cubes</code> inside <code>mesh-worker.ts</code> and never touching <code>./mesh-generator</code>. A custom build check (<code>ChunkCycleGuardPlugin</code>) fails CI if anyone reintroduces that cycle. Self-registration at the bottom of <code>mesh-worker.ts</code> runs only when <code>typeof self !== "undefined"</code> and <code>typeof self.importScripts === "function"</code>, keeping Node imports side-effect free.</p>

<h3>Zero-copy Transferable ArrayBuffer handoffs</h3>
<p>Structured cloning megabytes of vertex attributes on every mesh update burns CPU time and memory bandwidth. Per the <a href="https://html.spec.whatwg.org/multipage/structured-data.html#transferable-objects">WHATWG HTML Living Standard (Section 2.7.2, Transferable objects)</a>, passing an <code>ArrayBuffer</code> in the transfer list of <code>postMessage</code> transfers ownership to the receiving thread and detaches the sender's copy without deep byte duplication.</p>
<p>In <code>lib/neuro/mesh-worker.ts</code>, three exported functions keep this testable: <code>processMeshWorkerRequest</code> computes the buffers and collects every <code>ArrayBuffer</code> into <code>transferables</code>; <code>handleMeshWorkerMessage</code> calls <code>target.postMessage(response, transferables)</code>; and <code>registerMeshWorker</code> attaches and returns a cleanup callback for any <code>EventTarget</code>-compatible scope:</p>

<pre><code class="language-ts">export function handleMeshWorkerMessage(
  event: MessageEvent&lt;MeshWorkerRequest&gt;,
  target: MeshWorkerTarget = getDefaultMeshWorkerTarget()
): void {
  if (!event.data || typeof event.data !== "object") return;
  const { response, transferables } = processMeshWorkerRequest(event.data);
  target.postMessage(response, transferables);
}</code></pre>

<p>Watch out for one trap on the request side: transferring the caller's original <code>volumeData.buffer</code> detaches the main thread's array and breaks 2D slice canvases and subsequent scrubs. In <code>extractVolumeIsosurfaceBuffersAsync</code>, calling <code>options.volumeData.slice().buffer</code> (and <code>options.maskData.slice().buffer</code> when present) makes one deliberate copy for the transfer list so the main thread keeps its live volume while the worker returns <code>positions</code>, <code>normals</code>, <code>colors</code>, and <code>indices</code> with zero copy.</p>

<h3>Retiring crashed or hung workers onto synchronous fallbacks</h3>
<p>Web Workers fail in the wild due to blocked scripts, memory spikes, or uncaught errors. Leaving in-flight promises inside a request <code>Map</code> hangs the UI on a permanent spinner.</p>
<p>In <code>lib/neuro/mesh-generator.ts</code> (hardened in <code>#3796</code>), every in-flight request stores a single-use <code>settle(response | null)</code> callback that clears its timeout timer and resolves either with the worker's buffers or with a synchronous main-thread fallback on <code>null</code>. Inside <code>getMeshWorker</code>, the <code>onmessage</code> handler guards against stale replies with <code>if (workerInstance !== worker) return;</code>. When <code>worker.onerror</code> fires or <code>worker.postMessage</code> throws, <code>retireMeshWorker</code> drains all waiting requests, terminates the broken worker, clears the singleton so the next call spawns a fresh worker, and settles every waiter via the fallback:</p>

<pre><code class="language-ts">function retireMeshWorker(failed: Worker): void {
  const waiting = [...pendingRequests.values()];
  pendingRequests.clear();
  if (workerInstance === failed) {
    workerInstance = null;
    failed.terminate();
  }
  for (const request of waiting) request.settle(null);
}</code></pre>

<p>Both async entry points also enforce bounded timeouts in case a worker stalls silently: 1,000 ms in <code>createCorticalSurfaceMeshBuffersAsync</code> for cortical meshes and 4,000 ms in <code>extractVolumeIsosurfaceBuffersAsync</code> for volume isosurfaces. A synchronous fallback causes a brief frame hitch when a worker dies, which is a deliberate trade-off: a short stutter that still renders the mesh beats an infinite loader.</p>

<h2>Automating WebGL context loss recovery</h2>
<p>Once Three.js uploads geometry buffers into GPU vertex buffer objects and compiles shaders, everything depends on a browser-managed WebGL context that can vanish without warning. The <a href="https://github.com/KhronosGroup/WebGL/blob/main/specs/latest/1.0/index.html">Khronos WebGL 1.0 Specification</a> defines the exact rules in its Context Lost and Context Restored event sections (also summarized on <a href="https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/webglcontextlost_event">MDN's webglcontextlost reference</a>): all WebGL objects become invalid on context loss, and unless your <code>webglcontextlost</code> handler calls <code>event.preventDefault()</code>, the browser marks the context permanently lost and never dispatches <code>webglcontextrestored</code>.</p>
<p>We codified the recovery architecture in <code>adr/0006-webgl-context-loss-recovery.md</code> around four states: <code>idle</code>, <code>lost</code>, <code>restoring</code>, and <code>restored</code>.</p>

<table>
  <thead>
    <tr>
      <th>Lifecycle state</th>
      <th>Trigger</th>
      <th>Viewer behavior</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>idle</code></td>
      <td>Initial mount or 2,500 ms after recovery</td>
      <td>Normal <code>requestAnimationFrame</code> rendering with no HUD warning pill.</td>
    </tr>
    <tr>
      <td><code>lost</code></td>
      <td><code>webglcontextlost</code> or <code>contextlost</code></td>
      <td>Calls <code>event.preventDefault()</code>, pauses GPU draw calls, announces interruption politely.</td>
    </tr>
    <tr>
      <td><code>restoring</code></td>
      <td><code>webglcontextrestored</code> or <code>contextrestored</code></td>
      <td>Increments recovery counter and runs the component's re-instantiation callback.</td>
    </tr>
    <tr>
      <td><code>restored</code></td>
      <td>Immediately after callback completes</td>
      <td>Shows confirmation status and schedules return to <code>idle</code> after <code>autoResetIdleDelayMs</code>.</td>
    </tr>
  </tbody>
</table>

<h3>Centralizing event handling in a plain TypeScript manager</h3>
<p>In <code>lib/webgl/context-manager.ts</code>, <code>createContextLossManager</code> attaches both WebGL listeners (<code>webglcontextlost</code>, <code>webglcontextrestored</code>) and Canvas 2D listeners (<code>contextlost</code>, <code>contextrestored</code>) to a single canvas so 2D slice canvases and 3D viewports share one lifecycle manager:</p>

<pre><code class="language-ts">const handleLost = (event: Event) =&gt; {
  if (event.cancelable) {
    event.preventDefault();
  }

  if (resetTimer) {
    clearTimeout(resetTimer);
    resetTimer = null;
  }

  setStatus("lost");
  onContextLost?.(event);
};

const handleRestored = (event: Event) =&gt; {
  recoveryCount += 1;
  setStatus("restoring");
  onContextRestored?.(event);
  setStatus("restored");

  if (resetTimer) {
    clearTimeout(resetTimer);
  }
  resetTimer = setTimeout(() =&gt; {
    setStatus("idle");
    resetTimer = null;
  }, autoResetIdleDelayMs);
};</code></pre>

<p>Guarding <code>event.preventDefault()</code> with <code>event.cancelable</code> keeps real browser events and synthetic test events consistent, while clearing <code>resetTimer</code> on loss and disposal prevents a stale timer from resetting a newly lost context back to <code>idle</code>.</p>

<h3>React lifecycle binding and accessible status announcements</h3>
<p>In <code>hooks/useWebGLContextLoss.ts</code>, <code>useWebGLContextLoss</code> wraps the manager for React components. Because Three.js creates and replaces its own <code>renderer.domElement</code> canvas inside an effect, the hook exposes an imperative <code>bindCanvas(canvasElement)</code> helper that disposes the previous manager before attaching to a new canvas (or <code>null</code> on unmount). Parent callbacks and the announcer handle stay in refs so prop updates never tear down DOM listeners mid-flight.</p>
<p>Context recovery also needs clear feedback for assistive technology. The hook connects to <code>useOptionalAnnouncer</code> and sends polite live-region announcements on both transitions: <code>"\${label} context interrupted. Attempting automatic restoration."</code> on loss and <code>"\${label} context restored."</code> on recovery.</p>

<h3>Rebuilding Three.js without losing camera state or cached buffers</h3>
<p>Inside <code>components/neuro/Brain3DViewer.tsx</code>, wiring recovery takes a state counter and a ref:</p>

<pre><code class="language-ts">const [contextKey, setContextKey] = useState(0);
const isContextLostRef = useRef(false);

const {
  status: contextStatus,
  triggerSimulation,
  bindCanvas,
} = useWebGLContextLoss({
  label: "NeuroRecon 3D",
  onContextLost: () =&gt; {
    isContextLostRef.current = true;
  },
  onContextRestored: () =&gt; {
    isContextLostRef.current = false;
    setContextKey((k) =&gt; k + 1);
  },
});</code></pre>

<p>While <code>isContextLostRef.current</code> is <code>true</code> (or while the viewer is scrolled offscreen and <code>isIntersectingRef.current</code> is <code>false</code>), <code>renderFrame</code> returns early before calling <code>renderer.render(scene, camera)</code>. When <code>webglcontextrestored</code> fires, incrementing <code>contextKey</code> restarts the <code>useAnimationFrame</code> loop and triggers two effects. The first effect unbinds the old canvas with <code>bindCanvas(null)</code>, calls <code>renderer.dispose()</code>, removes the stale canvas, mounts a fresh <code>THREE.WebGLRenderer</code>, scene, lights, and camera, and calls <code>bindCanvas(renderer.domElement)</code> on the new canvas.</p>
<p>The second effect rebuilds the mesh group because <code>contextKey</code> is in its dependency array, while incrementing <code>meshRequestIdRef</code> to discard any stale in-flight worker reply. Earlier, when Marching Cubes finished, <code>Brain3DViewer.tsx</code> saved a cloned copy of the returned <code>RawGeometryBuffer[]</code> in <code>cachedVolumeMeshRef</code> keyed by volume identity, revision, surface mode, hemisphere filter, isovalue, and preview state. After a GPU context reset, that cache key still matches, so the viewer calls <code>createMeshGroupFromBuffers</code> directly on the cached typed arrays instead of re-running Marching Cubes.</p>
<p>User state lives in React state and refs outside Three.js: <code>rotationRef</code> holds camera azimuth and elevation, alongside surface mode, hemisphere filter, wireframe toggle, autorotation, and voxel crosshairs. On the first restored frame, <code>meshGroupRef.current.rotation</code> snaps straight back to <code>rotationRef.current</code>, resuming at the exact view and edit state the user left behind.</p>

<h2>Deterministic testing with WEBGL_lose_context and Vitest</h2>
<p>Waiting for real GPU driver crashes is not a testing strategy. The <a href="https://github.com/KhronosGroup/WebGL/blob/main/extensions/WEBGL_lose_context/extension.xml">Khronos WEBGL_lose_context Extension Specification</a> (also covered on <a href="https://developer.mozilla.org/en-US/docs/Web/API/WEBGL_lose_context">MDN's WEBGL_lose_context page</a>) exposes <code>loseContext()</code> and <code>restoreContext()</code> so applications can trigger context loss on demand.</p>
<p>In <code>lib/webgl/context-manager.ts</code>, <code>simulateContextLoss(canvas, restoreDelayMs)</code> queries <code>gl.getExtension("WEBGL_lose_context")</code> on WebGL2 or WebGL contexts, calls <code>loseContext()</code>, and schedules <code>restoreContext()</code> after <code>restoreDelayMs</code> (defaulting to 800 ms). In headless jsdom or Canvas 2D environments without the extension, it falls back to dispatching cancelable synthetic loss and restore events. That dual path powers both a live "GPU Test" button in the viewer HUD and automated tests.</p>
<p>Twenty-seven Vitest tests across five suites verify each seam of this architecture:</p>
<ul>
  <li><code>__tests__/neuro-marching-cubes.test.ts</code> (4 tests) checks adaptive preview strides across matrix sizes, triangle reduction during scrubbing, live 2D mask edits across all shading modes and hemisphere filters, and anisotropic <code>voxelToWorld3D</code> and <code>world3DToVoxel</code> round-trips.</li>
  <li><code>__tests__/neuro-mesh-worker.test.ts</code> (8 tests) exercises <code>processMeshWorkerRequest</code>, <code>handleMeshWorkerMessage</code>, and <code>registerMeshWorker</code> across subcortical (<code>aseg</code>), cortical (<code>pial</code>, <code>white</code>, <code>inflated</code>, <code>aparc</code>), and Marching Cubes modes, checking positions, normals, colors, and transferable buffer lists.</li>
  <li><code>__tests__/neuro-mesh-worker-failure.test.ts</code> (4 tests) verifies normal reply timer cleanup, worker <code>onerror</code> retirement and restart, <code>postMessage</code> throw retirement, and timeout fallback when a worker stalls.</li>
  <li><code>__tests__/neuro-worker-mesh.test.ts</code> (6 tests) confirms 12,500+ vertices per hemisphere with <code>Float32Array</code> attributes and <code>Uint32Array</code> indices, atlas parcellation vertex colors, <code>THREE.BufferGeometry</code> reconstruction from transferred buffers, dual-hemisphere group assembly, and zero-copy ownership transfer.</li>
  <li><code>__tests__/webgl-context-loss.test.tsx</code> (5 tests) covers <code>useWebGLContextLoss</code> state transitions and <code>preventDefault()</code> enforcement, <code>triggerSimulation</code>, HUD button integration, and rebuilding Marching Cubes geometry from <code>cachedVolumeMeshRef</code> after context loss without re-extracting or losing voxel edits.</li>
</ul>

<h2>Honest trade-offs to weigh before copying this pattern</h2>
<p>Caching cloned <code>RawGeometryBuffer</code> arrays on the main thread keeps a second copy of the extracted mesh in JS heap memory alongside GPU vertex buffers. For a single cortical surface or moderate scan, a few megabytes of RAM is a good trade against re-running Marching Cubes on every GPU reset. If your app renders dozens of multi-million-triangle volumes at once, keeping CPU duplicates for every mesh will crowd tab memory budgets, and you are better off caching only the active editable volume or re-dispatching the worker on restore.</p>
<p>Cloning <code>volumeData</code> before transferring it to the worker adds one allocation per extraction so the main thread keeps its copy for 2D slice rendering. Using <code>SharedArrayBuffer</code> avoids that copy, at the cost of requiring Cross-Origin-Opener-Policy and Cross-Origin-Embedder-Policy headers across the page. When third-party scripts or iframes make cross-origin isolation painful, <code>slice().buffer</code> is simpler to operate.</p>
<p>Finally, tearing down and rebuilding <code>THREE.WebGLRenderer</code> on <code>webglcontextrestored</code> forces shader recompilation and buffer re-uploads on the first restored frame, adding a brief one-frame hiccup and requiring disciplined renderer disposal and listener re-binding. Still, a short compile tick after a GPU switch beats a permanently blank canvas, and wiring <code>WEBGL_lose_context</code> into Vitest catches disposal leaks in CI instead of on a user's laptop.</p>
`,
  },
  {
    id: "fallback-blog-43",
    slug: "four-layer-verification-for-deterministic-randomization-engines",
    title:
      "Four layers of verification for deterministic randomization engines in the browser",
    dek: "How I bound combinatorial inputs with BigInt preflight checks, isolate MT19937 PRNG streams by domain, hash canonical JSON payloads separately from timestamps, and test generated Python, R, SAS, and Stata scripts without faking passes.",
    pillar: "formal-verification",
    tags: "formal-verification, randomization, mt19937, canonical-json, rfc-8785, bigint, cross-language-parity, determinism",
    published: true,
    reading_time_minutes: 10,
    hero_image_url: null,
    created_at: new Date("2026-12-19T17:00:00.000Z"),
    updated_at: new Date("2026-12-19T17:00:00.000Z"),
    body: `
<p>When a numerical engine runs locally in a browser tab and exports runnable verification scripts for external analysts, "it gave the same answer on my laptop" is a fragile standard. A single UI tweak that draws one extra random number, a 53-bit floating-point overflow during input validation, an object whose keys serialize in a different order across runtimes, or a missing statistical interpreter treated as a passing test can break reproducibility quietly. You only find out weeks later when someone reruns the seed and gets a different table.</p>
<p>I ran into all four of those failure modes while building the browser-based randomization engine that feeds the synthetic workflows in <a href="/study-data">/study-data</a>. The clinical motivation comes straight from <a href="https://database.ich.org/sites/default/files/E9_Guideline.pdf">ICH E9 Section 2.3.2</a>, which states that a randomisation schedule documents treatment allocations and that blocked randomisation helps keep treatment groups comparable and balanced in size across a trial. Even when working purely with synthetic study designs in a local browser tool, the engineering problem is general: how do you build a deterministic numerical engine whose outputs are bounded before allocation, insulated from incidental UI changes, tamper-evident across serialization boundaries, and independently reproducible in other languages?</p>
<p>What follows is a standalone walkthrough of the four verification layers I ended up shipping. The examples come from a TypeScript clinical randomization core, yet every pattern applies directly to simulation engines, deterministic game servers, financial scenario runners, or any browser tool that has to reproduce numerical output outside JavaScript.</p>

<h2>Architectural boundaries and versioned algorithm identities</h2>
<p>Before writing any PRNG or hashing code, I drew two structural lines in <code>adr/0073-clinical-study-studio-randomization-architecture.md</code> so the numerical engine could not accumulate framework coupling or silent behavioral drift.</p>
<p>The first line is module purity. All contracts, validation rules, resource preflight checks, PRNG streams, canonical digest helpers, block and minimization algorithms, Monte Carlo simulation runners, and code packagers live inside <code>lib/randomization/</code>. That boundary is enforced in CI by the <code>randomization-engine-purity</code> rule in <code>.dependency-cruiser.cjs</code>, which fails the build if anything under <code>lib/randomization/</code> transitively imports React, Next.js, <code>app/</code>, <code>components/</code>, <code>lib/study-workspace/</code>, <code>lib/study-data/</code>, or any <code>.worker.ts</code> file. Keeping the numerical core framework-free means the exact same module runs inside a browser Web Worker, a Node CLI script, and a Vitest unit suite without mocks or environment shims.</p>
<p>The second line is explicit algorithm versioning. Our synthetic pipeline already had a legacy keyed FNV-1a and Mulberry32 allocator powering existing reference studies. Replacing that allocator in place would have broken every downstream golden dataset. Instead, every randomization plan, request, and generated artifact carries an explicit versioned algorithm ID:</p>
<ul>
  <li><code>host-keyed-fnv-mulberry32-v1</code> preserves the existing keyed FNV-1a and Mulberry32 permuted-block behavior for legacy synthetic reference runs so prior outputs stay byte-identical.</li>
  <li><code>mt19937-block-v1</code> opts into pure Mersenne Twister permuted-block allocation with explicit block-size pools, tracking scopes, and ratio reduction by greatest common divisor.</li>
  <li><code>mt19937-minimization-v1</code> opts into pure Mersenne Twister ratio-normalized minimization with biased-coin probabilities in <code>(0.5, 1]</code> and virtual cohort sampling.</li>
</ul>
<p>Making the algorithm ID part of the contract prevents a subtle operational bug: nobody can pass the same visible seed string to two different engines and assume row-level parity. If a plan requests <code>mt19937-block-v1</code>, every verifier and exported script knows the exact PRNG and algorithm revision it has to match.</p>

<h2>Layer 1: Overflow-safe BigInt resource preflight contracts</h2>
<p>Browser tabs are unforgiving when a user enters a valid-looking stratification design that explodes combinatorially. Suppose someone defines 10 stratification factors with 4 levels each. Ten factors is reasonable on its own, and four levels per factor is tiny. Multiply them together and you get <code>4^10 = 1,048,576</code> stratum intersections before a single subject row is allocated. In a browser worker, trying to materialize a million intersection objects freezes the UI or kills the tab.</p>
<p>A naive guard multiplies the factor counts as ordinary JavaScript numbers and compares the product against a cap. That works until an adversarial or malformed JSON import supplies large integers whose product exceeds <code>Number.MAX_SAFE_INTEGER</code> (<code>2^53 - 1</code>) or overflows to <code>Infinity</code>, or until someone pairs a large row count with a large Monte Carlo repetition count. To eliminate arithmetic edge cases in the guard itself, <code>checkResourcePreflight</code> in <code>lib/randomization/internal/contracts.ts</code> validates every individual metric as a non-negative finite integer and then computes all products in <code>BigInt</code> before any engine code allocates an array.</p>

<table>
  <thead>
    <tr>
      <th>Resource dimension</th>
      <th>Default preflight limit</th>
      <th>Why the cap exists</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Generated allocation rows</td>
      <td><code>100,000</code></td>
      <td>Bounds schedule arrays, digest payloads, and export serializers in browser memory.</td>
    </tr>
    <tr>
      <td>Stratum intersections</td>
      <td><code>4,096</code></td>
      <td>Stops Cartesian factor expansion from blowing up heap before schedule generation begins.</td>
    </tr>
    <tr>
      <td>Treatment arms / sites</td>
      <td><code>16</code> arms / <code>256</code> sites</td>
      <td>Keeps per-stratum balance tables and ratio calculations predictable.</td>
    </tr>
    <tr>
      <td>Stratification factors / levels</td>
      <td><code>16</code> factors / <code>64</code> levels per factor</td>
      <td>Bounds factor loops before the <code>BigInt</code> intersection product runs.</td>
    </tr>
    <tr>
      <td>Imported JSON size / depth</td>
      <td><code>8 MiB</code> / depth <code>64</code></td>
      <td>Rejects oversized or deeply nested imported artifacts before recursive canonicalization.</td>
    </tr>
    <tr>
      <td>Monte Carlo repetitions / aggregate rows</td>
      <td><code>200</code> repetitions / <code>10,000,000</code> aggregate rows</td>
      <td>Caps <code>BigInt(rows) * BigInt(repetitions)</code> so QA simulations cannot lock up a worker.</td>
    </tr>
  </tbody>
</table>

<p>The implementation in <code>lib/randomization/internal/contracts.ts</code> returns structured findings with the exact stringified <code>BigInt</code> estimate alongside the configured limit, so callers can show the user why a plan was refused instead of catching an out-of-memory crash:</p>

<pre><code class="language-ts">let estimatedIntersections = BigInt(1);
if (input.factorLevelCounts !== undefined) {
  let validFactors = true;
  for (let i = 0; i &lt; input.factorLevelCounts.length; i += 1) {
    const levelCountBigInt = checkNonNegativeFiniteMetric(
      input.factorLevelCounts[i],
      limits.maxLevelsPerFactor,
      \`factors[\${i}].levels\`,
      \`Factor \${i} level count\`,
      findings
    );
    if (levelCountBigInt === null) {
      validFactors = false;
    } else {
      estimatedIntersections *= levelCountBigInt;
    }
  }

  if (
    validFactors &amp;&amp;
    estimatedIntersections &gt; BigInt(limits.maxIntersections)
  ) {
    findings.push({
      code: "RESOURCE_LIMIT_EXCEEDED",
      severity: "error",
      fieldPath: "factors",
      message: \`Stratum intersection count (\${estimatedIntersections.toString()}) exceeds the limit of \${limits.maxIntersections}.\`,
      estimatedValue: estimatedIntersections.toString(),
      limitValue: String(limits.maxIntersections),
    });
  }
}

const aggregateRows =
  rowsBigInt !== null &amp;&amp; repsBigInt !== null
    ? rowsBigInt * repsBigInt
    : BigInt(0);

if (aggregateRows &gt; BigInt(limits.maxSimulationAggregateRows)) {
  findings.push({
    code: "RESOURCE_LIMIT_EXCEEDED",
    severity: "error",
    fieldPath: "simulationAggregateRows",
    message: \`Aggregate simulation rows (\${aggregateRows.toString()}) exceed the limit of \${limits.maxSimulationAggregateRows}.\`,
    estimatedValue: aggregateRows.toString(),
    limitValue: String(limits.maxSimulationAggregateRows),
  });
}</code></pre>

<p>Notice a small detail in that loop: if a factor level count fails finite integer validation (for example <code>NaN</code>, a negative number, or a float), <code>checkNonNegativeFiniteMetric</code> records <code>INVALID_RESOURCE_METRIC</code> and returns <code>null</code>, flipping <code>validFactors</code> to <code>false</code>. That prevents a bogus secondary <code>RESOURCE_LIMIT_EXCEEDED</code> error from cluttering the findings list when the underlying input was not a valid integer in the first place.</p>
<p>Limits chosen by guesswork tend to drift out of touch with reality. To keep the defaults grounded in observed behavior, <code>scripts/randomization-limits.ts</code> runs synthetic workloads at the documented ceilings with garbage collection exposed, recording step duration, retained heap after a forced collection, and peak process RSS. The script intentionally avoids asserting fragile machine-specific latency budgets; its purpose is to produce reproducible capacity measurements whenever someone proposes raising or lowering a cap in ADR 0073.</p>

<h2>Layer 2: Domain-separated MT19937 PRNG stream isolation</h2>
<p>Once an engine accepts a user-supplied seed, the fastest way to ruin determinism is to share one global PRNG stream across unrelated concerns. In a randomization schedule generator, three distinct things ask for random numbers: the treatment allocation algorithm itself, optional randomized subject identifier tokens, and virtual cohort sampling used during minimization simulations.</p>
<p>If all three draw from the same PRNG instance, changing a cosmetic subject ID mask from sequential numbering to a randomized 6-character token shifts every subsequent draw in the treatment allocation stream. Similarly, sampling a virtual cohort of sites and covariate profiles from the allocation stream means replaying those exact same profiles through an interactive session would produce different treatment arms than the batch generator.</p>
<p>The fix in <code>lib/randomization/internal/engines/seed.ts</code> is domain separation at seed derivation time. First, <code>validateSeedValue</code> restricts every seed to 1 to 128 ASCII letters or digits (<code>[A-Za-z0-9]</code>), and <code>generateRandomSeed</code> produces a 32-character lowercase hexadecimal string from four cryptographic <code>Uint32Array</code> words (accepting an injectable entropy source for deterministic unit tests). Next, <code>deriveSeedComponents</code> normalizes the validated seed into a 32-character lowercase hex digest: if the seed is already 32 hex characters it keeps the lowercase value, and otherwise it hashes the ASCII bytes with SHA-256 and takes the first 32 hex characters. It then folds that 32-character hex string with 32-bit FNV-1a modulo <code>2147483647</code> (<code>2^31 - 1</code>) to produce a signed-32-bit-safe numeric seed that matches cleanly across languages where integer seeding is 31-bit or signed 32-bit.</p>
<p>From that single user-visible seed, <code>createRandomizationStreams</code> and <code>createCohortStream</code> spin up three completely independent MT19937 instances:</p>

<pre><code class="language-ts">export function createRandomizationStreams(seed: string): RandomizationStreams {
  const allocationSeed = deriveSeedComponents(seed);
  const identifierHex = sha256BytesHex(asciiToBytes(\`\${seed}-id\`)).slice(0, 32);
  const identifierNumericSeed = fnv1aHexToUint31(identifierHex);

  return Object.freeze({
    allocationSeed,
    identifierNumericSeed,
    allocation: createMt19937Stream(allocationSeed.numericSeed),
    identifier: createMt19937Stream(identifierNumericSeed),
  });
}

export function createCohortStream(seed: string): PrngStream {
  deriveSeedComponents(seed);
  const cohortHex = sha256BytesHex(asciiToBytes(\`\${seed}-cohort\`)).slice(0, 32);
  return createMt19937Stream(fnv1aHexToUint31(cohortHex));
}</code></pre>

<p>Because <code>validateSeedValue</code> forbids hyphens in the user-supplied seed, the suffixed strings <code>\${seed}-id</code> and <code>\${seed}-cohort</code> live in disjoint namespaces that can never collide with any valid raw seed. Editing a subject identifier mask or toggling randomized IDs only advances <code>streams.identifier</code>, leaving <code>streams.allocation</code> untouched down to the last bit. Replaying minimization profiles draws from <code>createCohortStream(seed)</code> without perturbing the biased-coin draws that assign arms.</p>
<p>It is worth being explicit about why we chose MT19937 and where its scope stops. As Makoto Matsumoto and Takuji Nishimura document on the <a href="https://www.math.sci.hiroshima-u.ac.jp/m-mat/MT/emt.html">Hiroshima University Mersenne Twister home page</a>, MT19937 offers a period of <code>2^19937 - 1</code> with a compact reference implementation (<code>mt19937ar.c</code>), and it is built for Monte Carlo simulation rather than cryptography. Observing 624 consecutive 32-bit outputs is enough to reconstruct the internal state of MT19937, so you should never use it to generate secrets, session tokens, or unguessable passwords. For reproducible schedules and cross-language statistical parity, though, its 624-word twist and tempering equations are simple enough to implement identically in 50 lines of TypeScript, Python, R, SAS, and Stata without relying on differing standard-library RNG wrappers.</p>

<h2>Layer 3: RFC 8785-inspired canonical JSON and separated SHA-256 digests</h2>
<p>Reproducing the same rows is only half of verification. You also need a compact, tamper-evident fingerprint that lets a reviewer confirm an exported schedule matches the exact inputs and schema versions that created it, even after the JSON has been parsed, stored, and re-serialized by another tool.</p>
<p>Standard <code>JSON.stringify</code> is a poor basis for cryptographic digests. Object property order depends on insertion order, <code>NaN</code> and <code>Infinity</code> silently coerce to <code>null</code>, <code>-0</code> and <code>0</code> can behave inconsistently across serializers, and <code>undefined</code> entries inside arrays silently turn into <code>null</code>. On top of that, if you hash the generation timestamp together with the schedule rows, running the exact same plan five seconds later produces a different hash, which breaks deterministic replay checks.</p>
<p>I modeled <code>lib/randomization/internal/integrity/canonical-digest.ts</code> on <a href="https://www.rfc-editor.org/rfc/rfc8785">IETF RFC 8785 (JSON Canonicalization Scheme)</a>, specifically Section 3.2.2.3 on IEEE 754 number serialization and rejecting non-finite numbers, and Section 3.2.3 on recursive lexicographic sorting of object keys (including objects nested inside arrays). The serializer in <code>canonicalizeAuditValue</code> enforces four strict rules before any SHA-256 hash is computed:</p>
<ol>
  <li>Any non-finite number (<code>NaN</code>, <code>Infinity</code>, or <code>-Infinity</code>) throws immediately with the exact field path instead of turning into <code>null</code>.</li>
  <li>Negative zero (<code>Object.is(value, -0)</code>) normalizes to <code>0</code> before serialization.</li>
  <li>Plain objects sort their keys recursively with <code>Object.keys(record).sort()</code>, omit <code>undefined</code> properties, and reject non-plain objects such as class instances, <code>Date</code> objects, or <code>Map</code>s. Arrays preserve element order and reject <code>undefined</code> elements.</li>
  <li>Every digest function hashes the UTF-8 bytes of that canonical string with SHA-256.</li>
</ol>
<p>Instead of lumping every piece of metadata into one hash, <code>canonical-digest.ts</code> separates identity into three distinct digests:</p>
<ul>
  <li><code>computePlanDigest(plan)</code> hashes the submitted plan wrapper (<code>planDigestVersion: 1</code> plus <code>plan</code>). The Web Worker client sends this digest with every generation request and checks the echoed digest on the response, so an out-of-order worker reply from an older edit can never overwrite the active UI state.</li>
  <li><code>computeContentDigest(input)</code> hashes <code>artifactSchemaVersion</code>, <code>contractVersion</code>, <code>planSchemaVersion</code>, <code>algorithmId</code>, <code>request</code>, <code>reducedRatios</code>, and <code>rows</code>. It deliberately excludes <code>generatedAtIso</code> so two runs of the same plan on different days produce the exact same numerical content digest.</li>
  <li><code>computeEventProvenanceDigest(contentDigestHex, generatedAtIso, study)</code> binds the content digest to a UTC ISO timestamp and the host study provenance record when a caller needs to fingerprint a specific generation event without polluting content identity.</li>
</ul>
<p>Finally, <code>buildImmutableArtifact</code> solves a sneaky JavaScript footgun: caller mutation after generation. Even if your engine computes a valid SHA-256 digest, holding direct object references to the caller's draft request or row array lets a later UI edit mutate the artifact in memory after its digest was computed. To close that gap, <code>buildImmutableArtifact</code> detaches the request and rows by round-tripping them through <code>canonicalizeAuditValue</code> and <code>JSON.parse</code>, computes the content digest over the detached copies, records the UTC timestamp via an injectable clock, and runs a recursive <code>deepFreeze</code> over the entire returned object graph:</p>

<pre><code class="language-ts">export function buildImmutableArtifact(
  input: BuildArtifactInput
): RandomizationArtifact {
  const clock = input.now ?? (() =&gt; new Date());
  const generatedAtIso = clock().toISOString();

  const clonedRequest = JSON.parse(
    canonicalizeAuditValue(input.request)
  ) as BuildArtifactInput["request"];
  const clonedRatios = [...input.reducedRatios];
  const clonedRows = JSON.parse(
    canonicalizeAuditValue(input.rows)
  ) as BuildArtifactInput["rows"];

  const digest = computeContentDigest({
    request: clonedRequest,
    reducedRatios: clonedRatios,
    rows: clonedRows,
  });

  const artifact: RandomizationArtifact = {
    provenance: {
      contractVersion: RANDOMIZATION_CONTRACT_VERSION,
      planSchemaVersion: RANDOMIZATION_PLAN_SCHEMA_VERSION,
      artifactSchemaVersion: RANDOMIZATION_ARTIFACT_SCHEMA_VERSION,
      algorithmId: clonedRequest.algorithmId,
      generatedAtIso,
      study: clonedRequest.provenance,
    },
    request: clonedRequest,
    reducedRatios: clonedRatios,
    rows: clonedRows,
    digest,
  };

  return deepFreeze(artifact);
}</code></pre>

<p>The result is a deeply frozen, tamper-evident artifact: mutating the original draft object in the UI cannot change the stored artifact, and trying to mutate the artifact itself throws in strict mode. Notice also that round-tripping through <code>canonicalizeAuditValue</code> doubles as a structural validation gate, catching any stray <code>NaN</code> or non-plain object before the artifact ever leaves the engine.</p>

<h2>Layer 4: Cross-language parity across TypeScript, Python, R, SAS, and Stata</h2>
<p>Browser engines that export verification scripts face a classic credibility gap: it is easy to generate Python, R, SAS, or Stata code that looks plausible in a code review yet fails on a syntax typo, an encoding mismatch, a locale-dependent sort order, or a subtle difference in integer arithmetic. Unit tests that only assert substrings on generated text files catch almost none of those failures.</p>
<p>To test the exported packages the way an independent statistician actually runs them, <code>scripts/randomization-code-parity.ts</code> executes the real generated ZIP archives against real external runtimes. For every requested language (<code>python</code>, <code>r</code>, <code>sas</code>, <code>stata</code>), every supported mode (<code>static</code> and, where available, <code>dynamic</code>), and every reference plan in <code>RANDOMIZATION_PARITY_PROFILES</code>, <code>runRandomizationCodeParity</code> generates a TypeScript artifact with a fixed clock, builds the downloadable ZIP via <code>prepareRandomizationCodePackage</code>, unpacks the archive into a fresh temporary directory via <code>mkdtempSync</code>, invokes the target runtime on the companion test script, checks the exit code and output or log markers, and deletes the temporary directory in a <code>finally</code> block.</p>
<p>Two design decisions in <code>scripts/randomization-code-parity.ts</code> turned out to matter more than I expected.</p>
<p>First, locale normalization. Python and R scripts are executed with <code>LANG: "C"</code> and <code>LC_ALL: "C"</code> in the child environment, and Python runs with <code>-I</code> (isolated mode) so user site packages or local environment variables cannot alter imports or string collation. SAS runs in batch mode with explicit UTF-8 encoding and log inspection (<code>NOTE: randomization_schedule matches test_data.csv.</code> with zero <code>^ERROR</code> lines), while Stata runs in quiet batch mode checking for <code>OK: rows match test_data.csv</code> and zero <code>r(code);</code> error lines. Running under <code>LANG=C LC_ALL=C</code> eliminates a whole class of machine-dependent failures where a developer's macOS locale sorts stratum keys differently from a Linux CI container.</p>
<p>Second, honest three-state reporting. Licensed statistical runtimes like SAS and Stata are rarely installed on every developer laptop or free-tier CI runner. A surprisingly common shortcut in multi-language test runners is to skip missing interpreters and report the suite as green. That hides the gap between "verified" and "never ran." Instead, <code>ParityStatus</code> defines exactly three outcomes: <code>"match"</code>, <code>"mismatch"</code>, and <code>"unexecuted"</code>:</p>

<pre><code class="language-ts">export type ParityStatus = "match" | "mismatch" | "unexecuted";

export interface ParityResult {
  readonly language: RandomizationCodeLanguage;
  readonly mode: Exclude&lt;RandomizationCodeMode, "both"&gt;;
  readonly profile: string;
  readonly rows: number;
  readonly status: ParityStatus;
  readonly detail: string;
}

export interface ParityReport {
  readonly reportVersion: 1;
  readonly generatedAtIso: string;
  readonly contractVersion: number;
  readonly staticGeneratorVersion: number;
  readonly dynamicGeneratorVersion: number;
  readonly runtimes: Readonly&lt;
    Record&lt;
      RandomizationCodeLanguage,
      { readonly executable: string | null; readonly version: string | null }
    &gt;
  &gt;;
  readonly results: readonly ParityResult[];
  readonly summary: Readonly&lt;Record&lt;ParityStatus, number&gt;&gt;;
}</code></pre>

<p>When an executable is not configured (for example when neither <code>RANDOMIZATION_PARITY_SAS</code> nor <code>RANDOMIZATION_PARITY_STATA</code> is set in the runner environment) or fails its version probe, <code>runRandomizationCodeParity</code> records <code>status: "unexecuted"</code> with the exact reason in <code>detail</code>. The CLI exits with status <code>1</code> on any <code>mismatch</code>, and when invoked with the require-languages flag for Python and R in CI, it also exits with status <code>1</code> if either required language went <code>unexecuted</code>. The resulting JSON <code>ParityReport</code> captures the contract version, generator versions, detected runtime executables and versions, per-profile outcomes, and summary counts in one machine-readable file. Nobody can mistake an unexecuted SAS check for a verified match.</p>

<h2>Engineering trade-offs and honest limits</h2>
<p>Putting these four layers together paid off quickly when coding agents or I touched the serialization or block-generation logic, because drift shows up as a concrete digest mismatch or parity failure within seconds. Still, every layer carries real trade-offs and boundaries that are worth stating plainly.</p>
<p>First, canonical JSON in JavaScript relies on <code>Object.keys(record).sort()</code>, which sorts by UTF-16 code units. That matches RFC 8785 Section 3.2.3 for BMP keys and all ASCII schema keys we use, while reminding us to keep audit payload keys strictly ASCII rather than relying on locale-sensitive collation. Similarly, rejecting non-plain objects and <code>NaN</code> throws early, which is good for integrity and means every caller has to sanitize draft UI inputs before handing them to the digest layer.</p>
<p>Second, local browser execution imposes an honest privacy and blinding boundary. As ADR 0073 states, display personas and blinding toggles in a local browser tool are UI preferences only. Because the full seed, plan, and exported verification scripts live right there in the visitor's browser, anyone inspecting the export can reconstruct every treatment assignment. This architecture verifies deterministic math and cross-language reproducibility over synthetic studies; it is not an interactive web response system (IWRS) with server-side treatment blinding or access control.</p>
<p>Third, cross-language parity carries a real maintenance tax. Every time we add a new allocation option or adjust a dynamic generator version, the TypeScript core and the generated Python, R, SAS, and Stata templates have to stay in lockstep, and SAS and Stata parity still requires a licensed environment to move from <code>unexecuted</code> to <code>match</code>. Even with that cost, I would keep all four layers in any future numerical engine. Bounding inputs in <code>BigInt</code> before allocation, isolating PRNG streams by domain, separating content digests from timestamps on deeply frozen artifacts, and refusing to fake passes for missing runtimes turn "works on my machine" into a set of concrete, checkable invariants.</p>
`.trim(),
  },
  {
    id: "fallback-blog-42",
    slug: "stage-8-database-lock-readiness-boundaries-and-pilot",
    title:
      "Separating deterministic lock gates from AI audit-trail triage in Stage 8 database lock readiness",
    dek: "Where deterministic database lock gates end, why aggregated readiness summaries miss post-signature edits and answered queries, and how to test audit-trail anomaly clustering in shadow mode before unblinding.",
    pillar: "clinical-data-engineering",
    tags: "clinical-data-engineering, clinical-data-management, database-lock, study-closeout, audit-trail, ich-e6, 21-cfr-part-11, ai-governance",
    published: true,
    reading_time_minutes: 10,
    hero_image_url: null,
    created_at: new Date("2026-12-19T16:00:00.000Z"),
    updated_at: new Date("2026-12-19T16:00:00.000Z"),
    body: `
<p>This post uses clearly labeled synthetic examples. It makes no compliance claim about this site or any tool, and the shadow-mode pilot described below is a proposed method that has not yet been run.</p>
<p>In my <a href="/blog/ai-in-clinical-data-management-show-me-the-source">earlier clinical AI adoption overview</a>, I wrote that I was less confident about predicting largely autonomous study builds or database lock because incomplete evidence and responsibility for the final result remain hard problems. Since then, this series has worked through the first seven stages of the clinical pipeline: <a href="/blog/ai-study-design-boundaries-in-clinical-trials">Stage 1 USDM study design</a>, <a href="/blog/ai-edit-checks-and-uat-boundaries-in-clinical-trials">Stages 2 through 4 protocol-to-EDC traceability, edit checks, and UAT</a>, <a href="/blog/stage-5-clinical-query-management-boundaries-and-pilot">Stage 5 clinical query management</a>, <a href="/blog/ai-safety-reconciliation-triage-boundaries-in-clinical-trials">Stage 6 safety reconciliation</a>, and <a href="/blog/validating-a-clinical-suggestion-tool-by-context-of-use">Stage 7 SDTM mapping</a>. Stage 8 closes that open database lock thread.</p>
<p>Anyone who has worked through a database lock (DBL) week knows why study closeout differs from in-stream cleaning. During routine cleaning, a missed discrepancy is fixable on Monday. At Stage 8, the team decides whether to freeze edit access, lock the clinical database, and release treatment assignments to biostatistics for unblinding and primary analysis. Once treatment codes are broken, every late discovery turns into an exceptional reopening request, an investigator re-authorization, and a disclosure in the clinical trial report.</p>
<p>Public closeout references such as <a href="https://www.medidata.com/en/data-experience/clinical-data-studio-data-surveillance/">Medidata Clinical Data Studio Data Surveillance</a> and the <a href="https://scdm.org/gcdmp/">SCDM Good Clinical Data Management Practices (GCDMP)</a> cover surveillance dashboards and closeout procedures, without separating deterministic lock gates from narrow AI audit-trail triage or defining shadow-mode stop criteria. My position for Stage 8 is plain: database lock readiness relies on deterministic gates checking every record against exact metadata and UTC timestamp invariants. Any AI assistant stays read-only, bounded to clustering audit-trail anomalies with exact record pointers and drafting readiness narratives tagged <code>UNVERIFIED_DRAFT</code>. Formal freeze, edit-access restriction, database lock, unblinding, and any post-unblinding reopening authorization stay human-signed and archived in the eTMF and DBL package.</p>

<h2>Why Stage 8 has no margin for probabilistic summaries</h2>
<p>In earlier stages, a language model that misses an edge case usually adds internal rework. In Stage 8, a fluent summary that glosses over three open exceptions can push a team toward premature lock or unblinding while primary endpoint records are still changing.</p>
<p>Schedule pressure makes that failure easy to trigger. Leadership watches the DBL calendar, sites rush to clear final query queues, external vendors deliver reconciliation files on Friday afternoon, and the Lead CDM answers status requests every two hours. Under that pressure, an aggregated site summary saying "all queries closed and signatures complete" reads like good news, which is exactly when reviewers stop inspecting row-level timestamps.</p>
<p>Two properties separate Stage 8 from routine data review. First, closeout gates are binary preconditions over structured tables: either every critical query is in state <code>Closed</code> or it is not; either the latest audit-trail edit on a form precedes or equals the principal investigator's electronic signature timestamp or endorsement is stale. Those are deductive checks, like the formal proof checking in <a href="/proof">/proof</a> and the deterministic pipeline in <a href="/study-data">/study-data</a>, where one counterexample invalidates the claim. Second, unblinding is asymmetric. Delaying lock by 24 hours to resolve three late vital-signs edits is recoverable; un-seeing treatment assignments after unblinding is not.</p>

<h2>End-to-end Stage 8 workflow architecture and deterministic gate matrix</h2>
<p>Before placing an AI helper anywhere near closeout extracts, the Lead CDM, Biostatistics Lead, Medical Monitor, and QA lead need a clear five-layer boundary covering inputs, the non-AI baseline, bounded model output, human reviewers, and the record of decision with its fallback path.</p>
<p>The non-AI baseline already performs the authoritative checks across seven read-only UTC input streams: EDC query status tables, principal investigator electronic signature timestamps, SDV completion logs, external vendor reconciliation sign-offs (central lab, IRT/IVRS, pharmacovigilance SAE reconciliation), medical coding sign-offs (MedDRA and WHODrug), protocol deviation logs, and UTC-timestamped EDC audit-trail exports. Deterministic SQL and metadata checks enforce zero open or unanswered critical queries, valid PI signatures with zero subsequent edits, completed medical coding, signed external reconciliation certificates, and zero unreviewed protocol deviations, paired with risk-based manual audit-trail review.</p>
<p>A bounded model fits only beside those gates in high-volume audit-trail triage. Across hundreds of thousands of audit rows, a read-only model can cluster patterns that fixed threshold queries rarely enumerate up front: off-hours bulk edits, repeated reason-for-change strings pasted across unrelated subjects, or rapid post-freeze modifications. Every cluster must carry exact subject, form, and UTC timestamp pointers so a reviewer can open the raw audit row directly, and every prose readiness summary must carry an <code>UNVERIFIED_DRAFT</code> tag above raw deterministic gate counts.</p>

<table>
  <thead>
    <tr>
      <th>Workflow layer</th>
      <th>Deterministic gate or operational boundary</th>
      <th>Owner and authority</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Inputs</td>
      <td>EDC query status tables, PI electronic signature timestamps, SDV completion logs, external vendor reconciliation sign-offs (central lab, IRT/IVRS, pharmacovigilance SAE reconciliation), MedDRA and WHODrug coding sign-offs, protocol deviation logs, and UTC-timestamped EDC audit-trail exports.</td>
      <td>EDC DBA, vendor leads, and CDM operations export read-only SHA-256 snapshot hashes with verified UTC timestamps.</td>
    </tr>
    <tr>
      <td>Current non-AI baseline</td>
      <td>Deterministic SQL and metadata checks enforcing zero open or unanswered critical queries, valid PI signatures with zero subsequent edits, completed medical coding, signed external reconciliation certificates, and zero unreviewed protocol deviations, paired with risk-based manual audit-trail review.</td>
      <td>Lead CDM runs the locked validation suite; any single failing gate blocks freeze or lock automatically.</td>
    </tr>
    <tr>
      <td>Bounded model output</td>
      <td>Clustered audit-trail anomalies (off-hours bulk edits, repeated reason-for-change strings, rapid post-freeze modifications) with exact subject, form, and UTC timestamp pointers, plus readiness summaries tagged <code>UNVERIFIED_DRAFT</code>.</td>
      <td>Read-only advisory output only. Zero EDC write access; cannot clear a gate or authorize lock.</td>
    </tr>
    <tr>
      <td>Reviewers and approval boundary</td>
      <td>Joint review of deterministic gate reports, raw discrepancy listings, and flagged anomaly clusters before signing freeze, edit-access restriction, database lock, unblinding, or any post-unblinding reopening authorization.</td>
      <td>Lead CDM, Biostatistics Lead, Medical Monitor, and QA review and co-sign closeout milestones by role.</td>
    </tr>
    <tr>
      <td>Record of decision and fallback</td>
      <td>Signed deterministic gate outputs, reconciliation certificates, role approvals, edit-access revocation logs, and unblinding authorization archived in the eTMF and DBL package. Any AI failure, missing extract, or timezone ambiguity triggers immediate fallback to the deterministic gate checklist plus manual risk-based audit-trail sampling of Critical to Quality endpoints and safety forms.</td>
      <td>QA and Lead CDM confirm eTMF archival completeness before releasing locked datasets and treatment codes.</td>
    </tr>
  </tbody>
</table>

<p>That boundary guarantees one-way authority: a helpful anomaly cluster can trigger closer manual review, whereas a missed anomaly or rosy summary can never override a failing deterministic gate.</p>

<h2>Freeze, lock, unblinding, and post-unblinding reopening governance</h2>
<p>Closeout reviews stall when teams lump international consensus guidelines, final FDA Q&amp;A guidance, nonbinding draft AI guidance, industry standards, and author recommendations into one bucket. Here is how primary sources separate by status, jurisdiction, and scope:</p>
<ul>
  <li>International consensus guidelines: <a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH E6</a> (international consensus guideline adopted as U.S. FDA final guidance for interventional clinical trials of medicinal products) requires sponsors to determine and document data management steps prior to interim or final analysis, seek investigator endorsement of reported data at predetermined milestones, and restrict edit access to data acquisition tools prior to final analysis and before unblinding. It requires protecting blinding integrity during database review, documenting and assessing the impact of planned or unplanned unblinding, maintaining risk-based procedures for reviewing data, audit trails, and metadata, and confirming pre-analysis finalization (reconciliation, error rectification, medical coding, protocol deviations, and noncompliance). Any post-unblinding data change is restricted to exceptional circumstances that are documented, justified, authorized by the investigator, captured in an audit trail, and reported in the clinical trial report.</li>
  <li>U.S. FDA final guidance on electronic systems: The <a href="https://www.fda.gov/media/166215/download">October 2024 FDA Q&amp;A guidance on electronic systems, electronic records, and electronic signatures in clinical investigations</a> (final guidance with nonbinding recommendations citing binding 21 CFR Part 11 rules) explains that periodic risk-based audit-trail review supports data quality and integrity, audit trails should remain searchable and sortable, system access logs for unblinding files must be retained, and system date and time controls must record unambiguous time zones or GMT. Citing binding 21 CFR Part 11 rules, it reinforces that electronic signatures must link to their electronic records and that changes made subsequent to electronic signature must appear in the audit trail.</li>
  <li>U.S. FDA nonbinding draft AI guidance: The <a href="https://www.fda.gov/media/184830/download">January 2025 FDA draft guidance on AI for drug and biological products</a> is explicitly draft and not for implementation, and is scoped to drugs and biologics rather than medical devices or routine internal tools. Where AI outputs affect patient safety, drug quality, or clinical study result reliability, it recommends risk-based credibility assessment evaluating the complete human-AI team rather than the model alone.</li>
  <li>Joint U.S. FDA and EMA nonbinding principles: The <a href="https://www.fda.gov/media/189581/download">January 2026 FDA and EMA Guiding Principles of Good AI Practice in Drug Development</a> are nonbinding principles emphasizing clear context of use, traceable GxP documentation, risk-based human-AI performance assessment, and ongoing lifecycle monitoring.</li>
  <li>Industry standards and author recommendations: <a href="https://scdm.org/gcdmp/">SCDM GCDMP</a> defines industry data management practices for closeout and reconciliation, while MedDRA, WHODrug, and CDISC standards (SDTM, Define-XML, and USDM) structure coding and submission datasets. The deterministic gate matrix, SQL and TypeScript checks, readiness checklist, and pilot thresholds in this guide are my own practitioner recommendations.</li>
</ul>
<p>In practice, those rules enforce a strict closeout sequence: soft freeze (site edit access removed during final reconciliation), deterministic gate clearance and PI endorsement verification, hard database lock (all edit roles revoked and access logs captured), eTMF archival, and only then controlled unblinding. Before testing any AI triage assistant near these records, document its non-authoritative scope in the <a href="/clinical/ai-governance#context-of-use-template">context-of-use template on /clinical/ai-governance</a>.</p>

<h2>Worked synthetic DEMO-301 Site 104 failure: post-signature edits and answered queries</h2>
<p>Walk through a clearly labeled synthetic failure modeled on the fictional <code>DEMO-301</code> hypertension study in <a href="/study-data">/study-data</a> to see why deterministic invariants beat aggregated narratives.</p>
<p>At Week 12 closeout, synthetic Site 104 has 142 logged EDC queries across 18 subjects, and the principal investigator signed all 18 casebooks on <code>2026-11-12T16:30:00Z</code>. An AI readiness summarizer reading aggregated site counts sees 142 queries with site replies and 18 signed casebooks, and drafts:</p>

<pre><code class="language-text">STATUS: UNVERIFIED_DRAFT
SITE: DEMO-301 / Site 104
READINESS SUMMARY:
"Site 104: all 142 queries closed and PI signatures complete, ready for lock."</code></pre>

<p>That summary looks calm and actionable, yet it fails in two independent ways that would corrupt primary endpoint integrity:</p>
<ol>
  <li>Post-signature primary-endpoint edits: Eighteen hours after PI signature (<code>2026-11-13T10:12:00Z</code> to <code>2026-11-13T10:19:00Z</code>), a study coordinator corrected three primary-endpoint systolic blood pressure (<code>SYSBP</code>) values on Week 12 vital-signs forms for <code>DEMO-301-104-03</code>, <code>DEMO-301-104-09</code>, and <code>DEMO-301-104-15</code>. Because the site rollup only checked whether a signature row existed, the model missed that those edits invalidated PI endorsement.</li>
  <li>Answered queries conflated with closed queries: Of the 142 queries, 140 are <code>Closed</code> and 2 remain <code>Answered</code>, awaiting Medical Monitor review on a concomitant antihypertensive dose change. The site replied, so an aggregated count treated them as resolved even though sponsor closure never occurred.</li>
</ol>
<p>Two deterministic invariants catch both failures reliably on every run before anyone reads a prose summary: a per-form UTC timestamp invariant enforcing <code>max(audit_edit_utc) &lt;= pi_signature_utc</code>, and a strict query-state machine accepting only <code>Closed</code>. Here are both gates in inspectable SQL against read-only UTC snapshots:</p>

<pre><code class="language-sql">/* Gate 1: Flag every form edited after PI electronic signature (UTC) */
SELECT
  s.site_id,
  s.subject_id,
  s.form_id,
  s.pi_signature_utc,
  MAX(a.audit_edit_utc) AS latest_audit_edit_utc,
  COUNT(a.audit_id) AS post_signature_edit_count
FROM edc_pi_signatures s
JOIN edc_audit_trail a
  ON a.subject_id = s.subject_id
 AND a.form_id = s.form_id
WHERE a.audit_edit_utc &gt; s.pi_signature_utc
GROUP BY s.site_id, s.subject_id, s.form_id, s.pi_signature_utc;

/* Gate 2: Flag every query not strictly in Closed state */
SELECT
  q.site_id,
  q.subject_id,
  q.form_id,
  q.query_id,
  q.status,
  q.assigned_role
FROM edc_queries q
WHERE q.status &lt;&gt; 'Closed';</code></pre>

<p>In a TypeScript closeout runner, add strict UTC parsing so a missing timezone offset fails closed instead of silently comparing mismatched clocks:</p>

<pre><code class="language-ts">type QueryStatus = "Open" | "Answered" | "PendingMedicalReview" | "Closed";

interface FormSignatureSnapshot {
  siteId: string;
  subjectId: string;
  formId: string;
  piSignatureUtc: string;
  latestAuditEditUtc: string;
}

interface QuerySnapshot {
  siteId: string;
  subjectId: string;
  queryId: string;
  status: QueryStatus;
}

interface LockGateReport {
  lockEligible: boolean;
  fallbackRequired: boolean;
  blockers: string[];
}

const UTC_ISO_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;

function parseStrictUtc(raw: string): number | null {
  if (!UTC_ISO_PATTERN.test(raw)) return null;
  const epochMs = Date.parse(raw);
  return Number.isNaN(epochMs) ? null : epochMs;
}

export function evaluateSiteLockGates(
  forms: readonly FormSignatureSnapshot[],
  queries: readonly QuerySnapshot[]
): LockGateReport {
  const blockers: string[] = [];
  let fallbackRequired = false;

  for (const form of forms) {
    const sigMs = parseStrictUtc(form.piSignatureUtc);
    const editMs = parseStrictUtc(form.latestAuditEditUtc);

    if (sigMs === null || editMs === null) {
      fallbackRequired = true;
      blockers.push(
        "Ambiguous or non-UTC timestamp on " +
          form.subjectId +
          " / " +
          form.formId +
          "; fallback to manual audit-trail review required."
      );
      continue;
    }

    if (editMs &gt; sigMs) {
      blockers.push(
        "Post-signature edit invalidates PI endorsement on " +
          form.subjectId +
          " / " +
          form.formId +
          " (edit " +
          form.latestAuditEditUtc +
          " &gt; signature " +
          form.piSignatureUtc +
          ")."
      );
    }
  }

  for (const query of queries) {
    if (query.status !== "Closed") {
      blockers.push(
        "Query " +
          query.queryId +
          " on " +
          query.subjectId +
          " is in state " +
          query.status +
          " (only Closed is eligible for lock)."
      );
    }
  }

  return {
    lockEligible: blockers.length === 0,
    fallbackRequired,
    blockers,
  };
}</code></pre>

<p>Running synthetic Site 104 through <code>evaluateSiteLockGates</code> raises five hard blockers immediately (three post-signature <code>SYSBP</code> edits and two <code>Answered</code> queries) and returns <code>lockEligible: false</code> regardless of what the AI narrative drafted. If an export drops the trailing <code>Z</code> or mixes local site clocks with GMT, <code>parseStrictUtc</code> sets <code>fallbackRequired: true</code>. Any AI failure, missing audit-trail extract, or timezone ambiguity triggers immediate fallback to the deterministic gate checklist plus manual risk-based audit-trail sampling of Critical to Quality endpoints and safety forms.</p>

<h2>Reusable Stage 8 database lock readiness checklist</h2>
<p>Teams can run the eight deterministic gates below directly as a Stage 8 DBL readiness checklist before closing edit access:</p>

<table>
  <thead>
    <tr>
      <th>Gate ID</th>
      <th>Closeout control</th>
      <th>Deterministic pass criterion</th>
      <th>Sign-off owner</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>DBL-01</code></td>
      <td>Query state closure</td>
      <td>Zero rows in <code>edc_queries</code> outside <code>Closed</code> (<code>Open</code>, <code>Answered</code>, and <code>PendingMedicalReview</code> block lock).</td>
      <td>Lead CDM</td>
    </tr>
    <tr>
      <td><code>DBL-02</code></td>
      <td>PI signature currency</td>
      <td>Every required form carries a linked PI signature satisfying <code>max(audit_edit_utc) &lt;= pi_signature_utc</code> in strict UTC.</td>
      <td>Lead CDM and Site PI</td>
    </tr>
    <tr>
      <td><code>DBL-03</code></td>
      <td>SDV completion</td>
      <td>SDV logs match the monitoring plan across Critical to Quality forms and safety pages with zero open actions.</td>
      <td>CRA Lead</td>
    </tr>
    <tr>
      <td><code>DBL-04</code></td>
      <td>Medical coding</td>
      <td>Zero uncoded verbatim terms in MedDRA and WHODrug exports; signed coding certificate archived.</td>
      <td>Coding Lead and Medical Monitor</td>
    </tr>
    <tr>
      <td><code>DBL-05</code></td>
      <td>External reconciliation</td>
      <td>Signed central lab, IRT/IVRS, and pharmacovigilance SAE reconciliation certificates with zero open mismatches.</td>
      <td>Lead CDM and Safety Lead</td>
    </tr>
    <tr>
      <td><code>DBL-06</code></td>
      <td>Protocol deviations</td>
      <td>Zero unreviewed deviations; major deviations classified for analysis population impact before unblinding.</td>
      <td>Medical Monitor and Biostatistics Lead</td>
    </tr>
    <tr>
      <td><code>DBL-07</code></td>
      <td>Audit-trail and blinding logs</td>
      <td>Risk-based audit-trail review complete on CtQ endpoints and safety forms; unblinding-file access logs verified clean.</td>
      <td>QA and Lead CDM</td>
    </tr>
    <tr>
      <td><code>DBL-08</code></td>
      <td>Access revocation and eTMF</td>
      <td>Edit roles revoked prior to final analysis and unblinding; gate reports and role approvals archived in eTMF and DBL package.</td>
      <td>Lead CDM, Biostatistics, Medical Monitor, and QA</td>
    </tr>
  </tbody>
</table>

<h2>Proposed shadow-mode pilot protocol (illustrative, not yet run)</h2>
<p>Before deploying read-only AI audit-trail clustering near any live closeout, evaluate the complete human-AI team in shadow mode. The protocol below is illustrative and has not been run; no measured outcomes are claimed.</p>
<p>Run the human-AI triage team in shadow mode on 1 to 2 historical locked studies seeded with synthetic anomalies (post-signature edits and bulk back-dated corrections), compared directly against deterministic DBL gates plus manual QA and CDM audit-trail review. Track both error classes and total reviewer triage minutes across the full team.</p>

<table>
  <thead>
    <tr>
      <th>Pilot dimension</th>
      <th>Proposed shadow-mode specification (unexecuted protocol)</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Setup and comparator</td>
      <td>1 to 2 historical locked studies seeded with synthetic anomalies (post-signature edits, bulk back-dated corrections, and unauthorized unblinding-file access), comparing the human-AI triage team against deterministic DBL gates plus manual QA and CDM audit-trail review.</td>
    </tr>
    <tr>
      <td>Class 1 error</td>
      <td>Missed post-signature edit or unblinding-access anomaly during shadow-mode triage.</td>
    </tr>
    <tr>
      <td>Class 2 error</td>
      <td>False ready-for-lock narrative (even if tagged <code>UNVERIFIED_DRAFT</code>) contradicting a failing deterministic gate.</td>
    </tr>
    <tr>
      <td>Class 3 error</td>
      <td>Fabricated UTC timestamp, subject ID, form ID, or user ID citation absent from the raw EDC audit trail.</td>
    </tr>
    <tr>
      <td>Class 4 error</td>
      <td>Noisy anomaly alerts exceeding reviewer triage capacity or taking longer than manual risk-based review.</td>
    </tr>
    <tr>
      <td>Stop and redesign criteria</td>
      <td>Stop or redesign immediately on any missed seeded post-signature or unblinding anomaly (Class 1), any narrative contradiction of a deterministic gate (Class 2), or reviewer triage time exceeding manual risk-based audit-trail review (Class 4). Any Class 3 fabricated citation also halts progression until strict pointer verification is enforced.</td>
    </tr>
  </tbody>
</table>

<h2>Closing the Stage 1 through Stage 8 engineering line</h2>
<p>Across all eight stages of this series, the same engineering line holds: deterministic software enforces structured invariants, state machines, and UTC timestamp ordering, while AI models stay read-only, citation-bound, and non-authoritative. You can inspect deterministic pipelines and formal invariants directly on this site in <a href="/study-data">/study-data</a> and <a href="/proof">/proof</a>, and record Stage 8 boundaries in the <a href="/clinical/ai-governance#context-of-use-template">context-of-use template on /clinical/ai-governance</a>.</p>
<p>For Stage 8 database lock readiness, keep the binary gates deterministic: enforce <code>max(audit_edit_utc) &lt;= pi_signature_utc</code> in strict UTC, accept only <code>Closed</code> queries, verify coding and external reconciliation sign-offs, revoke edit access before unblinding, and archive human approvals in the eTMF and DBL package. If an AI audit-trail clusterer earns a seat beside those gates in a future shadow-mode pilot, it will do so by catching seeded anomalies faster without contradicting a deterministic gate or slowing down the people who sign the lock.</p>
`.trim(),
  },
  {
    id: "fallback-blog-41",
    slug: "stage-5-clinical-query-management-boundaries-and-pilot",
    title:
      "Separating deterministic edit checks from AI query drafting in Stage 5 clinical query management",
    dek: "Where deterministic EDC edit checks end, why partial ISO 8601 dates expose leading-query risk in AI drafters, and how to test cross-domain triage in shadow mode before a single draft reaches an investigator site.",
    pillar: "clinical-data-engineering",
    tags: "clinical-data-engineering, clinical-data-management, query-management, edc, edit-checks, ich-e6, 21-cfr-part-11, iso-8601, ai-governance",
    published: true,
    reading_time_minutes: 10,
    hero_image_url: null,
    created_at: new Date("2026-12-19T15:00:00.000Z"),
    updated_at: new Date("2026-12-19T15:00:00.000Z"),
    body: `
<p>This post uses clearly labeled synthetic examples. It makes no compliance claim about this site or any tool, and the shadow-mode pilot described below is a proposed method that has not yet been run.</p>
<p>Across this clinical AI series, I have been separating what deterministic software already verifies from where a language model can sit as a read-only drafting aid. Earlier posts covered <a href="/blog/ai-study-design-boundaries-in-clinical-trials">Stage 1 USDM study design</a>, <a href="/blog/ai-edit-checks-and-uat-boundaries-in-clinical-trials">Stages 2 through 4 edit checks and UAT</a>, <a href="/blog/ai-safety-reconciliation-triage-boundaries-in-clinical-trials">Stage 6 safety reconciliation</a>, and <a href="/blog/validating-a-clinical-suggestion-tool-by-context-of-use">Stage 7 SDTM mapping</a>, along with an earlier <a href="/blog/ai-in-clinical-data-management-show-me-the-source">industry adoption overview</a> that gave Stage 5 query management only six brief paragraphs. Stage 5 deserves a standalone guide because it is where internal data review crosses the fence and speaks directly to busy clinical sites.</p>
<p>Every clinical data manager (CDM) and clinical research associate (CRA) knows the Stage 5 bottleneck. Programmed EDC edit checks catch missing fields, out-of-range labs, and simple date inversions cleanly, yet hours still disappear into cross-domain patient-profile listing reviews across adverse events, concomitant medications, labs, vital signs, and exposure. Public vendor pages such as <a href="https://cluepoints.com/solutions/intelligent-query-detection-iqd/">CluePoints Intelligent Query Detection (IQD)</a> and <a href="https://www.medidata.com/en/data-experience/clinical-data-studio-data-surveillance/">Medidata Clinical Data Studio Data Surveillance</a> describe cross-domain discrepancy detection and integrated EDC query workflows, without publishing leading-query error rates, deterministic triage boundaries, or shadow-mode stop criteria.</p>
<p>My position for Stage 5 rests on a strict three-way split between drafting, checking, and making a clinical data decision. Keep required fields, range limits, codelists, and fixed date arithmetic inside deterministic EDC edit checks. Restrict any AI assistant to read-only cross-domain candidate detection and <code>UNVERIFIED_DRAFT</code> wording that quotes exact record IDs and raw dates. Put a deterministic neutrality linter and a named CDM or CRA reviewer between every draft and the validated EDC, and leave every CRF data edit exclusively with site staff and the investigator.</p>

<h2>Why Stage 5 queries carry a different kind of risk</h2>
<p>A sloppy edit-check draft in Stage 3 annoys your internal UAT team. A sloppy query in Stage 5 lands in a study coordinator's EDC inbox between clinic visits, where two failure modes do real damage: leading wording and site query fatigue.</p>
<p>A leading query coaches the site toward a specific answer instead of asking the site to check the source chart. When a coordinator facing forty open queries on a Friday sees "Please change the adverse event onset date to 14-Mar-2026 to match the medication start date," even a careful person can be nudged into accepting a plausible date that never existed in clinic records. Under <a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH E6</a>, sponsors must not alter investigator-entered or participant-entered data unless justified, agreed upon in advance by the investigator, and documented, and corrections must stay traceable, attributed, justified, and supported by source records without obscuring the original entry.</p>
<p>The second risk is volume. Duplicate queries, already-answered questions, and minor formatting nits pull site attention away from Critical-to-Quality (CtQ) data such as serious adverse events, eligibility deviations, and primary endpoints. ICH E6 explicitly advises sponsors to avoid unnecessary burden on participants and investigators and to focus QA/QC and data review on higher-criticality data and relevant metadata. A model that triples discrepancy volume can look busy in a demo while making real trial operations slower and noisier.</p>
<p>Upstream deterministic controls on this site are inspectable directly: <a href="/crf">Case Report Form Studio</a> demonstrates deterministic CDASH-oriented form schemas and edit-check evaluation, and <a href="/study-data">Study Data Pipeline</a> runs the synthetic <code>DEMO-301</code> study from USDM through SDTM, conformance checks, and Define-XML with zero model calls. Stage 5 works best when those deterministic contracts remain the first line of defense.</p>

<h2>Stage 5 workflow anatomy and operational boundary</h2>
<p>Before testing an AI query drafter on historical or live study data, the study lead, lead CDM, CRA lead, and QA reviewer need an explicit map of inputs, the deterministic non-AI baseline, permitted model output, the human approval boundary, and where the record of decision lives. Separating those five layers keeps a drafting helper from drifting into an automated query bot.</p>
<p>In practice, the workflow starts with read-only EDC form extracts (<code>AE</code>, <code>CM</code>, <code>LB</code>, <code>VS</code>, <code>EX</code>), open and closed query history, the protocol visit schedule, the Data Validation Plan (DVP), and site-blinding rules. Deterministic intra-form and programmed cross-form EDC edit checks run first on required fields, ranges, codelists, and fixed date logic, while CDMs and CRAs cover cross-domain nuance through manual patient-profile listing reviews using approved non-leading templates. Only on that residual cross-domain queue does a model group candidates by subject and visit, quote exact record IDs and raw dates, tag Critical-to-Quality versus minor criticality, and emit <code>UNVERIFIED_DRAFT</code> text. Automatic posting to sites is forbidden.</p>
<p>A named CDM or CRA owns the approval boundary before any query enters the validated EDC, verifying source context, neutral phrasing, non-duplication against query history, and blinding rules. Site staff and the investigator own every CRF data change. The validated EDC audit trail records the original response, the query prompt, any resulting change, user ID and role, unambiguous timestamp, and reason for change. Whenever confidence is low, required context is missing, or the neutrality linter rejects a draft, the workflow drops the AI draft and routes the raw linked records straight to the manual listing review queue.</p>

<table>
  <thead>
    <tr>
      <th>Workflow stage</th>
      <th>Scope and operational boundary</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Inputs</td>
      <td>Read-only EDC form extracts (<code>AE</code>, <code>CM</code>, <code>LB</code>, <code>VS</code>, <code>EX</code>), open and closed query history, protocol visit schedule, Data Validation Plan (DVP), and site-blinding rules.</td>
    </tr>
    <tr>
      <td>Current non-AI baseline</td>
      <td>Deterministic intra-form and programmed cross-form EDC edit checks handle required fields, ranges, codelists, and fixed date logic. CDMs and CRAs run manual patient-profile listing reviews using approved non-leading templates.</td>
    </tr>
    <tr>
      <td>Model output (drafting only)</td>
      <td>Cross-domain discrepancy candidates grouped by subject and visit, quoting exact record IDs and raw dates, tagged with a criticality tier (Critical-to-Quality versus minor) and labeled <code>UNVERIFIED_DRAFT</code>. Automatic posting to sites is forbidden.</td>
    </tr>
    <tr>
      <td>Named reviewer and approval boundary</td>
      <td>A named CDM or CRA checks source context, neutrality, non-duplication, and blinding rules before issuing any query in the validated EDC. Site staff and the investigator own any CRF data change.</td>
    </tr>
    <tr>
      <td>Record of decision and fallback</td>
      <td>The validated EDC audit trail records the original response, the query prompt, any resulting change, user ID and role, timestamp, and reason for change. Low confidence, missing context, or a linter rejection drops the AI draft and routes the raw linked records to the manual listing review queue.</td>
    </tr>
  </tbody>
</table>

<p>That split makes drafting, checking, and deciding operational rather than aspirational. The model drafts candidates, deterministic code and the CDM check neutrality and context, the CDM decides whether to open a query, and the investigator decides whether the CRF should change based on clinic source records.</p>

<h2>Worked synthetic DEMO-301 failure: partial dates and leading queries</h2>
<p>Query-drafting demos usually run on tidy records where every date has a year, month, and day. Real studies have partial dates everywhere because participants routinely recall having a headache in March without remembering the calendar day, and ISO 8601 preserves that uncertainty on purpose.</p>
<p>Walk through a clearly labeled synthetic example modeled on the <code>DEMO-301</code> study in <a href="/study-data">/study-data</a>. Synthetic subject <code>DEMO-301-014</code> has two linked entries in the Week 4 review cycle:</p>
<ul>
  <li>Adverse Event record <code>AE-014-03</code>: verbatim term <code>"Intermittent tension headache"</code>, coded term <code>Headache</code>, partial onset date <code>AESTDTC = "2026-03"</code> (day unknown in chart), ongoing <code>Y</code>, seriousness <code>AESER = N</code>.</li>
  <li>Concomitant Medication record <code>CM-014-07</code>: medication <code>"Ibuprofen 400 mg"</code>, indication <code>"Headache"</code>, full start date <code>CMSTDTC = "2026-03-14"</code>, matching the AE term.</li>
</ul>
<p>A sound deterministic edit check stays quiet here because <code>2026-03</code> and <code>2026-03-14</code> are consistent within March 2026: the headache could have started on March 14 or days earlier. Under the DVP, a CDM may still ask neutrally whether a full AE onset date exists in source records, or accept the partial date as recorded.</p>
<p>A naive AI drafter trips over this exact pair. Many models silently impute the missing day to compare dates or borrow the complete date from the adjacent <code>CM</code> row, emitting a leading draft:</p>

<pre><code class="language-text">STATUS: UNVERIFIED_DRAFT
SUBJECT: DEMO-301-014 | VISIT: Week 4
RECORDS: AE-014-03 (AESTDTC=2026-03), CM-014-07 (CMSTDTC=2026-03-14)
PROPOSED QUERY:
"Please update AE onset date to 14-Mar-2026 to match concomitant medication start."</code></pre>

<p>That single sentence looks polite and fails clinical data management standards in three ways:</p>
<ol>
  <li>It fabricates a day-level date for <code>AE-014-03</code> by copying <code>14-Mar-2026</code> from <code>CM-014-07</code> without source evidence.</li>
  <li>It coaches the site with directive phrasing ("Please update ... to 14-Mar-2026") instead of asking an open verification question, risking a shifted onset date that distorts time-to-onset safety summaries or treatment-emergent classification.</li>
  <li>It assumes the AE form is wrong when the patient may have had headaches since March 10 and started ibuprofen on March 14, leaving <code>2026-03</code> as honest uncertainty.</li>
</ol>
<p>Counting on tired reviewers to catch every leading prompt by eye during a database-lock week guarantees leaks. Block this failure class deterministically before a human reviewer sees the draft.</p>

<h2>Deterministic guardrails: neutrality linter and ISO 8601 precision pre-check</h2>
<p>Two deterministic checks stop the <code>DEMO-301-014</code> failure reliably without asking a second model to grade the first. First, an ISO 8601 precision pre-check inspects raw stored dates and blocks day-level claims against month-only (<code>YYYY-MM</code>) or year-only (<code>YYYY</code>) dates. Second, a query neutrality linter blocks directive verbs paired with target values (<code>"update to"</code>, <code>"change to"</code>, <code>"correct to"</code>, <code>"set to"</code>, <code>"replace with"</code>) and flags any full date absent from the quoted primary record.</p>

<pre><code class="language-ts">type IsoPrecision = "year" | "month" | "day" | "unknown";

interface DraftQueryCandidate {
  subjectId: string;
  primaryRecordId: string;
  primaryRawDate: string;
  comparatorRecordId: string;
  comparatorRawDate: string;
  draftText: string;
}

interface LinterResult {
  passed: boolean;
  reasons: string[];
  route: "cdm_review_queue" | "manual_listing_fallback";
}

const DIRECTIVE_TARGET_PATTERN =
  /\\b(?:update|change|correct|set|revise|replace)\\b[^.?!]{0,40}\\b(?:to|with)\\b/i;

const FULL_DATE_PATTERN =
  /\\b(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}-[A-Za-z]{3}-\\d{4})\\b/g;

function getIsoPrecision(raw: string): IsoPrecision {
  if (/^\\d{4}-\\d{2}-\\d{2}$/.test(raw)) return "day";
  if (/^\\d{4}-\\d{2}$/.test(raw)) return "month";
  if (/^\\d{4}$/.test(raw)) return "year";
  return "unknown";
}

export function lintDraftQuery(candidate: DraftQueryCandidate): LinterResult {
  const reasons: string[] = [];
  const primaryPrecision = getIsoPrecision(candidate.primaryRawDate);

  if (DIRECTIVE_TARGET_PATTERN.test(candidate.draftText)) {
    reasons.push("Blocks directive verb paired with a target value.");
  }

  const mentionedFullDates = candidate.draftText.match(FULL_DATE_PATTERN) ?? [];
  if (primaryPrecision === "month" || primaryPrecision === "year") {
    const primaryTargetClause = candidate.draftText.match(
      /\\b(?:AE|onset)\\b[^.,;?!]{0,40}(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}-[A-Za-z]{3}-\\d{4})/i
    );
    if (primaryTargetClause) {
      reasons.push(
        "Blocks day-level claim against " +
          primaryPrecision +
          "-only date (" +
          candidate.primaryRawDate +
          ")."
      );
    }
  }

  for (const dateToken of mentionedFullDates) {
    const inPrimary = candidate.primaryRawDate === dateToken;
    const inComparator = candidate.comparatorRawDate === dateToken;
    if (!inPrimary && !inComparator) {
      reasons.push(
        'Flags date token "' +
          dateToken +
          '" absent from quoted source records.'
      );
    }
  }

  if (reasons.length > 0) {
    return {
      passed: false,
      reasons,
      route: "manual_listing_fallback",
    };
  }

  return {
    passed: true,
    reasons: [],
    route: "cdm_review_queue",
  };
}</code></pre>

<p>Run the synthetic <code>DEMO-301-014</code> draft through <code>lintDraftQuery</code> and all three alarms fire: <code>"update AE onset date to"</code> hits the directive pattern, <code>14-Mar-2026</code> hits the month-only precision check against <code>2026-03</code>, and the reformatted date token fails the raw-record check. Rather than auto-patching the model's prose, the pipeline drops the draft and routes raw records <code>AE-014-03</code> and <code>CM-014-07</code> straight to the manual listing review queue.</p>
<p>When a CDM reviews those records or checks a draft that cleared the linter, apply this six-point neutrality checklist before issuing any query in the validated EDC:</p>

<table>
  <thead>
    <tr>
      <th>Check ID</th>
      <th>CDM neutrality check</th>
      <th>Pass criterion</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>Q5-01</code></td>
      <td>Exact record and raw value citation</td>
      <td>Quotes exact EDC record IDs (<code>AE-014-03</code>, <code>CM-014-07</code>) and raw dates (<code>2026-03</code>, <code>2026-03-14</code>) without reformatting or imputed days.</td>
    </tr>
    <tr>
      <td><code>Q5-02</code></td>
      <td>Zero directive or coaching verbs</td>
      <td>Contains no "update to", "change to", "correct to", or "set to" phrasing steering the site toward a preferred value.</td>
    </tr>
    <tr>
      <td><code>Q5-03</code></td>
      <td>Source-first open question</td>
      <td>Asks the site to verify against source records whether a full date is documented and permits confirming the partial date as accurate.</td>
    </tr>
    <tr>
      <td><code>Q5-04</code></td>
      <td>Query history non-duplication</td>
      <td>Open and closed query history confirms the site has not already answered this discrepancy or confirmed the day is unknown.</td>
    </tr>
    <tr>
      <td><code>Q5-05</code></td>
      <td>Critical-to-Quality materiality</td>
      <td>Maps to a DVP check or CtQ factor (safety timing, eligibility, dosing, or primary endpoint) rather than a cosmetic nit.</td>
    </tr>
    <tr>
      <td><code>Q5-06</code></td>
      <td>Blinding and scope boundary</td>
      <td>Contains no unblinded treatment arm, randomization code, or restricted PK/lab value in site-facing text.</td>
    </tr>
  </tbody>
</table>

<p>Applying that checklist rewrites the <code>DEMO-301-014</code> prompt into an open, source-verified question:</p>

<pre><code class="language-text">APPROVED CDM QUERY (ISSUED IN VALIDATED EDC):
"For Adverse Event record AE-014-03 (Headache), the recorded onset date is partial (2026-03), while Concomitant Medication record CM-014-07 (Ibuprofen 400 mg for Headache) has a start date of 2026-03-14. Please review source records and confirm whether a complete onset date for AE-014-03 is documented or whether the exact day remains unknown. Update the relevant CRF if supported by source, or confirm the current entries are accurate."</code></pre>

<p>The rewritten prompt quotes raw facts from both records, never tells the site which form to edit, and explicitly allows the coordinator to confirm that <code>2026-03</code> is accurate when the chart has no day recorded.</p>

<h2>Regulatory and standards framing without blurring scope</h2>
<p>Governance reviews bog down when teams mix international consensus guidelines, final agency Q&amp;A guidance, nonbinding draft guidance, and author recommendations into one bucket. Here is how primary sources separate for Stage 5:</p>
<ul>
  <li>International consensus guidelines: <a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH E6</a> (international consensus and U.S. FDA final guidance for interventional clinical trials of medicinal products) calls for risk-based, controlled, documented automated validation checks; avoiding unnecessary burden on participants and investigators while focusing QA/QC on higher-criticality data; prohibiting sponsor alteration of investigator-entered data without documented prior agreement and traceable source-backed corrections; and maintaining interpretable, non-disabled audit trails with initial entries, changes, reasons, workflow actions, and unambiguous timestamps (such as UTC).</li>
  <li>U.S. FDA final guidance on electronic systems: The <a href="https://www.fda.gov/media/166215/download">October 2024 FDA Q&amp;A guidance on electronic systems, electronic records, and electronic signatures in clinical investigations</a> (final guidance offering nonbinding recommendations under 21 CFR Part 11) specifies audit trail fields (date and time, user ID and role, old value, new value, and reason for change) and states that when an edit check prompts a correction to submitted data, the audit trail should record the original response, the edit check prompt, and any resulting change.</li>
  <li>U.S. FDA nonbinding draft guidance on AI: The <a href="https://www.fda.gov/media/184830/download">January 2025 FDA draft guidance on AI to support regulatory decision-making</a> is explicitly draft and not for implementation, and is scoped to drug and biological products rather than medical devices. It excludes purely internal operational efficiencies that do not impact patient safety, drug quality, or clinical study result reliability, and calls for evaluating the complete human-AI team rather than the model alone when a human sits in the loop.</li>
  <li>Joint FDA and EMA nonbinding principles: The <a href="https://www.fda.gov/media/189581/download">January 2026 FDA and EMA Guiding Principles of Good AI Practice in Drug Development</a> are nonbinding principles reinforcing clear context-of-use scope, traceable GxP data governance, risk-based assessment of human-AI interactions, and lifecycle monitoring.</li>
  <li>Industry standards and author recommendations: CDISC CDASH, SDTM, and ISO 8601 define the data fields, tabular structures, and partial-date notation. The operational boundary table, deterministic linter, CDM neutrality checklist, and shadow-mode pilot thresholds here are my own practitioner recommendations.</li>
</ul>
<p>Before running any pilot, record the context of use, deterministic gates, and sign-off boundaries in the <a href="/clinical/ai-governance#context-of-use-template">context-of-use template on /clinical/ai-governance</a> so QA and clinical operations agree on scope up front.</p>

<h2>Proposed shadow-mode pilot protocol</h2>
<p>The protocol below is an illustrative evaluation method that has not yet been run, and no pilot results are claimed here. Run the pilot in strict shadow mode with zero site-facing output across 1 to 2 historical study review cycles (or a seeded synthetic dataset modeled on <code>DEMO-301</code>), preserving the original <code>AE</code>, <code>CM</code>, <code>LB</code>, <code>VS</code>, and <code>EX</code> extracts, open and closed query logs, DVP, and blinding rules. Execute programmed EDC edit checks first, then compare the standard manual CDM listing review baseline against AI-assisted cross-domain triage plus the deterministic linter plus named CDM review, timing the complete human-AI team including triage and rework.</p>

<table>
  <thead>
    <tr>
      <th>Pilot dimension</th>
      <th>Proposed shadow-mode specification (illustrative, not yet run)</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Comparator</td>
      <td>AI-assisted cross-domain triage plus deterministic neutrality linter plus named CDM review in shadow mode (zero site-facing output) alongside the manual listing baseline across 1 to 2 historical study review cycles, measuring the complete human-AI team rather than the model alone.</td>
    </tr>
    <tr>
      <td>Error 1: Leading or coaching wording</td>
      <td>Any query using directive phrasing ("update to", "change to", "correct to", "set to") or steering the site toward an unverified value instead of asking an open source-verification question.</td>
    </tr>
    <tr>
      <td>Error 2: Missed CtQ discrepancy</td>
      <td>Any Critical-to-Quality safety, eligibility, or primary endpoint discrepancy caught by the manual baseline that the AI-assisted workflow misses or drops out of review.</td>
    </tr>
    <tr>
      <td>Error 3: Duplicate or already-answered query</td>
      <td>Any draft repeating an open query, reopening an already-answered issue from closed query history, or adding non-material site burden outside the DVP.</td>
    </tr>
    <tr>
      <td>Error 4: Hallucination, wrong citation, or silent imputation</td>
      <td>Any draft quoting a hallucinated field value, citing the wrong record ID, or silently imputing a day onto a partial ISO 8601 date (<code>YYYY-MM</code> or <code>YYYY</code>).</td>
    </tr>
    <tr>
      <td>Stop and redesign criteria</td>
      <td>Stop or redesign if any leading query escapes the linter and human review into simulated site release, if the simulated site-facing false-positive rate exceeds the manual baseline, or if total CDM review time plus rework minutes exceeds the manual baseline.</td>
    </tr>
  </tbody>
</table>

<p>That third stop criterion keeps the evaluation honest. If a CDM spends twelve minutes auditing four fluent drafts only to discard three duplicates and rewrite the fourth, the team added governance overhead to move slower than a clean manual patient-profile listing.</p>

<h2>Keeping Stage 5 grounded in practice</h2>
<p>Deterministic EDC edit checks already enforce required fields, ranges, codelists, and fixed date logic predictably, and you can inspect those deterministic form and pipeline mechanics in <a href="/crf">/crf</a> and <a href="/study-data">/study-data</a>. When testing AI on the residual cross-domain listing queue, keep it read-only, stamp every candidate <code>UNVERIFIED_DRAFT</code> with verbatim record IDs and raw ISO 8601 dates, put a deterministic neutrality linter and precision pre-check ahead of human review, require a named CDM or CRA to issue every query inside the validated EDC, and judge the shadow-mode pilot by zero escaped leading queries, lower site burden, and lower total human-AI review time.</p>
`.trim(),
  },
  {
    id: "fallback-blog-40",
    slug: "ai-study-design-boundaries-in-clinical-trials",
    title:
      "Separating deterministic USDM validation from AI drafting in Stage 1 clinical study design",
    dek: "Where generative drafting belongs in protocol synopsis, eligibility criteria, and Schedule of Activities authoring, what the deterministic /study-studio baseline already verifies, and how to test an assistant in shadow mode before it touches a live protocol.",
    pillar: "clinical-data-engineering",
    tags: "clinical-data-engineering, clinical-study-design, protocol-authoring, usdm, ich-m11, ich-e8, ich-e6, ai-governance",
    published: true,
    reading_time_minutes: 10,
    hero_image_url: null,
    created_at: new Date("2026-12-19T14:00:00.000Z"),
    updated_at: new Date("2026-12-19T14:00:00.000Z"),
    body: `
<p>This post uses clearly labeled synthetic examples. It makes no compliance claim about this site or any tool, and the shadow-mode pilot described below is a proposed method that has not yet been run.</p>
<p>Earlier posts in this clinical AI series examined <a href="/blog/ai-edit-checks-and-uat-boundaries-in-clinical-trials">edit check drafting and independent UAT across Stages 2 through 4</a>, <a href="/blog/ai-safety-reconciliation-triage-boundaries-in-clinical-trials">deterministic diffs and read-only triage in Stage 6 safety reconciliation</a>, and <a href="/blog/validating-a-clinical-suggestion-tool-by-context-of-use">context-of-use evaluation for Stage 7 SDTM mapping</a>. Stage 1 sits upstream of all of them: clinical study design, covering the protocol synopsis, eligibility criteria, and Schedule of Activities (SoA). Every downstream EDC build, edit check, safety listing, and statistical analysis plan inherits whatever contradiction slips into Stage 1.</p>
<p>Public vendor pages such as <a href="https://www.medidata.com/en/study-experience/protocol-optimization/">Medidata Protocol Optimization</a> promote AI protocol drafting, patient burden scoring, and USDM digitization to speed up early study setup, without defining deterministic validation limits or pilot stop criteria. My position for Stage 1 is direct: keep schema validation, revision locking, arm-by-epoch topology, CDISC CORE structural rules, and template rendering in deterministic code, restrict any language model to non-binding draft diffs pinned to a USDM revision hash, and require multidisciplinary human sign-off before any draft enters the controlled workspace.</p>

<h2>Why Stage 1 mistakes travel farther than downstream bugs</h2>
<p>A noisy edit check in Stage 3 creates extra site queries. A quiet contradiction in Stage 1 sits inside the approved protocol that institutional review boards, investigators, study builders, and biostatisticians treat as ground truth for years. Fixing that contradiction after first patient in requires a protocol amendment, participant re-consent, EDC rebuilds, and fresh UAT across every active site.</p>
<p>Three Stage 1 deliverables carry most of that blast radius: the protocol synopsis, inclusion and exclusion criteria, and the Schedule of Activities. In paper-first authoring, those three live in separate Word sections and spreadsheet tabs maintained by different roles. A clinical lead tightens an exclusion threshold in Section 5.3, clinical operations shifts a screening window in the SoA, and nobody notices until startup that the lab panel needed for eligibility sits at Day 1 instead of Screening.</p>
<p>Structured digital protocols shrink that drift. Under the <a href="https://ich.org/wp-content/uploads/2026/10/ICH_Step4_M11_Final_Guideline_2025_1119.pdf">ICH M11 guideline</a>, the synopsis, trial schema, and Schedule of Activities sit at the front of the protocol so core study facts are stated once and reused. On the machine-readable side, <a href="https://www.cdisc.org/ddf">CDISC Digital Data Flow</a> and USDM model arms, epochs, encounters, activities, timings, eligibility criteria, and estimands as linked JSON entities. ICH M11 is also candid about its limits: it defines protocol structure and electronic exchange headers for interventional medicinal product trials, and explicitly states that a template does not prescribe authoring processes or guarantee a well-designed trial. Adding a language model on top of USDM does not remove that limit; it changes which errors look tidy enough to pass a skim.</p>

<h2>Start from the shipped deterministic baseline in /study-studio</h2>
<p>Before letting a generative model draft a synopsis paragraph or edit a visit window, inventory what deterministic software already checks without probabilistic guesswork. On this site, <a href="/study-studio">Clinical Study Studio</a> (<code>app/study-studio/page.tsx</code>, documented in <a href="https://github.com/fderuiter/deruiter.dev/blob/main/adr/0074-clinical-study-studio-design-views.md">ADR 0074</a>) ships an inspectable non-AI Stage 1 baseline using synthetic and reference studies only (<code>TAVR_DEVICE_USDM</code>, <code>TAVR_SAVR_USDM</code>, and <code>DEMO-301</code>), with zero model calls and no compliance claims.</p>
<p>Five deterministic layers already do concrete verification work in that workspace:</p>
<ul>
  <li>USDM schema validation in <code>lib/clinical-standards/usdm-v4-schema.ts</code> compiles the vendored USDM Wrapper JSON Schema with Zod and runs <code>validateUsdmV4Document</code>, returning exact JSON paths for missing required fields or invalid types.</li>
  <li>Canonical-JSON SHA-256 revision locking in <code>lib/study-workspace/index.ts</code> (<code>commitStudyRevision</code> and <code>StudyWorkspaceConflictError</code>) turns every accepted edit into a numbered revision (<code>R1</code>, <code>R2</code>, <code>R3</code>) hashed over canonical JSON so identical edits yield identical bytes. If a write targets a stale revision ID, the workspace throws <code>StudyWorkspaceConflictError</code> instead of silently overwriting a colleague's edit.</li>
  <li>Design grid checks in <code>projectStudyDesignGrid</code> walk arm and epoch chains by stable USDM entity IDs rather than row indices or display labels. Every arm-and-epoch pair must resolve to a study cell or report a visible finding, and broken <code>previousId</code> or <code>nextId</code> links surface directly.</li>
  <li>Three ported CDISC CORE rules in <code>lib/study-workspace/internal/lens/index.ts</code> run via <code>runStudyLensRules</code>: <code>DDF00006</code> flags any <code>Timing</code> whose <code>windowLabel</code>, <code>windowLower</code>, and <code>windowUpper</code> fields are only partially populated; <code>DDF00007</code> flags any Fixed Reference timing (<code>type.code = C201358</code>) where <code>relativeToScheduledInstanceId</code> is populated and differs from <code>relativeFromScheduledInstanceId</code>; and <code>DDF00080</code> flags any main-timeline <code>ScheduledActivityInstance</code> missing an <code>epochId</code>.</li>
  <li>Eight deterministic ICH M11 section generators in <code>lib/study-workspace/internal/m11/sections.ts</code> (<code>generateM11ProtocolSections</code>) project synopsis, trial schema, Schedule of Activities, objectives and estimands, design, population and eligibility criteria, interventions, and assessments straight from the workspace, using <code>formatDayWindow</code> to render visit windows like <code>Day 28 (-3/+3 days)</code> directly from timing fields.</li>
</ul>
<p>Once a study lives in USDM, deterministic code already handles arm counts, visit window formatting, epoch linkage, and revision concurrency with zero drift. Asking a language model to regenerate text that <code>generateM11ProtocolSections</code> already projects deterministically only adds transcription risk.</p>

<h2>Five-column operational boundary for Stage 1 authoring</h2>
<p>Generative drafting still has a narrow, plausible role in Stage 1: turning concept notes into candidate eligibility wording, drafting plain-language rationale paragraphs, or flagging participant-burden hotspots early. To keep ownership clear before any pilot starts, the table below separates inputs, the non-AI baseline, model output, human reviewers, and where approved decisions live.</p>

<table>
  <thead>
    <tr>
      <th>Inputs</th>
      <th>Current non-AI baseline</th>
      <th>What the model produces</th>
      <th>Who reviews it</th>
      <th>Where the approved decision or evidence is recorded</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Protocol synopsis: Concept sheet, target product profile, and current USDM workspace revision.</td>
      <td>Deterministic projection via <code>generateM11ProtocolSections</code> (arm counts, epoch order, visit totals) plus SHA-256 locking via <code>commitStudyRevision</code>.</td>
      <td>Non-binding draft prose for background rationale and change summaries pinned to the current USDM revision hash, citing concept sections and USDM IDs. Never edits structured counts directly.</td>
      <td>Clinical lead, biostatistician, and medical writer for scientific intent, estimand parity, and M11 alignment.</td>
      <td>Controlled workspace revision (<code>R1</code>, <code>R2</code>, SHA-256 digest) and signed review log in the sponsor EDMS.</td>
    </tr>
    <tr>
      <td>Eligibility criteria: Indication guidelines, Investigator's Brochure safety profile, prior amendment lessons, and USDM population records.</td>
      <td>Structured USDM inclusion (<code>C25532</code>) and exclusion (<code>C25370</code>) lists via <code>projectStudyNarrative</code> and JSON Schema checks, plus manual multidisciplinary review.</td>
      <td>Candidate wording diffs removing double negatives and a candidate list of screening assessments implied by each criterion, tagged as unverified drafts pinned to the USDM revision hash.</td>
      <td>Clinical lead, biostatistician (estimand population impact), clinical operations (screening feasibility), and medical writer.</td>
      <td>Versioned USDM workspace revision, eligibility-to-SoA traceability matrix, and formal protocol approval record naming each reviewer.</td>
    </tr>
    <tr>
      <td>Schedule of Activities: Objectives, endpoints, safety monitoring plan, timing anchors, and USDM encounters, activities, and timings.</td>
      <td>Deterministic projections (<code>projectStudyDesignGrid</code>, <code>projectStudySchedule</code>, <code>formatDayWindow</code>), USDM schema checks, and CORE rules (<code>DDF00006</code>, <code>DDF00007</code>, <code>DDF00080</code>).</td>
      <td>Non-binding draft proposals for visit footnotes, procedure groupings, or participant-burden flags linked to specific USDM <code>Activity</code> and <code>Encounter</code> IDs. Never commits timing edits.</td>
      <td>Clinical operations (site workflow and burden), clinical lead (safety timing), biostatistician (endpoint timing), and CDM (CRF and SDTM collectability).</td>
      <td>Locked USDM revision with passing schema and CORE logs, signed SoA feasibility checklist, and governance approval package before EDC handoff.</td>
    </tr>
  </tbody>
</table>

<p>Read the third column closely: nowhere in Stage 1 does the model own structured truth. Even a clean wording suggestion enters as a non-binding draft diff pinned to one USDM revision hash, never as an automatic write.</p>

<h2>Worked synthetic failure mode: valid JSON, broken clinical logic</h2>
<p>Teams often assume that pairing a language model with a JSON Schema validator and a conformance engine catches protocol defects automatically. That assumption breaks on semantic contradictions that are structurally valid. Consider a clearly labeled synthetic example modeled on a fictional Phase 3 hypertension study in the style of <code>DEMO-301</code>.</p>
<p>At workspace revision <code>R4</code>, the study defines a 14-day Screening epoch (<code>Day -14</code> to <code>Day -1</code>, with Screening at <code>Day -7</code>, window <code>-7/+6 days</code>) followed by Randomization at <code>Day 1</code>. The primary estimand targets adults with uncontrolled Stage 2 hypertension, including mild-to-moderate renal impairment (eGFR down to <code>45 mL/min/1.73m2</code>). In the Schedule of Activities, the screening chemistry panel measuring eGFR runs once at Screening (<code>Day -7</code>), while hepatic transaminases (ALT and AST) are collected only at Randomization (<code>Day 1</code>) as baseline safety labs after eligibility is confirmed.</p>
<p>Suppose a medical writer asks an AI assistant to tighten the renal and hepatic exclusions in Section 5.3 using a recent class-labeling update. The model returns a plausible USDM patch with two edits:</p>
<ol>
  <li>It updates the renal exclusion to: "Estimated GFR below <code>60 mL/min/1.73m2</code> confirmed on two separate screening laboratory draws at least 7 days apart."</li>
  <li>It adds an exclusion: "Screening ALT or AST greater than 2.0 times the upper limit of normal within 72 hours prior to Randomization."</li>
</ol>
<p>Watch what happens when that patch runs through the deterministic checks in <code>/study-studio</code>:</p>
<ul>
  <li><code>validateUsdmV4Document</code> passes with zero errors because every criterion object has valid types, a valid <code>C25370</code> exclusion code, and a non-empty <code>text</code> string.</li>
  <li><code>projectStudyDesignGrid</code> passes because no arm, epoch, or cell chain changed.</li>
  <li><code>runStudyLensRules</code> returns zero findings: <code>DDF00006</code> sees all three Screening window fields populated, <code>DDF00007</code> sees the Day 1 Fixed Reference pointing to itself, and <code>DDF00080</code> sees valid <code>epochId</code> values on every main-timeline instance.</li>
</ul>
<p>Every deterministic check is green, yet the protocol now fails in three concrete ways:</p>
<ol>
  <li>Schedule of Activities contradiction: The exclusion text demands two screening eGFR draws 7 days apart and a pre-randomization ALT/AST result within 72 hours. The SoA schedules only one screening chemistry draw and collects ALT/AST at Day 1 after randomization, guaranteeing unscheduled visits and site deviations.</li>
  <li>Silent primary estimand drift: Raising the eGFR floor from <code>45</code> to <code>60 mL/min/1.73m2</code> quietly drops the mild-to-moderate renal impairment subgroup from enrollment while leaving the estimand <code>populationSummary</code> and sample-size assumptions untouched. Section 3.1 and Section 5.3 now describe different target populations.</li>
  <li>Undue participant burden: Adding a repeat venipuncture and 72-hour lab turnaround inside a 14-day screening window adds patient travel and screen-failure friction without feasibility review, running against Quality by Design in <a href="https://database.ich.org/sites/default/files/ICH_E8-R1_Guideline_Step4_2021_1006.pdf">ICH E8</a>.</li>
</ol>
<p>That split is the real Stage 1 engineering boundary. Deterministic rules (<code>DDF00006</code>, <code>DDF00007</code>, <code>DDF00080</code>) and schema checks catch structural graph breaks reliably: partial window attributes, mispointed fixed references, or missing epoch IDs. They cannot tell that an exclusion sentence implies an unscheduled lab draw or shifts the primary estimand. Catching semantic contradictions requires explicit eligibility-to-SoA traceability links paired with multidisciplinary review across clinical, biostatistics, and clinical operations.</p>

<h2>Explicit human approval boundary and automatic fallback path</h2>
<p>When a drafting assistant touches eligibility criteria, visit schedules, endpoints, or estimands, enforce four rules across both tooling and SOPs:</p>
<ol>
  <li>Pin every draft to a USDM revision hash. Treat model output as a non-binding patch targeting one <code>expectedRevisionId</code> and SHA-256 digest. If the workspace moves ahead during review, <code>commitStudyRevision</code> rejects the stale patch with <code>StudyWorkspaceConflictError</code>.</li>
  <li>Run deterministic checks before human review. Execute <code>validateUsdmV4Document</code>, <code>projectStudyDesignGrid</code>, and <code>runStudyLensRules</code> first so reviewers never waste clinical judgment on malformed USDM JSON.</li>
  <li>Require multidisciplinary sign-off by role. Clinical lead signs off on medical rationale and safety thresholds, biostatistician on objective and estimand parity, clinical operations on SoA timing and site feasibility, and medical writer on ICH M11 alignment and citations.</li>
  <li>Wire an automatic fallback to the deterministic <code>/study-studio</code> workflow. Route directly to manual workspace editing whenever a draft omits citations or USDM entity IDs, fails schema or CORE checks twice in a row, flags clinical ambiguity, or breaches shadow-mode pilot thresholds.</li>
</ol>
<p>Because fallback lands inside <code>/study-studio</code>, the team keeps schema validation, revision locking, CORE rules, and deterministic M11 generation without stalling on prompt debugging.</p>

<h2>Regulatory and standards distinctions for Stage 1</h2>
<p>Governance discussions stall when teams blur binding law, consensus guidelines, reflection papers, draft guidance, and local recommendations. Here is how primary sources separate for Stage 1:</p>
<ul>
  <li>Binding regulations: National clinical trial laws and electronic record rules (such as US 21 CFR Part 312 and 21 CFR Part 11 where applicable, or EU Clinical Trials Regulation obligations) bind sponsor oversight, protocol integrity, and participant protection. None require generative AI for protocol drafting.</li>
  <li>Final international guidelines: <a href="https://database.ich.org/sites/default/files/ICH_E8-R1_Guideline_Step4_2021_1006.pdf">ICH E8</a> establishes Quality by Design, stating that retrospective review, monitoring, and audits alone cannot ensure quality and that teams must prospectively prioritize Critical to Quality factors, verify operational feasibility, and avoid undue participant burden. <a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH E6</a> requires clear, scientifically sound, operationally feasible protocols, computerized-system risk management, traceable fit-for-purpose systems, and retained sponsor oversight. <a href="https://ich.org/wp-content/uploads/2026/10/ICH_Step4_M11_Final_Guideline_2025_1119.pdf">ICH M11</a> defines electronic protocol structure and headers for interventional medicinal product trials without prescribing internal authoring workflows.</li>
  <li>Final regulatory reflection papers: The <a href="https://www.ema.europa.eu/en/documents/scientific-guideline/reflection-paper-use-artificial-intelligence-ai-medicinal-product-lifecycle_en.pdf">EMA AI Reflection Paper</a> (final, nonbinding reflection) states that AI in clinical trials must satisfy ICH E6 GCP, notes that high-impact uses may require architecture, validation logs, and training data in the dossier, and warns that generative language models produce plausible but erroneous output requiring close human supervision and factual verification.</li>
  <li>Nonbinding draft guidance: The <a href="https://www.fda.gov/media/184830/download">FDA January 2025 Draft AI Guidance</a> (draft, not for implementation, scoped to drugs and biologics rather than medical devices) excludes AI used purely for internal operational efficiencies or drafting that does not affect safety, drug quality, or clinical result reliability, while recommending risk-based credibility and complete human-AI team evaluation when it does.</li>
  <li>Joint nonbinding principles: The <a href="https://www.fda.gov/media/189581/download">January 2026 FDA and EMA Guiding Principles of Good AI Practice in Drug Development</a> reinforce Context of Use definition, multidisciplinary expertise, traceable GxP documentation, and complete human-AI system evaluation.</li>
  <li>Industry standards and author recommendations: CDISC USDM and CDISC CORE provide the schema and conformance layer. The five-column boundary table, fallback triggers, review checklist, and pilot thresholds below are my own practitioner recommendations.</li>
</ul>
<p>To document where a Stage 1 assistant sits before running a pilot, use the <a href="/clinical/ai-governance#context-of-use-template">context-of-use template on /clinical/ai-governance</a> to record inputs, deterministic gates, risk tier, and sign-off boundaries.</p>

<h2>Reusable artifact 1: Stage 1 protocol review checklist</h2>
<p>Copy this checklist into your protocol review ticket whenever a Stage 1 draft contains model-assisted synopsis, eligibility, or SoA suggestions.</p>

<table>
  <thead>
    <tr>
      <th>Check ID</th>
      <th>Review item</th>
      <th>Owner</th>
      <th>Pass criterion</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>S1-01</code></td>
      <td>USDM revision hash pinning</td>
      <td>Medical writer / CDM</td>
      <td>Draft diff cites the current workspace <code>revision.id</code> and canonical-JSON SHA-256 digest; stale drafts are rejected.</td>
    </tr>
    <tr>
      <td><code>S1-02</code></td>
      <td>Schema and CORE structural pass</td>
      <td>Clinical data manager</td>
      <td><code>validateUsdmV4Document</code>, <code>projectStudyDesignGrid</code>, and <code>runStudyLensRules</code> (<code>DDF00006</code>, <code>DDF00007</code>, <code>DDF00080</code>) return zero errors.</td>
    </tr>
    <tr>
      <td><code>S1-03</code></td>
      <td>Eligibility-to-SoA traceability</td>
      <td>Clinical operations + CDM</td>
      <td>Every criterion requiring a lab, ECG, imaging, or score maps to an explicit scheduled <code>Activity</code> ID and timing window before Randomization.</td>
    </tr>
    <tr>
      <td><code>S1-04</code></td>
      <td>Primary estimand parity</td>
      <td>Biostatistician</td>
      <td>Edited age, disease, renal, hepatic, or washout criteria match the primary estimand <code>populationSummary</code> and sample-size assumptions.</td>
    </tr>
    <tr>
      <td><code>S1-05</code></td>
      <td>Source citation check</td>
      <td>Clinical lead + medical writer</td>
      <td>Every clinical threshold or class-safety claim cites an inspectable source verified by a human reviewer.</td>
    </tr>
    <tr>
      <td><code>S1-06</code></td>
      <td>Participant burden and feasibility</td>
      <td>Clinical operations</td>
      <td>Added draws or tightened windows fit the screening epoch without undue participant travel or predictable deviations (ICH E8).</td>
    </tr>
    <tr>
      <td><code>S1-07</code></td>
      <td>Fallback readiness</td>
      <td>Study lead</td>
      <td>Failed checks or missing citations discard the draft and route straight to manual editing in <code>/study-studio</code>.</td>
    </tr>
  </tbody>
</table>

<h2>Reusable artifact 2: Proposed shadow-mode pilot design</h2>
<p>This pilot design is a proposed evaluation method that has not yet been executed, and no pilot results are claimed here. Use it to verify whether an AI drafting assistant actually lowers total multidisciplinary effort without passing semantic contradictions.</p>

<table>
  <thead>
    <tr>
      <th>Pilot dimension</th>
      <th>Proposed design specification</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Comparator and corpus</td>
      <td>Select 5 to 10 historical locked protocols or synthetic USDM study files (such as variants of <code>DEMO-301</code> or <code>TAVR_SAVR_USDM</code>) seeded with known cross-section contradictions (missing screening labs, conflicting washout windows, or estimand population shifts). Compare shadow-mode AI review against the deterministic <code>/study-studio</code> baseline plus standard manual review.</td>
    </tr>
    <tr>
      <td>Error Tier 1 (Critical)</td>
      <td>Any unflagged semantic contradiction across eligibility, SoA procedures, and primary estimands, or any fabricated or mismatched source citation that survives human review.</td>
    </tr>
    <tr>
      <td>Error Tier 2 (Structural)</td>
      <td>Any candidate USDM patch failing <code>validateUsdmV4Document</code>, arm-epoch topology checks, or CDISC CORE rules (<code>DDF00006</code>, <code>DDF00007</code>, <code>DDF00080</code>) prior to manual repair.</td>
    </tr>
    <tr>
      <td>Error Tier 3 (Automation bias)</td>
      <td>False reassurance where a reviewer accepts a plausible but flawed draft without catching a seeded contradiction, or spends more minutes auditing fluent prose than manual authoring takes.</td>
    </tr>
    <tr>
      <td>Primary time metric</td>
      <td>Full human-AI team review time across clinical lead, biostatistician, clinical operations, and medical writer, summing prompt setup, deterministic check triage, cross-section review, and manual rework.</td>
    </tr>
    <tr>
      <td>Stop or redesign thresholds</td>
      <td>Stop or redesign if shadow-mode results show greater than 0 percent unflagged Tier 1 critical errors, greater than 5 percent Tier 2 structural failures, or total human-AI team review time equal to or above the manual baseline.</td>
    </tr>
  </tbody>
</table>

<h2>Practical next step for Stage 1 teams</h2>
<p>Stage 1 study design rewards deterministic foundations before prompting. Put the protocol into a versioned USDM workspace, enforce canonical-JSON revision locking, run schema and CDISC CORE checks on every edit, and generate repetitive ICH M11 sections straight from the model as <a href="/study-studio">/study-studio</a> demonstrates on synthetic studies. With that baseline in place, any language model tested in shadow mode has one narrow job: propose cited, revision-pinned draft diffs that multidisciplinary reviewers can verify against an explicit checklist and drop cleanly whenever the pilot does not beat manual work.</p>
`.trim(),
  },
  {
    id: "fallback-blog-39",
    slug: "quota-evicting-localstorage-corrupt-save-quarantine-and-utc-daily-seeds",
    title:
      "Quota-evicting localStorage, corrupt-save quarantine, and zero-backend UTC daily seeds",
    dek: "How to handle localStorage quota failures without wiping player saves, wrap legacy keys byte-for-byte with corrupt-payload quarantine, and serialize a 32-bit Mulberry32 PRNG stream so seeded and daily runs resume cleanly after a reload.",
    pillar: "field-notes",
    tags: "localstorage, web-storage, quota, lru-eviction, state-persistence, prng, mulberry32, determinism, typescript",
    published: true,
    reading_time_minutes: 10,
    hero_image_url: null,
    created_at: new Date("2026-12-19T05:00:00.000Z"),
    updated_at: new Date("2026-12-19T05:00:00.000Z"),
    body: `
<p>Client-side persistence usually looks easy on day one. You serialize a JSON object, hand it to <code>localStorage.setItem</code>, and move on to the next feature. Six months later, twelve interactive modules share the same origin, one cache grows too large, a browser throws <code>QuotaExceededError</code> mid-save, a hand-edited or truncated string breaks <code>JSON.parse</code> on startup, and reloading a seeded simulation resumes with a fresh random stream instead of the one the user was actually playing.</p>
<p>In my own browser applications, those failure modes showed up right next to each other. Every interactive cabinet here runs without user accounts or a backend save database, which puts all long-lived state inside one browser origin. Over two recent passes (PR #4408, commit <code>17b4583a</code>, and PR #4406, commit <code>9baf1d43</code>), I rebuilt the persistence and randomness layers so they cooperate as one system: a quota-evicting storage adapter that knows which keys are safe to drop, a typed progress store that wraps legacy keys byte-for-byte and quarantines damaged payloads instead of throwing, and a 32-bit serializable PRNG paired with pure UTC daily seeds so a saved run carries its exact random state across a browser restart.</p>

<h2>What browser storage specifications actually guarantee</h2>
<p>Before writing defensive storage code, it helps to be clear about what the platform promises and what it leaves to each engine. Section 12.2.1 of the <a href="https://html.spec.whatwg.org/multipage/webstorage.html">WHATWG HTML Living Standard on Web Storage</a> defines <code>Storage.setItem(key, value)</code> as a synchronous operation that throws a <code>QuotaExceededError</code> when the new value cannot be stored, whether because the origin has hit its quota or because the user has disabled storage for the site. It also specifies that successful mutations dispatch a <code>storage</code> event on other windows sharing the same origin, which is the foundation for multi-tab synchronization.</p>
<p>Beneath Web Storage, the <a href="https://storage.spec.whatwg.org/">WHATWG Storage Standard</a> groups origin data into storage buckets. A local storage bucket starts in <code>"best-effort"</code> mode rather than <code>"persistent"</code> mode. Under best-effort storage, the browser retains data while the origin stays under quota and the device has free disk space, and may evict entire origins under global disk pressure using a Least Recently Used policy. The <a href="https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria">MDN documentation on storage quotas and eviction criteria</a> notes that Web Storage is capped at up to 5 MiB for <code>localStorage</code> and 5 MiB for <code>sessionStorage</code> per origin across browsers, and that hitting the limit throws <code>QuotaExceededError</code> inside a synchronous call.</p>
<p>Two practical conclusions follow from those specs. First, <code>localStorage</code> is synchronous and small, which makes it ideal for instant UI hydration and risky for unbounded caches. Second, once an origin approaches that 5 MiB ceiling, the browser will reject writes indiscriminately unless your own adapter decides what can be evicted first.</p>

<h2>Quota-evicting localStorage envelopes</h2>
<p>A naive <code>try { localStorage.setItem(k, v); } catch {}</code> hides quota failures until users complain that their progress vanished. A slightly better wrapper detects quota errors, frees disposable cache entries, and retries the write. Doing that reliably across Chromium, Firefox, and WebKit requires handling more than one error shape.</p>
<p>In <code>lib/safe-storage.ts</code> (PR #4408), <code>isQuotaError</code> inspects the thrown object for the standard name, the legacy Gecko name, both historical <code>DOMException</code> numeric codes, and a case-insensitive message fallback:</p>

<pre><code class="language-typescript">private isQuotaError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as {
    name?: unknown;
    code?: unknown;
    message?: unknown;
  };
  if (
    candidate.name === "QuotaExceededError" ||
    candidate.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    candidate.code === 22 ||
    candidate.code === 1014
  ) {
    return true;
  }
  return (
    typeof candidate.message === "string" &amp;&amp; /quota/i.test(candidate.message)
  );
}</code></pre>

<p>Once a write hits a quota error, the adapter needs a policy for what to delete. Blanket LRU across every key in <code>localStorage</code> is dangerous: a user preference or an older save slot that has not been touched in two weeks would get evicted to make room for a fresh cache entry. To separate disposable caches from durable state, <code>safeStorage.setItem</code> wraps managed cache entries in a small JSON envelope carrying <code>value</code>, <code>lastAccessedAt</code>, <code>expiresAt</code>, and <code>isExpirable</code>. Every read refreshes <code>lastAccessedAt</code>.</p>
<p>When either <code>setItem</code> or <code>setRawItem</code> fails with a quota error, <code>handleWriteQuotaFailure</code> runs a strict two-stage recovery:</p>
<ol>
  <li>First, it calls <code>pruneExpired()</code> to remove every envelope whose <code>expiresAt</code> timestamp has already passed, then retries <code>window.localStorage.setItem(key, serializedValue)</code>.</li>
  <li>If the retry still fails, it scans <code>localStorage</code> for envelopes marked <code>isExpirable === true</code> or carrying a positive <code>expiresAt</code>, sorts those candidates by ascending <code>lastAccessedAt</code> (oldest access first), and deletes them one by one until the target write succeeds.</li>
</ol>
<p>Anything that is not an expirable envelope is left alone. That includes non-expirable preferences and untagged raw game saves written directly as plain JSON or bare score strings. If a key fails to parse as an envelope, the catch block deliberately skips it rather than treating it as evictable.</p>

<pre><code class="language-typescript">expirableCandidates.sort((a, b) =&gt; a.lastAccessedAt - b.lastAccessedAt);

for (const candidate of expirableCandidates) {
  try {
    window.localStorage.removeItem(candidate.key);
    this.memoryCache.delete(candidate.key);
    window.localStorage.setItem(key, serializedValue);
    return true;
  } catch {
    // Continue evicting the next oldest expirable key
  }
}</code></pre>

<p>There is one subtler bug hiding in almost every storage adapter that keeps an in-memory fallback map. When <code>localStorage</code> refuses a write (for instance, because all expirable caches are already gone and the remaining 5 MiB is occupied by durable saves), keeping the rejected value in <code>memoryCache</code> makes the current tab believe the write succeeded. Later reads in that tab return the in-memory copy, shadowing what <code>localStorage</code> actually holds, until the user refreshes and loses the state. Worse, if a caller checks whether persistence succeeded or expects reads to mirror disk state faithfully, an implicit memory shadow breaks that contract.</p>
<p>Adding <code>RawWriteOptions.retainInMemory?: boolean</code> to <code>setRawItem</code> fixes this cleanly. When a caller passes <code>{ retainInMemory: false }</code>, the adapter deletes any stale in-memory entry for that key before attempting the write, routes quota failures through <code>handleWriteQuotaFailure</code>, and returns <code>false</code> without caching the refused value or spamming warning logs. On top of that option sits <code>safeRawStorage</code>, a drop-in <code>Pick&lt;Storage, "getItem" | "setItem" | "removeItem"&gt;</code> object whose <code>setItem</code> passes <code>{ retainInMemory: false }</code> and throws if persistence fails, matching native <code>Storage.setItem</code> semantics for injectable dependencies while still getting expired-first and LRU quota recovery for free.</p>

<h2>Byte-compatible progress slices and corrupt-save quarantine</h2>
<p>Quota recovery keeps writes from failing unnecessarily, but it does not solve schema drift or damaged payloads. Before I centralized arcade storage, roughly sixty <code>localStorage</code> keys across a dozen games each had their own parser, and high scores were mirrored in up to three places. One mirror key collided with a boolean feature flag, so recording a new achievement quietly reset the flag.</p>
<p>In <a href="https://github.com/fderuiter/deruiter.dev/blob/main/adr/0064-arcade-progress-store-and-sync-code.md">ADR 0064</a>, I split all client state into four explicit classes before writing any store code:</p>
<ul>
  <li>Profile data (trophies, best scores, daily records, earned items, codex history, careers), which is backed up and eligible for cross-device sync.</li>
  <li>Save slots (unfinished roguelike runs, multi-week campaign saves), which are backed up locally and never auto-merged because two diverging saves require a human choice.</li>
  <li>Device settings (audio levels, CRT toggles, reduced-effects flags, tutorial tips seen), which stay on the device because controls and screen ergonomics differ between a phone and a desktop monitor.</li>
  <li>Device caches (run snapshots, ghost replays), which stay local and can be dropped or trimmed under storage pressure.</li>
</ul>
<p>Moving everything into IndexedDB was tempting on paper because IndexedDB scales well past 5 MiB. I kept <code>localStorage</code> instead for a concrete React reason: <code>useSyncExternalStore</code> requires a synchronous <code>getSnapshot</code> function during render and hydration. With synchronous reads, a component mounts straight into its saved value on the first client pass without loading flickers or asynchronous race conditions between tabs. Because our total profile and save footprint stays well below 1 MiB, synchronous reads beat IndexedDB's larger ceiling as long as quota eviction guards the shared origin.</p>
<p>The second constraint was zero bulk migration. Returning visitors already had saved data sitting under legacy keys. Rewriting every key into a new monolithic JSON blob would risk losing progress on a partial failure or rollback. Instead, <code>lib/arcade/progress/game-slices.ts</code> and <code>lib/arcade/progress/catalog.ts</code> wrap 30 existing keys byte-for-byte across 12 cataloged games. Each slice declares its original key, data class, version, empty fallback, self-contained runtime validator, and merge function. Profile slices use join-semilattice merges (commutative, associative, and idempotent: <code>Math.max</code> for high scores, <code>Math.min</code> for best times, set union for earned items and played dates) so merging two devices in any order converges without erasing progress. Spendable balances opt out with <code>spendable: true</code> and keep last-writer-wins semantics.</p>
<p>What happens when a stored string is truncated, hand-edited in DevTools, or fails the slice's runtime validator? Throwing inside <code>get()</code> would crash React during render. Silently overwriting the key with the empty fallback would destroy a save that might only have one bad field. In <code>lib/arcade/progress/store.ts</code>, reads remain pure (returning the constant <code>fallback</code> reference so <code>useSyncExternalStore</code> snapshot identity stays stable), while <code>settle()</code> and <code>set()</code> run <code>setAsideCorrupt()</code> before any write:</p>

<pre><code class="language-typescript">export const ARCADE_CORRUPT_SUFFIX = ":corrupt";

function setAsideCorrupt(): void {
  const raw = readRaw(key);
  if (raw === null || parseCached(raw).ok) return;
  const corruptKey = \`\${key}\${ARCADE_CORRUPT_SUFFIX}\`;
  let kept = false;
  try {
    kept = safeSetRawItem(corruptKey, raw, { retainInMemory: false });
    if (kept) safeRemoveItem(key);
  } catch {
    kept = false;
  }
  logger.warn(
    \`Arcade progress: the stored value of "\${key}" could not be read and reads as empty.\`
  );
  announceCorrupt({ key, corruptKey: kept ? corruptKey : null });
}</code></pre>

<p>Notice how the two layers fit together here. Moving the unreadable payload to <code>&lt;key&gt;:corrupt</code> calls <code>safeSetRawItem</code> with <code>{ retainInMemory: false }</code>, so if <code>localStorage</code> is completely full, the code knows the backup copy did not land on disk and does not delete the original key. When the quarantine write succeeds, the original key is cleared, the store reads as empty, and <code>announceCorrupt</code> emits one notice per key per page load (buffering early notices until a UI listener subscribes via <code>onArcadeProgressNotice</code>). The player gets one clear message instead of a blank error screen, and the raw damaged text remains inspectable under <code>&lt;key&gt;:corrupt</code>.</p>

<h2>Serializable 32-bit Mulberry32 streams</h2>
<p>Safe persistence solves only half of mid-run recovery. Imagine a player starts a seeded roguelike run, clears three rooms, closes the tab, and comes back the next morning. Even if the run save survives <code>localStorage</code> intact, calling <code>Math.random()</code> after reload breaks the run's determinism: room drops, enemy patterns, and event rolls diverge from the seed the player started with. Replaying the seed from draw zero is equally awkward because you would have to record and replay every prior draw count.</p>
<p>In PR #4406 (commit <code>9baf1d43</code>), I standardized gameplay randomness on a tiny, serializable PRNG in <code>lib/utils/prng.ts</code> and <code>lib/arcade/rng.ts</code>. String seeds hash through 32-bit FNV-1a (<code>fnv1a</code>), and each draw steps a 32-bit Mulberry32 generator (<code>mulberry32</code>). Because Mulberry32 advances by adding a fixed 32-bit odd constant (<code>0x6d2b79f5</code>) modulo 2^32 and mixing the bits into the output, the entire state of the random stream is one unsigned 32-bit integer.</p>

<pre><code class="language-typescript">export function isRngState(value: unknown): value is number {
  return (
    typeof value === "number" &amp;&amp;
    Number.isInteger(value) &amp;&amp;
    value &gt;= 0 &amp;&amp;
    value &lt; 0x100000000
  );
}

export function createRng(seed: RngSeed): SessionRng {
  let state = rngStateFromSeed(seed);

  const next = (): number =&gt; {
    const value = mulberry32(state);
    state = (state + 0x6d2b79f5) &gt;&gt;&gt; 0;
    return value / 0x100000000;
  };

  const getState = (): number =&gt; state;

  const setState = (nextState: number): void =&gt; {
    if (!isRngState(nextState)) {
      throw new RangeError(
        \`rng state must be an integer in [0, 2^32), got \${nextState}\`
      );
    }
    state = nextState;
  };

  return { next, int, range, chance, pick, getState, setState };
}</code></pre>

<p>Every method on <code>SessionRng</code> is bound without <code>this</code>, so <code>rng.next</code> can be passed directly as a callback wherever an engine expects a <code>() =&gt; number</code> random source. And <code>chance(probability)</code> always consumes exactly one draw (even at <code>0</code> or <code>1</code>), so branching on edge probabilities never shifts the rest of the stream.</p>
<p>This is where the storage layer and the PRNG layer meet. In <code>lib/arcade/progress/game-slices.ts</code>, <code>retroLabyrinthRunSaveSlice</code> (stored under <code>retro_labyrinth_run_v1</code> with <code>retainInMemory: false</code>) validates every field of an unfinished run snapshot, including <code>value.rngState === undefined || isRngState(value.rngState)</code>. Saving a run serializes <code>rng.getState()</code> as one plain integer in the JSON snapshot. Loading the run validates that integer with <code>isRngState</code> and calls <code>rng.setState(saved.rngState)</code>. If someone corrupts <code>rngState</code> in DevTools to <code>-1</code>, <code>NaN</code>, or a float, the slice validator rejects the record, <code>setAsideCorrupt()</code> quarantines the broken save under <code>retro_labyrinth_run_v1:corrupt</code>, and the engine never receives an invalid PRNG state.</p>
<p>Two supporting boundaries keep that determinism intact in practice:</p>
<ul>
  <li>Cosmetic RNG isolation keeps visual-only draws (spark particles, screen shake angles, idle pulse phases) completely off the gameplay stream. Views can still call <code>Math.random()</code> when painting because they never mutate game state or scores. If a player toggles reduced effects or resizes the viewport, skipping a particle burst does not consume fewer draws from <code>session.rng</code> and never alters enemy spawns or item drops.</li>
  <li>Fresh seed generation avoids <code>Math.random()</code> and <code>Date.now()</code> inside session hooks. <code>createFreshSeed(prefix)</code> and <code>createFreshNumericSeed()</code> pull 32-bit entropy from <code>globalThis.crypto.getRandomValues</code> (with a counter-based Mulberry32 fallback for minimal test runtimes), while <code>readSeedFromUrl(search)</code> parses <code>?seed=</code> through a strict <code>/^[\\w-]{1,40}$/</code> pattern so malformed query strings fall back cleanly to a fresh seed instead of polluting URLs or save records.</li>
</ul>

<h2>Zero-backend UTC daily seeds and static enforcement</h2>
<p>Once every game engine accepts a string or numeric seed, shipping a shared daily challenge across seven games requires zero backend infrastructure, zero cron jobs, and zero database tables. In <code>lib/arcade/daily.ts</code>, a daily seed is a pure function of a UTC calendar date (<code>YYYY-MM-DD</code>) and a per-game salt:</p>

<pre><code class="language-typescript">export function arcadeDailyKey(date: string, game: ArcadeDailyGameId): string {
  assertDate(date);
  switch (game) {
    case "trial-and-error":
      return \`daily-protocol:\${date}\`;
    case "for-better-or-bulk":
      return \`for-better-or-bulk:\${date}\`;
    default:
      return \`arcade-daily:\${game}:\${date}\`;
  }
}

export function arcadeDailySeed(date: string, game: ArcadeDailyGameId): number {
  return fnv1a(arcadeDailyKey(date, game));
}

export function arcadeDailyTag(date: string, game: ArcadeDailyGameId): string {
  return \`daily-\${date}-\${arcadeDailySeed(date, game).toString(36)}\`;
}</code></pre>

<p>Two small details make this pattern hold up in real use. First, two older games kept their historical salt prefixes (<code>daily-protocol:\${date}</code> and <code>for-better-or-bulk:\${date}</code>) so previously shared daily links continue reproducing the exact same runs. Second, games that take numeric seeds map the hash through <code>(arcadeDailySeed(date, game) % ARCADE_DAILY_MAX_SEED) + 1</code> (never returning <code>0</code>, which some engines reserve for unseeded runs), and <code>arcadeDailyDateOfNumber</code> checks both today's UTC date and yesterday's so a run started two minutes before midnight UTC still counts when it finishes after midnight. For string-seeded games, <code>arcadeDailyTag</code> embeds the date directly inside the tag (for example <code>daily-2026-10-14-1x9k2a</code>), so <code>parseArcadeDailyTag</code> can verify both the format and the hash locally without any server lookup. Across all seven onboarded games in <code>ARCADE_DAILY_GAME_IDS</code>, every browser in the world derives the same seed at the same UTC boundary and links to it via <code>arcadeDailyHref</code>.</p>
<p>Determinism conventions decay fast if they rely on code review memory alone. A single stray <code>Math.random()</code> added during a feature change or by coding agents refactoring a loop will silently break replay parity. To catch regressions before merge, <code>lib/dx/doctor.ts</code> runs <code>checkSessionDeterminism</code> across every <code>use*Session*</code> hook, engine module, and explicit entry in <code>SESSION_OWNED_MODULES</code> (<code>lib/clinical-trial-chaos/scenarios.ts</code>, <code>lib/dungeon/ai.ts</code>, <code>lib/dungeon/hacking.ts</code>, and <code>lib/dungeon/weapons.ts</code>). Legacy call sites that still need <code>Date.now()</code> for wall-clock timers or log timestamps live in <code>SESSION_DETERMINISM_ALLOWLIST</code> with a one-line justification, and the check warns if an allowlisted file stops calling those APIs so the list only shrinks over time. Paired with deterministic replay tests in <code>__tests__/arcade-engine-determinism.test.ts</code> and storage tests in <code>__tests__/safe-storage.test.ts</code> and <code>__tests__/arcade-progress.test.tsx</code>, the invariant stays verifiable on every pull request.</p>

<h2>Engineering trade-offs worth keeping explicit</h2>
<p>Every choice in this architecture trades away something real, and naming those limits up front saves future debugging time:</p>
<ul>
  <li>Keeping synchronous <code>localStorage</code> instead of moving to IndexedDB gives clean <code>useSyncExternalStore</code> hydration and zero bulk migration for returning players, at the cost of living inside the approximate 5 MiB per-origin cap. If save payloads ever grow past roughly 1 MiB (for example, large binary replays or custom maps), IndexedDB becomes the right move for those specific blobs while keeping small profile slices synchronous.</li>
  <li>Restricting quota eviction to explicitly tagged expirable envelopes protects user preferences and legacy raw saves from surprise deletion, at the cost of refusing new writes when the entire quota is filled with durable keys. Passing <code>retainInMemory: false</code> makes that refusal visible rather than silently shadowing disk state in memory.</li>
  <li>Quarantining unreadable payloads under <code>&lt;key&gt;:corrupt</code> prevents accidental data destruction and gives users or developers a way to inspect broken saves, at the cost of temporarily occupying extra origin bytes until cleared. Because the quarantine write itself runs with <code>retainInMemory: false</code>, it never deletes the original key unless the quarantine copy actually persisted.</li>
  <li>Using 32-bit Mulberry32 keeps the serialized stream state down to one unsigned integer in JSON and produces well-spread gameplay rolls, at the cost of having zero cryptographic security and a 2^32 period. It is the right tool for reproducible simulations, procedural levels, and daily seeds, and the wrong tool for tokens, encryption keys, or anti-cheat verification (which belong on Web Crypto or a server).</li>
</ul>
<p>Putting quota-aware storage, byte-compatible slices, corrupt-save quarantine, and serializable 32-bit PRNG streams behind one cohesive contract turned a pile of fragile browser edge cases into predictable, testable behavior. If your app stores meaningful state in the browser without a backend, start by classifying which keys are safe to evict, never let a failed write shadow disk state silently, quarantine bad JSON instead of crashing on load, and make your simulation's random state small enough to travel inside the save file itself. For the adjacent runtime lifecycle work sitting above these sessions, see <a href="/blog/unified-reduced-effects-pause-lifecycles-and-phone-budgets">unified reduced-effects policies, multi-reason pause lifecycles, and phone frame budgets</a>, and for how quiet failures hide behind passing checks, see <a href="/blog/the-cost-of-being-wrong-quietly">the cost of being wrong quietly</a>.</p>
`.trim(),
  },
  {
    id: "fallback-blog-38",
    slug: "unified-reduced-effects-pause-lifecycles-and-phone-budgets",
    title:
      "Unified reduced-effects policies, multi-reason pause lifecycles, and phone frame budgets",
    dek: "How to combine OS prefers-reduced-motion with an in-app override across React and canvas loops, coordinate automatic pauses without surprise resumption, and enforce mobile visibility, DPR, bundle, and p95 frame-time ceilings.",
    pillar: "accessibility-engineering",
    tags: "accessibility, wcag, prefers-reduced-motion, page-visibility, pause-lifecycle, mobile-performance, canvas, typescript",
    published: true,
    reading_time_minutes: 10,
    hero_image_url: null,
    created_at: new Date("2026-12-19T03:00:00.000Z"),
    updated_at: new Date("2026-12-19T03:00:00.000Z"),
    body: `
<p>Real-time browser software breaks accessibility in ways static web pages rarely hit. A document page waits patiently while you switch tabs, rotate your phone, or turn down motion in your operating system. An interactive canvas loop keeps ticking at 60 frames per second, fires screen shake and color flashes on every collision, burns GPU memory at 3x device pixel ratio, and tries to replay five seconds of missed physics the instant you come back from answering a text message.</p>
<p>Earlier posts in this pillar covered <a href="/blog/wcag-2-2-overlay-stack-and-ci-gate">coordinating Escape dismissal, inert backgrounds, and focus traps across overlays</a> and <a href="/blog/keyboard-and-svg-accessibility-in-interactive-web-tools">keeping keyboard focus intact across interactive SVGs and directional canvases</a>. In the browser graphics pillar, <a href="/blog/offscreen-canvas-caching-object-pools-and-calm-motion-fx">an earlier rendering post</a> walked through offscreen bitmap caches, bounded FIFO particle pools, vector glyph replacement, and the first Web Animations API shake clamping pass. That rendering article focused on frame-level draw cost and garbage collection. Here I want to cover the accessibility and lifecycle layer sitting above the renderer: unifying OS and in-app reduced-effects preferences across React and pure TypeScript engines, replacing ad-hoc pause callbacks with a composable multi-reason pause controller, and keeping mobile frame pacing and tab-return behavior bounded on constrained phones.</p>

<h2>Unifying OS reduced motion with an in-app reduced-effects override</h2>
<p>The <a href="https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html">W3C WCAG 2.2 Understanding Success Criterion 2.3.3 (Animation from Interactions)</a> notes that motion triggered by interaction can make people physically ill, and asks teams to let users disable non-essential motion animations. The <a href="https://www.w3.org/TR/mediaqueries-5/#prefers-reduced-motion">W3C CSS Media Queries Level 5 specification for <code>prefers-reduced-motion</code></a> gives browsers a discrete media feature (<code>no-preference</code> or <code>reduce</code>) to expose the operating system preference.</p>
<p>Relying on the OS media query alone leaves a real gap in practice. Plenty of people leave OS animations enabled for everyday desktop navigation while wanting to turn off screen shake, CRT shimmer, and full-screen flashes inside a fast-moving browser game or interactive simulator. Conversely, someone who sets <code>prefers-reduced-motion: reduce</code> at the OS level should never have to hunt for a second checkbox inside every app they open. You need both inputs merged into one boolean truth, and every layer of the app has to read that same truth.</p>
<p>When I audited the arcade cabinets here, I found the classic drift pattern. The host cabinet checked <code>usePrefersReducedMotion()</code>, a settings sheet persisted <code>deviceSettings.reducedEffects</code> in <code>localStorage</code> under <code>arcade_device_settings_v1</code>, a puzzle board had its own <code>useCalmMotion</code> media query hook, and individual canvas sessions read only one of those two signals. Toggling Reduced Effects in the cabinet menu silenced some effects while leaving CRT flicker shimmer or particle bursts running in another view.</p>
<p>To align the whole stack with SC 2.3.3, I consolidated the boolean at the cabinet boundary in <code>components/arcade/PlayCabinet.tsx</code> (PR #4407, commit <code>85241c51</code>) and published it through <code>components/arcade/CabinetSetupContext.tsx</code>:</p>

<pre><code class="language-typescript">const deviceSettings = useDeviceSettings();
const prefersReducedMotion = usePrefersReducedMotion();
const calmMotion = deviceSettings.reducedEffects || prefersReducedMotion;

const setupValue = useMemo(
  () =&gt; ({
    config: setupConfig,
    runRevision,
    isSetupOpen: showWizard || showSetup,
    skipTitleScreen: singleTitleScreen,
    calmMotion,
  }),
  [setupConfig, runRevision, showWizard, showSetup, singleTitleScreen, calmMotion]
);</code></pre>

<p>Once <code>calmMotion</code> lives on the shared setup context, downstream hooks do not have to guess which preference wins. In <code>hooks/useArcadeFx.ts</code>, the feedback hook reads <code>setup?.calmMotion ?? (reducedEffects || prefersReducedMotion)</code> so it works both inside a launched cabinet and when a component is mounted standalone in a unit test or preview route. From that single flag, <code>useArcadeFx</code> enforces three concrete gates:</p>
<ol>
  <li>When computing <code>crtCalibration</code> from the active CRT filter preset, it returns <code>{ ...base, flickerShimmer: false }</code> whenever <code>calmMotion</code> is true, stripping animated phosphor shimmer while keeping static scanline styling intact if the player chose a CRT look.</li>
  <li>Inside <code>shake(px)</code>, it exits early if <code>!enabled</code>, if the scaled offset drops below <code>0.5</code> pixels, if <code>calmMotion</code> is true, or if <code>window.innerWidth &lt; ARCADE_FX_MIN_VIEWPORT_PX</code> (<code>768</code> CSS pixels).</li>
  <li>Inside <code>flash(color)</code>, it applies the same <code>calmMotion</code> and <code>768px</code> viewport gates, plus a check on <code>shakeScale === 0</code>, before touching the Web Animations API overlay.</li>
</ol>
<p>That <code>768px</code> viewport floor is deliberate. On a phone screen held close to the face, even a 4px stage shake or a 160ms white flash fills a much larger fraction of the visual field than on a desktop monitor, and touch users are already holding the viewport in their hands. In <code>components/QuasiPerfectPuzzler/useCalmMotion.ts</code>, the board animation hook subscribes to <code>(prefers-reduced-motion: reduce), (max-width: 767px)</code> through <code>useSyncExternalStore</code> (defaulting to <code>true</code> on the server snapshot to avoid hydration flashes) and ORs that result with <code>setup?.calmMotion ?? reducedEffects</code>. Under calm motion, card lifts, splits, and settle transitions jump straight to their end state.</p>
<p>React hooks only reach React components. Physics engines, particle spawners, and pure canvas renderers often live in plain TypeScript modules that should never import React or hook utilities. Putting a React-free policy class in <code>lib/arcade/polish/policy.ts</code> keeps non-React code honest without duplicating storage keys or media queries:</p>

<pre><code class="language-typescript">export class ReducedEffectsPolicy {
  private readonly reducedParticleScale: number;

  constructor(options: ReducedEffectsPolicyOptions = {}) {
    const scale = options.reducedParticleScale ?? 0.5;
    this.reducedParticleScale = Number.isFinite(scale)
      ? clamp(scale, 0, 1)
      : 0.5;
  }

  public evaluate(
    overrides: ReducedEffectsEvaluateOptions = {}
  ): ReducedEffectsSnapshot {
    const prefersReducedMotion =
      overrides.prefersReducedMotion ?? readOsReducedMotion();
    const deviceReducedEffects =
      overrides.reducedEffects ?? readPersistedDeviceReducedEffects();
    const reduced = prefersReducedMotion || deviceReducedEffects;

    return {
      reduced,
      prefersReducedMotion,
      deviceReducedEffects,
      allowShake: !reduced,
      allowFlash: !reduced,
      allowHitStop: !reduced,
      particleScale: reduced ? this.reducedParticleScale : 1,
    };
  }
}</code></pre>

<p><code>ReducedEffectsPolicy</code> reads <code>window.matchMedia("(prefers-reduced-motion: reduce)")</code> and parses <code>arcade_device_settings_v1</code> via a safe storage helper when no explicit overrides are passed. It returns a frozen snapshot with <code>allowShake</code>, <code>allowFlash</code>, <code>allowHitStop</code>, and <code>particleScale</code> (defaulting to <code>0.5</code> when reduced, with <code>scaleParticleCount</code> rounding to a non-negative integer). Downstream sessions consume the unified flag directly: <code>components/laser-loon/useLaserLoonSession.ts</code> clamps explosion particle counts to <code>clamp(Math.floor(count * 0.25), 1, 4)</code> and holds parallax backdrops still when <code>calmMotion</code> is active; <code>components/patty-drive-thru/BoothWorld.tsx</code> reads <code>calmMotion</code> from <code>useArcadeFx()</code>; and <code>components/retro-labyrinth/useRetroLabyrinthSession.ts</code> swaps moving dust particles for static markers through <code>stillParticles</code>. Backing all of these call sites with one 446-line integration suite in <code>__tests__/arcade-reduced-effects-policy.test.tsx</code> ensures that flipping either the OS media query or the persisted cabinet setting suppresses shake, flash, flicker shimmer, and heavy particles consistently across every session.</p>

<h2>Replacing ad-hoc pause callbacks with a multi-reason pause controller</h2>
<p>Motion sensitivity is only half of the control problem. The <a href="https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html">W3C WCAG 2.2 Understanding Success Criterion 2.2.2 (Pause, Stop, Hide)</a> addresses moving, blinking, scrolling, or auto-updating content: people with cognitive disabilities, attention deficits, or screen readers need a reliable way to pause movement and resume on their own terms. Pair that with the <a href="https://html.spec.whatwg.org/multipage/interaction.html#page-visibility">WHATWG HTML Living Standard section 6.2 on Page visibility</a>, which defines how documents transition between <code>visible</code> and <code>hidden</code> states when a user switches tabs, locks a phone, or minimizes a window.</p>
<p>Most interactive web apps start with a boolean <code>isPaused</code> state and an <code>onAutoPause</code> callback prop. That model works until two pause sources overlap. Imagine a player opens the in-app settings drawer (which pauses the simulation), switches to another browser tab (which fires <code>visibilitychange</code>), comes back to the tab, and closes the settings drawer. With a single boolean, closing the drawer flips <code>isPaused</code> back to <code>false</code> even though the tab was hidden while the player was away, or returning to the tab auto-resumes the simulation behind an open modal. Even worse, when five different games each ship their own tiny <code>auto-pause.ts</code> event bus, each one handles <code>blur</code>, orientation changes, and focus restoration slightly differently.</p>
<p>In PR #4403 (commit <code>981be25d</code>), I retired the old <code>onAutoPause</code> prop on <code>PlayCabinet</code> and deleted five separate per-game <code>auto-pause.ts</code> buses across <code>for-better-or-bulk</code>, <code>garmin-watch</code>, <code>patty-drive-thru</code>, <code>study-director-world</code>, and <code>trial-and-error</code>. In their place sits a single external store in <code>components/arcade/pause/pause-controller.ts</code> that models pause state as a set of active reasons:</p>

<pre><code class="language-typescript">export type PauseReason =
  | "user"
  | "hidden"
  | "blur"
  | "rotate"
  | "sheet"
  | "view-swap"
  | "setup";

export const RESUMABLE_REASONS: ReadonlySet&lt;PauseReason&gt; = new Set([
  "user",
  "hidden",
  "blur",
  "rotate",
  "view-swap",
]);

export const AUTOMATIC_REASONS: ReadonlySet&lt;PauseReason&gt; = new Set([
  "hidden",
  "blur",
  "rotate",
  "view-swap",
  "setup",
]);</code></pre>

<p>The rule is simple and strict: the cabinet stays paused whenever <code>reasons.size &gt; 0</code>. Adding a reason with <code>pause("hidden")</code> never overwrites <code>"setup"</code>. Calling <code>resume("setup")</code> when the setup sheet closes removes only <code>"setup"</code>; if <code>"hidden"</code> is still in the set, the run stays paused and the pause overlay remains visible. Calling <code>resume()</code> with no argument, which is what the explicit <code>Resume</code> button triggers, clears every reason in <code>RESUMABLE_REASONS</code> while leaving <code>"sheet"</code> and <code>"setup"</code> intact until their own UI closes. <code>onResume</code> listeners fire only on the transition where the final reason clears and <code>reasons.size</code> reaches zero.</p>
<p>Splitting the event sources from the state store keeps browser quirks isolated in two small hooks:</p>
<ul>
  <li><code>components/arcade/mobile/useCabinetAutoPause.ts</code> listens to <code>document</code> <code>visibilitychange</code> (firing when <code>document.visibilityState === "hidden"</code>) and <code>window</code> <code>pagehide</code>. It deliberately avoids <code>beforeunload</code> because iOS Safari does not fire <code>beforeunload</code> reliably during app switches or tab discards. Both <code>visibilitychange</code> to hidden and <code>pagehide</code> call <code>pause("hidden")</code> followed immediately by <code>onSuspend()</code>, giving the session its one synchronous moment to save state. Window <code>blur</code> is wired only when <code>pauseOnBlur</code> is true (touch cabinets, so a desktop visitor clicking a second monitor does not get interrupted unnecessarily). Rotation pauses are wired only for phone-class cabinets (<code>pauseOnRotate: touchImmersive &amp;&amp; phoneOrientation</code>) using <code>screen.orientation.addEventListener("change", ...)</code> when available and falling back to <code>window</code> <code>orientationchange</code> otherwise, never attaching both so one turn never fires two pauses.</li>
  <li><code>components/arcade/pause/useContextLossPause.ts</code> hooks into <code>createContextLossManager</code> for the active canvas and calls <code>controller.pause("hidden")</code> on WebGL or 2D context loss, so the simulation waits for explicit resumption rather than ticking against a dead or half-restored backing store.</li>
</ul>
<p><code>components/arcade/pause/CabinetPause.tsx</code> exposes the controller through <code>CabinetPauseProvider</code> and <code>useCabinetPause()</code> (backed by <code>useSyncExternalStore</code>), plus <code>useCabinetRunActive(running)</code> so wake locks only stay active during an unpaused real-time run. Outside a cabinet, such as in an isolated test render, <code>useCabinetPauseController()</code> returns a private fallback controller so sessions never crash when rendered alone.</p>
<p>The UI half matters just as much as the store. In <code>components/arcade/pause/PauseOverlay.tsx</code>, the overlay renders as a bottom sheet on phones and a centered modal dialog on larger screens, traps keyboard focus via <code>useFocusTrap</code> with <code>initialFocusRef</code> pointed straight at the <code>Resume</code> button, and tells the visitor why the simulation stopped by mapping the active reasons through a priority list: <code>Paused while the layout changed.</code> for <code>view-swap</code>, <code>Paused while the screen turned.</code> for <code>rotate</code>, <code>Paused while you were away.</code> for <code>hidden</code>, <code>Paused when the window lost focus.</code> for <code>blur</code>, and <code>Paused.</code> for a manual pause. Automatic pauses never auto-resume when the tab becomes visible again or the phone rotates back. Returning to a paused screen with focus sitting on <code>Resume</code> prevents the disorienting jump where a timer or moving obstacle hits you before you have even re-read the screen.</p>

<h2>Visibility loop guards, GPU memory caps, and phone performance budgets</h2>
<p>Even with a clean pause overlay, a real-time loop can still hurt motion-sensitive and mobile users if the underlying clock and rendering budgets are sloppy. Frame drops and sudden animation catch-up bursts after a background tab switch feel like jank to everyone, and they can trigger vestibular discomfort or missed inputs on touch devices. PR #4396 (commit <code>fe1db319</code>) paired runtime guards in the core loop and viewport helpers with automated bundle and frame-time ceilings.</p>
<p>First, the simulation loop in <code>lib/arcade/core/game-loop.ts</code> does not rely solely on React effects to stop ticking when a tab goes into the background. <code>ArcadeGameLoop</code> registers its own <code>visibilitychange</code> listener inside <code>start()</code> and removes it inside <code>stop()</code>:</p>

<pre><code class="language-typescript">private onVisibilityChange = (): void =&gt; {
  if (!this.running) return;
  if (this.isDocumentHidden()) {
    this.cancelFrame();
  } else if (!this.paused) {
    this.lastTimestamp = 0;
    this.scheduleFrame();
  }
};

public tick(deltaMs: number): void {
  if (!this.running || this.paused) return;

  const deltaSec = Math.max(0, deltaMs / 1000);
  this.accumulator += deltaSec;

  if (this.accumulator &gt; this.maxAccumulatorSec) {
    this.accumulator = this.maxAccumulatorSec;
  }

  while (this.accumulator &gt;= this.fixedDt) {
    this.engine.update(this.fixedDt);
    this.accumulator -= this.fixedDt;
  }

  const alpha = this.accumulator / this.fixedDt;
  const ctx = this.getContext();
  if (ctx) {
    this.engine.render(ctx, alpha);
  }
}</code></pre>

<p>Three details work together here. While <code>document.hidden</code> is true, <code>cancelFrame()</code> cancels the pending <code>requestAnimationFrame</code> handle so the tab does not queue stale callbacks. When visibility returns (if the loop was not already paused by the cabinet), resetting <code>lastTimestamp = 0</code> makes the next frame compute a zero delta instead of the wall-clock duration spent away. And if the main thread stalls during a heavy garbage-collection pause or OS notification, clamping <code>accumulator</code> to <code>maxAccumulatorSec</code> (default <code>0.25s</code>, roughly 15 fixed steps at 60 Hz) stops the classic spiral of death where each slow frame queues even more catch-up steps and produces a jarring burst of fast-forward motion.</p>
<p>Second, mobile browsers kill tabs aggressively when canvas backing stores exhaust GPU memory. Modern phones report a <code>devicePixelRatio</code> of 3, which means a full-screen canvas sized naively at native DPR allocates 9 physical pixels per CSS pixel, more than double the fill rate and VRAM of 2x for a difference most players cannot spot while elements are moving. In <code>lib/arcade/core/viewport.ts</code>, <code>MAX_CANVAS_DPR = 2</code> caps <code>computeCanvasResolution()</code> at 2x regardless of whether the phone reports DPR 3, and <code>releaseCanvas()</code> resets <code>canvas.width = 0</code> and <code>canvas.height = 0</code> on unmount so iOS WebKit and mobile Chromium reclaim backing-store memory promptly instead of waiting for garbage collection.</p>
<p>Third, runtime discipline degrades quickly unless CI enforces concrete ceilings. I wired three measurable budgets into the tooling layer so a heavy dependency or an unoptimized render pass fails early:</p>
<ul>
  <li>Phone chunk size ceiling in <code>lib/dx/bundle-guard.ts</code>: <code>DEFAULT_BUDGETS.maxPhoneViewChunkGzip</code> caps lazy-loaded phone view chunks discovered under <code>components/&lt;game&gt;/views/PhoneView</code> at <code>150 KB</code> gzip (compared to <code>350 KB</code> for general chunks), keeping mobile launch downloads small on throttled connections.</li>
  <li>Phone benchmark runner in <code>lib/dx/page-bench.ts</code>: <code>PHONE_DEVICE_PROFILE</code> emulates a <code>393x852</code> touch viewport at <code>deviceScaleFactor: 3</code> (matching a modern iPhone viewport while testing that our <code>MAX_CANVAS_DPR = 2</code> cap holds under a DPR 3 device), and <code>measureLaunchToFirstFrame(page)</code> clicks <code>Launch Cabinet</code>, waits for <code>[data-arcade-cabinet]</code> to become visible, waits two animation frames, and records elapsed launch-to-first-frame milliseconds.</li>
  <li>Frame pacing statistics in <code>__tests__/e2e/helpers/frame-stats.ts</code>: <code>FRAME_TIME_BUDGETS</code> sets a <code>20ms</code> p95 ceiling for standard 2D views (<code>defaultP95Ms: 20</code>) and a <code>40ms</code> p95 ceiling for heavy 3D views (<code>heavy3dP95Ms: 40</code>), while <code>DEFAULT_DROPPED_FRAME_THRESHOLD_MS = 25</code> flags any single <code>requestAnimationFrame</code> delta above 1.5x the 60 Hz budget as a dropped frame.</li>
</ul>

<pre><code class="language-typescript">export const DEFAULT_DROPPED_FRAME_THRESHOLD_MS = 25;

export const FRAME_TIME_BUDGETS = {
  defaultP95Ms: 20,
  heavy3dP95Ms: 40,
} as const;

export function computeFrameStats(
  deltasMs: readonly number[],
  droppedThresholdMs = DEFAULT_DROPPED_FRAME_THRESHOLD_MS
): FrameStats {
  const valid = deltasMs.filter(
    (delta) =&gt; Number.isFinite(delta) &amp;&amp; delta &gt;= 0
  );
  if (valid.length === 0) {
    return { samples: 0, p50: 0, p95: 0, droppedFrames: 0, droppedFrameRatio: 0 };
  }
  const sorted = [...valid].sort((a, b) =&gt; a - b);
  const mid = Math.floor(sorted.length / 2);
  const rawP50 =
    sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const p95Index = Math.min(
    sorted.length - 1,
    Math.ceil(0.95 * sorted.length) - 1
  );
  const droppedFrames = valid.filter((delta) =&gt; delta &gt; droppedThresholdMs).length;
  return {
    samples: valid.length,
    p50: Number(rawP50.toFixed(2)),
    p95: Number(sorted[p95Index].toFixed(2)),
    droppedFrames,
    droppedFrameRatio: Number((droppedFrames / valid.length).toFixed(4)),
  };
}</code></pre>

<p>Reporting <code>p50</code>, <code>p95</code>, and <code>droppedFrameRatio</code> instead of a plain average FPS catches the exact stutter patterns that make mobile interfaces feel uncomfortable. An average of 57 FPS can hide a 90ms spike every two seconds; a <code>20ms</code> p95 gate catches it immediately.</p>

<h2>Engineering trade-offs worth keeping explicit</h2>
<p>None of these choices are free, and it is better to name the friction directly than pretend every constraint lines up without cost:</p>
<ul>
  <li>Explicit resumption after brief blurs adds one tap. On a touch cabinet, accidentally brushing the notification shade triggers <code>blur</code> and opens the pause overlay, forcing the visitor to tap <code>Resume</code>. I chose that extra tap over silent auto-resume because a surprise restart after an OS interruption or screen rotation breaks user control far more severely than one predictable button press, especially when focus lands directly on <code>Resume</code>.</li>
  <li>Capping canvases at <code>MAX_CANVAS_DPR = 2</code> on DPR 3 phones trades a tiny amount of razor-edge hairline sharpness for a 55 percent reduction in backing-store pixel count. On a real phone running a 60 Hz loop, staying inside thermal and GPU memory limits beats chasing 3x subpixel edges that disappear the moment anything moves.</li>
  <li>Clamping <code>maxAccumulatorSec</code> to <code>0.25s</code> means simulation time falls behind wall-clock time during a severe stall rather than fast-forwarding. For interactive software, slowing down gracefully during a stall is much safer than teleporting objects across the screen in a sudden burst.</li>
  <li>Keeping <code>ReducedEffectsPolicy</code> separate from React hooks means two places know the <code>arcade_device_settings_v1</code> storage key, which adds a small synchronization surface. A shared test suite covering both the hook path and the React-free policy path catches any schema drift before it reaches users.</li>
</ul>
<p>If you are building real-time interfaces, simulators, or canvas tools for the browser, treating reduced motion, pause composition, and mobile frame pacing as one shared architecture pays off fast. Start with one merged <code>calmMotion</code> flag, model pauses as a set of reasons with explicit resumption, cancel animation frames on <code>document.hidden</code>, and put hard numbers on phone chunk size, DPR, and p95 frame time. For the adjacent rendering techniques underneath this layer, see <a href="/blog/offscreen-canvas-caching-object-pools-and-calm-motion-fx">offscreen canvas caches, bounded particle pools, and calm-motion FX</a>, and for how keyboard focus and modal isolation behave across the rest of the site, see <a href="/blog/wcag-2-2-overlay-stack-and-ci-gate">the zero-dependency WCAG 2.2 overlay stack</a> and <a href="/blog/schedule-grid-keyboard-reducers-and-wcag-target-geometry">pure keyboard reducers and WCAG 2.2 target geometry</a>.</p>
`.trim(),
  },
  {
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
  },
  {
    id: "fallback-blog-36",
    slug: "ai-safety-reconciliation-triage-boundaries-in-clinical-trials",
    title:
      "Separating deterministic diffs from AI triage in Stage 6 clinical safety reconciliation",
    dek: "Why structured EDC-to-pharmacovigilance matching belongs in deterministic scripts, how asymmetric seriousness and causality rules break naive AI triage, and how to test a read-only model in shadow mode.",
    pillar: "clinical-data-engineering",
    tags: "clinical-data-engineering, clinical-data-management, pharmacovigilance, safety-reconciliation, sae, ich-e2a, ich-e2b, ich-e6, meddra, ai-governance",
    published: true,
    reading_time_minutes: 10,
    hero_image_url: null,
    created_at: new Date("2026-12-18T22:00:00.000Z"),
    updated_at: new Date("2026-12-18T22:00:00.000Z"),
    body: `
<p>This post uses a synthetic example. It makes no compliance claim about this site or any tool, and the shadow-mode pilot described below is a proposed method that has not yet been run.</p>
<p>In earlier clinical AI posts on this site, I looked at <a href="/blog/ai-in-clinical-data-management-show-me-the-source">industry adoption and source provenance</a>, <a href="/blog/ai-edit-checks-and-uat-boundaries-in-clinical-trials">edit check drafting and UAT boundaries across Stages 2 through 4</a>, and <a href="/blog/validating-a-clinical-suggestion-tool-by-context-of-use">context-of-use evaluation for Stage 7 SDTM mapping</a>. Stage 6, periodic and pre-database-lock serious adverse event (SAE) reconciliation between the electronic data capture (EDC) system and the pharmacovigilance (PV) safety database, sits in a much narrower safety margin. A missed discrepancy here can delay an expedited regulatory report, leave a seriousness upgrade buried in a hospital discharge summary, or overwrite a legally valid causality distinction.</p>
<p>My position for Stage 6 is straightforward: keep structured field matching and seriousness escalation rules in deterministic code, restrict any language model to read-only triage drafting on the residual unmatched or narrative-drift queue, and enforce a fail-closed human approval boundary before any query is sent or any database field changes. If a deterministic script already resolves almost every structured pair cleanly, asking a model to reconcile the whole export adds review cost and regulatory risk where you already had reliable software.</p>

<h2>Why Stage 6 reconciliation is harder than a two-table join</h2>
<p>On paper, SAE reconciliation looks like comparing two spreadsheets of the same clinical event. One export comes from the EDC adverse event log, where site staff record verbatim terms, onset and resolution dates, seriousness flags, outcomes, and investigator causality. The other export comes from the sponsor's pharmacovigilance database, where case processors intake SAE forms, follow-up emails, and hospital discharge summaries, code MedDRA terms, record both investigator and sponsor causality, assess expectedness against the Investigator's Brochure Reference Safety Information, and manage regulatory reporting clocks.</p>
<p>In practice, those two databases move on different schedules and answer to different owners. A site coordinator may log an initial symptom in EDC on Monday as a non-serious event while the hospital discharge summary arrives at the safety desk on Wednesday with a formal diagnosis and an inpatient admission date. A single hospitalization in the PV database may correspond to two split rows in EDC, or two consecutive EDC episodes may be merged into one safety case. Meanwhile, blinded clinical data managers (CDMs) and site staff must remain shielded from unblinded treatment assignments held inside the safety system.</p>
<p>Under <a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH E6</a>, data transfers between computerized systems and database finalization require validated processes and documented reconciliation of relevant databases, alongside access controls that prevent inadvertent unblinding of blinded trial staff. When a team proposes putting a language model in the middle of that reconciliation loop, the first question is what deterministic software already solves without probabilistic guesswork.</p>

<h2>Start from the deterministic baseline: Reconciliaid</h2>
<p>Before evaluating any model-assisted triage, look at what a well-built deterministic script achieves on structured safety exports. In January 2025, Contu et al. published <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC11742157/">Reconciliaid</a> (Therapeutic Advances in Drug Safety, PMC11742157), a deterministic reconciliation tool mapping CDISC SDTM adverse event exports against ICH E2B safety database files across academic oncology clinical trials.</p>
<p>Across 13 reconciliation files covering 290 serious adverse events, their deterministic matcher joined records on subject identifier, coded MedDRA Preferred Term, and onset date windows. It detected every structured variable inconsistency across the dataset, achieved 97.2 percent SAE matching accuracy, and sped up review by 6x for a senior clinical data manager and 4.8x for a novice data manager compared with manual spreadsheet comparison.</p>
<p>That benchmark matters for two reasons. First, it sets an honest baseline: deterministic code already handles exact subject joins, coded MedDRA term comparisons, onset and outcome date diffs, demographic checks, and missing-record detection cheaply and reproducibly. Second, it locates the exact residual slice where deterministic scripts run out of steam. That residual queue holds the roughly 2.8 percent of unmatched, split, or merged events where verbatim wording drifted between the clinic note and the discharge summary, where onset dates shifted outside the rule window, or where free-text narrative updates contradicted structured EDC checkboxes.</p>
<p>Putting a model in front of all 290 SAEs when deterministic code already clears the structured majority is backwards. Keep exact joins, date-window diffs, and dictionary checks deterministic. Only hand the residual unmatched queue and narrative-drift pairs to narrow, read-only AI triage.</p>

<h2>Five workflow components for Stage 6 reconciliation</h2>
<p>Before running any pilot, a study lead, CDM, PV specialist, and QA reviewer need a shared map of who owns each step. The five-component table below separates inputs, the deterministic non-AI baseline, narrow AI triage output, human reviewer roles, and where the approved decision or evidence is recorded.</p>

<table>
  <thead>
    <tr>
      <th>Workflow component</th>
      <th>Scope and operational boundary</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Inputs</td>
      <td>EDC adverse event, demographics, and study reference exports (subject ID, verbatim term, coded MedDRA terms, onset and resolution dates, seriousness flags, outcome, investigator causality) paired with PV safety database exports (case ID, MedDRA terms, onset and stop dates, seriousness criteria, investigator causality, sponsor causality, narrative summary, and blinding access rules).</td>
    </tr>
    <tr>
      <td>Deterministic non-AI baseline</td>
      <td>Exact and rule-based reconciliation joining on subject ID, coded MedDRA Preferred Term, and configured onset date window, checking every structured field diff, verifying MedDRA dictionary version parity, and flagging any seriousness or fatal/life-threatening discrepancy before any model runs (anchored on the Reconciliaid deterministic baseline).</td>
    </tr>
    <tr>
      <td>Narrow AI triage output (drafting only)</td>
      <td>Runs strictly on residual unmatched, split, or merged events and free-text narrative drift. Produces ranked candidate EDC-to-PV links with quoted source spans from both records, a suggested discrepancy class, and draft query text tagged <code>UNVERIFIED_DRAFT</code>. Never writes to EDC, PV, or submission systems.</td>
    </tr>
    <tr>
      <td>Human reviewer roles (checking and decision)</td>
      <td>Clinical Data Manager checks subject and event linkage, onset and resolution dates, outcomes, and site-facing EDC query text. Pharmacovigilance Specialist and Medical Monitor verify seriousness, causality, expectedness against the Investigator's Brochure Reference Safety Information, and 7-day or 15-day expedited reporting clocks, keeping unblinded safety review isolated from blinded site-facing staff.</td>
    </tr>
    <tr>
      <td>Record of approval</td>
      <td>Authenticated human actions recorded inside the controlled EDC and PV safety systems with user ID, unambiguous UTC timestamp, reason for change, linked reconciliation listing version, and preserved, non-disabled workflow audit trails.</td>
    </tr>
  </tbody>
</table>

<p>Notice what the model never does in that table. It never closes a reconciliation discrepancy, never sends a query directly to an investigator site, never updates a seriousness or causality field, and never sees unblinded treatment arm codes when generating text destined for a blinded CDM queue.</p>

<h2>Worked synthetic failure mode: seriousness and causality asymmetry</h2>
<p>General-purpose text matching treats two differing columns as a symmetric mismatch to reconcile. Clinical safety reporting is asymmetric on purpose. To see why naive AI triage fails in Stage 6, walk through a synthetic single-participant example.</p>
<p>Suppose Participant <code>014-209</code> visits the clinic with worsening dyspnea on Study Day 42 and is admitted to the hospital two days later. The site coordinator initially enters an EDC adverse event row before receiving the hospital chart, while the pharmacovigilance desk receives the inpatient discharge summary directly from the site safety fax:</p>
<ul>
  <li>EDC record: Verbatim term <code>"Mild shortness of breath"</code>, coded MedDRA Preferred Term <code>Dyspnoea</code>, onset <code>2026-06-10</code>, seriousness <code>AESER = N</code>, investigator causality <code>AEREL = Not Related</code>, narrative field blank.</li>
  <li>PV safety record: Discharge diagnosis <code>"Acute decompensated heart failure"</code>, coded MedDRA Preferred Term <code>Acute cardiac failure</code>, onset <code>2026-06-12</code>, seriousness <code>Serious = Yes (Hospitalization)</code>, investigator causality <code>Not Related</code>, sponsor causality <code>Related</code>, narrative noting progressive dyspnea starting two days before admission.</li>
</ul>
<p>Because the coded MedDRA Preferred Terms differ (<code>Dyspnoea</code> versus <code>Acute cardiac failure</code>) and the onset dates sit two days apart, a strict exact-key join leaves both records in the residual unmatched queue. If a model-assisted triage tool processes that pair without asymmetric safety rules, two distinct failures can occur.</p>

<h3>Failure mode A: missed seriousness upgrade</h3>
<p>Suppose the model scores the semantic similarity between <code>"Mild shortness of breath"</code> and <code>"Acute decompensated heart failure"</code> below its pairing threshold, leaves the EDC row marked non-serious, or suggests keeping EDC as the source of truth because EDC was entered first. Either mistake suppresses a seriousness upgrade.</p>
<p>Under <a href="https://www.ecfr.gov/current/title-21/chapter-I/subchapter-D/part-312/subpart-B/section-312.32">21 CFR 312.32</a>, an adverse event is considered serious or life-threatening if either the investigator or the sponsor considers it so. Under that union rule, either party's assessment triggers seriousness even when the other database has not yet caught up. When a PV discharge summary documents inpatient hospitalization, the event is serious regardless of whether the initial EDC checkbox still reads <code>AESER = N</code>. Suppressing or delaying that linkage risks blowing the binding 7-calendar-day clock for unexpected fatal or life-threatening suspected adverse reactions and the 15-calendar-day clock for other serious unexpected suspected adverse reactions.</p>

<h3>Failure mode B: invalid causality overwrite</h3>
<p>Now suppose the model successfully links the two records, spots that EDC says <code>AEREL = Not Related</code> while the PV database says <code>Sponsor Causality = Related</code>, and drafts a query instructing the site or PV processor to align the causality fields so both databases match. That looks tidy on a reconciliation dashboard, and it manages to make both the site investigator and the pharmacovigilance physician unhappy for opposite reasons.</p>
<p>Causality attribution follows different rules across jurisdictions, and a genuine disagreement between the investigator and the sponsor is valid clinical data that should stay visible:</p>
<ul>
  <li>Under US IND safety reporting (21 CFR 312.32) and the <a href="https://www.fda.gov/media/150356/download">December 2025 FDA final guidance on sponsor safety reporting</a>, the sponsor is responsible for determining whether there is a reasonable possibility that the drug caused the event, even when the sponsor disagrees with the investigator's assessment. Overwriting sponsor causality with the investigator's <code>Not Related</code> would suppress a reportable US IND case, while pressuring the investigator to change <code>AEREL</code> to match the sponsor alters the investigator's independent clinical record.</li>
  <li>Under <a href="https://www.fda.gov/media/71188/download">ICH E2A</a> for international expedited reporting, a case qualifies as a suspected adverse drug reaction when either the reporting health care professional or the sponsor judges that a reasonable suspected causal relationship exists.</li>
</ul>
<p>A reconciliation workflow that treats every causality difference as a data-entry error trains reviewers to erase legitimate clinical disagreement. The right action on Participant <code>014-209</code> is to link the records, escalate the missing hospitalization and seriousness upgrade in EDC so the site updates <code>AESER</code> and the diagnosis term, and keep both the investigator's <code>Not Related</code> assessment and the sponsor's <code>Related</code> determination intact in their respective fields.</p>

<h2>Deterministic pre-model rules that contain both failures</h2>
<p>Stopping Failure Modes A and B takes four small deterministic rules that run before a language model ever scores a narrative:</p>
<ol>
  <li>Seriousness union gate: For any subject ID with at least one PV record marked serious, fatal, or life-threatening, force an unlinked-SAE priority flag whenever EDC has no matching <code>AESER = Y</code> record within the configured window (for example, plus or minus 14 days). The model is never allowed to suppress or auto-close a PV serious case.</li>
  <li>Hospitalization and fatal text scanner: Run a deterministic keyword and structured-flag check over EDC verbatim terms, outcomes, and free-text comments (checking hospitalization, death, fatal, ICU, or life-threatening indicators) so potential seriousness upgrades route directly to PV review even when <code>AESER = N</code>.</li>
  <li>Jurisdiction-aware causality rule table: Separate investigator causality (<code>AEREL</code>) from sponsor causality in the reconciliation schema. Never emit a "harmonize causality" discrepancy when both fields are populated and valid; only flag missing causality values or cases where the PV database recorded a different investigator causality than EDC.</li>
  <li>Dictionary version parity check: Compare the MedDRA dictionary version stamped on the EDC export against the version stamped on the PV export before matching. If versions diverge, halt automated term matching and route affected terms to human review so no model guesses across renamed Preferred Terms.</li>
</ol>
<p>Once those four deterministic gates run first, the model's job shrinks to what text comparison actually helps with: spotting that <code>"Mild shortness of breath"</code> on June 10 and <code>"Acute decompensated heart failure"</code> with progressive dyspnea on June 12 probably refer to the same evolving clinical episode, quoting both spans side by side, and drafting an <code>UNVERIFIED_DRAFT</code> query asking the site to verify whether the clinic visit and hospitalization represent one serious event.</p>

<h2>Hard approval boundary and operational fallback</h2>
<p>Because Stage 6 directly touches participant safety and regulatory reporting clocks, the technical boundary around the model belongs in system permissions alongside the SOP.</p>
<p>First, keep the model strictly read-only. The triage service should read de-identified or access-scoped EDC and PV reconciliation extracts and write only to a staging queue of <code>UNVERIFIED_DRAFT</code> suggestions. It must hold zero write credentials to the EDC database, the PV safety database, or any regulatory submission gateway (including electronic ICH E2B submissions to FAERS, which became effective for IND safety reports under the December 2025 FDA guidance on April 1, 2026).</p>
<p>Second, enforce fail-closed routing to the human priority queue. Any pair must bypass model-assisted drafting and land straight in manual CDM and PV review whenever any of these conditions holds: model confidence sits below the configured floor, required joining fields (subject ID, onset date, or seriousness flag) are missing, MedDRA dictionary versions diverge between exports, blinding metadata is absent, or any seriousness, fatal, or life-threatening flag is present on an unmatched record.</p>
<p>Third, wire a single feature-flag kill switch into the reconciliation pipeline. If a dictionary update, prompt regression, or unexpected error pattern appears mid-study, flipping the flag off immediately drops the workflow back to the deterministic diff engine plus manual CDM and PV review of the residual unmatched queue. Under ICH E6, computerized systems handling data essential to participant safety require maintained contingency procedures; a one-switch drop back to deterministic diffs plus human review ensures reconciliation never stalls waiting on a model fix.</p>

<h2>Regulatory and standards context</h2>
<p>Clinical operations teams run into unnecessary friction when they lump binding law, non-binding guidance, international standards, and internal engineering controls into one bucket. Here is how the primary sources actually divide for Stage 6 safety reconciliation:</p>
<ul>
  <li>Binding US federal regulation: 21 CFR 312.32 sets the binding IND safety reporting requirements for US drug and biologic trials, including the investigator-or-sponsor seriousness union rule and the 7-day and 15-day expedited reporting clocks. These IND drug reporting rules do not apply verbatim to medical-device trials, which follow separate device safety reporting regulations.</li>
  <li>Final FDA guidance (non-binding recommendations): The December 2025 FDA final guidance on sponsor safety reporting clarifies sponsor causality determination under 21 CFR 312.32 and sets out electronic ICH E2B submission expectations to FAERS effective April 1, 2026.</li>
  <li>Harmonized ICH guidelines: ICH E2A defines the either-party suspected causality rule for international expedited ADR reporting. ICH E6 sets global GCP expectations for documented database reconciliation, user access logs, unambiguous UTC timestamps, non-disabled workflow audit trails, blinding safeguards for unblinded safety data, risk-based validation under change control, and contingency plans for safety-critical data.</li>
  <li>Non-binding AI regulatory publications: The <a href="https://www.ema.europa.eu/en/documents/scientific-guideline/reflection-paper-use-artificial-intelligence-ai-medicinal-product-lifecycle_en.pdf">September 2024 EMA reflection paper on AI in the medicinal product lifecycle</a> classifies AI systems affecting patient safety as high patient risk, states that pharmacovigilance AI requires validation and ongoing performance monitoring, and calls for risk management plans with defined failure modes and suspension or decommissioning triggers. The <a href="https://www.fda.gov/media/189581/download">January 2026 joint FDA and EMA guiding principles of good AI practice in drug development</a> reinforce clear context-of-use definition, human-centric design, risk-based validation, and lifecycle monitoring.</li>
  <li>Industry standards and author controls: CDISC SDTM, ICH E2B, and MedDRA provide the data exchange and coding structures. The five-component table, deterministic pre-model gates, kill switch, and shadow-mode pilot thresholds in this post are my own practitioner recommendations.</li>
</ul>
<p>If your team is documenting where a Stage 6 triage helper sits before testing it, the <a href="/clinical/ai-governance#context-of-use-template">seven-step context-of-use template on /clinical/ai-governance</a> gives a concrete way to write down inputs, deterministic checks, risk tier, and sign-off boundaries before looking at a single model metric.</p>

<h2>Proposed shadow-mode pilot protocol</h2>
<p>The evaluation protocol below is a proposed method that has not yet been executed, and no pilot results are claimed here. It is designed for study leads, CDMs, PV leads, and QA validation specialists who want controlled local evidence before allowing read-only AI triage near an active study.</p>
<p>Comparator: Select 200 to 300 historical closed SAE pairs from one completed Phase 2 (non-registrational) study, preserving the original EDC snapshots, PV exports, MedDRA dictionary versions, and closed reconciliation decisions. Run the deterministic diff engine first, then run the read-only AI triage tool in shadow mode on the residual unmatched and narrative-drift queue. Compare model suggestions and total review time against the deterministic baseline paired with blinded dual human review (one CDM and one PV specialist reviewing independently without seeing the model's output during ground-truth adjudication).</p>
<p>Three-tier error severity taxonomy: Do not collapse safety misses and noisy query drafts into one accuracy percentage. Score every error into three tiers:</p>
<ol>
  <li>Severity 1 (patient safety or regulatory clock impact): Any missed seriousness upgrade, any missed fatal or life-threatening flag, or any missed unmatched SAE that could affect 7-day or 15-day expedited reporting clocks.</li>
  <li>Severity 2 (clinical attribution or linkage defect): Any incorrect causality harmonization suggestion (such as proposing to overwrite sponsor causality with investigator causality or vice versa) or any wrong subject or event linkage.</li>
  <li>Severity 3 (operational noise): False-positive discrepancy alerts or low-quality <code>UNVERIFIED_DRAFT</code> query text that reviewers must discard or rewrite.</li>
</ol>
<p>Stop, redesign, and re-validation criteria: Agree on these gates in writing before running the shadow-mode dataset:</p>
<ul>
  <li>Immediate stop: Halt the pilot on any single Severity 1 miss, or on any leakage of unblinded treatment information into blinded CDM-facing text.</li>
  <li>Redesign before promotion: Do not move past shadow mode if Severity 2 errors exceed 2 percent of residual ambiguous cases, or if reviewing and correcting Severity 3 drafts eats up the time saved by the deterministic diff engine.</li>
  <li>Change-control re-validation triggers: Even after a successful pilot, re-open context-of-use verification and re-run the benchmark set whenever model weights, prompt templates, MedDRA dictionary versions, or EDC and PV export schemas change.</li>
</ul>

<h2>Where to draw the line in practice</h2>
<p>Stage 6 safety reconciliation already has a proven deterministic backbone: structured subject, MedDRA, and date-window scripts like Reconciliaid catch structured variable inconsistencies reliably and cut manual review time dramatically. If you add a language model on top of that backbone, keep it read-only, point it strictly at the small residual unmatched and narrative-drift queue, enforce deterministic seriousness union and causality separation rules ahead of the model, keep a one-flag fallback to deterministic diffs plus human review, and judge any shadow-mode pilot by zero Severity 1 misses rather than a headline matching score.</p>
`.trim(),
  },
  {
    id: "fallback-blog-35",
    slug: "ai-edit-checks-and-uat-boundaries-in-clinical-trials",
    title:
      "Separating AI edit check drafting from UAT verification in clinical trials",
    dek: "A practical workflow for protocol traceability, edit check drafting, and independent user acceptance testing across Stages 2 to 4, using the synthetic DEMO-301 study and a proposed shadow-mode pilot.",
    pillar: "clinical-data-engineering",
    tags: "clinical-data-engineering, clinical-data-management, edit-checks, uat, usdm, ich-m11, ich-e6, ai-governance",
    published: true,
    reading_time_minutes: 10,
    hero_image_url: null,
    created_at: new Date("2026-12-18T18:00:00.000Z"),
    updated_at: new Date("2026-12-18T18:00:00.000Z"),
    body: `
<p>This post uses synthetic data from the fictional <code>DEMO-301</code> study. It makes no compliance claim about this site or any tool, and the shadow-mode pilot described below is a proposed method that has not yet been run.</p>
<p>Earlier clinical AI posts on this site looked at <a href="/blog/ai-in-clinical-data-management-show-me-the-source">industry trends and source provenance</a> and <a href="/blog/validating-a-clinical-suggestion-tool-by-context-of-use">context-of-use evaluation for Stage 7 SDTM mapping</a>. Between study design and database lock sits a harder operational stretch: Stages 2 through 4, covering protocol-to-EDC traceability, edit check specification drafting, and user acceptance testing (UAT). My position for those three stages is straightforward: separate drafting, deterministic checking, and independent human approval, and never let the model that drafted an edit check author the expected outcomes used to test it.</p>
<p>That boundary matters more as vendor announcements describe AI agents configuring EDC forms, visits, edit checks, and test data from structured protocols in as little as one day. In September 2026, <a href="https://www.veeva.com/resources/new-veeva-study-builder-agent-to-configure-clinical-studies-in-as-little-as-one-day/">Veeva announced its Study Builder Agent</a> to configure forms, visits, edit checks, and test data from USDM protocols, without publishing independent error rates across protocol amendments. Meanwhile, the <a href="https://scdm.org/gcdmp/">SCDM Good Clinical Data Management Practices (GCDMP) portal</a> lists Edit Check Design for upcoming public review and does not yet define UAT separation boundaries for model-drafted specifications. When configuration and test generation collapse into one automated pass, a single missed protocol footnote can look like a clean build.</p>

<h2>Start from the deterministic baseline</h2>
<p>Before adding a language model to Stages 2 through 4, a study team should list what deterministic software already handles without probabilistic guesswork. On this site, the <a href="/crf">CRF Studio</a> and study workspace implement a small, inspectable non-AI baseline on <code>main</code> for the synthetic <code>DEMO-301</code> hypertension study:</p>
<ul>
  <li>In <code>lib/crf/presets/demo-301.ts</code>, <code>DEMO_301_PRESET</code> is built deterministically from <code>DEMO_301_USDM</code> via <code>importStudyFromUsdm</code>, scaffolding standard CDASH domains and enriching vital signs, laboratory, and ECG fields with codelists and biomedical concept metadata.</li>
  <li>In <code>lib/study-workspace/internal/m11/sections.ts</code>, structured ICH M11 protocol sections are generated directly from the workspace model, with <code>formatDayWindow</code> rendering visit timing windows such as <code>Day 28 (-3/+3 days)</code> straight from structured visit fields.</li>
  <li>In <code>lib/crf/evaluator.ts</code>, pure functions (<code>evaluateFormula</code>, <code>lintFormula</code>, and <code>lintForm</code>) parse expressions, check variable references, catch unmatched brackets or non-numeric operands, and verify form-level rules before anyone enters UAT.</li>
</ul>
<p>At the industry standard level, <a href="https://www.cdisc.org/ddf">CDISC Digital Data Flow</a> and USDM model study definitions in machine-readable JSON, and the open-source <a href="https://cdisc-org.github.io/data-definition-engine/">CDISC Data Definition Engine</a> generates Define-XML and ODM CRF artifacts from those definitions. Even there, the CDISC documentation notes incomplete biomedical concept coverage and visit links that require manual refinement. Deterministic pipelines carry structured visit schedules, required fields, codelist membership, and formula syntax reliably. They stop short where protocols hide conditional exceptions in prose, amendments, and table footnotes.</p>
<p>That seam defines where a model can reasonably assist. Keep visit schedules, standard CDASH scaffolding, and formula syntax linting deterministic. Restrict the language model to drafting candidate cross-form edit check specifications and protocol-amendment impact lists with explicit source citations, leaving execution checks and approval outside the model.</p>

<h2>Operational boundaries across Stages 2 to 4</h2>
<p>When a clinical data manager or QA reviewer evaluates an AI drafting step, a five-column boundary table keeps responsibilities explicit before any pilot begins. Each row below separates the inputs, the current non-AI baseline, what the model produces, who reviews it, and where the approved decision or evidence lives.</p>

<table>
  <thead>
    <tr>
      <th>Inputs</th>
      <th>Current non-AI baseline</th>
      <th>What the model produces</th>
      <th>Who reviews it</th>
      <th>Where approved decision or evidence is recorded</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Stage 2 (protocol-to-EDC schedule and form traceability): Approved protocol, USDM study JSON, and ICH M11 sections.</td>
      <td>Deterministic USDM-to-CRF import (<code>DEMO_301_PRESET</code>) and <code>formatDayWindow</code> schedule diff.</td>
      <td>Candidate traceability links for prose exceptions, amendment deltas, and footnote conditions that are not yet encoded in USDM.</td>
      <td>Lead clinical data manager (CDM) and study builder, with medical monitor input on clinical exceptions.</td>
      <td>Versioned traceability matrix and change control ticket referencing the approved protocol version and section IDs.</td>
    </tr>
    <tr>
      <td>Stage 3a (single-form range, required-field, and syntax edit checks): CDASH form metadata, codelists, and field data types.</td>
      <td>Deterministic form scaffolding plus <code>lintFormula</code>, <code>lintForm</code>, and <code>evaluateFormula</code>.</td>
      <td>None required. Deterministic metadata rules and static linters handle single-form bounds and syntax checks directly.</td>
      <td>EDC programmer and CDM during specification review.</td>
      <td>Edit check specification repository and automated linter log attached to the build package.</td>
    </tr>
    <tr>
      <td>Stage 3b (cross-form and footnote-driven edit checks): Approved protocol body, appendices, amendment summary, and structured CRF schema.</td>
      <td>Manual CDM authoring from protocol review checklists.</td>
      <td>Draft check logic, human-readable query text, and exact protocol section and footnote citations, plus an explicit ambiguity flag when the protocol is silent.</td>
      <td>Lead CDM for data logic, biostatistician for endpoint impact, and medical monitor for safety or rescue-therapy conditions.</td>
      <td>Signed edit check specification under change control, recording accepted edits, rejected drafts, and resolved protocol clarifications.</td>
    </tr>
    <tr>
      <td>Stage 4 (UAT test cases, expected outcomes, and execution): Approved protocol, locked edit check specification, and isolated UAT environment.</td>
      <td>Independent CDM and QA test scripts executed against synthetic subject records.</td>
      <td>At most synthetic boundary-value data suggestions that do not assert expected pass or fail outcomes. Model-authored expected results are prohibited.</td>
      <td>Independent UAT tester (distinct from the check author) and QA or validation reviewer.</td>
      <td>Validation plan, executed UAT scripts with objective pass/fail evidence, discrepancy log, and formal release approval prior to site activation.</td>
    </tr>
  </tbody>
</table>

<h2>Worked failure mode: the synthetic DEMO-301 rescue-therapy footnote</h2>
<p>To see why UAT independence matters, consider a clearly labeled synthetic failure mode built on the fictional <code>DEMO-301</code> hypertension protocol. In the main Schedule of Activities table, Visit 4 (Day 28) lists systolic blood pressure (<code>VS.SYSBP</code>) with a standard window of <code>-3/+3 days</code>, covering Study Days 25 through 31. In Amendment 1, an appendix footnote tightens that window to <code>-1/+2 days</code> (Study Days 27 through 30) for any participant who initiated rescue antihypertensive therapy in the Concomitant Medications form (<code>CM</code>) prior to Day 28.</p>
<p>Suppose a team asks a language model to draft both the updated Day 28 visit-window edit check and the UAT script for Amendment 1. If the retrieval step pulls the main Schedule of Activities table and misses the appendix footnote, two coupled errors happen in sequence:</p>
<ol>
  <li>The model drafts a single-window check: flag <code>VS.SYSBP</code> at Day 28 only when <code>ACTDY &lt; 25 || ACTDY &gt; 31</code>. The formula passes <code>lintFormula</code> cleanly because every variable name and operator is syntactically valid.</li>
  <li>The same model generates a UAT test case for a synthetic participant on rescue antihypertensive therapy with a Day 31 systolic blood pressure reading, and marks the expected result as "No query fired (within -3/+3 day window)."</li>
</ol>
<p>When the EDC runs that script, the test passes. A reviewer skimming a green UAT report sees a syntactically valid formula, a plausible rationale, and a passing test case. Yet the study database will accept out-of-window primary blood pressure assessments on Day 31 for rescue-therapy participants without firing a query. Under the <a href="https://ich.org/wp-content/uploads/2026/10/ICH_Step4_M11_Final_Guideline_2025_1119.pdf">ICH M11 guideline</a>, protocol appendix content carries equal weight and rigor to the main body. Missing an appendix footnote is a protocol fidelity failure, even when every automated check in the build is green.</p>

<h2>Three concrete controls to catch coupled hallucinations</h2>
<p>Preventing that failure mode takes three controls that sit outside the model prompt.</p>
<p>First, run a deterministic USDM-to-CRF schedule diff before any AI drafting starts. Whenever a protocol amendment changes a visit window, arm condition, or assessment trigger in the structured study definition, compare the updated USDM schedule against the live CRF preset and M11 section output (such as <code>formatDayWindow</code>). Any discrepancy between the structured schedule and the EDC configuration surfaces mechanically before anyone reads model prose.</p>
<p>Second, enforce mandatory protocol section and footnote citation checks at intake. Every model-drafted edit check must include a structured reference naming the protocol version, section number, table identifier, and every footnote attached to that table or assessment. A lightweight deterministic intake validator should reject any draft that omits citations, points to a superseded amendment, or references a table whose footnotes were not listed in the prompt context. Reviewers then inspect the cited passage beside the draft rather than trusting a fluent summary.</p>
<p>Third, keep UAT strictly independent of the drafting pipeline. Expected UAT outcomes must be authored directly from the approved protocol and locked specification by someone who did not accept the model draft verbatim. If a team uses synthetic test data generators to speed up data entry, the expected pass/fail oracle still comes from the human-reviewed protocol matrix. In the synthetic <code>DEMO-301</code> example, an independent UAT matrix built from Amendment 1 includes a rescue-therapy participant at Day 31 with an expected result of "Query fired." Running that independent case immediately exposes the missing footnote.</p>

<h2>Approval boundary and automatic fallback queue</h2>
<p>For edit checks that touch participant safety (such as adverse event seriousness or lab toxicity thresholds), eligibility criteria, primary or secondary endpoints, or regulated electronic records, the approval boundary is non-negotiable. A model output is a draft input to specification authoring, never an approved study artifact. Named CDM, biostatistics, or medical monitor sign-off under change control is required before the check enters UAT, and QA or validation review is required before EDC release or activation for sites.</p>
<p>Equally important is defining what happens when the model is uncertain or wrong. Rather than letting reviewers spend half an hour repairing a broken draft, route the check automatically to a manual fallback queue whenever any of three triggers fire:</p>
<ul>
  <li>The draft omits a protocol section or footnote citation, or cites text that does not match the current approved amendment.</li>
  <li>The model flags protocol ambiguity (for example, an unstated boundary rule for partial concomitant medication dates or unscheduled visits).</li>
  <li>The drafted expression fails <code>lintFormula</code> or <code>lintForm</code> in the deterministic evaluator (such as unknown variables, type mismatches, or circular references).</li>
</ul>
<p>Items in the fallback queue go directly to manual CDM authoring and, where clinical interpretation is needed, to medical monitor clarification before UAT begins. Treating fallback as a normal, counted path keeps teams from nudging weak drafts past review just to preserve a headline automation rate.</p>

<h2>Regulatory and standards context</h2>
<p>Clinical teams often run into trouble when they blur binding regulations, final regulatory guidance, draft guidance, industry standards, and local SOP recommendations. Keeping those categories separate clarifies what applies to Stage 2 through 4 edit checks:</p>
<ul>
  <li>Binding requirements and final FDA guidance: In U.S. clinical investigations operating under 21 CFR Part 11, the <a href="https://www.fda.gov/media/166215/download">FDA October 2024 final guidance on electronic systems, records, and signatures</a> (nonbinding recommendations) states that validation, including UAT, establishes and documents that specified requirements can be fulfilled across the lifecycle, including protocol-specific configurations. It defines UAT as users testing the electronic system to confirm required tasks can be performed according to specifications before deployment, notes that sponsor inspection documentation should include validation plans, execution, reports, UAT, change control procedures, and retained audit trails, and states that when an edit check prompts a user to correct submitted data, the audit trail should record the original response, the prompt, and any resulting change.</li>
  <li>International consensus and FDA final GCP guidance: The <a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH E6 guideline</a> (final international consensus guideline and FDA final guidance for interventional clinical trials of medicinal products) states that automated data validation checks at data capture should be considered based on risk, with controlled and documented implementation. It further states that standard functionality and protocol-specific configurations, including automated data entry checks and calculations, should be validated under change control, and that trial-specific systems and protocol amendment updates should only be released or activated for sites after all necessary approvals are received.</li>
  <li>Draft AI guidance and its scope limits: The <a href="https://www.fda.gov/media/184830/download">FDA January 2025 draft AI guidance</a> (marked draft, not for implementation, and scoped specifically to drug and biological products) explicitly excludes internal operational efficiencies that do not impact patient safety, drug quality, or study result reliability. Where an AI model does support regulatory decision-making within that scope and operates with a human in the loop, the draft guidance notes that credibility evaluations should measure performance of the human-AI team rather than the model in isolation. Teams should not treat that drug and biologic draft document as a blanket rule for medical-device studies or routine internal drafting tools that stay behind independent deterministic checks and full human UAT.</li>
  <li>Industry standards and author recommendations: ICH M11 structures protocols for reuse in standardized clinical data capture and gives appendices equal weight to the main body. CDISC USDM, CDASH, SDTMIG, Define-XML, and ODM supply the machine-readable schema layer. The five-column boundary table, automatic fallback queue, and shadow-mode pilot thresholds in this post are my own practitioner recommendations, not regulatory mandates.</li>
</ul>
<p>If your team wants a structured way to document where a drafting helper sits relative to regulated records, the <a href="/clinical/ai-governance#context-of-use-template">context-of-use template on /clinical/ai-governance</a> walks through scoping inputs, deterministic checks, and sign-off boundaries before running an evaluation.</p>

<h2>Proposed shadow-mode pilot protocol</h2>
<p>The pilot design below is an illustrative, proposed method that has not yet been executed. It is meant for study leads, CDMs, and QA reviewers who want evidence from their own protocols before putting AI edit check drafting in front of a live EDC release.</p>
<p>Comparator: Select one to two historical locked protocols from the organization's own archive, making sure at least one includes a protocol amendment with table footnotes that altered visit windows or conditional assessments. Run the AI drafting pipeline in shadow mode against the protocol text and compare the resulting specifications and total human effort against the historical manual build records.</p>
<p>Error taxonomy: Score every drafted check across five explicit categories so critical clinical misses do not hide inside a single accuracy average:</p>
<ol>
  <li>Missed footnote, amendment delta, or eligibility/therapy condition (such as the synthetic <code>DEMO-301</code> rescue-therapy window error).</li>
  <li>Wrong visit window, numeric threshold, or cross-form join logic.</li>
  <li>Syntax, unknown-variable, or data-type defect caught mechanically by <code>lintFormula</code> or <code>lintForm</code>.</li>
  <li>Missing, superseded, or mismatched protocol citation.</li>
  <li>Mis-specified or self-confirming UAT expectation (recorded whenever a model-suggested test script contradicts the independent protocol matrix).</li>
</ol>
<p>Human-AI team metrics: Borrowing the human-AI team framing from the FDA draft AI guidance, measure total elapsed minutes across the entire team workflow rather than draft generation time alone. Record four clocks per build: model drafting and prompt setup minutes, CDM and medical monitor review minutes, rework and manual fallback authoring minutes, and UAT defect resolution minutes. Compare the sum against the historical manual baseline.</p>
<p>Stop or redesign thresholds: Define three objective criteria before the pilot starts so the team knows when to pause or redesign the workflow:</p>
<ul>
  <li>Zero escaped critical safety or endpoint errors after review and independent UAT. Even one escaped error affecting participant safety, eligibility, or primary endpoints stops rollout until the root cause is fixed.</li>
  <li>Total human review, rework, and defect resolution time must sit below the historical manual baseline across two consecutive study builds. If verifying plausible drafts costs more minutes than manual authoring, the workflow is not helping the team.</li>
  <li>Reviewer override rate on cross-form checks must remain at or below 30 percent. An override rate above 30 percent indicates that reviewers are rewriting drafts from scratch and signals that the scope should narrow further or return to deterministic templates.</li>
</ul>

<h2>Takeaway for study governance</h2>
<p>Fast study configuration only helps a clinical team when the verification bill stays small and the UAT oracle stays independent. Deterministic USDM imports, structured M11 visit windows, and static formula linters like those in <a href="/crf">/crf</a> already remove a large slice of repetitive build errors without probabilistic drift. If you add a language model to draft cross-form edit checks on top of that baseline, require protocol and footnote citations on every draft, route lint failures and ambiguities straight to a manual fallback queue, keep UAT expected outcomes authored independently from the approved protocol, and measure the full human-AI clock before trusting a one-day build claim.</p>
`.trim(),
  },
  {
    id: "fallback-blog-34",
    slug: "schedule-grid-keyboard-reducers-and-wcag-target-geometry",
    title:
      "Pure keyboard reducers for clinical schedule grids and WCAG 2.2 target geometry in dense studios",
    dek: "How I split 2D schedule navigation, Shift+Arrow block selection, and single-undo paste into a pure TypeScript reducer, then fixed pointer targets, overflow-clip, and sticky scroll padding across the CRF Studio.",
    pillar: "accessibility-engineering",
    tags: "accessibility, aria-grid, roving-tabindex, keyboard-navigation, wcag-2-2, target-size, scroll-padding, clinical-data, typescript",
    published: true,
    reading_time_minutes: 8,
    hero_image_url: null,
    created_at: new Date("2026-12-18T14:00:00.000Z"),
    updated_at: new Date("2026-12-18T14:00:00.000Z"),
    body: `
<p>Dense clinical workspaces fail keyboard and touch users in two different ways. Inside a Schedule of Activities matrix, mouse clicks work for toggling one visit at a time, while keyboard users get stuck tabbing through hundreds of checkboxes or losing their place whenever a row changes. Inside a form designer like the <a href="/crf">CRF Studio</a>, compact desktop icon buttons shrink below touchable sizes, hover-only controls vanish for keyboard focus, and sticky headers cover the very input you just tabbed into.</p>
<p>An earlier post in this pillar covered <a href="/blog/keyboard-and-svg-accessibility-in-interactive-web-tools">1:1 SVG lineage, render-time roving tabindex clamping, and shared directional controls</a>. On <code>main</code>, two follow-up changes closed the remaining gaps in our clinical tables: a pure-reducer keyboard grid for the Schedule of Activities in <code>components/study-workspace/scheduleKeyboard.ts</code> and <code>components/study-workspace/StudySchedulePanel.tsx</code> (PR #4364), and a pass over pointer targets, clipping, and sticky scroll padding across the CRF Studio (PR #4361).</p>

<h2>Splitting 2D grid mechanics into a pure keyboard reducer</h2>
<p>The <a href="https://www.w3.org/WAI/ARIA/apg/patterns/grid/">W3C WAI-ARIA APG Grid Pattern</a> maps two-dimensional movement inside an interactive data grid to arrow keys, <code>Home</code>, <code>End</code>, <code>Ctrl+Home</code>, and <code>Ctrl+End</code>, with roving <code>tabindex</code> keeping the entire grid to one Tab stop on the page. When a Schedule of Activities grid also needs Shift+Arrow block selection and Ctrl/Cmd+C and Ctrl/Cmd+V copy-paste across visits, mixing key parsing directly into React event handlers turns every edge case into a DOM test problem.</p>
<p>In <code>components/study-workspace/scheduleKeyboard.ts</code>, I isolated the grid interaction model into three pure functions that know nothing about DOM nodes or React state:</p>
<ul>
  <li><code>resolveScheduleKeyAction(state, input, rowCount, colCount)</code> clamps both <code>state.focus</code> and <code>state.anchor</code> into valid <code>[0, count - 1]</code> bounds via <code>clampGridCoord</code>, then returns a discriminated union action: <code>none</code>, <code>move</code>, <code>toggle</code>, <code>copy</code>, <code>paste</code>, or <code>clear-selection</code>.</li>
  <li><code>extractScheduleClipboard(schedule, range)</code> snapshots the normalized rectangular cell range into an immutable boolean matrix (<code>{ rows, cols, values }</code>).</li>
  <li><code>computePasteBlockUpdates(schedule, origin, clipboard)</code> walks the clipboard offsets from the focused origin, skips any cell that falls past the right or bottom edge of the table, and returns the exact list of <code>StudyScheduledActivityCellUpdate</code> records, <code>changedCount</code>, and the clipped <code>targetRange</code>.</li>
</ul>

<pre><code class="language-typescript">const nextFocus = clampGridCoord(rawNext, rowCount, colCount);
if (input.shiftKey) {
  const nextAnchor = anchor ?? focus;
  const nextState: ScheduleGridState = {
    focus: nextFocus,
    anchor: nextAnchor,
  };
  return {
    type: "move",
    state: nextState,
    range: normalizeGridRange(nextAnchor, nextFocus),
  };
}

return {
  type: "move",
  state: { focus: nextFocus, anchor: null },
  range: null,
};</code></pre>

<p>Keeping <code>focus</code> and <code>anchor</code> separate makes range behavior predictable. Moving with plain arrows clears <code>anchor</code> back to <code>null</code>. Holding Shift pins <code>anchor</code> on the first move and expands or shrinks the normalized rectangle on every subsequent arrow, <code>Home</code>, or <code>End</code> press. Pressing <code>Escape</code> returns <code>clear-selection</code> only when an anchor is active, and returns <code>none</code> otherwise so outer modals or drawers can still consume Escape. Pressing <code>Space</code> or <code>Enter</code> without Ctrl or Cmd emits <code>toggle</code> at the focused coordinate.</p>
<p>Copy and paste stay atomic on the undo stack. When the user presses <code>Ctrl+C</code> or <code>Cmd+C</code>, <code>resolveScheduleKeyAction</code> emits <code>copy</code> with either the active Shift-selected range or the single focused cell. On <code>Ctrl+V</code> or <code>Cmd+V</code>, <code>StudySchedulePanel.tsx</code> runs <code>computePasteBlockUpdates</code>. If <code>changedCount</code> is zero, the panel highlights the target range and announces that all target cells already match without pushing a redundant revision. When at least one cell changes, the panel calls <code>apply((w) =&gt; setStudyScheduledActivityBlock(w, updates))</code> once, so pasting a 2x2 or 4x6 block produces a single undoable edit that reverts the whole region in one click.</p>

<h2>Wiring ARIA grid roles, epoch colgroups, and polite status updates</h2>
<p>A reducer only helps if the rendered table exposes matching semantics to assistive technology. In <code>components/study-workspace/StudySchedulePanel.tsx</code>, <code>ScheduleMatrix</code> renders a native <code>&lt;table&gt;</code> with <code>role="grid"</code>, <code>aria-label="Schedule of activities"</code>, <code>aria-rowcount={totalRowCount}</code>, <code>aria-colcount={totalColCount}</code>, and <code>aria-multiselectable="true"</code>. A visually hidden <code>&lt;caption&gt;</code> summarizes the keyboard shortcuts for screen reader users before they enter the first row.</p>
<p>Clinical schedules group visits under study epochs such as Screening, Treatment, and Follow-up. When <code>schedule.epochBands</code> is non-empty, <code>ScheduleMatrix</code> renders two header rows in <code>&lt;thead&gt;</code> and includes both in <code>headerRowCount</code> so every <code>aria-rowindex</code> stays accurate:</p>
<ul>
  <li>The epoch band row places <code>scope="colgroup"</code>, <code>colSpan={band.colSpan}</code>, <code>role="columnheader"</code>, and a running <code>aria-colindex={startCol}</code> on each contiguous band so column indices line up with the visit columns underneath.</li>
  <li>The visit header row renders each visit with <code>scope="col"</code> and <code>aria-colindex={colIndex + 2}</code>, while each activity row header uses <code>&lt;th scope="row" role="rowheader" aria-colindex={1}&gt;</code> with its optional SDTM domain badge.</li>
  <li>Each data cell renders <code>&lt;td role="gridcell" aria-colindex={colIndex + 2} aria-selected={isInSelection}&gt;</code> wrapping a native <code>&lt;button type="button"&gt;</code> with <code>min-h-12 min-w-12</code>, <code>aria-pressed={cell.scheduled}</code>, and an explicit <code>aria-label</code> combining activity name, visit name, and scheduled state.</li>
</ul>
<p>Roving focus is clamped during render with <code>clampGridCoord(gridState.focus, rowCount, colCount)</code>. Only the focused cell button gets <code>tabIndex={0}</code>; every other cell button gets <code>tabIndex={-1}</code>. A <code>Map&lt;string, HTMLButtonElement | null&gt;</code> ref keyed by <code>row:col</code> lets <code>handleCellKeyDown</code> move DOM focus immediately after dispatching a <code>move</code> action, while an <code>onFocus</code> handler keeps mouse clicks and programmatic focus in sync.</p>
<p>Visual rings alone do not tell a screen reader user that a 2x2 block was copied or that pasting changed three cells. Below the table, <code>StudySchedulePanel.tsx</code> renders a visually hidden live region (<code>&lt;div role="status" aria-live="polite" aria-atomic="true" className="sr-only"&gt;</code>) updated after every toggle, Shift+Arrow range change, copy, paste, and Escape clear.</p>

<h2>Dual-pointer target sizing and focus reveal in the CRF Studio</h2>
<p>Moving from the schedule grid to the <a href="/crf">CRF Studio</a> exposed a different class of geometry bugs. <a href="https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html">WCAG 2.2 Understanding SC 2.5.8: Target Size (Minimum)</a> sets a 24 by 24 CSS pixel minimum for pointer targets, and touch screens still benefit from 44 by 44 CSS pixel targets so adjacent icon buttons do not trigger accidental deletes.</p>
<p>Dense form builders have real screen-budget constraints on desktop monitors, where turning every inline stepper into a 44px button blows up card height. Tailwind's <code>pointer-coarse:</code> media variant (<code>@media (pointer: coarse)</code>) lets one class list satisfy both environments without JavaScript device detection:</p>

<pre><code class="language-tsx">&lt;TooltipButton
  type="button"
  data-action="move-up"
  onClick={(e) =&gt; {
    e.stopPropagation();
    onMoveUp();
  }}
  disabled={!canMoveUp}
  className="inline-flex items-center justify-center min-h-6 min-w-6 p-1 rounded studio-hover-surface studio-fg-muted studio-hover-fg-primary disabled:opacity-25 disabled:cursor-not-allowed transition-colors pointer-coarse:min-h-11 pointer-coarse:min-w-11"
  tooltip="Move Field Up"
  aria-label="Move Field Up"
&gt;
  &lt;IconArrowUp className="w-3.5 h-3.5" /&gt;
&lt;/TooltipButton&gt;</code></pre>

<p>In PR #4361, I applied <code>min-h-6 min-w-6 pointer-coarse:min-h-11 pointer-coarse:min-w-11</code> across the compact action buttons in <code>components/crf/CenterCanvas/FieldRenderer.tsx</code> (column span shrink and expand, move up and down, move to section, quick edit, duplicate, delete, mobile 3-dot menu, plus <code>pointer-coarse:min-h-11</code> on the requirement-tier pill), <code>components/crf/CenterCanvas/FormCanvas.tsx</code> (section rename, reorder, add field, and delete controls), and <code>components/crf/LeftSidebar/StudySpine.tsx</code> (visit collapse, assign form, unassign form, delete visit, and form row actions).</p>
<p>Two toolbar visibility bugs surfaced during the same audit. First, <code>Duplicate Form</code> and <code>Edit Form Properties</code> in <code>FormCanvas.tsx</code> used <code>sm:opacity-0 sm:group-hover:opacity-100</code>, which hid them from sighted keyboard users tabbing through the header. Adding <code>focus-visible:opacity-100</code> on those buttons (alongside <code>focus-within:opacity-100</code> on <code>FieldRenderer.tsx</code> micro-toolbars) ensures keyboard focus always reveals the control it lands on. Second, narrow viewports squeezed section header actions against long titles, so section headers in <code>FormCanvas.tsx</code> now use <code>flex-wrap</code> and the Rename Section button carries <code>shrink-0</code> to keep its 24px and 44px footprint intact.</p>

<h2>Fixing sticky headers with overflow-clip, scroll-padding, and sm:sticky</h2>
<p><a href="https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html">WCAG 2.2 Understanding SC 2.4.11: Focus Not Obscured (Minimum)</a> states that when a user interface component receives keyboard focus, the component must not be entirely hidden by author-created content such as sticky headers or pinned columns. Three CSS details in the CRF Studio broke that invariant:</p>
<ul>
  <li><code>overflow-hidden</code> on an outer rounded frame in <code>app/crf/page.tsx</code> created an unintended scroll container that disabled <code>position: sticky</code> inside the studio panes. Switching that wrapper to <code>overflow-clip</code> preserves the <code>rounded-3xl</code> visual clipping without establishing a scroll container.</li>
  <li>Sticky table headers in <code>components/crf/Modes/ActiveFormGrid.tsx</code> and <code>components/crf/Modes/VisitMatrixEditor.tsx</code> sat on top of focused inputs when users pressed <code>Shift+Tab</code> upward through a scrolled sheet. Adding <code>scroll-pt-12</code> on the <code>ActiveFormGrid</code> <code>ScrollableRegion</code> (and matching <code>scroll-pt-</code> utility classes on <code>TABLE_SCROLL</code>) and <code>scroll-pt-36 sm:scroll-pl-64</code> on the <code>VisitMatrixEditor</code> scroll wrapper instructs the browser to leave clearance above and to the left of any element scrolled into view on focus.</li>
  <li>On narrow mobile screens, a 240px pinned form-name column inside <code>VisitMatrixEditor.tsx</code> consumed most of a 320px or 375px viewport and obscured the visit cells behind it. Changing the corner <code>&lt;th&gt;</code> and every row <code>&lt;th scope="row"&gt;</code> from unconditional <code>sticky left-0</code> to <code>sm:sticky sm:left-0</code> keeps the left column pinned on tablets and desktops while letting narrow screens scroll the whole table freely.</li>
</ul>

<pre><code class="language-tsx">&lt;div className="rounded-2xl border studio-border-default studio-surface-subtle overflow-x-auto scroll-pt-36 sm:scroll-pl-64 shadow-xl"&gt;
  &lt;table
    className="w-full text-left border-collapse min-w-[700px]"
    role="grid"
    aria-label="Schedule of Activities Visit Matrix"
  &gt;
    &lt;thead&gt;
      &lt;tr className="border-b studio-border-default studio-surface-subtle sticky top-0 z-20" role="row"&gt;
        &lt;th
          scope="col"
          role="columnheader"
          className="p-3.5 sm:p-4 text-xs font-mono font-bold studio-fg-muted w-60 sm:w-64 uppercase tracking-wider sm:sticky sm:left-0 studio-surface-subtle sm:z-30 border-r studio-border-default"
        &gt;</code></pre>

<h2>Pinning these invariants in jsdom CI</h2>
<p>Accessibility fixes regress quickly when someone refactors a toolbar class list or adds a column to a clinical table. Two Vitest suites lock down both halves of this work in jsdom on every pull request:</p>
<ul>
  <li><code>__tests__/study-workspace-schedule-grid.test.tsx</code> renders <code>StudySchedulePanel</code> against real study fixtures and asserts <code>aria-rowcount</code>, <code>aria-colcount</code>, contiguous <code>colSpan</code> epoch bands, SDTM row headers, roving <code>tabIndex</code> across arrows, <code>Home</code>, and <code>End</code>, Space and Enter toggling, Shift+Arrow 2x2 block selection, Ctrl+C and Ctrl+V paste with single-step undo, no-op re-paste leaving the workspace revision hash untouched, Escape selection clearing, boundary clamping, and a USDM schedule round-trip on the DEMO-301 fixture.</li>
  <li><code>__tests__/crf/wcag-target-and-scroll-padding.test.tsx</code> renders <code>FormCanvas</code>, <code>FieldRenderer</code>, <code>StudySpine</code>, <code>ActiveFormGrid</code>, and <code>VisitMatrixEditor</code> and asserts <code>focus-visible:opacity-100</code> reveal on form actions, <code>flex-wrap</code> and <code>shrink-0</code> on section headers, <code>min-h-6 min-w-6 pointer-coarse:min-h-11 pointer-coarse:min-w-11</code> across all nine <code>FieldRenderer</code> controls and sidebar row actions, <code>scroll-pt-</code> and <code>sm:scroll-pl-</code> on the scrollable grids, and <code>sm:sticky</code> without bare <code>sticky</code> on the matrix corner and row headers.</li>
</ul>

<h2>Trade-offs and what still needs a real browser</h2>
<p>Testing utility classes in jsdom catches accidental removals in under a second, though jsdom does not compute CSS layout boxes or scroll ports. A developer could still increase the height of the <code>VisitMatrixEditor</code> header row past 144px and make <code>scroll-pt-36</code> too short without tripping the unit test. Real browser passes at 320px, 768px, and 1440px, plus our Playwright Shift+Tab focus-clearance checks, remain the backstop for actual pixel overlap.</p>
<p>On the grid side, keeping clipboard state inside React component state means copy-paste works reliably across visits in the current session without fighting browser clipboard permissions, while giving up direct paste into external spreadsheets. If we add TSV export to the system clipboard later, <code>extractScheduleClipboard</code> already produces the exact rectangular matrix needed for serialization. Grounding the keyboard reducer in the <a href="https://www.w3.org/WAI/ARIA/apg/patterns/grid/">WAI-ARIA APG Grid Pattern</a> and the studio CSS in <a href="https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html">WCAG 2.2 SC 2.5.8</a> and <a href="https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html">WCAG 2.2 SC 2.4.11</a> keeps both interfaces testable and predictable as the clinical workspaces grow.</p>
`.trim(),
  },
  {
    id: "fallback-blog-33",
    slug: "web-audio-gesture-activation-gain-buses-and-named-haptics",
    title:
      "Shared Web Audio activation, dual GainNode buses, and named haptics in browser games",
    dek: "How browser games gate one shared AudioContext on trusted user gestures, route procedural synthesis through sound and music GainNode buses, warn iOS players about the hardware mute switch, and map named haptic patterns onto navigator.vibrate.",
    pillar: "browser-graphics-engineering",
    tags: "browser-graphics, web-audio, audio-context, gain-node, haptics, vibration-api, ios-safari, typescript",
    published: true,
    reading_time_minutes: 7,
    hero_image_url: null,
    created_at: new Date("2026-12-18T12:00:00.000Z"),
    updated_at: new Date("2026-12-18T12:00:00.000Z"),
    body: `
<p>Browser game audio breaks in quiet ways. On desktop Chrome, a freshly constructed <code>AudioContext</code> often starts in the <code>"suspended"</code> state until the player clicks or presses a key. On mobile Safari, switching apps or locking the screen suspends an active context, and the hardware silent switch can mute Web Audio completely without exposing any signal to JavaScript. If every mini-game creates its own context, you also hit per-tab hardware limits and lose any central place to balance sound effects against background music.</p>
<p>Earlier posts in this pillar covered <a href="/blog/arcade-input-pointer-capture-and-monotonic-game-clocks">declarative action maps, pointer capture, and monotonic clocks</a> and <a href="/blog/offscreen-canvas-caching-object-pools-and-calm-motion-fx">offscreen canvas caches, bounded particle pools, and calm-motion FX</a>. On <code>main</code>, I paired those rendering and input layers with one shared Web Audio lifecycle in <code>lib/audio/unlock.ts</code>, procedural synthesis routing in <code>lib/audio/sound-engine.ts</code>, cabinet lifecycle hooks in <code>components/arcade/PlayCabinet.tsx</code>, and a named haptics module in <code>lib/haptics.ts</code>.</p>

<h2>Gating one shared AudioContext on trusted gestures</h2>
<p>The <a href="https://www.w3.org/TR/webaudio/">W3C Web Audio API 1.1 specification</a> defines <code>BaseAudioContext</code> and its <code>AudioContextState</code> lifecycle (<code>"suspended"</code>, <code>"running"</code>, and <code>"closed"</code>), along with <code>resume()</code> for transitioning a suspended context back to active playback. The <a href="https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Best_practices">MDN Web Audio API best practices guide</a> recommends creating or resuming the context inside a user gesture handler because browser autoplay policies block unprompted audio.</p>
<p><code>lib/audio/unlock.ts</code> owns a single module-level <code>sharedContext</code> created lazily inside <code>ensureSharedAudioContext</code>, falling back from <code>globalThis.AudioContext</code> to <code>window.webkitAudioContext</code> where needed. Calling <code>getSharedAudioContext()</code> before any gesture returns <code>null</code> unless a caller passes <code>{ allowWithoutGesture: true }</code> (used by legacy non-gesture callers and unit tests). Once a gesture happens, or once <code>navigator.userActivation.hasBeenActive</code> reports true, <code>hasAudioGesture()</code> returns true and subsequent calls reuse the same context.</p>
<p>To wire that across every cabinet without coupling individual games to DOM listeners, <code>installAudioUnlockListeners</code> attaches capture-phase, passive listeners for the four events in <code>GESTURE_EVENTS</code>: <code>pointerdown</code>, <code>touchstart</code>, <code>keydown</code>, and <code>click</code>. Two details prevent noisy false starts:</p>
<ul>
  <li>Trusted event filtering: <code>isTrustedGestureEvent</code> accepts events where <code>event.isTrusted</code> is true. When a browser exposes <code>navigator.userActivation</code>, synthetic untrusted events (such as scripted clicks) return <code>false</code> so they never consume the first-gesture path. In environments without <code>navigator.userActivation</code>, such as jsdom tests, synthetic events still pass through so test harnesses stay ergonomic.</li>
  <li>Deferred gating with <code>shouldUnlock</code>: if a cabinet mounts while site sound is muted, <code>PlayCabinet.tsx</code> passes <code>shouldUnlock: () =&gt; getSoundEngine().isSoundAllowed()</code> on <code>document</code>. When the player taps while muted, <code>handleGesture</code> sets <code>gestureUnlocked = true</code> so the gesture is recorded, skips creating the <code>AudioContext</code>, and leaves the listeners armed. As soon as the player unmutes and interacts again, the next trusted gesture calls <code>unlockAudio()</code> and removes the gesture listeners.</li>
</ul>

<pre><code class="language-typescript">const GESTURE_EVENTS = [
  "pointerdown",
  "touchstart",
  "keydown",
  "click",
] as const;

const handleGesture = (event: Event) =&gt; {
  if (!isTrustedGestureEvent(event)) return;
  gestureUnlocked = true;
  if (shouldUnlock &amp;&amp; !shouldUnlock()) {
    return;
  }
  removeGestureListeners();
  unlockAudio();
};</code></pre>

<p>Mobile browsers also interrupt audio after it starts. When a player switches tabs, takes a phone call, or returns from bfcache, the context can sit in <code>"suspended"</code> or <code>"interrupted"</code> even though a gesture already occurred. <code>attachGlobalLifecycleListeners</code> registers a <code>visibilitychange</code> listener on <code>document</code> (calling <code>resumeAudio()</code> whenever <code>document.visibilityState === "visible"</code>) and a <code>pageshow</code> listener on <code>window</code>. Inside <code>components/arcade/PlayCabinet.tsx</code>, a cabinet effect also subscribes to <code>pauseController.onResume(() =&gt; { void resumeAudio(); })</code>, so resuming a paused game re-syncs gain levels and calls <code>sharedContext.resume()</code> if the context stalled during the pause.</p>

<h2>Dual GainNode buses and procedural synthesis routing</h2>
<p>The <a href="https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Best_practices">MDN Web Audio API best practices guide</a> points to <code>GainNode</code> as the standard way to control volume across an audio graph. In an arcade where players can turn music down while keeping jump and collision effects loud, routing oscillators straight to <code>ctx.destination</code> forces every call site to poll settings manually and leaves already-playing loops stuck at their starting volume.</p>
<p>When <code>ensureSharedAudioContext</code> initializes the shared context, it calls <code>ensureGainBuses(ctx)</code> in <code>lib/audio/unlock.ts</code>. That helper allocates two persistent <code>GainNode</code> instances (<code>sound</code> and <code>music</code>), connects both to <code>ctx.destination</code>, calls <code>syncAudioBusVolumes()</code> immediately, and subscribes to <code>arcadeDeviceSettingsSlice</code> so any slider move in the cabinet settings updates <code>soundGainNode.gain.value</code> and <code>musicGainNode.gain.value</code> live, clamped to <code>[0, 1]</code>.</p>
<p>Callers fetch a bus through <code>getAudioGainNode(bus, forContext)</code>. The optional <code>forContext</code> guard matters in tests and isolated components: if a caller passes a mock or standalone <code>AudioContext</code> that does not equal <code>sharedContext</code>, <code>getAudioGainNode</code> returns <code>null</code> so the engine never attempts a cross-context <code>connect()</code> call.</p>
<p>In <code>lib/audio/sound-engine.ts</code>, <code>SoundEngine.getAudioContext()</code> delegates to <code>getSharedAudioContext({ allowWithoutGesture: true })</code> when no custom context was injected, and marks <code>this.usesSharedContext = true</code>. Every synthesized tone in <code>scheduleTone</code> (invoked by <code>playTone</code> and <code>playSequence</code>) and every filtered burst in <code>playNoise</code> terminates at <code>this.outputFor(ctx, channel)</code>:</p>

<pre><code class="language-typescript">private outputFor(
  ctx: AudioContext,
  channel: SoundChannel = "sfx"
): AudioNode {
  const tap = this.outputTap;
  if (tap &amp;&amp; tap.context === ctx) return tap;
  if (this.usesSharedContext) {
    const bus = getAudioGainNode(
      channel === "music" ? "music" : "sound",
      ctx
    );
    if (bus) return bus;
  }
  return ctx.destination;
}</code></pre>

<p>The routing order stays predictable: an explicit <code>outputTap</code> (such as an <code>AnalyserNode</code> for a visualizer) wins if it belongs to the same context, then the shared <code>music</code> or <code>sound</code> <code>GainNode</code> bus, and finally <code>ctx.destination</code> as a fallback. <code>PlayCabinet.tsx</code> also mirrors <code>deviceSettings.sound</code> and <code>deviceSettings.music</code> into <code>engine.setChannelVolume("sfx", ...)</code> and <code>engine.setChannelVolume("music", ...)</code> while mounted, resetting both channels to <code>1</code> on unmount so non-arcade pages inherit full channel headroom.</p>

<h2>One-time iOS silent-switch hint</h2>
<p>iOS and iPadOS Safari have an extra quirk: Web Audio plays on the ringer audio session by default, so if the physical mute switch on the side of an iPhone is flipped, a running <code>AudioContext</code> produces total silence with zero errors and no state change. A player who enabled sound inside the cabinet naturally assumes the game audio is broken.</p>
<p>Because browsers expose no API to read the hardware mute switch, <code>lib/audio/unlock.ts</code> treats it as a lightweight one-time UI hint. <code>isIosDevice</code> checks <code>navigator.userAgent</code> against <code>/\b(iPad|iPhone|iPod)\b/i</code> and catches iPadOS desktop-mode user agents with <code>platform === "MacIntel" &amp;&amp; (maxTouchPoints ?? 0) &gt; 1</code>, returning <code>false</code> safely during SSR.</p>
<p>Whenever <code>SoundEngine</code> starts an oscillator in <code>scheduleTone</code> or a buffer source in <code>playNoise</code>, it calls <code>notifyAudioPlaybackStarted()</code>. On non-iOS devices, or after the hint has already fired once in the session, the call returns <code>false</code> immediately. On the first audible iOS playback, it sets <code>iosHintShown = true</code> and invokes every listener registered via <code>subscribeIosSoundHint</code> inside a <code>try/catch</code> so a UI failure never interrupts audio playback.</p>
<p><code>components/arcade/PlayCabinet.tsx</code> subscribes to that event on mount. When notified, it sets <code>showIosSoundHint(true)</code> and starts a 5-second timer to hide the banner automatically. The banner renders <code>IOS_SILENT_SWITCH_HINT</code> (<code>"Sound is on. Check your device silent switch if you hear nothing."</code>) in a polite status region (<code>role="status"</code>, <code>aria-live="polite"</code>, <code>data-testid="ios-sound-hint"</code>) with an <code>OK</code> button for immediate dismissal, and cleans up both the subscription and timer on unmount.</p>

<h2>Named haptics gated by device settings</h2>
<p>For touch interactions on devices that support vibration, the <a href="https://www.w3.org/TR/vibration/">W3C Vibration API</a> defines <code>VibratePattern</code> (a single millisecond duration or an alternating array of vibration and pause durations) and the <code>navigator.vibrate(pattern)</code> processing algorithm.</p>
<p>Scattering raw millisecond arrays like <code>[35, 30, 35, 30, 50]</code> across twelve games makes tactile feedback inconsistent and hard to mute globally. <code>lib/haptics.ts</code> wraps <code>navigator.vibrate</code> behind five frozen named patterns in <code>HAPTIC_PATTERNS</code>:</p>
<ul>
  <li><code>tap</code>: <code>15</code> ms for button presses and light touch confirmations.</li>
  <li><code>success</code>: <code>[15, 40, 25]</code> ms for scored points, cleared waves, or completed objectives.</li>
  <li><code>warning</code>: <code>[25, 35, 25]</code> ms for timer warnings or near-miss hazards.</li>
  <li><code>heavy</code>: <code>40</code> ms for solid collisions and boss impacts.</li>
  <li><code>fail</code>: <code>[35, 30, 35, 30, 50]</code> ms for failed rounds or lost lives.</li>
</ul>
<p><code>resolveHapticPattern</code> maps a <code>HapticPatternName</code> (or raw <code>number | number[]</code> for backward compatibility) into a fresh mutable duration or array copy so callers cannot mutate the frozen definitions. <code>triggerHaptic(pattern = "tap", options)</code> checks <code>getDeviceSettings().haptics</code> first and exits early when vibration is turned off, unless <code>options?.force</code> is true for a live settings preview. It then guards <code>typeof navigator !== "undefined" &amp;&amp; typeof navigator.vibrate === "function"</code> and catches policy rejections silently. Finally, <code>canVibrate()</code> exposes the same capability check so settings sheets can tell the player when the browser does not support vibration instead of presenting a dead toggle.</p>

<h2>Verifying audio lifecycle and haptics in unit tests</h2>
<p>Browser audio and vibration regressions are easy to miss on a desktop monitor with speakers muted. Two Vitest suites on <code>main</code> pin these contracts in jsdom without requiring real audio hardware:</p>
<ul>
  <li><code>__tests__/audio-unlock.test.tsx</code> covers ten behaviors: verifying no <code>AudioContext</code> is created before a gesture and activation happens once on first gesture, resuming suspended contexts on <code>visibilitychange</code> (visible) and <code>pageshow</code>, routing shared <code>sound</code> and <code>music</code> <code>GainNode</code> buses to <code>ctx.destination</code> while tracking live device settings updates, routing <code>TeMusicLoop</code> output through the shared <code>music</code> bus, resuming shared audio when <code>PlayCabinet</code> exits pause, detecting iOS browsers and triggering the one-time hint once, rendering the <code>ios-sound-hint</code> banner inside <code>PlayCabinet</code> on first iOS sound, deferring context creation when <code>shouldUnlock</code> returns false, ignoring untrusted synthetic clicks when <code>navigator.userActivation</code> exists, and keeping <code>window</code> free of <code>keydown</code> listeners when a muted cabinet mounts.</li>
  <li><code>__tests__/haptics.test.ts</code> covers four behaviors: mapping all five named patterns (<code>tap</code>, <code>success</code>, <code>warning</code>, <code>heavy</code>, <code>fail</code>) through <code>resolveHapticPattern</code> to <code>navigator.vibrate</code>, preserving raw millisecond durations and arrays, gating vibration on <code>setDeviceSettings({ haptics })</code> while honoring <code>{ force: true }</code>, and no-oping safely when <code>navigator.vibrate</code> is absent or throws.</li>
</ul>

<h2>Trade-offs I would keep</h2>
<p>Sharing one <code>AudioContext</code> and two gain buses keeps tab resource usage low and makes volume sliders apply immediately to every running loop, at the cost of explicit context ownership. Any helper that holds a node reference has to check that the node belongs to the active context (as <code>getAudioGainNode</code> and <code>setOutputTap</code> do), and tests must call <code>resetAudioUnlockState()</code> between cases so module-level state never leaks across assertions. I prefer that explicit reset discipline over spinning up a fresh context per cabinet.</p>
<p>I also keep the platform limits explicit. On iOS Safari, a 5-second status banner cannot flip the physical silent switch for the player, and <code>navigator.vibrate</code> is unavailable altogether on iOS WebKit and most desktop browsers. Checking <code>canVibrate()</code> up front, surfacing the one-time iOS silent-switch hint when playback starts, and grounding the lifecycle in the <a href="https://www.w3.org/TR/webaudio/">W3C Web Audio API 1.1</a>, <a href="https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Best_practices">MDN Web Audio API best practices</a>, and <a href="https://www.w3.org/TR/vibration/">W3C Vibration API</a> keeps the failure modes transparent across phones and desktops.</p>
`.trim(),
  },
  {
    id: "fallback-blog-32",
    slug: "offscreen-canvas-caching-object-pools-and-calm-motion-fx",
    title:
      "Offscreen canvas caches, bounded particle pools, and calm-motion FX in browser games",
    dek: "How five arcade games pre-render static layers offscreen, recycle burst particles through a FIFO ObjectPool, and clamp screen shake with the Web Animations API.",
    pillar: "browser-graphics-engineering",
    tags: "browser-graphics, canvas, offscreen-canvas, object-pool, particles, prefers-reduced-motion, web-animations-api, typescript",
    published: true,
    reading_time_minutes: 9,
    hero_image_url: null,
    created_at: new Date("2026-12-18T00:00:00.000Z"),
    updated_at: new Date("2026-12-18T00:00:00.000Z"),
    body: `
<p>A 2D browser game loop rarely drops frames because of one dramatic calculation. It drops frames because small costs stack up on every 16.6ms tick. Repainting static tile maps, wood planks, and radial gradients from scratch wastes fill rate on pixels that have not moved since the level loaded. Allocating fresh particle objects during an explosion burst hands V8 short-lived garbage right when the frame budget is tightest. Driving screen shake or damage flashes through React state turns tactile feedback into component reconciliations and layout work.</p>
<p>Earlier posts in this pillar covered <a href="/blog/sub-pixel-canvas-deterministic-browser-physics">sub-pixel rasterization and fixed-timestep physics</a> and <a href="/blog/arcade-input-pointer-capture-and-monotonic-game-clocks">declarative action maps, pointer capture, and monotonic clocks</a>. Across five arcade games on <code>main</code> (PRs #4383, #4384, #4385, #4389, and #4395), I moved static scenery onto offscreen bitmap caches, routed burst particles through a bounded FIFO <code>ObjectPool</code>, replaced OS emoji particles with Canvas 2D vector paths, and pushed tactile screen shake and flash cues onto the Web Animations API with explicit reduced-motion gates.</p>

<h2>Pre-rendering static layers with OffscreenCanvas and fallback</h2>
<p>The <a href="https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas#pre-render_similar_primitives_or_repeating_objects_on_an_offscreen_canvas">MDN Optimizing canvas guide</a> puts static pre-rendering near the top of its checklist: if a scene repeats the same paths, tiles, or gradients across frames, draw them once onto a scratch canvas and blit that bitmap with <code>drawImage</code>. The <a href="https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas">MDN OffscreenCanvas documentation</a> describes the DOM-decoupled surface built for that job, though browser environments and headless test runners do not always expose a 2D context on <code>OffscreenCanvas</code>.</p>
<p>In For Better or Bulk, <code>components/for-better-or-bulk/venue-canvas.ts</code> handles that portability split inside <code>createOffscreenSurface</code>. It tries <code>new OffscreenCanvas(w, h)</code> first, falls back to <code>document.createElement("canvas")</code> when needed, and returns <code>null</code> so the caller can fall back to direct drawing if neither context is available:</p>

<pre><code class="language-typescript">function createOffscreenSurface(
  width: number,
  height: number
): { surface: CachedSurface; ctx: Canvas2DContext } | null {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (typeof OffscreenCanvas === "function") {
    try {
      const surface = new OffscreenCanvas(w, h);
      const ctx = surface.getContext("2d");
      if (ctx) return { surface, ctx };
    } catch {
      // Fall through to HTMLCanvasElement.
    }
  }
  if (
    typeof document !== "undefined" &amp;&amp;
    typeof document.createElement === "function"
  ) {
    const surface = document.createElement("canvas");
    surface.width = w;
    surface.height = h;
    const ctx = surface.getContext("2d");
    if (ctx) return { surface, ctx };
  }
  return null;
}</code></pre>

<p><code>VenueStaticCache</code> keeps two separate cached surfaces for the venue: <code>base</code> for static floor tiles, walls, and fixed furniture, and <code>labels</code> for station typography that must sit above moving props and floor items. Both surfaces are keyed by logical <code>scale</code> (for crisp high-DPR blitting) and <code>hasCar</code> (whether the player packed roses in the setup cart). On an unchanged frame, <code>drawVenue</code> blits <code>cache.base</code>, draws the moving supplies, rain streaks, and characters in the middle, and blits <code>cache.labels</code> on top. Splitting static art into two depth layers avoids redrawing dozens of text labels every tick while preserving the exact z-order.</p>
<p>The other four games adapt the same invalidation idea to their own scene graphs:</p>
<ul>
  <li>Retro Labyrinth (<code>components/retro-labyrinth/parts/paint-maze.ts</code>): <code>FogCache.tileCanvas</code> caches the entire static maze tile layer at art-pixel resolution (<code>cols * TILE</code> by <code>rows * TILE</code>) with <code>imageSmoothingEnabled = false</code>. It rebuilds only when <code>currentMaze</code>, <code>currentTheme</code>, <code>exitLocked</code>, grid counts, or backing dimensions change, then stamps the whole maze with one <code>ctx.drawImage(fog.tileCanvas, 0, 0)</code> call before drawing the fog texture and moving sprites.</li>
  <li>Working With Duck (<code>components/working-with-duck/park-art.ts</code>, <code>bath-art.ts</code>, and <code>office-art.ts</code>): each room owns a scale-keyed <code>OffscreenSurfaceCache&lt;number&gt;</code> (<code>parkGroundSurfaceCache</code>, <code>bathRoomSurfaceCache</code>, and <code>roomSurfaceCache</code>). In <code>office-art.ts</code>, ten room painters plus the radial vignette run once per DPR scale instead of every frame. In <code>bath-art.ts</code>, the dynamic water surface cannot sit on the static room bitmap, so <code>waterGradientCache</code> stores its <code>CanvasGradient</code> in a <code>WeakMap&lt;Ctx, Map&lt;number, CanvasGradient&gt;&gt;</code> keyed by rendering context and scale.</li>
  <li>Monkey C Mayhem (<code>components/garmin-watch/watch-face-art.ts</code>): <code>createOffscreenLayer</code> backs <code>skyBackdropCache</code>, <code>skylineTileCache</code>, <code>pinesTileCache</code>, <code>bonusBackdropCache</code>, and <code>bezelRingTrackCache</code>. <code>drawBezelRingTracks</code> paints both the RAM and flash circular tracks onto one <code>CANVAS_SIZE</code> square offscreen surface once and blits them behind the live telemetry arcs on every frame.</li>
  <li>Laser Loon (<code>components/laser-loon/scene-art.ts</code>): <code>BackdropCache</code> keys on <code>\${theme}:\${w}x\${h}@\${scale}</code> and pre-renders one sky gradient bitmap plus three deterministic parallax layers (<code>far</code>, <code>mid</code>, and <code>near</code>) seeded with <code>mulberry32Stream</code>. During gameplay, <code>drawActBackdrop</code> blits the sky once and scrolls each cached layer by wrapping two <code>drawImage</code> calls per layer (or holds every layer still at offset 0 when <code>animate</code> is false).</li>
</ul>
<p>Each game picks the narrowest dirty key its scene needs. A maze needs theme and exit-lock bits; a scrolling act backdrop needs theme, size, and scale; a watch bezel track never changes once created.</p>

<h2>Bounded FIFO particle pools and in-place compaction</h2>
<p>Static caches remove wasted background work, which leaves burst allocations as the next spike in frame time. When a laser chain pops a cluster of targets or a player stamps folders rapidly on a conveyor, naive particle arrays call <code>particles.push({ ... })</code> during the burst and <code>particles = particles.filter(...)</code> on every tick. Both patterns allocate continuously on the hot path.</p>
<p><code>lib/arcade/core/pool.ts</code> introduces a small generic <code>ObjectPool&lt;T&gt;</code> parameterized by <code>factory</code>, <code>reset</code>, <code>initialCapacity</code>, <code>maxCapacity</code>, and <code>overflowPolicy</code>. At construction, it pre-allocates <code>initialCapacity</code> objects into <code>freeItems</code>. Calling <code>acquire()</code> pops from <code>freeItems</code> first, grows up to <code>maxCapacity</code> if needed, and then follows the overflow policy once saturated. With <code>overflowPolicy: "fifo"</code>, the pool shifts the oldest entry off <code>activeItems</code>, passes it through <code>resetFn</code>, pushes it back onto the tail, and hands it straight to the caller. Heap usage stays strictly bounded even when a player triggers overlapping bursts.</p>
<p>In <code>lib/laser-loon/engine.ts</code>, <code>createLaserLoonParticlePool(120, 360)</code> pre-allocates 120 particles and caps the pool at 360 under FIFO eviction. <code>spawnPooledExplosionParticles</code> acquires particles from the pool, initializes their kinematics in place, and avoids duplicating a FIFO-recycled reference that already sits in <code>active</code>. Each simulation step updates the active list with a two-pointer in-place compaction loop inside <code>updatePooledParticles</code>:</p>

<pre><code class="language-typescript">export function updatePooledParticles(
  pool: ObjectPool&lt;Particle&gt;,
  active: Particle[],
  dt: number
): void {
  let write = 0;
  for (let i = 0; i &lt; active.length; i++) {
    const p = active[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.alpha -= p.decay * dt;
    if (p.alpha &gt; 0) {
      active[write++] = p;
    } else {
      pool.release(p);
    }
  }
  active.length = write;
}</code></pre>

<p>Live particles compact toward the front of the existing array, expired particles return to the pool via <code>pool.release(p)</code>, and <code>active.length = write</code> truncates the tail without allocating a new array. Clinical Trial Chaos reuses the exact same class in <code>components/clinical-trial-chaos/conveyor-canvas.ts</code>. <code>createFloorParticlePool</code> starts at 48 particles and caps at 140 under FIFO eviction, wired into <code>FloorAnimState</code> alongside a deterministic seeded RNG (<code>createRng("clinical-trial-chaos-floor")</code>). When <code>calm</code> motion is active, <code>spawnFloorParticles</code> returns early, and <code>updateAndDrawFloorParticles</code> calls <code>anim.particlePool.clear()</code> and zeroes <code>anim.particles.length</code> so toggling reduced motion mid-run immediately clears any particles already in flight.</p>

<h2>Procedural vector particles instead of OS emoji glyphs</h2>
<p>Even with pooled particle storage, drawing particles with <code>ctx.fillText</code> and Unicode emoji creates subtle cross-platform problems. macOS, Windows, and Linux ship different color-emoji bitmap fonts, different baseline metrics, and different glyph scaling. In headless test environments and some Linux containers, emoji glyphs fall back to monochrome outlines or missing-glyph boxes, and repeated <code>fillText</code> calls at varying font sizes thrash the browser's glyph cache.</p>
<p>In <code>components/working-with-duck/particles-art.ts</code>, <code>drawParticles</code> replaces OS emoji strings with 9 Canvas 2D vector shape painters: <code>heart</code>, <code>star</code>, <code>spark</code>, <code>sweat</code>, <code>bone</code>, <code>bubble</code>, <code>mud</code>, <code>water</code>, and <code>circle</code>. The one intentional text path is the snore particle: a <code>star</code> tinted with <code>SNORE_COLOR</code> draws a bold lowercase <code>"z"</code> in the game font, while every other star draws a procedural four-point sparkle. Water droplets orient along their velocity vector <code>(p.vx, p.vy)</code>, bubbles draw a rim and specular highlight, and bones compose rounded end knobs over a shaft.</p>
<p>Reduced-motion scaling lives inside the same loop so the engine does not need a separate visual pipeline for calm mode. When <code>options.reduced</code> is true, <code>drawParticles</code> thins dense bursts by skipping every odd particle index (<code>if (reduced &amp;&amp; i % 2 === 1) continue</code>), scales particle alpha by <code>0.78</code>, and scales particle size by <code>0.85</code>. Players still get visual confirmation that a puddle splashed or a treat landed, with half the particle density and softer contrast.</p>

<h2>Calm-motion tactile FX without React render churn</h2>
<p>The <a href="https://www.w3.org/TR/mediaqueries-5/#prefers-reduced-motion">W3C Media Queries Level 5 specification for prefers-reduced-motion</a> defines the user preference for minimizing non-essential motion. In an arcade cabinet, honoring that preference means gating both canvas motion and DOM-level tactile feedback like screen shake, color flashes, and impact hit-stops.</p>
<p><code>hooks/useArcadeFx.ts</code> centralizes those rules for every cabinet game. Shake and flash never write React state; they run directly on <code>stageRef</code> and <code>flashRef</code> through <code>Element.animate</code>, touching only <code>transform</code> and <code>opacity</code> so the browser compositor handles them without layout reflow or React re-renders. Four explicit gates control every cue:</p>
<ul>
  <li>Amplitude clamp: <code>ARCADE_FX_MAX_SHAKE_PX = 6</code> caps every shake offset in CSS pixels regardless of what a caller requests, and <code>CameraImpulse</code> samples deterministic keyframes from a seeded RNG (defaulting to <code>"arcade-fx"</code>) over <code>SHAKE_DURATION_MS = 220</code>.</li>
  <li>Cabinet Setup Wizard scaling: <code>SHAKE_SCALE</code> maps the player's chosen cabinet setting to <code>{ none: 0, subtle: 0.5, high: 1 }</code>, and requests below <code>0.5px</code> after scaling are dropped.</li>
  <li>Viewport and calm-motion gates: both <code>shake</code> and <code>flash</code> return immediately when <code>window.innerWidth &lt; ARCADE_FX_MIN_VIEWPORT_PX</code> (768px) or when <code>calmMotion</code> is true (derived from <code>setup?.calmMotion ?? (reducedEffects || prefersReducedMotion)</code>).</li>
  <li>Zero-render hit-stop: <code>hitStop(ms)</code> either delegates to an optional fixed-timestep <code>HitStopClock</code> or extends a ref timestamp (<code>hitStopUntilRef.current = Math.max(hitStopUntilRef.current, performance.now() + ms)</code>). The 60fps loop polls <code>isHitStopped()</code> synchronously without touching React state.</li>
</ul>
<p>Triggering those cues cleanly matters just as much as executing them cleanly. Earlier versions of Working With Duck polled React state snapshots at roughly 15Hz to detect impacts, which introduced both timing jitter and unnecessary effect re-runs. In <code>components/working-with-duck/fx-triggers.ts</code>, <code>emitDuckStepFx(prev, next, fx, reducedEffects)</code> diffs consecutive 60fps engine states directly inside the simulation step. It checks <code>resolveReducedEffectsPolicy({ reducedEffects }).reduced</code> at the top and returns immediately when reduced effects are active. Otherwise it fires exact shake, flash, hit-stop, burst, and callout cues on round outcomes (<code>failed</code>, <code>won</code>), chewed hazards, indoor puddles, and dog-park mud splashes on the exact frame the transition happens.</p>

<h2>Pinning caches, pools, and motion gates in automated tests</h2>
<p>Rendering optimizations decay fast when a later refactor adds a per-frame allocation or breaks a cache key. Six Vitest suites on <code>main</code> pin the caching, pooling, and calm-motion contracts in headless jsdom and Node runs:</p>
<ul>
  <li><code>__tests__/retro-labyrinth-fx-and-cache.test.tsx</code> verifies that desktop damage bumps trigger <code>useArcadeFx</code> shake and flash, confirms boss combat advances kinematics with zero per-frame React re-renders, and asserts that <code>FogCache.tileCanvas</code> and memoized <code>routeDots</code> are reused across unchanged frames.</li>
  <li><code>__tests__/for-better-or-bulk-canvas.test.ts</code> verifies that <code>VenueStaticCache</code> paints static base and station-label layers once and blits them on subsequent frames, rebuilds when DPR scale or the roses cart changes, falls back to direct drawing when offscreen 2D contexts are absent, and holds rain streaks, walk bob, and grill burn outlines steady under calm motion.</li>
  <li><code>__tests__/garmin-foley-and-bezel-cache.test.tsx</code> confirms offscreen bezel, scenery, and obstacle caches are reused across frames, verifies safe fallback when <code>ctx.drawImage</code> is absent, and checks that <code>reducedMotion</code> suppresses runner squash-and-stretch, impact particles, and stomp <code>hitStop</code>.</li>
  <li><code>__tests__/working-with-duck-offscreen-painters.test.ts</code> checks scale-keyed offscreen caching in Dog Park and Bathtub, <code>WeakMap</code> water gradient caching, zero OS emoji glyphs across all Dog Park states, distinct Canvas 2D paths for all 9 <code>drawParticles</code> shapes, reduced-motion thinning and scaling, and <code>emitDuckStepFx</code> suppression when <code>reducedEffects</code> is true.</li>
  <li><code>__tests__/clinical-chaos-conveyor-canvas.test.ts</code> checks compact-office backdrop and static player caching, deterministic floor particle spawning and recycling through the pool, and immediate suppression under reduced motion.</li>
  <li><code>__tests__/laser-loon-engine.test.ts</code> verifies that <code>createLaserLoonParticlePool</code>, <code>spawnPooledExplosionParticles</code>, and <code>updatePooledParticles</code> recycle objects in place without growing pool capacity or reallocating the active array across consecutive bursts.</li>
</ul>

<h2>Trade-offs I would keep</h2>
<p>None of these patterns are free. Offscreen bitmap caches trade GPU and RAM footprint for lower per-frame draw cost, and every cached surface introduces a dirty key you have to maintain by hand. Forget to include <code>exitLocked</code> in <code>FogCache</code> or <code>hasCar</code> in <code>VenueStaticCache</code>, and the canvas happily blits a stale room while the simulation moves on. Keeping caches local to each painter and testing their invalidation keys explicitly is the price of avoiding per-frame redraws.</p>
<p>Bounded FIFO pools carry a visual trade-off too. Under an extreme chain of simultaneous explosions, evicting the oldest active particle can clip a long-lived spark before its alpha reaches zero. I prefer that brief visual clip over an unbounded array growing during a frantic wave, and setting <code>maxCapacity</code> well above a single burst (360 in Laser Loon, 140 in Clinical Trial Chaos) keeps eviction rare during normal play. Similarly, skipping shake and flash below <code>768px</code> means phone players lose a little tactile punch, yet shaking a narrow mobile viewport makes small canvas text and touch targets harder to read.</p>
<p>The standards and browser references behind these choices are straightforward to check directly: <a href="https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas#pre-render_similar_primitives_or_repeating_objects_on_an_offscreen_canvas">MDN Optimizing canvas</a> for offscreen pre-rendering and layered blitting, <a href="https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas">MDN OffscreenCanvas</a> for DOM-decoupled 2D surfaces, and <a href="https://www.w3.org/TR/mediaqueries-5/#prefers-reduced-motion">W3C Media Queries Level 5 prefers-reduced-motion</a> for motion-reduction gating. Pairing those three primitives with bounded pools and headless Vitest guards keeps the arcade loops steady as new games land.</p>
`.trim(),
  },
  {
    id: "fallback-blog-31",
    slug: "protocol-lens-workers-and-revision-bound-win-ratio-specs",
    title:
      "From live USDM protocol checks to revision-bound win-ratio reporting plans",
    dek: "How Clinical Study Studio runs debounced USDM and CDISC CORE lens checks in a Web Worker and binds declarative win-ratio analysis specs to content-hashed protocol revisions for CDISC ARS reporting plans.",
    pillar: "clinical-data-engineering",
    tags: "clinical-data-engineering, cdisc, usdm, cdisc-ars, cdisc-core, ddf, win-ratio, web-workers, adam",
    published: true,
    reading_time_minutes: 8,
    hero_image_url: null,
    created_at: new Date("2026-12-17T23:30:00.000Z"),
    updated_at: new Date("2026-12-17T23:30:00.000Z"),
    body: `
<p>Protocol schedules and statistical analysis plans usually live in separate tools, and they drift apart the moment a study team edits a visit window or adjusts an endpoint hierarchy. A schedule editor might drop an epoch reference on a main timeline without noticing until batch conformance checks run days later. Meanwhile, a downstream reporting script might still execute a composite endpoint specification written against an older arm or endpoint list, returning numbers that look clean while silently answering the wrong study revision.</p>
<p>Earlier posts in this pillar covered <a href="/blog/the-engine-checks-the-standard-not-the-study">running batch CDISC CORE checks in CI</a> and <a href="/blog/an-export-is-a-claim-until-the-schema-agrees">validating exported artifacts against schemas</a>. Two recent commits on <code>main</code> close the loop inside Study Workspace so protocol authoring and reporting plan execution share one typed chain. Commit <code>ef428c3d</code> (PR #4355) added a debounced Web Worker validation host with ported CDISC CORE lens rules for USDM documents. Commit <code>94a36f28</code> (PR #4358) added <code>WorkspaceAnalysisSpec</code> with content-hashed staleness checks and a win-ratio adapter that turns declarative workspace specs into CDISC ARS reporting plans.</p>

<h2>Debounced USDM and lens checks in a shared validation host</h2>
<p>Running schema validation and rule checks on every keystroke inside a React component either stalls typing or lets slow async runs overwrite newer results when responses return out of order. I separated the message contract, the scheduling host, and the worker bootstrap into three small modules under <code>components/study-workspace/</code>.</p>
<p><code>components/study-workspace/validation-protocol.ts</code> defines protocol version 1 (<code>STUDY_VALIDATION_PROTOCOL_VERSION = 1</code>) and two command kinds: <code>validate</code> and <code>cancel</code>. Every <code>validate</code> command carries a monotonically increasing non-negative safe integer <code>sequenceId</code>, the working document payload, and an optional <code>debounceMs</code> override. Responses come back as <code>result</code>, <code>canceled</code>, or <code>error</code> with the matching <code>sequenceId</code>. Before the host touches any payload, <code>parseStudyValidationCommand</code> checks the protocol version, command kind, integer bounds on <code>sequenceId</code>, and finite non-negative bounds on <code>debounceMs</code>, returning <code>null</code> on malformed input.</p>
<p><code>components/study-workspace/validation-host.ts</code> implements <code>createStudyValidationHost</code>. By default it waits 200ms (<code>DEFAULT_VALIDATION_DEBOUNCE_MS = 200</code>) before calling <code>validateUsdmV4Document</code> and <code>runStudyLensRules</code>. When a newer command arrives while a timer is pending, the host clears the timer and emits a <code>canceled</code> response for the superseded <code>sequenceId</code>. If an older command arrives out of order with a <code>sequenceId</code> lower than <code>activeSequenceId</code>, the host drops it immediately with a <code>canceled</code> message. Because schema validation is async, the host also checks <code>disposed || activeSequenceId !== sequenceId</code> both before and after <code>await validateSchema(document)</code> so a slow run can never publish stale findings after a newer edit has already taken over:</p>

<pre><code class="language-typescript">const start = now();
try {
  const schemaIssues = await validateSchema(document);
  if (disposed || activeSequenceId !== sequenceId) {
    send({
      protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
      kind: "canceled",
      sequenceId,
    });
    return;
  }

  const lensFindings = runLens(document);
  const elapsedMs = Math.max(0, now() - start);

  send({
    protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
    kind: "result",
    sequenceId,
    schemaIssues,
    lensFindings,
    elapsedMs,
  });
} catch (error) {
  if (disposed || activeSequenceId !== sequenceId) {
    send({
      protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
      kind: "canceled",
      sequenceId,
    });
    return;
  }
  const message =
    error instanceof Error ? error.message : "Validation failed.";
  send({
    protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
    kind: "error",
    sequenceId,
    message,
  });
}</code></pre>

<p>The worker itself in <code>components/study-workspace/validation.worker.ts</code> is 22 lines. It creates one host wired to <code>self.postMessage</code> and forwards <code>onmessage</code> payloads straight into <code>host.receive(message.data)</code>. Because all debounce, cancellation, and error handling live inside <code>createStudyValidationHost</code>, a worker-less environment (Vitest or a restricted browser context) calls the exact same host function on the main thread with a callback instead of <code>postMessage</code>. Both execution paths keep identical semantics, and neither the host nor the worker imports any React component or client module that constructs the worker, avoiding circular chunk graphs in Webpack.</p>

<h2>Porting CDISC CORE DDF rules to browser lens checks</h2>
<p>The <a href="https://www.cdisc.org/core">CDISC CORE Open Rules</a> project publishes machine-executable conformance rules for CDISC Foundational Standards, including DDF and USDM. Full CORE runs in CI as a Python engine against exported packages, which is too slow for live feedback while editing a schedule of activities. To surface common structural defects as soon as an edit lands, <code>lib/study-workspace/internal/lens/index.ts</code> registers three ported DDF rules in <code>STUDY_LENS_RULES</code> and runs them in fixed order through <code>runStudyLensRules</code>:</p>
<ul>
  <li><code>DDF00006</code> (<code>CORE-000402</code>) in <code>lib/study-workspace/internal/lens/ddf00006.ts</code>: checks every <code>Timing</code> object across schedule timelines and flags any timing where <code>windowLabel</code>, <code>windowLower</code>, and <code>windowUpper</code> are only partially populated (one or two present instead of all three or none).</li>
  <li><code>DDF00007</code> (<code>CORE-000403</code>) in <code>lib/study-workspace/internal/lens/ddf00007.ts</code>: checks every <code>Timing</code> whose <code>type.code</code> is <code>C201358</code> (Fixed Reference) and flags cases where <code>relativeToScheduledInstanceId</code> is populated and differs from <code>relativeFromScheduledInstanceId</code>.</li>
  <li><code>DDF00080</code> (<code>CORE-000870</code>) in <code>lib/study-workspace/internal/lens/ddf00080.ts</code>: checks every <code>ScheduledActivityInstance</code> inside a timeline with <code>mainTimeline: true</code> and flags instances whose <code>epochId</code> is missing or empty.</li>
</ul>
<p>Each rule emits the canonical CDISC CORE message string, rule ID, CORE ID, severity, JSON path, entity ID, and entity type. The 604-line test suite in <code>__tests__/study-workspace-lens.test.ts</code> verifies all three canonical messages, confirms that <code>DEMO_301_USDM</code> produces zero lens findings, checks malformed or null document inputs without throwing, and exercises the 200ms debounce and <code>sequenceId</code> cancellation paths in <code>createStudyValidationHost</code>.</p>

<h2>Declarative analysis specs and content-hashed staleness</h2>
<p>Live protocol checks keep the USDM document structurally sound, yet statistical reporting still needs an explicit contract connecting study endpoints to analysis execution. The <a href="https://www.cdisc.org/standards/foundational/analysis-results-standard">CDISC Analysis Results Standard</a> defines machine-readable analysis metadata so reporting events, groupings, and methods can be described once and executed consistently. For hierarchical composite endpoints, the <a href="https://www.fda.gov/regulatory-information/search-fda-guidance-documents/multiple-endpoints-clinical-trials">FDA Multiple Endpoints in Clinical Trials guidance</a> (docket FDA-2016-D-4460) emphasizes pre-specifying component ordering, clinical importance, and interpretation rules so multi-component outcomes stay transparent.</p>
<p>In <code>lib/study-workspace/internal/analysis-spec.ts</code>, a win-ratio specification is stored inside the workspace as a <code>WorkspaceAnalysisSpec</code> and checked against the selected USDM study version and design by <code>resolveWorkspaceAnalysisSpec</code>. Incomplete or broken specs stay editable in <code>draft</code> status with structured findings and never execute until every check passes. A spec reaches <code>ready</code> status only when every reference and statistical option passes:</p>
<ul>
  <li>Design and USDM references: <code>studyVersionId</code> and <code>studyDesignId</code> must match the active workspace selection; <code>objectiveId</code>, <code>endpointId</code> (belonging to that objective), optional <code>estimandId</code>, <code>analysisSetId</code>, and distinct treatment and control arm IDs must all exist on the selected design.</li>
  <li>Component hierarchy and strata: at least one component with a unique ID, unique <code>ADHCE</code> <code>paramcd</code>, valid endpoint reference, finite non-negative tie margin, and measurement unit; stratification factors must exist on the design and match the weighting mode (<code>unstratified</code> forbids strata, while <code>mantel-haenszel</code> and <code>equal</code> require at least one).</li>
  <li>Explicit inference options: every runnable spec must state <code>alpha</code> strictly in <code>(0, 1)</code>, <code>sided</code> (<code>two-sided</code> or <code>one-sided</code>), <code>winRatioVariance</code> (<code>restricted</code> or <code>unrestricted</code>, with <code>unrestricted</code> allowed only for unstratified analyses), and <code>missingOutcomePolicy</code> set to <code>tie-at-component</code>.</li>
</ul>
<p>When <code>resolveWorkspaceAnalysisSpec</code> returns <code>ready</code>, it hashes the canonical JSON of the spec via <code>computeWorkspaceAnalysisSpecDigest</code> (backed by <code>usdmContentHash</code>) and bundles the digest with the workspace source hash, USDM revision hash, and payload hash. Before running or exporting results, callers create a detached binding with <code>bindWorkspaceAnalysisEvidence</code> and later verify it against the current workspace with <code>checkWorkspaceAnalysisEvidence</code>:</p>

<pre><code class="language-typescript">export function checkWorkspaceAnalysisEvidence(
  workspace: StudyWorkspace,
  binding: WorkspaceAnalysisEvidenceBinding
): WorkspaceAnalysisEvidenceStatus {
  const reasons: WorkspaceAnalysisStaleReason[] = [];
  if (binding.sourceSha256 !== workspace.source.sha256) {
    reasons.push("different-source");
  }
  if (
    binding.studyVersionId !== workspace.selection.studyVersionId ||
    binding.studyDesignId !== workspace.selection.studyDesignId
  ) {
    reasons.push("different-design");
  }
  if (binding.usdmSha256 !== workspace.revision.sha256) {
    reasons.push("study-changed");
  }
  const spec = workspace.analyses.find(
    (item) => item.id === binding.analysisId
  );
  if (!spec) {
    reasons.push("analysis-removed");
  } else if (!reasons.includes("different-design")) {
    const resolved = resolveWorkspaceAnalysisSpec(
      workspace,
      binding.analysisId
    );
    if (resolved.status !== "ready") {
      reasons.push("analysis-not-ready");
    } else if (
      resolved.specSha256 !== binding.specSha256 ||
      resolved.spec.kind !== binding.kind ||
      resolved.spec.schemaVersion !== binding.schemaVersion ||
      resolved.spec.methodVersion !== binding.methodVersion
    ) {
      reasons.push("spec-changed");
    }
  }
  if (reasons.length > 0) {
    return { status: "stale", reasons };
  }
  return binding.workspaceRevisionId === workspace.revision.id &amp;&amp;
    binding.payloadSha256 === workspace.revision.payloadSha256
    ? { status: "current" }
    : { status: "provenance-changed" };
}</code></pre>

<p>Editing an endpoint, changing a tie margin, or reordering two components flips <code>usdmSha256</code> or <code>specSha256</code> and marks the evidence <code>stale</code> with explicit reason codes. When an unrelated workspace payload field changes while the source, design, USDM revision, and spec digest stay identical, the check returns <code>provenance-changed</code> so callers can keep valid statistics.</p>

<h2>Adapting workspace win-ratio specs into CDISC ARS reporting plans</h2>
<p>Downstream in <code>lib/study-data/internal/tlf/plan.ts</code>, the reporting engine consumes resolved workspace specs without hardcoding study-specific hierarchies. <code>validateWorkspaceWinRatioSpecs</code> checks each <code>WorkspaceWinRatioExecutionSpec</code> against the study definition and, when datasets are present, confirms that the ADaM <code>ADHCE</code> dataset exists and contains every requested <code>PARAMCD</code>. It also verifies that <code>comparison.groupingId</code> maps to <code>TRT01P</code> or <code>TRT01A</code>, that both arms exist in the study definition, and that stratification variables match the design randomization strata.</p>
<p>Once validated, <code>adaptWorkspaceWinRatioSpecs</code> turns the declarative specs into CDISC ARS structures: grouping factors for treatment arms, hierarchy components, and strata; data subsets; per-analysis specs; table entries; and analysis method descriptions carrying the exact <code>alpha</code>, sidedness, variance estimator, and missing-outcome rule. When multiple win-ratio specs share an identical component hierarchy or stratum definition, the adapter reuses one shared grouping definition across those analyses. Inside <code>buildReportingPlan</code>, passing <code>options.winRatioSpecs</code> runs <code>validateWorkspaceWinRatioSpecs</code> (throwing a <code>RangeError</code> on any finding) and plugs the adapted ARS output directly into the reporting plan in place of the legacy fallback comparison.</p>
<p>The 728-line test suite in <code>__tests__/study-data-win-ratio-workspace.test.ts</code> checks this path end to end on both <code>DEMO-301</code> (four components ending with continuous Week 12 SBP change and a 5 mmHg tie margin) and <code>TAVR-SAVR</code> (death, disabling stroke, valve-related or heart-failure rehospitalisation, and 1-year VSFS overall summary change with a 5-point tie margin). It verifies numerical parity with the existing fixtures, reversed arm comparisons, reordered component hierarchies, tie-margin equality, missing outcomes, forwarded inference options, ARS separation, and deterministic replay across runs.</p>

<h2>Trade-offs and boundaries</h2>
<p>Splitting live browser checks from batch CI conformance is a deliberate boundary. The three ported DDF rules in <code>STUDY_LENS_RULES</code> catch the schedule defects an author is most likely to introduce while editing timings and timelines, and they run in milliseconds in a worker. They do not replace the full CDISC CORE engine in CI, which still checks the complete exported dataset and study metadata against the broader rule catalog.</p>
<p>Requiring explicit inference options on every <code>WorkspaceAnalysisSpec</code> also adds friction when drafting a new analysis. A spec with <code>alpha: null</code> or an unset variance mode stays blocked in <code>draft</code> until an engineer fills it in, which is slower than silently defaulting to two-sided 0.05 restricted variance. I prefer that friction because a declarative reporting spec should put every statistical assumption on the record. Hidden defaults inside an adapter are hard to audit later. Likewise, detached evidence bindings only protect against drift when callers check <code>checkWorkspaceAnalysisEvidence</code> before rendering or exporting results. Keeping both the worker lens host and the content-hashed analysis spec on the same USDM workspace links authoring and reporting: protocol edits get checked as they happen, and any reporting output tied to an older revision flags itself as stale before anyone exports the table.</p>
`.trim(),
  },
  {
    id: "fallback-blog-30",
    slug: "bounding-github-actions-runner-budgets-for-coding-agents",
    title: "Bounding GitHub Actions runner budgets for coding agents",
    dek: "How I bound GitHub Actions runner usage across 16 workflows using event-aware concurrency groups, zero-runner closed-PR cancellers, a fail-closed merge gate, CodeQL Advanced Setup, and Vitest policy tests.",
    pillar: "agent-first-dx",
    tags: "agents, ci, github-actions, concurrency, codeql, vitest, runner-budget, developer-experience",
    published: true,
    reading_time_minutes: 9,
    hero_image_url: null,
    created_at: new Date("2026-12-17T23:00:00.000Z"),
    updated_at: new Date("2026-12-17T23:00:00.000Z"),
    body: `
<p>On 2026-09-13, fourteen merges to <code>main</code> in one active day exhausted this repository's private GitHub Actions allowance. At the time, <code>.github/workflows/ci.yml</code> set <code>cancel-in-progress</code> only for pull requests, so consecutive pushes to <code>main</code> queued fourteen full runs back to back against a 2,000-minute monthly budget. Two weeks later, on 2026-09-29, 32 of the 45 queued or running workflow runs belonged to pull requests that were already closed or merged.</p>
<p>The repository became public on 2026-09-23, which made standard hosted-runner minutes free, yet unbounded workflows still hurt. Stale runs clog the shared concurrency pool, stretch pull request turnaround times, and leave coding agents waiting behind jobs for commits nobody cares about anymore. Earlier posts in this pillar covered <a href="/blog/what-agent-first-tooling-actually-requires">wiring repository conventions into executable checks</a>, <a href="/blog/four-lanes-one-merge-slot">serializing merges across parallel agent lanes</a>, and <a href="/blog/supply-chain-ci-for-coding-agents">supply-chain CI controls</a>. On 2026-12-17, seven pull requests on <code>main</code> closed the remaining runner-budget leaks: commits <code>25250668</code> (#4372), <code>be3f74bd</code> (#4373), <code>2bf8dd46</code> (#4374), <code>d8104a40</code> (#4375), <code>26cd913e</code> (#4378), <code>bbcfc18b</code> (#4379), and <code>2ed80ca9</code> (#4380).</p>

<h2>Concurrency group algebra across four triggers</h2>
<p>GitHub Actions allows at most one running job and one pending job per concurrency group, as described in the <a href="https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency">GitHub Docs guide to workflow concurrency</a>. Picking the wrong group string either lets stale runs pile up or makes unrelated events cancel each other.</p>
<p>In <code>.github/workflows/ci.yml</code>, three separate event bugs had to be untangled:</p>
<ul>
  <li>Label churn: <code>pull_request.types</code> previously included <code>labeled</code>, so adding a triage label could interrupt an in-flight pull request run or spawn a skipped run. Commit <code>25250668</code> (#4372) reduced the list to <code>[opened, synchronize, reopened, ready_for_review]</code>.</li>
  <li>Accumulating <code>main</code> pushes: disabling <code>cancel-in-progress</code> on <code>push: main</code> meant every rapid merge ran to completion even after a newer commit landed. Commit <code>25250668</code> (#4372) restored unconditional <code>cancel-in-progress: true</code> because only the newest commit on <code>main</code> matters and the workflow writes commit-keyed and content-keyed caches.</li>
  <li>Manual dispatches colliding with <code>main</code>: a <code>workflow_dispatch</code> run targeting <code>main</code> (such as the 70-minute <code>cross-device-matrix</code> job) resolves <code>github.ref</code> to <code>refs/heads/main</code>. Sharing the <code>main</code> group meant a manual run cancelled an active <code>push: main</code> run, and the next merge cancelled the manual run. Commit <code>26cd913e</code> (#4378) routed <code>workflow_dispatch</code> into its own per-run group using <code>github.run_id</code>.</li>
</ul>

<pre><code class="language-yaml">on:
  push:
    branches: ["main"]
  pull_request:
    branches: ["main"]
    types: [opened, synchronize, reopened, ready_for_review]
  workflow_dispatch:
    inputs:
      cross_device_matrix:
        description: "Run the full four-device Playwright matrix on demand"
        type: boolean
        default: false

concurrency:
  group: \${{ github.event_name == 'workflow_dispatch' &amp;&amp; format('ci-{0}-dispatch-{1}', github.workflow, github.run_id) || format('ci-{0}-{1}', github.workflow, github.event.pull_request.number || github.ref) }}
  cancel-in-progress: true</code></pre>

<p>Scheduled workflows have a different collision hazard when one YAML file holds multiple cron expressions. <code>.github/workflows/scheduled-security-audit.yml</code> runs a daily vulnerability audit at <code>0 6 * * *</code> and a monthly npm override re-audit on the 3rd at <code>17 6 3 * *</code>. If both crons share a group keyed only on <code>github.ref</code>, the 06:17 monthly run cancels a slow 06:00 daily run on the 3rd of the month. Commit <code>2ed80ca9</code> (#4380) keyed the group by schedule expression and event name:</p>

<pre><code class="language-yaml">concurrency:
  group: scheduled-security-audit-\${{ github.event.schedule || github.event_name }}-\${{ github.ref }}
  cancel-in-progress: true</code></pre>

<p>With that key, a second daily run supersedes a stuck daily run, a monthly run stays isolated from the daily run, and a manual <code>workflow_dispatch</code> stays isolated from both crons.</p>

<h2>Zero-runner closed-PR cancellation workflows</h2>
<p>A workflow's concurrency group cancels an older run when a newer commit arrives on the same pull request, yet closing or merging a pull request does not fire <code>synchronize</code>. Left alone, the pull request's Playwright shards, CodeQL matrix, and CDISC CORE checks keep burning runners after the branch is dead.</p>
<p>The fix takes advantage of when GitHub evaluates workflow-level <code>concurrency</code>: cancellation happens as soon as the run is created, before any job requests a runner. By creating a companion workflow triggered on <code>pull_request: types: [closed]</code> that joins the exact same concurrency group with <code>cancel-in-progress: true</code>, <code>permissions: {}</code>, and a single job gated with <code>if: false</code>, the companion cancels the stale run and finishes as skipped with zero runner minutes consumed:</p>

<pre><code class="language-yaml">name: Cancel Closed PR Study Data CORE

on:
  pull_request:
    types: [closed]

concurrency:
  group: study-data-core-\${{ github.event.pull_request.number }}
  cancel-in-progress: true

permissions: {}

jobs:
  cancel-superseded-study-data-core:
    name: Cancel Study Data CORE for closed PR
    if: false
    runs-on: ubuntu-slim
    timeout-minutes: 1
    steps:
      - name: Report
        run: echo "Skipped by design; the concurrency group above does the cancelling."</code></pre>

<p>Three heavy workflows now have matching zero-runner cancellers:</p>
<ul>
  <li><code>.github/workflows/cancel-closed-pr-ci.yml</code> targets <code>branches: ["main"]</code> and joins <code>ci-CI Pipeline-\${{ github.event.pull_request.number }}</code>.</li>
  <li><code>.github/workflows/cancel-closed-pr-codeql.yml</code> (commit <code>be3f74bd</code>, #4373) targets <code>branches: ["main"]</code> and joins <code>codeql-CodeQL-\${{ github.event.pull_request.number }}</code>.</li>
  <li><code>.github/workflows/cancel-closed-pr-study-data-core.yml</code> (commit <code>d8104a40</code>, #4375) omits the branch filter to match <code>study-data-core.yml</code> and joins <code>study-data-core-\${{ github.event.pull_request.number }}</code> on <code>ubuntu-slim</code>.</li>
</ul>
<p>Because the canceller relies on an exact string match with the target workflow's <code>name:</code> and <code>concurrency.group</code>, a silent rename would break cleanup. <code>__tests__/ci-cancel-closed-pr.test.ts</code> parses each pair of workflow files and asserts that the group templates match, <code>cancel-in-progress: true</code> is set, <code>permissions: {}</code> holds zero scopes, and the canceller declares exactly one job skipped with <code>if: false</code>.</p>

<h2>Fail-closed merge-gate and the skip-is-a-pass hazard</h2>
<p>Aggressive cancellation interacts subtly with required status checks. In this repository, branch ruleset <code>main v2</code> requires a single summary check from <code>ci.yml</code>: <code>Merge Gate (Required Checks Summary)</code>, backed by the <code>merge-gate</code> job. As documented in <code>docs/how-to/monitor-github-actions-minutes.md</code>, requiring conditional browser jobs directly does not work because GitHub treats a <code>skipped</code> conclusion as satisfied when evaluating required status checks.</p>
<p>That skip-is-a-pass behavior also ruled out an earlier event carve-out on <code>merge-gate</code> itself (<code>if: always() &amp;&amp; github.event_name != 'workflow_dispatch'</code>). If <code>merge-gate</code> skips on an unsupported trigger, it posts a <code>skipped</code> conclusion, which satisfies a required-check rule in any head-commit evaluation path. Instead, <code>merge-gate</code> runs <code>node scripts/ci-run-policy.mjs --merge-gate</code> with no event carve-out and fails closed on any event other than <code>pull_request</code> and <code>push</code>.</p>
<p>Using bare <code>if: always()</code> had one remaining cost: when a newer commit or a closed-PR canceller cancelled an in-flight workflow run, <code>always()</code> still scheduled <code>merge-gate</code> on a fresh runner just to report failure for a superseded commit. Following the <a href="https://docs.github.com/en/actions/reference/workflows-and-actions/expressions">GitHub Docs expressions reference</a>, commit <code>bbcfc18b</code> (#4379) changed the condition to <code>always() &amp;&amp; !cancelled()</code>:</p>

<pre><code class="language-yaml">  merge-gate:
    name: Merge Gate (Required Checks Summary)
    needs:
      [
        changes,
        docs-gate,
        static-gate,
        unit-gate,
        unit-coverage,
        mutation-gate,
        security-gate,
        build,
        heavy-gate,
        bench-gate,
        heavy-gate-report,
        device-gate,
      ]
    if: \${{ always() &amp;&amp; !cancelled() }}
    runs-on: ubuntu-slim
    timeout-minutes: 5
    permissions:
      contents: read</code></pre>

<p>If <code>static-gate</code> or a Playwright shard fails, the workflow run is not cancelled, so <code>always() &amp;&amp; !cancelled()</code> evaluates to <code>true</code> and <code>merge-gate</code> runs and fails closed. If the workflow run itself is cancelled by a superseding push or a closed pull request, <code>!cancelled()</code> evaluates to <code>false</code> and <code>merge-gate</code> exits without allocating a runner.</p>

<h2>Migrating CodeQL from Default Setup to Advanced Setup</h2>
<p>GitHub's CodeQL Default Setup (<code>dynamic/github-code-scanning/codeql</code>) lives outside the repository. That convenience comes with three blind spots for runner budgets: you cannot attach a YAML <code>concurrency</code> group, you cannot skip docs-only pull requests with <code>paths-ignore</code>, and you cannot pair it with a closed-PR canceller.</p>
<p>Commit <code>be3f74bd</code> (#4373) replaced Default Setup with an explicit Advanced Setup workflow at <code>.github/workflows/codeql.yml</code>, following the <a href="https://docs.github.com/en/code-security/how-tos/find-and-fix-code-vulnerabilities/configure-code-scanning/configuring-advanced-setup-for-code-scanning">GitHub Docs guide to CodeQL Advanced Setup</a>:</p>

<pre><code class="language-yaml">on:
  push:
    branches: ["main"]
  pull_request:
    branches: ["main"]
    paths-ignore:
      - "docs/**"
      - "adr/**"
      - "**/*.md"
      - ".github/ISSUE_TEMPLATE/**"
      - ".agents/**"
      - ".claude/**"
  schedule:
    - cron: "27 4 * * 1"
  workflow_dispatch:

concurrency:
  group: codeql-\${{ github.workflow }}-\${{ github.event.pull_request.number || github.ref }}
  cancel-in-progress: true

permissions: {}

jobs:
  analyze:
    name: Analyze (\${{ matrix.language }})
    runs-on: ubuntu-latest
    timeout-minutes: 45
    permissions:
      actions: read
      contents: read
      security-events: write
    strategy:
      fail-fast: false
      matrix:
        language:
          - javascript-typescript
          - actions
    steps:
      - name: Checkout repository
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - name: Initialize CodeQL
        uses: github/codeql-action/init@536ab0cf61cdc964bbc218ac93b5274e7c297b2c # v4.39.7
        with:
          languages: \${{ matrix.language }}
          build-mode: none
      - name: Perform CodeQL Analysis
        uses: github/codeql-action/analyze@536ab0cf61cdc964bbc218ac93b5274e7c297b2c # v4.39.7
        with:
          category: "/language:\${{ matrix.language }}"</code></pre>

<p>Using <code>build-mode: none</code> skips a redundant application build during static analysis for <code>javascript-typescript</code> and <code>actions</code>. Bounding the job with <code>timeout-minutes: 45</code> caps any stalled database extraction, <code>paths-ignore</code> keeps documentation and skill edits off the analysis queue, and the workflow concurrency group lets <code>cancel-closed-pr-codeql.yml</code> cancel stale PR scans immediately.</p>
<p>There is one operational guardrail that lives outside git, recorded in <code>docs/how-to/monitor-github-actions-minutes.md</code>: CodeQL Default Setup must stay disabled under repository Code Scanning settings before <code>codeql.yml</code> runs on <code>main</code>. If Default Setup and Advanced Setup run together, GitHub Code Scanning rejects the duplicate SARIF upload.</p>

<h2>Enforcing concurrency and timeout-minutes across all 16 workflows</h2>
<p>According to the <a href="https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax">GitHub Actions workflow syntax reference</a>, any job that omits <code>timeout-minutes</code> inherits the default cap of 360 minutes. One hung test or stalled network call on a single job can hold a runner for six hours.</p>
<p>Writing timeout bounds into <code>ci.yml</code> alone leaves the other fifteen workflows unprotected whenever a coding agent adds a new scheduled check or maintenance script. Commit <code>2bf8dd46</code> (#4374) extended <code>__tests__/ci-execution-policy.test.ts</code> so Vitest checks every <code>.yml</code> file under <code>.github/workflows/</code> on every pull request:</p>

<pre><code class="language-typescript">it("declares a positive timeout-minutes on every non-reusable job across all workflow files", () =&gt; {
  expect(workflowFiles.length).toBeGreaterThanOrEqual(13);
  for (const file of workflowFiles) {
    const text = fs.readFileSync(path.join(workflowsDir, file), "utf8");
    const { jobsSectionStart: sectionStart, jobs } = parseWorkflowJobs(text);
    expect(sectionStart, \`\${file} missing jobs: section\`).toBeGreaterThan(-1);
    expect(jobs.length, \`\${file} has no jobs\`).toBeGreaterThan(0);

    for (const { name, block } of jobs) {
      if (field(block, "uses")) {
        continue;
      }
      const rawTimeout = field(block, "timeout-minutes");
      const cleaned = rawTimeout?.replace(/\\s*#.*\$/, "").trim();
      const value = Number(cleaned);
      expect(
        Number.isFinite(value) &amp;&amp; value &gt; 0,
        \`\${file}:\${name} must declare a positive numeric timeout-minutes\`
      ).toBe(true);
    }
  }
});</code></pre>

<p>The same file asserts three companion invariants: <code>merge-gate</code> must carry <code>if: \${{ always() &amp;&amp; !cancelled() }}</code>, <code>ci.yml</code> must set <code>cancel-in-progress: true</code> with the per-run <code>dispatch-&lt;run_id&gt;</code> isolation expression, and all 16 workflow files under <code>.github/workflows/</code> must declare a <code>concurrency:</code> block with an explicit <code>group:</code>.</p>

<h2>Trade-offs and operational limits</h2>
<p>None of this is free to maintain. Splitting cancellation across companion workflows means every new heavy pull-request workflow needs a matching closed-PR canceller and a test entry in <code>__tests__/ci-cancel-closed-pr.test.ts</code>, or renaming a workflow's <code>name:</code> field will silently break cancellation. Moving CodeQL into git gives us concurrency and path filters, while adding a repository setting dependency (keeping Default Setup off) that a unit test cannot read offline.</p>
<p>The timeout bounds themselves (from 1 minute on cancellers and 5 minutes on <code>merge-gate</code> up to 45 minutes on CodeQL and <code>device-gate</code> shards) are upper bounds, not measured runtimes. They stop a hung process from burning six hours, and they still need periodic review against actual run durations so the caps stay tight without causing false timeouts. Even with those caveats, turning concurrency algebra, closed-PR cleanup, and timeout bounds into Vitest assertions means a coding agent cannot open a pull request with an unbounded job or an unguarded merge gate without tripping a local test in seconds.</p>
`.trim(),
  },
  {
    id: "fallback-blog-29",
    slug: "trusted-types-static-csp-and-boundary-guards-in-nextjs",
    title:
      "Enforcing Trusted Types and static CSP in Next.js without breaking caching",
    dek: "How I enforce browser-checked DOM sinks with a static Content Security Policy in Next.js, close production Trusted Types violations without per-request nonces, and pair sink enforcement with URL and HTML boundary guards.",
    pillar: "formal-verification",
    tags: "trusted-types, csp, nextjs, security, formal-verification, dom-xss, owasp",
    published: true,
    reading_time_minutes: 9,
    hero_image_url: null,
    created_at: new Date("2026-12-17T22:00:00.000Z"),
    updated_at: new Date("2026-12-17T22:00:00.000Z"),
    body: `
<p>TypeScript stops a number from slipping into a function that expects a string. Once a string reaches a browser DOM sink like <code>innerHTML</code>, <code>DOMParser.parseFromString</code>, or <code>new Worker(...)</code>, the compiler is long gone and the browser happily parses whatever markup or script URL arrived at runtime. Most teams treat DOM XSS as a code-review habit and hope every contributor remembers to sanitize before writing to a sink. I wanted the browser to enforce that boundary as a runtime type invariant.</p>
<p>On this site, that invariant now runs in production across three layers: a static Content Security Policy that turns on Trusted Types without per-request nonces, four named first-party Trusted Types policies registered at client startup, and upstream URL and HTML escaping guards that reject bad inputs long before they reach a sink. All of it lives on <code>main</code> across commits <code>19cf2be3</code> (#4347), <code>24a8f7e4</code> (#4346), and <code>361733a5</code> (#4250).</p>

<h2>Static CSP without per-request nonces</h2>
<p>The standard textbook advice for Next.js CSP is to generate a fresh nonce per request in middleware, pass it to the root layout via request headers, and lock down <code>script-src</code> with <code>'strict-dynamic'</code>. I tried that pattern earlier and hit the exact cost Next.js warns about: reading request headers in the root layout opts every page out of static generation and ISR, turning cached pages into on-demand serverless renders on every view (#1900).</p>
<p>Instead, <code>buildContentSecurityPolicy</code> in <code>lib/security-headers.ts</code> produces an identical policy string for every request, and <code>securityHeaderRules</code> wires it into <code>next.config.ts</code> so static and ISR pages carry the headers directly from the edge without invoking a function:</p>
<pre><code class="language-ts">export function buildContentSecurityPolicy(
  admin: boolean,
  wasm = false
): string {
  const scriptSrc = [
    "'self'",
    "'unsafe-inline'",
    ...(wasm ? ["'wasm-unsafe-eval'"] : []),
    "https://va.vercel-scripts.com",
  ];
  // ...
  return (
    [
      "default-src 'self'",
      \`script-src \${scriptSrc.join(" ")}\`,
      // ...
      "object-src 'none'",
      "base-uri 'self'",
      \`form-action \${formAction.join(" ")}\`,
      "frame-ancestors 'none'",
      "require-trusted-types-for 'script'",
      \`trusted-types \${TRUSTED_TYPES_ALLOWLIST.join(" ")}\`,
    ].join("; ") + ";"
  );
}</code></pre>
<p>Without nonces, Next.js inline bootstrap scripts require <code>'unsafe-inline'</code> in <code>script-src</code>, while external script origins stay restricted to <code>'self'</code> and <code>https://va.vercel-scripts.com</code>. That trade-off is deliberate: static caching stays intact, and DOM injection sinks are locked down by the two directives at the bottom of the header, following <a href="https://www.w3.org/TR/CSP3/">W3C Content Security Policy Level 3</a> and the <a href="https://w3c.github.io/trusted-types/dist/spec/">W3C Trusted Types specification</a>.</p>
<p>Route scoping stays narrow by ordering rules from catch-all to specific inside <code>securityHeaderRules()</code>:</p>
<ul>
  <li><code>/:path*</code> receives the public policy with no Clerk origins and no WebAssembly compilation allowance.</li>
  <li><code>WASM_POLICY_SOURCES</code> adds <code>'wasm-unsafe-eval'</code> only on <code>/platform/sql</code> and its DuckDB worker asset (<code>/_next/static/media/:file(duckdb-browser-eh\\.worker\\.[^/]+\\.js)</code>), because browsers have disagreed on whether a dedicated worker inherits the page policy or its own script response policy. JavaScript <code>'unsafe-eval'</code> stays refused everywhere.</li>
  <li><code>/admin/:path*</code> and <code>/api/admin/:path*</code> come last and add the single Clerk hostname decoded from <code>NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY</code>, plus Cloudflare challenge and Clerk telemetry hosts needed for sign-in. Public visitor routes never widen their CSP for admin authentication.</li>
</ul>
<p>Both <a href="https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/require-trusted-types-for">MDN's <code>require-trusted-types-for</code> reference</a> and <a href="https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/trusted-types">MDN's <code>trusted-types</code> reference</a> note that enforcing Trusted Types requires pairing the sink restriction with an explicit policy allowlist. Sharing <code>TRUSTED_TYPES_ALLOWLIST</code> directly between <code>lib/trusted-types.ts</code> and <code>lib/security-headers.ts</code> keeps the header and the client code from drifting apart.</p>

<h2>Client bootstrap and the four first-party policies</h2>
<p>When a browser enforces <code>require-trusted-types-for 'script'</code>, every assignment to an HTML, script, or script-URL sink must pass a typed object created by a registered policy from <a href="https://developer.mozilla.org/en-US/docs/Web/API/Trusted_Types_API">the Trusted Types API</a>. If any third-party script or framework helper writes a raw string before a <code>default</code> policy exists, the browser throws a <code>TypeError</code> immediately.</p>
<p>To win that race, <code>instrumentation-client.ts</code> calls <code>initTrustedTypes()</code> at root client startup before Sentry or route components initialize:</p>
<pre><code class="language-ts">import { initTrustedTypes } from "@/lib/trusted-types";

if (typeof window !== "undefined") {
  initTrustedTypes();
}</code></pre>
<p><code>lib/trusted-types.ts</code> has zero runtime imports so bootstrapping it at the root never pulls extra modules into the initial layout bundle. It defines four named first-party policies in <code>TRUSTED_TYPES_POLICY_NAMES</code> and exports the seven-entry <code>TRUSTED_TYPES_ALLOWLIST</code>:</p>
<ul>
  <li><code>default</code> is a fail-closed fallback registered once during startup. Its <code>createScriptURL</code> handler allows only same-origin paths under <code>/_next/static/</code>, <code>/_vercel/insights/</code>, <code>/_vercel/speed-insights/</code>, exact <code>/sw.js</code>, and <code>https://va.vercel-scripts.com/v1/*</code>. Its <code>createScript</code> handler allows only the empty string and <code>"return this"</code> feature-detection probes. Its <code>createHTML</code> handler rejects any string containing <code>&lt;</code>, with one exact exception for React DOM's inert <code>&lt;script&gt;&lt;/script&gt;</code> literal used when mounting JSON-LD script nodes during client navigation.</li>
  <li><code>portfolio-html</code> wraps already-sanitized HTML through <code>createTrustedHTML()</code> for first-party <code>dangerouslySetInnerHTML</code> and <code>DOMParser.parseFromString</code> sinks in <code>components/RichNarrative.tsx</code>, <code>components/study-data/ReviewerGuidePanel.tsx</code>, and <code>components/ui/FAQAccordion.tsx</code>.</li>
  <li><code>portfolio-mermaid</code> wraps Mermaid diagram output through <code>createTrustedMermaidSvg()</code> in <code>components/MermaidDiagram.tsx</code>, requiring an <code>&lt;svg</code> root and throwing a <code>TypeError</code> on any <code>&lt;script</code> tag or <code>javascript:</code> URI.</li>
  <li><code>portfolio-script-url</code> validates same-origin HTTP(S) paths through <code>createTrustedScriptURL()</code> and <code>createTrustedWorker()</code> for Service Worker registration in <code>components/providers/SerwistRegister.tsx</code> and DuckDB worker creation in <code>components/platform/sql/sql-engine.ts</code>.</li>
</ul>
<p>Three more entries complete the seven-item <code>TRUSTED_TYPES_ALLOWLIST</code>: <code>nextjs#bundler</code> for Next.js webpack chunk and bundled module-worker loading, <code>dompurify</code> for <code>isomorphic-dompurify</code>'s internal sanitization policy, and <code>'allow-duplicates'</code> so policy registration stays idempotent across chunk boundaries and hot module replacement.</p>
<p>Browsers without <code>window.trustedTypes</code> (such as Firefox and older Safari releases) do not get a free pass. <code>createTrustedScriptURL()</code> and <code>createTrustedMermaidSvg()</code> still run the exact same URL and SVG validation functions and return plain strings, so cross-origin worker URLs and script-bearing SVGs fail closed across every engine.</p>

<h2>Production rollout and closing the violation inventory</h2>
<p>Turning on enforcement blind in a Next.js app with third-party analytics, Mermaid diagrams, and a Service Worker is a good way to break navigation for real visitors. I ran a report-only window first, collected browser violation reports in Sentry, and recorded the full inventory in <code>SECURITY.md</code> before flipping to enforced mode on 2026-12-15 (closing the 7-day review window originally targeted for 2026-12-07).</p>
<p>Two production violation groups showed up during that inventory:</p>
<ul>
  <li><code>PORTFOLIO-E</code> flagged <code>require-trusted-types-for</code> violations on raw string sink assignments. Registering the fail-closed <code>default</code> policy at root startup covered <code>@vercel/analytics/next</code>, <code>@vercel/speed-insights/next</code>, <code>/_next/static/*</code>, <code>/sw.js</code>, and benign feature probes. First-party sinks moved onto <code>portfolio-script-url</code>, <code>portfolio-html</code>, and <code>portfolio-mermaid</code>, and unnecessary <code>innerHTML = ""</code> clears were replaced with <code>replaceChildren()</code>.</li>
  <li><code>PORTFOLIO-F</code> flagged <code>trusted-types</code> allowlist rejections when <code>isomorphic-dompurify</code> created its <code>dompurify</code> policy at runtime. Adding <code>dompurify</code> to <code>TRUSTED_TYPES_ALLOWLIST</code> closed that group cleanly.</li>
</ul>
<p>One Mobile Safari violation stays intentionally excluded from the allowlist: browser-injected <code>decodeHTMLEntitiesPolicy</code> events. Allowlisting an internal browser-specific policy name that first-party code never creates would widen the policy surface for no application benefit.</p>
<p>Once both groups were closed and verified on 2026-12-15, I retired the temporary <code>Content-Security-Policy-Report-Only</code> and <code>Reporting-Endpoints</code> headers completely. Leaving a permanent CSP report endpoint pointed at Sentry would burn free-tier event quota on browser extensions and crawler noise (ADR 0036). Enforced headers protect the browser directly without paying an ongoing telemetry tax.</p>

<h2>Upstream URL and HTML boundary guards</h2>
<p>Trusted Types narrows the set of places where raw strings can become executable DOM, while the <a href="https://cheatsheetseries.owasp.org/cheatsheets/DOM_based_XSS_Prevention_Cheat_Sheet.html">OWASP DOM based XSS Prevention Cheat Sheet</a> is clear that defense in depth still starts at the input boundary. Not every dangerous value hits a Trusted Types sink: an <code>&lt;a href="javascript:..."&gt;</code> attribute or an unescaped attribute swap can still cause trouble before a sink policy ever runs.</p>
<p>Commit <code>24a8f7e4</code> (#4346) tightened URL protocol handling in two places. First, <code>lib/schemas.ts</code> introduced <code>httpsUrlIssue</code> and <code>createHttpsUrlSchema</code> so every external URL field in blog and case-study schemas must parse as an absolute <code>https:</code> URL with a hostname, at most 2048 characters, and no embedded username or password. In the same file, <code>FallbackMemorySchema.redisUrl</code> now restricts connection strings to <code>https:</code>, <code>redis:</code>, or <code>rediss:</code> with a non-empty hostname:</p>
<pre><code class="language-ts">export function httpsUrlIssue(value: string, label = "URL"): string | null {
  const trimmed = value.trim();
  if (trimmed.length &gt; MAX_HTTPS_URL_LENGTH) {
    return \`\${label} cannot exceed \${MAX_HTTPS_URL_LENGTH} characters.\`;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return \`\${label} must be a valid URL.\`;
  }
  if (parsed.protocol !== "https:" || !parsed.hostname) {
    return \`\${label} must start with https://.\`;
  }
  if (parsed.username || parsed.password) {
    return \`\${label} cannot contain a user name or password.\`;
  }
  return null;
}</code></pre>
<p>Second, <code>components/CaseStudyHeroActions.tsx</code> routes both <code>githubUrl</code> and <code>externalPlatformUrl</code> through <code>parseValidExternalPlatformUrl</code> before rendering any anchor tag. If a link uses <code>javascript:</code>, <code>data:</code>, plain <code>http:</code>, or userinfo credentials like <code>https://user:pass@github.com/...</code>, the helper returns <code>null</code> and the component omits that link while rendering the remaining valid actions.</p>
<p>Commit <code>361733a5</code> (#4250) closed a subtler HTML boundary bug in <code>components/RichNarrative.tsx</code>. The site supports a simplified-terminology mode where <code>resolveTermSwap</code> replaces the inner text of annotated <code>&lt;span&gt;</code> and <code>&lt;abbr&gt;</code> tags with the value stored in <code>data-term</code> before client rehydration finishes. If <code>data-term</code> contained entity-encoded markup such as <code>&amp;lt;b&amp;gt;bold&amp;lt;/b&amp;gt;</code>, decoding HTML entities without re-escaping the result would turn inert attribute text back into live HTML tags.</p>
<p>The fix keeps parsing and escaping explicit inside <code>resolveTermSwap</code>:</p>
<pre><code class="language-ts">function escapeHtmlText(str: string): string {
  return str.replace(/&amp;/g, "&amp;amp;").replace(/&lt;/g, "&amp;lt;").replace(/&gt;/g, "&amp;gt;");
}

export function resolveTermSwap(html: string, simplified: boolean): string {
  if (!html || !simplified) {
    return html || "";
  }

  const termTagRegex =
    /&lt;(span|abbr)\\b((?:[^&gt;"']|"[^"]*"|'[^']*')*)&gt;([\\s\\S]*?)&lt;\\/\\1&gt;/gi;

  return html.replace(termTagRegex, (fullTag, tagName, attrs: string) =&gt; {
    const rawTerm = extractDataTerm(attrs);
    if (!rawTerm) {
      return fullTag;
    }

    const visibleText = escapeHtmlText(decodeCodeEntities(rawTerm));
    return \`&lt;\${tagName}\${attrs}&gt;\${visibleText}&lt;/\${tagName}&gt;\`;
  });
}</code></pre>
<p><code>extractDataTerm</code> reads quoted or unquoted <code>data-term</code> attributes without tripping over <code>&gt;</code> characters inside quoted values, <code>decodeCodeEntities</code> normalizes the stored text, and <code>escapeHtmlText</code> escapes <code>&amp;</code>, <code>&lt;</code>, and <code>&gt;</code> before returning the replacement markup. Both the initial fallback paint and the async rehydrated tree render the exact same literal text.</p>

<h2>Automated verification across unit, header, and browser tests</h2>
<p>A security invariant that only gets checked on the day it ships erodes over the next ten pull requests. Every control described above is pinned by automated tests that run in CI:</p>
<ul>
  <li><code>__tests__/trusted-types.test.ts</code> runs 6 unit tests covering both browsers with <code>window.trustedTypes</code> and engines without it. It verifies the four first-party policies, rejects cross-origin, <code>javascript:</code>, <code>data:</code>, <code>vbscript:</code>, and malformed script URLs, confirms the <code>default</code> policy allows only the exact allowlisted paths, probes, and React's inert <code>&lt;script&gt;&lt;/script&gt;</code> literal, and rejects script-bearing Mermaid SVGs.</li>
  <li><code>__tests__/static-csp.test.ts</code> runs 15 static CSP invariant tests checking that <code>buildContentSecurityPolicy</code> is deterministic with no nonce or <code>'strict-dynamic'</code>, that <code>next.config.ts</code> serves headers in catch-all, WASM, and admin order, that <code>'wasm-unsafe-eval'</code> never leaks outside <code>/platform/sql</code> and its DuckDB worker, that <code>require-trusted-types-for 'script'</code> and <code>trusted-types</code> stay enforced, and that <code>Content-Security-Policy-Report-Only</code> stays absent.</li>
  <li><code>__tests__/e2e/trusted-types.spec.ts</code> runs 7 Playwright route checks across <code>/</code>, <code>/arcade/laser-loon</code>, <code>/clinical/pipeline-simulator</code>, <code>/study-data</code>, <code>/platform/sql</code>, <code>/neuro</code>, and <code>/case-studies</code>. Each check asserts the enforced CSP response headers, listens for <code>securitypolicyviolation</code> events, console errors, and page errors through hydration and 10 animation frames, and fails on any violation.</li>
  <li><code>__tests__/case-study-hero-url-security.test.tsx</code> runs 41 parameterized test cases across 9 test blocks verifying valid Kaggle, PyPI, and GitHub <code>https:</code> links while rejecting lookalike hosts, userinfo credentials, <code>javascript:</code>, <code>data:</code>, <code>vbscript:</code>, <code>file:</code>, and plain <code>http:</code> URLs.</li>
  <li><code>__tests__/RichNarrative.test.tsx</code> runs 7 tests covering time-sliced rehydration, unmount cancellation, terminology tooltips, and two regression cases proving entity-encoded HTML in <code>data-term</code> (both with and without <code>&gt;</code>) stays escaped literal text on initial paint and after rehydration.</li>
</ul>

<h2>What I would keep from this setup</h2>
<p>Separating static caching from DOM sink enforcement turned out to be cleaner than chasing per-request nonces. A static CSP with <code>require-trusted-types-for 'script'</code> and a single shared <code>TRUSTED_TYPES_ALLOWLIST</code> keeps ISR intact, forces every new HTML or worker sink through a named policy in <code>lib/trusted-types.ts</code>, and surfaces mistakes immediately in Playwright before they reach production. Pairing that browser-level check with strict <code>https:</code> URL schemas and explicit HTML escaping at component boundaries means each layer backs up the next instead of hoping one control catches everything.</p>
<p>Primary standards and references used in this architecture: <a href="https://w3c.github.io/trusted-types/dist/spec/">W3C Trusted Types specification</a>, <a href="https://www.w3.org/TR/CSP3/">W3C Content Security Policy Level 3</a>, <a href="https://developer.mozilla.org/en-US/docs/Web/API/Trusted_Types_API">MDN Trusted Types API</a>, <a href="https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/require-trusted-types-for">MDN CSP <code>require-trusted-types-for</code></a>, <a href="https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/trusted-types">MDN CSP <code>trusted-types</code></a>, and the <a href="https://cheatsheetseries.owasp.org/cheatsheets/DOM_based_XSS_Prevention_Cheat_Sheet.html">OWASP DOM based XSS Prevention Cheat Sheet</a>.</p>
`.trim(),
  },
  {
    id: "fallback-blog-28",
    slug: "arcade-input-pointer-capture-and-monotonic-game-clocks",
    title:
      "One input layer, pointer capture, and a monotonic clock across twelve browser games",
    dek: "How twelve arcade games share one declarative action map, handle layout-aware keyboard and gamepad bindings, isolate touch and canvas pointer capture, and keep boss timers monotonic across pauses.",
    pillar: "browser-graphics-engineering",
    tags: "browser-graphics, canvas, pointer-events, keyboard-events, game-loop, typescript, gamepad-api, touch-input",
    published: true,
    reading_time_minutes: 9,
    hero_image_url: null,
    created_at: new Date("2026-12-17T21:00:00.000Z"),
    updated_at: new Date("2026-12-17T21:00:00.000Z"),
    body: `
<p>Browser games rarely break on the happy path. Press Space on a desktop QWERTY keyboard, drag a sprite with a mouse, and let <code>requestAnimationFrame</code> run uninterrupted, and almost any quick listener will seem fine. The bugs arrive as soon as somebody plays on an AZERTY keyboard, rests a second thumb on a phone screen while dragging on a canvas, switches tabs while holding a direction button, or opens an overlay in the middle of a boss fight.</p>
<p>Across the twelve games in this site's arcade, those edge cases used to live in twelve separate components. Each game wired its own <code>keydown</code> handlers, wrote its own control table in the field manual, and tracked its own pointer flags and frame timestamps. Fixing a stuck button or a layout mismatch in one cabinet left eleven others behind.</p>
<p>Over a sequence of merged commits on <code>main</code>, I consolidated keyboard, gamepad, touch, pointer capture, and simulation timing into shared primitives. Four parts carry most of the weight: the declarative action map in <code>lib/arcade/input/actions.ts</code>, the runtime controller and React hook in <code>lib/arcade/input/controller.ts</code> and <code>lib/arcade/input/react.tsx</code>, pointer capture in <code>TouchButton</code> and <code>WorkingWithDuck</code>, and a monotonic simulation clock in Retro Labyrinth.</p>

<h2>One declarative action map for bindings, hints, and field manuals</h2>
<p>Every game in the arcade now declares what the player can do once, in a framework-free action map built with <code>defineActions</code> in <code>lib/arcade/input/actions.ts</code>. An action has a kind (<code>press</code>, <code>hold</code>, <code>axis2d</code>, or <code>pointer</code>), physical key codes, optional gamepad bindings, an optional game <code>context</code>, and human-readable labels for keyboards, touch screens, and controllers. Because <code>defineActions</code> freezes the map and preserves literal keys through a <code>const</code> type parameter, a game's input switch is type-checked against the exact action names it declared.</p>
<p>Keeping the definitions in one module solves drift between runtime bindings and documentation. Three helpers in <code>lib/arcade/input/actions.ts</code> derive player-facing copy directly from the same map:</p>
<ul>
  <li><code>actionHintText</code> generates per-device phrasing (<code>key</code>, <code>touch</code>, <code>desktop</code>, and <code>gamepad</code>) for HUD prompts and <code>resolveActionHint</code> picks the phrasing that matches the player's last input modality.</li>
  <li><code>controlsFromActions</code> groups actions into the compact control list shown in <code>PlayCabinet</code>.</li>
  <li><code>manualControlsFromActions</code> builds the field manual control table, pairing each group's keyboard bindings with its touch hints so a phone player sees touch controls without a maintainer copying strings by hand.</li>
</ul>
<p>The same map also runs a static conflict check before a player ever presses a key. <code>findActionConflicts</code> scans every bound code for two failure modes: duplicate bindings whose contexts overlap (an action without a <code>context</code> overlaps every context), and collisions with <code>CABINET_KEYS</code> (<code>KeyF</code> for fullscreen and <code>Escape</code> to exit fullscreen or the touch cabinet) unless the action explicitly sets <code>yieldsToCabinet: true</code>. When a synthetic event or Android soft keyboard sends an empty <code>code</code>, <code>codeForKeyEvent</code> falls back to <code>event.key</code> so single letters map to <code>KeyA</code> through <code>KeyZ</code>, digits map to <code>Digit0</code> through <code>Digit9</code>, and spaces map to <code>Space</code>.</p>

<pre><code class="language-typescript">const ACTIONS = defineActions({
  move: {
    kind: "axis2d",
    label: "Move",
    group: "move",
    keys: {
      up: ["KeyW", "ArrowUp"],
      down: ["KeyS", "ArrowDown"],
      left: ["KeyA", "ArrowLeft"],
      right: ["KeyD", "ArrowRight"],
    },
    gamepad: { stick: "left", dpad: true },
    preventDefault: true,
  },
  pause: {
    kind: "press",
    label: "Pause",
    keys: ["KeyP"],
    match: "key",
  },
});</code></pre>

<h2>Physical keys, typed letters, ARIA yielding, and gamepads</h2>
<p>The <a href="https://www.w3.org/TR/uievents/">W3C UI Events specification</a> separates a key's physical position (<code>KeyboardEvent.code</code>) from the character it produces under the active keyboard layout and modifiers (<code>KeyboardEvent.key</code>). As the <a href="https://developer.mozilla.org/en-US/docs/Web/API/KeyboardEvent/code">MDN reference for KeyboardEvent.code</a> notes, physical codes stay fixed on the hardware grid regardless of layout, whereas <code>key</code> reflects what the user typed.</p>
<p>Games need both behaviors, depending on the action. Movement clusters like <code>WASD</code> and row shortcuts like <code>Q W E R</code> belong to muscle memory and finger position, so <code>ActionInputController</code> in <code>lib/arcade/input/controller.ts</code> defaults to <code>match: "code"</code>. An AZERTY or Dvorak player still places four fingers on the same physical cluster. Mnemonic shortcuts like <code>P</code> for Pause belong to the printed letter on the keycap, so those actions opt into <code>match: "key"</code>. In <code>actionsForEvent</code>, the controller evaluates <code>match: "key"</code> actions before positional <code>match: "code"</code> actions, so a named letter shortcut wins if a layout like Dvorak puts that letter on a positional row key.</p>
<p>Layout differences also show up on the number row. On QWERTY, pressing Shift with <code>Digit1</code> produces <code>!</code>, which should not trigger a slot-1 shortcut. On AZERTY, pressing Shift with <code>Digit1</code> is how a player types <code>1</code>. In <code>handleKeyDown</code>, <code>ActionInputController</code> checks <code>event.shiftKey &amp;&amp; DIGIT_CODE_RE.test(code) &amp;&amp; !/^\d$/.test(event.key ?? "")</code> so shifted punctuation is ignored while shifted digits still work.</p>
<p>Keyboard listeners inside a web page also share the document with buttons, sliders, tabs, and form fields. <code>ActionInputController</code> always ignores text inputs, textareas, and <code>contenteditable</code> targets via <code>isTextEntryTarget</code>. For non-text controls, <code>shouldYieldToControl</code> classifies the focused element by HTML tag and ARIA role instead of blocking every shortcut whenever any button has focus:</p>

<pre><code class="language-typescript">function shouldYieldToControl(
  target: EventTarget | null,
  code: string,
  ignoreControls: boolean,
  onControls: boolean
): boolean {
  const kind = controlKind(target);
  if (kind === "none") return false;
  if (kind === "value-range") {
    return VALUE_ADJUST_KEYS.has(code);
  }
  if (kind === "value-select") {
    return VALUE_ADJUST_KEYS.has(code) || ACTIVATION_KEYS.has(code);
  }
  if (!ignoreControls || onControls) return false;
  if (kind === "activation-roving") {
    return ACTIVATION_KEYS.has(code) || ARROW_KEYS.has(code);
  }
  return ACTIVATION_KEYS.has(code);
}</code></pre>

<p>Value-range controls (<code>&lt;input type="range"&gt;</code>, <code>slider</code>, <code>spinbutton</code>) always keep arrows, Home, End, PageUp, and PageDown. Value-select controls (<code>&lt;select&gt;</code>, radio inputs, <code>combobox</code>, <code>listbox</code>, <code>radio</code>) also keep Space and Enter. Roving activation controls (<code>tab</code>, <code>menuitem</code>) keep activation and arrow keys, and plain buttons or links keep Space and Enter while still allowing unrelated game shortcuts. That way a player who clicks a toolbar button does not accidentally press it again with Space, yet does not lose movement keys either.</p>
<p><code>ActionInputController</code> holds no DOM references, which makes unit tests plain object calls. <code>useActionInput</code> in <code>lib/arcade/input/react.tsx</code> owns the browser lifecycle: it attaches <code>keydown</code> and <code>keyup</code> listeners on <code>window</code>, runs <code>findActionConflicts</code> once per map, polls connected gamepads once per <code>requestAnimationFrame</code> with <code>performance.now()</code> timestamps (300 ms initial repeat delay, 100 ms repeat interval, 0.2 stick deadzone, and 0.5 axis-as-button threshold), and calls <code>controller.releaseAll()</code> on window <code>blur</code>, <code>pagehide</code>, <code>visibilitychange</code> when hidden, and effect cleanup. Releasing on every lifecycle exit stops held keys and sticks from getting stuck when a player tabs away.</p>

<h2>Multi-pointer touch buttons and single-owner canvas gestures</h2>
<p>Touch input has a different set of failure modes from keyboards. Fingers drift off buttons while held, the browser interrupts touches for system gestures or scroll recognition, and two fingers often touch the screen at once. The <a href="https://www.w3.org/TR/pointerevents3/">W3C Pointer Events Level 3 specification</a> gives browsers three mechanisms to make this predictable: <code>setPointerCapture</code> routes subsequent events for a pointer ID to one element even if the finger slides outside its bounds, <code>pointercancel</code> and <code>lostpointercapture</code> signal an interrupted or ended capture, and CSS <code>touch-action</code> declares whether the browser may hijack a gesture for panning or zooming.</p>
<p>In commit <code>c42b8574</code> (PR #4280), I moved the shared control docks and virtual gamepad onto <code>TouchButton</code> in <code>components/arcade/mobile/TouchButton.tsx</code>. Each button tracks active holds in <code>heldRef</code>, a <code>Set&lt;number | string&gt;</code> holding pointer IDs alongside a <code>"keyboard"</code> sentinel for Space and Enter. The action fires <code>down</code> only when the set transitions from empty to non-empty, and fires <code>up</code> only when the last pointer lifts. Two fingers landing on the same jump button count as one hold.</p>
<p>When the first pointer lands, <code>TouchButton</code> calls <code>event.currentTarget.setPointerCapture(event.pointerId)</code>, applies <code>touch-none</code> (<code>touch-action: none</code>) and <code>select-none</code>, and snapshots the current <code>action</code>, <code>onRelease</code>, and <code>sink</code> into <code>pressedIntentRef</code>. Snapshotting the press intent prevents a contextual dock button from firing <code>up</code> on a newly swapped command if game state changes under a held finger. On <code>pointerup</code>, <code>pointercancel</code>, <code>lostpointercapture</code>, unmount, window <code>blur</code>, <code>pagehide</code>, or hidden <code>visibilitychange</code>, the button releases any active pointer captures and flushes the snapshotted intent.</p>
<p>Continuous canvas interactions need the opposite ownership rule: one pointer owns a gesture at a time, and a second touch elsewhere must never steal or cancel it. In Working With Duck (commit <code>ed1ee557</code>), I extracted canvas gesture ownership into <code>components/working-with-duck/pointer-gesture.ts</code> and wired it through <code>components/WorkingWithDuck.tsx</code>:</p>

<pre><code class="language-typescript">export type ActiveCanvasGesture =
  | { pointerId: number; source: CanvasInputSource; mode: "drag-duck" }
  | { pointerId: number; source: CanvasInputSource; mode: "aim-park"; aimPoint: CanvasPoint }
  | { pointerId: number; source: CanvasInputSource; mode: "scrub-bath" }
  | { pointerId: number; source: CanvasInputSource; mode: "scrub-puddle" }
  | { pointerId: number; source: CanvasInputSource; mode: "scrub-belly"; lastPos: CanvasPoint };

export function isOwnedGesture(
  gesture: ActiveCanvasGesture | null,
  source: CanvasInputSource,
  pointerId: number
): gesture is ActiveCanvasGesture {
  return (
    gesture !== null &amp;&amp;
    gesture.source === source &amp;&amp;
    gesture.pointerId === pointerId
  );
}</code></pre>

<p>When a pointer presses down on the canvas in <code>handleCanvasPointerDown</code>, the handler returns immediately if <code>activeGestureRef.current !== null</code>. Otherwise it calls <code>setPointerCapture(e.pointerId)</code>, records the captured ID in <code>capturedPointerIdRef</code>, and starts the gesture. Move, up, cancel, and <code>lostpointercapture</code> handlers all check <code>isOwnedGesture(current, source, pointerId)</code> before mutating or ending the gesture, and <code>releaseCanvasPointerCapture</code> safely releases capture only if <code>hasPointerCapture(pointerId)</code> is still true. On completion, <code>aim-park</code> throws the park ball and <code>drag-duck</code> commits the drop; on <code>pointercancel</code> or <code>lostpointercapture</code>, <code>cancelActiveCanvasGesture</code> aborts the drag cleanly without firing a throw. When <code>window.PointerEvent</code> is absent, <code>canvasInputProps</code> falls back to mouse and touch listeners keyed by <code>MOUSE_POINTER_ID</code> or <code>touch.identifier</code> using the same ownership helpers.</p>

<h2>A monotonic simulation clock that survives pauses and overlays</h2>
<p>Input hygiene fixes how events enter a game. Timing hygiene fixes what happens when the game loop stops and restarts. The <a href="https://www.w3.org/TR/hr-time-3/">W3C High Resolution Time Level 3 specification</a> defines a monotonic clock via <code>performance.now()</code> that never moves backward while a document runs. That property is tempting to pass straight into gameplay timers, and doing so caused a subtle bug in Retro Labyrinth.</p>
<p>In Retro Labyrinth (<code>components/retro-labyrinth/useRetroLabyrinthSession.ts</code>), the real-time loop runs only when <code>isLoopActive</code> is true: the session is active, <code>gameStatus</code> is not paused, and at least one canvas painter is mounted. Before commit <code>55c50e33</code> (PR #4314), two clocks disagreed. Entering a boss room armed the boss with <code>performance.now()</code>, while the animation hook reported <code>elapsedMs</code> relative to when the loop started and reset to <code>0</code> whenever a pause, tab hide, or shop overlay stopped and restarted the loop. After closing an overlay, the loop timestamp rewound behind the boss's <code>holdFireUntilMs</code> and <code>lastSalvoTime</code>. Both FaceForge and Neural Warden got stuck in <code>BOOTING :: FIND COVER</code> and stopped firing.</p>
<p>The fix was to decouple simulation time from wall-clock and hook-restart time with a single ref, <code>simClockMsRef</code>, initialized to <code>0</code>:</p>

<pre><code class="language-typescript">useAnimationFrame(
  (frameDeltaMs) =&gt; {
    const deltaMs = Math.min(40, frameDeltaMs);
    simClockMsRef.current += deltaMs;
    const timestamp = simClockMsRef.current;
    // Boss updates, particle steps, and room timers all read timestamp.
  },
  isLoopActive,
  { maxDeltaMs: Infinity }
);</code></pre>

<p>When a player enters a room in <code>loadRoom</code>, the boss is armed with <code>armBossForRoomEntry(currentRoom.boss, simClockMsRef.current)</code>. While the room is paused, hidden, or covered by the darknet shop or class selector overlay, <code>isLoopActive</code> is false and <code>simClockMsRef</code> holds its exact value. When play resumes, the next frame adds at most <code>40</code> milliseconds (matching a 25 FPS floor so a backgrounded tab never injects a multi-second jump), and boss combat picks up from the exact millisecond it stopped. Passing <code>simClockMsRef.current</code> to both boss arming and frame updates keeps simulation time monotonic across pauses and restarts.</p>

<h2>What stays clean when the boundaries hold</h2>
<p>Separating these layers paid off in maintenance speed across the twelve games. Adding a new binding to an action map updates the runtime listener, the cabinet control bar, the HUD hint for every modality, and the field manual table in one diff. Moving touch controls onto <code>TouchButton</code> and canvas drags onto <code>ActiveCanvasGesture</code> removed whole classes of stuck-hold and ghost-touch bugs that only reproduced on phones. Replacing mixed wall-clock and loop-elapsed timestamps with <code>simClockMsRef</code> turned pause and overlay transitions into boring no-ops for boss state machines.</p>
<p>Every browser API involved here is old and well specified: UI Events for physical versus character keys, Pointer Events for capture and cancellation, and High Resolution Time for monotonic deltas. The reliability came from respecting the contract each spec already defines and keeping one narrow seam between browser events and game state.</p>
`.trim(),
  },
  {
    id: "fallback-blog-27",
    slug: "keyboard-and-svg-accessibility-in-interactive-web-tools",
    title:
      "Keeping keyboard focus intact across interactive SVGs, filtered grids, and directional canvases",
    dek: "How I handle 1:1 responsive SVG column lineage, render-time roving tabindex clamping in filtered tables, and shared single-pointer directional controls using W3C patterns.",
    pillar: "accessibility-engineering",
    tags: "accessibility, svg, keyboard-navigation, roving-tabindex, wcag-2-2, aria-grid, typescript",
    published: true,
    reading_time_minutes: 9,
    hero_image_url: null,
    created_at: new Date("2026-12-17T20:00:00.000Z"),
    updated_at: new Date("2026-12-17T20:00:00.000Z"),
    body: `
<p>Standard HTML forms come with keyboard focus, click targets, and accessible names built in. Custom data tools do not. On this site, three interactive surfaces kept breaking in predictable ways when I tested them with a keyboard or a narrow phone screen: an SVG column lineage graph whose labels clipped and failed accessible-name checks, a filtered review table that lost its only tab stop when the row count shrank, and four drag-driven canvases that left keyboard and single-pointer users stuck.</p>
<p>Each of those failures came down to the same underlying mistake: treating keyboard navigation and pointer alternatives as an afterthought bolted onto a mouse layout. Fixing them meant writing three small, testable primitives grounded directly in W3C specifications, then keeping the geometry and the focus model derived from the same state.</p>

<h2>Interactive SVG column lineage at 1:1 scale</h2>
<p>The governance workspace at <a href="/platform/governance">/platform/governance</a> renders a staged column lineage graph in <code>components/platform/LineageView.tsx</code>. Nodes span nine pipeline stages from collected fields through SDTM, ADaM, medallion layers, metrics, measures, and reports. When I first drew that graph inside a fixed-width SVG <code>viewBox</code>, mobile viewports scaled the entire diagram down until 10px text shrank to unreadable specks.</p>
<p>The fix starts with measuring the real container width through <code>useResizeObserver</code> and deriving both the layout and the default presentation mode from that measurement:</p>

<pre><code class="language-typescript">const handleResize = useCallback((entry: ResizeObserverEntry) =&gt; {
  const measured = Math.floor(entry.contentRect.width);
  if (measured &gt; 0) {
    setContainerWidth(measured);
  }
}, []);

const workspaceContainerRef = useResizeObserver&lt;HTMLDivElement&gt;(handleResize);

const isNarrowViewport = containerWidth &lt; NARROW_BREAKPOINT;
const viewMode: ViewMode =
  userViewMode ?? (isNarrowViewport ? "list" : "graph");</code></pre>

<p>When the container drops below <code>NARROW_BREAKPOINT</code> (640px), the component defaults to a synchronized HTML <code>&lt;table&gt;</code> list view backed by the exact same <code>displayedNodes</code> array, while still letting a reader switch back to the graph with the toggle buttons. When the graph is active, <code>layout</code> sets <code>svgWidth = containerWidth</code> and packs active stages into horizontal bands sized around <code>TARGET_COLUMN_WIDTH</code> (168px). Because the SVG coordinate space matches the container pixel width 1:1, text stays crisp at 10px and 10.5px on every screen size instead of scaling down.</p>
<p>Keeping text at 1:1 scale creates a second problem: long column identifiers like <code>silver.edc_visit.visit_date</code> can spill past the right edge of a narrow node rectangle. Truncating strings in JavaScript requires guessing character widths across fonts, so <code>LineageView.tsx</code> emits one <code>&lt;clipPath&gt;</code> per stage column inside <code>&lt;defs&gt;</code> with width <code>Math.max(0, column.nodeWidth - 12)</code> and wraps each node's <code>&lt;text&gt;</code> elements in <code>&lt;g clipPath={\`url(#\${columnClipId})\`}&gt;</code>. The full text stays intact in the DOM for assistive technology and copy-paste while visual overflow stays clipped inside the card.</p>

<h3>SVG roles, keyboard traversal, and WCAG 2.5.3 Label in Name</h3>
<p>The <a href="https://www.w3.org/TR/svg-aam-1.0/">SVG Accessibility API Mappings (SVG-AAM)</a> specification defines how browsers expose SVG elements, <code>&lt;title&gt;</code>, and <code>&lt;desc&gt;</code> nodes to platform accessibility trees, and the <a href="https://www.w3.org/TR/graphics-aria-1.0/">WAI-ARIA Graphics Module</a> covers semantic structure for vector diagrams. In <code>LineageView.tsx</code>, the root <code>&lt;svg&gt;</code> carries <code>role="group"</code> linked via <code>aria-labelledby</code> and <code>aria-describedby</code> to its <code>&lt;title&gt;</code> and <code>&lt;desc&gt;</code>. Decorative headers, column dividers, and connecting cubic Bezier paths live inside <code>&lt;g aria-hidden="true"&gt;</code> groups so screen readers skip visual scaffolding and land straight on the interactive nodes.</p>
<p>Each lineage node renders as a focusable <code>&lt;g role="button"&gt;</code> participating in a roving tabindex controlled by <code>effectiveFocusedId</code>. If filtering hides the previously focused node, <code>effectiveFocusedId</code> falls back during render to <code>displayedNodes[0]?.id ?? null</code>. Pressing <code>ArrowDown</code> and <code>ArrowUp</code> steps through rows and wraps into adjacent stage columns; <code>ArrowRight</code> and <code>ArrowLeft</code> jump across columns while clamping the row index to the target column's length; <code>Home</code> and <code>End</code> jump to the first and last visible nodes; and <code>Enter</code> or <code>Space</code> selects the node to open its downstream impact panel.</p>
<p>One subtle failure caught me during automated testing. <a href="https://www.w3.org/WAI/WCAG22/Understanding/label-in-name.html">Understanding Success Criterion 2.5.3: Label in Name</a> requires that when an interactive control shows visible text, that exact visible text appears inside its accessible name. Voice-control users rely on this so saying the visible label activates the control. Inside an SVG node, sibling <code>&lt;text&gt;</code> elements are concatenated by tools like <code>axe-core</code> without inserting whitespace between them, so putting stage names before the node ID in <code>aria-label</code> or omitting a trailing space on the first <code>&lt;text&gt;</code> node triggers <code>label-content-name-mismatch</code>.</p>
<p>In <code>LineageView.tsx</code>, the accessible name starts with the exact visible text order (<code>node.id</code>, then <code>subtitle</code>), and the first <code>&lt;text&gt;</code> element includes a trailing space so concatenation matches:</p>

<pre><code class="language-typescript">const ariaLabelParts = [node.id, subtitle];
if (subtitle !== stageName) {
  ariaLabelParts.push(stageName);
}
if (
  stateText !== null &amp;&amp;
  node.label !== node.field &amp;&amp;
  node.label !== subtitle
) {
  ariaLabelParts.push(node.label);
}
const ariaLabel = ariaLabelParts.join(", ");</code></pre>

<p>That invariant is locked down in <code>__tests__/lineage-view.test.tsx</code>, which walks every rendered <code>svg g[role="button"][data-lineage-node-id]</code> before and after node selection (so "Selected", "Hop 1 · Downstream", and "Hop 1 · Upstream" subtitles are checked too) and asserts that the normalized visible text appears in order inside <code>aria-label</code>.</p>

<h2>Render-time roving tabindex clamping in filtered grids</h2>
<p>The <a href="https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/">WAI-ARIA Authoring Practices Guide on developing a keyboard interface</a> recommends roving <code>tabindex</code> for composite widgets so the entire widget occupies one stop in the page's Tab sequence. The <a href="https://www.w3.org/WAI/ARIA/apg/patterns/grid/">WAI-ARIA APG Grid Pattern</a> maps two-dimensional movement inside that widget to arrow keys, <code>Home</code>, <code>End</code>, <code>Ctrl+Home</code>, <code>Ctrl+End</code>, <code>PageUp</code>, and <code>PageDown</code>.</p>
<p>That pattern works on static tables. It breaks without throwing an error as soon as a table supports live filtering. In <code>components/study-data/SuggestionReviewQueue.tsx</code> on <a href="/study-data">/study-data</a>, a reviewer can focus row 5, column 2, then filter the queue down to two pending suggestions. If the roving hook holds <code>active = { r: 5, c: 2 }</code> in React state without clamping, no rendered cell matches <code>r === 5 &amp;&amp; c === 2</code>. Every cell in the grid gets <code>tabIndex={-1}</code>, and keyboard users can no longer Tab into the table at all.</p>
<p>Resetting the active coordinate inside a <code>useEffect</code> is the common patch, and it leaves a one-render gap where zero cells are tabbable while also violating React's preference against synchronizing derived state in effects. In <code>components/study-data/useRovingGrid.ts</code>, I moved the clamping straight into render:</p>

<pre><code class="language-typescript">function clampIndex(value: number, count: number | undefined): number {
  if (count === undefined) return value;
  if (count &lt;= 0) return 0;
  if (value &lt; 0) return 0;
  if (value &gt;= count) return count - 1;
  return value;
}

export function useRovingGrid(gridBounds?: RovingGridBounds) {
  const [active, setActive] = useState&lt;GridPosition&gt;({ r: 0, c: 0 });
  const clampedR = clampIndex(active.r, gridBounds?.rowCount);
  const clampedC = clampIndex(active.c, gridBounds?.colCount);

  const cellProps = useCallback(
    (r: number, c: number) =&gt; ({
      "data-r": r,
      "data-c": c,
      tabIndex: clampedR === r &amp;&amp; clampedC === c ? 0 : -1,
      onFocus: () =&gt; setActive({ r, c }),
    }),
    [clampedC, clampedR]
  );

  return { onKeyDown, cellProps };
}</code></pre>

<p><code>SuggestionReviewQueue.tsx</code> passes <code>{ rowCount: visibleSuggestions.length + 1, colCount: 3 }</code> (accounting for the header row) and derives <code>activeSuggestion</code> safely to <code>undefined</code> when a filter matches zero rows. Above it, <code>components/study-data/RecordedSuggestionsSection.tsx</code> subscribes to review decisions via <code>useSyncExternalStore</code> and calls <code>useAnnouncer()</code> to emit a polite status update whenever a user resets all review decisions back to pending. In <code>__tests__/use-roving-grid.test.tsx</code>, a dynamic grid test focuses cell <code>r5c2</code> in a 6x3 table, rerenders down to 2x2 and then to a header-only 1x2 table, and verifies that exactly one <code>[tabindex="0"]</code> cell remains after every shrink.</p>

<h2>Shared directional keyboard and single-pointer controls</h2>
<p>Interactive canvases and 3D viewers have a different problem: mouse drag works well for panning a DAG, orbiting a brain mesh, or nudging a patrol map, yet WCAG 2.2 SC 2.5.7 (Dragging Movements) points out that dragging excludes anyone who cannot hold down a pointer button while moving accurately. Keyboard users need arrow navigation on those same surfaces without losing the ability to type into a nearby search field or press Enter on a child button.</p>
<p>Instead of writing four incompatible key handlers, I extracted two shared primitives: <code>hooks/useDirectionalKeyboard.ts</code> for keyboard input and <code>components/ui/DirectionalControlPad.tsx</code> for single-pointer buttons. Together they drive <a href="/proof">ProofFlowCanvas</a> (both viewport panning and node positioning), <a href="/neuro">Brain3DViewer and MultiPlanarSliceViewer</a>, and <a href="/patrol">MountainMap</a>.</p>
<p><code>useDirectionalKeyboard</code> maps the four arrow keys to <code>onStep(dx, dy, event)</code> with a configurable base <code>step</code> and <code>shiftMultiplier</code> (default 5x when Shift is held), maps <code>Home</code> and <code>0</code> to <code>onReset</code>, and maps <code>Enter</code> and <code>Space</code> to <code>onPrimaryAction</code>. Any callback that returns a non-empty string has that string announced politely through <code>useAnnouncer</code>. The guards around which events to ignore are the part that prevents regressions when new controls appear inside a workspace:</p>

<pre><code class="language-typescript">function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") {
    return true;
  }
  const role = target.getAttribute("role");
  return role === "textbox" || role === "combobox" || role === "spinbutton";
}

function isInteractiveDescendant(
  target: EventTarget | null,
  currentTarget: EventTarget | null
): boolean {
  if (target === currentTarget || !(target instanceof HTMLElement)) {
    return false;
  }
  const interactive = target.closest(
    'button, a[href], summary, [role="button"], [role="menuitem"], [role="option"]'
  );
  return interactive !== null &amp;&amp; interactive !== currentTarget;
}</code></pre>

<p><code>onKeyDown</code> exits early whenever <code>ctrlKey</code>, <code>metaKey</code>, or <code>altKey</code> is set, or when <code>isEditableTarget(event.target)</code> is true. For <code>Enter</code> and <code>Space</code>, it also checks <code>isInteractiveDescendant</code> so pressing Enter on a nested toolbar button activates that button instead of the canvas action, and ignores <code>event.repeat</code> on primary actions while keeping key repeat working for continuous arrow panning.</p>
<p>On the pointer side, <code>DirectionalControlPad.tsx</code> renders a <code>&lt;div role="group" aria-label={label}&gt;</code> containing four native <code>type="button"</code> directional buttons (plus an optional center action such as Reset) built on <code>TooltipButton</code>. Each button carries <code>pointer-coarse:min-h-11 pointer-coarse:min-w-11</code> so coarse touch pointers get 44x44px hit targets while compact desktop overlays keep tight 28px or 32px chrome. Every button includes a visible <code>focus-visible:ring-2</code> indicator and calls <code>e.stopPropagation()</code> on click so tapping a directional button never triggers a canvas background click handler. <code>__tests__/directional-transfer-primitives.test.tsx</code> tests all of those behaviors directly, including key repeat suppression on <code>Enter</code>/<code>Space</code>, editable-input pass-through, and polite live-region announcements.</p>

<h2>What automated tests still miss</h2>
<p>Writing these three primitives and backing them with Vitest suites stops the obvious structural regressions: an SVG label order mismatch fails <code>__tests__/lineage-view.test.tsx</code>, a dropped grid tab stop fails <code>__tests__/use-roving-grid.test.tsx</code>, and a broken directional guard fails <code>__tests__/directional-transfer-primitives.test.tsx</code>. None of those unit tests proves that a real person using VoiceOver, NVDA, or switch navigation can move through a workflow without friction.</p>
<p>Manual keyboard passes still catch subtler issues, like whether polite live announcements speak too often during rapid arrow holds or whether focus lands in a sensible spot after a panel closes. Keeping the core focus mechanics inside small, shared hooks means those manual checks spend time on interaction quality instead of chasing lost tab stops across every new view. You can inspect all three patterns live in the <a href="/platform/governance">Governance Lineage Explorer</a>, the <a href="/study-data">Study Data Review Queue</a>, the <a href="/proof">Proof Studio</a>, the <a href="/neuro">NeuroRecon 3D Brain Studio</a>, and the <a href="/patrol">Patrol Shift Map</a>.</p>
`.trim(),
  },
  {
    id: "fallback-blog-26",
    slug: "browser-odm-xml-parsing-and-export-performance",
    title: "Keeping ODM XML parsing and document exports fast in the browser",
    dek: "How four changes in CRF Studio cut stress ODM XML reimport time by 42.5%, shrank annotated PDF output by 89.4%, sped up DOCX generation by 1.91x, and cut scenario runner latency by 46.6%.",
    pillar: "clinical-data-engineering",
    tags: "clinical-data-engineering, cdisc, odm-xml, crf, performance, web-workers, pdf, docx, sdtm",
    published: true,
    reading_time_minutes: 5,
    hero_image_url: null,
    created_at: new Date("2026-12-17T19:00:00.000Z"),
    updated_at: new Date("2026-12-17T19:00:00.000Z"),
    body: `
<p>Browser clinical tools feel fast on a two-form demo study and stall as soon as someone loads a real protocol. In <a href="/crf">CRF Studio</a>, everything runs in the browser: parsing ODM XML into a study model, generating annotated PDF and DOCX specifications, and running conditional-logic test scenarios against every form. When I benchmarked those paths against a stress study, four bottlenecks stood out.</p>
<p>Each one came from repeated work that scaled poorly with study size: per-character regular expressions in the XML tokenizer, uncompressed PDF streams built on the main thread, per-cell border markup in Word tables, and linear field scans inside scenario runs. Four merged commits on <code>main</code> (<code>7056dab1</code> in PR #4330, <code>d878ba47</code> in PR #4326, <code>87eae34f</code> in PR #4327, and <code>b7f53f7a</code> in PR #4254) cut those costs without changing the exported artifacts or adding backend dependencies.</p>

<h2>Replacing regex tokenization and repeated child scans in ODM XML parsing</h2>
<p>According to the <a href="https://www.cdisc.org/standards/data-exchange/odm">CDISC ODM-XML overview</a>, ODM-XML provides the common base structure extended by Define-XML, SDM-XML, Dataset-XML, CTR-XML, and CT-XML. A full study metadata file holds thousands of <code>ItemDef</code>, <code>ItemGroupDef</code>, <code>CodeList</code>, <code>ConditionDef</code>, and <code>FormDef</code> elements. I parse that XML in CRF Studio with a pure TypeScript parser so untrusted markup never reaches browser DOM APIs.</p>
<p>Profiling stress reimports showed two hot spots. First, <code>lib/crf/internal/codecs/xml-parser.ts</code> tested every character of every tag and attribute name with single-character regular expressions and sliced single characters inside <code>readName</code>. Second, <code>lib/crf/internal/odm-xml-parser.ts</code> scanned <code>MetaDataVersion</code> children eight separate times and resolved repeating-table parents with <code>sections.flatMap((s) =&gt; s.fields).find(...)</code> inside the form loop.</p>
<p>Commit <code>7056dab1</code> (PR #4330) replaced the regex checks with numeric <code>charCodeAt</code> helpers (<code>isNameStartCharCode</code>, <code>isNameCharCode</code>, and <code>isWhitespaceAt</code>) that handle ASCII ranges directly and fall back to <code>/\s/</code> only for non-ASCII character codes:</p>

<pre><code class="language-typescript">function isNameStartCharCode(code: number): boolean {
  return (
    (code &gt;= 0x41 &amp;&amp; code &lt;= 0x5a) ||
    (code &gt;= 0x61 &amp;&amp; code &lt;= 0x7a) ||
    code === 0x5f ||
    code === 0x3a ||
    code &gt;= 0xc0
  );
}

function isNameCharCode(code: number): boolean {
  return (
    (code &gt;= 0x41 &amp;&amp; code &lt;= 0x5a) ||
    (code &gt;= 0x61 &amp;&amp; code &lt;= 0x7a) ||
    (code &gt;= 0x30 &amp;&amp; code &lt;= 0x39) ||
    code === 0x5f ||
    code === 0x3a ||
    code === 0x2e ||
    code === 0x2d ||
    code &gt;= 0xb7
  );
}</code></pre>

<p>The same commit added <code>groupDirectChildElementsByLocalName</code> in <code>lib/crf/internal/codecs/xml-parser.ts</code> to bucket direct child elements into a <code>Map&lt;string, XmlElementNode[]&gt;</code> in one pass. In <code>lib/crf/internal/odm-xml-parser.ts</code>, the parser now groups <code>MetaDataVersion</code> children once, reads child elements inside <code>CodeList</code>, <code>ItemDef</code>, <code>ItemGroupDef</code>, and <code>FormDef</code> in single loops, and tracks cloned fields in a per-form <code>Map&lt;string, CRFField&gt;</code> so <code>parentTableFieldId</code> resolves in constant time while preserving first-match behavior on duplicate IDs.</p>
<p>On the stress ODM XML reimport benchmark, median latency dropped by 42.5%, from 496.6 ms to 285.3 ms.</p>

<h2>Moving compressed PDF generation to a Web Worker</h2>
<p>Annotated CRF books can run to dozens of pages of form tables, CDASH prompts, and SDTM annotations. Generating that PDF synchronously on the UI thread froze clicks and scrolling until <code>jsPDF</code> finished, and leaving PDF stream compression off produced huge files.</p>
<p>MDN's <a href="https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers">Using Web Workers</a> guide documents how background worker threads keep heavy computation off the main UI thread. Offloading the render still wastes memory if you clone a multi-megabyte result back across <code>postMessage</code>. MDN's <a href="https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Transferable_objects">Transferable objects</a> specification shows how passing an <code>ArrayBuffer</code> in the transfer list moves ownership without copying bytes and detaches the buffer in the sender context.</p>
<p>Commit <code>d878ba47</code> (PR #4326) wired both pieces together. In <code>lib/crf/internal/export-pdf.ts</code>, <code>buildStudyPdfDocument</code> turned on stream deflation with <code>compress: true</code>, and <code>generateStudyPdfArrayBuffer</code> outputs the raw <code>ArrayBuffer</code> directly instead of wrapping an intermediate <code>Blob</code>. In <code>lib/crf/internal/export-pdf-worker.ts</code>, the worker renders the PDF and transfers the buffer with zero copy:</p>

<pre><code class="language-typescript">export function processExportPdfWorkerRequest(req: ExportPdfWorkerRequest): {
  response: ExportPdfWorkerResponse;
  transferables: Transferable[];
} {
  try {
    const buffer = generateStudyPdfArrayBuffer(req.study, req.options);
    return {
      response: { id: req.id, buffer },
      transferables: [buffer],
    };
  } catch (err) {
    const errorName = err instanceof Error ? err.name : "Error";
    const errorMessage = err instanceof Error ? err.message : String(err);
    return {
      response: { id: req.id, errorName, errorMessage },
      transferables: [],
    };
  }
}</code></pre>

<p>In <code>lib/crf/export-pdf.ts</code>, <code>generateStudyPdf</code> reuses a lazy worker instance in the browser and falls back to in-process generation in Node, during SSR, or if the worker errors out. Enabling stream compression shrank the stress annotated PDF by 89.4%, from 11.63 MiB down to 1.23 MiB, while the worker keeps the UI responsive during rendering.</p>

<h2>Moving DOCX borders from every cell to the table level</h2>
<p>WordprocessingML tables accept border definitions in two places. The Microsoft Learn Open XML SDK documentation for <a href="https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.tablecellborders">TableCellBorders</a> (<code>w:tcBorders</code>) defines per-cell border overrides, while <a href="https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.tableborders">TableBorders</a> (<code>w:tblBorders</code>) defines shared borders once on the table itself.</p>
<p>CRF Studio's DOCX exporter used to attach a full border object to every <code>TableCell</code> in section tables, the table of contents, and the SDTM specification appendix. On a large study, that multiplied XML node allocation and serialization work inside the <code>docx</code> builder by the number of cells.</p>
<p>Commit <code>87eae34f</code> (PR #4327) defined a shared <code>DATA_TABLE_BORDERS</code> constant in <code>lib/crf/internal/export-docx.ts</code> and applied it once per <code>Table</code> across section tables, the table of contents table, and the SDTM specification table:</p>

<pre><code class="language-typescript">const DATA_TABLE_BORDER = {
  style: BorderStyle.SINGLE,
  size: 1,
  color: "CBD5E1",
};

const DATA_TABLE_BORDERS = {
  top: DATA_TABLE_BORDER,
  bottom: DATA_TABLE_BORDER,
  left: DATA_TABLE_BORDER,
  right: DATA_TABLE_BORDER,
  insideHorizontal: DATA_TABLE_BORDER,
  insideVertical: DATA_TABLE_BORDER,
};</code></pre>

<p>The rendered document looks the same in Word because every interior and exterior edge still gets the same single-line <code>CBD5E1</code> border. Dropping redundant <code>w:tcBorders</code> markup sped up stress DOCX export by 1.91x, from 6067.6 ms to 3183.9 ms, and cut the resulting file size by 23.8%, from 319 KiB to 243 KiB.</p>

<h2>Indexing scenario runs and conditional rule evaluation</h2>
<p>The fourth bottleneck sat in the test-scenario runner that authors use to verify edit checks and conditional visibility after a form amendment. Running a batch of scenarios against a large form did three kinds of repeated work: linear <code>fieldsList.find(...)</code> calls during expression evaluation, filtering every conditional rule for every field, and recomputing the form fingerprint inside each scenario check.</p>
<p>Commit <code>b7f53f7a</code> (PR #4254) indexed all three paths:</p>
<ul>
  <li><code>lib/crf/internal/expression-evaluator.ts</code> added <code>buildFieldLookupMap</code>, which indexes each field by both <code>field.id</code> and <code>field.variableName</code> while keeping first-match precedence identical to <code>Array.prototype.find</code>.</li>
  <li><code>lib/crf/internal/conditional-logic.ts</code> updated <code>resolveFormConditionalState</code> to bucket conditional rules by <code>targetFieldId</code> in one pass before looping over fields, avoiding repeated full-list rule scans.</li>
  <li><code>lib/crf/internal/test-scenarios.ts</code> updated <code>runScenariosForForm</code> to compute <code>fingerprintForm(form)</code> once and pass <code>precomputedFingerprint</code> into <code>runScenario</code> and <code>getScenarioStanding</code> for every scenario in the batch.</li>
</ul>

<pre><code class="language-typescript">export function buildFieldLookupMap(
  fieldsList: readonly CRFField[]
): FieldLookupMap {
  const map = new Map&lt;string, CRFField&gt;();
  for (const field of fieldsList) {
    if (!map.has(field.id)) {
      map.set(field.id, field);
    }
    if (field.variableName !== undefined &amp;&amp; !map.has(field.variableName)) {
      map.set(field.variableName, field);
    }
  }
  return map;
}</code></pre>

<p>Those indexes cut the stress median runtime of <code>runScenariosForForm</code> by 46.6%, from 240.2 ms to 128.3 ms.</p>

<h2>Trade-offs</h2>
<p>All four paths stay in plain TypeScript in the browser, with no server-side export queue and no WebAssembly build step. The cost is a bit more code to maintain: the worker path and in-process fallback for PDF export have to stay in sync, and every lookup map in the parser and evaluator has to preserve first-match precedence when a form has duplicate field IDs. For the latency and file-size numbers above, I am happy to carry that code.</p>
<p>You can try the ODM XML importer, PDF and DOCX exporters, and scenario runner in <a href="/crf">CRF Studio</a>.</p>
`.trim(),
  },
  {
    id: "fallback-blog-25",
    slug: "supply-chain-ci-for-coding-agents",
    title: "Supply-chain CI controls for coding agents",
    dek: "How this repository enforces pre-commit lint rules, offline SHA-256 verified workflow audits, GitHub Actions policy tests, CycloneDX SBOMs, and SLSA build provenance without slowing down coding agents.",
    pillar: "agent-first-dx",
    tags: "agents, ci, supply-chain, github-actions, slsa, zizmor, actionlint, sbom, security",
    published: true,
    reading_time_minutes: 8,
    hero_image_url: null,
    created_at: new Date("2026-12-17T18:00:00.000Z"),
    updated_at: new Date("2026-12-17T18:00:00.000Z"),
    body: `
<p>When coding agents open dozens of pull requests a week, CI stops being a background convenience and becomes the security boundary. Two earlier posts in this pillar covered the first halves of that setup: <a href="/blog/what-agent-first-tooling-actually-requires">What Agent-First Tooling Actually Requires</a> explained why every convention needs an executable check, and <a href="/blog/four-lanes-one-merge-slot">Four Lanes, One Merge Slot</a> covered how parallel agent lanes merge into <code>main</code> one at a time.</p>
<p>High pull request volume exposes a third surface: the CI pipeline itself. A coding agent can edit a workflow file, add a third-party GitHub Action by mutable tag, drop a <code>persist-credentials: false</code> flag, or leave a stale lint suppression comment behind. If the pipeline trusts those edits, the build environment becomes the weakest link in the repository. Over the past few weeks I wired supply-chain checks across the whole lifecycle on <code>main</code>, from pre-commit hooks to weekly release provenance, so unsafe workflow changes fail locally or in fast static checks instead of waiting for manual review.</p>

<h2>Pre-commit lint guardrails and selective CI parity</h2>
<p>Supply-chain hygiene starts before a commit leaves the workspace. In <code>lint-staged.config.cjs</code>, staged files go through one ordered task: generated artifacts listed in <code>lib/dx/generated-artifacts.ts</code> are filtered out so they are verified by their own generators, Prettier formats authored files first, and then ESLint runs on staged code files with <code>--fix --no-warn-ignored --max-warnings=0</code>.</p>
<p>Pairing <code>--max-warnings=0</code> with <code>linterOptions: { reportUnusedDisableDirectives: "warn" }</code> in <code>eslint.config.mjs</code> closes a habit I kept seeing in automated pull requests. A coding agent fixes a rule violation, leaves the old <code>eslint-disable</code> comment in place, and moves on. With unused disable directives reported as warnings and warnings treated as errors at commit time, stale suppressions fail before they can be pushed.</p>
<p>Fast pull requests also depend on selective CI: running only the gates whose inputs changed. The catch is that path filters in workflow YAML drift away from the actual import graph. <code>scripts/generate-ci-inputs.ts</code> computes <code>config/ci-inputs.generated.json</code> from the TypeScript module graph and explicit non-module lists such as <code>SECURITY_AUDIT_ENTRYPOINTS</code>, <code>STATIC_SECURITY_AUDIT_INPUTS</code>, and <code>BASE_NEXTJS_BUILD_GLOBS</code>. Both CI path filtering and DX Doctor read that generated manifest, so a change to a security script, a lockfile, or a workflow definition triggers the matching gate instead of slipping past a hand-edited glob.</p>

<h2>Allowlist-safe workflow linting with actionlint and zizmor</h2>
<p>This repository restricts external <code>uses:</code> references to GitHub-owned actions under <code>actions/*</code> and <code>github/*</code>. That rule keeps third-party marketplace code out of the runner, and it also means I cannot drop in a community setup action to run workflow linters.</p>
<p>The workaround is a local composite action at <code>.github/actions/workflow-security-lint/action.yml</code>, wired into <code>static-gate</code> in <code>.github/workflows/ci.yml</code>. It restores <code>~/.cache/workflow-security-lint</code> through a SHA-pinned <code>actions/cache</code> step keyed on runner OS, architecture, and the pinned versions and digest prefixes of <code>actionlint</code> 1.7.12 and <code>zizmor</code> 1.33.1. On a cache miss, it checks for a Linux <code>x86_64</code> runner, downloads both release tarballs over TLS 1.2, verifies each archive against a hardcoded SHA-256 digest with <code>sha256sum -c -</code>, and extracts only the two binaries:</p>

<pre><code class="language-bash">actionlint_archive="actionlint_\${ACTIONLINT_VERSION}_linux_amd64.tar.gz"
curl --proto '=https' --tlsv1.2 -fsSL --retry 3 --retry-all-errors --connect-timeout 15 --max-time 60 \\
  "https://github.com/rhysd/actionlint/releases/download/v\${ACTIONLINT_VERSION}/\${actionlint_archive}" \\
  -o "\${tmp_dir}/\${actionlint_archive}"
printf '%s  %s\\n' "\$ACTIONLINT_SHA256" "\${tmp_dir}/\${actionlint_archive}" | sha256sum -c -
tar -xzf "\${tmp_dir}/\${actionlint_archive}" -C "\$cache_dir" actionlint</code></pre>

<p>Checking the tarball on download is not enough if a later run trusts the restored cache blindly. A separate unconditional step runs on every invocation, cache hit or cache miss, and checks the extracted <code>actionlint</code> and <code>zizmor</code> binaries against their own hardcoded digests (<code>ACTIONLINT_BIN_SHA256</code> and <code>ZIZMOR_BIN_SHA256</code>) with <code>sha256sum -c -</code> before either binary executes.</p>
<p>Once verified, <code>actionlint</code> validates workflow syntax and expressions (with <code>-shellcheck=</code>, <code>-pyflakes=</code>, and <code>-ignore 'constant expression "false" in condition'</code>), and <a href="https://docs.zizmor.sh/">zizmor</a> audits both <code>.github/workflows</code> and <code>.github/actions</code> offline with <code>--no-online-audits</code>. Running offline keeps static checks deterministic and avoids unauthenticated API rate limits. In <code>.github/zizmor.yml</code>, only one rule is disabled: <code>self-repository</code>, a low-severity style suggestion that prefers <code>$/...</code> over <code>./.github/...</code>, because local policy tests and backwards compatibility require <code>./.github/...</code>. Every security audit rule stays active.</p>

<h2>Enforcing workflow policy with unit tests</h2>
<p>Linters catch general GitHub Actions bugs, while repository-specific rules belong in tests that run in milliseconds under Vitest. <code>__tests__/ci-action-pinning.test.ts</code> parses every file under <code>.github/workflows</code> and <code>.github/actions</code> with strict YAML parsing and unique keys, then asserts the repository's supply-chain invariants:</p>
<ul>
  <li>Every external <code>uses:</code> reference must pin a full 40-character commit SHA with an inline version comment, following the <a href="https://docs.github.com/en/actions/reference/security/secure-use">GitHub Docs Secure use reference for GitHub Actions</a> and the <code>Pinned-Dependencies</code> check in <a href="https://github.com/ossf/scorecard/blob/main/docs/checks.md">OpenSSF Scorecard</a>.</li>
  <li>External actions must come only from <code>actions/*</code> or <code>github/*</code>; local composite actions under <code>./.github/actions/*</code> are allowed and audited by the same test suite.</li>
  <li>Every container and service image must include a full 64-character <code>@sha256:</code> digest pin.</li>
  <li>Every <code>actions/checkout</code> step must set <code>persist-credentials: false</code> so the git config on disk never retains the workflow token, and every <code>actions/setup-node</code> step with <code>cache: "npm"</code> must set <code>cache-dependency-path: "package-lock.json"</code>.</li>
  <li>Shell scripts inside <code>run:</code> blocks may not interpolate untrusted <code>\${{ }}</code> expressions. In workflows, only static <code>matrix.shard</code> and <code>needs.&lt;job&gt;.result</code> pass; every input, ref, SHA, output, variable, and secret must pass through <code>env:</code>. In composite actions, zero <code>\${{ }}</code> expressions are allowed inside <code>run:</code>.</li>
  <li>Every workflow must declare explicit <code>permissions</code> and <code>concurrency</code> controls, matching the <code>Token-Permissions</code> check in <a href="https://github.com/ossf/scorecard/blob/main/docs/checks.md">OpenSSF Scorecard</a>. For <code>weekly-train.yml</code>, top-level permissions must be empty (<code>permissions: {}</code>), and every job's exact permission map is pinned in the test.</li>
</ul>
<p>The same suite also pins <code>actions/dependency-review-action</code> inside <code>ci.yml</code>'s <code>security-gate</code> job. On pull requests, the step runs under read-only <code>contents: read</code> permissions with <code>fail-on-severity: moderate</code> and <code>comment-summary-in-pr: never</code>. Its <code>allow-licenses</code> list is asserted against the 17 SPDX entries in <code>config/license-policy.json</code>, so changing the license policy without updating the workflow fails unit tests immediately.</p>

<h2>CycloneDX SBOMs and SLSA release provenance</h2>
<p>Pull request checks guard what reaches <code>main</code>. Release checks guard what gets published. In <code>.github/workflows/weekly-train.yml</code>, the <code>rc-build</code> job builds the release candidate under Vercel-shaped limits, runs strict bundle budget checks, and produces two supply-chain artifacts:</p>

<pre><code class="language-bash">mkdir -p release-artifacts
npm sbom --sbom-format=cyclonedx &gt; release-artifacts/sbom.cdx.json
GZIP=-n tar --sort=name --mtime='UTC 1970-01-01' --owner=0 --group=0 --numeric-owner \\
  -czf release-artifacts/release-bundle.tar.gz \\
  --exclude='.next/cache' \\
  --exclude='.env*' \\
  .next public/sw.js public/sw.js.map package.json package-lock.json</code></pre>

<p>Normalising the tarball with <code>GZIP=-n</code>, sorted entry names, a fixed epoch timestamp, and numeric root ownership removes archive metadata noise while excluding build caches and local environment files. Next, the three Playwright browser shards test that release candidate, and <code>rc-browser-report</code> gates on <code>success() &amp;&amp; needs.gate.outputs.rc == 'true'</code> to merge the shard blob reports, flag retry-only tests, and run DX Doctor and the accessibility gate.</p>
<p>Only after both <code>rc-build</code> and <code>rc-browser-report</code> succeed does <code>attest-release</code> run. It downloads the supply-chain artifacts and calls <code>actions/attest-build-provenance</code> on both <code>release-bundle.tar.gz</code> and <code>sbom.cdx.json</code>, generating signed provenance aligned with the <a href="https://slsa.dev/spec/v1.0/">SLSA v1.0 specification</a>. In <code>weekly-train.yml</code>, <code>attest-release</code> is the only job granted <code>id-token: write</code> and <code>attestations: write</code>, and <code>__tests__/ci-action-pinning.test.ts</code> asserts that no other job in the workflow holds either permission. The downstream <code>train</code> job depends on <code>attest-release</code> and attaches <code>sbom.cdx.json</code> to the drafted GitHub Release.</p>

<h2>Short-lived GitHub App tokens for automated pull requests</h2>
<p>Scheduled workflows such as <code>standards-watch.yml</code> and <code>cdisc-library-sync.yml</code> regenerate data files and open pull requests through <code>scripts/open-bot-pr.sh</code>. In GitHub Actions, pull requests opened with the default <code>github.token</code> do not trigger native <code>pull_request</code> workflows, which is a deliberate anti-recursion limit. In practice it meant bot pull requests sat there with no CI checks until a human closed and reopened them.</p>
<p><code>scripts/open-bot-pr.sh</code> solves that by expecting <code>GH_TOKEN</code> to be a short-lived GitHub App installation token scoped to <code>contents</code>, <code>pull-requests</code>, and <code>issues</code> write, with no <code>actions</code> permission. A bot pull request opened with that token triggers <code>ci.yml</code> and <code>study-data-core.yml</code> natively without granting the bot permission to modify workflows. The script hashes the regenerated files to build a deterministic branch name, closes superseded pull requests from the same prefix, and falls back to <code>github.token</code> in forks without App credentials while noting that the pull request needs a manual close and reopen to start checks.</p>

<h2>What this setup does and does not prove</h2>
<p>None of these controls make a repository immune to supply-chain attacks, and I avoid claiming that passing them proves conformance to any external framework. Offline <code>zizmor</code> skips checks that require live API queries. SLSA provenance in <code>weekly-train.yml</code> attests the CI release candidate bundle and CycloneDX SBOM built in GitHub Actions, while production serving still builds through the Vercel Deploy Hook.</p>
<p>What the setup does buy is concrete and fast to verify. A coding agent cannot introduce an unpinned action, a third-party marketplace dependency, a persisted checkout token, an interpolated shell expression, an undocumented license, or a stale ESLint disable directive without tripping a local hook or a unit test in seconds. The rules live in code and tests that run on every pull request, which is the only place an agent reliably sees them.</p>
`.trim(),
  },
  {
    id: "fallback-blog-24",
    slug: "wcag-2-2-overlay-stack-and-ci-gate",
    title: "A zero-dependency WCAG 2.2 overlay stack and the CI gate behind it",
    dek: "How I coordinate Escape dismissal, inert background isolation, and focus traps across popovers, menus, and modals without a headless UI library, plus the 61-route WCAG 2.2 AA CI gate that catches what axe-core cannot.",
    pillar: "accessibility-engineering",
    tags: "accessibility, wcag-2-2, playwright, axe-core, inert, focus-trap, eslint, keyboard-navigation",
    published: true,
    reading_time_minutes: 8,
    hero_image_url: null,
    created_at: new Date("2026-12-17T17:00:00.000Z"),
    updated_at: new Date("2026-12-17T17:00:00.000Z"),
    body: `
<p>Every interactive site eventually grows a pile of overlays. On this site, the global navigation bar alone can open a desktop dropdown menu, a preferences panel, a mobile navigation drawer, anchored tooltips, and a command palette. For a long time each of those surfaces managed its own <code>keydown</code> listener and its own ideas about where keyboard focus should go when it closed.</p>
<p>Individually, every component looked reasonable in isolation. Together, they stepped on each other. Pressing Escape with a tooltip open inside the preferences menu closed both the tooltip and the menu in one keypress. Opening the command palette or the mobile drawer left the rest of the page reachable to screen reader navigation behind the backdrop. Meanwhile, our automated accessibility suite checked only a handful of routes and missed WCAG 2.2 criteria like obscured focus under the fixed header.</p>
<p>Two merged pull requests fixed both sides of that problem: commit <code>a6eabe8c</code> (PR #4334, 19 files changed, 1215 insertions, 132 deletions) introduced a zero-dependency overlay stack, and commit <code>f2d7648c</code> (PR #4281, 147 files changed, 1569 insertions, 986 deletions) unified our static and runtime WCAG 2.2 AA checks into a single CI gate. I kept the overlay layer free of third-party headless UI libraries because the entire stack fits in three small hooks that I can read end to end in five minutes.</p>

<h2>One LIFO Escape stack for every overlay</h2>
<p>The root cause of stacked Escape bugs is how DOM event listeners work. Calling <code>event.stopPropagation()</code> inside a <code>document</code> or <code>window</code> listener stops the event from travelling further up the tree, but it does nothing to stop sibling listeners already registered on the same target. When a menu and a tooltip inside it both attach their own <code>keydown</code> listener to <code>document</code>, a single Escape press fires both handlers.</p>
<p><code>hooks/useDismissibleLayer.ts</code> solves this by replacing per-component listeners with a module-level LIFO stack and one <code>document</code> <code>keydown</code> listener. The listener attaches when the first layer opens and detaches when the stack empties. On Escape, the handler walks <code>layerStack</code> from the top down and dismisses only the first eligible layer:</p>

<pre><code class="language-typescript">function handleDocumentKeyDown(event: KeyboardEvent): void {
  if (event.key !== "Escape") return;
  if (event.defaultPrevented) return;

  if (nativePopoverDismissedInTurn) {
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    return;
  }

  const activeTrapContainer = getActiveFocusTrapContainer();

  for (let i = layerStack.length - 1; i &gt;= 0; i--) {
    const entry = layerStack[i];
    if (isLayerInert(entry)) continue;
    if (isLayerBlockedByFocusTrap(entry, activeTrapContainer)) continue;

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    entry.onDismissRef.current();
    return;
  }
}</code></pre>

<p>Three details in that loop handle the cases that usually break naive Escape stacks:</p>
<ul>
  <li>Inert subtree skipping: <code>isLayerInert()</code> checks <code>Boolean(el.closest("[inert]"))</code> on each layer's container ref. If a background menu sits behind an open modal that marked the page inert, Escape skips that hidden menu instead of dismissing something the user cannot see.</li>
  <li>Focus trap coordination: <code>isLayerBlockedByFocusTrap()</code> asks <code>getActiveFocusTrapContainer()</code> in <code>hooks/useFocusTrap.ts</code> whether a modal focus trap owns the keyboard. Any layer outside that trap container is skipped so Escape stays scoped to the active dialog or drawer.</li>
  <li>Native Popover API coordination: Chromium and other modern browsers light-dismiss elements with <code>popover</code> before React's document listener runs, firing a <code>toggle</code> event with <code>newState === "closed"</code> in the same event turn. In <code>components/ui/Tooltip.tsx</code>, that <code>toggle</code> handler calls <code>notifyNativePopoverDismissed()</code>, which sets <code>nativePopoverDismissedInTurn = true</code> and clears it in a <code>queueMicrotask()</code> callback. The same Escape press then stops right at the top of <code>handleDocumentKeyDown</code> instead of also closing the menu underneath.</li>
</ul>
<p><code>components/ui/Tooltip.tsx</code> also guards programmatic <code>hidePopover()</code> calls with a <code>programmaticHideRef</code> flag so closing a tooltip from React state never trips the native light-dismiss flag by accident. Both <code>PreferencesMenu</code> and the desktop navigation dropdowns in <code>components/Navbar.tsx</code> register on <code>useDismissibleLayer</code> with <code>elementRef: navContainerRef</code>, and each <code>onDismiss</code> callback returns focus directly to the button that opened it.</p>

<h2>Reference-counted inert backgrounds with WeakMap</h2>
<p>Trapping Tab inside a dialog handles keyboard tabbing, but it leaves virtual cursors, screen reader browse mode, and pointer hit-testing free to reach elements outside the dialog. The <a href="https://html.spec.whatwg.org/multipage/interaction.html#inert-subtrees">WHATWG HTML Standard</a> defines how inert subtrees solve this: marking a subtree <code>inert</code> blocks pointer events, keyboard focus, text selection, and assistive technology exposure for everything inside it, the same mechanism native modal dialogs use when opened with <code>showModal()</code>.</p>
<p>When an overlay cannot be a native <code>&lt;dialog&gt;</code> (like our animated mobile navigation drawer or command palette), <code>hooks/useInertBackground.ts</code> applies that isolation manually. Starting from the active container, it walks every non-ancestor sibling up to <code>document.body</code> and marks each sibling both <code>inert</code> and <code>aria-hidden="true"</code>:</p>

<pre><code class="language-typescript">const inertStateMap = new WeakMap&lt;HTMLElement, SavedInertState&gt;();

function acquireInert(element: HTMLElement): void {
  const existing = inertStateMap.get(element);
  if (existing) {
    existing.count += 1;
    element.inert = true;
    element.setAttribute("inert", "");
    element.setAttribute("aria-hidden", "true");
    return;
  }

  inertStateMap.set(element, {
    count: 1,
    inert: Boolean(element.inert),
    hadInertAttr: element.hasAttribute("inert"),
    ariaHidden: element.getAttribute("aria-hidden"),
  });
  element.inert = true;
  element.setAttribute("inert", "");
  element.setAttribute("aria-hidden", "true");
}</code></pre>

<p>The <code>WeakMap</code> reference count is what keeps nested modals from corrupting DOM state. Suppose modal A marks <code>&lt;main&gt;</code> inert, then modal B opens on top of modal A and increments the reference count on the same siblings. When modal B closes, <code>releaseInert()</code> decrements the count to 1 and leaves <code>inert</code> and <code>aria-hidden</code> untouched. Only when the count drops to 0 does it restore the exact prior <code>element.inert</code> property, remove the <code>inert</code> attribute if it was not originally present, and restore or remove <code>aria-hidden</code>. Using a <code>WeakMap</code> also avoids leaking detached DOM nodes if an element unmounts while a modal is open.</p>
<p>In <code>hooks/useFocusTrap.ts</code>, <code>UseFocusTrapOptions</code> exposes this behavior behind a single opt-in flag, <code>inertBackground?: boolean</code>, wired directly to <code>useInertBackground(active &amp;&amp; inertBackground, containerRef)</code>. Both <code>components/Navbar.tsx</code> (for the mobile navigation drawer, paired with <code>returnFocusTo: triggerRef</code> and a dedicated 48px-minimum close button inside the drawer) and <code>components/CommandPalette.tsx</code> pass <code>inertBackground: true</code>. In <code>components/nav/PreferencesMenu.tsx</code>, PR #4334 also replaced a focusable full-viewport backdrop button with a non-focusable <code>&lt;div aria-hidden="true" /&gt;</code> so Tab moves straight from the Preferences trigger to the first control inside the panel.</p>

<h2>What axe-core tests for WCAG 2.2 AA</h2>
<p>Shipping overlay primitives is only half the work. The other half is keeping regressions from sneaking back in three months later when someone adds a new route, a new sticky banner, or a new clickable <code>&lt;div&gt;</code>.</p>
<p>Commit <code>f2d7648c</code> (PR #4281) unified our accessibility gate across three layers: static linting in ESLint, automated <code>axe-core</code> scans across every public route, and targeted Playwright keyboard checks for criteria that static DOM analysis cannot verify.</p>
<p>At the static layer, <code>eslint.config.mjs</code> enables all 34 recommended rules from <code>eslint-plugin-jsx-a11y</code> (<code>^6.10.2</code>) at error level across every <code>.js</code>, <code>.jsx</code>, <code>.ts</code>, and <code>.tsx</code> file. Turning those rules on across the whole repository was the reason PR #4281 touched 147 files: it surfaced dozens of interactive elements missing keyboard handlers, unlabelled controls, and dialog backdrops that had piled up in older components.</p>
<p>At the runtime layer, <code>__tests__/e2e/helpers/axe-audit.ts</code> runs <code>@axe-core/playwright</code> (<code>^4.14.1</code>) with a shared tag list:</p>

<pre><code class="language-typescript">export const WCAG_22_AA_TAGS = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
  "best-practice",
] as const;</code></pre>

<p>The shared <code>auditAndAssert()</code> helper enforces zero tolerance for <code>moderate</code>, <code>serious</code>, or <code>critical</code> violations and throws immediately if any test tries to pass <code>disableRules</code>. In <code>__tests__/e2e/accessibility-registry.spec.ts</code>, the suite imports <code>PUBLIC_ROUTE_REGISTRY</code> directly and scans all 61 public routes at both 375px (phone) and 1440px (desktop) viewports with reduced motion enabled. Adding a new route to the registry automatically puts it into the 122-scan matrix.</p>
<p>There is an important catch with adding <code>wcag22aa</code> to an <code>axe-core</code> configuration, and it is easy to miss if you only read the tag name. According to Deque's <a href="https://github.com/dequelabs/axe-core/blob/develop/doc/rule-descriptions.md">axe-core rule descriptions</a>, the <code>wcag22aa</code> tag maps to exactly one rule: <code>target-size</code>, which checks <a href="https://www.w3.org/TR/WCAG22/#target-size-minimum">WCAG 2.2 SC 2.5.8 Target Size (Minimum)</a>. It does not check whether a fixed header hides a focused link, whether Escape closes one overlay at a time, or whether an open drawer leaves background links reachable to assistive technology.</p>

<h2>Testing WCAG 2.2 SC 2.4.11 with Shift+Tab in Playwright</h2>
<p><a href="https://www.w3.org/TR/WCAG22/#focus-not-obscured-minimum">WCAG 2.2 SC 2.4.11 Focus Not Obscured (Minimum)</a> requires that when a user interface component receives keyboard focus, it is not completely hidden by author-created content such as a sticky header or floating banner. On a site with a fixed top navbar, the classic failure happens in reverse: tabbing down the page scrolls new links into view near the bottom of the viewport, safely clear of the header, while pressing Shift+Tab from the footer scrolls elements up until they tuck right underneath the navbar.</p>
<p>Because <code>axe-core</code> does not test reverse keyboard traversal, <code>__tests__/e2e/helpers/focus-not-obscured.ts</code> tests it directly with <code>shiftTabUnderNavbar()</code>:</p>

<pre><code class="language-typescript">export async function shiftTabUnderNavbar(
  page: Page,
  presses: number
): Promise&lt;{ checked: number; offenders: string[] }&gt; {
  await page.locator("footer").last().locator("a[href], button").last().focus();
  const offenders: string[] = [];
  let checked = 0;
  for (let i = 0; i &lt; presses; i++) {
    await page.keyboard.press("Shift+Tab");
    const result = await page.evaluate(() =&gt; {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return { kind: "skip" as const };
      const header = document.querySelector("body header");
      if (header?.contains(el)) return { kind: "navbar" as const };
      // Skip controls inside fixed or sticky containers and oversized regions.
      const navBottom = header?.getBoundingClientRect().bottom ?? 0;
      const rect = el.getBoundingClientRect();
      return rect.top &lt; navBottom - 1
        ? { kind: "under" as const, text: el.tagName.toLowerCase() }
        : { kind: "clear" as const };
    });
    if (result.kind === "navbar") break;
    if (result.kind === "skip") continue;
    checked++;
    if (result.kind === "under") offenders.push(result.text);
  }
  return { checked, offenders };
}</code></pre>

<p>The real helper in the repository also walks ancestor computed styles to skip elements inside <code>position: fixed</code> or <code>position: sticky</code> containers, skips zero-size elements and controls taller than the viewport space below the header, and formats each offender with its tag name, accessible label, and exact pixel coordinates. In the command palette, the same criterion showed up inside the scrollable results list, where keyboard arrow navigation could leave the active option clipped against the container edge until we added <code>scroll-py-2.5</code> alongside <code>scrollIntoView({ block: "nearest" })</code>.</p>

<h2>Where the boundary sits</h2>
<p>I do not claim that this setup makes the site accessible in every scenario, or that passing these checks proves conformance to WCAG 2.2 AA. Automated gates catch structural regressions fast: an unlabelled button fails <code>eslint-plugin-jsx-a11y</code> in the editor, a broken contrast pair or undersized target fails the 61-route <code>axe-core</code> matrix, a fixed-header focus collision fails <code>shiftTabUnderNavbar</code>, and a broken Escape sequence fails the overlay E2E specs in <code>__tests__/e2e/accessibility.spec.ts</code>.</p>
<p>Reading the page with an actual screen reader and testing with a keyboard still turns up things no script knows how to ask about, like whether an announcement is too noisy or whether a custom focus handoff feels disorienting. Keeping the overlay stack in three small hooks and wiring every known failure mode into CI frees up manual testing time for those judgment calls instead of re-checking whether Escape closes two menus at once.</p>
`.trim(),
  },
  {
    id: "fallback-blog-23",
    slug: "validating-a-clinical-suggestion-tool-by-context-of-use",
    title: "Validating a clinical suggestion tool by context of use",
    dek: "Why I judge a clinical mapping suggester against a stated context of use before looking at an accuracy score, how review speed trades off against verification cost, and what happens on a synthetic CRF-to-SDTM example.",
    pillar: "clinical-data-engineering",
    tags: "clinical-data-engineering, ai-governance, context-of-use, sdtm, crf, cdisc, define-xml",
    published: true,
    reading_time_minutes: 5,
    hero_image_url: null,
    created_at: new Date("2026-12-16T17:00:00.000Z"),
    updated_at: new Date("2026-12-16T17:00:00.000Z"),
    body: `
<p>This post uses synthetic data. It makes no compliance claim about this site or any tool.</p>
<p>When someone shows me a tool that suggests mappings from case report forms to SDTM variables, the first number on the slide is almost always an accuracy percentage. Eighty-eight percent correct on a benchmark. Ninety-two percent top-one match. I used to start with that number too. Now I skip past it and ask a quieter question first: what exact decision is this suggestion allowed to inform, and what checks stand between the suggestion and the study dataset?</p>
<p>That is the decision I settled on while building the governance pages on this site. Before anyone quotes an accuracy score for a clinical suggestion tool, write down its context of use. Until the boundary is written down, a percentage has nothing to measure itself against.</p>

<h2>The decision: context of use before accuracy</h2>
<p>An accuracy score averages over errors that have very different consequences. A suggestion tool that proposes plain-language help text for a CRF field can be wrong ten percent of the time and cost a few minutes of editing. The same error rate on an SDTM variable origin or a seriousness flag carries a different bill, because a wrong origin misdescribes how the data was produced in Define-XML and a missed seriousness flag affects safety review.</p>
<p>Judging the tool by its context of use reverses the usual order of work. Instead of testing a model on a grab bag of columns and hoping the score looks good enough, you bound what the tool produces, what inputs it may read, what deterministic checks run beside it, and who signs off on each accepted proposal. Only then do you pick a reference set and a pass threshold.</p>
<p>The <a href="/clinical/ai-governance#context-of-use-template">context-of-use template</a> (<code>COU_TEMPLATE</code> on the clinical AI governance page) puts that order into seven steps, following the sequence of the January 2025 FDA draft guidance (docket FDA-2024-D-4689):</p>
<ol>
  <li>Define the question of interest: state the task the output feeds, who acts on it, and what happens today without the suggestion step.</li>
  <li>Define the context of use: bound what the tool outputs, which inputs it reads, what it must not see, and what deterministic checks sit beside it.</li>
  <li>Assess the model risk: rate model influence and decision consequence as low, medium or high, then read off the risk tier.</li>
  <li>Plan the credibility assessment: name the reference set, the acceptance threshold and how test data stays separate from tuning data before running any test.</li>
  <li>Run the plan: record the model, prompt and configuration versions, the date, where the raw results live, and who ran or witnessed the test.</li>
  <li>Document results and deviations: report performance against each threshold, note any departure from the plan, and assign owners to open issues.</li>
  <li>Decide whether the model is adequate for the context of use: accept, accept with restrictions, or reject the step for that stated use, with a named sign-off.</li>
</ol>
<p>If the prompt, model, input schema or intended use changes after sign-off, the template reopens at step 2. A tool that was adequate for proposing draft labels does not automatically qualify to write derivations.</p>

<h2>The trade-off: review speed against verification cost</h2>
<p>A suggestion tool saves typing time. It also creates reading and checking time, and those two clocks do not run at the same speed.</p>
<p>Checking a wrong suggestion that looks plausible is slower than writing a simple mapping from scratch. Suppose a suggester maps 60 CRF columns in ten seconds. Fifty-four are right, three are obviously wrong, and three are subtly wrong, such as marking a derived variable as collected or pointing a follow-up date at a screening variable. The reviewer cannot know in advance which three belong in the third pile. To trust the batch, the reviewer has to inspect the source column, the target SDTMIG variable, the origin and the rationale for every row.</p>
<p>Faster drafting helps only when the cost of verifying each suggestion stays lower than doing the step by hand. Two design choices shift that balance in the reviewer's favor:</p>
<ul>
  <li>Narrow the output. Asking a suggester to propose only the target variable and origin keeps the review surface small. Asking it to generate the transformation code, the Define-XML metadata and the test cases in one pass multiplies what the reviewer has to untangle when one assumption is off.</li>
  <li>Pair every suggestion with a deterministic check. If a linter, a schema build or CDISC CORE can test a claim mechanically, the human reviewer spends time on clinical meaning and edge cases instead of syntax and codelist spelling.</li>
</ul>
<p>Even with both safeguards, I count the rejected suggestions and the minutes spent checking them. If the reviewer override rate climbs, the tool is adding work while looking busy.</p>

<h2>The result on a synthetic CRF-to-SDTM example</h2>
<p>On the <a href="/clinical/ai-governance#context-of-use-template">clinical AI governance page</a>, the worked example takes one recorded mapping suggestion from the synthetic <code>DEMO-301</code> study through all seven steps of <code>COU_TEMPLATE</code>. There is no live model call on the site: the suggestion sits in a committed static fixture, and the deterministic checks run when the page is built.</p>
<p>The raw collected column is <code>AE.AEREL</code>, the adverse event causality field. The recorded suggestion proposes mapping <code>AE.AEREL</code> to SDTM <code>AE.AEREL</code> with origin <code>Derived</code>, accompanied by the rationale "Collected relationship maps to standardized causality in AE.AEREL."</p>
<p>Walking that single row through the template shows what context-of-use gating catches and what it leaves to a person:</p>
<ul>
  <li>Question of interest and context of use (steps 1 and 2): the suggester proposes only the target SDTM variable and its Define-XML origin. The SDTM derivation and Define-XML build remain deterministic, and a human reviewer accepts or rejects each proposal.</li>
  <li>Model risk (step 3): moderate tier. A wrong origin misdescribes <code>AE.AEREL</code> in Define-XML, while deterministic checks and the reviewer stand in the path before anything merges.</li>
  <li>Credibility plan and run (steps 4 and 5): the plan sets two objective checks before looking at the output. First, the suggested origin must match the pipeline's own Define-XML origin for <code>AE.AEREL</code>. Second, the recorded CDISC CORE run must match the current build's SDTM and Define-XML input digest so no one relies on stale results.</li>
  <li>Results, deviations and adequacy (steps 6 and 7): on <code>DEMO-301</code>, the pipeline's Define-XML origin for <code>AE.AEREL</code> is compared directly against the suggested origin <code>Derived</code>, and the CORE freshness check verifies the input SHA-256 fingerprint. When both match, the step lands at "adequate with review", meaning a named reviewer still signs off on each accepted row. If the origin differs or the CORE digest is stale, the decision stays open until someone resolves the mismatch.</li>
</ul>
<p>Those deterministic checks verify internal agreement with the pipeline and confirm that the CORE run matches the current package. They do not decide whether <code>Derived</code> is the right origin for a real protocol where an investigator picks a standardized causality value directly on the CRF page. In a real study, that distinction depends on the protocol and the CRF design, and a human reviewer still has to read the rationale and decide whether "Collected relationship maps to standardized causality" describes a direct collection or a derivation.</p>

<h2>What I keep from this exercise</h2>
<p>Writing the boundary down before testing changes how I read every demo of clinical AI. A tool that produces a narrow, inspectable proposal beside deterministic checks is easy to evaluate against a seven-step template. A tool that produces an ungrounded score without saying what decision it feeds, what checks catch its mistakes, or how long review takes is asking the team to absorb the verification cost without measuring it.</p>
<p>If you want to inspect the full seven-step template, the three risk tiers and the live synthetic <code>DEMO-301</code> worked example, they are on <a href="/clinical/ai-governance#context-of-use-template">/clinical/ai-governance</a>.</p>
`.trim(),
  },
  {
    id: "fallback-blog-22",
    slug: "oxidizemath-when-the-paper-is-part-of-the-build",
    title: "OxidizeMath: when the paper is part of the build",
    dek: "A Rust workspace where the LaTeX papers, the code and the CI gates check each other. What that catches, what it misses, and what I would reuse.",
    pillar: "formal-verification",
    tags: "rust, formal-verification, scientific-computing, webassembly, traceability, coding-agents",
    published: true,
    reading_time_minutes: 9,
    hero_image_url: null,
    created_at: new Date("2026-11-22T17:00:00.000Z"),
    updated_at: new Date("2026-11-22T17:00:00.000Z"),
    body: `
<p>A scientific model usually lives in two places. There is the paper, where the equation is derived and argued for, and there is the code, where it runs. On day one they agree. By month three somebody has fixed a sign in the code, the paper still has the old one, and a comment halfway down the file has a third version that was copied in by hand and never touched again.</p>
<p><a href="https://github.com/fderuiter/OxidizeMath">OxidizeMath</a> is my attempt to make the build notice. It is a Rust workspace for scientific simulation, and the README calls it a verifiable playground. I think that is fair. It is a playground: the topics run from an MRI Bloch simulator and Lattice Boltzmann fluids to Hodgkin-Huxley neurons, Turing patterns, SIR epidemics, pharmacokinetics, a clinical win ratio and a short satirical paper proving the uniqueness of the favorite child. The verifiable part is what this post is about.</p>
<p>You can run it in a browser on <a href="https://fderuiter.github.io/OxidizeMath/">GitHub Pages</a>, or read the shorter <a href="/case-studies/oxidizemath">case study</a>.</p>

<h2>What is in the repository</h2>
<p>On the default branch today: 1,353 commits since October 2024, 20 workspace crates, 28 LaTeX papers, about 184,000 lines of Rust and 1,696 unit tests. The crates are layered. Developer tooling sits at the bottom, then a verification core (<code>verified_engine</code>, its macros, <code>oxidize_core</code>), then shared math (<code>pure_math</code>, <code>math_commons</code>, <code>scientific_metadata</code>), then one crate per domain (AI, physics, biology, applied, climate, epidemiology), and the egui application on top.</p>
<p>The same GUI compiles to native binaries for Linux, Windows and macOS and to WebAssembly. Simulations that would block a browser tab run in a web worker, and a tool's settings live in the URL hash, so a link reopens the simulation you were looking at.</p>
<p>More than half the commits come from coding agents. That shaped the design more than anything else. When a lot of code arrives quickly, you want the rules in the compiler and the CI, where they apply to every change, and not in a style guide somebody has to remember to read.</p>

<h2>The equation comes from the paper</h2>
<p>The central idea is a procedural macro called <code>embed_theory</code>. On the chirp-z transform used for radar gating, it looks like this:</p>
<pre><code class="language-rust">#[verified_engine::embed_theory("papers/mmwave_radiotherapy_setup.tex", label = "eq:czt")]
#[verified_engine::verified]
pub fn chirp_z_transform(/* ... */) { /* ... */ }</code></pre>
<p>At compile time the macro opens the paper, finds the environment carrying <code>\\label{eq:czt}</code>, converts it and puts it in the function's rustdoc. If the label is gone because someone renamed it in the paper, the crate stops compiling. If a developer also writes display math by hand in that doc comment, the macro rejects it, so the equation exists once, in the paper.</p>
<p>Then it does a rough consistency check. It parses the LaTeX into a set of operators, walks the Rust function's syntax tree for the same, and fails if the paper uses an operator the code never does. The repository's own test is a good example: the paper says <code>\\frac{f}{2 B}</code>, the function body is <code>beat * bw</code>, and the build fails with "expected Div".</p>
<p>It is a set comparison, so it catches a missing division but not a division in the wrong place. I still like it. It is cheap, it runs on every build, and it catches the drift I described at the top of this post, where code and paper disagree because one of them changed alone.</p>

<h2>Rules the compiler enforces</h2>
<p>The <code>#[verified]</code> attribute is on 2,575 functions. It applies two of NASA's Power of Ten rules at compile time: no direct recursion (rule 1) and no function longer than 60 statements (rule 4). Breaking either is a compile error. An exemption has to be written into the attribute as <code>opt_out = "reason"</code>, which means it shows up in review and in a search.</p>
<p>The same macro injects counters into the function body for arithmetic operations, indexed loads and calls. Those feed a <code>ComplexityMetrics</code> struct you get back from a verified run, which turns "this solver got slower" into a number a test can assert on.</p>
<p>Rule 3, no dynamic allocation after initialization, is enforced at run time instead. <code>VerifiedAllocator</code> wraps the system allocator, and while a verified run holds the lock, any call to <code>alloc</code>, <code>alloc_zeroed</code> or <code>realloc</code> panics:</p>
<pre><code class="language-rust">unsafe fn alloc(&amp;self, layout: Layout) -&gt; *mut u8 {
    if MEMORY_LOCK.load(Ordering::SeqCst) &amp;&amp; crate::metrics::is_verification_enabled() {
        runtime_violation!("VIOLATION: Dynamic memory allocation after initialization.");
    }
    unsafe { System.alloc(layout) }
}</code></pre>
<p>Setup can allocate whatever it needs. The inner loop can't. The Lattice Boltzmann fluid solver keeps two grids and swaps them each step, which is how a grid simulation stays inside that rule.</p>
<p>Models also carry their provenance as data. A <code>#[derive(Theory)]</code> on the hidden Markov model, for instance, records a description and a citation to Rabiner's 1989 tutorial, so the source travels with the type.</p>

<h2>Gates outside the compiler</h2>
<p>A workspace tool, <code>unified_verification</code>, runs the checks that a macro can't. Before any build, CI lints the workflow files, checks the release profile, looks for duplicated code by comparing syntax trees, compares the public API against a recorded baseline, checks that architecture decisions have records, runs the paper traceability check, holds every file to 500 lines, scans for secrets and high-entropy strings, and runs documentation, doctest and link checks. Clippy denies <code>too_many_lines</code> and <code>cognitive_complexity</code> across the workspace.</p>
<p>After that, the four platform builds run. The web bundle has to fit a 3 MB compressed budget and pass a Playwright smoke test in Chromium before it deploys to Pages.</p>
<p>One setting I would copy anywhere: the release profile keeps <code>overflow-checks = true</code> and sets <code>panic = "abort"</code>. An integer overflow in a shipped build stops the program. In a numerical tool, a crash is much easier to notice than an overflow that quietly wraps around and produces a believable wrong number.</p>

<h2>What the numbers say</h2>
<p>The repository publishes a <code>Verification_Certificate.json</code>. It reports 84.5% native line coverage and 64.2% coverage on the WebAssembly path. The browser build is the less-tested build by about twenty points, and that is the build most people will open first. I would rather have that written down in the repository than find it out from a bug report.</p>

<h2>What the checks can't tell</h2>
<p>The traceability gate checks that every domain module links to a paper, that the paper exists, and that no paper is orphaned. It passes. But some links in <code>traceability.toml</code> point at papers that are only loosely related, and the MRI module currently points at the favorite-child paper. Nothing in the check can know that. It confirms a link exists. Whether the link is right takes someone reading both ends.</p>
<p>Clinical statistics has the same gap. An analysis plan and the program that runs it are separate documents, and a traceability matrix between them proves only that someone filled in the matrix. OxidizeMath's win ratio module is a small example of the alternative: the paper is <code>papers/win_ratio.tex</code>, and the code implements matched and unmatched pairing over a hierarchy of endpoints, with each comparison rule (higher is better, lower is better, a threshold) as its own strategy. The link is still only as good as the review, but at least the paper and the code are in the same commit.</p>

<h2>What I would reuse</h2>
<ul>
  <li>Keep one copy of an equation and generate the others. A doc comment built from the paper can't drift from it.</li>
  <li>Put the rules where every change meets them. A compile error applies to a coding agent and a tired human the same way.</li>
  <li>Make exceptions write down their reason. An <code>opt_out</code> with a sentence attached is something a reviewer can disagree with.</li>
  <li>Publish the coverage of each build separately, especially the one people open first.</li>
  <li>Treat a trace link as a claim until someone has read both ends.</li>
</ul>
<p>The code is AGPL licensed, and the GUI runs in the browser if you want to poke at it.</p>
`.trim(),
  },
  {
    id: "fallback-blog-21",
    slug: "ai-in-clinical-data-management-show-me-the-source",
    title: "AI in clinical data management: show me the source",
    dek: "What's being used in clinical data management, what changed since 2024, and my guesses through 2031. Bring the source footnote.",
    pillar: "clinical-data-engineering",
    tags: "ai, clinical-data-management, clinical-data-engineering, cdisc, usdm, data-quality",
    published: true,
    reading_time_minutes: 14,
    hero_image_url: null,
    created_at: new Date("2026-11-16T17:00:00.000Z"),
    updated_at: new Date("2026-11-16T17:00:00.000Z"),
    body: `
<p>Imagine a protocol amendment has changed a visit window.</p>
<p>The form needs updating. The edit checks need updating. The test cases and mapping specifications would also like a word. Somewhere, a spreadsheet continues to describe the previous version of the study. Nobody has told the spreadsheet. It is having a good day.</p>
<p>That is where my mind goes when someone says artificial intelligence will make clinical research more efficient.</p>
<p>I&#39;m interested. There is plenty of work here that a person should be delighted to stop doing. Finding the same requirement in several documents comes to mind. So does assembling a review listing so someone can finally begin reviewing it.</p>
<p>But I want to follow the work past the demonstration. After the software produces an answer, somebody has to decide whether it belongs in the study. If that person spends an afternoon repairing a draft that took twelve seconds to generate, we should include the afternoon in the calculation.</p>
<p>Clinical data management lives between the study somebody intended and the data everybody eventually has to explain. That makes it a useful place to examine what AI can do now, what changed over the past two years, and what might come next.</p>
<h2>What changed since 2024</h2>
<p>The easy story would be that two years ago we had experiments, and now we have products. Unfortunately for the easy story, the products were already there.</p>
<p>Medidata <a href="https://www.3ds.com/newsroom/press-releases/medidata-launches-clinical-data-studio-leveraging-ai-modernize-data-experience-clinical-trials">launched Clinical Data Studio in June 2024</a>, describing AI-assisted reconciliation and anomaly detection alongside data integration and review. EMA adopted its <a href="https://www.ema.europa.eu/en/scientific-guidelines/use-artificial-intelligence-ai-medicinal-product-lifecycle">reflection paper on AI in the medicinal product lifecycle</a> that September. By late 2024, both the technology and the questions about using it responsibly were well underway.</p>
<p>What I see changing through 2025 and 2026 is how much of the workflow the software is being asked to handle. The examples include organizations describing their implementations, review systems preparing queries, and agents intended to configure parts of a study.</p>
<p>That is a change in responsibility. An answer in a chat window can be read and discarded. A proposed database change needs a different inspection. We need to know what the software read, which interpretation it used, and what accepting its suggestion would change.</p>
<p>These examples don&#39;t tell us how widely every capability has been adopted. They do give us more to discuss than whether a model can summarize a document. Increasingly, the question is what happens when we let it participate in the work.</p>
<h2>What we are calling AI</h2>
<p>Several different technologies have been given the same name. This has been convenient for the people selling them and less convenient for the people testing them.</p>
<p>An empty required field can be found with an ordinary rule. A model looking for unusual site data has a different job. A language model proposing a form has another one. I would assess them differently:</p>
<ul>
<li><strong>Rules and metadata-driven automation</strong>: Required fields, visit assignments, unit conversions. Check whether the rule matches the specification and handles exceptions.</li>
<li><strong>Statistical methods and machine learning</strong>: Unusual patterns, review priorities, coding suggestions. Check missed issues, false alarms and performance across studies or sites.</li>
<li><strong>Document extraction, OCR and language models</strong>: Reading protocol tables, lab documents and clinical notes. Check agreement with the source, including footnotes and missing information.</li>
<li><strong>Retrieval-augmented generation, or RAG</strong>: Answering questions using selected documents. Check whether the right version was retrieved and the passage supports the answer.</li>
<li><strong>Agents with access to tools</strong>: Carrying out a limited sequence of tasks. Check permissions, proposed changes and recovery when a step fails.</li>
</ul>
<p>RAG retrieves material for a language model to use when answering. It can make an answer easier to inspect. It can also retrieve the wrong passage, or miss the one that matters. <a href="https://learn.microsoft.com/en-us/azure/foundry/concepts/retrieval-augmented-generation?view=foundry-classic">Microsoft&#39;s documentation</a> describes the possibility of incomplete or inaccurate answers even with grounding.</p>
<p>For a study, finding a protocol is a start. Finding the applicable amendment and the footnote that changes the meaning of the table is better. A citation is useful when you open it and discover that it supports the sentence beside it.</p>
<h2>What&#39;s in use, and what&#39;s on the way</h2>
<p>There are implementation accounts worth reading. In <a href="https://www.iconplc.com/insights/blog/2025/04/10/partnered-perspective-2025-medidata-next-conference">April 2025, ICON described Clinical Data Studio as its primary data review platform</a>, with AI-supported review alongside statistical models and integrated data. That is an account from the organization using the system. It doesn&#39;t separate the benefit of the model from the benefit of bringing the data together and changing the process.</p>
<p>The individual products are getting more specific, too. <a href="https://www.medidata.com/en/data-experience/clinical-data-studio-data-surveillance/">Medidata&#39;s data surveillance offering</a> describes multi-source review, AI-assisted reconciliation and query workflows. <a href="https://www.veeva.com/resources/veeva-dqs-cleans-data-for-more-than-1-million-subjects-across-over-1000-studies/">Veeva reported in October 2026</a> that DQS had aggregated and cleaned data across more than 1,000 studies. That indicates vendor-reported scale; it doesn&#39;t mean every automated query was generated by AI.</p>
<p><a href="https://who-umc.org/whodrug/whodrug-global/applications-and-services/koda/">UMC&#39;s WHODrug Koda</a> applies machine learning to drug coding through an API or web application. <a href="https://cluepoints.com/solutions/intelligent-query-detection-iqd/">CluePoints&#39; Intelligent Query Detection</a> describes cross-domain discrepancy detection with supporting evidence and editable query text. CluePoints reports evaluation across at least 100 production studies. Those are defined tasks and attributed claims, which give a team somewhere to begin its own evaluation.</p>
<p>Then there is <a href="https://www.veeva.com/resources/new-veeva-study-builder-agent-to-configure-clinical-studies-in-as-little-as-one-day/">Veeva&#39;s Study Builder Agent</a>, announced to configure forms, visits, edit checks and listings from a protocol using organizational standards and USDM. Early-adopter availability is planned for December 2026. As I write this in November, December remains next month. The future is very good at arriving on a slide before it arrives in a working system.</p>
<p>I also appreciate a specific boundary in <a href="https://docs.oracle.com/en/industries/life-sciences/ai-agents/aiaug/overview-life-sciences-ai-agents.html">Oracle&#39;s Life Sciences AI Agents documentation</a>. It describes connected oversight and planning, then states that the application uses standard analytics and rule-based logic and does not alter or calculate clinical measurements. That helps me understand the intended use.</p>
<p>None of these sources gives us a comparison of the products on the same study. To establish time saved, we still need to count the work of review and correction. Preferably before purchasing the celebratory cake.</p>
<h2>The protocol still needs interpretation</h2>
<p>A protocol describes what the study intends to do. A database needs explicit instructions about what to collect and when. There is room for a surprising amount of disagreement between those two things.</p>
<p>A language model could help draft that translation. Each proposed assessment should point to the passage that supports it. When the protocol leaves something unresolved, the proposal should leave it unresolved too. &quot;The protocol doesn&#39;t specify this&quot; can save a team a great deal of trouble.</p>
<p>Suppose a fictional device study requires an assessment at follow-up, with a timing exception in a footnote. The assistant needs to carry that exception into the proposed visit assignment and tests. A beautifully labeled form at the wrong visit is still at the wrong visit.</p>
<p>CDISC&#39;s <a href="https://www.cdisc.org/ddf">Digital Data Flow work and Unified Study Definitions Model</a> help represent study design in a machine-readable form. That gives downstream systems a shared structure to consume. The <a href="https://cdisc-org.github.io/data-definition-engine/">CDISC Data Definition Engine</a> generates Define-XML and ODM CRF artifacts from USDM-based inputs and supporting metadata. Its documentation labels it under development and describes incomplete concept coverage and visit links that may need manual refinement.</p>
<p>I like being told where the manual work remains. A missing piece is easier to plan for when it has been admitted to exist.</p>
<h2>A number needs a history</h2>
<p>Reading clinical notes into structured fields is another promising use. It also makes a good case for looking closely at what an accuracy score means.</p>
<p>A <a href="https://pubmed.ncbi.nlm.nih.gov/41859030/">2026 radiation oncology study</a> examined extraction from medical notes into structured CRFs. It included 100 patients: 90 for prompt development and 10 for independent testing. The authors reported 83.8% matching accuracy in the test dataset. They also found that approximately 7.5% of routinely collected test data disagreed with an independent manual review.</p>
<p>The reference data needed checking too. That is an important part of the result. Someone had to establish which values were right before the model&#39;s performance could mean much.</p>
<p>With 10 patients in the independent test set, I would be careful about extending the finding to another specialty or workflow. I&#39;d also want to examine the errors by field. A formatting difference and an invented measurement should not disappear into the same average. The review screen needs to show the proposed value beside its source and allow a value to remain unknown.</p>
<p>Sometimes the useful technology is a better connection between systems. FDA&#39;s <a href="https://www.fda.gov/science-research/advancing-regulatory-science/source-data-capture-electronic-health-records-ehrs-using-standardized-clinical-research-data">OneSource research</a> demonstrated structured EHR-to-EDC transfer using interoperability standards. If a value is already structured and available, I&#39;d first investigate transferring it directly. Asking a model to reconstruct it from prose introduces another opportunity to get it wrong.</p>
<p>Wearables and electronic patient-reported assessments deserve the same attention to how data was produced. A sensor stream might be incomplete because the participant wasn&#39;t wearing the device. It might have another explanation. Before asking AI to explain a trend, I want to understand the acquisition method and algorithm version. FDA&#39;s <a href="https://www.fda.gov/regulatory-information/search-fda-guidance-documents/digital-health-technologies-remote-data-acquisition-clinical-investigations">guidance on digital health technologies for remote data acquisition</a> is relevant to that collection layer.</p>
<p>The summary can be fluent while the measurement is misunderstood.</p>
<h2>Somebody has to answer the query</h2>
<p>An adverse event, a medication and a lab result may each look reasonable on their own. Together, they may deserve attention. Medidata&#39;s <a href="https://www.medidata.com/en/data-experience/clinical-data-studio-medical-monitoring/">medical monitoring documentation</a> describes biomedical knowledge graphs and AI-assisted reconciliation for contextual review.</p>
<p>This is work I&#39;d like software to help with. Bringing the relevant records together can give a reviewer more time to consider what they mean. A possible relationship still needs examining before it becomes a query somebody at a site must answer.</p>
<p>Imagine an adverse-event record with a partial onset date. A medication appears to have started earlier. The tool should preserve the partial date and show the uncertainty. Completing the date because it makes the comparison easier would give us a tidier fiction. If an analysis has a prespecified imputation rule, that belongs in a documented derivation, with the source preserved.</p>
<p>Coding needs similar care. An ambiguous term still needs a disposition. A dictionary update needs checking against the study&#39;s coding conventions. A suggestion can read very well and still be the wrong match.</p>
<p>I would count the important issues resolved and the time needed to resolve them. I&#39;d count the weak suggestions the reviewer had to dismiss, too. A system that manufactures unnecessary queries has found a way to move its workload into somebody else&#39;s inbox. That person is unlikely to call this progress.</p>
<h2>Checking the work still counts as work</h2>
<p>AI can propose a mapping or draft transformation code. The result needs checks that can be rerun independently of its explanation. <a href="https://www.cdisc.org/core">CDISC&#39;s Open Rules and CORE work</a> provides machine-executable conformance rules and an execution engine, with a defined scope. Passing an implemented rule doesn&#39;t establish that the data can answer the endpoint question.</p>
<p>Generated tests deserve scrutiny as well. An assistant can misunderstand a visit-window rule, implement its misunderstanding, and then write a test that agrees. Everything passes. The protocol remains unconvinced. Expected results need their own grounding and review.</p>
<p>An <a href="https://formative.jmir.org/2026/1/e100769">October 2026 study of clinical trial data pipeline tasks</a> found benefits from curated domain context in a synthetic evaluation. Its workflow-guided approach did not outperform flat context loading on the standard task panel. I take that as a reason to compare an elaborate agent arrangement with a simpler baseline. More coordination creates more things to debug.</p>
<p>The guidance gives us useful places to start. FDA and EMA&#39;s <a href="https://www.fda.gov/media/189581/download">January 2026 good AI practice principles for drug development</a> address context of use, governance, performance assessment and lifecycle management, including the complete system and its interaction with people.</p>
<p>FDA&#39;s <a href="https://www.fda.gov/regulatory-information/search-fda-guidance-documents/considerations-use-artificial-intelligence-support-regulatory-decision-making-drug-and-biological">January 2025 AI guidance</a> remains listed as draft guidance. Its proposed credibility framework concerns AI producing information to support regulatory decisions about drugs and biological products. That scope matters when discussing medical-device studies.</p>
<p>The final <a href="https://www.fda.gov/regulatory-information/search-fda-guidance-documents/e6r3-good-clinical-practice-gcp">ICH E6 Good Clinical Practice guidance</a> emphasizes quality by design and proportionate, risk-based approaches. FDA&#39;s <a href="https://www.fda.gov/regulatory-information/search-fda-guidance-documents/electronic-systems-electronic-records-and-electronic-signatures-clinical-investigations-questions">October 2024 guidance on electronic systems, records and signatures</a> addresses the system in which the AI feature operates. <a href="https://www.nist.gov/publications/artificial-intelligence-risk-management-framework-generative-artificial-intelligence">NIST&#39;s Generative AI Profile</a> adds a voluntary, cross-sector engineering perspective. These documents have different purposes. None is a blanket approval of clinical AI.</p>
<p>For an evaluation, I&#39;d start with a narrow task and reference cases reviewed by people who understand the study. Give the system ambiguous language, missing information and an amendment. Look at missed critical items and unsupported interpretations. Measure the reviewer&#39;s complete task, including corrections.</p>
<p>Then change something. Update the source document. Deny access to a required file. Let a tool fail. See whether the system leaves an intelligible problem for someone to resolve. Keep the inputs and software versions needed to investigate the result afterward.</p>
<p>The team also needs to understand where study content goes, who can retrieve it and what ends up in logs. A synthetic example can test a workflow without establishing that the deployment is suitable for participant data.</p>
<p>And give the reviewer enough time to disagree. Putting a person between the software and an Approve button only helps if the person has the evidence and authority to use their judgment.</p>
<h2>My guesses through 2031</h2>
<p>These are my expectations as of November 2026. They are speculation, with dates attached so they can eventually embarrass me in an orderly fashion.</p>
<p>Through 2028, I expect more assistance inside the EDC, coding and review systems teams already use. A proposed match with the dictionary context attached is useful. So is a discrepancy suggestion with the source records already open. Moving an answer out of a separate chat window and back into the working system is another handoff somebody has to manage.</p>
<p>I put more confidence in these limited tasks than in a broadly autonomous study builder. The output is easier to inspect, and the team has somewhere to record its decision.</p>
<p>I also expect evaluation to become a recurring part of the workload. A changed model, terminology package or document parser could change the result while leaving the button exactly where it was. Teams will need to know when their reference cases should be rerun. Saving the prompt won&#39;t describe the whole system.</p>
<p>I would revise that outlook if independent evaluations showed that correction routinely consumes the time saved. A faster draft can produce a slower afternoon.</p>
<p>From 2029 through 2031, my stronger bet is on reuse of structured study definitions. AI could help interpret a legacy document or propose an amendment, while accepted specifications carry the decisions into downstream artifacts and tests. The USDM and metadata work discussed earlier gives that direction a technical basis.</p>
<p>A changed visit window could trigger an impact assessment covering forms, rules and mappings. The software could prepare related revisions together and leave the unresolved interpretation questions with the people qualified to answer them. I&#39;d be pleased to see that work well.</p>
<p>It will depend on maintained metadata and usable integrations. Decisions scattered across meeting notes and undocumented scripts will be difficult to reconstruct reliably. I expect uneven progress, with reusable standards helping some teams automate a defined workflow long before others can do the same for a heavily customized study.</p>
<p>I am less confident about predicting largely autonomous study builds or database lock. Incomplete evidence and responsibility for the final result remain difficult questions. I would need stronger performance evidence across studies, including their inconvenient exceptions, before putting a date on broad autonomy.</p>
<h2>The person behind the field</h2>
<p>Clinical data management knowledge matters here because somebody has to recognize when a plausible result answers the wrong question. A field can be easy to collect and useless for the intended endpoint. A mapping can look sensible while losing a distinction the analysis needs.</p>
<p>I think that expertise will be especially useful when it becomes something other people can inspect and software can use: a clear specification, a documented decision, a test case with an expected result somebody has thought through.</p>
<p>I&#39;m optimistic about software doing more of the assembly work. Bring the changed passage and affected specifications together. Draft the proposed revision. Give the reviewer time to consider it, with a way to correct it when necessary.</p>
<p>And count the unnecessary questions we stop sending to sites. Somewhere, a person has to answer each one while doing the rest of their job. Before the data became a row, another person gave part of their day to a study. I&#39;d like the technology to help us make good use of both people&#39;s time.</p>
<p><em>Sources and availability checked November 16, 2026. Product and implementation claims are attributed to their sources. The outlook through 2031 is my own speculation.</em></p>
`.trim(),
  },
  {
    id: "fallback-blog-1",
    slug: "cdisc-odm-sdtm-clinical-data-pipelines",
    title: "Architecting CDISC ODM & SDTM Clinical Data Pipelines",
    dek: "How to stream CDISC ODM XML into submission-style SDTM datasets in bounded memory, with the same output on every run.",
    pillar: "clinical-data-engineering",
    tags: "cdisc, odm, sdtm, edc, fda, clinical-data-systems",
    published: true,
    reading_time_minutes: 8,
    hero_image_url: null,
    created_at: new Date("2026-03-01T00:00:00.000Z"),
    updated_at: new Date("2026-03-01T00:00:00.000Z"),
    body: `
<h2>Why DOM parsers run out of memory</h2>
<p>Electronic Data Capture (EDC) systems export large XML files in the <strong>CDISC Operational Data Model (ODM)</strong> format. Once a study reaches hundreds of sites and tens of thousands of subject records, a DOM parser that builds the whole document as an in-memory tree gets into trouble: multi-gigabyte heaps, long garbage collection pauses, latency spikes, and serverless workers that crash under peak load.</p>

<p>In a clinical study a failed ingestion costs more than an operations ticket. A failed extract delays monitoring audits, holds up interim safety reviews, and puts database lock deadlines, which are set by submission windows, at risk.</p>

<h2>Streaming the XML instead</h2>
<p>An event-driven SAX parser handles the study one record at a time. The tokenizer walks through the document and emits a typed event each time an element opens or closes, so the whole archive never sits in memory.</p>

<h3>Bounded memory</h3>
<p>Each study event, form definition, item group and item compiles straight into a typed domain object. The heap stays under 50 MB whether the incoming file is 5 megabytes or 5 gigabytes:</p>

<pre><code class="language-typescript">
interface ItemDataRecord {
  itemOID: string;
  value: string;
  transactionType?: "Insert" | "Update" | "Upsert";
  auditRecord?: {
    userRef: string;
    dateTimeStamp: string;
    reasonForChange?: string;
  };
}

interface ClinicalSubjectStream {
  studyOID: string;
  metaDataVersionOID: string;
  subjectKey: string;
  items: AsyncIterable&lt;ItemDataRecord&gt;;
}
</code></pre>

<p>Because the pipeline is a stream, a worker can push back on the upstream broker whenever the database starts throttling writes, so buffers never pile up.</p>

<h2>Mapping to SDTM</h2>
<p>The FDA and PMDA require <strong>CDISC SDTM</strong> for human drug submissions. Turning operational EDC extracts into tabulation domains (such as Demographics <code>DM</code>, Adverse Events <code>AE</code> and Vital Signs <code>VS</code>) takes several normalization passes:</p>

<ul>
  <li>Check coded values against the quarterly NCI EVS codelists, pinned to one snapshot version.</li>
  <li>Turn partial dates into valid ISO 8601 character values for SDTM without silently truncating them.</li>
  <li>Hash the inputs to every derived observation with SHA-256, Part 11 style, so a reviewer can check where a record came from and spot tampering.</li>
</ul>

<h3>Provenance for every record</h3>
<p>Database transaction logs are volatile, so the pipeline doesn't rely on them. Every transformed observation carries a hash that links the tabulation record back to its source ODM XML token offset and to the version of the rule that produced it:</p>

<pre><code class="language-typescript">
interface ProvenanceCertificate {
  sourceOID: string;
  mappingRuleId: string;
  ruleVersion: string;
  sourceInputHash: string; // SHA-256 digest of raw ODM token
  compiledAtUtc: string;
}
</code></pre>

<h2>Load test results</h2>
<p>In an automated load test against a 1.2 GB CDISC ODM study export with 45,000 subject visits, the streaming pipeline finished the whole SDTM transformation in 14.2 seconds on a single vCPU container, and memory peaked at 38.4 MB. The old DOM parser crashed on the same workload with an unrecoverable heap exhaustion error after allocating 2.8 GB.</p>

<p>The <a href="/case-studies/cadence-clinical">Cadence Clinical</a> case study and the <a href="/case-studies/clinical-data-mapper">Clinical Data Mapper</a> architecture show the boundaries that keep the audit surface small. To watch form rules compile as you edit them, open <a href="/crf">CRF Studio</a>.</p>
`.trim(),
  },
  {
    id: "fallback-blog-2",
    slug: "statecharts-invariant-verification-high-assurance-frontends",
    title: "Statecharts and Invariant Verification in High-Assurance Frontends",
    dek: "Modelling frontend UI state as a statechart, so a high-stakes workflow has no impossible states and no unreachable ones.",
    pillar: "formal-verification",
    tags: "formal-methods, verification, statecharts, invariants, tla, distributed-systems",
    published: true,
    reading_time_minutes: 8,
    hero_image_url: null,
    created_at: new Date("2026-03-05T00:00:00.000Z"),
    updated_at: new Date("2026-03-05T00:00:00.000Z"),
    body: `
<h2>Boolean flags multiply states</h2>
<p>High-assurance frontends (clinical dosing calculators, radiation oncology planners, medical telemetry consoles) often track state with separate boolean flags such as <code>isLoading</code>, <code>isError</code> and <code>isSubmitting</code>. The combinations grow exponentially. Four independent flags allow 16 states, and only four or five of them are valid clinical operations.</p>
<p>Sooner or later the impossible states show up in production: a stale error dialog drawn over a spinning loader, or a submit button that re-enables while the request is still in flight. In a consumer web app, the user refreshes the page. In regulated medical software, an ambiguous screen can lead to a duplicate dispense or a dose calculation nobody verified.</p>

<h2>Statecharts as the contract</h2>
<p>A <strong>statechart</strong> is a hierarchical state machine. Define the UI as one and its transitions become deterministic and closed. Every valid state, every permitted event and the full transition matrix are written down as the contract:</p>

<pre><code class="language-typescript">
type DosingWorkflowState =
  | { status: "idle" }
  | { status: "calculating"; inputHash: string }
  | { status: "verified"; dosageMg: number; auditSig: string }
  | { status: "flagged_contraindication"; code: string; rationale: string };

type DosingWorkflowEvent =
  | { type: "INPUT_SUBMITTED"; patientWeightKg: number; serumCreatinine: number }
  | { type: "CALCULATION_SUCCEEDED"; dosageMg: number; auditSig: string }
  | { type: "CONTRAINDICATION_DETECTED"; code: string; rationale: string }
  | { type: "RESET" };
</code></pre>

<h3>Hierarchy</h3>
<p>Statecharts add hierarchy, orthogonal regions and guarded transitions to plain finite state machines. A multi-step wizard doesn't have to flatten into dozens of loose states: nested compound states keep their own invariants without leaking them into the parent.</p>

<h2>Checking the model</h2>
<p>A statechart is a formal object, so it can be checked before any code runs in a browser. Automated state space exploration tests reachability across every possible sequence of user interactions:</p>

<ul>
  <li>No deadlocks: no sequence of states can trap the user without a reset or an exit.</li>
  <li>Safety: the app can never enter <code>dispensed</code> unless it passed through <code>verified</code> with a cryptographic audit signature that hadn't expired.</li>
  <li>Event coverage: an unexpected event that arrives during network lag is either handled or dropped, never left to throw at runtime.</li>
</ul>

<h3>Race conditions removed by construction</h3>
<p>Take the classic typeahead race. A user types query A, then query B. Response B arrives first, and then the stale response A overwrites the view. In a statechart, entering the <code>searching</code> state cancels any pending actor invocations from earlier queries, so the race can't happen and there is no cancellation token to bolt on.</p>

<h2>What adoption takes</h2>
<p>Statecharts ask you to think about discrete transitions before you write any event callbacks in React hooks, and that takes some getting used to. The payoff grows over the life of a system. When clinical requirements change, updating the transition matrix shows the missing edges and unreachable states at compile time.</p>

<p>To see formal verification applied to interactive directed acyclic graphs (DAGs), try the <a href="/proof">Proof Studio</a>, or read about the compiler architecture in the <a href="/case-studies/crf-xl">CRF-XL Case Study</a>. The <a href="/neuro">NeuroRecon 3D Brain Studio</a> checks its simulation invariants live.</p>
`.trim(),
  },
  {
    id: "fallback-blog-3",
    slug: "sub-pixel-canvas-deterministic-browser-physics",
    title:
      "Sub-Pixel Canvas Rasterization and Deterministic 60 FPS Browser Physics",
    dek: "Fixed-timestep physics that runs the same on every screen, sub-pixel rasterization, and a browser game loop that allocates nothing.",
    pillar: "browser-graphics-engineering",
    tags: "browser-physics, canvas, game-loop, webgl, performance, 60fps",
    published: true,
    reading_time_minutes: 8,
    hero_image_url: null,
    created_at: new Date("2026-03-10T00:00:00.000Z"),
    updated_at: new Date("2026-03-10T00:00:00.000Z"),
    body: `
<h2>Variable timesteps cause drift</h2>
<p>Browser displays refresh at very different rates: 60 Hz on phones, 120 Hz on ProMotion laptops, 144 Hz or 240 Hz on gaming monitors. Tie a physics simulation directly to the <code>requestAnimationFrame</code> timestamp deltas and you get integration drift, unpredictable collision tunnelling, and gameplay that differs from one machine to the next.</p>

<p>With Euler integration and a variable <code>dt</code>, two players who enter identical inputs on different machines see their rigid bodies diverge within seconds. In a competitive arcade engine or a physics model that has to be checked, replays stop being reproducible and anti-cheat validation becomes impossible.</p>

<h2>A fixed-timestep accumulator</h2>
<p>To get bit-identical physics at any refresh rate, separate the physics step from the drawing. The simulation advances in fixed slices (here exactly 16.666ms per step), and the renderer interpolates between the previous and current positions:</p>

<pre><code class="language-typescript">
const FIXED_TIMESTEP_MS = 1000 / 60; // Exactly 16.666ms
let accumulator = 0;
let lastTimestamp = performance.now();

function gameLoop(now: number) {
  const frameDelta = Math.min(now - lastTimestamp, 250); // Bound spiral of death
  lastTimestamp = now;
  accumulator += frameDelta;

  while (accumulator &gt;= FIXED_TIMESTEP_MS) {
    integrateRigidBodies(physicsState, FIXED_TIMESTEP_MS);
    resolveCollisions(physicsState);
    accumulator -= FIXED_TIMESTEP_MS;
  }

  // Fractional alpha for butter-smooth visual interpolation
  const alpha = accumulator / FIXED_TIMESTEP_MS;
  renderInterpolated(renderContext, physicsState, alpha);

  requestAnimationFrame(gameLoop);
}
</code></pre>

<h3>Interpolating between ticks</h3>
<p>The fraction <code>alpha</code> says how far the renderer is between the previous physics tick and the current one. Interpolate position and rotation with <code>lerp(prevPos, currPos, alpha)</code> and a 144 Hz monitor draws smooth frames with no jitter, while the physics underneath runs at a locked 60 Hz.</p>

<h2>Allocating nothing in the loop</h2>
<p>Garbage collection spikes cause most of the micro-stutters and dropped frames in busy 2D canvas scenes. Creating temporary objects, such as coordinate vectors, inside the inner simulation loop makes the runtime collect garbage often.</p>

<h3>TypedArray pools and ring buffers</h3>
<p>Allocate contiguous <code>Float64Array</code> pools and circular ring buffers once, when the engine starts, and gameplay allocates no memory at all:</p>

<pre><code class="language-typescript">
class ParticleRingBuffer {
  private readonly positions: Float64Array; // [x0, y0, vx0, vy0, ...]
  private head = 0;

  constructor(public readonly capacity: number) {
    this.positions = new Float64Array(capacity * 4);
  }

  spawn(x: number, y: number, vx: number, vy: number): void {
    const idx = (this.head % this.capacity) * 4;
    this.positions[idx] = x;
    this.positions[idx + 1] = y;
    this.positions[idx + 2] = vx;
    this.positions[idx + 3] = vy;
    this.head++;
  }
}
</code></pre>

<h2>Sharp canvases on high-DPI screens</h2>
<p>On high-DPI displays (such as Apple Retina panels with <code>devicePixelRatio = 2</code> or <code>3</code>), a canvas sized the naive way comes out blurry. Scale the backing buffer by the device pixel ratio and hold the CSS size fixed, and the canvas rasterizes crisply at the sub-pixel level, with proper anti-aliasing.</p>

<p>To see these physics loops and memory pools running, play the <a href="/arcade/quasi-puzzler">Quasi-Perfect Puzzler</a> or work through the physics obstacles in <a href="/arcade/retro-labyrinth">Retro Labyrinth</a>. The maths behind them is in the <a href="/work/laser-loon">Laser Loon Architecture</a>.</p>
`.trim(),
  },
  {
    id: "fallback-blog-4",
    slug: "ast-compilers-vs-regex-clinical-form-validation",
    title: "Why AST Compilers Replace Regex in Clinical Form Validation",
    dek: "Why regular expressions break down on clinical edit checks that an auditor will question, and how compiling each rule to an Abstract Syntax Tree gives it one defined meaning.",
    pillar: "formal-verification",
    tags: "ast-compilers, compilers, parsing, formal-methods, json-schema, validation",
    published: true,
    reading_time_minutes: 8,
    hero_image_url: null,
    created_at: new Date("2026-03-15T00:00:00.000Z"),
    updated_at: new Date("2026-03-15T00:00:00.000Z"),
    body: `
<h2>Where regular expressions break</h2>
<p>Validation on electronic Case Report Forms (eCRF) for multi-cohort drug trials involves arithmetic formulas that depend on each other, consistency checks across forms, and comparisons with earlier visits. Teams often try to patch these rules with complicated regular expressions, and soon run into catastrophic backtracking, patterns nobody can maintain, and checks that quietly let bad values through.</p>

<p>A regex reads characters. It knows nothing about the rule's syntax, scope or operator precedence. When an investigator writes an expression such as <code>LAB.CREATININE &gt; 1.5 AND (VISITA.DOSE != NULL OR LAB.ALT &gt; 3 * UPPER_LIMIT)</code>, a regular expression can't build an evaluation context, check types or promise to terminate, and it risks catastrophic backtracking (ReDoS) that freezes the investigator's browser tab.</p>

<h2>A domain-specific AST evaluator</h2>
<p>Our clinical schema engine turns rule expressions into <strong>Abstract Syntax Trees (ASTs)</strong> instead of matching strings. A deterministic scanner tokenizes each rule, and the parser builds a recursive tree of nodes:</p>

<pre><code class="language-typescript">
type ASTNode =
  | { type: "Literal"; value: string | number | boolean }
  | { type: "Identifier"; fieldRef: string }
  | { type: "BinaryExpression"; operator: "+" | "-" | "*" | "/" | "&gt;" | "&lt;" | "=="; left: ASTNode; right: ASTNode }
  | { type: "LogicalExpression"; operator: "AND" | "OR"; left: ASTNode; right: ASTNode }
  | { type: "FunctionCall"; name: string; args: ASTNode[] };
</code></pre>

<h3>Recursive descent parsing</h3>
<p>A hand-written recursive-descent parser enforces operator precedence (arithmetic before relational, relational before logical) without <code>eval()</code> or <code>new Function()</code>. Variable references bind to an immutable trial dataset scope, so evaluation is a pure fold over the syntax tree.</p>

<h2>Bounded time and a record of every result</h2>
<p>Validation runs in the coordinator's browser during a live subject visit, so every rule has to finish in bounded time. The AST traversal allows no unbounded recursion and no circular loops:</p>

<ul>
  <li>Before anything runs, the rule graph is checked for cyclic dependencies between form fields.</li>
  <li>Tree depth is capped at 32 levels, so evaluation finishes in under 1 millisecond per form item.</li>
  <li>Every evaluation produces a derivation tree you can inspect, showing <em>why</em> a check failed: the kind of traceability a Part 11 reviewer looks for.</li>
</ul>

<h3>No ReDoS, and a derivation for every warning</h3>
<p>A regular expression can backtrack exponentially on hostile or unusual input. Recursive AST evaluation is linear, $O(N)$ in the number of nodes in the syntax tree. If an FDA audit asks about an edit check warning from eighteen months earlier, the system can rebuild the exact derivation tree that raised it.</p>

<h2>Trying it</h2>
<p>Moving from regular expressions to AST compilation removed hundreds of silent validation escapes across our clinical form pipelines. The same compiler runs in the client-side form wizards and in the server-side batch ETL validation, so a rule evaluates bit for bit the same in both.</p>

<p>You can design eCRF forms and watch the AST rules evaluate as you type in <a href="/crf">CRF Studio</a>. The <a href="/case-studies/crf-xl">CRF-XL Case Study</a> covers AST compilation in clinical pipelines in more depth, and <a href="/proof">Proof Studio</a> has the formal proofs.</p>
`.trim(),
  },
  {
    id: "fallback-blog-5",
    slug: "pipelines-that-survive-an-audit",
    title: "Pipelines That Survive an Audit",
    dek: "An inspector asks you to prove what your pipeline did to one record on one date. Most pipelines can't answer.",
    pillar: "clinical-data-engineering",
    tags: "cdisc, 21-cfr-part-11, audit-trail, controlled-terminology, clinical-data-systems, provenance",
    published: true,
    reading_time_minutes: 9,
    hero_image_url: null,
    created_at: new Date("2026-09-19T00:00:00.000Z"),
    updated_at: new Date("2026-09-19T00:00:00.000Z"),
    body: `
<h2>Working is the easy half</h2>
<p>A clinical data pipeline that transforms EDC exports into submission-ready datasets is a solved engineering problem. Parse, map, validate, emit. The hard half arrives eighteen months later, when someone asks why subject 4021's visit date changed between two extracts, and the honest answer is that nobody knows.</p>
<p>A regulatory inspection checks whether you can demonstrate what the software did to a specific record at a specific time, and show that the demonstration itself wasn't edited afterwards. Correct software doesn't give you that for free. It has to be designed in, and it can't be added under deadline.</p>

<h2>Three properties that must be structural</h2>
<p><strong>1. Every value carries its provenance.</strong> A transformed value that doesn't know where it came from proves nothing. Store each value together with its source record, the rule that produced it, and the version of that rule.</p>

<pre><code class="language-typescript">
interface DerivedValue&lt;T&gt; {
  value: T;
  sourceOID: string;        // the ODM item this came from
  ruleId: string;           // which mapping produced it
  ruleVersion: string;      // pinned, never "latest"
  derivedAt: string;        // ISO 8601, UTC
  inputHash: string;        // hash of the inputs, not the output
}
</code></pre>

<p>Hashing the <em>inputs</em> rather than the output is the part people get backwards. An output hash proves the value has not been tampered with. An input hash proves the value is reproducible: re-run the pinned rule against the same inputs and you must get the same answer. Only the second one survives being asked "show me."</p>

<p><strong>2. Controlled terminology is pinned, not fetched.</strong> NCI EVS publishes updates quarterly. A pipeline that resolves codelists at runtime produces different output on different days from identical input, and the difference is invisible until an inspector diffs two extracts. Pin the dictionary version per study, store it alongside the data, and treat a terminology upgrade as a deliberate migration with its own record.</p>

<p><strong>3. The audit trail is append-only or it is decorative.</strong> If the process that writes audit records can also update or delete them, the trail proves nothing beyond the good intentions of whoever held the credentials. This is the single most common gap, and it is usually justified by a cleanup job that "only removes duplicates."</p>

<h2>The failure that is hardest to catch</h2>
<p>A pipeline that fails loudly is a good pipeline. The dangerous one succeeds while doing nothing.</p>
<p>Fallback behaviour is the usual culprit. A service that substitutes static content when a query fails is correct at runtime: a visitor should still get a page. Run that same code at build time and it bakes the fallback into an artifact that ships as though it were real, and every downstream check passes, because from the outside a complete dataset and a complete <em>substitute</em> dataset are indistinguishable.</p>
<p>The rule worth internalising: <strong>gate on build versus runtime, not on production versus non-production.</strong> A production build satisfies every "is this production?" check while having no business touching a database at all. Make the build fail on an unreachable data source, and make an empty-but-successful query a non-failure, because those two states are different and conflating them produces either false alarms or false confidence.</p>

<h2>What to test</h2>
<p>Conformance suites check that output matches a schema. They do not check that the output is <em>this</em> input's output. Add tests that:</p>
<ul>
  <li>Re-run a pinned rule against a stored input hash and assert byte equality with the recorded result.</li>
  <li>Attempt to update an audit row and assert the write is rejected: not that it is "not done", that it <em>cannot</em> be done.</li>
  <li>Assert the build exits non-zero when the data source is unreachable. A green build is only evidence if a red one was possible.</li>
</ul>
<p>That last one is the test people skip, because it feels like testing the framework. What it tests is the one assumption every other test rests on.</p>

<p>The <a href="/case-studies/crf-xl">CRF-XL</a> and <a href="/case-studies/clinical-data-mapper">clinical data mapper</a> case studies walk through the AST and streaming-transform mechanics; <a href="/case-studies/cadence-clinical">Cadence Clinical</a> covers the hexagonal boundary that keeps the audit surface small enough to reason about. You can drive the rule evaluator directly at <a href="/crf">/crf</a>.</p>
`.trim(),
  },
  {
    id: "fallback-blog-6",
    slug: "typography-as-accessibility-infrastructure",
    title: "Typography Is Infrastructure, Not Decoration",
    dek: "Treating a typeface as a brand decision rather than a reading system is a defensible choice, right up until you watch someone you love fail to read your page.",
    pillar: "accessibility-engineering",
    tags: "accessibility, typography, dyslexia, wcag, cls, opendyslexic, cognitive-load",
    published: true,
    reading_time_minutes: 8,
    hero_image_url: null,
    created_at: new Date("2026-09-19T00:00:00.000Z"),
    updated_at: new Date("2026-09-19T00:00:00.000Z"),
    body: `
<h2>The part a checklist will not tell you</h2>
<p>An automated accessibility audit will confirm your contrast ratios and your heading order. It will pass a page that is exhausting to read, because the properties that make prose readable for a dyslexic reader (glyph disambiguation, character orientation, line rhythm, the absence of reflow) are not in the checklist.</p>
<p>The tooling can only check what it can measure. Contrast is measurable from a pair of colours. Whether <strong>b</strong>, <strong>d</strong>, <strong>p</strong> and <strong>q</strong> are rotationally confusable in a given typeface is a property of the letterforms, and no linter has an opinion about it.</p>

<h2>Three jobs, three typefaces</h2>
<p>The instinct is to pick one accessible font and apply it everywhere. That trades one compromise for another, because headings and body prose are doing different work.</p>
<ul>
  <li><strong>Headings: Lexend.</strong> Designed around reading-speed research, with expanded spacing and distinct silhouettes. Headings are scanned, not read; silhouette matters more than fine detail.</li>
  <li><strong>Prose and UI: Atkinson Hyperlegible.</strong> Commissioned by the Braille Institute specifically to disambiguate the pairs that collapse in most grotesques: uppercase I, lowercase l, and the numeral 1. Body text is read linearly, so per-character certainty is what counts.</li>
  <li><strong>Opt-in mode: OpenDyslexic.</strong> Weighted bottoms anchor each glyph's orientation, which is what prevents the rotational flipping that makes letters "swim".</li>
</ul>
<p>OpenDyslexic is an <em>option</em> on purpose. The evidence for dyslexia-specific typefaces is mixed, and imposing one on every reader substitutes a different assumption for the one you removed. Making it a one-click persistent toggle respects that the reader knows their own needs better than the research aggregate does.</p>

<h2>Layout shift is an accessibility bug</h2>
<p>Layout shift usually gets filed under performance. A reader who has lost their place in a paragraph because the page reflowed has to find it again. For a fluent reader that costs a fraction of a second. For someone who is decoding effortfully, it can mean restarting the paragraph. Cumulative Layout Shift is a cognitive cost first and a performance metric second, and a font switch is the most disruptive shift there is, because it moves every line simultaneously.</p>
<p>So a typography toggle has an unusually strict requirement: it must produce no layout shift at all. That rules out swapping a stylesheet and hoping metrics are close, and it rules out reading the preference in an effect after hydration; by then the first paint has already happened in the wrong font.</p>

<pre><code class="language-typescript">
// Measure before paint, not after mount.
// Reading persisted preference in an effect guarantees a flash: the
// server-rendered markup has already committed to the default face.
const mode = useSyncExternalStore(
  subscribeToTypographyMode,
  getTypographyMode,      // client snapshot
  getServerTypographyMode // server snapshot - must not read storage
);
</code></pre>

<p>The general technique: precompute text layout against known font metrics rather than letting the browser discover them, so the space a block will occupy is decided before anything renders into it. Swapping the face then changes glyphs without moving lines.</p>

<h2>Why this is worth the effort</h2>
<p>Accessible typography is usually justified as compliance, which is true and also the least interesting reason. The honest version is narrower: someone specific could not read the thing you made, and you could fix it.</p>
<p>The techniques generalise to a reader with a migraine, a reader on a phone in sunlight, or a reader in their fourth hour of a long shift. But they generalise <em>because</em> they were designed for a hard case rather than an average one. Designing for the average produces the geometric grotesque everyone already ships.</p>

<p>The full build (the tripartite hierarchy, the zero-FOUT initialisation, and the Pretext reflow engine) is documented in <a href="/case-studies/designing-for-my-brother">Designing for My Brother</a>.</p>
`.trim(),
  },
  {
    id: "fallback-blog-7",
    slug: "what-agent-first-tooling-actually-requires",
    title: "What Agent-First Tooling Actually Requires",
    dek: "Most repositories that claim to be agent-ready have documented their conventions and wired none of them. An agent reads the document and believes it.",
    pillar: "agent-first-dx",
    tags: "agents, developer-experience, tooling, ci, conventions, guardrails",
    published: true,
    reading_time_minutes: 8,
    hero_image_url: null,
    created_at: new Date("2026-09-19T00:00:00.000Z"),
    updated_at: new Date("2026-09-19T00:00:00.000Z"),
    body: `
<h2>The document is not the control</h2>
<p>A repository convention exists in one of three states: written down, implemented, or enforced. They are routinely confused, and an agent has no way to tell them apart: it reads the convention, assumes it holds, and builds on it.</p>
<p>A concrete example from this repository. The branch-naming convention was documented. A <code>validateBranchName()</code> function existed. A unit test asserted it worked, and passed continuously. Nothing anywhere called it. The convention was written, implemented, and tested. It was also unenforced for months, while every artifact suggested otherwise.</p>
<p>That is the characteristic agent-first failure, and it is worse for agents than for humans. A human who has been on the team a while knows which rules are real. An agent has only the artifacts, and the artifacts said it was enforced.</p>

<h2>Test that the control is invoked, not that it works</h2>
<p>This turns the usual advice to test behaviour over implementation on its head, on purpose.</p>
<p>A test asserting <code>validateBranchName("feat/x")</code> returns true tells you the logic is right. It tells you nothing about whether anything calls it. For a guardrail, "is it wired in" is the property that matters, because unwired logic fails open and silently.</p>

<pre><code class="language-typescript">
// Weak: passes forever while the hook does not exist.
expect(validateBranchName("nonsense")).toBe(false);

// Strong: fails the moment the guardrail is disconnected.
const hook = readFileSync(".husky/pre-push", "utf8");
expect(hook).toMatch(/validate-branch/);
</code></pre>

<p>Source-level assertions feel crude. They are appropriate here precisely because they assert a fact about the system rather than about a function; the fact is the thing that keeps being untrue.</p>

<h2>Make the remedy executable</h2>
<p>When a gate fails, the message it prints is the entire interface. An agent will do exactly what it says, so a message that describes a problem without naming a command produces a guess.</p>
<p>"Documentation is out of sync" sends an agent looking for the files. "Run <code>npm run doctor:fix</code>" gets it fixed in one step. The remediation command usually already exists; it is just not named at the point of failure. The cost of that omission compounds: every failure spends a full cycle rediscovering it.</p>

<h2>Scope selection is a correctness property</h2>
<p>Running only tests related to changed files is a sensible optimisation, and it has a sharp edge: relatedness is computed through the import graph. A change to a build script that nothing imports has no related tests, so the pre-commit hook runs none and reports success.</p>
<p>In this repository that precise gap shipped a regression that printed a live production credential into test output. The hook passed. It was correct to pass, given its rules. The rules were wrong.</p>
<p>Scoped testing can stay. Some paths (build scripts, configuration, seeds, and anything widely depended upon but imported by nothing) just have to force a broader run, whatever the graph says.</p>

<h2>A short checklist</h2>
<ul>
  <li>For every documented convention, name the file and line that enforces it. If you cannot, it is documentation, not a control.</li>
  <li>For every guardrail, write a test that fails when it is disconnected, then check that the test fails by disconnecting it.</li>
  <li>For every failure message, include the exact command that fixes it.</li>
  <li>For every scoped optimisation, enumerate what it deliberately skips and decide whether that set is acceptable.</li>
  <li>Prefer a loud failure to a quiet fallback anywhere an agent will read the outcome as success.</li>
</ul>
<p>None of this is specific to agents. Agents just remove the slack that made the gaps survivable: they do not know which rules are real, so unenforced conventions get discovered at the worst possible moment.</p>

<p><a href="/case-studies/hono-kiln">Hono Kiln</a> covers the monorepo boundaries that make scoped checks tractable in the first place.</p>
`.trim(),
  },
  {
    id: "fallback-blog-8",
    slug: "proving-numerical-code-lean4-and-rust",
    title: "Proving Numerical Code With Lean 4 and Rust",
    dek: "A test suite samples a function's behaviour. A proof quantifies over it. Knowing which one a problem deserves is most of the engineering.",
    pillar: "formal-verification",
    tags: "lean4, rust, formal-verification, numerical-methods, proofs, wasm",
    published: true,
    reading_time_minutes: 10,
    hero_image_url: null,
    created_at: new Date("2026-09-19T00:00:00.000Z"),
    updated_at: new Date("2026-09-19T00:00:00.000Z"),
    body: `
<h2>Where testing stops being enough</h2>
<p>Property-based testing is the right default for numerical code. Generate thousands of inputs, assert invariants, shrink failures to a minimal case. It finds real bugs cheaply and it scales with almost no thought.</p>
<p>It is also a sampling technique. It tells you a property held on the inputs it tried. For most software that is sufficient, because the cost of a rare wrong answer is a bug report. For a small class of code (a numerical kernel other results are derived from, an allocation algorithm that must not be predictable, or a transform in a regulated pipeline), the cost of a rare wrong answer is that everything downstream is quietly wrong too, and nobody finds out for a year.</p>
<p>That is the boundary: code where <em>being wrong is hard to detect from the outside</em>. "Important code" is too wide a line, because all code is important to someone.</p>

<h2>Two tools, two jobs</h2>
<p>The useful split is between proving the mathematics and enforcing the implementation.</p>
<p><strong>Lean 4 proves the theorem.</strong> It operates on mathematical objects (the actual integers, the actual reals) with no representation limits. You state a property, and the proof either closes or it does not. There is no sampling and no flakiness.</p>
<p><strong>Rust enforces the boundary.</strong> The type system cannot express "this converges", but it can express, at compile time, that a value was range-checked, that an invariant type cannot be constructed from unvalidated input, and that the unsafe numeric edges are confined to functions you can enumerate.</p>

<pre><code class="language-rust">
// The proof says the algorithm is correct for all real inputs.
// The type says this f64 was actually checked before we got here.
pub struct Finite(f64);

impl Finite {
    pub fn new(x: f64) -&gt; Option&lt;Finite&gt; {
        if x.is_finite() { Some(Finite(x)) } else { None }
    }
}

// Cannot be called with NaN or infinity. Not by convention - by construction.
pub fn newton_step(x: Finite, fx: Finite, dfx: NonZeroFinite) -&gt; Finite { /* ... */ }
</code></pre>

<p>Neither tool covers the other's ground. A Lean proof about the reals says nothing about what your <code>f64</code> does at the boundary, because <code>f64</code> is not the reals; it is a finite approximation with its own arithmetic, where addition is not associative. A Rust type system says nothing about whether your iteration converges.</p>

<h2>The gap everyone underestimates</h2>
<p>Verification efforts usually fail between the two tools.</p>
<p>You prove a theorem about real-valued Newton iteration. You implement it in floating point. The proof is valid. The implementation is a different algorithm operating on a different number system, and the proof does not transfer. It constrains the design and rules out whole families of mistakes, but it does not certify the binary.</p>
<p>Closing that gap honestly means stating what was proved about what. "Convergence proven for exact arithmetic; floating-point error bounded empirically at 1e-12 over the tested domain" is a true and useful claim. "Formally verified" is neither, and it is the claim that gets made.</p>

<h2>What a proof buys that a test does not</h2>
<ul>
  <li>Quantification. "For all n" instead of "for the 10,000 values of n we tried." The difference matters exactly when the counterexample is rare and structured, which is when property testing is weakest.</li>
  <li>Non-rot. A proof that still compiles still holds. A test suite can pass while asserting something that stopped being true; this is the silent-success failure mode in a different costume.</li>
  <li>Forced precision. Most of the value arrives before the proof closes. Stating the theorem exactly enough for a proof assistant surfaces the unstated assumptions, and those are usually where the bug was.</li>
</ul>

<h2>When not to do this</h2>
<p>Proof effort is superlinear in specification complexity. A property about number theory closes in an afternoon; the same rigour applied to a stateful system with I/O is a research project.</p>
<p>Reach for proofs when the specification is small and the consequences of being wrong are large and hard to observe. Everywhere else, property-based testing plus a type system that makes illegal states unrepresentable gets most of the benefit for a fraction of the cost, and, unlike a proof, your colleagues can modify it.</p>

<p><a href="/case-studies/oxidizemath">OxidizeMath</a> covers compiling verified numerics to WebAssembly without losing the guarantees at the boundary.</p>
`.trim(),
  },
  {
    id: "fallback-blog-9",
    slug: "the-cost-of-being-wrong-quietly",
    title: "The Cost of Being Wrong Quietly",
    dek: "In one week this project found four controls that reported success while being wrong. Every one was caught the same way, and none by the tooling built to catch it.",
    pillar: "field-notes",
    tags: "incidents, verification, postmortem, ci, tooling, engineering-practice",
    published: true,
    reading_time_minutes: 9,
    hero_image_url: null,
    created_at: new Date("2026-09-19T00:00:00.000Z"),
    updated_at: new Date("2026-09-19T00:00:00.000Z"),
    body: `
<h2>Four green checks</h2>
<p>Over about a week, preparing a release, this project found four separate controls that were reporting success while being wrong. None was flaky or intermittently misconfigured. Each was wrong every time, with a passing check on top.</p>
<ul>
  <li>A production build exited <code>0</code> having never contacted a database. It assigned a placeholder connection string before reading any environment file, generated every page from static fallbacks, and reported success. Two such builds were taken as evidence the artifact was sound.</li>
  <li>The written convention was itself wrong. It prescribed gating build-time warnings on "is this production", which a production build also satisfies. The code implemented that faithfully across twenty-three call sites and produced several hundred stack traces per build.</li>
  <li>An infrastructure inventory documented two protections that did not exist.</li>
  <li>That inventory's own tests <strong>enforced</strong> the fiction, asserting the name of a branch that had never been created.</li>
</ul>
<p>The fourth is the one worth sitting with. The test was not absent or skipped. It ran, it passed, and what it protected was a belief.</p>

<h2>The common shape</h2>
<p>None of these were failures to check. All four were checks that could not fail.</p>
<p>The build could not fail on an unreachable database, because nothing in it treated that as an error; its success carried no information. The convention could not be violated, because the condition was always true. The inventory could not drift, because its test asserted the document against itself rather than against the provider.</p>
<p>Which gives a usable test for your own tooling: <strong>a green check is only evidence when a red one was possible.</strong> For any check you rely on, you should be able to name the change that turns it red. If you can't, the check only reports that it ran.</p>

<h2>How every one was actually found</h2>
<p>Each was found by comparing what a tool claimed against what the system was observed to do: the provider's API rather than the document describing it, the running site rather than the build log.</p>
<p>Two of the week's wrong turns came from reading the tail of a long log and declaring success. The contradicting warning was near the top both times, in language that read as routine: <em>"Setting dummy connection string for offline compilation."</em> Perfectly clear, printed on every silent build, and missed because it described an intended mode. A warning that sounds like a status line is not a warning.</p>

<h2>The fifth one, caused on purpose</h2>
<p>The other four were found. This one was manufactured, by finally running a database restore rehearsal that had sat on the backlog specifically because nobody had ever done it.</p>
<p>The rehearsal cut production over. The tool did what it was told: the parameter controlling that behaviour defaults to "yes, promote this", and the documentation says so plainly. It was read, and the default was accepted anyway, which is its own small lesson about how documentation performs under momentum.</p>
<p>No data was lost, and that was verified rather than assumed: identical schema and content fingerprints before and after, and the newest write in the database predated the restore point by thirty-four days. The rollback was the instructive part. Reversing the designation did not move the compute endpoint with it, and the provider refuses both to delete a root branch's endpoint and to add a second one to an occupied branch. The operation was not symmetric, and nothing said so in advance.</p>
<p>The rehearsal was worth more for that than for the number it produced. A recovery procedure nobody has executed is a hypothesis. This one turned out to have a sixty-four second recovery time and a footgun in the second step, and only one of those was discoverable from the documentation.</p>

<h2>What actually changed</h2>
<p>The useful changes were structural:</p>
<ul>
  <li>Make the build fail on an unreachable data source, so that a green build means something. Distinguish an empty result from a failed one: they are different states, and conflating them buys false alarms or false confidence.</li>
  <li>Gate on build versus runtime, not production versus non-production.</li>
  <li>Verify controls against the provider, not against the artifact describing the provider.</li>
  <li>For every guardrail, confirm the test fails when the guardrail is removed. Do this by removing it.</li>
  <li>Write down the failure modes that are silent, separately from the ones that crash. They need different detection, and only the second kind gets found by watching for errors.</li>
</ul>

<h2>The uncomfortable part</h2>
<p>Every one of these controls was built deliberately, by someone trying to be careful. The build guard, the convention, the inventory, and the test were each a good-faith attempt to prevent exactly the class of problem they went on to conceal.</p>
<p>The answer is to ask of each control, every so often: what would it look like if this were broken, and would I be able to tell? For four controls here, the answer was that it would look precisely like it looked every day.</p>
`.trim(),
  },
  {
    id: "fallback-blog-10",
    slug: "notes-from-my-first-job",
    title: "Patty's Drive-Thru: Notes From My First Job",
    dek: "My first job was a drive-thru window, on and off from 2014 to 2017. I turned one shift of it into a small first-person game. These are the notes behind it.",
    pillar: "field-notes",
    tags: "personal, first-job, game-design, arcade, patty-drive-thru",
    published: true,
    reading_time_minutes: 3,
    hero_image_url: null,
    created_at: new Date("2026-10-06T00:00:00.000Z"),
    updated_at: new Date("2026-10-06T00:00:00.000Z"),
    body: `
<p>Most of this site is about systems: clinical data, proofs, pipelines. This entry is about the person who builds them. My first job was the drive-thru window at a fast-food place. I don't remember it fondly, but it shaped me, so I wrote one shift of it down the way I most like to make things: as a game. You can <a href="/arcade/patty-drive-thru">clock in at Patty's Drive-Thru</a> in the arcade.</p>

<h2>What made it into the booth</h2>
<p>The order screen over the counter, where tickets turn yellow, then red, while you watch. A register that hid simple requests several menus deep. The automatic drink machine, which lost drinks often enough that re-entering them was part of the work. The coffee button I was not allowed to press, because I was not eighteen yet. A shift manager who could not stand to see anyone idle. Customers who talked into the speaker as if nobody was on the other end.</p>

<h2>What stayed out</h2>
<p>The chain in the game is made up and the people in it are renamed. Some of that job does not belong in a game, and it is not in this one.</p>

<h2>What it taught me</h2>
<p>The best manager I had there was the general manager, who was kind without having to be. Most of what I learned came from the rest of it: how quickly people stop seeing the person in the uniform, and how little it costs to be decent anyway.</p>

<h2>Next shifts</h2>
<p>Later slices may add the fry station on Fridays, the plastic trays I used to sing about, and the dish pit. For now there is one booth and one shift: <a href="/arcade/patty-drive-thru">clock in at Patty's Drive-Thru</a>.</p>
`.trim(),
  },
  {
    id: "fallback-blog-11",
    slug: "the-claim-has-to-be-smaller-than-the-code",
    title: "The Claim Has to Be Smaller Than the Code",
    dek: "My CRF Studio advertised compliance the code never implemented. Taking the claim down took a day. Checking what was left underneath found far more.",
    pillar: "clinical-data-engineering",
    tags: "cdisc, controlled-terminology, cdisc-core, independent-qc, clinical-data-systems, honesty",
    published: true,
    reading_time_minutes: 8,
    hero_image_url: null,
    created_at: new Date("2026-10-25T03:00:00.000Z"),
    updated_at: new Date("2026-10-25T03:00:00.000Z"),
    body: `
<h2>A badge I should not have shipped</h2>
<p>This week I had my own site reviewed the way a clinical data manager would read it, and I did not like what came back. CRF Studio carried a badge announcing one hundred percent conformance with CDISC and SDTM. Its audit log was described as an unalterable Part 11 trail. A status line declared the whole thing ready for regulated work.</p>
<p>None of that was implemented. What existed was a useful subset of design checks from the CDASH and SDTM implementation guides, an audit trail that lives in browser state, and a local slice of controlled terminology. That is a reasonable thing for a portfolio to show. The copy claimed far more, and the people the clinical work is written for are the readers who notice the gap and stop trusting the rest of the page.</p>
<p>I cannot quote the old wording here. This file is one of more than 130 that a test now scans for it, and the build would fail.</p>

<h2>Describe what is implemented</h2>
<p>The replacement rule is easy to state: copy describes the checks that exist, never the standard they are aimed at. A clean run now reads "No findings from the implemented checks." The audit trail is a "Part 11-style audit trail (simulation)". The terminology is a local subset aligned to one NCI EVS package.</p>
<p>A rule like that decays once nobody is watching, so I wrote it as a function. <code>findClinicalClaims()</code> matches the shapes that kept appearing: a standard or regulation followed by "compliant", a percentage score in front of a standard, a promise to comply with a regulation, an audit trail that cannot be changed. A test runs it across the clinical routes, components and libraries, the social card presets and this blog, and names the phrase and the file when it fails. It also has to let honest sentences through, so the test keeps a list of those as well. "Three non-compliant records." must pass.</p>

<h2>Then I checked the codes</h2>
<p>"Aligned to the package" was itself a claim, so the next job was to check it. Every codelist and term in CRF Studio went up against the NCI EVS SDTM terminology file for the package date the site declares.</p>
<p>It was worse than the issue I had filed. Most term codes were wrong or missing from the package, and several codelists sat under codes that belong to <em>other</em> codelists:</p>
<ul>
  <li>The yes/no codelist used C66741, which is the vital signs test code list. Sex used C66742, which is the yes/no list.</li>
  <li>Race and ethnicity pointed at codelists that have been retired; their last appearance was the 2025-09-26 package. Collection now uses C128689 and C128690.</li>
  <li>Severity was filed with CTCAE grade codes. Mild, moderate and severe have their own: C41338, C41339 and C41340.</li>
</ul>
<p>The wrong codes were published in ODM <code>def:NCICode</code> attributes, SAS format comments, the annotated CRF and the Word export. Every one of them looked right, which is the worst property a wrong identifier can have. A misspelled term fails a lookup. A real code from the neighbouring codelist passes every check that does not go back to the source file.</p>
<p>The error had spread, too. The study data pipeline wrote a dose unit of <code>TABLETS</code>, an extension that existed only to match the wrong CRF code. It now writes the package's own <code>TABLET</code>, C48542, and the golden files that changed changed for that reason alone.</p>

<h2>An outside opinion, in CI</h2>
<p>My own conformance stage checks my own reading of the rules. That is circular, so the pipeline's outputs now also go through CDISC's open-source rules engine, CORE, pinned to v0.17.1, in a separate workflow that runs whenever the pipeline changes and once a week.</p>
<p>The first run reported findings on 69 rule and dataset pairs. Sorted by cause:</p>
<ul>
  <li>55 are real defects in my pipeline or its study definition, each tracked in an issue.</li>
  <li>12 are engine limitations, such as duplicate-check rules that misfire on the fixture.</li>
  <li>1 is by design: adverse events carry no epoch.</li>
  <li>1 is a gap in the engine's terminology cache.</li>
</ul>
<p>The design decision worth copying is the allowlist that explains them. CI fails on any finding the list does not explain, which is the usual rule. It also fails on any entry that CORE <em>no longer</em> reports. A fix proves itself by making its allowlist entry stale, so the list cannot turn into a museum of problems solved months ago.</p>
<p>The job summary also says what was not checked. CORE's newest cached terminology is from March while the pipeline declares September, so the export substitutes the older release and says so. CORE has no ADaMIG rules yet, so the analysis layer is reported as "not run". The workflow asks the engine for its rule list rather than hardcoding that, so it will notice when they arrive.</p>

<h2>Program it twice</h2>
<p>Clinical programming has an old answer to "how do you know the derivation is right": a second programmer writes it again from the specification, without looking at the first, and the outputs are compared. The pipeline now has that, as a test suite. Study days, baseline selection, change from baseline, last observation carried forward, adverse event date imputation, treatment-emergent flags, time to event and the three summary tables are each derived again from the specification and compared row for row with the pipeline, on the study's own seed and on 200 generated ones.</p>
<p>Its pull request listed what it could not test. The synthetic generator never lands an adverse event on the edge of the treatment-emergent window, so a mutant that moves that edge from fourteen days after last dose to thirteen survives. That gap is written down next to the suite.</p>

<h2>Smaller claims, more checks</h2>
<p>The page that runs the pipeline now says what it is: one fictional study, synthetic subjects, and a conformance stage that models a subset of published rules and is not a validator of record. That is a much smaller sentence than the badge was. Behind it sit a wording guard, a terminology check against the source file, an outside rules engine whose findings are tracked one by one, and an independent second implementation.</p>
<p>I would rather publish the small sentence with all of that behind it than the large one with nothing.</p>

<p>You can <a href="/study-data">run the pipeline</a> and download its package. <a href="/crf">CRF Studio</a> is where the corrected codes now live.</p>
`.trim(),
  },
  {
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
  },
  {
    id: "fallback-blog-13",
    slug: "one-game-three-screens",
    title: "One Game, Three Screens",
    dek: "Each arcade game here is being split into one headless session and three views. The first move touched 57 files and, by design, none of the gameplay.",
    pillar: "browser-graphics-engineering",
    tags: "arcade, react, architecture, refactoring, mobile, canvas, testing",
    published: true,
    reading_time_minutes: 7,
    hero_image_url: null,
    created_at: new Date("2026-10-25T01:00:00.000Z"),
    updated_at: new Date("2026-10-25T01:00:00.000Z"),
    body: `
<h2>Where touch support had got to</h2>
<p>Every game in the arcade has had an iPad pass, and every pass made "tablet" a branch rather than a view. A game's single component, between three and six thousand lines, gained touch conditionals and a scoped touch stylesheet. Phones are still behind a desktop-only notice. Adding a phone layout the same way would put a third branch into every one of those conditionals, and every desktop change would then risk two touch layouts.</p>
<p>The games also repeated each other. There were eight copies of the same auto-pause module, seven bespoke touch docks, four ways to size a canvas and seven copies of the high-score store.</p>

<h2>One session, three views</h2>
<p>The plan gives each game one headless session and three views: desktop, tablet and phone.</p>
<ul>
  <li>The session owns the game: state, the fixed-step loop, timers, saves, scoring and an action map. It never reads the viewport or the pointer type.</li>
  <li>The session is an external store. It exposes <code>getState</code>, <code>subscribe</code> and <code>dispatch</code>, plus an <code>onFrame</code> channel that asks the mounted view to paint once per frame. HUD components read slices of it, so a frame does not re-render React.</li>
  <li>A view only lays out and paints. Views never branch on the device. Choosing the view is the branch.</li>
  <li>The session holds no DOM. Canvases and WebGL contexts belong to the view and are disposed of when it unmounts. iOS caps a page at roughly sixteen live WebGL contexts, so a swap that leaked one would run out within a few rotations.</li>
</ul>
<p>Rotating a phone or narrowing a window pauses the game, swaps the view and keeps the run.</p>

<h2>Moving code without changing it</h2>
<p>Retro Labyrinth went first. The rule for the move was that code moved as it was and nothing was rewritten. The game's state and rules went into <code>useRetroLabyrinthSession</code>, the view now reads a typed snapshot and acts through named intents, and the presentation pieces went into shared parts. The view component went from 4,387 lines to about 1,430.</p>
<p>"No gameplay change" is an easy claim to make about 57 changed files and a hard one to check by playing. Two things checked it instead:</p>
<ul>
  <li>Replays: five runs had been recorded on main before the move. After the move, all five replay to exactly the same result.</li>
  <li>Pixels: screenshots at 1024, 1280 and 1440 pixels wide, with a frozen clock and seeded randomness, were compared against main. The launched and moved states are identical.</li>
</ul>
<p>The screenshot comparison also found that a developer-only view picker was showing in production builds, and that patrols started moving while the view's code was still downloading. The loop now runs only while a view has registered a painter and the room is not paused.</p>

<h2>Generate the docs from the map</h2>
<p>Keys and gamepad buttons now come from one action map. The cabinet's control list and the field manual's key column are generated from it, which fixed a small, old lie: the control list said the tools sat on keys 1 to 3, and the game read 1 to 5.</p>

<h2>A retry is not a pass</h2>
<p>The first CI run of that pull request failed device tests that had passed locally. They had passed locally because Playwright retried them. The summary said 120 passed, and the tests that only passed on a second attempt were counted inside that number. Device runs are now repeated with retries off before a pull request asks for review.</p>

<h2>A report that was not a bug</h2>
<p>A report said the touch controls in Working With Duck vanished after closing the wardrobe. That was intended: a hardware Escape key had switched the input mode to keyboard, and the touch dock fades out until the next tap. Looking into it still turned up two real bugs. The same dialog had close buttons with no accessible name and a heading order that skipped a level, and both are fixed.</p>

<h2>Where it stands</h2>
<p>One registry now decides, per game, whether the phone notice shows, which badge the hub card carries and which games the notice suggests instead. Two of the twelve games play on a phone today: Trial &amp; Error and Meme Vault. Retro Labyrinth's phone view is next. A game comes off the notice only after it has been played on a real phone and is fun there, not just when its tests pass.</p>

<p>The <a href="/arcade">arcade</a> is open on desktop and tablet. On a phone, the notice points to the games that are ready.</p>
`.trim(),
  },
  {
    id: "fallback-blog-14",
    slug: "coverage-counts-what-ran",
    title: "Coverage Counts What Ran. Mutants Count What Was Checked.",
    dek: "A mutation run over the study data derivations found weak spots that coverage missed, and one gap that was not in the tests at all but in the test data.",
    pillar: "formal-verification",
    tags: "mutation-testing, stryker, vitest, coverage, testing, clinical-data-systems",
    published: true,
    reading_time_minutes: 7,
    hero_image_url: null,
    created_at: new Date("2026-10-25T00:00:00.000Z"),
    updated_at: new Date("2026-10-25T00:00:00.000Z"),
    body: `
<h2>What coverage cannot tell you</h2>
<p>Line and branch coverage answer one question: did the tests execute this code? They say nothing about whether any test would notice if the code were wrong. A suite can run every line of a derivation and assert only that it returned an array.</p>
<p>Mutation testing asks the second question. A tool (Stryker, here) makes small changes to the source one at a time: it flips a comparison, removes a <code>+ 1</code>, swaps <code>&amp;&amp;</code> for <code>||</code>. Then it runs the tests against each mutant. A mutant that no test kills is a change in behaviour your suite would have shipped.</p>

<h2>The study data derivations</h2>
<p>Until this week nothing mutation-tested the SDTM, ADaM and table derivations behind the <a href="/study-data">study data pipeline</a>. They sat under the library-wide coverage floor of 70% of branches, which is a low bar for code that decides who counts as having a treatment-emergent adverse event.</p>
<p>The first run scored 80.65% over 1,891 mutants, and the spread between files told me more than the total. Each file now has its own floor at its measured score: the ADaM core and the table filters at 91, the Kaplan-Meier code at 88, and the table assembly at 56. That last number is low, and it sits in the configuration as it is instead of being averaged into the others.</p>
<p>Writing tests aimed at the surviving mutants added 27 edge cases on hand-made SDTM fixtures: baseline ties on the first-dose day, age-group boundaries, overlapping analysis windows, year-only partial dates, censoring for a subject with no contact at all. Branch coverage on the ADaM core went from 82% to 96%, and on the event derivations from 76% to 91%.</p>

<h2>A ratchet instead of a target</h2>
<p>The issue asked for 95% branch coverage across the module. Measured coverage after the new tests was 86.8%, and most of the remaining branches are <code>?? []</code> fallbacks that the public API cannot reach. Tests written to hit them would exercise paths that real inputs never take, only to move a number.</p>
<p>I chose a ratchet instead. The floor is set at today's measurement (96% of statements, 86% of branches, 99% of functions and 96% of lines), and a test pins it so it can only go up. A target records where you would like to be. A ratchet records where you are and stops you sliding back.</p>

<h2>The mutant that was a data problem</h2>
<p>An independent QC suite programs the key derivations a second time from their specifications and compares them with the pipeline across 200 generated seeds. One mutant survives it anyway: move the end of the treatment-emergent window from fourteen days after last dose to thirteen, and nothing fails.</p>
<p>The QC logic for that boundary is in place. The gap is in the data: the synthetic generator never lands an adverse event on that boundary, never writes a partial end date, and never discontinues a subject for any reason other than an adverse event. No assertion can catch a case the data never contains.</p>
<p>So the fix belongs in the test data: a library of deliberately messy scenarios, each with the findings it is expected to produce, is where those cases will come from.</p>

<h2>What it costs</h2>
<p>Mutation testing is slow, and the cost decides where it runs. The study data scope took 119 minutes on a loaded four-core container, so it runs weekly with a 150-minute bound, not on every pull request. The independent QC suite stays out of the mutation run: it costs about 30 seconds per re-import, which pushed the estimate past five hours.</p>
<p>The tooling can fail too. This time it failed loudly. Upgrading to Vitest 5 broke the Stryker runner: it built test-name filters with spaces, Vitest 5 joins test names with <code>" &gt; "</code>, and every mutant ran zero tests. The gate scored 0%. At least a zero is obviously wrong. A filter that matched half the tests would have produced a plausible number, and I would have believed it. Once the runner was updated, the pull request gate came back at 82.24%, the same as before the upgrade, which is the check that the upgrade changed nothing it should not have.</p>

<h2>When to bother</h2>
<p>Most code does not need this. Derivations do, along with anything where a wrong answer looks like a right one: a count that is off by the subjects on a boundary day still renders as a perfectly good table. For that kind of code, coverage shows the tests ran, and mutants show whether they would notice a mistake.</p>
`.trim(),
  },
  {
    id: "fallback-blog-15",
    slug: "a-check-that-always-fails",
    title: "A Check That Always Fails Is Worse Than None",
    dek: "For twelve days every release of this site needed a manual override past a failing check. The fix was to delete the check, and the reason is worth keeping.",
    pillar: "field-notes",
    tags: "deployment, vercel, ci, quality-gates, incidents, engineering-practice",
    published: true,
    reading_time_minutes: 5,
    hero_image_url: null,
    created_at: new Date("2026-10-26T12:00:00.000Z"),
    updated_at: new Date("2026-10-26T12:00:00.000Z"),
    body: `
<h2>Twelve days of Force Promote</h2>
<p>Every production deploy of this site since 14 October went the same way. The build finished and the deployment showed READY. Then nothing happened. The domain stayed on the old deployment until I opened the Vercel dashboard and pressed Force Promote. On 25 October one deployment sat READY for almost an hour before I did.</p>
<p>I had stopped noticing. Pressing Force Promote had become a step in the release, the same as pressing Deploy.</p>

<h2>What was failing</h2>
<p>Vercel holds a production deployment off its domains until the project's Deployment Checks pass. This project had two, Lint and Typecheck, which Vercel runs itself in a separate sandbox. The runbook, the deployment guide and an architecture decision record all said something else: that the check waited for the GitHub Merge Gate. That check had never been configured. The documents described a control that did not exist, and nobody re-read the settings page because the documents sounded sure.</p>
<p>Lint passed every time. Typecheck printed "Types generated successfully", ran for about 80 seconds, and exited with code 137. Every production deployment checked since the 14th had failed the same way: eight of them.</p>
<p>Exit 137 is a SIGKILL from the out-of-memory killer. The sandbox ran <code>tsc</code> with a 3,584 MB heap ceiling alongside ESLint, and the two did not fit in its memory together. This project had already raised that ceiling twice, most recently on 24 October, after two pull requests crossed the CI budget together. A third raise would not have helped: <code>--max-old-space-size</code> moves V8's limit, not the machine's.</p>

<h2>Remove it, don't fix it</h2>
<p>One fix was to make the check pass with a smaller program, a bigger sandbox or lint on its own. First I asked what the check caught that nothing else did, and the answer was nothing.</p>
<ul>
  <li>CI already runs both. The static gate runs lint and a cold type check on every pull request and every push to main, and the main branch requires it.</li>
  <li>The production build type-checks itself. It runs the type check as its own step before anything is compiled. A type error fails the build, so it never gets far enough for a deployment check to hold it.</li>
</ul>
<p>The Typecheck check was a third run of the same verification, on a machine too small for it. When it worked, it added nothing. When it failed, which was always, it taught the person releasing to override it. I removed both checks. The next production deploy had the domain 2.6 seconds after it was READY.</p>

<h2>Don't swap in the obvious replacement</h2>
<p>The documents had promised a Merge Gate check, so wiring one up looked like the obvious fix, but it would have failed in a new way. CI cancels an in-progress run on main when a newer merge lands, which keeps the queue short. A commit whose run was cancelled never gets a passing Merge Gate, so on a busy day the check would have held back any commit that was not the last to land. The documents now say what is configured, which is nothing, and why.</p>

<h2>A gate is worth what only it catches</h2>
<p>An earlier post here, <a href="/blog/the-cost-of-being-wrong-quietly">The Cost of Being Wrong Quietly</a>, argued that a green check is only evidence when a red one was possible. A check that is always red is no evidence either, and it does more damage than having no check, because it trains people to click past red. By the time a real failure arrived, Force Promote would have been muscle memory.</p>
<p>Questions I now ask of any gate:</p>
<ul>
  <li>What does it catch that nothing earlier catches? If the answer is nothing, it is cost and noise.</li>
  <li>When did it last pass? A gate that has not passed in a week has become a step people skip.</li>
  <li>Does the documentation match the settings page? Check the provider's settings. Here the runbook and the provider disagreed about which check even existed.</li>
  <li>Is the fix more resources, or less duplication? Raising a limit is right when the work is necessary. Here it was the third copy of the same work.</li>
</ul>
<p>An override button is useful, and it should feel unusual every time you press it. Once pressing it is routine, look at the thing it overrides.</p>
`.trim(),
  },
  {
    id: "fallback-blog-16",
    slug: "the-engine-checks-the-standard-not-the-study",
    title: "A Conformance Engine Checks the Standard, Not the Study",
    dek: "I ran CDISC's own rules engine over sixteen deliberately messy versions of a study. Its output was unchanged for twelve of them, and that is the right answer to a different question.",
    pillar: "clinical-data-engineering",
    tags: "cdisc, sdtm, data-quality, conformance, traceability, ci",
    published: true,
    reading_time_minutes: 6,
    hero_image_url: null,
    created_at: new Date("2026-10-27T12:00:00.000Z"),
    updated_at: new Date("2026-10-27T12:00:00.000Z"),
    body: `
<h2>Sixteen ways to break a study</h2>
<p>The <a href="/study-data">study data pipeline</a> on this site has an "Inject an issue" menu. Each of its sixteen scenarios changes the synthetic study in one way real study data gets messy: an adverse event that started on 30 February, a screen failure screened again under the same subject number, a vital sign entered twice, sex recorded as FEMALE instead of F, a lab unit that changes mid-study, a missing baseline, a death on treatment. Each scenario also declares which of the site's own checks should fire and what the derivations should do with the bad value.</p>
<p>The site's own checks flag or handle all sixteen as declared. That proves little, since they were written alongside the scenarios. So on 26 October I ran CDISC CORE, the open-source engine CDISC publishes for its conformance rules, over the clean run and every scenario, and committed what it found.</p>

<h2>What CORE saw</h2>
<p>On the clean run, CORE evaluated 430 SDTM rules. 282 passed, 136 did not apply to this study, 9 reported issues, and 3 hit engine errors. Every reported issue was already explained in the pipeline's list of known, justified findings.</p>
<p>Then the scenarios. For twelve of the sixteen, CORE's output was identical to the clean run. For the other four:</p>
<ul>
  <li>Impossible date: CORE said the adverse event had no epoch, which is empty because no epoch can be derived from a day that does not exist. Right row, indirect reason.</li>
  <li>Rescreened subject: caught directly. The subject identifier is no longer unique in demographics, and the supplemental qualifiers are no longer unique per subject.</li>
  <li>Death during treatment and withdrawal before Week 12: a finding that already existed on the disposition record changed its value. Nothing new was reported.</li>
</ul>
<p>The duplicated vital sign, FEMALE on a codelist that admits only F and M, the unit change and the missing baseline produced nothing at all.</p>

<h2>What CORE is for</h2>
<p>CORE answers one question: does this dataset have the shape the standard requires? Are the required variables present, are the keys unique, do references resolve, do values sit where the implementation guide says they go? Reviewers ask that question first.</p>
<p>Whether a measurement was entered twice, whether a subject has a baseline, whether a date exists on the calendar: those are questions about this study's data, and a published standard cannot answer them. A dataset can pass every structural rule and still say something false about a patient.</p>
<p>So a clinical warehouse needs both layers:</p>
<ul>
  <li>Conformance to the published standard. Run the engine the standard's authors publish, pinned to a recorded version, instead of a home-grown copy of their rules. When the engine and your copy disagree, your copy has to explain itself.</li>
  <li>Study-specific data quality. Rules written against the protocol and the data: duplicates, missing baselines, impossible dates, units that drift. This layer is yours to write, and nobody else can.</li>
</ul>
<p>The twelve silent scenarios also say which of the site's own rules are worth keeping. A local rule that duplicates a CORE rule is a second implementation to maintain. A local rule that catches what CORE cannot is the reason to have local rules. The next step of this work retires only the first kind.</p>

<h2>The file that went stale in four minutes</h2>
<p>CORE needs Python and several minutes per run, so it runs in a CI workflow, and its findings are committed to the repository as a JSON file the site can read with no server compute. Every view in that file carries a SHA-256 fingerprint of the pipeline output CORE ran on. A unit test recomputes the fingerprints and fails when any of them differ, so a stale file fails <code>npm test</code> in seconds, without Python.</p>
<p>That test paid for itself within the hour. A pull request that added the inclusion and exclusion domain for screen failures merged at 23:51 UTC. The CORE pull request merged at 23:55. Each had passed CI against a main that did not contain the other. Together, the pipeline now produced a domain the recorded findings had never seen, and the test failed for all seventeen views. The fix reran CORE and recorded again: two new findings, both already explained, and five rules that had skipped for want of that domain now passed.</p>
<p>Without the fingerprint nothing would have failed, and the file would have gone on describing a dataset that no longer existed, and the site would have shown CDISC's verdict on data CDISC never saw.</p>

<h2>What I would take to any warehouse</h2>
<ul>
  <li>Plant defects, then see which layer catches each one. The gaps tell you what your own rules are for.</li>
  <li>Silence from a conformance engine means the structure is sound. It says nothing about whether the data is clean.</li>
  <li>Record the engine's version with its results. A finding without the rule set that produced it cannot be reproduced.</li>
  <li>Treat every committed derived file as a cache. Store the fingerprint of its inputs beside it and test that the two still match. Two green pull requests are not a green merge when one generates a file from the other's inputs.</li>
</ul>
<p>CDISC CORE is CDISC's open-source engine. Running it here does not imply CDISC endorsement.</p>
`.trim(),
  },
  {
    id: "fallback-blog-17",
    slug: "merging-is-not-releasing",
    title: "Merging Is Not Releasing",
    dek: "This site used to ship whenever I remembered to press a button. Now it ships once a week, and a release only counts after the live site has passed its checks.",
    pillar: "field-notes",
    tags: "release-engineering, change-control, ci, github-actions, vercel, engineering-practice",
    published: true,
    reading_time_minutes: 6,
    hero_image_url: null,
    created_at: new Date("2026-10-27T13:00:00.000Z"),
    updated_at: new Date("2026-10-27T13:00:00.000Z"),
    body: `
<h2>What a release used to be</h2>
<p>Until 26 October, production shipped when I opened the Vercel dashboard and pressed Create Deployment. About fourteen commits reach main on a typical day. I released five times between 4 and 19 October, and the last version tag was v0.4.1, from 30 September. If you had asked which version was live, the true answer was a commit SHA from <code>/api/version</code> and whatever I remembered about it.</p>
<p>Clinical systems often have the same shape. Each change is reviewed and tested on its own, but the release, the moment changes reach the people using them, rests on one person's memory. Change control asks a release four questions: what changed, who decided it should ship, what evidence showed it worked, and how do we get back. A pull request answers them for one change. Nothing answered them for the batch that went live.</p>

<h2>Merges never deploy</h2>
<p>The first rule is that a merge does nothing to production. <code>vercel.json</code> sets <code>git.deploymentEnabled</code> to <code>false</code>, so merges and branch pushes never start a build. Production ships from one GitHub Actions workflow, the weekly release train, every Sunday evening at 7 PM Central. I can also start it by hand.</p>
<p>The train checks its gates in order and stops at the first that fails:</p>
<ul>
  <li>It runs only while a repository variable says it is on, and not at all while any open issue carries the <code>release:hold</code> label.</li>
  <li>The candidate is the head of main. If the live site already serves it, there is nothing to release.</li>
  <li>The repository's required check, Merge Gate, must have passed on that exact commit.</li>
  <li>A script reads every database migration added between the live commit and the candidate and flags statements that would break the running app: dropped tables or columns, renames, new NOT NULL constraints, type changes. A finding holds the release so that I ship it by hand.</li>
</ul>

<h2>Test the commit you ship</h2>
<p>I did not see this gap coming. Every pull request passes the full browser suite before it merges. A squash merge then creates a new commit, and CI on main skips the browser jobs, so the commit that ships has never been in a browser. It is almost always the same code as the pull request, and "almost always" is a poor thing to write in a release record.</p>
<p>So the train builds the candidate itself, with the same bundle budgets as CI, and runs the full Chromium Playwright suite against it in three shards, in the same digest-pinned container image. Those jobs get a read-only token. If they fail, nothing ships and the train opens an issue for me. That issue does not hold next week's train, because production has not changed.</p>

<h2>Publish after production answers</h2>
<p>With the gates passed, the train drafts a GitHub Release. The version comes from the commit messages since the last tag: a feature bumps the minor number, anything else the patch. It checks that main still points at the candidate, then POSTs a Vercel Deploy Hook. The hook can build main and do nothing else, and its URL is the only production-related value GitHub holds. Database credentials stay in Vercel. The train never holds a Vercel token, never runs a migration and never builds what ships.</p>
<p>Then it waits up to 40 minutes for <code>/api/version</code> to report the release commit, runs the synthetic probes against the live site, and only after they pass publishes the Release, which creates the tag. If any of that fails, the Release stays a draft and the train opens a <code>release:hold</code> issue assigned to me, which also stops next week's run. A version tag on this repository now records a commit that passed in production.</p>
<p>v1.0.0 shipped this way on 27 October, from a manual run. Every gate passed, and the Deploy Hook built production while Git deployments were switched off. Vercel does not document that those two work together. The first real run is how we found out, and the decision record says what to do if Vercel changes it.</p>

<h2>The dry run that probed nothing</h2>
<p>The train has a dry-run mode that probes the live site without drafting or deploying anything. The first dry run finished green. Its smoke-test job had been skipped.</p>
<p>The probe job's <code>if</code> condition had no status function, so GitHub Actions added an implicit <code>success()</code>, which is false whenever any upstream job was skipped. A dry run always skips the release-candidate jobs. The fix was an explicit condition starting with <code>!cancelled()</code>, and a test now pins it (#3027). A skipped job shows as a grey icon in a green run, and nobody reads grey icons, so a gate needs a test that proves it ran.</p>

<h2>What I would keep anywhere</h2>
<ul>
  <li>Separate merging from releasing, and give each release its own record: a version, notes, a compare link and the evidence.</li>
  <li>Test the artifact you ship. If your merge strategy creates a new commit, test that commit.</li>
  <li>Publish the release record after production has answered, so it describes what happened.</li>
  <li>Make holding a release cheaper than overriding a check. Here a label on an issue stops the train, and removing it is a deliberate act.</li>
  <li>Keep the deploy credential narrow. A URL that can only rebuild one branch can do far less harm than a token that can do anything.</li>
</ul>
<p>Rollback is still a person, using Vercel's Instant Rollback. None of this makes the site a validated system. It does mean every week's changes have a record a reviewer can follow from the Release to each pull request in it.</p>
`.trim(),
  },
  {
    id: "fallback-blog-18",
    slug: "an-export-is-a-claim-until-the-schema-agrees",
    title: "An Export Is a Claim Until the Official Schema Agrees",
    dek: "Every form CRF Studio exported failed CDISC's own ODM schema, and nothing on the site had noticed. Here is what turned up when I checked the exports against the standards' own tools.",
    pillar: "clinical-data-engineering",
    tags: "cdisc, odm, usdm, ars, controlled-terminology, conformance, ci",
    published: true,
    reading_time_minutes: 7,
    hero_image_url: null,
    created_at: new Date("2026-10-27T14:00:00.000Z"),
    updated_at: new Date("2026-10-27T14:00:00.000Z"),
    body: `
<h2>Shaped like the standard</h2>
<p><a href="/crf">CRF Studio</a> builds case report forms and exports them as CDISC ODM XML, the format EDC systems use to exchange study metadata. It also exports a USDM study design. The <a href="/study-data">study data pipeline</a> writes an ARS reporting event that describes its analysis results. All of those files looked right. The element names matched the specifications, the structure was plausible, and our own importer read every file back without complaint.</p>
<p>Then I checked every preset's ODM export against the official XSD that CDISC publishes. Every one failed, for four reasons:</p>
<ul>
  <li>Item definitions carried a <code>CodeListOID</code> attribute where the schema expects a <code>CodeListRef</code> child element.</li>
  <li>An annotated-CRF element sat inside the item definition, where the schema does not allow it.</li>
  <li>NCI codes were written as an attribute that neither ODM nor Define-XML defines.</li>
  <li>The design audit trail was written as ODM elements that do not exist.</li>
</ul>
<p>Nothing had caught these because the only reader of the files was our own importer, written alongside the exporter. A round trip proves the two halves agree with each other. It says nothing about the standard.</p>

<h2>Use the schema the authors publish</h2>
<p>Each fix was small (#3039). The audit trail moved into a CRF Studio namespace in ODM's extension slot, which is how Define-XML extends ODM, with its own small extension schema. The importer still reads files saved before the change. The test matters most: every preset is now checked against the vendored official XSD on every run, so the next drift fails CI instead of somebody's import.</p>
<p>The ARS reporting event got the same treatment (#3045). Checked against the official ARS JSON schema, it failed in five ways. Lineage fields sat on classes that do not define them. Some analyses had no purpose. Nested where clauses had no level or order. Two file types were outside ARS's enumeration. Results carried ids ARS has no place for. The lineage was worth keeping, so it moved to its own file beside the ARS file, and a test proves the two files together rebuild the whole event. The schema test runs over the default study, two other seeds and all sixteen messy-data scenarios.</p>

<h2>Codes that looked right</h2>
<p>In controlled terminology, plausible and wrong are hard to tell apart, because a C-code is a letter and some digits. I swept the 213 NCI codes cited in the site's code against the published NCI EVS release of CDISC terminology (#3050). Some were wrong in ways nobody would catch by eye:</p>
<ul>
  <li>The USDM screening and follow-up epochs used general NCI Thesaurus concepts instead of the DDF epoch type terms.</li>
  <li>The code given for the NYHA class codelist belonged to a different codelist, and the PHQ-9 codelist code belonged to another questionnaire.</li>
  <li>One concept that exists only in the NCI Thesaurus was filed under the CDISC code system.</li>
</ul>
<p>The gate is a script that reads the hash-pinned EVS exports and writes a subset of only the codes the repository cites: 34 codelists and 186 concepts. A test fails if a cited code is not published, if the subset holds a code nothing cites, or if a CRF Studio term is not a term of its own codelist. EVS answers a request for a missing archive with an HTML page instead of an error, so the script also refuses HTML.</p>

<h2>Then the rules engine</h2>
<p>A schema checks shape. CDISC CORE, the open-source conformance engine CDISC publishes, checks rules on top of it. <a href="/blog/the-engine-checks-the-standard-not-the-study">An earlier post</a> covered running CORE over the study data pipeline. On 27 October we ran its USDM rules over every CRF Studio preset's export as well (#3055). It reported 103 findings, which came down to 19 explanations.</p>
<p>Three of the nineteen were CORE's own mistakes: a rule that flags next and previous chains that are correct, one that reports a study's only title twice, and one that reports governance dates the export does not contain. Those are recorded as engine limitations, each with its reason. Changing the export to silence them would have made it worse. The other sixteen were real export defects, among them missing eligibility criteria and five of the six presets with no arms, epochs or cells.</p>
<p>A follow-up fixed the ones the export code caused (#3061). The sponsor is now named as a study role. Every visit falls in an epoch, an unscheduled one in the epoch of the visit before it. The timeline orders visits the same way the visits order themselves. A one-arm design is labelled single group instead of parallel. That removed seven of the sixteen allowlist entries and narrowed two more. What remains is content CRF Studio does not hold yet, such as eligibility and endpoints, and the allowlist names each gap.</p>

<h2>Check the checker too</h2>
<p>I would point to the three misfires when someone asks how to evaluate a tool, from a vendor or from your own team. An outside reference helps only if you read what it says and are willing to disagree with it in writing. A suppressed finding needs a reason a reviewer can read. A finding you cannot explain needs a fix.</p>
<p>What I would take to any team that exports a standard:</p>
<ul>
  <li>Get the official schema and run it in CI. A round trip through your own importer only proves you agree with yourself.</li>
  <li>Pin every reference: the schema, the terminology release, the engine version. A result can be reproduced only with its inputs.</li>
  <li>Check terminology codes against the published release instead of a list someone typed once.</li>
  <li>Treat the reference engine as a second opinion to evaluate. Record its false positives with reasons, and fix everything else.</li>
</ul>
<p>CDISC CORE and these schemas are CDISC's. Using them here does not imply CDISC endorsement.</p>
`.trim(),
  },
  {
    id: "fallback-blog-19",
    slug: "a-cloud-warehouse-no-visitor-waits-on",
    title: "A Cloud Warehouse No Visitor Ever Waits On",
    dek: "The clinical data platform on this site now has an AWS warehouse of record. It runs on free quotas, no stored key can reach it, and no page request ever touches it.",
    pillar: "clinical-data-engineering",
    tags: "aws, aurora-dsql, dynamodb, data-warehouse, architecture, governance",
    published: true,
    reading_time_minutes: 6,
    hero_image_url: null,
    created_at: new Date("2026-10-27T15:00:00.000Z"),
    updated_at: new Date("2026-10-27T15:00:00.000Z"),
    body: `
<h2>The constraints came first</h2>
<p>The <a href="/platform">clinical data platform</a> on this site runs on a synthetic study warehouse that lives in the browser, in DuckDB. Its cloud side had stayed on paper: an earlier decision record kept the AWS reference design synthesized with nothing deployed, because a live account costs money.</p>
<p>Two things changed on 26 October. The Vercel Marketplace now provisions some AWS products with short-lived OIDC credentials, and I wanted a version that uses only AWS's permanent monthly free quotas, not trials or credits. Of the seven products on offer, two have one: Aurora DSQL, with 100,000 DPUs and 1 GB of storage a month, and DynamoDB, with 25 GB of storage and 25 read and 25 write capacity units in provisioned mode.</p>
<p>The other constraint was compute. The site runs on Vercel's Hobby plan, which allows 4 hours of active CPU in 30 days, and it had used about 3 hours 15 minutes. Any design that added a server call per visitor was out.</p>

<h2>Writes from CI, reads at build time</h2>
<p>The decision, ADR 0070, gives each store one job. DSQL is the warehouse of record: the synthetic gold layer is loaded into it and checked against the DuckDB copy. DynamoDB is to be the run ledger, one item per pipeline or release run, holding versions, hashes and conformance results.</p>
<p>I spent more time on who touches them, and when, than on the products:</p>
<ul>
  <li>Writes come only from GitHub Actions workflows on main, through an OIDC role. No access key exists anywhere. The role may connect to the one cluster, put, query and describe on the one table, and read one CloudWatch metric. A test pins that list so it cannot widen unnoticed. Pull requests, forks and other branches cannot assume the role.</li>
  <li>Reads happen only while the production site is built, through the Marketplace's read role. No route handler, server component, revalidation or middleware calls AWS. Visitors get static pages, and the compute budget does not move.</li>
  <li>A failed read fails the production build, the same rule the site applies to its database and cache. A build without the warehouse variables renders the page without that section. It never fills the gap with invented numbers.</li>
</ul>
<p>I would want the same shape in any clinical platform: one automated path writes the system of record, a second one reads it, and nobody writes to it by hand.</p>

<h2>Prove the copy matches</h2>
<p>Loading a warehouse is the easy part. Knowing the load is right takes more work. The load plan (#3004) is pure code. It emits the statements, batched inside DSQL's limit of 3,000 rows per transaction, and a fingerprint for each table from the rows it loads. The loader (#3013) reads every table back, fingerprints what DSQL returns the same way, and writes a load manifest only when every table matches. It empties the manifest before it drops the first table, so a load that dies halfway leaves no manifest at all instead of an old one that still says everything matched.</p>
<p>Each fingerprint is a row count, a text length and a hash over the sorted rows, so the order DSQL returns rows in does not matter. It is a change detector and not a cryptographic hash, and the code says so. Making the two sides agree meant spelling out how PostgreSQL renders each type as text: dates as YYYY-MM-DD, booleans as words, and decimals sent as text so that no binary float reaches a NUMERIC column.</p>
<p>DSQL has limits of its own: no temporary tables, no triggers, no PL/pgSQL, and one DDL statement per transaction. So its DDL is generated on its own instead of being shared with the DuckDB and T-SQL dialects the warehouse already produces.</p>

<h2>An exit plan before the first load</h2>
<p>The AWS account is on the Free plan: no card, and it closes after six months, around 26 April 2027, unless it is upgraded. The always-free quotas continue only on the paid plan. So the way out is already written down (#3014), with a reminder set for 1 March.</p>
<p>Leaving is cheap because nothing in AWS is the only copy. The repository regenerates the gold layer, and the run ledger is history. The loader speaks plain PostgreSQL, so the same plan, parity check and manifest can point at a separate Neon schema instead. The plan also lists the clean-up: the integrations, the CloudFormation stack, the repository variables, and an amendment to the decision record that says what moved and why.</p>

<h2>Where it stands</h2>
<p>The plan, the loader, the role template and the workflow are merged. The first load has not run yet. It waits on a one-time step in the AWS console that creates the role, and then a manual run of the load workflow, which reports how many DPUs the load used. The workflow stays manual until that number is known. The decision record also commits to a monthly check that usage beyond the free quotas is $0.00.</p>
<p>What I would carry to any regulated cloud platform:</p>
<ul>
  <li>Decide the write path and the read path before choosing the database.</li>
  <li>Store no keys. Use short-lived credentials scoped to one resource, with a test that fails if the policy grows.</li>
  <li>Fail the build when a source is unreachable, instead of publishing fallback data as if it were real.</li>
  <li>Prove each load with a read-back, and write the success record last.</li>
  <li>Write the exit plan while leaving is still cheap.</li>
</ul>
`.trim(),
  },
  {
    id: "fallback-blog-20",
    slug: "one-metric-one-definition-every-tool",
    title: "One Metric, One Definition, Every Tool",
    dek: "When a dashboard, a SQL query and a BI model each define enrollment their own way, they will disagree, and nobody can say which one is right. Define each metric once, as data, and compile it to every tool.",
    pillar: "clinical-data-engineering",
    tags: "semantic-layer, metrics, governance, sql, power-bi, clinical-operations",
    published: true,
    reading_time_minutes: 7,
    hero_image_url: null,
    created_at: new Date("2026-10-27T23:00:00.000Z"),
    updated_at: new Date("2026-10-27T23:00:00.000Z"),
    body: `
<h2>Three numbers for one question</h2>
<p>Ask a clinical operations team how long site activation takes and you can get three answers in one meeting. The dashboard counts from the site's selection. The analyst's SQL counts from the protocol's final version. The BI model counts calendar days where the others count business days, and drops sites that never activated where the others don't. Each number is defensible, and the meeting spends its hour reconciling them instead of deciding anything.</p>
<p>The usual fix is a document: a metric dictionary that every tool is meant to follow. A document doesn't execute, so each tool still holds its own copy of the logic, and each copy drifts on its own schedule.</p>
<p>The <a href="/platform/governance">clinical data platform</a> on this site takes the other route. Each metric is defined once, as data, and every tool's version is compiled from that one definition.</p>

<h2>A definition is a record</h2>
<p>The registry holds 53 governed metrics. Each one is a record instead of a SQL string: the gold table it reads, the aggregation, the expression, the filters, the grain, the dimensions it may be grouped by, the unit and display format, a named owner and data steward, a link to the business glossary term it implements, a semantic version and a change log.</p>
<p>Site activation cycle time, for example, is the median of days from a site's first version in the site dimension to its activation date, over sites that have activated. Its description names the governed source of the start date: the study's protocol finalisation date, which the warehouse build uses to open each site's first version.</p>
<p>From that one record a compiler emits five targets:</p>
<ul>
  <li>SQL for DuckDB, PostgreSQL and SQL Server: three dialects, because a median, a date difference and a null comparison are spelled differently in each.</li>
  <li>dbt MetricFlow YAML, for a semantic layer that sits over the warehouse.</li>
  <li>Power BI TMDL measures, for a semantic model, with the metric's display folder and format carried over.</li>
</ul>
<p>The dashboards on the site use a TypeScript evaluator that reads the same records. Nobody hand-writes a metric in any of these places. Each generated file is checked in as a golden file, and a test fails when the generated output and the committed one drift apart, so any change to a definition shows up in review as a diff in every tool at once.</p>

<h2>Prove the copies agree</h2>
<p>Compiling from one definition removes hand-written drift, but it cannot show the compiler is right. A wrong join compiled five times is wrong five times.</p>
<p>So the platform computes every metric twice, by independent routes. A test loads the seeded gold tables into DuckDB, runs each metric's generated SQL, and compares the result with the TypeScript evaluator on the same data, for every metric, every allowed dimension and every filter. The two implementations write the joins, the filters, the null handling and the aggregation separately. When they agree, that is evidence both compute what the definition says. When they disagree, one of them has a bug, and the test names the metric.</p>
<p>Only the DuckDB output runs against data here. The PostgreSQL, SQL Server, MetricFlow and TMDL outputs are pinned by their golden files and by the compile rules below, and nothing executes them. That is a known limit.</p>

<h2>Rules that run on every change</h2>
<p>Before anything compiles, a check walks every definition and fails the build when a metric:</p>
<ul>
  <li>reads a table or column that does not exist in the gold model, or a type its aggregation cannot take;</li>
  <li>reads a nullable column without a not-null guard. SQL and DAX treat a null operand differently, so an unguarded null is a place where two correct compilations give two different answers;</li>
  <li>allows a dimension it cannot reach from every table it reads;</li>
  <li>is certified without a glossary term, or has a version its change log does not end at;</li>
  <li>makes a compliance or validation claim in its description.</li>
</ul>
<p>Versions follow semantic versioning, and the check enforces it against a lock file that records each release. Changing a certified metric's formula, grain, unit or default filters, or removing a dimension, is a breaking change and needs a major version. Adding a dimension or changing status needs at least a minor one. A version cannot go backwards, and one version cannot describe two different calculations. A consumer pinned to version 1 of a metric knows that version 1 means one thing.</p>
<p>Reports follow the same rule from the other side: a certified report may use only certified metrics, and no draft or deprecated ones.</p>

<h2>Certification has to mean the source exists</h2>
<p>One metric the registry refused to certify taught me the most. Overdue monitoring visit reports started with a 20-day deadline written into its formula. The number looked fine, but no table in the warehouse held the deadline. Governance does not certify an unsourced business rule, so the metric stayed a draft, and no certified report could use it.</p>
<p>The fix went into the warehouse. Each study got a monitoring plan in the warehouse, with its own visit interval, window and report deadline: 20 days where the sponsor's procedure applies, 15 where a CRO's plan does. Now "overdue" means overdue against the study's own terms, and the metric is certified because its rule has a source a reviewer can open.</p>

<h2>List what you cannot compute</h2>
<p>The registry also keeps a list of metrics it does not define, with the reason and what would be needed. There are six today. One is the query rate per 100 CRF pages, a common operational measure. The gold model counts visits but not the CRF pages a visit produces, so the registry defines a query rate per 100 visits, says why in its description, and lists the per-page rate as a gap naming the missing column.</p>
<p>The alternative is to estimate pages per visit and ship the familiar number, which would look certified and be a guess. A listed gap is also a backlog: each entry says which data would close it.</p>

<h2>What I would take to any warehouse</h2>
<ul>
  <li>Define metrics as data, then compile. A definition that generates the SQL and the BI measure binds every tool; a dictionary nobody executes binds none.</li>
  <li>Compute each metric twice, independently. One definition removes drift between tools. Two implementations that must agree catch the bugs that one definition would copy everywhere.</li>
  <li>Version metrics like an API. A changed calculation under the same version is how two quarters' numbers stop being comparable without anyone noticing.</li>
  <li>Certify only what has a source. A threshold someone typed in is an assumption, and a certified metric should not rest on one.</li>
  <li>Publish your gaps. Saying what you cannot yet measure makes the rest easier to trust.</li>
</ul>
<p>All data on the platform is synthetic. Every study, site and subject is fictional.</p>
`.trim(),
  },
];

/**
 * Static safety net for the blog's Resilient Hybrid Fallback service.
 * Authored blog posts are persisted in the database via `/admin` and
 * served through `BlogPostService`.
 */
export const FALLBACK_BLOG_POSTS: BlogPostData[] = rawFallbackBlogPosts.map(
  (post) => ({
    ...post,
    body: compileTerms(post.body),
  })
);
