import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-99",
  slug: "nextjs-app-router-module-dynamic-and-request-cache-boundaries",
  title:
    "Three Next.js App Router boundaries: depth-2 entry points, dynamic panels, and module-private React.cache",
  dek: "How seven merged December PRs on next 16.5.3 and react 19.3.1 cut initial client chunks by 36.5% to 80.0% gzip, reclaimed 4,545 bytes on the standalone Garmin bundle, enforced barrel rules in dependency-cruiser, and eliminated duplicate server slug lookups.",
  pillar: "field-notes",
  tags: "field-notes, nextjs, react, bundle-size, code-splitting, dependency-cruiser, esbuild, react-cache, performance, architecture",
  published: true,
  reading_time_minutes: 14,
  hero_image_url: null,
  created_at: new Date("2026-12-29T12:30:00.000Z"),
  updated_at: new Date("2026-12-29T12:30:00.000Z"),
  body: `
<p>Most Next.js performance regressions happen quietly at the edges between modules, interactive views, and server render passes. A client component imports one constant from a root library barrel and pulls an entire pipeline engine into five routes. A multi-tab studio renders one active panel on load while shipping eleven hidden panels in the initial page chunk. A dynamic route resolves the same database record twice on every request because <code>generateMetadata</code> and the page component call the same lookup helper independently.</p>
<p>In December, I shipped seven focused pull requests on <code>deruiter.dev</code> (running <code>next</code> <code>16.5.3</code> and <code>react</code> <code>19.3.1</code> in <code>package.json</code>) that tighten all three boundaries together: PR #4541, PR #4543, PR #4544, PR #4545, PR #4549, PR #4550, and PR #4551. Earlier posts already covered separate parts of this stack, so I will not repeat their territory here. <a href="/blog/client-bundle-isolation-build-memory-and-staged-test-guards">Isolating Next.js client bundles, build memory, and staged tests for coding agents</a> covered removing a Node polyfill leak from <code>lib/utils.ts</code>. <a href="/blog/callback-registries-and-prisma-summary-projections">Cutting hidden bytes with callback registries and Prisma summary projections</a> covered inverting a shared typography hook and narrowing list queries. <a href="/blog/indexeddb-study-baselines-coalesced-undo-and-memoized-trees">Moving versioned study baselines to IndexedDB, coalescing typing undo, and memoizing a 72,824-node navigation tree</a> covered browser storage ceilings and sidebar reconciliation inside Case Report Form Studio.</p>
<p>This field note documents the next layer: splitting monolithic library barrels into depth-2 entry points, locking those import rules into CI and standalone esbuild outputs, deferring inactive client panels behind <code>next/dynamic</code>, and deduplicating per-request slug queries with module-private <code>React.cache</code> wrappers. Every measurement below comes directly from the merged changes on <code>main</code>.</p>

<table>
  <thead>
    <tr>
      <th>PR / Commit</th>
      <th>Boundary</th>
      <th>Measured before and after</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>PR #4541 (<code>0c510fcbc</code>)</td>
      <td><code>lib/study-data/*</code> depth-2 splits and dynamic engine runs</td>
      <td>Removed study-data pipeline engine chunks from initial HTML on 5 routes (<code>/clinical</code>, <code>/clinical/pipeline-simulator</code>, <code>/clinical/standards</code>, <code>/platform</code>, <code>/study-data</code>)</td>
    </tr>
    <tr>
      <td>PR #4543 (<code>34b2ef735</code>)</td>
      <td><code>lib/crf/index.ts</code> split into 9 depth-2 entry points</td>
      <td><code>/crf</code> initial JS cut from 554.6 kB to 469.8 kB gzip (2,019.1 kB to 1,460.0 kB raw) and legacy draft migration cut from 200.2 kB to 23.6 kB gzip</td>
    </tr>
    <tr>
      <td>PR #4544 (<code>13e15d9ce</code>)</td>
      <td>8 arcade client wrappers moved to depth-2 leaf entry points</td>
      <td>7 affected arcade initial page chunks cut from 218.3 kB to 43.6 kB gzip (654.4 kB to 122.0 kB raw, an 80.0% drop)</td>
    </tr>
    <tr>
      <td>PR #4550 (<code>ac02efc34</code>)</td>
      <td>esbuild <code>stdin</code> entry point in <code>scripts/build-standalone-engine.ts</code></td>
      <td><code>garmin-engine.js</code> cut from 79,848 bytes to 75,303 bytes under the 81,920-byte (80 KiB) budget (4,545 bytes reclaimed, 8.08% headroom)</td>
    </tr>
    <tr>
      <td>PR #4545 (<code>46e28b927</code>)</td>
      <td>11 inactive panels lazy-loaded in <code>StudyDataWorkbench.tsx</code></td>
      <td><code>/study-data</code> initial chunk cut from 45.7 kB to 29.0 kB gzip (172.2 kB to 102.5 kB raw, a 36.5% drop)</td>
    </tr>
    <tr>
      <td>PR #4549 (<code>419b9e5a4</code>)</td>
      <td>4 inactive tabs lazy-loaded with prefetch in <code>StudyStudioWorkspace.tsx</code></td>
      <td><code>/study-studio</code> initial chunk cut from 58.5 kB to 23.1 kB gzip (237.8 kB to 78.4 kB raw, a 60.5% drop)</td>
    </tr>
    <tr>
      <td>PR #4551 (<code>5753d2bc4</code>)</td>
      <td>Module-private <code>React.cache</code> wrappers on blog and case-study slug routes</td>
      <td>Collapsed duplicate per-request slug lookups across <code>generateMetadata</code> and page render into a single lookup while keeping <code>lib/blog/index.ts</code> unwrapped</td>
    </tr>
  </tbody>
</table>

<h2>1. Static entry-point boundaries: stopping monolithic barrels from leaking engines</h2>
<p>TypeScript deep modules work well when a package exposes a clean public facade at <code>lib/&lt;pkg&gt;/index.ts</code> and hides its internals under <code>internal/</code>. The trouble begins when a single root barrel re-exports both lightweight UI metadata (scenario titles, tutorial scripts, constants) and heavy computational engines (synthetic dataset generators, conformance rule evaluators, exporters, or canvas game loops). When a client component imports one string constant from <code>@/lib/study-data</code> or <code>@/lib/crf</code>, the bundler has to traverse every re-exported module in that barrel to prove side-effect safety. In practice, modules with frozen registries, lookup tables, or stateful codecs stay retained in the initial client graph.</p>

<h3>Splitting study-data metadata, handoff, and review (PR #4541)</h3>
<p>In PR #4541 (commit <code>0c510fcbc</code>), five public routes (<code>/clinical</code>, <code>/clinical/pipeline-simulator</code>, <code>/clinical/standards</code>, <code>/platform</code>, and <code>/study-data</code>) were receiving the study-data pipeline engine in their initial HTML script tags even though most of them only displayed static package paths, scenario descriptions, USDM handoff helpers, or recorded CDISC CORE review tables. To sever that edge without exposing <code>lib/study-data/internal/*</code>, I added three focused depth-2 entry points:</p>
<ul>
  <li><code>lib/study-data/metadata.ts</code> (lines 1 to 80 and beyond) exports pure constants such as <code>SDTM_PACKAGE_DIR</code>, <code>ADAM_PACKAGE_DIR</code>, <code>CSDRG_PATH</code>, <code>ADRG_PATH</code>, and <code>MESSY_DATA_SCENARIOS</code> with zero runtime engine imports.</li>
  <li><code>lib/study-data/handoff.ts</code> (lines 1 to 26) exposes <code>readStudyDefinition</code>, <code>StudyDefinitionError</code>, <code>prepareStudyHandoff</code>, <code>HANDOFF_GENERATED_DOMAINS</code>, and <code>MODELLED_TESTS</code> for platform context helpers and Web Workers without pulling in SDTM, ADaM, or TLF generation.</li>
  <li><code>lib/study-data/review.ts</code> (lines 1 to 46) exports recorded CORE finding loaders, SDTM suggestion review reducers, and decision-log serialization helpers.</li>
</ul>
<p>Alongside those three files, main-thread <code>runPipeline</code> calls in client components switched to dynamic <code>import("@/lib/study-data")</code> only when a user actually triggers a fallback run outside the Web Worker. That removed the study-data pipeline engine chunks from the initial HTML of all five routes.</p>

<h3>Splitting the 62-module CRF barrel into 9 depth-2 entry points (PR #4543)</h3>
<p>Case Report Form Studio had the same problem at a larger scale. <code>lib/crf/index.ts</code> re-exported 62 internal modules covering core form editing, USDM adaptation, conformance checks, exporters, importers, the Live EDC simulator, CLI execution, baseline diffing, and review packages. Every component in <code>components/crf/</code> imported from <code>@/lib/crf</code>, forcing the initial <code>/crf</code> bundle to carry exporters, importers, and simulator code before a user ever opened those dialogs.</p>
<p>PR #4543 (commit <code>34b2ef735</code>) split that facade into 9 focused depth-2 entry points: <code>lib/crf/core.ts</code> (lines 1 to 38), <code>lib/crf/usdm.ts</code>, <code>lib/crf/conformance.ts</code>, <code>lib/crf/exporters.ts</code>, <code>lib/crf/importers.ts</code>, <code>lib/crf/edc-simulator.ts</code>, <code>lib/crf/cli.ts</code>, <code>lib/crf/baselines.ts</code>, and <code>lib/crf/review-package.ts</code>. It also separated pure core engine primitives into <code>lib/crf/internal/study-core-engine.ts</code> so <code>lib/crf/core.ts</code> stays lean while on-demand modals import from <code>@/lib/crf/exporters</code>, <code>@/lib/crf/importers</code>, or <code>@/lib/crf/edc-simulator</code>. Rewiring the client components cut <code>/crf</code> initial JavaScript from 554.6 kB gzip (2,019.1 kB raw) down to 469.8 kB gzip (1,460.0 kB raw). The biggest single secondary win appeared in legacy CRF draft migration, which dropped from 200.2 kB gzip to 23.6 kB gzip once it stopped importing the root barrel.</p>

<h3>Migrating 8 arcade wrappers to leaf entry points (PR #4544)</h3>
<p>The arcade routes showed the sharpest proportional drop. Each arcade page wraps its game cabinet in a client component under <code>components/arcade/*Client.tsx</code> that lazy-loads the interactive canvas game only after the user clicks Launch Cabinet. Even though the game components themselves sat behind <code>next/dynamic</code>, eight wrappers and helper files still imported tutorial scripts, hand-input metadata, or companion text from root game barrels such as <code>lib/trial-and-error/index.ts</code> or <code>lib/patty-drive-thru/index.ts</code>. That single static import defeated the lazy boundary and eagerly bundled the game engines into the landing page chunks.</p>
<p>PR #4544 (commit <code>13e15d9ce</code>) added focused leaf entry points including <code>lib/trial-and-error/tutorial.ts</code> (lines 1 to 8), <code>lib/trial-and-error/hand-input.ts</code>, and <code>lib/patty-drive-thru/companion.ts</code>, then migrated all 8 arcade wrappers (<code>ClinicalChaosClient.tsx</code>, <code>ForBetterOrBulkClient.tsx</code>, <code>LaserLoonClient.tsx</code>, <code>PattyDriveThruClient.tsx</code>, <code>RetroLabyrinthClient.tsx</code>, <code>StudyDirectorClient.tsx</code>, <code>TrialAndErrorClient.tsx</code>, and <code>WorkingWithDuckClient.tsx</code>) off root barrels. Across the 7 affected arcade initial page chunks, combined JavaScript fell from 218.3 kB gzip (654.4 kB raw) to 43.6 kB gzip (122.0 kB raw), an 80.0% reduction.</p>

<h2>2. Automated regression prevention in dependency-cruiser and esbuild</h2>
<p>Cleaning up barrel imports by hand is temporary unless the build enforces the new boundary. Both humans and coding agents naturally reach for <code>@/lib/crf</code> or <code>@/lib/study-data</code> because IDE autocomplete offers the root barrel first. One careless import in a future pull request would quietly pull hundreds of kilobytes back into initial page loads.</p>
<p>To prevent that regression automatically, PR #4541, PR #4543, and PR #4544 added three error-severity rules in <code>.dependency-cruiser.cjs</code> (lines 119 to 161), verified by <code>npm run lint:boundaries</code> and <code>__tests__/dependency-cruiser-boundaries.test.ts</code>:</p>

<pre><code class="language-js">// .dependency-cruiser.cjs (lines 119-161, abbreviated)
{
  name: "no-study-data-barrel-in-client-ui",
  severity: "error",
  from: {
    path: "^(lib/clinical-study-context\\.ts$|components/|app/.*\\.tsx$)",
    pathNot:
      "(\\.worker\\.(ts|tsx|js|mjs)$|/(pipeline-session|sql-data-session|governance-session|lineage-host)\\.ts$|/(page|layout|loading|error|not-found|opengraph-image|twitter-image|icon|apple-icon)\\.tsx$)",
  },
  to: {
    path: "^lib/study-data/index\\.ts$",
    dependencyTypesNot: ["type-only", "dynamic-import"],
  },
},
{
  name: "no-crf-barrel-in-client-ui",
  severity: "error",
  from: {
    path: "^(app/|components/|hooks/|lib/clinical-trial-chaos/)",
  },
  to: {
    path: "^lib/crf/index\\.ts$",
  },
},
{
  name: "no-game-barrel-in-arcade-wrappers",
  severity: "error",
  from: {
    path: "^components/(arcade/[A-Za-z0-9]+Client\\.tsx|[^/]+/actions\\.ts|trial-and-error/tutorial-seen\\.ts)$",
    pathNot:
      "^components/arcade/(ArcadeHubClient|MemeVaultClient|ProtocolDriftClient)\\.tsx$",
  },
  to: {
    path: "^lib/[^/]+/index\\.ts$",
    pathNot: "^lib/arcade/index\\.ts$",
    dependencyTypesNot: ["type-only", "dynamic-import"],
  },
}</code></pre>

<p>Notice the <code>dependencyTypesNot: ["type-only", "dynamic-import"]</code> clause on the study-data and arcade rules. Static <code>import type</code> declarations emit zero runtime JavaScript, and dynamic <code>import()</code> calls create separate async chunks on demand. Allowing those two dependency types while failing CI on static value imports keeps ergonomics clean without weakening the bundle guarantee.</p>

<h3>Standalone bundle tree-shaking with esbuild stdin (PR #4550)</h3>
<p>Static entry-point discipline applies outside Next.js webpack chunks too. The repository compiles a standalone IIFE artifact (<code>garmin-engine.js</code>) via <code>scripts/build-standalone-engine.ts</code> with a strict 80 KiB (81,920-byte) ceiling enforced at build time and in <code>__tests__/build-standalone.test.ts</code>. Before PR #4550 (commit <code>ac02efc34</code>), the script pointed esbuild directly at <code>lib/garmin/engine.ts</code> as <code>entryPoints</code>. Because esbuild treats every exported symbol of an entry file as externally reachable in an IIFE global bundle, all 66 exports of <code>engine.ts</code> survived minification even though standalone consumers only construct <code>GarminWatchEngine</code>. That pushed <code>garmin-engine.js</code> to 79,848 bytes, leaving barely 2 KiB of headroom.</p>
<p>Switching to a virtual <code>stdin</code> entry point in <code>scripts/build-standalone-engine.ts</code> (lines 29 to 49) told esbuild the exact public surface to retain:</p>

<pre><code class="language-ts">// scripts/build-standalone-engine.ts (lines 29-49)
await esbuild.build({
  stdin: {
    contents: 'export { GarminWatchEngine } from "./lib/garmin/engine";',
    resolveDir: rootDir,
    loader: "ts",
  },
  absWorkingDir: rootDir,
  bundle: true,
  minify: true,
  format: "iife",
  globalName: "GarminEngine",
  target: ["es2020"],
  outfile: temporaryOutput,
});

const contents = fs.readFileSync(temporaryOutput);
if (contents.byteLength &gt; maxSizeBytes) {
  throw new Error(
    \`[BUILD ERROR] Standalone JavaScript artifact (\${(contents.byteLength / 1024).toFixed(2)} KB) exceeds the \${(maxSizeBytes / 1024).toFixed(2)} KB budget.\`
  );
}</code></pre>

<p>That single re-export let esbuild tree-shake 65 unused runtime exports cleanly, cutting <code>garmin-engine.js</code> from 79,848 bytes to 75,303 bytes. Reclaiming 4,545 bytes restored 8.08% headroom under the 81,920-byte limit without modifying a single line of the Garmin game engine itself.</p>

<h2>3. Runtime interactive boundaries: lazy-loading inactive client panels</h2>
<p>Once static barrel leaks are closed, the next source of initial JavaScript weight sits inside multi-view workspaces. A route like <code>/study-data</code> or <code>/study-studio</code> lands on one default tab, yet statically importing every tab panel means the browser downloads, parses, and compiles code for views the visitor may never open. The <a href="https://nextjs.org/docs/app/guides/lazy-loading">Next.js Lazy Loading Guide</a> documents <code>next/dynamic</code> as a composite of <code>React.lazy</code> and <code>Suspense</code> for deferring Client Components into separate chunks, and notes that <code>ssr: false</code> skips server pre-rendering when a component only activates after client interaction or depends on browser state.</p>

<h3>Deferring 11 inactive panels in StudyDataWorkbench (PR #4545)</h3>
<p><code>components/study-data/StudyDataWorkbench.tsx</code> opens on the Tables and figures (<code>tlf</code>) tab. Six other tabs (datasets, conformance checks, Define-XML viewer, reviewer guides, study definition schedule, and number trace) and five secondary drawers or sections (study handoff summary, injected issue summary, run comparison, visit window editor, and the lineage explorer) are hidden until the user switches tabs, opens a secondary control, or inspects lineage. In PR #4545 (commit <code>46e28b927</code>), lines 93 to 218 of <code>StudyDataWorkbench.tsx</code> moved all 11 inactive panels behind <code>next/dynamic</code> with <code>ssr: false</code> and dedicated accessible loading fallbacks (<code>TabPanelSkeleton</code>, <code>SecondaryPanelSkeleton</code>, and <code>LineageExplorerSkeleton</code>):</p>

<pre><code class="language-tsx">// components/study-data/StudyDataWorkbench.tsx (lines 93-103 and 132-138)
function TabPanelSkeleton({ label }: { readonly label: string }) {
  return (
    &lt;div
      role="status"
      aria-busy="true"
      className={\`\${PANEL} flex min-h-[20rem] items-center justify-center p-6 text-sm text-slate-300\`}
    &gt;
      Loading {label}...
    &lt;/div&gt;
  );
}

const ConformancePanel = dynamic(
  () =&gt; import("./ConformancePanel").then((mod) =&gt; mod.ConformancePanel),
  {
    ssr: false,
    loading: () =&gt; &lt;TabPanelSkeleton label="conformance checks" /&gt;,
  }
);</code></pre>

<p>Two accessibility details mattered when splitting those panels. First, every skeleton carries <code>role="status"</code> and <code>aria-busy="true"</code> alongside a reserved <code>min-h-[20rem]</code> container so screen readers announce the pending panel and the page avoids layout shift while the chunk resolves. Second, jumping to the lineage explorer from a table cell previously focused the lineage heading synchronously. Because <code>LineageExplorer</code> now loads asynchronously, <code>focusLineageHeading</code> (line 943) retries focus once the dynamic chunk mounts so keyboard navigation never lands on a missing node. Splitting those 11 panels cut the <code>/study-data</code> initial chunk from 45.7 kB gzip (172.2 kB raw) to 29.0 kB gzip (102.5 kB raw), a 36.5% drop.</p>

<h3>Deferring 4 inactive tabs with hover and focus prefetch in StudyStudioWorkspace (PR #4549)</h3>
<p><code>components/study-workspace/StudyStudioWorkspace.tsx</code> lands on the Study Design tab (<code>design</code>), while four peer tabs (<code>StudySchedulePanel</code>, <code>StudyNarrativePanel</code>, <code>StudyAnalysisPanel</code>, and <code>RandomizationWorkspace</code>) sit behind the tablist. In PR #4549 (commit <code>419b9e5a4</code>), lines 51 to 116 wrapped all four inactive panels in <code>next/dynamic</code> with <code>ssr: false</code> and <code>StudyTabPanelSkeleton</code>, while pairing each dynamic loader with an idempotent <code>prefetchTabPanel</code> helper:</p>

<pre><code class="language-tsx">// components/study-workspace/StudyStudioWorkspace.tsx (lines 77-96 and 261-267)
const LAZY_TAB_LOADERS: Readonly&lt;
  Record&lt;LazyStudyStudioTabId, () =&gt; Promise&lt;unknown&gt;&gt;
&gt; = {
  schedule: loadSchedulePanel,
  narrative: loadNarrativePanel,
  analysis: loadAnalysisPanel,
  randomization: loadRandomizationWorkspace,
};

const prefetchedTabPanels = new Set&lt;LazyStudyStudioTabId&gt;();

function prefetchTabPanel(tabId: StudyStudioTabId): void {
  if (tabId === "design" || prefetchedTabPanels.has(tabId)) {
    return;
  }
  prefetchedTabPanels.add(tabId);
  void LAZY_TAB_LOADERS[tabId]().catch(() =&gt; {
    prefetchedTabPanels.delete(tabId);
  });
}

// Wired onto each inactive tab button:
onClick={() =&gt; selectTab(tab.id)}
onMouseEnter={() =&gt; {
  if (!selected) prefetchTabPanel(tab.id);
}}
onFocus={() =&gt; {
  if (!selected) prefetchTabPanel(tab.id);
}}</code></pre>

<p>Sharing the exact same module-loader function between <code>dynamic(loadSchedulePanel, ...)</code> and <code>LAZY_TAB_LOADERS.schedule</code> ensures that hovering or tabbing onto a button warms the exact chunk that React will mount on click. Deleting <code>tabId</code> from <code>prefetchedTabPanels</code> inside <code>.catch()</code> guarantees a transient offline hiccup does not permanently poison future prefetches. Together with extracting <code>StudyDesignPanel.tsx</code>, PR #4549 cut the <code>/study-studio</code> initial chunk from 58.5 kB gzip (237.8 kB raw) to 23.1 kB gzip (78.4 kB raw), a 60.5% drop.</p>

<h2>4. Per-request server deduplication with module-private React.cache</h2>
<p>Client bundles are only half of an App Router request. On dynamic content routes like <code>/blog/[slug]</code> and <code>/case-studies/[slug]</code>, Next.js runs <code>generateMetadata</code> first to build the HTML <code>&lt;head&gt;</code> tags and then executes the default page component to render the article body. When a route fetches data with native <code>fetch</code>, Next.js memoizes identical GET requests automatically within a render pass. When a route queries Postgres, Prisma, Redis, or a service handler directly, no automatic memoization occurs.</p>
<p>Three official references line up on the exact solution here. The <a href="https://react.dev/reference/react/cache">React cache API Reference</a> states that <code>React.cache</code> is only for React Server Components and memoizes the result of a data lookup for the duration of a single server request. The <a href="https://nextjs.org/docs/app/api-reference/functions/generate-metadata">Next.js generateMetadata API Reference</a> explicitly recommends using <code>React.cache</code> when <code>fetch</code> is unavailable so metadata generation and page rendering share one query. The <a href="https://nextjs.org/docs/app/guides/caching-without-cache-components">Next.js Caching Guide</a> likewise documents wrapping direct database queries in <code>React.cache</code> for single-pass request memoization.</p>
<p>Before PR #4551 (commit <code>5753d2bc4</code>), both <code>app/blog/[slug]/page.tsx</code> and <code>app/case-studies/[slug]/page.tsx</code> invoked their slug lookups twice per render pass: once inside <code>generateMetadata</code> and once inside the page component. Adding module-private wrappers collapsed those duplicate calls into one lookup per request:</p>

<pre><code class="language-ts">// app/blog/[slug]/page.tsx (lines 36-38, 49, and 97-101)
const getCachedBlogPost = cache(async (slug: string) =&gt;
  getBlogPostBySlug(slug)
);

// Inside generateMetadata:
const post = await getCachedBlogPost(slug);

// Inside BlogPostPage:
const [allPosts, post, caseStudiesResult] = await Promise.all([
  getAllPublishedBlogPosts(),
  getCachedBlogPost(slug),
  new ListCaseStudyListItemsHandler().execute(),
]);</code></pre>

<pre><code class="language-ts">// app/case-studies/[slug]/page.tsx (lines 62-65, 77, and 130-134)
const getCachedCaseStudy = cache(async (slug: string) =&gt; {
  const studyResult = await new GetCaseStudyBySlugHandler().execute({ slug });
  return studyResult.success ? studyResult.data : null;
});

// Inside generateMetadata:
const study = await getCachedCaseStudy(slug);

// Inside CaseStudyPage:
const [allStudiesResult, study, allPosts] = await Promise.all([
  new ListCaseStudyListItemsHandler().execute(),
  getCachedCaseStudy(slug),
  getAllPublishedBlogPosts(),
]);</code></pre>

<h3>Why the wrappers stay module-private instead of wrapping lib/blog/index.ts</h3>
<p>A natural question during review is why I did not wrap <code>getBlogPostBySlug</code> directly inside <code>lib/blog/index.ts</code> so every caller got memoization automatically. Two architectural constraints ruled that out.</p>
<p>First, <code>React.cache</code> is an RSC-only primitive. <code>lib/blog/index.ts</code> is a shared server library imported by non-RSC contexts including <code>app/blog/[slug]/opengraph-image.tsx</code> (lines 56 to 57, which dynamically imports <code>getBlogPostBySlug</code> inside a Satori image handler), background scripts, and Node unit tests. Wrapping a shared library export in <code>React.cache</code> couples plain data-access code to the React Server Component runtime and breaks or behaves inconsistently in callers that do not run inside an RSC render context.</p>
<p>Second, keeping <code>getCachedBlogPost</code> and <code>getCachedCaseStudy</code> module-private inside each route file makes the lifetime of the cache obvious at the call site. Every call inside that route file shares the same per-request memoization table, including delegating static routes such as <code>app/case-studies/designing-for-my-brother/page.tsx</code> and <code>app/work/laser-loon/page.tsx</code> that re-export or delegate into <code>CaseStudyPage</code> and its <code>generateMetadata</code>.</p>

<h3>Verifying single-lookup behavior in Vitest</h3>
<p>Because unit tests run in Vitest outside the Next.js RSC runtime, PR #4551 added <code>__tests__/slug-page-request-cache.test.ts</code> (lines 36 to 104 and 195 to 410). The test mocks <code>react</code> with a per-test request-scoped <code>cacheStub</code> backed by a <code>Map</code> cleared in <code>beforeEach</code>, then exercises both <code>generateMetadata</code> and the default page export sequentially for the same slug, for distinct slugs, for missing slugs that trigger <code>notFound()</code>, and for the two delegating static case-study routes. In every same-slug scenario, the test asserts that <code>getBlogPostBySlugMock</code> or <code>getCaseStudyBySlugExecuteMock</code> is called exactly once.</p>

<h2>5. Honest trade-offs and maintenance boundaries</h2>
<p>None of these boundaries come for free, and pretending otherwise usually leads teams to over-apply them in the wrong places.</p>
<p>Depth-2 entry points add public files to maintain. Splitting <code>lib/crf/index.ts</code> into nine entry points and <code>lib/study-data</code> into three means new contributors and coding agents have to choose the right import path instead of defaulting to the package root. Automated rules in <code>.dependency-cruiser.cjs</code> turn that from a tribal-knowledge problem into an immediate lint error, and we also have to keep <code>typedoc.json</code> aligned because TypeDoc resolves root barrels rather than every depth-2 leaf.</p>
<p>Wrapping inactive panels in <code>next/dynamic</code> with <code>ssr: false</code> trades initial page load bytes for an async chunk fetch when a user clicks an inactive tab for the first time. On desktop, wiring <code>prefetchTabPanel</code> to <code>onMouseEnter</code> and <code>onFocus</code> hides most of that latency behind human pointer movement or keyboard tabbing. On touch devices where hover events do not fire ahead of a tap, a user on a slow mobile connection will briefly see the <code>aria-busy</code> skeleton while the chunk arrives. That is a worthwhile trade-off for saving 36.5% to 60.5% of initial JavaScript on every landing visit, whereas I deliberately kept the default active tab (<code>tlf</code> in <code>/study-data</code> and <code>design</code> in <code>/study-studio</code>) statically imported so first paint never waits on a second round trip.</p>
<p>Finally, <code>React.cache</code> only deduplicates work inside one server render pass. It does not cache across separate HTTP requests, and it does not replace the daily ISR backstop (<code>export const revalidate = 86400</code>) or Upstash Redis caching that protect Neon free-tier quotas across visits. Its job is narrower and specific: stop a single dynamic route render from paying for the same slug lookup twice.</p>
<p>Looking across all seven pull requests, the common thread is making boundaries explicit where defaults are generous. Depth-2 entry points and <code>.dependency-cruiser.cjs</code> keep static module graphs honest. Virtual <code>stdin</code> re-exports keep standalone esbuild outputs lean. Dynamic imports with accessible skeletons and hover/focus prefetch keep interactive studios fast on first load. Module-private <code>React.cache</code> keeps dynamic App Router server passes from repeating work without leaking RSC assumptions into shared libraries.</p>

<h2>References</h2>
<ul>
  <li><a href="https://react.dev/reference/react/cache">React cache API Reference</a>: Documents that <code>React.cache</code> is for React Server Components and caches results per server request.</li>
  <li><a href="https://nextjs.org/docs/app/api-reference/functions/generate-metadata">Next.js generateMetadata API Reference</a>: Documents deduplicating non-<code>fetch</code> data lookups across <code>generateMetadata</code> and page renders with <code>React.cache</code>.</li>
  <li><a href="https://nextjs.org/docs/app/guides/lazy-loading">Next.js Lazy Loading Guide</a>: Documents <code>next/dynamic</code> and <code>ssr: false</code> for deferring Client Components rendered after interaction.</li>
  <li><a href="https://nextjs.org/docs/app/guides/caching-without-cache-components">Next.js Caching Guide</a>: Documents request memoization with <code>React.cache</code> for direct database queries within a single render pass.</li>
  <li><a href="https://github.com/fderuiter/deruiter.dev/pull/4541">PR #4541 (commit <code>0c510fcbc</code>)</a>: Split <code>lib/study-data/metadata.ts</code>, <code>handoff.ts</code>, and <code>review.ts</code> and removed pipeline engine chunks from 5 initial routes.</li>
  <li><a href="https://github.com/fderuiter/deruiter.dev/pull/4543">PR #4543 (commit <code>34b2ef735</code>)</a>: Split <code>lib/crf/index.ts</code> into 9 depth-2 entry points, cutting <code>/crf</code> initial JS from 554.6 kB to 469.8 kB gzip and legacy draft migration from 200.2 kB to 23.6 kB gzip.</li>
  <li><a href="https://github.com/fderuiter/deruiter.dev/pull/4544">PR #4544 (commit <code>13e15d9ce</code>)</a>: Migrated 8 arcade wrappers to depth-2 leaf entry points, cutting 7 initial page chunks from 218.3 kB to 43.6 kB gzip (80.0% drop).</li>
  <li><a href="https://github.com/fderuiter/deruiter.dev/pull/4545">PR #4545 (commit <code>46e28b927</code>)</a>: Lazy-loaded 11 inactive panels in <code>StudyDataWorkbench.tsx</code> with <code>aria-busy</code> skeletons, cutting <code>/study-data</code> from 45.7 kB to 29.0 kB gzip (36.5% drop).</li>
  <li><a href="https://github.com/fderuiter/deruiter.dev/pull/4549">PR #4549 (commit <code>419b9e5a4</code>)</a>: Lazy-loaded 4 inactive tabs in <code>StudyStudioWorkspace.tsx</code> with hover and focus prefetch, cutting <code>/study-studio</code> from 58.5 kB to 23.1 kB gzip (60.5% drop).</li>
  <li><a href="https://github.com/fderuiter/deruiter.dev/pull/4550">PR #4550 (commit <code>ac02efc34</code>)</a>: Narrowed <code>scripts/build-standalone-engine.ts</code> via esbuild <code>stdin</code>, cutting <code>garmin-engine.js</code> from 79,848 bytes to 75,303 bytes under the 81,920-byte budget.</li>
  <li><a href="https://github.com/fderuiter/deruiter.dev/pull/4551">PR #4551 (commit <code>5753d2bc4</code>)</a>: Added module-private <code>React.cache</code> wrappers in <code>app/blog/[slug]/page.tsx</code> and <code>app/case-studies/[slug]/page.tsx</code> with Vitest verification in <code>__tests__/slug-page-request-cache.test.ts</code>.</li>
</ul>
`,
};
