import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-47",
  slug: "fail-closed-rate-limits-advisory-locks-and-replays",
  title:
    "Fail-closed rate limits, Postgres advisory locks, and idempotent replays",
  dek: "How three separate defenses keep public serverless POST routes safe under concurrent bursts, Redis outages, and offline retries without dropping legitimate writes or sending duplicate emails.",
  pillar: "field-notes",
  tags: "rate-limiting, redis, postgres, advisory-locks, idempotency, serverless, prisma, http, reliability",
  published: true,
  reading_time_minutes: 10,
  hero_image_url: null,
  created_at: new Date("2026-12-19T21:00:00.000Z"),
  updated_at: new Date("2026-12-19T21:00:00.000Z"),
  body: `
<p>Public write endpoints on serverless infrastructure fail in ways that look fine in local testing and quietly fall apart under real traffic. A reader on a flaky train connection clicks submit twice, or an offline queue flushes the same payload after a timeout, and suddenly you have two rows and two notification emails. A script fires ten parallel POST requests at the exact same millisecond, and every request passes your "one submission per hour" query before the first insert commits. Or your managed Redis instance stalls for four seconds, every request times out, and a fail-open fallback waves the whole burst straight into Postgres while burning through your Sentry quota on timeout stack traces.</p>
<p>I hit versions of all three problems while hardening the public write routes on <code>deruiter.dev</code>: case-study feedback, contact inquiries, newsletter signups, newsletter token confirmations, and reactions. None of them could be solved cleanly by a single library call. Rate limiting in Redis cannot close a database race condition between two allowed requests. A Postgres lock cannot stop a flood of malformed 50 KB payloads from chewing through JSON parsing and moderation before the database even sees a query. And a unique constraint alone cannot tell an offline client whether to retry later or stop sending.</p>
<p>What worked was splitting write safety into three distinct layers that each own one failure mode:</p>
<ul>
  <li>Layer 1 runs a fail-closed distributed sliding-window rate limit in Upstash Redis before JSON parsing or moderation, with a local L1 cache, a strict 1,500 ms timeout budget, and HTTP 503 responses during production Redis outages.</li>
  <li>Layer 2 wraps the replay lookup, cooldown check, and row insert inside a Postgres transaction serialized by <code>pg_advisory_xact_lock</code>, which releases automatically on commit or rollback behind a connection pooler.</li>
  <li>Layer 3 validates an <code>Idempotency-Key</code> header, caps payload shapes at both the HTTP boundary and the service boundary, recovers from Prisma <code>P2002</code> unique constraint races, suppresses duplicate notification emails on replays, and preserves offline queue retries when the server returns HTTP 503.</li>
</ul>
<p>This field note walks through all three layers as they run on <code>main</code>, the exact HTTP and database contracts behind them, the trade-offs I accepted, and the unit tests that prove the concurrency behavior without needing a live Redis or Postgres outage.</p>

<h2>Layer 1: fail-closed distributed rate limiting before parsing</h2>
<p>The cheapest request to reject is the one whose body you never parse. On <code>POST /api/case-studies/feedback</code> (<code>app/api/case-studies/feedback/route.ts</code>), the very first thing the handler does after deriving an anonymous <code>connectionHash</code> from the request is call <code>checkDistributedRateLimit</code> with a budget of 10 attempts per 60 seconds (<code>FEEDBACK_RATE_LIMIT_MAX_ATTEMPTS = 10</code>, <code>FEEDBACK_RATE_LIMIT_WINDOW_MS = 60_000</code>). That check executes before <code>req.json()</code>, before Zod schema validation, and before content moderation. If a caller is already blocked, or if the rate limiter itself is down in production, the route exits immediately without touching the body stream.</p>
<p>That same shared helper in <code>lib/rate-limit.ts</code> now sits in front of five public write modules across the codebase:</p>

<table>
  <thead>
    <tr>
      <th>Route module</th>
      <th>Namespace</th>
      <th>Window budget</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>app/api/case-studies/feedback/route.ts</code></td>
      <td><code>ratelimit:case-study-feedback</code></td>
      <td>10 attempts / 60 s</td>
    </tr>
    <tr>
      <td><code>app/api/contact/route.ts</code></td>
      <td><code>ratelimit:contact</code></td>
      <td>5 attempts / 10 min</td>
    </tr>
    <tr>
      <td><code>app/api/newsletter/route.ts</code></td>
      <td><code>ratelimit:newsletter</code></td>
      <td>5 attempts / 10 min</td>
    </tr>
    <tr>
      <td><code>app/api/newsletter/token-rate-limit.ts</code></td>
      <td><code>ratelimit:newsletter:{confirm,unsubscribe}</code> + <code>:token</code></td>
      <td>20 or 30 per connection hash, plus 10 per SHA-256 token hash / 10 min</td>
    </tr>
    <tr>
      <td><code>lib/reaction-route.ts</code></td>
      <td>Per-resource reaction namespace</td>
      <td>Shared sliding window on reaction POST routes</td>
    </tr>
  </tbody>
</table>

<p>Keeping one module in charge of all five routes means every public write endpoint agrees on three details that usually drift when teams copy rate-limit boilerplate: local caching, timeout handling, and outage semantics.</p>

<h3>L1 ephemeral cache and a 1,500 ms Redis timeout budget</h3>
<p>Calling Upstash Redis over HTTP on every blocked request is a quick way to burn free-tier command quotas during a bot burst. To keep warm serverless instances from paying a network round-trip for already-blocked identifiers, <code>getOrCreateSlidingWindowLimiter</code> in <code>lib/rate-limit.ts</code> caches each <code>Ratelimit</code> instance in a module-scoped <code>limiterCache</code> map alongside its own <code>ephemeralCache = new Map&lt;string, number&gt;()</code>. As the <a href="https://upstash.com/docs/redis/sdks/ratelimit-ts/features">Upstash Ratelimit TypeScript SDK caching documentation</a> explains, initializing <code>ephemeralCache</code> outside the request handler lets a warm function instance remember blocked identifiers and their reset timestamps in memory, rejecting repeat hits without issuing another Redis command.</p>
<p>For requests that do hit Redis, <code>checkDistributedRateLimit</code> wraps <code>limiter.limit(identifier)</code> in <code>withRedisTimeout</code> from <code>lib/redis-timeout.ts</code> with <code>DEFAULT_RATE_LIMIT_TIMEOUT_MS = 1500</code>. The timeout helper races the Redis promise against a timer and always clears that timer in a <code>finally</code> block so a resolved Redis call never leaves a dangling handle keeping the Node event loop alive:</p>

<pre><code class="language-ts">export async function withRedisTimeout&lt;T&gt;(
  promise: Promise&lt;T&gt;,
  ms: number,
  message: string
): Promise&lt;T&gt; {
  let timer: ReturnType&lt;typeof setTimeout&gt; | null = null;
  const timeoutPromise = new Promise&lt;never&gt;((_, reject) =&gt; {
    timer = setTimeout(() =&gt; {
      reject(new RedisTimeoutError(message));
    }, ms);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}</code></pre>

<p>When the 1,500 ms budget runs out, <code>withRedisTimeout</code> throws a dedicated <code>RedisTimeoutError</code>. In <code>lib/rate-limit.ts</code>, catching that error branches on its class:</p>

<pre><code class="language-ts">const isProduction = getEnv().VERCEL_ENV === "production";

const logMessage = \`Distributed rate limit Redis check failed for \${namespace}:\`;
if (err instanceof RedisTimeoutError) {
  logger.warn(logMessage, err, { skipTelemetry: true });
} else {
  logger.error(logMessage, err);
}

if (isProduction) {
  const retryAfterSeconds = Math.min(60, windowSeconds);
  return {
    status: "unavailable",
    limit: maxAttempts,
    remaining: 0,
    resetMs: Date.now() + retryAfterSeconds * 1000,
    retryAfterSeconds,
    headers: {
      "Retry-After": String(retryAfterSeconds),
    },
    source: "redis_error",
  };
}

return evaluateMemoryFallback(namespace, identifier, maxAttempts, windowMs);</code></pre>

<p>Notice the <code>{ skipTelemetry: true }</code> flag on <code>RedisTimeoutError</code>. A brief Upstash hiccup or cold network stall can time out dozens of concurrent requests in a few seconds. Logging a warning keeps the event visible in runtime logs, while skipping Sentry telemetry prevents a transient network blip from exhausting the monthly error budget on a single timeout storm. Unexpected non-timeout errors still go through <code>logger.error</code> so genuine configuration or client bugs surface immediately.</p>

<h3>Why production returns HTTP 503 instead of failing open or returning HTTP 429</h3>
<p>When Redis fails in local development or preview deployments, falling back to <code>evaluateMemoryFallback</code> is convenient because a single process is serving a handful of test requests. In production (<code>getEnv().VERCEL_ENV === "production"</code>), falling back to an in-memory map on serverless functions is effectively failing open: traffic spreads across cold and warm isolates that do not share memory, so an automated burst can flood Postgres and outbound email quotas right when your protective layer is blind.</p>
<p>Returning HTTP 429 on a Redis outage is also the wrong answer, even though it feels close. <a href="https://www.rfc-editor.org/rfc/rfc6585.html">IETF RFC 6585 Section 4</a> defines HTTP 429 Too Many Requests specifically for a client that has sent too many requests in a given amount of time, and requires that caches must not store 429 responses. Telling a well-behaved client that it sent too many requests when the real problem is an internal Redis timeout lies about fault ownership and breaks client retry logic that treats 4xx errors as client-side throttling.</p>
<p>Instead, <code>checkDistributedRateLimit</code> returns <code>status: "unavailable"</code> with a capped <code>Retry-After</code> header (<code>Math.min(60, windowSeconds)</code>), and all five route modules map that status to HTTP 503 Service Unavailable. That matches <a href="https://www.rfc-editor.org/rfc/rfc9110.html">IETF RFC 9110 Section 15.6.4</a>, which defines 503 for a server temporarily unable to handle a request due to overload or maintenance expected to clear after a delay, paired with RFC 9110 Section 10.2.3 for <code>Retry-After</code> delay-seconds. When Redis is healthy and the caller actually exceeds its sliding-window allowance, the route returns HTTP 429 along with <code>X-RateLimit-Limit</code>, <code>X-RateLimit-Remaining</code>, <code>X-RateLimit-Reset</code>, and <code>Retry-After</code>. Clients, browser offline queues, and operators can tell the two states apart without guessing.</p>

<h2>Layer 2: transaction-scoped Postgres advisory locks</h2>
<p>Even with a working Redis sliding window, an allowed caller can still send two simultaneous POST requests to <code>/api/case-studies/feedback</code>. The feedback route allows up to 10 attempts per minute at the HTTP layer so a user can fix validation typos or submit feedback on different case studies, while the business rule in <code>SubmitCaseStudyFeedbackHandler</code> enforces a 1-hour cooldown per <code>(caseStudySlug, connectionHash)</code> pair.</p>
<p>Without serialization in the database, that 1-hour cooldown is a textbook time-of-check to time-of-use (TOCTOU) race. Request A and Request B arrive 2 milliseconds apart. Both query <code>CaseStudyFeedback</code> for any row matching <code>(caseStudySlug, connectionHash)</code> with <code>createdAt &gt;= oneHourAgo</code>. Both see zero rows. Both call <code>create</code>. Now the table holds two rows from the same reader inside the same second, and both requests trigger notification emails.</p>

<h3>Serializing the check-and-insert inside prisma.$transaction</h3>
<p><code>SubmitCaseStudyFeedbackHandler</code> in <code>lib/services/case-study/submit-case-study-feedback/handler.ts</code> closes that gap by running the replay lookup, the 1-hour cooldown query, and the row insert inside a single <code>prisma.$transaction</code> guarded by a transaction-scoped PostgreSQL advisory lock:</p>

<pre><code class="language-ts">this.runInTransaction = (fn) =&gt;
  prisma.$transaction((tx) =&gt;
    fn({
      feedback:
        tx.caseStudyFeedback as unknown as SubmitCaseStudyFeedbackPrismaPort,
      acquireLock: (lockKey: string) =&gt;
        tx.$executeRaw\`SELECT pg_advisory_xact_lock(hashtextextended(\${lockKey}, 0))\`.then(
          () =&gt; undefined
        ),
    })
  );</code></pre>

<p>Inside <code>execute</code>, the handler computes a deterministic lock key scoped to the case study and anonymous connection hash, acquires the lock first, and only then runs the read and write steps:</p>

<pre><code class="language-ts">const lockKey = \`case-study-feedback:\${caseStudySlug}:\${connectionHash}\`;

return await this.runInTransaction(async ({ feedback, acquireLock }) =&gt; {
  await acquireLock(lockKey);

  const replay = await findReplay(feedback);
  if (replay) return accepted(replay, true);

  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const existing = await feedback.findFirst({
    where: {
      caseStudySlug,
      connectionHash,
      createdAt: { gte: oneHourAgo },
    },
  });

  if (existing) {
    return createFailure(
      "RATE_LIMITED",
      "Feedback already submitted for this case study. Please try again later.",
      { recoverable: true }
    );
  }

  const created = await feedback.create({
    data: {
      caseStudySlug,
      takeaways: JSON.stringify(takeaways),
      comments,
      connectionHash,
      ...(operationKey ? { operationKey } : {}),
    },
  });
  return accepted(created, false);
});</code></pre>

<p>The <a href="https://www.postgresql.org/docs/current/functions-admin.html#FUNCTIONS-ADVISORY-LOCKS">PostgreSQL System Administration Functions documentation</a> defines <code>pg_advisory_xact_lock(key bigint)</code> as acquiring an exclusive transaction-level advisory lock, waiting if another transaction already holds the same 64-bit key. Passing <code>hashtextextended(\${lockKey}, 0)</code> converts our human-readable string key into a 64-bit <code>bigint</code> with a fixed seed of <code>0</code>, avoiding manual integer registries while keeping the key space wide.</p>
<p>When Request A and Request B arrive together for the same <code>(caseStudySlug, connectionHash)</code>, Postgres lets one transaction hold the lock and blocks the second until the first commits. By the time Request B wakes up and runs its queries, Request A's committed row is already visible. If Request B carried the same <code>operationKey</code>, <code>findReplay</code> finds Request A's row and returns it as a clean replay. If Request B carried a different key (or no key), the 1-hour cooldown query finds Request A's row and returns <code>RATE_LIMITED</code>, which the route maps to HTTP 429. Either way, only one row lands in the table.</p>

<h3>Why transaction-scoped locks matter behind serverless connection poolers</h3>
<p>PostgreSQL offers both session-level advisory locks (<code>pg_advisory_lock</code>) and transaction-level advisory locks (<code>pg_advisory_xact_lock</code>). Choosing the wrong one in a serverless Postgres setup is an easy way to deadlock your own pool.</p>
<p>According to <a href="https://www.postgresql.org/docs/current/explicit-locking.html#ADVISORY-LOCKS">PostgreSQL Explicit Locking Section 13.3.5 (Advisory Locks)</a>, session-level advisory locks do not honor transaction rollback and stay held until the application explicitly releases them or the database session terminates. Behind a connection pooler like PgBouncer or Neon's pooled endpoint, backend sessions live much longer than a single HTTP request. If a serverless function throws an uncaught error, hits a timeout, or returns early before calling <code>pg_advisory_unlock</code>, that session-level lock stays pinned to the pooled connection and blocks unrelated requests that later hash to the same key.</p>
<p>Transaction-level advisory locks eliminate that failure mode by design. PostgreSQL automatically releases <code>pg_advisory_xact_lock</code> when the enclosing transaction commits or rolls back, with no separate cleanup statement to forget or drop during a crash. Every lock has a strict lifetime equal to one short Prisma transaction.</p>

<h2>Layer 3: idempotent replay safety, payload bounds, and offline retries</h2>
<p>Rate limits and advisory locks stop abuse and race conditions, but a public write API still has to behave sensibly when legitimate clients retry. A browser tab can lose connectivity right after the server commits a feedback row and right before the HTTP 201 response reaches the client. When the offline queue flushes that item a minute later, the server has to recognize the retry instead of rejecting it with a 1-hour cooldown HTTP 429 or inserting a duplicate row.</p>

<h3>Validating Idempotency-Key and backing it with a composite unique index</h3>
<p>The <a href="https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/">IETF HTTPAPI Working Group draft for the Idempotency-Key HTTP header</a> (<code>draft-ietf-httpapi-idempotency-key-header</code>) specifies a request header that makes non-idempotent methods like POST fault-tolerant across retries. In <code>app/api/case-studies/feedback/route.ts</code>, the route reads <code>req.headers.get("idempotency-key")</code> right after the rate-limit check and validates it against a tight regular expression before parsing JSON:</p>

<pre><code class="language-ts">const IDEMPOTENCY_KEY = /^[A-Za-z0-9._:-]{1,128}$/;

const rawKey = req.headers.get("idempotency-key");
if (rawKey !== null &amp;&amp; !IDEMPOTENCY_KEY.test(rawKey)) {
  return NextResponse.json(
    { error: "Invalid Idempotency-Key header" },
    { status: 400 }
  );
}
const operationKey = rawKey ?? undefined;</code></pre>

<p>Rejecting whitespace, control characters, and oversized headers up front keeps malformed keys out of Postgres indexes and logs. In <code>prisma/schema.prisma</code>, the <code>CaseStudyFeedback</code> model stores that header value in an optional <code>operationKey</code> column backed by a composite unique index scoped to the caller:</p>

<pre><code class="language-prisma">model CaseStudyFeedback {
  id             String   @id @default(cuid())
  caseStudySlug  String
  takeaways      String
  comments       String
  connectionHash String
  operationKey   String?
  createdAt      DateTime @default(now())

  @@unique([connectionHash, operationKey])
  @@index([caseStudySlug])
  @@index([connectionHash])
  @@index([caseStudySlug, createdAt])
  @@index([caseStudySlug, connectionHash, createdAt])
}</code></pre>

<p>Scoping the unique constraint to <code>[connectionHash, operationKey]</code> matters for two reasons. First, two different readers who happen to generate the same short client key never collide with each other. Second, in PostgreSQL, <code>NULL</code> values in a nullable unique column do not conflict, so callers that omit <code>Idempotency-Key</code> continue to work normally without interfering with keyed submissions.</p>

<h3>Recovering from Prisma P2002 and suppressing duplicate emails</h3>
<p>Inside <code>SubmitCaseStudyFeedbackHandler</code>, the advisory lock key is <code>case-study-feedback:\${caseStudySlug}:\${connectionHash}</code>. What if the same client accidentally reuses an <code>operationKey</code> across two different case study slugs in parallel, or what if a unit test injects a mock port without a transaction lock? The composite unique index <code>@@unique([connectionHash, operationKey])</code> acts as the final backstop. If <code>feedback.create</code> throws a Prisma <code>P2002</code> unique constraint error, the handler catches it using <code>isPrismaUniqueViolation</code> from <code>lib/services/case-study/shared.ts</code>, queries the winning row, and returns it with <code>replayed: true</code>:</p>

<pre><code class="language-ts">catch (dbErr) {
  if (operationKey &amp;&amp; isPrismaUniqueViolation(dbErr)) {
    try {
      const winner = await findReplay(this.feedback);
      if (winner) return accepted(winner, true);
    } catch (replayErr) {
      return createFailure(
        "STORAGE_UNAVAILABLE",
        "Case study feedback storage is temporarily unavailable.",
        { recoverable: true, details: replayErr }
      );
    }
  }
  return createFailure(
    "STORAGE_UNAVAILABLE",
    "Case study feedback storage is temporarily unavailable.",
    { recoverable: true, details: dbErr }
  );
}</code></pre>

<p>That <code>replayed</code> boolean flows straight back to <code>app/api/case-studies/feedback/route.ts</code>, where it controls side effects. Notification emails only fire when a new row was actually stored:</p>

<pre><code class="language-ts">if (!result.data.replayed) {
  new SendFeedbackNotificationHandler()
    .execute({
      caseStudySlug: data.caseStudySlug,
      takeaways: data.takeaways,
      comments: data.comments,
      connectionHash,
      submittedAt: new Date(),
    })
    .catch((err) =&gt; {
      logger.error("Non-blocking feedback email dispatch error:", err);
    });
}</code></pre>

<p>The client still receives HTTP 201 with the stored feedback payload so its offline queue marks the item as delivered, while my inbox and Resend daily email quota only see one message per unique submission.</p>

<h3>Dual-layer payload bounds and offline retry preservation</h3>
<p><a href="https://api-security.owasp.org/editions/2023/en/0xa4-unrestricted-resource-consumption/">OWASP API Security Top 10 API4:2023 (Unrestricted Resource Consumption)</a> highlights how missing rate limits and unbounded request payloads let automated traffic drive CPU, memory, and storage costs up even when every individual field looks syntactically valid. On this endpoint, payload bounds live at two boundaries rather than one:</p>
<ul>
  <li>At the HTTP edge, <code>FeedbackSubmissionSchema</code> in <code>lib/schemas.ts</code> caps <code>caseStudySlug</code> at 120 lowercase kebab-case characters, caps <code>takeaways</code> at 1 to 10 trimmed strings of at most 120 characters each, caps <code>comments</code> at 3 to 2,000 characters, and runs tone moderation via <code>validateConstructiveContent</code>.</li>
  <li>At the domain service boundary, <code>SubmitCaseStudyFeedbackInputSchema</code> in <code>lib/services/case-study/submit-case-study-feedback/spec.ts</code> re-enforces those same structural limits (max 120-character slug, max 10 takeaways of 120 characters, max 2,000-character comments, max 128-character <code>connectionHash</code> and <code>operationKey</code>) so no internal caller can bypass the HTTP route and persist oversized rows.</li>
</ul>
<p>Those three layers also fit cleanly with the browser offline queue. When either Layer 1 (Redis outage) or Layer 2 (Postgres outage) returns HTTP 503, the offline dispatcher classifies 503 as a transient failure, increments the item's retry counter, and leaves the submission queued with the same <code>Idempotency-Key</code>. Once Redis and Postgres recover, the next flush either inserts the row cleanly or replays the existing row if an earlier attempt had already committed before the network dropped.</p>

<h2>How automated tests prove the concurrency contract</h2>
<p>Concurrency bugs are miserable to verify manually because timing depends on network jitter. Instead of hoping two manual curl calls overlap, three Vitest suites in the repository test every failure path deterministically.</p>
<p>First, <code>__tests__/services/case-study/submit-case-study-feedback/handler.test.ts</code> exercises <code>SubmitCaseStudyFeedbackHandler</code> with an injected <code>runInTransaction</code> runner that maintains a per-key promise chain simulating <code>pg_advisory_xact_lock</code>, combined with a 10 ms <code>setTimeout</code> yield inside <code>findFirst</code>. That artificial yield would guarantee a TOCTOU double-insert if lock acquisition were missing or out of order. Firing two concurrent submissions for the same <code>(caseStudySlug, connectionHash)</code> via <code>Promise.all</code> verifies that both acquire <code>case-study-feedback:crf-studio:conn-race</code> before <code>findFirst</code> runs, exactly one row is created, and the second call fails with <code>RATE_LIMITED</code>. Immediately afterward, firing two concurrent submissions with the same <code>operationKey</code> (<code>"op-same"</code>) proves that both succeed, return the exact same feedback ID, produce <code>[false, true]</code> for their <code>replayed</code> flags, and add only one more row to storage.</p>
<p>Second, <code>__tests__/case-study-feedback-api.test.ts</code> tests the HTTP contract end to end: it spies on <code>req.json</code> and <code>validateConstructiveContent</code> to assert that HTTP 429 and fail-closed HTTP 503 responses return before JSON parsing or moderation ever run; it rejects oversized slugs (121 chars), 11 takeaways, oversized takeaway items (121 chars), and malformed <code>Idempotency-Key</code> values containing spaces with HTTP 400; it proves that a replay with <code>feedback_1:0</code> returns HTTP 201 and fires <code>SendFeedbackNotificationHandler</code> exactly once while a second key <code>feedback_2:0</code> hits the 1-hour HTTP 429 cooldown; and it wires a 503 response directly into <code>createOfflineDispatcher</code> to prove the queued item stays pending with <code>retries: 1</code>.</p>
<p>Third, <code>__tests__/email-quota-and-rate-limit.test.ts</code> verifies Layer 1 across routes: it asserts that <code>checkDistributedRateLimit</code> constructs <code>Ratelimit</code> with a <code>Map</code> <code>ephemeralCache</code> and environment-scoped prefix (such as <code>preview:ratelimit:contact</code>), emits HTTP 429 with <code>Retry-After</code> and <code>X-RateLimit-*</code> headers when the sliding window is exhausted, and fails closed with HTTP 503 and <code>Retry-After: 60</code> across <code>/api/case-studies/feedback</code>, <code>/api/contact</code>, and <code>/api/newsletter</code> when <code>VERCEL_ENV</code> is <code>"production"</code> and Redis throws.</p>

<h2>Trade-offs I accepted</h2>
<p>Every defensive layer has a cost, and it is better to name those costs up front than pretend the design is free:</p>
<ul>
  <li>Failing closed with HTTP 503 during a production Redis outage trades short-term write availability for strict write safety. If Upstash goes down for five minutes, legitimate readers cannot submit a contact form or feedback during that window (though the offline queue holds feedback locally and retries). For a personal engineering site running on free-tier database and email quotas, brief 503 downtime is far cheaper than an unthrottled spam burst exhausting Neon or Resend.</li>
  <li>Acquiring <code>pg_advisory_xact_lock</code> per <code>(caseStudySlug, connectionHash)</code> adds a small round-trip inside the transaction and serializes concurrent submits from the same client on the same case study. Because the critical section only runs two indexed lookups and one insert, lock hold time is a few milliseconds, and unrelated visitors never block each other.</li>
  <li>Hashing string lock keys into 64-bit integers with <code>hashtextextended(\${lockKey}, 0)</code> carries a theoretical birthday collision probability across unrelated keys. With 64 bits of output space and low-concurrency public form traffic, the odds of two active transactions colliding on the same integer at the same millisecond are negligible, and the worst-case consequence of a collision is a few milliseconds of extra wait time rather than corrupted data.</li>
</ul>

<h2>Takeaways for serverless write APIs</h2>
<p>If you maintain public POST routes on serverless functions backed by Redis and Postgres, four practices carry over cleanly regardless of framework:</p>
<ul>
  <li>Run distributed rate limiting before parsing request bodies, cache blocked keys in a module-scoped <code>Map</code> on warm instances, and bound Redis calls with an explicit timeout that cleans up its timer in <code>finally</code>.</li>
  <li>Separate client throttling (HTTP 429) from rate-limiter outages (HTTP 503 with <code>Retry-After</code>), and keep routine Redis timeouts out of your error-tracking quota so an infrastructure blip does not blind your alerts.</li>
  <li>When enforcing cooldowns or check-then-insert invariants in Postgres behind a connection pooler, serialize the transaction with <code>pg_advisory_xact_lock</code> rather than session-level advisory locks so locks cannot leak on crashes or early returns.</li>
  <li>Pair an <code>Idempotency-Key</code> header with a caller-scoped composite unique index, recover from unique violations as clean replays, and gate side effects like outbound emails on <code>!replayed</code> so retries stay harmless.</li>
</ul>
    `.trim(),
};
