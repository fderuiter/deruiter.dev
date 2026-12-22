import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-79",
  slug: "ast-service-contract-verification-and-logger-sanitization-boundaries",
  title:
    "Compiler-backed AST service contracts and centralized logger sanitization boundaries",
  dek: "How I enforce ADR 0028 Dual-Seam vertical slices, non-throwing ServiceResult envelopes, callback-aware try-guarded awaits, and raw-stack Sentry telemetry across 65 service operations using ts.createSourceFile.",
  pillar: "formal-verification",
  tags: "formal-verification, typescript, ast, compiler-api, static-analysis, service-contracts, error-handling, logging, sentry, coding-agents",
  published: true,
  reading_time_minutes: 12,
  hero_image_url: null,
  created_at: new Date("2026-12-22T14:00:00.000Z"),
  updated_at: new Date("2026-12-22T14:00:00.000Z"),
  body: `
<p>TypeScript's type system is great at checking what a function returns when it succeeds, and almost blind to what happens when a function throws. You can write a strict discriminated union return type, document in a comment that callers should never catch exceptions, and watch a single unguarded <code>await</code> or a hasty <code>throw err</code> inside a <code>catch</code> block break that promise two weeks later. When multiple contributors and coding agents add new operational services every week, prose conventions in an architecture doc decay fast unless the build enforces them.</p>
<p>A related failure mode shows up at logging boundaries. Engineers trying to avoid leaking server file paths or internal stack frames into production logs often wrap caught errors in a sanitizer right at the call site: <code>logger.error("Job failed", sanitizeError(err))</code>. That looks defensive in code review, and it quietly destroys your production diagnostics. By the time the logger forwards the error to Sentry, the stack trace has already been stripped down to a single header line, so every failure collapses into an unactionable stub.</p>
<p>In this post, I walk through a pattern I use to lock down both invariants without writing a custom ESLint plugin or paying full type-checker startup costs in CI: ADR 0028's Dual-Seam Architecture with non-throwing <code>ServiceResult&lt;T, E&gt;</code> envelopes, a single-file TypeScript compiler AST verifier built on <code>ts.createSourceFile</code> and <code>ts.forEachChild</code>, a callback-aware <code>try</code>-block walker that handles awaited database transactions, and a centralized logger sanitization rule that splits raw Sentry telemetry from scrubbed console output.</p>

<h2>Dual-Seam Architecture: keeping hot loops pure and boundaries typed</h2>
<p>Before enforcing a service contract with static analysis, you have to decide where the boundary actually sits. Wrapping every inner function in schema parsing and result envelopes is a recipe for frame drops in browser simulations and boilerplate everywhere else. In <code>adr/0028-typed-service-contracts-and-shoehorn-fixture-hygiene.md</code>, I split the codebase along two explicit seams:</p>
<ul>
  <li>The internal high-frequency core keeps deterministic physics ticks, canvas drawing loops, and recursive-descent formula evaluation pure, synchronous, and allocation-free. Browser simulation engines running at 60 FPS inside <code>requestAnimationFrame</code> never pay asynchronous microtask overhead or per-tick Zod validation costs.</li>
  <li>The operational service seam wraps command dispatches, formula linting, persistence, email delivery, privacy workflows, and telemetry jobs in discrete vertical slice directories under <code>lib/services/&lt;domain&gt;/&lt;operation&gt;/</code>.</li>
</ul>
<p>Every vertical slice contains two paired files. <code>spec.ts</code> declares the input Zod schema, a domain-specific error code union, the result alias, and an exported <code>*Spec</code> interface. <code>handler.ts</code> exports a <code>*Handler</code> class that implements that <code>*Spec</code> interface with constructor-injected ports so unit tests can substitute dependencies cleanly. Pure in-memory operations keep a synchronous <code>execute(input): ServiceResult&lt;T, E&gt;</code> signature (for example, <code>EvaluateFormulaSpec</code> in <code>lib/services/crf-evaluator/evaluate-formula/spec.ts</code>), while I/O-bound operations return <code>Promise&lt;ServiceResult&lt;T, E&gt;&gt;</code>.</p>
<p>On <code>main</code>, this layout scales across 65 vertical slice directories organized into 11 domains under <code>lib/services/</code>: <code>blog</code> (15), <code>case-study</code> (12), <code>email</code> (10), <code>telemetry</code> (7), <code>newsletter</code> (6), <code>project-image</code> (4), <code>crf-evaluator</code> (3), <code>garmin</code> (3), <code>duck</code> (2), <code>privacy</code> (2), and <code>maintenance</code> (1). Keeping each operation in its own slice eliminates merge contention on monolithic <code>*-service.ts</code> files and gives static analysis a predictable directory structure to audit.</p>

<h2>Non-throwing discriminated union envelopes</h2>
<p>Every vertical slice shares the same result envelope defined in <code>lib/services/service-result.ts</code> (lines 6 to 59). Callers narrow on <code>result.success</code> instead of wrapping service calls in defensive <code>try</code>/<code>catch</code> blocks, and failures carry an explicit error code, human-readable message, optional recovery hint, recoverability flag, and raw diagnostic details:</p>

<pre><code class="language-ts">// lib/services/service-result.ts (lines 6-59)
export interface ServiceError&lt;E extends string = string&gt; {
  code: E;
  message: string;
  suggestion?: string;
  recoverable: boolean;
  details?: unknown;
}

export interface ServiceSuccess&lt;T&gt; {
  success: true;
  data: T;
}

export interface ServiceFailure&lt;E extends string = string&gt; {
  success: false;
  error: ServiceError&lt;E&gt;;
}

export type ServiceResult&lt;T, E extends string = string&gt; =
  ServiceSuccess&lt;T&gt; | ServiceFailure&lt;E&gt;;

export function createSuccess&lt;T&gt;(data: T): ServiceSuccess&lt;T&gt; {
  return {
    success: true,
    data,
  };
}

export function createFailure&lt;E extends string = string&gt;(
  code: E,
  message: string,
  options: {
    suggestion?: string;
    recoverable?: boolean;
    details?: unknown;
  } = {}
): ServiceFailure&lt;E&gt; {
  return {
    success: false,
    error: {
      code,
      message,
      suggestion: options.suggestion,
      recoverable: options.recoverable ?? true,
      details: options.details,
    },
  };
}</code></pre>

<p>Defaulting <code>recoverable</code> to <code>true</code> inside <code>createFailure</code> is deliberate. Transient network, database, and external API errors are retryable by default, so handlers only need to pass <code>recoverable: false</code> when rejecting invalid input schemas or permanent domain invariant violations. That single type contract makes UI and API route callers much simpler, provided no handler sneaks a raw exception past it.</p>

<h2>Enforcing six structural and control-flow invariants with ts.createSourceFile</h2>
<p>Because <code>typescript</code> is already in <code>devDependencies</code>, you can enforce architectural contracts directly with the compiler's syntax parser at zero dependency cost. As documented in the <a href="https://github.com/microsoft/TypeScript-wiki/blob/main/Using-the-Compiler-API.md">TypeScript Compiler API Wiki (Using the Compiler API)</a>, <code>ts.createSourceFile</code> parses an individual file into a full AST without constructing a <code>ts.Program</code> or resolving module imports across the repository.</p>
<p>In <a href="/blog/ast-dead-code-scanner-and-ratcheted-export-baseline">Replacing a regex dead-code scanner with ts.createSourceFile and a 271-export ratchet</a>, I passed <code>setParentNodes = false</code> because export extraction only inspects top-level <code>sourceFile.statements</code>. In <code>lib/dx/doctor/service-contracts.ts</code> (lines 122 to 368), <code>findServiceContractViolations</code> passes <code>setParentNodes = true</code> instead, because control-flow checks need to climb upward from an <code>await</code> expression to see whether an enclosing <code>try</code> block protects it.</p>
<p>Across <code>lib/services/</code>, <code>findServiceContractViolations</code> walks every non-test TypeScript file (skipping excluded workspace caches and worktrees via <code>shouldSkipWorkspaceDirectory</code>) and enforces six concrete invariants:</p>

<table>
  <thead>
    <tr>
      <th>Invariant</th>
      <th>Scope</th>
      <th>AST / filesystem check in <code>service-contracts.ts</code></th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Paired slice files</td>
      <td><code>lib/services/&lt;domain&gt;/&lt;op&gt;/</code></td>
      <td>Every operation directory must contain both <code>spec.ts</code> and <code>handler.ts</code>.</td>
    </tr>
    <tr>
      <td>Exported <code>*Spec</code> contract</td>
      <td><code>spec.ts</code></td>
      <td>Top-level exported <code>InterfaceDeclaration</code> ending in <code>Spec</code> with an <code>execute</code> <code>MethodSignature</code> whose return type matches <code>ServiceResult</code> or <code>*Result</code> via <code>typeNodeReferencesResultEnvelope</code>.</td>
    </tr>
    <tr>
      <td>Exported <code>*Handler</code> implementation</td>
      <td><code>handler.ts</code></td>
      <td>Top-level exported <code>ClassDeclaration</code> ending in <code>Handler</code> with an <code>implements *Spec</code> heritage clause (when paired with <code>spec.ts</code> or nested in a two-level slice) and an explicit <code>ServiceResult</code> or <code>*Result</code> return annotation on <code>execute</code>.</td>
    </tr>
    <tr>
      <td>Zero throws across service modules</td>
      <td>All non-test files in <code>lib/services/</code></td>
      <td><code>ts.forEachChild</code> flags every <code>ts.isThrowStatement(node)</code>, distinguishing caught error rethrows (<code>ts.isIdentifier(node.expression)</code>) from raw <code>throw new ...</code> expressions while ignoring comments and string literals automatically.</td>
    </tr>
    <tr>
      <td><code>try</code>-guarded <code>await</code> expressions</td>
      <td><code>handler.ts</code></td>
      <td>Every <code>ts.isAwaitExpression(node)</code> must satisfy <code>isInsideTryBlock(node)</code> so rejected I/O promises cannot escape as unhandled exceptions.</td>
    </tr>
    <tr>
      <td>Zero legacy monoliths</td>
      <td>All non-test files in <code>lib/services/</code></td>
      <td>Any file ending in <code>-service.ts</code> is flagged (when no earlier violations already fired on it) so throw-free legacy monoliths cannot linger or reappear.</td>
    </tr>
  </tbody>
</table>

<p>Checking <code>ts.isThrowStatement(node)</code> across every module in <code>lib/services/</code>, not just <code>handler.ts</code>, closes a common loophole. Earlier in the migration, helper modules like storage adapters sat outside the Spec and Handler directories and still threw raw errors. Removing all pending-migration exemptions in <code>#1532</code> meant that even non-envelope helper files under <code>lib/services/</code> must map failures explicitly instead of throwing.</p>
<p>The public diagnostic entry point <code>checkServiceResultTypes</code> (lines 377 to 420) wraps <code>findServiceContractViolations</code> into a standard <code>DiagnosticCheckResult</code> with ID <code>architecture-service-result-types</code>. When violations occur, it formats each finding as <code>file:line -&gt; issue</code> and fails <code>npm run doctor</code>, <code>npm run quality</code>, and <code>npm run verify</code>.</p>

<h2>Callback-aware try-block walking for database transactions</h2>
<p>A naive AST check for <code>try</code>-guarded <code>await</code> expressions hits a painful false positive the first time a handler runs a multi-statement database transaction. Look at the live telemetry retention handler in <code>lib/services/telemetry/rollup-and-prune-events/handler.ts</code> (lines 46 to 80):</p>

<pre><code class="language-ts">// lib/services/telemetry/rollup-and-prune-events/handler.ts (lines 46-80)
try {
  const counts = await this.db.$transaction(async (transaction) =&gt; {
    const rollupsUpserted = await transaction.$executeRaw\`
      INSERT INTO "TelemetryDailyRollup"
        ("day", "projectSlug", "eventType", "count", "createdAt", "updatedAt")
      SELECT
        date_trunc('day', "createdAt")::date,
        "projectSlug",
        "eventType",
        COUNT(*)::integer,
        CURRENT_TIMESTAMP,
        CURRENT_TIMESTAMP
      FROM "TelemetryEvent"
      WHERE "createdAt" &lt; \${before}
      GROUP BY date_trunc('day', "createdAt")::date, "projectSlug", "eventType"
      ON CONFLICT ("day", "projectSlug", "eventType")
      DO UPDATE SET
        "count" = "TelemetryDailyRollup"."count" + EXCLUDED."count",
        "updatedAt" = CURRENT_TIMESTAMP
    \`;

    const rawEventsDeleted = await transaction.$executeRaw\`
      DELETE FROM "TelemetryEvent" WHERE "createdAt" &lt; \${before}
    \`;

    return { rollupsUpserted, rawEventsDeleted };
  });
  return createSuccess(counts);
} catch (error) {
  return createFailure(
    "RETENTION_FAILED",
    "Telemetry rollup and prune transaction failed",
    { details: error }
  );
}</code></pre>

<p>Inside that transaction callback, both <code>await transaction.$executeRaw</code> statements sit inside an <code>async</code> arrow function, not directly inside the outer <code>try</code> block. If the AST walker stops climbing as soon as it sees any function boundary, it flags both inner awaits as unguarded. Worse, if you try to silence that false positive by wrapping the inner awaits in a nested <code>try</code>/<code>catch</code> that returns a failure value instead of letting the promise reject, Prisma never sees a rejection and commits a half-applied transaction.</p>
<p><code>isInsideTryBlock</code> in <code>lib/dx/doctor/service-contracts.ts</code> (lines 52 to 74) handles this cleanly by distinguishing standalone function declarations from callbacks passed directly into a <code>CallExpression</code>:</p>

<pre><code class="language-ts">// lib/dx/doctor/service-contracts.ts (lines 52-74)
function isInsideTryBlock(node: ts.Node): boolean {
  let current: ts.Node | undefined = node.parent;
  while (current) {
    if (
      ts.isTryStatement(current.parent) &amp;&amp;
      current.parent.tryBlock === current
    ) {
      return true;
    }
    if (ts.isMethodDeclaration(current) || ts.isFunctionDeclaration(current)) {
      return false;
    }
    if (ts.isArrowFunction(current) || ts.isFunctionExpression(current)) {
      // Async callback passed to an awaited call (e.g. await prisma.$transaction(async (tx) =&gt; ...))
      // propagates rejections to the outer call expression; keep walking if parent is CallExpression.
      if (!current.parent || !ts.isCallExpression(current.parent)) {
        return false;
      }
    }
    current = current.parent;
  }
  return false;
}</code></pre>

<p>Two details here matter. First, checking <code>current.parent.tryBlock === current</code> (rather than merely <code>ts.isTryStatement(current.parent)</code>) guarantees that an <code>await</code> placed inside a <code>catch</code> or <code>finally</code> block does not count as guarded. Second, climbing through an <code>ArrowFunction</code> or <code>FunctionExpression</code> only when its parent is a <code>CallExpression</code> lets transaction callbacks propagate rejections naturally to the outer <code>await this.db.$transaction(...)</code> inside the <code>try</code> block, while still rejecting unguarded awaits inside detached helper closures or top-level method bodies.</p>

<h2>The counterintuitive logger rule: why caller-side sanitizeError() is forbidden</h2>
<p>After scanning <code>lib/services/</code>, <code>findServiceContractViolations</code> runs a second pass across five directories: <code>app</code>, <code>components</code>, <code>hooks</code>, <code>lib</code>, and <code>scripts</code> (lines 333 to 365). Before parsing a file, it checks <code>if (!content.includes("sanitizeError")) continue;</code> so files that never mention the sanitizer skip the parser entirely. For files that do mention it, the visitor looks for any call matching <code>isLoggerErrorOrWarnCall</code> (<code>logger.error</code>, <code>logger.warn</code>, or any identifier or property receiver ending in <code>Logger</code>) and searches every argument subtree with <code>findSanitizeErrorCallInNode</code>:</p>

<pre><code class="language-ts">// lib/dx/doctor/service-contracts.ts (lines 76-107, 347-363)
function isLoggerErrorOrWarnCall(node: ts.CallExpression): boolean {
  if (!ts.isPropertyAccessExpression(node.expression)) return false;
  const methodName = node.expression.name.text;
  if (methodName !== "error" &amp;&amp; methodName !== "warn") return false;
  const receiver = node.expression.expression;
  if (ts.isIdentifier(receiver)) {
    return receiver.text === "logger" || receiver.text.endsWith("Logger");
  }
  if (ts.isPropertyAccessExpression(receiver)) {
    return (
      receiver.name.text === "logger" || receiver.name.text.endsWith("Logger")
    );
  }
  return false;
}

function findSanitizeErrorCallInNode(node: ts.Node): ts.CallExpression | null {
  if (
    ts.isCallExpression(node) &amp;&amp;
    ts.isIdentifier(node.expression) &amp;&amp;
    node.expression.text === "sanitizeError"
  ) {
    return node;
  }
  let found: ts.CallExpression | null = null;
  ts.forEachChild(node, (child) =&gt; {
    if (!found) {
      found = findSanitizeErrorCallInNode(child);
    }
  });
  return found;
}</code></pre>

<p>At first glance, banning <code>sanitizeError(err)</code> inside <code>logger.error(...)</code> and <code>logger.warn(...)</code> looks backwards. The <a href="https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html">OWASP Logging Cheat Sheet</a> explicitly advises excluding sensitive internal details like system file paths and raw stack traces from logs, and <a href="https://cwe.mitre.org/data/definitions/209.html">MITRE CWE-209 (Generation of Error Message Containing Sensitive Information)</a> documents how leaking installation pathnames and stack frames aids attackers. So why reject callers who try to sanitize before logging?</p>
<p>The answer lives in the split between <code>lib/logger.ts</code> and <code>lib/error-sanitization.ts</code>. Look at what <code>sanitizeError</code> in <code>lib/error-sanitization.ts</code> (lines 32 to 101) actually does in production:</p>
<ol>
  <li>It checks <code>getClientEnv().NODE_ENV !== "production"</code> and returns the original error untouched in development and tests.</li>
  <li>In production, it creates a brand-new <code>Error</code> instance so it never mutates the caller's object, passes <code>message</code> through <code>sanitizeString</code> (which replaces Windows paths like <code>C:\\Users\\...</code>, Unix system roots like <code>/Users/</code>, <code>/home/</code>, <code>/app/</code>, <code>/var/</code>, <code>/opt/</code>, <code>/tmp/</code>, <code>/usr/</code>, <code>/private/</code>, and any absolute file path ending in common source or asset extensions with <code>[scrubbed]</code>).</li>
  <li>It splits <code>err.stack</code> on newlines and keeps only line 0 (the error header), dropping every deep stack frame.</li>
  <li>It skips any extra property whose key includes <code>trace</code>, <code>frame</code>, or <code>sentry</code>, or whose value is an array, and recursively sanitizes <code>err.cause</code>.</li>
</ol>
<p>Now compare that with <code>StructuredLogger.log</code> in <code>lib/logger.ts</code> (lines 166 to 223):</p>

<pre><code class="language-ts">// lib/logger.ts (lines 166-197)
public log(
  level: LogLevel,
  message: string,
  error?: unknown,
  meta?: Record&lt;string, unknown&gt;
): LogEntry {
  const timestamp = new Date().toISOString();
  const sanitizedMsg =
    typeof message === "string" ? sanitizeString(message) : String(message);
  const consoleErr = error !== undefined ? sanitizeError(error) : undefined;
  const sanitizedMeta = meta ? sanitizeMeta(meta) : undefined;

  const entry: LogEntry = {
    level,
    message: sanitizedMsg,
    timestamp,
    ...(sanitizedMeta &amp;&amp; Object.keys(sanitizedMeta).length &gt; 0
      ? { meta: sanitizedMeta }
      : {}),
    ...(consoleErr !== undefined ? { error: consoleErr } : {}),
  };

  if (this.enableTelemetry &amp;&amp; !meta?.skipTelemetry) {
    this.dispatchTelemetry(level, sanitizedMsg, error, sanitizedMeta);
  }

  if (!this.silent) {
    this.writeToConsole(level, sanitizedMsg, consoleErr, sanitizedMeta);
  }

  return entry;
}</code></pre>

<p>Notice the two different variables passed on lines 189 and 193. <code>this.dispatchTelemetry</code> receives the <strong>raw</strong> <code>error</code> object, which it forwards to <code>Sentry.captureException(error, ...)</code> so Sentry receives the full multi-frame stack trace for source-map symbolication and issue grouping. Meanwhile, <code>this.writeToConsole</code> (and the returned <code>LogEntry</code>) receives <code>consoleErr</code>, which has already passed through <code>sanitizeError(error)</code>, along with <code>sanitizedMsg</code> and <code>sanitizedMeta</code> (where <code>sanitizeMetaValue</code> walks plain objects and arrays up to <code>MAX_META_DEPTH = 5</code>, scrubbing strings and nested <code>Error</code> instances while guarding against circular references).</p>
<p>Because sanitization is centralized inside <code>StructuredLogger.log</code>, calling <code>sanitizeError(err)</code> at the call site adds zero safety for console logs and actively breaks Sentry telemetry. Enforcing that rule in the AST catches both direct calls (<code>logger.error("failed", sanitizeError(err))</code>) and nested wrapper objects (<code>logger.warn("failed", { cause: sanitizeError(err) })</code>) before a PR can merge.</p>

<h2>Locking the verifier down with regression tests</h2>
<p>A static-analysis rule that is not tested against synthetic violations is easy to break during a refactor. Two test suites guard this verifier on <code>main</code>:</p>
<ul>
  <li>In <code>__tests__/dx-doctor.test.ts</code> (lines 1205 to 1340), the <code>checkServiceResultTypes (ADR-0028)</code> block runs 7 unit tests against temporary workspace fixtures and the live repository. They verify that handlers lacking a <code>ServiceResult</code> return type fail, valid handlers pass, raw throws fail across all service modules with no legacy exemption (including formerly exempt modules like <code>blog-service.ts</code>), caught error rethrows and custom error classes are flagged while comments like <code>// throw err;</code> are ignored, non-envelope modules like <code>media-storage.ts</code> cannot throw, throw-free <code>*-service.ts</code> monoliths, missing <code>spec.ts</code> files, missing <code>implements *Spec</code> clauses, unguarded <code>await</code> expressions, and caller-side <code>sanitizeError(err)</code> inside <code>logger.error</code> are all caught in a single pass, and the repository's own service layer passes with zero violations.</li>
  <li>In <code>__tests__/dx-tooling.test.ts</code> (lines 1481 to 1545), workspace exclusion tests write intentionally broken files containing both <code>logger.error("boom", sanitizeError(err))</code> and <code>throw new Error("unhandled")</code> into every path listed in <code>WORKSPACE_EXCLUDED_PATHS</code> as well as nested <code>.agents/worktrees</code>, <code>.claude/worktrees</code>, and <code>.stryker-tmp</code> directories under <code>components/</code> and <code>lib/services/</code>. The test asserts that <code>findServiceContractViolations(tempDir)</code> returns <code>[]</code> and <code>checkServiceResultTypes(tempDir, false).status</code> is <code>"pass"</code>, while keeping tracked <code>.agents/skills</code> directories in scope.</li>
</ul>

<h2>Honest trade-offs to weigh before adopting this pattern</h2>
<p>Syntax-only AST verification is fast and easy to maintain, and it comes with clear limits that you should understand before copying it into your own codebase:</p>
<ul>
  <li><code>typeNodeReferencesResultEnvelope</code> matches the return type text against <code>/\\b(?:ServiceResult|[A-Z][A-Za-z0-9]*Result)\\b/</code> rather than consulting a full <code>ts.TypeChecker</code>. If someone declares <code>type FakeResult = number</code> and returns <code>FakeResult</code>, a syntax-only check accepts it. Pairing this rule with strict TypeScript compilation and the <code>implements *Spec</code> requirement closes accidental drift while keeping the diagnostic pass well under a second.</li>
  <li>Walking through an arrow function whose parent is a <code>CallExpression</code> inside <code>isInsideTryBlock</code> assumes the outer call propagates rejections (like <code>await this.db.$transaction(...)</code> or <code>await Promise.all(...)</code>). If a handler passes an <code>async</code> callback to a fire-and-forget scheduler like <code>setTimeout(async () =&gt; { await work(); }, 0)</code> inside a <code>try</code> block, the outer <code>try</code> will not actually catch that rejection. Tightening the rule to require the enclosing <code>CallExpression</code> itself to be directly awaited (or allowlisting known combinators) is a straightforward upgrade if your handlers use timers or event emitters.</li>
  <li>Splitting 11 domains into 65 paired <code>spec.ts</code> and <code>handler.ts</code> directories adds 130 source files plus paired test files. For a small prototype with three endpoints, that structure is overkill. Once a repository passes a few dozen operations or supports parallel work by multiple engineers and coding agents, the explicit seams and zero-contention directories pay back the extra files quickly.</li>
  <li><code>sanitizeString</code> relies on path-prefix and file-extension regular expressions rather than a full secret scanner. It is built to prevent CWE-209 path and stack leaks in production console output, not to replace secret detection or PII redaction filters in your Sentry <code>beforeSend</code> hook.</li>
</ul>

<h2>Applying the pattern in your own TypeScript repository</h2>
<p>If your TypeScript services mix throwing functions with result objects, or if well-meaning callers keep scrubbing errors before they reach your telemetry pipeline, you do not need a heavy compiler plugin to fix it. Define one small discriminated union result module, put each operational boundary behind a paired <code>spec.ts</code> and <code>handler.ts</code> slice, centralize console sanitization inside your logger while sending raw errors to your exception tracker, and write a 300-line <code>ts.createSourceFile</code> check wired into your local quality gate and CI. Once the rules run in milliseconds and fail on the exact line that broke the boundary, both humans and coding agents stay inside the contract without needing reminders in code review.</p>
`,
};
