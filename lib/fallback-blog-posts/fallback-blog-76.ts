import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-76",
  slug: "svix-webhooks-fail-closed-suppressions-and-skip-locked-email-retries",
  title:
    "Raw-body Svix checks, fail-closed suppressions, and SKIP LOCKED email retries",
  dek: "How a transactional email pipeline verifies signed webhooks before JSON parsing, blocks sends when suppression reads fail, caps daily volume in Redis, and leases Postgres retries with deterministic idempotency keys.",
  pillar: "field-notes",
  tags: "field-notes, email-deliverability, webhooks, svix, postgres, skip-locked, redis, idempotency, retries, reliability",
  published: true,
  reading_time_minutes: 11,
  hero_image_url: null,
  created_at: new Date("2026-12-22T06:00:00.000Z"),
  updated_at: new Date("2026-12-22T06:00:00.000Z"),
  body: `
<p>Transactional email looks deceptively simple when you wire up your first provider SDK. You call <code>emails.send()</code> inside a route handler, check for an HTTP 200, and move on. Everything behaves fine during local testing and low-volume launch weeks. Then real traffic arrives and four separate failure modes show up in the same month.</p>
<p>First, an upstream provider hits a brief maintenance window or returns HTTP 429 rate limits, and a contact confirmation or newsletter double opt-in message vanishes into a logged error. Second, a visitor submits a mistyped address that hard-bounces under <a href="https://datatracker.ietf.org/doc/html/rfc5321">RFC 5321</a> permanent negative completion codes (5xx), or marks a message as spam, and your application keeps sending to that address because nobody wired bounce suppression back into the send path. Third, your database experiences a three-second connection blip during a suppression lookup, and a naive <code>catch</code> block returns <code>false</code> for "is suppressed", quietly blasting mail to an unsubscribed recipient. Fourth, two overlapping retry workers read the same pending table at once and send duplicate emails to the same inbox.</p>
<p>I ran into versions of all four problems while building the email subsystem for <code>deruiter.dev</code> under ADR 0024. The site dispatches contact inquiries and visitor confirmations, case-study feedback alerts, and Systems Dispatch newsletter notifications on a free-tier Resend account (100 emails per day) backed by serverless Postgres and Upstash Redis. In an earlier field note on <a href="/blog/fail-closed-rate-limits-advisory-locks-and-replays">fail-closed rate limits, Postgres advisory locks, and idempotent replays</a>, I covered how public POST endpoints defend against request bursts and duplicate form submissions. This post covers the other side of the boundary: the four shipped layers that protect domain reputation, enforce daily outbound quotas, and retry failed deliveries without losing messages or sending duplicates.</p>

<h2>Layer 1: raw-body Svix verification before JSON parsing</h2>
<p>Bounce and spam complaint handling starts at the inbound webhook endpoint (<code>POST /api/webhooks/resend</code> in <code>app/api/webhooks/resend/route.ts</code>). Resend signs every webhook delivery using the Svix signing scheme, which follows the <a href="https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md">Standard Webhooks specification</a> and the <a href="https://docs.svix.com/receiving/verifying-payloads/how-manual">Svix manual verification protocol</a>. Every signed request carries three headers: <code>svix-id</code>, <code>svix-timestamp</code>, and <code>svix-signature</code>.</p>
<p>The most common mistake in Next.js webhook handlers is calling <code>await req.json()</code> first and then re-serializing the object with <code>JSON.stringify()</code> to verify the HMAC. That breaks cryptographic verification whenever key ordering, whitespace, or Unicode escaping differs by even a single byte. It also exposes your JSON parser and Zod schemas to unauthenticated payloads from arbitrary callers.</p>
<p>Instead, <code>app/api/webhooks/resend/route.ts</code> (lines 26 to 98) enforces a strict four-step gate:</p>
<ol>
  <li>Check that <code>svix-id</code>, <code>svix-timestamp</code>, and <code>svix-signature</code> are all present. Missing any of them returns HTTP 400 immediately without reading the body stream.</li>
  <li>Read the exact wire bytes with <code>const rawBody = await req.text()</code> and pass them to <code>verifySvixSignature</code>. An invalid signature, missing secret, or stale timestamp returns HTTP 401 before any parser touches the payload.</li>
  <li>Parse the verified string with <code>JSON.parse(rawBody)</code> (returning HTTP 400 on malformed JSON) and validate the structure against <code>ResendWebhookEventSchema.safeParse</code> (returning HTTP 422 on schema mismatch).</li>
  <li>Execute <code>HandleResendWebhookHandler</code> and return HTTP 200 only after durable storage succeeds. If writing to Postgres fails, <code>serviceFailureResponse</code> returns a retryable 5xx status so Resend and Svix keep the event in their retry schedule instead of treating a lost write as acknowledged.</li>
</ol>
<p>Here is the core verification logic in <code>lib/services/email/shared.ts</code> (lines 411 to 464):</p>

<pre><code class="language-ts">// lib/services/email/shared.ts (lines 411-464)
export function verifySvixSignature({
  payload,
  svixId,
  svixTimestamp,
  svixSignature,
  secret,
}: SvixVerifyParams): boolean {
  if (!svixId || !svixTimestamp || !svixSignature) {
    return false;
  }

  const effectiveSecret = secret || getEnv().RESEND_WEBHOOK_SECRET;
  if (!effectiveSecret || effectiveSecret.trim() === "") {
    return false;
  }

  const timestampNum = parseInt(svixTimestamp, 10);
  const nowSec = Math.floor(Date.now() / 1000);
  if (isNaN(timestampNum) || Math.abs(nowSec - timestampNum) > 300) {
    return false;
  }

  try {
    const rawSecret = effectiveSecret.startsWith("whsec_")
      ? effectiveSecret.substring(6)
      : effectiveSecret;
    const secretBuffer = Buffer.from(rawSecret, "base64");

    const toSign = \`\${svixId}.\${svixTimestamp}.\${payload}\`;
    const expectedHmac = crypto
      .createHmac("sha256", secretBuffer)
      .update(toSign)
      .digest("base64");

    const signatures = svixSignature.split(" ");
    for (const versionedSig of signatures) {
      const [version, sig] = versionedSig.split(",");
      if (version === "v1" && sig) {
        const sigBuffer = Buffer.from(sig, "base64");
        const expectedBuffer = Buffer.from(expectedHmac, "base64");
        if (
          sigBuffer.length === expectedBuffer.length &amp;&amp;
          crypto.timingSafeEqual(sigBuffer, expectedBuffer)
        ) {
          return true;
        }
      }
    }
    return false;
  } catch (err) {
    logger.error("Failed to verify Svix signature:", err);
    return false;
  }
}</code></pre>

<p>Four details in that function carry real security weight. First, <code>Math.abs(nowSec - timestampNum) &gt; 300</code> enforces a 300-second (five-minute) replay window in both directions, rejecting captured requests replayed hours later as well as far-future timestamps. Second, Svix secrets begin with the <code>whsec_</code> prefix followed by base64-encoded key bytes, so stripping those six characters and decoding via <code>Buffer.from(rawSecret, "base64")</code> is mandatory before passing the key to HMAC-SHA256. Third, the signing input concatenates <code>svixId</code>, <code>svixTimestamp</code>, and the raw <code>payload</code> with literal dots, binding the headers and body together so an attacker cannot reuse a valid body signature with a fresh timestamp. Fourth, the <code>svix-signature</code> header can contain multiple space-delimited versioned signatures (for example during key rotation on the provider side), and each <code>v1</code> candidate is compared using <code>crypto.timingSafeEqual</code> after confirming identical buffer lengths to prevent timing leaks and length-mismatch exceptions.</p>
<p>One honest limitation is documented in <code>docs/how-to/configure-resend-and-webhooks.md</code>: the receiver currently reads a single active <code>RESEND_WEBHOOK_SECRET</code> rather than a list of active secrets. Rotating the webhook secret requires updating the Resend dashboard and the deployment environment variable together, because there is no dual-secret overlap window. That is a deliberate simplicity trade-off for a single-operator site, though a high-throughput multi-team service should accept an array of secrets during rotation.</p>

<h2>Layer 2: idempotent suppression upserts and fail-closed eligibility</h2>
<p>Once a webhook passes signature verification and schema validation, <code>HandleResendWebhookHandler</code> (<code>lib/services/email/handle-resend-webhook/handler.ts</code>, lines 43 to 80) inspects <code>event.type</code>. Informational lifecycle events such as <code>email.sent</code> and <code>email.delivered</code> return <code>createSuccess({ suppressed: false })</code> and acknowledge with HTTP 200. When the event is <code>email.bounced</code> or <code>email.complained</code>, the handler maps it to a <code>SuppressionReason</code> (<code>BOUNCE</code> or <code>COMPLAINT</code>) and iterates over <code>event.data.to</code>, invoking <code>RecordSuppressionHandler</code> for every recipient.</p>
<p>In <code>lib/services/email/record-suppression/handler.ts</code> (lines 43 to 59), every address is normalized with <code>email.toLowerCase().trim()</code> and persisted via an idempotent Prisma upsert against <code>SuppressionList</code> (<code>prisma/schema.prisma</code>, lines 135 to 140), which enforces a <code>@unique</code> constraint on <code>email</code>:</p>

<pre><code class="language-ts">// lib/services/email/record-suppression/handler.ts (lines 43-59)
const normalizedEmail = parsed.data.email.toLowerCase().trim();
const reason = parsed.data.reason as SuppressionReason;

try {
  await this.db.suppressionList.upsert({
    where: { email: normalizedEmail },
    create: { email: normalizedEmail, reason },
    update: { reason },
  });
  return createSuccess({ email: normalizedEmail, reason });
} catch (error) {
  return createFailure(
    "STORAGE_UNAVAILABLE",
    "Failed to record email suppression",
    { recoverable: true, details: error }
  );
}</code></pre>

<p>Notice why we do not maintain a separate deduplication ledger of seen <code>svix-id</code> values. If Postgres hiccups halfway through a multi-recipient bounce event, <code>HandleResendWebhookHandler</code> immediately returns <code>STORAGE_UNAVAILABLE</code>, the route answers with a 5xx status, and Svix redelivers the entire event later. Because <code>suppressionList.upsert</code> is keyed by normalized email, recipients that succeeded on the first attempt are safely upserted again with no duplicate rows, and the recipient that failed before is now recorded. Skipping an event-ID ledger avoids an extra table and write on every webhook while keeping redelivery completely safe.</p>
<p>The matching read side is where many email pipelines quietly break. In <code>lib/services/email/check-recipient-eligibility/handler.ts</code> (lines 51 to 83), <code>CheckRecipientEligibilityHandler</code> queries <code>suppressionList.findMany</code> for all normalized recipients in one query and returns a three-state discriminated union rather than a boolean:</p>

<pre><code class="language-ts">// lib/services/email/shared.ts (lines 50-53)
export type RecipientEligibility =
  | { status: "eligible" }
  | { status: "suppressed"; reason: string }
  | { status: "unknown"; code: "SUPPRESSION_LOOKUP_FAILED" };</code></pre>

<p>Why three states instead of <code>isSuppressed(): Promise&lt;boolean&gt;</code>? A boolean forces you to lie when the database is unreachable. Returning <code>false</code> (fail-open) sends mail to bounced or complaining addresses during a Postgres outage, directly damaging sender reputation and violating user opt-outs. Returning <code>true</code> (permanently suppressed) discards legitimate emails during a three-second network blip.</p>
<p>With the three-state union, every caller handles <code>unknown</code> explicitly by failing closed without dropping the message:</p>
<ul>
  <li>In <code>SendRawEmailHandler</code> (<code>lib/services/email/send-raw-email/handler.ts</code>, lines 126 to 157), a <code>suppressed</code> result immediately returns a non-recoverable <code>RECIPIENT_SUPPRESSED</code> failure. An <code>unknown</code> result makes zero provider API calls and attempts to enqueue the message in <code>OutboundEmailQueue</code> with <code>ELIGIBILITY_DEFERRED_REASON</code>. If queueing also fails because the database is down, it returns a recoverable <code>RECIPIENT_ELIGIBILITY_UNKNOWN</code> error so the caller knows the message was neither sent nor queued.</li>
  <li>In <code>ProcessRetryQueueHandler</code> (<code>lib/services/email/process-retry-queue/handler.ts</code>, lines 235 to 355), leased batches run one batched <code>GetSuppressedEmailsHandler</code> query across all unique recipients. If that lookup throws, every row in the batch is marked <code>unknown</code>, stays in <code>RETRYING</code> with its <code>attempts</code> counter unchanged, and shifts <code>nextRetryAt</code> forward on the backoff curve instead of burning retry attempts or calling Resend.</li>
</ul>

<h2>Layer 3: Redis daily quota caps and provider timeouts</h2>
<p>Bounce suppression protects sender reputation, while quota gating protects a free-tier budget from runaway bursts. Resend's free tier allows 100 outbound emails per UTC day. If a burst of newsletter confirmations or feedback alerts consumes all 100 slots by noon, a direct contact-form inquiry later in the afternoon fails with HTTP 429.</p>
<p>To prevent lower-priority traffic from starving urgent messages, <code>lib/services/email/shared.ts</code> (lines 80 to 89 and 196 to 273) implements priority-aware daily quota reservation in Upstash Redis with two tiers:</p>

<table>
  <thead>
    <tr>
      <th>Constant</th>
      <th>Value</th>
      <th>Role in the outbound pipeline</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>EMAIL_QUOTA_STANDARD_SOFT_CAP</code></td>
      <td><code>80</code></td>
      <td>Daily UTC ceiling for <code>standard</code> priority mail (newsletters, routine alerts), leaving 15 reserved slots for critical sends.</td>
    </tr>
    <tr>
      <td><code>EMAIL_QUOTA_CRITICAL_HARD_CAP</code></td>
      <td><code>95</code></td>
      <td>Daily UTC ceiling for <code>critical</code> priority mail, leaving a 5-message safety buffer below Resend's 100/day free-tier limit.</td>
    </tr>
    <tr>
      <td><code>EMAIL_QUOTA_TTL_SECONDS</code></td>
      <td><code>93600</code> (26 hours)</td>
      <td>Expiry on the UTC date key (<code>email:quota:YYYY-MM-DD</code>) so keys outlive the day with margin and clean themselves up automatically.</td>
    </tr>
    <tr>
      <td><code>EMAIL_QUOTA_TIMEOUT_MS</code></td>
      <td><code>1500</code> ms</td>
      <td>Hard timeout around the Redis pipeline and rollback calls so a stalled cache never hangs a serverless invocation.</td>
    </tr>
    <tr>
      <td><code>EMAIL_PROVIDER_TIMEOUT_MS</code></td>
      <td><code>8000</code> ms</td>
      <td>Hard timeout around <code>client.emails.send()</code> via <code>withProviderTimeout</code> so hung provider sockets convert into retryable failures.</td>
    </tr>
  </tbody>
</table>

<p>The atomic reservation step in <code>reserveDailyEmailQuota</code> pipelines <code>INCR</code> and <code>EXPIRE</code> on the environment-scoped UTC key inside <code>withRedisTimeout</code>. If the incremented count exceeds the tier's cap (80 for <code>standard</code>, 95 for <code>critical</code>), the function issues a best-effort <code>DECR</code> rollback so rejected standard emails do not consume the 15 slots reserved for critical traffic, then returns <code>status: "exceeded"</code> along with <code>nextUtcMidnight</code>. Both <code>SendRawEmailHandler</code> and <code>ProcessRetryQueueHandler</code> defer exceeded rows straight to <code>nextUtcMidnight</code> rather than retrying them every few minutes against an exhausted daily counter.</p>
<p>If Redis itself times out after 1,500 ms or returns an error, <code>reserveDailyEmailQuota</code> returns <code>status: "unavailable"</code>. Just like suppression lookups, the quota gate fails closed: inline sends enqueue to Postgres with <code>EMAIL_QUOTA_UNAVAILABLE_REASON</code>, and retry-queue rows defer on the standard backoff curve without incrementing <code>attempts</code>.</p>
<p>Once both eligibility and quota checks pass, <code>SendRawEmailHandler</code> wraps the Resend SDK call in <code>withProviderTimeout</code> (<code>lib/services/email/send-raw-email/handler.ts</code>, lines 51 to 73) with <code>EMAIL_PROVIDER_TIMEOUT_MS = 8_000</code>. Two small details matter there. First, <code>promise.catch(() =&gt; {})</code> is attached before <code>Promise.race</code> so a late rejection from an aborted SDK call after the timer fires never triggers an unhandled promise rejection in Node. Second, the timeout error string contains <code>"timeout"</code>, which matches <code>isRetryableEmailError</code> (alongside <code>429</code>, <code>rate_limit</code>, <code>econnreset</code>, <code>fetch failed</code>, and <code>500</code> through <code>504</code>). Transient failures enqueue into <code>OutboundEmailQueue</code> automatically, while non-retryable domain validation errors return <code>PROVIDER_REJECTED</code> immediately without cluttering the queue.</p>

<h2>Layer 4: Postgres FOR UPDATE SKIP LOCKED leasing, idempotency, and jitter</h2>
<p>A retry queue stored in Postgres needs three properties to stay safe under serverless cron schedules and on-demand webhook retries: two workers must never dispatch the same row simultaneously, a crashed worker must not strand a row forever, and an ambiguous provider timeout must not produce duplicate emails in the recipient's inbox.</p>
<p>The table definition in <code>prisma/schema.prisma</code> (lines 142 to 162) keeps all retry state on one model:</p>

<pre><code class="language-prisma">// prisma/schema.prisma (lines 142-162)
model OutboundEmailQueue {
  id          String              @id @default(cuid())
  to          String
  from        String
  replyTo     String?
  subject     String
  html        String              @db.Text
  text        String?             @db.Text
  tags        Json?
  attempts    Int                 @default(0)
  status      OutboundEmailStatus @default(PENDING)
  nextRetryAt DateTime            @default(now())
  lastError   String?             @db.Text
  headers     Json?
  createdAt   DateTime            @default(now())
  updatedAt   DateTime            @updatedAt

  @@index([status, nextRetryAt])
  @@index([createdAt])
}</code></pre>

<p>The composite index <code>@@index([status, nextRetryAt])</code> supports the exact predicate used by the batch lease query in <code>ProcessRetryQueueHandler</code> (<code>lib/services/email/process-retry-queue/handler.ts</code>, lines 150 to 170). Rather than selecting rows in one query and updating them in a second query (which leaves a race window for concurrent workers), the handler leases a whole batch atomically in a single CTE using PostgreSQL's <a href="https://www.postgresql.org/docs/current/sql-select.html"><code>FOR UPDATE SKIP LOCKED</code></a> row-locking clause:</p>

<pre><code class="language-ts">// lib/services/email/process-retry-queue/handler.ts (lines 151-170)
const rows = await this.db.$queryRaw&lt;LeasedQueueRow[]&gt;\`
  WITH due AS (
    SELECT "id", "nextRetryAt" AS "dueAt"
    FROM "OutboundEmailQueue"
    WHERE "status" IN ('PENDING', 'RETRYING')
      AND "nextRetryAt" &lt;= \${now}
      AND (\${targetedQueueId}::text IS NULL OR "id" = \${targetedQueueId}::text)
    ORDER BY "nextRetryAt" ASC
    LIMIT \${limit}
    FOR UPDATE SKIP LOCKED
  )
  UPDATE "OutboundEmailQueue" AS q
  SET "nextRetryAt" = \${leaseUntil}, "updatedAt" = \${new Date()}
  FROM due
  WHERE q."id" = due."id"
  RETURNING q.*, due."dueAt"
\`;
items = [...rows].sort(
  (a, b) =&gt; new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime()
);</code></pre>

<p>Look closely at what that single SQL statement guarantees. First, <code>LIMIT</code> is clamped to <code>MAX_RETRY_BATCH_SIZE = 20</code> (with the daily maintenance route passing <code>EMAIL_RETRY_BATCH_SIZE = 15</code>), bounding both memory and execution time inside the 8-second cron window. Second, <code>FOR UPDATE SKIP LOCKED</code> tells Postgres to lock up to <code>limit</code> due rows and skip any row already locked by another transaction instead of blocking. Third, the <code>UPDATE</code> immediately pushes <code>nextRetryAt</code> forward by <code>RETRY_LEASE_MS = 300000</code> (five minutes) before releasing the transaction lock. Once committed, no other worker sees those rows as due for five minutes, yet if the serverless function dies mid-flight, the lease expires naturally after five minutes and the next run picks them up cleanly. Fourth, because PostgreSQL does not guarantee that <code>UPDATE ... RETURNING</code> preserves the CTE's <code>ORDER BY</code>, the handler projects the original <code>dueAt</code> column and re-sorts in JavaScript so oldest-due messages still dispatch first.</p>
<p>After leasing, <code>ProcessRetryQueueHandler</code> runs one batched suppression lookup for the entire batch, then fans out across a bounded worker pool of <code>EMAIL_RETRY_CONCURRENCY = 5</code> workers. Every outbound call passes a deterministic idempotency key derived from the queue row ID:</p>

<pre><code class="language-ts">// lib/services/email/process-retry-queue/handler.ts (lines 426-438)
const { error } = await client!.emails.send(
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
);</code></pre>

<p>Passing <code>idempotencyKey: portfolio-email-\${item.id}</code> (supported by the <a href="https://resend.com/docs/api-reference/emails/send-email">Resend Send Email API</a>) closes the classic distributed-systems ambiguity: if Resend accepts an email and our serverless worker times out before reading the HTTP response or crashes before updating the row to <code>DELIVERED</code>, the next worker sends the exact same idempotency key five minutes later and Resend deduplicates the send instead of emailing the user twice. Notice also that internal metadata headers such as <code>X-Email-Priority</code> are stripped by <code>stripInternalEmailHeaders</code> before transmission so internal routing state never leaks onto the wire.</p>
<p>When a retry attempt fails with a provider error, the handler increments <code>attempts</code>. Once <code>nextAttempts &gt;= MAX_RETRY_ATTEMPTS</code> (5), the row transitions to terminal <code>FAILED</code>. Otherwise it stays <code>RETRYING</code> and computes its next delay using <code>getRetryDelayMs</code> in <code>lib/services/email/shared.ts</code> (lines 344 to 355):</p>

<pre><code class="language-ts">// lib/services/email/shared.ts (lines 344-355)
export function getRetryDelayMs(queueId: string, attempt: number): number {
  const digest = crypto
    .createHash("sha256")
    .update(\`\${queueId}:\${attempt}\`)
    .digest();
  const jitterFactor = 0.75 + (digest.readUInt16BE(0) / 65535) * 0.5;
  const exponentialDelay = BASE_RETRY_DELAY_MS * Math.pow(2, attempt);
  return Math.min(
    MAX_RETRY_DELAY_MS,
    Math.round(exponentialDelay * jitterFactor)
  );
}</code></pre>

<p>As explained in the <a href="https://builder.aws.com/content/3EumjoZascWd1oZiEgL8ORlv3qE/timeouts-retries-and-backoff-with-jitter">AWS Builders' Library article on timeouts, retries, and backoff with jitter</a>, plain exponential backoff without jitter synchronizes retries into thundering-herd spikes whenever a batch of requests fails at the same second. Hashing <code>\${queueId}:\${attempt}</code> with SHA-256 and mapping the first 16 bits onto a <code>0.75x</code> to <code>1.25x</code> multiplier spreads concurrent rows cleanly across time while staying deterministic in unit tests (no <code>Math.random()</code> flakiness). With <code>BASE_RETRY_DELAY_MS = 1000</code> and <code>MAX_RETRY_DELAY_MS = 600000</code> (ten minutes), delays scale smoothly without ever drifting into unbounded multi-day waits.</p>

<h2>Failure modes worth testing</h2>
<p>Every layer above protects an edge case that is easy to break during a routine refactor. On <code>main</code>, the email subsystem is backed by 2,231 lines of automated tests across three files: <code>__tests__/resend-webhook.test.ts</code> (587 lines), <code>__tests__/email-service.test.ts</code> (353 lines), and <code>__tests__/email-retry-queue.test.ts</code> (1,291 lines). If you build a similar pipeline, these are the specific regression cases that pay for themselves immediately:</p>
<ul>
  <li>Verify that a validly signed payload whose <code>svix-timestamp</code> falls outside the 300-second window returns HTTP 401, and that a missing <code>RESEND_WEBHOOK_SECRET</code> rejects every request even when headers look well-formed.</li>
  <li>Sign a syntactically broken body with the real secret and confirm the route returns HTTP 400 (and HTTP 422 for valid JSON that fails schema validation), proving signature checks execute on raw bytes before parsing.</li>
  <li>Force <code>suppressionList.upsert</code> to reject on the second recipient of a multi-recipient bounce webhook, assert the route returns a retryable 5xx rather than 200, then replay the identical signed event and confirm idempotent recovery.</li>
  <li>Reject <code>suppressionList.findMany</code> during an inline send and during a queued retry batch. Confirm zero calls to <code>resend.emails.send</code>, inline deferral to <code>OutboundEmailQueue</code>, preserved <code>attempts</code> counts on queued rows, and immediate terminal failure if the recipient was suppressed while deferred.</li>
  <li>Simulate overlapping workers leasing from the same queue, verify each row dispatches once in oldest-due order regardless of <code>RETURNING</code> order, verify a single batched suppression query per 15-row batch, and verify that a database update error settles in-flight sends and returns <code>QUEUE_UPDATE_FAILED</code> instead of throwing an unhandled rejection.</li>
  <li>Verify that <code>shouldSimulateEmailDelivery</code> forces simulated delivery in development and preview environments even when an API key is present, so staging tests never email real users.</li>
</ul>

<h2>Putting the four layers together</h2>
<p>None of these mechanisms require a dedicated message broker or a separate webhook microservice. A 50-line raw-body HMAC check, a two-column Postgres suppression table with fail-closed reads, a single Redis <code>INCR</code>/<code>EXPIRE</code> daily counter with rollback, and one <code>FOR UPDATE SKIP LOCKED</code> CTE cover almost every real failure mode a transactional email pipeline faces in production.</p>
<p>The unifying principle across all four layers is being honest about uncertainty. When a signature cannot be verified, reject before parsing. When a bounce write fails, return 5xx so the provider retries. When a suppression lookup or quota check cannot reach storage, defer instead of guessing. And when a retry worker picks up work, lease it atomically with an expiry and attach a deterministic idempotency key so recovery never turns into duplicate mail.</p>

<h2>References</h2>
<ul>
  <li><a href="https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md">Standard Webhooks Specification</a>: Canonical webhook signing format, header names, replay tolerance, and base64 secret encoding.</li>
  <li><a href="https://docs.svix.com/receiving/verifying-payloads/how-manual">Svix Docs: Verifying Webhooks Manually</a>: Manual verification steps for <code>svix-id</code>, <code>svix-timestamp</code>, <code>svix-signature</code>, <code>whsec_</code> secrets, and constant-time comparison.</li>
  <li><a href="https://datatracker.ietf.org/doc/html/rfc5321">IETF RFC 5321: Simple Mail Transfer Protocol</a>: SMTP delivery status semantics, transient 4xx deferrals, and permanent 5xx bounce responses.</li>
  <li><a href="https://builder.aws.com/content/3EumjoZascWd1oZiEgL8ORlv3qE/timeouts-retries-and-backoff-with-jitter">AWS Builders' Library: Timeouts, retries, and backoff with jitter</a>: Why bounded timeouts, exponential backoff, and jitter prevent synchronized retry storms.</li>
  <li><a href="https://www.postgresql.org/docs/current/sql-select.html">PostgreSQL SELECT Documentation</a>: Locking clause semantics for <code>FOR UPDATE SKIP LOCKED</code> in concurrent queue consumers.</li>
  <li><a href="https://resend.com/docs/api-reference/emails/send-email">Resend API Reference: Send Email</a>: Request schema and idempotency key behavior for safe outbound retries.</li>
</ul>
`,
};
