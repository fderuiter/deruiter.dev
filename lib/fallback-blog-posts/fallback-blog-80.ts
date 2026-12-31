import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-80",
  slug: "building-a-browser-ast-tactic-engine-in-pure-typescript",
  title: "Building a Browser AST Tactic Engine in Pure TypeScript",
  dek: "How to design a zero-dependency theorem-proving engine in TypeScript covering Pratt parsing, asymmetric natural-number reduction, polynomial ring normalization, Lean 4 proof export, deterministic RAM budgets, and live-engine CI reachability replays.",
  pillar: "formal-verification",
  tags: "formal-verification, typescript, ast, pratt-parser, theorem-proving, lean4, mathlib, compilers, static-analysis, game-engineering",
  published: true,
  reading_time_minutes: 11,
  hero_image_url: null,
  created_at: new Date("2026-12-22T18:00:00.000Z"),
  updated_at: new Date("2026-12-31T06:00:00.000Z"),
  body: `
<p>Interactive theorem proving in a web browser hits an infrastructure wall almost immediately: a full dependent type kernel such as Lean 4 needs either a WebAssembly runtime exceeding 50 MB on the client or a remote language server with cold starts and network round trips. A zero-dependency pure-TypeScript AST tactic engine trades kernel completeness for synchronous sub-5 ms evaluation, tiny bundles, and deterministic feedback loops while staying faithful to core proof-assistant semantics.</p>

<p>If a reader on a phone taps a tactic card on a syntax tree and waits two seconds for a remote container to wake up, the feedback loop is dead. When I designed the interactive formal-methods engine powering <a href="/arcade/quasi-puzzler">/arcade/quasi-puzzler</a>, I chose a strict browser-native constraint: zero external runtime dependencies, no theorem-prover binaries or math-typesetting runtimes in the bundle, synchronous tactic evaluation in under 5 ms, and deterministic resource accounting on every click or keypress.</p>

<p>That engine has grown to 21 tactics across 30 campaign levels backed by 40 automated test suites. Building a small syntactic engine that stays faithful to real proof-assistant semantics is harder than it looks, because every shortcut taken in reduction, substitution, or level design surfaces as a broken proof or a misleading error message. Alongside <a href="/blog/browser-proof-studio-ast-prover-countermodels-and-mobile-split">the browser proof studio architecture</a> and <a href="/blog/bigint-fourier-motzkin-linear-arithmetic-entailment-in-typescript">BigInt Fourier-Motzkin linear arithmetic entailment</a>, this post walks through the seven subsystems that hold the tactic engine together and the honest theoretical limits separating it from a full dependent type kernel.</p>

<h2>Pratt parsing with 1-based column carets and binder awareness</h2>

<p>Players and sandbox authors type formulas as plain text, mixing ASCII spellings (such as forall, exists, arrow implications, and slash-based conjunctions or disjunctions) with standard mathematical Unicode symbols. The formula compiler turns that text into an abstract syntax tree in two phases: tokenization and Pratt parsing.</p>

<p>Every token records its 1-based source column so syntax failures point to the exact character that broke the parse. When a parse fails, the error formatter prints the raw input line with a caret positioned directly underneath the offending column. During tokenization, ASCII quantifier keywords normalize immediately into canonical quantifier operator tokens, two-character operators are matched ahead of single-character operators, and any unrecognized character raises a syntax error carrying its column index.</p>

<p>Expression parsing uses a classic Pratt precedence-climbing loop driven by an 8-tier operator table declaring numeric precedence, associativity, target AST node kind, and canonical display symbol:</p>

<table>
  <thead>
    <tr>
      <th>Precedence</th>
      <th>Operators</th>
      <th>Associativity</th>
      <th>AST node kind</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>10</td>
      <td>Implication arrow</td>
      <td>Right</td>
      <td>Implication</td>
    </tr>
    <tr>
      <td>20</td>
      <td>Logical disjunction (OR)</td>
      <td>Left</td>
      <td>Disjunction</td>
    </tr>
    <tr>
      <td>30</td>
      <td>Logical conjunction (AND)</td>
      <td>Left</td>
      <td>Conjunction</td>
    </tr>
    <tr>
      <td>40</td>
      <td>Equality and inequalities (=, !=, &lt;=, &gt;=, &lt;, &gt;)</td>
      <td>Left</td>
      <td>Equality or Inequality</td>
    </tr>
    <tr>
      <td>50</td>
      <td>Addition and subtraction (+, -)</td>
      <td>Left</td>
      <td>Arithmetic Operator</td>
    </tr>
    <tr>
      <td>60</td>
      <td>Multiplication and division (*, /)</td>
      <td>Left</td>
      <td>Arithmetic Operator</td>
    </tr>
    <tr>
      <td>70</td>
      <td>Exponentiation (^)</td>
      <td>Right</td>
      <td>Arithmetic Operator</td>
    </tr>
    <tr>
      <td>80</td>
      <td>Prefix negation and unary signs</td>
      <td>Prefix</td>
      <td>Negation or Unary Operator</td>
    </tr>
  </tbody>
</table>

<p>Right-associative operators like implication and exponentiation recurse at their own precedence level, while left-associative operators recurse at precedence plus one. Quantifiers collect one or more identifier names, require a comma separator, parse the body at precedence zero so scope extends as far right as possible, and wrap the body in nested universal or existential nodes in reverse binder order.</p>

<p>Adding quantifiers exposed a subtle bug in hypothesis lists. Users can separate multiple hypotheses with newlines, semicolons, or commas. When a hypothesis contains a quantifier such as a universally quantified addition identity, a naive comma splitter cuts the hypothesis in half right after the bound variable. Tracking both parenthesis nesting depth and open quantifier binder count fixes the split: every quantifier keyword increments the open-binder counter, and the next top-level comma consumes one binder and stays inside the current hypothesis instead of starting a new item. Newlines and semicolons reset the open-binder counter to zero so a malformed line cannot poison the hypotheses that follow.</p>

<h2>Asymmetric natural-number reduction and honest reflexivity</h2>

<p>One of the easiest traps when simulating a proof assistant is making reflexivity too smart. If a reflexivity tactic silently normalizes both sides with algebraic simplification, beginners learn the wrong mental model of definitional equality. In <a href="https://lean-lang.org/theorem_proving_in_lean4/inductive_types.html">Theorem Proving in Lean 4, Chapter 7 (Inductive Types)</a>, natural-number addition is defined by structural recursion on its second argument: adding zero on the right reduces definitionally to the left term, whereas adding zero on the left of an open variable does not reduce and requires induction or a lemma.</p>

<p>The engine's definitional reducer mirrors that exact asymmetry. Only a zero constant on the right-hand side unfolds: adding zero on the right returns the left operand, and multiplying by zero on the right returns zero. Adding zero on the left of an open variable stays untouched, so a player facing an open left-zero identity cannot close it with reflexivity alone.</p>

<p>Closed numerals follow a different rule. As documented in <a href="https://lean-lang.org/doc/reference/latest/Basic-Types/Natural-Numbers/">The Lean Language Reference, Section 21.1 (Natural Numbers)</a>, Lean overrides closed natural-number literal operations in the kernel with arbitrary-precision evaluation so concrete arithmetic like 3 + 7 = 10 closes by computation rather than unfolding unary successors. The reflexivity tactic splits closed-numeral evaluation from definitional reduction explicitly. Splitting the failure path improves diagnostics too: when both sides are closed numerals that disagree, the engine reports the two evaluated numbers instead of printing a cryptic structural mismatch.</p>

<p>Tactics that consult local hypotheses, such as rewrite, apply, and exact (following the interactive workflow described in <a href="https://lean-lang.org/theorem_proving_in_lean4/tactics.html">Theorem Proving in Lean 4, Chapter 5 (Tactics)</a>), share a single hypothesis resolver. It searches hypotheses in reverse order so newly introduced local hypotheses shadow older ones in last-in-first-out order, matching an explicit user argument by name or identifier first and falling back to a structural predicate when the player taps a tactic card without naming a hypothesis.</p>

<h2>Polynomial ring normalization and capture-aware pattern matching</h2>

<p>Algebraic identities like expanding the square of a binomial would take tedious chains of commutativity, associativity, and distributivity rewrites by hand. In Mathlib4, the <a href="https://leanprover-community.github.io/mathlib4_docs/Mathlib/Tactic/Ring/RingNF.html">Mathlib RingNF tactic</a> handles commutative rings and semirings by rewriting expressions into a canonical polynomial normal form and checking whether both sides match.</p>

<p>The browser engine implements a compact version of that idea using a monomial map that associates canonical sorted variable-power keys with numeric coefficients, storing the constant term under the empty key. Polynomial addition, subtraction, multiplication, and non-negative integer exponentiation delete any entry whose coefficient cancels to zero so two equivalent polynomials always carry the exact same key set. Whenever an expression steps outside the commutative ring fragment (division, unknown function applications, or non-integer exponents), conversion returns null and the ring tactic refuses the goal cleanly instead of guessing.</p>

<p>Quantified lemmas in later chapters require a second set of AST primitives: stripping leading universal binders, matching one side of an equation against a selected subterm, substituting bound variables, checking free variable occurrences, and instantiating replacement terms. Three invariants keep these operations from corrupting the proof board:</p>

<ul>
  <li>Lexical shadowing: Both variable substitution and free-occurrence checks stop descending whenever they hit a universal or existential binder with the same variable name.</li>
  <li>Repeated pattern-variable consistency: Pattern matching checks structural equality whenever a pattern variable appears more than once, ensuring a pattern like x + x only matches identical subterms on both sides.</li>
  <li>Simultaneous instantiation with fresh node IDs: Instantiation substitutes all bound holes in one pass while tracking shadowed binders and assigns fresh node identifiers to every inserted subtree so two occurrences of a matched term never collide on UI keys or click targets.</li>
</ul>

<h2>Lean 4 proof script export and local sandbox persistence</h2>

<p>Every tactic execution returns a Lean 4 tactic line so the interface can render a live proof script alongside the interactive syntax tree. Two small formatting rules keep exported scripts honest. When an induction tactic splits a goal into base and step subgoals, the first step in each branch emits a Lean 4 focus bullet and subsequent steps inside the same branch indent four spaces underneath it. When a proof is still unfinished, the script closes with an open-goal comment rather than a placeholder admission tactic, keeping an in-progress proof distinct from a goal the player explicitly admitted.</p>

<p>Outside the 30-level campaign, a custom theorem sandbox backed by browser local storage and portable JSON files ships three starter presets (a binomial expansion for the ring tactic, a propositional tautology for intro and exact, and a decidable arithmetic equality for numerical normalization), each with gold and silver resource budgets. Custom theorems are capped at 50 entries and validated through both the formula and hypothesis parsers before persistence, deduplicating on a composite key of trimmed formula and trimmed hypotheses. Exports emit versioned JSON stripped of local identifiers, and imports accept either a versioned object or a bare array, assigning fresh IDs to valid entries while skipping malformed, duplicate, or over-cap items with per-entry warnings instead of failing the whole import.</p>

<h2>Deterministic RAM economics and shared mastery grading</h2>

<p>In a real proof assistant, reaching for a heavy automation tactic instead of a targeted reflexivity or rewrite step carries a real compile-time cost. To make that trade-off legible without wall-clock flakiness, every tactic declares a deterministic base cost and failure cost in simulated gigabytes of RAM, owned by one shared rules module that feeds both engine checks and player-facing documentation so copy and logic never drift apart.</p>

<p>Two rules keep the economy coherent. First, checking whether remaining RAM is exhausted (at or below 0 GB) before checking a tactic's base cost closes an obvious loophole: once a session hits 0 GB, even a zero-cost admission card is refused until the level resets. Second, Story Mode doubles the starting RAM budget so players have room to experiment without hitting 0 GB, while star grading converts actual RAM spent back into the equivalent Hacker Mode remaining budget before checking gold and silver thresholds. Story Mode removes sudden-death resets while preserving the exact same efficiency bar for three-star mastery.</p>

<h2>Live-engine CI reachability replays across 30 levels</h2>

<p>Static level data rots quickly whenever you tune tactic costs or tighten reduction rules. Early in development, two campaign levels asked for more remaining RAM than their own hinted solutions could leave, making three stars impossible, and one paper proof assumed simplification could close a strict greater-than inequality that the live tactic did not actually handle.</p>

<p>To prevent paper-only proofs from ever shipping again, a fast CI replay suite runs every campaign proof and every constrained variant directly through the live tactic engine. The replay runner mirrors the interactive board: for each tactic in a reference proof, it walks the active goal's AST nodes and hypothesis nodes in order, executes the tactic, takes the first succeeding target, accumulates RAM cost and step count, splices any new subgoals from branching tactics like induction or conjunction splitting, and advances to the next open subgoal.</p>

<p>Across all 30 campaign levels and 12 multi-route levels, the replay suite enforces four invariants:</p>

<ul>
  <li>Honest three-star reachability: Every level from 1 to 30 has a reference proof built exclusively from tactics offered in that level's hand, closes the goal without admission tactics, and earns 3 stars under Hacker Mode grading with a strictly ordered silver-to-gold threshold.</li>
  <li>Exact par verification: Every level's step count matches its declared par exactly, earning the minimum-step badge while failing if one extra step or an admission tactic is added.</li>
  <li>Tight-budget and step-limit variants: Every tight-RAM variant caps starting RAM at or below the gold spending budget in both modes (leaving zero margin for a failed tactic), and every step-limit variant caps the run at exact par.</li>
  <li>Banned-tactic alternate routes: All 12 levels with a second valid proof route define a banned variant that removes a tactic actually used by the base reference proof and replays an alternate honest proof through the live engine without that card in hand.</li>
</ul>

<h2>Honest trade-offs compared to a dependent type kernel</h2>

<p>A pure-TypeScript AST engine buys sub-5 ms evaluation, tiny bundles, and offline reliability, and it pays for those wins with clear theoretical boundaries worth weighing before adopting this architecture:</p>

<ul>
  <li>No trusted proof kernel: Tactics like ring and linear arithmetic are trusted TypeScript procedures returning a boolean verdict and a Lean script line rather than kernel-checkable proof terms. A bug in a tactic implementation can accept an invalid step until a test catches it.</li>
  <li>Narrow definitional unfolding: Definitional reduction models only right-zero unfolding for natural-number addition and multiplication. Arbitrary recursive definitions, inductive eliminators, and universe polymorphism remain out of scope.</li>
  <li>IEEE 754 polynomial coefficients: Polynomial normalization stores coefficients in standard JavaScript numbers rather than arbitrary-precision BigInt rationals. That is plenty for small integer identities in a teaching tool and unsafe past safe integer bounds or with fractional coefficients.</li>
  <li>Shadowing without full alpha-conversion: Variable substitution respects quantifier shadowing, yet it does not perform capture-avoiding alpha-renaming when a replacement term contains a free variable matching an inner binder. A general-purpose lambda calculus or first-order prover needs alpha-conversion layered on top of free-variable checks.</li>
  <li>Syntactic Lean export: Exported Lean scripts are faithful snapshots of the tactics played on the board, though they are not compiled against a live Lean 4 toolchain inside the browser.</li>
</ul>

<p>For production software verification, you still want a real kernel like Lean 4, Rocq, or Isabelle checking every step. For interactive pedagogy, deterministic browser tools, and instant feedback loops where a 50 MB WebAssembly download would drive users away, a small syntactic AST engine grounded in primary proof-assistant semantics and guarded by live-engine replay tests gets remarkably far. You can try the parser, asymmetric reflexivity, ring normalizer, and RAM rules running together in <a href="/arcade/quasi-puzzler">/arcade/quasi-puzzler</a>.</p>
`,
};
