import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-1",
  slug: "cdisc-odm-sdtm-clinical-data-pipelines",
  title: "Architecting CDISC ODM & SDTM Clinical Data Pipelines",
  dek: "How to stream CDISC ODM XML into submission-style SDTM datasets in bounded memory, with the same output on every run.",
  pillar: "clinical-data-engineering",
  tags: "cdisc, odm, sdtm, edc, fda, clinical-data-systems",
  published: true,
  reading_time_minutes: 8,
  hero_image_url: null,
  created_at: new Date("2026-03-01T00:00:00.000Z"),
  updated_at: new Date("2026-03-01T00:00:00.000Z"),
  body: `
<h2>Why DOM parsers run out of memory</h2>
<p>Electronic Data Capture (EDC) systems export large XML files in the <strong>CDISC Operational Data Model (ODM)</strong> format. Once a study reaches hundreds of sites and tens of thousands of subject records, a DOM parser that builds the whole document as an in-memory tree gets into trouble: multi-gigabyte heaps, long garbage collection pauses, latency spikes, and serverless workers that crash under peak load.</p>

<p>In a clinical study a failed ingestion costs more than an operations ticket. A failed extract delays monitoring audits, holds up interim safety reviews, and puts database lock deadlines, which are set by submission windows, at risk.</p>

<h2>Streaming the XML instead</h2>
<p>An event-driven SAX parser handles the study one record at a time. The tokenizer walks through the document and emits a typed event each time an element opens or closes, so the whole archive never sits in memory.</p>

<h3>Bounded memory</h3>
<p>Each study event, form definition, item group and item compiles straight into a typed domain object. The heap stays under 50 MB whether the incoming file is 5 megabytes or 5 gigabytes:</p>

<pre><code class="language-typescript">
interface ItemDataRecord {
  itemOID: string;
  value: string;
  transactionType?: "Insert" | "Update" | "Upsert";
  auditRecord?: {
    userRef: string;
    dateTimeStamp: string;
    reasonForChange?: string;
  };
}

interface ClinicalSubjectStream {
  studyOID: string;
  metaDataVersionOID: string;
  subjectKey: string;
  items: AsyncIterable&lt;ItemDataRecord&gt;;
}
</code></pre>

<p>Because the pipeline is a stream, a worker can push back on the upstream broker whenever the database starts throttling writes, so buffers never pile up.</p>

<h2>Mapping to SDTM</h2>
<p>The FDA and PMDA require <strong>CDISC SDTM</strong> for human drug submissions. Turning operational EDC extracts into tabulation domains (such as Demographics <code>DM</code>, Adverse Events <code>AE</code> and Vital Signs <code>VS</code>) takes several normalization passes:</p>

<ul>
  <li>Check coded values against the quarterly NCI EVS codelists, pinned to one snapshot version.</li>
  <li>Turn partial dates into valid ISO 8601 character values for SDTM without silently truncating them.</li>
  <li>Hash the inputs to every derived observation with SHA-256, Part 11 style, so a reviewer can check where a record came from and spot tampering.</li>
</ul>

<h3>Provenance for every record</h3>
<p>Database transaction logs are volatile, so the pipeline doesn't rely on them. Every transformed observation carries a hash that links the tabulation record back to its source ODM XML token offset and to the version of the rule that produced it:</p>

<pre><code class="language-typescript">
interface ProvenanceCertificate {
  sourceOID: string;
  mappingRuleId: string;
  ruleVersion: string;
  sourceInputHash: string; // SHA-256 digest of raw ODM token
  compiledAtUtc: string;
}
</code></pre>

<h2>Load test results</h2>
<p>In an automated load test against a 1.2 GB CDISC ODM study export with 45,000 subject visits, the streaming pipeline finished the whole SDTM transformation in 14.2 seconds on a single vCPU container, and memory peaked at 38.4 MB. The old DOM parser crashed on the same workload with an unrecoverable heap exhaustion error after allocating 2.8 GB.</p>

<p>The <a href="/case-studies/cadence-clinical">Cadence Clinical</a> case study and the <a href="/case-studies/clinical-data-mapper">Clinical Data Mapper</a> architecture show the boundaries that keep the audit surface small. To watch form rules compile as you edit them, open <a href="/crf">CRF Studio</a>.</p>
`.trim(),
};
