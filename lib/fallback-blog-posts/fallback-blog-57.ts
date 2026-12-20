import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-57",
  slug: "stage-7-sdtm-adam-define-xml-traceability-ai-boundaries",
  title:
    "Separating AI prose drafting from deterministic validation in Stage 7 SDTM, ADaM, and Define-XML traceability",
  dek: "Why Define-XML schema checks and CDISC CORE cannot detect a MethodDef narrative that omits an SAP baseline tie-breaker, how deterministic spec templates anchor Stage 7 metadata, and where human programmer, biostatistician, CDM, and QA sign-off must sit.",
  pillar: "clinical-data-engineering",
  tags: "clinical-data-engineering, cdisc, sdtm, adam, define-xml, cdisc-core, traceability, ich-e6, ai-governance",
  published: true,
  reading_time_minutes: 13,
  hero_image_url: null,
  created_at: new Date("2026-12-20T07:00:00.000Z"),
  updated_at: new Date("2026-12-20T07:00:00.000Z"),
  body: `
<p>All worked clinical examples in this post use synthetic Phase 3 study data. This article makes no compliance claims about this site or any software tool, and the comparator pilot described at the end is a proposed evaluation design that has not been executed.</p>
<p>Across this clinical AI series, I have mapped where deterministic clinical software ends and read-only model assistance can sit safely across the trial lifecycle: <a href="/blog/ai-study-design-boundaries-in-clinical-trials">Stage 1 study design</a>, <a href="/blog/ai-edit-checks-and-uat-boundaries-in-clinical-trials">Stages 2 through 4 edit checks and UAT</a>, <a href="/blog/stage-5-clinical-query-management-boundaries-and-pilot">Stage 5 query management</a>, <a href="/blog/ai-safety-reconciliation-triage-boundaries-in-clinical-trials">Stage 6 safety reconciliation</a>, <a href="/blog/stage-7-medical-coding-meddra-whodrug-ai-boundaries">Stage 7 medical coding</a>, and <a href="/blog/stage-8-database-lock-readiness-boundaries-and-pilot">Stage 8 database lock readiness</a>. Earlier engineering posts on this site, including <a href="/blog/the-engine-checks-the-standard-not-the-study">The engine checks the standard, not the study</a> and <a href="/blog/an-export-is-a-claim-until-the-schema-agrees">An export is a claim until the schema agrees</a>, walked through CDISC schemas and conformance rule engines. They left one Stage 7 problem open: what happens when teams invite a language model to draft Define-XML derivation descriptions and reviewer guide narratives alongside SDTM and ADaM deliverables.</p>
<p>Every statistical programmer and biostatistician who has prepared an electronic submission knows where Stage 7 hurts most. Writing executable SAS or R derivations for <code>ADSL</code>, <code>ADLB</code>, and <code>ADAE</code> is disciplined work, and keeping <code>define.xml</code>, the Clinical Study Data Reviewer's Guide (cSDRG), and the Analysis Data Reviewer's Guide (ADRG) synchronized with every late Statistical Analysis Plan (SAP) amendment is where traceability quietly breaks. Under filing pressure, asking an AI assistant to draft <code>MethodDef</code> prose or summarize conformance findings looks tempting. My thesis for Stage 7 is plain: separate AI-assisted prose drafting from deterministic validation and human approval. Keep structural metadata, Controlled Terminology, XML schema checks, conformance rules, and lineage pointers inside deterministic code driven from the same specification as the derivation programs, tag any model-drafted prose as unapproved draft text with explicit SAP and source-code pointers, and require line-level human verification and role-based sign-off before anything enters a submission package.</p>

<h2>Regulatory and standards scope without blurring authority</h2>
<p>Stage 7 governance breaks down quickly when teams treat nonbinding technical guides, voluntary data standards, open-source conformance engines, international consensus guidelines, and draft AI documents as interchangeable rules. Separating each reference by status, jurisdiction, and scope keeps study SOPs accurate:</p>
<ul>
  <li>FDA Study Data Technical Conformance Guide (nonbinding technical specifications incorporated by reference into FDA Standardized Study Data guidance for U.S. CDER and CBER INDs, NDAs, ANDAs, and certain BLAs, and not medical devices): The guide calls <code>define.xml</code> arguably the most important part of an electronic dataset submission, notes that insufficiently documented derived variables are a common reviewer deficiency, and emphasizes clear codelists and origins. It describes traceability as the link connecting analysis results, ADaM, SDTM, and source data, while calling traceability one of the most problematic issues in data conversion. It states plainly that submitting an ADRG does not replace a complete <code>define.xml</code>, recommends deriving ADaM from SDTM, expects imputations to be documented in both <code>define.xml</code> and the ADRG, requests efficacy analysis source code in ASCII text, and advises separate <code>ADLB</code> (SI units) and <code>ADLC</code> (conventional units) datasets that include unscheduled and local labs.</li>
  <li>CDISC Define-XML, SDTMIG, and ADaMIG (voluntary industry standards supported in the FDA Data Standards Catalog and PMDA for covered submissions): Define-XML transmits tabular dataset metadata including <code>def:Origin</code>, <code>MethodDef</code>, and <code>def:ValueListDef</code>, and its schema restricts <code>OriginType</code> (<code>C170449</code>) to seven enumerated values (<code>Assigned</code>, <code>Collected</code>, <code>Derived</code>, <code>Not Available</code>, <code>Other</code>, <code>Predecessor</code>, and <code>Protocol</code>). ADaMIG specifies <code>ADSL</code> and Basic Data Structure (BDS) tables along with SDTM-to-ADaM traceability pointers (<code>SRCDOM</code>, <code>SRCVAR</code>, and <code>SRCSEQ</code>).</li>
  <li>CDISC CORE (open-source reference implementation of CDISC Conformance Rules): CORE validates dataset structure and conformance against published rules. Its own scope documentation states directly that CORE does not replace clinical review, statistical analysis, or submission readiness assessment.</li>
  <li>ICH E6 (international consensus guideline for interventional clinical trials of medicinal products, legally binding only upon regional adoption): ICH E6 expects sponsors to maintain documented quality control of statistical programming and data analysis, preserve traceability of data transformations and derivations, perform risk-based review of metadata, and apply risk-based validation to computerized systems.</li>
  <li>FDA draft AI guidance (nonbinding draft guidance explicitly marked Draft and Not for Implementation, scoped to drug and biological products rather than medical devices): The draft guidance excludes purely internal operational efficiencies that do not affect patient safety, drug quality, or clinical study result reliability. When an AI tool sits within scope and a human works in the loop, it recommends evaluating the complete human-AI team rather than testing the model in isolation.</li>
  <li>FDA and EMA Guiding Principles of Good AI Practice (joint nonbinding regulatory principles for drug development): These principles emphasize traceable documentation of data source provenance, processing steps, and analytical decisions, paired with risk-based performance assessment of the complete human-AI system.</li>
</ul>
<p>The workflow architecture, worked <code>ADLB</code> example, approval matrix, and comparator pilot below are my own practitioner recommendations built on top of those primary sources. Before testing any AI drafting tool on study metadata, record its read-only scope and stop criteria in the <a href="/clinical/ai-governance#context-of-use-template">context-of-use template on /clinical/ai-governance</a>.</p>

<h2>Stage 7 workflow architecture and deterministic baseline</h2>
<p>Most Stage 7 metadata drift starts because derivation programs and <code>define.xml</code> descriptions live in separate files edited by different people at different times. Adding a language model on top of disconnected spreadsheets amplifies that drift. A clean architecture fixes the deterministic backbone first and confines model assistance to one narrow drafting layer.</p>
<p>Start with five explicit inputs under version control: the locked SAP, the protocol Schedule of Activities, the SDTM datasets and SDTM <code>define.xml</code>, the versioned ADaM mapping specification, and the executable SAS or R derivation programs. Every downstream metadata artifact should trace back to those five files by commit hash or version identifier.</p>
<p>The current non-AI baseline already handles the heavy lifting deterministically. On this site, the live <a href="/study-data">/study-data</a> pipeline demonstrates that pattern directly in TypeScript under <code>lib/study-data/internal/</code>: <code>ADAM_METHODS</code> stores versioned analysis method text shared between ADaM derivations and Define-XML generation, <code>checkDefineParity</code> enforces structural parity rules across <code>ItemGroupDef</code>, <code>ItemRef</code>, <code>ItemDef</code>, <code>MethodDef</code>, <code>CodeList</code>, <code>ValueListDef</code>, and <code>WhereClauseDef</code>, <code>LineageIndex</code> links collected source identifiers (<code>SRCID</code>), SDTM rows, ADaM rows, and analysis results, and the reviewer-guide generator builds deterministic cSDRG-lite and ADRG-lite sections directly from the pipeline run. In a production study, teams pair specification-driven metadata templates with XML schema validation, CDISC CORE conformance rules, independent double programming of ADaM datasets, and human-authored reviewer guides.</p>
<p>Within that architecture, the model output boundary stays narrow and read-only. An AI assistant may produce first-pass draft prose for <code>MethodDef</code> descriptions, <code>CommentDef</code> annotations, and cSDRG or ADRG discrepancy explanations when a conformance finding requires human context. Every generated snippet must carry an explicit <code>UNVERIFIED_DRAFT</code> tag plus exact pointers to the governing SAP section and the SAS or R program file and line range. The model never writes directly into <code>define.xml</code>, never edits the mapping specification, never modifies derivation code, and never alters Controlled Terminology codes or <code>def:Origin</code> attributes.</p>
<p>The deterministic layer boundary runs automatically before any human opens a draft narrative. XML schema checks enforce <code>OriginType</code> (<code>C170449</code>) against its seven allowed values (<code>Assigned</code>, <code>Collected</code>, <code>Derived</code>, <code>Not Available</code>, <code>Other</code>, <code>Predecessor</code>, and <code>Protocol</code>) and reject malformed OID references. Structural parity checks like <code>checkDefineParity</code> confirm that every dataset variable has an <code>ItemRef</code> and <code>ItemDef</code>, every <code>Derived</code> item names a defined <code>MethodDef</code>, and every referenced <code>CodeList</code> or <code>ValueListDef</code> resolves cleanly. CDISC CORE checks published SDTM, ADaM, and Define-XML conformance rules, and lineage checks verify that <code>SRCDOM</code>, <code>SRCVAR</code>, and <code>SRCSEQ</code> point to real upstream SDTM rows. Even when all of those checks turn green, remember the scope boundary: CORE and schema checks verify structure and conformance, never clinical review, statistical validity, or submission readiness.</p>

<table>
  <thead>
    <tr>
      <th>Stage 7 layer</th>
      <th>Deterministic controls</th>
      <th>Human sign-off owner</th>
      <th>Fallback path</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Locked inputs</td>
      <td>Version-controlled SAP, Schedule of Activities, SDTM datasets and <code>define.xml</code>, ADaM mapping spec, and executable SAS or R code with pinned hashes.</td>
      <td>Lead biostatistician and lead statistical programmer freeze spec version before metadata build.</td>
      <td>Halt metadata generation if any input hash or SAP version mismatches the derivation run.</td>
    </tr>
    <tr>
      <td>Deterministic baseline and checks</td>
      <td>Spec-driven metadata templates (<code>ADAM_METHODS</code> pattern), XML schema (<code>OriginType</code> <code>C170449</code>), <code>checkDefineParity</code>, CDISC CORE rules, and <code>SRCDOM</code>/<code>SRCVAR</code>/<code>SRCSEQ</code> lineage checks via <code>LineageIndex</code>.</td>
      <td>Primary statistical programmer resolves every schema, parity, Controlled Terminology, and CORE error before review.</td>
      <td>Deterministic pipeline remains authoritative and runs independently with zero AI dependency.</td>
    </tr>
    <tr>
      <td>AI draft prose layer</td>
      <td>Read-only first-pass draft text for <code>MethodDef</code>, <code>CommentDef</code>, and cSDRG/ADRG discrepancy explanations stamped <code>UNVERIFIED_DRAFT</code> with SAP section and program line range.</td>
      <td>No authority to approve. Draft text is blocked from submission export until promoted by human review.</td>
      <td>Discard uncertain or drifting AI prose immediately and regenerate from locked deterministic templates.</td>
    </tr>
    <tr>
      <td>Human QC and role approval</td>
      <td>Line-level diff of <code>MethodDef</code> prose against executable branch logic, independent double programming, and synthetic edge-case fixtures.</td>
      <td>Primary programmer and independent QC programmer verify code parity. Lead biostatistician signs endpoint derivations. CDM signs SDTM and cSDRG. QA signs package release.</td>
      <td>Require manual authoring by the lead programmer for study-specific edge cases not covered by templates.</td>
    </tr>
  </tbody>
</table>

<h2>Worked synthetic ADLB derivation-drift failure mode</h2>
<p>To make the boundary concrete, consider a clearly labeled synthetic Phase 3 oncology study building an SI-unit laboratory analysis dataset (<code>ADLB</code>) derived from SDTM <code>LB</code> and <code>ADSL</code>. Following the FDA Study Data Technical Conformance Guide, the synthetic study separates SI-unit results in <code>ADLB</code> from conventional-unit results in <code>ADLC</code> and retains both unscheduled visits and local laboratory measurements alongside central laboratory records.</p>
<p>First, look at four metadata errors that deterministic checks catch in seconds without human reading:</p>
<ul>
  <li>An AI helper invents a Controlled Terminology parameter code such as <code>PARAMCD = "ALT_SI"</code> instead of the pinned Controlled Terminology code <code>"ALT"</code>. Controlled Terminology codelist lookup and CDISC CORE reject it immediately.</li>
  <li>The draft metadata sets <code>def:Origin</code> on <code>ADLB.CHG</code> to <code>Assigned</code> instead of <code>Derived</code>, or writes an unlisted string such as <code>Computed</code>. XML schema validation rejects unlisted strings against <code>OriginType</code> (<code>C170449</code>), and ADaM derivation parity checks flag the wrong origin on a calculated change variable.</li>
  <li>A <code>Derived</code> variable such as <code>ADLB.BASE</code> omits its <code>MethodOID</code> on the <code>ItemRef</code> or references an undefined <code>MethodDef</code> OID. <code>checkDefineParity</code> flags <code>DEFINE-PARITY-METHOD-MISSING</code> on the spot.</li>
  <li>A mapping regression drops <code>SRCDOM</code>, <code>SRCVAR</code>, or <code>SRCSEQ</code> on non-imputed <code>ADLB</code> rows derived from <code>LB</code>. Deterministic lineage checks flag broken row-level traceability back to SDTM <code>LB.LBSEQ</code> before package build completes.</li>
</ul>
<p>Now look at the failure mode that passes every single deterministic check while still breaking regulatory traceability. Suppose SAP Section 6.2 defines baseline for <code>ADLB</code> as the last non-missing pre-dose result on or before <code>ADSL.TRTSDT</code>, with two mandatory tie-breaking rules: when a central laboratory specimen and a local laboratory specimen share the same date on <code>TRTSDT</code>, prefer the central laboratory record, and exclude derived average rows (<code>DTYPE = "AVERAGE"</code>) from baseline flag selection so baseline always traces to an observed specimen.</p>
<p>The primary statistical programmer implements both rules faithfully in R (or SAS). An AI drafting assistant reads the short column label and top-level spec summary, then produces a fluent <code>MethodDef</code> paragraph for <code>ADLB.ABLFL</code> and <code>ADLB.BASE</code>:</p>

<pre><code class="language-xml">&lt;!-- STATUS: UNVERIFIED_DRAFT | SAP 6.2 | programs/adlb_base.R lines 42-68 --&gt;
&lt;MethodDef OID="MT.ADLB.ABLFL" Name="ADLB Baseline Flag" Type="Computation"&gt;
  &lt;Description&gt;
    &lt;TranslatedText xml:lang="en"&gt;
      Set ABLFL to "Y" for the last non-missing assessment on or before
      ADSL.TRTSDT within each subject and parameter. BASE is populated
      from AVAL on the record where ABLFL = "Y".
    &lt;/TranslatedText&gt;
  &lt;/Description&gt;
&lt;/MethodDef&gt;</code></pre>

<p>Every automated check passes on that XML block. The XML schema is well-formed. <code>OriginType</code> is <code>Derived</code>. <code>MethodOID="MT.ADLB.ABLFL"</code> resolves cleanly in <code>checkDefineParity</code>. Every Controlled Terminology code is real. <code>SRCDOM = "LB"</code>, <code>SRCVAR = "LBSTRESN"</code>, and <code>SRCSEQ</code> point to valid SDTM records. CDISC CORE reports zero errors. Yet the <code>MethodDef</code> prose silently omitted both the central-over-local tie-breaker on <code>TRTSDT</code> and the <code>DTYPE = "AVERAGE"</code> exclusion implemented in the executable derivation code:</p>

<pre><code class="language-r"># Synthetic Phase 3 fixture: programs/adlb_base.R (lines 42-68)
# SAP Section 6.2: exclude DTYPE == "AVERAGE", prefer CENTRAL over LOCAL on TRTSDT
select_adlb_baseline &lt;- function(adlb_rows) {
  eligible &lt;- adlb_rows[
    !is.na(adlb_rows$AVAL) &amp;
      adlb_rows$ADT &lt;= adlb_rows$TRTSDT &amp;
      (is.na(adlb_rows$DTYPE) | adlb_rows$DTYPE != "AVERAGE"),
  ]
  eligible$lab_rank &lt;- ifelse(eligible$LBNAM == "CENTRAL", 1L, 2L)
  ordered &lt;- eligible[
    order(eligible$USUBJID, eligible$PARAMCD, -as.numeric(eligible$ADT), eligible$lab_rank, -eligible$SRCSEQ),
  ]
  ordered[!duplicated(ordered[c("USUBJID", "PARAMCD")]), ]
}</code></pre>

<p>A reviewer running only schema and CORE checks will never see that mismatch. If an agency reviewer opens <code>define.xml</code>, tries to reproduce <code>ADLB.BASE</code> for a subject with same-day local and central ALT draws on <code>TRTSDT</code>, and picks the local lab row because <code>LBSEQ</code> was higher, their reproduced baseline differs from the sponsor's table. That is exact derivation drift: valid XML paired with an incomplete scientific explanation.</p>
<p>Detection relies on two concrete human QC steps rather than another model pass. First, the independent QC programmer performs a branch-by-branch diff of every <code>UNVERIFIED_DRAFT</code> <code>MethodDef</code> against the executable SAS or R condition tree at the cited line range (here lines 42 to 68), verifying that every filter predicate and sort key appears in the prose. Second, the QC programmer runs a synthetic same-day central-and-local <code>LB</code> tie-breaker fixture alongside a duplicate-specimen <code>DTYPE = "AVERAGE"</code> row:</p>

<pre><code class="language-text">SYNTHETIC FIXTURE: PHASE3-SYN-042 | PARAMCD = ALT | TRTSDT = 2026-08-10
Row 1: ADT = 2026-08-10 | LBNAM = CENTRAL | DTYPE = ""        | AVAL = 44 U/L | SRCSEQ = 11
Row 2: ADT = 2026-08-10 | LBNAM = LOCAL   | DTYPE = ""        | AVAL = 51 U/L | SRCSEQ = 14
Row 3: ADT = 2026-08-10 | LBNAM = CENTRAL | DTYPE = "AVERAGE" | AVAL = 47.5   | SRCSEQ = NA

Executable code selects Row 1 (AVAL = 44, ABLFL = Y, SRCSEQ = 11).
Draft MethodDef prose implies highest-sequence same-day row or ambiguous tie handling.
QC RESULT: FAIL semantic traceability check. Reject draft MethodDef and rewrite explicitly.</code></pre>

<p>Once the QC programmer sees that Row 1 and Row 2 resolve differently under the draft text versus the R code, the fix is immediate and inspectable: update the locked specification method text so both <code>define.xml</code> and the ADRG explicitly state the central-over-local precedence on <code>TRTSDT</code> and the exclusion of <code>DTYPE = "AVERAGE"</code> rows.</p>

<h2>Approval boundaries, storage locations, and fallback rules</h2>
<p>Good intentions fail under submission timelines unless approval gates, storage locations, and fallback behavior are written down before the first draft is generated. For Stage 7 SDTM, ADaM, and Define-XML deliverables, enforce four sequential gates:</p>
<ol>
  <li>Deterministic checks must be green first. XML schema validation, Controlled Terminology verification, CDISC CORE conformance rules, <code>checkDefineParity</code> structural checks, and <code>SRCDOM</code>/<code>SRCVAR</code>/<code>SRCSEQ</code> lineage checks run before any human reviews draft prose. Any blocking deterministic error rejects the build automatically.</li>
  <li>Line-level <code>MethodDef</code>-to-code verification is mandatory. The primary statistical programmer verifies every draft description against the governing SAP section and executable derivation branch, and the independent QC programmer repeats that check against double-programmed code and edge-case fixtures before removing the <code>UNVERIFIED_DRAFT</code> tag.</li>
  <li>Role-based sign-off matches domain accountability. The lead biostatistician reviews and signs off on endpoint-affecting derivations (<code>ABLFL</code>, <code>BASE</code>, <code>CHG</code>, <code>DTYPE</code>, and population flags such as <code>SAFFL</code>, <code>ITTFL</code>, and <code>EFFFL</code>). The clinical data manager reviews and signs off on SDTM mapping descriptions and cSDRG text. Quality assurance reviews the QC evidence and signs off before submission-package release.</li>
  <li>Approved decisions live in regulated package artifacts, never in chat transcripts or prompt logs. Store the approved text and verification evidence across six controlled locations: the version-controlled ADaM and SDTM mapping specifications, the executable ASCII derivation programs (SAS or R), the validated <code>define.xml</code>, the finalized <code>csdrg.pdf</code>, the finalized <code>adrg.pdf</code>, and the signed QC reconciliation log linking each derived variable to its double-programming and metadata check status.</li>
</ol>
<p>The fallback rule needs to be just as explicit. Whenever AI-drafted prose is uncertain, omits a conditional branch, introduces terminology not present in the mapping spec, or fails QC comparison, discard the generated prose completely. Regenerate baseline descriptions directly from the locked deterministic template (the same single-source pattern used by <code>ADAM_METHODS</code> in <a href="/study-data">/study-data</a>), and require manual authoring by the lead statistical programmer for study-specific edge cases such as bespoke baseline tie-breakers, windowing overrides, or imputation rules. Deterministic templates plus manual lead-programmer authoring remain the production path at all times.</p>

<h2>Proposed comparator-based pilot design (not executed)</h2>
<p>Before introducing AI-assisted prose drafting into a live Phase 3 submission build, a biostatistics and clinical data management team should run a bounded offline evaluation against their existing deterministic workflow. The pilot design below is illustrative and has not been run, so no metrics or pass rates are reported here.</p>
<p>Limit the pilot scope to offline archived study metadata or synthetic datasets covering <code>ADSL</code>, <code>ADLB</code>, and <code>ADAE</code>, specifically targeting <code>define.xml</code> <code>MethodDef</code> entries and ADRG conformance-discrepancy explanations. Do not expose blinded active study data or unannounced clinical results to external model endpoints.</p>
<p>Measure the human-AI drafting workflow directly against the team's non-AI comparator: deterministic specification-driven metadata templates paired with CDISC CORE, XML schema validation, structural parity checks, and standard primary programmer plus independent QC authoring. Consistent with the FDA draft AI guidance and the FDA and EMA Guiding Principles of Good AI Practice, evaluate the complete human-AI team (model draft plus programmer and QC review) rather than scoring raw model text in isolation.</p>
<p>Classify every defect observed during blind QC review under a two-tier error taxonomy:</p>
<ul>
  <li>Critical errors (blocking): any semantic divergence between <code>MethodDef</code> prose and executable SAS or R derivation logic (such as an omitted baseline tie-breaker, wrong imputation rule, or missing population filter), an incorrect <code>def:Origin</code> assignment, an invented or invalid Controlled Terminology code, or broken <code>SRCDOM</code>/<code>SRCVAR</code>/<code>SRCSEQ</code> lineage documentation.</li>
  <li>Major errors (rework required): ambiguous derivation prose that leaves tie-breaking or missing-value handling unclear to an external reviewer, or an inaccurate explanation of a CDISC CORE finding in the cSDRG or ADRG discrepancy table.</li>
</ul>
<p>Define four pre-registered stop rules before the first pilot run begins. Halt and redesign the workflow if any single threshold trips:</p>
<ol>
  <li>More than zero critical semantic mismatches escape the human-AI review process into a candidate submission package.</li>
  <li>Critical or major drafting errors occur in more than 10% of derived variables before human rewrite, turning drafting assistance into a net review burden.</li>
  <li>Total combined primary programmer plus independent QC review time exceeds the deterministic template baseline on the same dataset scope.</li>
  <li>Deterministic check failure rates (XML schema, Controlled Terminology, <code>checkDefineParity</code>, or CDISC CORE) rise above template-driven outputs.</li>
</ol>
<p>If any stop rule triggers, keep the workflow off production studies and invest that engineering time in strengthening deterministic specification templates, automated parity checks, and reusable derivation method libraries instead. Those deterministic controls pay off on every study regardless of whether a language model ever touches a single <code>MethodDef</code> tag.</p>
`,
};
