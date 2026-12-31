import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-57",
  slug: "stage-7-sdtm-adam-define-xml-traceability-ai-boundaries",
  title:
    "Separating AI Prose Drafting from Deterministic Validation in SDTM, ADaM, and Define-XML Traceability",
  dek: "Why Define-XML schema checks and CDISC CORE cannot detect a method description that omits a Statistical Analysis Plan baseline tie-breaker, how deterministic specification templates anchor submission metadata, and where programmer, biostatistician, clinical data manager, and QA sign-off must sit.",
  pillar: "clinical-data-engineering",
  tags: "clinical-data-engineering, cdisc, sdtm, adam, define-xml, cdisc-core, traceability, ich-e6, ai-governance",
  published: true,
  reading_time_minutes: 14,
  hero_image_url: null,
  created_at: new Date("2026-12-20T07:00:00.000Z"),
  updated_at: new Date("2026-12-31T02:05:00.000Z"),
  body: `
<p>All worked clinical examples in this post use synthetic Phase 3 study data. This article makes no compliance claims about this site or any software tool, and the comparator pilot described at the end is a proposed evaluation design that has not been executed.</p>

<p>My thesis for Stage 7 clinical data standards is direct: separate AI-assisted prose drafting from deterministic validation and human approval. Keep structural metadata, Controlled Terminology, XML schema checks, conformance rules, and row-level lineage pointers inside deterministic pipelines driven from the same locked specification as the statistical derivation programs. Stamp any model-drafted derivation narrative as an unverified draft carrying explicit Statistical Analysis Plan (SAP) section and program references, and require line-level human verification plus role-based sign-off before anything enters a submission package.</p>

<p>Across this clinical AI series, I have mapped where deterministic clinical software ends and read-only model assistance can sit safely across the trial lifecycle: <a href="/blog/ai-study-design-boundaries-in-clinical-trials">Stage 1 study design</a>, <a href="/blog/ai-edit-checks-and-uat-boundaries-in-clinical-trials">Stages 2 through 4 edit checks and UAT</a>, <a href="/blog/stage-5-clinical-query-management-boundaries-and-pilot">Stage 5 query management</a>, <a href="/blog/ai-safety-reconciliation-triage-boundaries-in-clinical-trials">Stage 6 safety reconciliation</a>, <a href="/blog/stage-7-medical-coding-meddra-whodrug-ai-boundaries">Stage 7 medical coding</a>, and <a href="/blog/stage-8-database-lock-readiness-boundaries-and-pilot">Stage 8 database lock readiness</a>. Earlier engineering posts, including <a href="/blog/the-engine-checks-the-standard-not-the-study">The engine checks the standard, not the study</a> and <a href="/blog/an-export-is-a-claim-until-the-schema-agrees">An export is a claim until the schema agrees</a>, walked through CDISC schemas and conformance engines. They left one Stage 7 problem open: what happens when teams invite a language model to draft Define-XML derivation descriptions and reviewer guide narratives alongside SDTM and ADaM deliverables.</p>

<p>Every statistical programmer and biostatistician who has prepared an electronic submission knows where Stage 7 hurts most. Writing executable SAS or R derivations for subject-level, laboratory, and adverse event analysis datasets (ADSL, ADLB, and ADAE) is disciplined work. Keeping Define-XML, the Clinical Study Data Reviewer's Guide (cSDRG), and the Analysis Data Reviewer's Guide (ADRG) synchronized with every late SAP amendment is where traceability quietly breaks. Under filing pressure, asking an AI assistant to draft method definitions or summarize conformance findings looks tempting, and that is exactly where subtle scientific drift enters a package that still passes every automated validator.</p>

<h2>Regulatory and standards scope without blurring authority</h2>

<p>Stage 7 governance breaks down quickly when teams treat nonbinding technical guides, voluntary data standards, open-source conformance engines, international consensus guidelines, and draft AI documents as interchangeable rules. Separating each reference by status, jurisdiction, and scope keeps study operating procedures accurate:</p>

<ul>
  <li>The <a href="https://www.fda.gov/regulatory-information/search-fda-guidance-documents/study-data-technical-conformance-guide-technical-specifications-document">FDA Study Data Technical Conformance Guide</a> provides nonbinding technical specifications incorporated by reference into FDA standardized study data guidance for U.S. CDER and CBER drug and biologic submissions (and does not apply to medical devices). The guide calls Define-XML arguably the most important part of an electronic dataset submission, notes that insufficiently documented derived variables are a common reviewer deficiency, and describes traceability as the link connecting analysis results, ADaM, SDTM, and source data while calling it one of the most problematic issues in data conversion. It states plainly that submitting an ADRG does not replace a complete Define-XML file, recommends deriving ADaM from SDTM, expects imputations to be documented in both Define-XML and the ADRG, requests efficacy analysis source code in plain text, and advises separate SI-unit (ADLB) and conventional-unit (ADLC) laboratory datasets that include unscheduled and local labs.</li>
  <li>CDISC Define-XML, SDTMIG, and ADaMIG are voluntary industry standards supported in the FDA Data Standards Catalog and by PMDA for covered submissions. Define-XML transmits tabular dataset metadata including variable origins, method definitions, and value-level definitions, restricting origin types to seven enumerated values (Assigned, Collected, Derived, Not Available, Other, Predecessor, and Protocol). ADaMIG specifies ADSL and Basic Data Structure tables along with SDTM-to-ADaM traceability pointers (source domain, source variable, and source sequence).</li>
  <li>CDISC CORE is an open-source reference implementation of CDISC Conformance Rules. CORE validates dataset structure and conformance against published rules, and its own scope documentation states directly that it does not replace clinical review, statistical analysis, or submission readiness assessment.</li>
  <li>ICH E6 is an international consensus guideline for interventional clinical trials of medicinal products that becomes legally binding upon regional adoption. It expects sponsors to maintain documented quality control of statistical programming and data analysis, preserve traceability of data transformations and derivations, perform risk-based review of metadata, and apply risk-based validation to computerized systems.</li>
  <li>The <a href="https://www.fda.gov/media/184830/download">FDA draft AI guidance</a> is explicitly marked draft and not for implementation, and is scoped to drug and biological products rather than medical devices. It excludes purely internal operational efficiencies that do not affect patient safety, drug quality, or clinical study reliability. When an AI tool sits within scope and a human works in the loop, it recommends evaluating the complete human-AI team rather than testing the model in isolation.</li>
  <li>The FDA and EMA Guiding Principles of Good AI Practice are joint nonbinding regulatory principles for drug development. They emphasize traceable documentation of data source provenance, processing steps, and analytical decisions paired with risk-based performance assessment of the complete human-AI system.</li>
</ul>

<p>The workflow architecture, worked ADLB example, approval matrix, and comparator pilot below are my own practitioner recommendations built on top of those primary sources. Before testing any AI drafting tool on study metadata, record its read-only scope and stop criteria in the <a href="/clinical/ai-governance#context-of-use-template">context-of-use template on /clinical/ai-governance</a>.</p>

<h2>Stage 7 workflow architecture and deterministic baseline</h2>

<p>Most Stage 7 metadata drift starts because derivation programs and Define-XML descriptions live in separate files edited by different people at different times. Adding a language model on top of disconnected spreadsheets amplifies that drift. A clean architecture fixes the deterministic backbone first and confines model assistance to one narrow drafting layer.</p>

<p>Start with five explicit inputs under version control: the locked SAP, the protocol Schedule of Activities, the SDTM datasets and SDTM Define-XML, the versioned ADaM mapping specification, and the executable SAS or R derivation programs. Every downstream metadata artifact should trace back to those five files by version identifier.</p>

<p>The current non-AI baseline already handles the structural heavy lifting deterministically. On this site, the live <a href="/study-data">/study-data</a> pipeline demonstrates that pattern end to end: versioned analysis method text is shared directly between ADaM derivations and Define-XML generation, structural parity checks verify that every dataset variable maps to an item reference and item definition, every derived item points to a defined method, and every codelist or value-level reference resolves cleanly. A lineage index links collected source identifiers to SDTM rows, ADaM rows, and analysis results, and the reviewer-guide generator builds deterministic cSDRG and ADRG summaries directly from the pipeline run. In a production study, teams pair specification-driven metadata templates with XML schema validation, CDISC CORE conformance rules, independent double programming of ADaM datasets, and human-authored reviewer guides.</p>

<p>Within that architecture, the model output boundary stays narrow and read-only. An AI assistant may produce first-pass draft prose for method definitions, comment annotations, and cSDRG or ADRG discrepancy explanations when a conformance finding requires human context. Every generated snippet must carry an explicit unverified-draft status tag plus exact pointers to the governing SAP section and the SAS or R program file and line range. The model never writes directly into Define-XML, never edits the mapping specification, never modifies derivation code, and never alters Controlled Terminology codes or variable origin attributes.</p>

<p>The deterministic layer runs automatically before any human opens a draft narrative. XML schema checks enforce the seven allowed origin values and reject malformed object identifiers. Structural parity checks confirm that every derived variable links to a real method definition and every referenced codelist resolves. CDISC CORE checks published SDTM, ADaM, and Define-XML conformance rules, and lineage checks verify that source domain, variable, and sequence pointers resolve to real upstream SDTM rows. Even when every automated check turns green, the scope boundary holds: schema checks and CORE verify structure and conformance, never clinical review, statistical validity, or submission readiness.</p>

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
      <td>Version-controlled SAP, Schedule of Activities, SDTM datasets and Define-XML, ADaM mapping spec, and executable SAS or R code with pinned versions.</td>
      <td>Lead biostatistician and lead statistical programmer freeze specification version before metadata generation.</td>
      <td>Halt metadata generation if any input version or SAP reference mismatches the derivation run.</td>
    </tr>
    <tr>
      <td>Deterministic baseline and checks</td>
      <td>Specification-driven metadata templates, XML schema validation, structural parity checks, CDISC CORE rules, and row-level SDTM-to-ADaM lineage verification.</td>
      <td>Primary statistical programmer resolves every schema, parity, Controlled Terminology, and CORE error before review.</td>
      <td>Deterministic pipeline remains authoritative and runs independently with zero AI dependency.</td>
    </tr>
    <tr>
      <td>AI draft prose layer</td>
      <td>Read-only first-pass draft text for method definitions, comments, and reviewer-guide discrepancy explanations stamped as unverified drafts with SAP section and program citations.</td>
      <td>No authority to approve. Draft text is blocked from submission export until promoted by human review.</td>
      <td>Discard uncertain or drifting AI prose immediately and regenerate from locked deterministic templates.</td>
    </tr>
    <tr>
      <td>Human QC and role approval</td>
      <td>Line-level comparison of method prose against executable branch logic, independent double programming, and synthetic edge-case fixtures.</td>
      <td>Primary and independent QC programmers verify code parity. Lead biostatistician signs endpoint derivations. Clinical data manager signs SDTM and cSDRG. QA signs package release.</td>
      <td>Require manual authoring by the lead programmer for study-specific edge cases not covered by templates.</td>
    </tr>
  </tbody>
</table>

<h2>Worked synthetic ADLB derivation-drift failure mode</h2>

<p>To make the boundary concrete, consider a clearly labeled synthetic Phase 3 oncology study building an SI-unit laboratory analysis dataset (ADLB) derived from SDTM laboratory records (LB) and subject-level demographics (ADSL). Following the FDA Study Data Technical Conformance Guide, the synthetic study separates SI-unit results in ADLB from conventional-unit results in ADLC and retains both unscheduled visits and local laboratory measurements alongside central laboratory records.</p>

<p>Four metadata errors are caught in seconds by deterministic checks without human reading:</p>

<ul>
  <li>If an AI helper invents a Controlled Terminology parameter code such as an unofficial SI suffix instead of the pinned standard code for alanine aminotransferase (ALT), Controlled Terminology codelist lookup and CDISC CORE reject it immediately.</li>
  <li>If draft metadata marks a calculated change-from-baseline variable as Assigned instead of Derived, or writes an unlisted origin string such as Computed, XML schema validation rejects the unlisted string and derivation parity checks flag the wrong origin.</li>
  <li>If a derived baseline variable omits its method identifier or references an undefined method, structural parity checks flag the missing link on the spot.</li>
  <li>If a mapping regression drops the source domain, source variable, or source sequence pointers on non-imputed laboratory rows, deterministic lineage checks flag broken row-level traceability back to SDTM before the package build completes.</li>
</ul>

<p>Now consider the failure mode that passes every single deterministic check while still breaking regulatory traceability. Suppose SAP Section 6.2 defines baseline for ADLB as the last non-missing pre-dose result on or before the first treatment start date, with two mandatory tie-breaking rules: when a central laboratory specimen and a local laboratory specimen share the exact same date on the treatment start date, prefer the central laboratory record, and exclude derived average rows from baseline flag selection so baseline always traces back to an observed specimen.</p>

<p>The primary statistical programmer implements both rules faithfully in R or SAS, filtering out non-missing values after the treatment start date, excluding derived average rows, ranking central lab rows ahead of local lab rows on tied dates, and breaking any remaining ties by descending sequence order. An AI drafting assistant reads the short column label and top-level specification summary, then writes a fluent method description stating only that the baseline flag is set to yes for the last non-missing assessment on or before the treatment start date within each subject and parameter, and that the baseline value is populated from the analysis value on that flagged record.</p>

<p>Every automated validator passes on that draft XML. The schema is well-formed. The origin type is Derived. The method identifier resolves cleanly in parity checks. Every Controlled Terminology code is valid. The source domain, variable, and sequence pointers all resolve to real SDTM records. CDISC CORE reports zero errors. Yet the method prose silently omitted both the central-over-local tie-breaker on the treatment start date and the exclusion of derived average rows implemented in the executable derivation code.</p>

<p>A reviewer running only schema and CORE checks will never see that mismatch. If an agency reviewer opens Define-XML, tries to reproduce baseline ALT for a subject with same-day local and central draws on the treatment start date, and picks the local lab row because its sequence number was higher, their reproduced baseline differs from the sponsor's table. That is exact derivation drift: valid XML paired with an incomplete scientific explanation.</p>

<table>
  <thead>
    <tr>
      <th>Synthetic fixture row (Subject PHASE3-SYN-042, ALT, treatment start 2026-08-10)</th>
      <th>Lab source and derivation type</th>
      <th>Analysis value and source sequence</th>
      <th>Executable code outcome vs draft prose</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Row 1 (2026-08-10)</td>
      <td>Central laboratory, observed specimen</td>
      <td>44 U/L (sequence 11)</td>
      <td>Selected by executable code as baseline because central lab beats local lab on a tied date and average rows are excluded.</td>
    </tr>
    <tr>
      <td>Row 2 (2026-08-10)</td>
      <td>Local laboratory, observed specimen</td>
      <td>51 U/L (sequence 14)</td>
      <td>Ambiguous or mistakenly selected under the draft prose, which omitted central-over-local precedence and implies highest sequence order.</td>
    </tr>
    <tr>
      <td>Row 3 (2026-08-10)</td>
      <td>Central laboratory, derived average row</td>
      <td>47.5 U/L (no single source sequence)</td>
      <td>Excluded by executable code, yet never mentioned in the draft method prose.</td>
    </tr>
  </tbody>
</table>

<p>Detection relies on two concrete human QC steps rather than another model pass. First, the independent QC programmer performs a branch-by-branch comparison of every unverified draft method description against the executable SAS or R condition tree at the cited program lines, verifying that every filter predicate and sort key appears in the prose. Second, the QC programmer runs the synthetic same-day central-and-local tie-breaker fixture alongside a duplicate-specimen derived average row. Once the QC programmer sees that Row 1 and Row 2 resolve differently under the draft text versus the executable code, the fix is immediate and inspectable: reject the draft text and update the locked specification method text so both Define-XML and the ADRG explicitly state the central-over-local precedence and the exclusion of derived average rows.</p>

<h2>Approval boundaries, storage locations, and fallback rules</h2>

<p>Good intentions fail under submission timelines unless approval gates, storage locations, and fallback behavior are written down before the first draft is generated. For Stage 7 SDTM, ADaM, and Define-XML deliverables, enforce four sequential gates:</p>

<ol>
  <li>Deterministic checks must be green first. XML schema validation, Controlled Terminology verification, CDISC CORE conformance rules, structural parity checks, and row-level SDTM-to-ADaM lineage checks run before any human reviews draft prose. Any blocking deterministic error rejects the build automatically.</li>
  <li>Line-level method-to-code verification is mandatory. The primary statistical programmer verifies every draft description against the governing SAP section and executable derivation branches, and the independent QC programmer repeats that check against double-programmed code and edge-case fixtures before removing the unverified-draft marker.</li>
  <li>Role-based sign-off matches domain accountability. The lead biostatistician reviews and signs off on endpoint-affecting derivations including baseline flags, baseline values, change from baseline, derivation types, and analysis population flags. The clinical data manager reviews and signs off on SDTM mapping descriptions and cSDRG text. Quality assurance reviews the QC evidence and signs off before submission-package release.</li>
  <li>Approved decisions live in regulated package artifacts, never in chat transcripts or prompt logs. Store the approved text and verification evidence across six controlled locations: the version-controlled ADaM and SDTM mapping specifications, the executable plain-text derivation programs (SAS or R), the verified Define-XML file, the finalized cSDRG, the finalized ADRG, and the signed QC reconciliation log linking each derived variable to its double-programming and metadata check status.</li>
</ol>

<p>The fallback rule needs to be just as explicit. Whenever AI-drafted prose is uncertain, omits a conditional branch, introduces terminology absent from the mapping specification, or fails QC comparison, discard the generated prose completely. Regenerate baseline descriptions directly from the locked deterministic template (the same single-source pattern demonstrated in <a href="/study-data">/study-data</a>), and require manual authoring by the lead statistical programmer for study-specific edge cases such as bespoke baseline tie-breakers, windowing overrides, or imputation rules. Deterministic templates plus manual lead-programmer authoring remain the production path at all times.</p>

<h2>Proposed comparator-based pilot design (not executed)</h2>

<p>Before introducing AI-assisted prose drafting into a live Phase 3 submission build, a biostatistics and clinical data management team should run a bounded offline evaluation against their existing deterministic workflow. The pilot design below is illustrative and has not been run, so no metrics or pass rates are reported here.</p>

<p>Limit the pilot scope to offline archived study metadata or synthetic datasets covering ADSL, ADLB, and ADAE, specifically targeting Define-XML method definitions and ADRG conformance-discrepancy explanations. Do not expose blinded active study data or unannounced clinical results to external model endpoints.</p>

<p>Measure the human-AI drafting workflow directly against the team's non-AI comparator: deterministic specification-driven metadata templates paired with CDISC CORE, XML schema validation, structural parity checks, and standard primary programmer plus independent QC authoring. Consistent with the FDA draft AI guidance and the FDA and EMA Guiding Principles of Good AI Practice, evaluate the complete human-AI team (model draft plus programmer and QC review) rather than scoring raw model text in isolation.</p>

<p>Classify every defect observed during blind QC review under a two-tier error taxonomy:</p>

<ul>
  <li>Critical errors (blocking) include any semantic divergence between method prose and executable SAS or R derivation logic (such as an omitted baseline tie-breaker, wrong imputation rule, or missing population filter), an incorrect variable origin assignment, an invented or invalid Controlled Terminology code, or broken row-level SDTM-to-ADaM lineage documentation.</li>
  <li>Major errors (rework required) include ambiguous derivation prose that leaves tie-breaking or missing-value handling unclear to an external reviewer, or an inaccurate explanation of a CDISC CORE finding in the cSDRG or ADRG discrepancy table.</li>
</ul>

<p>Define four pre-registered stop rules before the first pilot run begins, and halt to redesign the workflow if any single threshold trips:</p>

<ol>
  <li>More than zero critical semantic mismatches escape the human-AI review process into a candidate submission package.</li>
  <li>Critical or major drafting errors occur in more than 10 percent of derived variables before human rewrite, turning drafting assistance into a net review burden.</li>
  <li>Total combined primary programmer plus independent QC review time exceeds the deterministic template baseline on the same dataset scope.</li>
  <li>Deterministic check failure rates across XML schema, Controlled Terminology, structural parity, or CDISC CORE rise above template-driven outputs.</li>
</ol>

<p>If any stop rule triggers, keep the workflow off production studies and invest that engineering time in strengthening deterministic specification templates, automated parity checks, and reusable derivation method libraries instead. Those deterministic controls pay off on every study regardless of whether a language model ever drafts a single method description.</p>
`.trim(),
};
