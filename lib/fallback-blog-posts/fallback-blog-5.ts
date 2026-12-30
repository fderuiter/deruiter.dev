import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-5",
  slug: "pipelines-that-survive-an-audit",
  title: "Designing Clinical Data Pipelines That Survive a Regulatory Audit",
  dek: "How input-level provenance, pinned controlled terminology, append-only audit storage, and fail-loud build boundaries let a clinical pipeline prove what happened to any record on any date.",
  pillar: "clinical-data-engineering",
  tags: "cdisc, 21-cfr-part-11, ich-e6, audit-trail, controlled-terminology, provenance, clinical-data-pipelines",
  published: true,
  reading_time_minutes: 5,
  hero_image_url: null,
  created_at: new Date("2026-09-19T00:00:00.000Z"),
  updated_at: new Date("2026-12-29T21:30:00.000Z"),
  body: `
<p>Building a clinical data pipeline that maps EDC extracts into SDTM datasets is the straightforward half of the work. The harder requirement arrives eighteen months later during an inspection, when someone points to one subject's visit date and asks why it changed between two extracts. A pipeline survives that moment only when provenance, pinned terminology, append-only audit storage, and fail-loud boundaries are built into its architecture from day one.</p>

<p>A regulatory inspection under frameworks such as 21 CFR Part 11 and ICH E6 does not just check whether the final tables look right. It asks whether you can reconstruct what the software did to a specific record at a specific time, and demonstrate that the record of that transformation was not quietly altered afterward. Passing schema validation does not give you that evidence for free, and you cannot bolt it on the week before database lock.</p>

<h2>Three structural properties every auditable pipeline needs</h2>

<p>Data integrity principles such as ALCOA+ (attributable, legible, contemporaneous, original, accurate, complete, consistent, enduring, and available) fail when teams treat them as operational policies rather than technical constraints. Three properties need to be enforced structurally by the pipeline itself.</p>

<h3>Every derived value carries its input provenance</h3>

<p>A transformed tabulation value that cannot point back to its origin proves nothing. Store every derived value alongside its source item identifier, the mapping rule identifier, the pinned rule version (never a floating latest pointer), the UTC derivation timestamp, and a cryptographic hash of the raw inputs.</p>

<p>Hashing the inputs rather than only the output is the detail teams most often get backward. An output hash tells you whether a stored value changed after it was written. An input hash proves reproducibility: re-run the pinned rule version against the exact same source inputs and you must get the exact same answer. Only input provenance survives being asked to demonstrate the derivation live.</p>

<h3>Controlled terminology is pinned per study, never fetched live</h3>

<p>NCI EVS publishes updated CDISC controlled terminology packages quarterly. A pipeline that resolves codelists against a live endpoint produces different output on different days from identical raw input. That drift stays invisible until a reviewer diffs two extracts and discovers that a coded term or extensibility check shifted mid-trial.</p>

<p>Pin the exact terminology package per study, store that snapshot alongside the study configuration, and treat any dictionary upgrade as a deliberate migration with its own change record and impact diff. Determinism over time matters more than automatic freshness.</p>

<h3>Audit records are append-only by permission, not by convention</h3>

<p>If the service account or application role that writes audit rows also holds database permissions to update or delete those rows, the audit trail proves nothing beyond the good intentions of whoever controlled the credentials. This is one of the most common architectural gaps in clinical tooling, and it is almost always rationalized by a maintenance script that promises to remove only duplicate entries.</p>

<p>Enforce append-only semantics at the storage boundary: grant insert and read permissions to the pipeline writer, revoke update and delete at the database or object-store layer, and model every correction as a new superseding event linked to the prior entry.</p>

<h2>The silent failure mode that breaks audit confidence</h2>

<p>A pipeline that crashes loudly when an upstream feed is unavailable is easy to operate. The dangerous pipeline succeeds silently while substituting stale or incomplete data.</p>

<p>Fallback behavior is the classic culprit. A service that falls back to cached or static content when a query fails makes sense for a read-only runtime screen where keeping the page visible matters. Running that same fallback logic inside a build or batch transformation pipeline bakes substitute data into an output artifact that ships as though it were real. Downstream schema checks still pass, because from the outside a complete real dataset and a complete substitute dataset look identical.</p>

<p>The boundary worth enforcing is simple: separate build and batch execution from interactive runtime fallback. Make a build or batch run fail immediately when its authoritative data source is unreachable, while treating an empty-but-successful query as a distinct, explicit state. Conflating "the source returned zero rows" with "the source could not be reached" produces either constant false alarms or dangerous false confidence.</p>

<h2>What to verify in automated tests</h2>

<p>Standard conformance suites confirm that output datasets match CDISC SDTMIG and Define-XML structural rules. They do not verify that the output genuinely came from a specific input under a specific rule version. Pair conformance checks with three targeted verification tests:</p>

<ul>
  <li>Re-run a pinned transformation rule against a stored input hash and assert byte-for-byte equality with the recorded derivation result.</li>
  <li>Attempt to update or delete an existing audit entry using the pipeline's runtime credentials and assert that the storage layer rejects the write, proving mutation is structurally blocked rather than merely avoided by code convention.</li>
  <li>Simulate an unreachable upstream data source during a build or batch run and assert that the process exits non-zero, because a green pipeline run is only evidence when a red run was genuinely possible.</li>
</ul>

<p>Teams often skip that third test because it feels like testing the build runner rather than the business logic. In reality, it verifies the single assumption that every other test and every audit artifact rests on.</p>

<h2>Honest trade-offs of audit-first pipeline design</h2>

<p>Designing for record-level provenance adds storage overhead, slows down ad-hoc hotfixes, and forces teams to formalize dictionary and rule upgrades instead of patching scripts in place. Early prototypes feel heavier when every mapping change requires a version bump and every schema correction creates a new append-only event.</p>

<p>That friction is the point. In regulated clinical data engineering, the cost of carrying explicit provenance during development is small compared to the cost of reconstructing an undocumented transformation under inspection timelines.</p>

<p>For the streaming ingestion architecture that feeds these boundaries, read <a href="/blog/cdisc-odm-sdtm-clinical-data-pipelines">Streaming CDISC ODM XML Into SDTM Clinical Data Pipelines in Bounded Memory</a>. You can also explore the <a href="/case-studies/crf-xl">CRF-XL</a>, <a href="/case-studies/clinical-data-mapper">Clinical Data Mapper</a>, and <a href="/case-studies/cadence-clinical">Cadence Clinical</a> case studies, inspect a synthetic pipeline run in <a href="/study-data">Study Data Pipeline</a>, or test the rule evaluator directly in <a href="/crf">CRF Studio</a>.</p>
`.trim(),
};
