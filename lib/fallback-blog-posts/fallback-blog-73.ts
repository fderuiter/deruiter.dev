import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-73",
  slug: "external-lab-reconciliation-dta-loinc-ai-boundaries",
  title:
    "Separating Deterministic DTA Checks from AI Triage in External Lab Reconciliation",
  dek: "Why programmatic Data Transfer Agreement schema checks, UTC key joins, UCUM unit rules, and unmodified LOINC pass-through must govern central lab feeds, while read-only AI stays limited to comment clustering and draft queries.",
  pillar: "clinical-data-engineering",
  tags: "clinical-data-engineering, clinical-data-management, external-lab-reconciliation, dta, loinc, ucum, cdisc-sdtm, ich-e6, 21-cfr-part-11, ai-governance",
  published: true,
  reading_time_minutes: 21,
  hero_image_url: null,
  created_at: new Date("2026-12-22T01:20:00.000Z"),
  updated_at: new Date("2026-12-31T05:15:00.000Z"),
  body: `
<p>All worked examples in this post, including synthetic participant SYN-308-042, are fictional. This post makes no compliance claims about this site or any tool, and the shadow-mode pilot described below is an unexecuted proposal with no reported results.</p>

<p>My engineering position for external laboratory reconciliation is direct. Keep every Data Transfer Agreement and Data Transfer Specification (DTA and DTS) schema check, SHA-256 manifest checksum, UTC timestamp parse, exact composite key join on subject identifier plus accession and visit metadata, UCUM unit grammar check, LB SI versus LC conventional row parity check, and unmodified LOINC pass-through check inside deterministic software. Restrict any AI assistance to read-only free-text comment clustering, unverified draft query wording, and queue prioritization behind a single default-off feature flag. Keep sole approval authority for record relinking, DTA amendments, formal query issuance, and vendor data reloads with human clinical data managers inside controlled systems.</p>

<p>Two earlier posts in this clinical AI series touched central laboratory data only from downstream milestones: <a href="/blog/stage-7-sdtm-adam-define-xml-traceability-ai-boundaries">Stage 7 SDTM, ADaM, and Define-XML traceability</a> looked at keeping laboratory analysis datasets aligned with submission documentation, and <a href="/blog/stage-8-database-lock-readiness-boundaries-and-pilot">Stage 8 database lock readiness</a> treated signed external vendor reconciliation certificates as a binary closeout precondition. Neither post walked through the messy operational work that produces those clean laboratory tables in the first place: reconciling non-CRF central laboratory and specialty vendor transfers against EDC specimen-collection logs under a DTA.</p>

<p>In most Phase 2 and Phase 3 trials, external laboratory transfers generate more rows than every CRF form combined. Every scheduled and unscheduled blood draw creates a split record across two independent systems. The site records kit barcode, collection date and time, and visit name on an EDC specimen log, while the central laboratory (and often secondary specialty or local laboratories) sends periodic SFTP transfers containing accession numbers, analyte results, reference ranges, LOINC codes, units, and free-text technician comments. When those two feeds disagree on a subject identifier, a visit window, a unit string, or a missing LOINC code, clinical data managers spend days chasing discrepancies ahead of data cuts and database lock.</p>

<h2>Regulatory and standards authority without blurring scope</h2>

<p>Vendor pitches for AI laboratory reconciliation often blur binding US statutes, harmonized international guidelines, non-binding FDA technical specifications, voluntary industry standards, and internal engineering conventions into one vague regulatory claim. Separating each primary authority by legal status, jurisdiction, and scope keeps reconciliation procedures accurate:</p>

<ul>
  <li>Binding US predicate regulations and statute (21 CFR 11.10(e), 21 CFR 312.52, and Federal Food, Drug, and Cosmetic Act Section 704(a)(5), scoped to regulated US clinical investigations). Binding 21 CFR 11.10(e) governs computer-generated, time-stamped audit trails recording operator entries and actions that create, modify, or delete electronic records without obscuring previously recorded information. Binding 21 CFR 312.52 establishes that transferring trial obligations to a contract organization requires written specification and that any obligation not transferred remains with the sponsor. Statutory FD and C Act Section 704(a)(5) establishes FDA authority to inspect records at service providers and sites supporting covered clinical investigations.</li>
  <li>Harmonized non-binding ICH guidance (<a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH E6</a>, international consensus guideline adopted across ICH regions). ICH E6 Sections 3.6.4 and 3.6.6 through 3.6.9 address sponsor oversight of service providers and written agreements for transferred activities. Section 4.2.2(d) calls for unambiguous UTC timestamps for data entries and transfers. Section 4.2.5 calls for validated processes and data reconciliation during electronic data transfer to prevent data loss and unintended modifications. Section 4.2.6(b) addresses pre-analysis data finalization and database reconciliation under pre-specified procedures, and Sections 4.3.4(e) and 4.3.4(g) cover defining and performing fit-for-purpose validation of interfaces between computerized systems including third-party systems.</li>
  <li>Non-binding US FDA final guidance (<a href="https://www.fda.gov/media/166215/download">FDA Electronic Systems, Electronic Records, and Electronic Signatures Questions and Answers Guidance</a> and <a href="https://www.fda.gov/media/85183/download">FDA Electronic Source Data in Clinical Investigations Guidance</a>, both scoped to US clinical investigations and carrying non-binding recommendations while citing binding predicate regulations). The Electronic Systems Questions and Answers Guidance covers risk-based validation of data transfers and system interfaces without degrading traceability, authenticity, or integrity (Section III.B Q7), FDA inspection review of transfer integrity, IT service provider contracts, and electronic data flow diagrams (Section III.B Q8), audit trails capturing timestamps, user IDs, roles, and old and new values with explicit time zone or GMT specification under 21 CFR 11.10(e) (Section III.B Q12 and Q14), and written agreements with IT service providers alongside retained sponsor obligations under 21 CFR 312.52 (Section III.C Q17 through Q19). The Electronic Source Data Guidance recognizes automated central laboratory reporting systems as authorized data originators, identifies the service provider database as source, and emphasizes unalterable data element identifiers, audit-trail traceability under 21 CFR 11.10(e), and electronic data flow diagrams (Sections III.A.1 through III.A.4, IV, and Glossary).</li>
  <li>Non-binding US FDA technical specifications (<a href="https://www.fda.gov/media/153632/download">FDA Study Data Technical Conformance Guide</a>, scoped to US CBER and CDER drug and biologic electronic submissions rather than medical devices). Section 4.1.1.3 specifies submitting SI units in the LB domain and conventional units in the LC domain with matching row and column counts, preserving the original CTCAE grade when unit conversion rounding changes a grade, and including unscheduled and local laboratory results. Section 6.1.9 states that LOINC codes should be submitted in the LB LOINC column only when available from clinical laboratories as an unmodified pass-through alongside CDISC terminology, and left blank when unavailable.</li>
  <li>Industry standards and best practices (<a href="https://scdm.org/gcdmp/">SCDM Good Clinical Data Management Practices (GCDMP)</a>, <a href="https://www.cdisc.org/standards/foundational/sdtmig/sdtmig-v3-4">CDISC SDTM and SDTMIG</a>, LOINC, and <a href="https://ucum.org/ucum">UCUM</a>). The SCDM GCDMP External Data Transfers chapter frames industry best practices for transfer specifications, data exchanges, validation, and reconciliation. CDISC SDTMIG defines the LB domain structure with its LOINC Record Qualifier alongside FDA SI expectations and the optional LC conventional-unit domain. The UCUM specification defines a formal lexical grammar and semantics for unambiguous machine-to-machine electronic communication of measurement units.</li>
  <li>Practitioner engineering recommendations. The five-part workflow split, manifest hash verification pattern, deterministic reconciliation rule matrix, unverified draft isolation queue, single-flag fallback control, eight-item CDM checklist, and unexecuted shadow-mode pilot below are engineering recommendations built on top of those primary sources.</li>
</ul>

<p>Putting those layers side by side makes the boundary unmistakable. Transfer integrity, UTC time handling, audit-trail preservation, unmodified LOINC pass-through, and dual-unit parity are exact programmatic invariants. Free-text technician comment triage and draft query wording are language tasks that can tolerate bounded, read-only assistance only when deterministic checks already govern the underlying records.</p>

<h2>Five-part external lab reconciliation workflow</h2>

<p>External lab pipelines break when teams wire probabilistic matching or automated code inference into the ingestion layer before deterministic reconciliation runs. Structuring the workflow into five explicit stages keeps the non-AI baseline authoritative and isolates every model output inside a read-only triage queue.</p>

<table>
  <thead>
    <tr>
      <th>Workflow stage</th>
      <th>Scope and operational boundary</th>
      <th>Owner and authority</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>1. Controlled dual inputs</td>
      <td>Read-only extracts from two authoritative sources: EDC specimen-collection logs (site ID, subject identifier, kit barcode, planned or unscheduled visit metadata, UTC collection timestamp, and sample status) paired with central or specialty laboratory vendor transfers (manifest file, raw transfer payload, accession number, kit barcode, analyte code, numeric and character results, units, reference ranges, LOINC, and free-text lab comments).</td>
      <td>Clinical data management and the external laboratory vendor govern the file contract under the signed DTA and DTS. Raw vendor files are archived untouched before any transformation runs.</td>
    </tr>
    <tr>
      <td>2. Deterministic non-AI baseline</td>
      <td>Version-controlled reconciliation software executes DTA and DTS schema validation, SHA-256 manifest verification, strict UTC timestamp parsing, deterministic composite key matching on subject identifier plus accession or kit barcode and visit window rules, formal UCUM unit grammar validation, LB SI versus LC conventional row and column parity checks, dual-unit CTCAE grade preservation checks, and exact pass-through diffing of LOINC values against the raw vendor file. Emits a deterministic discrepancy listing with exact row pointers.</td>
      <td>Clinical data engineering and statistical programming own the deterministic ruleset and regression suite. This baseline runs end to end with zero AI calls and remains the system of record for discrepancy detection.</td>
    </tr>
    <tr>
      <td>3. Bounded read-only AI assistance</td>
      <td>Behind a single default-off feature flag, a read-only model inspects only already-flagged discrepancy rows and free-text lab comments (such as hemolysis notes, quantity-not-sufficient rejections, or redraw explanations), clusters recurring site or vendor operational patterns, prioritizes the CDM review queue, and drafts candidate site or vendor query text clearly tagged as unverified drafts with exact accession and row pointers. Zero write access to EDC, SDTM staging tables, LOINC columns, units, or visit links.</td>
      <td>Advisory triage helper only. Cannot resolve discrepancies, infer LOINC codes, convert units, relink visits, or dispatch queries.</td>
    </tr>
    <tr>
      <td>4. Human CDM review authority</td>
      <td>A clinical data manager inspects the deterministic discrepancy listing alongside any optional AI comment clusters and draft query text, verifies source EDC pages and raw vendor manifests, edits or discards draft wording, and decides whether a record requires a site query, a vendor query, a DTA clarification, or a formal vendor reload.</td>
      <td>Lead CDM and assigned study CDMs hold exclusive operational review and decision authority over reconciliation actions.</td>
    </tr>
    <tr>
      <td>5. Controlled record of decision</td>
      <td>Approved queries, subject or visit relinking resolutions, DTA specification amendments, vendor reload authorizations, and periodic reconciliation sign-off certificates are recorded with operator ID, role, reason for change, and UTC timestamp inside the validated EDC or reconciliation tracker and archived in the eTMF.</td>
      <td>Sponsor clinical data management and quality oversight own the controlled record of decision and inspection-ready electronic data flow documentation.</td>
    </tr>
  </tbody>
</table>

<p>This separation mirrors the deterministic architecture used elsewhere on this site. In <a href="/study-data">Study Data Pipeline (/study-data)</a>, SDTM domain builds and conformance checks execute in pure deterministic software without probabilistic calls, and in <a href="/crf">Case Report Form Studio (/crf)</a>, field definitions and edit contracts stay explicit and inspectable. External lab reconciliation deserves the same discipline: let deterministic software prove which rows match and which rows violate the DTA before any language model summarizes a single comment.</p>

<h2>Deterministic non-AI baseline and manifest contract</h2>

<p>A central laboratory transfer is an interface between two computerized systems, which ICH E6 Section 4.3.4 and FDA Electronic Systems Questions and Answers Guidance Section III.B Q7 expect teams to define and validate fit for purpose so transfers do not degrade traceability, authenticity, or integrity. In practice, that starts with a checksummed transfer manifest envelope (recording transfer ID, DTA version, source system, UTC receipt timestamp, payload filename, SHA-256 digest, declared versus observed row counts, and per-gate pass or quarantine results) and a strict deterministic pipeline that treats every ambiguity as a quarantined discrepancy rather than a guess.</p>

<p>Every deterministic gate in that pipeline maps directly to a recurring failure mode on real clinical studies:</p>

<table>
  <thead>
    <tr>
      <th>Deterministic check</th>
      <th>Exact programmatic rule</th>
      <th>Disposition on failure</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>DTA and DTS schema and SHA-256 manifest</td>
      <td>Compare file digest against the manifest SHA-256, verify exact column names, data types, character encoding, and non-null required keys against the signed DTA and DTS specification.</td>
      <td>Reject transfer batch before staging and trigger a deterministic vendor transmission alert for CDM review.</td>
    </tr>
    <tr>
      <td>UTC timestamp normalization</td>
      <td>Parse ISO 8601 collection and receipt timestamps with explicit time zone offset or UTC indicator per ICH E6 Section 4.2.2(d) and FDA Electronic Systems Q14. Reject naive local timestamps lacking time zone metadata.</td>
      <td>Quarantine affected rows as time zone ambiguities rather than guessing site local time.</td>
    </tr>
    <tr>
      <td>Composite key join</td>
      <td>Join vendor rows to EDC specimen logs strictly on exact subject identifier, kit barcode or accession identifier, and protocol visit schedule rules. Never fuzzy-match unscheduled draws into nearby scheduled visits.</td>
      <td>Quarantine unmatched or ambiguous rows as unlinked specimens or visit window conflicts for CDM site query.</td>
    </tr>
    <tr>
      <td>UCUM unit grammar validation</td>
      <td>Parse every reported original and standard unit string against the formal UCUM lexical grammar (case-sensitive atoms, exponents, and division operators) so mg/dL, mmol/L, and 10*9/L are validated mechanically rather than by ad-hoc string heuristics.</td>
      <td>Quarantine non-UCUM or ambiguous unit tokens (for example lowercase u/l versus U/L or unmapped free-text units) for vendor clarification.</td>
    </tr>
    <tr>
      <td>LB SI versus LC conventional parity</td>
      <td>Verify that LB (SI units) and LC (conventional units) contain identical row counts, identical column structures, and one-to-one specimen-analyte alignment per FDA Study Data Technical Conformance Guide Section 4.1.1.3, including unscheduled and local lab rows.</td>
      <td>Block staging promotion and flag a parity break with exact missing or duplicated accession keys.</td>
    </tr>
    <tr>
      <td>Unmodified LOINC pass-through</td>
      <td>Compare every non-null LOINC value in staged LB against the archived raw vendor file by accession and analyte row. Any LOINC value populated downstream when the raw laboratory feed was blank fails immediately per FDA Study Data Technical Conformance Guide Section 6.1.9.</td>
      <td>Reject fabricated LOINC values, restore blank LOINC, and log an unauthorized LOINC mutation alert.</td>
    </tr>
    <tr>
      <td>Dual-unit CTCAE grade boundary check</td>
      <td>Compute CTCAE laboratory toxicity grades independently on the original reported unit and reference range and on the converted SI value and reference range. Flag any row where rounding shifts the numeric grade.</td>
      <td>Preserve original reported grade, attach a conversion-shift flag, and queue for cSDRG and ADRG Reviewer's Guide documentation.</td>
    </tr>
  </tbody>
</table>

<p>None of those seven checks benefits from probabilistic reasoning. Every one of them is a crisp invariant over structured files. When a vendor ships a broken delimiter, drops a time zone offset, or omits LOINC codes on a specialty panel, deterministic software catches every structural violation encoded in the ruleset repeatably across every row in the transfer without inventing plausible fixes.</p>

<h2>Three synthetic failure walkthroughs on participant SYN-308-042</h2>

<p>To see why unconstrained AI reconciliation breaks clinical data integrity even when outputs look reasonable to a busy reviewer, walk through three realistic failures on a single fictional participant, SYN-308-042, enrolled in a synthetic Phase 3 oncology study.</p>

<h3>Failure 1: Plausible wrong visit linkage on an unscheduled safety draw</h3>

<p>Participant SYN-308-042 has a scheduled Week 4 clinic visit planned for 2026-10-12 (protocol window plus or minus 3 days). On 2026-10-10 at 14:20 UTC, the participant presents 18 hours before the scheduled Week 4 draw window opens with mild nausea and has an unscheduled safety blood draw collected using unscheduled kit barcode KIT-UNSCH-9914 (accession ACC-774019). The site ships the tube to the central lab immediately, and the central lab delivers the transfer on Monday morning before the study coordinator finishes entering the EDC Unscheduled Visit page.</p>

<p>An unconstrained AI visit matcher inspects the orphaned central lab row, sees SYN-308-042, sees a collection timestamp within 18 hours of the scheduled Week 4 window, sees an open scheduled Week 4 EDC specimen placeholder expecting a chemistry panel, and proposes linking accession ACC-774019 to Week 4 with high confidence. If accepted silently, an unscheduled symptom-driven draw overwrites the scheduled Week 4 efficacy and safety timepoint, corrupting visit-based summary tables and later colliding when the real Week 4 kit arrives.</p>

<table>
  <thead>
    <tr>
      <th>Layer</th>
      <th>Synthetic Walkthrough 1 outcome (SYN-308-042 / ACC-774019)</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Vendor transfer row</td>
      <td>Subject SYN-308-042, accession ACC-774019, kit barcode KIT-UNSCH-9914, collected 2026-10-10T14:20:00Z, vendor visit labeled Unscheduled.</td>
    </tr>
    <tr>
      <td>EDC specimen log lookup</td>
      <td>Scheduled Week 4 expects kit KIT-W04-4410 (status not yet collected). Exact lookup on kit KIT-UNSCH-9914 returns 0 rows. Exact lookup on accession ACC-774019 returns 0 rows.</td>
    </tr>
    <tr>
      <td>Unconstrained AI matcher (blocked)</td>
      <td>Proposes auto-linking accession ACC-774019 to scheduled Week 4 based on 18-hour temporal proximity.</td>
    </tr>
    <tr>
      <td>Deterministic gate plus read-only draft</td>
      <td>Quarantines the row on zero-match accession and kit mismatch, holds it out of scheduled Week 4 linkage, and queues an unverified draft site query asking whether an Unscheduled Visit specimen page is pending EDC entry.</td>
    </tr>
  </tbody>
</table>

<p>The deterministic kit barcode and zero-match accession check catches the failure immediately because it never treats temporal proximity as identity. Once the site enters the Unscheduled Visit page with KIT-UNSCH-9914, the next deterministic reconciliation run links the row cleanly as an unscheduled draw without manual workarounds.</p>

<h3>Failure 2: Silent LOINC fabrication on specialty hematology rows</h3>

<p>Mid-study, a regional specialty hematology laboratory processes peripheral smear and differential panels for SYN-308-042 and several peer sites. Due to a local LIMS configuration gap, the vendor file omits LOINC codes on 12 percent of hematology rows, leaving the LOINC field blank for analytes such as Neutrophils, Lymphocytes, and Monocytes while populating test names and specimen type.</p>

<p>An unconstrained AI normalization agent trained on LOINC catalogs tries to be helpful. Seeing Neutrophils in blood reported in 10*9/L, the model infers LOINC 751-8 (automated count) across all blank hematology rows. That silent fill violates the FDA Study Data Technical Conformance Guide Section 6.1.9 instruction directly: LOINC codes are submitted in LB only when available from the clinical laboratory as an unmodified pass-through alongside CDISC terminology, and must remain blank when unavailable. Worse, if the specialty lab actually performed a manual differential rather than an automated count, the inferred LOINC code is clinically wrong and misrepresents the laboratory method in the submission dataset.</p>

<p>A simple deterministic pass-through comparison between staged LOINC values and the archived raw vendor file stops silent fabrication cold. For SYN-308-042 accession ACC-775104, the gate detects that raw vendor LOINC was blank while staged LOINC was populated, rejects the mutated rows, restores blank LOINC on pass-through, and logs a vendor DTA gap for CDM review. If the sponsor wants LOINC coverage on those 12 percent of rows, the CDM issues a formal vendor query asking whether the specialty laboratory holds verified native LOINC codes that can be supplied under a DTA update. If the lab does not produce them, LOINC stays blank and documented.</p>

<h3>Failure 3: Unit conversion rounding altering a CTCAE toxicity grade</h3>

<p>During Cycle 2 safety monitoring, a local clinic draws serum potassium and total bilirubin for SYN-308-042 and reports results in conventional US units because the participant visited a local urgent-care lab while traveling. The local lab reports total bilirubin at 1.8 mg/dL with an upper limit of normal (ULN) of 1.2 mg/dL, giving an exact ratio of 1.50 times ULN. Under standard CTCAE total bilirubin grading, values greater than ULN up to and including 1.5 times ULN fall in Grade 1, while values strictly greater than 1.5 times ULN up to 3.0 times ULN cross into Grade 2.</p>

<p>When an automated conversion job multiplies both the result and the ULN by the bilirubin conversion factor (17.104) and rounds independently to one decimal place in SI units (umol/L), 1.8 mg/dL becomes 30.8 umol/L and 1.2 mg/dL becomes 20.5 umol/L. Dividing the rounded SI values gives 30.8 divided by 20.5, or 1.5024 times ULN, which crosses the 1.5 threshold and silently upgrades SYN-308-042 from CTCAE Grade 1 to Grade 2. A similar borderline shift happens easily with potassium conversions or rounded reference limits whenever SI conversion runs without a dual-unit grade check.</p>

<table>
  <thead>
    <tr>
      <th>Representation</th>
      <th>Values and ULN</th>
      <th>Computed ratio and CTCAE grade</th>
      <th>Deterministic disposition</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Original local report (LC conventional)</td>
      <td>1.8 mg/dL, ULN 1.2 mg/dL</td>
      <td>1.5000 times ULN (CTCAE Grade 1)</td>
      <td>Authoritative clinical grade preserved.</td>
    </tr>
    <tr>
      <td>Converted SI row (LB, rounded to 1 decimal)</td>
      <td>30.8 umol/L, ULN 20.5 umol/L</td>
      <td>1.5024 times ULN (rounded shift to Grade 2)</td>
      <td>Flagged as conversion boundary shift. Grade 1 preserved per FDA Conformance Guide Section 4.1.1.3, LB/LC parity retained, and routed to Reviewer's Guide tracking.</td>
    </tr>
  </tbody>
</table>

<p>Because the deterministic pipeline computes toxicity grades on both the original conventional values and the converted SI values, it detects the rounding shift immediately, preserves the original Grade 1, maintains LB and LC parity, and writes a structured note into the Reviewer's Guide tracking queue instead of letting a silent Grade 2 safety signal enter interim tables.</p>

<h2>Human CDM approval boundaries and single-flag fallback</h2>

<p>Accountability for external laboratory data integrity stays with the sponsor and the clinical data management team under ICH E6 Section 3.6 and 21 CFR 312.52. Four operational decisions must always remain exclusively human-approved inside the controlled EDC, reconciliation tracker, or eTMF:</p>

<ul>
  <li>Mismatched subject, specimen, or visit relinking. No model or automated heuristic may reassign a central lab accession to a different subject identifier, kit barcode, or scheduled visit. Relinking requires documented CDM investigation and site or vendor confirmation recorded with an audit trail under 21 CFR 11.10(e).</li>
  <li>DTA and DTS specification amendments. Adding analytes, changing UCUM unit mappings, adjusting transfer frequencies, or updating native LOINC delivery rules requires formal CDM and vendor review, versioned DTA sign-off, and updated electronic data flow diagrams archived in the eTMF.</li>
  <li>Formal EDC or vendor query issuance. AI triage may draft candidate wording inside an unverified draft queue, and only an authenticated CDM may review, edit, and transmit an official query to an investigator site or central laboratory project manager.</li>
  <li>Vendor data reload authorization. Authorizing a full or partial cumulative reload after a defective transfer requires explicit CDM approval, verification of the new SHA-256 manifest, and confirmation that prior audit-trail history is preserved without obscuring earlier entries.</li>
</ul>

<p>Operational resilience requires an instant, low-friction off-switch. Wire the entire AI comment clustering and draft query layer behind one default-off configuration flag. Whenever the triage service is disabled, experiences latency or endpoint failure, shows rising factual drift in draft queries, or approaches a tight interim data cut or database lock window, flipping that single flag off routes CDMs immediately to the deterministic discrepancy listing and standard manual review queue. Zero reconciliation checks stop running when AI is turned off, because the deterministic baseline never depended on the model in the first place.</p>

<h2>Eight-item pre-approval CDM reconciliation checklist</h2>

<p>Before a clinical data manager approves a reconciliation cycle, issues vendor or site queries, or signs off on external laboratory readiness ahead of a data cut or database lock, verify all eight items against the deterministic run output and raw transfer archive:</p>

<ol>
  <li>Confirm the raw vendor file SHA-256 matches the transfer manifest, declared and observed row counts agree, and the unmodified vendor payload is archived before staging.</li>
  <li>Confirm column names, data types, character encoding, and required key fields match the currently signed DTA and DTS version with zero silent column drops or undocumented analytes.</li>
  <li>Confirm every collection and transfer timestamp carries an explicit UTC or time zone offset per ICH E6 Section 4.2.2(d) and FDA Electronic Systems Q14, with zero unresolved local-time ambiguities.</li>
  <li>Confirm every linked row matches EDC on exact subject identifier plus kit barcode or accession identifier and visit rules, and confirm every unscheduled or local lab draw sits under its true visit rather than a proximity-guessed scheduled visit.</li>
  <li>Confirm every original and converted unit token parses cleanly under UCUM lexical rules, with zero unmapped free-text unit variants or case-sensitivity errors.</li>
  <li>Confirm matching row counts, matching column structures, and one-to-one specimen alignment between LB and LC (including unscheduled and local lab records) per FDA Study Data Technical Conformance Guide Section 4.1.1.3.</li>
  <li>Confirm the pass-through comparison against the raw vendor file shows zero downstream-populated or altered LOINC values where the laboratory source was blank or different per Section 6.1.9.</li>
  <li>Confirm every borderline unit conversion shift preserves the original reported CTCAE grade and is logged for cSDRG and ADRG Reviewer's Guide documentation alongside controlled EDC and tracker query sign-offs.</li>
</ol>

<h2>Proposed unexecuted shadow-mode pilot specification</h2>

<p>Before turning on read-only AI comment clustering or draft query generation on any live study transfer, evaluate the combined human-CDM and AI workflow in shadow mode against the deterministic non-AI baseline. The protocol below is an unexecuted design proposal. No pilot has been executed here, and no time-savings, accuracy, or vendor benchmark figures are reported.</p>

<table>
  <thead>
    <tr>
      <th>Pilot dimension</th>
      <th>Proposed shadow-mode specification (unexecuted)</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Comparator and evaluation window</td>
      <td>Two full central laboratory vendor transfer cycles run in parallel on the deterministic non-AI baseline (deterministic discrepancy listing plus standard manual CDM review and query authoring) versus the shadow-mode AI triage arm (same deterministic discrepancy listing plus read-only free-text comment clustering, queue prioritization, and unverified draft query text with production writes disabled). Production decisions stay strictly on the deterministic baseline throughout the pilot.</td>
    </tr>
    <tr>
      <td>Critical error tier</td>
      <td>Any defect that alters or proposes altering regulated laboratory data integrity: wrong subject, specimen, or visit linkage proposed as an auto-match, any downstream fabrication or modification of LOINC absent from the raw vendor file, any silent unit alteration or UCUM distortion, or any unflagged CTCAE grade shift caused by conversion rounding.</td>
    </tr>
    <tr>
      <td>Major error tier</td>
      <td>Any factual error inside an unverified draft site or vendor query or comment cluster that would mislead a site coordinator or vendor project manager if sent unedited: wrong accession number, wrong collection date or UTC time, wrong analyte or unit cited in query prose, misgrouped hemolysis or QNS root cause, or omitted discrepancy row in a cluster summary.</td>
    </tr>
    <tr>
      <td>Minor error tier</td>
      <td>Non-factual stylistic or operational friction fixed quickly during routine CDM review: verbose query phrasing, sub-optimal queue ordering that still surfaces all flagged rows, or formatting tweaks with zero impact on clinical facts or identifiers.</td>
    </tr>
    <tr>
      <td>Hard stop and redesign criteria</td>
      <td>Halt progression immediately if the shadow-mode run records more than 0 critical linkage or pass-through LOINC or unit alterations, more than 2 percent major factual errors across drafted queries, or a net increase in total CDM review plus editing time compared with the two-cycle deterministic manual baseline. On any stop trigger, keep the AI triage flag off and redesign the deterministic pre-filters or prompt constraints before re-evaluating.</td>
    </tr>
  </tbody>
</table>

<p>That stop specification forces honest measurement. If reading and correcting AI-drafted lab queries takes longer than writing standard templated queries directly from the deterministic discrepancy listing, or if major factual errors exceed 2 percent, the right operational outcome is to leave AI triage switched off and keep investing in cleaner DTA contracts and deterministic checks.</p>

<h2>Keeping external lab reconciliation anchored to deterministic software</h2>

<p>Central and specialty laboratory reconciliation is an interface integrity problem first and a text-triage problem second. Deterministic schema checks, SHA-256 manifests, UTC timestamp rules, exact composite key joins, UCUM unit grammar validation, LB and LC parity checks, dual-unit CTCAE grade checks, and unmodified LOINC pass-through comparisons protect the clinical record every transfer cycle with predictable behavior. When AI stays read-only, isolated to comment clustering and unverified draft queries behind a single off-switch, and subordinated to human CDM sign-off, teams get practical triage support without trading away traceability or auditability.</p>

<h2>References</h2>

<ul>
  <li><a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH Harmonised Guideline for Good Clinical Practice (ICH E6)</a>: Sections 3.6.4, 3.6.6 through 3.6.9, 4.2.2(d), 4.2.5, 4.2.6(b), and 4.3.4(e) and (g) (harmonized non-binding ICH consensus guideline).</li>
  <li><a href="https://www.fda.gov/media/166215/download">FDA Final Guidance: Electronic Systems, Electronic Records, and Electronic Signatures in Clinical Investigations: Questions and Answers</a>: Sections III.B Q7, Q8, Q12, Q14 and III.C Q17 through Q19, citing binding 21 CFR 11.10(e), 21 CFR 312.52, and Federal Food, Drug, and Cosmetic Act Section 704(a)(5) (non-binding US FDA final guidance citing binding US predicate regulations and statute).</li>
  <li><a href="https://www.fda.gov/media/85183/download">FDA Final Guidance: Electronic Source Data in Clinical Investigations</a>: Sections III.A.1 through III.A.4, IV, and Glossary, citing binding 21 CFR 11.10(e) (non-binding US FDA final guidance citing binding US regulation).</li>
  <li><a href="https://www.fda.gov/media/153632/download">FDA Study Data Technical Conformance Guide</a>: Sections 4.1.1.3 and 6.1.9 (non-binding US FDA CBER/CDER technical specifications document for drug and biologic submissions).</li>
  <li><a href="https://scdm.org/gcdmp/">SCDM Good Clinical Data Management Practices (GCDMP) Portal</a>: External Data Transfers chapter track (non-regulatory industry best practice).</li>
  <li><a href="https://www.cdisc.org/standards/foundational/sdtmig/sdtmig-v3-4">CDISC SDTMIG Overview, Errata, and Standardized Lab Units Knowledge Base</a>: LB domain, LOINC Record Qualifier, and optional LC domain (voluntary industry data standard).</li>
  <li><a href="https://ucum.org/ucum">The Unified Code for Units of Measure (UCUM) Specification</a>: Sections 1, 2, and 3 (industry technical standard for unit grammar and semantics).</li>
</ul>
`,
};
