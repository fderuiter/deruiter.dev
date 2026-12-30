import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-40",
  slug: "ai-study-design-boundaries-in-clinical-trials",
  title:
    "Separating Deterministic USDM Validation from AI Drafting in Stage 1 Clinical Study Design",
  dek: "Where generative drafting belongs in protocol synopsis, eligibility criteria, and Schedule of Activities authoring, what the deterministic Clinical Study Studio baseline already verifies, and how to test an assistant in shadow mode before it touches a live protocol.",
  pillar: "clinical-data-engineering",
  tags: "clinical-data-engineering, clinical-study-design, protocol-authoring, usdm, ich-m11, ich-e8, ich-e6, ai-governance",
  published: true,
  reading_time_minutes: 13,
  hero_image_url: null,
  created_at: new Date("2026-12-19T14:00:00.000Z"),
  updated_at: new Date("2026-12-30T19:15:00.000Z"),
  body: `
<p>This post uses clearly labeled synthetic examples. It makes no compliance claim about this site or any tool, and the shadow-mode pilot described below is a proposed method that has not yet been run.</p>

<p>Earlier posts in this clinical AI series examined <a href="/blog/ai-edit-checks-and-uat-boundaries-in-clinical-trials">edit check drafting and independent UAT across Stages 2 through 4</a>, <a href="/blog/ai-safety-reconciliation-triage-boundaries-in-clinical-trials">deterministic diffs and read-only triage in Stage 6 safety reconciliation</a>, and <a href="/blog/validating-a-clinical-suggestion-tool-by-context-of-use">context-of-use evaluation for Stage 7 SDTM mapping</a>. Stage 1 sits upstream of all of them: clinical study design, covering the protocol synopsis, eligibility criteria, and Schedule of Activities (SoA). Every downstream EDC build, edit check, safety listing, and statistical analysis plan inherits whatever contradiction slips into Stage 1.</p>

<p>Public vendor pages such as <a href="https://www.medidata.com/en/study-experience/protocol-optimization/">Medidata Protocol Optimization</a> promote AI protocol drafting, patient burden scoring, and USDM digitization to speed up early study setup, without defining deterministic validation limits or pilot stop criteria. My position for Stage 1 is direct: keep schema validation, revision locking, arm-by-epoch topology, CDISC CORE structural rules, and template rendering in deterministic software, restrict any language model to non-binding draft diffs pinned to a USDM revision hash, and require multidisciplinary human sign-off before any draft enters the controlled workspace.</p>

<h2>Why Stage 1 mistakes travel farther than downstream bugs</h2>

<p>A noisy edit check in Stage 3 creates extra site queries. A quiet contradiction in Stage 1 sits inside the approved protocol that institutional review boards, investigators, study builders, and biostatisticians treat as ground truth for years. Fixing that contradiction after first patient in requires a protocol amendment, participant re-consent, EDC rebuilds, and fresh UAT across every active site.</p>

<p>Three Stage 1 deliverables carry most of that blast radius: the protocol synopsis, inclusion and exclusion criteria, and the Schedule of Activities. In paper-first authoring, those three live in separate Word sections and spreadsheet tabs maintained by different roles. A clinical lead tightens an exclusion threshold in Section 5.3, clinical operations shifts a screening window in the SoA, and nobody notices until startup that the lab panel needed for eligibility sits at Day 1 instead of Screening.</p>

<p>Structured digital protocols shrink that drift. Under the <a href="https://ich.org/wp-content/uploads/2026/10/ICH_Step4_M11_Final_Guideline_2025_1119.pdf">ICH M11 guideline</a>, the synopsis, trial schema, and Schedule of Activities sit at the front of the protocol so core study facts are stated once and reused. On the machine-readable side, <a href="https://www.cdisc.org/ddf">CDISC Digital Data Flow</a> and USDM model arms, epochs, encounters, activities, timings, eligibility criteria, and estimands as linked JSON entities. ICH M11 is also candid about its limits: it defines protocol structure and electronic exchange headers for interventional medicinal product trials, and explicitly states that a template does not prescribe authoring processes or guarantee a well-designed trial. Adding a language model on top of USDM does not remove that limit. It changes which errors look tidy enough to pass a skim.</p>

<h2>Start from the shipped deterministic baseline in Clinical Study Studio</h2>

<p>Before letting a generative model draft a synopsis paragraph or edit a visit window, inventory what deterministic software already checks without probabilistic guesswork. On this site, <a href="/study-studio">Clinical Study Studio</a> ships an inspectable non-AI Stage 1 baseline using synthetic and reference studies only (including synthetic structural heart device designs and the fictional DEMO-301 hypertension study), with zero model calls and no compliance claims.</p>

<p>Five deterministic layers already do concrete verification work in that workspace:</p>

<ul>
  <li>USDM schema validation checks every study document against the official USDM wrapper JSON Schema, returning exact JSON paths for missing required fields or invalid types.</li>
  <li>Canonical-JSON SHA-256 revision locking turns every accepted edit into a numbered revision (R1, R2, R3) hashed over canonical JSON so identical edits yield identical bytes. If a write targets a stale revision identifier, the workspace rejects the stale write with a conflict error instead of silently overwriting a colleague's edit.</li>
  <li>Design grid verification walks arm and epoch chains by stable USDM entity identifiers rather than row indices or display labels. Every arm-and-epoch pair must resolve to a study cell or report a visible finding, and broken previous or next chain links surface directly.</li>
  <li>Ported CDISC CORE structural rules run automatically against the workspace: DDF00006 flags any timing whose window label, lower bound, and upper bound fields are only partially populated, DDF00007 flags any Fixed Reference timing (C201358) whose relative-to scheduled instance differs from its relative-from scheduled instance, and DDF00080 flags any main-timeline scheduled activity instance missing an epoch identifier.</li>
  <li>Eight deterministic ICH M11 section generators project synopsis, trial schema, Schedule of Activities, objectives and estimands, design, population and eligibility criteria, interventions, and assessments straight from the workspace, rendering visit windows like Day 28 (-3/+3 days) directly from structured timing fields.</li>
</ul>

<p>Once a study lives in USDM, deterministic software already handles arm counts, visit window formatting, epoch linkage, and revision concurrency with zero drift. Asking a language model to regenerate text that deterministic M11 section generators already project only adds transcription risk.</p>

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
      <td>Protocol synopsis: concept sheet, target product profile, and current USDM workspace revision.</td>
      <td>Deterministic ICH M11 section projection (arm counts, epoch order, visit totals) plus SHA-256 revision locking.</td>
      <td>Non-binding draft prose for background rationale and change summaries pinned to the current USDM revision hash, citing concept sections and USDM entity IDs. Never edits structured counts directly.</td>
      <td>Clinical lead, biostatistician, and medical writer for scientific intent, estimand parity, and M11 alignment.</td>
      <td>Controlled workspace revision (R1, R2, SHA-256 digest) and signed review log in the sponsor EDMS.</td>
    </tr>
    <tr>
      <td>Eligibility criteria: indication guidelines, Investigator's Brochure safety profile, prior amendment lessons, and USDM population records.</td>
      <td>Structured USDM inclusion (C25532) and exclusion (C25370) lists, JSON Schema checks, and manual multidisciplinary review.</td>
      <td>Candidate wording diffs removing double negatives and a candidate list of screening assessments implied by each criterion, tagged as unverified drafts pinned to the USDM revision hash.</td>
      <td>Clinical lead, biostatistician (estimand population impact), clinical operations (screening feasibility), and medical writer.</td>
      <td>Versioned USDM workspace revision, eligibility-to-SoA traceability matrix, and formal protocol approval record naming each reviewer.</td>
    </tr>
    <tr>
      <td>Schedule of Activities: objectives, endpoints, safety monitoring plan, timing anchors, and USDM encounters, activities, and timings.</td>
      <td>Deterministic design grid, schedule, and visit-window projections, USDM schema checks, and CORE rules (DDF00006, DDF00007, DDF00080).</td>
      <td>Non-binding draft proposals for visit footnotes, procedure groupings, or participant-burden flags linked to specific USDM Activity and Encounter IDs. Never commits timing edits.</td>
      <td>Clinical operations (site workflow and burden), clinical lead (safety timing), biostatistician (endpoint timing), and CDM (CRF and SDTM collectability).</td>
      <td>Locked USDM revision with passing schema and CORE logs, signed SoA feasibility checklist, and governance approval package before EDC handoff.</td>
    </tr>
  </tbody>
</table>

<p>Read the third column closely: nowhere in Stage 1 does the model own structured truth. Even a clean wording suggestion enters as a non-binding draft diff pinned to one USDM revision hash, never as an automatic write.</p>

<h2>Worked synthetic failure mode: valid JSON, broken clinical logic</h2>

<p>Teams often assume that pairing a language model with a JSON Schema validator and a conformance engine catches protocol defects automatically. That assumption breaks on semantic contradictions that are structurally valid. Consider a clearly labeled synthetic example modeled on a fictional Phase 3 hypertension study in the style of DEMO-301.</p>

<p>At workspace revision R4, the study defines a 14-day Screening epoch (Day -14 to Day -1, with Screening at Day -7, window -7/+6 days) followed by Randomization at Day 1. The primary estimand targets adults with uncontrolled Stage 2 hypertension, including mild-to-moderate renal impairment (eGFR down to 45 mL/min/1.73m2). In the Schedule of Activities, the screening chemistry panel measuring eGFR runs once at Screening (Day -7), while hepatic transaminases (ALT and AST) are collected only at Randomization (Day 1) as baseline safety labs after eligibility is confirmed.</p>

<p>Suppose a medical writer asks an AI assistant to tighten the renal and hepatic exclusions in Section 5.3 using a recent class-labeling update. The model returns a plausible USDM patch with two edits:</p>

<ol>
  <li>It updates the renal exclusion to: "Estimated GFR below 60 mL/min/1.73m2 confirmed on two separate screening laboratory draws at least 7 days apart."</li>
  <li>It adds an exclusion: "Screening ALT or AST greater than 2.0 times the upper limit of normal within 72 hours prior to Randomization."</li>
</ol>

<p>Watch what happens when that patch runs through the deterministic checks in <a href="/study-studio">Clinical Study Studio</a>:</p>

<ul>
  <li>USDM schema validation passes with zero errors because every criterion object has valid types, a valid C25370 exclusion code, and a non-empty text string.</li>
  <li>Design grid verification passes because no arm, epoch, or cell chain changed.</li>
  <li>CDISC CORE structural checks return zero findings: DDF00006 sees all three Screening window fields populated, DDF00007 sees the Day 1 Fixed Reference pointing to itself, and DDF00080 sees valid epoch identifiers on every main-timeline instance.</li>
</ul>

<p>Every deterministic check is green, yet the protocol now fails in three concrete ways:</p>

<ol>
  <li>Schedule of Activities contradiction: the exclusion text demands two screening eGFR draws 7 days apart and a pre-randomization ALT/AST result within 72 hours. The SoA schedules only one screening chemistry draw and collects ALT/AST at Day 1 after randomization, guaranteeing unscheduled visits and site deviations.</li>
  <li>Silent primary estimand drift: raising the eGFR floor from 45 to 60 mL/min/1.73m2 quietly drops the mild-to-moderate renal impairment subgroup from enrollment while leaving the estimand population summary and sample-size assumptions untouched. Section 3.1 and Section 5.3 now describe different target populations.</li>
  <li>Undue participant burden: adding a repeat venipuncture and 72-hour lab turnaround inside a 14-day screening window adds patient travel and screen-failure friction without feasibility review, running against Quality by Design in <a href="https://database.ich.org/sites/default/files/ICH_E8-R1_Guideline_Step4_2021_1006.pdf">ICH E8</a>.</li>
</ol>

<p>That split is the real Stage 1 engineering boundary. Deterministic rules (DDF00006, DDF00007, DDF00080) and schema checks catch structural graph breaks reliably: partial window attributes, mispointed fixed references, or missing epoch IDs. They cannot tell that an exclusion sentence implies an unscheduled lab draw or shifts the primary estimand. Catching semantic contradictions requires explicit eligibility-to-SoA traceability links paired with multidisciplinary review across clinical, biostatistics, and clinical operations.</p>

<h2>Explicit human approval boundary and automatic fallback path</h2>

<p>When a drafting assistant touches eligibility criteria, visit schedules, endpoints, or estimands, enforce four rules across both tooling and SOPs:</p>

<ol>
  <li>Pin every draft to a USDM revision hash. Treat model output as a non-binding patch targeting one expected revision identifier and canonical-JSON SHA-256 digest. If the workspace moves ahead during review, the workspace rejects the stale patch with a conflict error.</li>
  <li>Run deterministic checks before human review. Execute schema validation, arm-epoch grid checks, and CDISC CORE rules first so reviewers never waste clinical judgment on malformed USDM JSON.</li>
  <li>Require multidisciplinary sign-off by role. Clinical lead signs off on medical rationale and safety thresholds, biostatistician on objective and estimand parity, clinical operations on SoA timing and site feasibility, and medical writer on ICH M11 alignment and citations.</li>
  <li>Wire an automatic fallback to the deterministic <a href="/study-studio">Clinical Study Studio</a> workflow. Route directly to manual workspace editing whenever a draft omits citations or USDM entity IDs, fails schema or CORE checks twice in a row, flags clinical ambiguity, or breaches shadow-mode pilot thresholds.</li>
</ol>

<p>Because fallback lands inside the deterministic workspace, the team keeps schema validation, revision locking, CORE rules, and deterministic M11 generation without stalling on prompt debugging.</p>

<h2>Regulatory and standards distinctions for Stage 1</h2>

<p>Governance discussions stall when teams blur binding law, consensus guidelines, reflection papers, draft guidance, and local recommendations. Here is how primary sources separate for Stage 1:</p>

<ul>
  <li>Binding regulations: national clinical trial laws and electronic record rules (such as US 21 CFR Part 312 and 21 CFR Part 11 where applicable, or EU Clinical Trials Regulation obligations) bind sponsor oversight, protocol integrity, and participant protection. None require generative AI for protocol drafting.</li>
  <li>Final international guidelines: <a href="https://database.ich.org/sites/default/files/ICH_E8-R1_Guideline_Step4_2021_1006.pdf">ICH E8</a> establishes Quality by Design, stating that retrospective review, monitoring, and audits alone cannot ensure quality and that teams must prospectively prioritize Critical to Quality factors, verify operational feasibility, and avoid undue participant burden. <a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH E6</a> requires clear, scientifically sound, operationally feasible protocols, computerized-system risk management, traceable fit-for-purpose systems, and retained sponsor oversight. <a href="https://ich.org/wp-content/uploads/2026/10/ICH_Step4_M11_Final_Guideline_2025_1119.pdf">ICH M11</a> defines electronic protocol structure and headers for interventional medicinal product trials without prescribing internal authoring workflows.</li>
  <li>Final regulatory reflection papers: the <a href="https://www.ema.europa.eu/en/documents/scientific-guideline/reflection-paper-use-artificial-intelligence-ai-medicinal-product-lifecycle_en.pdf">EMA AI Reflection Paper</a> (final, nonbinding reflection) states that AI in clinical trials must satisfy ICH E6 GCP, notes that high-impact uses may require architecture, validation logs, and training data in the dossier, and warns that generative language models produce plausible but erroneous output requiring close human supervision and factual verification.</li>
  <li>Nonbinding draft guidance: the <a href="https://www.fda.gov/media/184830/download">FDA January 2025 Draft AI Guidance</a> (draft, not for implementation, scoped to drugs and biologics rather than medical devices) excludes AI used purely for internal operational efficiencies or drafting that does not affect safety, drug quality, or clinical result reliability, while recommending risk-based credibility and complete human-AI team evaluation when it does.</li>
  <li>Joint nonbinding principles: the <a href="https://www.fda.gov/media/189581/download">January 2026 FDA and EMA Guiding Principles of Good AI Practice in Drug Development</a> reinforce Context of Use definition, multidisciplinary expertise, traceable GxP documentation, and complete human-AI system evaluation.</li>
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
      <td>S1-01</td>
      <td>USDM revision hash pinning</td>
      <td>Medical writer / CDM</td>
      <td>Draft diff cites the current workspace revision ID and canonical-JSON SHA-256 digest, and stale drafts are rejected.</td>
    </tr>
    <tr>
      <td>S1-02</td>
      <td>Schema and CORE structural pass</td>
      <td>Clinical data manager</td>
      <td>USDM schema validation, arm-epoch grid verification, and CDISC CORE structural rules (DDF00006, DDF00007, DDF00080) return zero errors.</td>
    </tr>
    <tr>
      <td>S1-03</td>
      <td>Eligibility-to-SoA traceability</td>
      <td>Clinical operations + CDM</td>
      <td>Every criterion requiring a lab, ECG, imaging, or score maps to an explicit scheduled Activity ID and timing window before Randomization.</td>
    </tr>
    <tr>
      <td>S1-04</td>
      <td>Primary estimand parity</td>
      <td>Biostatistician</td>
      <td>Edited age, disease, renal, hepatic, or washout criteria match the primary estimand population summary and sample-size assumptions.</td>
    </tr>
    <tr>
      <td>S1-05</td>
      <td>Source citation check</td>
      <td>Clinical lead + medical writer</td>
      <td>Every clinical threshold or class-safety claim cites an inspectable source verified by a human reviewer.</td>
    </tr>
    <tr>
      <td>S1-06</td>
      <td>Participant burden and feasibility</td>
      <td>Clinical operations</td>
      <td>Added draws or tightened windows fit the screening epoch without undue participant travel or predictable deviations (ICH E8).</td>
    </tr>
    <tr>
      <td>S1-07</td>
      <td>Fallback readiness</td>
      <td>Study lead</td>
      <td>Failed checks or missing citations discard the draft and route straight to manual editing in Clinical Study Studio.</td>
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
      <td>Select 5 to 10 historical locked protocols or synthetic USDM study files (such as variants of DEMO-301 or synthetic structural heart designs) seeded with known cross-section contradictions (missing screening labs, conflicting washout windows, or estimand population shifts). Compare shadow-mode AI review against the deterministic Clinical Study Studio baseline plus standard manual review.</td>
    </tr>
    <tr>
      <td>Error Tier 1 (Critical)</td>
      <td>Any unflagged semantic contradiction across eligibility, SoA procedures, and primary estimands, or any fabricated or mismatched source citation that survives human review.</td>
    </tr>
    <tr>
      <td>Error Tier 2 (Structural)</td>
      <td>Any candidate USDM patch failing USDM schema validation, arm-epoch topology checks, or CDISC CORE rules (DDF00006, DDF00007, DDF00080) prior to manual repair.</td>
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

<p>Stage 1 study design rewards deterministic foundations before prompting. Put the protocol into a versioned USDM workspace, enforce canonical-JSON revision locking, run schema and CDISC CORE checks on every edit, and generate repetitive ICH M11 sections straight from the model as <a href="/study-studio">Clinical Study Studio</a> demonstrates on synthetic studies. With that baseline in place, any language model tested in shadow mode has one narrow role: propose cited, revision-pinned draft diffs that multidisciplinary reviewers can verify against an explicit checklist and drop cleanly whenever the pilot does not beat manual work.</p>
`.trim(),
};
