import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-91",
  slug: "pre-parse-rate-limits-and-bounded-upstream-timeouts-in-nextjs",
  title:
    "Pre-parse rate limits, generic P2002 conflicts, and bounded upstream timeouts in Next.js",
  dek: "How I moved distributed rate limiting and header guards ahead of JSON parsing in createApiHandler, normalized uncaught Prisma P2002 races to HTTP 409 Conflict, and bounded Resend retries and Vercel Blob fetches with caller-derived timeout budgets.",
  pillar: "field-notes",
  tags: "field-notes, nextjs, rate-limiting, timeouts, prisma, serverless, owasp, http, reliability",
  published: true,
  reading_time_minutes: 16,
  hero_image_url: null,
  created_at: new Date("2026-12-25T23:45:00.000Z"),
  updated_at: new Date("2026-12-25T23:45:00.000Z"),
  body: `
<p>Serverless API handlers usually fail from both ends of the request lifecycle at once. On the inbound side, an unthrottled burst of POST requests forces your runtime to allocate buffers, parse JSON bodies, and run Zod validators before you even notice that the caller already burned through their quota. On the outbound side, a single stalled third-party socket inside a retry worker or media upload holds an invocation open until the platform kills the function mid-flight, leaving database leases dangling and downstream phases skipped.</p>
<p>The <a href="https://owasp.org/API-Security/editions/2023/en/0xa4-unrestricted-resource-consumption/">OWASP API Security Top 10 API4:2023 (Unrestricted Resource Consumption)</a> groups both failure modes under the same root cause: execution paths that accept unbounded work or wait indefinitely on external dependencies without explicit budgets. Treating inbound throttling and outbound timeouts as separate concerns tends to leave quiet gaps between routes. A handler that rejects abusive traffic early can still hang for ten seconds on a stalled storage call, and a well-bounded background worker still wastes CPU if public write routes parse malformed payloads before checking rate limits.</p>
<p>This field note documents how I closed both halves of that boundary on <code>deruiter.dev</code> across two merged changes: commit <code>6981dd547</code> (PR #4516) on the inbound wrapper and commit <code>a9996ec1e</code> (PR #4517) on the outbound email retry and media storage paths. It also builds directly on two earlier posts without repeating their territory. In <a href="/blog/fail-closed-rate-limits-advisory-locks-and-replays">Fail-closed rate limits, Postgres advisory locks, and idempotent replays</a>, each route still called <code>checkDistributedRateLimit</code> manually inside its own handler body and Prisma <code>P2002</code> recovery lived only inside <code>SubmitCaseStudyFeedbackHandler</code> for idempotent replays. In <a href="/blog/svix-webhooks-fail-closed-suppressions-and-skip-locked-email-retries">Raw-body Svix checks, fail-closed suppressions, and SKIP LOCKED email retries</a>, <code>withProviderTimeout</code> was a private helper inside <code>SendRawEmailHandler</code> alone, leaving retry queue dispatches and Vercel Blob fetches without explicit timeout ceilings.</p>

<h2>One resource budget across inbound and outbound boundaries</h2>
<p>A serverless invocation on a Hobby plan has a short wall-clock budget and finite memory. Every millisecond spent parsing a rejected payload or waiting on a dead upstream socket comes out of the same pool. Looking at the request path as a single pipeline makes the invariants easier to reason about:</p>
<ul>
  <li>Inbound requests should fail as cheaply as possible, in a fixed order: authentication first, distributed rate limit second, custom header checks third, and only then <code>req.json()</code> and Zod schema parsing.</li>
  <li>Database unique-constraint races that escape service-level handlers should map to a standard HTTP conflict status rather than leaking domain-specific error copy or falling through to HTTP 500.</li>
  <li>Outbound provider calls should never inherit an infinite default timeout, and callers running inside a tighter execution deadline (like a multi-phase cron run or a 10-second webhook) must be able to clamp the upstream timeout below their remaining wall-clock budget.</li>
</ul>
<p>Putting those rules into shared infrastructure (<code>lib/route-wrapper.ts</code>, <code>lib/services/email/shared.ts</code>, and <code>lib/services/media-storage.ts</code>) removes the temptation for individual route handlers to drift apart as new endpoints are added.</p>

<h2>Inbound boundary: declarative pre-parse stages in createApiHandler</h2>
<p>Before commit <code>6981dd547</code>, any route using <code>createApiHandler</code> with a Zod <code>schema</code> paid the cost of <code>await req.json()</code> and <code>schema.safeParse(body)</code> before the route callback even started executing. That forced public write endpoints to either bypass wrapper validation and parse JSON manually after checking Redis, or accept that rate-limited callers would still exercise the JSON parser and moderation rules on every blocked request.</p>
<p><code>lib/route-wrapper.ts</code> (lines 229 to 307) now exposes two declarative options on <code>ApiWrapperOptions</code>: <code>rateLimit</code> (typed as <code>ApiRateLimitOptions</code>) and <code>preParse</code> (typed as <code>ApiPreParseHook&lt;TPreParse&gt;</code>). Together they define a strict pre-parse stage that runs after authentication and before body or query parsing:</p>

<pre><code class="language-ts">// lib/route-wrapper.ts (lines 502-582, abbreviated)
if (options?.rateLimit) {
  connectionHash = await getConnectionHashFromRequest(req);
  const rateLimitCheck = await checkDistributedRateLimit({
    namespace: options.rateLimit.namespace,
    identifier: connectionHash,
    maxAttempts: options.rateLimit.maxAttempts,
    windowMs: options.rateLimit.windowMs,
    timeoutMs: options.rateLimit.timeoutMs,
  });

  if (rateLimitCheck.status === "unavailable") {
    const response = NextResponse.json(
      {
        error:
          options.rateLimit.unavailableMessage ??
          "Rate limiting service is temporarily unavailable. Please try again later.",
      },
      {
        status: 503,
        headers: rateLimitCheck.headers,
      }
    );
    return finalizeResponse(response, req, options);
  }

  if (rateLimitCheck.status === "rate_limited") {
    const response = NextResponse.json(
      {
        error:
          options.rateLimit.rateLimitedMessage ??
          "Too many submission attempts. Please try again later.",
      },
      {
        status: 429,
        headers: rateLimitCheck.headers,
      }
    );
    return finalizeResponse(response, req, options);
  }

  if (options.rateLimit.attachHeadersOnSuccess) {
    preParseHeaders = { ...rateLimitCheck.headers };
  }
}

if (options?.preParse) {
  const preParseResult = await options.preParse(req, {
    params: resolvedParams,
    connectionHash,
  });
  if (preParseResult instanceof NextResponse) {
    return finalizeResponse(preParseResult, req, options, preParseHeaders);
  }
  if (preParseResult) {
    if (preParseResult.connectionHash !== undefined) {
      connectionHash = preParseResult.connectionHash;
    }
    if (preParseResult.headers) {
      preParseHeaders = {
        ...(preParseHeaders ?? {}),
        ...preParseResult.headers,
      };
    }
    if (preParseResult.data !== undefined) {
      preParseData = preParseResult.data;
    }
    if (preParseResult.response) {
      return finalizeResponse(
        preParseResult.response,
        req,
        options,
        preParseHeaders
      );
    }
  }
}</code></pre>

<p>The exact execution order inside <code>createApiHandler</code> now follows six predictable steps: auth verification (<code>clerk_admin</code> or <code>cron_secret</code>), route parameter resolution, declarative <code>rateLimit</code>, custom <code>preParse</code>, body or query parsing plus Zod validation, and finally the route handler itself. Every exit path, including early HTTP 429, HTTP 503, and custom <code>preParse</code> rejections, passes through <code>finalizeResponse</code> so standard security headers and any route-specific <code>contentSecurityPolicy</code> override are always attached.</p>
<p>Three smaller details in that wrapper eliminated subtle bugs that used to appear when routes wired these checks by hand. First, <code>connectionHash</code> is computed once in the <code>rateLimit</code> stage and forwarded to both <code>preParse</code> and the main handler via <code>context.connectionHash</code>, avoiding redundant hashing on the hot path. Second, <code>finalizeResponse</code> merges collected <code>preParseHeaders</code> onto the final response only when the handler did not already set that header key (<code>if (!response.headers.has(key))</code>), so route-specific headers always win. Third, keeping <code>schema</code> and <code>type</code> declared on <code>createApiHandler</code> preserves <code>wrapped.inputSchema</code> and <code>wrapped.inputType</code>, which <code>scripts/generate-openapi.ts</code> reads to keep <code>openapi.json</code> synchronized with runtime validation.</p>
<p>The status codes emitted by the pre-parse stage follow primary HTTP specifications directly. When a caller exceeds the sliding window, the wrapper returns HTTP 429 Too Many Requests with <code>Retry-After</code> and rate-limit headers, matching <a href="https://www.rfc-editor.org/rfc/rfc6585.html">IETF RFC 6585 Section 4</a>, which defines 429 for rate-limited clients and prohibits caches from storing those responses by default. When Upstash Redis is unavailable in production, the wrapper fails closed with HTTP 503 Service Unavailable as defined in <a href="https://www.rfc-editor.org/rfc/rfc9110.html">IETF RFC 9110 Section 15.6.4</a>, paired with <code>Retry-After</code> backoff guidance under RFC 9110 Section 10.2.3.</p>

<h3>Migrating six public write routes onto the pre-parse pipeline</h3>
<p>Commit <code>6981dd547</code> migrated all six public write endpoints onto the new wrapper hooks so none of them parse untrusted JSON before rate limiting:</p>

<table>
  <thead>
    <tr>
      <th>Endpoint</th>
      <th>Source file</th>
      <th>Pre-parse configuration</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>POST /api/contact</code></td>
      <td><code>app/api/contact/route.ts</code></td>
      <td>Declarative <code>rateLimit</code> (<code>ratelimit:contact</code>, 5 attempts per 600,000 ms)</td>
    </tr>
    <tr>
      <td><code>POST /api/newsletter</code></td>
      <td><code>app/api/newsletter/route.ts</code></td>
      <td>Declarative <code>rateLimit</code> (<code>ratelimit:newsletter</code>, 5 attempts per 600,000 ms)</td>
    </tr>
    <tr>
      <td><code>POST /api/case-studies/feedback</code></td>
      <td><code>app/api/case-studies/feedback/route.ts</code></td>
      <td>Declarative <code>rateLimit</code> (<code>ratelimit:case-study-feedback</code>, 10 attempts per 60,000 ms) plus <code>preParse</code> validating <code>Idempotency-Key</code></td>
    </tr>
    <tr>
      <td><code>POST /api/telemetry</code></td>
      <td><code>app/api/telemetry/route.ts</code></td>
      <td>Custom <code>preParse</code> running <code>CheckTelemetryRateLimitHandler</code> and forwarding headers</td>
    </tr>
    <tr>
      <td><code>POST /api/blog/reactions</code></td>
      <td><code>lib/reaction-route.ts</code> via <code>app/api/blog/reactions/route.ts</code></td>
      <td>Declarative <code>rateLimit</code> (<code>ratelimit:blog-reactions</code>, 10 attempts per 60,000 ms)</td>
    </tr>
    <tr>
      <td><code>POST /api/case-studies/reactions</code></td>
      <td><code>lib/reaction-route.ts</code> via <code>app/api/case-studies/reactions/route.ts</code></td>
      <td>Declarative <code>rateLimit</code> (<code>ratelimit:case-study-reactions</code>, 10 attempts per 60,000 ms)</td>
    </tr>
  </tbody>
</table>

<p>Two of those routes show why having both <code>rateLimit</code> and <code>preParse</code> matters. On <code>POST /api/case-studies/feedback</code>, the declarative <code>rateLimit</code> runs first, and then <code>preParse</code> checks the optional <code>Idempotency-Key</code> header against <code>/^[A-Za-z0-9._:-]{1,128}$/</code>, returning HTTP 400 immediately on a malformed key without reading the request body, or passing <code>{ data: { operationKey } }</code> into the handler. On <code>POST /api/telemetry</code>, telemetry uses its own specialized service handler (<code>CheckTelemetryRateLimitHandler</code>) that returns rate-limit headers on allowed requests too, so a custom <code>preParse</code> hook lets it reject blocked bursts with HTTP 429 before JSON parsing while forwarding its headers onto successful 201 and 202 responses.</p>

<h3>Normalizing uncaught Prisma P2002 errors to HTTP 409 Conflict</h3>
<p>While updating <code>lib/route-wrapper.ts</code>, I also fixed an old wart in the top-level <code>catch</code> block. Previously, the wrapper caught Prisma unique-constraint failures (error code <code>P2002</code>) and returned HTTP 400 with a hardcoded message mentioning a duplicate case study slug. That made sense when the site had a single admin creation route, and made no sense once dozens of public and admin routes shared <code>createApiHandler</code>.</p>
<p>The <a href="https://www.prisma.io/docs/orm/reference/error-reference#p2002">Prisma Client Error Reference</a> defines <code>P2002</code> as a unique-constraint violation on one or more database fields. Under <a href="https://www.rfc-editor.org/rfc/rfc9110.html">IETF RFC 9110 Section 15.5.10</a>, HTTP 409 Conflict indicates that a request could not be completed because of a conflict with the current state of the target resource. When two concurrent writes race past an application check and one hits a database unique index, the payload itself is not syntactically invalid (HTTP 400), and the server did not suffer an unexpected crash (HTTP 500). It is a state conflict.</p>
<p>In <code>lib/route-wrapper.ts</code> (lines 634 to 649), any uncaught <code>P2002</code> error or matching unique-constraint message now maps cleanly to HTTP 409 Conflict with a generic body:</p>

<pre><code class="language-ts">// lib/route-wrapper.ts (lines 634-649)
} catch (err: unknown) {
  // Check for unique constraint failure (e.g. Prisma P2002)
  const errorObj = err as { code?: string; message?: string };
  if (
    errorObj?.code === "P2002" ||
    (typeof errorObj?.message === "string" &&
      errorObj.message.includes("Unique constraint failed"))
  ) {
    const response = NextResponse.json(
      {
        error: "A conflicting resource already exists",
      },
      { status: 409 }
    );
    return finalizeResponse(response, req, options);
  }</code></pre>

<p>Domain handlers that want specialized recovery (such as <code>SubmitCaseStudyFeedbackHandler</code> catching <code>P2002</code> on <code>[connectionHash, operationKey]</code> to return the winning idempotent row) still handle it at the service layer first. The wrapper acts as the consistent safety net for every other route, without leaking internal column names or stale case-study wording to callers.</p>

<h2>Outbound boundary: shared email timeouts and caller-derived deadline clamping</h2>
<p>Inbound protection only solves half of OWASP API4:2023. After commit <code>6981dd547</code> landed, I audited the outbound network paths and found two places where a hung external API could still pin a serverless function until Vercel terminated it: <code>ProcessRetryQueueHandler</code> (which called <code>client.emails.send()</code> without the timeout helper that <code>SendRawEmailHandler</code> already used) and <code>VercelBlobStorageProvider</code> (which passed no abort signal to <code>fetch</code> on upload or delete).</p>
<p>Commit <code>a9996ec1e</code> (PR #4517) started by lifting the timeout constants and helpers out of <code>SendRawEmailHandler</code> into <code>lib/services/email/shared.ts</code> (lines 80 to 124) so every email dispatch path shares the exact same floor, error string, and timer cleanup:</p>

<pre><code class="language-ts">// lib/services/email/shared.ts (lines 80-124)
export const EMAIL_PROVIDER_TIMEOUT_MS = 8_000;
export const MIN_EMAIL_PROVIDER_TIMEOUT_MS = 100;

export function normalizeEmailProviderTimeoutMs(timeoutMs?: number): number {
  if (timeoutMs === undefined || !Number.isFinite(timeoutMs)) {
    return EMAIL_PROVIDER_TIMEOUT_MS;
  }
  return Math.max(MIN_EMAIL_PROVIDER_TIMEOUT_MS, Math.floor(timeoutMs));
}

export async function withProviderTimeout&lt;T&gt;(
  promise: Promise&lt;T&gt;,
  timeoutMs: number
): Promise&lt;T&gt; {
  const effectiveTimeoutMs = normalizeEmailProviderTimeoutMs(timeoutMs);
  // Suppress late unhandled rejections if the provider settles after timeout.
  promise.catch(() =&gt; {});

  let timer: ReturnType&lt;typeof setTimeout&gt; | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise&lt;never&gt;((_resolve, reject) =&gt; {
        timer = setTimeout(() =&gt; {
          reject(
            new Error(
              \`Resend API request timeout after \${effectiveTimeoutMs}ms\`
            )
          );
        }, effectiveTimeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}</code></pre>

<p>Two implementation details in <code>withProviderTimeout</code> are worth calling out because they prevent real production glitches in Node.js. Calling <code>promise.catch(() =&gt; {})</code> before <code>Promise.race</code> attaches a rejection handler to the underlying SDK promise so that if a stalled socket finally resets ten seconds after our timer already rejected, Node does not emit an unhandled promise rejection. And clearing <code>timer</code> inside <code>finally</code> ensures fast 120 ms sends do not leave dangling timers alive in tests or serverless runtimes.</p>
<p><code>normalizeEmailProviderTimeoutMs</code> enforces a 100 ms floor (<code>MIN_EMAIL_PROVIDER_TIMEOUT_MS</code>) and falls back to <code>8_000</code> ms (<code>EMAIL_PROVIDER_TIMEOUT_MS</code>) for <code>undefined</code>, <code>NaN</code>, or <code>Infinity</code>. Without a floor, arithmetic bugs when computing remaining deadline budgets could pass zero or negative milliseconds and cause instant spurious timeouts.</p>

<h3>Wiring ProcessRetryQueueHandler for per-call timeout overrides</h3>
<p>Inside <code>lib/services/email/process-retry-queue/handler.ts</code>, the constructor normalizes an optional default <code>deps?.timeoutMs</code> onto <code>this.timeoutMs</code>, and <code>execute(options)</code> lets any caller override it per invocation (lines 153 to 156):</p>

<pre><code class="language-ts">// lib/services/email/process-retry-queue/handler.ts (lines 153-156 &amp; 435-450)
const providerTimeoutMs =
  options?.timeoutMs !== undefined
    ? normalizeEmailProviderTimeoutMs(options.timeoutMs)
    : this.timeoutMs;

// Inside the leased-row worker loop:
const { error } = await withProviderTimeout(
  client!.emails.send(
    {
      from: item.from,
      to: rawOptions.to,
      replyTo: item.replyTo || undefined,
      subject: item.subject,
      html: item.html,
      text: item.text || undefined,
      tags: rawOptions.tags,
      headers: rawOptions.headers,
    },
    { idempotencyKey: \`portfolio-email-\${item.id}\` }
  ),
  providerTimeoutMs
);</code></pre>

<p>When a retry attempt hits <code>providerTimeoutMs</code>, the thrown error is caught into <code>sendError</code>, which increments <code>attempts</code>, sets <code>status</code> to <code>RETRYING</code> (or <code>FAILED</code> once <code>MAX_RETRY_ATTEMPTS</code> of 5 is reached), records the timeout message in <code>lastError</code>, and releases the 5-minute lease by setting a fresh exponential-backoff <code>nextRetryAt</code>. Because every send still passes the deterministic <code>idempotencyKey</code> (<code>portfolio-email-\${item.id}</code>), a subsequent retry after an ambiguous network timeout will not deliver a duplicate email if Resend actually accepted the first attempt.</p>

<h3>Caller-derived deadline clamping in maintenance and QStash</h3>
<p>A static 8,000 ms timeout is fine for an isolated send, yet far too loose for callers that already operate inside a tighter execution ceiling. Two callers drive <code>ProcessRetryQueueHandler</code> in production, and each now passes a budget derived from its own wall-clock limit:</p>
<ol>
  <li>The daily maintenance pipeline (<code>lib/services/maintenance/run-maintenance-pipeline/handler.ts</code>) runs four sequential phases (<code>telemetry</code>, <code>newsletter</code>, <code>emailRetry</code>, and <code>retention</code>) inside <code>DEFAULT_MAINTENANCE_DEADLINE_MS = 8000</code> with a <code>MAINTENANCE_RESPONSE_RESERVE_MS = 250</code> buffer for serializing the response. <code>runBoundedPhase</code> passes the remaining milliseconds into <code>processEmailRetry(now, remainingMs)</code>, which subtracts <code>EMAIL_RETRY_PHASE_RESERVE_MS = 1_500</code> and clamps the result between 100 ms and 8,000 ms before calling <code>processEmailRetry.execute({ maxBatchSize: EMAIL_RETRY_BATCH_SIZE, now, timeoutMs })</code>. That 1,500 ms reserve leaves room for the follow-up <code>GetRetryQueueHealthHandler</code> query and the final <code>retention</code> phase even if Resend stalls completely.</li>
  <li>The QStash retry webhook (<code>app/api/webhooks/qstash/retry/route.ts</code>) sets <code>export const maxDuration = 10</code> and defines <code>QSTASH_EMAIL_PROVIDER_TIMEOUT_MS = 6_000</code>. It passes <code>{ queueId, maxBatchSize: 1, timeoutMs: 6_000 }</code> into <code>ProcessRetryQueueHandler</code>, preserving 4 seconds of headroom inside the 10-second function limit for QStash signature verification, Postgres lease updates, and scheduling a bounded follow-up delivery if the row remains in <code>RETRYING</code>.</li>
</ol>

<pre><code class="language-ts">// lib/services/maintenance/run-maintenance-pipeline/handler.ts (lines 34 &amp; 165-179)
const EMAIL_RETRY_PHASE_RESERVE_MS = 1_500;

async processEmailRetry(now, remainingMs) {
  try {
    const timeoutMs =
      remainingMs !== undefined
        ? clamp(
            Math.floor(remainingMs - EMAIL_RETRY_PHASE_RESERVE_MS),
            MIN_EMAIL_PROVIDER_TIMEOUT_MS,
            EMAIL_PROVIDER_TIMEOUT_MS
          )
        : EMAIL_PROVIDER_TIMEOUT_MS;
    const retry = await processEmailRetry.execute({
      maxBatchSize: EMAIL_RETRY_BATCH_SIZE,
      now,
      timeoutMs,
    });</code></pre>

<h3>Bounding Vercel Blob fetches with AbortSignal.timeout</h3>
<p>Email retries use <code>Promise.race</code> because the Resend SDK method does not expose a native <code>AbortSignal</code> parameter. Direct HTTP calls to Vercel Blob in <code>lib/services/media-storage.ts</code> (lines 166 to 269) use standard <code>fetch</code>, which means we can cancel the underlying network request cleanly with <a href="https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/timeout_static">MDN AbortSignal.timeout()</a> instead of leaving an orphaned socket open in the background.</p>
<p><code>VercelBlobStorageProvider</code> now defines <code>VERCEL_BLOB_TIMEOUT_MS = 10_000</code> with a private minimum floor <code>MIN_VERCEL_BLOB_TIMEOUT_MS = 100</code>. The constructor accepts an optional <code>timeoutMs</code> override normalized through the same finite-number and floor guard, and both <code>upload()</code> (HTTP PUT) and <code>delete()</code> (HTTP POST) attach <code>signal: AbortSignal.timeout(this.timeoutMs)</code>:</p>

<pre><code class="language-ts">// lib/services/media-storage.ts (lines 167-216, abbreviated)
export const VERCEL_BLOB_TIMEOUT_MS = 10_000;
const MIN_VERCEL_BLOB_TIMEOUT_MS = 100;

export class VercelBlobStorageProvider implements MediaStorageProvider {
  private token: string;
  private readonly timeoutMs: number;

  constructor(token?: string, timeoutMs?: number) {
    this.token = token || getEnv().BLOB_READ_WRITE_TOKEN || "";
    this.timeoutMs =
      timeoutMs !== undefined &amp;&amp; Number.isFinite(timeoutMs)
        ? Math.max(MIN_VERCEL_BLOB_TIMEOUT_MS, Math.floor(timeoutMs))
        : VERCEL_BLOB_TIMEOUT_MS;
  }

  async upload(
    file: Buffer,
    filename: string,
    contentType: string
  ): Promise&lt;MediaStorageResult&lt;MediaUploadResult&gt;&gt; {
    // ...
    const res = await fetch(\`https://blob.vercel-storage.com/\${filename}\`, {
      method: "PUT",
      headers: {
        authorization: \`Bearer \${this.token}\`,
        "x-content-type": contentType,
        "x-add-random-suffix": "false",
      },
      body: new Uint8Array(file),
      signal: AbortSignal.timeout(this.timeoutMs),
    });</code></pre>

<p>When a fetch exceeds <code>this.timeoutMs</code>, the runtime aborts the request with a <code>TimeoutError</code> <code>DOMException</code>. The <code>catch</code> blocks in <code>upload()</code> and <code>delete()</code> translate that abort into structured <code>createFailure("UPLOAD_FAILED", ...)</code> and <code>createFailure("DELETE_FAILED", ...)</code> service results with the original error preserved in <code>details</code>, matching the repository convention that service handlers return typed failures rather than throwing across route boundaries.</p>

<h2>Regression tests that pin the boundary contracts</h2>
<p>Timeout bugs and middleware ordering regressions rarely show up during manual happy-path clicks. Both PRs landed with deterministic Vitest suites that verify the exact failure modes without needing a live Redis outage, a hanging Resend endpoint, or a real Vercel Blob stall:</p>

<table>
  <thead>
    <tr>
      <th>Test suite</th>
      <th>Verified invariants</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>__tests__/api-route-wrapper.test.ts</code> (lines 229 to 436)</td>
      <td>Records exact call order (<code>rateLimit</code>, <code>preParse</code>, <code>req.json</code>, <code>schema</code>, <code>handler</code>), asserts <code>getConnectionHashFromRequest</code> runs once, verifies header forwarding without clobbering handler headers, checks security headers and custom CSP on early 429 and 400 rejections with zero <code>req.json()</code> calls, verifies uncaught Prisma <code>P2002</code> maps to HTTP 409 Conflict, and confirms <code>POST /api/case-studies/feedback</code> exposes <code>inputSchema</code> and <code>inputType</code> for OpenAPI generation.</td>
    </tr>
    <tr>
      <td><code>__tests__/services/email/process-retry-queue/handler.test.ts</code> (lines 320 to 466)</td>
      <td>Uses fake timers to advance to <code>EMAIL_PROVIDER_TIMEOUT_MS</code> on a hanging send, fires a late socket rejection after timeout to verify unhandled-rejection suppression, confirms <code>idempotencyKey</code> preservation and backoff <code>nextRetryAt</code> updates, and verifies per-call <code>timeoutMs</code> overrides plus clamping negative inputs (<code>-50</code>) to <code>MIN_EMAIL_PROVIDER_TIMEOUT_MS</code> (100 ms).</td>
    </tr>
    <tr>
      <td><code>__tests__/maintenance-pipeline.test.ts</code> (lines 424 to 482)</td>
      <td>Drives a deterministic clock against a 7,000 ms deadline where telemetry consumes 1,200 ms and newsletter consumes 800 ms, proving <code>emailRetry</code> receives a clamped <code>timeoutMs</code> strictly below the remaining 4,750 ms budget (and at least 100 ms) so the <code>retention</code> phase still completes.</td>
    </tr>
    <tr>
      <td><code>__tests__/media-storage.test.ts</code> (lines 415 to 472)</td>
      <td>Spies on <code>AbortSignal.timeout</code> to prove <code>VercelBlobStorageProvider</code> clamps a 10 ms constructor argument to 100 ms and returns <code>UPLOAD_FAILED</code> when the signal aborts, while <code>delete()</code> defaults to <code>VERCEL_BLOB_TIMEOUT_MS</code> (10,000 ms) and returns <code>DELETE_FAILED</code> with the <code>TimeoutError</code> attached in <code>details</code>.</td>
    </tr>
  </tbody>
</table>

<h2>Honest trade-offs and operational limits</h2>
<p>Tightening both sides of an API boundary improves worst-case behavior, and it also comes with trade-offs worth acknowledging plainly.</p>
<p>First, <code>withProviderTimeout</code> uses <code>Promise.race</code> rather than true socket cancellation because the Resend SDK call does not accept an <code>AbortSignal</code>. Our handler regains control on schedule and updates Postgres cleanly, while the underlying HTTP connection may linger briefly until the serverless runtime freezes or the remote socket closes. That is still far better than letting the invocation hang until a hard platform timeout, and it is the reason <code>VercelBlobStorageProvider</code> uses <code>AbortSignal.timeout</code> wherever raw <code>fetch</code> is available.</p>
<p>Second, the 1,500 ms <code>EMAIL_RETRY_PHASE_RESERVE_MS</code> in the maintenance pipeline and the 6,000 ms <code>QSTASH_EMAIL_PROVIDER_TIMEOUT_MS</code> in the QStash webhook are engineering estimates tuned to a 10-second Hobby execution ceiling. If Resend latency spikes to seven seconds during a regional slowdown, the QStash webhook will time out that attempt early and defer it to a later retry even if the upstream server would have responded at second seven. On a 10-second function, I prefer an occasional early retry over losing the database lease update and follow-up scheduling to a hard Vercel timeout.</p>
<p>Third, pre-parse rate limiting only protects against work inside the Next.js route handler itself. Extremely large request bodies can still consume edge bandwidth before the function executes, and mapping uncaught Prisma <code>P2002</code> errors to a generic HTTP 409 Conflict intentionally omits the colliding field name so the error handler cannot be used to enumerate existing records or internal schema columns. When a caller legitimately needs richer conflict semantics, the service handler should catch <code>P2002</code> explicitly and return a tailored domain result, the way feedback replay recovery already does.</p>
<p>Taken together, declarative pre-parse hooks, generic conflict normalization, and caller-derived timeout budgets turn resource protection from a per-route afterthought into a default property of the boundary. Every public write route now rejects throttled traffic before touching JSON, every uncaught unique-constraint race speaks standard HTTP 409, and every outbound Resend or Vercel Blob call runs inside a clock budget that matches the caller waiting on it.</p>
`,
};
