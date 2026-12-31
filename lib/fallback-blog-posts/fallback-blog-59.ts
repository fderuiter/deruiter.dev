import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-59",
  slug: "browser-proof-studio-ast-prover-countermodels-and-mobile-split",
  title:
    "Designing a Browser Proof Studio: AST Soundness, Bounded Countermodels, and Mobile Bundle Splits",
  dek: "How a zero-dependency propositional AST prover checks natural deduction tactics in under 5 ms without a 50 MB WebAssembly kernel, catches unentailed goals with 6-variable countermodels and non-destructive rollback, secures portable exports, and saves 60.1 kB gzip JS on phones with a responsive split and a 5-second Web Worker watchdog.",
  pillar: "formal-verification",
  tags: "formal-verification, ast, natural-deduction, lean4, typescript, truth-tables, web-workers, nextjs, performance, security",
  published: true,
  reading_time_minutes: 11,
  hero_image_url: null,
  created_at: new Date("2026-12-20T09:00:00.000Z"),
  updated_at: new Date("2026-12-31T02:05:00.000Z"),
  body: `
<p>Interactive formal verification tools in the browser usually hit two walls on day one: shipping a full theorem prover compiled to WebAssembly pushes initial downloads past 50 MB, and visual node-graph editors burn mobile JavaScript budgets while collapsing into cramped pan-and-zoom viewports on a 375 px screen. The architecture behind the interactive proof studio at <a href="/proof">/proof</a> avoids both walls by pairing four focused subsystems: a pure client-side TypeScript AST prover that evaluates natural deduction tactics in under 5 ms, bounded 6-variable countermodel diagnostics with non-destructive rollback, size-capped portable exports with single-pass TeX escaping, and a hydration-safe desktop/mobile split backed by a 5-second Web Worker termination watchdog.</p>

<p>The same architectural patterns apply well beyond propositional logic. Any browser workbench that combines symbolic validation with an interactive graph canvas faces identical tensions around soundness, user feedback, export safety, mobile bundle budgets, and runaway background computation. Alongside <a href="/blog/building-a-browser-ast-tactic-engine-in-pure-typescript">Building a browser AST tactic engine in pure TypeScript</a> and <a href="/blog/proving-numerical-code-lean4-and-rust">Proving numerical code with Lean 4 and Rust</a>, this post walks through the invariants and trade-offs that hold the studio together.</p>

<h2>Why a client-side propositional AST engine fits interactive teaching</h2>

<p>Full proof assistants like Lean 4 check dependent type theory against a small trusted kernel, as detailed in the <a href="https://lean-lang.org/theorem_proving_in_lean4/Propositions-and-Proofs/">Theorem Proving in Lean 4 chapter on Propositions and Proofs</a>. That rigor is essential when verifying production software libraries or mathematical theorems, and a lightweight browser studio never replaces a real kernel check. For an interactive propositional logic studio, however, downloading a 50 MB WebAssembly binary or calling a serverless prover on every click adds latency and operational cost for a language whose entire grammar fits in seven expression node kinds: propositional variables, negation, conjunction, disjunction, implication, biconditional, and logical falsity.</p>

<p>Keeping formulas as typed syntax trees instead of regular-expression string patterns makes rule matching exact and fast. Tactic evaluation finishes in well under 5 ms locally because structural equality and pattern matching operate directly on tiny trees. The studio catalog spans 12 theorem workspaces (covering foundational rules such as Modus Ponens and Clausal Resolution, distributed-systems invariants such as Two-Phase Commit, Paxos Synod, and BFT Quorum, plus an open custom workspace) and 11 inference rules from classical propositional <a href="https://plato.stanford.edu/entries/natural-deduction/">natural deduction</a>: six binary rules (Modus Ponens, Modus Tollens, Hypothetical Syllogism, Disjunctive Syllogism, Clausal Resolution, and Conjunction Introduction) and five unary rules (De Morgan's Laws, Left and Right Conjunction Elimination, Double Negation Elimination, and Reductio Ad Absurdum).</p>

<h3>Directed forward-edge soundness and fixpoint verification</h3>

<p>Visual proof graphs have a sneaky soundness bug when edges are treated as undirected links. If a visitor drags an edge backward from a conclusion card to an intermediate card, or from an intermediate card back to a premise, a naive adjacency check can mark the target as satisfied without a forward derivation from the given premises. Tightening edge validation so every guided and sandbox edge is strictly directed from source to target closes that hole completely.</p>

<p>In Sandbox Mode, the evaluator seeds the proven set with given premise nodes and iterates to a fixpoint. A non-premise node becomes proven only when already-proven incoming source nodes match a unary rule, a binary rule, or goal reiteration against the target node's syntax tree. In guided theorems, the evaluator checks the exact forward source-to-target edges required for each intermediate and conclusion step so the conclusion can never flip to proven before its upstream intermediate step holds.</p>

<h3>Downstream invalidation with two-pass cascade pruning</h3>

<p>Once a visitor edits a premise formula or deletes an intermediate step in a freeform graph, every downstream derivation that depended on it becomes stale. Leaving orphaned cards marked as proven breaks trust in the engine immediately. Cascade pruning solves this in two clean passes. First, it walks forward along directed edges from the edited or removed node, collecting downstream intermediate steps for removal and stripping incoming proof edges from downstream goal cards while keeping the goal cards themselves on the canvas. Second, it recomputes the proven fixpoint on the surviving graph and sweeps any remaining intermediate node whose support disappeared. The trade-off is deliberate: editing an early premise clears dependent derived steps in one atomic undoable mutation instead of trying to patch half-broken proof branches in place.</p>

<h2>Bounded countermodel diagnostics and non-destructive rollback</h2>

<p>When a visitor tries an invalid inference step or asks whether their premises even entail a custom goal, saying only that a rule does not apply teaches very little. A countermodel is far more concrete: a single truth assignment where every premise evaluates to true while the target goal evaluates to false proves semantically that no sound sequence of inference rules can close the gap.</p>

<h3>Why countermodel search stops at 6 distinct propositions</h3>

<p>Truth-table enumeration grows exponentially with the number of variables. At 6 distinct propositional variables, an exhaustive search inspects at most 64 valuations, finishing in under a millisecond in JavaScript and rendering cleanly inside a scrollable diagnostic table. Allowing 15 or 20 variables in a browser truth table would freeze the tab or exhaust memory while trying to render tens of thousands of rows. The countermodel checker therefore extracts every distinct variable across active premises and combined goals, returns a clear boundary message if more than 6 variables are present, and otherwise evaluates the full table.</p>

<p>Whenever a falsifying row exists, the studio produces a structured fallacy diagnosis carrying the counterexample valuation, the formal non-entailment statement, and the full truth table. When every row holds, it reports semantic validity across all evaluated valuations. That 6-variable cap is a conscious engineering boundary: larger propositional instances require a conflict-driven SAT solver rather than full truth-table enumeration.</p>

<h3>Recursive sub-expression truth tracing</h3>

<p>Showing a single FALSE badge on a compound goal still leaves readers wondering which connective broke. Under the visitor's currently selected truth assignment, the truth-table inspector renders a recursive trace of the formula's syntax tree. Each sub-expression displays its formula text, its logical operator tag, and a live TRUE or FALSE badge, indenting its children recursively. Toggling a single propositional variable updates every sub-expression live, so a reader can watch a negated conjunction or nested implication flip from TRUE to FALSE at the exact operator where the counterexample bites.</p>

<h3>Non-destructive fallacy dismissal and rollback</h3>

<p>Early visual proof editors often make an irritating UX mistake: when a user attempts an invalid edge and clicks rollback, the editor deletes their last valid edge even though the invalid move was never committed to the graph. Checking whether the diagnosed offending edge actually sits in the committed edge list fixes this cleanly. When a bad move was rejected at connection time before entering graph state, the action simply clears the diagnosis banner and logs a dismissal without touching valid proof steps. Only when an invalid edge is genuinely present in state does rollback prune it as an undoable mutation. The button label updates accordingly between reverting an edge and dismissing a fallacy, so the interaction never surprises the user.</p>

<h2>Portable serialization, safety caps, and LaTeX escaping</h2>

<p>Whenever a browser workbench imports user-authored workspace snapshots, encodes shareable URL hashes, and generates external code in Lean 4 or LaTeX, input caps and output escaping stop being optional polish.</p>

<h3>Bounded JSON imports, node counts, and URL hashes</h3>

<p>Three explicit upper bounds guard the serialization boundary:</p>

<ul>
  <li>Imported proof workspace JSON files are capped at 64 KiB before parsing so oversized files cannot stall the main thread.</li>
  <li>Both interactive canvas additions and imported workspace graphs are capped at 40 proof nodes.</li>
  <li>Shareable URL hash payloads are capped at 2,048 characters so links stay within conservative browser and proxy limits, falling back automatically to a downloadable JSON workspace file past that threshold.</li>
</ul>

<p>On every import, each formula string is re-parsed through the bounded formula parser (capped at 256 characters per formula), duplicate node identifiers are rejected, incoming edges targeting a premise node are rejected, and a depth-first cycle check blocks dependency cycles before the graph ever reaches UI state.</p>

<h3>Honest Lean 4 export and incomplete-proof guards</h3>

<p>Exporting a local browser derivation as Lean 4 code carries a credibility risk: an unfinished graph must never masquerade as a completed proof certificate. Both Lean 4 and LaTeX exports therefore check whether the workspace goal is genuinely proven first. If the proof is incomplete, the exporter returns an explicit incomplete-proof notice instead of a half-baked theorem. When the proof is complete, the Lean 4 output prepends a clear disclaimer stating that the generated script was checked in the local browser studio and has not been verified by the Lean kernel, then emits dependency-ordered steps using core Lean 4 terms and safely escaped identifiers so visitors can paste the theorem straight into Lean 4 Web with zero external imports.</p>

<h3>Single-pass TeX metacharacter escaping</h3>

<p>LaTeX proof-tree export carries a different hazard: user-entered proposition names flow directly into LaTeX macro templates. If a proposition label contains a subscript marker, backslash, brace, or percent sign, raw interpolation breaks LaTeX compilation or injects unintended TeX commands. Normalizing line breaks to spaces and escaping all ten TeX metacharacters (backslash, braces, dollar sign, ampersand, hash, caret, subscript marker, tilde, and percent sign) in a single character-class pass prevents both injection and the classic double-escaping bug where chained replacements mangle freshly inserted backslashes.</p>

<h2>Responsive desktop/mobile split and the 5-second Web Worker watchdog</h2>

<p>On desktop viewports, an interactive node-edge canvas works well: you have room to drag premises, snap alignment guides, and trace bezier rule edges. On a 375 px phone, shipping that same desktop graph library costs both network bytes and usability. Pinch-zooming a five-node graph inside a cramped scroll box is slower than tapping through a vertical proof stack.</p>

<h3>Deferring the node-graph bundle above 768 px without hydration mismatch</h3>

<p>To keep the desktop graph library completely off mobile devices, the studio uses <a href="https://nextjs.org/docs/app/guides/lazy-loading">Next.js dynamic lazy loading</a> with server-side rendering disabled for the interactive flow canvas. Deciding which surface to mount without triggering a React hydration mismatch or layout shift pairs an external-store hydration check with a 767 px media-query listener. Before hydration finishes, the container renders a surface skeleton with a reserved minimum height (760 px on mobile, 520 px on desktop) to keep layout shift low. Once hydrated, viewports below 768 px render a dedicated vertical stack directly and never request the node-graph JavaScript chunks or stylesheet. Viewports at or above 768 px load the interactive flow canvas on demand.</p>

<p>On mobile viewports, a topological grouper partitions each theorem into three vertical reading stages: Stage 1 holds given premises feeding the first step, Stage 2 holds intermediate derivations and second-stage premises, and Stage 3 holds the target conclusion. In Sandbox Mode, it groups directly by premise, intermediate, and conclusion roles. Measuring workspace hydration confirmed the payload savings: First-Load JavaScript on mobile dropped from 356.9 kB gzip (1,164.6 kB raw across 16 chunks) down to 296.8 kB gzip (982.0 kB raw across 11 chunks), saving 60.1 kB gzip JavaScript, 182.6 kB raw JavaScript, and 2.6 kB gzip graph CSS on phones. Desktop users still download the full 356.9 kB gzip total once the dynamic chunk arrives, which is the right trade-off because only desktop viewports use the 2D graph editor.</p>

<h3>Off-main-thread simulation and hard worker termination</h3>

<p>Proof step simulations run off the UI thread using the browser <a href="https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers">Web Workers API</a>, following the same isolation rules I covered in <a href="/blog/resilient-web-workers-trusted-types-fallback-and-stale-response-guards">Resilient Web Workers, Trusted Types fallback, and stale-response guards</a>. The worker resolves ordered step logs for built-in theorems, custom studio formulas (checking the truth table for counterexamples first), and sandbox sessions, and includes a deliberate infinite-loop test mode so timeout recovery can be verified live or in automated tests.</p>

<p>Because a synchronous infinite loop inside a Web Worker can never process a polite cancel message, the main-thread simulation controller pairs every active request with a 5-second watchdog timer. Every incoming progress message resets the timer. If the worker goes silent for 5 full seconds, the watchdog calls hard termination on the hung worker thread, spins up a clean replacement worker, resets simulation state, and announces the timeout both in the terminal panel and to assistive technology. Monotonic request identifiers on every message guarantee that late or buffered output from an aborted run can never bleed into the next simulation.</p>

<h2>Architecture summary</h2>

<p>Each subsystem enforces one concrete invariant without adding server round-trips or heavy client runtimes:</p>

<table>
  <thead>
    <tr>
      <th>Subsystem</th>
      <th>Key invariant or measured bound</th>
      <th>Trade-off</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>AST prover and soundness</td>
      <td>Sub-5 ms local tactic evaluation across 7 AST variants and 11 natural deduction rules, strict directed forward edges, fixpoint verification, and two-pass atomic cascade pruning.</td>
      <td>Covers classical propositional natural deduction rather than dependent type theory or kernel-checked proofs.</td>
    </tr>
    <tr>
      <td>Countermodel diagnostics and rollback</td>
      <td>Capped at 6 distinct propositions (64 valuations), live recursive sub-expression truth tracing, and non-destructive dismissal of uncommitted invalid moves.</td>
      <td>Exhaustive truth-table search stops at 6 variables instead of invoking a conflict-driven SAT solver.</td>
    </tr>
    <tr>
      <td>Portable exports and escaping</td>
      <td>64 KiB JSON cap, 40-node cap, 2,048-character URL hash cap with cycle checks, incomplete-proof export guards, and single-pass escaping of all 10 TeX metacharacters.</td>
      <td>Larger graphs past 2,048 URL characters fall back automatically to a downloadable JSON workspace file.</td>
    </tr>
    <tr>
      <td>Responsive split and worker watchdog</td>
      <td>Mobile hydration drops from 356.9 kB to 296.8 kB gzip (saving 60.1 kB gzip JS, 182.6 kB raw JS, and 2.6 kB gzip CSS) paired with hard worker termination at 5 seconds.</td>
      <td>Mobile replaces freeform 2D dragging with a 3-stage vertical stack, and desktop loads the dynamic graph chunk after hydration.</td>
    </tr>
  </tbody>
</table>

<h2>Trying the patterns in practice</h2>

<p>If you want to see how these pieces behave together, open <a href="/proof">/proof</a>, switch to Sandbox Mode, try connecting a conclusion backward to a premise, and then run a countermodel check on an unentailed formula to step through the recursive sub-expression trace. Resize the viewport across 768 px to watch the surface swap between the desktop node-edge canvas and the three-stage mobile stack, or trigger the loop test mode to watch the 5-second worker watchdog terminate and recover the background thread cleanly.</p>

<p>Whenever a browser tool pairs symbolic validation with a heavy visual editor, keeping the core evaluator pure and bounded, escaping every export at the serialization boundary, splitting desktop graph bundles out of mobile hydration, and isolating runaway computation behind a terminating Web Worker watchdog produces a workbench that stays fast, honest about its verification limits, and usable on any screen.</p>
`.trim(),
};
