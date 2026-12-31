import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-86",
  slug: "tier-0-on-demand-previews-secret-isolation-and-fail-closed-quota-headroom",
  title:
    "Database-Free On-Demand Previews, Value-Free Secret Isolation, and Fail-Closed Quota Headroom",
  dek: "How I recovered from Vercel Hobby's 100-deployment daily ceiling using database-free on-demand previews, value-free secret isolation checks, fail-closed quota headroom forecasting, and a non-destructive Postgres capacity inventory.",
  pillar: "field-notes",
  tags: "field-notes, vercel, neon, preview-deployments, quota-governance, secret-isolation, fail-closed, free-tier-architecture",
  published: true,
  reading_time_minutes: 10,
  hero_image_url: null,
  created_at: new Date("2026-12-24T19:00:00.000Z"),
  updated_at: new Date("2026-12-31T14:55:00.000Z"),
  body: `
<p>Running a full-stack Next.js site on free-tier infrastructure works smoothly until steady automation collides with a quiet platform ceiling. Treating preview environments, secret boundaries, and provider quotas as tested, fail-closed build policies instead of ad-hoc dashboard clicks is what keeps a free-tier stack calm under daily pull request traffic. On 2026-09-24, this site hit Vercel Hobby's 100-deployments-per-day cap even though almost none of those builds actually ran, because Git deployments were still active on feature branches and every cancelled branch push still counted against the daily quota. A month later, on 2026-10-27, Vercel Hobby's Fluid Active CPU meter climbed to roughly 3 hours and 20 minutes of its 4-hour rolling 30-day ceiling, driven by serverless invocations on open preview deployments.</p>

<p>Those two incidents, along with an earlier 2026-09-12 snapshot showing the account at 9.6 of 10 GB Functions Storage (96%) and 86 of 100 monthly build hours (86%), forced a structural change. Every rule governing preview builds, credential isolation, headroom forecasting, and database capacity now lives in version-controlled policy checks that fail closed when anything drifts.</p>

<h2>Why per-push previews break on Hobby quotas</h2>

<p>When a repository receives steady commits from manual work and coding agents, automatic Git preview deployments turn every branch push into a quota event. At roughly 14 merges a day plus intermediate pushes, branch activity quickly approaches the 100-deployment daily limit and competes for the plan's single concurrent build slot. Worse, every preview URL left open after review keeps its serverless functions reachable, quietly burning the 4-hour rolling 30-day Fluid Active CPU budget even though builds themselves do not count toward that meter.</p>

<p>Before 2026-10-27, Preview deployments carried a second risk: the Preview environment scope shared production credentials for Postgres, outbound email, Redis, message queues, and error tracking. Turning previews back on without isolating those secrets would have let an unmerged branch query production Postgres, consume the 10,000 daily Upstash Redis commands, send real messages through Resend's 100-email daily limit, or flood Sentry's 5,000 monthly error budget.</p>

<p>That morning, I moved every shared service credential to Production only and enabled Vercel's Separate Production Secret Values setting. The Preview scope now retains only development authentication keys and Node runtime options. With the dashboard cleaned up, preview environments were split into two explicit tiers.</p>

<h2>Two-tier on-demand previews</h2>

<p>Previews are now created strictly on demand for a single pull request from the Vercel Dashboard or connector when a visual or CDN check is actually needed. They are never promoted to Production, never attached to a custom domain, and stay behind Vercel Authentication so crawlers cannot wake their functions. Two data tiers define what a preview can reach:</p>

<ul>
  <li>Tier 0 (the default, database-free mode) strips every database, cache, email, queue, scheduled job, error-tracking, and cloud credential from the Preview scope. During the build, an offline placeholder connection string allows database-backed routes to compile from static fallbacks. Because the database layer refuses to query without a real connection string, rate limiting falls back to in-memory storage, outbound email runs in simulated mode, background queues publish only in production, and the interactive tools on <a href="/platform">the platform</a> compile from committed artifacts or run locally in the browser. The full site renders cleanly for visual and layout review without touching a single metered backend.</li>
  <li>Tier 1 (designed on paper, intentionally disabled) defines a single schema-only Neon branch forked from production. A schema-only branch copies table definitions without production rows, so subscriber and contact records cannot leak into previews by construction. A full database copy followed by a scrub leaves personal data readable between the reset and the scrub, whereas a schema-only branch never holds those rows in the first place. Public content would be seeded synthetically, using one of Neon Free's three root branches with a 5-minute auto-suspend timer. Preview builds would still never run migrations, and refreshing the schema would mean deleting and recreating the branch so production remains the sole migration path.</li>
</ul>

<p>Production stays completely decoupled from previews. Production ships through the weekly release train (covered in <a href="/blog/polyglot-ci-hash-pinned-python-caches-and-release-train-hardening">polyglot CI, hash-pinned caches, and release-train hardening</a>) via a dedicated deploy hook, so a preview never triggers a schema migration and never alters what the live production version endpoint reports.</p>

<h2>Build gating and value-free secret isolation</h2>

<p>Dashboard settings drift whenever nobody can review them in a pull request. Deployment rules therefore live in repository configuration with automatic Git deployments disabled across all branches, a single daily scheduled maintenance job pinned for the Hobby plan, and build gating delegated to a zero-dependency Node check that runs before package installation.</p>

<p>That pre-install gate inspects the target deployment environment and allows only production or explicit on-demand preview runs to build, skipping everything else. One subtle design choice matters here: if the pre-install check itself ever throws an unexpected runtime error, it exits non-zero so the build proceeds. Failing open on an unexpected crash inside the skip script guarantees a bug in the skip check cannot silently drop a production release.</p>

<p>A separate configuration validator mirrors that deployment policy inside the repository's local health checks so nobody can accidentally turn automatic Git deployments back on or register a second daily cron job that Hobby rejects.</p>

<p>Once an on-demand preview build begins, an environment preflight runs before any application or ORM module can read environment variables. Turning on Separate Production Secret Values stops Preview from inheriting production variables automatically, but it cannot stop a person from pasting a production secret into Preview by hand. The preview preflight catches that mistake through four layered checks over sorted environment keys:</p>

<ol>
  <li>It scans every non-empty variable value for the production Neon endpoint identifier, which appears in both pooled and direct database hostnames.</li>
  <li>It blocks 16 exact production-only variable names covering cron secrets, email keys and webhook secrets, queue tokens and signing keys, Redis and key-value tokens, error-tracking auth tokens, blob storage tokens, and direct or warehouse database URLs.</li>
  <li>It rejects any variable carrying standard Postgres integration prefixes or retired legacy cloud database prefixes.</li>
  <li>It inspects authentication keys for live production key prefixes so production auth credentials cannot enter a preview build.</li>
</ol>

<p>The strictest rule in this preflight is value-free logging. Build logs outlive the deployment and remain readable across the team. Neither individual error lines nor summary output ever interpolate an environment variable's value. When a check fails, the build stops immediately and prints only the offending variable name alongside a static reason string, such as matching the production database endpoint or carrying a live authentication prefix.</p>

<h2>Fail-closed quota headroom forecasting</h2>

<p>Stopping runaway preview builds solves only half of the free-tier problem. You also need early warning when rolling 30-day storage or build hours creep toward platform ceilings. Rather than trusting ad-hoc dashboard glances, the headroom evaluator enforces strict fail-closed semantics with three boundaries: an 80% warning threshold, a 95% critical threshold, and a 30-day maximum sample age.</p>

<p>Whenever a meter has a missing, negative, or non-finite usage or limit value, an unparseable timestamp, or an unverified API probe source, the evaluator classifies it as unreadable. A missing or unverified meter is never coerced to zero and never assumed healthy. If a valid observation is older than 30 days, the evaluator marks it stale so an outdated snapshot cannot mask fresh consumption.</p>

<p>Three supporting components turn raw usage snapshots into operational signals:</p>

<ul>
  <li>Growth forecasting requires at least three valid numeric samples with strictly increasing timestamps before extrapolating a daily burn rate and estimated days until exhaustion. Fewer than three samples return an unknown forecast, and flat or shrinking usage reports as stable or contracting rather than dividing by zero.</li>
  <li>Alert state tracking deduplicates identical resource-and-severity notifications across a default 1-hour cooldown window, then emits an explicit recovery signal whenever a meter drops from warning or critical back into the healthy band.</li>
  <li>A 12-entry multi-provider budget ledger tracks Vercel (Functions Storage, Deployment Storage, Build Time, Deployment Rate Limit), Upstash (Redis Commands, Redis Storage), Neon (Storage, Compute Hours), Resend (Outbound Emails), Clerk (Monthly Active Users), and Sentry (Error Events, Performance Spans). Any meter lacking an authenticated live API feed stays explicitly marked unknown rather than guessing zero.</li>
</ul>

<p>Before a production release, the production preflight runs the headroom evaluator in strict JSON mode inside an isolated subprocess and validates the parsed report against the exact schema for all three named Vercel meters (Functions Storage in GB, Deployment Storage in GB, and Build Time in hours). It rejects any unverified source, blocks on critical, stale, or unreadable severities, fails whenever usage reaches 95% or higher, checks that the report timestamp is neither older than 30 days nor more than 60 seconds in the future, and catches subprocess failures without dumping raw output streams where tokens could slip into logs.</p>

<h2>Non-destructive Postgres capacity inventory and multi-provider ceilings</h2>

<p>Database storage follows the same snapshot-plus-invariant discipline. An observed snapshot of the production Postgres project recorded a single active branch using 32,849,920 bytes (31.3 MiB) out of its 512 MiB branch ceiling, leaving 0.47 GiB (94%) headroom while logical database size sat around 9 MB. Compute stays capped at 0.25 compute units with a 5-minute auto-suspend timer, and point-in-time recovery covers 6 hours, backed by weekly encrypted exports for older recovery windows.</p>

<p>Capacity scripts are tempting places to bolt on automatic cleanup, which is how accidental data deletion happens. The inventory verification step therefore enforces three non-destructive invariants on every run: candidate cleanup target identifiers must be unique, protected targets (specifically the production main branch) must never appear in any cleanup list, and every listed candidate must confirm that no destructive action was executed. The inventory can report unused branches for human review, but it never mutates cloud state.</p>

<p>Stepping back across the entire stack, all six external providers follow one shared architectural rule: keep public browsing traffic off metered backends. The table below summarizes the free-tier ceilings and the specific offloading controls holding each provider inside budget.</p>

<table>
  <thead>
    <tr>
      <th>Provider</th>
      <th>Free-tier ceiling</th>
      <th>Primary offloading and guard strategy</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Vercel Hobby</td>
      <td>10 GB Functions Storage, 100 build hours/month, 100 deployments/day, 4 CPU-hours Fluid Active CPU, 360 GB-hours memory, 1,000,000 invocations, 1 daily cron (10s timeout)</td>
      <td>Disable per-push Git previews, require on-demand Tier 0 previews, and run all scheduled tasks sequentially inside one daily maintenance route clamped to 8 seconds.</td>
    </tr>
    <tr>
      <td>Neon Free</td>
      <td>1 GB project storage (512 MiB branch ceiling on observed inventory), 100 CU-hours/month, 5-minute auto-suspend</td>
      <td>Shield Postgres with daily incremental static revalidation and Redis read-through caching so public browsing traffic never wakes suspended compute.</td>
    </tr>
    <tr>
      <td>Upstash Redis</td>
      <td>10,000 commands/day, 256 MB storage, 100 requests/second</td>
      <td>Enable in-memory ephemeral caching on rate limiters, restrict rate limiting to mutative endpoints (see <a href="/blog/pre-parse-rate-limits-and-bounded-upstream-timeouts-in-nextjs">pre-parse rate limits and bounded timeouts</a>), and batch multi-key writes via pipelines.</td>
    </tr>
    <tr>
      <td>Resend</td>
      <td>100 emails/day, 3,000 emails/month, 1 sending domain</td>
      <td>Enforce a 2-second form duration gate, a hidden honeypot field, connection-hash rate limiting, and simulated delivery outside production.</td>
    </tr>
    <tr>
      <td>Sentry</td>
      <td>5,000 error events/month, 10,000 transaction spans/month</td>
      <td>Set trace sampling to zero outside production and 5% in production while dropping benign browser noise before transmission.</td>
    </tr>
    <tr>
      <td>Clerk</td>
      <td>10,000 monthly active users</td>
      <td>Scope authentication strictly to the operator administration portal rather than public visitor routes.</td>
    </tr>
  </tbody>
</table>

<h2>Contract test coverage and honest trade-offs</h2>

<p>Policy checks rot quickly when they are not pinned to automated unit tests. Across six focused test suites totaling 139 contract tests, the repository verifies the 80% and 95% headroom transitions, 30-day staleness handling, unreadable coercion for missing or unverified probes, 3-sample growth forecasting, 1-hour alert cooldowns, recovery events, the 12-entry multi-provider ledger, strict production preflight rejection rules, value-free preview secret blocking across all 16 production-only keys and live authentication prefixes, parity between the preview endpoint blocklist and the Postgres capacity inventory, pre-install ignore-gate exit codes, and non-destructive inventory invariants.</p>

<p>None of this comes for free, and four real trade-offs are worth naming directly:</p>

<ul>
  <li>Tier 0 previews cannot render content that exists only inside the production database, such as an unpublished draft edited through the admin portal, and interactive forms or reactions cannot persist across reloads. Enabling Tier 1 schema-only branches would cover seeded schema behavior, while still intentionally omitting production rows.</li>
  <li>Snapshot-based headroom tracking drifts between manual observations. Because public Hobby APIs do not expose every billing meter and routine CI does not hold live database provider API keys, both headroom forecasting and capacity inventory rely on dated snapshots. The 30-day staleness limit prevents silent decay at the cost of periodic human re-observation.</li>
  <li>On-demand previews still require discipline to delete after a pull request merges or closes. If a preview deployment sits open and continues receiving traffic, its serverless functions still draw from the same 4-hour Fluid Active CPU pool.</li>
  <li>Linear 3-sample extrapolation catches steady storage or build-time creep without statistical overhead, but it smooths over sudden step-function jumps such as an unexpected bundle regression or a burst of build retries.</li>
</ul>

<p>Even with those constraints, moving preview isolation and quota governance out of ad-hoc dashboard settings and into tested, fail-closed checks changed how predictable it feels to operate on free tiers. A misconfigured preview secret halts before it can reach production Postgres, an expired headroom snapshot refuses to masquerade as healthy, and routine branch pushes stay off the 100-deployment daily counter until someone explicitly asks for a preview.</p>

<h2>References</h2>

<ul>
  <li><a href="https://vercel.com/docs/plans/hobby">Vercel Hobby Plan Documentation</a></li>
  <li><a href="https://vercel.com/docs/limits">Vercel Limits Documentation</a></li>
  <li><a href="https://neon.com/docs/introduction/plans">Neon Plans Documentation</a></li>
  <li><a href="https://neon.com/docs/guides/branching-schema-only">Neon Schema-only Branches Documentation</a></li>
</ul>
`,
};
