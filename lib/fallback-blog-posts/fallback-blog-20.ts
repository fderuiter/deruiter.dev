import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-20",
  slug: "one-metric-one-definition-every-tool",
  title:
    "Compiling Clinical Metrics From One Governed Definition Across SQL, Semantic Layers, and BI",
  dek: "Why static metric dictionaries always drift across dashboards and analysts, and how defining clinical operations metrics once as structured data lets you compile SQL, semantic layers, and BI measures with dual-engine verification.",
  pillar: "clinical-data-engineering",
  tags: "semantic-layer, clinical-metrics, data-governance, sql, power-bi, metricflow, clinical-operations",
  published: true,
  reading_time_minutes: 7,
  hero_image_url: null,
  created_at: new Date("2026-10-27T23:00:00.000Z"),
  updated_at: new Date("2026-12-30T14:00:00.000Z"),
  body: `
<p>When a dashboard, an analyst's SQL query, and a business intelligence model each define a clinical operations metric independently, they inevitably produce conflicting numbers in the same leadership meeting. Writing a static metric dictionary rarely fixes the problem because documents do not execute, leaving every downstream tool to drift on its own schedule. Defining each metric once as structured data and compiling it into every target SQL dialect, semantic layer, and BI measure eliminates manual translation drift and turns metric governance into an automated build check.</p>

<p>Ask a clinical operations team how long site activation takes and you can easily hear three defensible numbers in one room. The executive dashboard counts from site selection. The analyst's SQL counts from final protocol approval. The BI model counts calendar days where the others count business days, and excludes sites that never activated while the others include them. The team spends its meeting reconciling spreadsheets instead of fixing site bottlenecks. On the <a href="/platform/governance">Clinical Data Governance</a> surface of this site, every metric starts from one executable record instead.</p>

<h2>Treating every metric definition as structured data</h2>

<p>The platform's metric registry holds 53 governed clinical operations metrics. Rather than storing opaque SQL strings, each entry is a structured specification declaring the gold-layer table it reads, the aggregation function, the calculation expression, default filters, analytical grain, permitted grouping dimensions, display unit and format, named business owner and data steward, linked business glossary term, semantic version, and structured change log.</p>

<p>Site activation cycle time, for example, is defined as the median number of days from a site's initial record in the site dimension to its activation date, filtered to sites that have activated. Its metadata explicitly names the governed origin of the start date: the study's protocol finalization date, which the warehouse build uses to open each site's initial version.</p>

<p>From that single structured record, a compiler generates five downstream artifacts automatically:</p>

<ul>
  <li>SQL queries targeting DuckDB, PostgreSQL, and SQL Server, handling the dialect differences in median functions, date arithmetic, and null comparisons cleanly in one place.</li>
  <li>dbt MetricFlow YAML definitions for teams operating a warehouse semantic layer.</li>
  <li>Power BI TMDL measure definitions, carrying over display folders and numeric format strings directly from the registry.</li>
</ul>

<p>Meanwhile, the interactive dashboards on this site run a TypeScript evaluator directly against those exact same metric records. Nobody hand-writes metric formulas in SQL scripts, semantic YAML, or BI models. Every compiled artifact is committed as a checked-in golden file, and continuous integration fails whenever generated outputs drift from the committed files. Any edit to a metric definition surfaces in code review as a synchronized diff across every downstream tool at once.</p>

<h2>Verifying the compiler with independent dual evaluation</h2>

<p>Compiling every tool from a single record eliminates human copy-paste drift, yet it cannot by itself prove the compiler is free of bugs. A broken join or inverted filter compiled five times simply produces the same wrong answer in five places.</p>

<p>To catch compiler defects, the platform computes every metric twice through completely independent implementations. An automated test suite loads the seeded gold-layer tables into DuckDB, executes the compiler's generated SQL for every metric across every allowed dimension and filter combination, and compares the resulting numbers against the standalone TypeScript evaluator running on the identical input tables. Because both engines implement joins, filters, null handling, and aggregations independently, agreement provides strong evidence that both honor the specification. Whenever they disagree, the test fails immediately and names the exact metric and slice.</p>

<p>Being transparent about test boundaries matters here too. In this repository, only the DuckDB SQL output executes live against data. The PostgreSQL, SQL Server, MetricFlow, and Power BI TMDL outputs are locked by golden file diffs and static compiler rules rather than executed against live engines, and that boundary is documented explicitly as a known limitation.</p>

<h2>Static governance checks and semantic versioning for metrics</h2>

<p>Before the compiler emits a single line of SQL or YAML, a validation pass walks every metric record and fails the build if any governance invariant breaks:</p>

<ul>
  <li>A metric references a gold table or column that does not exist in the warehouse schema, or applies an aggregation to an incompatible data type.</li>
  <li>A metric reads a nullable column without an explicit not-null guard. SQL and DAX evaluate null operands differently, so an unguarded nullable field is a classic way two faithful compilations produce contradictory numbers.</li>
  <li>A metric exposes a grouping dimension that has no valid join path from every underlying table it reads.</li>
  <li>A certified metric lacks a linked business glossary term, or carries a version number that does not match the latest entry in its change log.</li>
  <li>A metric description includes prohibited regulatory compliance or validation claims.</li>
</ul>

<h3>Enforcing metric contracts with a version lock file</h3>

<p>Metric versions follow semantic versioning enforced automatically against a committed lock file that records every historical release. Modifying a certified metric's formula, grain, unit, or default filters, or removing an allowed dimension, counts as a breaking change and requires a major version bump. Adding a new dimension or updating lifecycle status requires at least a minor bump. Version numbers can never move backward, and a single version number can never silently describe two different calculations. A report pinned to version 1 of a metric knows that version 1 means the same formula next quarter as it meant last quarter.</p>

<p>Reports enforce the matching rule in reverse: a certified report may reference only certified metrics, rejecting draft or deprecated definitions at build time.</p>

<h2>Why certification requires a warehouse-sourced business rule</h2>

<p>One metric that the governance check refused to certify taught me more than the fifty that passed. Overdue monitoring visit reports originally embedded a hardcoded 20-day turnaround threshold directly inside the metric formula. The chart looked plausible, yet no table anywhere in the warehouse actually stored that deadline. Because the governance policy refuses to certify unsourced business constants, the metric remained stuck in draft status and could not appear on any certified report.</p>

<p>The real fix belonged in the warehouse model rather than the metric formula. Each synthetic study gained a governed monitoring plan table specifying its visit interval, compliance window, and report turnaround deadline: 20 days under a sponsor procedure, or 15 days under a contract research organization plan. Once "overdue" compared actual report submission dates against each study's own stored monitoring plan, the metric earned certification because a reviewer can inspect the exact source table behind every threshold.</p>

<h2>Publishing explicit metric gaps instead of shipping estimates</h2>

<p>The registry also maintains a public inventory of clinical operations metrics it intentionally does not compute yet, alongside the exact reason and the missing warehouse column required to compute each one. Today that list holds six entries. One example is query rate per 100 case report form pages, a familiar operational benchmark across clinical data management teams. Because the current gold model counts completed visits rather than individual CRF pages generated per visit, the registry publishes query rate per 100 visits, explains the denominator plainly in its description, and records the per-page rate as an open gap naming the missing column.</p>

<p>The tempting shortcut is to multiply visits by an estimated average page count and ship a familiar-looking chart. That shortcut produces a number that wears a certified badge while resting on an unverified guess. Publishing an explicit gap list turns honesty into a prioritized data engineering backlog: every item specifies the exact upstream ingestion work required to close it.</p>

<h2>Five metric governance practices worth adopting</h2>

<ul>
  <li>Author metrics as structured data and compile downstream SQL and BI artifacts from that source. Executable definitions keep tools synchronized, whereas static wiki dictionaries drift within weeks.</li>
  <li>Verify compiled metrics with a second independent evaluator on shared test data. Single-source compilation removes translation drift, while independent dual computation catches bugs the compiler itself would replicate everywhere.</li>
  <li>Version metrics with the same discipline you apply to public APIs. Changing a formula under an unchanged version number silently breaks quarter-over-quarter comparisons.</li>
  <li>Require a warehouse-sourced table behind every threshold before certifying a metric. A magic number typed into a formula is an assumption, never a governed rule.</li>
  <li>Document the metrics you cannot yet compute accurately. Stating your denominator limits openly makes every certified number on the dashboard easier to trust.</li>
</ul>

<p>All data across the platform is synthetic, and every study, site, and subject is fictional.</p>

<p>You can inspect the full 53-metric catalog at <a href="/platform/governance">Clinical Data Governance</a>, slice metrics interactively in the <a href="/platform/explore">Self-Service Clinical Metrics Explorer</a>, or query the underlying tables in the <a href="/platform/sql">In-Browser Clinical SQL Workbench</a>. For related architecture notes, read <a href="/blog/a-cloud-warehouse-no-visitor-waits-on">Zero-Runtime-Cost Cloud Data Warehouses</a> and <a href="/blog/the-claim-has-to-be-smaller-than-the-code">The Claim Has to Be Smaller Than the Code</a>.</p>
`.trim(),
};
