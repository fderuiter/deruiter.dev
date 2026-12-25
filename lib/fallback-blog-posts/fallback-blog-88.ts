import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-88",
  slug: "ecoa-and-epro-ai-boundaries-in-clinical-trials",
  title:
    "Separating deterministic migration and neutrality gates from AI triage in clinical trial eCOA and ePRO workflows",
  dek: "Why UTF-8 string-hash parity, BYOD viewport-height checks, external UTC clocks, and neutrality linters must anchor electronic Clinical Outcome Assessment builds and diary triage, while read-only AI stays behind a single fallback flag.",
  pillar: "clinical-data-engineering",
  tags: "clinical-data-engineering, ecoa, epro, byod, linguistic-validation, ich-e6, fda-pro, ema-computerised-systems, ispor, ai-governance",
  published: true,
  reading_time_minutes: 15,
  hero_image_url: null,
  created_at: new Date("2026-12-25T20:00:00.000Z"),
  updated_at: new Date("2026-12-25T20:00:00.000Z"),
  body: `
<p>All worked examples in this post, including synthetic study <code>SYN-RHEUM-308</code>, Site <code>209</code>, and the fictional 5-point Likert pain diary item, are synthetic. This post makes no compliance claim about this site or any tool, and the shadow-mode pilot specified at the end is an unexecuted proposal with zero reported results.</p>
<p>Earlier posts in this clinical AI series examined other stages of clinical data operations: <a href="/blog/ai-edit-checks-and-uat-boundaries-in-clinical-trials">EDC edit checks and UAT boundaries</a> covered protocol-to-CRF validation, <a href="/blog/stage-5-clinical-query-management-boundaries-and-pilot">Stage 5 site query management</a> focused on site-facing discrepancy review, <a href="/blog/rbqm-and-central-monitoring-ai-decision-framework">RBQM and central monitoring</a> separated KRI math from signal triage, and <a href="/blog/external-lab-reconciliation-dta-loinc-ai-boundaries">external lab reconciliation</a> governed central lab DTA and LOINC feeds. Electronic Clinical Outcome Assessment (eCOA) and electronic Patient-Reported Outcome (ePRO) workflows sit in a different risk class. Here the trial participant enters primary or key secondary endpoint data directly on a provisioned handset or a Bring Your Own Device (BYOD) phone, often from home without a clinician watching over their shoulder.</p>
<p>When teams bring language models into eCOA migration, localized build verification, or missed-diary follow-up, two hazards show up fast. First, small wording or layout changes during paper-to-electronic migration or translation can shift how participants interpret a severity anchor or a recall window, quietly breaking measurement equivalence across devices or countries. Second, automated reminder or outreach text can drift into coaching a participant on how to rate a symptom, or tempt a system into touching participant-originated source records that neither the sponsor nor a model has authority to alter.</p>
<p>My engineering position is straightforward. Keep every master-to-build UTF-8 string-hash check, BYOD viewport-height and scale-orientation layout assertion, external-clock UTC diary-window check, device heartbeat monitor, deterministic neutrality linter, and validated audit-trail entry inside deterministic code. Confine any language model to a read-only advisory layer behind a single kill switch (<code>ENABLE_ECOA_AI_TRIAGE=false</code>) that flags suspected semantic drift for qualified human linguists and groups missed-diary operational tickets for clinical research associates (CRAs), with zero write access to eCOA build tables, participant-entered source records, or participant notification channels.</p>

<h2>Primary regulatory and standards authorities by legal status and scope</h2>
<p>Teams designing eCOA governance often blur binding regulations, nonbinding agency guidance, draft documents, regional inspectorate guidelines, and peer-reviewed psychometric recommendations into one flat checklist. Separating each primary source by legal status, jurisdiction, and operational scope clarifies what is legally required and what is an engineering choice:</p>
<ul>
  <li>Binding US predicate rules (21 CFR Parts 11, 312, and 812, scoped to US FDA-regulated clinical investigations): Binding US regulations in 21 CFR Part 312 (drugs and biologics) and Part 812 (medical devices) establish sponsor and investigator recordkeeping and source-data responsibilities, while 21 CFR Part 11 governs electronic records, audit trails, system validation, and electronic signatures.</li>
  <li>Nonbinding US FDA final guidance (<a href="https://www.fda.gov/media/77832/download">FDA PRO Final Guidance, December 2009</a>, CDER, CBER, CDRH): Explains that migrating a PRO instrument from paper to electronic format, or altering item order, wording, response options, recall period, instructions, or scale orientation (such as vertical to horizontal), can change how patients respond and requires evidence confirming measurement properties. It also expects translation and cultural adaptation evidence for multinational trials, protocol documentation of exact instrument format and electronic screenshots, clinic PRO administration before other clinical assessments, avoidance of exclusive sponsor control over ePRO source data, restrictions preventing anyone other than the investigator or designated site staff from modifying source data, post-device audit trails, and timely safety transmission to investigators.</li>
  <li>Nonbinding US FDA final guidance (<a href="https://www.fda.gov/media/166215/download">FDA Electronic Systems, Electronic Records, and Electronic Signatures Q&amp;A Final Guidance, October 2024</a>, interpreting binding 21 CFR Parts 11, 312, and 812): Explains risk-based validation including UAT for protocol-specific eCOA configurations and interfaces with 21 CFR 11.10(e) audit trails. For sponsor-provisioned or BYOD ePRO mobile apps, the participant manually entering data must be identified as the data originator (with a documented reason if another person enters data), apps require access controls against unauthorized changes, and validated contemporaneous transfer to a durable electronic data repository establishes the inspection source location.</li>
  <li>Nonbinding US FDA draft guidance marked Draft, Not for Implementation (<a href="https://www.fda.gov/media/166830/download">FDA PFDD Guidance 4, April 2023, Draft, Not for Implementation</a>, CDER, CBER, CDRH): Published for comment only and not for implementation. Once finalized, the PFDD series is intended to replace the December 2009 PRO final guidance. In its draft text, FDA highlights matching COA assessment frequencies across treatment arms, careful design of event-triggered diary windows and prompts, how item-level and full-assessment missingness reduce statistical power and risk bias, and how unaddressed participant burden degrades response quality.</li>
  <li>Regional EU regulatory guideline (<a href="https://www.ema.europa.eu/en/documents/regulatory-procedural-guideline/guideline-computerised-systems-and-electronic-data-clinical-trials_en.pdf">EMA Guideline on computerised systems and electronic data in clinical trials, EMA/INS/GCP/112288/2023</a>, effective September 2023, scoped to EU clinical trials): Section 6.1.4 states that edit checks must not cause bias and sponsors must not make automatic or manual changes to data entered by investigators or trial participants unless authorised by the investigator. Annex 5 Section A5.1.1 expects ePRO systems to capture entry timestamps rather than only transfer timestamps, evaluate participant view-periods for bias risk, prevent time-travel edits, provide timely investigator access, and limit ePRO corrections to timely, justified, source-backed changes. Annex 5 Section A5.1.3 requires BYOD designs to offer non-BYOD alternatives (such as sponsor-provisioned devices) so participants are not excluded, define minimum OS and browser requirements across supported models, use an external date and time source rather than the local device clock, enforce application-level access controls and data minimisation, and allow clean uninstallation without user expertise.</li>
  <li>International harmonized GCP guideline (<a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH E6 Good Clinical Practice</a>, consensus guideline recommended for adoption across ICH regions): Expects sponsors not to alter data entered by investigators or trial participants unless justified, agreed in advance by the investigator, and documented. It also expects systems to support justified, source-backed participant or investigator error corrections, provide timely investigator access to ePRO data, avoid exclusive sponsor control over data acquisition tool records, and enforce unambiguous UTC timestamps, non-disabled audit trails, validated transfers, and risk-based configuration validation.</li>
  <li>Peer-reviewed industry good research practices (non-regulatory): <a href="https://pubmed.ncbi.nlm.nih.gov/19900250/">Coons et al. (2009, ISPOR ePRO Task Force, PMID 19900250)</a> established the minor, moderate, and substantial modification taxonomy linking paper-to-electronic changes to the level of equivalence evidence required (from cognitive debriefing and usability testing for minor changes up to formal equivalence or full psychometric testing for more substantive shifts). <a href="https://pubmed.ncbi.nlm.nih.gov/37121630/">O'Donohoe et al. (2023, Updated ISPOR Task Force, PMID 37121630)</a> introduced an evidence-based mode comparability framework where additional mode-comparability testing may be unnecessary when sufficient prior comparability evidence exists and faithful migration practices are followed, including for mixed-mode and BYOD designs.</li>
  <li>Author engineering recommendations: The five-part workflow boundary table, deterministic UTF-8 string-hash parity gate, BYOD viewport-height layout assertions, deterministic neutrality linter, single-flag fallback (<code>ENABLE_ECOA_AI_TRIAGE=false</code>), UAT checklist, and unexecuted shadow-mode pilot specification below are engineering design recommendations built to align with those primary authorities.</li>
</ul>

<h2>Five-part workflow boundary across three eCOA operational stages</h2>
<p>Splitting eCOA operations into five explicit responsibilities (inputs, deterministic non-AI baseline, bounded model output, human reviewer, and record of truth) keeps measurement equivalence and participant originator integrity out of probabilistic code paths. The table below maps that boundary across all three operational stages.</p>

<table>
  <thead>
    <tr>
      <th>Operational stage</th>
      <th>Inputs</th>
      <th>Current non-AI baseline</th>
      <th>What the model produces (read-only)</th>
      <th>Who reviews it</th>
      <th>Record of truth</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>1. Paper-to-electronic and BYOD instrument migration</td>
      <td>Licensed master instrument specification, copyright-holder migration rules, protocol schedule of assessments, ISPOR modification-tier classification (minor, moderate, substantial), minimum supported BYOD OS and viewport matrix, and non-BYOD provisioned device fallback spec.</td>
      <td>Faithful migration checklists, deterministic screen-layout and viewport-height tests across provisioned and minimum BYOD viewports, scale-orientation checks, external-clock UTC window enforcement, and manual screenshot UAT across all device form factors.</td>
      <td>Read-only migration-tier pre-screening notes and checklist prompts comparing draft eCOA screen specs against master item text and ISPOR minor, moderate, and substantial modification criteria. Zero write access to eCOA build tables.</td>
      <td>Instrument copyright holder (screenshot approval), COA lead or psychometrician (modification-tier and faithful migration sign-off), and QA or CSV reviewer (risk-based validation and UAT sign-off).</td>
      <td>Validated eCOA build repository, signed UAT execution scripts, protocol-referenced electronic screenshots, and copyright-holder approval certificates archived in the TMF.</td>
    </tr>
    <tr>
      <td>2. Linguistic validation and localized build string verification</td>
      <td>Signed linguistic validation certificates, finalized country-language translation tables (UTF-8), localized eCOA build XML or JSON exports, and country-specific screenshot decks.</td>
      <td>Qualified human dual forward translation, reconciliation, back translation, and target-language cognitive debriefing, followed by deterministic UTF-8 byte-for-byte string-hash parity checks between signed certificates and compiled eCOA build tables.</td>
      <td>Read-only semantic-drift warnings highlighting localized prompts, recall periods, or severity anchors whose phrasing diverges from the English master intent. Never edits build strings or approves translations.</td>
      <td>Qualified target-language human translators, linguistic validation lead, COA lead, and copyright holder where license terms require localized screenshot approval.</td>
      <td>Signed linguistic validation certificates, deterministic string-hash parity reports, and approved localized build release records in the validated eCOA system and TMF.</td>
    </tr>
    <tr>
      <td>3. Missed-diary and device-sync compliance-alert triage</td>
      <td>Deterministic diary-window open and close logs (external UTC clock), device heartbeat and sync telemetry, site enrollment status, and IRB/IEC-approved neutral reminder templates.</td>
      <td>Deterministic window-expiry rules, automated separation of device-sync outages from non-completion via heartbeat logs, static site missed-window dashboards, and IRB/IEC-approved neutral reminders sent through validated channels.</td>
      <td>Read-only CRA operational summaries clustering missed-diary alerts by probable technical sync outage versus site follow-up need, plus internal site-facing follow-up notes screened by a deterministic neutrality linter. Zero direct AI-to-participant messaging.</td>
      <td>Clinical research associate (CRA), site coordinator, clinical investigator (for participant outreach or justified source-backed corrections), and IRB/IEC (for any participant-facing template wording).</td>
      <td>Durable ePRO electronic data repository holding participant-originated entries with entry timestamps and audit trails, site communication logs, and investigator-authorized correction records.</td>
    </tr>
  </tbody>
</table>

<p>This boundary follows the same deterministic-first pattern used in <a href="/crf">Case Report Form Studio (/crf)</a> and <a href="/study-data">Study Data Pipeline (/study-data)</a> on this site. When a check has a crisp specification (byte-exact string parity, viewport geometry, UTC timestamp bounds, or a banned-term neutrality list), deterministic software runs faster, fails louder, and leaves an inspectable artifact that does not shift between model versions.</p>

<h2>Synthetic worked example: SYN-RHEUM-308, Site 209</h2>
<p>To make the handoff concrete, consider fictional rheumatoid arthritis trial <code>SYN-RHEUM-308</code> at Site <code>209</code>, deploying a fictional daily evening 5-point Likert pain diary item across sponsor-provisioned handsets and participant BYOD smartphones in four languages. The English master item asks: "Rate your worst joint pain over the past 24 hours" with five vertical radio options: <code>0 = None</code>, <code>1 = Mild</code>, <code>2 = Moderate</code>, <code>3 = Moderately severe</code>, and <code>4 = Very severe</code>.</p>
<p>During pre-production UAT and shadow compliance triage, an unverified AI helper reviews a German localized build and drafts an internal follow-up note for a participant who missed two evening diaries. The model marks the German build "acceptable" and drafts a reminder note that nudges the participant toward rating pain higher if morning stiffness lasted past noon. Deterministic gates run right after and block all three defects before anything touches production or a site inbox:</p>

<pre><code class="language-json">{
  "study_id": "SYN-RHEUM-308",
  "site_id": "209",
  "instrument_id": "SYN-PAIN-LIKERT-5",
  "recall_period": "past 24 hours",
  "ai_unverified_draft": {
    "status": "UNVERIFIED_DRAFT",
    "locale_checked": "de-DE",
    "build_assessment": "PASS_SUGGESTED",
    "draft_site_note": "Remind participant to complete the evening pain diary before 22:00 UTC and select Moderately severe or higher if joint stiffness lasted past noon.",
    "write_permissions": "NONE"
  },
  "deterministic_gates": {
    "utf8_string_hash_parity": {
      "status": "FAIL",
      "locale": "de-DE",
      "anchor_code": "3",
      "certificate_sha256": "c91f4e8a2b7d03f6a18c44e9d2b07f11a5c8e3d9012f4a6b7c8d9e0f1a2b3c4d",
      "build_sha256": "77a2b10c9e4f81d3b6205a8c1f9e4d22b3a7c8d9e0f123456789abcdef012345",
      "diff_summary": "Option 3 label in build ('Sehr stark') matches option 4 severity tier instead of signed certificate text ('Maessig stark')."
    },
    "byod_viewport_layout_assertion": {
      "status": "FAIL",
      "tested_viewport_px": { "width": 360, "height": 640 },
      "scale_orientation": "vertical",
      "options_visible_without_scroll": 4,
      "total_options": 5,
      "defect_code": "BELOW_THE_FOLD_LIKERT_WRAP",
      "detail": "Option 4 ('Very severe') wraps below the 640px fold at default OS font scale, violating faithful migration visibility."
    },
    "neutrality_linter": {
      "status": "BLOCKED",
      "matched_rules": [
        "COACHING_SCALE_ANCHOR_REFERENCE: 'select Moderately severe or higher'",
        "CLINICAL_SYMPTOM_INTERPRETATION: 'if joint stiffness lasted past noon'"
      ],
      "required_fallback_template": "IRB_APPROVED_NEUTRAL_REMINDER_V2",
      "approved_text": "Your scheduled study diary window is open. Please submit your entry if you have not already done so, or contact your study site if you have technical questions."
    }
  },
  "final_disposition": "HOLD_FOR_COA_LEAD_LINGUIST_AND_UAT_FIX"
}</code></pre>

<p>Every block in that payload is reproducible without calling a language model. The UTF-8 SHA-256 hash comparison catches a single-word anchor substitution in milliseconds, the headless viewport test on a 360 by 640 pixel minimum BYOD screen catches the fifth Likert option dropping below the fold, and the deterministic neutrality linter blocks symptom coaching before a CRA or site coordinator ever copies the note.</p>

<h2>Two realistic failure modes and how deterministic gates catch them</h2>

<h3>Failure mode 1: Severity-anchor drift or below-the-fold BYOD Likert wrapping</h3>
<p>In multinational trials, localized eCOA builds pass through spreadsheet exports, translation vendors, and vendor build tools. A single copy-paste slip can render "Moderately severe" in a localized build closer to "Very severe", collapsing the distance between options 3 and 4 on an endpoint scale. On the hardware side, a narrow BYOD smartphone with larger system font scaling can push the bottom option of a 5-point vertical Likert scale below the fold, or force a horizontal scale to wrap onto two uneven rows. Under the FDA PRO Final Guidance and ISPOR good research practices (Coons et al. 2009 and O'Donohoe et al. 2023), changes to response-option wording, scale orientation, or screen presentation can introduce response bias and escalate a minor migration into a moderate or substantial modification requiring extra equivalence evidence.</p>
<p>Deterministic controls intercept both defects before human UAT even finishes. First, a deterministic UTF-8 string-hash parity job hashes every localized prompt, instruction, recall period, and response anchor directly from the signed linguistic validation certificate and compares those hashes against the compiled eCOA build tables. Any single-character mismatch fails the build automatically. Second, deterministic viewport-height and layout assertions render every screen across the minimum supported BYOD OS and screen-dimension matrix (and standard accessibility font scales), failing any build where response options wrap unevenly, change orientation, or drop below the fold. Human cognitive debriefing during linguistic validation and copyright-holder sign-off on final device screenshots remain mandatory before release.</p>

<h3>Failure mode 2: Coaching bias and originator-data risk in compliance outreach</h3>
<p>Missed-diary alerts pile up quickly in outpatient studies. A language model asked to draft a friendly follow-up note for a participant who missed two pain diaries will often try to be helpful by referencing the symptom being measured or hinting at how to recall yesterday's pain. That single helpful sentence introduces coaching bias. Worse, if an automated workflow tries to backfill a missed entry or modify a late entry after the diary window closes, it directly conflicts with FDA Electronic Systems Q&amp;A guidance, EMA Computerised Systems Guideline Section 6.1.4 and Annex 5 A5.1.1, and ICH E6 expectations that the trial participant is the data originator and sponsors must not alter participant-entered records unless justified, source-backed, and authorised by the investigator.</p>
<p>Three hard barriers prevent this failure. First, enforce a technical hard block on direct AI-to-participant messaging: no model endpoint holds credentials or routes to SMS, push notification, or participant email gateways. Second, pass every internal CRA or site-facing triage note through a deterministic neutrality linter that rejects any mention of symptom names, severity anchors, scale numbers, recall-period guidance, or clinical interpretation phrases. Third, restrict all participant-facing outreach exclusively to static, IRB/IEC-approved neutral reminder wording (triggered by deterministic external-clock UTC window timers) and route genuine technical sync failures to device support rather than symptom follow-up.</p>

<h2>Approval boundary and single-flag fallback</h2>
<p>Regulated eCOA decisions require named, authenticated human roles inside validated systems, never an automated approval path:</p>
<ul>
  <li>Instrument copyright holder: Approves final electronic screenshots and any license-governed layout or localized text changes before production release.</li>
  <li>COA lead or psychometrician: Classifies paper-to-electronic and BYOD changes under ISPOR modification tiers and approves faithful migration evidence.</li>
  <li>QA and CSV reviewer: Reviews risk-based validation documentation, UAT execution evidence, external-clock UTC timing tests, and 21 CFR Part 11 audit-trail verification.</li>
  <li>IRB and IEC: Approves all participant-facing diary prompts, reminder schedules, and neutral outreach wording before site activation.</li>
  <li>Clinical investigator: Retains oversight of participant source records at the site, reviews timely ePRO safety alerts, and is the sole clinical authority able to authorize justified, source-backed corrections.</li>
</ul>
<p>Across all three operational stages, any AI helper operates strictly read-only. It has zero write access to eCOA build tables, participant-entered source records, or participant notification channels. Wiring the entire advisory layer behind a single configuration flag (<code>ENABLE_ECOA_AI_TRIAGE=false</code>) guarantees immediate operational fallback. Flipping that flag off drops the workflow cleanly to deterministic UTF-8 string-hash parity diffing, deterministic BYOD viewport layout assertions, manual screenshot UAT, qualified human linguistic validation, and static deterministic missed-window and device-heartbeat reports with zero disruption to data capture or audit trails.</p>

<h2>Practical eCOA UAT and migration review checklist</h2>
<p>Before releasing a migrated or localized eCOA build to active sites, verify every item below directly against the staging build and signed source specifications:</p>
<ol>
  <li>Modification tier and faithful migration record: Confirm the COA lead documented the ISPOR modification tier (minor, moderate, or substantial), prior comparability evidence, and whether additional equivalence testing is required.</li>
  <li>Copyright-holder screenshot approval: Confirm exact electronic screenshots for every device class (provisioned and BYOD) are approved in writing by the instrument copyright holder and referenced in the protocol or UAT package.</li>
  <li>UTF-8 string-hash parity: Confirm exact byte-for-byte hash parity between signed linguistic validation certificates and compiled build tables across all prompts, instructions, recall periods, and response anchors.</li>
  <li>BYOD viewport, orientation, and non-BYOD alternative: Confirm minimum supported OS, browser, and viewport-height tests pass with zero below-the-fold option wrapping or scale-orientation flips, and confirm sponsor-provisioned fallback devices are ready so participants without compatible phones are not excluded.</li>
  <li>External UTC clock and view-period integrity: Confirm diary windows and entry timestamps bind to an authenticated external UTC time source rather than the editable local device clock, preventing time-travel edits and recording entry time separately from transfer time.</li>
  <li>Originator attribution, access controls, and durable transfer: Confirm participant-entered records attribute the participant as data originator, enforce app-level access controls and clean uninstallation, and complete validated contemporaneous transfer to a durable repository without exclusive sponsor control.</li>
  <li>Neutral outreach and kill-switch test: Confirm all participant reminders use IRB/IEC-approved neutral wording, confirm zero AI routes can message participants or write to source tables, and test flipping <code>ENABLE_ECOA_AI_TRIAGE=false</code> to verify uninterrupted deterministic fallback.</li>
</ol>

<h2>Proposed unexecuted shadow-mode pilot specification</h2>
<p>Before enabling read-only AI drift flags or CRA alert summaries on an active trial, run an offline shadow-mode evaluation against the deterministic baseline. This protocol is an unexecuted specification. No pilot has been executed, and zero accuracy or time-savings figures are claimed here.</p>

<table>
  <thead>
    <tr>
      <th>Pilot dimension</th>
      <th>Proposed shadow-mode specification (unexecuted)</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Comparator and scope</td>
      <td>Compare read-only AI advisory outputs against the existing non-AI baseline (deterministic master-to-build UTF-8 string-hash parity checks, manual screenshot UAT across provisioned and BYOD viewports, qualified human linguistic reconciliation, and static deterministic missed-window and heartbeat reports) over one synthetic or archived completed study covering at least 3 instruments, 4 target languages, and 2 simulated device form factors (provisioned handset and narrow BYOD phone).</td>
    </tr>
    <tr>
      <td>Critical error tier (zero tolerance)</td>
      <td>Any missed meaning-altering wording or recall-period drift, any missed scale-orientation flip or below-the-fold BYOD pagination defect, any coaching or symptom-interpreting language in a drafted note, or any suggested edit to participant-entered originator data.</td>
    </tr>
    <tr>
      <td>Major error tier</td>
      <td>Misclassifying a technical device-sync outage as participant noncompliance, or misclassifying a moderate or substantial ISPOR migration change as minor.</td>
    </tr>
    <tr>
      <td>Operational noise tier</td>
      <td>False-positive drift or triage alerts exceeding 20 percent of reviewed items, creating alert fatigue and increasing net reviewer time.</td>
    </tr>
    <tr>
      <td>Hard stop and redesign criteria</td>
      <td>Halt immediately on any single Critical error. Stop rollout and redesign if net reviewer verification time fails to drop by at least 15 percent versus the deterministic baseline, if the Major error rate exceeds 2 percent, or if the deterministic neutrality linter blocks more than 5 percent of AI-drafted compliance notes.</td>
    </tr>
  </tbody>
</table>

<p>That last threshold is an honest signal of prompt and workflow fit. If the deterministic neutrality linter has to block more than 5 percent of drafted internal notes for slipping into symptom or scale coaching, the model is adding review risk rather than removing operational friction. In that situation, keeping <code>ENABLE_ECOA_AI_TRIAGE=false</code> and sticking with deterministic string hashes, viewport tests, heartbeat separation, and static IRB/IEC-approved reminder templates is the safer engineering decision.</p>

<h2>References</h2>
<ul>
  <li><a href="https://www.fda.gov/media/77832/download">FDA Final Guidance: Patient-Reported Outcome Measures: Use in Medical Product Development to Support Labeling Claims (December 2009)</a>: Nonbinding US FDA final guidance covering instrument modification equivalence, translation and cultural adaptation evidence, protocol screenshots, and electronic PRO source-data controls.</li>
  <li><a href="https://www.fda.gov/media/166215/download">FDA Final Guidance: Electronic Systems, Electronic Records, and Electronic Signatures in Clinical Investigations: Questions and Answers (October 2024)</a>: Nonbinding US FDA final guidance interpreting binding 21 CFR Parts 11, 312, and 812 across risk-based validation, UAT, audit trails, participant data originator attribution, and BYOD durable repository transfer.</li>
  <li><a href="https://www.fda.gov/media/166830/download">FDA Draft Guidance: Patient-Focused Drug Development: Incorporating Clinical Outcome Assessments Into Endpoints for Regulatory Decision-Making (PFDD Guidance 4, April 2023, Draft, Not for Implementation)</a>: Nonbinding US FDA draft guidance for comment only discussing arm-matched COA schedules, event-triggered diary prompts, missingness bias, and participant burden.</li>
  <li><a href="https://www.ema.europa.eu/en/documents/regulatory-procedural-guideline/guideline-computerised-systems-and-electronic-data-clinical-trials_en.pdf">EMA Guideline on computerised systems and electronic data in clinical trials (EMA/INS/GCP/112288/2023, effective September 2023)</a>: Regional EU regulatory guideline covering non-bias edit checks, originator data non-alteration, ePRO entry timestamps, view-periods, and BYOD alternatives and external time sources.</li>
  <li><a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH Harmonised Guideline: Guideline for Good Clinical Practice (ICH E6)</a>: International harmonized GCP guideline covering non-alteration of participant-entered data, timely investigator access, avoidance of exclusive sponsor control, UTC timestamps, non-disabled audit trails, and risk-based validation.</li>
  <li><a href="https://pubmed.ncbi.nlm.nih.gov/19900250/">Coons SJ et al. (2009), Recommendations on Evidence Needed to Support Measurement Equivalence between Electronic and Paper-Based Patient-Reported Outcome (PRO) Measures: ISPOR ePRO Good Research Practices Task Force Report (Value in Health, PMID 19900250)</a>: Peer-reviewed good research practices defining minor, moderate, and substantial modification tiers.</li>
  <li><a href="https://pubmed.ncbi.nlm.nih.gov/37121630/">O'Donohoe P et al. (2023), Updated Recommendations on Evidence Needed to Support Measurement Comparability Among Modes of Data Collection for Patient-Reported Outcome Measures: A Good Practices Report of an ISPOR Task Force (Value in Health, PMID 37121630)</a>: Peer-reviewed good research practices defining the evidence-based mode comparability and faithful migration framework including mixed-mode and BYOD designs.</li>
</ul>
`,
};
