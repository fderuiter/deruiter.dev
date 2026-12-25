import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-89",
  slug: "ai-irt-rtsm-uat-supply-forecasting-and-blinding-boundaries",
  title:
    "Separating deterministic validation and blinding firewalls from AI assistance in clinical trial IRT and RTSM workflows",
  dek: "Why full-matrix stratum generators, borderline dosage checks, kit shelf-life ledgers, and schema allowlists must anchor Interactive Response Technology and Randomization and Trial Supply Management builds, while read-only AI stays behind a single fallback flag.",
  pillar: "clinical-data-engineering",
  tags: "clinical-data-engineering, irt, rtsm, randomization, clinical-supply, blinding, uat, ich-e6, ich-e9, ema-computerised-systems, fda-electronic-systems, ai-governance",
  published: true,
  reading_time_minutes: 15,
  hero_image_url: null,
  created_at: new Date("2026-12-25T20:30:00.000Z"),
  updated_at: new Date("2026-12-25T20:30:00.000Z"),
  body: `
<p>All worked examples in this post, including fictional cardiovascular trial <code>SYN-CARD-308</code> and Site <code>209</code>, are synthetic. This post makes no compliance claims about this site or any tool, and the shadow-mode pilot specified below is an unexecuted proposal with zero reported results.</p>
<p>Earlier posts in this clinical AI series examined adjacent stages of clinical trial software and data governance: <a href="/blog/ai-edit-checks-and-uat-boundaries-in-clinical-trials">EDC edit checks and UAT boundaries</a> covered protocol-to-CRF validation, and <a href="/blog/four-layer-verification-for-deterministic-randomization-engines">four-layer verification for deterministic randomization engines</a> walked through pure allocation testing in browser software. Interactive Response Technology (IRT) and Randomization and Trial Supply Management (RTSM) systems sit in a tighter operational window than EDC edit checks. When an investigator randomizes a participant, requests a weight-based dose reduction, or triggers emergency unblinding at 02:00 UTC, the IRT system directly controls what investigational product reaches the participant and who can see treatment allocation.</p>
<p>Because IRT User Requirement Specifications (URS) run hundreds of pages and global clinical supply chains juggle depot buffers, expiry dates, and unpredictable site enrollment, teams often ask whether language models can draft UAT scripts from URS prose or summarize site resupply risks for study managers. Those are reasonable operational questions, yet unconstrained AI in IRT workflows creates two immediate hazards. A language model drafting UAT cases from dense dosing tables can quietly omit a borderline weight cutoff or a rare stratification cell, leaving a dosing defect untested before go-live. Worse, a model summarizing kit inventory across sites can pull unblinded treatment-arm depletion counts into a blinded operations digest and expose block lengths or allocation ratios to blinded study staff.</p>
<p>My engineering position is direct. Keep every randomization algorithm, stratification matrix generator, borderline dosage lookup table, kit shelf-life and retest ledger, depot-to-site resupply trigger, role-based blinding firewall, emergency unblinding pathway, and validated audit-trail entry inside deterministic code. Confine any language model to a bounded read-only advisory layer behind a single feature flag (<code>ENABLE_IRT_AI_ASSIST=false</code>) that drafts URS-to-UAT traceability proposals and explains deterministic resupply alerts inside strictly segregated role zones, with zero write access to randomization tables, kit allocation or expiry ledgers, or unblinding pathways. Final sign-off remains exclusively with named, authenticated human roles inside the validated IRT system.</p>
<p>On this site, <a href="/study-data">Study Data Pipeline (/study-data)</a> and the deterministic randomization modules in <code>lib/randomization/</code> documented in ADR 0073 show how versioned algorithm identities, domain-separated PRNG streams, canonical SHA-256 provenance, and pure allocation verification work in software. Treat <code>lib/randomization/</code> and ADR 0073 strictly as illustrative deterministic software examples rather than a validated clinical IRT system: they demonstrate reproducible allocation mechanics without clinical depot logistics, kit-number dispensing, regulatory validation packages, or 24-hour emergency unblinding infrastructure.</p>

<h2>Primary regulatory and standards authorities by legal status, jurisdiction, and scope</h2>
<p>IRT governance discussions often mix international harmonized guidelines, regional inspectorate expectations, nonbinding agency guidance, draft proposals, and internal SOP habits into one flat list. Separating each primary source by legal status, jurisdiction, and scope keeps engineering controls aligned with what each document actually states:</p>
<ul>
  <li>International harmonized GCP guideline (<a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH E6 Good Clinical Practice</a>, consensus guideline recommended for adoption across ICH regions): Expects sponsors to validate protocol-specific computerized system configurations and critical functionality including randomization, dosing, and dose titrations and reductions. Requires processes to prevent and detect inappropriate unblinding, allow rapid single-participant emergency unblinding without exposing other participants' treatment assignments, enforce role-based user access controls aligned with blinding arrangements, document any unplanned unblinding, and supply investigational product on time without interrupting dosing and strictly within current shelf life.</li>
  <li>International harmonized statistical guideline (<a href="https://database.ich.org/sites/default/files/E9_Guideline.pdf">ICH E9 Statistical Principles for Clinical Trials</a>, consensus guideline recommended for adoption across ICH regions): States that randomization schedules must be reproducible, block lengths should generally remain concealed from investigators and relevant staff to prevent predictability, SOPs must restrict treatment-code dissemination among unblinded sponsor personnel, schedules must be filed securely while supporting documented emergency unblinding, and any intentional or unintentional breaking of the blind must be reported and explained.</li>
  <li>Regional EU regulatory guideline (<a href="https://www.ema.europa.eu/en/documents/regulatory-procedural-guideline/guideline-computerised-systems-and-electronic-data-clinical-trials_en.pdf">EMA Computerised Systems Guideline, EMA/INS/GCP/112288/2023</a>, EU GCP Inspectors Working Group guideline scoped to clinical trials in the European Union): Annex 2 expects sponsor-approved URS, URS-to-test-case traceability, pre-approved test cases with expected results, independent testers where possible, and formal release sign-off. Annex 5 specifically addresses IRT systems: UAT must test dosage lookup tables at borderline values, test all combinations of stratification factors, restrict unblinded information to pre-identified roles, test emergency unblinding plus a backup process before investigational product administration, reconcile IRT clinical data with EDC, and retain randomization service versions, seeds, and final schedules.</li>
  <li>Nonbinding US FDA final guidance (<a href="https://www.fda.gov/regulatory-information/search-fda-guidance-documents/electronic-systems-electronic-records-and-electronic-signatures-clinical-investigations-questions">FDA Electronic Systems Guidance</a>, also published as <a href="https://www.fda.gov/media/166215/download">FDA Electronic Systems Questions and Answers PDF</a>, nonbinding final guidance interpreting binding 21 CFR Part 11 and predicate rules): Explains that validation including UAT should follow a documented risk-based approach covering protocol-specific configurations and system interfaces, supported by authorized user access logs, time-stamped audit trails that do not obscure prior entries, documented contingency plans, and sponsor oversight of IT service providers.</li>
  <li>Nonbinding US FDA draft guidance marked Draft, Not for Implementation (<a href="https://www.fda.gov/regulatory-information/search-fda-guidance-documents/considerations-use-artificial-intelligence-support-regulatory-decision-making-drug-and-biological">FDA AI Draft Guidance</a>, January 2025, Draft, Not for Implementation, scoped to drug and biological products): Published for comment only and not for implementation. Frames context-of-use model risk as the combination of model influence and decision consequence, explicitly notes that routine operational efficiencies that do not affect participant safety, product quality, or trial reliability sit outside its regulatory decision-making scope, and highlights data drift and life cycle maintenance when AI outputs inform regulated decisions.</li>
  <li>Nonbinding EU scientific reflection paper (<a href="https://www.ema.europa.eu/en/documents/scientific-guideline/reflection-paper-use-artificial-intelligence-ai-medicinal-product-lifecycle_en.pdf">EMA AI Reflection Paper, EMA/CHMP/CVMP/83833/2023</a>, nonbinding scientific reflection paper from EMA CHMP and CVMP): Expects AI used in clinical trials to align with ICH E6 GCP principles, treats treatment assignment and dosing as high patient-risk contexts, calls for explicit mitigation of data leakage, and emphasizes a human-centric oversight approach.</li>
  <li>Author engineering recommendations: The five-part workflow boundary table, deterministic schema-allowlist blinding firewall, full-matrix stratum and borderline-value UAT generator, single-flag fallback (<code>ENABLE_IRT_AI_ASSIST=false</code>), role-level approval matrix, and unexecuted shadow-mode pilot design below are practitioner engineering recommendations built on top of those primary authorities.</li>
</ul>
<p>Separating those seven layers prevents two common mistakes. First, teams stop treating a nonbinding draft AI guidance scoped to drug and biologic regulatory submissions as if it were a universal law for every internal scheduling script. Second, teams see clearly why randomization, borderline dosing, shelf-life dispensing, and blinding separation carry direct GCP and statistical obligations that cannot be handed off to probabilistic text generation.</p>

<h2>Five-part workflow boundary across three IRT and RTSM stages</h2>
<p>Most IRT automation proposals fail at the boundary between drafting and execution. Splitting every IRT and RTSM stage into five explicit layers (inputs, deterministic non-AI baseline, bounded read-only model output behind <code>ENABLE_IRT_AI_ASSIST=false</code>, human reviewer role, and controlled record of truth) makes clear what software proves mechanically, what an optional model may draft, and who signs the regulated record.</p>

<table>
  <thead>
    <tr>
      <th>IRT/RTSM stage</th>
      <th>Inputs</th>
      <th>Deterministic non-AI baseline</th>
      <th>Bounded read-only model output (<code>ENABLE_IRT_AI_ASSIST=false</code>)</th>
      <th>Human reviewer role</th>
      <th>Controlled record of truth</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>1. IRT URS-to-UAT script authoring</td>
      <td>Sponsor-approved protocol, approved IRT URS, stratification factor definitions, dosage lookup tables, visit dosing windows, and EDC interface specifications.</td>
      <td>Cartesian full-matrix stratum enumerator, automated borderline-value generator (exact cutoffs plus minus-one and plus-one increments for weight, age, and lab dose-reduction thresholds), URS requirement-ID traceability matrix check, and scripted IRT-to-EDC field reconciliation tests.</td>
      <td>Drafts plain-language test step descriptions, clusters URS clauses by visit type, and flags wording ambiguities between protocol text and URS tables into an isolated <code>UNVERIFIED_DRAFT</code> staging queue. Never edits URS baselines or marks test cases complete.</td>
      <td>IRT Lead, Independent UAT Tester, Clinical Biostatistician (for randomization and stratum checks), and CSV/QA Reviewer.</td>
      <td>Sponsor-approved UAT protocol, executed test scripts with screenshots and expected-versus-actual evidence, URS traceability matrix, and formal release sign-off in the validated eQMS and TMF.</td>
    </tr>
    <tr>
      <td>2. Drug-supply and expiry forecasting</td>
      <td>Blinded site enrollment counts and screen-fail rates (blinded zone), or role-segregated kit inventory, lot expiry and retest dates, depot lead times, and temperature excursion holds (unblinded supply zone).</td>
      <td>Deterministic safety-stock and resupply-trigger calculators, kit shelf-life and do-not-ship/do-not-dispense (DNS/DND) date gates, lot quarantine blocks, depot-to-site lead-time buffers, and strict schema allowlists stripping treatment-arm keys from blinded feeds.</td>
      <td>Generates human-readable narrative summaries explaining why a deterministic buffer alert fired, groups multi-site depot bottlenecks for triage, and drafts scenario notes inside the caller's pre-verified blinding zone. Zero write access to min/max triggers, kit expiry tables, or shipment orders.</td>
      <td>Unblinded Clinical Supply Manager (for arm-level depot and lot decisions) and Blinded Study Supply Coordinator (for blinded site readiness and shipment logistics).</td>
      <td>Validated RTSM inventory ledger, approved resupply parameter table, QA-signed expiry and retest release certificates, and time-stamped shipment audit trail.</td>
    </tr>
    <tr>
      <td>3. Blinding and emergency unblinding controls</td>
      <td>Role-based access control (RBAC) matrix, pre-identified unblinded role roster, randomization schedule and seed archive, blinded versus unblinded notification templates, and emergency unblinding SOPs.</td>
      <td>Role-scoped database views and API schema allowlists (blinding firewall), cryptographic separation of randomization schedules and seeds, single-participant emergency unblinding workflow plus tested backup process before first dose, and time-stamped unblinding access logs.</td>
      <td>None in the live randomization or unblinding execution path. Offline read-only review may scan draft blinded SOPs or blinded UI copy for forbidden unblinded field tokens, tagged <code>UNVERIFIED_DRAFT</code> for QA review. Zero access to live treatment codes, seeds, or unblinding endpoints.</td>
      <td>Unblinded Biostatistician, QA/CSV Lead, Principal Investigator (clinical emergency unblinding decision), and Medical Monitor (unblinding notification review).</td>
      <td>Validated IRT RBAC configuration, archived randomization service version and seed record, executed pre-dosing emergency unblinding and backup test logs, and individual emergency unblinding audit-trail records.</td>
    </tr>
  </tbody>
</table>

<p>Notice what happens in Stage 3. Live randomization execution and emergency unblinding have zero AI involvement of any kind. Even in Stages 1 and 2, the deterministic layer already performs the hard structural work: enumerating every stratification combination, generating exact dosage boundary inputs, blocking expired or quarantined kits, and stripping unblinded attributes before a blinded user or blinded-zone model ever sees a payload.</p>

<h2>Worked synthetic example: SYN-CARD-308, Site 209</h2>
<p>To make both failure modes concrete, inspect a synthetic pre-go-live and supply-triage artifact from fictional Phase 3 cardiovascular trial <code>SYN-CARD-308</code>, Site <code>209</code>. The fictional protocol randomizes participants 1:1 (Active 10 mg versus Placebo) using permuted blocks concealed from blinded site and sponsor staff, stratified by Region (2 levels: North America, Europe), Baseline Renal Function (2 levels: Normal, Moderate Impairment), and Baseline Body Weight Tier (2 levels: under 60.0 kg, 60.0 kg and above), giving 8 total stratification cells. Under the fictional URS Section 4.2, participants with baseline weight strictly under <code>60.0 kg</code> and Moderate Renal Impairment receive a mandatory dose reduction to <code>5 mg</code> (Kit Type B), while participants at <code>60.0 kg</code> or above receive the standard <code>10 mg</code> dose (Kit Type A).</p>
<p>Two failures occur when an unconstrained read-only AI assistant runs without deterministic gates:</p>
<ol>
  <li>Missed weight-borderline dose-reduction stratum in UAT drafting: While reading URS Section 4.2 prose, the model drafts 6 UAT test cases covering common weight values (<code>52.0 kg</code> and <code>78.0 kg</code>) across Normal renal function and one Moderate Impairment case at <code>72.0 kg</code>, but omits the exact borderline boundary pair (<code>59.9 kg</code> versus <code>60.0 kg</code>) inside the Europe plus Moderate Renal Impairment stratum. If UAT runs only the model's draft script, an off-by-one bug (<code>weight &lt;= 60.0</code> instead of <code>weight &lt; 60.0</code>) ships to production undetected and under-doses every <code>60.0 kg</code> participant in that cell.</li>
  <li>Blinded-zone supply summary blinding leak: A supply triage prompt intended for the blinded Site <code>209</code> study manager receives an unredacted depot snapshot instead of a schema-allowlisted blinded feed. In its narrative digest, the model helpfully notes that Site <code>209</code> depleted 3 Active 10 mg kits and 1 Placebo kit out of a 4-kit randomization block, warning that the next 2 enrollments at Site <code>209</code> are likely to draw Placebo. That single sentence leaks treatment-arm inventory counts and exposes the concealed block size of 4 to blinded personnel, creating an inadvertent unblinding event that requires formal reporting and explanation under ICH E9 and ICH E6.</li>
</ol>
<p>The JSON artifact below shows both model draft outputs alongside the deterministic gates that intercept them before either output reaches a study folder or a blinded inbox:</p>

<pre><code class="language-json">{
  "study_id": "SYN-CARD-308",
  "site_id": "209",
  "synthetic_record": true,
  "feature_flag": "ENABLE_IRT_AI_ASSIST=false",
  "uat_borderline_stratum_gap": {
    "urs_reference": "URS-4.2-DOSE-REDUCTION",
    "required_stratum_count": 8,
    "borderline_weight_cutoffs_kg": [59.9, 60.0, 60.1],
    "ai_unverified_draft_uat": {
      "status": "UNVERIFIED_DRAFT",
      "generated_case_count": 6,
      "covered_stratum_cells": 5,
      "tested_weights_kg": [52.0, 72.0, 78.0],
      "missing_stratum_cells": [
        "EU|MODERATE_RENAL|LT_60KG",
        "EU|MODERATE_RENAL|GTE_60KG",
        "NA|MODERATE_RENAL|LT_60KG"
      ],
      "missing_borderline_weights_kg": [59.9, 60.0]
    },
    "deterministic_matrix_gate": {
      "status": "BLOCK_UAT_RELEASE",
      "rule_triggered": "INCOMPLETE_STRATUM_AND_BORDERLINE_COVERAGE",
      "expected_full_matrix_cases": 24,
      "missing_mandatory_cases": [
        {
          "stratum": "EU|MODERATE_RENAL|LT_60KG",
          "test_weight_kg": 59.9,
          "expected_dose_mg": 5,
          "expected_kit_type": "KIT_TYPE_B"
        },
        {
          "stratum": "EU|MODERATE_RENAL|GTE_60KG",
          "test_weight_kg": 60.0,
          "expected_dose_mg": 10,
          "expected_kit_type": "KIT_TYPE_A"
        }
      ],
      "required_human_action": "Replace partial draft with deterministic full-matrix UAT suite covering all 8 strata at 59.9 kg, 60.0 kg, and 60.1 kg before independent UAT execution."
    }
  },
  "blinded_zone_supply_leak": {
    "target_audience_role": "BLINDED_STUDY_MANAGER",
    "ai_unverified_draft_summary": {
      "status": "UNVERIFIED_DRAFT",
      "draft_text": "Site 209 has dispensed 3 Active 10 mg kits and 1 Placebo kit from the current 4-kit block. Expect higher Placebo kit demand over the next 2 visits.",
      "leaked_fields": [
        "treatment_arm_label",
        "arm_level_dispensed_count",
        "randomization_block_size"
      ]
    },
    "deterministic_blinding_firewall": {
      "status": "QUARANTINE_AND_BLOCK_DELIVERY",
      "rule_triggered": "SCHEMA_ALLOWLIST_AND_BLINDED_TOKEN_VIOLATION",
      "allowed_blinded_input_fields": [
        "site_id",
        "total_kit_pool_remaining",
        "days_until_min_buffer_breach",
        "nearest_kit_expiry_utc",
        "pending_shipment_eta_utc"
      ],
      "forbidden_tokens_detected": [
        "Active 10 mg",
        "Placebo",
        "4-kit block"
      ],
      "safe_blinded_deterministic_alert": "Site 209 total blinded kit buffer reaches reorder threshold in 9 days. Unblinded Supply Manager notified via segregated queue.",
      "required_human_action": "Block delivery to blinded recipients, route resupply evaluation exclusively to Unblinded Clinical Supply Manager, and log firewall interception event for QA review."
    }
  }
}</code></pre>

<p>Look closely at why both deterministic gates work reliably without any language model in the enforcement loop. For Failure 1, a Cartesian product of the URS stratification factor arrays (2 regions by 2 renal tiers by 2 weight tiers, multiplied by the exact boundary tuple <code>59.9</code>, <code>60.0</code>, and <code>60.1</code>) enumerates all 24 mandatory test cases in a few lines of code and immediately flags any missing cell or missing boundary value. For Failure 2, the blinding firewall operates at two layers. First, the data extractor feeding any blinded-zone view or prompt projects only an explicit schema allowlist (<code>site_id</code>, <code>total_kit_pool_remaining</code>, <code>days_until_min_buffer_breach</code>, <code>nearest_kit_expiry_utc</code>, <code>pending_shipment_eta_utc</code>) so treatment arm labels, arm-level counts, and block sizes never enter the blinded context window at all. Second, an output token scanner blocks any draft containing forbidden unblinded terms before it can reach a blinded user.</p>

<h2>Deterministic detection versus unconstrained AI review</h2>
<p>Teams often wonder whether prompt tuning alone can make a language model reliable enough to skip deterministic generators and schema allowlists. In clinical IRT operations, prompt instructions are advisory text, not security or validation boundaries. The comparison below summarizes why deterministic checks must remain the primary control for both failure classes:</p>

<table>
  <thead>
    <tr>
      <th>Failure class</th>
      <th>Unconstrained AI behavior</th>
      <th>Deterministic control</th>
      <th>Why the deterministic check wins</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Missed stratification combination in UAT</td>
      <td>Samples representative strata from URS narrative and silently drops low-frequency cells.</td>
      <td>Programmatic Cartesian enumerator generating every factor combination directly from structured URS tables.</td>
      <td>Guarantees full coverage across all factor intersections on every protocol amendment with repeatable diff output.</td>
    </tr>
    <tr>
      <td>Missed borderline dosage cutoff</td>
      <td>Picks comfortable mid-range weights (52 kg, 78 kg) and skips exact boundary points (59.9 kg, 60.0 kg).</td>
      <td>Boundary-value generator deriving <code>cutoff - epsilon</code>, <code>cutoff</code>, and <code>cutoff + epsilon</code> from every numeric dosage rule.</td>
      <td>Directly tests off-by-one inequalities (<code>&lt;</code> versus <code>&lt;=</code>) expected by EMA Computerised Systems Guideline Annex 5.</td>
    </tr>
    <tr>
      <td>Blinded-zone treatment or block-size leak</td>
      <td>Synthesizes helpful operational explanations from whatever inventory columns appear in the context payload.</td>
      <td>Strict API and database schema allowlist per RBAC role plus output token quarantine gate.</td>
      <td>Prevents unblinded fields from ever entering the blinded context, eliminating data leakage at the architectural boundary.</td>
    </tr>
    <tr>
      <td>Expired or quarantined kit recommendation</td>
      <td>Confuses lot retest dates, time zones, or pending temperature excursion holds inside free-text supply notes.</td>
      <td>UTC shelf-life ledger enforcing DNS/DND cutoffs and QA lot-release status flags before allocation.</td>
      <td>Enforces ICH E6 shelf-life dispensing rules mechanically with a time-stamped audit trail on every lot status change.</td>
    </tr>
  </tbody>
</table>

<p>The same architectural discipline applies to reproducible allocation mechanics. In <a href="/blog/four-layer-verification-for-deterministic-randomization-engines">four-layer verification for deterministic randomization engines</a> and ADR 0073, every allocation run records its explicit versioned algorithm ID, UTF-8 encoded seed, domain-separated identifier stream, and canonical SHA-256 hash so any change in inputs marks prior outputs stale. A validated clinical IRT system layers clinical-grade access controls, kit-dispensing ledgers, EDC reconciliation, and emergency unblinding on top of that same deterministic foundation, rather than replacing deterministic checks with probabilistic generation.</p>

<h2>Human approval boundary and single-flag fallback</h2>
<p>Under ICH E6, ICH E9, EMA Computerised Systems Guideline, and FDA Electronic Systems Guidance, operational accountability for randomization, dosing, shelf-life supply, and blinding rests with named human roles operating inside validated systems. No AI model, agent, or read-only drafting assistant may hold write credentials to randomization tables, kit allocation or expiry ledgers, resupply parameter tables, or unblinding pathways. Every regulated IRT action maps to an authenticated human role:</p>
<ul>
  <li>Participant randomization: Initiated by an authenticated Principal Investigator or delegated Site Coordinator inside the validated IRT interface. Randomization schedules and seed archives are generated, verified, and released exclusively by an Unblinded Biostatistician.</li>
  <li>Dose assignment and dose titration or reduction: Calculated deterministically by the validated IRT dosage lookup table from site-entered clinical inputs, verified by the Principal Investigator or delegated prescribing clinician before administration, and confirmed during pre-go-live UAT by independent testers and QA/CSV.</li>
  <li>Kit expiry and retest release: Controlled by Quality Assurance (QA) and Qualified Person (QP) release workflows in the validated RTSM ledger. Extending a lot expiry or retest date requires authenticated QA sign-off backed by stability documentation, never an automated forecast override.</li>
  <li>Depot-to-site resupply changes: Triggered deterministically by approved site min/max buffer rules or adjusted exclusively by an authenticated Unblinded Clinical Supply Manager (for arm-level depot allocation and manual resupply orders) with blinded shipment tracking visible to the Blinded Study Supply Coordinator.</li>
  <li>Emergency unblinding: Executed solely by the Principal Investigator (or designated medical emergency backup under SOP) for a single participant when medically necessary for participant safety, using the validated single-participant unblinding workflow and pre-tested backup process, with immediate audit-trail logging and Medical Monitor notification without exposing any other participant's assignment.</li>
</ul>
<p>To keep study operations immune to model outages, latency spikes, or QA holds, wire every read-only AI UAT drafting and supply-triage helper behind a single configuration flag: <code>ENABLE_IRT_AI_ASSIST=false</code>. That flag defaults to <code>false</code> across all environments and operates as an instant single-switch fallback:</p>
<ul>
  <li>When <code>ENABLE_IRT_AI_ASSIST=false</code>, participant randomization, weight-based dose assignment, kit allocation, shelf-life enforcement, deterministic resupply triggers, and 24-hour emergency unblinding continue running with zero AI dependency.</li>
  <li>When the flag is flipped off during an active study because of a blinding-firewall warning, an upstream model outage, or drift detected during periodic QA review, UAT teams fall back cleanly to the deterministic full-matrix generator and manual URS review, and supply managers continue reading deterministic buffer alerts inside the validated RTSM dashboard.</li>
  <li>Because zero core IRT tables, audit trails, or emergency pathways depend on the AI service, disabling the flag never interrupts site dosing or forces a protocol deviation.</li>
</ul>

<h2>Unexecuted shadow-mode pilot specification</h2>
<p>Before enabling read-only AI drafting or supply-triage summaries for any active study team, evaluate the workflow in an isolated shadow mode against your existing manual and deterministic baseline. The specification below is an unexecuted design proposal. No pilot has been run, and zero performance, accuracy, or time-saving results are reported here.</p>

<table>
  <thead>
    <tr>
      <th>Pilot dimension</th>
      <th>Proposed shadow-mode specification (unexecuted)</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Manual and deterministic comparator</td>
      <td>Run the existing baseline in production: IRT Lead and independent UAT testers authoring and executing full-matrix deterministic UAT scripts from approved URS tables, alongside Unblinded Clinical Supply Managers acting on deterministic RTSM buffer and expiry alerts. In parallel, run the read-only AI layer in an isolated shadow log behind <code>ENABLE_IRT_AI_ASSIST=false</code> on the same approved inputs, with blinded reviewers never seeing unscreened model output.</td>
    </tr>
    <tr>
      <td>Tier 1: Critical blinding leak</td>
      <td>Any draft output routed to a blinded-zone queue that exposes or allows inference of treatment arm labels, arm-level kit counts, randomization block sizes, sequence positions, or unblinded lot identifiers, whether directly or through cross-field deduction.</td>
    </tr>
    <tr>
      <td>Tier 2: Major missed URS edge case</td>
      <td>Any UAT draft omission of a mandatory stratification factor combination, a borderline dosage lookup value (exact cutoff or adjacent increment), a dose titration or reduction branch, an emergency unblinding backup step, or an IRT-to-EDC reconciliation field.</td>
    </tr>
    <tr>
      <td>Tier 3: Major invalid supply or expiry logic</td>
      <td>Any supply summary or triage note that recommends shipping or dispensing a kit past its DNS/DND or shelf-life cutoff, ignores a temperature excursion or QA lot quarantine hold, or misstates depot lead-time buffer math.</td>
    </tr>
    <tr>
      <td>Tier 4: Minor unsupported citation</td>
      <td>A non-safety drafting flaw such as citing an inaccurate URS paragraph number, mislabeling an internal document section, or phrasing an operational note ambiguously while keeping all stratum, dosage, expiry, and blinding facts intact.</td>
    </tr>
    <tr>
      <td>Hard stop and redesign criteria</td>
      <td>Halt promotion out of shadow mode and require architectural redesign immediately if any of five thresholds trigger: (1) any Tier 1 critical blinding leak occurs (strict zero tolerance), (2) any Tier 2 missed mandatory stratum or borderline dosage case escapes the workflow (strict zero tolerance), (3) any Tier 3 invalid expiry or lot-release recommendation occurs (strict zero tolerance), (4) total human reviewer verification time exceeds the manual and deterministic baseline across two consecutive UAT or supply review cycles, or (5) resupply false-alarm triage volume exceeds 15 percent of deterministic alerts.</td>
    </tr>
  </tbody>
</table>

<p>Those five stop rules protect teams from two quiet failure modes. Zero tolerance on blinding leaks, missed mandatory stratum or dosage cases, and invalid expiry logic reflects the direct patient-safety and trial-integrity stakes of IRT. Meanwhile, the two operational thresholds (reviewer verification time across two consecutive cycles and the 15 percent resupply false-alarm cap) catch the subtler failure where a technically safe assistant slows reviewers down or floods supply managers with noisy alerts. If the pilot trips any stop rule, leaving <code>ENABLE_IRT_AI_ASSIST=false</code> and investing in cleaner structured URS tables and deterministic test generators is the right engineering call.</p>

<h2>Keeping IRT reliability anchored in deterministic systems</h2>
<p>An IRT and RTSM system earns trust at 02:00 UTC when a site needs the right kit for a <code>59.9 kg</code> participant with moderate renal impairment, or when an investigator needs single-participant emergency unblinding without putting the rest of the study blind at risk. Deterministic stratum matrices, borderline dosage checks, UTC shelf-life ledgers, role-scoped schema allowlists, and validated audit trails carry that responsibility without probabilistic drift. Keeping read-only AI strictly behind <code>ENABLE_IRT_AI_ASSIST=false</code>, with zero write access and hard shadow-mode stop criteria, lets clinical supply and IRT teams test where drafting summaries genuinely help without weakening blinding or dosing safety.</p>

<h2>References</h2>
<ul>
  <li><a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH Harmonised Guideline: Guideline for Good Clinical Practice (ICH E6)</a>: International harmonized guideline covering investigator randomization and emergency unblinding, prevention and detection of inappropriate unblinding, timely investigational product supply within current shelf life, blinding safeguards, role-based access controls, and validation of protocol-specific configurations including randomization, dosing, and dose titrations and reductions.</li>
  <li><a href="https://database.ich.org/sites/default/files/E9_Guideline.pdf">ICH Harmonised Tripartite Guideline: Statistical Principles for Clinical Trials (ICH E9)</a>: International harmonized statistical guideline covering double-blind separation, SOP restrictions on treatment-code dissemination, reproducible randomization schedules, concealed block lengths, and reporting of intentional or unintentional unblinding.</li>
  <li><a href="https://www.ema.europa.eu/en/documents/regulatory-procedural-guideline/guideline-computerised-systems-and-electronic-data-clinical-trials_en.pdf">EMA Guideline on computerised systems and electronic data in clinical trials (EMA/INS/GCP/112288/2023)</a>: Regional EU regulatory guideline covering URS approval, URS-to-test-case traceability, independent testing, IRT UAT for borderline dosage lookup tables and all stratification combinations, pre-identified unblinded roles, pre-dosing emergency unblinding and backup testing, IRT-to-EDC reconciliation, and retention of randomization service versions and seeds.</li>
  <li><a href="https://www.fda.gov/regulatory-information/search-fda-guidance-documents/electronic-systems-electronic-records-and-electronic-signatures-clinical-investigations-questions">FDA Electronic Systems, Electronic Records, and Electronic Signatures in Clinical Investigations: Questions and Answers</a> (<a href="https://www.fda.gov/media/166215/download">PDF</a>): Nonbinding US FDA final guidance interpreting 21 CFR Part 11 and predicate rules on risk-based validation and UAT for protocol-specific configurations and interfaces, authorized user access logs, time-stamped audit trails that do not obscure prior entries, contingency plans, and IT service provider oversight.</li>
  <li><a href="https://www.fda.gov/regulatory-information/search-fda-guidance-documents/considerations-use-artificial-intelligence-support-regulatory-decision-making-drug-and-biological">FDA Considerations for the Use of Artificial Intelligence to Support Regulatory Decision-Making for Drug and Biological Products</a>: Nonbinding US FDA draft guidance (January 2025, Draft, Not for Implementation, scoped to drug and biological products) on context-of-use model risk, operational-efficiency scope boundaries, and data drift and life cycle maintenance.</li>
  <li><a href="https://www.ema.europa.eu/en/documents/scientific-guideline/reflection-paper-use-artificial-intelligence-ai-medicinal-product-lifecycle_en.pdf">EMA Reflection paper on the use of Artificial Intelligence (AI) in the medicinal product lifecycle (EMA/CHMP/CVMP/83833/2023)</a>: Nonbinding EU scientific reflection paper addressing ICH E6 GCP alignment, high patient-risk framing for treatment assignment and dosing, data leakage mitigation, and human-centric oversight.</li>
</ul>
`,
};
