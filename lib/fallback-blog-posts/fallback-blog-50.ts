import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-50",
  slug: "ast-dead-code-scanner-and-ratcheted-export-baseline",
  title:
    "Replacing a Regex Dead-Code Scanner With a TypeScript AST Parser and Export Ratchet",
  dek: "How to eliminate template-literal false positives in a TypeScript export scanner, build a constant-time three-state cross-file reference index that scans 3,784 files in 5.7 seconds with zero new dependencies, and enforce a shrink-only CI baseline ceiling.",
  pillar: "agent-first-dx",
  tags: "typescript, ast, static-analysis, dead-code, developer-experience, ci, coding-agents, testing",
  published: true,
  reading_time_minutes: 10,
  hero_image_url: null,
  created_at: new Date("2026-12-20T00:00:00.000Z"),
  updated_at: new Date("2026-12-30T22:50:00.000Z"),
  body: `
<p>A dead-code check that cries wolf gets muted within a week. Our first export scanner parsed TypeScript files line by line with regular expressions. On plain utility modules it looked fine, right up until it hit the repository's internal code generators. Those generators contain multi-line template literals that emit starter React views, Next.js route handlers, and metadata objects. A line-based regex cannot tell the difference between a real module export and a string sitting inside backticks, so the scanner dutifully reported generated view components, HTTP route methods, metadata objects, and default exports as unreferenced exports of the generator itself.</p>

<p>To keep CI from drowning in false alarms, the old scanner also carried a blanket exclusion for every shared library and hook directory. That workaround hid the exact folders where coding agents and human contributors leave behind orphaned helpers after refactors. As documented in <a href="https://abseil.io/resources/swe-book/html/ch20.html">Software Engineering at Google, Chapter 20 (Static Analysis)</a>, low false-positive rates are what keep engineers trusting static analysis, and scoped enforcement is what lets a team apply strict checks without getting paralyzed by legacy debt.</p>

<p>To fix both problems at once, I replaced the regex parser with TypeScript's own syntax parser, built a constant-time cross-file reference index, opened scanning across shared utility and hook directories, deleted 17 confirmed zero-reference runtime exports plus one newly orphaned schema, and pinned the remaining 271 legacy internal exports behind a one-way CI ratchet. The full scan runs in roughly 5.7 seconds across 3,784 source files with zero new npm dependencies. This pairs closely with my notes on <a href="/blog/what-agent-first-tooling-actually-requires">what agent-first tooling actually requires</a> and <a href="/blog/three-view-architectural-guardrails-fitness-functions-and-self-pruning-allowlists">self-pruning architectural allowlists</a>.</p>

<h2>Why regex export scanning breaks in real repositories</h2>

<p>Regular expressions work on TypeScript exports only if every file in your codebase consists of flat top-level declarations and never treats code as data. The moment you write a scaffolder, a test fixture builder, or a documentation generator containing template literals, line-by-line matching collapses. One of our game scaffolders has exactly three real exports, yet inside its template strings it emits more than twenty lines starting with the export keyword for generated desktop, tablet, and phone views, route metadata, runtime hints, and Open Graph image handlers. An API route scaffolder hits the exact same wall with embedded HTTP method exports inside template strings.</p>

<p>Even outside template literals, simple regexes miss valid TypeScript export forms that appear constantly in mature codebases: destructured object and array bindings, mutable variable exports, local export lists with aliases or inline type modifiers, and TypeScript function overload signatures that declare the same function name three times above one implementation.</p>

<h2>Lightweight AST export extraction without a full type checker</h2>

<p>You do not need to construct a full TypeScript program or run the type checker just to know what a single file exports. As shown in the <a href="https://github.com/microsoft/TypeScript-wiki/blob/main/Using-the-Compiler-API.md">TypeScript Compiler API Wiki (Using the Compiler API)</a>, parsing a single source file into an abstract syntax tree works in complete isolation without resolving imports or loading library definitions. Because TypeScript is already installed as a development dependency, calling its syntax parser directly adds zero packages to the dependency tree.</p>

<p>The extractor starts with a cheap string guard: if a file does not contain the word "export" anywhere in its text, it returns an empty list immediately without invoking the parser. For files that do contain the keyword, it parses the file using the latest ECMAScript target, explicitly disables parent-node pointer allocation (since we only walk top-level statements, parent pointers would be wasted work), and chooses the exact script kind from the file extension so TypeScript, JSX, and plain JavaScript syntax all parse accurately.</p>

<p>Extraction then runs in two short passes over the file's top-level statements:</p>

<ul>
  <li>The first pass indexes every top-level local declaration (functions, destructured variables, type aliases, interfaces, classes, and enums) into a map of symbol name to declaration kind. That way, when a file declares a helper privately and exports it later in a local export list, the scanner still knows whether it is a runtime function or a type alias.</li>
  <li>The second pass collects actual exports while ignoring template literals, string literals, and comments automatically, because the parser never emits top-level export statements for text inside strings.</li>
  <li>Nested object and array destructuring patterns are unpacked recursively so destructured constants and mutable bindings are captured uniformly alongside simple declarations.</li>
  <li>Local export lists skip re-exports pointing to other modules, inspect type-only modifiers first, and fall back to the first-pass declaration map so type-only exports are never misclassified as runtime code.</li>
  <li>A deduplication key combining symbol name and export kind collapses TypeScript function overloads into a single export entry instead of reporting the same overloaded function multiple times.</li>
</ul>

<h2>A constant-time three-state cross-file reference index</h2>

<p>Parsing exports accurately solves half the problem. The other half is checking whether each exported symbol or module filename is referenced in at least one other file without turning the scan into a quadratic loop over files multiplied by exports. Across 3,784 source files and thousands of exports, scanning every file's text for every export name slows down fast.</p>

<p>Flipping the loop around keeps the scan linear. Before reading file contents for references, the scanner collects two exact sets of tokens it cares about: exported symbol names (plus identifier-shaped file basenames) and hyphenated kebab-case filenames. It then makes a single linear pass over every loaded workspace file and updates two maps using a three-state value for each token:</p>

<table>
  <thead>
    <tr>
      <th>Index state</th>
      <th>Meaning</th>
      <th>Referenced outside declaring file</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Not seen</td>
      <td>Token has not appeared in any scanned file yet</td>
      <td>No</td>
    </tr>
    <tr>
      <td>Single file path</td>
      <td>Token has appeared in exactly one file so far</td>
      <td>Yes, only if that path differs from the declaring file</td>
    </tr>
    <tr>
      <td>Multiple files</td>
      <td>Token has appeared in at least two distinct files</td>
      <td>Yes, immediately</td>
    </tr>
  </tbody>
</table>

<p>Because the scanner only ever needs to answer whether a token appears outside its declaring file, it never has to allocate a set of every file that mentions each symbol. Transitioning from not seen to a single file path and then to a multiple-files sentinel keeps memory flat and reduces every lookup to a single constant-time map read.</p>

<p>Three practical subtleties make that index dependable on a real repository:</p>

<ul>
  <li>The baseline allowlist file itself is skipped completely during indexing and fallback substring checks. Without that exclusion, listing a legacy symbol inside the baseline file would count as a cross-file reference and make every baselined symbol look alive.</li>
  <li>The identifier tokenizer explicitly allows dollar-sign characters alongside letters, digits, and underscores so valid JavaScript identifiers containing dollar signs stay on the constant-time fast path instead of falling back to slower substring scans.</li>
  <li>Hyphenated filename matching checks whether a file contains a hyphen at all before running its tokenizer, skipping regex work completely on files without hyphens.</li>
</ul>

<p>Paired with directory filters that skip build outputs, Next.js caches, coverage artifacts, and temporary scratch folders, a complete scan across 3,784 source files finishes in roughly 5.7 seconds.</p>

<h2>Reachability exclusions across seven workspace directories</h2>

<p>The scanner walks seven workspace directories covering application routes, UI components, shared libraries, hooks, shared types, operational scripts, and automated tests. All seven directories feed the reference index so a helper used only by a script or unit test still counts as referenced. When deciding which files and exports to report as dead, however, a static scanner has to understand framework and library entrypoints. The <a href="https://knip.dev/explanations/entry-files">Knip Entry Files documentation</a> makes this point clearly: dead-code analysis anchors reachability in framework conventions and public barrels because those modules are invoked by routers, runtimes, or external consumers rather than direct relative imports.</p>

<p>Instead of excluding entire library and hook directories, the scanner relies on three narrow predicates:</p>

<ul>
  <li>Framework convention entrypoints exclude Next.js App Router special files (pages, layouts, route handlers, loading states, error boundaries, sitemaps, robots, manifests, Open Graph images, middleware, and proxies) alongside scripts, test files, schema directories, configuration files, and monitoring setup files.</li>
  <li>Type contract modules exclude declaration-only type directories where interfaces exist purely for shared contracts.</li>
  <li>Public barrel entrypoints exclude top-level library index barrels that define intentional public API boundaries for documentation and cross-package imports.</li>
</ul>

<p>Inside shared library and hook directories, the scanner also skips pure type and interface exports, focusing enforcement on runtime values (functions, constants, classes, enums, and default exports) that ship executable code or widen module surfaces unnecessarily.</p>

<h2>The ratcheted baseline and CI enforcement</h2>

<p>The moment I removed the blanket library and hook exclusion, the AST scanner surfaced 288 unreferenced runtime exports. Auditing that list split it cleanly into two groups. First, 17 exports were genuinely dead code with zero callers anywhere in the repository, including unused color helpers, obsolete response schemas, unused benchmark exporters, unused graphics trajectory helpers, and retired game constants. Deleting those 17 exports immediately orphaned one additional schema, which came out in the same cleanup pass.</p>

<p>The remaining 271 exports were internal helpers and schemas that had been marked exported out of habit or for historical tests. Un-exporting 271 symbols across dozens of files in one giant pull request would have created a noisy, hard-to-review diff. Instead, I reused a governance pattern that had already proven itself on our React effect-suppression cleanup (where we pinned an existing lint suppression count at 44 so it could never grow): a one-way ceiling ratchet.</p>

<p>The dead-code baseline file pairs a hard numeric ceiling of 271 with an explicit allowlist of relative file path and symbol name keys. Enforcement runs through three connected layers in local tooling and CI:</p>

<ol>
  <li>The dead-code check evaluates the live scan against the baseline and returns a structured diagnostic result. If the baseline count exceeds the ceiling, or if any allowlisted entry is no longer unreferenced (because someone deleted the symbol, made it module-private, or started importing it), the check fails hard. If a contributor or coding agent introduces a brand-new unreferenced export or orphaned file outside the baseline, the check raises a warning.</li>
  <li>The repository's unified diagnostic doctor runs both the effect-suppression ceiling check and the dead-code ratchet check on every verification pass.</li>
  <li>The verification command exits non-zero whenever any failure or warning is present, blocking CI merges. Meanwhile, the standalone dead-code CLI supports structured JSON output, result limits, and path filtering so both humans and coding agents can inspect violations without flooding context windows.</li>
</ol>

<p>That loop turns ordinary feature work into steady debt paydown. Nobody can raise the ceiling to smuggle in a dead export, nobody can leave a stale allowlist entry behind after cleaning up a helper, and every refactor that trims a legacy export pulls the ceiling down permanently. Dedicated unit tests against temporary synthetic workspaces lock down all four ratchet states (exact baseline pass, ceiling breach failure, stale baseline failure, and new unreferenced export warning), alongside direct regression tests proving zero template-literal false positives on the game and route scaffolders and accurate tracking of dollar-sign identifiers.</p>

<h2>Honest engineering trade-offs</h2>

<p>Choosing syntax-only AST parsing plus lexical token indexing over a full type-checked module graph is a deliberate engineering trade-off, and it helps to be candid about what you give up:</p>

<ul>
  <li>Lexical token matching can produce false negatives when an unused export has a generic name like "format", "status", or "config" that also appears as an object property, local variable, or prose word in another file. A full TypeScript language service or a module-graph analyzer like Knip resolves exact symbol bindings and catches those cases. We accept occasional false negatives here because our primary CI goal is zero false positives inside a 5.7-second budget with zero extra dependencies.</li>
  <li>Dynamic runtime lookups or string-assembled imports that never spell out the exported identifier in another file will appear unreferenced to a lexical index. Explicit predicates for framework entrypoints and public barrels cover standard Next.js and library patterns, while genuinely dynamic registries need direct references or explicit registration.</li>
  <li>Maintaining a 271-entry baseline list adds a small tax to routine cleanups: whenever you remove the export keyword from a legacy helper, CI fails with a stale-baseline error until you delete that entry and decrement the ceiling. That friction is intentional because it guarantees the baseline shrinks monotonically without waiting for dedicated cleanup sprints.</li>
  <li>This ratchet also solves a different problem than the coverage and mutation floors described in <a href="/blog/coverage-counts-what-ran">Coverage Counts What Ran</a>. Coverage floors ratchet upward to protect test thoroughness on critical derivations, whereas an export baseline ratchets downward to keep dead surface area from creeping back in as coding agents and engineers iterate quickly.</li>
</ul>

<h2>Applying the pattern in your own TypeScript repository</h2>

<p>If your current dead-code check either takes too long for local verification or gets ignored because of generator and framework false positives, the recipe is small enough to build in an afternoon. Swap regex export extraction for TypeScript's single-file syntax parser with parent pointers disabled, index wanted tokens once into a three-state map while excluding the baseline file itself, declare your framework and barrel entrypoints explicitly, and freeze existing legacy exports behind a shrink-only ceiling that fails CI on both growth and stale entries. Once the gate stays quiet on valid code and fast enough to run on every commit, dead exports stop accumulating on their own.</p>
`.trim(),
};
