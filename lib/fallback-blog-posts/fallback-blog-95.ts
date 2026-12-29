import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-95",
  slug: "bigint-fourier-motzkin-linear-arithmetic-entailment-in-typescript",
  title:
    "BigInt Fourier-Motzkin linear arithmetic entailment in pure TypeScript",
  dek: "How PR #4571 replaced unchecked omega and linarith stubs in lib/quasi-perfect/ with a 681-line BigInt Fourier-Motzkin verifier, integer strict-inequality tightening, minimum-fill pivoting, and a 256-constraint cap.",
  pillar: "formal-verification",
  tags: "formal-verification, typescript, fourier-motzkin, presburger-arithmetic, bigint, lean4, omega, linarith, theorem-proving, ast",
  published: true,
  reading_time_minutes: 15,
  hero_image_url: null,
  created_at: new Date("2026-12-28T18:00:00.000Z"),
  updated_at: new Date("2026-12-28T18:00:00.000Z"),
  body: `
<p>In <a href="/blog/building-a-browser-ast-tactic-engine-in-pure-typescript">my earlier post on the browser AST tactic engine</a>, I ended with a blunt warning in the trade-offs section: tactics like <code>omega</code> and <code>linarith</code> were trusted TypeScript procedures that could accept an invalid step until a unit test caught it. That warning was generous. Before PR #4571 landed on <code>main</code>, <code>tacticDefs.omega.execute</code> only rendered the goal to a string and rejected it if the text contained <code>σ</code>, <code>^</code>, or the literal substring <code>x * x</code>. Anything else succeeded. <code>tacticDefs.linarith.execute</code> did not even inspect the goal. It replaced the active node with <code>true</code> unconditionally.</p>
<p>In the 30-level campaign, carefully authored level hands masked that hole. The moment someone opened the custom theorem Sandbox in <a href="/arcade/quasi-puzzler">/arcade/quasi-puzzler</a> and typed <code>0 = 1</code>, <code>x = x + 1</code>, or <code>P → P</code>, either tactic happily stamped Q.E.D. on a false statement. Worse, a player working through the <code>binomial</code> preset could close a quadratic identity with <code>linarith</code> instead of <code>ring</code>.</p>
<p>PR #4571 closed that gap by adding <code>lib/quasi-perfect/linear-arithmetic.ts</code>, a 681-line zero-dependency entailment verifier built on exact <code>BigInt</code> arithmetic and bounded Fourier-Motzkin elimination, and wiring it into both <code>omega</code> and <code>linarith</code> in <code>lib/quasi-perfect/tactics.ts</code>. Here is how the verifier works from AST lowering to contradiction certificates, where <code>omega</code> and <code>linarith</code> intentionally diverge, and where a browser elimination loop still falls short of a real Lean 4 kernel.</p>

<h2>1. Closing the trust gap from post 80</h2>
<p>The core requirement for a browser proof tactic is refutation soundness: if <code>verifyLinearEntailment</code> returns <code>{ entailed: true }</code>, the negated goal combined with the linear hypotheses must genuinely derive a numerical contradiction. False positives destroy the educational point of an interactive prover. False negatives on huge or exotic inputs are much easier to live with, provided the tactic fails cleanly with an honest error message and charges only its <code>failureCost</code>.</p>
<p>In <code>lib/quasi-perfect/linear-arithmetic.ts</code> (lines 586 to 681), <code>verifyLinearEntailment(target, hypotheses, options)</code> takes the target <code>ASTNode</code>, the active hypothesis array from the local context (following the interactive tactic model in <a href="https://lean-lang.org/theorem_proving_in_lean4/tactics.html">Theorem Proving in Lean 4, Chapter 5 (Tactics)</a>), and a small options record:</p>

<pre><code class="language-ts">// lib/quasi-perfect/linear-arithmetic.ts (lines 7-38)
export interface LinearArithmeticOptions {
  integerMode: boolean;
  allowOpaqueFunctions: boolean;
  maxConstraints?: number;
}

export type LinearEntailmentFailureReason =
  "non_relational" | "nonlinear" | "not_entailed" | "limit_exceeded";

export interface LinearEntailmentResult {
  entailed: boolean;
  reason?: LinearEntailmentFailureReason;
}</code></pre>

<p>That single entry point serves both tactics with two boolean switches. In <code>lib/quasi-perfect/tactics.ts</code>, <code>omega</code> calls <code>verifyLinearEntailment</code> with <code>integerMode: true</code> and <code>allowOpaqueFunctions: false</code> (lines 686 to 689), matching Presburger integer arithmetic as implemented by Lean 4's <a href="https://leanprover-community.github.io/mathlib4_docs/Lean/Elab/Tactic/Omega.html"><code>Lean.Elab.Tactic.Omega</code></a> and documented in <a href="https://lean-lang.org/doc/reference/latest/Tactic-Proofs/Tactic-Reference/#omega">The Lean Language Reference (<code>omega</code>)</a>. Meanwhile, <code>linarith</code> calls the exact same verifier with <code>integerMode: false</code> and <code>allowOpaqueFunctions: true</code> (lines 743 to 746), matching the linear combination model of <a href="https://leanprover-community.github.io/mathlib4_docs/Mathlib/Tactic/Linarith.html"><code>Mathlib.Tactic.Linarith</code></a> over rational or real orderings where unrecognized function applications act as opaque linear atoms.</p>

<h2>2. Exact BigInt AST lowering in parseLinearExpr</h2>
<p>Before running any elimination, the engine lowers each side of a relational goal or hypothesis from an arbitrary <code>ASTNode</code> into a canonical affine form: a <code>Map&lt;string, bigint&gt;</code> of non-zero atom coefficients plus a <code>bigint</code> constant term. Using <code>BigInt</code> everywhere avoids IEEE 754 rounding and 53-bit integer overflow when successive elimination steps multiply coefficients by least common multiples.</p>
<p><code>parseLinearExpr</code> (lines 142 to 256) performs that lowering recursively with three defensive guards right at the top of the function:</p>

<pre><code class="language-ts">// lib/quasi-perfect/linear-arithmetic.ts (lines 53-58, 142-180)
const ZERO = BigInt(0);
const ONE = BigInt(1);
const NEG_ONE = BigInt(-1);
const DEFAULT_MAX_CONSTRAINTS = 256;
const MAX_CONSTANT_EXPONENT = BigInt(64);
const MAX_AST_DEPTH = 128;

function parseLinearExpr(
  node: ASTNode,
  options: LinearArithmeticOptions,
  visited: Set&lt;ASTNode&gt;,
  depth: number
): LinearExpr | null {
  if (depth &gt; MAX_AST_DEPTH || visited.has(node)) {
    return null;
  }
  visited.add(node);

  try {
    switch (node.type) {
      case "Constant": {
        const value = parseBigIntConstant(node.value);
        if (value === null) return null;
        return { coeffs: new Map&lt;string, bigint&gt;(), constant: value };
      }

      case "Variable": {
        const name = String(node.value).trim();
        if (!name) return null;
        return {
          coeffs: new Map&lt;string, bigint&gt;([[\`var:\${name}\`, ONE]]),
          constant: ZERO,
        };
      }

      case "Function": {
        if (!options.allowOpaqueFunctions) {
          return null;
        }
        const canonical = renderASTString(node).trim();
        if (!canonical) return null;
        return {
          coeffs: new Map&lt;string, bigint&gt;([[\`fn:\${canonical}\`, ONE]]),
          constant: ZERO,
        };
      }</code></pre>

<p>A few small details in that lowering step prevent real bugs:</p>
<ul>
  <li>Cycle and depth guarding: <code>visited.add(node)</code> on entry and <code>visited.delete(node)</code> in the <code>finally</code> block catch cyclic graphs without rejecting shared DAG subtrees, while <code>depth &gt; MAX_AST_DEPTH</code> (128) stops pathological trees from blowing the browser call stack.</li>
  <li>Namespaced atom keys: variables get the prefix <code>var:</code> and opaque functions get <code>fn:</code> keyed by <code>renderASTString(node).trim()</code>, so a variable and a rendered function call can never collide in the coefficient map.</li>
  <li>Strict linearity on operators (lines 182 to 248): unary <code>+</code> and <code>-</code> and binary <code>+</code> and <code>-</code> combine maps directly via <code>addLinearExpr</code>, deleting any key whose coefficient cancels to <code>ZERO</code>. Multiplication (<code>*</code> or <code>×</code>) succeeds only when at least one side has <code>coeffs.size === 0</code>, turning it into scalar scaling via <code>scaleLinearExpr</code>. Multiplying two non-constant expressions like <code>y * y</code> or <code>(a + b) ^ 2</code> returns <code>null</code>.</li>
  <li>Bounded constant folding: exponentiation (<code>^</code>) is allowed only when both operands are constants with <code>0n &lt;= right.constant &lt;= MAX_CONSTANT_EXPONENT</code> (<code>64n</code>), evaluated by binary exponentiation in <code>powBigInt</code> so a player cannot hang the tab with <code>2 ^ 10000000</code>. Division (<code>/</code> or <code>÷</code>) is allowed only on constants when <code>right.constant !== ZERO</code> and <code>left.constant % right.constant === ZERO</code>, refusing non-exact integer division instead of silently truncating remainders.</li>
</ul>
<p>The <code>allowOpaqueFunctions</code> flag is what makes Level 16's banned-<code>rw</code> variant work cleanly. Given hypothesis <code>σ(n) = 2 * n + 1</code> and goal <code>σ(n) &gt; 2 * n</code>, <code>linarith</code> lowers <code>σ(n)</code> to the opaque atom <code>fn:σ(n)</code>, eliminates it against <code>2 * n + 1</code>, and closes the goal. Under <code>omega</code>, <code>allowOpaqueFunctions</code> is <code>false</code>, so the same <code>Function</code> node returns <code>null</code> and surfaces the <code>nonlinear</code> diagnostic.</p>

<h2>3. Refutation and constraint normalization</h2>
<p>Every internal constraint represents an inequality of the form <code>E + k &lt;= 0</code> (when <code>strict</code> is <code>false</code>) or <code>E + k &lt; 0</code> (when <code>strict</code> is <code>true</code>), where <code>E</code> is the linear combination in <code>coeffs</code> and <code>k</code> is <code>constant</code>. To prove a goal <code>G</code> from hypotheses <code>H</code>, the verifier adds the negation of <code>G</code> to the constraints extracted from <code>H</code> and checks whether the combined system is unsatisfiable.</p>
<p>In <code>verifyLinearEntailment</code> (lines 620 to 678), each target relation maps to its exact logical negation:</p>
<ul>
  <li><code>lhs &lt;= rhs</code> negates to <code>rhs - lhs &lt; 0</code> (strict).</li>
  <li><code>lhs &gt;= rhs</code> negates to <code>lhs - rhs &lt; 0</code> (strict).</li>
  <li><code>lhs &lt; rhs</code> negates to <code>rhs - lhs &lt;= 0</code> (non-strict).</li>
  <li><code>lhs &gt; rhs</code> negates to <code>lhs - rhs &lt;= 0</code> (non-strict).</li>
  <li><code>lhs != rhs</code> negates to <code>lhs = rhs</code>, encoded as both <code>lhs - rhs &lt;= 0</code> and <code>rhs - lhs &lt;= 0</code>.</li>
  <li><code>lhs = rhs</code> cannot be negated into a single convex conjunction, because <code>lhs != rhs</code> is a disjunction (<code>lhs &lt; rhs</code> or <code>rhs &lt; lhs</code>). Instead, lines 620 to 635 run two refutation checks in sequence: first proving <code>lhs &lt;= rhs</code> (by refuting <code>rhs - lhs &lt; 0</code>) and then proving <code>rhs &lt;= lhs</code> (by refuting <code>lhs - rhs &lt; 0</code>). A one-sided hypothesis like <code>a &lt;= b</code> passes the first check and fails the second, so it never falsely entails <code>a = b</code>.</li>
</ul>
<p>On the hypothesis side, <code>parseHypothesisConstraints</code> (lines 333 to 387) recursively flattens <code>Conjunction</code> nodes and converts <code>=</code>, <code>&lt;=</code>, <code>&gt;=</code>, <code>&lt;</code>, and <code>&gt;</code> into normalized constraints. Any hypothesis that is quantified (like <code>forall k, k + 0 = k</code>), propositional (<code>P → Q</code>), non-linear (<code>z * z = 4</code>), or non-convex (<code>≠</code>, noted at line 383) is quietly skipped. Dropping a hypothesis only weakens the context, so skipping non-linear context formulas preserves refutation soundness while letting linear subsets still close the goal.</p>
<p>Once a raw constraint is constructed, <code>normalizeConstraint</code> (lines 258 to 302) applies the mode-specific tightening that separates integer arithmetic from rational arithmetic:</p>

<pre><code class="language-ts">// lib/quasi-perfect/linear-arithmetic.ts (lines 75-80, 258-302)
function ceilDivBigInt(numerator: bigint, denominator: bigint): bigint {
  if (numerator &gt;= ZERO) {
    return (numerator + denominator - ONE) / denominator;
  }
  return numerator / denominator;
}

function normalizeConstraint(
  raw: LinearConstraint,
  integerMode: boolean
): LinearConstraint {
  const coeffs = new Map&lt;string, bigint&gt;();
  let g = ZERO;

  for (const [key, val] of raw.coeffs.entries()) {
    if (val !== ZERO) {
      coeffs.set(key, val);
      g = g === ZERO ? absBigInt(val) : gcdBigInt(g, val);
    }
  }

  let constant = raw.constant;
  let strict = raw.strict;

  if (integerMode &amp;&amp; strict) {
    constant += ONE;
    strict = false;
  }

  if (coeffs.size === 0) {
    return { coeffs, constant, strict };
  }

  if (integerMode) {
    if (g &gt; ONE) {
      for (const [key, val] of coeffs.entries()) {
        coeffs.set(key, val / g);
      }
      constant = ceilDivBigInt(constant, g);
    }
  } else {
    const fullGcd = constant === ZERO ? g : gcdBigInt(g, constant);
    if (fullGcd &gt; ONE) {
      for (const [key, val] of coeffs.entries()) {
        coeffs.set(key, val / fullGcd);
      }
      constant = constant / fullGcd;
    }
  }

  return { coeffs, constant, strict };
}</code></pre>

<p>Watch what happens in both modes. When <code>integerMode</code> is <code>true</code> (<code>omega</code>), a strict inequality <code>a &lt; b</code> (stored as <code>a - b &lt; 0</code>) tightens immediately to <code>a - b + 1 &lt;= 0</code>, and any common factor <code>g &gt; 1</code> across the variable coefficients divides the coefficients by <code>g</code> while replacing <code>constant</code> with <code>ceilDivBigInt(constant, g)</code>. For example, <code>2x + 1 &lt;= 0</code> over integers implies <code>2x &lt;= -1</code>, so dividing by <code>2</code> with ceiling rounds <code>ceil(1 / 2)</code> up to <code>1</code>, giving <code>x + 1 &lt;= 0</code>. Over rationals (<code>integerMode: false</code> in <code>linarith</code>), <code>2x + 1 &lt;= 0</code> allows <code>x = -1/2</code>, so <code>linarith</code> divides only by <code>gcd(g, constant)</code> and leaves strict flags intact.</p>
<p>That difference shows up directly on the classic integer sandwich: hypotheses <code>0 &lt; x</code> and <code>x &lt; 2</code> with goal <code>x = 1</code>. Under <code>omega</code>, strict tightening turns the hypotheses into <code>-x + 1 &lt;= 0</code> and <code>x - 1 &lt;= 0</code>, which forces <code>x = 1</code>. Under <code>linarith</code>, the strict inequalities stay strict, <code>x = 1.5</code> remains a valid rational witness, and the goal is rejected.</p>

<h2>4. Bounded Fourier-Motzkin elimination</h2>
<p>With all hypotheses and the negated goal normalized into a flat array of constraints, <code>checkUnsatisfiable</code> (lines 493 to 557) runs Fourier-Motzkin variable elimination. At each step, it picks one variable <code>pivot</code>, partitions constraints into those with a positive coefficient on <code>pivot</code> (<code>pos</code>), a negative coefficient (<code>neg</code>), and zero coefficient (<code>rest</code>), and pairs every constraint in <code>pos</code> with every constraint in <code>neg</code> to cancel <code>pivot</code>.</p>
<p>Naive Fourier-Motzkin blows up doubly exponentially in the worst case because each step replaces <code>pos.length + neg.length</code> constraints with up to <code>pos.length * neg.length</code> new ones. Three engineering mechanisms keep the browser loop fast and bounded:</p>
<ul>
  <li>Bound deduplication in <code>deduplicateConstraints</code> (lines 396 to 428): every constraint is hashed by its sorted coefficient signature (<code>constraintSignature</code>). Any constant contradiction (<code>k &gt; 0</code> for non-strict or <code>k &gt;= 0</code> for strict) short-circuits immediately to <code>"unsat"</code>, constant tautologies are dropped, and parallel inequalities with identical variable coefficients keep only the single tightest constant (larger <code>k</code>, or strict at equal <code>k</code>).</li>
  <li>Minimum-fill pivot selection in <code>selectPivotVariable</code> (lines 430 to 457): instead of eliminating variables in insertion order, the solver counts positive and negative occurrences of each remaining atom and picks the variable minimizing the net constraint growth score <code>pos * neg - (pos + neg)</code>. Variables that appear with only one sign have score <code>-(pos + neg)</code> and disappear immediately with zero new pairs.</li>
  <li>Exact LCM combination in <code>combineConstraints</code> (lines 459 to 491) plus a hard cap at <code>DEFAULT_MAX_CONSTRAINTS = 256</code>: pairing <code>cPos * pivot + ...</code> and <code>-cNeg * pivot + ...</code> multiplies by <code>cNeg / gcd(cPos, cNeg)</code> and <code>cPos / gcd(cPos, cNeg)</code> to keep <code>BigInt</code> coefficients as small as possible, propagates <code>strict = posConstraint.strict || negConstraint.strict</code>, and re-normalizes every derived constraint.</li>
</ul>

<pre><code class="language-ts">// lib/quasi-perfect/linear-arithmetic.ts (lines 529-554)
const nextConstraints: LinearConstraint[] = [...rest];

for (const p of pos) {
  for (const n of neg) {
    const combined = combineConstraints(p, n, pivot, options.integerMode);
    if (isContradiction(combined)) {
      return "unsat";
    }
    if (!isTautology(combined)) {
      nextConstraints.push(combined);
      if (nextConstraints.length &gt; maxConstraints) {
        return "limit_exceeded";
      }
    }
  }
}

const dedup = deduplicateConstraints(nextConstraints);
if (dedup.status === "unsat") {
  return "unsat";
}
current = dedup.constraints;
if (current.length &gt; maxConstraints) {
  return "limit_exceeded";
}</code></pre>

<p>Checking <code>isContradiction(combined)</code> inside the inner loop means easy refutations finish as soon as the first contradictory pair appears, while checking <code>nextConstraints.length &gt; maxConstraints</code> stops runaway blowups at 256 active constraints before the main thread can stall. When all variables are eliminated without hitting a contradiction, the loop returns <code>"sat"</code>, which <code>checkEntailsConstraints</code> maps to <code>{ entailed: false, reason: "not_entailed" }</code>.</p>

<h2>5. Tactic integration and the regression suite</h2>
<p>In <code>lib/quasi-perfect/tactics.ts</code> (lines 672 to 783), both <code>omega</code> and <code>linarith</code> translate the four <code>LinearEntailmentFailureReason</code> values into distinct player-facing diagnostics while charging <code>failureCost</code> (1 GB) on failure and <code>baseRamCost</code> (10 GB for <code>omega</code>, 8 GB for <code>linarith</code>) on success:</p>

<table>
  <thead>
    <tr>
      <th><code>LinearEntailmentFailureReason</code></th>
      <th><code>omega</code> message (<code>integerMode: true</code>)</th>
      <th><code>linarith</code> message (<code>integerMode: false</code>)</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>non_relational</code></td>
      <td><code>error: tactic 'omega' failed: target must be a linear equality or inequality.</code></td>
      <td><code>error: tactic 'linarith' failed: target must be a linear equality or inequality.</code></td>
    </tr>
    <tr>
      <td><code>nonlinear</code></td>
      <td><code>error: omega cannot evaluate non-linear arithmetic or function terms (e.g. x * x or σ(n)). Presburger arithmetic is strictly linear.</code></td>
      <td><code>error: tactic 'linarith' failed: target contains non-linear arithmetic.</code></td>
    </tr>
    <tr>
      <td><code>limit_exceeded</code></td>
      <td><code>error: tactic 'omega' failed: linear arithmetic system exceeded solver constraint limit.</code></td>
      <td><code>error: tactic 'linarith' failed: linear arithmetic system exceeded solver constraint limit.</code></td>
    </tr>
    <tr>
      <td><code>not_entailed</code></td>
      <td><code>error: tactic 'omega' failed: goal is not entailed by active linear integer hypotheses.</code></td>
      <td><code>error: tactic 'linarith' failed: goal is not entailed by active linear hypotheses.</code></td>
    </tr>
  </tbody>
</table>

<p>Ten dedicated regression tests in <code>__tests__/quasi-perfect-engine.test.ts</code> (lines 1122 to 1339, inside a 50-test suite alongside the 165 campaign level and variant replay tests in <code>__tests__/quasi-puzzler-gold-reachable.test.ts</code>) pin down the contract across every edge case:</p>
<ul>
  <li>False goals (<code>0 = 1</code>, <code>x = x + 1</code>, and <code>x &lt;= y</code> with no hypotheses) fail with <code>not entailed</code> in both tactics.</li>
  <li>Non-linear goals (<code>y * y = y</code>, <code>(a + b)^2 = a^2 + 2 * a * b + b^2</code>, <code>x ^ y = 1</code>) and propositional or conjunctive goals (<code>P -&gt; P</code>, <code>x &lt;= x + 1 /\ y &lt;= y + 1</code>) return the exact <code>non-linear</code> or <code>equality or inequality</code> diagnostic.</li>
  <li>The <code>binomial</code> and <code>tautology</code> Sandbox presets are explicitly rejected by both <code>omega</code> and <code>linarith</code>.</li>
  <li>Valid linear goals (<code>x &lt;= x + 1</code> and equality transitivity <code>a = b, b = c |- a = c</code>) succeed, while one-sided <code>a &lt;= b</code> does not entail <code>a = b</code>.</li>
  <li>Opaque function atoms (<code>σ(n) = 2 * n + 1 |- σ(n) &gt; 2 * n</code>) succeed in <code>linarith</code> and fail as <code>non-linear</code> in <code>omega</code>.</li>
  <li>Integer strict tightening closes <code>0 &lt; x, x &lt; 2 |- x = 1</code> and <code>x &lt; y |- x + 1 &lt;= y</code> in <code>omega</code>, while <code>linarith</code> rejects <code>0 &lt; x, x &lt; 2 |- x = 1</code>.</li>
  <li>Non-linear, quantified, and propositional hypotheses in context are ignored when a linear subset (<code>a &lt;= b</code> and <code>b &lt;= c</code>) entails <code>a &lt;= c</code>.</li>
  <li>A 5-variable system with 34 inequalities where every variable appears 17 times positively and 17 times negatively forces any pivot to generate <code>17 * 17 = 289</code> constraints, tripping the 256-constraint cap cleanly and returning <code>limit_exceeded</code>.</li>
  <li>A hand-constructed cyclic <code>ASTNode</code> whose child points back to itself terminates immediately and returns <code>{ entailed: false, reason: "nonlinear" }</code>.</li>
</ul>
<p>When PR #4571 merged, the full Vitest run passed across 37 test files and 550 tests without breaking a single one of the 165 campaign level and variant proofs.</p>

<h2>6. Honest trade-offs compared to Lean 4 kernels</h2>
<p>Replacing string heuristics with exact <code>BigInt</code> Fourier-Motzkin closes the glaring soundness bug from post 80, and it still sits well short of Lean 4's real <code>omega</code> and <code>linarith</code> tactics. Three theoretical and architectural boundaries remain:</p>
<ul>
  <li>Sound for refutation, incomplete for general Presburger arithmetic: Fourier-Motzkin with integer strict tightening and GCD ceiling division is sound whenever it derives a contradiction, yet it does not compute William Pugh's dark and gray shadows or split integer cases. A system with no integer solution inside a thin rational polytope (the classic dark-shadow case, or multi-variable divisibility constraints) can return <code>not_entailed</code> even though Lean 4's <code>omega</code> closes it.</li>
  <li>Bounded latency over completeness: capping elimination at <code>DEFAULT_MAX_CONSTRAINTS = 256</code> guarantees that a user typing a dense system into the Sandbox never freezes the browser tab. The trade-off is that valid entailments requiring more than 256 intermediate inequalities abort safely with <code>limit_exceeded</code> instead of running to completion.</li>
  <li>Boolean verdict instead of a kernel-checked proof term: in Lean 4, both <code>omega</code> and <code>linarith</code> synthesize proof terms (Farkas certificates or Presburger refutation derivations) that the small dependent type kernel independently re-checks. Here, <code>verifyLinearEntailment</code> still returns a boolean <code>entailed</code> flag and a Lean script line, meaning our trust rests on the 681 lines of <code>linear-arithmetic.ts</code> and its regression suite rather than a separate proof checker.</li>
</ul>
<p>For an interactive browser prover with zero runtime dependencies and sub-5 ms tactic evaluation, that trade-off is the right one. Every accepted <code>omega</code> or <code>linarith</code> step now corresponds to a genuine exact-arithmetic refutation, every rejected step explains why it failed, and the worst-case runtime stays bounded. You can test both tactics on custom formulas and the 30-level campaign right now in <a href="/arcade/quasi-puzzler">/arcade/quasi-puzzler</a>.</p>
`.trim(),
};
