import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-50",
  slug: "ast-dead-code-scanner-and-ratcheted-export-baseline",
  title:
    "Replacing a regex dead-code scanner with ts.createSourceFile and a 271-export ratchet",
  dek: "How I eliminated template-literal false positives in our export scanner, built an O(1) three-state cross-file reference index that scans 3,784 files in 5.7 seconds with zero new npm dependencies, and wired a shrink-only baseline ceiling into CI.",
  pillar: "agent-first-dx",
  tags: "typescript, ast, static-analysis, dead-code, developer-experience, ci, coding-agents, testing",
  published: true,
  reading_time_minutes: 10,
  hero_image_url: null,
  created_at: new Date("2026-12-20T00:00:00.000Z"),
  updated_at: new Date("2026-12-20T00:00:00.000Z"),
  body: `
<p>A dead-code check that cries wolf gets muted within a week. Our first export scanner in <code>lib/dx/dead-code.ts</code> parsed TypeScript files line by line with regular expressions. On plain utility modules it looked fine, right up until it met the code generators in <code>lib/dx/scaffold-game.ts</code> and <code>lib/dx/scaffolder.ts</code>. Both files contain multi-line template literals that emit starter React views, Next.js route handlers, and metadata objects. A line-based regex cannot tell the difference between a real module export and a string inside backticks, so the scanner dutifully reported <code>DesktopView</code>, <code>TabletView</code>, <code>PhoneView</code>, <code>GET</code>, <code>POST</code>, <code>metadata</code>, and <code>default</code> as unreferenced exports of the scaffolder itself.</p>
<p>To keep CI from drowning in false alarms, the old scanner also carried a blanket exclusion for everything under <code>lib/</code> and <code>hooks/</code>. That workaround hid the exact directories where coding agents and contributors leave behind orphaned helpers after refactors. As documented in <a href="https://abseil.io/resources/swe-book/html/ch20.html">Software Engineering at Google, Chapter 20 (Static Analysis)</a>, low false-positive rates are what keep engineers trusting static analysis, and per-project presubmit scoping is what lets a team enforce strict checks without getting blocked by legacy debt.</p>
<p>In PR #4436 (commit <code>e159cbd9</code>), I replaced the regex parser with TypeScript's own syntax parser, built an O(1) cross-file reference index, opened up scanning across <code>lib/</code> and <code>hooks/</code>, deleted 17 confirmed zero-reference runtime exports plus <code>FeedbackItemSchema</code>, and pinned the remaining 271 legacy internal exports behind a one-way ratchet. The whole pass runs in about 5.7 seconds across 3,784 source files with zero new npm dependencies.</p>

<h2>Why regex export scanning breaks in real repositories</h2>
<p>Regular expressions work on TypeScript exports only if every file in your repository contains plain top-level declarations and no code-as-data. The moment you write a generator, a fixture builder, or a documentation snippet inside a template literal, line matching collapses. Take <code>lib/dx/scaffold-game.ts</code> as a concrete example. That module has exactly three real exports: <code>GameScaffoldNames</code>, <code>GameScaffoldFile</code>, and <code>scaffoldThreeViewGame</code>. Inside its template strings, however, it emits more than twenty lines starting with <code>export</code>, including <code>export function DesktopView()</code>, <code>export const metadata: Metadata</code>, <code>export const runtime = "nodejs"</code>, and <code>export default function Image()</code>. <code>lib/dx/scaffolder.ts</code> hits the same wall with embedded <code>GET</code>, <code>POST</code>, <code>metadata</code>, and <code>default</code> exports for generated API routes.</p>
<p>Even outside template literals, regexes miss valid TypeScript export forms that show up constantly in a mature codebase: destructured bindings (<code>export const { a, b } = ...</code>), mutable <code>export let</code> and <code>export var</code> declarations, local export lists (<code>export { helper, helper as renamed, type LocalAlias }</code>), and function overload signatures that declare the same symbol name three times above one implementation.</p>

<h2>Lightweight AST export extraction with ts.createSourceFile</h2>
<p>You do not need to spin up a full <code>ts.Program</code> or type checker just to know what a file exports. As shown in the <a href="https://github.com/microsoft/TypeScript-wiki/blob/main/Using-the-Compiler-API.md">TypeScript Compiler API Wiki (Using the Compiler API)</a>, calling <code>ts.createSourceFile</code> parses a single file into a syntax tree in isolation without resolving imports or loading lib definitions. Because <code>typescript</code> is already in <code>devDependencies</code>, using it directly adds zero packages to <code>package.json</code>.</p>
<p>In <code>lib/dx/dead-code.ts</code>, <code>extractExports(filePath, content)</code> starts with a cheap <code>if (!content.includes("export")) return [];</code> guard so files without any export keyword skip the parser altogether. For files that do contain the word <code>export</code>, it parses with <code>ts.ScriptTarget.Latest</code>, sets <code>setParentNodes</code> to <code>false</code> (we only walk top-level <code>sourceFile.statements</code>, so parent pointers would be wasted allocations), and passes <code>getScriptKind(filePath)</code> so <code>.tsx</code>, <code>.jsx</code>, and <code>.ts</code> syntax all parse accurately:</p>

<pre><code class="language-ts">export function extractExports(
  filePath: string,
  content: string
): ExportItem[] {
  if (!content.includes("export")) {
    return [];
  }

  const sourceFile = ts.createSourceFile(
    filePath,
    content,
    ts.ScriptTarget.Latest,
    false,
    getScriptKind(filePath)
  );

  // First pass maps top-level local declarations so export { foo } resolves its kind.
  const localKinds = new Map&lt;string, ExportItem["kind"]&gt;();
  for (const stmt of sourceFile.statements) {
    if (ts.isFunctionDeclaration(stmt) &amp;&amp; stmt.name) {
      localKinds.set(stmt.name.text, "function");
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        const ids: ts.Identifier[] = [];
        collectBindingIdentifiers(decl.name, ids);
        for (const id of ids) {
          localKinds.set(id.text, "const");
        }
      }
    } else if (ts.isTypeAliasDeclaration(stmt)) {
      localKinds.set(stmt.name.text, "type");
    } else if (ts.isInterfaceDeclaration(stmt)) {
      localKinds.set(stmt.name.text, "interface");
    } else if (ts.isClassDeclaration(stmt) &amp;&amp; stmt.name) {
      localKinds.set(stmt.name.text, "class");
    } else if (ts.isEnumDeclaration(stmt)) {
      localKinds.set(stmt.name.text, "enum");
    }
  }

  const exports: ExportItem[] = [];
  const seen = new Set&lt;string&gt;();
  const pushExport = (item: ExportItem): void =&gt; {
    const key = \`\${item.name}:\${item.kind}\`;
    if (seen.has(key)) return;
    seen.add(key);
    exports.push(item);
  };
  // Second pass extracts export assignments, local export lists, and exported declarations.
  return exports;
}</code></pre>

<p>Four small details in the second pass do most of the heavy lifting:</p>
<ul>
  <li>Template literals, string literals, and comments disappear automatically because the parser only emits AST statements for actual top-level syntax.</li>
  <li><code>collectBindingIdentifiers</code> recursively unpacks nested object and array binding patterns on <code>ts.isVariableStatement</code>, covering <code>export const</code>, <code>export let</code>, and <code>export var</code> uniformly.</li>
  <li><code>ts.isExportDeclaration</code> handles local <code>export { localHelper, localHelper as renamedHelper, type LocalAlias }</code> lists while skipping re-exports that carry a <code>stmt.moduleSpecifier</code> (<code>from "./other"</code>). It checks <code>stmt.isTypeOnly || specifier.isTypeOnly</code> first and falls back to <code>localKinds.get(localName) ?? "const"</code> so type-only exports are never misclassified as runtime code.</li>
  <li><code>pushExport</code> deduplicates by <code>\${item.name}:\${item.kind}</code>, collapsing TypeScript function overloads into a single <code>ExportItem</code> instead of reporting the same function name multiple times.</li>
</ul>

<h2>An O(1) three-state cross-file reference index</h2>
<p>Parsing exports accurately solves half the problem. The other half is checking whether each exported symbol or filename is referenced in at least one other file without turning the scan into an O(files x exports) nested loop. Across 3,784 source files and thousands of exports, scanning every file string for every export name gets slow fast.</p>
<p><code>buildReferenceIndexes</code> in <code>lib/dx/dead-code.ts</code> flips the loop around. Before scanning file contents, <code>scanDeadCode</code> collects the exact sets of tokens it cares about: <code>wantedIdentifiers</code> (exported symbol names and identifier-shaped file basenames) and <code>wantedKebabs</code> (hyphenated filenames such as <code>dead-code-baseline</code>). Then it makes a single pass over every loaded file and updates two maps using a three-state <code>ReferenceState</code> value:</p>

<table>
  <thead>
    <tr>
      <th>Map value</th>
      <th>Meaning</th>
      <th>Answer for <code>isTokenReferencedElsewhere</code></th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>NOT_SEEN</code></td>
      <td>Token has not appeared in any scanned file yet</td>
      <td><code>false</code></td>
    </tr>
    <tr>
      <td><code>filePath</code> (string)</td>
      <td>Token appeared in exactly one file so far</td>
      <td><code>true</code> only if <code>ref !== selfFilePath</code></td>
    </tr>
    <tr>
      <td><code>MULTIPLE_FILES</code></td>
      <td>Token appeared in at least two distinct files</td>
      <td><code>true</code> immediately</td>
    </tr>
  </tbody>
</table>

<p>Because we only ever need to know whether a token exists outside its declaring file, we never have to store a <code>Set&lt;string&gt;</code> of every file that mentions it. Transitioning from <code>NOT_SEEN</code> to a single <code>filePath</code> and then to <code>MULTIPLE_FILES</code> keeps memory flat and makes lookup a single map read:</p>

<pre><code class="language-ts">const NOT_SEEN = Symbol("NOT_SEEN");
const MULTIPLE_FILES = Symbol("MULTIPLE_FILES");
type ReferenceState = string | typeof NOT_SEEN | typeof MULTIPLE_FILES;

function isTokenReferencedElsewhere(
  index: Map&lt;string, ReferenceState&gt;,
  token: string,
  selfFilePath: string
): boolean {
  const ref = index.get(token);
  return (
    ref === MULTIPLE_FILES ||
    (ref !== undefined &amp;&amp; ref !== NOT_SEEN &amp;&amp; ref !== selfFilePath)
  );
}</code></pre>

<p>Three subtleties make this index hold up in practice:</p>
<ul>
  <li><code>isDeadCodeBaselineFile(filePath, workspaceRoot)</code> skips <code>lib/dx/dead-code-baseline.ts</code> completely during indexing and fallback substring checks. Without that guard, listing <code>"lib/foo.ts:bar"</code> inside the baseline file would count as a cross-file reference to <code>bar</code> and make every baselined symbol look alive.</li>
  <li>The identifier tokenizer uses <code>/[A-Za-z0-9_$]+/g</code> instead of <code>\w+</code> so valid JavaScript identifiers containing <code>$</code> (such as <code>$usedSignal</code>, <code>stream$</code>, and <code>mid$Token</code>) stay on the O(1) fast path rather than falling back to substring scans.</li>
  <li>Kebab-case filename matching uses <code>/[A-Za-z0-9_]+(?:-[A-Za-z0-9_]+)+/g</code> and checks <code>content.includes("-")</code> first, skipping the regex completely on files with no hyphens.</li>
</ul>
<p>Combined with <code>shouldSkipWorkspaceDirectory</code> so build caches, <code>.next</code>, <code>coverage</code>, and scratch directories are never read, a full scan over 3,784 source files completes in roughly 5.7 seconds.</p>

<h2>Reachability exclusions across seven workspace directories</h2>
<p><code>scanDeadCode</code> walks seven directories: <code>app</code>, <code>components</code>, <code>lib</code>, <code>hooks</code>, <code>types</code>, <code>scripts</code>, and <code>__tests__</code>. All seven contribute to the reference index so a symbol used only by a script or unit test still counts as referenced. When deciding which files and exports to flag as dead, however, a scanner has to respect framework and documentation entrypoints. The <a href="https://knip.dev/explanations/entry-files">Knip Entry Files documentation</a> makes this point clearly: dead-code tools anchor reachability in framework conventions and barrel files because those modules are invoked by routers, runtimes, or external consumers rather than direct relative imports.</p>
<p>Instead of ignoring all of <code>lib/</code> and <code>hooks/</code>, <code>lib/dx/dead-code.ts</code> uses three narrow predicates:</p>
<ul>
  <li><code>isConventionEntrypoint(filePath)</code> excludes Next.js App Router files (<code>page.tsx</code>, <code>layout.tsx</code>, <code>route.ts</code>, <code>loading.tsx</code>, <code>error.tsx</code>, <code>not-found.tsx</code>, <code>sitemap.ts</code>, <code>robots.ts</code>, <code>manifest.ts</code>, <code>opengraph-image.tsx</code>, <code>middleware.ts</code>, <code>proxy.ts</code>, and siblings) along with <code>/scripts/</code>, <code>/__tests__/</code>, <code>/prisma/</code>, <code>*.config.*</code>, <code>sentry.*</code>, and <code>vitest.setup.ts</code>.</li>
  <li><code>isTypeContractFile(filePath, workspaceRoot)</code> excludes declaration-only contract modules under <code>types/</code>.</li>
  <li><code>isBarrelEntrypoint(filePath, workspaceRoot)</code> matches <code>/(?:^|\/)lib\/[^/]+\/index\.tsx?$/</code> so intentional TypeDoc public barrels (<code>lib/*/index.ts</code>) stay out of the unused-export list.</li>
</ul>
<p>Inside <code>lib/</code> and <code>hooks/</code>, the scanner also skips <code>type</code> and <code>interface</code> exports via <code>isRuntimeExport</code>, focusing enforcement on runtime values (<code>function</code>, <code>const</code>, <code>class</code>, <code>enum</code>, and <code>default</code>) that ship real code or bloat module surfaces.</p>

<h2>The ratcheted baseline and CI enforcement</h2>
<p>When I removed the blanket <code>lib/</code> and <code>hooks/</code> exclusion, the AST scanner immediately surfaced 288 unreferenced runtime exports. Auditing them split the list into two groups. First, 17 exports were genuinely dead code with zero callers anywhere in the repository, including <code>hexToRgba</code> in <code>lib/utils.ts</code>, <code>FeedbackGetResponseSchema</code> in <code>lib/schemas.ts</code>, <code>exportBenchmarkResults</code> in <code>lib/dx/page-bench.ts</code>, <code>calculateParticleTrajectory</code> in <code>lib/graphics-math.ts</code>, and unused game constants. Deleting those 17 exports also orphaned <code>FeedbackItemSchema</code>, which came out in the same commit.</p>
<p>The remaining 271 exports were internal helpers and schemas that had been marked <code>export</code> out of habit or for historical tests. Un-exporting 271 symbols across dozens of modules in a single PR would have created a noisy, risky diff. Instead, I reused a pattern that had already proven itself in this repository: the one-way ceiling ratchet.</p>
<p>Earlier, <code>lib/dx/doctor/effect-suppressions.ts</code> pinned <code>SET_STATE_IN_EFFECT_CEILING = 44</code> so ESLint suppressions for <code>react-hooks/set-state-in-effect</code> could never grow above the post-cleanup count on <code>main</code>. <code>lib/dx/dead-code-baseline.ts</code> applies the same mechanic to legacy internal exports, pairing a hard ceiling with an explicit allowlist of <code>"relative/path.ts:symbolName"</code> keys:</p>

<pre><code class="language-ts">// lib/dx/dead-code-baseline.ts
export const DEAD_CODE_INTERNAL_EXPORT_CEILING = 271;

export const DEAD_CODE_INTERNAL_EXPORT_BASELINE: readonly string[] = [
  "hooks/useExample.ts:EXAMPLE_INTERNAL_QUERY",
  "lib/example/legacy-helper.ts:formatLegacyRow",
  // ... 271 total tracked "relative/path.ts:symbolName" entries on main
];</code></pre>

<p>Enforcement runs through three layers wired directly into CI:</p>
<ol>
  <li><code>checkDeadCode</code> in <code>lib/dx/dead-code.ts</code> evaluates the scan report against the baseline and returns a structured <code>DiagnosticCheckResult</code>. If <code>baselineCount &gt; baselineCeiling</code> or any entry in <code>staleBaselineEntries</code> is no longer unreferenced (because someone deleted the symbol, removed its <code>export</code> keyword, or started importing it), <code>checkDeadCode</code> returns <code>status: "fail"</code>. If a contributor or coding agent introduces a new unreferenced export or orphaned file outside the baseline, it returns <code>status: "warn"</code>.</li>
  <li><code>runDiagnostics</code> in <code>lib/dx/doctor.ts</code> invokes both <code>checkSetStateInEffectCeiling(root)</code> and <code>checkDeadCode(root)</code> on every diagnostic pass.</li>
  <li><code>handleVerifyCommand</code> in <code>scripts/dx.ts</code> (backing <code>npm run verify</code>) exits with code 1 whenever <code>summary.hasFailures || summary.hasWarnings</code> is true. Meanwhile, <code>handleDeadCodeCommand</code> (backing <code>npm run dx dead-code</code>) exposes <code>--json</code>, <code>--limit</code>, and <code>--filter</code> so humans and coding agents can inspect violations without flooding context windows.</li>
</ol>
<p>This creates a tight feedback loop. Nobody can raise the ceiling to smuggle in a dead export, nobody can leave a stale allowlist entry behind after cleaning up a helper, and every refactor that trims a legacy export forces the ceiling down by one. In <code>__tests__/dx-tooling.test.ts</code>, dedicated unit tests against temporary workspaces lock down all four ratchet states (exact baseline pass, ceiling breach fail, stale baseline entry fail, and new unreferenced export warning), alongside direct regression tests proving zero template-literal false positives on <code>scaffold-game.ts</code> and <code>scaffolder.ts</code> and accurate tracking of <code>$</code>-containing identifiers.</p>

<h2>Honest engineering trade-offs</h2>
<p>Choosing syntax-only AST parsing plus lexical token indexing over a full type-checked module graph is a deliberate trade-off, and it helps to be plain about what you give up:</p>
<ul>
  <li>Lexical token matching can produce false negatives when an unused export has a generic name like <code>format</code>, <code>status</code>, or <code>config</code> that also appears as an object property, local variable, or comment word in another file. A full TypeScript language service or Knip module-graph traversal resolves exact symbol bindings and catches those cases. We accept occasional false negatives here because our primary CI goal is zero false positives at a 5.7-second budget with zero extra dependencies.</li>
  <li>Dynamic runtime lookups or string-assembled imports that never spell out the exported identifier in another file will look unreferenced to a lexical index. Keeping framework entrypoints and TypeDoc barrels in explicit exclusion predicates covers the standard Next.js and library patterns, while truly dynamic registries still need direct references.</li>
  <li>Maintaining a 271-entry baseline list in <code>lib/dx/dead-code-baseline.ts</code> adds a tiny tax to routine cleanups: when you remove <code>export</code> from a legacy helper, CI fails with a stale-baseline error until you delete that line and decrement <code>DEAD_CODE_INTERNAL_EXPORT_CEILING</code>. That friction is intentional because it turns ordinary feature work into steady debt paydown without scheduling a dedicated cleanup sprint.</li>
  <li>This ratchet also solves a different problem than the coverage and mutation floors described in <a href="/blog/coverage-counts-what-ran">Coverage Counts What Ran</a>. Coverage floors ratchet upward to protect test thoroughness on critical derivations. An export baseline ratchets downward to keep dead surface area from creeping back in as coding agents and engineers iterate quickly.</li>
</ul>

<h2>Applying the pattern in your own TypeScript repository</h2>
<p>If your current dead-code check either takes too long for local verification or gets ignored because of generator and framework false positives, the recipe is small enough to build in an afternoon. Swap regex export extraction for <code>ts.createSourceFile</code> with <code>setParentNodes</code> disabled, index wanted tokens once into a three-state map while excluding the baseline file itself, declare your framework and barrel entrypoints explicitly, and freeze existing legacy exports behind a shrink-only ceiling that fails CI on both growth and stale entries. Once the gate stays quiet on valid code and fast enough to run on every commit, dead exports stop accumulating on their own.</p>
`,
};
