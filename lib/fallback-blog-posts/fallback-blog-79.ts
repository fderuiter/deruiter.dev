import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-79",
  slug: "ast-service-contract-verification-and-logger-sanitization-boundaries",
  title:
    "Compiler-Backed AST Service Contracts and Centralized Logger Sanitization Boundaries",
  dek: "How to enforce vertical-slice service boundaries, non-throwing result envelopes, callback-aware try-guarded awaits, and raw-stack exception telemetry across TypeScript services using the TypeScript Compiler API without full type-checker startup costs.",
  pillar: "formal-verification",
  tags: "formal-verification, typescript, ast, compiler-api, static-analysis, service-contracts, error-handling, logging, sentry, coding-agents",
  published: true,
  reading_time_minutes: 10,
  hero_image_url: null,
  created_at: new Date("2026-12-22T14:00:00.000Z"),
  updated_at: new Date("2026-12-31T06:00:00.000Z"),
  body: `
<p>TypeScript's type system checks what a function returns when it succeeds, while staying almost blind to what happens when a function throws. When multiple engineers and coding agents add operational services every week, prose conventions about non-throwing result envelopes and safe logging decay quickly unless the build parses the AST and fails on the exact line that broke the boundary.</p>

<p>A related failure mode shows up at logging boundaries. Engineers trying to avoid leaking server file paths or internal stack frames into production logs often wrap caught errors in a sanitizer right at the call site before passing them to the logger. That looks defensive in code review, and it quietly destroys production diagnostics. By the time the logger forwards the error to exception telemetry such as Sentry, the stack trace has already been stripped down to a single header line, collapsing every failure into an unactionable stub.</p>

<p>In this post, I walk through a pattern I use to lock down both invariants without writing a custom ESLint plugin or paying full type-checker startup costs in CI: a Dual-Seam Architecture with non-throwing discriminated-union result envelopes, a single-file TypeScript Compiler API verifier, a callback-aware try-block walker that handles awaited database transactions, and a centralized logger sanitization rule that splits raw Sentry telemetry from scrubbed console output.</p>

<h2>Dual-Seam Architecture: keeping hot loops pure and boundaries typed</h2>

<p>Before enforcing a service contract with static analysis, you have to decide where the boundary actually sits. Wrapping every inner function in schema parsing and result envelopes is a recipe for frame drops in browser simulations and boilerplate everywhere else. Splitting a codebase along two explicit seams solves both pressures:</p>

<ul>
  <li>Internal high-frequency core: Deterministic physics ticks, canvas drawing loops, and recursive-descent formula evaluation stay pure, synchronous, and allocation-free. Browser simulation engines running at 60 frames per second inside animation-frame loops never pay asynchronous microtask overhead or per-tick schema validation costs.</li>
  <li>Operational service seam: Command dispatches, formula linting, persistence, email delivery, privacy workflows, and telemetry jobs live in discrete vertical slice directories grouped by domain and operation.</li>
</ul>

<p>Every vertical slice contains two paired files: a specification file declaring the input schema, domain-specific error code union, result alias, and contract interface, alongside a handler file exporting a class that implements that contract with constructor-injected dependencies so unit tests can substitute ports cleanly. Pure in-memory operations keep a synchronous execute method returning a result envelope directly, while I/O-bound operations return a promise of that result envelope.</p>

<p>On deruiter.dev, this layout scales across 65 vertical slices organized into 11 domains: blog (15), case studies (12), email (10), telemetry (7), newsletter (6), project images (4), CRF evaluation (3), Garmin telemetry (3), duck simulation (2), privacy (2), and maintenance (1). Keeping each operation in its own slice eliminates merge contention on monolithic service files and gives static analysis a predictable directory structure to audit. For how these machine-checkable rules fit into a broader repository workflow, see <a href="/blog/what-agent-first-tooling-actually-requires">what agent-first tooling actually requires</a>.</p>

<h2>Non-throwing discriminated-union result envelopes</h2>

<p>Every vertical slice shares the same discriminated-union result envelope. Callers narrow on a boolean success flag instead of wrapping service calls in defensive try-catch blocks. Failure payloads carry five explicit fields: a domain error code, a human-readable message, an optional recovery suggestion, a recoverability flag, and optional raw diagnostic details.</p>

<p>Defaulting the recoverability flag to true in the failure constructor is deliberate. Transient network, database, and external API errors are retryable by default, so handlers only need to mark failures as non-recoverable when rejecting invalid input schemas or permanent domain invariant violations. That single contract makes UI and API route callers much simpler, provided no handler sneaks a raw exception past it.</p>

<h2>Enforcing six structural and control-flow invariants with the Compiler API</h2>

<p>Because TypeScript is already a development dependency, you can enforce architectural contracts directly with the compiler's syntax parser at zero extra dependency cost. As documented in the <a href="https://github.com/microsoft/TypeScript-wiki/blob/main/Using-the-Compiler-API.md">TypeScript Compiler API Wiki (Using the Compiler API)</a>, parsing an individual source file produces a full syntax tree without constructing a multi-file compiler program or resolving module imports across the repository.</p>

<p>In <a href="/blog/ast-dead-code-scanner-and-ratcheted-export-baseline">replacing a regex dead-code scanner with the TypeScript Compiler API and an export ratchet</a>, export extraction only inspects top-level statements, so parent pointers can stay disabled. Service contract verification turns parent pointers on instead, because control-flow checks need to climb upward from an await expression to confirm an enclosing try block protects it.</p>

<p>Across the service directory, the single-file verifier walks every non-test TypeScript file (skipping excluded workspace caches and worktrees) and enforces six invariants:</p>

<table>
  <thead>
    <tr>
      <th>Invariant</th>
      <th>Scope</th>
      <th>AST and filesystem check</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Paired slice files</td>
      <td>Every domain operation directory</td>
      <td>Every vertical slice directory must contain both a specification file and a handler file.</td>
    </tr>
    <tr>
      <td>Exported specification contract</td>
      <td>Specification files</td>
      <td>Top-level exported contract interface with an execute method signature whose return type references a result envelope.</td>
    </tr>
    <tr>
      <td>Exported handler implementation</td>
      <td>Handler files</td>
      <td>Top-level exported handler class implementing the paired contract interface with an explicit result-envelope return annotation on its execute method.</td>
    </tr>
    <tr>
      <td>Zero throws across service modules</td>
      <td>All non-test service files</td>
      <td>AST traversal flags every throw statement, distinguishing caught-error rethrows from raw throw expressions while ignoring comments and string literals automatically.</td>
    </tr>
    <tr>
      <td>Try-guarded await expressions</td>
      <td>Handler files</td>
      <td>Every await expression must sit inside an active try block so rejected I/O promises cannot escape as unhandled exceptions.</td>
    </tr>
    <tr>
      <td>Zero legacy monoliths</td>
      <td>All non-test service files</td>
      <td>Legacy monolithic service filenames are flagged so throw-free monoliths cannot linger or reappear alongside vertical slices.</td>
    </tr>
  </tbody>
</table>

<p>Checking throw statements across every module inside the service tree, rather than handler files alone, closes a common loophole. Earlier in the migration, shared helper modules like storage adapters sat outside the vertical slice directories and still threw raw errors. Removing all migration exemptions ensured that even non-envelope helper modules map failures explicitly instead of throwing. When any invariant fails, the diagnostic check formats exact file and line numbers and fails the local quality gate and CI.</p>

<h2>Callback-aware try-block walking for database transactions</h2>

<p>A naive AST check for try-guarded awaits hits a painful false positive the first time a handler runs a multi-statement database transaction. Inside an interactive transaction callback, individual database queries sit inside an async arrow function passed to the transaction runner rather than directly inside the outer try block.</p>

<p>If the AST walker stops climbing as soon as it sees any function boundary, it flags every inner await as unguarded. Worse, if an engineer silences that false positive by wrapping the inner queries in a nested try-catch that returns a failure value instead of letting the promise reject, the database client never sees a rejection and commits a half-applied transaction.</p>

<p>Solving this cleanly requires distinguishing standalone function declarations from callbacks passed directly into a call expression. As the walker climbs parent nodes from an await expression, it checks two rules:</p>

<ol>
  <li>Confirm the node sits inside the try block itself rather than the catch or finally block of a try statement, so an await placed inside cleanup or error-handling code never counts as guarded.</li>
  <li>Stop climbing at named function or method declarations, yet continue climbing through an arrow function or function expression whenever its direct parent is a call expression.</li>
</ol>

<p>That distinction lets database transaction callbacks propagate rejections naturally to the outer awaited transaction call inside the try block, preserving atomic rollbacks while still rejecting unguarded awaits inside detached helper closures or top-level method bodies.</p>

<h2>Why caller-side error sanitization is forbidden</h2>

<p>After scanning the service layer, the verifier runs a second pass across application, component, hook, library, and script directories. A fast substring pre-filter skips parsing any file that never mentions the error sanitizer, keeping runtime well under a second. In files that do mention it, the AST visitor locates every error or warning call on a logger receiver and inspects every argument subtree for calls to the error sanitizer.</p>

<p>At first glance, banning caller-side error sanitization inside error and warning log calls looks backwards. The <a href="https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html">OWASP Logging Cheat Sheet</a> explicitly advises excluding sensitive internal details like system file paths and raw stack traces from logs, and <a href="https://cwe.mitre.org/data/definitions/209.html">MITRE CWE-209 (Generation of Error Message Containing Sensitive Information)</a> documents how leaking installation pathnames and stack frames aids attackers. So why reject callers who try to sanitize before logging?</p>

<p>The answer lives in what a production error sanitizer actually strips. In development and tests, the sanitizer leaves errors untouched for local debugging. In production, it clones the error into a fresh instance without mutating the original, scrubs Windows paths, Unix system roots, and absolute source paths out of the message, keeps only the first header line of the stack trace while discarding every deep stack frame, drops array-valued or trace-named extra properties, and recursively sanitizes nested error causes.</p>

<p>Centralizing that sanitization inside the structured logger itself lets the logger split two outputs from one call site. Exception telemetry receives the raw error object so Sentry gets the full multi-frame stack trace for source-map symbolication and issue grouping. Meanwhile, console output and returned log entries receive the scrubbed error, scrubbed message, and depth-bounded scrubbed metadata (walking plain objects and arrays up to 5 levels deep while guarding against circular references).</p>

<p>Because sanitization already runs automatically inside the logger, calling the sanitizer at the call site adds zero safety for console logs and actively blinds Sentry telemetry. Enforcing that boundary in the AST catches both direct calls and nested wrapper objects before a pull request can merge.</p>

<h2>Locking the verifier down with regression tests</h2>

<p>A static-analysis rule that is not tested against synthetic violations is easy to break during a refactor. Two automated test groups guard this verifier continuously. The first builds temporary workspace fixtures covering every violation class: handlers missing a result-envelope return type, raw throws and caught-error rethrows across both vertical slices and helper modules (while ignoring throws inside comments), legacy monolith files, missing specification files, missing contract implementations, unguarded awaits, and caller-side error sanitization inside logger calls, alongside a live check that the repository's own service layer passes with zero violations.</p>

<p>The second test group writes intentionally broken files containing both caller-side error sanitization and unhandled throws into every excluded workspace cache and nested agent worktree path, asserting that the verifier skips transient worktrees cleanly while keeping tracked repository skills and source directories in scope.</p>

<h2>Honest trade-offs to weigh before adopting this pattern</h2>

<p>Syntax-only AST verification is fast and easy to maintain, and it comes with clear limits worth weighing before copying it into your own codebase:</p>

<ul>
  <li>Matching return-type text syntactically instead of consulting the full TypeScript type checker means a deliberately misleading type alias ending in Result would slip past the syntax check. Pairing this rule with strict TypeScript compilation and the contract-implementation check closes accidental drift while keeping the diagnostic pass well under a second.</li>
  <li>Climbing through arrow functions passed to call expressions assumes the outer call propagates rejections (such as database transactions or promise combinators). If a handler passes an async callback to a fire-and-forget timer inside a try block, the outer try will not actually catch that rejection. Tightening the rule to require the enclosing call expression itself to be awaited (or allowlisting known combinators) is a straightforward upgrade if your handlers schedule detached timers or event emitters.</li>
  <li>Splitting 11 domains into 65 paired specification and handler directories adds 130 source files plus paired test files. For a small prototype with three endpoints, that structure is overkill. Once a repository passes a few dozen operations or supports parallel work by multiple engineers and coding agents, the explicit seams and zero-contention directories pay back the extra files quickly.</li>
  <li>Path-prefix and file-extension scrubbing prevents CWE-209 path and stack leaks in production console output, and it does not replace secret scanning or PII redaction filters in your exception tracker's before-send hook.</li>
</ul>

<h2>Applying the pattern in your own TypeScript repository</h2>

<p>If your TypeScript services mix throwing functions with result objects, or if well-meaning callers keep scrubbing errors before they reach your telemetry pipeline, you do not need a heavy compiler plugin to fix it. Define one small discriminated-union result contract, put each operational boundary behind a paired specification and handler slice, centralize console sanitization inside your logger while sending raw errors to your exception tracker, and wire a fast syntax-tree check into your local quality gate and CI. Once the rules run in milliseconds and fail on the exact line that broke the boundary, both humans and coding agents stay inside the contract without needing reminders in code review.</p>
`,
};
