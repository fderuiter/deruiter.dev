import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-76",
  slug: "svix-webhooks-fail-closed-suppressions-and-skip-locked-email-retries",
  title:
    "Raw-Body Svix Webhook Verification, Fail-Closed Suppressions, and SKIP LOCKED Email Retries",
  dek: "How to protect transactional email deliverability by verifying signed webhooks before JSON parsing, deferring sends when suppression reads fail, capping daily volume with priority tiers in Redis, and leasing Postgres retries with deterministic idempotency keys.",
  pillar: "field-notes",
  tags: "field-notes, email-deliverability, webhooks, svix, postgres, skip-locked, redis, idempotency, retries, reliability",
  published: true,
  reading_time_minutes: 12,
  hero_image_url: null,
  created_at: new Date("2026-12-22T06:00:00.000Z"),
  updated_at: new Date("2026-12-31T06:00:00.000Z"),
  body: `
<p>Reliable transactional email comes down to one discipline: refuse to guess when a boundary is uncertain. Verify webhook signatures on exact wire bytes before parsing JSON, model recipient suppression eligibility as a three-state outcome that fails closed during database blips, cap daily outbound volume in Redis with reserved headroom for critical mail, and lease Postgres retries atomically using row locks with deterministic idempotency keys.</p>

<p>Transactional email looks deceptively simple when you wire up your first provider SDK. You trigger a send inside a route handler, check for an HTTP 200, and move on. Everything behaves fine during local testing and quiet launch weeks. Once real traffic arrives, four failure modes tend to show up in the same month.</p>

<p>First, an upstream provider hits a brief maintenance window or returns HTTP 429 rate limits, and a contact confirmation or newsletter double opt-in message vanishes into a logged error. Second, a visitor submits a mistyped address that hard-bounces under <a href="https://datatracker.ietf.org/doc/html/rfc5321">RFC 5321</a> permanent negative completion codes (5xx), or marks a message as spam, and your application keeps emailing that address because bounce suppression was never wired back into the send path. Third, your database hits a three-second connection blip during a suppression lookup, and a naive catch block treats the error as "not suppressed", quietly emailing an unsubscribed recipient. Fourth, two overlapping retry workers read the same pending table at once and send duplicate messages to the same inbox.</p>

<p>I ran into versions of all four problems while building the email subsystem for deruiter.dev. The site dispatches contact inquiries, visitor confirmations, case-study feedback alerts, and Systems Dispatch newsletter notifications on a free-tier Resend account (100 emails per UTC day) backed by serverless Postgres and Upstash Redis. In an earlier field note on <a href="/blog/fail-closed-rate-limits-advisory-locks-and-replays">fail-closed rate limits, Postgres advisory locks, and idempotent replays</a>, I covered how public endpoints defend against request bursts and duplicate form submissions. Here I focus on the outbound side: four practical layers that protect sender reputation, enforce daily quotas, and retry failed deliveries without losing messages or sending duplicates.</p>

<h2>Layer 1: raw-body Svix verification before JSON parsing</h2>

<p>Bounce and spam complaint handling starts at the inbound webhook receiver. Resend signs every webhook delivery using the Svix signing scheme, which follows the <a href="https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md">Standard Webhooks specification</a> and the <a href="https://docs.svix.com/receiving/verifying-payloads/how-manual">Svix manual verification protocol</a>. Every signed request carries three headers: a message identifier, a Unix timestamp, and a space-delimited list of versioned signatures.</p>

<p>The most common mistake in web framework webhook handlers is parsing the request body as JSON first and then re-serializing the object to verify the HMAC. That breaks cryptographic verification whenever key ordering, whitespace, or Unicode escaping differs by even a single byte. It also exposes your JSON parser and schema validator to unauthenticated payloads from arbitrary callers.</p>

<p>A safer webhook route enforces a strict four-step gate:</p>

<ol>
  <li>Confirm that all three required signature headers are present. If any header is missing, return HTTP 400 immediately without reading the body stream.</li>
  <li>Read the exact raw wire bytes as text and verify the HMAC-SHA256 signature against those untouched bytes. An invalid signature, missing webhook secret, or stale timestamp returns HTTP 401 before any parser touches the payload.</li>
  <li>Parse the verified string as JSON (returning HTTP 400 on malformed JSON) and validate the event structure against a strict schema (returning HTTP 422 on schema mismatch).</li>
  <li>Persist the bounce or complaint durably in Postgres and return HTTP 200 only after the write commits. If storage fails, return a retryable 5xx status so Resend and Svix keep the event on their retry schedule rather than treating a lost write as acknowledged.</li>
</ol>

<p>Four details inside the signature check carry real security weight. First, enforcing a 300-second (five-minute) replay window in both directions rejects captured requests replayed hours later as well as far-future timestamps. Second, Svix secrets begin with a six-character prefix followed by base64-encoded key bytes, so stripping that prefix and decoding the base64 key is mandatory before computing HMAC-SHA256. Third, the signing input joins the message identifier, timestamp, and raw payload with literal dots, binding the headers and body together so an attacker cannot reuse a valid body signature with a fresh timestamp. Fourth, the signature header can carry multiple versioned signatures during provider-side key rotation, so the verifier checks each candidate using a constant-time buffer comparison after confirming identical byte lengths.</p>

<p>There is one honest operational trade-off in a lean single-operator setup: reading a single active webhook secret means secret rotation requires updating the provider dashboard and the deployment environment variable together, with no dual-secret overlap window. That simplicity is reasonable for a small site, while a high-throughput multi-team service should accept an array of active secrets during rotation.</p>

<h2>Layer 2: idempotent suppression upserts and fail-closed eligibility</h2>

<p>Once a webhook passes signature verification and schema validation, the handler inspects the event type. Informational lifecycle events such as sent and delivered notifications acknowledge with HTTP 200 and take no suppression action. Bounce and spam-complaint events map to an explicit suppression reason and iterate over every recipient address on the event.</p>

<p>Every recipient address is normalized by lowercasing and trimming whitespace, then written through an idempotent upsert keyed by a unique constraint on the email column. Notice why this design skips a separate deduplication ledger of seen webhook event IDs. If Postgres hiccups halfway through a multi-recipient bounce event, the handler immediately reports storage unavailability, the route returns a 5xx status, and Svix redelivers the entire event later. Because the suppression upsert is keyed by normalized email, recipients that succeeded on the first attempt update cleanly with no duplicate rows, and the recipient that failed earlier gets recorded on replay. Skipping an event-ID ledger avoids an extra table and write on every webhook while keeping redelivery safe.</p>

<p>The matching read path is where many email pipelines quietly break. Returning a plain boolean for whether a recipient is suppressed forces the application to lie whenever the database is unreachable. Returning false (failing open) sends mail to bounced or complaining addresses during a Postgres outage, directly damaging sender reputation and violating user opt-outs. Returning true (treating the address as permanently suppressed) discards legitimate emails during a three-second network blip.</p>

<p>Modeling eligibility as a three-state outcome (eligible, suppressed with reason, or unknown due to lookup failure) lets every caller handle uncertainty honestly:</p>

<ul>
  <li>On an inline send, a suppressed result immediately stops the send as a non-recoverable rejection. An unknown result makes zero provider API calls and attempts to enqueue the message into the outbound retry table with a deferred-eligibility note. If queueing also fails because the database is down, the caller receives a recoverable error so it knows the message was neither sent nor queued.</li>
  <li>On a background retry worker, the worker runs one batched suppression lookup across all unique recipients in the leased batch. If that lookup fails, every row in the batch stays in retrying status with its attempt counter unchanged and shifts its next retry time forward on the backoff curve instead of burning retry attempts or calling the email provider.</li>
</ul>

<h2>Layer 3: Redis daily quota caps and provider timeouts</h2>

<p>Bounce suppression protects sender reputation, while quota gating protects a free-tier budget from runaway bursts. Resend's free tier allows 100 outbound emails per UTC day. If a burst of newsletter confirmations or feedback alerts consumes all 100 slots by noon, a direct contact inquiry later in the afternoon fails with HTTP 429. For adjacent protection on inbound routes, see my field note on <a href="/blog/pre-parse-rate-limits-and-bounded-upstream-timeouts-in-nextjs">pre-parse rate limits and bounded upstream timeouts in Next.js</a>.</p>

<p>To prevent lower-priority traffic from starving urgent messages, the outbound pipeline enforces a priority-aware daily quota reservation in Upstash Redis with explicit caps and timeouts:</p>

<table>
  <thead>
    <tr>
      <th>Control</th>
      <th>Value</th>
      <th>Role in the outbound pipeline</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Standard daily soft cap</td>
      <td>80 emails per UTC day</td>
      <td>Ceiling for routine mail (newsletters, feedback alerts), reserving 15 slots for critical sends.</td>
    </tr>
    <tr>
      <td>Critical daily hard cap</td>
      <td>95 emails per UTC day</td>
      <td>Ceiling for critical mail, leaving a 5-message safety buffer below the 100-per-day free-tier limit.</td>
    </tr>
    <tr>
      <td>Daily counter TTL</td>
      <td>26 hours (93,600 seconds)</td>
      <td>Expiry on the environment-scoped UTC date key so counters outlive the day with margin and clean themselves up automatically.</td>
    </tr>
    <tr>
      <td>Redis quota timeout</td>
      <td>1,500 ms</td>
      <td>Hard ceiling around the cache pipeline and rollback so a stalled Redis call never hangs a serverless invocation.</td>
    </tr>
    <tr>
      <td>Provider send timeout</td>
      <td>8,000 ms</td>
      <td>Hard ceiling around the outbound provider API call so hung sockets convert cleanly into retryable failures.</td>
    </tr>
  </tbody>
</table>

<p>The atomic reservation step pipelines an increment and expiry on the UTC date key inside the 1,500 ms timeout. If the incremented count exceeds the tier's cap (80 for standard traffic, 95 for critical traffic), the reservation issues a best-effort decrement rollback so rejected routine emails never consume the 15 slots reserved for critical traffic, and returns an exceeded status along with the next UTC midnight timestamp. Both inline sends and queued retries defer exceeded messages straight to next UTC midnight rather than retrying them every few minutes against an exhausted counter.</p>

<p>If Redis times out or errors, the quota gate fails closed just like suppression lookups. Inline sends enqueue into Postgres for later delivery, and retry-queue rows defer along the backoff curve without incrementing their attempt count.</p>

<p>Once eligibility and quota checks pass, the provider API call runs behind an 8,000 ms timeout race. Two subtle details prevent runtime leaks here. Attaching a quiet rejection handler to the provider promise before racing it against the timer ensures a late rejection from an aborted socket never triggers an unhandled promise rejection in Node. Classifying transient errors explicitly (timeouts, HTTP 429 rate limits, connection resets, fetch failures, and 500 through 504 responses) routes temporary glitches straight into the retry queue while returning non-retryable domain validation errors immediately without cluttering the queue.</p>

<h2>Layer 4: Postgres FOR UPDATE SKIP LOCKED leasing, idempotency, and jitter</h2>

<p>A retry queue stored in Postgres needs three guarantees to stay safe under serverless cron schedules and overlapping runs: two workers must never dispatch the same row at the same time, a crashed worker must not strand a row forever, and an ambiguous provider timeout must not produce duplicate emails in a recipient's inbox.</p>

<p>All retry state lives on a single queue table indexed on status and next retry timestamp. Rather than selecting due rows in one query and updating them in a second query (which leaves a race window for concurrent workers), the worker leases a bounded batch atomically in a single statement using PostgreSQL's <a href="https://www.postgresql.org/docs/current/sql-select.html">FOR UPDATE SKIP LOCKED</a> row-locking clause.</p>

<p>That single atomic lease gives four guarantees at once. First, clamping batch size to at most 20 rows (with daily maintenance requesting 15 rows) bounds memory and execution time inside a short serverless cron window. Second, skipping locked rows lets concurrent workers claim disjoint batches without blocking each other. Third, the update immediately pushes each claimed row's next retry timestamp forward by a five-minute lease before committing the transaction. No other worker sees those rows as due for five minutes, yet if a serverless worker dies mid-flight, the lease expires naturally and the next run picks them up. Fourth, because PostgreSQL does not guarantee that an update-returning clause preserves the inner query's sort order, the worker projects the original due timestamp and re-sorts the leased batch in memory so oldest-due messages still dispatch first.</p>

<p>After running one batched suppression lookup for the entire leased batch, the worker dispatches messages across a bounded pool of 5 concurrent workers. Every outbound call passes a deterministic idempotency key derived from the queue row identifier, supported by the <a href="https://resend.com/docs/api-reference/emails/send-email">Resend Send Email API</a>. That closes the classic distributed-systems ambiguity: if the email provider accepts a message and our worker times out before reading the HTTP response or crashes before marking the row delivered, the next worker sends the exact same idempotency key five minutes later and the provider deduplicates the send instead of emailing the user twice. Internal routing headers such as priority markers are stripped before transmission so internal state never leaks onto the wire.</p>

<p>When a retry attempt hits a provider error, the worker increments the attempt counter. At 5 attempts, the row transitions to a terminal failed state. Earlier failures remain in retrying status and schedule their next attempt with exponential backoff plus deterministic jitter. As explained in the <a href="https://builder.aws.com/content/3EumjoZascWd1oZiEgL8ORlv3qE/timeouts-retries-and-backoff-with-jitter">AWS Builders' Library article on timeouts, retries, and backoff with jitter</a>, plain exponential backoff without jitter synchronizes retries into thundering-herd spikes whenever a batch fails together. Hashing the queue row identifier and attempt number with SHA-256 and mapping the first 16 bits onto a 0.75x to 1.25x multiplier spreads retries smoothly across time while staying deterministic in unit tests. Starting from a 1-second base delay and capping at 10 minutes keeps recovery responsive without drifting into multi-day waits.</p>

<h2>Failure modes worth testing before shipping</h2>

<p>Every layer above guards an edge case that is easy to break during a routine refactor. If you build a similar transactional email pipeline, these six regression scenarios pay for themselves immediately:</p>

<ul>
  <li>Replay and missing-secret rejection: Confirm that a validly signed payload whose timestamp falls outside the 300-second window returns HTTP 401, and that a missing webhook secret rejects every request even when headers look well-formed.</li>
  <li>Raw-byte verification order: Sign a syntactically broken body with the real secret and confirm the route returns HTTP 400 (and HTTP 422 for valid JSON that fails schema validation), proving signature checks run on raw bytes before parsing.</li>
  <li>Mid-event storage recovery: Force the suppression upsert to fail on the second recipient of a multi-recipient bounce webhook, assert the route returns a retryable 5xx rather than 200, then replay the identical signed event and confirm idempotent recovery.</li>
  <li>Fail-closed suppression outages: Force suppression lookups to fail during both inline sends and queued retry batches, confirming zero outbound provider calls, inline deferral into the retry table, preserved attempt counts on queued rows, and immediate terminal rejection if a recipient was suppressed while deferred.</li>
  <li>Concurrent leasing and error settlement: Simulate overlapping workers leasing from the same queue, verify each row dispatches once in oldest-due order regardless of database return order, verify a single batched suppression query per batch, and verify that a database update error settles in-flight sends cleanly without unhandled rejections.</li>
  <li>Non-production send isolation: Confirm that development and preview environments simulate delivery even when an API key is configured, so staging runs never email real users.</li>
</ul>

<h2>Putting the four layers together</h2>

<p>None of these mechanisms require a dedicated message broker or a separate webhook microservice. A compact raw-body HMAC check, a two-column Postgres suppression table with fail-closed reads, a single Redis daily counter with rollback, and one atomic skip-locked lease query cover almost every real failure mode a transactional email pipeline faces in production.</p>

<p>Across all four layers, the guiding rule stays the same: be honest about uncertainty. Reject unverified signatures before parsing, return 5xx when bounce storage fails so the provider retries, defer sends when suppression or quota storage is unreachable, and pair atomic time-bounded leases with deterministic idempotency keys so recovery never turns into duplicate mail.</p>

<h2>References</h2>

<ul>
  <li><a href="https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md">Standard Webhooks Specification</a>: Canonical webhook signing format, header names, replay tolerance, and base64 secret encoding.</li>
  <li><a href="https://docs.svix.com/receiving/verifying-payloads/how-manual">Svix Docs: Verifying Webhooks Manually</a>: Manual verification steps for signed webhook headers, base64-encoded secrets, and constant-time comparison.</li>
  <li><a href="https://datatracker.ietf.org/doc/html/rfc5321">IETF RFC 5321: Simple Mail Transfer Protocol</a>: SMTP delivery status semantics, transient 4xx deferrals, and permanent 5xx bounce responses.</li>
  <li><a href="https://builder.aws.com/content/3EumjoZascWd1oZiEgL8ORlv3qE/timeouts-retries-and-backoff-with-jitter">AWS Builders' Library: Timeouts, retries, and backoff with jitter</a>: Why bounded timeouts, exponential backoff, and jitter prevent synchronized retry storms.</li>
  <li><a href="https://www.postgresql.org/docs/current/sql-select.html">PostgreSQL SELECT Documentation</a>: Locking clause semantics for FOR UPDATE SKIP LOCKED in concurrent queue consumers.</li>
  <li><a href="https://resend.com/docs/api-reference/emails/send-email">Resend API Reference: Send Email</a>: Request schema and idempotency key behavior for safe outbound retries.</li>
</ul>
`,
};
