import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-99",
  slug: "nextjs-app-router-module-dynamic-and-request-cache-boundaries",
  title:
    "Three Next.js App Router Boundaries: Depth-2 Entry Points, Dynamic Panels, and Request-Scoped Memoization",
  dek: "How splitting monolithic library barrels, lazy-loading inactive workspace panels with prefetch, enforcing static import rules, and adding module-private React cache wrappers cut initial client chunks by 36.5% to 80.0% gzip and eliminated duplicate server lookups.",
  pillar: "field-notes",
  tags: "field-notes, nextjs, react, bundle-size, code-splitting, dependency-cruiser, esbuild, react-cache, performance, architecture",
  published: true,
  reading_time_minutes: 12,
  hero_image_url: null,
  created_at: new Date("2026-12-29T12:30:00.000Z"),
  updated_at: new Date("2026-12-31T18:50:00.000Z"),
  body: `
<p>Most Next.js performance regressions happen quietly at the edges between modules, interactive views, and server render passes. A client component imports one constant from a root library barrel and pulls an entire pipeline engine into five routes. A multi-tab studio renders one active panel on load while shipping eleven hidden panels in the initial page chunk. A dynamic route resolves the same database record twice on every request because metadata generation and the page component call the same lookup helper independently.</p>

<p>Earlier posts on this site already covered separate parts of this stack, so I will not repeat their territory here. <a href="/blog/client-bundle-isolation-build-memory-and-staged-test-guards">Isolating Next.js client bundles, build memory, and staged tests for coding agents</a> covered removing a Node polyfill leak from shared utilities. <a href="/blog/callback-registries-and-prisma-summary-projections">Cutting hidden bytes with callback registries and Prisma summary projections</a> covered inverting a shared typography hook and narrowing list queries. <a href="/blog/indexeddb-study-baselines-coalesced-undo-and-memoized-trees">Moving versioned study baselines to IndexedDB, coalescing typing undo, and memoizing a 72,824-node navigation tree</a> covered browser storage ceilings and sidebar reconciliation inside <a href="/crf">CRF Studio</a>.</p>

<p>This field note documents the next architectural layer: splitting monolithic library barrels into depth-2 entry points, locking those import rules into CI and standalone esbuild outputs, deferring inactive client panels behind dynamic imports, and deduplicating per-request slug queries with module-private React cache wrappers. Every measurement below comes from production bundle builds on this site.</p>

<table>
  <thead>
    <tr>
      <th>Architectural boundary</th>
      <th>Change applied</th>
      <th>Measured before and after</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Study data static entry points</td>
      <td>Split root barrel into metadata, handoff, and review depth-2 entry points plus dynamic engine fallback.</td>
      <td>Removed study-data pipeline engine chunks from initial HTML on 5 clinical and platform routes.</td>
    </tr>
    <tr>
      <td>CRF Studio static entry points</td>
      <td>Split 62-module root facade into 9 focused depth-2 entry points separating core editing from exporters, importers, and simulators.</td>
      <td>Initial JS on <a href="/crf">CRF Studio</a> cut from 554.6 kB to 469.8 kB gzip (2,019.1 kB to 1,460.0 kB raw), and legacy draft migration cut from 200.2 kB to 23.6 kB gzip.</td>
    </tr>
    <tr>
      <td>Arcade wrapper leaf entry points</td>
      <td>Migrated 8 client cabinet wrappers off root game barrels to focused tutorial and metadata leaf modules.</td>
      <td>7 affected arcade initial page chunks cut from 218.3 kB to 43.6 kB gzip (654.4 kB to 122.0 kB raw, an 80.0% drop).</td>
    </tr>
    <tr>
      <td>Standalone watch engine build</td>
      <td>Replaced direct file entry point with a virtual stdin re-export in esbuild exposing only the public engine class.</td>
      <td>Standalone bundle cut from 79,848 bytes to 75,303 bytes under the 81,920-byte (80 KiB) budget (4,545 bytes reclaimed, 8.08% headroom).</td>
    </tr>
    <tr>
      <td>Study Data workbench runtime panels</td>
      <td>Lazy-loaded 11 inactive tabs and drawers behind dynamic client imports with accessible loading skeletons.</td>
      <td>Initial chunk on <a href="/study-data">Study Data Pipeline</a> cut from 45.7 kB to 29.0 kB gzip (172.2 kB to 102.5 kB raw, a 36.5% drop).</td>
    </tr>
    <tr>
      <td>Study workspace runtime tabs</td>
      <td>Lazy-loaded 4 inactive workspace tabs with idempotent hover and focus chunk prefetching.</td>
      <td>Initial workspace chunk cut from 58.5 kB to 23.1 kB gzip (237.8 kB to 78.4 kB raw, a 60.5% drop).</td>
    </tr>
    <tr>
      <td>Dynamic slug server render pass</td>
      <td>Added module-private per-request React cache wrappers on dynamic blog and case-study routes.</td>
      <td>Collapsed duplicate per-request slug lookups across metadata generation and page render into a single lookup while keeping shared server libraries unwrapped.</td>
    </tr>
  </tbody>
</table>

<h2>1. Static entry-point boundaries: stopping monolithic barrels from leaking engines</h2>

<p>TypeScript deep modules work well when a package exposes a clean public facade and hides its internal implementation files. The trouble begins when a single root barrel re-exports both lightweight UI metadata (scenario titles, tutorial scripts, constants) and heavy computational engines (synthetic dataset generators, conformance rule evaluators, exporters, or canvas game loops). When a client component imports one string constant from a root barrel, the bundler has to traverse every re-exported module in that barrel to prove side-effect safety. In practice, modules with frozen registries, lookup tables, or stateful codecs stay retained in the initial client graph.</p>

<h3>Splitting study-data metadata, handoff, and review</h3>

<p>Five public routes covering clinical workflows and <a href="/study-data">Study Data Pipeline</a> were receiving the full study-data pipeline engine in their initial HTML script tags even though most of them only displayed static package paths, scenario descriptions, study-definition handoff helpers, or recorded conformance review tables. To sever that edge without exposing internal implementation folders, I split the public surface into three focused depth-2 entry points:</p>

<ul>
  <li>A pure metadata entry point exports package paths and messy-data scenario descriptions with zero runtime engine imports.</li>
  <li>A handoff entry point exposes study-definition parsing and handoff preparation for platform context helpers and Web Workers without pulling in SDTM, ADaM, or table-and-figure generation.</li>
  <li>A review entry point exports recorded conformance finding loaders, suggestion review reducers, and decision-log serialization helpers.</li>
</ul>

<p>Alongside those three entry points, main-thread pipeline execution calls in client components switched to dynamic imports triggered only when a user actually invokes a fallback run outside the Web Worker. That removed the study-data pipeline engine chunks from the initial HTML of all five routes.</p>

<h3>Splitting a 62-module CRF barrel into 9 depth-2 entry points</h3>

<p>Case Report Form Studio had the same problem at a larger scale. Its root barrel re-exported 62 internal modules covering core form editing, protocol adaptation, conformance checks, exporters, importers, live EDC simulation, command execution, baseline diffing, and review packages. Every client component imported from that root barrel, forcing the initial <a href="/crf">CRF Studio</a> bundle to carry exporters, importers, and simulation logic before a visitor ever opened those dialogs.</p>

<p>Splitting that facade into 9 focused depth-2 entry points (core editing, protocol adaptation, conformance, exporters, importers, EDC simulation, command execution, baselines, and review packages) and isolating pure core engine primitives let on-demand modals import only the slice they need. Rewiring client components cut initial JavaScript on <a href="/crf">CRF Studio</a> from 554.6 kB gzip (2,019.1 kB raw) down to 469.8 kB gzip (1,460.0 kB raw). The sharpest secondary win appeared in legacy draft migration, which dropped from 200.2 kB gzip to 23.6 kB gzip once it stopped pulling in the root barrel.</p>

<h3>Migrating 8 arcade wrappers to leaf entry points</h3>

<p>The <a href="/arcade">Arcade</a> routes showed the largest proportional drop. Each arcade page wraps its game cabinet in a client shell that lazy-loads the interactive canvas game only after the visitor clicks Launch Cabinet. Even though the game components themselves sat behind dynamic imports, eight cabinet wrappers still imported tutorial scripts, input metadata, or companion text from root game barrels. That single static import defeated the lazy boundary and eagerly bundled the game engines into the landing page chunks. Extracting focused leaf entry points for tutorials, input helpers, and companion metadata cut combined initial JavaScript across the 7 affected arcade page chunks from 218.3 kB gzip (654.4 kB raw) to 43.6 kB gzip (122.0 kB raw), an 80.0% reduction.</p>

<h2>2. Automated regression prevention in dependency-cruiser and esbuild</h2>

<p>Cleaning up barrel imports by hand is temporary unless the build enforces the new boundary. Both humans and coding agents naturally reach for root barrels because IDE autocomplete offers them first. One careless import in a future change would quietly pull hundreds of kilobytes back into initial page loads.</p>

<p>To prevent that regression automatically, three error-severity architectural boundary rules now run in static dependency analysis and unit tests: one blocking static imports of the study-data root barrel from client UI and page components (while permitting Web Workers and session hosts), one blocking static imports of the CRF root barrel from UI and hooks, and one blocking root game barrels inside arcade cabinet wrappers. Crucially, the study-data and arcade rules explicitly exempt type-only imports and dynamic imports. Static type imports emit zero runtime JavaScript, and dynamic imports create separate async chunks on demand. Allowing those two dependency types while failing CI on static value imports keeps developer ergonomics clean without weakening the bundle guarantee.</p>

<h3>Standalone bundle tree-shaking with virtual stdin entry points</h3>

<p>Static entry-point discipline applies outside Next.js chunks too. The standalone watch engine ships as a minified immediately invoked bundle under a strict 80 KiB (81,920-byte) ceiling enforced at build time and in unit tests. Previously, the build script pointed esbuild directly at the engine source file as its entry point. Because esbuild treats every exported symbol of an entry file as externally reachable in an IIFE global bundle, all 66 exports survived minification even though standalone consumers only construct the single main engine class. That pushed the bundle to 79,848 bytes, leaving barely 2 KiB of headroom.</p>

<p>Switching to a virtual stdin entry point that re-exports only the single public engine class told esbuild the exact public surface to retain. That one change let esbuild tree-shake 65 unused runtime exports cleanly, cutting the standalone artifact from 79,848 bytes to 75,303 bytes and reclaiming 4,545 bytes (8.08% headroom under the 81,920-byte cap) without modifying a single line of the watch engine itself.</p>

<h2>3. Runtime interactive boundaries: lazy-loading inactive client panels</h2>

<p>Once static barrel leaks are closed, the next source of initial JavaScript weight sits inside multi-view workspaces. A route lands on one default tab, yet statically importing every tab panel means the browser downloads, parses, and compiles code for views the visitor may never open. The <a href="https://nextjs.org/docs/app/guides/lazy-loading">Next.js Lazy Loading Guide</a> documents dynamic client loading as a composite of React lazy loading and Suspense for deferring Client Components into separate chunks, and notes that disabling server pre-rendering makes sense when a component activates only after client interaction or depends on browser state.</p>

<h3>Deferring 11 inactive panels with accessible loading states</h3>

<p>The <a href="/study-data">Study Data Pipeline</a> workbench opens on its default tables-and-figures view. Six peer tabs (datasets, conformance checks, Define-XML viewer, reviewer guides, study definition schedule, and number trace) and five secondary drawers (study handoff summary, injected issue summary, run comparison, visit window editor, and lineage explorer) stay hidden until the visitor switches tabs or opens a secondary control. Moving all 11 inactive panels behind client-only dynamic imports with dedicated loading skeletons cut the initial route chunk from 45.7 kB gzip (172.2 kB raw) to 29.0 kB gzip (102.5 kB raw), a 36.5% drop.</p>

<p>Two accessibility details mattered when splitting those panels. First, every loading skeleton announces itself with status semantics and a busy state alongside a reserved minimum height so screen readers report the pending panel and the layout does not jump while the chunk resolves. Second, jumping to the lineage explorer from a table cell previously focused the lineage heading synchronously. Because the explorer now loads asynchronously, focus handoff retries once the dynamic chunk mounts so keyboard navigation never lands on a missing node.</p>

<h3>Hover and focus prefetching with failure recovery</h3>

<p>In the multi-tab study design workspace, four inactive tabs (schedule, narrative, analysis, and randomization) moved behind client-only dynamic loaders paired with an idempotent prefetch helper wired to pointer hover and keyboard focus on each inactive tab button. Sharing the exact same module-loader promise between the dynamic component and the prefetch map ensures that hovering or tabbing onto a button warms the exact chunk React will mount on click. Tracking in-flight prefetches in a set prevents duplicate requests, and deleting the tab identifier on promise rejection guarantees a transient offline hiccup never permanently poisons future prefetches. Together with isolating the default design tab, this cut the initial workspace chunk from 58.5 kB gzip (237.8 kB raw) to 23.1 kB gzip (78.4 kB raw), a 60.5% drop.</p>

<h2>4. Per-request server deduplication with module-private React cache</h2>

<p>Client bundles are only half of an App Router request. On dynamic content routes for blog posts and case studies, Next.js runs metadata generation first to build HTML head tags and then executes the page component to render the article body. When a route fetches data with native fetch, Next.js memoizes identical GET requests automatically within a render pass. When a route queries Postgres, Prisma, Redis, or a service handler directly, no automatic memoization occurs.</p>

<p>Three official references line up on the exact solution here. The <a href="https://react.dev/reference/react/cache">React cache API Reference</a> states that React cache is strictly for React Server Components and memoizes the result of a data lookup for the duration of a single server request. The <a href="https://nextjs.org/docs/app/api-reference/functions/generate-metadata">Next.js generateMetadata API Reference</a> explicitly recommends using React cache when native fetch is unavailable so metadata generation and page rendering share one query. The <a href="https://nextjs.org/docs/app/guides/caching-without-cache-components">Next.js Caching Guide</a> likewise documents wrapping direct database queries in React cache for single-pass request memoization.</p>

<p>Adding module-private per-request cache wrappers inside each dynamic route file collapsed duplicate slug lookups across metadata generation and page rendering into a single query per request. A natural review question is why I did not wrap the underlying blog lookup helper inside the shared blog library so every caller received memoization automatically. Two architectural constraints ruled that out.</p>

<p>First, React cache is an RSC-only primitive. Shared server libraries are imported by non-RSC contexts including OpenGraph image generators, background scripts, and Node unit tests. Wrapping a shared library export in React cache couples plain data-access code to the React Server Component runtime and behaves inconsistently outside an RSC render pass. Second, keeping the cache wrapper module-private inside each route file makes the cache lifetime obvious at the call site, while static routes that delegate to the shared page and metadata handlers inherit the exact same per-request memoization table.</p>

<p>To verify single-lookup behavior outside the Next.js runtime, dedicated unit tests stub React cache with a per-test map cleared between runs, then invoke metadata generation and the page component sequentially for matching slugs, distinct slugs, missing slugs that trigger not-found handling, and delegating static routes. In every same-slug scenario, the underlying lookup executes exactly once.</p>

<h2>5. Honest trade-offs and maintenance boundaries</h2>

<p>None of these boundaries come for free, and pretending otherwise usually leads teams to over-apply them in the wrong places.</p>

<p>Depth-2 entry points add public files to maintain. Splitting a single root barrel into three or nine entry points means contributors and coding agents must pick the right import path instead of defaulting to the package root. Automated dependency-boundary rules turn that from a tribal-knowledge problem into an immediate lint error, though documentation tooling that resolves root barrels still needs care so public API references stay aligned.</p>

<p>Wrapping inactive panels in client-only dynamic imports trades initial page load bytes for an async chunk fetch when a visitor clicks an inactive tab for the first time. On desktop, wiring prefetch to mouse hover and keyboard focus hides most of that latency behind human pointer movement or tabbing. On touch devices where hover events do not fire ahead of a tap, a visitor on a slow mobile connection will briefly see the accessible loading skeleton while the chunk arrives. That is a worthwhile trade-off for saving 36.5% to 60.5% of initial JavaScript on every landing visit, whereas keeping the default active tab statically imported guarantees first paint never waits on a second round trip.</p>

<p>Finally, React cache only deduplicates work inside one server render pass. It does not cache across separate HTTP requests, and it does not replace daily incremental static revalidation or Redis read-through caching that protect database free-tier quotas across visits. Its scope is narrower and specific: stop a single dynamic route render from paying for the same slug lookup twice.</p>

<p>Looking across all three layers, the common thread is making boundaries explicit where defaults are generous. Depth-2 entry points and automated dependency checks keep static module graphs honest. Virtual stdin re-exports keep standalone esbuild outputs lean. Dynamic imports with accessible skeletons and hover or focus prefetch keep interactive studios fast on first load. Module-private React cache keeps dynamic App Router server passes from repeating work without leaking RSC assumptions into shared libraries.</p>

<h2>References</h2>

<ul>
  <li><a href="https://react.dev/reference/react/cache">React cache API Reference</a> (documents that React cache is for React Server Components and memoizes results per server request).</li>
  <li><a href="https://nextjs.org/docs/app/api-reference/functions/generate-metadata">Next.js generateMetadata API Reference</a> (documents deduplicating non-fetch data lookups across metadata generation and page renders with React cache).</li>
  <li><a href="https://nextjs.org/docs/app/guides/lazy-loading">Next.js Lazy Loading Guide</a> (documents dynamic imports and disabling server rendering for deferring Client Components rendered after interaction).</li>
  <li><a href="https://nextjs.org/docs/app/guides/caching-without-cache-components">Next.js Caching Guide</a> (documents request memoization with React cache for direct database queries within a single render pass).</li>
</ul>
`.trim(),
};
