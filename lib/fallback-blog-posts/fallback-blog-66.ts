import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-66",
  slug: "static-build-proofs-webpack-chunk-cycles-and-openapi-integrity",
  title:
    "Static build proofs for production web apps: Tarjan chunk-cycle checks and OpenAPI 3.1.0 pointer integrity",
  dek: "How pairing linear-time Tarjan strongly connected component analysis on webpack runtime chunks with RFC 6901 JSON Pointer resolution and orphan schema checks turns silent bundler warnings and stale API specifications into deterministic build failures.",
  pillar: "formal-verification",
  tags: "formal-verification, static-analysis, webpack, tarjan-scc, openapi, json-pointer, typescript, ci",
  published: true,
  reading_time_minutes: 13,
  hero_image_url: null,
  created_at: new Date("2026-12-21T18:40:00.000Z"),
  updated_at: new Date("2026-12-21T18:40:00.000Z"),
  body: `
<p>A TypeScript codebase can pass strict typechecking, pass module-level circular dependency checks, and still ship two quiet structural defects to production. The first defect sits one layer below the module graph: webpack can form a cycle between chunks that carry their own runtime, print a warning during bundling, and fall back to an arbitrary chunk hashing order that weakens long-term browser caching. The second defect sits in the published API contract: an OpenAPI document can drift back to OpenAPI 3.0 syntax, declare header parameters the specification explicitly ignores, leave broken <code>$ref</code> pointers behind after a refactor, or accumulate unreferenced schemas in <code>components.schemas</code>.</p>
<p>Neither problem requires a theorem prover or a heavyweight runtime test runner. Both reduce to small directed-graph invariants over artifacts the build already produces: the sealed webpack chunk graph and the generated OpenAPI JSON tree. In this post, I walk through two static build-time verifiers I run in production: a Tarjan strongly connected component (SCC) plugin for webpack runtime chunks in <code>lib/dx/chunk-cycle-guard.ts</code>, and a single-pass OpenAPI 3.1.0 and RFC 6901 pointer integrity checker in <code>lib/dx/openapi-integrity.ts</code>. Both run in linear time, emit pinpoint diagnostics, and fail CI instead of printing advisory warnings.</p>

<h2>1. Why an acyclic module graph still forms runtime chunk cycles</h2>
<p>When a team enforces module boundary linting (such as <code>npm run lint:boundaries</code>), every static <code>import</code> edge between TypeScript files forms a directed acyclic graph. It is tempting to assume that an acyclic module graph guarantees an acyclic bundle graph. Dedicated Web Workers break that assumption.</p>
<p>In webpack, every entrypoint and every async entrypoint created with <code>new Worker(new URL("./worker.ts", import.meta.url))</code> receives a chunk that carries its own webpack runtime (<code>chunk.hasRuntime() === true</code>). When webpack hashes runtime chunks in <code>Compilation#createHash</code>, a runtime chunk that can start an async entrypoint must embed the content hash of that target chunk. If runtime chunk A can reach async entrypoint B, and B's runtime chunk can directly or transitively reach A again, neither chunk can be hashed from the other's final hash. Webpack emits the warning <code>Circular dependency between chunks with runtime</code>, picks an arbitrary order, and lets the build succeed.</p>
<p>Consider the concrete failure shape we hit in issue #853. Suppose <code>lib/neuro/mesh-generator.ts</code> constructs a Web Worker with <code>new Worker(new URL("./mesh-worker.ts", import.meta.url))</code>, and <code>lib/neuro/mesh-worker.ts</code> imports a shared helper or type-adjacent value from <code>lib/neuro/mesh-generator.ts</code>. At the TypeScript module level, <code>mesh-worker.ts</code> imports <code>mesh-generator.ts</code>, while <code>mesh-generator.ts</code> only references <code>"./mesh-worker.ts"</code> inside a <code>new URL(...)</code> expression rather than a static ES import. A static module-import linter sees zero cycles.</p>
<p>One layer down, the sealed webpack runtime chunk graph looks different:</p>

<pre><code class="language-text">Self-loop case (#853):
  chunk "webpack" (client runtime)
    -&gt; chunk "9010" (entry: lib/neuro/mesh-worker.ts)
         via lib/neuro/mesh-generator.ts
  chunk "9010" (bundles lib/neuro/mesh-generator.ts)
    -&gt; chunk "9010" (references its own async entrypoint)
         via lib/neuro/mesh-generator.ts

Multi-node SCC case:
  chunk "main" -&gt; chunk "a" -&gt; chunk "b" -&gt; chunk "c" -&gt; chunk "a"
  (SCC to report: ["a", "b", "c"], excluding "main" which only reaches the cycle)</code></pre>

<p>Notice the two distinct cases a chunk-cycle prover must catch. First, a multi-node strongly connected component such as <code>a -&gt; b -&gt; c -&gt; a</code> must be reported once as <code>["a", "b", "c"]</code> without dragging in upstream chunks like <code>main</code> that merely point into the cycle. Second, a single-node self-loop such as <code>9010 -&gt; 9010</code> has component size 1, so any SCC detector that only checks <code>component.length &gt; 1</code> would miss the exact Web Worker failure mode from #853.</p>

<h2>2. Proving runtime chunk acyclicity with Tarjan's SCC algorithm</h2>
<p>In <a href="https://doi.org/10.1137/0201010">Depth-First Search and Linear Graph Algorithms (SIAM Journal on Computing, 1972)</a>, Robert Tarjan proved that a single depth-first search finds every strongly connected component of a directed graph in <code>O(|V| + |E|)</code> time. Each vertex tracks a discovery index (<code>indexOf</code>) and the smallest discovery index reachable from its subtree via vertices still on the active DFS stack (<code>lowLink</code>). Whenever a vertex finishes its outgoing edges with <code>lowLink[v] === indexOf[v]</code>, it is the root of an SCC, and popping the stack down to <code>v</code> yields the exact component.</p>
<p>Here is the core SCC solver in <code>lib/dx/chunk-cycle-guard.ts</code> (lines 113 to 169):</p>

<pre><code class="language-ts">// lib/dx/chunk-cycle-guard.ts (lines 113-169)
export function findRuntimeChunkCycles(graph: RuntimeChunkGraph): string[][] {
  const indexOf = new Map&lt;string, number&gt;();
  const lowLink = new Map&lt;string, number&gt;();
  const onStack = new Set&lt;string&gt;();
  const stack: string[] = [];
  const components: string[][] = [];
  let nextIndex = 0;

  const nodes = new Set&lt;string&gt;(graph.keys());
  for (const targets of graph.values()) {
    for (const target of targets) nodes.add(target);
  }

  const visit = (node: string): void =&gt; {
    indexOf.set(node, nextIndex);
    lowLink.set(node, nextIndex);
    nextIndex++;
    stack.push(node);
    onStack.add(node);

    for (const target of graph.get(node) ?? []) {
      if (!indexOf.has(target)) {
        visit(target);
        lowLink.set(
          node,
          Math.min(lowLink.get(node) as number, lowLink.get(target) as number)
        );
      } else if (onStack.has(target)) {
        lowLink.set(
          node,
          Math.min(lowLink.get(node) as number, indexOf.get(target) as number)
        );
      }
    }

    if (lowLink.get(node) === indexOf.get(node)) {
      const component: string[] = [];
      let member: string | undefined;
      do {
        member = stack.pop() as string;
        onStack.delete(member);
        component.push(member);
      } while (member !== node);

      const selfReferencing = (graph.get(node) ?? []).includes(node);
      if (component.length &gt; 1 || selfReferencing) {
        components.push(component.sort());
      }
    }
  };

  for (const node of [...nodes].sort()) {
    if (!indexOf.has(node)) visit(node);
  }

  return components.sort((a, b) =&gt; a[0].localeCompare(b[0]));
}</code></pre>

<p>Two implementation details keep the output deterministic across builds and machines. The outer loop iterates over <code>[...nodes].sort()</code> instead of insertion order, and each reported component is sorted alphabetically before sorting the component list by its first label. The explicit <code>selfReferencing</code> check handles single-chunk worker loops alongside multi-chunk SCCs.</p>
<p>Finding the cycles is only half the work. A build error that prints <code>Cycle 1: 9010</code> forces an engineer to dig through webpack stats to discover which file created the worker. <code>analyzeRuntimeChunkCycles</code> in <code>lib/dx/chunk-cycle-guard.ts</code> (lines 200 to 259) mirrors the exact edge relation webpack uses in <code>Compilation#createHash</code> while recording entry modules and request origins for every edge:</p>

<pre><code class="language-ts">// lib/dx/chunk-cycle-guard.ts (lines 200-259)
export function analyzeRuntimeChunkCycles(
  compilation: ChunkCycleCompilationLike,
  context?: string
): RuntimeChunkCycle[] {
  const graph: RuntimeChunkGraph = new Map();
  const edgeDetails = new Map&lt;string, Set&lt;string&gt;&gt;();
  const runtimeChunks = new Map&lt;string, ChunkCycleChunkLike&gt;();

  for (const chunk of compilation.chunks) {
    if (!chunk.hasRuntime()) continue;
    const from = chunkLabel(chunk);
    runtimeChunks.set(from, chunk);
    const targets = new Set&lt;string&gt;(graph.get(from) ?? []);

    for (const entrypoint of chunk.getAllReferencedAsyncEntrypoints()) {
      const runtimeChunk = entrypoint.chunks[entrypoint.chunks.length - 1];
      if (!runtimeChunk) continue;
      const to = chunkLabel(runtimeChunk);
      targets.add(to);

      const key = \`\${from}\u0000\${to}\`;
      const via = edgeDetails.get(key) ?? new Set&lt;string&gt;();
      for (const origin of entrypoint.origins ?? []) {
        const requester = moduleLabel(origin.module, context);
        via.add(
          origin.request
            ? \`\${requester} requests "\${origin.request}"\`
            : requester
        );
      }
      edgeDetails.set(key, via);
    }

    graph.set(from, [...targets].sort());
  }

  return findRuntimeChunkCycles(graph).map((chunks) =&gt; {
    const members = new Set(chunks);
    const entryModules: Record&lt;string, string[]&gt; = {};
    for (const label of chunks) {
      const chunk = runtimeChunks.get(label);
      const modules =
        chunk &amp;&amp; compilation.chunkGraph
          ? [...compilation.chunkGraph.getChunkEntryModulesIterable(chunk)]
          : [];
      entryModules[label] = modules.map((m) =&gt; moduleLabel(m, context)).sort();
    }

    const edges: RuntimeChunkEdge[] = [];
    for (const from of chunks) {
      for (const to of graph.get(from) ?? []) {
        if (!members.has(to)) continue;
        const via = [...(edgeDetails.get(\`\${from}\u0000\${to}\`) ?? [])].sort();
        edges.push({ from, to, via });
      }
    }

    return { chunks, entryModules, edges };
  });
}</code></pre>

<p>Notice how <code>entrypoint.chunks[entrypoint.chunks.length - 1]</code> selects the runtime chunk of each referenced async entrypoint, skipping shared non-runtime chunks that precede it in the chunk group. Using a null-byte delimiter (<code>\u0000</code>) for the <code>edgeDetails</code> map key avoids collisions with arbitrary chunk names. When <code>formatRuntimeChunkCycles</code> renders the failure, the build log names the exact chunk, its entry module (<code>lib/neuro/mesh-worker.ts</code>), and the requesting edge (<code>9010 -&gt; 9010 via lib/neuro/mesh-generator.ts</code>), giving the engineer the exact import to sever.</p>

<h3>Why the plugin hooks <code>afterSeal</code> and also escalates webpack's warning</h3>
<p><code>ChunkCycleGuardPlugin</code> in <code>lib/dx/chunk-cycle-guard.ts</code> (lines 297 to 339) wires the analyzer into webpack's compilation lifecycle:</p>

<pre><code class="language-ts">// lib/dx/chunk-cycle-guard.ts (lines 297-339)
export class ChunkCycleGuardPlugin {
  static readonly pluginName = "ChunkCycleGuardPlugin";

  apply(compiler: ChunkCycleCompilerLike): void {
    const ErrorClass = compiler.webpack?.WebpackError ?? Error;

    compiler.hooks.compilation.tap(
      ChunkCycleGuardPlugin.pluginName,
      (compilation) =&gt; {
        compilation.hooks.afterSeal.tap(
          ChunkCycleGuardPlugin.pluginName,
          () =&gt; {
            const cycles = analyzeRuntimeChunkCycles(
              compilation,
              compiler.context
            );
            if (cycles.length &gt; 0) {
              compilation.errors.push(
                new ErrorClass(formatRuntimeChunkCycles(cycles))
              );
              return;
            }

            // Webpack found a cycle this analysis did not: escalate its own
            // warning so a divergence between the two can never pass silently.
            const webpackWarning = compilation.warnings.find((warning) =&gt;
              String(warning.message).includes(
                WEBPACK_RUNTIME_CHUNK_CYCLE_WARNING
              )
            );
            if (webpackWarning) {
              compilation.errors.push(
                new ErrorClass(
                  \`Chunk-level circular dependency (AGENTS.md section 21, #853), reported by webpack:\n\${webpackWarning.message}\`
                )
              );
            }
          }
        );
      }
    );
  }
}</code></pre>

<p>Tapping <code>compilation.hooks.afterSeal</code> is deliberate: by the time <code>afterSeal</code> fires, webpack has finalized chunk splitting, populated <code>chunkGraph</code>, and completed <code>createHash</code> (which emits any runtime-cycle warnings into <code>compilation.warnings</code>). Pushing a <code>WebpackError</code> onto <code>compilation.errors</code> turns the build red while leaving webpack's own warning intact rather than hiding it.</p>
<p>The fallback check on <code>WEBPACK_RUNTIME_CHUNK_CYCLE_WARNING</code> (<code>"Circular dependency between chunks with runtime"</code>) is a second line of defense. If a future webpack release changes how async entrypoints are represented or introduces another edge kind that our structural reader misses, the plugin still catches webpack's own warning and escalates it to a hard compilation error. In <code>next.config.ts</code> (lines 8 and 108 to 112), the plugin is registered once inside the <code>webpack</code> callback so it guards client, server, and edge compilations alike:</p>

<pre><code class="language-ts">// next.config.ts (lines 8 and 108-112)
import { ChunkCycleGuardPlugin } from "./lib/dx/chunk-cycle-guard";

// Inside webpack: (config, { dev, isServer }) =&gt; { ... }
// Fails the build on a cycle between runtime chunks instead of letting
// webpack print a warning (AGENTS.md section 21, #853).
config.plugins = config.plugins || [];
config.plugins.push(new ChunkCycleGuardPlugin());
return config;</code></pre>

<p>In <code>__tests__/chunk-cycle-guard.test.ts</code>, we pair unit tests for Tarjan SCC, the #853 self-loop, and warning escalation with a static worker import-closure test that scans every <code>new Worker(new URL(..., import.meta.url))</code> call in <code>app/</code>, <code>components/</code>, <code>hooks/</code>, and <code>lib/</code>. That catches worker self-references in milliseconds during unit tests before a full webpack build even starts.</p>

<h2>3. Static OpenAPI 3.1.0 and RFC 6901 pointer integrity</h2>
<p>Our second build-time verifier solves a different graph problem: keeping an OpenAPI 3.1.0 contract internally consistent across every HTTP route in the repository. When we migrated <code>openapi.json</code> from OpenAPI 3.0.3 to <a href="https://spec.openapis.org/oas/v3.1.0.html">OpenAPI Specification v3.1.0</a> (documented in ADR 0004), aligning Schema Objects with JSON Schema Draft 2020-12 introduced four concrete invariants that plain JSON parsing cannot guarantee:</p>
<ul>
  <li>The document must declare <code>"openapi": "3.1.0"</code> alongside <code>jsonSchemaDialect: "https://json-schema.org/draft/2020-12/schema"</code>.</li>
  <li>No schema object may carry the removed OpenAPI 3.0 <code>nullable</code> keyword. Draft 2020-12 models nullability with type arrays or <code>anyOf</code> branches containing <code>{ "type": "null" }</code>.</li>
  <li>No parameter object may declare <code>in: "header"</code> with a name matching <code>Accept</code>, <code>Content-Type</code>, or <code>Authorization</code> (case-insensitively). The OpenAPI 3.1.0 Parameter Object specification states that header parameters with those names are ignored because request media types belong in <code>content</code> and credentials belong in <code>securitySchemes</code>.</li>
  <li>Every local <code>#/...</code> <code>$ref</code> pointer must resolve inside the document, and every schema declared under <code>components.schemas</code> must have at least one incoming <code>$ref</code> reference.</li>
</ul>
<p>All four checks live in one pure, zero-dependency function in <code>lib/dx/openapi-integrity.ts</code> (lines 15 to 19 and 39 to 128):</p>

<pre><code class="language-ts">// lib/dx/openapi-integrity.ts (lines 15-19 and 39-128)
export const RESERVED_OPENAPI_HEADERS = new Set([
  "accept",
  "content-type",
  "authorization",
]);

export function validateOpenApiDocumentIntegrity(
  spec: Record&lt;string, unknown&gt;
): string[] {
  const errors: string[] = [];
  if (spec.openapi !== "3.1.0") {
    errors.push(
      \`openapi.json declares version '\${String(spec.openapi)}'; expected '3.1.0'\`
    );
  }

  const referencedSchemas = new Set&lt;string&gt;();

  function resolvePointer(pointer: string): unknown {
    if (!pointer.startsWith("#/")) return undefined;
    const segments = pointer
      .slice(2)
      .split("/")
      .map((s) =&gt; s.replace(/~1/g, "/").replace(/~0/g, "~"));
    let current: unknown = spec;
    for (const seg of segments) {
      if (
        current === null ||
        typeof current !== "object" ||
        !(seg in current)
      ) {
        return undefined;
      }
      current = (current as Record&lt;string, unknown&gt;)[seg];
    }
    return current;
  }

  function visit(node: unknown, trail: string): void {
    if (node === null || typeof node !== "object") return;
    if (Array.isArray(node)) {
      node.forEach((item, index) =&gt; visit(item, \`\${trail}[\${index}]\`));
      return;
    }

    const record = node as Record&lt;string, unknown&gt;;
    if ("nullable" in record) {
      errors.push(
        \`OpenAPI 3.0 'nullable' keyword at \${trail}; use Draft 2020-12 'null' types\`
      );
    }

    if (
      record.in === "header" &amp;&amp;
      typeof record.name === "string" &amp;&amp;
      RESERVED_OPENAPI_HEADERS.has(record.name.toLowerCase())
    ) {
      errors.push(
        \`Reserved OpenAPI header parameter '\${record.name}' at \${trail}\`
      );
    }

    if (typeof record.$ref === "string") {
      const ref = record.$ref;
      if (ref.startsWith("#/")) {
        if (resolvePointer(ref) === undefined) {
          errors.push(\`Unresolved $ref pointer '\${ref}' at \${trail}\`);
        }
        const match = /^#\/components\/schemas\/([^/]+)$/.exec(ref);
        if (match) {
          referencedSchemas.add(
            match[1].replace(/~1/g, "/").replace(/~0/g, "~")
          );
        }
      }
    }

    for (const [key, value] of Object.entries(record)) {
      visit(value, \`\${trail}.\${key}\`);
    }
  }

  visit(spec, "$");

  const components = spec.components as
    { schemas?: Record&lt;string, unknown&gt; } | undefined;
  for (const schemaName of Object.keys(components?.schemas ?? {})) {
    if (!referencedSchemas.has(schemaName)) {
      errors.push(
        \`Orphaned component schema '#/components/schemas/\${schemaName}' has zero $ref references\`
      );
    }
  }

  return errors;
}</code></pre>

<h3>Why RFC 6901 unescaping order matters</h3>
<p>Line 56 of <code>lib/dx/openapi-integrity.ts</code> looks tiny, yet getting the replacement order wrong is a classic specification bug:</p>

<pre><code class="language-ts">s.replace(/~1/g, "/").replace(/~0/g, "~")</code></pre>

<p>Section 4 of <a href="https://datatracker.ietf.org/doc/html/rfc6901">IETF RFC 6901 (JavaScript Object Notation (JSON) Pointer)</a> specifies that reference tokens escape <code>~</code> as <code>~0</code> and <code>/</code> as <code>~1</code>, and mandates that evaluation first transform <code>~1</code> to <code>/</code> and only then transform <code>~0</code> to <code>~</code>. Suppose a JSON object key is literally <code>~1</code>. Its RFC 6901 encoded token is <code>~01</code>. Decoding <code>~1</code> first leaves <code>~01</code> untouched, and decoding <code>~0</code> second yields the exact original key <code>~1</code>. Reversing the order would turn <code>~01</code> into <code>~1</code> and then collapse it into <code>/</code>, silently pointing at the wrong property or reporting a false missing reference. The same <code>~1</code>-then-<code>~0</code> unescaping runs on the captured schema name in <code>referencedSchemas.add(...)</code> so escaped component keys match <code>Object.keys(components.schemas)</code> accurately.</p>

<h3>One shared verifier across generation, DX Doctor, and 24 HTTP routes</h3>
<p>A common failure mode in API tooling is letting the generator and the CI linter drift into two slightly different validators. Here, both call sites import the exact same function from <code>lib/dx/openapi-integrity.ts</code>:</p>
<ul>
  <li><code>scripts/generate-openapi.ts</code> (lines 13 to 18) imports <code>validateOpenApiDocumentIntegrity</code> and re-exports it as <code>validateOpenApi31Spec</code>. During <code>generateOpenApi()</code>, it runs the verifier against both the freshly built spec in memory and the committed <code>openapi.json</code> on disk before reporting drift.</li>
  <li><code>lib/dx/doctor.ts</code> (line 2087) calls <code>validateOpenApiDocumentIntegrity(parsedSpec)</code> inside the <code>api-openapi-sync</code> health check alongside route metadata verification, canonical <code>$id</code> static route checks, and Ajv config policy checks.</li>
  <li><code>__tests__/openapi-drift.test.ts</code> asserts reference equality (<code>expect(validateOpenApi31Spec).toBe(validateOpenApiDocumentIntegrity)</code> and <code>expect(doctorValidateOpenApiDocumentIntegrity).toBe(validateOpenApiDocumentIntegrity)</code>) and verifies all 24 HTTP routes discovered under <code>app/**/route.ts</code> (18 routes under <code>app/api/</code>, plus <code>/blog/rss.xml</code> and five static JSON Schema routes under <code>/schemas/</code> and <code>/fixtures/</code>).</li>
</ul>

<h2>4. Comparing both static proofs and honest trade-offs</h2>
<p>Side by side, these two verifiers share the same design bias: treat structural invariants as small, deterministic graph algorithms that run offline in CI and fail fast with exact source trails.</p>

<table>
  <thead>
    <tr>
      <th>Dimension</th>
      <th><code>lib/dx/chunk-cycle-guard.ts</code></th>
      <th><code>lib/dx/openapi-integrity.ts</code></th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Graph model</td>
      <td>Directed graph of webpack runtime chunks and referenced async entrypoints</td>
      <td>JSON document tree with local <code>#/...</code> pointer edges into <code>components.schemas</code></td>
    </tr>
    <tr>
      <td>Algorithm and complexity</td>
      <td>Tarjan SCC plus self-loop check, <code>O(|V| + |E|)</code></td>
      <td>Single-pass DFS plus pointer walk, linear in AST nodes and pointer depth</td>
    </tr>
    <tr>
      <td>Build integration</td>
      <td><code>ChunkCycleGuardPlugin</code> on <code>compilation.hooks.afterSeal</code> in <code>next.config.ts</code></td>
      <td>Shared by <code>scripts/generate-openapi.ts</code> and <code>lib/dx/doctor.ts</code> (<code>api-openapi-sync</code>)</td>
    </tr>
    <tr>
      <td>Failure modes caught</td>
      <td>Runtime chunk cycles (self-loops and multi-node SCCs) and arbitrary hash ordering</td>
      <td>OpenAPI 3.0 <code>nullable</code>, reserved header params, broken <code>$ref</code> pointers, orphaned schemas</td>
    </tr>
    <tr>
      <td>Primary blind spot</td>
      <td>Relies on webpack's structural API shape (mitigated by warning escalation)</td>
      <td>Skips external HTTP/file <code>$ref</code> URIs and counts schema-to-schema references as non-orphan</td>
    </tr>
  </tbody>
</table>

<p>Both verifiers carry real engineering trade-offs worth stating plainly before you copy the pattern.</p>
<p>First, consider build-time graph overhead. Tarjan's algorithm runs in linear time over runtime chunks, and even a large Next.js application usually has fewer than a few dozen runtime chunks, so the SCC pass itself finishes in sub-millisecond time. The OpenAPI DFS walks a single JSON document of a few thousand nodes. The heavier cost sits around the verifier, not inside it: <code>ChunkCycleGuardPlugin</code> executes on every webpack compilation (client, server, and edge), and <code>scripts/generate-openapi.ts</code> dynamically loads all 24 route modules to inspect their co-located contracts. Keeping both verifiers allocation-light ensures they add negligible latency on top of those existing build steps.</p>
<p>Second, structural typing against webpack internals is a deliberate trade-off. <code>lib/dx/chunk-cycle-guard.ts</code> has zero runtime imports: it declares minimal TypeScript interfaces (<code>ChunkCycleChunkLike</code>, <code>ChunkCycleCompilationLike</code>, <code>ChunkCycleCompilerLike</code>) describing only the methods it reads. That keeps <code>next.config.ts</code> clean to load before webpack is resolved and makes unit tests trivial to construct without booting a real compiler. The downside is coupling to webpack internal method names such as <code>getAllReferencedAsyncEntrypoints()</code>. A major webpack upgrade could rename or restructure that method, which is precisely why the plugin also inspects <code>compilation.warnings</code> for <code>WEBPACK_RUNTIME_CHUNK_CYCLE_WARNING</code> so a silent mismatch cannot slip past CI.</p>
<p>Third, local <code>#/...</code> pointer verification deliberately stops at document boundaries. <code>validateOpenApiDocumentIntegrity</code> ignores external URI references (such as <code>https://...</code> or relative file refs) so CI checks remain offline and deterministic without network flakiness. There is also a subtle graph detail in the orphan check: <code>referencedSchemas</code> records every <code>#/components/schemas/&lt;Name&gt;</code> reference encountered anywhere during <code>visit(spec, "$")</code>, including references inside other component schemas. If two unused component schemas referenced each other in a closed island without any path operation pointing to either of them, neither would trigger the orphan check. Rooting reachability strictly from <code>spec.paths</code> with a worklist BFS would close that gap if a codebase ever introduced recursive unused schema islands.</p>

<h2>5. Practical adoption checklist</h2>
<p>If you want to add similar build-time proofs to an existing TypeScript and Next.js codebase, five concrete steps cover most of the value:</p>
<ol>
  <li>Keep Web Worker entry files thin so a worker's transitive import graph never reaches the module that constructs it, and add a fast static import-closure test in your unit suite.</li>
  <li>Mirror your bundler's runtime-chunk edges with minimal structural interfaces, run Tarjan SCC with an explicit self-loop check, and pair your custom diagnostics with a fallback check that escalates the bundler's own warning string.</li>
  <li>Put OpenAPI 3.1.0 structural validation in one pure module with zero CLI side effects, and import that exact function in both the spec generator and your repository health check.</li>
  <li>Implement RFC 6901 JSON Pointer unescaping in strict <code>~1</code> then <code>~0</code> order, and include a unit test covering keys with <code>~01</code> alongside broken pointers, <code>nullable</code> regressions, and reserved headers.</li>
  <li>Wire both verifiers into CI as hard compilation or check failures rather than advisory warnings, because warnings in build logs get normalized within a week.</li>
</ol>
<p>Small static proofs do not replace integration tests or runtime monitoring, yet they permanently remove entire classes of drift from code review. Once a chunk cycle or a broken JSON Pointer fails the build with the exact file and trail that caused it, you never have to debug that failure mode by hand a second time.</p>

<h2>References</h2>
<ul>
  <li><a href="https://doi.org/10.1137/0201010">Robert Tarjan (1972), Depth-First Search and Linear Graph Algorithms, SIAM Journal on Computing, Vol. 1, Issue 2, pp. 146-160</a></li>
  <li><a href="https://spec.openapis.org/oas/v3.1.0.html">OpenAPI Initiative: OpenAPI Specification v3.1.0</a></li>
  <li><a href="https://datatracker.ietf.org/doc/html/rfc6901">IETF RFC 6901: JavaScript Object Notation (JSON) Pointer</a></li>
</ul>
`.trim(),
};
