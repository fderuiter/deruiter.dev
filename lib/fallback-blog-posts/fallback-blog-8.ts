import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-8",
  slug: "proving-numerical-code-lean4-and-rust",
  title:
    "Proving Numerical Code With Lean 4 and Rust: Closing the Gap Between Theorems and Floating Point",
  dek: "How to split formal verification between Lean 4 mathematical proofs and Rust compile-time domain types, why real-number theorems do not automatically certify IEEE 754 binaries, and when proofs beat property testing.",
  pillar: "formal-verification",
  tags: "lean4, rust, formal-verification, numerical-methods, proofs, ieee-754, wasm",
  published: true,
  reading_time_minutes: 5,
  hero_image_url: null,
  created_at: new Date("2026-09-19T00:00:00.000Z"),
  updated_at: new Date("2026-12-29T22:15:00.000Z"),
  body: `
<p>A test suite samples a numerical function on chosen inputs, while a formal proof quantifies over every input that satisfies a precondition. Combining Lean 4 and Rust works well for high-assurance numerical software because each tool covers a distinct boundary: Lean 4 proves the underlying mathematics over exact numbers, and Rust's type system enforces domain invariants at compile time so invalid floating-point states never enter the computation.</p>

<p>Most numerical code never needs a proof assistant. Knowing where property-based testing stops being sufficient, and being honest about the gap between exact real-number theorems and IEEE 754 floating-point execution, is where most of the engineering judgment sits.</p>

<h2>Where property-based testing stops being enough</h2>

<p>Property-based testing is the right default for almost all numerical work. Generating thousands of randomized inputs, asserting algebraic or monotonicity invariants, and shrinking failing cases to minimal counterexamples finds real bugs quickly and scales with minimal ceremony.</p>

<p>Even strong property suites remain a sampling method. They prove a property held on the specific inputs the generator visited. For ordinary application code, that is completely fine because a rare wrong answer surfaces as a bug report and gets patched. For a narrower class of kernels, such as a statistical estimator feeding downstream clinical tables, a randomization allocation scheme whose balance properties must hold universally, or a foundational math library compiled to WebAssembly, a rare silent error corrupts every derived result built on top of it.</p>

<p>The useful threshold is whether being wrong is hard to detect from the outside. Saying a module is important is too vague, since every team considers its own code important. What actually justifies formal proof is a small, stable mathematical specification paired with high downstream blast radius when a rare edge case slips past sampling.</p>

<h2>Splitting the work between Lean 4 and Rust</h2>

<p>Trying to force one language to handle both mathematical reasoning and low-level systems execution usually produces an awkward compromise. Splitting the verification boundary across two specialized tools keeps each layer clean.</p>

<h3>Lean 4 proves the mathematical theorem</h3>

<p>Lean 4 works directly on mathematical objects, such as exact integers and real numbers, free from fixed-width overflow or rounding artifacts. You state the preconditions and postconditions explicitly, such as monotonicity, convergence of an iterative root finder, or conservation of a probability sum, and the kernel accepts the proof only when every logical step closes completely. There is no random seed, no flaky runner, and no blind spot caused by an unvisited corner of the input space.</p>

<h3>Rust enforces the implementation boundary at compile time</h3>

<p>Rust's type system cannot prove that an iterative solver converges over the reals, yet it excels at making invalid runtime inputs impossible to pass across function boundaries. By wrapping raw 64-bit floating-point values inside refined domain types, such as a finite-number wrapper that rejects NaN and infinity at construction, or a nonzero wrapper that forbids division by zero, you move defensive validation to the perimeter of the library.</p>

<p>Once an input crosses that validated boundary, internal numerical routines accept only the refined types. Unsafe edge cases, such as raw unchecked conversions or boundary coercions, stay confined to a small, auditable set of constructors rather than scattered across every arithmetic step. Validation happens by construction rather than relying on callers remembering an unwritten convention.</p>

<h2>The real-to-floating-point gap teams underestimate</h2>

<p>Verification projects most often fail in the space between the theorem prover and the compiled binary. Suppose you prove in Lean 4 that Newton iteration converges quadratically under specific derivative bounds on the real numbers, and then you implement that same iteration in Rust using standard IEEE 754 binary64 floating point. The Lean proof is completely valid, and yet the compiled routine is operating on a different number system.</p>

<p>Floating-point arithmetic is finite, discrete, and non-associative. Catastrophic cancellation, subnormal underflow, and accumulated rounding error can cause a floating-point loop to stall or oscillate even when the real-valued algorithm is proven to converge. A real-number proof rules out whole families of conceptual errors in your algorithm design, yet it does not automatically certify the floating-point binary.</p>

<p>Closing that gap honestly requires stating the exact scope of each guarantee. Saying that convergence is proven for exact arithmetic while floating-point rounding error is bounded empirically within a measured tolerance across the target domain is a true, inspectable engineering claim. Calling the binary formally verified without qualifying the floating-point boundary is misleading, even when both tools were used seriously.</p>

<h2>What a formal proof buys beyond a test suite</h2>

<p>When a kernel genuinely crosses the threshold for formal verification, proofs deliver three advantages that testing struggles to match:</p>

<ul>
  <li>Universal quantification over the entire specified domain, which catches structured, rare counterexamples that random generators almost never stumble into.</li>
  <li>Resistance to silent rot, because a proof that still type-checks against the current specification still holds, whereas a test suite can continue passing while asserting an outdated assumption.</li>
  <li>Forced clarity on hidden preconditions, because most of the practical value arrives before the proof finishes: writing a theorem strict enough for a proof assistant immediately exposes unstated assumptions about domain bounds, continuity, or zero denominators, which is usually where real production bugs hide.</li>
</ul>

<h2>When to skip formal proofs</h2>

<p>Proof effort grows superlinearly with specification complexity. Proving a clean algebraic invariant or a bounded numerical kernel can close in an afternoon. Applying the same rigor to a stateful network service full of I/O, retries, and shifting business rules turns into a multi-month research project that few teams can afford to maintain.</p>

<p>Reserve Lean 4 for compact, high-impact specifications where silent errors are costly and hard to spot from outside. For the rest of your codebase, pairing property-based testing with strong domain types that make illegal states unrepresentable captures most of the reliability gain at a fraction of the maintenance cost, and any teammate can refactor it without learning tactic proofs.</p>

<p>To see how verified numerical kernels compile cleanly to the browser without losing their boundary guarantees, read the <a href="/case-studies/oxidizemath">OxidizeMath case study</a>, explore <a href="/blog/oxidizemath-when-the-paper-is-part-of-the-build">OxidizeMath: When the Paper Is Part of the Build</a>, or inspect interactive verification graphs in <a href="/proof">Proof Studio</a>.</p>
`.trim(),
};
