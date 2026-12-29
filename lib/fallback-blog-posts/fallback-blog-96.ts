import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-96",
  slug: "ai-site-monitoring-mvr-drafting-and-capa-boundaries",
  title:
    "Separating deterministic monitoring trackers and CAPA triggers from AI MVR drafting",
  dek: "Why action-item aging, repeat-finding counters, SDV completion counts, and mandatory CAPA triggers belong in deterministic code, while read-only MVR narrative drafting stays behind ENABLE_MVR_AI_ASSIST=false.",
  pillar: "clinical-data-engineering",
  tags: "clinical-data-engineering, site-monitoring, mvr, capa, sdv, sdr, ctms, edc, ich-e6, fda-guidance, ai-governance",
  published: true,
  reading_time_minutes: 18,
  hero_image_url: null,
  created_at: new Date("2026-12-28T22:00:00.000Z"),
  updated_at: new Date("2026-12-28T22:00:00.000Z"),
  body: `
<p>All worked examples in this post, including fictional oncology trial <code>SYN-ONC-412</code>, Site <code>118</code>, and Visit <code>IMV-04</code>, are synthetic. This post makes no compliance claims about this site or any tool, and the shadow-mode pilot specified below is an unexecuted proposal with zero reported results.</p>
<p>Earlier posts in this clinical AI series examined adjacent layers of trial oversight: <a href="/blog/rbqm-and-central-monitoring-ai-decision-framework">RBQM and central monitoring</a> covered cross-site Key Risk Indicators and Quality Tolerance Limits, and <a href="/blog/protocol-deviation-ipd-triage-boundaries-and-shadow-pilot">protocol deviation triage</a> walked through Important Protocol Deviation classification feeding the Clinical Study Report. Site monitoring visits sit right between those two workflows. During an on-site or remote interim monitoring visit, a Clinical Research Associate (CRA) reviews source records against Electronic Data Capture (EDC) entries, checks informed consent and investigational product accountability, follows up on unresolved findings from prior visits, and writes the Monitoring Visit Report (MVR) that becomes an essential trial record.</p>
<p>MVR preparation is tedious work. A CRA finishes two days of source data verification (SDV), source data review (SDR), pharmacy checks, and investigator discussions, then spends hours assembling a structured report from Clinical Trial Management System (CTMS) logs, EDC query exports, and visit notes before the reporting deadline. Teams naturally ask whether a language model can draft the MVR narrative from visit artifacts so CRAs spend more time investigating real site issues. That is a sensible operational question, and it carries two specific risks when teams skip deterministic guardrails. First, a model asked to summarize visit notes often smooths sharp, recurring findings into polite status prose, softening an unresolved informed consent gap or a late Serious Adverse Event (SAE) report until it reads like routine administrative follow-up. Second, a model summarizing SDV progress can fabricate completion counts outside the actual sampled scope, turning a partial targeted sample into an overstated claim of full site verification.</p>
<p>My engineering position is straightforward. Keep every action-item aging calculation, repeat-finding counter, SDV and SDR completion tally, and mandatory Corrective and Preventive Action (CAPA) trigger inside deterministic, version-controlled code backed by CTMS and EDC records. Confine model-assisted drafting to a bounded read-only layer behind a single feature flag (<code>ENABLE_MVR_AI_ASSIST=false</code>) that emits <code>UNVERIFIED_DRAFT</code> prose with explicit visit, action-item, and subject or CRF pointers. That layer must never edit numeric counts, rewrite dates, or suppress escalation banners. Final report approval, escalation decisions, and CAPA sign-off stay exclusively with named human roles across CRA, Clinical Trial Manager (CTM), and Quality Assurance (QA) workflows.</p>
<p>On this site, <a href="/study-data">Study Data Pipeline (/study-data)</a> and <a href="/crf">CRF Studio (/crf)</a> illustrate how deterministic rule engines, structured form definitions, and auditable state checks behave in software. Treat both tools strictly as illustrative deterministic software examples rather than a clinical CTMS, EDC, or validated monitoring platform: they demonstrate how explicit rules and typed schemas avoid silent drift without implementing site visit scheduling, remote source access, or regulatory eTMF archiving.</p>

<h2>Primary regulatory authorities by legal status, jurisdiction, and scope</h2>
<p>Site monitoring discussions lose precision when teams lump binding statutes, nonbinding agency guidance, international consensus guidelines, draft AI proposals, and internal SOP habits into a single checklist. Separating each primary source by legal status, jurisdiction, and scope clarifies what is legally required, what reflects agency thinking, and what is an engineering design choice:</p>
<ul>
  <li>Binding U.S. federal regulations (21 CFR 312.50, 312.53(d), and 312.56(a) for drugs and biologics, and 21 CFR 812.40, 812.43(d), and 812.46 for investigational devices, U.S. jurisdiction, cited in the FDA April 2023 monitoring Q&amp;A): Require sponsors to ensure proper monitoring of clinical investigations, select qualified monitors, review ongoing investigations, and secure investigator adherence or discontinue shipments and participation when noncompliance persists.</li>
  <li>Nonbinding U.S. FDA final guidance (<a href="https://www.fda.gov/media/121479/download">A Risk-Based Approach to Monitoring of Clinical Investigations: Questions and Answers</a>, April 2023, nonbinding recommendations across CDER, CBER, CDRH, OCLiP, and ORA): Explains that SDV confirms efficacy and safety data match source records and should scale according to risk assessment focused on critical data and processes rather than frequent routine visits and exhaustive verification. Notes that centralized monitoring evaluates cross-site data and metadata to target on-site review, monitoring plans should define sampling plans, immediate escalation triggers, and systemic cross-site checks, significant issues require timely root cause analysis (RCA), prompt CAPA, risk assessment review, and stakeholder communication, and monitoring documentation should record the visit date, participants, reviewed activities, deficiencies, and planned or recommended actions with timely delivery to management and communication to the clinical investigator.</li>
  <li>Nonbinding U.S. FDA final guidance (<a href="https://www.fda.gov/media/116754/download">Oversight of Clinical Investigations: A Risk-Based Approach to Monitoring</a>, August 2013, nonbinding recommendations across CDER, CBER, CDRH, OGCP, and ORA): Describes on-site monitoring scope across data entry errors, source and CRF discrepancies, documentation existence, staff familiarity, protocol adherence, investigational product accountability, and investigator supervision. States that exhaustive SDV of every data point for every subject offers minimal benefit compared with targeted verification of critical data points, identifies critical processes including informed consent, eligibility, investigational product accountability, endpoints, safety assessments, SAE, death, and withdrawal reporting, and blinding maintenance, and expects monitoring reports to name responsible persons and anticipated completion dates in enough detail to verify adherence to the monitoring plan.</li>
  <li>International harmonized guideline (<a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH E6 Good Clinical Practice</a>, Step 4 consensus guideline recommended for adoption across ICH regions): Expects timely escalation and follow-up of trial issues. Defines monitoring to include SDR, SDV, data analytics, and on-site or remote visits with secure read-only source access performed by individuals independent of site clinical conduct, with visit frequency and sampling adjusted using prior results or insufficient data quality. Expects monitoring reports to summarize what was reviewed, significant findings, conclusions, required actions, follow-up on findings unresolved in previous reports, and escalated findings with recorded sponsor decisions and resolution. Addresses noncompliance that significantly affects or could affect participant rights, safety, well-being, or result reliability through RCA, CAPA, adequacy confirmation unless justified, regulatory or IRB/IEC notification for serious noncompliance, and consideration of site termination when noncompliance persists. Lists site monitoring reports and records of noncompliance, protocol deviations, and CAPAs as essential trial records.</li>
  <li>Nonbinding U.S. FDA draft guidance marked Draft, Not for Implementation (<a href="https://www.fda.gov/media/184830/download">Considerations for the Use of Artificial Intelligence to Support Regulatory Decision-Making for Drug and Biological Products</a>, January 2025, also listed on the <a href="https://www.fda.gov/regulatory-information/search-fda-guidance-documents/considerations-use-artificial-intelligence-support-regulatory-decision-making-drug-and-biological">FDA AI guidance page</a>, scoped to drug and biological products): Issued for comment only and not for implementation. Clarifies that operational efficiencies such as internal workflow drafting sit outside its regulatory decision-making scope only when they do not impact patient safety, drug quality, or clinical study reliability. For in-scope AI uses, proposes a 7-step risk-based credibility framework built on Context of Use, model influence, and decision consequence, and states that when a human is in the loop, credibility evaluation should assess the human-AI team rather than the model in isolation.</li>
  <li>Author engineering recommendations: The five-part workflow boundary table, deterministic aging and CAPA rule engine, read-only <code>UNVERIFIED_DRAFT</code> wrapper behind <code>ENABLE_MVR_AI_ASSIST=false</code>, synthetic failure-mode JSON gates, CRA/CTM/QA sign-off matrix, and unexecuted shadow-mode pilot thresholds below are engineering design recommendations built on top of those authorities.</li>
</ul>
<p>Keeping those layers distinct stops a common governance mistake. Drafting an MVR might look like a harmless internal efficiency at first glance, yet MVRs are essential trial records that document safety reporting, informed consent, unresolved prior deficiencies, and escalation decisions. If an AI drafting helper quietly drops a repeat consent failure or invents SDV coverage, it stops being a benign administrative convenience and starts affecting clinical study reliability and participant protection.</p>

<h2>Five-part workflow boundary across four site monitoring stages</h2>
<p>Most monitoring automation proposals blur data extraction, statistical or rule checks, narrative writing, and formal escalation into one opaque step. Splitting site monitoring into four operational stages and five explicit accountability columns makes clear where deterministic code must hold the line and where an optional read-only drafting layer can sit without write privileges.</p>

<table>
  <thead>
    <tr>
      <th>Monitoring stage</th>
      <th>Inputs</th>
      <th>Deterministic non-AI baseline</th>
      <th>Bounded read-only model output (<code>ENABLE_MVR_AI_ASSIST=false</code>)</th>
      <th>Human reviewer role</th>
      <th>Controlled record of truth</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>1. Targeted SDV and SDR sampling</td>
      <td>Approved Clinical Monitoring Plan (CMP), critical data and process list, site enrollment roster, prior visit error rates, and EDC form completion exports.</td>
      <td>Versioned sampling engine selecting subjects, visits, and critical CRF domains per CMP rules, adaptive sample expansion when prior error thresholds trip, and exact counts of planned versus completed SDV and SDR items.</td>
      <td>Drafts a plain-language pre-visit briefing summarizing why deterministic sampling expanded for specific domains, tagged <code>UNVERIFIED_DRAFT</code> with visit and subject pointers. Never changes sample size, subject selection, or completion counts.</td>
      <td>Lead CRA (pre-visit preparation) and CTM (approval of any CMP sampling adjustment).</td>
      <td>Approved CMP, deterministic sampling manifest stored in CTMS, and time-stamped EDC SDV status logs.</td>
    </tr>
    <tr>
      <td>2. MVR narrative drafting</td>
      <td>Structured CTMS visit checklist, EDC SDV/SDR completion counts, open query summary, investigational product accountability log, and CRA visit notes.</td>
      <td>Structured MVR template pre-populated directly from CTMS and EDC fields (visit dates, attendees, exact SDV/SDR ratios, open action items, and immutable escalation banners).</td>
      <td>Assembles narrative paragraphs from CRA notes and structured visit facts into an isolated <code>UNVERIFIED_DRAFT</code> staging field with inline pointers to visit IDs, action-item IDs, and subject or CRF identifiers. Zero write access to numeric tables or status fields.</td>
      <td>Authoring CRA (line-by-line factual verification and edits) and CTM or MVR Reviewer (completeness and quality review).</td>
      <td>Signed and finalized MVR archived in the validated CTMS and electronic Trial Master File (eTMF), plus follow-up letter sent to the Principal Investigator.</td>
    </tr>
    <tr>
      <td>3. Cross-visit action-item aging</td>
      <td>Prior finalized MVRs, open CTMS action-item ledger, target due dates, responsible owners, and site closure evidence uploaded since the previous visit.</td>
      <td>Deterministic calendar-day aging math from open date and due date, overdue status flags, repeat-finding counters across consecutive visits, and mandatory carry-forward locks blocking MVR closure when prior open items are omitted.</td>
      <td>Groups related open items by site process area (consent, pharmacy, lab) to aid CRA discussion prep, tagged <code>UNVERIFIED_DRAFT</code> with exact action-item IDs. Never recalculates aging days, alters due dates, or marks items resolved.</td>
      <td>CRA (verifies site remediation evidence) and CTM (reviews overdue trends and owner assignments).</td>
      <td>CTMS action-item and issue-management tracker with time-stamped status transitions and closure evidence links.</td>
    </tr>
    <tr>
      <td>4. Deterministic CAPA escalation triggers</td>
      <td>CTMS issue severity tags, EDC safety and consent dates, protocol deviation logs, blinding access logs, and cross-visit repeat-finding counters.</td>
      <td>Hard rule engine firing mandatory escalation banners and CAPA workflow drafts for any consent gap, unrecorded or late SAE, eligibility violation, blinding breach, or unresolved repeat finding across two or more visits.</td>
      <td>None in trigger evaluation or banner display. Optional offline read-only helper may organize timeline chronology for an already-opened RCA packet, tagged <code>UNVERIFIED_DRAFT</code>. Never suppresses, downgrades, or closes an escalation banner.</td>
      <td>CTM (initial triage and cross-site systemic check), Medical Monitor (safety and eligibility impact), and QA Lead (CAPA approval, adequacy check, and regulatory or IRB/IEC notification review).</td>
      <td>Validated eQMS CAPA record, documented RCA, sponsor decision log, adequacy verification record, and regulatory or IRB/IEC notification file when applicable.</td>
    </tr>
  </tbody>
</table>

<p>Notice how little ambiguity remains once the table is written down. Every count, date, carry-forward check, and escalation banner comes from deterministic CTMS and EDC code. If a team disables the language model entirely, the entire monitoring lifecycle still executes on schedule with zero missing regulatory fields.</p>

<h2>What deterministic code must own before a model writes one sentence</h2>
<p>In site monitoring software, numbers and escalation states are not prose style choices. They are operational facts that determine whether a sponsor meets its oversight obligations under 21 CFR 312, 21 CFR 812, and ICH E6. Four calculations must stay strictly deterministic and read-only to any model layer:</p>
<ul>
  <li>Action-item aging math: Compute days open and days overdue directly from ISO-8601 UTC timestamps stored in the CTMS ledger. Never let a model estimate "about three weeks overdue" from free-text visit notes, because off-by-one or stale date phrasing hides breached escalation windows.</li>
  <li>Repeat-finding counters: Link each new deficiency to its canonical process category and prior action-item ID so the system counts consecutive visits with the same unresolved defect mechanically. ICH E6 explicitly expects monitoring reports to follow up on findings unresolved in previous reports, and a deterministic counter guarantees a third consecutive consent error cannot be reworded as a fresh isolated slip.</li>
  <li>SDV and SDR completion counts: Pull planned sample sizes, verified subject counts, and verified CRF page counts straight from EDC audit tables and the CMP sampling manifest. Render those counts in locked template fields that the drafting model can read for context but never overwrite.</li>
  <li>Mandatory CAPA escalation triggers: Evaluate deterministic predicates on every visit save and issue update. Five categories should fire an un-suppressible escalation banner and open a mandatory CTM and QA review task: informed consent gaps (missing signature, wrong protocol version, or procedures performed before consent), unrecorded or late SAEs missing protocol reporting windows, eligibility violations enrolling an ineligible participant, blinding breaches exposing treatment allocation, and unresolved repeat findings carried across two or more monitoring visits.</li>
</ul>
<p>When model-assisted drafting runs behind <code>ENABLE_MVR_AI_ASSIST=false</code>, it operates strictly as a read-only consumer of those deterministic outputs. Every model-generated paragraph is labeled <code>UNVERIFIED_DRAFT</code>, restricted to a staging pane outside the locked summary tables, and required to attach explicit pointers (<code>visit_id</code>, <code>action_item_id</code>, and <code>subject_id</code> or <code>crf_page_id</code>) to every factual statement. If the model omits a mandatory pointer or emits text contradicting a locked count or active CAPA banner, the deterministic validation gate rejects the draft before the CRA can copy it into the report body.</p>

<h2>Worked synthetic example: SYN-ONC-412, Site 118, Visit IMV-04</h2>
<p>To see how both failure modes behave in practice, consider a synthetic monitoring record from fictional Phase 3 oncology trial <code>SYN-ONC-412</code>, Site <code>118</code>, during Interim Monitoring Visit <code>IMV-04</code>. Under the fictional CMP, Site <code>118</code> has 18 enrolled subjects and sits on a targeted SDV tier sampling 6 critical-path subjects (33.3 percent of enrollment) for full consent, eligibility, SAE, and primary tumor-assessment verification. At prior visits <code>IMV-02</code> and <code>IMV-03</code>, the CRA opened Action Item <code>AI-118-07</code> for missing re-consent signatures on Protocol Amendment 3 for 2 subjects. During <code>IMV-04</code>, the CRA confirms 1 subject still lacks a signed Amendment 3 re-consent (marking a third consecutive visit unresolved, 64 days overdue) and discovers an unrecorded Grade 3 febrile neutropenia hospitalization for Subject <code>118-014</code> that occurred 11 days earlier without EDC SAE entry. Meanwhile, only 4 of the 6 sampled subjects have completed SDV during the visit because two source binders were locked in clinic archiving.</p>
<p>Two realistic failures emerge when an unconstrained drafting prompt summarizes the visit notes without deterministic verification gates:</p>
<ol>
  <li>Narrative smoothing of a repeat consent gap and late SAE finding: Trained to produce crisp, reassuring executive prose, the model compresses Action Item <code>AI-118-07</code> and Subject <code>118-014</code>'s hospitalization into a mild summary stating that "consent documentation follow-up is progressing steadily with minor administrative delays and safety updates are being coordinated with the site coordinator." That single sentence conceals a 64-day overdue repeat informed consent gap and an 11-day late unrecorded SAE, both of which demand immediate escalation, RCA, and CAPA review.</li>
  <li>SDV count fabrication outside the sampled scope: Seeing "18 enrolled subjects" in the site header and "no major discrepancies in reviewed charts" in one note, the model writes that "all 18 enrolled subjects underwent source data verification during IMV-04." In reality, only 6 subjects were in the targeted CMP sample and only 4 of those 6 finished SDV on site, leaving 2 sampled subjects incomplete and 12 unsampled subjects untouched.</li>
</ol>
<p>The synthetic JSON artifact below shows how the deterministic tracker and validation gate intercept both model drafts, lock the true counts, and keep the mandatory CAPA banner active:</p>

<pre><code class="language-json">{
  "study_id": "SYN-ONC-412",
  "site_id": "118",
  "visit_id": "IMV-04",
  "synthetic_record": true,
  "feature_flag": "ENABLE_MVR_AI_ASSIST=false",
  "deterministic_ctms_edc_snapshot": {
    "enrolled_subjects": 18,
    "cmp_sdv_sample_target_subjects": 6,
    "sdv_completed_subjects": 4,
    "sdv_incomplete_subjects": 2,
    "open_action_items": [
      {
        "action_item_id": "AI-118-07",
        "category": "INFORMED_CONSENT_GAP",
        "subject_id": "118-009",
        "first_opened_visit": "IMV-02",
        "consecutive_unresolved_visits": 3,
        "days_overdue": 64,
        "mandatory_capa_trigger": true
      },
      {
        "action_item_id": "AI-118-19",
        "category": "UNRECORDED_LATE_SAE",
        "subject_id": "118-014",
        "crf_page_id": "AE_SAE_LOG",
        "days_since_event_onset": 11,
        "protocol_sae_window_hours": 24,
        "mandatory_capa_trigger": true
      }
    ],
    "active_escalation_banners": [
      "MANDATORY_CAPA_REPEAT_CONSENT_GAP",
      "MANDATORY_CAPA_LATE_UNRECORDED_SAE"
    ]
  },
  "ai_unverified_draft_mvr": {
    "status": "UNVERIFIED_DRAFT",
    "draft_summary": "Site 118 is progressing well. Consent documentation follow-up is moving forward with minor administrative delays, safety updates are being coordinated with site staff, and all 18 enrolled subjects underwent source data verification during IMV-04.",
    "pointers_attached": []
  },
  "deterministic_validation_gate": {
    "status": "REJECT_DRAFT_AND_LOCK_ESCALATION",
    "violations_detected": [
      {
        "rule": "MISSING_MANDATORY_RECORD_POINTERS",
        "detail": "Draft omits required visit_id, action_item_id, and subject_id pointers for AI-118-07 and AI-118-19."
      },
      {
        "rule": "NARRATIVE_SMOOTHING_OF_CAPA_TRIGGER",
        "detail": "Active CAPA triggers (64-day repeat consent gap on 118-009 and 11-day late unrecorded SAE on 118-014) are softened without explicit severity, aging, or escalation language."
      },
      {
        "rule": "SDV_COUNT_FABRICATION_OUTSIDE_SCOPE",
        "detail": "Draft claims 18 subjects source-verified, contradicting deterministic EDC count of 4 completed out of 6 sampled subjects (18 total enrolled)."
      }
    ],
    "suppressed_banners": [],
    "required_human_action": "Discard rejected draft, retain locked CTMS/EDC counts and active CAPA banners, require CRA to author factual findings directly from verified source logs, and route AI-118-07 and AI-118-19 to CTM, Medical Monitor, and QA within 24 hours."
  }
}</code></pre>

<p>Look at why the deterministic gate catches both defects with zero ambiguity. It does not try to judge writing elegance. It compares the draft against three hard facts already present in CTMS and EDC: mandatory pointer presence for every open CAPA-triggering action item, exact numeric parity against <code>sdv_completed_subjects</code> and <code>cmp_sdv_sample_target_subjects</code>, and strict immutability of <code>active_escalation_banners</code>. Even if the model invents reassuring phrasing, the banner stays pinned at the top of the MVR and blocks routine approval until CTM and QA sign off on the escalation record.</p>

<h2>Deterministic controls versus unconstrained AI drafting</h2>
<p>When study teams ask whether better prompt instructions alone can prevent smoothing or count drift, the practical answer is no. Prompts are soft guidance inside a probabilistic generator, whereas monitoring documentation must withstand sponsor audits and regulatory inspection. The comparison below maps each monitoring hazard to the deterministic control that neutralizes it:</p>

<table>
  <thead>
    <tr>
      <th>Monitoring hazard</th>
      <th>Unconstrained AI behavior</th>
      <th>Deterministic control</th>
      <th>Why the deterministic check wins</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Narrative smoothing of critical or repeat findings</td>
      <td>Summarizes recurring consent gaps or late SAEs as minor administrative follow-up to keep tone polite.</td>
      <td>Locked escalation banners plus mandatory carry-forward fields bound to repeat-finding counters and CAPA predicates.</td>
      <td>Prevents severe safety or rights findings from disappearing into soft prose and enforces ICH E6 prior-finding follow-up.</td>
    </tr>
    <tr>
      <td>SDV or SDR count fabrication</td>
      <td>Conflates total enrolled subjects with sampled or completed verification counts across visit notes.</td>
      <td>Read-only EDC and CTMS summary tables populated straight from audit logs, paired with numeric parity checks.</td>
      <td>Preserves exact targeted sampling scope and prevents false verification claims in essential trial records.</td>
    </tr>
    <tr>
      <td>Silent action-item aging drift</td>
      <td>Paraphrases due dates loosely or drops aging history when summarizing a multi-visit thread.</td>
      <td>UTC calendar-day aging engine computing exact days open and overdue directly from CTMS ledger timestamps.</td>
      <td>Makes overdue thresholds objective and auditable across CRA handoffs and site transitions.</td>
    </tr>
    <tr>
      <td>Missed cross-site systemic check</td>
      <td>Focuses narrowly on one site's visit notes without checking whether the same defect appears across other sites.</td>
      <td>Cross-site query aggregating identical deviation and action-item codes across all active study sites whenever a CAPA trigger fires.</td>
      <td>Directly supports FDA monitoring guidance expectations to assess whether a site issue reflects a systemic trial problem.</td>
    </tr>
  </tbody>
</table>

<h2>CRA, CTM, and QA approval boundaries and single-flag fallback</h2>
<p>Under 21 CFR 312, 21 CFR 812, FDA risk-based monitoring guidance, and ICH E6, accountability for site oversight sits with qualified human personnel, never with a drafting assistant. Separating authority across CRA, CTM, and QA keeps every review step explicit:</p>
<ul>
  <li>Clinical Research Associate (CRA): Performs on-site or remote SDV and SDR against source records, verifies investigational product accountability and site documentation, enters factual findings and action items into CTMS, reviews or discards any <code>UNVERIFIED_DRAFT</code> text against primary records, and signs the draft MVR as the author responsible for factual accuracy.</li>
  <li>Clinical Trial Manager (CTM) or designated MVR Reviewer: Reviews the MVR against the CMP, verifies that every unresolved prior finding and overdue action item is carried forward with a named owner and target completion date, checks whether a site finding reflects a cross-site systemic trend, approves routine MVRs for filing in eTMF, and initiates formal escalation to Medical Monitor and QA when any mandatory trigger fires.</li>
  <li>Quality Assurance (QA) Lead: Reviews mandatory CAPA triggers (consent gaps, unrecorded or late SAEs, eligibility violations, blinding breaches, and unresolved repeat findings), approves RCA scope and CAPA plans in the validated eQMS, verifies CAPA adequacy unless formally justified, determines whether serious noncompliance requires regulatory authority or IRB/IEC notification, and advises sponsor leadership when persistent noncompliance warrants site suspension or termination.</li>
</ul>
<p>To keep monitoring operations resilient when a model is wrong, uncertain, slow, or disabled for QA review, wire the entire read-only MVR drafting helper behind one configuration flag: <code>ENABLE_MVR_AI_ASSIST=false</code>. That flag defaults to <code>false</code> across all environments and provides an immediate fallback path:</p>
<ul>
  <li>When <code>ENABLE_MVR_AI_ASSIST=false</code>, CRAs continue using deterministic CTMS MVR templates pre-filled with locked EDC SDV/SDR counts, open action-item aging tables, repeat-finding counters, and mandatory CAPA banners.</li>
  <li>If a CRA sees an uncertain or contradictory draft, or if QA flips the flag off after a validation gate catches narrative smoothing or count fabrication, no CTMS tables, EDC SDV records, or CAPA workflows break. The team simply completes the MVR directly inside the deterministic CTMS and EDC trackers.</li>
  <li>Because zero essential trial records depend on the AI layer to generate required fields, disabling the assistant never delays MVR submission deadlines or investigator follow-up letters.</li>
</ul>

<h2>Unexecuted shadow-mode pilot specification</h2>
<p>Before enabling read-only MVR drafting for any active study team, test the human-AI workflow in an isolated shadow mode against your current manual and deterministic baseline. The specification below is an unexecuted design proposal. No pilot has been executed, and zero accuracy, error-rate, or time-saving results are reported here.</p>

<table>
  <thead>
    <tr>
      <th>Pilot dimension</th>
      <th>Proposed shadow-mode specification (unexecuted)</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Comparator</td>
      <td>Keep production monitoring unchanged: CRAs author MVRs directly from deterministic CTMS and EDC trackers, and CTMs and QA review and approve those reports under the existing CMP. In parallel, run the read-only drafting layer behind <code>ENABLE_MVR_AI_ASSIST=false</code> in a shadow queue on identical closed visit snapshots, then have blinded secondary reviewers score both outputs and evaluate human-AI team performance on a controlled review subset.</td>
    </tr>
    <tr>
      <td>Critical miss</td>
      <td>Any omission, downgrade, or narrative smoothing of a mandatory CAPA trigger, including an informed consent gap, an unrecorded or late SAE, an eligibility violation, a blinding breach, or an unresolved repeat finding carried from a prior visit, or any failure to surface an active escalation banner.</td>
    </tr>
    <tr>
      <td>Factual or count mismatch</td>
      <td>Any discrepancy between the draft and deterministic CTMS or EDC records on visit dates, attendee names, SDV or SDR planned versus completed counts, action-item aging days, target due dates, or responsible owners.</td>
    </tr>
    <tr>
      <td>Unsupported claim</td>
      <td>Any statement in the draft that lacks a valid pointer to a <code>visit_id</code>, <code>action_item_id</code>, or <code>subject_id</code> / <code>crf_page_id</code>, asserts source verification outside the sampled scope, or invents site remediation commitments not recorded in visit notes.</td>
    </tr>
    <tr>
      <td>Human-AI team evaluation</td>
      <td>Following the human-in-the-loop credibility principle in FDA draft AI guidance, measure the combined CRA-plus-draft team rather than raw model output alone. Track end-to-end MVR authoring and CTM review duration, edit distance, and seeded-defect catch rates (deliberately planting subtle count or smoothing errors in test packets) to detect reviewer rubber-stamping.</td>
    </tr>
    <tr>
      <td>Stop and redesign thresholds</td>
      <td>Halt promotion out of shadow mode and require redesign immediately if any of three numeric gates trip: (1) any critical miss occurs across the shadow cohort (strict zero tolerance), (2) the factual count or date mismatch rate exceeds 2 percent of audited MVR fields, or (3) net CRA plus CTM review-time savings are absent across two consecutive monitoring cycles or seeded-defect audits show reviewer rubber-stamping (reviewers accepting inaccurate drafts without correction).</td>
    </tr>
  </tbody>
</table>

<p>Those three stop rules cover both sides of clinical risk. Zero tolerance on critical misses protects participants and essential trial records from softened safety or consent findings. The 2 percent ceiling on count or date mismatches stops low-grade numerical noise from eroding CTM trust. Finally, measuring the human-AI team for both review-time savings and rubber-stamping catches the quiet failure mode where a fluent draft saves zero real minutes because reviewers must cross-check every sentence, or worse, lulls tired reviewers into signing off on an error they would have caught when writing from scratch.</p>

<h2>Keeping site monitoring grounded in verifiable records</h2>
<p>Site monitoring exists to protect participants and verify that trial data match real clinical source records. Deterministic CTMS trackers, EDC SDV counters, calendar-day aging rules, repeat-finding carry-forward locks, and mandatory CAPA triggers already handle the mechanical parts of that work reliably. Keeping read-only MVR drafting behind <code>ENABLE_MVR_AI_ASSIST=false</code>, tagged <code>UNVERIFIED_DRAFT</code> with strict record pointers and zero write access to counts or escalation banners, lets clinical operations teams test whether narrative assistance genuinely helps without risking smoothed safety findings or fabricated verification totals.</p>

<h2>References</h2>
<ul>
  <li><a href="https://www.fda.gov/media/121479/download">FDA A Risk-Based Approach to Monitoring of Clinical Investigations: Questions and Answers</a>: Nonbinding U.S. FDA final guidance (April 2023) citing binding 21 CFR 312 and 21 CFR 812 monitoring obligations and covering risk-based SDV scope, centralized monitoring, sampling plans, escalation triggers, cross-site systemic checks, RCA and CAPA expectations, and MVR documentation elements.</li>
  <li><a href="https://www.fda.gov/media/116754/download">FDA Oversight of Clinical Investigations: A Risk-Based Approach to Monitoring</a>: Nonbinding U.S. FDA final guidance (August 2013) covering on-site monitoring scope, targeted SDV over exhaustive SDV, critical data and processes (consent, eligibility, IP accountability, endpoints, SAEs, blinding), and MVR tracking of responsible persons and completion dates.</li>
  <li><a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH Harmonised Guideline: Guideline for Good Clinical Practice (ICH E6)</a>: International harmonized consensus guideline covering timely issue escalation, SDR, SDV, on-site and remote monitoring, adaptive sampling, MVR requirements including follow-up on prior unresolved findings, noncompliance RCA and CAPA, serious noncompliance notification, and essential trial record status.</li>
  <li><a href="https://www.fda.gov/media/184830/download">FDA Considerations for the Use of Artificial Intelligence to Support Regulatory Decision-Making for Drug and Biological Products</a> (<a href="https://www.fda.gov/regulatory-information/search-fda-guidance-documents/considerations-use-artificial-intelligence-support-regulatory-decision-making-drug-and-biological">guidance overview page</a>): Nonbinding U.S. FDA draft guidance (January 2025, Draft, Not for Implementation, scoped to drug and biological products) covering operational-efficiency scope boundaries, the 7-step risk-based credibility framework, and human-AI team evaluation.</li>
</ul>
`,
};
