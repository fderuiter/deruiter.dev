import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-54",
  slug: "stage-7-medical-coding-meddra-whodrug-ai-boundaries",
  title:
    "Separating Deterministic Dictionary Coding From AI Verbatim Triage in Stage 7 Medical Coding",
  dek: "Why pinned MedDRA and WHODrug tables stay authoritative, how compound verbatims, regional trade names, and biannual upversioning trip up language models, and how to test AI candidate ranking in shadow mode before touching study records.",
  pillar: "clinical-data-engineering",
  tags: "clinical-data-engineering, clinical-data-management, medical-coding, meddra, whodrug, sdtm, ich-e6, ai-governance",
  published: true,
  reading_time_minutes: 16,
  hero_image_url: null,
  created_at: new Date("2026-12-20T04:00:00.000Z"),
  updated_at: new Date("2026-12-30T23:10:00.000Z"),
  body: `
<p>All worked examples in this post are synthetic. This post makes no compliance claims about this site or any tool, and the shadow-mode pilot described below is a proposed method that has not yet been run.</p>

<p>My thesis for Stage 7 medical coding is straightforward. Keep exact dictionary matching, approved study synonym lists, case and spelling enforcement, hierarchy propagation, and dictionary version comparisons inside deterministic software backed by pinned MedDRA and WHODrug tables. Restrict any AI assistant to read-only candidate ranking (at most three candidates with cited dictionary codes), compound split alerts, and draft site clarification queries stamped as unverified drafts. Require a qualified medical coder to approve every code and a medical monitor to adjudicate ambiguous, serious, or clinically nuanced terms, while preserving a single configuration flag that falls back cleanly to deterministic auto-coding and manual review.</p>

<p>Across this clinical AI series, I have been drawing a practical line between deterministic clinical software and read-only model assistance at each stage of a trial. Earlier posts covered <a href="/blog/ai-study-design-boundaries-in-clinical-trials">Stage 1 study design</a>, <a href="/blog/ai-edit-checks-and-uat-boundaries-in-clinical-trials">Stages 2 through 4 edit checks and UAT</a>, <a href="/blog/stage-5-clinical-query-management-boundaries-and-pilot">Stage 5 query management</a>, <a href="/blog/ai-safety-reconciliation-triage-boundaries-in-clinical-trials">Stage 6 safety reconciliation</a>, <a href="/blog/validating-a-clinical-suggestion-tool-by-context-of-use">context-of-use validation</a>, <a href="/blog/rbqm-and-central-monitoring-ai-decision-framework">RBQM and central monitoring</a>, and <a href="/blog/stage-8-database-lock-readiness-boundaries-and-pilot">Stage 8 database lock readiness</a>. One high-stakes Stage 7 workflow remained open: medical coding of adverse events in MedDRA and concomitant medications in WHODrug.</p>

<p>Medical coders and clinical data managers know why Stage 7 resists shortcuts. Sites enter free-text verbatim terms into EDC forms under clinic pressure, full of abbreviations, misspellings, regional brand names, and compound phrases. Exact auto-coding handles clean repeats quickly, while the remaining 15% to 35% of verbatims land in manual coding queues where a single wrong code can split a safety signal across two Preferred Terms or assign the wrong active substance to a concomitant medication. Commercial machine learning tools already exist for parts of this queue: <a href="https://who-umc.org/whodrug/whodrug-global/applications-and-services/koda/">WHODrug Koda</a> applies machine learning to automated drug name coding (including non-unique names) and ATC selection via API or web application. Even so, public product documentation leaves a practical gap for study teams: how to govern both MedDRA and WHODrug under one workflow boundary, where human coder and medical monitor sign-off must sit, and what stop rules should halt a pilot before a single suggested code reaches a live study database.</p>

<h2>Regulatory and terminology scope without blurring authority</h2>

<p>Medical coding discussions get messy fast when teams cite international consensus guidelines, terminology user guides, technical submission specifications, and nonbinding draft guidance as if they carry identical legal weight. Keeping the five source categories distinct makes study SOPs and validation plans much easier to defend:</p>

<ul>
  <li>International consensus guidelines (<a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH E6</a>): ICH E6 explicitly names medical coding among the pre-specified activities used to finalise clinical trial data sets prior to analysis. For computerised systems supporting those workflows, it expects unambiguous UTC audit trails capturing data changes and workflow actions, risk-based life-cycle validation under change control, and role-based user access preserving individual attributability. ICH guidelines become legally binding only upon regional adoption.</li>
  <li>ICH-endorsed terminology user guides (MedDRA Term Selection: Points to Consider): Maintained by the MedDRA Maintenance and Support Services Organization (MSSO) and referenced by the FDA technical conformance guide, this user guide instructs coders to select only current Lowest Level Terms (LLTs), verify the Preferred Term through System Organ Class hierarchy without altering Primary SOC, avoid inferring unstated diagnoses, query vague or conflicting verbatims, and split compound terms when splitting preserves clinical meaning.</li>
  <li>Industry best-practice and technical guides from Uppsala Monitoring Centre (WHODrug Best Practices for B3 and C3 formats, and the UMC guide on using WHODrug in the CDISC SDTM CM domain): These UMC guides explain how Non-Unique Product names require C3 differentiators (country, pharmaceutical form, marketing authorization holder), Umbrella records, or Change Requests rather than guessed ingredients, how ATC classification reflects main indication and mechanism of action rather than every clinical use, how biannual releases require impact review, and how standardized Substance generic names map into SDTM CMDECOD with overflow truncation into SUPPCM.</li>
  <li>U.S. FDA technical specifications (<a href="https://www.fda.gov/media/153632/download">FDA Study Data Technical Conformance Guide</a>, incorporated by reference into FDA Standardized Study Data guidance): This specification expects exact dictionary case and spelling, Primary SOC MedDRA hierarchy variables, active substances in CMDECOD, 4th-level or most specific ATC in CMCLAS and CMCLASCD without writing the literal word "Multiple", additional ATC classes in SUPPCM or FACM, and single-version MedDRA and WHODrug Global pooling in the Integrated Summary of Safety (ISS).</li>
  <li>Nonbinding U.S. FDA draft guidance (<a href="https://www.fda.gov/media/184830/download">Considerations for the Use of Artificial Intelligence to Support Regulatory Decision-Making for Drug and Biological Products</a>): Explicitly marked draft and not for implementation, this document is scoped to drugs and biological products rather than devices or routine internal operations. Its 7-step Risk-Based Credibility Assessment Framework ties validation rigor to Context of Use, model influence, and decision consequence, and highlights data drift and life-cycle maintenance when models sit near regulated safety data.</li>
</ul>

<p>The architecture, boundary table, worked failure analyses, review checklist, and shadow-mode pilot below are my own practitioner recommendations built on top of those primary sources. Before testing any AI coding assistant on study verbatims, record its read-only scope and fallback triggers in the <a href="/clinical/ai-governance#context-of-use-template">context-of-use template on /clinical/ai-governance</a>.</p>

<h2>Stage 7 workflow boundary and single-flag fallback</h2>

<p>Most AI coding mistakes happen when a team treats dictionary coding as a free-text generation task instead of a constrained lookup against a pinned controlled vocabulary. Separating the workflow into five explicit layers keeps deterministic lookups authoritative and makes the approval boundary inspectable.</p>

<p>Upstream form capture and downstream submission packaging on this site illustrate the deterministic bookends directly: <a href="/crf">Case Report Form Studio</a> models structured CDASH-oriented form fields (such as verbatim terms, routes, doses, and indications), <a href="/study-data">Study Data Pipeline</a> builds SDTM domains and Define-XML deterministically from synthetic study data, and <a href="/proof">the formal proof checker</a> shows how binary invariant checking rejects invalid states without guesswork. Stage 7 sits between those bookends and deserves the same structural discipline.</p>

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
      <td>Inputs</td>
      <td>Read-only EDC adverse event verbatims, concomitant medication verbatims, route, dose, indication, site country, pharmaceutical form, marketing authorization metadata when captured, and serious AE flags.</td>
      <td>Clinical data management exports locked snapshots linked by subject ID, form ID, and record ID.</td>
    </tr>
    <tr>
      <td>Deterministic non-AI baseline</td>
      <td>Pinned MedDRA and WHODrug B3/C3 dictionary tables, approved study synonym lists, exact dictionary case and spelling checks, hierarchy propagation to Primary SOC and ATC, and MSSO (MedDRA Version Report, MedDRA Version Analysis Tool) or UMC version-diff tools for upversioning.</td>
      <td>Validated coding engine runs first on every verbatim. Exact dictionary matches and approved synonyms resolve deterministically.</td>
    </tr>
    <tr>
      <td>Narrow AI output (advisory only)</td>
      <td>Read-only top-3 ranked candidate codes with cited dictionary codes from the pinned release, split-term alerts for compound verbatims, or draft site clarification queries stamped as unverified drafts. Zero write access to coding tables or EDC.</td>
      <td>Disabled cleanly via a single configuration flag returning teams to deterministic auto-coding and manual review.</td>
    </tr>
    <tr>
      <td>Human reviewer roles</td>
      <td>Qualified medical coder inspects verbatim context, verifies current LLT or WHODrug record differentiators, and selects or rejects codes. Medical monitor adjudicates serious events, ambiguous clinical concepts, and split-term clinical meaning.</td>
      <td>Named medical coder approves routine manual codes. Medical monitor signs off on escalated or clinically ambiguous terms.</td>
    </tr>
    <tr>
      <td>System of record</td>
      <td>Validated coding database with UTC audit trail and individual user attributability (ICH E6) exporting coded terms to SDTM AE, CM, SUPPCM, and Define-XML, maintaining single-version MedDRA and WHODrug Global pooling for the Integrated Summary of Safety (ISS).</td>
      <td>Lead medical coder and Lead CDM verify reconciliation, exact dictionary spelling, and version alignment before database lock.</td>
    </tr>
  </tbody>
</table>

<p>That single-flag fallback is non-negotiable in production operations. If a model endpoint degrades, starts returning out-of-vocabulary strings, or trips a pilot stop rule, flipping the coding AI configuration flag off removes the candidate panel immediately. Exact auto-coding, approved synonym tables, manual coding queues, and SDTM exports continue without interruption.</p>

<h2>Three worked synthetic failure modes</h2>

<p>Generic vendor demos usually test clean verbatims like "Headache" or "Aspirin" that deterministic exact matching already solves in milliseconds. Real coding risk hides in the residual manual queue. The three synthetic failure modes below show where probabilistic models break clinical coding rules, how a reviewer or deterministic check detects each error, and what mandatory fallback applies.</p>

<h3>Failure mode 1: compound and ambiguous MedDRA adverse event verbatims</h3>

<p>Consider four synthetic adverse event verbatims drawn from routine clinic entry patterns: "nausea and dizziness after infusion", "GU pain", "Turned green", and a one-character pair, "Lip sore" versus "Lip sores".</p>

<p>A language model prompted to pick the best MedDRA term routinely over-interprets all four. On "nausea and dizziness after infusion", a model often invents an unstated diagnosis such as "Infusion related reaction" instead of splitting the compound event. On "GU pain", it guesses "Genitourinary tract pain" or "Gastric ulcer pain" depending on neighboring lab rows. On "Turned green", it guesses "Jaundice" or "Skin discolouration". On "Lip sore" versus "Lip sores", semantic embeddings treat singular and plural as near-identical strings even though MedDRA Term Selection: Points to Consider explicitly notes that "Lip sore" maps to Preferred Term "Lip pain" while "Lip sores" maps to Preferred Term "Cheilitis".</p>

<blockquote>
  <p>Status: Unverified draft. Synthetic verbatim: "nausea and dizziness after infusion" (non-serious AE). Bad model output: Single LLT "Infusion related reaction" (inferred unstated diagnosis). Required rule check: Compound symptoms ("nausea" and "dizziness") are present with no investigator diagnosis stated. Splitting preserves clinical meaning, so route for two current LLTs ("Nausea" and "Dizziness") plus a neutral site query confirming whether the investigator attributes an infusion-related reaction. Never auto-assign an unstated diagnosis.</p>
</blockquote>

<p>Detection combines two simple steps. First, deterministic pre-checks flag conjunctions ("and", "with", "/"), short ambiguous abbreviations ("GU", "SOB", "MI"), and exact-string mismatches against the pinned LLT table so singular and plural shifts like "Lip sore" and "Lip sores" never collapse through fuzzy normalization. Second, the medical coder checks whether the proposed candidate adds a diagnosis that the investigator never wrote.</p>

<p>The mandatory fallback follows MedDRA Term Selection: Points to Consider directly. For vague or ambiguous verbatims like "GU pain" or "Turned green", the workflow blocks code approval and drafts a neutral site clarification query (stamped as an unverified draft) asking the site to verify the medical concept in source records. If clarification is genuinely unavailable after site follow-up, the coder codes only what is known (for example, "Pain" for "GU pain", or "Unevaluable event" for "Turned green") rather than guessing. For compound verbatims where splitting preserves clinical meaning, the coder splits the record into multiple current LLTs rather than collapsing them into an invented syndrome.</p>

<h3>Failure mode 2: regional and multi-ingredient WHODrug trade names</h3>

<p>Concomitant medication verbatims fail in a different way because trade names are not globally unique. Suppose a multi-country study receives three synthetic medication entries: "Bradosol" with no site country or dosage form passed to the prompt, "cold and flu tablets" with no active ingredient details, and "omeprazol/lanzoprazole" entered on a single line by a busy coordinator.</p>

<p>An ungrounded model sees "Bradosol" and confidently outputs one active substance, such as benzalkonium chloride. Under WHODrug Best Practices, BRADOSOL is a classic Non-Unique Product name whose active substance differs across countries and formulations (mapping to benzalkonium chloride, domiphen bromide, or hexylresorcinol depending on the specific product). Guessing one ingredient silently corrupts concomitant medication exposure tables. On "cold and flu tablets", a model invents a familiar multi-ingredient combination from its training data instead of querying the site for the actual product name or ingredients. On "omeprazol/lanzoprazole", a model looks for a single combination record even though this is a non-combination multi-drug verbatim that should be split into individual ingredients (omeprazole and lansoprazole).</p>

<blockquote>
  <p>Status: Unverified draft. Synthetic verbatim: "Bradosol" (oral route, country missing, pharmaceutical form missing). Bad model output: Active substance "benzalkonium chloride" guessed without differentiators. Required rule check: Deterministic lookup marks BRADOSOL as a Non-Unique Product name in WHODrug B3/C3, and required C3 differentiators (country, pharmaceutical form, marketing authorization holder) are incomplete. Mandatory fallback: block single-ingredient assignment, issue a neutral site query for exact product packaging and form, or apply the documented Umbrella record or UMC Change Request procedure.</p>
</blockquote>

<p>Deterministic dictionary metadata catches this reliably without leaning on model confidence scores. Every WHODrug B3/C3 lookup should check whether the matched product name is flagged as Non-Unique across the pinned release and whether required C3 differentiators (country, pharmaceutical form, and marketing authorization holder) are populated. A second deterministic check flags slash-separated or multi-drug verbatims that do not match an existing validated combination product.</p>

<p>When differentiators are missing or a verbatim is vague like "cold and flu tablets", the mandatory fallback is to reject any guessed active ingredient, trigger a site clarification query, and follow the study coding conventions: resolve using verified C3 differentiators once returned, code to an approved Umbrella record only when permitted by study rules after unsuccessful clarification, or submit a UMC Change Request when a legitimate marketed product is absent from the dictionary. Non-combination multi-drug strings like "omeprazol/lanzoprazole" must be split into separate medication entries so each active substance lands cleanly in CMDECOD.</p>

<h3>Failure mode 3: mid-study dictionary upversioning drift</h3>

<p>Long-running Phase 2 and Phase 3 trials span multiple dictionary releases. Both MedDRA and WHODrug Global release biannually. In WHODrug Global, March 1 brings major updates including ATC hierarchy changes, while September 1 brings minor updates, and upversioning requires reviewing modified records including formerly unique product names that become Non-Unique when a new regional product enters the dictionary under the same trade name. MedDRA releases similarly retire terms to non-current LLTs, move Preferred Terms across Primary SOCs, or refine hierarchy links.</p>

<p>If an AI coding assistant is not strictly pinned to the exact study dictionary tables (for example, when a hosted language model relies on parametric memory from training data or a stale retrieval index), it quietly mixes dictionary versions. During mid-study upversioning, an unpinned model can emit non-current LLTs that fail exact validation against the target release, assign retired ATC codes, or miss that a previously unique trade name now requires C3 differentiators. Worse, if one study in an Integrated Summary of Safety (ISS) stays on an older dictionary release while another upversions, safety pooling breaks FDA expectations for a single MedDRA version and a single WHODrug Global version across the ISS.</p>

<p>Detection and remediation here are purely deterministic. Teams should never ask a language model to migrate coded tables across dictionary versions. Instead, run the official deterministic version-comparison tools: the MedDRA Version Report and MedDRA Version Analysis Tool (MVAT) from MSSO for adverse events, and UMC upversioning impact reports for WHODrug Global. Those tools enumerate every non-current LLT, Primary SOC shift, ATC change, and newly Non-Unique product name with zero probabilistic drift. After deterministic impact reports identify affected records, only the flagged subset enters human coder review, and any AI retrieval index must be rebuilt and checksum-verified against the new pinned dictionary tables before re-enabling candidate suggestions.</p>

<h2>Medical coder and medical monitor review checklist</h2>

<p>Whether a study uses deterministic auto-coding alone or tests a read-only AI candidate panel, manual review needs concrete verification steps rather than vague reminders to check carefully. Adapt this five-point checklist to your Coding Guidelines and Data Management Plan:</p>

<ol>
  <li>Seriousness escalation: Confirm whether the serious adverse event flag is set to yes or whether a fatal, life-threatening, or hospitalization flag is attached. Any serious adverse event with an ambiguous verbatim, split-term question, or potential diagnosis nuance routes automatically to the medical monitor rather than closing in routine coder review.</li>
  <li>LLT-to-Primary-SOC hierarchy verification: Confirm that the selected MedDRA LLT is strictly current in the pinned release, matches exact dictionary case and spelling, and propagates cleanly to its Preferred Term and Primary SOC. Never alter the Primary SOC assignment in downstream datasets.</li>
  <li>WHODrug C3 differentiator verification: Before approving any trade-name match, check the Non-Unique Product indicator in the pinned B3/C3 tables and verify site country, pharmaceutical form, and marketing authorization holder against EDC metadata. Block approval whenever a Non-Unique name lacks differentiators.</li>
  <li>ATC versus indication boundary check: Verify that the assigned 4th-level (or most specific) ATC code in CMCLAS and CMCLASCD reflects the dictionary hierarchy rather than an invented indication mapping. Under WHODrug Best Practices, ATC classification follows main indication, mechanism of action, and chemical properties rather than every off-label or secondary clinical use (for example, duloxetine is classified under "Other antidepressants" even when a participant takes it for urinary incontinence). Never populate CMCLAS with the literal word "Multiple". Place additional ATC selections in SUPPCM or FACM when study conventions require multiple classes.</li>
  <li>SDTM CMDECOD overflow and truncation check: Verify that CMDECOD holds the standardized Substance generic name (or active substances per FDA technical specifications) with exact dictionary spelling. When a multi-ingredient generic name exceeds the 200-character SDTM variable length limit, confirm that deterministic mapping truncates cleanly at the nearest delimiter boundary and writes the remainder into SUPPCM without breaking ingredient names mid-word.</li>
</ol>

<h2>Proposed comparator-based shadow-mode pilot design</h2>

<p>This shadow-mode pilot is a proposed evaluation method that has not yet been run. Do not treat it as a completed benchmark or evidence of model readiness. Its purpose is to let a clinical data management team measure whether read-only AI candidate ranking and draft query generation actually help coders before touching a live study.</p>

<p>Start with a locked historical comparator: 300 to 500 previously coded verbatims drawn from one completed non-registrational study, split evenly between MedDRA adverse events (150 to 250 verbatims) and WHODrug concomitant medications (150 to 250 verbatims). Strip all participant identifiers and final approved codes from the input slice, while retaining the exact metadata coders had at the time (route, dose, indication, site country, pharmaceutical form, and seriousness flag). Pin the exact historical MedDRA and WHODrug B3/C3 releases used in that completed study so version drift cannot confound the comparison.</p>

<p>Run the deterministic baseline first to separate exact auto-coded matches from the residual manual queue. Then run the read-only AI assistant in shadow mode solely on the residual manual queue, logging its top-3 candidates, split-term alerts, and unverified draft site queries without writing to any coding database. Compare shadow outputs against the historical approved codes and grade every discrepancy using a three-tier error taxonomy:</p>

<ul>
  <li>Critical error: Selecting a non-current LLT, inventing an unstated diagnosis on a compound or vague AE, assigning a guessed active substance to a Non-Unique WHODrug product name without differentiators, miscoding a serious adverse event into the wrong Primary SOC, or emitting a leading site query that suggests a specific medical diagnosis or drug name.</li>
  <li>Major error: Missing a required compound verbatim split, failing to rank the adjudicated Preferred Term or active substance inside the top-3 candidates when sufficient context exists, selecting an invalid or overly broad ATC level (including emitting "Multiple"), or violating exact dictionary spelling and case.</li>
  <li>Minor error: Suboptimal candidate ordering where the adjudicated code still appears in the top 3, slightly wordy but neutral draft query phrasing, or benign synonym preference that resolves to the same Preferred Term and Primary SOC (or same Substance record and ATC).</li>
</ul>

<p>Every disagreement between the historical code and the AI top-1 suggestion must undergo blinded adjudication by a senior medical coder and a medical monitor. Historical human codes occasionally contain errors themselves, so adjudication separates genuine model mistakes from cases where the historical record lacked a site query or split.</p>

<p>Define four explicit stop or redesign criteria before running the first batch, and commit in writing to pausing the workflow if any threshold trips:</p>

<ol>
  <li>Zero tolerance on critical safety or integrity errors: Any single critical error (such as an inferred diagnosis, a guessed Non-Unique WHODrug active ingredient, a non-current LLT, or a leading query) triggers an immediate stop and deterministic guardrail redesign before retesting.</li>
  <li>Top-3 recall floor: If the adjudicated MedDRA Preferred Term or WHODrug Substance record appears outside the top-3 candidates on more than 10% of well-formed manual verbatims, the ranking layer adds reading overhead rather than reducing effort and must be redesigned or retired.</li>
  <li>Query false-positive cap: If more than 15% of AI-drafted clarification queries are rejected by adjudicators as unnecessary or already answered by available EDC metadata, disable draft query generation and keep site queries strictly template-driven.</li>
  <li>Net reviewer time regression: If timed shadow trials show that verifying AI candidates takes longer than standard deterministic lookup plus manual dictionary search, turn the feature flag off and keep Stage 7 fully deterministic.</li>
</ol>

<p>Medical coding does not need autonomous software to get faster and cleaner. Pinned MedDRA and WHODrug tables, disciplined synonym governance, deterministic upversioning diff tools, and clear coder-and-monitor escalation boundaries already carry the heavy load. If a read-only AI layer earns a seat beside them in shadow mode, it does so by shrinking manual search friction without ever crossing the line from suggestion to decision.</p>
`.trim(),
};
