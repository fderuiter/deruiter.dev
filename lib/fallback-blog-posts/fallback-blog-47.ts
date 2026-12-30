import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-47",
  slug: "fail-closed-rate-limits-advisory-locks-and-replays",
  title:
    "Fail-Closed Rate Limits, Postgres Advisory Locks, and Idempotent Replays",
  dek: "How three separate defenses keep public serverless POST routes safe under concurrent bursts, Redis outages, and offline retries without dropping legitimate writes or sending duplicate emails.",
  pillar: "field-notes",
  tags: "rate-limiting, redis, postgres, advisory-locks, idempotency, serverless, prisma, http, reliability",
  published: true,
  reading_time_minutes: 15,
  hero_image_url: null,
  created_at: new Date("2026-12-19T21:00:00.000Z"),
  updated_at: new Date("2026-12-30T22:48:00.000Z"),
  body: `
<p>Public write endpoints on serverless infrastructure fail in ways that look completely fine in local testing and quietly fall apart under real traffic. A reader on a flaky train connection clicks submit twice, or an offline browser queue flushes the same payload after a timeout, and suddenly you have two database rows and two notification emails. A script fires ten parallel POST requests in the same millisecond, and every request passes your "one submission per hour" check before the first insert commits. Or your managed Redis instance stalls for four seconds, every request times out, and a fail-open fallback waves the whole burst straight into Postgres while burning through your error-tracking quota on timeout stack traces.</p>

<p>I hit versions of all three problems while hardening the public write routes on this site, covering case-study feedback, contact inquiries, newsletter signups, newsletter token confirmations, and reactions. None of them could be solved cleanly by a single library call. Rate limiting in Redis cannot close a database race condition between two allowed requests. A Postgres lock cannot stop a flood of malformed 50-kilobyte payloads from chewing through JSON parsing and content moderation before the database even sees a query. And a unique constraint alone cannot tell an offline client whether to retry later or stop sending.</p>

<p>What worked was splitting write safety into three distinct layers that each own one failure mode:</p>

<ul>
  <li>Layer 1 runs a fail-closed distributed sliding-window rate limit in Upstash Redis before JSON parsing or content moderation, with an in-memory local cache on warm isolates, a strict 1,500-millisecond timeout budget, and HTTP 503 responses during production Redis outages.</li>
  <li>Layer 2 wraps the replay lookup, cooldown check, and row insert inside a single Postgres transaction serialized by a transaction-scoped advisory lock, which releases automatically on commit or rollback behind a connection pooler.</li>
  <li>Layer 3 validates an Idempotency-Key header before parsing JSON, enforces payload bounds at both the HTTP edge and the domain service boundary, recovers from unique-constraint races as clean replays, suppresses duplicate notification emails on replays, and preserves offline queue retries when the server returns HTTP 503.</li>
</ul>

<p>This field note walks through all three layers, the HTTP and database contracts behind them, the trade-offs I accepted, and the deterministic unit tests that prove the concurrency behavior without needing a live Redis or Postgres outage. For adjacent production hardening patterns, see my notes on <a href="/blog/pre-parse-rate-limits-and-bounded-upstream-timeouts-in-nextjs">pre-parse rate limits and bounded upstream timeouts in Next.js</a> and <a href="/blog/svix-webhooks-fail-closed-suppressions-and-skip-locked-email-retries">raw-body webhook checks and SKIP LOCKED email retries</a>.</p>

<h2>Layer 1: fail-closed distributed rate limiting before parsing</h2>

<p>The cheapest request to reject is the one whose body you never parse. On the case-study feedback endpoint, the very first step after deriving an anonymous connection hash from the incoming request is checking the distributed rate limit against a budget of 10 attempts per 60 seconds. That check executes before reading the JSON stream, before schema validation, and before content moderation. If a caller is already throttled, or if the rate limiter itself is unreachable in production, the route exits immediately without touching the request body.</p>

<p>One shared rate-limiting module sits in front of all five public write surfaces across the site so they share identical timeout, caching, and outage semantics:</p>

<table>
  <thead>
    <tr>
      <th>Public write surface</th>
      <th>Scope</th>
      <th>Sliding-window budget</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Case-study feedback</td>
      <td>Per connection hash</td>
      <td>10 attempts per 60 seconds</td>
    </tr>
    <tr>
      <td>Contact inquiries</td>
      <td>Per connection hash</td>
      <td>5 attempts per 10 minutes</td>
    </tr>
    <tr>
      <td>Newsletter signups</td>
      <td>Per connection hash</td>
      <td>5 attempts per 10 minutes</td>
    </tr>
    <tr>
      <td>Newsletter token confirmation and unsubscribe</td>
      <td>Per connection hash plus per SHA-256 token hash</td>
      <td>20 or 30 per connection hash, plus 10 per token hash per 10 minutes</td>
    </tr>
    <tr>
      <td>Article and project reactions</td>
      <td>Per resource and connection hash</td>
      <td>Shared sliding window on reaction POST routes</td>
    </tr>
  </tbody>
</table>

<p>Centralizing all five routes behind one shared gate prevents the subtle drift that creeps in when teams copy rate-limit boilerplate from one handler to another. Every public write route agrees on local caching, timeout budgets, telemetry filtering, and outage status codes.</p>

<h3>Local ephemeral caching and a 1,500-millisecond Redis timeout</h3>

<p>Calling Upstash Redis over HTTP on every blocked request is a fast way to exhaust free-tier command quotas during a bot burst. To keep warm serverless instances from paying a network round-trip for identifiers that are already blocked, the shared limiter caches each sliding-window limiter instance in module scope alongside a local in-memory map. As the <a href="https://upstash.com/docs/redis/sdks/ratelimit-ts/features">Upstash Ratelimit TypeScript SDK caching documentation</a> explains, initializing an ephemeral cache outside the request handler allows a warm isolate to remember blocked identifiers and their reset timestamps in memory, rejecting repeat hits without issuing another Redis command.</p>

<p>For requests that do reach Redis, the rate-limit check races the remote call against a 1,500-millisecond timer and always clears that timer in a finally block so a fast Redis response never leaves a dangling handle keeping the Node event loop alive. When the 1,500-millisecond budget expires, the timeout helper throws a dedicated timeout error class rather than a generic network error.</p>

<p>That distinction matters for observability. A brief Redis hiccup or cold network stall can time out dozens of concurrent requests within a few seconds. Logging a warning keeps the event visible in runtime logs while explicitly skipping external error telemetry so a transient network blip cannot exhaust a monthly Sentry quota in one timeout storm. Unexpected non-timeout errors still log at error level with full telemetry so genuine configuration or client bugs surface immediately.</p>

<h3>Why production returns HTTP 503 instead of failing open or returning HTTP 429</h3>

<p>When Redis fails in local development or preview deployments, falling back to an in-memory map is convenient because a single process serves a handful of test requests. In production, falling back to per-isolate memory on serverless functions is effectively failing open: traffic spreads across cold and warm isolates that share no state, allowing an automated burst to flood Postgres and outbound email quotas right when the protective layer is blind.</p>

<p>Returning HTTP 429 during a Redis outage is also the wrong contract, even though it looks tempting at first glance. <a href="https://www.rfc-editor.org/rfc/rfc6585.html">IETF RFC 6585 Section 4</a> defines HTTP 429 Too Many Requests specifically for a client that has sent too many requests in a given time window, and requires that caches not store 429 responses. Telling a well-behaved client that it sent too many requests when the real fault is an internal Redis timeout lies about fault ownership and breaks client retry logic that treats 4xx errors as client-side throttling.</p>

<p>Instead, a production Redis failure returns an unavailable status paired with a capped Retry-After header (at most 60 seconds, or the window length if shorter), and all five write routes map that status to HTTP 503 Service Unavailable. That aligns with <a href="https://www.rfc-editor.org/rfc/rfc9110.html">IETF RFC 9110 Section 15.6.4</a>, which defines 503 for a server temporarily unable to handle a request due to overload or maintenance expected to clear after a delay, paired with RFC 9110 Section 10.2.3 for Retry-After delay-seconds. When Redis is healthy and a caller actually exceeds its sliding-window allowance, the route returns HTTP 429 with standard rate-limit headers and Retry-After. Clients, browser offline queues, and operators can tell throttling apart from infrastructure unavailability without guessing.</p>

<h2>Layer 2: transaction-scoped Postgres advisory locks</h2>

<p>Even with a healthy Redis sliding window, an allowed caller can still send two simultaneous POST requests to the case-study feedback endpoint. The HTTP layer allows up to 10 attempts per minute so a reader can fix validation typos or submit feedback on different case studies, while the domain service enforces a one-hour cooldown per pair of case-study slug and anonymous connection hash.</p>

<p>Without serialization inside Postgres, that one-hour cooldown is a textbook time-of-check to time-of-use race. Request A and Request B arrive two milliseconds apart. Both query the feedback table for any row matching the same case study and connection hash created within the last hour. Both see zero rows. Both insert a new row. Now the table holds two rows from the same reader inside the same second, and both requests fire outbound notification emails.</p>

<h3>Serializing the replay lookup, cooldown check, and insert</h3>

<p>The feedback write service closes that race by running the replay lookup, the one-hour cooldown query, and the row insert inside a single database transaction guarded by a transaction-scoped PostgreSQL advisory lock. As the first step inside the transaction, the service constructs a deterministic lock key from the case-study slug and anonymous connection hash, hashes that string into a 64-bit integer with a fixed seed, and acquires an exclusive transaction-level advisory lock.</p>

<p>The <a href="https://www.postgresql.org/docs/current/functions-admin.html#FUNCTIONS-ADVISORY-LOCKS">PostgreSQL System Administration Functions documentation</a> defines transaction-level advisory locks as acquiring an exclusive lock on a 64-bit integer key and waiting if another transaction already holds the same key. Hashing a human-readable string key into 64 bits avoids maintaining a manual registry of magic integer lock IDs while keeping the key space wide.</p>

<p>When Request A and Request B arrive together for the same case study and connection hash, Postgres lets one transaction hold the lock and blocks the second until the first commits. By the time Request B wakes up and runs its queries, Request A's committed row is already visible. If Request B carried the same idempotency key, the replay lookup finds Request A's row and returns it as a clean replay. If Request B carried a different key or no key at all, the one-hour cooldown check finds Request A's row and returns a rate-limited failure, which the HTTP route maps to HTTP 429. Either way, only one row lands in the table.</p>

<h3>Why transaction-scoped locks matter behind serverless connection poolers</h3>

<p>PostgreSQL provides both session-level advisory locks and transaction-level advisory locks. Picking the session-level variant in a serverless Postgres architecture is an easy way to deadlock your own connection pool.</p>

<p>According to <a href="https://www.postgresql.org/docs/current/explicit-locking.html#ADVISORY-LOCKS">PostgreSQL Explicit Locking Section 13.3.5 (Advisory Locks)</a>, session-level advisory locks do not honor transaction rollback and remain held until the application explicitly releases them or the database session terminates. Behind a connection pooler like PgBouncer or Neon's pooled endpoint, backend sessions outlive individual HTTP requests by minutes or hours. If a serverless function throws an uncaught error, hits a timeout, or returns early before explicitly releasing a session lock, that lock stays pinned to the pooled connection and blocks unrelated future requests that hash to the same key.</p>

<p>Transaction-level advisory locks eliminate that failure mode by design. PostgreSQL releases the lock automatically the moment the enclosing transaction commits or rolls back, with no separate release statement to forget or drop during a crash. Every lock has a strict lifetime equal to one short database transaction.</p>

<h2>Layer 3: idempotent replay safety, payload bounds, and offline retries</h2>

<p>Rate limits and advisory locks stop abuse and concurrent races, yet a public write API still needs to behave gracefully when legitimate clients retry. A browser tab can lose connectivity right after the server commits a feedback row and right before the HTTP 201 response reaches the client. When the offline queue flushes that item a minute later, the server must recognize the retry instead of rejecting it with a one-hour cooldown HTTP 429 or inserting a duplicate row.</p>

<h3>Validating Idempotency-Key and backing it with a composite unique index</h3>

<p>The <a href="https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/">IETF HTTPAPI Working Group draft for the Idempotency-Key HTTP header</a> specifies a request header that makes non-idempotent methods like POST fault-tolerant across retries. Right after the rate-limit check and before parsing JSON, the feedback route reads the Idempotency-Key header and validates it against a strict allowlist pattern: 1 to 128 ASCII letters, digits, periods, underscores, colons, or hyphens. Rejecting whitespace, control characters, and oversized headers up front returns HTTP 400 immediately and keeps malformed keys out of Postgres indexes and logs.</p>

<p>In Postgres, the feedback table stores that validated header in an optional operation-key column backed by a composite unique index over the connection hash and the operation key. Scoping uniqueness to that pair matters for two reasons. First, two different visitors who happen to generate the same short client key never collide with each other. Second, PostgreSQL treats null values in a nullable unique column as distinct, so callers that omit an idempotency key continue working normally without colliding with keyed submissions.</p>

<h3>Recovering from unique-constraint races and suppressing duplicate emails</h3>

<p>Inside the feedback service, the advisory lock is scoped to the case-study slug and connection hash. What if the same client accidentally reuses an idempotency key across two different case studies in parallel, or what if a test exercises the storage layer without a transaction lock? The composite unique index over connection hash and operation key serves as the final database backstop. If the insert throws a unique-constraint violation error, the service catches it, queries the winning row by connection hash and operation key, and returns that row marked as a replay.</p>

<p>That replay flag flows straight back to the HTTP route handler, where it gates every downstream side effect. Outbound notification emails only dispatch when the row was newly created rather than replayed. The client still receives HTTP 201 with the stored feedback payload so its offline queue marks the submission delivered, while my inbox and daily email quota see exactly one message per unique submission.</p>

<h3>Dual-layer payload bounds and offline retry preservation</h3>

<p><a href="https://api-security.owasp.org/editions/2023/en/0xa4-unrestricted-resource-consumption/">OWASP API Security Top 10 API4:2023 (Unrestricted Resource Consumption)</a> explains how missing rate limits and unbounded payloads let automated traffic drive up CPU, memory, and storage costs even when individual fields look syntactically valid. On the feedback endpoint, payload bounds live at two boundaries rather than one:</p>

<ul>
  <li>At the HTTP edge, input validation caps the case-study slug at 120 lowercase kebab-case characters, caps takeaways at 1 to 10 trimmed strings of at most 120 characters each, caps comments at 3 to 2,000 characters, and runs constructive-tone moderation.</li>
  <li>At the domain service boundary, the service schema re-enforces those exact same structural limits alongside 128-character caps on the connection hash and operation key, ensuring no internal caller can bypass the HTTP route and persist oversized rows.</li>
</ul>

<p>All three layers also cooperate cleanly with the browser offline queue. When either Layer 1 (a production Redis outage) or Layer 2 (a Postgres outage) returns HTTP 503, the offline dispatcher classifies 503 as a transient failure, increments the item's retry counter, and leaves the submission queued with the exact same Idempotency-Key header. Once Redis and Postgres recover, the next flush either inserts the row cleanly or replays the existing row if an earlier attempt had already committed before the connection dropped.</p>

<h2>Proving the concurrency contract with deterministic tests</h2>

<p>Concurrency bugs are miserable to verify by hand because overlap depends on network jitter. Instead of hoping two manual curl calls collide at the right millisecond, three targeted test suites verify every failure path deterministically.</p>

<p>First, the domain service test suite runs the feedback handler against an injected transaction runner that simulates per-key advisory locking with a promise chain, paired with an artificial 10-millisecond async yield inside the cooldown lookup. That yield would guarantee a double-insert if lock acquisition were missing or out of order. Firing two concurrent submissions for the same case study and connection hash proves that both acquire the same lock key before querying, exactly one row is created, and the second call fails with a rate-limited status. Immediately afterward, firing two concurrent submissions with the same idempotency key proves that both succeed, return the exact same feedback ID, produce one fresh result and one replay result, and add only one more row to storage.</p>

<p>Second, the HTTP contract suite spies on JSON parsing and content moderation to prove that HTTP 429 and fail-closed HTTP 503 responses exit before body parsing or moderation ever execute. It rejects 121-character slugs, 11 takeaways, 121-character takeaway items, and idempotency keys containing spaces with HTTP 400. It confirms that a replayed idempotency key returns HTTP 201 and triggers email dispatch exactly once while a second key hits the one-hour HTTP 429 cooldown. And it feeds an HTTP 503 response directly into the offline queue dispatcher to prove the queued submission stays pending with its retry counter incremented.</p>

<p>Third, the shared rate-limit suite verifies Layer 1 across routes: it confirms that the limiter initializes an in-memory ephemeral cache with environment-scoped prefixes, emits HTTP 429 with Retry-After and rate-limit headers when the sliding window is exhausted, and fails closed with HTTP 503 and Retry-After set to 60 seconds across feedback, contact, and newsletter routes when production Redis throws. That mirrors the verification discipline I wrote about in <a href="/blog/the-cost-of-being-wrong-quietly">the cost of being wrong quietly</a>.</p>

<h2>Trade-offs I accepted</h2>

<p>Every defensive layer carries a cost, and naming those costs up front is more honest than pretending the design is free:</p>

<ul>
  <li>Failing closed with HTTP 503 during a production Redis outage trades short-term write availability for strict write safety. If Upstash goes down for five minutes, legitimate readers cannot submit a contact form or feedback during that window, though the offline queue holds feedback locally and retries automatically. On a personal engineering site running on free-tier database and email quotas, brief 503 downtime is far cheaper than an unthrottled spam burst exhausting Neon or Resend.</li>
  <li>Acquiring a transaction-scoped advisory lock per case study and connection hash adds a small round-trip inside the transaction and serializes concurrent submits from the same client on the same case study. Because the critical section only executes two indexed lookups and one insert, lock hold time is a few milliseconds, and unrelated visitors never block one another.</li>
  <li>Hashing string lock keys into 64-bit integers carries a theoretical birthday collision probability across unrelated keys. With 64 bits of output space and low-concurrency public form traffic, the chance of two active transactions colliding on the same integer in the same millisecond is negligible, and the worst-case effect of a collision is a few milliseconds of extra wait time rather than corrupted data.</li>
</ul>

<h2>Takeaways for serverless write APIs</h2>

<p>If you maintain public POST routes on serverless functions backed by Redis and Postgres, four practices carry over cleanly regardless of framework:</p>

<ul>
  <li>Run distributed rate limiting before parsing request bodies, cache blocked keys in a module-scoped in-memory map on warm isolates, and bound Redis calls with an explicit timeout that always clears its timer in a finally block.</li>
  <li>Separate client throttling (HTTP 429) from rate-limiter outages (HTTP 503 with Retry-After), and keep routine Redis timeouts out of your error-tracking quota so a brief infrastructure blip does not blind your alerts.</li>
  <li>When enforcing cooldowns or check-then-insert invariants in Postgres behind a connection pooler, serialize the transaction with a transaction-scoped advisory lock rather than a session-level lock so locks cannot leak on crashes or early returns.</li>
  <li>Pair a validated Idempotency-Key header with a caller-scoped composite unique index, recover from unique-constraint violations as clean replays, and gate side effects like outbound emails on non-replayed writes so client retries stay completely harmless.</li>
</ul>
`.trim(),
};
