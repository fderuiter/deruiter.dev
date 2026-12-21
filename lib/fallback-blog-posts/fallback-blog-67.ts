import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-67",
  slug: "mid-study-protocol-amendment-impact-and-edc-migration-boundaries",
  title:
    "Mid-study protocol amendment impact analysis and live EDC migration change control",
  dek: "Why deterministic baseline diffing and semantic UAT dependency fingerprinting must anchor mid-study amendments across Stages 2 to 4, where read-only AI impact summaries fail on synthetic DEMO-301 Amendment 2, and how to govern live migration with five named approvals.",
  pillar: "clinical-data-engineering",
  tags: "clinical-data-engineering, protocol-amendments, edc-migration, change-control, uat, ich-e6, fda-guidance, 21-cfr-312, ai-governance",
  published: true,
  reading_time_minutes: 16,
  hero_image_url: null,
  created_at: new Date("2026-12-21T19:45:00.000Z"),
  updated_at: new Date("2026-12-21T19:45:00.000Z"),
  body: `
<p>All worked examples in this post, including <code>DEMO-301</code> Protocol Amendment 2, are synthetic. This post makes no compliance claims about this site or any tool, and the shadow-mode pilot described below is an unexecuted proposal with no reported results.</p>
<p>Earlier posts in this clinical AI series examined <a href="/blog/ai-edit-checks-and-uat-boundaries-in-clinical-trials">greenfield pre-FPI protocol-to-EDC builds and UAT separation</a> across Stages 2 through 4 and <a href="/blog/protocol-deviation-ipd-triage-boundaries-and-shadow-pilot">retrospective Important Protocol Deviation triage</a> for completed participant visits. Mid-study protocol amendments sit in a harder operational space than either of those workflows. When Amendment 2 lands after first participant in, the Electronic Data Capture (EDC) database is already live, investigator sites are actively entering and signing visits, and every schema or edit-check change collides with both previously collected records and future visits.</p>
<p>My thesis for mid-study amendment impact analysis is direct. Run deterministic baseline diffing and per-dependency UAT freshness checks first so every structural schema change, orphaned cross-visit rule, codelist edit, and stale test case is computed from exact study identifiers before a language model reads a single line of amendment prose. Restrict any AI amendment assistant to a read-only <code>UNVERIFIED_DRAFT</code> summary card that explains candidate clinical and operational impacts with explicit source pointers, keep final migration, regression UAT, and per-site release decisions with five named human roles in controlled change-control systems, and place the AI summary layer behind a single configuration flag (<code>ENABLE_AMENDMENT_AI_SUMMARY=false</code>) that falls back cleanly to deterministic diffs and manual review.</p>

<h2>Regulatory and statutory authority boundaries</h2>
<p>Mid-study amendment teams run into trouble when they treat international consensus guidelines, nonbinding agency Q&amp;A documents, and binding federal regulations as interchangeable rules. Separating authority by status, jurisdiction, and scope keeps change-control SOPs grounded in what each primary source actually establishes:</p>
<ul>
  <li>International consensus GCP guideline (<a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH E6</a>, final harmonised guideline for interventional clinical trials of medicinal products across ICH regions): Annex 1 Section 1.4.7 states that no protocol changes should be initiated without prior documented IRB or IEC approval or favourable opinion of an appropriate amendment, except to eliminate immediate hazards or for purely logistical or administrative changes per local rules. Section 4.2.5 requires validated processes and reconciliation so electronic data and relevant metadata transferred or migrated between computerised systems retain integrity and confidentiality with documented traceability to avoid data loss and unintended modifications. Section 4.3.4(c) and Section 4.3.4(e) call for risk-based validation of subsequent system changes after initial validation, covering standard functionality, protocol-specific configurations, customisations, automated data entry checks, calculations, and interfaces while considering both previously collected and new data under change control. Section 4.3.5 adds a critical operational gate: trial-specific systems, including updates from protocol amendments, should only be implemented, released, or activated for individual investigator sites after all necessary approvals relevant to that site have been received. Appendix B Section B.1.1 and Appendix C classify dated protocol amendments, approvals, and system validation and change-control records as essential trial records.</li>
  <li>Nonbinding US FDA final guidance (<a href="https://www.fda.gov/media/166215/download">Electronic Systems, Electronic Records, and Electronic Signatures in Clinical Investigations: Questions and Answers</a>, October 2024, nonbinding recommendations interpreting binding 21 CFR Part 11, 21 CFR Part 312, and 21 CFR Part 812 rules): Section III.B Q7 clarifies that risk-based validation, including user acceptance testing (UAT), applies to system functionality, protocol-specific configurations, customizations, data transfers, and interfaces, and that lifecycle changes should be evaluated and validated based on risk without adversely affecting traceability, authenticity, or integrity of new or existing data. Q8 notes that FDA sponsor inspections focus on change control procedures and changes made once a system is in use, and expects sponsors to retain documentation and SOPs covering UAT, change control, and data migration, retention, backup, recovery, and contingency plans. Q12 and Q15 reinforce binding 21 CFR 11.10(e), 11.10(i), and 11.30 expectations that audit trails capture creation, modification, and deletion (date and time, user ID and role, old and new values, and reason where applicable) without obscuring previously recorded information, and that user training is conducted and documented when system changes impact the user.</li>
  <li>Binding US federal regulation (<a href="https://www.law.cornell.edu/cfr/text/21/312.30">21 CFR 312.30</a>, binding US statutory rule scoped strictly to drug and biologic Investigational New Drug applications, distinct from medical-device Investigational Device Exemptions governed by 21 CFR Part 812): Under 21 CFR 312.30(b), a sponsor must submit a protocol amendment for Phase 1 changes that significantly affect subject safety, or Phase 2 and Phase 3 changes that significantly affect subject safety, scope of the investigation, or scientific quality of the study. Under 312.30(b)(2) and 312.30(d)(1)(ii), the sponsor must submit the amendment to FDA and obtain IRB approval under 21 CFR Part 56 before implementation, except for changes intended to eliminate an apparent immediate hazard to subjects, which may be implemented immediately with subsequent FDA and IRB notification under 312.30(e).</li>
</ul>
<p>Notice what those three sources demand together. A mid-study amendment is never a simple schema patch. You have to prove what changed structurally, evaluate both historical and future participant records, validate only the affected automated checks and calculations based on risk, document audit-trail preservation and migration reconciliation, and hold site-level EDC activation until each individual site receives its IRB, IEC, and regulatory clearances.</p>

<h2>Five-part mid-study amendment workflow</h2>
<p>Teams get burned when they paste a redlined amendment summary into a chat window and treat the resulting checklist as their change-control specification. Splitting mid-study amendment analysis into five explicit layers keeps deterministic diffs authoritative, bounds model prose to read-only drafting, and keeps regulated sign-off inside controlled systems of record.</p>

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
      <td>Locked baseline study specification (forms, sections, fields, codelists, edit checks, calculations, visit schedule, saved UAT scenarios), proposed amendment protocol text and redlined summary of changes, read-only live EDC status counts (signed, locked, in-progress, and queried participant records by visit and site), and per-site IRB or IEC approval tracker.</td>
      <td>Clinical Data Manager and study operations lock read-only baseline snapshots and aggregate record-status counts before analysis begins.</td>
    </tr>
    <tr>
      <td>2. Non-AI deterministic baseline</td>
      <td>Automated structural diff comparing the baseline and amended study definitions by stable entity ID across all schema, rule, formula, codelist, and schedule categories, paired with reverse dependency indexing and semantic UAT dependency fingerprinting that flags exact stale scenarios while ignoring wording-only edits.</td>
      <td>Versioned deterministic diff and scenario-impact engines run first on every revision. No downstream language model can suppress, edit, or downgrade a deterministic finding.</td>
    </tr>
    <tr>
      <td>3. Bounded read-only AI output</td>
      <td>A read-only <code>UNVERIFIED_DRAFT</code> amendment narrative card summarizing candidate protocol-to-CRF impacts, flagging potential downstream SDTM or ADaM mapping questions, and linking every claim to a verbatim amendment excerpt or deterministic diff ID. Zero write access to EDC schemas, live participant records, migration scripts, or UAT results.</td>
      <td>Advisory drafting aid only, isolated behind <code>ENABLE_AMENDMENT_AI_SUMMARY=false</code> so teams can turn it off cleanly without blocking change control.</td>
    </tr>
    <tr>
      <td>4. Human reviewer authority</td>
      <td>Five named roles review the deterministic diff, inspect live signed-record migration risk, adjudicate any AI narrative card against source text, approve targeted regression UAT scope, and gate per-site EDC release once local approvals clear.</td>
      <td>Clinical Data Manager, medical or scientific reviewer, biostatistician and standards reviewer, QA or validation lead, and regulatory or clinical operations hold explicit sign-off authority.</td>
    </tr>
    <tr>
      <td>5. Controlled systems of record</td>
      <td>Approved amendment specifications, migration and reconciliation protocols, risk-based UAT execution evidence, audit-trail verification records, user training logs, and per-site release authorizations live in the validated EDC change-control system, Quality Management System (QMS), and Trial Master File (TMF).</td>
      <td>Sponsor data management, QA, and clinical operations maintain essential records under ICH E6 Appendix C and FDA October 2024 Q8 expectations.</td>
    </tr>
  </tbody>
</table>

<p>This separation mirrors the read-only review boundary documented in <code>adr/0067-crf-agent-beta-contract.md</code> (lines 26, 51, and 68). In that contract, amendment baselines and impact analysis are strictly explain and read-only, AI impact narratives are paired with deterministic baseline diffs, dependency analysis, and scenario reruns, and every model claim without a direct source link is treated as an unverified hypothesis rather than a passed check. Just as important, ADR 0067 states explicitly that local design baselines and history in <a href="/crf">/crf</a> support design review and are not 21 CFR Part 11 audit or e-signature certification.</p>

<h2>Grounded walkthrough of the deterministic engine behind /crf</h2>
<p>Rather than describing deterministic impact analysis in the abstract, we can inspect the exact non-AI engines already running on <code>main</code> behind <a href="/crf">Case Report Form Studio (/crf)</a>. Two pure TypeScript modules do the heavy lifting that language models consistently botch during mid-study amendments: <code>lib/crf/internal/study-baseline-diff.ts</code> and <code>lib/crf/internal/scenario-impact.ts</code>.</p>

<h3>1. Stable-ID baseline diffing and reverse dependency tracking</h3>
<p>In <code>lib/crf/internal/study-baseline-diff.ts</code>, <code>BaselineDiffCategory</code> (lines 18 to 26) partitions every study definition into eight explicit categories: <code>study_metadata</code>, <code>form</code>, <code>section</code>, <code>field</code>, <code>rule</code>, <code>formula</code>, <code>codelist</code>, and <code>schedule</code>. When <code>compareStudyToBaseline</code> (lines 1156 to 1185) compares a proposed amendment against a locked baseline snapshot, it calls <code>matchEntities</code> (lines 118 to 185) to pair baseline and current objects by stable entity ID first. Within the same study, an edited or moved field stays paired with its baseline ID instead of looking like an unrelated deletion and insertion, and cross-study comparisons only fall back to unambiguous name tiers when counts are strictly unique on both sides.</p>
<p>The subtle piece for mid-study amendments is what happens when an amendment deletes or splits a field, alters a codelist, or removes a form. If you only diff the current study graph, deleted entities vanish along with the references that used to point at them. To prevent that blind spot, <code>compareStudyToBaseline</code> calls <code>buildDependencyIndex(baselineStudy)</code> (lines 288 to 356) on the baseline snapshot before diffing:</p>

<pre><code class="language-text">DependencyIndex (lib/crf/internal/study-baseline-diff.ts, lines 288-356):
  fieldToRules:     Map&lt;fieldId, Set&lt;ruleLabel&gt;&gt;
                    Indexes rule.targetFieldId, rule.triggerFieldIds,
                    condition.fieldId, condition.compareFieldId,
                    and nested conditionGroups across study.rules and form.rules.
  codelistToFields: Map&lt;codelistId, Set&lt;fieldLabel&gt;&gt;
                    Indexes every field referencing a codelistId.
  formToVisits:     Map&lt;formId, Set&lt;visitLabel&gt;&gt;
                    Indexes every visit assigning a form via assignedFormIds or formIds.</code></pre>

<p>Because that reverse index is built against the baseline study, every <code>BaselineDiffEntry</code> for a deleted field, modified codelist, or changed form retains an explicit <code>affectedUses</code> array listing every rule, field, or visit that depended on it. A reviewer looking at a removed lab field immediately sees which cross-visit edit checks referenced that retired field ID, even after the field is gone from the amended form.</p>

<h3>2. Semantic UAT dependency fingerprinting and targeted reruns</h3>
<p>Knowing what changed in the schema is only half of mid-study change control. The second question QA and validation leads ask is which saved UAT scenarios are now stale and which previously executed UAT evidence remains valid. Re-running every test case in a 60-form study after a single label typo wastes weeks, while skipping one affected cross-visit rule puts live participant data at risk.</p>
<p>In <code>lib/crf/internal/scenario-impact.ts</code>, <code>SCENARIO_DEPENDENCY_VERSION</code> and the freshness types (lines 58 to 148) model scenario standing across four explicit freshness states: <code>never_run</code>, <code>current</code>, <code>stale</code>, and <code>unknown</code>. Only <code>current</code> evidence may ever be presented as a passing verification result. To decide whether an amendment invalidates a saved scenario, <code>resolveDependencySet</code> (lines 321 to 406) computes two transitive dependency closures for every scenario expectation:</p>
<ul>
  <li>Value closure (<code>addFieldValue</code>): Starts from each asserted field, follows its <code>codelistId</code>, and if the field is calculated, recursively resolves every identifier read by <code>calculationFormula</code>.</li>
  <li>State closure (<code>addFieldState</code>): For visibility and requiredness expectations, adds the field value closure and then pulls in every visibility or requiredness rule targeting that field, recursively resolving every condition field and cross-visit reference (<code>visitRefs</code>) read by those rules.</li>
</ul>
<p>Next, the fingerprinting helpers (lines 189 to 260) hash only the semantic aspects of each dependency and intentionally exclude wording-only edits:</p>
<ul>
  <li><code>fieldAspects</code> hashes <code>variableName</code>, <code>dataType</code>, <code>unit</code>, <code>calculationFormula</code>, <code>codelistId</code>, sorted custom codes, and (only when asserted) <code>required</code>. It excludes field labels, help text, and layout changes.</li>
  <li><code>ruleAspects</code> hashes <code>actionType</code>, <code>targetFieldId</code>, conditions, logical operators, condition groups, and formula expressions. It excludes rule names, descriptions, and query wording.</li>
  <li><code>codelistAspects</code> hashes only the sorted option codes. It excludes codelist display names and decode wording.</li>
  <li><code>visitAspects</code> hashes form assignment, <code>targetDay</code>, <code>timepointDays</code>, <code>windowBefore</code>, <code>windowAfter</code>, and repetition settings. It excludes visit display names and OIDs.</li>
</ul>
<p>When <code>assessScenarioFreshness</code> (lines 692 to 838) evaluates a saved scenario after an amendment, it enforces two strict validation guards. First, if a scenario's last run predates per-dependency tracking (missing snapshot or mismatched <code>SCENARIO_DEPENDENCY_VERSION</code>), it checks the legacy whole-form fingerprint: a mismatch returns <code>stale</code>, and a match returns <code>unknown</code> rather than silently upgrading legacy evidence to <code>current</code>. Second, for versioned snapshots, it diffs stored and current aspect hashes, builds structured <code>ScenarioStaleReason</code> messages naming the exact changed object and aspect (such as <code>timing</code> or <code>codes</code>), and feeds <code>analyzeScenarioImpact</code> (lines 845 to 891) to produce a study-wide <code>ScenarioImpactReport</code>. Finally, <code>rerunScenarios</code> (lines 943 to 1025) executes only the selected stale or affected scenarios, records fresh dependency snapshots, and reports skipped scenarios explicitly if a form was removed. You can inspect this baseline diff and scenario impact workflow directly in the live <a href="/crf">/crf</a> studio.</p>

<h2>Synthetic DEMO-301 Protocol Amendment 2 failure walkthrough</h2>
<p>To see why deterministic engines must sit ahead of language models in mid-study change control, walk through a synthetic Protocol Amendment 2 on the fictional <code>DEMO-301</code> study. Suppose <code>DEMO-301</code> is mid-enrollment and Protocol Amendment 2 introduces five concrete edits at once:</p>
<ol>
  <li>Visit schedule change: <code>Visit 4</code> shifts from Day 28 (+/- 3 days) to Day 28 (+/- 5 days) to reduce missed clinic visits.</li>
  <li>Concomitant medication codelist change: A new prohibited drug class code (<code>PROHIB_SGLT2_INHIB</code>) is added to the concomitant medication codelist used on the <code>CM</code> form.</li>
  <li>Lab toxicity field split: One numeric laboratory toxicity grade field (<code>LBTOXGR</code>, stable ID <code>fld_lb_tox_grade</code>) is split into two separate fields (<code>LBTOXGR_CHEM</code> and <code>LBTOXGR_HEME</code>), while an existing cross-visit edit check (<code>EC_V4_TOX_HOLD</code>, checking Visit 3 toxicity against Visit 4 dosing hold) still references the retired field ID <code>fld_lb_tox_grade</code>.</li>
  <li>Live participant record overlap: 42 active participants already have investigator-signed <code>Visit 4</code> records in production EDC under the original Day 28 (+/- 3 days) window and original <code>LBTOXGR</code> schema.</li>
  <li>Wording-only label edit: On the <code>DM</code> Demographics form, the display prompt for <code>BRTHDAT</code> changes from "Date of Birth" to "Participant Date of Birth" with no change to variable name, data type, requiredness, or rules.</li>
</ol>

<h3>How a prose-only AI amendment summary fails</h3>
<p>Suppose a team uploads the redlined Protocol Amendment 2 summary of changes to a language model and asks for an EDC migration and UAT impact list. Because redlined protocol summaries describe clinical intent in prose rather than internal database IDs, edit-check AST references, or live signed-record counts, the model emits a plausible-looking but dangerous <code>UNVERIFIED_DRAFT</code> card:</p>

<pre><code class="language-text">STATUS: UNVERIFIED_DRAFT (Prose-only amendment summary)
SOURCE: Synthetic DEMO-301 Protocol Amendment 2 Summary of Changes

1. Visit 4 window widened to Day 28 (+/- 5 days).
   - Impact: Low operational risk. Update visit window in EDC schedule.
   - Live data migration: None expected (widening a window is backwards compatible).
2. Concomitant medication codelist updated with prohibited class code.
   - Impact: Medium. Add code to CM form dropdown and rerun CM edit checks.
3. Laboratory toxicity grading separated into Chemistry and Hematology fields.
   - Impact: Medium. Replace old toxicity field with two new numeric fields on LB form.
4. Demographics form wording updated ("Date of Birth" to "Participant Date of Birth").
   - Impact: Low. Include DM form in full UAT regression pass to confirm display change.

THREE CRITICAL FAILURES IN THIS DRAFT:
1. Missed orphaned cross-visit rule: Never detected that EC_V4_TOX_HOLD still
   references retired field ID fld_lb_tox_grade across Visit 3 and Visit 4.
2. Missed 42 signed Visit 4 records: Assumed window widening and field splitting
   needed no live migration review, ignoring 42 signed records with historical
   LBTOXGR values and Visit 4 window flags requiring reconciliation and audit-trail
   preservation under ICH E6 Section 4.2.5 and FDA October 2024 Q7 and Q12.
3. Misclassified wording-only Demographics edit: Recommended full DM UAT regression
   for a non-semantic label edit, adding reviewer noise while missing real breakage.</code></pre>

<p>Every one of those three mistakes is realistic. Language models reading protocol prose cannot see orphaned internal IDs inside cross-visit rules, do not know how many signed records sit on a live visit unless fed deterministic EDC status counts, and frequently over-flag visible label changes while under-flagging silent schema dependencies.</p>

<h3>How the deterministic engine catches every defect before human review</h3>
<p>When the same synthetic Amendment 2 draft runs through <code>compareStudyToBaseline</code> and <code>assessScenarioFreshness</code> before human review, the deterministic layer exposes all three issues immediately:</p>
<ul>
  <li>Orphaned cross-visit rule caught by <code>DependencyIndex</code>: <code>compareStudyToBaseline</code> flags <code>fld_lb_tox_grade</code> as <code>removed</code> in the <code>field</code> category and populates <code>affectedUses</code> from <code>fieldToRules</code> with <code>rule "EC_V4_TOX_HOLD"</code>. The reviewer sees the broken cross-visit reference on line one of the diff before touching UAT.</li>
  <li>Codelist and schedule changes scoped precisely: The diff flags the <code>CM</code> codelist as <code>modified</code> with <code>affectedUses</code> from <code>codelistToFields</code>, and flags <code>Visit 4</code> in the <code>schedule</code> category with changed <code>windowBefore</code> and <code>windowAfter</code> attributes. Combined with the deterministic EDC status extract showing 42 signed <code>Visit 4</code> records, the CDM immediately triggers a formal migration, reconciliation, and signature-handling plan rather than an in-place overwrite.</li>
  <li>Targeted UAT invalidation with zero Demographics noise: <code>assessScenarioFreshness</code> marks scenarios touching <code>Visit 4</code> (aspect: <code>timing</code>), the <code>CM</code> codelist (aspect: <code>codes</code>), and <code>EC_V4_TOX_HOLD</code> or <code>fld_lb_tox_grade</code> (change: <code>removed</code>) as <code>stale</code> with explicit <code>ScenarioStaleReason</code> messages. Meanwhile, saved <code>DM</code> scenarios stay <code>current</code> because <code>fieldAspects</code> excludes display labels, saving QA from running pointless regression tests on an unchanged form.</li>
</ul>
<p>Once the deterministic report is complete, the read-only AI summary card can still help reviewers cross-check whether Amendment 2 prose introduced a clinical eligibility exception or safety reporting wording change that has not yet been encoded into the CRF. The model acts as a secondary reading aid, never as the source of truth for schema impact or UAT scope.</p>

<h2>Named five-role approval boundary and single-flag fallback</h2>
<p>Mid-study amendments affect participant safety, primary endpoints, live regulated records, and site-level regulatory permissions. No single role, and certainly no language model, should approve an amendment release alone. Assign explicit, non-overlapping sign-off boundaries across five named roles:</p>

<table>
  <thead>
    <tr>
      <th>Named role</th>
      <th>Explicit approval boundary</th>
      <th>Primary evidence reviewed</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Clinical Data Manager (CDM)</td>
      <td>Approves CRF schema changes, edit-check and cross-visit rule specifications, and the live EDC participant data migration and reconciliation plan (including how signed records like the 42 synthetic <code>Visit 4</code> records are handled without obscuring prior audit-trail entries).</td>
      <td>Deterministic <code>BaselineComparisonResult</code>, reverse <code>affectedUses</code> list, live EDC record-status counts, and migration mapping spec.</td>
    </tr>
    <tr>
      <td>Medical or scientific reviewer</td>
      <td>Approves clinical, participant safety, and eligibility impact of every protocol change, confirms whether new toxicity splits or prohibited medication classes alter clinical review workflows, and verifies whether any immediate-hazard exception applies.</td>
      <td>Approved amendment protocol text, safety and eligibility tables, and source-linked <code>UNVERIFIED_DRAFT</code> clinical notes.</td>
    </tr>
    <tr>
      <td>Biostatistician and standards reviewer</td>
      <td>Approves impact on primary and secondary endpoints, estimands, visit-window analysis flags, controlled terminology codelists, and downstream CDASH, SDTM, and ADaM mappings so historical and post-amendment records remain analyzable together.</td>
      <td>Codelist and schedule diffs, statistical analysis plan alignment notes, and SDTM or ADaM impact specifications.</td>
    </tr>
    <tr>
      <td>QA and validation lead</td>
      <td>Approves risk-based regression UAT scope, verifies that all <code>stale</code> and <code>unknown</code> scenarios are rerun and documented, confirms audit-trail and user-training impact per FDA October 2024 Q7, Q8, Q12, and Q15, and signs change-control closure.</td>
      <td><code>ScenarioImpactReport</code>, targeted UAT execution records, migration reconciliation proof, and QMS change-control package.</td>
    </tr>
    <tr>
      <td>Regulatory and clinical operations</td>
      <td>Owns regulatory submission tracking (such as FDA submission and IRB approval under 21 CFR 312.30 for US drug and biologic INDs) and gates per-site EDC version release so no individual investigator site receives the amended build until its site-specific IRB or IEC and regulatory approvals are documented (ICH E6 Section 4.3.5).</td>
      <td>Per-site IRB or IEC approval letters, regulatory clearance tracker, and site-level EDC version activation log.</td>
    </tr>
  </tbody>
</table>

<p>Just as important as the approval matrix is a clean operational fallback. Wire the read-only AI amendment summary behind a single environment or feature configuration flag: <code>ENABLE_AMENDMENT_AI_SUMMARY=false</code>. When an operator flips that flag off, the UI removes all read-only AI narrative cards immediately while leaving <code>compareStudyToBaseline</code>, <code>ScenarioImpactReport</code>, targeted scenario reruns, and the manual change-control checklist running with zero blockage. No migration plan stalls, no UAT execution breaks, and no per-site release gate depends on model availability.</p>

<h2>Pre-release mid-study amendment review checklist</h2>
<p>Before releasing any amended EDC version to even a single investigator site, run this eight-point deterministic and human-gated checklist:</p>
<ol>
  <li>Lock the pre-amendment baseline study specification and verify stable entity IDs across all forms, sections, fields, rules, formulas, codelists, and visits.</li>
  <li>Run the deterministic baseline diff (<code>compareStudyToBaseline</code>) and inspect every <code>removed</code> and <code>modified</code> entry alongside its reverse <code>affectedUses</code> to catch orphaned cross-visit rules and broken codelist references.</li>
  <li>Pull deterministic live EDC counts by site and visit (signed, locked, in-progress, and queried records) for every modified form, field, codelist, or visit window.</li>
  <li>Document the live data migration and reconciliation plan for previously collected records, confirming that no historical values or audit-trail entries are overwritten or obscured (ICH E6 Section 4.2.5 and FDA October 2024 Q12).</li>
  <li>Run semantic UAT impact analysis (<code>assessScenarioFreshness</code> and <code>analyzeScenarioImpact</code>), verify that zero legacy <code>unknown</code> scenarios are treated as passing, and execute targeted UAT reruns for every <code>stale</code> scenario plus new tests for added fields, codes, and rules.</li>
  <li>If read-only AI summary cards are enabled, verify every cited requirement against verbatim amendment text and deterministic diff entries, and discard any ungrounded or contradictory statement.</li>
  <li>Collect documented sign-off from all five named roles (CDM, medical or scientific reviewer, biostatistician and standards reviewer, QA or validation lead, and regulatory or clinical operations), including user-training updates where site workflows change (FDA October 2024 Q15).</li>
  <li>Enforce per-site EDC version release gating so each investigator site is migrated and activated only after its site-specific IRB or IEC and regulatory approvals are on file (ICH E6 Section 4.3.5 and, for US drug and biologic INDs, 21 CFR 312.30).</li>
</ol>

<h2>Proposed unexecuted shadow-mode pilot design</h2>
<p>Before enabling read-only AI amendment summaries in any active trial, evaluate the workflow in shadow mode. The pilot table below is an unexecuted proposal designed to test whether read-only AI narrative cards genuinely help experienced amendment reviewers without introducing dangerous blind spots or verification drag. No pilot has been run and no efficiency claims are made here.</p>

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
      <td>Human CDM and EDC build lead using the deterministic baseline diff (<code>compareStudyToBaseline</code>) and <code>ScenarioImpactReport</code> alone across 10 historical closed amendments or synthetic amendments, compared against a paired review arm using the same deterministic outputs plus read-only <code>UNVERIFIED_DRAFT</code> AI amendment summary cards.</td>
    </tr>
    <tr>
      <td>Error 1: Critical safety, endpoint, or migration miss</td>
      <td>Any AI summary that omits or downplays a protocol change affecting participant safety, eligibility, primary endpoints, orphaned cross-visit rules, or signed live participant records needing migration reconciliation.</td>
    </tr>
    <tr>
      <td>Error 2: Stale-scope contradiction or invented requirement</td>
      <td>Any AI summary that contradicts deterministic <code>ScenarioImpactReport</code> staleness findings (for example, marking a stale scenario safe to skip or flagging a wording-only label change as structural breakage) or invents a protocol requirement not grounded in verbatim amendment text.</td>
    </tr>
    <tr>
      <td>Error 3: Unapproved live-data modification recommendation</td>
      <td>Any AI output that recommends directly overwriting signed EDC records, bypassing migration reconciliation, suppressing audit trails, or releasing an amended EDC build to a site before local IRB or IEC and regulatory approval.</td>
    </tr>
    <tr>
      <td>Hard stop and redesign thresholds</td>
      <td>Zero-tolerance immediate halt (0% tolerance) for any unflagged critical safety, endpoint, or migration miss, or any per-site release gate violation. Enforce a 5% false-positive noise cap if reviewer verification time in the AI-assisted arm exceeds the manual-plus-deterministic baseline, triggering immediate fallback via <code>ENABLE_AMENDMENT_AI_SUMMARY=false</code> and workflow redesign before any live study use.</td>
    </tr>
  </tbody>
</table>

<p>That verification-time and false-positive cap keeps the pilot honest. If reviewers spend more time refuting noisy AI narrative cards than they spent reading the deterministic baseline diff and protocol summary directly, the honest engineering decision is to flip <code>ENABLE_AMENDMENT_AI_SUMMARY=false</code> and rely on deterministic diffing, semantic UAT fingerprinting, and the five-role review checklist.</p>

<h2>Keeping live EDC change control deterministic</h2>
<p>Mid-study protocol amendments expose the exact boundary between deterministic clinical software and probabilistic text assistants. Stable-ID baseline diffing with reverse dependency indexing catches orphaned cross-visit rules and codelist links every time. Semantic dependency fingerprinting separates real UAT staleness from wording-only label edits and refuses to treat legacy evidence as current. You can inspect both deterministic engines live in <a href="/crf">/crf</a> while keeping every regulated sign-off, live migration reconciliation, and per-site release decision inside controlled human workflows.</p>

<h2>References</h2>
<ul>
  <li><a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH Harmonised Guideline for Good Clinical Practice (ICH E6)</a>: Annex 1 Sections 1.4.7, 4.2.5, 4.3.4(c), 4.3.4(e), 4.3.5, Appendix B Section B.1.1, and Appendix C.</li>
  <li><a href="https://www.fda.gov/media/166215/download">FDA Guidance for Industry: Electronic Systems, Electronic Records, and Electronic Signatures in Clinical Investigations: Questions and Answers (October 2024)</a>: Section III.B Q7, Q8, Q12, Q15, and Glossary.</li>
  <li><a href="https://www.law.cornell.edu/cfr/text/21/312.30">21 CFR 312.30 Protocol amendments</a>: Binding US federal regulation for drug and biologic INDs.</li>
</ul>
`.trim(),
};
