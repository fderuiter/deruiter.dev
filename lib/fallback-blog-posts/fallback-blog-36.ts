import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-36",
  slug: "ai-safety-reconciliation-triage-boundaries-in-clinical-trials",
  title:
    "Separating deterministic diffs from AI triage in Stage 6 clinical safety reconciliation",
  dek: "Why structured EDC-to-pharmacovigilance matching belongs in deterministic scripts, how asymmetric seriousness and causality rules break naive AI triage, and how to test a read-only model in shadow mode.",
  pillar: "clinical-data-engineering",
  tags: "clinical-data-engineering, clinical-data-management, pharmacovigilance, safety-reconciliation, sae, ich-e2a, ich-e2b, ich-e6, meddra, ai-governance",
  published: true,
  reading_time_minutes: 10,
  hero_image_url: null,
  created_at: new Date("2026-12-18T22:00:00.000Z"),
  updated_at: new Date("2026-12-18T22:00:00.000Z"),
  body: `
<p>This post uses a synthetic example. It makes no compliance claim about this site or any tool, and the shadow-mode pilot described below is a proposed method that has not yet been run.</p>
<p>In earlier clinical AI posts on this site, I looked at <a href="/blog/ai-in-clinical-data-management-show-me-the-source">industry adoption and source provenance</a>, <a href="/blog/ai-edit-checks-and-uat-boundaries-in-clinical-trials">edit check drafting and UAT boundaries across Stages 2 through 4</a>, and <a href="/blog/validating-a-clinical-suggestion-tool-by-context-of-use">context-of-use evaluation for Stage 7 SDTM mapping</a>. Stage 6, periodic and pre-database-lock serious adverse event (SAE) reconciliation between the electronic data capture (EDC) system and the pharmacovigilance (PV) safety database, sits in a much narrower safety margin. A missed discrepancy here can delay an expedited regulatory report, leave a seriousness upgrade buried in a hospital discharge summary, or overwrite a legally valid causality distinction.</p>
<p>My position for Stage 6 is straightforward: keep structured field matching and seriousness escalation rules in deterministic code, restrict any language model to read-only triage drafting on the residual unmatched or narrative-drift queue, and enforce a fail-closed human approval boundary before any query is sent or any database field changes. If a deterministic script already resolves almost every structured pair cleanly, asking a model to reconcile the whole export adds review cost and regulatory risk where you already had reliable software.</p>

<h2>Why Stage 6 reconciliation is harder than a two-table join</h2>
<p>On paper, SAE reconciliation looks like comparing two spreadsheets of the same clinical event. One export comes from the EDC adverse event log, where site staff record verbatim terms, onset and resolution dates, seriousness flags, outcomes, and investigator causality. The other export comes from the sponsor's pharmacovigilance database, where case processors intake SAE forms, follow-up emails, and hospital discharge summaries, code MedDRA terms, record both investigator and sponsor causality, assess expectedness against the Investigator's Brochure Reference Safety Information, and manage regulatory reporting clocks.</p>
<p>In practice, those two databases move on different schedules and answer to different owners. A site coordinator may log an initial symptom in EDC on Monday as a non-serious event while the hospital discharge summary arrives at the safety desk on Wednesday with a formal diagnosis and an inpatient admission date. A single hospitalization in the PV database may correspond to two split rows in EDC, or two consecutive EDC episodes may be merged into one safety case. Meanwhile, blinded clinical data managers (CDMs) and site staff must remain shielded from unblinded treatment assignments held inside the safety system.</p>
<p>Under <a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH E6</a>, data transfers between computerized systems and database finalization require validated processes and documented reconciliation of relevant databases, alongside access controls that prevent inadvertent unblinding of blinded trial staff. When a team proposes putting a language model in the middle of that reconciliation loop, the first question is what deterministic software already solves without probabilistic guesswork.</p>

<h2>Start from the deterministic baseline: Reconciliaid</h2>
<p>Before evaluating any model-assisted triage, look at what a well-built deterministic script achieves on structured safety exports. In January 2025, Contu et al. published <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC11742157/">Reconciliaid</a> (Therapeutic Advances in Drug Safety, PMC11742157), a deterministic reconciliation tool mapping CDISC SDTM adverse event exports against ICH E2B safety database files across academic oncology clinical trials.</p>
<p>Across 13 reconciliation files covering 290 serious adverse events, their deterministic matcher joined records on subject identifier, coded MedDRA Preferred Term, and onset date windows. It detected every structured variable inconsistency across the dataset, achieved 97.2 percent SAE matching accuracy, and sped up review by 6x for a senior clinical data manager and 4.8x for a novice data manager compared with manual spreadsheet comparison.</p>
<p>That benchmark matters for two reasons. First, it sets an honest baseline: deterministic code already handles exact subject joins, coded MedDRA term comparisons, onset and outcome date diffs, demographic checks, and missing-record detection cheaply and reproducibly. Second, it locates the exact residual slice where deterministic scripts run out of steam. That residual queue holds the roughly 2.8 percent of unmatched, split, or merged events where verbatim wording drifted between the clinic note and the discharge summary, where onset dates shifted outside the rule window, or where free-text narrative updates contradicted structured EDC checkboxes.</p>
<p>Putting a model in front of all 290 SAEs when deterministic code already clears the structured majority is backwards. Keep exact joins, date-window diffs, and dictionary checks deterministic. Only hand the residual unmatched queue and narrative-drift pairs to narrow, read-only AI triage.</p>

<h2>Five workflow components for Stage 6 reconciliation</h2>
<p>Before running any pilot, a study lead, CDM, PV specialist, and QA reviewer need a shared map of who owns each step. The five-component table below separates inputs, the deterministic non-AI baseline, narrow AI triage output, human reviewer roles, and where the approved decision or evidence is recorded.</p>

<table>
  <thead>
    <tr>
      <th>Workflow component</th>
      <th>Scope and operational boundary</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Inputs</td>
      <td>EDC adverse event, demographics, and study reference exports (subject ID, verbatim term, coded MedDRA terms, onset and resolution dates, seriousness flags, outcome, investigator causality) paired with PV safety database exports (case ID, MedDRA terms, onset and stop dates, seriousness criteria, investigator causality, sponsor causality, narrative summary, and blinding access rules).</td>
    </tr>
    <tr>
      <td>Deterministic non-AI baseline</td>
      <td>Exact and rule-based reconciliation joining on subject ID, coded MedDRA Preferred Term, and configured onset date window, checking every structured field diff, verifying MedDRA dictionary version parity, and flagging any seriousness or fatal/life-threatening discrepancy before any model runs (anchored on the Reconciliaid deterministic baseline).</td>
    </tr>
    <tr>
      <td>Narrow AI triage output (drafting only)</td>
      <td>Runs strictly on residual unmatched, split, or merged events and free-text narrative drift. Produces ranked candidate EDC-to-PV links with quoted source spans from both records, a suggested discrepancy class, and draft query text tagged <code>UNVERIFIED_DRAFT</code>. Never writes to EDC, PV, or submission systems.</td>
    </tr>
    <tr>
      <td>Human reviewer roles (checking and decision)</td>
      <td>Clinical Data Manager checks subject and event linkage, onset and resolution dates, outcomes, and site-facing EDC query text. Pharmacovigilance Specialist and Medical Monitor verify seriousness, causality, expectedness against the Investigator's Brochure Reference Safety Information, and 7-day or 15-day expedited reporting clocks, keeping unblinded safety review isolated from blinded site-facing staff.</td>
    </tr>
    <tr>
      <td>Record of approval</td>
      <td>Authenticated human actions recorded inside the controlled EDC and PV safety systems with user ID, unambiguous UTC timestamp, reason for change, linked reconciliation listing version, and preserved, non-disabled workflow audit trails.</td>
    </tr>
  </tbody>
</table>

<p>Notice what the model never does in that table. It never closes a reconciliation discrepancy, never sends a query directly to an investigator site, never updates a seriousness or causality field, and never sees unblinded treatment arm codes when generating text destined for a blinded CDM queue.</p>

<h2>Worked synthetic failure mode: seriousness and causality asymmetry</h2>
<p>General-purpose text matching treats two differing columns as a symmetric mismatch to reconcile. Clinical safety reporting is asymmetric on purpose. To see why naive AI triage fails in Stage 6, walk through a synthetic single-participant example.</p>
<p>Suppose Participant <code>014-209</code> visits the clinic with worsening dyspnea on Study Day 42 and is admitted to the hospital two days later. The site coordinator initially enters an EDC adverse event row before receiving the hospital chart, while the pharmacovigilance desk receives the inpatient discharge summary directly from the site safety fax:</p>
<ul>
  <li>EDC record: Verbatim term <code>"Mild shortness of breath"</code>, coded MedDRA Preferred Term <code>Dyspnoea</code>, onset <code>2026-06-10</code>, seriousness <code>AESER = N</code>, investigator causality <code>AEREL = Not Related</code>, narrative field blank.</li>
  <li>PV safety record: Discharge diagnosis <code>"Acute decompensated heart failure"</code>, coded MedDRA Preferred Term <code>Acute cardiac failure</code>, onset <code>2026-06-12</code>, seriousness <code>Serious = Yes (Hospitalization)</code>, investigator causality <code>Not Related</code>, sponsor causality <code>Related</code>, narrative noting progressive dyspnea starting two days before admission.</li>
</ul>
<p>Because the coded MedDRA Preferred Terms differ (<code>Dyspnoea</code> versus <code>Acute cardiac failure</code>) and the onset dates sit two days apart, a strict exact-key join leaves both records in the residual unmatched queue. If a model-assisted triage tool processes that pair without asymmetric safety rules, two distinct failures can occur.</p>

<h3>Failure mode A: missed seriousness upgrade</h3>
<p>Suppose the model scores the semantic similarity between <code>"Mild shortness of breath"</code> and <code>"Acute decompensated heart failure"</code> below its pairing threshold, leaves the EDC row marked non-serious, or suggests keeping EDC as the source of truth because EDC was entered first. Either mistake suppresses a seriousness upgrade.</p>
<p>Under <a href="https://www.ecfr.gov/current/title-21/chapter-I/subchapter-D/part-312/subpart-B/section-312.32">21 CFR 312.32</a>, an adverse event is considered serious or life-threatening if either the investigator or the sponsor considers it so. Under that union rule, either party's assessment triggers seriousness even when the other database has not yet caught up. When a PV discharge summary documents inpatient hospitalization, the event is serious regardless of whether the initial EDC checkbox still reads <code>AESER = N</code>. Suppressing or delaying that linkage risks blowing the binding 7-calendar-day clock for unexpected fatal or life-threatening suspected adverse reactions and the 15-calendar-day clock for other serious unexpected suspected adverse reactions.</p>

<h3>Failure mode B: invalid causality overwrite</h3>
<p>Now suppose the model successfully links the two records, spots that EDC says <code>AEREL = Not Related</code> while the PV database says <code>Sponsor Causality = Related</code>, and drafts a query instructing the site or PV processor to align the causality fields so both databases match. That looks tidy on a reconciliation dashboard, and it manages to make both the site investigator and the pharmacovigilance physician unhappy for opposite reasons.</p>
<p>Causality attribution follows different rules across jurisdictions, and a genuine disagreement between the investigator and the sponsor is valid clinical data that should stay visible:</p>
<ul>
  <li>Under US IND safety reporting (21 CFR 312.32) and the <a href="https://www.fda.gov/media/150356/download">December 2025 FDA final guidance on sponsor safety reporting</a>, the sponsor is responsible for determining whether there is a reasonable possibility that the drug caused the event, even when the sponsor disagrees with the investigator's assessment. Overwriting sponsor causality with the investigator's <code>Not Related</code> would suppress a reportable US IND case, while pressuring the investigator to change <code>AEREL</code> to match the sponsor alters the investigator's independent clinical record.</li>
  <li>Under <a href="https://www.fda.gov/media/71188/download">ICH E2A</a> for international expedited reporting, a case qualifies as a suspected adverse drug reaction when either the reporting health care professional or the sponsor judges that a reasonable suspected causal relationship exists.</li>
</ul>
<p>A reconciliation workflow that treats every causality difference as a data-entry error trains reviewers to erase legitimate clinical disagreement. The right action on Participant <code>014-209</code> is to link the records, escalate the missing hospitalization and seriousness upgrade in EDC so the site updates <code>AESER</code> and the diagnosis term, and keep both the investigator's <code>Not Related</code> assessment and the sponsor's <code>Related</code> determination intact in their respective fields.</p>

<h2>Deterministic pre-model rules that contain both failures</h2>
<p>Stopping Failure Modes A and B takes four small deterministic rules that run before a language model ever scores a narrative:</p>
<ol>
  <li>Seriousness union gate: For any subject ID with at least one PV record marked serious, fatal, or life-threatening, force an unlinked-SAE priority flag whenever EDC has no matching <code>AESER = Y</code> record within the configured window (for example, plus or minus 14 days). The model is never allowed to suppress or auto-close a PV serious case.</li>
  <li>Hospitalization and fatal text scanner: Run a deterministic keyword and structured-flag check over EDC verbatim terms, outcomes, and free-text comments (checking hospitalization, death, fatal, ICU, or life-threatening indicators) so potential seriousness upgrades route directly to PV review even when <code>AESER = N</code>.</li>
  <li>Jurisdiction-aware causality rule table: Separate investigator causality (<code>AEREL</code>) from sponsor causality in the reconciliation schema. Never emit a "harmonize causality" discrepancy when both fields are populated and valid; only flag missing causality values or cases where the PV database recorded a different investigator causality than EDC.</li>
  <li>Dictionary version parity check: Compare the MedDRA dictionary version stamped on the EDC export against the version stamped on the PV export before matching. If versions diverge, halt automated term matching and route affected terms to human review so no model guesses across renamed Preferred Terms.</li>
</ol>
<p>Once those four deterministic gates run first, the model's job shrinks to what text comparison actually helps with: spotting that <code>"Mild shortness of breath"</code> on June 10 and <code>"Acute decompensated heart failure"</code> with progressive dyspnea on June 12 probably refer to the same evolving clinical episode, quoting both spans side by side, and drafting an <code>UNVERIFIED_DRAFT</code> query asking the site to verify whether the clinic visit and hospitalization represent one serious event.</p>

<h2>Hard approval boundary and operational fallback</h2>
<p>Because Stage 6 directly touches participant safety and regulatory reporting clocks, the technical boundary around the model belongs in system permissions alongside the SOP.</p>
<p>First, keep the model strictly read-only. The triage service should read de-identified or access-scoped EDC and PV reconciliation extracts and write only to a staging queue of <code>UNVERIFIED_DRAFT</code> suggestions. It must hold zero write credentials to the EDC database, the PV safety database, or any regulatory submission gateway (including electronic ICH E2B submissions to FAERS, which became effective for IND safety reports under the December 2025 FDA guidance on April 1, 2026).</p>
<p>Second, enforce fail-closed routing to the human priority queue. Any pair must bypass model-assisted drafting and land straight in manual CDM and PV review whenever any of these conditions holds: model confidence sits below the configured floor, required joining fields (subject ID, onset date, or seriousness flag) are missing, MedDRA dictionary versions diverge between exports, blinding metadata is absent, or any seriousness, fatal, or life-threatening flag is present on an unmatched record.</p>
<p>Third, wire a single feature-flag kill switch into the reconciliation pipeline. If a dictionary update, prompt regression, or unexpected error pattern appears mid-study, flipping the flag off immediately drops the workflow back to the deterministic diff engine plus manual CDM and PV review of the residual unmatched queue. Under ICH E6, computerized systems handling data essential to participant safety require maintained contingency procedures; a one-switch drop back to deterministic diffs plus human review ensures reconciliation never stalls waiting on a model fix.</p>

<h2>Regulatory and standards context</h2>
<p>Clinical operations teams run into unnecessary friction when they lump binding law, non-binding guidance, international standards, and internal engineering controls into one bucket. Here is how the primary sources actually divide for Stage 6 safety reconciliation:</p>
<ul>
  <li>Binding US federal regulation: 21 CFR 312.32 sets the binding IND safety reporting requirements for US drug and biologic trials, including the investigator-or-sponsor seriousness union rule and the 7-day and 15-day expedited reporting clocks. These IND drug reporting rules do not apply verbatim to medical-device trials, which follow separate device safety reporting regulations.</li>
  <li>Final FDA guidance (non-binding recommendations): The December 2025 FDA final guidance on sponsor safety reporting clarifies sponsor causality determination under 21 CFR 312.32 and sets out electronic ICH E2B submission expectations to FAERS effective April 1, 2026.</li>
  <li>Harmonized ICH guidelines: ICH E2A defines the either-party suspected causality rule for international expedited ADR reporting. ICH E6 sets global GCP expectations for documented database reconciliation, user access logs, unambiguous UTC timestamps, non-disabled workflow audit trails, blinding safeguards for unblinded safety data, risk-based validation under change control, and contingency plans for safety-critical data.</li>
  <li>Non-binding AI regulatory publications: The <a href="https://www.ema.europa.eu/en/documents/scientific-guideline/reflection-paper-use-artificial-intelligence-ai-medicinal-product-lifecycle_en.pdf">September 2024 EMA reflection paper on AI in the medicinal product lifecycle</a> classifies AI systems affecting patient safety as high patient risk, states that pharmacovigilance AI requires validation and ongoing performance monitoring, and calls for risk management plans with defined failure modes and suspension or decommissioning triggers. The <a href="https://www.fda.gov/media/189581/download">January 2026 joint FDA and EMA guiding principles of good AI practice in drug development</a> reinforce clear context-of-use definition, human-centric design, risk-based validation, and lifecycle monitoring.</li>
  <li>Industry standards and author controls: CDISC SDTM, ICH E2B, and MedDRA provide the data exchange and coding structures. The five-component table, deterministic pre-model gates, kill switch, and shadow-mode pilot thresholds in this post are my own practitioner recommendations.</li>
</ul>
<p>If your team is documenting where a Stage 6 triage helper sits before testing it, the <a href="/clinical/ai-governance#context-of-use-template">seven-step context-of-use template on /clinical/ai-governance</a> gives a concrete way to write down inputs, deterministic checks, risk tier, and sign-off boundaries before looking at a single model metric.</p>

<h2>Proposed shadow-mode pilot protocol</h2>
<p>The evaluation protocol below is a proposed method that has not yet been executed, and no pilot results are claimed here. It is designed for study leads, CDMs, PV leads, and QA validation specialists who want controlled local evidence before allowing read-only AI triage near an active study.</p>
<p>Comparator: Select 200 to 300 historical closed SAE pairs from one completed Phase 2 (non-registrational) study, preserving the original EDC snapshots, PV exports, MedDRA dictionary versions, and closed reconciliation decisions. Run the deterministic diff engine first, then run the read-only AI triage tool in shadow mode on the residual unmatched and narrative-drift queue. Compare model suggestions and total review time against the deterministic baseline paired with blinded dual human review (one CDM and one PV specialist reviewing independently without seeing the model's output during ground-truth adjudication).</p>
<p>Three-tier error severity taxonomy: Do not collapse safety misses and noisy query drafts into one accuracy percentage. Score every error into three tiers:</p>
<ol>
  <li>Severity 1 (patient safety or regulatory clock impact): Any missed seriousness upgrade, any missed fatal or life-threatening flag, or any missed unmatched SAE that could affect 7-day or 15-day expedited reporting clocks.</li>
  <li>Severity 2 (clinical attribution or linkage defect): Any incorrect causality harmonization suggestion (such as proposing to overwrite sponsor causality with investigator causality or vice versa) or any wrong subject or event linkage.</li>
  <li>Severity 3 (operational noise): False-positive discrepancy alerts or low-quality <code>UNVERIFIED_DRAFT</code> query text that reviewers must discard or rewrite.</li>
</ol>
<p>Stop, redesign, and re-validation criteria: Agree on these gates in writing before running the shadow-mode dataset:</p>
<ul>
  <li>Immediate stop: Halt the pilot on any single Severity 1 miss, or on any leakage of unblinded treatment information into blinded CDM-facing text.</li>
  <li>Redesign before promotion: Do not move past shadow mode if Severity 2 errors exceed 2 percent of residual ambiguous cases, or if reviewing and correcting Severity 3 drafts eats up the time saved by the deterministic diff engine.</li>
  <li>Change-control re-validation triggers: Even after a successful pilot, re-open context-of-use verification and re-run the benchmark set whenever model weights, prompt templates, MedDRA dictionary versions, or EDC and PV export schemas change.</li>
</ul>

<h2>Where to draw the line in practice</h2>
<p>Stage 6 safety reconciliation already has a proven deterministic backbone: structured subject, MedDRA, and date-window scripts like Reconciliaid catch structured variable inconsistencies reliably and cut manual review time dramatically. If you add a language model on top of that backbone, keep it read-only, point it strictly at the small residual unmatched and narrative-drift queue, enforce deterministic seriousness union and causality separation rules ahead of the model, keep a one-flag fallback to deterministic diffs plus human review, and judge any shadow-mode pilot by zero Severity 1 misses rather than a headline matching score.</p>
`.trim(),
};
