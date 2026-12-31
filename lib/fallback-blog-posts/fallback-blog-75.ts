import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-75",
  slug: "zero-drift-diataxis-docs-and-static-llms-txt",
  title:
    "Zero-Drift Diataxis Documentation and Static llms.txt Compilation for Coding Agents",
  dek: "Why committing 8,096 generated API reference files broke Git history, how scratch-directory TypeDoc validation and 12 drift gates with exact remedies keep docs accurate, and how build-time llms.txt manifests serve crawlers without waking a serverless database.",
  pillar: "agent-first-dx",
  tags: "agent-first-dx, diataxis, typedoc, documentation, llms-txt, drift-detection, static-analysis, developer-experience",
  published: true,
  reading_time_minutes: 11,
  hero_image_url: null,
  created_at: new Date("2026-12-22T05:00:00.000Z"),
  updated_at: new Date("2026-12-31T05:15:00.000Z"),
  body: `
<p>Most documentation decay starts with a reasonable habit: you add an API reference generator so docs stay in sync with your TypeScript exports, commit the generated markdown so everyone can browse it on GitHub, and drop a few onboarding guides beside it. Six months later, a two-line utility rename produces a 400-line diff in generated markdown, reviewers stop reading pull requests closely, and coding agents burn half their context window wading through stale stubs. Keeping technical documentation clean for both engineers and coding agents comes down to two architectural choices: partitioning human-authored prose under the Diataxis model while untracking generated API output behind strict temporary-directory compilation and 12 non-mutating drift gates, and compiling static llms.txt manifests at build time from checked-in metadata so external crawlers never wake a serverless database.</p>

<p>The tipping point in my own workspace was measurable. By October 2026, generated TypeDoc output had grown to 8,096 of the repository's 11,641 tracked files. Over a two-week stretch, 220 of 352 commits touched generated API markdown, even though zero lines of application runtime code ever read a file from that folder. Around the same time, I needed a clean way for external crawlers and coding agents to discover routes and architectural write-ups without waking a sleeping serverless Postgres instance on every request.</p>

<h2>1. Diataxis partitioning and untracking 8,096 generated files</h2>

<p>Before touching any build script, I needed a folder structure that separated human-authored prose from machine-compiled reference output. Flat documentation folders mix tutorial walkthroughs, operational runbooks, architectural essays, and API specs in one pile, forcing both humans and coding agents to guess where a new guide belongs or whether a file is safe to edit by hand.</p>

<p>Adopting the <a href="https://diataxis.fr/">Diataxis documentation framework</a> splits technical writing into four distinct quadrants based on what the reader is trying to accomplish:</p>

<ul>
  <li>Tutorials hold learning-oriented onboarding journeys that walk a newcomer through a working end-to-end flow.</li>
  <li>How-to guides hold goal-oriented operational recipes, such as adding an HTTP endpoint or running a release check.</li>
  <li>Reference holds information-oriented specifications, covering generated API docs, OpenAPI contracts, and schema or CLI catalogs.</li>
  <li>Explanation holds understanding-oriented architectural essays and design trade-offs.</li>
</ul>

<p>That split solved discovery, yet Git history was still drowning in generated TypeDoc churn. Every public export tweak regenerated dozens of markdown files, and we even maintained a dedicated post-processing script solely to normalize union type ordering so generated files would stop flipping lines across commits. Untracking the generated API subfolder completely fixed the root cause:</p>

<ul>
  <li>The generated API reference directory moved into Git ignore rules while human-authored files elsewhere in the reference quadrant stayed tracked.</li>
  <li>Local API doc compilation stayed one command away whenever someone wants to browse rendered markdown on disk.</li>
  <li>CI drift checking switched to compiling TypeDoc into an isolated scratch directory with strict warning flags, eliminating byte-for-byte diffs of generated API pages and letting us delete the union-ordering workaround entirely.</li>
  <li>The OpenAPI contract stayed committed because external consumers and our complete route-coverage gate inspect it directly, a pattern I detailed in <a href="/blog/static-build-proofs-webpack-chunk-cycles-and-openapi-integrity">Static Build Proofs for Production Web Apps</a>.</li>
</ul>

<p>Two follow-up rules closed the remaining gaps. First, documentation index parity became a hard gate so no new guide can merge without an inbound link from the main docs index or its quadrant index. Second, all TypeDoc options moved into one shared root configuration file restricting public entry points to top-level modules and explicit package barrels, keeping internal implementation folders private.</p>

<h2>2. Isolated temp-directory TypeDoc validation</h2>

<p>Untracking generated API docs only works if broken doc comments and dead symbol links still fail CI. If you simply remove API compilation from pre-commit and CI, doc comments rot within a month. The reliable pattern is compiling in strict mode against a fresh OS temporary directory, failing on any warning, and removing the scratch output unconditionally inside a cleanup block before the process exits.</p>

<p>One shared TypeDoc configuration ensures local doc builds and CI drift checks never disagree on entry points or validation rules. Following the <a href="https://typedoc.org/documents/Options.Validation.html">TypeDoc Validation options documentation</a>, enabling strict warning-as-error and validation-warning-as-error flags forces a non-zero exit whenever a doc tag is malformed, an inline symbol link points to a renamed export, or a module reference breaks. Right after compilation succeeds, the drift checker inspects Git status for unstaged or untracked edits to human-authored documentation files and deletes the temporary folder.</p>

<p>Two honest trade-offs come with this design, and both are worth weighing before adopting it.</p>

<p>First, untracking generated API markdown means you can no longer click through compiled reference pages directly in the GitHub web interface. Anyone who wants rendered API markdown locally has to run the local build step first. In practice, coding agents read TypeScript source files and public barrel exports directly anyway, and removing 8,096 generated files from Git history made code reviews, text searches, and rebases dramatically cleaner.</p>

<p>Second, disabling the unexported-type validation warning is a deliberate encapsulation trade-off. In a deep-module architecture, keeping internal helper types private while exposing clean public function signatures is intentional rather than an oversight. The downside is that a reader browsing compiled docs occasionally sees a helper type name without a clickable link. Pairing that choice with explicit ignore lists for generated database-client internals and a barrel-coverage check keeps public package surfaces disciplined. One operational quirk also matters: compiling a large TypeScript workspace with TypeDoc can consume roughly 2 GB of memory, so CI runners may need a raised Node heap limit when running alongside other checks.</p>

<h2>3. Twelve non-mutating drift gates with copy-pasteable remedies</h2>

<p>Strict API compilation catches broken doc comments, while the rest of a repository's documentation drifts in eleven other ways. Routes get added without updating the OpenAPI contract or route registry. Guides get renamed without updating relative links. New markdown files land with zero inbound navigation links, turning into orphan pages nobody discovers. Design manifests, clinical reference catalogs, and CI input files silently fall behind their source modules.</p>

<p>Running twelve explicit, non-mutating drift gates in one pass catches every category before merge:</p>

<table>
  <thead>
    <tr>
      <th>Drift gate</th>
      <th>What it verifies</th>
      <th>Remedy class</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Authored documentation</td>
      <td>Strict scratch-directory TypeDoc build plus unstaged or untracked edits in authored documentation directories.</td>
      <td>Authored (stage intended edits)</td>
    </tr>
    <tr>
      <td>OpenAPI contract</td>
      <td>Complete HTTP route coverage, operation security metadata, OpenAPI 3.1 structure, JSON Schema identifier parity, and validator policy rules.</td>
      <td>Generated (run automated fix)</td>
    </tr>
    <tr>
      <td>Onboarding guides</td>
      <td>Alignment between onboarding documentation, workspace scripts, and setup prerequisites.</td>
      <td>Generated (run automated fix)</td>
    </tr>
    <tr>
      <td>Directory topology</td>
      <td>Architectural layout documentation compared against the real workspace tree.</td>
      <td>Generated (run automated fix)</td>
    </tr>
    <tr>
      <td>Relative markdown links</td>
      <td>Code-aware relative link resolution across root docs, guides, and architecture records.</td>
      <td>Authored (fix broken target by hand)</td>
    </tr>
    <tr>
      <td>Public route registry</td>
      <td>Parity between rendered application routes and the central public route catalog.</td>
      <td>Generated (run automated fix)</td>
    </tr>
    <tr>
      <td>Schema parity</td>
      <td>Technical guide database snippets and environment variable references compared against canonical schemas.</td>
      <td>Generated (run automated fix)</td>
    </tr>
    <tr>
      <td>Agent manifests</td>
      <td>Line-ending-normalized byte parity of static llms.txt and llms-full.txt files against the build generator.</td>
      <td>Generated (run manifest generator)</td>
    </tr>
    <tr>
      <td>Documentation index parity</td>
      <td>Inbound links from the root docs index or quadrant indexes for every authored guide.</td>
      <td>Authored (add inbound index link)</td>
    </tr>
    <tr>
      <td>Design manifest</td>
      <td>In-memory comparison between typed design tokens and the global stylesheet.</td>
      <td>Generated (run theme generator)</td>
    </tr>
    <tr>
      <td>Clinical reference catalogs</td>
      <td>In-memory comparison of generated clinical platform reference catalogs against live definitions.</td>
      <td>Generated (run catalog generator)</td>
    </tr>
    <tr>
      <td>CI input manifests</td>
      <td>In-memory comparison of generated CI input hashes and Python requirement lockfiles.</td>
      <td>Generated (run automated fix)</td>
    </tr>
  </tbody>
</table>

<p>Two of those gates require careful engineering because naive implementations generate constant noise or silent misses.</p>

<p>First, a plain regular expression over raw markdown files trips on every example link inside fenced code blocks or inline code spans. A code-aware link checker scans line by line while tracking the active fence character (backtick or tilde) and fence length, blanks out fenced blocks, and removes inline code spans per paragraph before matching relative links. It skips fragment anchors, external schemes, and protocol-relative URLs, strips query strings and fragments from relative paths, skips generated or dependency directories, tracks canonical ancestor paths to avoid symlink cycles, and verifies each target exists on disk.</p>

<p>Second, documentation index parity should fail closed. The checker scans every authored markdown guide, collects every index file (supporting inline links, reference-style links, and directory links resolving to nested index pages), and confirms every authored guide has at least one inbound link. Any filesystem read or stat failure is recorded as a hard error rather than swallowed, so a broken permission or unreadable directory fails CI instead of falsely reporting zero unindexed files.</p>

<p>The usability detail that saves the most engineering time is mapping every drift category to an exact, copy-pasteable remedy. Vague failures like "regenerate stale references" waste a full pre-commit cycle whenever a contributor or coding agent guesses the wrong script. Separating generated drift from authored drift solves that cleanly: generated gates print the exact generator command and staging step, while authored gates never mutate or auto-stage files so human prose edits are never overwritten silently.</p>

<h2>4. Compile-time static llms.txt manifests with zero database wakes</h2>

<p>Clean repository docs help people and coding agents working inside the repo. External crawlers and coding agents fetching a live web app face a different obstacle: modern sites wrap technical writing inside navigation bars, interactive canvases, hydration scripts, and client-side layout chrome. The <a href="https://llmstxt.org/">/llms.txt proposal (published by Jeremy Howard on September 3, 2024)</a> addresses this by placing a concise, standardized markdown index at /llms.txt (a title, blockquote summary, and categorized link lists) alongside an optional expanded dossier at /llms-full.txt.</p>

<p>The tempting shortcut in a server-rendered web app is adding dynamic route handlers that query Postgres on every crawler hit. On a serverless Postgres tier with strict compute budgets, that shortcut breaks an important operational invariant: automated crawler traffic must never wake a sleeping database.</p>

<p>Compiling both files statically into the public asset directory at build time from checked-in route metadata, case-study narratives, and site navigation taxonomy eliminates runtime database wakes completely. Zero database connections open, zero environment variables are consulted, and zero volatile timestamps are emitted. Three details keep the compiled output reproducible across machines and safe from markup sanitization bugs:</p>

<ul>
  <li>Pinning the canonical origin as a constant rather than reading runtime host variables ensures preview deploys, local checkouts, and CI runners emit identical URLs.</li>
  <li>Sorting every route and published case study deterministically before rendering, grouped by top-bar navigation sections with mobile and utility routes collected cleanly at the end, prevents noisy ordering diffs.</li>
  <li>Converting HTML case-study narratives to plain text through a real DOM fragment parser rather than regular expressions avoids mangled nested tags, prevents leftover script or style text, and eliminates double-decoding bugs on escaped angle brackets.</li>
</ul>

<p>In production, this build step generates a compact 85-line index at /llms.txt pointing to key sections plus /llms-full.txt and /sitemap.xml, alongside a 354-line full dossier containing abstracts, architecture summaries, and the complete route map. Because the CDN serves both as static text files, crawler traffic costs zero serverless function invocations and zero database wakes.</p>

<p>Keeping those static files synchronized relies on a cross-platform drift check that regenerates both strings in memory, strips carriage returns before comparing against disk, and fails if anything differs. Normalizing line endings prevents a classic false alarm where a Windows checkout with automatic CRLF conversion fails a drift check on an untouched file.</p>

<p>There is an honest trade-off here too. Because static compilation reads strictly from checked-in source data, a draft or database-only edit created at runtime will not appear in /llms.txt or /llms-full.txt until it is committed and rebuilt. For an engineering archive whose routes and flagship case studies change through pull requests, trading instant database mutability for deterministic builds and zero database wakes is a bargain I would take every time.</p>

<h2>5. Adopting this blueprint incrementally</h2>

<p>You do not need twelve drift gates on day one to capture most of the value. If your TypeScript repository has a noisy generated docs directory or drifting guides, five incremental steps pay off fastest:</p>

<ol>
  <li>Split human-authored documentation into the four Diataxis quadrants and isolate machine-generated API docs inside one git-ignored subfolder.</li>
  <li>Centralize TypeDoc options in one root configuration with strict warning flags enabled, and compile into a fresh OS temporary directory in CI that is always removed in a cleanup block.</li>
  <li>Add two lightweight authored-doc gates next: a code-aware relative markdown link checker that ignores fenced blocks and inline code spans, and a fail-closed index parity check verifying every guide is reachable from an index page.</li>
  <li>Map every drift category to an explicit, copy-pasteable remedy while keeping automated generators strictly separate from human-authored prose.</li>
  <li>Compile static /llms.txt and /llms-full.txt manifests from checked-in metadata with a pinned origin, deterministic sorting, zero timestamps, real DOM HTML-to-text extraction, and a line-ending-tolerant CI drift check.</li>
</ol>

<p>Once those pieces run in pre-commit and CI, documentation stops being a neglected folder people apologize for during onboarding. Every broken link, orphan guide, stale doc comment, or outdated agent manifest fails fast with the exact command needed to fix it, and your Git history goes back to showing real engineering changes instead of 8,096 regenerated markdown files.</p>

<h2>References</h2>

<ul>
  <li><a href="https://diataxis.fr/">Diataxis Documentation Framework</a>: Four-quadrant model separating learning-oriented tutorials, goal-oriented how-to guides, information-oriented technical reference, and understanding-oriented explanation.</li>
  <li><a href="https://llmstxt.org/">The /llms.txt file (Jeremy Howard, September 3, 2024)</a>: Standardized concise markdown manifest specification for coding agents and AI search systems at /llms.txt and /llms-full.txt.</li>
  <li><a href="https://typedoc.org/documents/Options.Validation.html">TypeDoc Validation Options Documentation</a>: Official specification for strict warning-as-error and unexported-type validation controls.</li>
</ul>
`,
};
