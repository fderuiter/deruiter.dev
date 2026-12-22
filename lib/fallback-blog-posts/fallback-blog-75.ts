import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-75",
  slug: "zero-drift-diataxis-docs-and-static-llms-txt",
  title:
    "Zero-drift Diataxis docs and static llms.txt compilation for coding agents",
  dek: "Why committing 8,096 TypeDoc files broke our Git history, how isolated temp-directory builds and 12 drift gates with copy-pasteable remedies keep docs accurate, and how we compile deterministic llms.txt manifests without waking the database.",
  pillar: "agent-first-dx",
  tags: "agent-first-dx, diataxis, typedoc, documentation, llms-txt, drift-detection, dx-doctor, typescript",
  published: true,
  reading_time_minutes: 11,
  hero_image_url: null,
  created_at: new Date("2026-12-22T05:00:00.000Z"),
  updated_at: new Date("2026-12-22T05:00:00.000Z"),
  body: `
<p>Most documentation decay starts with a reasonable habit. You add a generator so API reference pages stay in sync with your TypeScript exports, commit the output so everyone can browse it on GitHub, and write a few onboarding guides next to it in <code>docs/</code>. Six months later, a two-line rename in a utility module produces a 400-line diff in generated markdown, contributors stop reading pull request diffs closely, and coding agents opening the repository spend half their context window wading through stale reference stubs and unlinked guides.</p>
<p>By October 2026, our generated TypeDoc folder had grown to 8,096 of the repository's 11,641 tracked files. Between 2026-10-12 and 2026-10-26, 220 of 352 commits touched <code>docs/reference/api/</code>, even though zero lines of application runtime code ever read a file from that directory. Around the same time, we needed a predictable way for external crawlers and coding agents to discover our routes and architectural write-ups without waking our serverless Postgres database on every request.</p>
<p>This post walks through the two halves of the system we settled on. First, how ADR 0023 partitions authored documentation under the Diataxis model, untracks generated TypeDoc output, compiles TypeDoc strictly inside an OS temp directory, and enforces 12 non-mutating drift gates with copy-pasteable remedies. Second, how ADR 0053 and ADR 0043 compile deterministic <code>public/llms.txt</code> and <code>public/llms-full.txt</code> manifests from checked-in TypeScript data at build time, verified by a CRLF-tolerant drift check.</p>

<h2>1. Diataxis partitioning and untracking 8,096 generated files</h2>
<p>Before changing any build script, we needed a directory layout that separated human-authored prose from machine-compiled reference output. Flat <code>docs/</code> folders mix tutorial walkthroughs, operational runbooks, architectural essays, and API specs in one pile, which makes both humans and coding agents guess where a new note belongs or whether a file is safe to edit by hand.</p>
<p>ADR 0023 adopts the <a href="https://diataxis.fr/">Diataxis documentation framework</a>, which splits technical writing into four distinct quadrants based on what the reader is trying to do. Learning-oriented onboarding journeys live in <code>docs/tutorials/</code>. Goal-oriented operational recipes, such as adding an API route or running a release check, live in <code>docs/how-to/</code>. Information-oriented specifications live in <code>docs/reference/</code>, covering generated TypeDoc markdown in <code>docs/reference/api/</code>, <code>openapi.json</code>, and CLI or schema catalogs. Understanding-oriented architectural discussions live in <code>docs/explanation/</code>.</p>
<p>That split solved the discovery problem, yet the repository was still drowning in generated TypeDoc churn. Every public export tweak regenerated dozens of markdown files, and we even had a helper script (<code>scripts/docs-union-order.ts</code>) solely to normalize union type ordering so TypeDoc would stop flipping lines across commits. On 2026-10-28 (following the owner decision on 2026-10-26), we amended ADR 0023 to untrack <code>docs/reference/api/</code> completely:</p>
<ul>
  <li><code>docs/reference/api/</code> moved into <code>.gitignore</code> while authored files elsewhere in <code>docs/reference/</code> stayed tracked.</li>
  <li><code>npm run compile-docs</code> remained available for generating the full markdown reference locally whenever someone wants to browse it.</li>
  <li><code>npm run check-docs-drift</code> switched to compiling TypeDoc into a scratch directory with strict warning flags, removing the need for byte-comparing generated API pages and letting us delete <code>scripts/docs-union-order.ts</code>.</li>
  <li><code>openapi.json</code> stayed committed because external consumers and our 100 percent route-coverage gate inspect it directly.</li>
</ul>
<p>Two later amendments closed the remaining gaps in ADR 0023. On 2026-11-14, we added documentation index parity as a hard gate so new guides cannot be committed without an inbound link from <code>docs/README.md</code> or a quadrant index file. On 2026-11-30, we moved all TypeDoc flags into a single root <code>typedoc.json</code> file and restricted library entry points to top-level files plus <code>lib/*/index.ts</code> barrels, keeping deep-module internals under <code>internal/</code>, <code>core/</code>, and <code>presets/</code> private.</p>

<h2>2. Isolated OS temp-directory TypeDoc compilation</h2>
<p>Untracking generated API docs only works if broken JSDoc comments and dead <code>{@link}</code> references still fail CI. If you simply delete the TypeDoc step from pre-commit and CI, doc comments rot within a month. The trick is running the compiler in strict mode against an isolated temporary directory, failing on any warning, and deleting the scratch output unconditionally before the process exits.</p>
<p>Everything starts with a single shared configuration in root <code>typedoc.json</code> (lines 1 to 40) so <code>npx typedoc</code>, <code>npm run compile-docs</code>, and <code>scripts/check-drift.ts</code> can never disagree on entry points or validation flags:</p>

<pre><code class="language-json">// typedoc.json (excerpt)
{
  "entryPointStrategy": "resolve",
  "entryPoints": [
    "hooks/*.ts",
    "hooks/*.tsx",
    "types/*.ts",
    "lib/*.ts",
    "lib/*.tsx",
    "lib/*/index.ts"
  ],
  "exclude": ["**/env.d.ts", "**/tests/**", "**/*.test.*"],
  "out": "docs/reference/api",
  "readme": "none",
  "plugin": ["typedoc-plugin-markdown"],
  "hideGenerator": true,
  "disableSources": true,
  "skipErrorChecking": true,
  "intentionallyNotExported": ["TypeMap", "GlobalOmitConfig", "TypeMapCb"],
  "validation": {
    "notExported": false
  },
  "treatWarningsAsErrors": true,
  "treatValidationWarningsAsErrors": true
}</code></pre>

<p>Those validation choices come straight from the <a href="https://typedoc.org/documents/Options.Validation.html">TypeDoc Validation options documentation</a>. Turning on <code>treatWarningsAsErrors</code> and <code>treatValidationWarningsAsErrors</code> forces TypeDoc to exit non-zero whenever a JSDoc tag is malformed, an inline <code>{@link}</code> points to a renamed symbol, or a module reference breaks. Meanwhile, <code>scripts/compile-docs.ts</code> (lines 11 to 53) wraps that configuration in <code>compileDocumentation(workspaceRoot, outputDirectory, { strict = true })</code>, passing <code>--no-install typedoc --options typedoc.json --disableSources</code> alongside <code>--treatWarningsAsErrors</code>, <code>--treatValidationWarningsAsErrors</code>, and <code>--out</code> so every caller runs the exact same invocation.</p>
<p>The drift checker in <code>scripts/documentation-drift.ts</code> (lines 52 to 100) then runs <code>compileDocumentation</code> inside a fresh scratch folder created with <code>fs.mkdtempSync</code>, checks Git for unstaged or untracked edits to authored files under <code>docs/</code>, and removes the temporary directory in a <code>finally</code> block:</p>

<pre><code class="language-ts">// scripts/documentation-drift.ts (lines 52-100)
export function checkDocumentationDrift({
  compile,
  getGitStatus,
}: DocumentationDriftOptions): DocumentationDriftResult {
  const outputDirectory = fs.mkdtempSync(
    path.join(os.tmpdir(), "portfolio-docs-check-")
  );

  try {
    try {
      compile(outputDirectory);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        status: "error",
        details: [
          \`Documentation generator failed: \${message}\`,
          "Fix the doc comment or barrel warning reported by TypeDoc above; \`npm run compile-docs\` and \`npx --no-install typedoc\` enforce the same strict \`typedoc.json\` flags.",
        ],
      };
    }

    const details = classifyWorkingTreeChanges(getGitStatus());
    return details.length === 0
      ? { status: "pass", details }
      : { status: "fail", details };
  } finally {
    fs.rmSync(outputDirectory, { recursive: true, force: true });
  }
}

export function getDocumentationGitStatus(
  workspaceRoot: string
): DocumentationGitStatus {
  const list = (args: string[]) =>
    execFileSync("git", args, {
      cwd: workspaceRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    })
      .trim()
      .split("\\n")
      .filter(Boolean);

  return {
    modified: list(["diff", "--name-only", "--", "docs"]),
    untracked: list(["ls-files", "--others", "--exclude-standard", "docs"]),
  };
}</code></pre>

<p>Two honest trade-offs come with this design, and both are worth stating plainly before you copy it.</p>
<p>First, untracking <code>docs/reference/api/</code> means you can no longer click through compiled API markdown directly in the GitHub web UI. If a contributor or coding agent wants the rendered reference locally, they have to run <code>npm run compile-docs</code> first. In practice, coding agents read the TypeScript source and barrel exports directly anyway, and eliminating 8,096 generated files from Git history made code review, grep searches, and rebase conflict resolution dramatically cleaner.</p>
<p>Second, setting <code>validation.notExported: false</code> intentionally disables TypeDoc's warning when a public function signature references a helper type that is not re-exported from the barrel. In a deep-module architecture, keeping internal helper types unexported is a deliberate encapsulation choice rather than a broken comment. The trade-off is that a reader browsing compiled docs will occasionally see a type name without a clickable link to its definition, so we pair that setting with explicit <code>intentionallyNotExported</code> entries for Prisma client internals (<code>TypeMap</code>, <code>GlobalOmitConfig</code>, <code>TypeMapCb</code>) and a DX Doctor check (<code>typedoc-barrel-coverage</code>) verifying that every public package under <code>lib/</code> exposes an <code>index.ts</code> barrel listed in <code>typedoc.json</code>. Also note one operational quirk: TypeDoc compiling a large TypeScript workspace can use around 2 GB of heap, so CI and local runs occasionally need a raised Node heap ceiling (<code>--max-old-space-size=4096</code>) when running alongside other checks.</p>

<h2>3. Twelve DriftCategory gates and copy-pasteable remedies</h2>
<p>TypeDoc warnings catch broken doc comments, while the rest of a repository's documentation drifts in eleven other ways. Routes get added without updating <code>openapi.json</code> or the public route registry. Guides get renamed without updating relative markdown links. A new markdown file gets committed in <code>docs/how-to/</code> with zero inbound links from <code>docs/README.md</code>, turning it into an orphan page nobody finds. Design tokens, clinical reference catalogs, and CI input manifests fall behind their source modules.</p>
<p>To catch all of those in one non-mutating pass, <code>scripts/check-drift.ts</code> (lines 264 to 369) models twelve explicit <code>DriftCategory</code> gates:</p>

<table>
  <thead>
    <tr>
      <th>DriftCategory</th>
      <th>What the gate verifies</th>
      <th>Remedy class</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>authored-docs</code></td>
      <td>Strict scratch TypeDoc build plus unstaged or untracked edits under <code>docs/</code> via <code>checkDocumentationDrift</code>.</td>
      <td>Authored (<code>git add docs/</code>)</td>
    </tr>
    <tr>
      <td><code>openapi</code></td>
      <td><code>openapi.json</code> route coverage, operation security, OpenAPI 3.1 structure, JSON Schema <code>$id</code> parity, and Ajv config policies.</td>
      <td>Generated (<code>npm run doctor:fix</code>)</td>
    </tr>
    <tr>
      <td><code>onboarding</code></td>
      <td>Synchronization of onboarding guides against workspace scripts and setup requirements.</td>
      <td>Generated (<code>npm run doctor:fix</code>)</td>
    </tr>
    <tr>
      <td><code>topology</code></td>
      <td>Architectural directory topology documentation against the real workspace tree.</td>
      <td>Generated (<code>npm run doctor:fix</code>)</td>
    </tr>
    <tr>
      <td><code>markdown-links</code></td>
      <td>Code-aware relative markdown link resolution across root markdown files, <code>docs/</code>, and <code>adr/</code>.</td>
      <td>Authored (fix targets by hand)</td>
    </tr>
    <tr>
      <td><code>public-routes</code></td>
      <td>Alignment between <code>app/</code> routes and <code>lib/public-routes.ts</code>.</td>
      <td>Generated (<code>npm run doctor:fix</code>)</td>
    </tr>
    <tr>
      <td><code>schema-parity</code></td>
      <td>Technical guide Prisma snippets and environment variable docs against canonical source schemas.</td>
      <td>Generated (<code>npm run doctor:fix</code>)</td>
    </tr>
    <tr>
      <td><code>llms-manifests</code></td>
      <td>CRLF-normalized byte parity of <code>public/llms.txt</code> and <code>public/llms-full.txt</code> against <code>buildLlmsManifests()</code>.</td>
      <td>Generated (<code>npm run generate:llms</code>)</td>
    </tr>
    <tr>
      <td><code>docs-index-parity</code></td>
      <td>Inbound navigation links in <code>docs/README.md</code> or quadrant indexes for every authored guide under <code>docs/</code>.</td>
      <td>Authored (add inbound index link)</td>
    </tr>
    <tr>
      <td><code>design-manifest</code></td>
      <td>In-memory comparison of <code>lib/design-manifest.ts</code> against <code>app/globals.css</code>.</td>
      <td>Generated (<code>npm run generate:theme</code>)</td>
    </tr>
    <tr>
      <td><code>clinical-catalogs</code></td>
      <td>In-memory comparison of the three generated <code>docs/reference/clinical-platform-*.md</code> catalogs.</td>
      <td>Generated (catalog scripts)</td>
    </tr>
    <tr>
      <td><code>ci-inputs</code></td>
      <td>In-memory comparison of <code>config/ci-inputs.generated.json</code> and <code>scripts/requirements.txt</code>.</td>
      <td>Generated (<code>npm run doctor:fix</code>)</td>
    </tr>
  </tbody>
</table>

<p>Two of those gates deserve a closer look because naive implementations produce constant false positives or silent false negatives.</p>
<p>In <code>scripts/markdown-link-check.ts</code> (lines 153 to 251), running a plain regex over raw markdown files trips on every example link inside fenced code blocks or inline code spans. To avoid that noise, <code>stripCodeBlocksAndSpans</code> scans line by line while tracking the active fence character (backtick or tilde) and fence length, blanks out fenced blocks, and strips inline code spans per paragraph before matching <code>INLINE_LINK_PATTERN</code>. It skips <code>#</code> anchors, full URL schemes (<code>http:</code>, <code>https:</code>, <code>mailto:</code>), and protocol-relative URLs, strips query strings and fragments from relative links, and checks <code>fs.existsSync</code> against the resolved disk path. Generated directories like <code>reference</code>, <code>.next</code>, <code>node_modules</code>, and <code>coverage</code> are skipped up front, and symlink cycles are prevented by tracking canonical ancestor paths via <code>fs.realpathSync</code>.</p>
<p>In <code>lib/dx/doctor/docs.ts</code> (lines 14 to 195), <code>checkDocumentationIndexParity</code> takes a fail-closed approach to index discovery. It scans every markdown file under <code>docs/</code>, collects every <code>README.md</code> index file (matching both inline links and reference-style links, plus directory links that resolve to a nested <code>README.md</code>), and verifies that every authored guide has an inbound link. Generated output under <code>docs/reference/api/</code> and general agent-tooling files under <code>docs/agents/</code> are excluded, while internal invariant files under <code>docs/agents/invariants/</code> must still be linked from their local index. Crucially, any filesystem read or <code>statSync</code> error is appended to a <code>failures</code> array rather than swallowed, so a broken permission or unreadable directory fails the gate with exit code 1 instead of silently reporting zero unindexed files.</p>
<p>The usability detail that saves the most time in practice is <code>formatDriftRemedy</code> in <code>scripts/check-drift.ts</code> (lines 359 to 369):</p>

<pre><code class="language-ts">// scripts/check-drift.ts (lines 359-369)
export function formatDriftRemedy(categories: DriftCategory[]): string {
  const unique = Array.from(new Set(categories));
  if (unique.length === 0) return "";

  const sections = unique.map((category) => {
    const { title, steps } = REMEDIES[category];
    return \`  \${title}:\\n\${steps.map((step) => \`    \${step}\`).join("\\n")}\`;
  });

  return \`Resolve the drift, then commit again:\\n\\n\${sections.join("\\n\\n")}\\n\`;
}</code></pre>

<p>Vague error messages like "regenerate stale references" waste a full pre-commit cycle whenever an author or coding agent guesses the wrong npm script and pays for typecheck and staged tests a second time. Separating deterministic generated drift from authored drift in <code>REMEDIES</code> fixes that cleanly. When <code>llms-manifests</code> or <code>design-manifest</code> fails, the tool prints the exact generator command and <code>git add</code> line to copy and paste. When <code>authored-docs</code>, <code>markdown-links</code>, or <code>docs-index-parity</code> fails, the checker never mutates or auto-stages the file, because a human edited that prose on purpose and silently overwriting or restaging it would discard their intent.</p>

<h2>4. Compile-time static llms.txt manifests with zero database wakes</h2>
<p>Clean repository docs help people and coding agents working inside the repo. External crawlers and coding agents fetching the live site face a different problem: modern web applications wrap technical writing inside navigation bars, interactive canvases, hydration scripts, and client-side layout chrome. The <a href="https://llmstxt.org/">/llms.txt proposal (v2.1, published by Jeremy Howard on September 3, 2024)</a> addresses this by placing a concise, standardized markdown index at <code>/llms.txt</code> (an H1 title, a blockquote summary, and categorized H2 link lists) alongside an optional expanded dossier at <code>/llms-full.txt</code>.</p>
<p>The tempting shortcut in a Next.js app is building dynamic route handlers at <code>/llms.txt</code> and <code>/llms-full.txt</code> that query Postgres on demand. On a serverless Postgres setup like Neon with strict free-tier compute budgets, that shortcut breaks an important invariant. Under ADR 0043 (zero-wake telemetry) and ADR 0053 (build-time generative engine optimization manifests), automated crawler traffic must never wake a sleeping database.</p>
<p>Instead, <code>scripts/generate-llms-txt.ts</code> (lines 20 to 231) compiles both files statically into <code>public/</code> from three checked-in TypeScript modules: <code>ROUTE_METADATA_CONFIGS</code> (<code>lib/seo-metadata.ts</code>), <code>FALLBACK_CASE_STUDIES</code> (<code>lib/case-studies-data.ts</code>), and <code>SITE_NAV_TAXONOMY</code> plus <code>isNavGroupActive</code> (<code>lib/navigation.ts</code>). Zero database connections are opened, zero environment variables are consulted, and zero timestamps are written.</p>
<p>Three implementation details keep the output reproducible across machines and safe from HTML sanitization bugs:</p>
<ul>
  <li>The canonical origin is pinned as a constant (<code>export const LLMS_BASE_URL = "https://deruiter.dev"</code>) rather than read from runtime config, so preview deploys, local checkouts, and CI runners emit identical URLs.</li>
  <li>Every collection is sorted deterministically before rendering. Routes are sorted with <code>a.path.localeCompare(b.path)</code> and grouped by top-bar navigation sections from <code>SITE_NAV_TAXONOMY</code> (with <code>/m/</code> phone routes and unmatched entries collected under "Mobile and utility routes"), and published case studies are sorted by <code>a.slug.localeCompare(b.slug)</code>.</li>
  <li>Case-study HTML narratives are converted to plain text through <code>stripHtml</code> using <code>JSDOM.fragment</code> instead of regular expressions.</li>
</ul>
<p>Parsing HTML with <code>JSDOM.fragment</code> rather than regexes directly avoids two real bugs that static analysis caught early: regex tag stripping mangles malformed or nested tag-like strings and can leave <code>script</code> or <code>style</code> text behind, while ad-hoc entity decoding can double-decode <code>&amp;lt;</code> into a literal angle bracket. Here is the exact extractor in <code>scripts/generate-llms-txt.ts</code> (lines 80 to 105):</p>

<pre><code class="language-ts">// scripts/generate-llms-txt.ts (lines 80-105)
export function stripHtml(html: string): string {
  const fragment = JSDOM.fragment(html);
  const parts: string[] = [];
  const visit = (node: Node): void => {
    if (node.nodeType === TEXT_NODE) {
      parts.push(node.textContent ?? "");
      return;
    }
    if (node.nodeType !== ELEMENT_NODE) return;
    const tag = (node as Element).tagName.toUpperCase();
    if (SKIPPED_ELEMENTS.has(tag)) return;
    const block = BLOCK_ELEMENTS.has(tag);
    if (block) parts.push("\\n");
    node.childNodes.forEach(visit);
    if (block) parts.push("\\n");
  };
  fragment.childNodes.forEach(visit);
  return parts
    .join("")
    .replace(/\\u00a0/g, " ")
    .replace(/\\u2019/g, "'")
    .replace(/[ \\t]+/g, " ")
    .replace(/ *\\n */g, "\\n")
    .replace(/\\n{3,}/g, "\\n\\n")
    .trim();
}</code></pre>

<p>On <code>main</code>, <code>buildLlmsManifests()</code> produces 85 lines in <code>public/llms.txt</code> (a compact table of contents organized by site navigation plus an Optional section pointing to <code>/llms-full.txt</code> and <code>/sitemap.xml</code>) and 354 lines in <code>public/llms-full.txt</code> (the full architectural dossier with two-paragraph abstracts and three-paragraph architecture summaries for every published case study, followed by the complete route index). Because both files sit in <code>public/</code>, the CDN serves them as static text assets with zero serverless function invocations and zero Neon compute wakes.</p>
<p>Keeping those static files synchronized with route metadata and case studies is handled by <code>checkLlmsManifestsDrift</code> in <code>lib/dx/doctor.ts</code> (lines 1651 to 1710), which runs both inside DX Doctor and as the <code>llms-manifests</code> gate in <code>scripts/check-drift.ts</code>:</p>

<pre><code class="language-ts">// lib/dx/doctor.ts (lines 1702-1711)
const { llms: expectedLlms, full: expectedFull } = buildLlmsManifests();

const normalize = (str: string) => str.replace(/\\r/g, "");

const actualLlms = normalize(fs.readFileSync(llmsPath, "utf-8"));
const actualFull = normalize(fs.readFileSync(llmsFullPath, "utf-8"));

const llmsDrift = actualLlms !== normalize(expectedLlms);
const fullDrift = actualFull !== normalize(expectedFull);</code></pre>

<p>That one-line <code>normalize</code> helper stripping <code>\\r</code> before comparison prevents a classic cross-platform CI failure: a developer on Windows with <code>core.autocrlf=true</code> checks out <code>public/llms.txt</code> with CRLF line endings while <code>buildLlmsManifests()</code> joins lines with <code>\\n</code>, causing a false drift alarm on an untouched file. And when a real route title or case study changes, passing <code>fix = true</code> (via <code>npm run doctor:fix</code>) or running <code>npm run generate:llms</code> rewrites both files deterministically in under a second.</p>
<p>There is an honest trade-off here too. Because <code>scripts/generate-llms-txt.ts</code> reads strictly from checked-in TypeScript data, a draft or database-only edit created at runtime will not appear in <code>/llms.txt</code> or <code>/llms-full.txt</code> until it is committed to the static catalog and rebuilt. For a portfolio and engineering archive whose routes and flagship case studies change through pull requests, trading real-time database freshness for deterministic builds and zero database wakes is a bargain I would take every time.</p>

<h2>5. Adopting this blueprint in your own repository</h2>
<p>You do not need twelve drift gates on day one to get most of the benefit. If your TypeScript repository has a noisy generated docs folder or stale markdown guides, the sequence that pays off fastest is small and incremental:</p>
<ol>
  <li>Split authored documentation into Diataxis folders (<code>tutorials/</code>, <code>how-to/</code>, <code>reference/</code>, <code>explanation/</code>) and keep machine-generated API docs isolated in one git-ignored subfolder.</li>
  <li>Put TypeDoc options in a single root <code>typedoc.json</code> with <code>treatWarningsAsErrors</code> and <code>treatValidationWarningsAsErrors</code> enabled, and run it in CI against a temporary directory created with <code>fs.mkdtempSync</code> and cleaned up in <code>finally</code>.</li>
  <li>Add two lightweight authored-doc checks next: a code-aware relative markdown link checker that ignores fenced blocks and inline code spans, and a fail-closed index parity check ensuring every committed guide is reachable from a <code>README.md</code> index.</li>
  <li>Map every drift category to an explicit copy-pasteable command, keeping deterministic generators strictly separate from human-authored edits that should never be silently overwritten.</li>
  <li>Compile <code>public/llms.txt</code> and <code>public/llms-full.txt</code> from checked-in metadata with a pinned origin, deterministic sorting, zero timestamps, HTML parsing via a real DOM parser, and a CRLF-tolerant CI drift check.</li>
</ol>
<p>Once those pieces run in pre-commit and CI, documentation stops being a pile of files people apologize for during onboarding. Every broken link, unindexed guide, invalid doc comment, or stale agent manifest fails fast with the exact command needed to fix it, and your Git history goes back to showing actual code changes instead of 8,096 regenerated markdown files.</p>

<h2>References</h2>
<ul>
  <li><a href="https://diataxis.fr/">Diataxis Documentation Framework</a>: Four-quadrant model separating learning-oriented tutorials, goal-oriented how-to guides, information-oriented technical reference, and understanding-oriented explanation.</li>
  <li><a href="https://llmstxt.org/">The /llms.txt file (v2.1, Jeremy Howard, September 3, 2024)</a>: Standardized concise markdown manifest specification for coding agents and AI search systems at <code>/llms.txt</code> and <code>/llms-full.txt</code>.</li>
  <li><a href="https://typedoc.org/documents/Options.Validation.html">TypeDoc Validation Options Documentation</a>: Official specification for <code>treatWarningsAsErrors</code>, <code>treatValidationWarningsAsErrors</code>, <code>intentionallyNotExported</code>, and <code>validation.notExported</code>.</li>
</ul>
`,
};
