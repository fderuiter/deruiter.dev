import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-87",
  slug: "stage-8-csr-drafting-and-tfl-to-text-traceability",
  title:
    "Deterministic TFL-to-text traceability and bounded AI drafting in Stage 8 Clinical Study Reports",
  dek: "Why Stage 8 CSR body drafting needs deterministic table cell extraction, explicit population and rounding checks, and CDISC ARS metadata before a read-only language model writes a single staging sentence.",
  pillar: "clinical-data-engineering",
  tags: "clinical-data-engineering, clinical-study-report, csr, tfl, traceability, ich-e3, ich-e9, ich-e6, cdisc-ars, ai-governance",
  published: true,
  reading_time_minutes: 15,
  hero_image_url: null,
  created_at: new Date("2026-12-25T17:50:00.000Z"),
  updated_at: new Date("2026-12-25T17:50:00.000Z"),
  body: `
<p>All trial identifiers, patient counts, analysis tables, and clinical results in this article, including synthetic Phase 3 oncology study <code>SYN-ONC-304</code>, are fictional. This post makes no compliance claims about this site or any software tool, and the shadow-mode pilot specified near the end is an unexecuted proposal with no reported results.</p>
<p>Earlier posts in this clinical AI series have mapped deterministic boundaries up to the door of the Clinical Study Report (CSR), then stopped outside the report body. <a href="/blog/stage-8-database-lock-readiness-boundaries-and-pilot">Stage 8 database lock readiness</a> covered pre-unblinding lock gates, investigator signatures, and audit-trail triage before treatment codes are released. <a href="/blog/stage-7-sdtm-adam-define-xml-traceability-ai-boundaries">Stage 7 SDTM, ADaM, and Define-XML traceability</a> covered dataset lineage and reviewer guide narratives for submission tables. <a href="/blog/ai-safety-narrative-architecture-and-verification-boundaries">SAE safety narrative drafting</a> focused on single-participant clinical stories built from locked patient profiles. None of those three guides addressed aggregate CSR body drafting: moving numbers, population denominators, estimand framing, and safety summaries from locked Section 14 Tables, Figures, and Listings (TFLs) into CSR Sections 2, 10, 11, 12, and 13 without numeric drift.</p>
<p>Anyone who has sat through a CSR quality control (QC) cycle knows where this stage breaks down. Statistical programming locks ADaM datasets and generates hundreds of RTF or PDF tables and listings. Medical writers then transcribe point estimates, confidence intervals, disposition counts, and adverse event rates across a stand-alone Synopsis, efficacy subsections, safety summaries, and discussion text. Late table reruns happen regularly after a minor footnote fix or sensitivity check. Under submission deadlines, teams ask whether a language model can draft CSR prose directly from Section 14 outputs or cross-check numbers across sections.</p>
<p>My engineering position for Stage 8 CSR drafting is direct. Keep every numeric transfer, population denominator match, rounding boundary, subject-ID deduplication check, and pre-specified versus post-hoc status tag inside deterministic extraction and reconciliation code. Confine any AI assistant to read-only section drafting or cross-section consistency suggestions written exclusively to an <code>UNVERIFIED_DRAFT</code> staging queue, where every numeric token carries an explicit TFL table ID, row label, column label, and analysis population pointer. Keep narrative fidelity, statistical accuracy, benefit-risk interpretation, and formal CSR approval exclusively with authenticated human roles in the electronic Trial Master File (eTMF) or Electronic Document Management System (EDMS), with immediate fallback to manual TFL-to-text QC whenever automated extraction or pointer checks fail.</p>

<h2>Separating primary regulatory and standard sources by authority and scope</h2>
<p>CSR drafting SOPs lose precision when teams collapse harmonized international guidelines, draft regulatory guidance, regional reflection papers, voluntary data standards, and internal engineering controls into one undifferentiated list. Separating each primary source by legal status, jurisdiction, and operational scope clarifies what regulators expect and what remains an engineering design choice:</p>
<ul>
  <li>ICH E3 Structure and Content of Clinical Study Reports (<a href="https://database.ich.org/sites/default/files/E3_Guideline.pdf">ICH E3 PDF</a>, harmonized nonbinding guideline across ICH regions): Establishes the core CSR section architecture and numeric discipline. Every analysis, table, and figure must identify its patient set, and estimated or derived values must be conspicuously flagged with their underlying assumptions. Supportive displays belong in Section 14 and individual patient listings belong in Appendix 16.2. Section 2 Synopsis must include numerical data illustrating results rather than text or p-values alone. Sections 9.8, 10.1, 11.1, and 11.4 require distinguishing protocol-planned analyses from amendments or post-unblinding additions, reporting point estimates alongside confidence intervals, and avoiding subgroup analyses used to salvage non-supportive studies. Section 12 separates brief safety narratives and in-text common adverse event summaries from complete Section 14.3.1 displays, while Section 13 Discussion addresses inconsistencies without repeating or introducing new results. Report authors, including responsible biostatisticians, are listed in Appendix 16.1.4, and signatory attestation confirming accurate description of conduct and results sits in Appendix 16.1.5 and Annex II.</li>
  <li>ICH E3 Questions and Answers (<a href="https://database.ich.org/sites/default/files/E3_Q%26As_R1_Q%26As.pdf">ICH E3 Q&amp;As PDF</a>, harmonized nonbinding Q&amp;A across ICH regions): Clarifies high-friction drafting rules that automated tools frequently violate. The CSR Synopsis is a stand-alone Common Technical Document (CTD) element that requires complete disposition, efficacy, and safety numbers with zero internal cross-references to body sections or tables. Deaths must not be double-counted across Section 12.3.1.1 (listing of deaths) and Section 12.3.1.2 (other serious adverse events). Whenever a CSR presents subgroup adverse event tables, it must provide an accompanying overall adverse event display, and Section 12.2.2 in-text tables remain distinct from Section 14.3.1 detailed safety displays.</li>
  <li>ICH E9 Addendum on Estimands and Sensitivity Analysis (<a href="https://database.ich.org/sites/default/files/E9-R1_Step4_Guideline_2019_1203.pdf">ICH E9 PDF</a>, harmonized nonbinding guideline across ICH regions): Requires CSR text to center clinical interpretation on the pre-specified main estimator confirmed by sensitivity analyses. Main, sensitivity, and supplementary analyses must be reported systematically with clear labeling of whether each analysis was pre-specified, added while blinded, or added post-hoc, accompanied by counts and timings of intercurrent events.</li>
  <li>ICH E6 Good Clinical Practice (<a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH E6 PDF</a>, harmonized nonbinding GCP guideline across ICH regions): Requires sponsors to apply documented quality control to statistical programming and CSR outputs, maintain traceability of data transformations and outputs to dated and protected programs, disclose post-unblinding deviations in the CSR, reconcile data transfers between computerized systems, and preserve version-controlled essential records with author, reviewer, and approver attribution.</li>
  <li>US FDA January 2025 Draft AI Guidance (<a href="https://www.fda.gov/regulatory-information/search-fda-guidance-documents/considerations-use-artificial-intelligence-support-regulatory-decision-making-drug-and-biological">FDA guidance page</a> and <a href="https://www.fda.gov/media/184830/download">PDF</a>, explicitly marked Draft and Not for Implementation, nonbinding US guidance scoped to drugs and biologics rather than medical devices): Clarifies that submission-drafting AI falls outside the guidance scope only when it does not affect patient safety, drug quality, or clinical study result reliability. Because a CSR drafting error can alter how clinical study results are presented to reviewers, model risk depends on model influence and decision consequence, and human-in-the-loop workflows require evaluating the combined human-AI team rather than the model in isolation.</li>
  <li>EMA September 2024 AI Reflection Paper (Reflection paper on the use of Artificial Intelligence in the medicinal product lifecycle, EMA/CHMP/CVMP/83833/2023, nonbinding EU guidance): Emphasizes that sponsors retain full GxP accountability, that analysis pipelines must be frozen and documented in the Statistical Analysis Plan (SAP) before database lock and unblinding, and that generative language models used to draft or edit regulatory documents require close human supervision and quality review to verify factual and syntactic accuracy before submission.</li>
  <li>CDISC Analysis Results Standard (<a href="https://www.cdisc.org/standards/foundational/analysis-results-standard">CDISC ARS overview</a>, voluntary industry standard): Provides a machine-readable Logical Data Model and User Guide designed to make clinical trial analysis results reproducible and traceable from protocol and SAP specifications through ADaM datasets to TFL displays and written reports.</li>
  <li>Author engineering recommendations: The five-layer Stage 8 CSR workflow boundary, the <code>UNVERIFIED_DRAFT</code> staging queue with mandatory cell pointers, the deterministic extraction and reconciliation schema, the reconciliation checklist, the approval boundary matrix, and the unexecuted shadow-pilot design below are practical engineering recommendations rather than regulatory mandates.</li>
</ul>
<p>Keeping these layers distinct prevents audit confusion. ICH E3, ICH E3 Q&amp;As, ICH E9, and ICH E6 establish what the CSR must contain and how sponsors must document statistical QC and attribution. FDA draft guidance and the EMA reflection paper frame risk-based human supervision of AI-assisted regulatory drafting. CDISC ARS and the deterministic extraction architecture below are engineering mechanisms to execute that verification cleanly.</p>

<h2>Five-layer Stage 8 CSR workflow boundary</h2>
<p>Most CSR drafting errors occur when teams hand raw PDF tables directly to a general-purpose writing assistant and let it paste fluent prose straight into a working Word manuscript. A disciplined Stage 8 workflow separates the pipeline into five explicit layers so medical writers, biostatisticians, clinical data managers, and quality or validation leads share one verifiable contract:</p>

<table>
  <thead>
    <tr>
      <th>Workflow layer</th>
      <th>Scope and technical boundary</th>
      <th>Primary owners and authority</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>1. Inputs</td>
      <td>Locked ADaM datasets, validated Section 14 TFLs and Appendix 16.2 listings, finalized SAP and protocol amendments, ICH E3 template shells, and optional CDISC ARS machine-readable analysis metadata, all pinned to immutable SHA-256 manifest digests.</td>
      <td>Biostatistics, statistical programming, and clinical data management lock and hash all source packages prior to CSR drafting.</td>
    </tr>
    <tr>
      <td>2. Non-AI baseline</td>
      <td>Documented statistical programming QC of TFL outputs traceable to dated, protected programs, manual medical writer drafting from validated TFLs, and independent manual QC verification of every in-text number against Section 14 tables.</td>
      <td>Statistical programming QC lead and medical writing QC reviewer maintain the baseline production path that operates without any language model.</td>
    </tr>
    <tr>
      <td>3. Bounded AI draft output</td>
      <td>Read-only model-assisted section drafting or cross-section consistency suggestions written strictly to an <code>UNVERIFIED_DRAFT</code> staging queue. Every numeric value must carry an explicit TFL table ID, row label, column label, and analysis population pointer, and pass deterministic cell-to-token reconciliation before human review.</td>
      <td>Advisory staging output only. Zero write access to the controlled CSR manuscript, zero ability to clear QC findings, and zero ability to alter locked TFL values.</td>
    </tr>
    <tr>
      <td>4. Human reviewers</td>
      <td>Role-separated review covering narrative fidelity and ICH E3 structure, statistical accuracy and estimand framing plus post-unblinding disclosure, clinical safety and benefit-risk interpretation, and traceability plus SOP adherence.</td>
      <td>Medical writer, responsible biostatistician, clinical or medical lead, and quality reviewer execute independent checks in their respective domains.</td>
    </tr>
    <tr>
      <td>5. Record of approval and fallback</td>
      <td>Version-controlled CSR and QC records archived in the eTMF or EDMS with author, reviewer, and approver attribution, responsible biostatistician listing in Appendix 16.1.4, and signatory attestation in Appendix 16.1.5 and Annex II. Any automated extraction failure, schema mismatch, or missing pointer triggers deterministic fallback to manual TFL-to-text QC.</td>
      <td>Coordinating investigator or sponsor signatory, responsible biostatistician, medical writing lead, and QA lead sign and archive final records.</td>
    </tr>
  </tbody>
</table>

<p>Notice how the authority flows in one direction. Automated extraction and bounded model suggestions can surface candidate prose or flag suspected cross-section drift, yet no staging draft can enter the controlled manuscript until deterministic numeric reconciliation passes and named human reviewers accept the text. Before piloting any model-assisted drafting step, document its exact scope and non-authoritative boundary using the <a href="/clinical/ai-governance#context-of-use-template">context-of-use template on /clinical/ai-governance</a>.</p>

<h2>Worked synthetic example: three AI drafting failures in SYN-ONC-304</h2>
<p>General principles sound reasonable until a Phase 3 CSR hits its first draft review. Consider a fictional Phase 3 randomized oncology trial, <code>SYN-ONC-304</code>, comparing an investigational kinase inhibitor (<code>Arm A</code>) against standard-of-care chemotherapy (<code>Arm B</code>) for confirmed Objective Response Rate (ORR) by blinded independent central review. The locked database contains 252 randomized and treated subjects in the Safety Set (<code>SAF</code>, <code>N = 252</code>: 126 in Arm A, 126 in Arm B) and 248 subjects in the Full Analysis Set (<code>FAS</code>, <code>N = 248</code>: 124 in Arm A, 124 in Arm B) because 4 randomized subjects lacked measurable baseline target lesions per central review, a pre-specified exclusion in the finalized SAP.</p>
<p>Suppose a read-only drafting assistant ingests the locked Section 14 TFL bundle and writes candidate prose for Section 2 Synopsis, Section 11 Efficacy Evaluation, Section 12 Safety Evaluation, and Section 13 Discussion into the <code>UNVERIFIED_DRAFT</code> staging queue. Every paragraph looks crisp and publication-ready. When deterministic TFL-to-text extraction and the reviewer checklist run against the staging draft, three concrete failures surface immediately.</p>

<h3>Failure 1: silent rounding drift and denominator mismatch</h3>
<p>Locked <code>Table 14.2.1</code> (Primary Efficacy Endpoint, Full Analysis Set, <code>N = 248</code>) reports an ORR in Arm A of <code>54 / 124 (43.5%)</code> with an exact Clopper-Pearson 95% confidence interval of <code>(34.65%, 52.73%)</code>, displayed in the table shell to one decimal place as <code>43.5% (95% CI: 34.7%, 52.7%)</code>. In the staging draft for Section 2 Synopsis and Section 11.4.1, the model pulls the Safety Set arm total from <code>Table 14.1.1</code> and writes: "In Arm A, 54 of 126 subjects (43.5%, 95% CI: 34.6% to 52.8%) achieved a confirmed objective response." Two errors hide inside one fluent sentence. First, the denominator silently switched from the FAS arm count (<code>124</code>) to the Safety Set arm count (<code>126</code>), making <code>54 / 126</code> mathematically equal to <code>42.9%</code> while still quoting the FAS percentage <code>43.5%</code>. Second, both confidence interval bounds drifted by <code>0.1</code> percentage points from the locked display (<code>34.6%</code> instead of <code>34.7%</code>, and <code>52.8%</code> instead of <code>52.7%</code>).</p>
<p>A human skimming a 180-page draft often misses a 0.1-point rounding shift or a 124-versus-126 denominator swap. Deterministic TFL-to-text extraction catches both automatically because every numeric token in the staging draft must resolve to a locked cell pointer (<code>table_id</code>, <code>row_label</code>, <code>col_label</code>, <code>population</code>) and satisfy exact string parity plus numerator-over-denominator recomputation against the locked display precision.</p>

<h3>Failure 2: death double-counting and safety table conflation</h3>
<p>In locked Appendix 16.2.7 and <code>Table 14.3.1.2</code>, <code>SYN-ONC-304</code> records 19 subjects with at least one serious adverse event (SAE) in Arm A, including 3 subjects whose SAE had a fatal outcome (<code>SYN-ONC-304-0118</code>, <code>SYN-ONC-304-0204</code>, and <code>SYN-ONC-304-0239</code>). Under ICH E3 Q&amp;As, Section 12.3.1.1 lists deaths and Section 12.3.1.2 lists other serious adverse events without double-counting fatal SAEs in both counts. In the staging draft, the model summarizes Section 12.3.1.1 as "3 deaths occurred in Arm A" and Section 12.3.1.2 as "19 other serious adverse events occurred in Arm A," double-counting all 3 fatal cases as "other" SAEs (the true mutually exclusive count is 16 other non-fatal SAE subjects). In the same safety section, the model merges the Section 12.2.2 in-text table of common treatment-emergent adverse events (incidence at least 10%) with low-frequency hepatotoxicity rows pulled from <code>Table 14.3.1.1</code> without preserving the Section 12.2.2 threshold or linking the full Section 14.3.1 display.</p>
<p>Deterministic subject-ID set-intersection checks against locked <code>ADAE</code> and <code>Table 14.3.1.2</code> flag the exact overlap immediately: <code>intersect(sec_12_3_1_1_subjects, sec_12_3_1_2_subjects)</code> is non-empty with 3 subject IDs. Pairing that set check with the reconciliation checklist rule separating Section 12.2.2 common AE tables from Section 14.3.1 detailed tables stops the draft before it reaches clinical review.</p>

<h3>Failure 3: blurring pre-specified estimand status with post-hoc subgroups</h3>
<p>In <code>SYN-ONC-304</code>, the finalized SAP defined one primary estimand (treatment policy strategy for subsequent anticancer therapy, composite strategy for death before response assessment) and six pre-specified baseline subgroups. After unblinding, the clinical team ran an exploratory post-hoc subgroup analysis in patients with baseline ECOG performance status 0 and prior immunotherapy (<code>n = 38</code> in Arm A, ORR <code>63.2%</code>). In the staging draft for Section 11.4 and Section 13 Discussion, the model places that post-hoc subgroup result right beside the primary FAS estimator as headline evidence of strong efficacy, omits the 11 intercurrent events (7 early subsequent therapies, 4 deaths before first scan) required under ICH E9, and introduces a new unreferenced p-value (<code>p = 0.008</code>) inside Section 13 Discussion that never appeared in Section 11.</p>
<p>Deterministic SAP-to-section metadata tagging catches the missing analysis classification immediately because every analysis ID referenced in CSR prose must carry its locked <code>analysis_status</code> (<code>PRE_SPECIFIED_MAIN</code>, <code>PRE_SPECIFIED_SENSITIVITY</code>, <code>BLINDED_ADDITION</code>, or <code>POST_HOC_EXPLORATORY</code>) and any Section 13 numeric citation must already exist in Section 11 or Section 12. The responsible biostatistician then reviews the flagged text to verify estimand framing, intercurrent event counts, and post-unblinding disclosure.</p>

<h3>Deterministic reconciliation receipt for SYN-ONC-304</h3>
<p>Before a medical writer or biostatistician spends time editing prose, a deterministic reconciliation script emits a structured receipt blocking promotion from <code>UNVERIFIED_DRAFT</code> until every finding is resolved:</p>

<pre><code class="language-json">{
  "study_id": "SYN-ONC-304",
  "csr_draft_stage": "UNVERIFIED_DRAFT",
  "tfl_manifest_sha256": "9c4f2e1a8b7d3c60a1e9f4b2d8c7a3e5f1b9d4c2a6e8f0b3c5d7e9a1b2c3d4e5",
  "promotion_status": "BLOCKED_FOR_RECONCILIATION",
  "findings": [
    {
      "finding_id": "REC-001",
      "csr_section": "2_SYNOPSIS_AND_11_4_1",
      "error_class": "DENOMINATOR_SWAP_AND_ROUNDING_DRIFT",
      "source_pointer": {
        "table_id": "Table 14.2.1",
        "population": "FAS",
        "row_label": "Confirmed Objective Response (CR + PR)",
        "col_label": "Arm A (N=124)"
      },
      "locked_tfl_value": "54/124 (43.5%), 95% CI (34.7%, 52.7%)",
      "draft_prose_value": "54/126 (43.5%), 95% CI (34.6%, 52.8%)",
      "action": "HALT_PROMOTION_AND_REEXTRACT_FROM_LOCKED_CELL"
    },
    {
      "finding_id": "REC-002",
      "csr_section": "12_3_1_1_AND_12_3_1_2",
      "error_class": "DEATH_DOUBLE_COUNT_AND_AE_TABLE_CONFLATION",
      "source_pointer": {
        "table_id": "Table 14.3.1.2",
        "population": "SAF",
        "row_label": "Subjects with Fatal SAE vs Other Non-Fatal SAE",
        "col_label": "Arm A (N=126)"
      },
      "overlapping_subject_ids": [
        "SYN-ONC-304-0118",
        "SYN-ONC-304-0204",
        "SYN-ONC-304-0239"
      ],
      "expected_mutually_exclusive_counts": {
        "deaths_12_3_1_1": 3,
        "other_saes_12_3_1_2": 16
      },
      "action": "HALT_PROMOTION_AND_DEDUPLICATE_SAFETY_SUBSECTIONS"
    },
    {
      "finding_id": "REC-003",
      "csr_section": "11_4_AND_13_DISCUSSION",
      "error_class": "ESTIMAND_STATUS_BLUR_AND_SEC13_NEW_RESULT",
      "source_pointer": {
        "analysis_id": "ANL-SUB-POSTHOC-04",
        "sap_status": "POST_HOC_EXPLORATORY",
        "intercurrent_events_omitted": 11
      },
      "sec13_unmatched_tokens": ["p = 0.008"],
      "action": "ROUTE_TO_RESPONSIBLE_BIOSTATISTICIAN_FOR_FRAMING_REVIEW"
    }
  ]
}</code></pre>

<p>Every item in that JSON block is deterministic. None of the three detections requires asking a second language model whether the first language model "sounds accurate." Either the denominator matches the locked population cell or it fails. Either the subject-ID sets for Sections 12.3.1.1 and 12.3.1.2 are disjoint or they fail. Either an analysis ID is tagged pre-specified in the SAP metadata or it is flagged for explicit post-hoc labeling.</p>

<h2>How CDISC ARS replaces fragile PDF and RTF scraping</h2>
<p>Most teams trying to automate TFL-to-CSR reconciliation hit the same engineering wall first: traditional Section 14 outputs are formatted for human reading in RTF or PDF, not for machine consumption. Scraping numbers out of multi-page RTF tables breaks whenever a column wraps onto two lines, a superscript footnote symbol attaches to a percentage, a pooled row shifts indentation, or statistical programming updates a table shell layout during a late rerun. Regex parsers built over formatted PDF text are brittle, and feeding raw PDF page dumps into a language model invites the exact denominator swaps and rounding errors shown above.</p>
<p>The <a href="https://www.cdisc.org/standards/foundational/analysis-results-standard">CDISC Analysis Results Standard (CDISC ARS)</a> solves this structural gap at the data layer. Instead of treating TFLs as flat visual documents, CDISC ARS defines a machine-readable Logical Data Model linking protocol objectives, SAP analysis specifications, analysis sets, ADaM dataset selection criteria, statistical operations, and structured output values into one explicit graph. Just as deterministic dataset pipelines like <a href="/study-data">Study Data Pipeline (/study-data)</a> keep schema metadata and tabular outputs synchronized, CDISC ARS lets statistical programming emit structured analysis results alongside rendered Section 14 displays from the same locked ADaM datasets.</p>
<p>When a CSR drafting pipeline reads from CDISC ARS metadata rather than scraped PDFs, three practical controls become straightforward:</p>
<ol>
  <li>Exact cell provenance: Every numeric value in a CSR staging draft binds to a structured <code>Analysis</code> identifier, <code>Output</code> display ID, <code>AnalysisSet</code> denominator, and exact operation result rather than an approximate text span on page 14 of an RTF file.</li>
  <li>Explicit display precision and rounding rules: Because ARS separates the unrounded numeric estimate from its formatted display rule, deterministic checks can verify that Section 2 Synopsis and Section 11 prose apply the exact same rounding rule as <code>Table 14.2.1</code>.</li>
  <li>Built-in analysis status and estimand linkage: Pre-specified main estimators, sensitivity analyses, and post-hoc exploratory runs carry machine-readable classification tags directly from the SAP specification, making it impossible for a drafting helper to silently mix a post-hoc subgroup into primary efficacy prose without tripping a deterministic flag.</li>
</ol>
<p>Even if a sponsor has not yet migrated every legacy study to full CDISC ARS output packages, adopting an intermediate structured JSON table-cell export from SAS or R alongside RTF generation delivers the same deterministic traceability bridge without waiting for an enterprise platform overhaul.</p>

<h2>Practitioner artifact 1: TFL-to-CSR reconciliation checklist</h2>
<p>Medical writers, statistical programmers, and QC reviewers can apply this checklist to every CSR draft before moving text out of <code>UNVERIFIED_DRAFT</code> into controlled review:</p>
<ul>
  <li>Section 2 Synopsis stand-alone completeness: Confirm that disposition, primary and key secondary efficacy results (point estimates and confidence intervals, not text or p-values alone), and summary safety counts appear directly in the Synopsis with zero internal cross-references to CSR body sections, tables, or appendices.</li>
  <li>Population denominator alignment: Verify that every percentage and subject count in Sections 2, 10, 11, and 12 explicitly names its analysis set (such as <code>FAS</code>, <code>SAF</code>, or <code>PPS</code>) and matches the locked <code>N</code> header of the referenced Section 14 table, with numerator divided by denominator recomputed at locked display precision.</li>
  <li>Rounding and confidence interval bounds: Confirm that every point estimate, standard deviation, median, and confidence bound matches the locked Section 14 display to the exact decimal place, with zero silent re-rounding across the Synopsis and body sections.</li>
  <li>Death deduplication across Sections 12.3.1.1 and 12.3.1.2: Verify via subject-ID set intersection that fatal serious adverse events listed in Section 12.3.1.1 are excluded from Section 12.3.1.2 ("other serious adverse events") so total serious event counts never double-count deaths.</li>
  <li>Section 12.2.2 versus Section 14.3.1 adverse event separation: Confirm that in-text Section 12.2.2 common adverse event tables state their exact frequency threshold, link cleanly to complete Section 14.3.1 safety displays without silently blending rows, and include an overall adverse event display whenever subgroup adverse event tables appear.</li>
  <li>Section 13 no-new-results rule: Verify that every statistic, subgroup count, or p-value discussed in Section 13 Discussion already appears in Section 11 or Section 12, and that Section 13 focuses on clinical interpretation and inconsistencies rather than introducing new analyses.</li>
  <li>Estimand framing and post-unblinding disclosure: Confirm that Section 11 centers interpretation on the pre-specified main estimator supported by sensitivity analyses, reports intercurrent event counts and timings, explicitly labels any post-hoc subgroup or exploratory analysis, and discloses all post-unblinding SAP deviations or late data changes in Section 9.8 and relevant results subsections.</li>
</ul>

<h2>Practitioner artifact 2: Stage 8 CSR approval boundary table</h2>
<p>Clear role accountability keeps a bounded AI drafting tool from drifting into unapproved decision-making. Map each Stage 8 CSR artifact decision to its accountable human owner and enforce what the model may never approve:</p>

<table>
  <thead>
    <tr>
      <th>CSR artifact or decision</th>
      <th>Accountable human role</th>
      <th>Permitted bounded AI assist</th>
      <th>What the model may never approve or execute</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>TFL cell extraction and numeric parity sign-off</td>
      <td>Statistical programming QC lead and medical writing QC reviewer</td>
      <td>Flag candidate cross-section text inconsistencies in <code>UNVERIFIED_DRAFT</code> with explicit table, row, column, and population pointers.</td>
      <td>Never certify numeric parity, never override a deterministic mismatch, and never edit locked Section 14 TFL values.</td>
    </tr>
    <tr>
      <td>ICH E3 section structure and stand-alone Synopsis drafting</td>
      <td>Lead medical writer</td>
      <td>Generate read-only structural draft paragraphs inside <code>UNVERIFIED_DRAFT</code> from locked TFL cell packets and ICH E3 shells.</td>
      <td>Never promote staging prose into the controlled EDMS manuscript or sign off on Synopsis stand-alone completeness.</td>
    </tr>
    <tr>
      <td>Estimand framing, statistical accuracy, and post-unblinding disclosures</td>
      <td>Responsible biostatistician (listed in Appendix 16.1.4)</td>
      <td>Highlight unreferenced analysis IDs or missing intercurrent event mentions for human review.</td>
      <td>Never classify an analysis as pre-specified versus post-hoc, never approve statistical wording, and never authorize post-unblinding disclosures.</td>
    </tr>
    <tr>
      <td>Clinical safety interpretation and benefit-risk conclusions</td>
      <td>Clinical or medical lead and coordinating investigator signatory (Appendix 16.1.5 and Annex II)</td>
      <td>Assemble read-only pointers linking safety summary statements to locked Section 14.3 displays and Appendix 16.2 listings.</td>
      <td>Never author unreviewed benefit-risk conclusions, never adjudicate causality or clinical significance, and never sign Annex II attestation.</td>
    </tr>
    <tr>
      <td>SOP adherence, traceability verification, and eTMF archival release</td>
      <td>Quality or validation lead</td>
      <td>None. Deterministic scripts emit manifest hashes and reconciliation logs directly into the QC evidence bundle.</td>
      <td>Never approve validation readiness, never waive SOP deviations, and never release the CSR package into eTMF submission archives.</td>
    </tr>
  </tbody>
</table>

<h2>Practitioner artifact 3: unexecuted shadow-pilot design</h2>
<p>Before permitting any AI-assisted CSR drafting on a live regulatory submission, quality and medical writing teams should run a controlled shadow pilot on completed historical or fully synthetic locked study packages. The pilot design below is explicitly unexecuted and carries zero reported outcomes.</p>
<ul>
  <li>Comparator baseline: Measure the bounded AI staging workflow (deterministic TFL cell extraction plus read-only model drafting into <code>UNVERIFIED_DRAFT</code> plus deterministic reconciliation plus independent human QC) directly against the current non-AI baseline (manual medical writer drafting from validated Section 14 TFLs plus independent manual QC verification). Both arms work from the exact same locked ADaM, SAP, and TFL manifest hashes, and reviewers remain blinded to which draft sections came from the shadow pipeline during defect scoring.</li>
  <li>Error taxonomy: Classify every defect caught during blinded QC into six mutually exclusive categories: (1) numeric mismatch (wrong count, percentage, point estimate, or confidence interval rounding delta), (2) denominator swap (wrong analysis population <code>N</code> cited for a statistic), (3) death or AE double-count (overlap between Sections 12.3.1.1 and 12.3.1.2 or conflation of Section 12.2.2 and Section 14.3.1 tables), (4) estimand status blur (omitted intercurrent events or post-hoc subgroup presented as pre-specified), (5) internal synopsis cross-reference (Section 2 pointing to body sections or tables instead of standing alone), and (6) unsupported interpretation (clinical benefit-risk or causality claim lacking a locked TFL or listing pointer).</li>
  <li>Stop and redesign criteria: Halt the pilot and redesign the architecture if any single critical defect (numeric mismatch, denominator swap, or death double-count) escapes the deterministic reconciliation gate into human review undetected, if the combined human-AI team exhibits a higher post-QC defect rate than the manual baseline across any of the six taxonomy classes, if reviewers show automation bias by missing seeded synthetic errors at a higher rate than in the manual comparator, or if total medical writer plus biostatistician reconciliation time exceeds the manual baseline because verifying AI pointers costs more effort than drafting cleanly from locked templates.</li>
</ul>
<p>If the pilot trips any stop criterion, the fallback is already built into Layer 2 and Layer 5: disable the staging drafting helper, keep the deterministic TFL-to-text numeric extractor as a standalone QC check over human-written drafts, and continue manual medical writing with independent human verification. Even without generative prose, deterministic cell extraction and CDISC ARS provenance eliminate the most expensive copy-paste errors in Stage 8 closeout.</p>
`,
};
