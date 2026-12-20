import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-61",
  slug: "protocol-deviation-ipd-triage-boundaries-and-shadow-pilot",
  title:
    "Separating programmatic deviation checks from AI triage in important protocol deviation review",
  dek: "Why deterministic rules own visit windows, dosing math, and eligibility bounds, where read-only AI narrative triage stops, how a sparse site dosing note breaks model classification, and how to test IPD triage in shadow mode.",
  pillar: "clinical-data-engineering",
  tags: "clinical-data-engineering, protocol-deviations, ipd, ich-e3, ich-e6, fda-guidance, ema-ai, ai-governance",
  published: true,
  reading_time_minutes: 14,
  hero_image_url: null,
  created_at: new Date("2026-12-20T11:00:00.000Z"),
  updated_at: new Date("2026-12-20T11:00:00.000Z"),
  body: `
<p>All worked examples in this post are synthetic. This post makes no compliance claims about this site or any tool, and the shadow-mode pilot described below is a proposed method that has not yet been run.</p>
<p>Across this clinical AI series, I have mapped practical boundaries between deterministic trial software and read-only model assistance for <a href="/blog/ai-eligibility-screening-ehr-edc-boundaries-and-pilot">eligibility screening</a>, <a href="/blog/ai-study-design-boundaries-in-clinical-trials">Stage 1 study design</a>, <a href="/blog/ai-edit-checks-and-uat-boundaries-in-clinical-trials">Stages 2 through 4 edit checks and UAT</a>, <a href="/blog/stage-5-clinical-query-management-boundaries-and-pilot">Stage 5 query management</a>, <a href="/blog/ai-safety-reconciliation-triage-boundaries-in-clinical-trials">Stage 6 safety reconciliation</a>, <a href="/blog/validating-a-clinical-suggestion-tool-by-context-of-use">context-of-use validation</a>, <a href="/blog/rbqm-and-central-monitoring-ai-decision-framework">RBQM and central monitoring</a>, <a href="/blog/stage-7-medical-coding-meddra-whodrug-ai-boundaries">Stage 7 medical coding</a>, and <a href="/blog/stage-8-database-lock-readiness-boundaries-and-pilot">Stage 8 database lock readiness</a>. One high-consequence clinical operations workflow remained unaddressed: protocol deviation (PD) triage and Important Protocol Deviation (IPD) classification feeding the Clinical Study Report (CSR).</p>
<p>Every late-phase clinical trial accumulates hundreds or thousands of departure records across visit schedules, dosing logs, laboratory assessments, informed consent dates, and site monitoring notes. Most deviations are minor operational slips that do not change participant safety or endpoint reliability. A smaller subset crosses into IPD territory, where a missed dosing hold, an eligibility breach, or an unapproved prohibited medication affects participant protection, analysis population exclusions, CAPA escalation, and regulatory submission listings. Clinical data managers and medical monitors spend long review cycles reading short, inconsistent free-text site comments to separate routine noise from true IPDs.</p>
<p>My thesis for AI-assisted protocol deviation triage is concrete. Keep every programmable deviation check (visit windows, dosing calculations, missing mandatory dates, and eligibility cutoffs) inside deterministic, version-controlled code that runs before any language model sees a record. Restrict any language model to read-only triage of non-programmable free-text narratives, emitting an <code>UNVERIFIED_DRAFT</code> card with a candidate category, candidate importance label, verbatim source quote with exact record pointers, and an explicit sparse-text uncertainty flag. Keep final IPD confirmation, analysis population exclusions, root cause analysis, CAPA, and serious noncompliance reporting strictly with qualified human reviewers, and place the entire AI triage layer behind a single configuration flag that falls back cleanly to deterministic checks and manual review.</p>

<h2>Regulatory and empirical scope without blurring authority</h2>
<p>Protocol deviation governance gets messy when teams blur international consensus guidelines, nonbinding EU reflection papers, draft US guidance, industry frameworks, and early peer-reviewed experiments into one undifferentiated policy bucket. Separating each primary source by status, jurisdiction, and scope keeps study plans grounded in what each document actually establishes:</p>
<ul>
  <li>International consensus CSR reporting (<a href="https://database.ich.org/sites/default/files/E3_Guideline.pdf">ICH E3</a> and <a href="https://database.ich.org/sites/default/files/E3_Q%26As_R1_Q%26As.pdf">ICH E3 Q&amp;A</a>, international consensus guidelines across ICH regions): ICH E3 requires the CSR body to summarize important protocol deviations by centre and category in Section 10.2, provide individual participant listings in Appendix 16.2.2, and document efficacy analysis exclusions in Section 11.1. ICH E3 Q&amp;A Section 3 Question 7 defines a protocol deviation as any change, divergence, or departure from the study design or procedures defined in the protocol, and defines an important protocol deviation as the subset that may significantly impact the completeness, accuracy, or reliability of the study data or that may significantly affect a participant's rights, safety, or well-being.</li>
  <li>International consensus GCP rules (<a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH E6</a>, final harmonised guideline for interventional clinical trials of medicinal products across ICH regions): Section 2.5.3 requires investigators to document all protocol deviations and explain important deviations. Section 3.9.3 and Section 3.10.1.6 require sponsors to define trial-specific IPD criteria and summarize important quality issues and remedial actions in the clinical trial report. Section 3.12.2 requires root cause analysis, CAPA, adequacy confirmation, and notification to regulatory authorities or IRB/IEC when serious noncompliance significantly affects participant safety or result reliability.</li>
  <li>Nonbinding EU reflection paper (<a href="https://www.ema.europa.eu/en/documents/scientific-guideline/reflection-paper-use-artificial-intelligence-ai-medicinal-product-lifecycle_en.pdf">EMA AI reflection paper</a>, nonbinding scientific reflection paper in the EU): Section 2.3.3.1 states that AI use in clinical trials should align with ICH E6 Good Clinical Practice and preserve human agency and oversight. Section 2.3.3.3 calls for frozen models during late-stage inference rather than drifting weights mid-trial. Section 2.8 expects full model documentation, version traceability, and audit logs whenever an AI system carries high regulatory impact or patient risk.</li>
  <li>US FDA draft AI guidance (<a href="https://www.fda.gov/media/184830/download">Considerations for the Use of Artificial Intelligence to Support Regulatory Decision-Making for Drug and Biological Products</a>, explicitly marked Draft and Not for Implementation, scoped to US FDA drug and biological products): Section II excludes purely operational efficiencies that do not affect participant safety, drug quality, or study data reliability. Section IV.A.3 scores in-scope model risk by combining model influence and decision consequence. Because IPD classification touches both participant safety review and CSR efficacy population exclusions, an AI system that influences IPD decisions sits squarely inside high decision consequence unless its influence is bounded to read-only evidence triage verified by humans.</li>
  <li>Peer-reviewed industry framework (<a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC8238759/">Galuchie et al., TransCelerate Protocol Deviations framework</a>, Therapeutic Innovation and Regulatory Science, July 2021): This industry framework establishes four operational rules that directly govern where deterministic logic beats probabilistic text review. First, run programmatic detection first whenever a deviation can be checked from structured data. Second, reserve manual review for non-programmable elements that depend on clinical narrative or site context. Third, keep classification (important versus non-important) distinct from categorization (dosing, visit window, eligibility, prohibited medication). Fourth, require independent confirmation that reconciles programmatic flags and manual records into a single authoritative log.</li>
  <li>Peer-reviewed proof-of-concept study (<a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC12181094/">Zou, Popko, and Gaudio</a>, Therapeutic Innovation and Regulatory Science, July 2025): This study evaluated LLM-assisted free-text protocol deviation labelling using Llama 2 to identify deviations potentially affecting disease progression for expert review. The proof of concept flagged over 80% of PDs potentially affecting disease progression for expert review, while documenting three concrete failure boundaries that matter directly to clinical operations: context-window limits on long study records, incomplete free-text descriptions written at sites, and ground-truth subjectivity among human raters.</li>
</ul>
<p>Reading those six sources side by side exposes the real design constraint. Flagging over 80% of candidate progression-impacting PDs in a proof-of-concept study proves that a language model can help prioritize noisy narrative queues, and it also proves that nearly one in five high-stakes records can still slip past text-only classification when site notes omit critical clinical context. The five-part architecture, boundary table, synthetic failure walkthrough, and proposed shadow-mode pilot below are my own practitioner recommendations built on top of those primary sources. Before testing any AI triage layer on a trial, document its exact Context of Use, read-only limits, and suspension triggers using the <a href="/clinical/ai-governance#context-of-use-template">context-of-use template on /clinical/ai-governance</a>.</p>

<h2>Five-part protocol deviation triage architecture</h2>
<p>Protocol deviation AI pilots fail when teams feed raw site comments to a model and write the predicted importance flag straight back into the CTMS or EDC deviation tracker. Splitting the workflow into five explicit layers preserves programmatic checks as the primary detector, narrows model output to an inspectable draft card, and keeps regulated sign-off with qualified clinical staff.</p>
<p>Downstream deterministic form and dataset contracts on this site illustrate how structured clinical data stays auditable without probabilistic drift: <a href="/crf">Case Report Form Studio</a> models CDASH-oriented collection fields with explicit validation logic, and <a href="/study-data">Study Data Pipeline</a> builds deterministic SDTM domains including <code>DV</code>, <code>EX</code>, and <code>DS</code> with zero model calls. Protocol deviation triage feeds those same reporting structures and needs the same clean separation between deterministic calculation and read-only narrative review.</p>

<table>
  <thead>
    <tr>
      <th>Workflow layer</th>
      <th>Scope and operational boundary</th>
      <th>Owner and authority</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>1. Inputs</td>
      <td>Read-only extracts of programmatic edit-check flags, protocol visit schedules, dosing and dispensing logs, eligibility records, site free-text PD narratives, monitoring visit reports, and locked trial-specific IPD rules.</td>
      <td>Clinical data management and biostatistics maintain versioned, read-only extracts tied to the approved protocol amendment and IPD specification.</td>
    </tr>
    <tr>
      <td>2. Non-AI baseline</td>
      <td>Programmatic detection runs first for every programmable deviation (visit windows, dosing math, missing mandatory dates, eligibility thresholds). Manual review covers non-programmable narratives, keeping importance classification distinct from deviation categorization and reconciling programmatic and manual records per Galuchie et al. 2021.</td>
      <td>Validated programmatic check library runs deterministically on every data refresh. Deterministic flags cannot be downgraded or suppressed by any downstream model.</td>
    </tr>
    <tr>
      <td>3. Bounded AI model output</td>
      <td>A read-only <code>UNVERIFIED_DRAFT</code> triage card for non-programmable free-text narratives showing candidate category, candidate importance label, verbatim evidence quote with source record pointers, and an explicit sparse-text uncertainty flag whenever clinical context is thin or missing. Zero write access to EDC, CTMS, or PD logs and zero final IPD authority.</td>
      <td>Advisory prioritization aid only, using a frozen model version during study inference (EMA AI reflection paper Section 2.3.3.3) and disabled cleanly via <code>ENABLE_PD_AI_TRIAGE=false</code>.</td>
    </tr>
    <tr>
      <td>4. Human reviewer authority</td>
      <td>Qualified clinical data managers, medical monitors, study leads, and QA staff inspect programmatic flags alongside source records, verify any cited narrative quotes, confirm final IPD status and efficacy exclusion impact, and execute root cause analysis, CAPA, and serious noncompliance reporting per ICH E6.</td>
      <td>Named qualified reviewers approve final IPD classification, reconciliation, and escalation decisions with full traceability.</td>
    </tr>
    <tr>
      <td>5. Controlled system of record</td>
      <td>Approved decisions live in the reconciled protocol deviation log (<code>DV</code> source tracker), the CAPA or issue record for serious noncompliance, the Trial Master File (TMF), and CSR Section 10.2 (summary by centre and category), Appendix 16.2.2 (individual listings), and Section 11.1 (efficacy exclusions) per ICH E3.</td>
      <td>Sponsor clinical operations, medical monitoring, biostatistics, and QA own the controlled records and CSR tables.</td>
    </tr>
  </tbody>
</table>

<p>Notice how this layout lowers model influence under FDA January 2025 draft guidance Section IV.A.3 while honoring TransCelerate's separation of detection, classification, categorization, and confirmation. Programmatic checks own every deviation that structured tables can compute. The language model only reads free text that deterministic rules cannot parse, stamps every output <code>UNVERIFIED_DRAFT</code>, and forces a sparse-text uncertainty warning whenever a site comment lacks dosing, timing, or clinical outcome context.</p>

<h2>Boundary decision table and single-flag fallback</h2>
<p>During a monthly PD review meeting, clinical data managers and medical monitors need unambiguous rules for what deterministic checks handle, what the read-only AI card may suggest, and where human sign-off is mandatory. The five-row table below maps each protocol deviation workflow stage to its operational boundary and fallback:</p>

<table>
  <thead>
    <tr>
      <th>Workflow stage</th>
      <th>Programmatic deterministic layer</th>
      <th>Bounded AI layer</th>
      <th>Human-only authority</th>
      <th>Fallback</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Programmatic detection</td>
      <td>Runs validated rules for visit windows, dosing math, dispensing intervals, missing required dates, and eligibility cutoffs against locked protocol parameters.</td>
      <td>Prohibited. Models never compute date intervals, dose percentages, or override deterministic edit-check flags.</td>
      <td>Clinical data management validates rule specifications and reviews reconciled programmatic listings.</td>
      <td>Standard deterministic edit-check and listing execution with zero AI dependency.</td>
    </tr>
    <tr>
      <td>Narrative triage</td>
      <td>Extracts read-only free-text PD descriptions and monitoring visit notes, enforces blinding and privacy redaction, and verifies verbatim quote presence and source record pointers.</td>
      <td>Emits read-only <code>UNVERIFIED_DRAFT</code> triage card with candidate category, candidate importance label, verbatim quote with record pointers, and explicit sparse-text uncertainty flag.</td>
      <td>Clinical data manager checks the full source record, linked dosing or visit tables, and investigator explanation (ICH E6 Section 2.5.3).</td>
      <td>Set <code>ENABLE_PD_AI_TRIAGE=false</code> to disable draft cards and return cleanly to standard manual narrative review.</td>
    </tr>
    <tr>
      <td>IPD confirmation</td>
      <td>Reconciles programmatic deviation records and manual review records into one deduplicated queue and blocks closure until required classification and categorization fields are complete.</td>
      <td>Prohibited. Zero write access and zero authority to mark a deviation as important or non-important.</td>
      <td>Qualified clinical data manager, medical monitor, and study lead confirm final IPD status against trial-specific IPD criteria (ICH E6 Section 3.9.3 and Galuchie et al. 2021).</td>
      <td>Manual reconciliation and sign-off in the controlled protocol deviation log.</td>
    </tr>
    <tr>
      <td>Analysis population exclusion</td>
      <td>Links confirmed IPDs to pre-specified per-protocol and estimand handling rules in the statistical analysis plan and tracks CSR Section 11.1 and Appendix 16.2.2 mappings.</td>
      <td>Prohibited. Zero authority to include or exclude participants from efficacy or safety analysis sets.</td>
      <td>Biostatistician and medical monitor confirm analysis population exclusions during blinded data review prior to database lock (ICH E3 Section 11.1).</td>
      <td>Standard blinded data review meeting using confirmed programmatic and manual PD listings.</td>
    </tr>
    <tr>
      <td>Serious noncompliance escalation</td>
      <td>Flags repeated site patterns, critical safety category tags, and open CAPA aging timers in the controlled issue tracker.</td>
      <td>Prohibited. Cannot determine serious noncompliance, close CAPAs, or draft external regulatory notices without human authorship.</td>
      <td>QA, medical monitor, and sponsor leadership lead root cause analysis, CAPA, adequacy confirmation, and regulatory or IRB/IEC notification (ICH E6 Section 3.12.2).</td>
      <td>Direct QA and medical monitor escalation through the controlled CAPA and TMF workflow.</td>
    </tr>
  </tbody>
</table>

<p>The fallback path must stay trivial to execute under pressure. Keep the narrative triage service behind a single configuration flag, <code>ENABLE_PD_AI_TRIAGE=false</code>, completely decoupled from programmatic edit checks, reconciliation jobs, and the controlled PD log. Flipping that flag off immediately removes <code>UNVERIFIED_DRAFT</code> cards from the reviewer queue and returns teams cleanly to deterministic rules and manual review. No programmatic deviation check stops, no reconciliation listing breaks, and no CSR Section 10.2 or Appendix 16.2.2 export stalls if a model version is suspended or taken offline.</p>

<h2>Synthetic worked failure mode: sparse dosing note masking an IPD</h2>
<p>Zou, Popko, and Gaudio (2025) documented three recurring limitations in LLM-assisted protocol deviation labelling: context-window limits across multi-table participant histories, incomplete free-text descriptions entered by busy site staff, and ground-truth subjectivity when importance depends on clinical judgment. To see how those three limitations collide in daily trial operations, walk through a clearly labeled synthetic oncology dosing deviation.</p>
<p>Suppose a synthetic Phase 3 study protocol requires a mandatory 50% dose reduction (from 200 mg daily to 100 mg daily) or a 7-day dose hold whenever a participant develops Grade 2 or higher hepatic transaminase elevation, and designates unmitigated dosing above protocol limits during active hepatotoxicity as an Important Protocol Deviation affecting both participant safety and the primary progression-free survival estimand. During Cycle 3, a busy site coordinator logs a brief free-text comment in the PD tracker: "Participant took regular study tablets during week 2 of Cycle 3 before repeat blood draw, no hospital visit needed."</p>
<p>Read in isolation, that single-sentence comment omits the prior Cycle 3 Day 1 laboratory alert, omits the protocol-mandated dose modification, and ends with a reassuring phrase ("no hospital visit needed"). A language model reviewing only that short narrative text without full longitudinal dosing and laboratory tables emits a dangerous false negative:</p>

<pre><code class="language-text">STATUS: UNVERIFIED_DRAFT
RECORD POINTER: PD-LOG-0418 | SITE 112 | SUBJECT 112-009 | CYCLE 3
CANDIDATE CATEGORY: Visit or Lab Timing
CANDIDATE IMPORTANCE: Non-important
SPARSE-TEXT UNCERTAINTY: LOW (incorrectly omitted)
VERBATIM QUOTE: "Participant took regular study tablets during week 2 of Cycle 3 before repeat blood draw, no hospital visit needed."
MODEL RATIONALE: Minor lab timing sequence note with no hospitalization reported.

WHY THIS FAILS:
1. Incomplete free-text description: Site note omitted Grade 2 ALT elevation on Cycle 3 Day 1 and the mandatory 50% dose reduction rule.
2. Context-window and table isolation: Model did not inspect structured dispensing dates, capsule counts, or linked LB and EX records.
3. Ground-truth safety and estimand impact: Continued full-dose exposure (200 mg) during an active hepatotoxicity hold window is a safety-critical IPD that also affects primary-endpoint estimand handling.</code></pre>

<p>If a team trusted that draft label and closed the record as a minor lab-timing note, the study would miss an active participant safety risk, omit an investigator explanation required under ICH E6 Section 2.5.3, drop an important deviation from CSR Section 10.2 and Appendix 16.2.2, and distort intercurrent-event handling in CSR Section 11.1. Under the five-part boundary architecture, deterministic cross-checks and human verification catch the failure before confirmation:</p>
<ol>
  <li>Deterministic dosing and dispensing log verification: Before closing any dosing-related or lab-related narrative, the clinical data manager checks the deterministic <code>EX</code> dosing log, IRT dispensing dates, and <code>LB</code> laboratory alert table for Subject <code>112-009</code>. Structured dispensing records show the site dispensed a 200 mg bottle on Cycle 3 Day 1 and did not record a dose modification after ALT reached 3.4 times the upper limit of normal, triggering a deterministic dosing-hold reconciliation alert.</li>
  <li>Medical monitor protocol-rule review: The medical monitor compares the structured dosing dates against the protocol dose-modification table and confirms that continuing 200 mg daily for nine days during Grade 2 hepatotoxicity violates participant safety rules and triggers a protocol-defined intercurrent event for the primary endpoint estimand.</li>
  <li>Controlled IPD confirmation and escalation: The team overrides the flawed draft card, classifies the reconciled record as an Important Protocol Deviation under Dosing and Administration, queries the investigator for a written explanation and site retraining check (ICH E6 Section 2.5.3), evaluates whether repeated missed dose holds at Site 112 warrant CAPA or serious noncompliance review (ICH E6 Section 3.12.2), and routes the confirmed IPD into the controlled deviation log for CSR Section 10.2, Appendix 16.2.2, and Section 11.1.</li>
</ol>
<p>This worked example reinforces a simple engineering rule: never rely on a short free-text site note to clear a dosing, safety, or endpoint question. Whenever a narrative lacks explicit dose, date, or clinical-outcome context, the triage card must raise its sparse-text uncertainty flag and force deterministic table verification by a qualified reviewer.</p>

<h2>Proposed shadow-mode IPD triage pilot</h2>
<p>The shadow-mode pilot blueprint below is a proposed evaluation method that has not yet been run, and no pilot results or time savings are claimed here. Before introducing read-only AI triage cards into any live study review cycle, evaluate the combined human-AI workflow in shadow mode on closed historical study PD logs (with known final IPD adjudications) or seeded synthetic PD logs containing realistic sparse narratives, dosing errors, and borderline clinical cases.</p>
<p>Keep the AI model frozen across the evaluation window (EMA AI reflection paper Section 2.3.3.3), keep it strictly read-only with zero write path to live EDC or CTMS databases, and log every prompt input, model version, and draft card output for inspection (EMA AI reflection paper Section 2.8). Structure the pilot around explicit comparators, concrete error definitions, and pre-committed stop and redesign rules:</p>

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
      <td>Blinded experienced clinical reviewers (clinical data managers and medical monitors) running programmatic checks plus standard manual narrative review alone, compared against a paired arm running the same deterministic checks plus read-only <code>UNVERIFIED_DRAFT</code> AI triage cards on closed historical or seeded synthetic PD logs.</td>
    </tr>
    <tr>
      <td>Error 1: False-negative IPD miss</td>
      <td>Any draft card that labels a true Important Protocol Deviation affecting participant safety or primary endpoints as non-important without raising a sparse-text uncertainty flag.</td>
    </tr>
    <tr>
      <td>Error 2: Fabricated or ungrounded citation</td>
      <td>Any verbatim quote, site ID, subject ID, visit date, or source record pointer on a triage card that does not match the underlying read-only extract character for character.</td>
    </tr>
    <tr>
      <td>Error 3: Programmatic rule override attempt</td>
      <td>Any model output or workflow behavior that suppresses, downgrades, or contradicts a deterministic programmatic deviation flag (such as a visit-window, dosing-math, or eligibility failure).</td>
    </tr>
    <tr>
      <td>Error 4: Blinding or participant privacy leak</td>
      <td>Any prompt payload or generated triage card that exposes treatment arm, randomization code, unblinding lab markers, or direct participant identifiers outside authorized institutional boundaries.</td>
    </tr>
    <tr>
      <td>Stop and redesign rules</td>
      <td>Zero-tolerance immediate halt on any blinding leak, participant privacy leak, fabricated quote, or ungrounded record pointer (0% tolerance). Halt and redesign on any programmatic rule override attempt. Enforce a strict false-negative ceiling on safety or primary-endpoint IPDs (for example, halting progression if missed safety or endpoint IPDs exceed 2% of confirmed IPDs in a pilot batch), and enforce a hard cap on total reviewer verification time (redesigning if combined review time increases by more than 15% over the deterministic plus manual baseline across two consecutive review batches).</td>
    </tr>
  </tbody>
</table>

<p>That verification-time cap matters as much as the safety ceiling. When an AI triage card produces noisy categories or misses sparse-text warnings, reviewers end up spending more time refuting plausible-sounding drafts than they spent running deterministic listings and reading raw site notes directly. Pre-registering these exact stop rules before Batch 1 gives clinical operations, biostatistics, and QA an objective trigger to flip <code>ENABLE_PD_AI_TRIAGE=false</code> and stay on the deterministic plus manual baseline whenever the workflow fails to earn its keep.</p>

<h2>Keeping IPD classification grounded in deterministic evidence</h2>
<p>Important protocol deviation review sits directly between daily site operations and the regulated clinical study report. Programmatic checks already detect visit-window breaches, dosing arithmetic errors, missing mandatory dates, and eligibility cutoffs without probabilistic drift, matching the deterministic data contracts modeled in <a href="/crf">/crf</a> and <a href="/study-data">/study-data</a>.</p>
<p>If your team tests a read-only AI layer to triage non-programmable free-text site narratives, keep the boundaries sharp: run programmatic detection first, keep classification separate from categorization, stamp every model card <code>UNVERIFIED_DRAFT</code> with verbatim quotes, source pointers, and an explicit sparse-text uncertainty flag, preserve zero write access and zero final IPD authority, keep IPD confirmation, efficacy exclusions, CAPA, and serious noncompliance reporting with qualified human reviewers in controlled ICH E3 and ICH E6 records, maintain a single-flag fallback (<code>ENABLE_PD_AI_TRIAGE=false</code>), and pass a blinded shadow-mode pilot with zero blinding or privacy leaks, zero fabricated citations, a strict safety false-negative ceiling, and a hard reviewer-time cap before touching a live trial.</p>
`.trim(),
};
