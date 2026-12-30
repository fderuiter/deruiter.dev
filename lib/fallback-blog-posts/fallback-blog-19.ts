import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-19",
  slug: "a-cloud-warehouse-no-visitor-waits-on",
  title:
    "Zero-Runtime-Cost Cloud Data Warehouses: CI-Driven OIDC Loads and Build-Time Static Reads",
  dek: "How to back a clinical data platform with Aurora DSQL and DynamoDB on permanent free quotas, using short-lived OIDC credentials from CI for writes, build-time static reads for visitors, and read-back parity manifests.",
  pillar: "clinical-data-engineering",
  tags: "aws, aurora-dsql, dynamodb, data-warehouse, oidc, static-generation, cloud-architecture, governance",
  published: true,
  reading_time_minutes: 6,
  hero_image_url: null,
  created_at: new Date("2026-10-27T15:00:00.000Z"),
  updated_at: new Date("2026-12-30T14:00:00.000Z"),
  body: `
<p>A cloud data warehouse backing a public web platform does not need to answer live visitor requests or burn through serverless compute quotas. By separating writes into a continuous integration workflow authenticated through short-lived OIDC federation and restricting reads strictly to the static site build step, a clinical data platform can maintain a real cloud warehouse of record on permanent free-tier quotas while keeping runtime server compute at zero.</p>

<p>Designing the access paths, parity checks, and exit plan before running the first load matters far more than the specific database engine sitting underneath. Those boundaries decide whether a warehouse stays cheap, auditable, and easy to migrate later.</p>

<h2>Designing around permanent free quotas and compute ceilings</h2>

<p>The <a href="/platform">Clinical Data Platform</a> on this site runs its interactive analytics on a synthetic study warehouse inside the browser using DuckDB. For months, its cloud counterpart existed only as an unprovisioned reference design because keeping a live cloud account running usually invites surprise monthly bills.</p>

<p>Two constraints shaped the live architecture. First, I wanted cloud storage backed strictly by permanent monthly free quotas rather than expiring promotional credits. Among the AWS services available through Marketplace provisioning with short-lived OIDC credentials, two fit that requirement: Aurora DSQL, which offers 100,000 distributed processing units and 1 GB of storage per month, and DynamoDB, which offers 25 GB of storage alongside 25 provisioned read and 25 provisioned write capacity units.</p>

<p>Second, the site runs on a free-tier hosting plan capped at four hours of active serverless CPU every thirty days, and normal site operations already consumed roughly three hours and fifteen minutes of that budget. Any architecture that queried a cloud database on incoming page requests would push the site over its compute limit and add latency for every visitor.</p>

<h2>One write path from CI, one read path at build time</h2>

<p>Each cloud store serves a single, clearly bounded purpose. Aurora DSQL holds the warehouse of record: the synthetic gold-layer clinical tables are loaded into it and verified against the local DuckDB warehouse. DynamoDB serves as the operational run ledger, recording one item per pipeline execution or weekly release with version numbers, input hashes, and conformance summaries.</p>

<p>I spent more design time defining who can touch these stores and when than configuring the databases themselves:</p>

<ul>
  <li>Writes originate exclusively from GitHub Actions workflows running on the main branch, authenticated through an AWS OIDC role. Zero static access keys exist in repository secrets or developer laptops. The IAM policy permits connecting only to that single cluster, putting, querying, and describing items on that single table, and reading one billing usage metric. An automated policy test pins that permission list so scope creep fails continuous integration immediately. Pull requests, forks, and feature branches cannot assume the role.</li>
  <li>Reads occur exclusively during the production site build through a dedicated read-only role. No route handler, server component, incremental revalidation hook, or middleware function ever calls AWS at request time. Visitors receive pre-rendered static pages, and serverless CPU usage stays completely flat.</li>
  <li>A failed warehouse read fails the production build outright, enforcing the same fail-closed integrity rule the site applies to its primary database and cache. When warehouse environment variables are absent in a local or preview environment, the page omits the warehouse status section honestly rather than substituting fabricated numbers.</li>
</ul>

<p>That separation translates directly to regulated clinical platforms: one automated pipeline writes to the system of record, one narrow read path serves downstream consumers, and human operators never modify warehouse tables by hand.</p>

<h2>Proving warehouse load parity with read-back fingerprints</h2>

<p>Pushing rows into a cloud database is the easy part. Proving that the cloud warehouse contains the exact dataset your pipeline generated takes deliberate engineering. The load plan is deterministic and pure: it emits batched SQL statements sized within Aurora DSQL's limit of 3,000 rows per transaction, alongside an expected table fingerprint computed from the source rows before anything touches the network.</p>

<p>The loader executes the batches, then reads every single table back out of DSQL, computes the exact same fingerprint over the returned rows, and writes a completion manifest only when every table matches its expected fingerprint. Just before dropping the first table at the start of a load, the loader clears the existing manifest. If a network blip or quota limit aborts a load halfway through, the warehouse is left with no manifest at all rather than a stale manifest claiming the previous load is still intact.</p>

<h3>Canonical serialization and dialect boundaries</h3>

<p>Each table fingerprint combines a row count, a total text length, and a deterministic hash computed over sorted canonical row strings so physical return order never causes false mismatches. The design documents clearly that this fingerprint is a parity change detector rather than a cryptographic signature.</p>

<p>Getting both sides to produce identical canonical strings required explicit type formatting rules across PostgreSQL wire types: calendar dates serialize strictly as YYYY-MM-DD, booleans serialize as explicit words, and decimal values travel as text so binary floating-point rounding never contaminates a numeric column.</p>

<p>Aurora DSQL also imposes architectural constraints of its own: no temporary tables, no database triggers, no procedural SQL blocks, and at most one DDL statement per transaction. Rather than contorting the existing DuckDB and T-SQL schema generators with fragile conditionals, DSQL receives its own dedicated DDL generator tailored to those rules.</p>

<h2>Writing the exit plan before the first load</h2>

<p>An AWS Free plan account without a credit card on file closes automatically after six months unless upgraded, and the permanent monthly free quotas continue only on an upgraded account. Rather than waiting until expiration week to scramble, I wrote the complete exit plan before running the first cloud load, paired with a calendar reminder set nearly two months before the deadline.</p>

<p>Leaving remains inexpensive because AWS never holds the sole copy of any dataset. The repository regenerates the entire synthetic gold layer deterministically from scratch, and the run ledger is append-only operational history. Because the loader speaks standard PostgreSQL, the exact same load plan, read-back parity check, and manifest mechanism can point at a separate PostgreSQL schema on another provider with minimal work. The exit checklist also enumerates every cleanup step: disconnecting marketplace integrations, tearing down the IAM stack, removing repository variables, and recording an architectural amendment documenting what moved and why.</p>

<h2>Operating within known quotas</h2>

<p>With the load plan, read-back loader, IAM role template, and workflow merged, the load workflow intentionally starts in manual-trigger mode until the first live execution measures exact DPU consumption. Automating a scheduled load before observing real quota burn is how free-tier architectures drift into paid surprises. A monthly billing check verifies that metered usage beyond the free quotas stays at zero dollars.</p>

<p>Five architectural habits apply equally well to any regulated cloud data platform:</p>

<ul>
  <li>Define the write boundary and read boundary before selecting database products.</li>
  <li>Eliminate static long-lived keys in favor of short-lived OIDC roles scoped to a single resource, guarded by an automated test that fails whenever permissions widen.</li>
  <li>Fail builds cleanly when an upstream data source is unreachable instead of publishing silent fallback numbers that look authoritative.</li>
  <li>Verify every warehouse load with a full read-back parity check, clearing the previous manifest first and writing the new completion record last.</li>
  <li>Document the migration and teardown path while switching providers is still cheap.</li>
</ul>

<p>You can explore the live analytics platform at <a href="/platform">Clinical Data Platform</a> and inspect its system layout at <a href="/platform/architecture">Platform Architecture Views</a>. For related reading on governed analytics and verification boundaries, see <a href="/blog/one-metric-one-definition-every-tool">Compiling Clinical Metrics From One Governed Definition</a> and <a href="/blog/the-engine-checks-the-standard-not-the-study">Separating CDISC CORE Conformance From Study-Specific Data Quality Checks</a>.</p>
`.trim(),
};
