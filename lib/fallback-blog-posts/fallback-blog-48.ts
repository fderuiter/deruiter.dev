import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-48",
  slug: "callback-registries-and-prisma-summary-projections",
  title:
    "Cutting Hidden Payload Bytes With Callback Registries and Prisma Summary Projections",
  dek: "How inverting a client cache-invalidation dependency and narrowing an ORM list query stopped shared UI shells and index routes from shipping megabytes of unneeded JavaScript and HTML.",
  pillar: "field-notes",
  tags: "nextjs, webpack, prisma, redis, bundle-size, dependency-inversion, caching, performance, architecture",
  published: true,
  reading_time_minutes: 11,
  hero_image_url: null,
  created_at: new Date("2026-12-19T22:00:00.000Z"),
  updated_at: new Date("2026-12-30T22:48:00.000Z"),
  body: `
<p>Most payload bloat in web applications starts with defaults that are completely reasonable on day one and quietly expensive a year later. On the client, a static import inside a shared hook instructs the bundler to pull the entire transitive dependency tree of that target module into every route rendering the hook. On the server, an ORM list query without an explicit column projection instructs the database driver to return every scalar column on every matching row, even when the calling page only renders titles, dates, and tags. Both defaults over-ship bytes until you replace them with explicit boundaries.</p>

<p>I hit both failure modes on this site during the same week. First, a typography preference hook shared by the global navigation shell was statically importing a text-layout engine and graphics utility module just so it could clear four caches when a reader switched fonts. Second, the blog listing service was reading and caching full HTML article bodies from Postgres and Upstash Redis for routes that only needed archive card metadata or sitemap URLs. Fixing them required two different mechanisms, a tiny zero-dependency callback registry on the client and a dedicated 11-field Prisma summary projection paired with atomic multi-key Redis eviction on the server, yet the underlying engineering principle is identical: stop letting convenience edges decide what crosses the wire.</p>

<p>This field note walks through both boundaries, how static tests keep them from eroding over time, and the honest maintenance trade-offs you take on when splitting defaults into explicit seams. It connects directly to my notes on <a href="/blog/client-bundle-isolation-build-memory-and-staged-test-guards">isolating Next.js client bundles</a>, <a href="/blog/typography-as-accessibility-infrastructure">accessible typography and zero-reflow font switching</a>, and <a href="/blog/nextjs-app-router-module-dynamic-and-request-cache-boundaries">Next.js App Router module and cache boundaries</a>.</p>

<h2>Why default module graphs and default scalar reads drift</h2>

<p>When a feature is small, direct coupling feels clean and economical. If switching between the default font stack and OpenDyslexic needs to flush canvas and text-measurement caches so layouts reflow accurately, importing those caches directly inside the font-preference hook takes five lines and gives immediate TypeScript autocomplete. Similarly, when a blog has four posts, querying every column from the blog table lets the archive page, the sitemap, and the article detail route share a single TypeScript record shape.</p>

<p>The cost arrives later because neither the bundler nor the ORM understands your architectural intent. In a Next.js App Router application, the <a href="https://nextjs.org/docs/app/getting-started/server-and-client-components">Next.js Server and Client Components documentation</a> explains that every module imported into a Client Component becomes part of that component's client module graph and ships in the browser bundle. Once a shared global shell component imports a hook, every static import inside that hook rides along on every single route.</p>

<p>Tree shaking does not rescue you when the imported module executes setup work at load time. As the <a href="https://webpack.js.org/guides/tree-shaking/">webpack Tree Shaking guide</a> explains, dead-code elimination depends on static ES module syntax and side-effect metadata. When a graphics module initializes module-level caches and attaches a window resize listener on import, the bundler must retain that module even if the caller only wanted to clear a cache map.</p>

<p>The database side carries the exact same default bias. According to the <a href="https://www.prisma.io/docs/orm/v7/prisma-client/queries/select-fields">Prisma ORM Select fields documentation</a>, Prisma Client returns all scalar fields by default on a model query and recommends explicit field selection when you want smaller results. On a blog table where the body column holds tens of kilobytes of rendered HTML per article, omitting an explicit field projection means every archive render, related-posts lookup, and sitemap rebuild drags every full article body out of Postgres, serializes it into JSON for Redis, and deserializes it back in memory only to discard the HTML body immediately.</p>

<h2>Part 1: inverting client cache invalidation with a zero-dependency registry</h2>

<p>Before this refactor, the site's typography preference hook managed the persisted font mode (default font stack versus OpenDyslexic) and updated the root document font attribute. To keep measured text heights accurate after a font switch, the hook imported a text-layout cache clearer from Pretext alongside four bounded least-recently-used caches from the graphics utility layer (covering CSS properties, font configuration, prepared text, and measured text layout).</p>

<p>The trouble came from where that hook was mounted. Four global shell components called it: the site footer, the command palette, the skip-to-content control, and the navigation preferences menu. Because those shells mount across the entire site, every route inherited a static client dependency on the text-layout library and the graphics engine, including plain documentation and blog pages that never render a canvas or run Pretext layout measurements.</p>

<p>Flipping the direction of that dependency took roughly twenty-five lines in a standalone callback registry with zero imports of its own. The registry stores invalidation callbacks inside a JavaScript Set, exposes one function to register a callback (returning an idempotent unsubscribe closure for callers that need explicit teardown), and exposes a second function to invoke every registered callback when a font preference changes. Because a Set deduplicates identical function references automatically, registering the same clearer twice is harmless. And when a visitor opens a plain article route where no graphics or text-layout module has loaded, invoking cache invalidation iterates over an empty set and returns immediately.</p>

<h3>Rewiring the hook and self-registering feature modules</h3>

<p>With the registry in place, the shared typography preference hook dropped both heavy static imports and kept only the lightweight invalidation trigger from the zero-dependency registry. When a reader toggles the font preference, the hook updates the document attribute and fires the registry trigger.</p>

<p>Each module that actually owns a font-sensitive cache now registers its own cleanup callback when that module loads. The graphics utility module registers one callback right below its four bounded LRU caches (clearing all four maps plus Pretext's internal cache). Interactive benchmark widgets that call Pretext directly register the layout cache clearer at module scope as well. If both modules load during a session, both clean up cleanly on font switch. If a visitor only reads a blog post or documentation page without visiting a canvas studio, neither heavy bundle ever downloads.</p>

<h3>Guarding the boundary against accidental regressions</h3>

<p>Dependency inversion is easy to undo accidentally six months later when someone adds a new text cache and imports it straight into the shared preference hook. To stop that static edge from creeping back in, a small unit test pairs behavioral assertions (empty registry no-op, unsubscribe cleanup, and Set deduplication) with two static source checks:</p>

<ul>
  <li>The callback registry file itself must stay free of any import or require statements so it can never become a hidden bridge for transitive dependencies.</li>
  <li>The shared typography preference hook must reference only the lightweight callback registry and must never contain static imports of the text-layout library or the graphics utility module.</li>
</ul>

<p>Reading those two source files inside a unit test takes a few milliseconds and fails in CI before a bundle regression ever reaches a production build.</p>

<h3>Trade-offs of module-level self-registration</h3>

<p>Self-registration is compact and fast, yet it introduces three real trade-offs worth weighing before applying it broadly:</p>

<ul>
  <li>Registering a callback at top-level module scope makes the registering module side-effectful. Bundlers must preserve that side effect whenever the module is imported, which is reasonable for a module that already owns mutable module-level caches, though it would be a poor fit for a pure utility library you want to tree-shake aggressively.</li>
  <li>Long-lived module singletons outlive individual React component lifecycles. During hot module replacement in development or across unit tests, stale callbacks can accumulate if a module re-evaluates without clearing its previous registration. Test suites should reset module state between tests, and component-scoped caches should register inside an effect and invoke the returned unsubscribe closure during cleanup rather than registering at module top level.</li>
  <li>Indirection hides who listens to a font change when you only read the typography hook. Searching the codebase for the registration function recovers the full subscriber list immediately, which works well for two or three modules, though a large application with dozens of subscribers would want structured tracing around each invalidator call.</li>
</ul>

<h2>Part 2: narrowing database and Redis payloads with Prisma summary projections</h2>

<p>While the client change trimmed unnecessary JavaScript from shared shells, the server side had a parallel default-overfetch problem in the blog read path. Three routes need the full list of published blog posts without ever rendering an article body: the blog archive index renders summary cards, the article detail route computes related posts and static paths, and the sitemap route emits canonical URLs and last-modified timestamps.</p>

<p>Previously, all three callers went through a full-post list handler that queried Prisma with no field projection and wrote the entire array, including every multi-kilobyte HTML body, into a single Redis key. Every time a new technical post landed in the archive, the Postgres network transfer, the Redis cache payload, and the JSON deserialization cost grew linearly with total prose length.</p>

<h3>Defining an explicit 11-field summary projection and dedicated Redis key</h3>

<p>To fix the over-fetch at the database boundary rather than stripping HTML in JavaScript after the fact, I introduced a dedicated summary-list service backed by an explicit 11-field Prisma projection: identifier, slug, title, dek, content pillar, tags, published flag, reading time, hero image URL, created timestamp, and updated timestamp. Those 11 scalar fields cover everything an archive card, related-posts ranker, or sitemap entry needs while leaving the HTML body completely out of the SQL SELECT clause.</p>

<p>On a cache miss, the service queries Postgres with that 11-field projection, merges any published static fallback posts whose slugs are not shadowed by database records, sorts newest-first with deterministic slug tie-breaking, and caches the projected array under a dedicated environment-scoped Redis key with a one-hour TTL and a 1,500-millisecond timeout guard. Routing the public published-posts facade to this summary service updated the archive page, related-posts lookup, and sitemap in one step, while leaving the single-article detail path and its per-slug cache untouched for full article reads.</p>

<table>
  <thead>
    <tr>
      <th>Read path</th>
      <th>Projection scope</th>
      <th>Cache tier</th>
      <th>Includes HTML body</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Blog archive, related posts, sitemap</td>
      <td>11 scalar metadata fields</td>
      <td>Dedicated published summaries key</td>
      <td>No</td>
    </tr>
    <tr>
      <td>Single article detail page</td>
      <td>Single row by unique slug</td>
      <td>Per-slug article cache key</td>
      <td>Yes</td>
    </tr>
    <tr>
      <td>Legacy full-post list consumers</td>
      <td>Full persisted rows</td>
      <td>Full published list key</td>
      <td>Yes</td>
    </tr>
  </tbody>
</table>

<h3>Atomic multi-key Redis eviction</h3>

<p>Splitting read projections across separate Redis keys introduces a classic cache consistency hazard: if an editor publishes, updates, or unpublishes a post and the eviction path only deletes the per-slug key and the legacy full-list key, the blog archive and sitemap will keep serving stale metadata from the summaries key for up to an hour.</p>

<p>The centralized blog cache eviction service keeps all three keys synchronized by passing the per-slug key, the legacy full-list key, and the published-summaries key together into a single Redis delete command inside the 1,500-millisecond timeout wrapper, followed by Next.js path and tag revalidation. Passing all three keys in one delete command avoids extra network round-trips against Upstash Redis and clears both the detail cache and every list projection at once.</p>

<h3>Testing body exclusion, draft shadowing, and a 15% payload ceiling</h3>

<p>A projection refactor only stays honest when automated tests pin down both its behavioral edge cases and its byte budget. Four test groups lock those guarantees in place:</p>

<ul>
  <li>Query and cache shape tests assert that the database query uses the explicit 11-field selection without a body property, and that every record written to the summaries cache key and returned to callers omits the body field completely.</li>
  <li>Cache-hit tests verify that valid cached summaries skip Postgres altogether, preserve deterministic timestamp and slug ordering, and filter out any unpublished entries.</li>
  <li>Draft shadowing tests confirm that when Postgres holds an unpublished draft whose slug matches a static fallback post, the database slug shadows the fallback entry so an intentionally unpublished draft can never leak back onto the public index.</li>
  <li>A payload-size regression guard serializes every published fallback post with and without bodies and asserts that the summary payload stays strictly below 15% of the full post payload.</li>
</ul>

<p>Because that payload guard runs against the live catalog of fallback posts, every new article added to the archive automatically exercises the projection ratio. If a future change accidentally adds a large text column to the summary projection, the test fails immediately in CI.</p>

<h3>Trade-offs of split read projections</h3>

<p>Separating summary and detail read models cuts serialization and network overhead sharply, though it adds maintenance surface that requires deliberate care:</p>

<ul>
  <li>Every new projection cache key creates a new invalidation obligation. Whenever you add another Redis key for a filtered list or feed, you must wire it into the central cache eviction service or accept stale reads until the one-hour TTL expires. Centralizing eviction helps, yet it still depends on discipline and unit tests whenever a new read slice ships.</li>
  <li>Maintaining separate summary and full-record TypeScript contracts alongside separate validation mappers means adding a new metadata field, such as a canonical URL or co-author, requires updating the Prisma projection, storage port, summary validator, and facade mapper in lockstep.</li>
  <li>Keeping the full-post list handler around for callers that genuinely need complete bodies means two handlers share similar fallback-merging and sorting rules. Whenever merge semantics change, both handlers need matching updates and regression tests.</li>
</ul>

<h2>When to draw explicit boundaries</h2>

<p>Neither pattern is worth applying prematurely. If a hook is only used inside one lazy-loaded studio route, a direct import is simpler to read and debug than a callback registry. If a database table holds small rows of a few hundred bytes each, fetching all scalar columns keeps your types and cache keys simpler without measurable cost.</p>

<p>The signal to introduce an explicit seam is fan-out combined with asymmetry. On the client, fan-out happens when a hook sits inside a global shell (navbar, footer, command palette) while its import target belongs to a specialized feature. On the server, fan-out happens when list endpoints (archives, sitemaps, related-item widgets) read from a table dominated by one large text or JSON column. In both cases, replacing the default edge with a small, tested boundary cuts wasted bytes at the source and stops future additions from quietly inflating every page load.</p>
`.trim(),
};
