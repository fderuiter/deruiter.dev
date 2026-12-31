import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-87",
  slug: "stage-8-csr-drafting-and-tfl-to-text-traceability",
  title:
    "Deterministic TFL-to-Text Traceability and Bounded AI Drafting in Stage 8 Clinical Study Reports",
  dek: "Why Stage 8 Clinical Study Report drafting requires deterministic table-cell extraction, explicit denominator and rounding checks, and CDISC ARS metadata before a read-only language model writes a single staging sentence.",
  pillar: "clinical-data-engineering",
  tags: "clinical-data-engineering, clinical-study-report, csr, tfl, traceability, ich-e3, ich-e9, ich-e6, cdisc-ars, ai-governance",
  published: true,
  reading_time_minutes: 20,
  hero_image_url: null,
  created_at: new Date("2026-12-25T17:50:00.000Z"),
  updated_at: new Date("2026-12-31T14:55:00.000Z"),
  body: `
<p>All trial identifiers, patient counts, analysis tables, and clinical results in this article, including synthetic Phase 3 oncology study SYN-ONC-304, are fictional. This post makes no compliance claims about this site or any software tool, and the shadow-mode pilot specified near the end is an unexecuted proposal with no reported results.</p>

<p>In Stage 8 Clinical Study Report (CSR) drafting, every numeric transfer, population denominator match, rounding boundary, subject-identifier deduplication check, and pre-specified versus post-hoc status tag belongs inside deterministic extraction and reconciliation software. Any language model should stay confined to read-only section drafting or cross-section consistency suggestions written exclusively to an unverified draft staging queue, where every numeric token carries an explicit TFL table identifier, row label, column label, and analysis population pointer. Narrative fidelity, statistical accuracy, benefit-risk interpretation, and formal CSR approval stay strictly with authenticated human roles in the electronic Trial Master File (eTMF) or Electronic Document Management System (EDMS), with immediate fallback to manual TFL-to-text quality control whenever automated extraction or pointer checks fail.</p>

<p>Earlier posts in this clinical AI series mapped deterministic boundaries up to the door of the CSR, then stopped outside the report body. <a href="/blog/stage-8-database-lock-readiness-boundaries-and-pilot">Stage 8 database lock readiness</a> covered pre-unblinding lock gates, investigator signatures, and audit-trail triage before treatment codes are released. <a href="/blog/stage-7-sdtm-adam-define-xml-traceability-ai-boundaries">Stage 7 SDTM, ADaM, and Define-XML traceability</a> covered dataset lineage and reviewer guide narratives for submission tables. <a href="/blog/ai-safety-narrative-architecture-and-verification-boundaries">SAE safety narrative drafting</a> focused on single-participant clinical stories built from locked patient profiles. None of those three guides addressed aggregate CSR body drafting: moving numbers, population denominators, estimand framing, and safety summaries from locked Section 14 Tables, Figures, and Listings (TFLs) into CSR Sections 2, 10, 11, 12, and 13 without numeric drift.</p>

<p>Anyone who has sat through a CSR quality control (QC) cycle recognizes where this stage breaks down. Statistical programming locks ADaM datasets and generates hundreds of RTF or PDF tables and listings. Medical writers then transcribe point estimates, confidence intervals, disposition counts, and adverse event rates across a stand-alone Synopsis, efficacy subsections, safety summaries, and discussion text. Late table reruns happen regularly after a minor footnote fix or sensitivity check. Under submission deadlines, teams ask whether a language model can draft CSR prose directly from Section 14 outputs or cross-check numbers across sections.</p>

<h2>Separating primary regulatory and standard sources by authority and scope</h2>

<p>CSR drafting SOPs lose precision when teams collapse harmonized international guidelines, draft regulatory guidance, regional reflection papers, voluntary data standards, and internal engineering controls into one flat list. Separating each primary source by legal status, jurisdiction, and operational scope clarifies what regulators expect and what remains an engineering design choice:</p>

<ul>
  <li>ICH E3 Structure and Content of Clinical Study Reports (<a href="https://database.ich.org/sites/default/files/E3_Guideline.pdf">ICH E3 PDF</a>, harmonized nonbinding guideline across ICH regions) establishes the core CSR section architecture and numeric discipline. Every analysis, table, and figure must identify its patient set, and estimated or derived values must be conspicuously flagged with their underlying assumptions. Supportive displays belong in Section 14 and individual patient listings belong in Appendix 16.2. Section 2 Synopsis must include numerical data illustrating results rather than text or p-values alone. Sections 9.8, 10.1, 11.1, and 11.4 require distinguishing protocol-planned analyses from amendments or post-unblinding additions, reporting point estimates alongside confidence intervals, and avoiding subgroup analyses used to salvage non-supportive studies. Section 12 separates brief safety narratives and in-text common adverse event summaries from complete Section 14.3.1 displays, while Section 13 Discussion addresses inconsistencies without repeating or introducing new results. Report authors, including responsible biostatisticians, are listed in Appendix 16.1.4, and signatory attestation confirming accurate description of conduct and results sits in Appendix 16.1.5 and Annex II.</li>
  <li>ICH E3 Questions and Answers (<a href="https://database.ich.org/sites/default/files/E3_Q%26As_R1_Q%26As.pdf">ICH E3 Q&amp;As PDF</a>, harmonized nonbinding Q&amp;A across ICH regions) clarifies high-friction drafting rules that automated tools frequently violate. The CSR Synopsis is a stand-alone Common Technical Document (CTD) element that requires complete disposition, efficacy, and safety numbers with zero internal cross-references to body sections or tables. Deaths must not be double-counted across Section 12.3.1.1 (listing of deaths) and Section 12.3.1.2 (other serious adverse events). Whenever a CSR presents subgroup adverse event tables, it must provide an accompanying overall adverse event display, and Section 12.2.2 in-text tables remain distinct from Section 14.3.1 detailed safety displays.</li>
  <li>ICH E9 Addendum on Estimands and Sensitivity Analysis (<a href="https://database.ich.org/sites/default/files/E9-R1_Step4_Guideline_2019_1203.pdf">ICH E9 PDF</a>, harmonized nonbinding guideline across ICH regions) expects CSR text to center clinical interpretation on the pre-specified main estimator confirmed by sensitivity analyses. Main, sensitivity, and supplementary analyses must be reported systematically with clear labeling of whether each analysis was pre-specified, added while blinded, or added post-hoc, accompanied by counts and timings of intercurrent events.</li>
  <li>ICH E6 Good Clinical Practice (<a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH E6 PDF</a>, harmonized nonbinding GCP guideline across ICH regions) expects sponsors to apply documented quality control to statistical programming and CSR outputs, maintain traceability of data transformations and outputs to dated and protected programs, disclose post-unblinding deviations in the CSR, reconcile data transfers between computerized systems, and preserve version-controlled essential records with author, reviewer, and approver attribution.</li>
  <li>US FDA January 2025 Draft AI Guidance (<a href="https://www.fda.gov/regulatory-information/search-fda-guidance-documents/considerations-use-artificial-intelligence-support-regulatory-decision-making-drug-and-biological">FDA guidance page</a> and <a href="https://www.fda.gov/media/184830/download">PDF</a>, explicitly marked Draft and Not for Implementation, nonbinding US guidance scoped to drugs and biologics rather than medical devices) clarifies that submission-drafting AI falls outside the guidance scope only when it does not affect patient safety, drug quality, or clinical study result reliability. Because a CSR drafting error can alter how clinical study results are presented to reviewers, model risk depends on model influence and decision consequence, and human-in-the-loop workflows require evaluating the combined human-AI team rather than the model in isolation.</li>
  <li>EMA September 2024 AI Reflection Paper (Reflection paper on the use of Artificial Intelligence in the medicinal product lifecycle, EMA/CHMP/CVMP/83833/2023, nonbinding EU guidance) emphasizes that sponsors retain full GxP accountability, that analysis pipelines must be frozen and documented in the Statistical Analysis Plan (SAP) before database lock and unblinding, and that generative language models used to draft or edit regulatory documents require close human supervision and quality review to verify factual and syntactic accuracy before submission.</li>
  <li>CDISC Analysis Results Standard (<a href="https://www.cdisc.org/standards/foundational/analysis-results-standard">CDISC ARS overview</a>, voluntary industry standard) provides a machine-readable Logical Data Model and User Guide designed to make clinical trial analysis results reproducible and traceable from protocol and SAP specifications through ADaM datasets to TFL displays and written reports.</li>
  <li>Author engineering recommendations cover the five-layer Stage 8 CSR workflow boundary, the unverified draft staging queue with mandatory cell pointers, the deterministic extraction and reconciliation checks, the reconciliation checklist, the approval boundary matrix, and the unexecuted shadow-pilot design below. These are practical engineering recommendations rather than regulatory mandates.</li>
</ul>

<p>Keeping these layers distinct prevents audit confusion. ICH E3, ICH E3 Q&amp;As, ICH E9, and ICH E6 establish what the CSR must contain and how sponsors document statistical QC and attribution. FDA draft guidance and the EMA reflection paper frame risk-based human supervision of AI-assisted regulatory drafting. CDISC ARS and the deterministic extraction architecture below are engineering mechanisms to execute that verification cleanly.</p>

<h2>Five-layer Stage 8 CSR workflow boundary</h2>

<p>Most CSR drafting errors occur when teams hand raw PDF tables directly to a general-purpose writing assistant and let it paste fluent prose straight into a working manuscript. A disciplined Stage 8 workflow separates the pipeline into five explicit layers so medical writers, biostatisticians, clinical data managers, and quality or validation leads share one verifiable contract:</p>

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
      <td>Locked ADaM datasets, validated Section 14 TFLs and Appendix 16.2 listings, finalized SAP and protocol amendments, ICH E3 template shells, and optional CDISC ARS machine-readable analysis metadata, all pinned to cryptographic SHA-256 manifest digests.</td>
      <td>Biostatistics, statistical programming, and clinical data management lock and hash all source packages prior to CSR drafting.</td>
    </tr>
    <tr>
      <td>2. Non-AI baseline</td>
      <td>Documented statistical programming QC of TFL outputs traceable to dated, protected programs, manual medical writer drafting from validated TFLs, and independent manual QC verification of every in-text number against Section 14 tables.</td>
      <td>Statistical programming QC lead and medical writing QC reviewer maintain the baseline production path that operates without any language model.</td>
    </tr>
    <tr>
      <td>3. Bounded AI draft output</td>
      <td>Read-only model-assisted section drafting or cross-section consistency suggestions written strictly to an unverified draft staging queue. Every numeric value must carry an explicit TFL table identifier, row label, column label, and analysis population pointer, and pass deterministic cell-to-token reconciliation before human review.</td>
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

<p>Notice how authority flows in one direction. Automated extraction and bounded model suggestions can surface candidate prose or flag suspected cross-section drift, yet no staging draft can enter the controlled manuscript until deterministic numeric reconciliation passes and named human reviewers accept the text. Before piloting any model-assisted drafting step, document its exact scope and non-authoritative boundary using the <a href="/clinical/ai-governance#context-of-use-template">context-of-use template on the clinical AI governance page</a>.</p>

<h2>Worked synthetic example: three AI drafting failures in SYN-ONC-304</h2>

<p>General principles sound reasonable until a Phase 3 CSR hits its first draft review. Consider a fictional Phase 3 randomized oncology trial, SYN-ONC-304, comparing an investigational kinase inhibitor (Arm A) against standard-of-care chemotherapy (Arm B) for confirmed Objective Response Rate (ORR) by blinded independent central review. The locked database contains 252 randomized and treated subjects in the Safety Set (SAF, N = 252: 126 in Arm A, 126 in Arm B) and 248 subjects in the Full Analysis Set (FAS, N = 248: 124 in Arm A, 124 in Arm B) because 4 randomized subjects lacked measurable baseline target lesions per central review, a pre-specified exclusion in the finalized SAP.</p>

<p>Suppose a read-only drafting assistant ingests the locked Section 14 TFL bundle and writes candidate prose for Section 2 Synopsis, Section 11 Efficacy Evaluation, Section 12 Safety Evaluation, and Section 13 Discussion into the unverified draft staging queue. Every paragraph reads crisply and looks ready for review. When deterministic TFL-to-text extraction and the reviewer checklist run against the staging draft, three concrete failures surface immediately.</p>

<h3>Failure 1: silent rounding drift and denominator mismatch</h3>

<p>Locked Table 14.2.1 (Primary Efficacy Endpoint, Full Analysis Set, N = 248) reports an ORR in Arm A of 54 out of 124 (43.5%) with an exact Clopper-Pearson 95% confidence interval of 34.65% to 52.73%, displayed in the table shell to one decimal place as 43.5% (95% CI: 34.7%, 52.7%). In the staging draft for Section 2 Synopsis and Section 11.4.1, the model pulls the Safety Set arm total from Table 14.1.1 and writes: "In Arm A, 54 of 126 subjects (43.5%, 95% CI: 34.6% to 52.8%) achieved a confirmed objective response." Two errors hide inside one fluent sentence. First, the denominator silently switched from the FAS arm count (124) to the Safety Set arm count (126), making 54 divided by 126 mathematically equal to 42.9% while still quoting the FAS percentage 43.5%. Second, both confidence interval bounds drifted by 0.1 percentage points from the locked display (34.6% instead of 34.7%, and 52.8% instead of 52.7%).</p>

<p>A human skimming a 180-page draft often misses a 0.1-point rounding shift or a 124-versus-126 denominator swap. Deterministic TFL-to-text extraction catches both automatically because every numeric token in the staging draft must resolve to a locked cell pointer (table identifier, row label, column label, and analysis population) and satisfy exact string parity plus numerator-over-denominator recomputation against the locked display precision.</p>

<h3>Failure 2: death double-counting and safety table conflation</h3>

<p>In locked Appendix 16.2.7 and Table 14.3.1.2, SYN-ONC-304 records 19 subjects with at least one serious adverse event (SAE) in Arm A, including 3 subjects whose SAE had a fatal outcome (subjects SYN-ONC-304-0118, SYN-ONC-304-0204, and SYN-ONC-304-0239). Under ICH E3 Q&amp;As, Section 12.3.1.1 lists deaths and Section 12.3.1.2 lists other serious adverse events without double-counting fatal SAEs in both counts. In the staging draft, the model summarizes Section 12.3.1.1 as "3 deaths occurred in Arm A" and Section 12.3.1.2 as "19 other serious adverse events occurred in Arm A," double-counting all 3 fatal cases as "other" SAEs when the true mutually exclusive count is 16 other non-fatal SAE subjects. In the same safety section, the model merges the Section 12.2.2 in-text table of common treatment-emergent adverse events (incidence at least 10%) with low-frequency hepatotoxicity rows pulled from Table 14.3.1.1 without preserving the Section 12.2.2 threshold or linking the full Section 14.3.1 display.</p>

<p>Deterministic subject-identifier set-intersection checks against the locked ADAE dataset and Table 14.3.1.2 flag the exact overlap immediately because the intersection of Section 12.3.1.1 subjects and Section 12.3.1.2 subjects contains those 3 overlapping identifiers. Pairing that set check with the reconciliation checklist rule separating Section 12.2.2 common AE tables from Section 14.3.1 detailed tables stops the draft before it reaches clinical review.</p>

<h3>Failure 3: blurring pre-specified estimand status with post-hoc subgroups</h3>

<p>In SYN-ONC-304, the finalized SAP defined one primary estimand (treatment policy strategy for subsequent anticancer therapy, composite strategy for death before response assessment) and six pre-specified baseline subgroups. After unblinding, the clinical team ran an exploratory post-hoc subgroup analysis in patients with baseline ECOG performance status 0 and prior immunotherapy (n = 38 in Arm A, ORR 63.2%). In the staging draft for Section 11.4 and Section 13 Discussion, the model places that post-hoc subgroup result right beside the primary FAS estimator as headline evidence of strong efficacy, omits the 11 intercurrent events (7 early subsequent therapies, 4 deaths before first scan) expected under ICH E9, and introduces a new unreferenced p-value (p = 0.008) inside Section 13 Discussion that never appeared in Section 11.</p>

<p>Deterministic SAP-to-section metadata tagging catches the missing analysis classification immediately because every analysis identifier referenced in CSR prose must carry its locked status (pre-specified main, pre-specified sensitivity, blinded addition, or post-hoc exploratory) and any Section 13 numeric citation must already exist in Section 11 or Section 12. The responsible biostatistician then reviews the flagged text to verify estimand framing, intercurrent event counts, and post-unblinding disclosure.</p>

<h3>Deterministic reconciliation receipt for SYN-ONC-304</h3>

<p>Before a medical writer or biostatistician spends time editing prose, a deterministic reconciliation gate emits a structured receipt anchored to the SHA-256 manifest digest of the locked TFL bundle, blocking promotion out of the unverified draft queue until every finding is resolved:</p>

<table>
  <thead>
    <tr>
      <th>Finding ID</th>
      <th>CSR sections</th>
      <th>Error class and source pointer</th>
      <th>Locked TFL truth vs draft discrepancy</th>
      <th>Deterministic gate action</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>REC-001</td>
      <td>Section 2 Synopsis and Section 11.4.1</td>
      <td>Denominator swap and rounding drift (Table 14.2.1, FAS, Confirmed Objective Response CR + PR, Arm A N = 124)</td>
      <td>Locked cell reads 54/124 (43.5%), 95% CI (34.7%, 52.7%). Draft prose reads 54/126 (43.5%), 95% CI (34.6%, 52.8%).</td>
      <td>Halt promotion and re-extract values from the locked FAS table cell.</td>
    </tr>
    <tr>
      <td>REC-002</td>
      <td>Sections 12.3.1.1 and 12.3.1.2</td>
      <td>Death double-count and AE table conflation (Table 14.3.1.2, SAF, Arm A N = 126)</td>
      <td>Three fatal SAE subjects (SYN-ONC-304-0118, 0204, 0239) appear in both subsections. Mutually exclusive counts are 3 deaths and 16 other non-fatal SAEs.</td>
      <td>Halt promotion, deduplicate safety subsections, and enforce Section 12.2.2 threshold separation.</td>
    </tr>
    <tr>
      <td>REC-003</td>
      <td>Section 11.4 and Section 13 Discussion</td>
      <td>Estimand status blur and new Section 13 result (Analysis ANL-SUB-POSTHOC-04, SAP status post-hoc exploratory)</td>
      <td>Draft omits 11 intercurrent events, frames a post-hoc subgroup beside the primary estimator, and introduces an unmatched token (p = 0.008) in Section 13.</td>
      <td>Block promotion and route to the responsible biostatistician for estimand framing and disclosure review.</td>
    </tr>
  </tbody>
</table>

<p>Every entry in that receipt is deterministic. None of the three detections requires asking a second language model whether the first language model "sounds accurate." Either the denominator matches the locked population cell or it fails. Either the subject-identifier sets for Sections 12.3.1.1 and 12.3.1.2 are disjoint or they fail. Either an analysis identifier is tagged pre-specified in the SAP metadata or it is flagged for explicit post-hoc labeling.</p>

<h2>How CDISC ARS replaces fragile PDF and RTF scraping</h2>

<p>Most teams trying to automate TFL-to-CSR reconciliation hit the same engineering wall first: traditional Section 14 outputs are formatted for human reading in RTF or PDF, rather than machine consumption. Scraping numbers out of multi-page RTF tables breaks whenever a column wraps onto two lines, a superscript footnote symbol attaches to a percentage, a pooled row shifts indentation, or statistical programming updates a table shell layout during a late rerun. Regular-expression parsers built over formatted PDF text are brittle, and feeding raw PDF page dumps into a language model invites the exact denominator swaps and rounding errors shown above.</p>

<p>The <a href="https://www.cdisc.org/standards/foundational/analysis-results-standard">CDISC Analysis Results Standard (CDISC ARS)</a> addresses this structural gap at the data layer. Instead of treating TFLs as flat visual documents, CDISC ARS defines a machine-readable Logical Data Model linking protocol objectives, SAP analysis specifications, analysis sets, ADaM dataset selection criteria, statistical operations, and structured output values into one explicit graph. Just as deterministic dataset pipelines like <a href="/study-data">Study Data Pipeline</a> keep schema metadata and tabular outputs synchronized, CDISC ARS lets statistical programming emit structured analysis results alongside rendered Section 14 displays from the same locked ADaM datasets.</p>

<p>When a CSR drafting pipeline reads from CDISC ARS metadata rather than scraped PDFs, three practical controls become straightforward:</p>

<ol>
  <li>Exact cell provenance binds every numeric value in a CSR staging draft to a structured analysis identifier, output display identifier, analysis set denominator, and exact operation result rather than an approximate text span on page 14 of an RTF file.</li>
  <li>Explicit display precision and rounding rules separate the unrounded numeric estimate from its formatted display rule, so deterministic checks can verify that Section 2 Synopsis and Section 11 prose apply the exact same rounding rule as Table 14.2.1.</li>
  <li>Built-in analysis status and estimand linkage carry machine-readable classification tags directly from the SAP specification for pre-specified main estimators, sensitivity analyses, and post-hoc exploratory runs, making it impossible for a drafting helper to silently mix a post-hoc subgroup into primary efficacy prose without tripping a deterministic flag.</li>
</ol>

<p>Even if a sponsor has not yet migrated every legacy study to full CDISC ARS output packages, adopting an intermediate structured table-cell export from SAS or R alongside RTF generation delivers the same deterministic traceability bridge without waiting for an enterprise platform overhaul.</p>

<h2>Practitioner artifact 1: TFL-to-CSR reconciliation checklist</h2>

<p>Medical writers, statistical programmers, and QC reviewers can apply this checklist to every CSR draft before moving text out of the unverified draft queue into controlled review:</p>

<ul>
  <li>Confirm Section 2 Synopsis stand-alone completeness so disposition, primary and key secondary efficacy results (point estimates and confidence intervals, rather than text or p-values alone), and summary safety counts appear directly in the Synopsis with zero internal cross-references to CSR body sections, tables, or appendices.</li>
  <li>Verify population denominator alignment so every percentage and subject count in Sections 2, 10, 11, and 12 explicitly names its analysis set (such as FAS, SAF, or PPS) and matches the locked N header of the referenced Section 14 table, with numerator divided by denominator recomputed at locked display precision.</li>
  <li>Verify rounding and confidence interval bounds so every point estimate, standard deviation, median, and confidence bound matches the locked Section 14 display to the exact decimal place, with zero silent re-rounding across the Synopsis and body sections.</li>
  <li>Confirm death deduplication across Sections 12.3.1.1 and 12.3.1.2 via subject-identifier set intersection so fatal serious adverse events listed in Section 12.3.1.1 are excluded from Section 12.3.1.2 ("other serious adverse events") and total serious event counts never double-count deaths.</li>
  <li>Verify Section 12.2.2 versus Section 14.3.1 adverse event separation so in-text Section 12.2.2 common adverse event tables state their exact frequency threshold, link cleanly to complete Section 14.3.1 safety displays without silently blending rows, and include an overall adverse event display whenever subgroup adverse event tables appear.</li>
  <li>Enforce the Section 13 no-new-results rule so every statistic, subgroup count, or p-value discussed in Section 13 Discussion already appears in Section 11 or Section 12, keeping Section 13 focused on clinical interpretation and inconsistencies.</li>
  <li>Verify estimand framing and post-unblinding disclosure so Section 11 centers interpretation on the pre-specified main estimator supported by sensitivity analyses, reports intercurrent event counts and timings, explicitly labels any post-hoc subgroup or exploratory analysis, and discloses all post-unblinding SAP deviations or late data changes in Section 9.8 and relevant results subsections.</li>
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
      <td>Flag candidate cross-section text inconsistencies in the unverified draft queue with explicit table, row, column, and population pointers.</td>
      <td>Never certify numeric parity, never override a deterministic mismatch, and never edit locked Section 14 TFL values.</td>
    </tr>
    <tr>
      <td>ICH E3 section structure and stand-alone Synopsis drafting</td>
      <td>Lead medical writer</td>
      <td>Generate read-only structural draft paragraphs inside the unverified draft queue from locked TFL cell packets and ICH E3 shells.</td>
      <td>Never promote staging prose into the controlled EDMS manuscript or sign off on Synopsis stand-alone completeness.</td>
    </tr>
    <tr>
      <td>Estimand framing, statistical accuracy, and post-unblinding disclosures</td>
      <td>Responsible biostatistician (listed in Appendix 16.1.4)</td>
      <td>Highlight unreferenced analysis identifiers or missing intercurrent event mentions for human review.</td>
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
      <td>None. Deterministic reconciliation tools emit manifest hashes and reconciliation logs directly into the QC evidence bundle.</td>
      <td>Never approve validation readiness, never waive SOP deviations, and never release the CSR package into eTMF submission archives.</td>
    </tr>
  </tbody>
</table>

<h2>Practitioner artifact 3: unexecuted shadow-pilot design</h2>

<p>Before permitting any AI-assisted CSR drafting on a live regulatory submission, quality and medical writing teams should run a controlled shadow pilot on completed historical or fully synthetic locked study packages. The pilot design below is explicitly unexecuted and carries zero reported outcomes.</p>

<ul>
  <li>Set the comparator baseline by measuring the bounded AI staging workflow (deterministic TFL cell extraction plus read-only model drafting into the unverified draft queue plus deterministic reconciliation plus independent human QC) directly against the current non-AI baseline (manual medical writer drafting from validated Section 14 TFLs plus independent manual QC verification). Both arms work from the exact same locked ADaM, SAP, and TFL manifest hashes, and reviewers remain blinded to which draft sections came from the shadow pipeline during defect scoring.</li>
  <li>Classify every defect caught during blinded QC into six mutually exclusive error categories: (1) numeric mismatch (wrong count, percentage, point estimate, or confidence interval rounding delta), (2) denominator swap (wrong analysis population N cited for a statistic), (3) death or AE double-count (overlap between Sections 12.3.1.1 and 12.3.1.2 or conflation of Section 12.2.2 and Section 14.3.1 tables), (4) estimand status blur (omitted intercurrent events or post-hoc subgroup presented as pre-specified), (5) internal synopsis cross-reference (Section 2 pointing to body sections or tables instead of standing alone), and (6) unsupported interpretation (clinical benefit-risk or causality claim lacking a locked TFL or listing pointer).</li>
  <li>Enforce strict stop and redesign criteria that halt the pilot immediately if any single critical defect (numeric mismatch, denominator swap, or death double-count) escapes the deterministic reconciliation gate into human review undetected, if the combined human-AI team exhibits a higher post-QC defect rate than the manual baseline across any of the six taxonomy classes, if reviewers show automation bias by missing seeded synthetic errors at a higher rate than in the manual comparator, or if total medical writer plus biostatistician reconciliation time exceeds the manual baseline because verifying AI pointers costs more effort than drafting cleanly from locked templates.</li>
</ul>

<p>If the pilot trips any stop criterion, the fallback is already built into Layer 2 and Layer 5: disable the staging drafting helper, keep the deterministic TFL-to-text numeric extractor as a standalone QC check over human-written drafts, and continue manual medical writing with independent human verification. Even without generative prose, deterministic cell extraction and CDISC ARS provenance eliminate the most expensive copy-paste errors in Stage 8 closeout.</p>
`,
};
