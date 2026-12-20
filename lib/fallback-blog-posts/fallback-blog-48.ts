import type { BlogPostData } from "./types";

export const post: BlogPostData = {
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
};
