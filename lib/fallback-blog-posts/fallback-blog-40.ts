import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-40",
  slug: "ai-study-design-boundaries-in-clinical-trials",
  title:
    "Separating deterministic USDM validation from AI drafting in Stage 1 clinical study design",
  dek: "Where generative drafting belongs in protocol synopsis, eligibility criteria, and Schedule of Activities authoring, what the deterministic /study-studio baseline already verifies, and how to test an assistant in shadow mode before it touches a live protocol.",
  pillar: "clinical-data-engineering",
  tags: "clinical-data-engineering, clinical-study-design, protocol-authoring, usdm, ich-m11, ich-e8, ich-e6, ai-governance",
  published: true,
  reading_time_minutes: 10,
  hero_image_url: null,
  created_at: new Date("2026-12-19T14:00:00.000Z"),
  updated_at: new Date("2026-12-19T14:00:00.000Z"),
  body: `
<p>This post uses clearly labeled synthetic examples. It makes no compliance claim about this site or any tool, and the shadow-mode pilot described below is a proposed method that has not yet been run.</p>
<p>Earlier posts in this clinical AI series examined <a href="/blog/ai-edit-checks-and-uat-boundaries-in-clinical-trials">edit check drafting and independent UAT across Stages 2 through 4</a>, <a href="/blog/ai-safety-reconciliation-triage-boundaries-in-clinical-trials">deterministic diffs and read-only triage in Stage 6 safety reconciliation</a>, and <a href="/blog/validating-a-clinical-suggestion-tool-by-context-of-use">context-of-use evaluation for Stage 7 SDTM mapping</a>. Stage 1 sits upstream of all of them: clinical study design, covering the protocol synopsis, eligibility criteria, and Schedule of Activities (SoA). Every downstream EDC build, edit check, safety listing, and statistical analysis plan inherits whatever contradiction slips into Stage 1.</p>
<p>Public vendor pages such as <a href="https://www.medidata.com/en/study-experience/protocol-optimization/">Medidata Protocol Optimization</a> promote AI protocol drafting, patient burden scoring, and USDM digitization to speed up early study setup, without defining deterministic validation limits or pilot stop criteria. My position for Stage 1 is direct: keep schema validation, revision locking, arm-by-epoch topology, CDISC CORE structural rules, and template rendering in deterministic code, restrict any language model to non-binding draft diffs pinned to a USDM revision hash, and require multidisciplinary human sign-off before any draft enters the controlled workspace.</p>

<h2>Why Stage 1 mistakes travel farther than downstream bugs</h2>
<p>A noisy edit check in Stage 3 creates extra site queries. A quiet contradiction in Stage 1 sits inside the approved protocol that institutional review boards, investigators, study builders, and biostatisticians treat as ground truth for years. Fixing that contradiction after first patient in requires a protocol amendment, participant re-consent, EDC rebuilds, and fresh UAT across every active site.</p>
<p>Three Stage 1 deliverables carry most of that blast radius: the protocol synopsis, inclusion and exclusion criteria, and the Schedule of Activities. In paper-first authoring, those three live in separate Word sections and spreadsheet tabs maintained by different roles. A clinical lead tightens an exclusion threshold in Section 5.3, clinical operations shifts a screening window in the SoA, and nobody notices until startup that the lab panel needed for eligibility sits at Day 1 instead of Screening.</p>
<p>Structured digital protocols shrink that drift. Under the <a href="https://ich.org/wp-content/uploads/2026/10/ICH_Step4_M11_Final_Guideline_2025_1119.pdf">ICH M11 guideline</a>, the synopsis, trial schema, and Schedule of Activities sit at the front of the protocol so core study facts are stated once and reused. On the machine-readable side, <a href="https://www.cdisc.org/ddf">CDISC Digital Data Flow</a> and USDM model arms, epochs, encounters, activities, timings, eligibility criteria, and estimands as linked JSON entities. ICH M11 is also candid about its limits: it defines protocol structure and electronic exchange headers for interventional medicinal product trials, and explicitly states that a template does not prescribe authoring processes or guarantee a well-designed trial. Adding a language model on top of USDM does not remove that limit; it changes which errors look tidy enough to pass a skim.</p>

<h2>Start from the shipped deterministic baseline in /study-studio</h2>
<p>Before letting a generative model draft a synopsis paragraph or edit a visit window, inventory what deterministic software already checks without probabilistic guesswork. On this site, <a href="/study-studio">Clinical Study Studio</a> (<code>app/study-studio/page.tsx</code>, documented in <a href="https://github.com/fderuiter/deruiter.dev/blob/main/adr/0074-clinical-study-studio-design-views.md">ADR 0074</a>) ships an inspectable non-AI Stage 1 baseline using synthetic and reference studies only (<code>TAVR_DEVICE_USDM</code>, <code>TAVR_SAVR_USDM</code>, and <code>DEMO-301</code>), with zero model calls and no compliance claims.</p>
<p>Five deterministic layers already do concrete verification work in that workspace:</p>
<ul>
  <li>USDM schema validation in <code>lib/clinical-standards/usdm-v4-schema.ts</code> compiles the vendored USDM Wrapper JSON Schema with Zod and runs <code>validateUsdmV4Document</code>, returning exact JSON paths for missing required fields or invalid types.</li>
  <li>Canonical-JSON SHA-256 revision locking in <code>lib/study-workspace/index.ts</code> (<code>commitStudyRevision</code> and <code>StudyWorkspaceConflictError</code>) turns every accepted edit into a numbered revision (<code>R1</code>, <code>R2</code>, <code>R3</code>) hashed over canonical JSON so identical edits yield identical bytes. If a write targets a stale revision ID, the workspace throws <code>StudyWorkspaceConflictError</code> instead of silently overwriting a colleague's edit.</li>
  <li>Design grid checks in <code>projectStudyDesignGrid</code> walk arm and epoch chains by stable USDM entity IDs rather than row indices or display labels. Every arm-and-epoch pair must resolve to a study cell or report a visible finding, and broken <code>previousId</code> or <code>nextId</code> links surface directly.</li>
  <li>Three ported CDISC CORE rules in <code>lib/study-workspace/internal/lens/index.ts</code> run via <code>runStudyLensRules</code>: <code>DDF00006</code> flags any <code>Timing</code> whose <code>windowLabel</code>, <code>windowLower</code>, and <code>windowUpper</code> fields are only partially populated; <code>DDF00007</code> flags any Fixed Reference timing (<code>type.code = C201358</code>) where <code>relativeToScheduledInstanceId</code> is populated and differs from <code>relativeFromScheduledInstanceId</code>; and <code>DDF00080</code> flags any main-timeline <code>ScheduledActivityInstance</code> missing an <code>epochId</code>.</li>
  <li>Eight deterministic ICH M11 section generators in <code>lib/study-workspace/internal/m11/sections.ts</code> (<code>generateM11ProtocolSections</code>) project synopsis, trial schema, Schedule of Activities, objectives and estimands, design, population and eligibility criteria, interventions, and assessments straight from the workspace, using <code>formatDayWindow</code> to render visit windows like <code>Day 28 (-3/+3 days)</code> directly from timing fields.</li>
</ul>
<p>Once a study lives in USDM, deterministic code already handles arm counts, visit window formatting, epoch linkage, and revision concurrency with zero drift. Asking a language model to regenerate text that <code>generateM11ProtocolSections</code> already projects deterministically only adds transcription risk.</p>

<h2>Five-column operational boundary for Stage 1 authoring</h2>
<p>Generative drafting still has a narrow, plausible role in Stage 1: turning concept notes into candidate eligibility wording, drafting plain-language rationale paragraphs, or flagging participant-burden hotspots early. To keep ownership clear before any pilot starts, the table below separates inputs, the non-AI baseline, model output, human reviewers, and where approved decisions live.</p>

<table>
  <thead>
    <tr>
      <th>Inputs</th>
      <th>Current non-AI baseline</th>
      <th>What the model produces</th>
      <th>Who reviews it</th>
      <th>Where the approved decision or evidence is recorded</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Protocol synopsis: Concept sheet, target product profile, and current USDM workspace revision.</td>
      <td>Deterministic projection via <code>generateM11ProtocolSections</code> (arm counts, epoch order, visit totals) plus SHA-256 locking via <code>commitStudyRevision</code>.</td>
      <td>Non-binding draft prose for background rationale and change summaries pinned to the current USDM revision hash, citing concept sections and USDM IDs. Never edits structured counts directly.</td>
      <td>Clinical lead, biostatistician, and medical writer for scientific intent, estimand parity, and M11 alignment.</td>
      <td>Controlled workspace revision (<code>R1</code>, <code>R2</code>, SHA-256 digest) and signed review log in the sponsor EDMS.</td>
    </tr>
    <tr>
      <td>Eligibility criteria: Indication guidelines, Investigator's Brochure safety profile, prior amendment lessons, and USDM population records.</td>
      <td>Structured USDM inclusion (<code>C25532</code>) and exclusion (<code>C25370</code>) lists via <code>projectStudyNarrative</code> and JSON Schema checks, plus manual multidisciplinary review.</td>
      <td>Candidate wording diffs removing double negatives and a candidate list of screening assessments implied by each criterion, tagged as unverified drafts pinned to the USDM revision hash.</td>
      <td>Clinical lead, biostatistician (estimand population impact), clinical operations (screening feasibility), and medical writer.</td>
      <td>Versioned USDM workspace revision, eligibility-to-SoA traceability matrix, and formal protocol approval record naming each reviewer.</td>
    </tr>
    <tr>
      <td>Schedule of Activities: Objectives, endpoints, safety monitoring plan, timing anchors, and USDM encounters, activities, and timings.</td>
      <td>Deterministic projections (<code>projectStudyDesignGrid</code>, <code>projectStudySchedule</code>, <code>formatDayWindow</code>), USDM schema checks, and CORE rules (<code>DDF00006</code>, <code>DDF00007</code>, <code>DDF00080</code>).</td>
      <td>Non-binding draft proposals for visit footnotes, procedure groupings, or participant-burden flags linked to specific USDM <code>Activity</code> and <code>Encounter</code> IDs. Never commits timing edits.</td>
      <td>Clinical operations (site workflow and burden), clinical lead (safety timing), biostatistician (endpoint timing), and CDM (CRF and SDTM collectability).</td>
      <td>Locked USDM revision with passing schema and CORE logs, signed SoA feasibility checklist, and governance approval package before EDC handoff.</td>
    </tr>
  </tbody>
</table>

<p>Read the third column closely: nowhere in Stage 1 does the model own structured truth. Even a clean wording suggestion enters as a non-binding draft diff pinned to one USDM revision hash, never as an automatic write.</p>

<h2>Worked synthetic failure mode: valid JSON, broken clinical logic</h2>
<p>Teams often assume that pairing a language model with a JSON Schema validator and a conformance engine catches protocol defects automatically. That assumption breaks on semantic contradictions that are structurally valid. Consider a clearly labeled synthetic example modeled on a fictional Phase 3 hypertension study in the style of <code>DEMO-301</code>.</p>
<p>At workspace revision <code>R4</code>, the study defines a 14-day Screening epoch (<code>Day -14</code> to <code>Day -1</code>, with Screening at <code>Day -7</code>, window <code>-7/+6 days</code>) followed by Randomization at <code>Day 1</code>. The primary estimand targets adults with uncontrolled Stage 2 hypertension, including mild-to-moderate renal impairment (eGFR down to <code>45 mL/min/1.73m2</code>). In the Schedule of Activities, the screening chemistry panel measuring eGFR runs once at Screening (<code>Day -7</code>), while hepatic transaminases (ALT and AST) are collected only at Randomization (<code>Day 1</code>) as baseline safety labs after eligibility is confirmed.</p>
<p>Suppose a medical writer asks an AI assistant to tighten the renal and hepatic exclusions in Section 5.3 using a recent class-labeling update. The model returns a plausible USDM patch with two edits:</p>
<ol>
  <li>It updates the renal exclusion to: "Estimated GFR below <code>60 mL/min/1.73m2</code> confirmed on two separate screening laboratory draws at least 7 days apart."</li>
  <li>It adds an exclusion: "Screening ALT or AST greater than 2.0 times the upper limit of normal within 72 hours prior to Randomization."</li>
</ol>
<p>Watch what happens when that patch runs through the deterministic checks in <code>/study-studio</code>:</p>
<ul>
  <li><code>validateUsdmV4Document</code> passes with zero errors because every criterion object has valid types, a valid <code>C25370</code> exclusion code, and a non-empty <code>text</code> string.</li>
  <li><code>projectStudyDesignGrid</code> passes because no arm, epoch, or cell chain changed.</li>
  <li><code>runStudyLensRules</code> returns zero findings: <code>DDF00006</code> sees all three Screening window fields populated, <code>DDF00007</code> sees the Day 1 Fixed Reference pointing to itself, and <code>DDF00080</code> sees valid <code>epochId</code> values on every main-timeline instance.</li>
</ul>
<p>Every deterministic check is green, yet the protocol now fails in three concrete ways:</p>
<ol>
  <li>Schedule of Activities contradiction: The exclusion text demands two screening eGFR draws 7 days apart and a pre-randomization ALT/AST result within 72 hours. The SoA schedules only one screening chemistry draw and collects ALT/AST at Day 1 after randomization, guaranteeing unscheduled visits and site deviations.</li>
  <li>Silent primary estimand drift: Raising the eGFR floor from <code>45</code> to <code>60 mL/min/1.73m2</code> quietly drops the mild-to-moderate renal impairment subgroup from enrollment while leaving the estimand <code>populationSummary</code> and sample-size assumptions untouched. Section 3.1 and Section 5.3 now describe different target populations.</li>
  <li>Undue participant burden: Adding a repeat venipuncture and 72-hour lab turnaround inside a 14-day screening window adds patient travel and screen-failure friction without feasibility review, running against Quality by Design in <a href="https://database.ich.org/sites/default/files/ICH_E8-R1_Guideline_Step4_2021_1006.pdf">ICH E8</a>.</li>
</ol>
<p>That split is the real Stage 1 engineering boundary. Deterministic rules (<code>DDF00006</code>, <code>DDF00007</code>, <code>DDF00080</code>) and schema checks catch structural graph breaks reliably: partial window attributes, mispointed fixed references, or missing epoch IDs. They cannot tell that an exclusion sentence implies an unscheduled lab draw or shifts the primary estimand. Catching semantic contradictions requires explicit eligibility-to-SoA traceability links paired with multidisciplinary review across clinical, biostatistics, and clinical operations.</p>

<h2>Explicit human approval boundary and automatic fallback path</h2>
<p>When a drafting assistant touches eligibility criteria, visit schedules, endpoints, or estimands, enforce four rules across both tooling and SOPs:</p>
<ol>
  <li>Pin every draft to a USDM revision hash. Treat model output as a non-binding patch targeting one <code>expectedRevisionId</code> and SHA-256 digest. If the workspace moves ahead during review, <code>commitStudyRevision</code> rejects the stale patch with <code>StudyWorkspaceConflictError</code>.</li>
  <li>Run deterministic checks before human review. Execute <code>validateUsdmV4Document</code>, <code>projectStudyDesignGrid</code>, and <code>runStudyLensRules</code> first so reviewers never waste clinical judgment on malformed USDM JSON.</li>
  <li>Require multidisciplinary sign-off by role. Clinical lead signs off on medical rationale and safety thresholds, biostatistician on objective and estimand parity, clinical operations on SoA timing and site feasibility, and medical writer on ICH M11 alignment and citations.</li>
  <li>Wire an automatic fallback to the deterministic <code>/study-studio</code> workflow. Route directly to manual workspace editing whenever a draft omits citations or USDM entity IDs, fails schema or CORE checks twice in a row, flags clinical ambiguity, or breaches shadow-mode pilot thresholds.</li>
</ol>
<p>Because fallback lands inside <code>/study-studio</code>, the team keeps schema validation, revision locking, CORE rules, and deterministic M11 generation without stalling on prompt debugging.</p>

<h2>Regulatory and standards distinctions for Stage 1</h2>
<p>Governance discussions stall when teams blur binding law, consensus guidelines, reflection papers, draft guidance, and local recommendations. Here is how primary sources separate for Stage 1:</p>
<ul>
  <li>Binding regulations: National clinical trial laws and electronic record rules (such as US 21 CFR Part 312 and 21 CFR Part 11 where applicable, or EU Clinical Trials Regulation obligations) bind sponsor oversight, protocol integrity, and participant protection. None require generative AI for protocol drafting.</li>
  <li>Final international guidelines: <a href="https://database.ich.org/sites/default/files/ICH_E8-R1_Guideline_Step4_2021_1006.pdf">ICH E8</a> establishes Quality by Design, stating that retrospective review, monitoring, and audits alone cannot ensure quality and that teams must prospectively prioritize Critical to Quality factors, verify operational feasibility, and avoid undue participant burden. <a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH E6</a> requires clear, scientifically sound, operationally feasible protocols, computerized-system risk management, traceable fit-for-purpose systems, and retained sponsor oversight. <a href="https://ich.org/wp-content/uploads/2026/10/ICH_Step4_M11_Final_Guideline_2025_1119.pdf">ICH M11</a> defines electronic protocol structure and headers for interventional medicinal product trials without prescribing internal authoring workflows.</li>
  <li>Final regulatory reflection papers: The <a href="https://www.ema.europa.eu/en/documents/scientific-guideline/reflection-paper-use-artificial-intelligence-ai-medicinal-product-lifecycle_en.pdf">EMA AI Reflection Paper</a> (final, nonbinding reflection) states that AI in clinical trials must satisfy ICH E6 GCP, notes that high-impact uses may require architecture, validation logs, and training data in the dossier, and warns that generative language models produce plausible but erroneous output requiring close human supervision and factual verification.</li>
  <li>Nonbinding draft guidance: The <a href="https://www.fda.gov/media/184830/download">FDA January 2025 Draft AI Guidance</a> (draft, not for implementation, scoped to drugs and biologics rather than medical devices) excludes AI used purely for internal operational efficiencies or drafting that does not affect safety, drug quality, or clinical result reliability, while recommending risk-based credibility and complete human-AI team evaluation when it does.</li>
  <li>Joint nonbinding principles: The <a href="https://www.fda.gov/media/189581/download">January 2026 FDA and EMA Guiding Principles of Good AI Practice in Drug Development</a> reinforce Context of Use definition, multidisciplinary expertise, traceable GxP documentation, and complete human-AI system evaluation.</li>
  <li>Industry standards and author recommendations: CDISC USDM and CDISC CORE provide the schema and conformance layer. The five-column boundary table, fallback triggers, review checklist, and pilot thresholds below are my own practitioner recommendations.</li>
</ul>
<p>To document where a Stage 1 assistant sits before running a pilot, use the <a href="/clinical/ai-governance#context-of-use-template">context-of-use template on /clinical/ai-governance</a> to record inputs, deterministic gates, risk tier, and sign-off boundaries.</p>

<h2>Reusable artifact 1: Stage 1 protocol review checklist</h2>
<p>Copy this checklist into your protocol review ticket whenever a Stage 1 draft contains model-assisted synopsis, eligibility, or SoA suggestions.</p>

<table>
  <thead>
    <tr>
      <th>Check ID</th>
      <th>Review item</th>
      <th>Owner</th>
      <th>Pass criterion</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>S1-01</code></td>
      <td>USDM revision hash pinning</td>
      <td>Medical writer / CDM</td>
      <td>Draft diff cites the current workspace <code>revision.id</code> and canonical-JSON SHA-256 digest; stale drafts are rejected.</td>
    </tr>
    <tr>
      <td><code>S1-02</code></td>
      <td>Schema and CORE structural pass</td>
      <td>Clinical data manager</td>
      <td><code>validateUsdmV4Document</code>, <code>projectStudyDesignGrid</code>, and <code>runStudyLensRules</code> (<code>DDF00006</code>, <code>DDF00007</code>, <code>DDF00080</code>) return zero errors.</td>
    </tr>
    <tr>
      <td><code>S1-03</code></td>
      <td>Eligibility-to-SoA traceability</td>
      <td>Clinical operations + CDM</td>
      <td>Every criterion requiring a lab, ECG, imaging, or score maps to an explicit scheduled <code>Activity</code> ID and timing window before Randomization.</td>
    </tr>
    <tr>
      <td><code>S1-04</code></td>
      <td>Primary estimand parity</td>
      <td>Biostatistician</td>
      <td>Edited age, disease, renal, hepatic, or washout criteria match the primary estimand <code>populationSummary</code> and sample-size assumptions.</td>
    </tr>
    <tr>
      <td><code>S1-05</code></td>
      <td>Source citation check</td>
      <td>Clinical lead + medical writer</td>
      <td>Every clinical threshold or class-safety claim cites an inspectable source verified by a human reviewer.</td>
    </tr>
    <tr>
      <td><code>S1-06</code></td>
      <td>Participant burden and feasibility</td>
      <td>Clinical operations</td>
      <td>Added draws or tightened windows fit the screening epoch without undue participant travel or predictable deviations (ICH E8).</td>
    </tr>
    <tr>
      <td><code>S1-07</code></td>
      <td>Fallback readiness</td>
      <td>Study lead</td>
      <td>Failed checks or missing citations discard the draft and route straight to manual editing in <code>/study-studio</code>.</td>
    </tr>
  </tbody>
</table>

<h2>Reusable artifact 2: Proposed shadow-mode pilot design</h2>
<p>This pilot design is a proposed evaluation method that has not yet been executed, and no pilot results are claimed here. Use it to verify whether an AI drafting assistant actually lowers total multidisciplinary effort without passing semantic contradictions.</p>

<table>
  <thead>
    <tr>
      <th>Pilot dimension</th>
      <th>Proposed design specification</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Comparator and corpus</td>
      <td>Select 5 to 10 historical locked protocols or synthetic USDM study files (such as variants of <code>DEMO-301</code> or <code>TAVR_SAVR_USDM</code>) seeded with known cross-section contradictions (missing screening labs, conflicting washout windows, or estimand population shifts). Compare shadow-mode AI review against the deterministic <code>/study-studio</code> baseline plus standard manual review.</td>
    </tr>
    <tr>
      <td>Error Tier 1 (Critical)</td>
      <td>Any unflagged semantic contradiction across eligibility, SoA procedures, and primary estimands, or any fabricated or mismatched source citation that survives human review.</td>
    </tr>
    <tr>
      <td>Error Tier 2 (Structural)</td>
      <td>Any candidate USDM patch failing <code>validateUsdmV4Document</code>, arm-epoch topology checks, or CDISC CORE rules (<code>DDF00006</code>, <code>DDF00007</code>, <code>DDF00080</code>) prior to manual repair.</td>
    </tr>
    <tr>
      <td>Error Tier 3 (Automation bias)</td>
      <td>False reassurance where a reviewer accepts a plausible but flawed draft without catching a seeded contradiction, or spends more minutes auditing fluent prose than manual authoring takes.</td>
    </tr>
    <tr>
      <td>Primary time metric</td>
      <td>Full human-AI team review time across clinical lead, biostatistician, clinical operations, and medical writer, summing prompt setup, deterministic check triage, cross-section review, and manual rework.</td>
    </tr>
    <tr>
      <td>Stop or redesign thresholds</td>
      <td>Stop or redesign if shadow-mode results show greater than 0 percent unflagged Tier 1 critical errors, greater than 5 percent Tier 2 structural failures, or total human-AI team review time equal to or above the manual baseline.</td>
    </tr>
  </tbody>
</table>

<h2>Practical next step for Stage 1 teams</h2>
<p>Stage 1 study design rewards deterministic foundations before prompting. Put the protocol into a versioned USDM workspace, enforce canonical-JSON revision locking, run schema and CDISC CORE checks on every edit, and generate repetitive ICH M11 sections straight from the model as <a href="/study-studio">/study-studio</a> demonstrates on synthetic studies. With that baseline in place, any language model tested in shadow mode has one narrow job: propose cited, revision-pinned draft diffs that multidisciplinary reviewers can verify against an explicit checklist and drop cleanly whenever the pilot does not beat manual work.</p>
`.trim(),
};
