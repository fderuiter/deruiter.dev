import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-80",
  slug: "building-a-browser-ast-tactic-engine-in-pure-typescript",
  title: "Building a browser AST tactic engine in pure TypeScript",
  dek: "How I built a zero-dependency theorem-proving engine in TypeScript covering a Pratt parser, asymmetric Nat definitional reduction, polynomial ring normalization, Lean 4 export, RAM economics, and CI reachability replays.",
  pillar: "formal-verification",
  tags: "formal-verification, typescript, ast, pratt-parser, theorem-proving, lean4, mathlib, compilers, static-analysis, game-engineering",
  published: true,
  reading_time_minutes: 12,
  hero_image_url: null,
  created_at: new Date("2026-12-22T18:00:00.000Z"),
  updated_at: new Date("2026-12-22T18:00:00.000Z"),
  body: `
<p>Running an interactive proof assistant inside a web page hits an infrastructure wall almost immediately. A real dependent type kernel such as Lean 4 needs either a WebAssembly runtime exceeding 50 MB on the client or a remote language server running behind serverless functions with cold starts and network round trips. If a reader on a phone taps a tactic card on a syntax tree and waits two seconds for a container to wake up, the feedback loop is dead.</p>
<p>When I designed the formal methods engine in <code>lib/quasi-perfect/</code>, I wrote down that constraint in <code>adr/0002-formal-methods-game-ast-engine.md</code>. The decision was to build a pure TypeScript AST transformation and tactic evaluation engine with zero external runtime dependencies. Every tactic step evaluates synchronously in under 5 ms in the browser, carries no theorem prover binaries or KaTeX runtime in the bundle, and enforces deterministic resource accounting on every click or keypress.</p>
<p>On <code>main</code>, that engine has grown to 13 TypeScript modules implementing 21 tactics across 30 campaign levels and 40 Vitest test suites. Building a small syntactic engine that stays faithful to real proof assistant semantics is harder than it looks, because every shortcut you take in reduction, substitution, or level design shows up as a broken proof or a misleading error message. In this post, I walk through the seven subsystems that hold the engine together and the honest limits that separate a browser tactic engine from a full dependent type kernel.</p>

<h2>Pratt parsing with 1-based column carets and binder awareness</h2>
<p>Players and sandbox authors type formulas as plain text, mixing ASCII spellings like <code>forall n, n + 0 = n</code> or <code>a -&gt; b /\ c</code> with Unicode symbols like <code>∀</code>, <code>∃</code>, <code>→</code>, <code>∧</code>, <code>∨</code>, <code>≤</code>, <code>≥</code>, and <code>≠</code>. The compiler in <code>lib/quasi-perfect/compiler.ts</code> turns that text into an <code>ASTNode</code> tree in two phases: <code>tokenizeFormula</code> (lines 54 to 170) and <code>parseFormula</code> (lines 310 to 513).</p>
<p>Every token records its 1-based source column so syntax failures point to the exact character that broke the parse. <code>ParseError</code> (lines 3 to 25) formats a diagnostic message with a caret line underneath the raw input string:</p>

<pre><code class="language-ts">// lib/quasi-perfect/compiler.ts (lines 3-25)
export class ParseError extends Error {
  column: number;
  line: number;
  formattedMessage: string;

  constructor(
    message: string,
    column: number,
    line: number = 1,
    input?: string
  ) {
    let formatted = \`Syntax error at column \${column}: \${message}\`;
    if (input) {
      const pointer = " ".repeat(Math.max(0, column - 1)) + "^";
      formatted += \`\\n\${input}\\n\${pointer}\`;
    }
    super(formatted);
    this.name = "ParseError";
    this.column = column;
    this.line = line;
    this.formattedMessage = formatted;
  }
}</code></pre>

<p>In <code>tokenizeFormula</code>, ASCII keywords <code>forall</code> and <code>exists</code> normalize immediately into <code>OPERATOR</code> tokens with values <code>∀</code> and <code>∃</code>, while two-character operators (<code>-&gt;</code>, <code>!=</code>, <code>&lt;=</code>, <code>&gt;=</code>, <code>/\</code>, <code>\/</code>) are matched before single-character operators. Any unrecognized character throws a <code>ParseError</code> carrying its column index.</p>
<p>Parsing uses a Pratt loop driven by the <code>BINARY_OPERATORS</code> table (lines 179 to 306). Each entry declares a numeric precedence, associativity, target <code>NodeType</code>, and canonical display symbol:</p>

<table>
  <thead>
    <tr>
      <th>Precedence</th>
      <th>Operators</th>
      <th>Associativity</th>
      <th>AST <code>NodeType</code></th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>10</td>
      <td><code>-&gt;</code>, <code>→</code></td>
      <td>right</td>
      <td><code>Implication</code></td>
    </tr>
    <tr>
      <td>20</td>
      <td><code>\/</code>, <code>∨</code></td>
      <td>left</td>
      <td><code>Disjunction</code></td>
    </tr>
    <tr>
      <td>30</td>
      <td><code>/\</code>, <code>∧</code></td>
      <td>left</td>
      <td><code>Conjunction</code></td>
    </tr>
    <tr>
      <td>40</td>
      <td><code>=</code>, <code>!=</code>, <code>≠</code>, <code>&lt;=</code>, <code>≤</code>, <code>&gt;=</code>, <code>≥</code>, <code>&lt;</code>, <code>&gt;</code></td>
      <td>left</td>
      <td><code>Equality</code> or <code>Inequality</code></td>
    </tr>
    <tr>
      <td>50</td>
      <td><code>+</code>, <code>-</code></td>
      <td>left</td>
      <td><code>Operator</code></td>
    </tr>
    <tr>
      <td>60</td>
      <td><code>*</code>, <code>/</code>, <code>×</code></td>
      <td>left</td>
      <td><code>Operator</code></td>
    </tr>
    <tr>
      <td>70</td>
      <td><code>^</code></td>
      <td>right</td>
      <td><code>Operator</code></td>
    </tr>
    <tr>
      <td>80</td>
      <td>prefix <code>~</code>, <code>¬</code>, <code>!</code>, <code>-</code>, <code>+</code></td>
      <td>prefix</td>
      <td><code>Negation</code> or <code>Operator</code></td>
    </tr>
  </tbody>
</table>

<p>Inside <code>parseExpression(minPrecedence)</code>, right-associative operators like implication (<code>a → b → c</code>) and exponentiation (<code>a ^ b ^ c</code>) recurse with <code>opDef.precedence</code>, while left-associative operators recurse with <code>opDef.precedence + 1</code>. Quantifiers (<code>∀ x y, body</code>) collect one or more identifier names, require a comma, parse the body at precedence 0 so the scope extends as far right as possible, and wrap the body in nested <code>Forall</code> or <code>Exists</code> nodes in reverse binder order.</p>
<p>Adding quantifiers exposed a subtle bug in hypothesis lists. Users can separate multiple hypotheses with newlines, semicolons, or commas, as in <code>h1: a = b, h2: b = c</code>. If a hypothesis contains a quantifier like <code>add_zero: ∀ n, n + 0 = n</code>, a naive comma splitter cuts the hypothesis in half right after <code>n</code>. In <code>parseHypotheses</code> (lines 537 to 596), the scanner tracks both <code>parenDepth</code> and <code>openBinders</code>. Every <code>∀</code>, <code>∃</code>, <code>forall</code>, or <code>exists</code> increments <code>openBinders</code>, and the next top-level comma consumes one binder and stays inside the current hypothesis string instead of starting a new item. Newlines and semicolons reset <code>openBinders</code> to zero so a malformed line cannot poison the hypotheses that follow.</p>

<h2>Asymmetric Nat definitional reduction and honest rfl</h2>
<p>One of the easiest traps when simulating a proof assistant is making <code>rfl</code> too smart. If your reflexivity tactic silently normalizes both sides with algebraic simplification, beginners learn the wrong mental model of definitional equality. In <a href="https://lean-lang.org/theorem_proving_in_lean4/inductive_types.html">Theorem Proving in Lean 4, Chapter 7 (Inductive Types)</a>, <code>Nat.add</code> is defined by structural recursion on its second argument: <code>m + 0</code> reduces definitionally to <code>m</code>, so <code>add_zero</code> holds by <code>rfl</code>, whereas <code>0 + n = n</code> does not reduce on an open variable <code>n</code> and requires induction or a lemma.</p>
<p>In <code>lib/quasi-perfect/tactics.ts</code> (lines 30 to 40), <code>reduceByDefinition</code> mirrors that exact asymmetry:</p>

<pre><code class="language-ts">// lib/quasi-perfect/tactics.ts (lines 30-40)
function reduceByDefinition(node: ASTNode): ASTNode {
  if (!node.children || node.children.length === 0) return node;
  const children = node.children.map(reduceByDefinition);
  if (node.type === "Operator" && children.length === 2) {
    const [lhs, rhs] = children;
    const rhsIsZero = rhs.type === "Constant" && Number(rhs.value) === 0;
    if (rhsIsZero && node.value === "+") return lhs;
    if (rhsIsZero && (node.value === "*" || node.value === "×")) return rhs;
  }
  return { ...node, children };
}</code></pre>

<p>Only a zero constant on the right side unfolds: <code>e + 0</code> becomes <code>e</code>, and <code>e * 0</code> becomes <code>0</code>. Meanwhile <code>0 + e</code> stays untouched, so a player facing <code>0 + n = n</code> cannot close it with <code>rfl</code> alone.</p>
<p>Closed numerals behave differently. As documented in <a href="https://lean-lang.org/doc/reference/latest/Basic-Types/Natural-Numbers/">The Lean Language Reference, Section 21.1 (Natural Numbers)</a>, Lean overrides closed natural number literal operations in the kernel with arbitrary-precision evaluation so concrete arithmetic like <code>3 + 7 = 10</code> closes by computation rather than unfolding unary successors. <code>tacticDefs.rfl</code> (lines 71 to 139) separates those two paths explicitly:</p>

<pre><code class="language-ts">// lib/quasi-perfect/tactics.ts (lines 96-138)
const [left, right] = nodeToTest.children;
const leftValue = evaluateArithmetic(left);
const rightValue = evaluateArithmetic(right);
const closedEqual =
  leftValue !== null && rightValue !== null && leftValue === rightValue;
if (
  closedEqual ||
  areNodesEqual(reduceByDefinition(left), reduceByDefinition(right))
) {
  const trueNode: ASTNode = {
    id: \`qed-\${Date.now()}\`,
    type: "Boolean",
    value: true,
  };
  const newAST = replaceNode(globalAST, nodeToTest.id, trueNode);
  return {
    success: true,
    newAST,
    ramConsumed: tacticDefs.rfl.baseRamCost,
    leanProofStep: "rfl",
    message: "tactic 'rfl' succeeded: equality proven by reflexivity.",
    isProofComplete: newAST.type === "Boolean" && newAST.value === true,
  };
}

if (leftValue !== null && rightValue !== null) {
  return {
    success: false,
    ramConsumed: tacticDefs.rfl.failureCost,
    message: \`error: 'rfl' failed: \${renderASTString(left)} evaluates to \${leftValue}, not \${rightValue}.\`,
  };
}</code></pre>

<p>Splitting the failure branch gives much better diagnostics too. When both sides are closed numerals that disagree, the engine reports the evaluated result instead of printing a cryptic structural type mismatch.</p>
<p>Tactics that consult hypotheses, such as <code>rw</code>, <code>apply</code>, and <code>exact</code> (following the interactive workflow described in <a href="https://lean-lang.org/theorem_proving_in_lean4/tactics.html">Theorem Proving in Lean 4, Chapter 5 (Tactics)</a>), share <code>resolveHypothesis</code> (lines 47 to 68). That helper reverses the hypothesis array so newly introduced local hypotheses shadow older ones in LIFO order. Tier 1 matches an explicit argument against <code>metadata.name</code> (case-insensitively) or node <code>id</code>, and Tier 2 falls back to a structural predicate when the player taps a tactic card without naming a specific hypothesis.</p>

<h2>Polynomial ring normalization and capture-aware pattern matching</h2>
<p>Algebraic identities like <code>(a + b) ^ 2 = a ^ 2 + 2 * a * b + b ^ 2</code> would take tedious chains of commutativity, associativity, and distributivity rewrites by hand. In Mathlib4, the <a href="https://leanprover-community.github.io/mathlib4_docs/Mathlib/Tactic/Ring/RingNF.html"><code>Mathlib.Tactic.Ring.RingNF</code></a> tactic handles commutative rings and semirings by rewriting expressions into a canonical polynomial normal form and checking whether both sides reduce to the same normal form.</p>
<p>In <code>lib/quasi-perfect/engine.ts</code> (lines 431 to 569), I implemented a compact version of that idea using a <code>MonomialMap</code> (<code>Record&lt;string, number&gt;</code>) that maps canonical sorted monomial keys like <code>"a^2*b"</code> to numeric coefficients, with the empty string <code>""</code> holding the constant term. <code>addPolynomials</code>, <code>subtractPolynomials</code>, and <code>multiplyPolynomials</code> delete any entry whose coefficient cancels to zero so two equivalent polynomials always carry the exact same key set:</p>

<pre><code class="language-ts">// lib/quasi-perfect/engine.ts (lines 505-569)
export function astToPolynomial(node: ASTNode): MonomialMap | null {
  if (node.type === "Constant") {
    const val = Number(node.value);
    if (isNaN(val)) return null;
    return val === 0 ? {} : { "": val };
  }

  if (node.type === "Variable") {
    return { [String(node.value)]: 1 };
  }

  if (node.type === "Operator" && node.children) {
    if (node.children.length === 1 && node.value === "-") {
      const inner = astToPolynomial(node.children[0]);
      return inner ? subtractPolynomials({}, inner) : null;
    }

    if (node.children.length === 2) {
      const left = astToPolynomial(node.children[0]);
      const right = astToPolynomial(node.children[1]);
      if (!left || !right) return null;

      switch (node.value) {
        case "+":
          return addPolynomials(left, right);
        case "-":
          return subtractPolynomials(left, right);
        case "*":
        case "×":
          return multiplyPolynomials(left, right);
        case "^": {
          const exponent = Number(node.children[1].value);
          if (Number.isInteger(exponent) && exponent &gt;= 0) {
            return powerPolynomial(left, exponent);
          }
          return null;
        }
        default:
          return null;
      }
    }
  }

  return null;
}

export function areRingEquivalent(a: ASTNode, b: ASTNode): boolean {
  const polyA = astToPolynomial(a);
  const polyB = astToPolynomial(b);
  if (!polyA || !polyB) return false;

  const keysA = Object.keys(polyA);
  const keysB = Object.keys(polyB);
  if (keysA.length !== keysB.length) return false;

  for (const k of keysA) {
    if (polyA[k] !== polyB[k]) return false;
  }
  return true;
}</code></pre>

<p>Whenever a node falls outside the commutative ring fragment (division, unknown function applications, or non-integer exponents), <code>astToPolynomial</code> returns <code>null</code> and <code>ring</code> refuses the goal cleanly instead of guessing.</p>
<p>Quantified lemmas in Act 2 require a second set of AST primitives in <code>lib/quasi-perfect/engine.ts</code> (lines 581 to 728). When rewriting a goal with a universally quantified lemma such as <code>∀ a b, a + b = b + a</code>, the engine strips leading universal binders with <code>stripForalls</code>, matches the equation side against the selected subterm using <code>matchPattern</code>, and constructs the replacement term with <code>instantiatePattern</code>:</p>

<pre><code class="language-ts">// lib/quasi-perfect/engine.ts (lines 614-643, 676-728)
export function substituteVariable(
  node: ASTNode,
  name: string,
  replacement: ASTNode
): ASTNode {
  if (node.type === "Variable" && node.value === name) {
    return freshCopy(replacement, "sub");
  }
  if (isQuantifier(node) && node.value === name) return node;
  if (!node.children || node.children.length === 0) return node;
  return {
    ...node,
    children: node.children.map((child) =&gt;
      substituteVariable(child, name, replacement)
    ),
  };
}

export function occursFree(node: ASTNode, name: string): boolean {
  if (node.type === "Variable") return node.value === name;
  if (isQuantifier(node) && node.value === name) return false;
  return (node.children ?? []).some((child) =&gt; occursFree(child, name));
}

export function matchPattern(
  pattern: ASTNode,
  term: ASTNode,
  patternVariables: ReadonlySet&lt;string&gt;,
  bindings: Map&lt;string, ASTNode&gt; = new Map()
): boolean {
  if (
    pattern.type === "Variable" &&
    patternVariables.has(String(pattern.value))
  ) {
    const name = String(pattern.value);
    const bound = bindings.get(name);
    if (bound) return areNodesEqual(bound, term);
    bindings.set(name, term);
    return true;
  }
  if (pattern.type !== term.type || pattern.value !== term.value) return false;
  const pc = pattern.children ?? [];
  const tc = term.children ?? [];
  if (pc.length !== tc.length) return false;
  return pc.every((child, i) =&gt;
    matchPattern(child, tc[i], patternVariables, bindings)
  );
}</code></pre>

<p>Three invariants keep these four functions from corrupting the proof board. First, both <code>substituteVariable</code> and <code>occursFree</code> stop descending when they hit a <code>Forall</code> or <code>Exists</code> binder with the same variable name, respecting lexical shadowing. Second, <code>matchPattern</code> checks <code>areNodesEqual(bound, term)</code> whenever a pattern variable appears more than once, so a pattern like <code>x + x</code> only matches identical subterms on both sides. Third, <code>instantiatePattern</code> substitutes all bound holes simultaneously in one pass while tracking a <code>shadowed</code> set, and wraps every inserted subtree in <code>freshCopy</code> so two occurrences of the same matched term never collide on React keys or AST node IDs when a player clicks one of them.</p>

<h2>Lean 4 proof script export and sandbox theorem persistence</h2>
<p>Every tactic execution returns a <code>leanProofStep</code> string so the UI can render a live Lean 4 proof script alongside the interactive AST. In <code>lib/quasi-perfect/engine.ts</code> (lines 734 to 776), <code>generateLeanProofScript</code> turns the executed step log into a readable theorem block:</p>

<pre><code class="language-ts">// lib/quasi-perfect/engine.ts (lines 734-776)
export const LEAN_OPEN_GOAL_MARKER =
  "  -- Goal open: apply a tactic to continue";

const INDUCTION_CASE_LABEL = /^(Base|Step) case:/;

export function generateLeanProofScript(
  level: PuzzlerLevelDef,
  steps: LeanProofStep[],
  isComplete: boolean
): string {
  const lines: string[] = [
    \`-- Theorem: \${level.title}\`,
    \`-- Chapter \${level.chapter}: \${level.chapterTitle}\`,
    \`theorem \${level.leanTheoremName} \${level.leanTypeSignature} := by\`,
  ];

  let openCase: string | undefined;
  for (const step of steps) {
    const label = step.subgoalLabel;
    if (label && INDUCTION_CASE_LABEL.test(label)) {
      lines.push(
        label === openCase ? \`    \${step.leanLine}\` : \`  · \${step.leanLine}\`
      );
      openCase = label;
    } else {
      lines.push(\`  \${step.leanLine}\`);
      openCase = undefined;
    }
  }
  lines.push(
    isComplete ? "  -- Q.E.D. Goal closed!" : LEAN_OPEN_GOAL_MARKER
  );

  return lines.join("\\n");
}</code></pre>

<p>Two details here prevent subtle regressions. When an <code>induction</code> tactic splits a goal into base and step subgoals, the first step in each branch emits a Lean 4 focus bullet (<code>·</code>) and subsequent steps inside the same branch indent four spaces under it. And when a proof is still unfinished, the script ends with the comment <code>LEAN_OPEN_GOAL_MARKER</code> rather than a placeholder <code>sorry</code> tactic. That keeps an in-progress proof distinct from a goal the player explicitly admitted with <code>sorry</code>.</p>
<p>Outside the 30-level campaign, <code>lib/quasi-perfect/sandbox.ts</code> (lines 25 to 497) provides a custom theorem workspace backed by <code>localStorage</code> and portable JSON files. It ships three ready-made <code>SANDBOX_PRESETS</code> (<code>binomial</code> for <code>(a + b)^2</code> with <code>ring</code>, <code>tautology</code> for <code>P → P</code> with <code>intro</code> and <code>exact</code>, and <code>decidable</code> for <code>3 + 7 = 10</code> with <code>norm_num</code>), each with gold and silver RAM budgets.</p>
<p>Custom theorems are capped at <code>MAX_CUSTOM_THEOREMS = 50</code> and validated before persistence. <code>saveCustomTheorem</code> (lines 350 to 383) runs both the goal and hypotheses through <code>parseFormulaWithError</code> and <code>parseHypotheses</code> so unparseable drafts never enter storage, then deduplicates on a composite key of trimmed formula plus NUL byte plus trimmed hypotheses. <code>exportCustomTheorems</code> (lines 406 to 421) writes versioned JSON without local IDs, and <code>importCustomTheorems</code> (lines 435 to 497) accepts either a versioned object or a bare array, assigns fresh IDs to every accepted entry, and skips malformed, duplicate, or over-cap entries with a per-entry warning string rather than failing the whole import.</p>

<h2>Deterministic RAM economics and shared Hacker Mode grading</h2>
<p>In a real proof assistant, choosing <code>simp</code> or <code>omega</code> over <code>rfl</code> or <code>rw</code> has a real compile-time cost. To make that trade-off legible without introducing wall-clock flakiness, every tactic declares a deterministic <code>baseRamCost</code> and <code>failureCost</code> in simulated gigabytes, and <code>lib/quasi-perfect/ram.ts</code> (lines 8 to 86) owns both the engine rules and the player-facing copy:</p>

<pre><code class="language-ts">// lib/quasi-perfect/ram.ts (lines 8-86)
export const EXHAUSTION_RULE =
  "At 0 GB the simulated tactic session stops and the level must be reset, in either mode. Every tactic, sorry included, stays locked until then.";

export function getTacticBlock(
  tactic: Pick&lt;TacticDef, "name" | "baseRamCost"&gt;,
  currentRam: number
): TacticBlock | null {
  if (!(currentRam &gt; 0)) {
    return {
      reason: "exhausted",
      message: \`Simulated RAM exhausted at 0 GB, so '\${tactic.name}' was refused. Reset the level to continue; every tactic, sorry included, is locked until then.\`,
    };
  }
  if (currentRam &lt; tactic.baseRamCost) {
    return {
      reason: "insufficient",
      message: \`FATAL ERROR: Insufficient RAM for tactic '\${tactic.name}'. Required: \${tactic.baseRamCost} GB, Available: \${currentRam.toFixed(1)} GB.\`,
    };
  }
  return null;
}

export const STORY_RAM_MULTIPLIER = 2;

export function getStartingRam(
  level: Pick&lt;PuzzlerLevelDef, "initialRam"&gt;,
  mode: GameMode
): number {
  return mode === "story"
    ? level.initialRam * STORY_RAM_MULTIPLIER
    : level.initialRam;
}

export function computeLevelStars(
  level: Pick&lt;
    PuzzlerLevelDef,
    "initialRam" | "goldRamTarget" | "silverRamTarget"
  &gt;,
  mode: GameMode,
  remainingRam: number,
  usedSorry: boolean
): number {
  if (usedSorry) return 0;
  const ramUsed = getStartingRam(level, mode) - remainingRam;
  const hackerEquivalentRemaining = level.initialRam - ramUsed;
  if (hackerEquivalentRemaining &gt;= level.goldRamTarget) return 3;
  if (hackerEquivalentRemaining &gt;= level.silverRamTarget) return 2;
  return 1;
}</code></pre>

<p>Two design choices keep the economy coherent. First, checking <code>!(currentRam &gt; 0)</code> before checking <code>baseRamCost</code> closes a subtle loophole: once a session hits 0 GB, even a 0 GB <code>sorry</code> card is refused until the level is reset, and the same <code>EXHAUSTION_RULE</code> string feeds the HUD, the Theory Briefing, and the manual so documentation and engine logic cannot drift apart. Second, <code>getStartingRam</code> doubles the budget in Story Mode (<code>STORY_RAM_MULTIPLIER = 2</code>), while <code>computeLevelStars</code> converts RAM spent back into <code>hackerEquivalentRemaining</code> before checking <code>goldRamTarget</code> and <code>silverRamTarget</code>. Story Mode gives players room to experiment without hitting 0 GB, while three-star mastery still requires the exact same RAM efficiency as Hacker Mode.</p>

<h2>Live-engine CI reachability testing across 30 levels and 12 banned variants</h2>
<p>Static level data rots quickly when you tune tactic costs or tighten reduction rules. Issue <code>#1939</code> proved that the hard way: levels 11 and 16 asked for more remaining RAM than their own hinted solutions could leave, making three stars impossible, and level 16's paper calculation assumed <code>simp</code> could close an inequality with <code>&gt;</code> even though the live <code>simp</code> implementation had no rule for <code>&gt;</code>.</p>
<p>To prevent paper-only proofs from ever merging again, <code>__tests__/quasi-puzzler-gold-reachable.test.ts</code> (lines 23 to 228) replays every campaign proof and every constrained variant directly through <code>tacticDefs</code>. The test suite defines <code>playPath</code> (lines 48 to 111), which mirrors the interactive board: for each tactic ID in a reference proof, it walks the active goal's AST nodes and hypothesis nodes in order, runs <code>tacticDefs[id].execute(node, goal.goal, goal.hypotheses, arg)</code>, takes the first succeeding target, accumulates <code>ramConsumed</code> and step counts, splices any <code>newSubGoals</code> from branching tactics like <code>induction</code> or <code>split</code>, and advances to the next open subgoal.</p>
<p>Using <code>playPath</code>, the suite enforces four invariants across all 30 entries in <code>LEVEL_REFERENCE_PROOFS</code> and <code>LEVEL_VARIANT_RULES</code> (<code>lib/quasi-perfect/variants.ts</code>, lines 63 to 185):</p>
<ul>
  <li>Every level from 1 to 30 has a reference proof composed exclusively of tactics offered in that level's hand, solves the goal honestly, and earns 3 stars in Hacker Mode via <code>computeLevelStars</code> with <code>silverRamTarget &lt; goldRamTarget</code>.</li>
  <li>Every level's step count matches <code>getLevelPar(level)</code> exactly, earning the Golfed badge via <code>isGolfedRun</code> while failing if one extra step is added or <code>sorry</code> is used.</li>
  <li>Every level's <code>tight-ram</code> variant sets <code>startingRam</code> at or below the gold RAM budget (<code>initialRam - goldRamTarget</code>) in both modes, leaving zero room for a failed tactic, and every <code>step-limit</code> variant caps the run at <code>getLevelPar(level)</code>.</li>
  <li>All 12 levels with a second valid proof route (levels 5, 12, 13, 14, 16, 19, 20, 25, 26, 27, 28, and 30) define a <code>banned</code> variant that removes a tactic actually used by the base reference proof and verifies an alternate honest proof through the live engine without that card in hand.</li>
</ul>
<p>When someone edits a tactic rule in <code>lib/quasi-perfect/tactics.ts</code> or adjusts a level's budget in <code>levels.ts</code>, this suite catches unreachable gold targets, broken hints, and invalid banned-tactic routes in milliseconds before a PR can merge.</p>

<h2>Honest trade-offs compared to a dependent type kernel</h2>
<p>A pure TypeScript AST engine buys sub-5 ms evaluation, tiny bundles, and offline reliability, and it pays for those wins with clear theoretical boundaries that you should weigh before using this architecture:</p>
<ul>
  <li>There is no dependent type checker or trusted kernel checking proof terms. Tactics like <code>ring</code>, <code>omega</code>, and <code>linarith</code> are trusted TypeScript procedures that return a boolean verdict and a Lean script line rather than emitting kernel-checkable proof objects. A bug in a tactic implementation can accept an invalid step until a unit test catches it.</li>
  <li><code>reduceByDefinition</code> models only <code>Nat</code> right-zero unfolding for addition and multiplication. Arbitrary recursive definitions, inductive type eliminators, and universe polymorphism are out of scope.</li>
  <li><code>astToPolynomial</code> stores coefficients in JavaScript IEEE 754 <code>number</code> values instead of arbitrary-precision <code>BigInt</code> rationals. That is plenty for small integer identities in a puzzle or teaching tool, and unsafe past <code>Number.MAX_SAFE_INTEGER</code> or with fractional coefficients.</li>
  <li><code>substituteVariable</code> respects quantifier shadowing, yet it does not perform alpha-renaming when a replacement term contains a free variable that matches an inner binder. For a general-purpose lambda calculus or first-order prover, you would add capture-avoiding alpha-conversion on top of <code>occursFree</code>.</li>
  <li>Exported <code>.lean</code> scripts are syntactically faithful snapshots of the tactics played on the board, though they are not compiled against a live Lean 4 toolchain in the browser.</li>
</ul>
<p>For production software verification, you still want a real kernel like Lean 4, Rocq, or Isabelle checking every step. For interactive pedagogy, deterministic browser tools, and instant feedback loops where a 50 MB WASM download would drive users away, a small syntactic AST engine grounded in primary proof-assistant semantics and guarded by live-engine replay tests gets remarkably far. If you want to see the parser, asymmetric <code>rfl</code>, ring normalizer, and RAM rules running together in a browser, you can try them live in <a href="/arcade/quasi-puzzler">/arcade/quasi-puzzler</a>.</p>
`,
};
