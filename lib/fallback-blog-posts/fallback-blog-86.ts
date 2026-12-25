import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-86",
  slug: "tier-0-on-demand-previews-secret-isolation-and-fail-closed-quota-headroom",
  title:
    "Tier 0 on-demand previews, value-free secret isolation, and fail-closed quota headroom",
  dek: "How deruiter.dev recovered from Vercel Hobby's 100-deployment daily limit with ADR 0071 database-free previews, value-free environment preflight checks, fail-closed headroom forecasting, and a non-destructive Neon capacity inventory under ADR 0036.",
  pillar: "field-notes",
  tags: "field-notes, vercel, neon, previews, quota-governance, secret-isolation, fail-closed, adr-0071, adr-0036, vitest",
  published: true,
  reading_time_minutes: 11,
  hero_image_url: null,
  created_at: new Date("2026-12-24T19:00:00.000Z"),
  updated_at: new Date("2026-12-24T19:00:00.000Z"),
  body: `
<p>Running a full-stack Next.js site on free tiers works smoothly until automated tooling collides with a quiet platform ceiling. On 2026-09-24, <code>deruiter.dev</code> hit Vercel Hobby's 100 deployments per day limit even though almost none of those builds actually ran. Git deployments were still enabled on feature branches, and Vercel records a cancelled deployment against the daily quota every time a branch push arrives. A month later, on 2026-10-27, Vercel Hobby's Fluid Active CPU meter reached roughly 3h20m of its 4-hour rolling 30-day cap. Builds do not count toward Fluid Active CPU, but every function invocation on an open preview deployment does.</p>
<p>Those two incidents, recorded in <code>adr/0071-on-demand-isolated-previews.md</code> (accepted 2026-10-27 under <code>#1169</code>), pushed me to treat preview environments and free-tier quotas as tested code rather than dashboard folklore. This field note walks through the system now running on <code>main</code>: Tier 0 database-free on-demand previews, value-free Preview secret isolation in <code>lib/dx/vercel-policy.ts</code>, fail-closed headroom forecasting in <code>scripts/vercel-headroom.ts</code> and <code>scripts/vercel-production-preflight.js</code>, and the non-destructive Neon capacity inventory in <code>scripts/neon-capacity-inventory.ts</code> under <code>adr/0036-free-tier-offloading-and-provider-quota-governance.md</code>.</p>

<h2>1. Why per-push previews break on Hobby quotas</h2>
<p>When a repository receives steady commits from both manual work and coding agents, enabling automatic Git preview deployments turns every push into a quota event. At roughly 14 merges a day plus their intermediate pushes, branch activity quickly approaches Vercel Hobby's 100 deployments per day ceiling and competes for the plan's single concurrent deployment slot. Worse, every preview URL left open after review keeps its serverless functions reachable, quietly spending the 4-hour rolling 30-day Fluid Active CPU budget.</p>
<p>Before 2026-10-27, Preview deployments had a second problem: the Vercel Preview scope shared production credentials for Neon, Resend, Upstash, QStash, and Sentry. Turning previews back on without isolating those variables would have let an unmerged pull request query production Postgres, burn the 10,000 daily Upstash Redis commands, send real mail through Resend's 100-email daily cap, or flood Sentry's 5,000 monthly error budget.</p>
<p>That morning, I moved the shared service credentials to Production only and enabled Vercel's Separate Production Secret Values setting. Preview now holds only the Clerk development keys and <code>NODE_OPTIONS</code>. With the dashboard cleaned up, ADR 0071 split preview environments into two explicit tiers.</p>

<h2>2. ADR 0071 Tier 0 and Tier 1 on-demand previews</h2>
<p>Under ADR 0071, previews are created strictly on demand for a single pull request from the Vercel Dashboard or through the Vercel connector when requested. They are never promoted to Production, never attached to a custom domain, and stay behind Vercel Authentication so crawlers cannot wake their functions. Two data tiers define what a preview sees:</p>
<ul>
  <li>Tier 0 (the default, no database) strips every database, cache, email, queue, cron, Sentry, and AWS credential from the Preview scope. During the build, <code>scripts/build.js</code> substitutes an offline dummy connection string so database-backed routes compile from ADR 0012 static fallbacks. Because <code>lib/db.ts</code> refuses to query without a real connection string, rate limiting falls back to memory without Upstash, email runs in simulated mode without Resend, QStash publishes only in production, and the clinical studios build from committed artifacts or run in the browser, the full site renders cleanly for visual and CDN checks.</li>
  <li>Tier 1 (recorded in ADR 0071, not enabled) defines a single Neon branch named <code>preview</code> created as a schema-only branch from production. Because a schema-only branch copies DDL without production rows, subscriber and contact records cannot leak into it by construction. A full copy followed by a scrub leaves personal data readable between the reset and the scrub, whereas a schema-only branch never holds those rows at all. Public content would come from <code>prisma/seed.ts</code>, using one of Neon Free's 3 root branches with 5-minute auto-suspend. Preview builds still never run migrations. Refreshing the schema means deleting and recreating the branch, keeping production as the sole migration path.</li>
</ul>
<p>Production remains completely decoupled from previews. Production ships through the weekly release train (ADR 0063) via the Production Deploy Hook, so a preview never reads <code>WEEKLY_TRAIN</code>, never triggers a migration, and never changes what <code>/api/version</code> reports on <code>deruiter.dev</code>.</p>

<h2>3. Preview gating and value-free secret isolation</h2>
<p>Dashboard settings drift when nobody can review them in a pull request. To keep deployment rules under version control, <code>vercel.json</code> turns Git deployments off across all branches, pins the single daily Hobby cron job, and hands build gating to a zero-dependency Node script:</p>

<pre><code class="language-json">// vercel.json (lines 1-16)
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "framework": "nextjs",
  "buildCommand": "npm run build",
  "installCommand": "npm ci",
  "ignoreCommand": "node scripts/vercel-ignore-build.js",
  "git": {
    "deploymentEnabled": false
  },
  "crons": [
    {
      "path": "/api/cron/maintenance",
      "schedule": "0 0 * * *"
    }
  ]
}</code></pre>

<p>Vercel runs <code>ignoreCommand</code> immediately after cloning and before installing dependencies, so <code>scripts/vercel-ignore-build.js</code> (lines 15 to 40) imports nothing outside Node itself. It checks <code>VERCEL_ENV</code> against <code>BUILT_ENVIRONMENTS = new Set(["production", "preview"])</code>, exits with code <code>1</code> to build production or on-demand preview deployments, and exits with code <code>0</code> to skip anything else. If the script ever throws unexpectedly, Node exits non-zero, which builds. Failing open on an unexpected crash guarantees a bug in the ignore check cannot silently skip a production release.</p>
<p>The entire <code>vercel.json</code> contract is mirrored in <code>VERCEL_CONFIG_POLICY</code> inside <code>lib/dx/vercel-policy.ts</code> (lines 13 to 26) and validated by <code>validateVercelConfig</code> in DX Doctor so nobody can accidentally flip <code>git.deploymentEnabled</code> back to <code>true</code> or add a second cron entry on Hobby.</p>
<p>Once a preview build starts, <code>scripts/build.js</code> executes Phase 0.6 (<code>scripts/vercel-preview-preflight.js</code>, lines 29 to 48) before any application or Prisma code can read an environment variable. Enabling Separate Production Secret Values stops Preview from inheriting production variables, but it cannot stop a human from pasting a production secret into Preview by hand. <code>checkVercelPreviewEnv</code> in <code>lib/dx/vercel-policy.ts</code> (lines 204 to 358) catches that mistake before the deployment ever serves traffic:</p>

<pre><code class="language-ts">// lib/dx/vercel-policy.ts (lines 204-247, 295-347)
export const PRODUCTION_NEON_ENDPOINT = "ep-young-mouse-ap1zkh0m";

export const PRODUCTION_ONLY: readonly string[] = [
  "CRON_SECRET",
  "RESEND_API_KEY",
  "RESEND_WEBHOOK_SECRET",
  "QSTASH_TOKEN",
  "QSTASH_CURRENT_SIGNING_KEY",
  "QSTASH_NEXT_SIGNING_KEY",
  "UPSTASH_REDIS_REST_TOKEN",
  "KV_REST_API_TOKEN",
  "KV_REST_API_READ_ONLY_TOKEN",
  "KV_URL",
  "REDIS_URL",
  "SENTRY_AUTH_TOKEN",
  "BLOB_READ_WRITE_TOKEN",
  "APP_DATABASE_URL",
  "WAREHOUSE_DATABASE_URL",
  "DIRECT_URL",
];

export const PRODUCTION_POSTGRES_PREFIXES: readonly string[] = [
  "POSTGRES_",
  "PG",
];

export const LEGACY_AWS_INTEGRATION_PREFIXES: readonly string[] = [
  "DSQL_",
  "DYNAMODB_",
];</code></pre>

<p>When <code>shouldRunPreviewPreflight</code> sees <code>VERCEL=1</code> and <code>VERCEL_ENV=preview</code>, <code>checkVercelPreviewEnv</code> runs four layered checks across the sorted environment keys:</p>
<ul>
  <li>It scans every non-empty variable value for <code>PRODUCTION_NEON_ENDPOINT</code> (<code>ep-young-mouse-ap1zkh0m</code>), which appears in both pooled and direct Neon hostnames.</li>
  <li>It blocks all 16 exact names in <code>PRODUCTION_ONLY</code>, including <code>WAREHOUSE_DATABASE_URL</code> and <code>DIRECT_URL</code> (which would override <code>prisma.config.ts</code> datasource resolution).</li>
  <li>It rejects any variable carrying the <code>POSTGRES_</code> or <code>PG</code> integration prefixes or the retired <code>DSQL_</code> and <code>DYNAMODB_</code> AWS prefixes.</li>
  <li>It checks <code>CLERK_SECRET_KEY</code> for <code>sk_live_</code> and <code>NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY</code> for <code>pk_live_</code> so production authentication keys cannot enter a preview build.</li>
</ul>
<p>The most important design rule in <code>vercel-policy.ts</code> is value-free logging. Build logs outlive the deployment and are readable by every member of the Vercel team. Neither <code>problems</code> nor <code>summary</code> ever interpolates a variable value. If a check fails, Phase 0.6 prints only the variable name and the static reason string (for example, that a key names the production Neon endpoint or uses a Clerk live prefix) and exits non-zero.</p>

<h2>4. Fail-closed Vercel headroom forecasting</h2>
<p>Preventing runaway preview builds only solves half the quota problem. You also need early warning when rolling 30-day storage or build hours creep toward the Hobby limits. On 2026-09-12, <code>adr/0036-free-tier-offloading-and-provider-quota-governance.md</code> noted the account sitting at 9.6 of 10 GB (96%) Functions Storage and 86 of 100 hours (86%) build time. To stop that from recurring silently, <code>scripts/vercel-headroom.ts</code> models headroom evaluation with strict fail-closed semantics.</p>
<p><code>DEFAULT_THRESHOLDS</code> (lines 85 to 89) sets three boundaries: an 80% warning threshold, a 95% critical threshold, and a 30-day maximum sample age. Inside <code>evaluateMeter</code> (lines 307 to 391), any missing, negative, or non-finite <code>used</code> or <code>limit</code> value, any unparseable timestamp, or any sample tagged with <code>source: "unverified-api-probe"</code> immediately evaluates to <code>severity: "unreadable"</code>:</p>

<pre><code class="language-ts">// scripts/vercel-headroom.ts (lines 85-89, 314-344)
export const DEFAULT_THRESHOLDS: ThresholdConfig = {
  warningThresholdPercentage: 80.0,
  criticalThresholdPercentage: 95.0,
  maxSampleAgeDays: 30,
};

if (
  sample.used === null ||
  typeof sample.used !== "number" ||
  !Number.isFinite(sample.used) ||
  sample.used &lt; 0 ||
  sample.limit === null ||
  !Number.isFinite(sample.limit) ||
  sample.limit &lt;= 0 ||
  !Number.isFinite(Date.parse(sample.timestamp)) ||
  sample.source === "unverified-api-probe"
) {
  return {
    resource: sample.resource,
    used: sample.used,
    source: sample.source ?? "snapshot-budget",
    limit: sample.limit,
    unit: sample.unit,
    usagePercentage: null,
    headroom: null,
    headroomPercentage: null,
    severity: "unreadable",
    isStale: false,
    isUnreadable: true,
    message: \`Provider measurement or quota unavailable, unreadable, or unverified for \${sample.resource}. Metric treated as unknown, not zero.\`,
    growthForecast: {
      status: "unknown",
      samplesAnalyzed: 0,
      reason: "Metric unreadable",
    },
  };
}</code></pre>

<p>A missing or unverified meter is never coerced to zero and never assumed healthy. If a valid sample is older than 30 days, <code>evaluateMeter</code> marks it <code>severity: "stale"</code> so an outdated snapshot cannot mask fresh growth.</p>
<p>Three supporting components turn raw samples into operational signals:</p>
<ul>
  <li><code>calculateGrowthForecast</code> (lines 232 to 301) requires at least 3 valid numeric samples with strictly increasing timestamps before extrapolating a daily burn rate and estimated days until exhaustion. With fewer than 3 samples it returns <code>status: "unknown"</code>, and when usage is flat or shrinking it returns <code>estimatedDaysUntilExhaustion: "stable_or_contracting"</code>.</li>
  <li><code>HeadroomAlertManager</code> (lines 398 to 460) tracks active severities per resource and deduplicates identical <code>resource:severity</code> alerts across a default 1-hour cooldown (<code>3600000</code> ms). When a meter drops from <code>warning</code> or <code>critical</code> back to <code>healthy</code>, it emits an explicit recovery event with <code>isRecovery: true</code>.</li>
  <li><code>FREE_TIER_BUDGET_LEDGER</code> (lines 95 to 226) keeps a 12-entry multi-provider ledger spanning Vercel (Functions Storage, Deployment Storage, Build Time, Deployment Rate Limit), Upstash (Redis Commands, Redis Storage), Neon (Storage, Compute Hours), Resend (Outbound Emails), Clerk (Monthly Active Users), and Sentry (Error Events, Performance Spans). Meters that lack an authenticated live API feed stay explicitly marked <code>observedUsage: null</code> and <code>status: "unknown"</code>.</li>
</ul>
<p>When an operator runs <code>verifyVercelHeadroomCapacity</code> in <code>scripts/vercel-production-preflight.js</code> (lines 296 to 490), the preflight executes <code>scripts/vercel-headroom.ts --strict --json</code> in a child process and passes the parsed JSON to <code>validateParsedHeadroomReport</code>. That validator enforces the exact schema for all three named meters (<code>functionsStorage</code> in <code>GB</code>, <code>deploymentStorage</code> in <code>GB</code>, and <code>buildTime</code> in <code>hours</code>). It rejects any meter whose <code>source</code> is not <code>"snapshot-budget"</code>, fails on <code>critical</code>, <code>stale</code>, or <code>unreadable</code> severities, blocks whenever <code>meter.used / meter.limit &gt;= 0.95</code>, verifies that the report timestamp is neither older than 30 days nor more than 60 seconds in the future, and requires <code>parsed.hasCriticalAlerts === false</code>. Any subprocess failure is caught without printing raw stdout or stderr so tokens cannot slip into logs.</p>

<h2>5. Neon capacity inventory and multi-provider ceilings</h2>
<p>Database storage receives the same snapshot-plus-invariant discipline in <code>scripts/neon-capacity-inventory.ts</code> (lines 152 to 285). The 2026-10-27 observed snapshot of the <code>neon-gray-drum</code> project records a single branch, <code>main</code> (<code>br-snowy-butterfly-apmzw7bd</code>, endpoint <code>ep-young-mouse-ap1zkh0m</code>), using <code>32,849,920</code> bytes (<code>31.3 MiB</code>) of the <code>512 MiB</code> branch limit, leaving <code>0.47 GiB</code> (94%) headroom while <code>pg_database_size</code> reports <code>9 MB</code>. Compute is capped at <code>0.25 CU</code> with a 5-minute (<code>300</code> second) auto-suspend timer, and point-in-time recovery is 6 hours (<code>21,600</code> seconds), backed by weekly encrypted exports for older incidents.</p>
<p>Because capacity scripts are tempting places to bolt on automatic pruning, <code>runNeonCapacityInventoryVerification</code> (lines 248 to 285) enforces three hard non-destructive invariants every time it runs:</p>
<ul>
  <li>Candidate target IDs must be unique, throwing immediately if a duplicate cleanup candidate appears.</li>
  <li>Protected targets (specifically <code>neon-gray-drum</code> branch <code>main</code>) must never appear in the cleanup candidate list.</li>
  <li>Every cleanup candidate must carry <code>destructiveActionExecuted === false</code>, guaranteeing the inventory script never drops a branch or mutates cloud state.</li>
</ul>
<p>Stepping back to the whole stack, <code>adr/0036-free-tier-offloading-and-provider-quota-governance.md</code> aligns all six external providers around the same principle: keep public browsing traffic off metered backends.</p>
<ul>
  <li>Vercel Hobby caps the account at 10 GB Functions Storage, 100 build hours per month, 100 deployments per day, 4 CPU-hours of Fluid Active CPU, 360 GB-hours of Provisioned Memory, 1,000,000 Function Invocations, and one scheduled cron job per day (<code>0 0 * * *</code>) with a 10-second timeout. All background jobs therefore run sequentially inside <code>/api/cron/maintenance</code>, clamped to 8 seconds.</li>
  <li>Neon Free provides 1 GB Postgres storage and 100 CU-hours per project per month (recorded in the 2026-11-10 ADR 0036 amendment, alongside the 512 MiB branch ceiling noted in the 2026-10-27 <code>neon-gray-drum</code> inventory) with 5-minute auto-suspend. Next.js ISR (<code>revalidate = 86400</code>) and Upstash Redis read-through caching shield Postgres so browsing requests never wake suspended compute.</li>
  <li>Upstash Redis allows 10,000 commands per day, 256 MB storage, and 100 requests per second. Rate limiters use <code>ephemeralCache</code> in memory, apply only to mutative routes (<code>/api/contact</code>, <code>/api/newsletter</code>, <code>/api/telemetry</code>), and batch multi-key writes through <code>redis.pipeline()</code>.</li>
  <li>Resend allows 100 emails per day and 3,000 per month on 1 sending domain, guarded by a 2-second form duration gate, a hidden honeypot field, connection-hash rate limiting, and simulated delivery outside production.</li>
  <li>Sentry allows 5,000 errors and 10,000 transaction spans per month, kept within budget by setting <code>tracesSampleRate</code> to <code>0</code> outside production and <code>0.05</code> in production while dropping benign browser noise in <code>beforeSend</code>.</li>
  <li>Clerk provides 10,000 monthly active users on its free tier and is scoped strictly to the operator <code>/admin</code> portal.</li>
</ul>

<h2>6. Contract tests and honest trade-offs</h2>
<p>Policy scripts rot quickly if they are not pinned to unit tests. On <code>main</code>, 139 Vitest tests across 6 suites (2,137 lines total) lock down these preview and quota contracts:</p>
<ul>
  <li><code>__tests__/vercel-headroom.test.ts</code> (33 tests, 774 lines) verifies 80% and 95% threshold transitions, 30-day staleness, <code>unreadable</code> coercion for missing or unverified probes, 3-sample growth forecasting, 1-hour alert cooldowns, recovery events, and the 12-entry budget ledger.</li>
  <li><code>__tests__/vercel-production-preflight.test.ts</code> (53 tests, 716 lines) verifies production environment checks, Upstash PING validation, and strict headroom report rejection on missing meters, bad units, unverified sources, stale timestamps, or 95% breaches.</li>
  <li><code>__tests__/vercel-preview-preflight.test.ts</code> (30 tests, 257 lines) verifies that <code>PRODUCTION_NEON_ENDPOINT</code>, all 16 <code>PRODUCTION_ONLY</code> keys, <code>POSTGRES_</code>/<code>PG</code>/<code>DSQL_</code>/<code>DYNAMODB_</code> prefixes, and Clerk live keys fail the build while emitting zero secret values, and holds <code>PRODUCTION_NEON_ENDPOINT</code> equal to the Neon capacity inventory.</li>
  <li><code>__tests__/vercel-ignore-build.test.ts</code> (6 tests, 55 lines) verifies exit code <code>1</code> for <code>production</code> and <code>preview</code>, exit code <code>0</code> for other environments, and zero external dependencies.</li>
  <li><code>__tests__/vercel-retention-inventory.test.ts</code> (8 tests, 155 lines) verifies deployment retention evidence and non-destructive inventory invariants.</li>
  <li><code>__tests__/neon-capacity-inventory.test.ts</code> (9 tests, 180 lines) verifies the <code>neon-gray-drum</code> snapshot structure, protected target exclusion, and non-destructive guarantees.</li>
</ul>
<p>None of this comes for free, and four trade-offs are worth calling out directly:</p>
<ul>
  <li>Tier 0 previews cannot display content that lives only in the production database, such as a draft edited exclusively through <code>/admin</code>, and contact forms or reactions cannot persist. Turning on Tier 1 schema-only branches would cover seeded schema behavior, but still omits production rows by design.</li>
  <li>Snapshot-based headroom tracking drifts between manual observations. Because public Hobby APIs do not expose every billing meter and routine CI does not hold a <code>NEON_API_KEY</code>, both <code>vercel-headroom.ts</code> and <code>neon-capacity-inventory.ts</code> depend on dated snapshots. The 30-day staleness rule prevents silent decay, at the cost of forcing periodic human re-observation.</li>
  <li>On-demand previews still rely on deleting the deployment after a pull request merges or closes. If a preview sits open and receives traffic, its functions continue drawing from the same 4-hour Fluid Active CPU pool.</li>
  <li>Linear 3-sample extrapolation in <code>calculateGrowthForecast</code> catches steady storage or build-time creep without statistical complexity, but it smooths over sudden step-function jumps such as an unexpected bundle regression or a burst of retries.</li>
</ul>
<p>Even with those limits, moving preview isolation and quota governance out of ad-hoc dashboard clicks and into tested, fail-closed scripts changed how calm it feels to operate on free tiers. A misconfigured Preview secret stops in Phase 0.6 before it can touch Neon, an expired headroom snapshot refuses to masquerade as healthy, and every branch push stays off the 100-deployment daily counter until someone explicitly asks for a preview.</p>

<h2>References</h2>
<ul>
  <li><a href="https://vercel.com/docs/plans/hobby">Vercel Hobby Plan Documentation</a></li>
  <li><a href="https://vercel.com/docs/limits">Vercel Limits Documentation</a></li>
  <li><a href="https://neon.com/docs/introduction/plans">Neon Plans Documentation</a></li>
  <li><a href="https://neon.com/docs/guides/branching-schema-only">Neon Schema-only Branches Documentation</a></li>
</ul>
`,
};
