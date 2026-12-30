import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-18",
  slug: "an-export-is-a-claim-until-the-schema-agrees",
  title:
    "Validating CDISC ODM, ARS, USDM, and NCI EVS Exports Against Official Schemas",
  dek: "Why self-written round-trip tests hide broken clinical standards exports, and what surfaced when every ODM XML, ARS JSON, NCI EVS terminology code, and USDM export was checked against official CDISC schemas and CDISC CORE.",
  pillar: "clinical-data-engineering",
  tags: "cdisc, odm, usdm, ars, controlled-terminology, nci-evs, schema-validation, conformance",
  published: true,
  reading_time_minutes: 7,
  hero_image_url: null,
  created_at: new Date("2026-10-27T14:00:00.000Z"),
  updated_at: new Date("2026-12-30T14:00:00.000Z"),
  body: `
<p>An exported clinical standard file is only an unverified claim until the official schema published by the standards body accepts it. When you write both the exporter and the importer inside the same codebase, a passing round-trip test proves only that your two halves share the same assumptions. Checking every export from <a href="/crf">CRF Studio</a> and the <a href="/study-data">Study Data Pipeline</a> against official CDISC XSD schemas, JSON schemas, NCI EVS controlled terminology archives, and CDISC CORE exposed structural, terminology, and study-design defects that internal tests had missed completely.</p>

<p>Everything had looked plausible on the surface. Element names matched the implementation guides, the nesting looked right to the human eye, and the built-in importer loaded every exported file back into the studio without raising a single warning. Then I put external validators in continuous integration, and every single preset failed.</p>

<h2>Why round-trip tests miss broken ODM XML exports</h2>

<p>CRF Studio authors electronic case report forms and exports them as CDISC ODM XML, the exchange format electronic data capture systems use to move study metadata. When I ran every built-in study preset through the official ODM XML Schema Definition published by CDISC, every export failed validation for four distinct reasons:</p>

<ul>
  <li>Item definitions attached a codelist identifier as a plain XML attribute where the official schema requires a dedicated child reference element.</li>
  <li>Annotated case report form metadata sat directly inside item definitions where ODM forbids custom child elements.</li>
  <li>NCI concept codes were serialized as an ad-hoc attribute defined by neither ODM nor Define-XML.</li>
  <li>The studio's design history log was emitted as invented ODM elements that exist nowhere in the specification.</li>
</ul>

<p>None of those errors had surfaced earlier because the only consumer of the XML was our own importer, written alongside the exporter by the same author. If an exporter invents an attribute and the importer reads that exact attribute, the round trip passes every single time while every external EDC system rejects the file on arrival.</p>

<h2>Using official schemas and proper extension boundaries</h2>

<p>Fixing the ODM exports required respecting how the standard itself handles custom metadata. The invented audit trail elements moved into a dedicated studio XML namespace placed inside ODM's official vendor extension slot, following the same extension mechanism Define-XML uses to extend ODM, backed by a small companion extension schema. The importer retained backward compatibility so older saved files still open cleanly.</p>

<p>The real long-term value sits in the continuous integration gate: every study preset is now validated against the vendored official ODM XSD on every run. The next time an edit drifts from the specification, continuous integration catches it immediately instead of leaving an external consumer to discover it during a study build.</p>

<h3>Applying the same discipline to ARS reporting events</h3>

<p>The <a href="/study-data">Study Data Pipeline</a> also emits a CDISC Analysis Results Standard (ARS) reporting event in JSON describing its statistical outputs. Validating that export against the official ARS JSON Schema revealed five structural failures of its own:</p>

<ul>
  <li>Custom lineage fields had been attached directly onto standard classes that forbid extra properties.</li>
  <li>Several analysis records omitted a required purpose field.</li>
  <li>Nested subsetting clauses lacked required level and ordering attributes.</li>
  <li>Two exported file type values fell outside the enumeration permitted by the standard.</li>
  <li>Result objects carried internal identifiers that ARS does not define on those nodes.</li>
</ul>

<p>The lineage metadata was genuinely useful for interactive traceability, so rather than throwing it away or polluting the standard payload, it moved into a sibling lineage file stored alongside the ARS JSON. An automated test verifies that the two files together reconstruct the full event, while the official ARS JSON Schema validates the primary export across the default study, alternate random seeds, and all sixteen messy-data scenarios.</p>

<h2>Auditing controlled terminology against hash-pinned NCI EVS archives</h2>

<p>Schema validation catches structural mistakes, yet controlled terminology hides a subtler class of error. Because an NCI concept code is just the letter C followed by digits, a wrong code looks completely legitimate during code review. Sweeping all 213 NCI codes cited across the site against the official published NCI Enterprise Vocabulary Services (EVS) release uncovered errors nobody would have spotted by reading the source:</p>

<ul>
  <li>Screening and follow-up epochs in the USDM study design export used general NCI Thesaurus concepts instead of the dedicated Digital Data Flow epoch type terms.</li>
  <li>The codelist code assigned to NYHA functional class belonged to a completely different codelist, and the PHQ-9 questionnaire codelist code pointed to a different instrument altogether.</li>
  <li>A concept that exists only in the general NCI Thesaurus had been labeled under the CDISC controlled terminology code system.</li>
</ul>

<p>To prevent manually typed codes from creeping back in, an automated verification script reads hash-pinned official NCI EVS terminology exports and compiles a minimal verified subset containing only the codes this repository actually references: 34 codelists and 186 concepts. Automated tests fail the build if any cited code is absent from the published archive, if the local subset retains an unused orphan code, or if a form option does not belong to its declared codelist.</p>

<p>One practical scraping detail turned out to be essential: when you request a missing or moved archive path from the EVS server, it can respond with an HTTP 200 HTML page rather than a 404 error. The verification script explicitly rejects HTML responses so a broken upstream URL can never silently overwrite a valid terminology table.</p>

<h2>Layering CDISC CORE rules over USDM study design exports</h2>

<p>A schema checks syntax and shape, while a conformance rules engine checks semantic relationships across the whole document. In <a href="/blog/the-engine-checks-the-standard-not-the-study">an earlier post on SDTM conformance</a>, I ran CDISC CORE over the study data pipeline. Next, I ran CORE's USDM rules over every study design export produced by CRF Studio presets.</p>

<p>The initial sweep reported 103 individual findings, which collapsed down to 19 distinct root causes. Triaging every single one revealed that an external rules engine is a second opinion to evaluate critically, never an oracle to appease blindly.</p>

<p>Three of the nineteen root causes were genuine false positives inside CORE itself: one rule flagged valid next-and-previous visit chains as broken, a second reported a study's single title as a duplicate, and a third flagged governance dates that the export did not even include. Bending our export structure just to quiet buggy rules would have degraded valid USDM output. Instead, those three items were documented as explicit engine limitations with written justifications.</p>

<p>The remaining sixteen root causes were real defects in our own exports. Five of the six presets lacked arms, epochs, or design cells entirely, and several lacked eligibility criteria. Fixing the defects owned by our exporter addressed seven of those findings outright and narrowed two more: every export now names the sponsor as a formal study role, assigns every visit (including unscheduled visits) to an epoch, aligns timeline ordering with visit ordering, and labels single-arm designs as single group rather than parallel. What remains in the allowlist are study design elements CRF Studio does not yet model, such as formal eligibility criteria and endpoints, each documented openly as a known scope gap.</p>

<h2>Four rules for any team exporting clinical standards</h2>

<ul>
  <li>Validate every export against the official schema published by the standards body inside continuous integration. A round trip through your own importer proves internal agreement, never external interoperability.</li>
  <li>Pin the exact hash or version of every reference artifact: XSD files, JSON schemas, NCI EVS terminology releases, and conformance engine builds. Reproducible results require pinned inputs.</li>
  <li>Verify every controlled terminology code programmatically against the published EVS archive instead of trusting hand-copied tables or code format checks.</li>
  <li>Evaluate conformance engine findings with engineering judgment. Document verified engine false positives with written reasons reviewers can inspect, and fix every remaining export defect at its source.</li>
</ul>

<p>CDISC CORE and the official ODM, USDM, and ARS schemas are published by CDISC. Using them here checks the site's synthetic exports and does not imply CDISC endorsement.</p>

<p>You can inspect live ODM and USDM exports in <a href="/crf">CRF Studio</a>, explore ARS outputs in the <a href="/study-data">Study Data Pipeline</a>, and review the full standards coverage table at <a href="/clinical/standards">CDISC Standards Conformance Matrix</a>. For related reading, see <a href="/blog/the-claim-has-to-be-smaller-than-the-code">The Claim Has to Be Smaller Than the Code</a> and <a href="/blog/the-engine-checks-the-standard-not-the-study">Separating CDISC CORE Conformance From Study-Specific Data Quality Checks</a>.</p>
`.trim(),
};
