import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-66",
  slug: "static-build-proofs-webpack-chunk-cycles-and-openapi-integrity",
  title:
    "Static Build Proofs for Production Web Apps: Tarjan Chunk-Cycle Checks and OpenAPI 3.1.0 Pointer Integrity",
  dek: "How pairing linear-time Tarjan strongly connected component analysis on bundler runtime chunks with RFC 6901 JSON Pointer resolution and orphan schema checks turns silent bundling warnings and drifting API contracts into deterministic CI failures.",
  pillar: "formal-verification",
  tags: "formal-verification, static-analysis, webpack, tarjan-scc, openapi, json-pointer, typescript, ci",
  published: true,
  reading_time_minutes: 12,
  hero_image_url: null,
  created_at: new Date("2026-12-21T18:40:00.000Z"),
  updated_at: new Date("2026-12-31T04:00:00.000Z"),
  body: `
<p>A TypeScript codebase can pass strict typechecking, pass module-level circular dependency linting, and still ship two quiet structural defects into production. Both defects reduce to small directed-graph invariants over artifacts the build already produces: the sealed bundler runtime chunk graph and the generated OpenAPI 3.1.0 JSON document. Turning those two invariants into linear-time build verifiers eliminates silent runtime-chunk hash ordering fallbacks and drifting API specifications without adding a theorem prover or a slow integration suite.</p>

<p>The first defect sits one layer below the TypeScript module graph. A bundler can form a cycle between chunks that carry their own runtime, print an advisory warning during compilation, and fall back to an arbitrary chunk hashing order that weakens long-term browser caching. The second defect sits in the published HTTP API contract. An OpenAPI document can drift back to legacy OpenAPI 3.0 syntax, declare header parameters that the specification explicitly ignores, leave broken local pointer references behind after a refactor, or accumulate unreferenced component schemas that nobody realizes are dead.</p>

<p>In my own production web workbenches, including the Web Worker pipelines behind <a href="/neuro">/neuro</a> and the public HTTP surface documented across this site, I enforce both invariants with two small, offline verifiers that run in linear time, emit exact file and pointer trails, and fail CI instead of printing warnings that everyone stops reading by Friday.</p>

<h2>1. Why an acyclic module graph still forms runtime chunk cycles</h2>

<p>When a team enforces strict module boundary linting, every static ES import edge between TypeScript files forms a directed acyclic graph. It is easy to assume that an acyclic module graph guarantees an acyclic bundle graph. Dedicated Web Workers break that assumption quietly.</p>

<p>In webpack, every entrypoint and every asynchronous entrypoint created through a module worker URL constructor receives a chunk that carries its own webpack runtime. When the bundler hashes runtime chunks during sealing, any runtime chunk capable of launching an asynchronous entrypoint must embed the content hash of that target chunk. If runtime chunk A can reach asynchronous entrypoint B, and B's runtime chunk can directly or transitively reach A again, neither chunk can compute its content hash from the other's final hash. Webpack emits a circular runtime chunk warning, picks an arbitrary order, and lets the build pass.</p>

<p>The failure shape that bit me in practice involved a 3D mesh generator and its dedicated Web Worker. The generator module constructed a worker using a relative URL expression pointing to the worker entry file. Meanwhile, the worker entry file imported a shared helper from the generator module. At the TypeScript import-graph level, only one static import edge existed: from the worker back to the generator. The generator's reference to the worker lived inside a URL constructor rather than a static import statement, so the module-boundary linter reported zero cycles.</p>

<p>One layer down inside the sealed chunk graph, the picture flipped completely. Because the worker bundled the generator module to satisfy its import, the worker's runtime chunk now contained the URL constructor pointing right back to itself. That created a single-node self-loop on the worker's runtime chunk, while the main client runtime chunk pointed into that self-loop from upstream. I covered the broader worker isolation and Trusted Types lifecycle around these background engines in <a href="/blog/resilient-web-workers-trusted-types-fallback-and-stale-response-guards">Resilient Web Workers Under Trusted Types</a>.</p>

<p>That incident exposed two distinct cycle shapes a chunk-cycle verifier has to catch:</p>

<ul>
  <li>A multi-node strongly connected component, where runtime chunk A points to B, B points to C, and C points back to A. The verifier must report the exact cycle set (A, B, C) once without dragging in upstream entry chunks that merely point into the cycle.</li>
  <li>A single-node self-loop, where a worker runtime chunk directly references its own asynchronous entrypoint. Any cycle detector that only flags components containing two or more vertices misses the exact Web Worker self-reference failure mode.</li>
</ul>

<h2>2. Proving runtime chunk acyclicity with Tarjan's SCC algorithm</h2>

<p>In <a href="https://doi.org/10.1137/0201010">Depth-First Search and Linear Graph Algorithms (SIAM Journal on Computing, 1972)</a>, Robert Tarjan proved that a single depth-first search identifies every strongly connected component of a directed graph in time proportional to the sum of vertices and edges. Each vertex tracks two integers: its discovery index and its low-link value, which records the smallest discovery index reachable from its subtree through vertices still sitting on the active search stack. Whenever a vertex finishes exploring its outgoing edges and its low-link value equals its discovery index, that vertex is the root of a strongly connected component. Popping the active stack down to that root yields the exact component.</p>

<p>Turning Tarjan's algorithm into a reliable build gate requires three practical refinements beyond the textbook pseudocode:</p>

<ol>
  <li>Deterministic traversal and reporting order. Collect all source and target chunk labels into a sorted list before starting the outer depth-first search loop, sort the members inside each discovered component alphabetically, and sort the final list of components by their first label. That guarantees identical error output across developer laptops and CI runners regardless of map insertion order.</li>
  <li>Explicit single-node self-loop detection. After popping a component of size one, check whether the vertex's own adjacency list contains itself. If it does, treat that single-node self-loop as a cycle alongside every multi-node component.</li>
  <li>Actionable edge provenance. A build error that prints a numeric chunk identifier forces an engineer to dig through verbose bundler stats to figure out which file spawned the worker. While building the adjacency list over runtime chunks, follow each referenced asynchronous entrypoint to its runtime chunk (the final chunk in the entrypoint's chunk group, skipping shared non-runtime chunks that precede it) and record both the chunk's entry modules and the requesting module origins for every edge.</li>
</ol>

<p>When a cycle is detected, the diagnostic names the exact runtime chunk, its entry module, and the requesting file that created the back-edge. Instead of spending twenty minutes reading bundle stats, the author sees the exact import to sever on line one of the build log.</p>

<h3>Hooking the sealed compilation and escalating bundler warnings</h3>

<p>Where the verifier hooks into the compilation lifecycle matters just as much as the graph algorithm. Tapping the post-seal compilation hook guarantees that chunk splitting is finalized, the chunk-to-module graph is populated, and content hashing has already run. Pushing a compilation error inside that hook fails the build cleanly without hiding any warnings the bundler already recorded.</p>

<p>I also keep a deliberate second line of defense inside the same hook. After running the Tarjan analysis, if no structural cycle was found, the plugin scans the compilation's warning list for webpack's own runtime chunk cycle warning message and escalates any match directly into a hard compilation error. If a future bundler release changes how asynchronous entrypoints are structured or introduces a new edge kind that our graph extractor does not yet walk, a silent divergence between the bundler and our analyzer can never slip past CI.</p>

<p>Registering the plugin once inside the shared bundler configuration guards client, server, and edge compilations alike. Pairing that build plugin with a fast unit test that walks static worker URL constructions and their transitive import closures catches worker self-references in milliseconds during unit testing, long before a full production bundle even starts.</p>

<h2>3. Static OpenAPI 3.1.0 and RFC 6901 pointer integrity</h2>

<p>The second build-time verifier addresses a different directed graph: keeping a published HTTP API specification internally consistent across every route in the application. Migrating a generated API contract from OpenAPI 3.0 to <a href="https://spec.openapis.org/oas/v3.1.0.html">OpenAPI Specification v3.1.0</a> aligns schema definitions with JSON Schema Draft 2020-12. That alignment eliminates a long list of dialect quirks, and it also introduces four concrete structural invariants that plain JSON parsing will never verify:</p>

<ul>
  <li>The document must declare OpenAPI version 3.1.0 alongside the JSON Schema Draft 2020-12 dialect URI so code generators and validators agree on keyword semantics.</li>
  <li>No schema object anywhere in the tree may retain the removed OpenAPI 3.0 nullable keyword. Draft 2020-12 represents nullability explicitly using type arrays or union branches that include a null type.</li>
  <li>No parameter object may declare a header parameter named Accept, Content-Type, or Authorization (matched case-insensitively). The OpenAPI 3.1.0 Parameter Object specification states that header parameters with those names are ignored because media types belong in request or response content maps and credentials belong in security schemes.</li>
  <li>Every local JSON Pointer reference starting with a hash and slash must resolve to a real target inside the document, and every reusable schema declared under component schemas must have at least one incoming reference so retired models do not accumulate as dead contract noise.</li>
</ul>

<p>All four invariants fit cleanly inside a single pure, zero-dependency recursive tree walk over the parsed JSON document. As the visitor traverses every object and array, it maintains a readable path trail from the document root, flags any legacy nullable key, flags any reserved header parameter, resolves every local reference pointer on the spot, and records every referenced component schema name in a set. Once the walk completes, a short pass over the declared component schema keys flags any schema name absent from that referenced set.</p>

<h3>Why RFC 6901 unescaping order matters</h3>

<p>One tiny detail in local pointer resolution trips up custom validators over and over again. Section 4 of <a href="https://datatracker.ietf.org/doc/html/rfc6901">IETF RFC 6901 (JavaScript Object Notation (JSON) Pointer)</a> specifies that reference tokens escape literal tilde characters as tilde-zero and literal slash characters as tilde-one. The standard explicitly mandates the decoding order: first replace tilde-one with a forward slash, and only then replace tilde-zero with a tilde.</p>

<p>Consider what happens if an object key is literally the two-character sequence tilde-one. Its valid RFC 6901 encoded token is tilde-zero-one. Decoding tilde-one first leaves tilde-zero-one untouched, and decoding tilde-zero second restores the exact original key tilde-one. Reversing the replacement order transforms tilde-zero-one into tilde-one first and then collapses it into a forward slash, silently pointing at the wrong property or emitting a false broken-reference failure. Applying the exact same tilde-one-then-tilde-zero decoding to captured component schema names keeps the orphan check aligned with the real object keys.</p>

<h3>One shared verifier across generation and repository health checks</h3>

<p>A subtle failure mode in API tooling is letting the specification generator and the CI contract linter evolve two slightly different validation functions. Over six months, one catches a rule that the other misses, and local runs stop matching CI. Keeping the integrity check in one pure module with zero command-line side effects avoids that drift completely.</p>

<p>In my workflow, the specification generator imports that exact function and runs it against both the freshly assembled specification in memory and the committed specification on disk before checking for drift. The repository health-check suite imports the same function to validate the committed contract alongside route metadata coverage and static JSON Schema checks, a pattern I also described in <a href="/blog/zero-drift-diataxis-docs-and-static-llms-txt">Zero-Drift Diataxis Docs and Static llms.txt</a>. A unit test asserts strict reference equality between the generator's validator and the health-check validator across all 24 HTTP routes, guaranteeing that a refactor can never fork the two call sites accidentally.</p>

<h2>4. Comparing both static proofs and honest trade-offs</h2>

<p>Viewed side by side, both verifiers follow the same engineering bias: express structural invariants as small, deterministic graph checks that execute offline in CI and fail fast with pinpoint diagnostics.</p>

<table>
  <thead>
    <tr>
      <th>Dimension</th>
      <th>Runtime chunk-cycle proof</th>
      <th>OpenAPI 3.1.0 pointer integrity proof</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Graph model</td>
      <td>Directed graph of bundler runtime chunks and referenced asynchronous entrypoints.</td>
      <td>JSON document tree with local RFC 6901 pointer edges targeting reusable component schemas.</td>
    </tr>
    <tr>
      <td>Algorithm and complexity</td>
      <td>Tarjan strongly connected components plus explicit self-loop check, linear in vertices plus edges.</td>
      <td>Single-pass depth-first tree walk plus pointer resolution, linear in document nodes and pointer depth.</td>
    </tr>
    <tr>
      <td>Build integration</td>
      <td>Bundler plugin hooked at post-seal compilation across client, server, and edge builds.</td>
      <td>Pure verifier shared by the OpenAPI generator and the repository health-check suite.</td>
    </tr>
    <tr>
      <td>Failure modes caught</td>
      <td>Web Worker self-loops, multi-chunk runtime cycles, and non-deterministic chunk hash ordering.</td>
      <td>Legacy OpenAPI 3.0 nullable keys, ignored reserved headers, broken local pointers, and orphaned component schemas.</td>
    </tr>
    <tr>
      <td>Primary blind spot</td>
      <td>Coupled to bundler internal method shapes, mitigated by escalating the bundler's own warning string.</td>
      <td>Skips external HTTP or file references and treats schema-to-schema references as non-orphan.</td>
    </tr>
  </tbody>
</table>

<p>Both verifiers carry real engineering trade-offs worth acknowledging upfront before adopting them.</p>

<p>First, look at where build latency actually sits. Tarjan's algorithm runs in linear time over runtime chunks, and even a large Next.js application usually produces fewer than a few dozen runtime chunks, so the cycle pass itself finishes in well under a millisecond. The OpenAPI visitor walks a single JSON tree of a few thousand nodes. The heavier cost lives around each verifier rather than inside it: the bundler plugin executes on every compilation target, and the specification generator dynamically inspects every HTTP route module to extract its co-located schema contract. Keeping both verifiers pure and allocation-light ensures they add negligible overhead to those existing steps.</p>

<p>Second, structural typing against bundler internals is a deliberate compromise. Writing minimal structural interfaces describing only the few chunk and compilation methods the plugin reads keeps the bundler configuration light and makes unit tests trivial to build without booting a full compiler. The trade-off is coupling to internal method names on the compilation object. A major bundler upgrade could rename or reshape how asynchronous entrypoints are exposed, which is exactly why escalating the bundler's own warning message inside the same hook acts as a safety net.</p>

<p>Third, local pointer verification stops intentionally at document boundaries. Ignoring external HTTP or relative file references keeps CI completely offline and free of network flakiness. There is also a subtle graph detail in the orphan schema check: recording every component schema pointer encountered anywhere during the document walk counts references originating inside other component schemas. If two unused component schemas referenced each other in a closed island with zero HTTP path operations pointing into either of them, neither would trigger the orphan check. Rooting reachability strictly from the paths section via a breadth-first worklist would close that gap if a specification ever developed recursive unused schema islands.</p>

<h2>5. Practical adoption checklist</h2>

<p>If you want to add similar build-time invariants to a TypeScript web application, five concrete steps capture almost all of the value:</p>

<ol>
  <li>Keep Web Worker entry files thin so a worker's transitive import graph never reaches the module that constructs it, and add a fast static import-closure test in your unit suite so self-references fail before bundling starts.</li>
  <li>Model your bundler's runtime-chunk edges through minimal structural interfaces, run Tarjan's strongly connected components algorithm with an explicit single-node self-loop check, and pair your custom diagnostics with a fallback that escalates the bundler's own cycle warning.</li>
  <li>Place OpenAPI 3.1.0 structural validation in one pure module with zero command-line side effects, and import that exact function in both your contract generator and your CI health checks.</li>
  <li>Implement RFC 6901 JSON Pointer unescaping in strict tilde-one then tilde-zero order, and keep unit tests covering escaped tilde-zero-one keys alongside broken pointers, legacy nullable regressions, and reserved header parameters.</li>
  <li>Wire both verifiers into CI as hard build or check failures rather than advisory warnings, because warnings in build logs get normalized within a week.</li>
</ol>

<p>Small static proofs do not replace integration tests or production telemetry, yet they permanently remove entire classes of structural drift from code review. Once a runtime chunk cycle or a broken JSON Pointer fails the build with the exact requesting file and document path, you never have to debug that failure mode by hand a second time.</p>

<h2>References</h2>
<ul>
  <li><a href="https://doi.org/10.1137/0201010">Robert Tarjan (1972), Depth-First Search and Linear Graph Algorithms, SIAM Journal on Computing, Vol. 1, Issue 2, pp. 146-160</a></li>
  <li><a href="https://spec.openapis.org/oas/v3.1.0.html">OpenAPI Initiative: OpenAPI Specification v3.1.0</a></li>
  <li><a href="https://datatracker.ietf.org/doc/html/rfc6901">IETF RFC 6901: JavaScript Object Notation (JSON) Pointer</a></li>
</ul>
`.trim(),
};
