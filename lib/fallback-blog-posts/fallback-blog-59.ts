import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-59",
  slug: "browser-proof-studio-ast-prover-countermodels-and-mobile-split",
  title:
    "Building a browser proof studio: AST soundness, bounded countermodels, and a 60.1 kB mobile bundle split",
  dek: "How to run propositional natural deduction in client-side TypeScript in under 5 ms without a 50 MB Lean 4 WASM runtime, catch unentailed goals with bounded 6-variable truth tables and non-destructive rollback, harden portable JSON, Lean 4, and LaTeX exports, and keep heavy graph editors off phones with a dynamic viewport split and a 5-second Web Worker watchdog.",
  pillar: "formal-verification",
  tags: "formal-verification, ast, natural-deduction, lean4, typescript, truth-tables, web-workers, nextjs, performance, security",
  published: true,
  reading_time_minutes: 12,
  hero_image_url: null,
  created_at: new Date("2026-12-20T09:00:00.000Z"),
  updated_at: new Date("2026-12-20T09:00:00.000Z"),
  body: `
<p>Interactive formal verification tools in the browser usually hit two walls on day one. First, shipping a full theorem prover runtime such as Lean 4 compiled to WebAssembly pushes initial downloads past 50 MB and forces visitors to wait for cold kernel initialization before they can test a single inference rule. Second, interactive proof graphs tend to pull in heavy desktop node-graph libraries that burn mobile JavaScript budgets and collapse into cramped pan-and-zoom viewports on a 375 px screen.</p>
<p>When I built the interactive proof studio at <a href="/proof">/proof</a>, I wanted every tactic check to finish in under 5 ms on a cold page load while staying strict about logical soundness, countermodel diagnostics, export safety, and mobile payload size. The patterns that emerged transfer cleanly to any browser-based verification workbench, rule engine, or visual graph editor. In this post I walk through the four architectural pieces behind that design: a deterministic TypeScript AST prover, bounded 6-variable countermodel diagnostics with non-destructive rollback, capped portable exports with TeX escaping, and a responsive desktop/mobile split backed by a 5-second Web Worker watchdog.</p>

<h2>Why a client-side TypeScript AST engine beats a 50 MB WASM kernel for interactive teaching</h2>
<p>Full proof assistants like Lean 4 check dependent type theory with a small trusted kernel, as detailed in the <a href="https://lean-lang.org/theorem_proving_in_lean4/Propositions-and-Proofs/">Theorem Proving in Lean 4 chapter on Propositions and Proofs</a>. That power is indispensable when verifying software libraries or mathematical theorems, and nothing in a browser toy replaces a real kernel check. For an interactive propositional logic studio, however, hauling a 50 MB+ WASM binary or calling a serverless prover on every click adds latency and operational cost for a domain whose syntax fits in seven AST variants.</p>
<p>Following the client-side engine decision recorded in <code>adr/0002-formal-methods-game-ast-engine.md</code>, the studio runs a zero-dependency TypeScript AST evaluator in <code>lib/proof/internal/proof-utils.ts</code>. Every proposition is parsed into a closed discriminated union called <code>PropAst</code>:</p>

<pre><code class="language-ts">export type PropAst =
  | { type: "var"; name: string }
  | { type: "not"; operand: PropAst }
  | { type: "and"; left: PropAst; right: PropAst }
  | { type: "or"; left: PropAst; right: PropAst }
  | { type: "implies"; left: PropAst; right: PropAst }
  | { type: "iff"; left: PropAst; right: PropAst }
  | { type: "bottom" };</code></pre>

<p>Keeping formulas as typed trees instead of regex-matched strings makes rule matching exact and fast. Tactic evaluation runs in well under 5 ms on the client because structural equality and pattern matching operate directly on small trees. The catalog exposes 12 theorem identifiers in <code>TheoremId</code> (spanning foundational rules such as Modus Ponens and Resolution, distributed-systems invariants such as Two-Phase Commit, Paxos Synod, and BFT Quorum, plus the open <code>custom</code> workspace) and 11 inference rules in <code>INFERENCE_RULES</code>. Those 11 rules implement classical propositional <a href="https://plato.stanford.edu/entries/natural-deduction/">natural deduction</a>: six binary rules (Modus Ponens, Modus Tollens, Hypothetical Syllogism, Disjunctive Syllogism, Clausal Resolution, and Conjunction Introduction) and five unary rules (De Morgan's Laws, Left and Right Conjunction Elimination, Double Negation Elimination, and Reductio Ad Absurdum).</p>

<h3>Directed forward-edge soundness and fixpoint verification</h3>
<p>Visual proof graphs have a sneaky soundness bug when edges are treated as undirected links. If a user drags an edge backward from a conclusion node <code>E</code> to an intermediate node <code>C</code>, or from <code>C</code> back to a premise <code>A</code>, a naive adjacency check can mark the target as satisfied without a forward derivation from given premises. In commit <code>a5e71362</code>, I tightened edge validation so every guided and sandbox edge is strictly directed from <code>source</code> to <code>target</code>.</p>
<p>In Sandbox Mode, <code>computeSandboxProvenNodeIds</code> (backed by <code>computeSandboxProvenMap</code>) seeds the proven set with premise nodes and iterates to a fixpoint. A non-premise node becomes proven only when already-proven incoming source nodes match a unary rule, a binary rule, or goal reiteration against the target node's AST:</p>

<pre><code class="language-ts">export function computeSandboxProvenMap(
  edges: Edge[],
  theorem: Pick&lt;TheoremDefinition, "nodes"&gt;
): Map&lt;string, SandboxDerivationStepInfo | null&gt; {
  const proven = new Map&lt;string, SandboxDerivationStepInfo | null&gt;();
  for (const node of theorem.nodes) {
    if (node.type === "premise") {
      proven.set(node.id, null);
    }
  }

  let changed = true;
  while (changed) {
    changed = false;
    const provenIds = new Set(proven.keys());
    for (const node of theorem.nodes) {
      if (proven.has(node.id)) continue;
      const derivation = findValidSandboxDerivation(
        node,
        edges,
        theorem.nodes,
        provenIds
      );
      if (derivation) {
        proven.set(node.id, derivation);
        changed = true;
      }
    }
  }

  return proven;
}</code></pre>

<p><code>evaluateProofStatus</code> consumes that proven set to decide whether every intermediate node (<code>isC_Proven</code>) and every goal node (<code>isE_Proven</code>) has been legitimately discharged. In guided theorems, it checks the exact forward source-to-target edges required for the intermediate and conclusion nodes, ensuring the conclusion can never flip to proven before its upstream intermediate step holds.</p>

<h3>Downstream invalidation with cascade pruning</h3>
<p>Once a user edits a premise formula or deletes an intermediate step in a freeform graph, downstream derivations that depended on it become stale. Leaving orphaned steps marked as proven breaks trust in the engine immediately. <code>cascadePruneSandboxGraph</code> solves this in two passes. First, it walks forward along directed edges from the removed or invalidated node, collecting every downstream intermediate node for removal and marking downstream goal nodes as invalidated so their incoming proof edges are stripped while the goal card itself stays on the canvas. Second, it recomputes <code>computeSandboxProvenNodeIds</code> on the surviving graph and sweeps any remaining intermediate node whose support vanished. The trade-off is clear: editing an early premise clears dependent derived steps in one atomic undoable mutation rather than trying to patch half-broken proof branches in place.</p>

<h2>Bounded countermodel diagnostics and non-destructive rollback</h2>
<p>When a user attempts an invalid move or asks whether their premises even entail a custom goal, saying "rule does not apply" teaches very little. A countermodel is much more concrete: a single truth assignment where every premise evaluates to true and the target goal evaluates to false proves semantically that no sound sequence of inference rules can bridge the gap.</p>

<h3>Why countermodel search is capped at 6 distinct propositions</h3>
<p>Truth-table enumeration grows as <code>2^n</code>. At 6 distinct propositional variables, the search inspects at most 64 valuations, which finishes in sub-millisecond time in JavaScript and renders cleanly in a scrollable table. Allowing 15 or 20 variables in a client-side truth table would freeze the tab or blow past memory limits while trying to render tens of thousands of rows. In <code>lib/proof-custom.ts</code>, <code>evaluateSandboxCountermodel</code> extracts every distinct variable across active premises and combined goals, rejects inputs with more than 6 variables with an explicit message, and otherwise invokes <code>generateTruthTable</code>:</p>

<pre><code class="language-ts">const variableSet = new Set&lt;string&gt;();
premises.forEach((p) =&gt;
  extractVariables(p.ast).forEach((v) =&gt; variableSet.add(v))
);
extractVariables(conclusion.ast).forEach((v) =&gt; variableSet.add(v));
if (variableSet.size &gt; 6) {
  return {
    status: "error",
    message:
      "Use at most six distinct propositions for bounded truth-table countermodel checks.",
  };
}</code></pre>

<p>If <code>generateTruthTable</code> returns a <code>counterexampleValuation</code>, the studio builds a <code>FallacyDiagnosis</code> carrying the falsifying assignment, the formal non-entailment statement, and the full truth table. If every row holds, it reports semantic validity across all evaluated valuations. The 6-variable cap is a deliberate engineering boundary: for larger propositional instances, a DPLL or CDCL SAT solver would be required instead of full table enumeration.</p>

<h3>Recursive AST sub-expression truth tracing</h3>
<p>Showing a single FALSE badge on a compound goal still leaves readers asking which connective broke. Inside <code>components/proof/InteractiveTruthTable.tsx</code>, the <code>AstTraceView</code> component renders the recursive <code>AstTraceNode</code> tree produced by <code>evaluateAstWithTrace</code> under the user's currently toggled valuation. Each node displays its formula label, its operator tag when non-leaf, and a TRUE or FALSE badge, then indents its children recursively. Toggling a single proposition variable updates every sub-expression live, so a reader can watch a negated conjunction or nested implication flip from TRUE to FALSE at the exact operator where the counterexample bites.</p>

<h3>Non-destructive fallacy dismissal and rollback</h3>
<p>Early versions of visual proof editors often make a frustrating UX mistake: when a user tries an invalid edge and clicks "Rollback", the editor deletes their last valid edge even though the invalid edge was never committed to the graph. In <code>app/proof/useProofSession.ts</code>, <code>hasCommittedFallacyEdge</code> checks whether the diagnosed offending edge actually exists in <code>edges</code>. When a move was rejected at connection time (so <code>sId</code> and <code>tId</code> are present on <code>currentFallacy</code>, yet no matching directed edge sits in <code>edges</code>), <code>handleRollback</code> simply clears the diagnosis banner and logs a dismissal without touching valid proof steps:</p>

<pre><code class="language-ts">const hasDirectedOffendingEdge =
  Boolean(sId &amp;&amp; tId) &amp;&amp;
  edges.some(
    (e) =&gt;
      e.source.toUpperCase() === sId!.toUpperCase() &amp;&amp;
      e.target.toUpperCase() === tId!.toUpperCase()
  );

if (sId &amp;&amp; tId &amp;&amp; !hasDirectedOffendingEdge) {
  setCurrentFallacy(null);
  return;
}</code></pre>

<p>Only when an invalid edge is genuinely present in state does <code>handleRollback</code> invoke <code>applyGraphMutation</code> and prune it as an undoable step. That distinction also drives the button label in <code>ProofCanvas.tsx</code>, switching cleanly between "Revert Edge" and "Dismiss Fallacy" so the action never surprises the user.</p>

<h2>Portable serialization, safety caps, and LaTeX escaping</h2>
<p>Commit <code>5540fc66</code> added portable workspace snapshots, shareable URL hashes, Lean 4 code generation, and LaTeX proof-tree export. Whenever a browser tool accepts user-authored files or URL payloads and generates code in external languages, input caps and output escaping stop being optional polish.</p>

<h3>Bounded JSON, node counts, and URL hashes</h3>
<p><code>lib/proof-custom.ts</code> enforces three explicit upper bounds at the serialization boundary:</p>
<ul>
  <li><code>MAX_PROOF_JSON_BYTES = 65_536</code> caps imported <code>.proof.json</code> files at 64 KiB before parsing.</li>
  <li><code>MAX_SANDBOX_NODES = 40</code> caps both interactive canvas additions and imported workspace graphs at 40 proof nodes.</li>
  <li><code>MAX_PROOF_HASH_LENGTH = 2048</code> caps shareable URL hash payloads so links stay within conservative browser and proxy limits, falling back to a <code>.proof.json</code> file download past 2,048 characters.</li>
</ul>
<p>On import, every formula string is re-parsed through <code>parseCustomFormula</code> (itself bounded to 256 characters), duplicate node IDs are rejected, incoming edges targeting a premise node are rejected, and a depth-first cycle check blocks dependency cycles before the graph ever touches React state.</p>

<h3>Honest Lean 4 export and workspace guards</h3>
<p>Exporting a local browser derivation as Lean 4 code carries a credibility risk: an unfinished graph must never masquerade as a completed proof certificate. <code>exportWorkspaceProof</code> in <code>lib/proof/internal/proof-utils.ts</code> gates both <code>lean</code> and <code>latex</code> formats on <code>evaluateProofStatus(edges, theoremId).isE_Proven</code>. If the graph is incomplete, it returns an explicit incomplete comment instead of a half-baked theorem. When complete, it prepends a clear disclaimer stating that the generated script was validated in the local simulator and has not been checked by the Lean kernel, then emits Lean 4 syntax through <code>exportProofToLean4</code> and <code>generateSandboxLean4Code</code>. For sandbox proofs, <code>generateSandboxLean4Code</code> emits dependency-ordered steps using guillemet-escaped identifiers and core Lean 4 terms so visitors can paste the theorem directly into Lean 4 Web without external imports.</p>

<h3>TeX metacharacter escaping at the CodeQL #43 boundary</h3>
<p>LaTeX export poses a different hazard: user-entered proposition names flow into <code>exportProofToLatex</code> and <code>bussproofs</code> macro templates. If a proposition identifier contains an underscore, backslash, brace, or percent sign, raw interpolation breaks LaTeX compilation or injects unintended TeX commands (flagged under CodeQL #43). In <code>lib/proof-custom.ts</code>, <code>escapeLatexText</code> normalizes newlines and escapes all ten TeX metacharacters in a single-pass regex replacement so replacement backslashes are never re-escaped:</p>

<pre><code class="language-ts">const LATEX_SPECIAL_CHARS: Readonly&lt;Record&lt;string, string&gt;&gt; = {
  "\\": "\\textbackslash{}",
  "{": "\\{",
  "}": "\\}",
  $: "\\$",
  "&amp;": "\\&amp;",
  "#": "\\#",
  "^": "\\textasciicircum{}",
  _: "\\_",
  "~": "\\textasciitilde{}",
  "%": "\\%",
};

function escapeLatexText(text: string): string {
  return text
    .replace(/[\r\n]+/g, " ")
    .replace(/[\\{}$&amp;#^_~%]/g, (ch) =&gt; LATEX_SPECIAL_CHARS[ch] ?? ch);
}</code></pre>

<p>Using a single character-class pass avoids the classic double-escaping bug where chained <code>.replace()</code> calls turn a freshly inserted <code>\\textbackslash{}</code> into mangled braces.</p>

<h2>Responsive desktop/mobile split and the 5-second Web Worker watchdog</h2>
<p>On desktop viewports, a node-edge canvas powered by <code>@xyflow/react</code> (<code>^12.12.1</code>) works well: you have room to drag premises, snap alignment guides, and follow bezier rule edges. On a 375 px phone, shipping that same graph library costs both network bytes and usability. Pinch-zooming a five-node graph inside a cramped scroll box is slower than tapping through a vertical proof stack.</p>

<h3>Deferring XYFlow above 768 px with zero hydration mismatch</h3>
<p>In commit <code>a5e71362</code>, I split the surface inside <code>components/proof/ProofCanvas.tsx</code> using <a href="https://nextjs.org/docs/app/guides/lazy-loading">Next.js <code>next/dynamic</code> lazy loading</a> with <code>ssr: false</code> for <code>ProofFlowCanvas</code>. To decide which surface to mount without triggering a React hydration mismatch or a layout jump, <code>ProofCanvas.tsx</code> combines <code>useSyncExternalStore</code> for client hydration detection with <code>useMediaQuery("(max-width: 767px)")</code>:</p>

<pre><code class="language-tsx">const DynamicProofFlowCanvas = dynamic(
  () =&gt; import("./ProofFlowCanvas").then((mod) =&gt; mod.ProofFlowCanvas),
  {
    ssr: false,
    loading: () =&gt; &lt;ProofCanvasSurfaceSkeleton /&gt;,
  }
);

const isHydrated = useSyncExternalStore(
  emptySubscribe,
  () =&gt; true,
  () =&gt; false
);
const isMobileStack = useMediaQuery("(max-width: 767px)");</code></pre>

<p>Before hydration finishes, the container renders <code>ProofCanvasSurfaceSkeleton</code> at a reserved minimum height (<code>min-h-[760px] md:min-h-[520px]</code>) to keep Cumulative Layout Shift low. Once hydrated, viewports below 768 px render <code>ProofMobileStackCanvas</code> directly and never request the <code>@xyflow/react</code> chunks or stylesheet. Viewports at or above 768 px load <code>DynamicProofFlowCanvas</code> on demand.</p>
<p>Inside <code>components/proof/ProofMobileStackCanvas.tsx</code>, <code>groupTopologicalStages</code> partitions every theorem into three vertical reading stages: Stage 1 holds given premises feeding the first step, Stage 2 holds intermediate derivations and second-stage premises, and Stage 3 holds the target conclusion. In Sandbox Mode, it groups directly by node type (<code>premise</code>, <code>intermediate</code>, and <code>conclusion</code>). Measuring workspace hydration with <code>npm run dx analyze</code> on <code>main</code> confirmed the mobile savings: First-Load JS for the workspace dropped from 356.9 kB gzip (1,164.6 kB raw across 16 chunks) down to 296.8 kB gzip (982.0 kB raw across 11 chunks), saving 60.1 kB gzip JS, 182.6 kB raw JS, and 2.6 kB gzip XYFlow CSS on phones. Desktop users still pay the full 356.9 kB gzip total when the dynamic chunk arrives, which is the right trade-off because only desktop viewports use the interactive node-graph canvas.</p>

<h3>Off-main-thread simulation and the 5-second watchdog</h3>
<p>Proof simulations also run off the UI thread using the browser <a href="https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers">Web Workers API</a>. In <code>app/proof/proof-worker.ts</code>, <code>resolveWorkerSimulationSteps</code> resolves ordered step logs for built-in theorems, custom studio formulas (checking the truth table for counterexamples first), and sandbox sessions. The worker also includes an explicit <code>mode: "loop"</code> branch that enters a synchronous <code>while (true)</code> loop on purpose so the timeout path can be exercised live or in tests.</p>
<p>Because a synchronous infinite loop inside a Web Worker cannot process an <code>ABORT</code> message, the main-thread hook in <code>app/proof/useProofSimulation.ts</code> pairs every request with a 5-second timer (<code>SIMULATION_WATCHDOG_MS = 5000</code>). Each incoming progress message resets the timer. If the worker goes silent for 5 seconds, <code>handleWatchdogTimeout</code> calls <code>workerRef.current?.terminate()</code> to kill the hung thread immediately, spins up a clean replacement worker, clears the simulation state, and logs the termination to both the terminal panel and the screen-reader announcer. Request IDs on every message ensure that late or buffered lines from an aborted attempt can never bleed into the next run.</p>

<h2>Architecture summary</h2>
<p>Each subsystem enforces one concrete invariant without adding server round-trips or heavy client runtimes:</p>

<table>
  <thead>
    <tr>
      <th>Subsystem</th>
      <th>Primary implementation</th>
      <th>Key invariant or measured bound</th>
      <th>Trade-off</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>AST prover and soundness</td>
      <td><code>PropAst</code>, <code>INFERENCE_RULES</code> (11 rules), <code>TheoremId</code> (12 IDs), <code>computeSandboxProvenNodeIds</code>, <code>evaluateProofStatus</code>, <code>cascadePruneSandboxGraph</code></td>
      <td>Sub-5 ms local tactic evaluation, strict directed forward edges, fixpoint verification, and atomic downstream pruning</td>
      <td>Covers propositional natural deduction rather than dependent type theory or kernel-checked proofs</td>
    </tr>
    <tr>
      <td>Countermodel diagnostics and rollback</td>
      <td><code>evaluateSandboxCountermodel</code>, <code>AstTraceView</code>, <code>hasCommittedFallacyEdge</code>, <code>handleRollback</code></td>
      <td>Capped at 6 distinct propositions (64 valuations), live recursive AST truth trace, non-destructive dismissal of uncommitted moves</td>
      <td>Full truth-table search stops at 6 variables instead of invoking a CDCL SAT solver</td>
    </tr>
    <tr>
      <td>Portable exports and escaping</td>
      <td><code>MAX_PROOF_JSON_BYTES</code> (65,536), <code>MAX_SANDBOX_NODES</code> (40), <code>MAX_PROOF_HASH_LENGTH</code> (2,048), <code>generateSandboxLean4Code</code>, <code>exportProofToLean4</code>, <code>exportWorkspaceProof</code>, <code>escapeLatexText</code></td>
      <td>Bounded imports with cycle checks, honest incomplete-proof guards, single-pass TeX metacharacter escaping (CodeQL #43)</td>
      <td>Large graphs past 2,048 URL characters fall back to <code>.proof.json</code> file download</td>
    </tr>
    <tr>
      <td>Responsive split and worker watchdog</td>
      <td><code>ProofCanvas.tsx</code> (<code>next/dynamic</code> with <code>ssr: false</code>, <code>useSyncExternalStore</code>, <code>useMediaQuery</code>), <code>groupTopologicalStages</code>, <code>proof-worker.ts</code>, <code>SIMULATION_WATCHDOG_MS</code> (5,000 ms)</td>
      <td>Mobile hydration drops from 356.9 kB to 296.8 kB gzip (saving 60.1 kB gzip JS, 182.6 kB raw JS, and 2.6 kB gzip CSS) with hard worker termination at 5 s</td>
      <td>Mobile replaces freeform 2D dragging with a 3-stage vertical stack, and desktop loads the dynamic chunk after hydration</td>
    </tr>
  </tbody>
</table>

<h2>Trying the patterns in practice</h2>
<p>If you want to inspect how these pieces feel together, open <a href="/proof">/proof</a>, switch to Sandbox Mode, try connecting a goal backward to a premise, and then run Check Countermodel on an unentailed formula to step through the recursive AST trace. Resize the viewport across 768 px to see the canvas swap between the <code>@xyflow/react</code> graph and the three-stage vertical stack, or trigger the loop simulation mode to watch the 5-second worker watchdog terminate and recover the background thread cleanly.</p>
<p>The broader lesson applies well beyond logic puzzles. Whenever a browser tool combines symbolic validation with a heavy visual editor, keeping the core evaluator pure and bounded, escaping every export format at the boundary, splitting desktop graph bundles out of mobile hydration, and isolating runaway computation behind a terminating Web Worker watchdog produces an interface that stays fast, honest about its verification limits, and pleasant to use on any screen.</p>
`,
};
