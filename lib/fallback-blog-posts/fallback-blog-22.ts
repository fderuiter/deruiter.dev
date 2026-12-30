import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-22",
  slug: "oxidizemath-when-the-paper-is-part-of-the-build",
  title:
    "Binding Scientific Papers to Code: Compile-Time Equation Checks and Bounded Execution in Rust",
  dek: "How OxidizeMath turns LaTeX papers, compiler macros, bounded-execution rules, and split native and WebAssembly coverage reports into continuous build gates, plus the traceability gaps automation still cannot close.",
  pillar: "formal-verification",
  tags: "rust, formal-verification, scientific-computing, webassembly, traceability, coding-agents",
  published: true,
  reading_time_minutes: 7,
  hero_image_url: null,
  created_at: new Date("2026-11-22T17:00:00.000Z"),
  updated_at: new Date("2026-12-30T14:50:00.000Z"),
  body: `
<p>Scientific software drifts away from its mathematical specification because the paper and the implementation live in separate artifacts that never check each other at build time. Making the paper a direct compile-time input to the software build turns equation drift, broken label references, and missing mathematical operators into immediate compiler errors rather than silent discrepancies discovered months later. In <a href="https://github.com/fderuiter/OxidizeMath">OxidizeMath</a>, a Rust scientific simulation workspace, that coupling runs alongside compiler-enforced execution bounds and continuous verification gates designed specifically for a codebase where coding agents contribute more than half of the commits.</p>

<p>The pattern is familiar in any numerical project. On day one, the derivation in the paper and the solver in the codebase match. By month three, someone flips a sign in the solver to fix an edge case, the paper keeps the original sign, and a hand-copied comment halfway down the file preserves a third version nobody has touched since launch. OxidizeMath is my verifiable simulation playground covering topics from an MRI Bloch simulator and Lattice Boltzmann fluids to Hodgkin-Huxley neurons, Turing patterns, SIR epidemics, pharmacokinetics, a clinical win ratio model, and a short satirical paper proving the uniqueness of the favorite child. You can run the interactive workspace directly in the browser on <a href="https://fderuiter.github.io/OxidizeMath/">GitHub Pages</a> or read the shorter <a href="/case-studies/oxidizemath">OxidizeMath case study</a>.</p>

<h2>Architecture shaped by high-velocity coding agents</h2>

<p>The workspace has grown past 1,300 commits across 20 crates, 28 LaTeX papers, roughly 184,000 lines of Rust, and nearly 1,700 unit tests. Its dependency hierarchy is strictly layered: developer tooling at the base, a verification core above it, shared numerical and metadata foundations in the middle, domain-specific simulation crates across physics, biology, climate, epidemiology, applied math, and AI, and a single graphical interface at the top. That same interface compiles to native binaries for Linux, Windows, and macOS as well as to WebAssembly, offloading heavy simulations into a browser web worker and encoding simulation parameters into the URL hash so any view can be shared as a link.</p>

<p>Because coding agents author more than half of the repository's commits, style guides and informal review checklists stop scaling quickly. When code arrives at that pace, every architectural invariant has to live inside the compiler or the continuous integration pipeline where every change meets it automatically, whether written by a coding agent or a tired human.</p>

<h2>Pulling equations straight from the paper at compile time</h2>

<p>The core verification mechanism is a compile-time macro that binds a Rust function directly to a labeled equation inside a LaTeX paper. When the compiler builds a numerical routine such as the chirp-z transform used for radar gating, the macro opens the referenced paper, locates the equation label, converts it into formatted API documentation, and attaches it to the function automatically. If someone renames or removes that equation label in the paper, the build stops immediately. If a contributor also tries to paste display math by hand into the function's documentation comment, the macro rejects the build so each equation has exactly one source of truth.</p>

<p>Beyond keeping documentation synchronized, the macro performs a lightweight structural consistency check. It extracts the set of mathematical operators used in the LaTeX expression, inspects the Rust function's syntax tree for the operators actually executed, and fails compilation if the paper calls for an operator that the implementation omits. In the workspace's own verification tests, a paper equation that divides frequency by twice the bandwidth paired with a function body that only multiplies two terms fails compilation immediately because division is missing.</p>

<p>Set comparison is deliberately modest. It catches an omitted division or missing square root, though it cannot detect a division placed in the wrong order of operations. Even with that boundary, it is fast, runs on every single build, and catches the exact drift where one half of a scientific model evolves while the other stays frozen.</p>

<h2>Compile-time and runtime execution bounds</h2>

<p>More than 2,500 functions across the workspace carry a verification attribute that enforces two of NASA's Power of Ten safety-critical coding rules directly during compilation: zero direct recursion and a hard ceiling of 60 statements per function. Violating either rule breaks the build. When a legitimate exception is needed, the author must write an explicit opt-out reason directly inside the attribute so the justification shows up clearly in code review and repository searches.</p>

<p>The same verification layer instruments arithmetic operations, indexed memory loads, and function calls, returning structured complexity counters from every verified simulation run. Instead of relying on vague impressions that a solver feels slower, automated tests can assert directly on operation counts across revisions.</p>

<p>A third Power of Ten rule, prohibiting dynamic heap allocation after initialization, is enforced at runtime through a custom allocator wrapper. During setup, a simulation can allocate whatever grids or buffers it needs. Once a verified execution step locks memory, any attempt to allocate or reallocate on the heap triggers an immediate runtime violation. Solvers stay inside that constraint through explicit buffer management, such as the Lattice Boltzmann fluid solver maintaining two pre-allocated grids and swapping pointers on each time step. Domain models also carry bibliographic provenance as structured metadata on the type itself, keeping references such as Rabiner's 1989 hidden Markov model tutorial attached to the code rather than buried in a separate bibliography.</p>

<h2>Continuous integration gates and release safety</h2>

<p>Checks that cannot run inside a Rust macro live in a unified verification pipeline that executes ahead of platform builds. Continuous integration lints workflow definitions, audits release build profiles, scans syntax trees for duplicated logic, checks public API surfaces against recorded baselines, verifies that architectural decisions have accompanying records, caps source files at 500 lines, scans for secrets and high-entropy strings, and runs documentation, doctest, and link checks. Static lint rules also reject overly long or overly complex functions across the entire workspace.</p>

<p>After static verification passes, four platform builds run. The WebAssembly build must stay under a 3 MB compressed size budget and pass an automated browser smoke test before deploying. One release-profile setting I would copy into almost any numerical project is keeping integer overflow checks enabled in production builds and configuring panics to abort immediately. In a scientific or clinical tool, a loud crash on integer overflow is far safer than silent wraparound producing a plausible wrong number.</p>

<h2>Separate coverage reporting and the limits of traceability</h2>

<p>The repository publishes a machine-readable verification certificate that reports line coverage separately by target: 84.5 percent on the native build and 64.2 percent on the WebAssembly path. Publishing those numbers side by side reveals an uncomfortable twenty-point gap on the browser target, which happens to be the build most visitors open first. Writing that gap down in the repository is far better than discovering it through a user bug report, a principle I also explore in <a href="/blog/coverage-counts-what-ran">Coverage Counts What Ran</a>.</p>

<p>Even strict automated gates have a blind spot that only human judgment can cover. The workspace's traceability check verifies that every domain module links to an existing paper and that no paper is orphaned, and that check passes cleanly. Yet a closer look at the manifest shows that a few modules point at only loosely related papers, and the MRI module once pointed straight at the satirical favorite-child paper. The check proved that a link existed and resolved to a real file, not that the link made scientific sense.</p>

<p>Clinical statistics runs into the exact same gap. A statistical analysis plan and the program executing it live in separate artifacts, and a completed traceability matrix only proves someone filled in the cells. OxidizeMath's clinical win ratio module offers a tighter alternative: the LaTeX specification and the implementation of matched and unmatched endpoint hierarchies live side by side in the same commit. Human review still decides whether the math is right, yet co-locating the paper and code removes the friction of checking both ends together.</p>

<h2>Five practices worth reusing in any numerical codebase</h2>

<ul>
  <li>Maintain a single source of truth for every equation and generate documentation from the specification so comments cannot drift independently.</li>
  <li>Enforce structural and complexity rules in the compiler and CI pipeline where coding agents and human contributors encounter identical feedback.</li>
  <li>Require every rule exemption to carry a written justification right next to the code so reviewers can challenge weak rationales.</li>
  <li>Report test coverage separately per deployment target, paying closest attention to the target users actually open first.</li>
  <li>Treat every automated traceability link as an unverified claim until a domain reviewer has read both ends.</li>
</ul>

<p>For related work on mechanical verification and honest engineering claims, explore interactive proof graphs in <a href="/proof">Formal Proof Studio</a>, or read <a href="/blog/proving-numerical-code-lean4-and-rust">Proving Numerical Code With Lean 4 and Rust</a> and <a href="/blog/the-claim-has-to-be-smaller-than-the-code">The Claim Has to Be Smaller Than the Code</a>.</p>
`.trim(),
};
