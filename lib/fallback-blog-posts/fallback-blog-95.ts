import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-95",
  slug: "bigint-fourier-motzkin-linear-arithmetic-entailment-in-typescript",
  title:
    "BigInt Fourier-Motzkin Linear Arithmetic Entailment in Pure TypeScript",
  dek: "How replacing string-heuristic stubs with an exact BigInt Fourier-Motzkin verifier, integer strict-inequality tightening, minimum-fill pivoting, and a 256-constraint cap closes refutation soundness gaps in a browser theorem prover.",
  pillar: "formal-verification",
  tags: "formal-verification, typescript, fourier-motzkin, presburger-arithmetic, bigint, lean4, omega, linarith, theorem-proving, ast",
  published: true,
  reading_time_minutes: 10,
  hero_image_url: null,
  created_at: new Date("2026-12-28T18:00:00.000Z"),
  updated_at: new Date("2026-12-31T16:50:00.000Z"),
  body: `
<p>In <a href="/blog/building-a-browser-ast-tactic-engine-in-pure-typescript">my earlier post on the browser AST tactic engine</a>, I ended with a blunt warning in the trade-offs section: arithmetic tactics like omega and linarith were trusted procedures that could accept an invalid step until a unit test caught it. That warning was generous. Before we built a real linear arithmetic verifier, the integer tactic only rendered the goal to text and rejected it if the string contained a function symbol, an exponent caret, or a literal squared variable. Anything else succeeded. The linear combination tactic did not even inspect the goal. It simply closed the active node unconditionally.</p>

<p>In the curated 30-level campaign, carefully authored level hands masked that hole. The moment someone opened the custom theorem Sandbox in <a href="/arcade/quasi-puzzler">Quasi-Puzzler</a> (or explored formal reasoning workflows in <a href="/proof">Proof Studio</a>) and typed a false equality like 0 = 1, x = x + 1, or a propositional formula like P implies P, either tactic happily stamped Q.E.D. on a false or non-arithmetic statement. Worse, a player working through a binomial preset could close a quadratic identity with linarith instead of a polynomial ring tactic.</p>

<p>Replacing those stubs with a zero-dependency entailment verifier built on exact BigInt arithmetic and bounded Fourier-Motzkin elimination closed that soundness hole. Here is how the verifier works from AST lowering to contradiction certificates, where omega and linarith intentionally diverge, and where a browser elimination loop still falls short of a real Lean 4 kernel.</p>

<h2>1. Refutation soundness and the split between omega and linarith</h2>

<p>The core requirement for a browser proof tactic is refutation soundness: whenever the verifier reports that a goal is entailed, the negated goal combined with the active linear hypotheses must genuinely derive a numerical contradiction. False positives destroy the educational point of an interactive prover. False negatives on huge or exotic inputs are much easier to live with, provided the tactic fails cleanly with an honest diagnostic.</p>

<p>Following the interactive local-context model in <a href="https://lean-lang.org/theorem_proving_in_lean4/tactics.html">Theorem Proving in Lean 4, Chapter 5 (Tactics)</a>, a single verifier entry point takes the target goal AST, the active hypothesis list from the local context, and two mode switches that separate integer arithmetic from rational linear arithmetic:</p>

<table>
  <thead>
    <tr>
      <th>Tactic mode</th>
      <th>Number domain</th>
      <th>Opaque function terms</th>
      <th>Lean 4 reference model</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>omega</td>
      <td>Integers (strict inequalities tighten by 1, coefficient GCD divides with ceiling)</td>
      <td>Rejected as non-linear</td>
      <td>Presburger integer arithmetic in <a href="https://leanprover-community.github.io/mathlib4_docs/Lean/Elab/Tactic/Omega.html">Lean.Elab.Tactic.Omega</a> and <a href="https://lean-lang.org/doc/reference/latest/Tactic-Proofs/Tactic-Reference/#omega">The Lean Language Reference (omega)</a>.</td>
    </tr>
    <tr>
      <td>linarith</td>
      <td>Rationals and reals (strict flags preserved, divides only by full GCD including constant)</td>
      <td>Allowed as opaque linear atoms</td>
      <td>Linear combinations over ordered fields in <a href="https://leanprover-community.github.io/mathlib4_docs/Mathlib/Tactic/Linarith.html">Mathlib.Tactic.Linarith</a>.</td>
    </tr>
  </tbody>
</table>

<h2>2. Exact BigInt AST lowering with defensive guards</h2>

<p>Before running any elimination, the engine lowers each side of a relational goal or hypothesis from an arbitrary syntax tree into a canonical affine form: a map of non-zero atom coefficients paired with a constant term, both stored as exact BigInt integers. Using BigInt everywhere avoids IEEE 754 floating-point rounding and 53-bit integer overflow when successive elimination steps multiply coefficients by least common multiples.</p>

<p>Four defensive guards at the lowering stage prevent subtle soundness and denial-of-service bugs in a browser tab:</p>

<ul>
  <li>Cycle and depth guards track active recursion nodes and enforce a maximum AST depth of 128, catching hand-constructed cyclic graphs without rejecting shared DAG subtrees and preventing pathological expressions from overflowing the call stack.</li>
  <li>Namespaced atom keys separate variable atoms from rendered opaque function atoms so a variable and a function application can never collide in the same coefficient map.</li>
  <li>Strict linearity enforcement allows addition, subtraction, unary signs, and scalar multiplication only when at least one side of a product is a pure constant. Multiplying two non-constant expressions like y times y or squaring a sum immediately fails lowering as non-linear.</li>
  <li>Bounded constant folding allows exponentiation only on constants with exponents between 0 and 64 (evaluated via binary exponentiation so a player cannot freeze the tab with a ten-million-bit exponent), and allows division only on constants when the divisor is non-zero and divides evenly with zero remainder, refusing silent truncation.</li>
</ul>

<p>Allowing opaque function atoms only in linarith makes a classic puzzle variant work cleanly. Given a hypothesis stating that a function value equals 2n + 1 and a goal stating that the same function value is strictly greater than 2n, linarith lowers the function call to an opaque atom, eliminates it against 2n + 1, and closes the goal. Under omega, opaque function nodes are rejected immediately as outside linear Presburger arithmetic.</p>

<h2>3. Refutation, goal negation, and mode-specific normalization</h2>

<p>Every internal constraint represents an inequality of the form linear combination plus constant less than or equal to zero (non-strict) or strictly less than zero (strict). To prove a goal from hypotheses, the verifier adds the logical negation of the goal to the constraints extracted from the hypotheses and checks whether the combined system is unsatisfiable.</p>

<table>
  <thead>
    <tr>
      <th>Target relation</th>
      <th>Refutation encoding</th>
      <th>Why it preserves soundness</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>a less than or equal to b</td>
      <td>Negates to b minus a strictly less than 0.</td>
      <td>Single convex strict inequality.</td>
    </tr>
    <tr>
      <td>a greater than or equal to b</td>
      <td>Negates to a minus b strictly less than 0.</td>
      <td>Single convex strict inequality.</td>
    </tr>
    <tr>
      <td>a strictly less than b</td>
      <td>Negates to b minus a less than or equal to 0.</td>
      <td>Single convex non-strict inequality.</td>
    </tr>
    <tr>
      <td>a strictly greater than b</td>
      <td>Negates to a minus b less than or equal to 0.</td>
      <td>Single convex non-strict inequality.</td>
    </tr>
    <tr>
      <td>a not equal to b</td>
      <td>Negates to a equals b (both directions less than or equal to 0).</td>
      <td>Conjunction of two convex inequalities.</td>
    </tr>
    <tr>
      <td>a equals b</td>
      <td>Runs two sequential refutations: first prove a at most b, then prove b at most a.</td>
      <td>Negating equality produces a disjunction, so splitting ensures a one-sided bound never falsely proves equality.</td>
    </tr>
  </tbody>
</table>

<p>On the hypothesis side, conjunctions flatten recursively while quantified, propositional, non-linear, and non-convex disequality hypotheses are quietly skipped. Dropping a hypothesis only weakens the local context, so ignoring non-linear context formulas preserves refutation soundness while still letting a linear subset close the goal.</p>

<p>Normalization is where integer arithmetic and rational arithmetic diverge sharply. In integer mode (omega), a strict inequality such as a strictly less than b tightens immediately to a minus b plus 1 less than or equal to 0. Next, if all variable coefficients share a greatest common divisor greater than 1, the normalizer divides every variable coefficient by that divisor and replaces the constant with ceiling division by the same divisor. For example, 2x + 1 at most 0 over integers implies 2x at most minus 1, so dividing by 2 with ceiling rounds 1/2 up to 1, producing x + 1 at most 0. Over rationals (linarith), 2x + 1 at most 0 permits x = minus 1/2, so linarith divides only by the common factor shared across both coefficients and constant and leaves strict flags untouched.</p>

<p>That distinction shows up directly on the classic integer sandwich: hypotheses 0 strictly less than x and x strictly less than 2 with goal x = 1. Under omega, strict tightening turns those bounds into x at least 1 and x at most 1, forcing x = 1. Under linarith, the inequalities remain strict, x = 1.5 remains a valid rational witness, and the goal is rejected.</p>

<h2>4. Bounded Fourier-Motzkin elimination</h2>

<p>With all hypotheses and the negated goal normalized into a flat constraint list, the solver runs Fourier-Motzkin variable elimination. At each iteration, it selects one pivot variable, partitions constraints into positive, negative, and zero coefficients on that pivot, and combines every positive constraint with every negative constraint to cancel the pivot.</p>

<p>Naive Fourier-Motzkin blows up doubly exponentially in the worst case because each step replaces P + N constraints with up to P times N derived constraints. Three engineering controls keep the browser solver fast and bounded:</p>

<ul>
  <li>Bound deduplication hashes each constraint by its sorted variable-coefficient signature. Any constant contradiction short-circuits immediately to unsatisfiable, constant tautologies are dropped, and parallel inequalities with identical variable coefficients keep only the single tightest constant bound.</li>
  <li>Minimum-fill pivot selection counts positive and negative occurrences of every remaining atom and picks the variable minimizing net constraint growth (P times N minus P minus N). Variables appearing with only one sign have a negative growth score and disappear immediately without generating any pairs.</li>
  <li>Exact least-common-multiple scaling multiplies each positive-negative pair by the reduced opposite coefficient (dividing out their greatest common divisor first) to keep BigInt magnitudes small, propagates strictness whenever either parent is strict, re-normalizes every derived constraint, and enforces a hard ceiling of 256 active constraints.</li>
</ul>

<p>Checking for a contradiction inside the inner pairing loop means simple refutations finish as soon as the first contradictory pair appears, while checking the 256-constraint cap stops runaway blowups before the browser main thread can stall. If every variable is eliminated without hitting a contradiction, the system is satisfiable and the goal is reported as not entailed.</p>

<h2>5. Diagnostic feedback and regression coverage</h2>

<p>Both tactics map the four structured verifier outcomes into distinct player-facing diagnostics so a failed step tells you whether the formula was non-relational, non-linear, too large for the constraint cap, or simply not entailed by the active hypotheses:</p>

<table>
  <thead>
    <tr>
      <th>Failure category</th>
      <th>Trigger condition</th>
      <th>Behavioral difference between omega and linarith</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Non-relational target</td>
      <td>Propositional implication, conjunction, or non-relational goal.</td>
      <td>Both tactics reject and request a linear equality or inequality.</td>
    </tr>
    <tr>
      <td>Non-linear expression</td>
      <td>Products of variables, variable exponents, cyclic ASTs, or disallowed function terms.</td>
      <td>omega rejects opaque function terms here, while linarith accepts opaque functions as linear atoms.</td>
    </tr>
    <tr>
      <td>Constraint limit exceeded</td>
      <td>Intermediate elimination crosses 256 active constraints.</td>
      <td>Both tactics abort safely without freezing the tab.</td>
    </tr>
    <tr>
      <td>Not entailed</td>
      <td>Elimination completes without deriving a contradiction.</td>
      <td>omega closes integer sandwiches like 0 less than x less than 2 implying x = 1, while linarith rejects them.</td>
    </tr>
  </tbody>
</table>

<p>Dedicated regression tests lock down every edge case alongside all 165 campaign level and variant replay proofs: false goals fail as not entailed, non-linear and propositional presets are rejected cleanly, one-sided inequalities never prove equality, opaque functions pass in linarith and fail in omega, integer tightening separates omega from linarith, irrelevant non-linear hypotheses are ignored safely, a dense 5-variable system with 34 inequalities (17 positive and 17 negative occurrences per variable, forcing 289 pairs on any pivot) trips the 256-constraint cap cleanly, and a hand-constructed cyclic syntax node terminates immediately.</p>

<h2>6. Honest trade-offs compared to Lean 4 kernels</h2>

<p>Replacing string heuristics with exact BigInt Fourier-Motzkin closes the soundness hole completely, yet it still sits well short of Lean 4's production omega and linarith tactics. Three theoretical and architectural boundaries remain:</p>

<ul>
  <li>Sound for refutation, incomplete for general Presburger arithmetic: Fourier-Motzkin with integer strict tightening and GCD ceiling division is sound whenever it derives a contradiction, yet it does not compute William Pugh's dark and gray shadows or split integer cases. A system with no integer solution inside a thin rational polytope (or multi-variable divisibility constraints) can return not entailed even though Lean 4's omega closes it.</li>
  <li>Bounded latency over completeness: capping elimination at 256 active constraints guarantees that typing a dense system into the Sandbox never freezes the browser tab. The trade-off is that valid entailments requiring more than 256 intermediate inequalities abort safely instead of running to completion.</li>
  <li>Boolean verdict instead of a kernel-checked proof term: in Lean 4, both omega and linarith synthesize proof terms (Farkas certificates or Presburger refutation derivations) that the small dependent type kernel independently re-checks. Here, the browser tactic still returns a boolean verdict and a Lean script line, meaning trust rests on the verifier implementation and its regression suite rather than an independent proof checker.</li>
</ul>

<p>For an interactive browser prover with zero runtime dependencies and sub-5 ms tactic evaluation, that trade-off is the right one. Every accepted omega or linarith step now corresponds to a genuine exact-arithmetic refutation, every rejected step explains why it failed, and worst-case latency stays strictly bounded. You can test both tactics on custom formulas and the 30-level campaign right now in <a href="/arcade/quasi-puzzler">Quasi-Puzzler</a>.</p>

<h2>Primary standards and references</h2>

<ul>
  <li><a href="https://lean-lang.org/theorem_proving_in_lean4/tactics.html">Theorem Proving in Lean 4: Chapter 5 (Tactics)</a> (interactive local-context hypothesis and goal-refutation tactic model).</li>
  <li><a href="https://leanprover-community.github.io/mathlib4_docs/Lean/Elab/Tactic/Omega.html">Mathlib4 Documentation: Lean.Elab.Tactic.Omega</a> and <a href="https://lean-lang.org/doc/reference/latest/Tactic-Proofs/Tactic-Reference/#omega">The Lean Language Reference (omega)</a> (linear integer Presburger arithmetic decision scope).</li>
  <li><a href="https://leanprover-community.github.io/mathlib4_docs/Mathlib/Tactic/Linarith.html">Mathlib4 Documentation: Mathlib.Tactic.Linarith</a> (linear combination refutation over ordered fields with opaque atoms).</li>
</ul>
`.trim(),
};
