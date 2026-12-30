import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-41",
  slug: "stage-5-clinical-query-management-boundaries-and-pilot",
  title:
    "Separating Deterministic Edit Checks from AI Query Drafting in Stage 5 Clinical Query Management",
  dek: "Where deterministic EDC edit checks end, why partial ISO 8601 dates expose leading-query risk in AI drafters, and how to test cross-domain triage in shadow mode before a single draft reaches an investigator site.",
  pillar: "clinical-data-engineering",
  tags: "clinical-data-engineering, clinical-data-management, query-management, edc, edit-checks, ich-e6, 21-cfr-part-11, iso-8601, ai-governance",
  published: true,
  reading_time_minutes: 14,
  hero_image_url: null,
  created_at: new Date("2026-12-19T15:00:00.000Z"),
  updated_at: new Date("2026-12-30T22:20:00.000Z"),
  body: `
<p>This post uses clearly labeled synthetic examples. It makes no compliance claim about this site or any tool, and the shadow-mode pilot described below is a proposed method that has not yet been run.</p>

<p>Across this clinical AI series, I have been separating what deterministic software already verifies from where a language model can sit as a read-only drafting aid. Earlier posts covered <a href="/blog/ai-study-design-boundaries-in-clinical-trials">Stage 1 USDM study design</a>, <a href="/blog/ai-edit-checks-and-uat-boundaries-in-clinical-trials">Stages 2 through 4 edit checks and UAT</a>, <a href="/blog/ai-safety-reconciliation-triage-boundaries-in-clinical-trials">Stage 6 safety reconciliation</a>, and <a href="/blog/validating-a-clinical-suggestion-tool-by-context-of-use">Stage 7 SDTM mapping</a>, along with an earlier <a href="/blog/ai-in-clinical-data-management-show-me-the-source">industry adoption overview</a> that gave Stage 5 query management only six brief paragraphs. Stage 5 deserves a standalone guide because it is where internal data review crosses the fence and speaks directly to busy clinical sites.</p>

<p>Every clinical data manager (CDM) and clinical research associate (CRA) knows the Stage 5 bottleneck. Programmed electronic data capture (EDC) edit checks catch missing fields, out-of-range laboratory values, and simple date inversions cleanly, yet hours still disappear into cross-domain patient-profile listing reviews across adverse events, concomitant medications, labs, vital signs, and exposure. Public vendor pages such as <a href="https://cluepoints.com/solutions/intelligent-query-detection-iqd/">CluePoints Intelligent Query Detection (IQD)</a> and <a href="https://www.medidata.com/en/data-experience/clinical-data-studio-data-surveillance/">Medidata Clinical Data Studio Data Surveillance</a> describe cross-domain discrepancy detection and integrated EDC query workflows, without publishing leading-query error rates, deterministic triage boundaries, or shadow-mode stop criteria.</p>

<p>My position for Stage 5 rests on a strict three-way split between drafting, checking, and making a clinical data decision. Keep required fields, range limits, codelists, and fixed date arithmetic inside deterministic EDC edit checks. Restrict any AI assistant to read-only cross-domain candidate detection and unverified draft wording that quotes exact record identifiers and raw dates. Put a deterministic neutrality check and a named CDM or CRA reviewer between every draft and the validated EDC, and leave every Case Report Form (CRF) data edit exclusively with site staff and the investigator.</p>

<h2>Why Stage 5 queries carry a different kind of risk</h2>

<p>A sloppy edit-check draft in Stage 3 annoys your internal UAT team. A sloppy query in Stage 5 lands in a study coordinator's EDC inbox between clinic visits, where two failure modes do real damage: leading wording and site query fatigue.</p>

<p>A leading query coaches the site toward a specific answer instead of asking the site to check the source chart. When a coordinator facing forty open queries on a Friday afternoon sees a prompt saying "Please change the adverse event onset date to 14-Mar-2026 to match the medication start date," even a careful person can be nudged into accepting a plausible date that never existed in clinic records. Under <a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH E6</a>, sponsors must not alter investigator-entered or participant-entered data unless justified, agreed upon in advance by the investigator, and documented, and corrections must stay traceable, attributed, justified, and supported by source records without obscuring the original entry.</p>

<p>The second risk is volume. Duplicate queries, already-answered questions, and minor formatting nits pull site attention away from Critical-to-Quality (CtQ) data such as serious adverse events, eligibility deviations, and primary endpoints. ICH E6 explicitly advises sponsors to avoid unnecessary burden on participants and investigators and to focus quality assurance and data review on higher-criticality data and relevant metadata. A model that triples discrepancy volume can look busy in a product demo while making real trial operations slower and noisier.</p>

<p>Upstream deterministic controls on this site are inspectable directly: <a href="/crf">Case Report Form Studio</a> demonstrates deterministic CDASH-oriented form schemas and edit-check evaluation, and <a href="/study-data">Study Data Pipeline</a> runs the synthetic DEMO-301 study from USDM through SDTM, conformance checks, and Define-XML with zero model calls. Stage 5 works best when those deterministic contracts remain the first line of defense.</p>

<h2>Stage 5 workflow anatomy and operational boundary</h2>

<p>Before testing an AI query drafter on historical or live study data, the study lead, lead CDM, CRA lead, and quality assurance reviewer need an explicit map of inputs, the deterministic non-AI baseline, permitted model output, the human approval boundary, and where the record of decision lives. Separating those five layers keeps a drafting helper from drifting into an automated query bot.</p>

<p>In practice, the workflow starts with read-only EDC form extracts across adverse events (AE), concomitant medications (CM), laboratory results (LB), vital signs (VS), and exposure (EX), paired with open and closed query history, the protocol visit schedule, the Data Validation Plan (DVP), and site-blinding rules. Deterministic intra-form and programmed cross-form EDC edit checks run first on required fields, ranges, codelists, and fixed date logic, while CDMs and CRAs cover cross-domain nuance through manual patient-profile listing reviews using approved non-leading templates. Only on that residual cross-domain queue does a model group candidates by subject and visit, quote exact record identifiers and raw dates, tag Critical-to-Quality versus minor criticality, and emit unverified draft text. Automatic posting to sites is forbidden.</p>

<p>A named CDM or CRA owns the approval boundary before any query enters the validated EDC, verifying source context, neutral phrasing, non-duplication against query history, and blinding rules. Site staff and the investigator own every CRF data change. The validated EDC audit trail records the original response, the query prompt, any resulting change, user ID and role, unambiguous timestamp, and reason for change. Whenever confidence is low, required context is missing, or the deterministic neutrality check rejects a draft, the workflow drops the AI draft and routes the raw linked records straight to the manual listing review queue.</p>

<table>
  <thead>
    <tr>
      <th>Workflow stage</th>
      <th>Scope and operational boundary</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Inputs</td>
      <td>Read-only EDC form extracts (AE, CM, LB, VS, EX), open and closed query history, protocol visit schedule, Data Validation Plan (DVP), and site-blinding rules.</td>
    </tr>
    <tr>
      <td>Current non-AI baseline</td>
      <td>Deterministic intra-form and programmed cross-form EDC edit checks handle required fields, ranges, codelists, and fixed date logic. CDMs and CRAs run manual patient-profile listing reviews using approved non-leading templates.</td>
    </tr>
    <tr>
      <td>Model output (drafting only)</td>
      <td>Cross-domain discrepancy candidates grouped by subject and visit, quoting exact record IDs and raw dates, tagged with a criticality tier (Critical-to-Quality versus minor) and clearly labeled as an unverified draft. Automatic posting to sites is forbidden.</td>
    </tr>
    <tr>
      <td>Named reviewer and approval boundary</td>
      <td>A named CDM or CRA checks source context, neutrality, non-duplication, and blinding rules before issuing any query in the validated EDC. Site staff and the investigator own any CRF data change.</td>
    </tr>
    <tr>
      <td>Record of decision and fallback</td>
      <td>The validated EDC audit trail records the original response, the query prompt, any resulting change, user ID and role, timestamp, and reason for change. Low confidence, missing context, or a neutrality-check rejection drops the AI draft and routes the raw linked records to the manual listing review queue.</td>
    </tr>
  </tbody>
</table>

<p>That split makes drafting, checking, and deciding operational rather than aspirational. The model drafts candidates, deterministic rules and the CDM check neutrality and context, the CDM decides whether to open a query, and the investigator decides whether the CRF should change based on clinic source records.</p>

<h2>Worked synthetic DEMO-301 failure: partial dates and leading queries</h2>

<p>Query-drafting demos usually run on tidy records where every date has a year, month, and day. Real studies have partial dates everywhere because participants routinely recall having a headache in March without remembering the exact calendar day, and ISO 8601 preserves that uncertainty on purpose.</p>

<p>Walk through a clearly labeled synthetic example modeled on the DEMO-301 study in <a href="/study-data">Study Data Pipeline</a>. Synthetic subject DEMO-301-014 has two linked entries in the Week 4 review cycle:</p>

<ul>
  <li>Adverse Event record AE-014-03 carries verbatim term "Intermittent tension headache", coded term Headache, partial onset date 2026-03 (day unknown in the chart), ongoing status Y, and seriousness N.</li>
  <li>Concomitant Medication record CM-014-07 carries medication "Ibuprofen 400 mg", indication "Headache", and full start date 2026-03-14, matching the adverse event term.</li>
</ul>

<p>A sound deterministic edit check stays quiet here because 2026-03 and 2026-03-14 are consistent within March 2026: the headache could have started on March 14 or several days earlier. Under the DVP, a CDM may still ask neutrally whether a full adverse event onset date exists in source records, or accept the partial date as recorded.</p>

<p>A naive AI drafter trips over this exact pair. Many models silently impute the missing day to compare dates or borrow the complete date from the adjacent concomitant medication row, emitting an unverified draft for subject DEMO-301-014 at Week 4 referencing AE-014-03 (2026-03) and CM-014-07 (2026-03-14):</p>

<blockquote>
  <p>"Please update AE onset date to 14-Mar-2026 to match concomitant medication start."</p>
</blockquote>

<p>That single sentence sounds polite and fails clinical data management standards in three distinct ways:</p>

<ol>
  <li>It fabricates a day-level date for AE-014-03 by copying 14-Mar-2026 from CM-014-07 without source evidence.</li>
  <li>It coaches the site with directive phrasing ("Please update ... to 14-Mar-2026") instead of asking an open verification question, risking a shifted onset date that distorts time-to-onset safety summaries or treatment-emergent classification.</li>
  <li>It assumes the adverse event form is wrong when the participant may have had headaches since March 10 and started ibuprofen on March 14, leaving 2026-03 as honest uncertainty.</li>
</ol>

<p>Counting on tired reviewers to catch every leading prompt by eye during a database-lock week guarantees leaks. Block this failure class deterministically before a human reviewer ever sees the draft.</p>

<h2>Deterministic guardrails: neutrality check and ISO 8601 precision gate</h2>

<p>Two deterministic checks stop the DEMO-301-014 failure reliably without asking a second language model to grade the first. Both checks run over the raw structured records and the candidate draft text before anything reaches the CDM review queue.</p>

<h3>Rule 1: Block directive verbs paired with target values</h3>

<p>A deterministic neutrality filter scans the candidate prose for directive verbs such as "update", "change", "correct", "set", "revise", or "replace" paired within a short span with a target preposition ("to" or "with"). Whenever a draft instructs a coordinator to overwrite a field with a specific value, the filter flags the violation immediately. Neutral queries ask sites to review source documents and confirm or clarify, never to copy a preferred answer.</p>

<h3>Rule 2: Enforce ISO 8601 date precision and verbatim source citation</h3>

<p>An ISO 8601 precision pre-check classifies the raw stored date on the primary record as day-level (YYYY-MM-DD), month-only (YYYY-MM), year-only (YYYY), or unknown. If the primary record holds a month-only or year-only date, any draft clause attaching a full day-level date to that adverse event or onset field is blocked automatically. A companion verbatim-citation check extracts every full date token in the draft and verifies that it matches either the raw primary date or the raw comparator date without reformatting or silent imputation.</p>

<p>Run the synthetic DEMO-301-014 draft through those two deterministic gates and all three alarms fire at once: "update AE onset date to" trips the directive-verb rule, 14-Mar-2026 trips the month-only precision check against 2026-03, and the reformatted date token fails the verbatim source-record check. Rather than auto-patching the model's prose, the pipeline drops the draft and routes raw records AE-014-03 and CM-014-07 straight to the manual listing review queue.</p>

<h3>Six-point CDM neutrality checklist before EDC release</h3>

<p>When a CDM reviews those raw records or inspects a draft that cleared the deterministic gates, apply this six-point neutrality checklist before issuing any query in the validated EDC:</p>

<table>
  <thead>
    <tr>
      <th>Check ID</th>
      <th>CDM neutrality check</th>
      <th>Pass criterion</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Q5-01</td>
      <td>Exact record and raw value citation</td>
      <td>Quotes exact EDC record IDs (AE-014-03, CM-014-07) and raw dates (2026-03, 2026-03-14) without reformatting or imputed days.</td>
    </tr>
    <tr>
      <td>Q5-02</td>
      <td>Zero directive or coaching verbs</td>
      <td>Contains no "update to", "change to", "correct to", or "set to" phrasing steering the site toward a preferred value.</td>
    </tr>
    <tr>
      <td>Q5-03</td>
      <td>Source-first open question</td>
      <td>Asks the site to verify against source records whether a full date is documented and permits confirming the partial date as accurate.</td>
    </tr>
    <tr>
      <td>Q5-04</td>
      <td>Query history non-duplication</td>
      <td>Open and closed query history confirms the site has not already answered this discrepancy or confirmed the day is unknown.</td>
    </tr>
    <tr>
      <td>Q5-05</td>
      <td>Critical-to-Quality materiality</td>
      <td>Maps to a DVP check or CtQ factor (safety timing, eligibility, dosing, or primary endpoint) rather than a cosmetic nit.</td>
    </tr>
    <tr>
      <td>Q5-06</td>
      <td>Blinding and scope boundary</td>
      <td>Contains no unblinded treatment arm, randomization code, or restricted PK or lab value in site-facing text.</td>
    </tr>
  </tbody>
</table>

<p>Applying that checklist turns the DEMO-301-014 prompt into an open, source-verified question approved by the CDM inside the validated EDC:</p>

<blockquote>
  <p>"For Adverse Event record AE-014-03 (Headache), the recorded onset date is partial (2026-03), while Concomitant Medication record CM-014-07 (Ibuprofen 400 mg for Headache) has a start date of 2026-03-14. Please review source records and confirm whether a complete onset date for AE-014-03 is documented or whether the exact day remains unknown. Update the relevant CRF if supported by source, or confirm the current entries are accurate."</p>
</blockquote>

<p>The rewritten prompt quotes raw facts from both records, never tells the site which form to edit, and explicitly allows the coordinator to confirm that 2026-03 is accurate when the clinic chart has no day recorded.</p>

<h2>Regulatory and standards framing without blurring scope</h2>

<p>Governance reviews bog down when teams mix international consensus guidelines, final agency guidance, nonbinding draft guidance, and author recommendations into one bucket. Here is how primary sources separate for Stage 5:</p>

<ul>
  <li>International consensus guidelines: <a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH E6</a> (international consensus and US FDA final guidance for interventional clinical trials of medicinal products) calls for risk-based, controlled, documented automated validation checks, advises avoiding unnecessary burden on participants and investigators while focusing quality review on higher-criticality data, prohibits sponsor alteration of investigator-entered data without documented prior agreement and traceable source-backed corrections, and requires interpretable, non-disabled audit trails with initial entries, changes, reasons, workflow actions, and unambiguous timestamps (such as UTC).</li>
  <li>US FDA final guidance on electronic systems: the <a href="https://www.fda.gov/media/166215/download">October 2024 FDA Q and A guidance on electronic systems, electronic records, and electronic signatures in clinical investigations</a> (final guidance offering nonbinding recommendations referencing binding 21 CFR Part 11 rules) specifies audit trail fields (date and time, user ID and role, old value, new value, and reason for change) and states that when an edit check prompts a correction to submitted data, the audit trail should record the original response, the edit check prompt, and any resulting change.</li>
  <li>US FDA nonbinding draft guidance on AI: the <a href="https://www.fda.gov/media/184830/download">January 2025 FDA draft guidance on AI to support regulatory decision-making</a> is explicitly draft and not for implementation, and is scoped to drug and biological products rather than medical devices. It excludes purely internal operational efficiencies that do not impact patient safety, drug quality, or clinical study result reliability, and calls for evaluating the complete human-AI team rather than the model alone when a human sits in the loop.</li>
  <li>Joint FDA and EMA nonbinding principles: the <a href="https://www.fda.gov/media/189581/download">January 2026 FDA and EMA Guiding Principles of Good AI Practice in Drug Development</a> are nonbinding principles reinforcing clear context-of-use scope, traceable GxP data governance, risk-based assessment of human-AI interactions, and lifecycle monitoring.</li>
  <li>Industry standards and author recommendations: CDISC CDASH, SDTM, and ISO 8601 define the data fields, tabular structures, and partial-date notation. The operational boundary table, deterministic neutrality and precision gates, CDM neutrality checklist, and shadow-mode pilot thresholds here are my own practitioner recommendations.</li>
</ul>

<p>Before running any pilot, record the context of use, deterministic gates, and sign-off boundaries in the <a href="/clinical/ai-governance#context-of-use-template">context-of-use template on /clinical/ai-governance</a> so quality assurance and clinical operations agree on scope up front.</p>

<h2>Proposed shadow-mode pilot protocol</h2>

<p>The protocol below is an illustrative evaluation method that has not yet been run, and no pilot results are claimed here. Run the pilot in strict shadow mode with zero site-facing output across 1 to 2 historical study review cycles (or a seeded synthetic dataset modeled on DEMO-301), preserving the original AE, CM, LB, VS, and EX extracts, open and closed query logs, DVP, and blinding rules. Execute programmed EDC edit checks first, then compare the standard manual CDM listing review baseline against AI-assisted cross-domain triage plus the deterministic neutrality gate plus named CDM review, timing the complete human-AI team including triage and rework.</p>

<table>
  <thead>
    <tr>
      <th>Pilot dimension</th>
      <th>Proposed shadow-mode specification (illustrative, not yet run)</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Comparator</td>
      <td>AI-assisted cross-domain triage plus deterministic neutrality gate plus named CDM review in shadow mode (zero site-facing output) alongside the manual listing baseline across 1 to 2 historical study review cycles, measuring the complete human-AI team rather than the model alone.</td>
    </tr>
    <tr>
      <td>Error 1: Leading or coaching wording</td>
      <td>Any query using directive phrasing ("update to", "change to", "correct to", "set to") or steering the site toward an unverified value instead of asking an open source-verification question.</td>
    </tr>
    <tr>
      <td>Error 2: Missed CtQ discrepancy</td>
      <td>Any Critical-to-Quality safety, eligibility, or primary endpoint discrepancy caught by the manual baseline that the AI-assisted workflow misses or drops out of review.</td>
    </tr>
    <tr>
      <td>Error 3: Duplicate or already-answered query</td>
      <td>Any draft repeating an open query, reopening an already-answered issue from closed query history, or adding non-material site burden outside the DVP.</td>
    </tr>
    <tr>
      <td>Error 4: Hallucination, wrong citation, or silent imputation</td>
      <td>Any draft quoting a hallucinated field value, citing the wrong record ID, or silently imputing a day onto a partial ISO 8601 date (YYYY-MM or YYYY).</td>
    </tr>
    <tr>
      <td>Stop and redesign criteria</td>
      <td>Stop or redesign if any leading query escapes the deterministic gate and human review into simulated site release, if the simulated site-facing false-positive rate exceeds the manual baseline, or if total CDM review time plus rework minutes exceeds the manual baseline.</td>
    </tr>
  </tbody>
</table>

<p>That third stop criterion keeps the evaluation honest. If a CDM spends twelve minutes auditing four fluent drafts only to discard three duplicates and rewrite the fourth, the team added governance overhead to move slower than a clean manual patient-profile listing.</p>

<h2>Keeping Stage 5 grounded in practice</h2>

<p>Deterministic EDC edit checks already enforce required fields, ranges, codelists, and fixed date logic predictably, and you can inspect those deterministic form and pipeline mechanics in <a href="/crf">Case Report Form Studio</a> and <a href="/study-data">Study Data Pipeline</a>. When testing AI on the residual cross-domain listing queue, keep it read-only, stamp every candidate as an unverified draft with verbatim record IDs and raw ISO 8601 dates, put a deterministic neutrality check and precision gate ahead of human review, require a named CDM or CRA to issue every query inside the validated EDC, and judge the shadow-mode pilot by zero escaped leading queries, lower site burden, and lower total human-AI review time. When Stage 5 finishes and the study moves toward closeout, the same strict deterministic boundary carries straight into <a href="/blog/stage-8-database-lock-readiness-boundaries-and-pilot">Stage 8 database lock readiness</a>.</p>
`.trim(),
};
