import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-68",
  slug: "ai-safety-narrative-architecture-and-verification-boundaries",
  title:
    "Separating deterministic patient profiles from AI prose in SAE safety narrative drafting",
  dek: "Why locked SDTM and E2B extraction packets and post-generation fact-checkers must anchor Stage 6 and Stage 8 SAE narratives, how chronology inversion and causality overwrites break raw LLM drafts, and how to govern medical monitor sign-off with a single-flag fallback.",
  pillar: "clinical-data-engineering",
  tags: "clinical-data-engineering, pharmacovigilance, sae-narratives, ich-e3, ich-e2a, 21-cfr-312, sdtm, meddra, whodrug, ai-governance",
  published: true,
  reading_time_minutes: 16,
  hero_image_url: null,
  created_at: new Date("2026-12-21T20:30:00.000Z"),
  updated_at: new Date("2026-12-21T20:30:00.000Z"),
  body: `
<p>All worked examples in this post, including synthetic participant <code>SYN-402-017</code>, are fictional. This post makes no compliance claims about this site or any tool, and the shadow-mode pilot described below is an unexecuted proposal with no reported results.</p>
<p>Two earlier posts in this clinical AI series covered adjacent safety and closeout milestones: <a href="/blog/ai-safety-reconciliation-triage-boundaries-in-clinical-trials">Stage 6 EDC-to-pharmacovigilance database reconciliation</a>, where teams match adverse event records across two operational databases, and <a href="/blog/stage-8-database-lock-readiness-boundaries-and-pilot">Stage 8 database lock readiness</a>, where teams verify query closure, electronic signatures, and audit trails before unblinding. Neither post addressed the writing workflow that sits on top of those locked records: drafting serious adverse event (SAE) narratives for Clinical Study Report (CSR) Section 12.3.2 or Section 14.3.3 and for expedited regulatory safety reports under 21 CFR 312.32 and ICH E2A.</p>
<p>Reconciling an SAE table tells you that the EDC system and the safety database agree on dates, terms, and seriousness flags. Locking the database tells you that the tables are frozen. Turning those locked rows into a clear clinical story for a regulatory reviewer is a different engineering problem. A single SAE narrative pulls demographic baseline facts, dosing intervals, prior medical history, concomitant medications, longitudinal laboratory values, dechallenge or rechallenge sequences, and both investigator and sponsor causality assessments into two to four paragraphs of clinical prose. When a Phase 3 oncology or immunology study closes with 300 to 900 narrative-eligible events, medical writing teams face weeks of repetitive assembly under tight filing schedules, and pharmacovigilance teams face 7-calendar-day and 15-calendar-day expedited reporting clocks during active conduct.</p>
<p>My position for AI-assisted SAE narrative drafting is direct. Compute every date offset, study day, dosing window, dechallenge or rechallenge sequence, coded MedDRA and WHODrug term, laboratory change, seriousness criterion, and separated investigator versus sponsor causality opinion in deterministic code first, emitting a locked patient-profile JSON packet. Restrict any language model to read-only prose assembly over that packet inside an <code>UNVERIFIED_DRAFT</code> queue, run a deterministic post-generation fact-checker against every sentence before a human reads it, keep sole approval authority with the medical monitor or responsible medical officer per ICH E3, and wire the entire AI drafting layer behind a single configuration flag (<code>ENABLE_SAFETY_NARRATIVE_AI_DRAFT=false</code>) so teams fall back instantly to deterministic mail-merge templates plus human medical writing whenever checks fail or reporting clocks tighten.</p>

<h2>Regulatory and standards grounding without blurring authority</h2>
<p>Safety narrative automation proposals go off the rails when teams lump binding US statutes, harmonized international guidelines, non-binding AI reflection papers, industry data standards, and engineering conventions into one undifferentiated rule set. Separating each primary source by legal status, jurisdiction, and scope keeps safety writing procedures anchored to what each authority actually states:</p>
<ul>
  <li>Binding US federal regulation (<a href="https://www.ecfr.gov/current/title-21/chapter-I/subchapter-D/part-312/subpart-B/section-312.32">21 CFR 312.32</a>, scoped to US drug and biologic Investigational New Drug applications): Sponsors must submit IND safety reports within 15 calendar days of determining that an event qualifies, and within 7 calendar days for unexpected fatal or life-threatening suspected adverse reactions. Reports may be submitted in narrative format, FDA Form 3500A, or electronic format, must analyze the significance of the event in light of previous similar reports, and must treat an event as serious if either the investigator or the sponsor judges it serious.</li>
  <li>Harmonized non-binding ICH guidelines (<a href="https://database.ich.org/sites/default/files/E3_Guideline.pdf">ICH E3</a> and <a href="https://www.fda.gov/media/71188/download">ICH E2A</a>, across ICH regions including the EU, Japan, and the USA): ICH E3 Sections 12.3.2 and 14.3.3 specify brief narratives for deaths, other serious adverse events, and other significant adverse events (including laboratory abnormalities considered SAEs under Section 12.4.2.3), covering clinical course, drug administration timing, relevant laboratory measurements, dechallenge and rechallenge, countermeasures, post-mortem findings where applicable, and both investigator and sponsor causality opinions. ICH E3 Section 16.1.5 and Annex II call for signature by the principal or coordinating investigator or the sponsor's responsible medical officer confirming accurate description of study conduct and results. ICH E2A Sections II.B, III.A.1, and III.B draw a strict line between intensity ("severe") and regulatory seriousness, and establish that cases judged causally related by either the investigator or the sponsor qualify as adverse drug reactions subject to 7-day or 15-day expedited reporting.</li>
  <li>Non-binding EU and US AI publications (<a href="https://www.ema.europa.eu/en/documents/scientific-guideline/reflection-paper-use-artificial-intelligence-ai-medicinal-product-lifecycle_en.pdf">EMA AI Reflection Paper</a> and <a href="https://www.fda.gov/media/184830/download">FDA AI Draft Guidance</a>, the latter explicitly marked Draft and Not for Implementation for US drug and biological products): EMA Reflection Paper Section 2.3.5 warns that generative language models produce plausible but erroneous or incomplete regulatory text and calls for quality review mechanisms verifying factual and syntactic accuracy before submission, alongside ongoing drift monitoring and risk management in Sections 2.2 and 2.5.6. FDA AI Draft Guidance Section II notes that operational submission drafting sits outside its credibility framework only when it does not affect patient safety or clinical study data reliability, while Section IV.A evaluates in-scope human-in-the-loop workflows through risk-based credibility combining model influence and decision consequence. Because an inaccurate safety narrative can distort a regulatory safety assessment, treating SAE narrative drafting as high decision consequence and bounding model influence strictly is the prudent path.</li>
  <li>Industry data standards (CDISC SDTM, MedDRA, WHODrug, and E2B): SDTM domains (<code>DM</code>, <code>EX</code>, <code>AE</code>, <code>CM</code>, <code>LB</code>, <code>MH</code>) and E2B safety case fields supply the structured inputs, while MedDRA preferred terms and WHODrug medication names enforce standardized clinical vocabulary.</li>
  <li>Author engineering recommendations: The deterministic JSON extraction packet, post-generation fact-checker rules, <code>UNVERIFIED_DRAFT</code> isolation queue, single-flag operational fallback, reviewer verification checklist, and unexecuted shadow-mode pilot protocol below are practitioner engineering recommendations built on top of those primary sources.</li>
</ul>
<p>Read those five layers together and the architectural boundary becomes obvious. Federal regulations and ICH guidelines require exact clinical facts, dual causality preservation, and responsible medical officer accountability. Non-binding EU and US AI publications warn that fluent language model prose still requires factual verification and risk-scaled oversight. Deterministic code should own every fact, calculation, and rule check, while the language model drafts readable sentences from those precomputed facts under mandatory human review.</p>

<h2>Five-part SAE narrative drafting workflow</h2>
<p>Safety writing teams run into trouble when they pass raw EDC exports or unstructured case PDFs straight into a prompt and ask a model to write CSR-ready prose. Separating the workflow into five explicit layers preserves the existing deterministic baseline, isolates model output inside a read-only queue, and keeps regulated sign-off inside controlled systems.</p>

<table>
  <thead>
    <tr>
      <th>Workflow component</th>
      <th>Scope and operational boundary</th>
      <th>Owner and authority</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>1. Locked tabular inputs</td>
      <td>Read-only snapshots from reconciled and locked SDTM domains (<code>DM</code>, <code>EX</code>, <code>AE</code>, <code>CM</code>, <code>LB</code>, <code>MH</code>) paired with E2B safety case fields (case receipt dates, narrative criteria, investigator and sponsor seriousness flags, investigator and sponsor causality assessments, and expectedness references).</td>
      <td>Clinical data management and pharmacovigilance operations freeze and checksum the input extract before any narrative generation runs.</td>
    </tr>
    <tr>
      <td>2. Deterministic non-AI baseline</td>
      <td>Deterministic patient-profile extraction code computes study days, dosing windows, dechallenge and rechallenge flags, laboratory peak and resolution rows, and coded MedDRA and WHODrug terms, then populates structured mail-merge templates for human medical writing.</td>
      <td>Statistical programming and clinical data engineering own version-controlled extraction scripts and mail-merge templates. This baseline runs cleanly with zero AI dependency.</td>
    </tr>
    <tr>
      <td>3. Bounded read-only AI prose drafting</td>
      <td>A frozen language model receives only the locked deterministic patient-profile JSON packet (never raw database tables or unredacted PII), drafts candidate narrative prose strictly into an <code>UNVERIFIED_DRAFT</code> queue, and passes immediately through a deterministic post-generation fact-checker before any reviewer opens it. Zero write permissions to the safety database, eTMF, or eCTD publishing system.</td>
      <td>Advisory prose assembly only, isolated behind <code>ENABLE_SAFETY_NARRATIVE_AI_DRAFT=false</code> so teams can disable AI drafting instantaneously without slowing reporting clocks.</td>
    </tr>
    <tr>
      <td>4. Human reviewer roles</td>
      <td>A medical writer verifies prose clarity, clinical sequence, and every fact-checker flag against the locked patient profile and source E2B case. A medical monitor or pharmacovigilance physician independently verifies clinical plausibility, seriousness criteria, dechallenge or rechallenge interpretation, and both investigator and sponsor causality statements.</td>
      <td>Medical writer owns editorial assembly. Medical monitor or pharmacovigilance physician holds clinical verification authority.</td>
    </tr>
    <tr>
      <td>5. Controlled record of approval</td>
      <td>Approved narratives are finalized, signed by the responsible medical officer or designated pharmacovigilance authority per ICH E3 Section 16.1.5 and Annex II, and archived inside the controlled safety database, eTMF, and eCTD submission publishing system for CSR Section 12.3.2, CSR Section 14.3.3, or 21 CFR 312.32 expedited reports.</td>
      <td>Sponsor pharmacovigilance and medical affairs own final approval, archival, and regulatory submission.</td>
    </tr>
  </tbody>
</table>

<p>Notice how the deterministic non-AI baseline sits ahead of the language model rather than behind it. Just as <a href="/study-data">Study Data Pipeline (/study-data)</a> builds deterministic SDTM datasets without model calls and <a href="/crf">Case Report Form Studio (/crf)</a> enforces deterministic field rules, safety narrative engineering should treat the deterministic patient profile as the sole factual contract. Every fact in the prose must trace back to a precomputed field in that packet.</p>

<h2>Deterministic patient-profile extraction boundary</h2>
<p>Language models are notoriously unreliable at date arithmetic, study-day indexing (remembering that SDTM has no Study Day 0, so the day before first dose is Day -1 and the day of first dose is Day 1), unit conversions, and reconciling multiple dosing interruptions across a 90-day timeline. Computing those derivations inside a language model prompt invites silent arithmetic errors that look completely plausible to a tired reviewer.</p>
<p>The clean engineering boundary is a versioned deterministic extractor that joins locked SDTM tables (<code>DM</code>, <code>EX</code>, <code>AE</code>, <code>CM</code>, <code>LB</code>, <code>MH</code>) with E2B safety fields and emits a canonical patient-profile JSON packet before any model is invoked. Every derived chronological fact, dosing window, and clinical attribution is computed once in testable code:</p>

<pre><code class="language-json">{
  "packet_version": "sae-profile-1",
  "extraction_sha256": "9f4c2b81e7a041d3c882f1b4d0e3c7a2f1589b6e0d4a7c12e9f3a8b6c5d4e210",
  "source_snapshot_utc": "2026-12-18T14:00:00Z",
  "subject": {
    "usubjid": "SYN-402-017",
    "age": 64,
    "age_unit": "YEARS",
    "sex": "F",
    "treatment_arm": "BLINDED_OR_ASSIGNED_PER_REPORT_SCOPE",
    "first_dose_date": "2026-08-01"
  },
  "medical_history_mh": [
    {
      "mhterm": "Type 2 diabetes mellitus",
      "mhdecod": "Type 2 diabetes mellitus",
      "mhstdtc": "2019-04",
      "ongoing": true
    }
  ],
  "study_drug_exposure_ex": [
    {
      "extrt": "SYN-DRUG-X",
      "exdose": 150,
      "exdosu": "mg",
      "exdosfrq": "QD",
      "exstdtc": "2026-08-01",
      "exstdy": 1,
      "exendtc": "2026-08-19",
      "exendy": 19,
      "action_note": "Continued through event resolution, interrupted on Study Day 20 for unrelated elective procedure"
    }
  ],
  "index_event_ae_and_e2b": {
    "aeterm_verbatim": "severe acute rash on trunk and arms",
    "meddra_pt": "Rash maculo-papular",
    "meddra_soc": "Skin and subcutaneous tissue disorders",
    "aestdtc": "2026-08-10",
    "aestdy": 10,
    "aeendtc": "2026-08-15",
    "aeendy": 15,
    "severity_ctcae_grade": "Grade 3 (Severe)",
    "outcome": "RECOVERED/RESOLVED",
    "seriousness_investigator": {
      "is_serious": true,
      "criteria": ["INPATIENT_HOSPITALIZATION"],
      "hospitalization_admit_date": "2026-08-11",
      "hospitalization_discharge_date": "2026-08-13"
    },
    "seriousness_sponsor": {
      "is_serious": true,
      "criteria": ["INPATIENT_HOSPITALIZATION"]
    },
    "causality_investigator": {
      "assessment": "NOT_RELATED",
      "rationale_code": "CONCOMITANT_ANTIBIOTIC_EXPOSURE"
    },
    "causality_sponsor": {
      "assessment": "POSSIBLY_RELATED",
      "rationale_code": "TEMPORAL_PLAUSIBILITY_DURING_CYCLE_1"
    },
    "dechallenge_computed": {
      "drug_stopped_before_resolution": false,
      "first_interruption_date": "2026-08-20",
      "first_interruption_study_day": 20,
      "event_resolution_date": "2026-08-15",
      "event_resolution_study_day": 15,
      "computed_dechallenge_flag": "NOT_APPLICABLE_RESOLVED_ON_THERAPY"
    },
    "rechallenge_computed": {
      "drug_restarted": true,
      "restart_date": "2026-08-25",
      "event_recurred": false,
      "computed_rechallenge_flag": "NEGATIVE_NO_RECURRENCE"
    }
  },
  "concomitant_medications_cm": [
    {
      "cmtrt_verbatim": "amoxicillin-clavulanate",
      "whodrug_preferred_name": "AMOXICILLIN SODIUM;CLAVULANATE POTASSIUM",
      "cmdose": 875,
      "cmdosu": "mg",
      "cmstdtc": "2026-08-06",
      "cmstdy": 6,
      "cmendtc": "2026-08-11",
      "cmendy": 11,
      "indication": "Sinusitis"
    },
    {
      "cmtrt_verbatim": "oral prednisone taper",
      "whodrug_preferred_name": "PREDNISONE",
      "cmdose": 40,
      "cmdosu": "mg",
      "cmstdtc": "2026-08-11",
      "cmstdy": 11,
      "cmendtc": "2026-08-16",
      "cmendy": 16,
      "indication": "Treatment of rash"
    }
  ],
  "relevant_labs_lb": [
    {
      "lbtestcd": "EOS",
      "lbtest": "Eosinophils",
      "lborres": "0.9",
      "lborresu": "10^9/L",
      "lbornrlo": "0.0",
      "lbornrhi": "0.5",
      "lbdtc": "2026-08-11",
      "lbdy": 11
    },
    {
      "lbtestcd": "ALT",
      "lbtest": "Alanine Aminotransferase",
      "lborres": "28",
      "lborresu": "U/L",
      "lbornrlo": "7",
      "lbornrhi": "40",
      "lbdtc": "2026-08-11",
      "lbdy": 11
    }
  ]
}</code></pre>

<p>Look closely at three deliberate design choices in that packet:</p>
<ol>
  <li>Study day offsets (<code>aestdy</code>, <code>aeendy</code>, <code>exstdy</code>, <code>exendy</code>, <code>cmstdy</code>, <code>lbdy</code>) and dechallenge timing (<code>drug_stopped_before_resolution: false</code>) are computed in deterministic code before the model ever runs. The model never subtracts dates.</li>
  <li>Investigator and sponsor assessments stay in separate objects (<code>seriousness_investigator</code> versus <code>seriousness_sponsor</code>, and <code>causality_investigator</code> versus <code>causality_sponsor</code>). Merging them into one "overall causality" field violates ICH E3 Section 12.3.2 expectations and hides regulatory disagreements that matter under 21 CFR 312.32 and ICH E2A.</li>
  <li>Intensity (<code>Grade 3 (Severe)</code>) is stored separately from regulatory seriousness (<code>is_serious: true</code> with explicit criterion <code>INPATIENT_HOSPITALIZATION</code>). Keeping those fields structurally disjoint makes it easy to test whether a drafted narrative conflates them.</li>
</ol>
<p>That same locked JSON packet also feeds the deterministic non-AI mail-merge template. If the AI drafting service is switched off, the medical writer still receives a complete, pre-calculated narrative skeleton populated directly from the JSON fields.</p>

<h2>Post-generation deterministic fact-checker</h2>
<p>Prompt instructions telling a language model "do not hallucinate dates or alter causality" are weak controls. A language model can follow a prompt 98 times and still drop a unit, shift a study day by one, or smooth away a dissenting investigator causality opinion on the 99th case. To make bounded AI drafting inspectable, every generated narrative must pass through a deterministic post-generation fact-checker before it even enters the human reviewer queue.</p>
<p>The fact-checker parses each drafted sentence into structured assertions (dates, study days, numeric doses and units, laboratory analytes and values, quoted verbatim terms, MedDRA preferred terms, WHODrug medication names, dechallenge or rechallenge claims, seriousness criteria, and causality phrases) and checks every assertion against the locked patient-profile JSON packet:</p>

<table>
  <thead>
    <tr>
      <th>Assertion class</th>
      <th>Deterministic check against locked JSON packet</th>
      <th>Default disposition on mismatch</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Calendar dates and study days</td>
      <td>Extract every ISO or written calendar date and every "Day N" token. Verify exact presence in the packet and confirm that every mentioned (date, study day) pair matches the precomputed SDTM study day offset.</td>
      <td>Block clean pass and flag <code>CRITICAL_CHRONOLOGY_MISMATCH</code> with exact sentence index and packet field pointer.</td>
    </tr>
    <tr>
      <td>Doses, frequencies, and units</td>
      <td>Match every numeric dose and unit near study drug or concomitant medication names against <code>exdose</code>/<code>exdosu</code>/<code>exdosfrq</code> and <code>cmdose</code>/<code>cmdosu</code>. Reject unit drops or altered strengths.</td>
      <td>Flag <code>CRITICAL_DOSE_MISMATCH</code> and highlight expected packet value beside drafted span.</td>
    </tr>
    <tr>
      <td>Laboratory values, units, and reference ranges</td>
      <td>Verify every numeric lab value, unit, and abnormal-direction claim (elevated, normal, decreased) against <code>relevant_labs_lb</code> rows and their <code>lbornrlo</code>/<code>lbornrhi</code> bounds.</td>
      <td>Flag <code>MAJOR_LAB_MISMATCH</code> (escalated to critical if the lab abnormality defines the SAE per ICH E3 Section 12.4.2.3).</td>
    </tr>
    <tr>
      <td>Verbatim terms, MedDRA PT, and WHODrug names</td>
      <td>Verify exact string presence of <code>aeterm_verbatim</code>, coded <code>meddra_pt</code>, and referenced <code>whodrug_preferred_name</code> or verbatim <code>cmtrt_verbatim</code> without invented diagnoses or dropped concomitant therapies.</td>
      <td>Flag <code>MAJOR_CODING_OR_TERM_DRIFT</code> for medical writer correction.</td>
    </tr>
    <tr>
      <td>Dechallenge and rechallenge claims</td>
      <td>Compare lexical dechallenge or rechallenge statements ("positive dechallenge", "resolved after drug interruption", "symptoms improved upon discontinuation") against <code>computed_dechallenge_flag</code> and <code>computed_rechallenge_flag</code>.</td>
      <td>Flag <code>CRITICAL_DECHALLENGE_INVERSION</code> whenever prose claims positive dechallenge while <code>drug_stopped_before_resolution</code> is <code>false</code>.</td>
    </tr>
    <tr>
      <td>Seriousness criteria and intensity separation</td>
      <td>Check that every cited seriousness criterion exists in <code>seriousness_investigator.criteria</code> or <code>seriousness_sponsor.criteria</code>, and flag phrases equating severity with seriousness ("serious because it was Grade 3/severe").</td>
      <td>Flag <code>CRITICAL_SERIOUSNESS_CONFLATION</code> and cite ICH E2A Section II.B boundary.</td>
    </tr>
    <tr>
      <td>Dual causality preservation</td>
      <td>Require two distinct causality clauses matching <code>causality_investigator.assessment</code> and <code>causality_sponsor.assessment</code> whenever both exist in the packet. Reject single-voice summaries that overwrite either view.</td>
      <td>Flag <code>CRITICAL_CAUSALITY_OMISSION_OR_OVERWRITE</code> before the draft reaches medical monitor sign-off.</td>
    </tr>
  </tbody>
</table>

<p>Notice what this checker does and does not claim to do. It cannot decide whether a clinical explanation is medically nuanced, and it never approves a narrative. What it does is eliminate silent factual drift on structured values so the medical writer and medical monitor spend their attention on clinical judgment instead of hunting for transposed digits or dropped words across six SDTM tables.</p>

<h2>Worked synthetic SAE failure walkthrough</h2>
<p>To make those boundaries concrete, walk through the synthetic case <code>SYN-402-017</code> from the JSON packet above. The participant is a 64-year-old female who started <code>SYN-DRUG-X</code> 150 mg daily on 2026-08-01 (Study Day 1), took amoxicillin-clavulanate from Study Day 6 to Day 11 for sinusitis, developed a Grade 3 maculo-papular rash on Study Day 10 (2026-08-10), was hospitalized on Study Day 11 (2026-08-11) to Day 13 (2026-08-13), received oral prednisone 40 mg daily, and recovered completely on Study Day 15 (2026-08-15) while still taking <code>SYN-DRUG-X</code>. Study drug was interrupted five days later on Study Day 20 (2026-08-20) for an unrelated elective dental procedure and restarted on Study Day 25 without rash recurrence. The investigator assessed the SAE as not related to <code>SYN-DRUG-X</code> (attributing it to amoxicillin-clavulanate), while the sponsor assessed it as possibly related due to Cycle 1 temporal plausibility.</p>

<h3>What a plausible-looking LLM draft gets wrong</h3>
<p>When a language model drafts a narrative from this case without strict deterministic post-checks, it frequently smooths messy clinical timelines into textbook pharmacovigilance cliches. Here is an illustrative <code>UNVERIFIED_DRAFT</code> containing two high-consequence failures that regularly slip past rushed prose review:</p>

<pre><code class="language-text">STATUS: UNVERIFIED_DRAFT (Synthetic case SYN-402-017)
WARNING: FAILED DETERMINISTIC FACT-CHECKER (2 CRITICAL FLAGS)

Drafted prose:
"A 64-year-old female with Type 2 diabetes mellitus began SYN-DRUG-X 150 mg daily on
2026-08-01 (Study Day 1). On 2026-08-10 (Study Day 10), she developed a severe rash
(MedDRA PT: Rash maculo-papular), which met regulatory seriousness criteria due to its
Grade 3 severe intensity and required hospitalization from 2026-08-11 to 2026-08-13.
Labs on 2026-08-11 showed elevated eosinophils at 0.9 10^9/L and normal ALT at 28 U/L.
Following treatment with oral prednisone 40 mg daily and interruption of SYN-DRUG-X,
the rash resolved on 2026-08-15 (Study Day 15), demonstrating a positive dechallenge.
Both the investigator and sponsor considered the event possibly related to SYN-DRUG-X."

DETERMINISTIC FACT-CHECKER OUTPUT:
[FAIL-01] CRITICAL_DECHALLENGE_INVERSION (Sentence 4)
  Drafted claim: "interruption of SYN-DRUG-X, the rash resolved on 2026-08-15 (Study Day 15),
                  demonstrating a positive dechallenge."
  Locked packet: index_event_ae_and_e2b.dechallenge_computed.drug_stopped_before_resolution = false
                 event_resolution_date = 2026-08-15 (Day 15)
                 first_interruption_date = 2026-08-20 (Day 20)
                 computed_dechallenge_flag = NOT_APPLICABLE_RESOLVED_ON_THERAPY
  Reason: Study drug interruption occurred 5 days AFTER event resolution. Positive dechallenge
          is chronologically impossible.

[FAIL-02] CRITICAL_SERIOUSNESS_CONFLATION AND CRITICAL_CAUSALITY_OVERWRITE (Sentences 2 &amp; 5)
  Drafted claim A: "met regulatory seriousness criteria due to its Grade 3 severe intensity"
  Locked packet A: seriousness_investigator.criteria = ["INPATIENT_HOSPITALIZATION"]
                   severity_ctcae_grade = "Grade 3 (Severe)"
  Reason A: Conflates CTCAE intensity ("severe") with regulatory seriousness (ICH E2A Section II.B).
            Event was serious due to inpatient hospitalization, not Grade 3 intensity.

  Drafted claim B: "Both the investigator and sponsor considered the event possibly related"
  Locked packet B: causality_investigator.assessment = "NOT_RELATED"
                   causality_sponsor.assessment = "POSSIBLY_RELATED"
  Reason B: Overwrites dissenting investigator causality opinion and omits concomitant
            amoxicillin-clavulanate exposure (Days 6 to 11).</code></pre>

<h3>How deterministic checks and human inspection catch both failures</h3>
<p>Both failures look grammatically smooth and clinically conventional on a quick skim. That is exactly why EMA AI Reflection Paper Section 2.3.5 warns about plausible but erroneous generative text. Under the bounded architecture, two independent layers catch both defects before approval:</p>
<ol>
  <li>Automated pre-review quarantine: The post-generation fact-checker intercepts Sentence 4 because <code>first_interruption_study_day</code> (20) is greater than <code>event_resolution_study_day</code> (15), contradicting the positive dechallenge claim. It intercepts Sentence 2 because the prose cites Grade 3 intensity as a seriousness criterion instead of inpatient hospitalization, and intercepts Sentence 5 because <code>causality_investigator.assessment</code> is <code>NOT_RELATED</code> rather than <code>POSSIBLY_RELATED</code>. The draft is blocked from clean-queue routing and surfaced with redline pointers to the exact JSON fields.</li>
  <li>Medical writer and medical monitor inspection: Even if a subtler lexical phrasing evaded a rule, the medical writer checks the concomitant medication table and restores the missing amoxicillin-clavulanate course (Study Days 6 to 11), which explains the investigator's alternative etiology. The medical monitor then reviews the corrected chronology, confirms that recovery occurred on active therapy (ruling out positive dechallenge), confirms inpatient hospitalization as the sole seriousness criterion, preserves both the investigator's <code>NOT_RELATED</code> view and the sponsor's <code>POSSIBLY_RELATED</code> view, and verifies whether the sponsor's related assessment triggers a 15-calendar-day IND safety report check under 21 CFR 312.32 and ICH E2A.</li>
</ol>
<p>Fixing those two errors takes a reviewer less than two minutes when the fact-checker pins the exact sentence and JSON field. Missing either error in a submitted CSR Section 14.3.3 narrative or a 15-day expedited report creates a false positive-dechallenge signal in the product's safety profile and misrepresents the investigator's clinical opinion to regulators.</p>

<h2>Medical monitor sign-off boundary and operational fallback</h2>
<p>Regulatory accountability for safety narratives is non-delegable. Under ICH E3 Section 16.1.5 and Annex II, the principal or coordinating investigator or the sponsor's responsible medical officer signs the Clinical Study Report confirming that the report accurately describes study conduct and results. Under 21 CFR 312.32, the sponsor remains legally accountable for evaluating safety information and submitting accurate 7-day and 15-day IND safety reports on time.</p>
<p>Four technical controls enforce that boundary in production software:</p>
<ul>
  <li>Mandatory draft watermark and queue isolation: Every model output carries an explicit <code>UNVERIFIED_DRAFT</code> state tag, model identifier, prompt template version, and extraction packet SHA-256 hash. Drafts live in an isolated review queue and are never auto-promoted to final status.</li>
  <li>Zero downstream write permissions: The AI drafting service holds read-only access to the locked patient-profile packet and zero credentials or API write paths to the pharmacovigilance safety database, the eTMF, or the eCTD publishing repository. Only an authenticated human medical writer or medical monitor inside the controlled system can promote reviewed text into an approved narrative record.</li>
  <li>Non-delegable medical officer approval: Final sign-off requires human review by the medical monitor or pharmacovigilance physician (and CSR signature by the responsible medical officer), recording both investigator and sponsor seriousness and causality assessments verbatim from the controlled source record.</li>
  <li>Single-flag operational fallback for reporting clocks: Wire the entire AI prose layer behind one configuration flag: <code>ENABLE_SAFETY_NARRATIVE_AI_DRAFT=false</code>. Whenever the post-generation fact-checker flags elevated mismatch rates, model drift appears during periodic review (EMA AI Reflection Paper Section 2.5.6), a model endpoint degrades, or a 7-day fatal/life-threatening clock leaves zero margin for draft troubleshooting, operations flips that single flag off. The deterministic patient-profile extractor immediately renders standard mail-merge narrative templates for human medical writing so 7-day and 15-day expedited clocks never slip.</li>
</ul>
<p>Keeping the mail-merge baseline active and tested in the same pipeline is not wasted effort. It guarantees that your reporting timeline never depends on an external or internal language model being available, accurate, or fast.</p>

<h2>Pre-approval reviewer verification checklist</h2>
<p>Before a medical writer routes a narrative for final sign-off and before a medical monitor approves it for CSR Section 12.3.2, CSR Section 14.3.3, or an expedited safety report, verify all eight items against the locked patient-profile packet and source E2B case:</p>
<ol>
  <li>Packet provenance and blinding check: Confirm the narrative's extraction SHA-256 matches the latest reconciled SDTM and E2B snapshot, and confirm treatment arm disclosure matches the study's blinding rules for the target report (blinded for ongoing blinded CSR drafts, unblinded only where authorized for expedited reporting or post-lock CSR).</li>
  <li>Chronology and study-day verification: Confirm every onset date, hospitalization date, drug interruption date, restart date, resolution date, and SDTM study day offset matches the locked packet with zero Study Day 0 errors.</li>
  <li>Dechallenge and rechallenge verification: Confirm any dechallenge or rechallenge statement matches the computed temporal sequence (drug stopped before resolution for dechallenge, drug restarted after resolution for rechallenge) and never invents positive dechallenge when recovery occurred on therapy.</li>
  <li>Dosing and concomitant therapy completeness: Confirm study drug dose, unit, frequency, and all clinically relevant concomitant medications (both suspected confounders and corrective treatments) match coded WHODrug and verbatim records.</li>
  <li>Laboratory values and units: Confirm every numeric lab result, unit, collection date, and reference-range interpretation matches locked <code>LB</code> rows, especially for laboratory abnormalities considered SAEs under ICH E3 Section 12.4.2.3.</li>
  <li>Coding and verbatim fidelity: Confirm the verbatim adverse event term and coded MedDRA preferred term appear accurately without invented clinical diagnoses or altered outcome states.</li>
  <li>Seriousness versus intensity separation: Confirm regulatory seriousness criteria (death, life-threatening, inpatient hospitalization or prolongation, persistent or significant disability, congenital anomaly, or important medical event) are stated explicitly and never conflated with CTCAE or mild/moderate/severe intensity grades (ICH E2A Section II.B).</li>
  <li>Dual causality preservation and reporting clock check: Confirm both investigator causality and sponsor causality appear explicitly without overwriting either opinion, and confirm 7-day or 15-day expedited reporting obligations under 21 CFR 312.32 and ICH E2A are tracked inside the controlled safety system.</li>
</ol>

<h2>Proposed unexecuted shadow-mode pilot design</h2>
<p>Before enabling AI-assisted SAE narrative drafting on any active clinical trial or live submission, evaluate the combined human-AI team in shadow mode (consistent with FDA AI Draft Guidance Section IV.A.4.b on evaluating human-in-the-loop performance and EMA AI Reflection Paper Sections 2.3.5 and 2.5.6 on factual review and drift monitoring). The protocol below is an unexecuted design proposal. No pilot has been run, and no time-savings or error-rate results are reported here.</p>

<table>
  <thead>
    <tr>
      <th>Pilot dimension</th>
      <th>Proposed shadow-mode specification (unexecuted)</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Comparator and study corpus</td>
      <td>Closed historical SAE cases from completed trials (with PII redacted and known finalized CSR Section 14.3.3 narratives as reference), split cleanly into paired review arms: the deterministic non-AI baseline (locked patient-profile mail-merge template plus human medical writing) versus the bounded AI arm (same locked patient-profile packet plus read-only <code>UNVERIFIED_DRAFT</code> prose and deterministic fact-checker), evaluated under blinded dual medical monitor review where reviewers do not know which arm produced each narrative.</td>
    </tr>
    <tr>
      <td>Critical error tier</td>
      <td>Any factual defect that alters clinical or regulatory safety interpretation: chronology inversion (such as false positive dechallenge), wrong or omitted seriousness criterion, conflation of intensity with seriousness, overwritten or omitted investigator or sponsor causality opinion, wrong study drug dose or exposure window, or invented diagnosis or death/outcome status.</td>
    </tr>
    <tr>
      <td>Major error tier</td>
      <td>Any factual omission or numeric drift that requires medical monitor query or correction without reversing the overall safety conclusion: dropped relevant concomitant confounder or countermeasure, wrong non-index laboratory value or unit, drifted MedDRA preferred term or WHODrug name, or missing relevant baseline medical history from the locked packet.</td>
    </tr>
    <tr>
      <td>Minor error tier</td>
      <td>Editorial or stylistic issues with zero factual impact: awkward sentence transitions, repetitive phrasing, non-preferred section ordering, or formatting edits fixed during routine medical writing polish.</td>
    </tr>
    <tr>
      <td>Hard stop and redesign criteria</td>
      <td>Zero-tolerance halt on critical escapes: any single unflagged critical chronology, seriousness, or causality error that passes both the deterministic fact-checker and blinded reviewer inspection halts progression immediately. Secondary redesign triggers: if total reviewer verification plus correction time in the AI arm exceeds the deterministic mail-merge baseline, or if major error rates exceed pre-specified study quality thresholds, flip <code>ENABLE_SAFETY_NARRATIVE_AI_DRAFT=false</code> and redesign the extraction packet or checker rules before re-testing.</td>
    </tr>
  </tbody>
</table>

<p>That zero-tolerance stop rule for critical escapes keeps the pilot grounded in clinical reality. A drafting workflow that saves four minutes on routine phrasing while letting one inverted dechallenge or overwritten investigator causality slip into a regulatory filing is a net liability. If the blinded dual medical monitor review shows that deterministic mail-merge templates plus human medical writing match or beat the combined AI arm on total verified turnaround time, keeping <code>ENABLE_SAFETY_NARRATIVE_AI_DRAFT=false</code> is the right engineering decision.</p>

<h2>Keeping safety narratives anchored to deterministic truth</h2>
<p>SAE narratives sit at the intersection of clinical data engineering, pharmacovigilance, and regulatory accountability. The deterministic layer (locked SDTM and E2B extraction, precomputed study days, explicit dechallenge and rechallenge flags, separated investigator and sponsor assessments, and sentence-level post-generation fact-checking) does the heavy lifting that protects patient safety and regulatory integrity. Any language model sits strictly downstream as a replaceable, read-only prose helper behind a single off-switch, leaving clinical judgment and final sign-off with the medical monitor and responsible medical officer where they belong.</p>

<h2>References</h2>
<ul>
  <li><a href="https://database.ich.org/sites/default/files/E3_Guideline.pdf">ICH E3: Structure and Content of Clinical Study Reports</a>: Section 12.3.2, Section 12.4.2.3, Section 14.3.3, Section 16.1.5, and Annex II (harmonized non-binding ICH guideline).</li>
  <li><a href="https://www.ecfr.gov/current/title-21/chapter-I/subchapter-D/part-312/subpart-B/section-312.32">21 CFR 312.32: IND Safety Reporting</a>: 21 CFR 312.32(a), (c)(1), (c)(1)(v), (c)(2), and (d)(2) (binding US federal regulation for drug and biologic INDs).</li>
  <li><a href="https://www.fda.gov/media/71188/download">ICH E2A: Clinical Safety Data Management: Definitions and Standards for Expedited Reporting</a>: Section II.B, Section III.A.1, Section III.B, and Attachment 1 Section 4 (harmonized non-binding ICH guideline).</li>
  <li><a href="https://www.ema.europa.eu/en/documents/scientific-guideline/reflection-paper-use-artificial-intelligence-ai-medicinal-product-lifecycle_en.pdf">EMA Reflection Paper on the Use of Artificial Intelligence (AI) in the Medicinal Product Lifecycle</a>: Section 2.2, Section 2.3.5, and Section 2.5.6 (non-binding EU reflection paper).</li>
  <li><a href="https://www.fda.gov/media/184830/download">FDA Draft Guidance: Considerations for the Use of Artificial Intelligence to Support Regulatory Decision-Making for Drug and Biological Products</a>: Section II and Section IV.A (non-binding US FDA Draft Guidance, Draft Not for Implementation).</li>
</ul>
`,
};
