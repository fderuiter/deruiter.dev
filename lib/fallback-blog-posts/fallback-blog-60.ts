import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-60",
  slug: "ai-eligibility-screening-ehr-edc-boundaries-and-pilot",
  title:
    "Separating deterministic EHR filters from AI eligibility screening and investigator sign-off",
  dek: "Why structured SQL and FHIR queries own quantitative eligibility thresholds and washout math, where read-only AI note triage stops, how a synthetic 28-day washout and negation error gets caught, and how to test screening assistance in shadow mode.",
  pillar: "clinical-data-engineering",
  tags: "clinical-data-engineering, eligibility-screening, ehr-to-edc, sdtm, cdash, ich-e6, fda-guidance, ai-governance",
  published: true,
  reading_time_minutes: 13,
  hero_image_url: null,
  created_at: new Date("2026-12-20T10:00:00.000Z"),
  updated_at: new Date("2026-12-20T10:00:00.000Z"),
  body: `
<p>All worked examples in this post are synthetic. This post makes no compliance claims about this site or any tool, and the shadow-mode pilot described below is a proposed method that has not yet been run.</p>
<p>Across this clinical AI series, I have mapped practical boundaries between deterministic trial software and read-only model assistance for <a href="/blog/ai-study-design-boundaries-in-clinical-trials">Stage 1 study design</a>, <a href="/blog/ai-edit-checks-and-uat-boundaries-in-clinical-trials">Stages 2 through 4 edit checks and UAT</a>, <a href="/blog/stage-5-clinical-query-management-boundaries-and-pilot">Stage 5 query management</a>, <a href="/blog/ai-safety-reconciliation-triage-boundaries-in-clinical-trials">Stage 6 safety reconciliation</a>, <a href="/blog/validating-a-clinical-suggestion-tool-by-context-of-use">context-of-use validation</a>, <a href="/blog/rbqm-and-central-monitoring-ai-decision-framework">RBQM and central monitoring</a>, <a href="/blog/stage-7-medical-coding-meddra-whodrug-ai-boundaries">Stage 7 medical coding</a>, and <a href="/blog/stage-8-database-lock-readiness-boundaries-and-pilot">Stage 8 database lock readiness</a>. One high-stakes boundary at the front door of a trial remained unaddressed: patient eligibility screening and EHR-to-EDC pre-screening.</p>
<p>Site teams feel the friction of eligibility screening on every study. A typical Phase 2 or Phase 3 protocol lists 30 to 60 inclusion and exclusion criteria spanning age cutoffs, laboratory ranges, prior systemic therapy washout windows, organ-function limits, and nuanced clinical history buried inside unstructured oncology or specialty progress notes. Manual chart review takes real coordinator and physician time, so vendors routinely pitch language models to read EHR charts and score candidates automatically. That pitch breaks down fast when a single missed exclusion puts an ineligible patient on an investigational drug, creates a major protocol deviation, or compromises trial safety and data integrity.</p>
<p>My thesis for AI-assisted eligibility screening is concrete. Keep every quantitative threshold, laboratory range, age check, coded medication filter, and washout date calculation inside deterministic SQL or FHIR queries. Restrict any language model to read-only, criterion-level evidence snippet extraction from unstructured EHR notes stamped <code>UNVERIFIED_DRAFT</code>, with zero write access to the EHR or EDC and zero verdict authority. Keep chart verification with the Clinical Research Coordinator (CRC), keep trial-related medical decisions and final eligibility approval with a qualified physician Principal Investigator (PI) or sub-investigator, and wire the entire AI triage layer behind a single configuration flag that falls back cleanly to deterministic filters and manual chart review.</p>

<h2>Regulatory and empirical scope without blurring authority</h2>
<p>Eligibility screening sits at an awkward boundary between pre-trial recruitment and regulated clinical investigation records. Teams run into audit findings when they treat nonbinding FDA guidance, international GCP guidelines, draft AI frameworks, and peer-reviewed benchmark papers as interchangeable rules. Separating the four primary source categories by status, jurisdiction, and scope keeps study SOPs grounded in what each document actually says:</p>
<ul>
  <li>US FDA Final Guidance on Electronic Health Record Data (<a href="https://www.fda.gov/media/97567/download">Use of Electronic Health Record Data in Clinical Investigations: Guidance for Industry</a>, July 2018, Final Guidance with nonbinding recommendations from CDER, CBER, and CDRH): Section II explicitly excludes EHR use as a recruitment or feasibility tool from its scope. Once EHR data enters prospective clinical investigation source records, however, Section IV.B encourages structured EHR-to-EDC exchange for fields such as demographics, vitals, and laboratory results while warning sponsors to assess the reliability of unstructured EHR data. Section V.C.2 states that only the clinical investigator or delegated staff should modify eCRF data after EHR transfer and that investigators should review and electronically sign eCRFs. Section VI requires relevant EHR source records to remain available for FDA inspection as originals or certified copies.</li>
  <li>International consensus GCP guideline (<a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH E6</a>, final harmonised guideline for interventional clinical trials of medicinal products recommended for adoption across ICH regions, becoming legally binding upon regional adoption): Section 2.3.1 confirms that the investigator retains ultimate responsibility and proportionate oversight over delegated trial activities. Section 2.7.1(a) assigns trial-related medical decisions to a qualified physician investigator or sub-investigator. Sections 2.12.2 through 2.12.6 require attributable, complete ALCOA+ source records, timely investigator review of external data affecting participant eligibility, and investigator endorsement of reported data. Section 4.3.4(a) and (e) require risk-based validation of computerized systems and system interfaces prior to trial use.</li>
  <li>US FDA Draft AI Guidance (<a href="https://www.fda.gov/media/184830/download">Considerations for the Use of Artificial Intelligence to Support Regulatory Decision-Making for Drug and Biological Products</a>, January 2025, explicitly marked Draft and Not for Implementation, scoped to drug and biological products): Section II excludes operational efficiencies that do not affect patient safety, drug quality, or clinical study reliability. Sections IV.A.2, IV.A.3, and IV.A.7 frame model risk by combining model influence and decision consequence, noting that sponsors can lower model influence by combining AI output with other evidence. Section IV.A.4.b recommends evaluating the performance of the complete human-AI team rather than evaluating the model in isolation when humans remain in the loop.</li>
  <li>Peer-reviewed empirical evidence (<a href="https://www.nature.com/articles/s41467-024-53081-z">Jin et al., TrialGPT, Nature Communications, November 2024</a>): This primary study evaluated language-model trial matching across 183 synthetic patient summaries covering 1,015 criterion pairs. TrialGPT reached 87.3% overall criterion-level accuracy (89.9% on inclusion criteria and 85.9% on exclusion criteria) and documented confusion between exclusion labels and no-relevant-information labels. In the authors' error analysis of 26 consensus-incorrect predictions, 30.7% came from incorrect reasoning, 26.9% from ambiguous label definitions, and 15.4% from missing medical knowledge. The authors also note that the study did not evaluate longitudinal EHR notes, structured laboratory tables, or medical imaging, and conclude that clinical experts must remain in the loop.</li>
</ul>
<p>That 85.9% exclusion accuracy figure on clean synthetic patient summaries deserves serious attention from clinical operations teams. Real hospital EHR charts are far messier than single-paragraph summaries: they contain copy-forwarded problem lists, conflicting dates across consult notes, partial pathology addenda, and nested clinical negations. Treating an 85.9% benchmark as justification for autonomous screening verdicts would invert the risk model entirely. The workflow architecture, boundary decision table, worked failure mode, and shadow-mode pilot below are my own practitioner recommendations built on top of these primary sources. Before testing any AI pre-screening assistant on a study, document its exact Context of Use, read-only boundaries, and suspension triggers using the <a href="/clinical/ai-governance#context-of-use-template">context-of-use template on /clinical/ai-governance</a>.</p>

<h2>Five-layer eligibility screening workflow</h2>
<p>Most eligibility AI projects go sideways when teams pass an entire chart to a model and ask for a single eligible or ineligible score. Splitting the workflow into five explicit layers keeps deterministic math authoritative, narrows what the model is allowed to emit, and protects investigator sign-off from automation bias.</p>
<p>Downstream deterministic form and dataset contracts on this site show what clean clinical data structures look like once eligibility is verified: <a href="/crf">Case Report Form Studio</a> models CDASH-oriented collection fields with explicit validation rules, and <a href="/study-data">Study Data Pipeline</a> builds deterministic SDTM domains including <code>IE</code> and <code>DS</code> without any model calls. Eligibility pre-screening feeds those downstream domains and needs the same separation between deterministic checks and advisory text triage.</p>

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
      <td>Structured EHR fields (demographics, vitals, laboratory results, active medication orders, coded diagnoses) and unstructured clinical notes (progress notes, pathology reports, discharge summaries) paired with locked protocol inclusion and exclusion criteria.</td>
      <td>Clinical informatics and data management maintain versioned, read-only EHR extracts tied to the locked protocol amendment.</td>
    </tr>
    <tr>
      <td>2. Non-AI baseline</td>
      <td>Deterministic SQL or FHIR structured queries for quantitative laboratory ranges, vital signs, age cutoffs, coded medication filters, and date-interval washout math, paired with manual chart review by the CRC and PI. Deterministic rules handle quantitative thresholds and date arithmetic more reliably than any language model.</td>
      <td>Validated structured query library runs first on every candidate. Hard quantitative failures short-circuit before unstructured note triage.</td>
    </tr>
    <tr>
      <td>3. Narrow AI output</td>
      <td>Read-only, criterion-level evidence snippets extracted from unstructured EHR notes, stamped <code>UNVERIFIED_DRAFT</code>, citing exact note date, document type, and verbatim quote. Output separates three explicit states: "evidence found", "no relevant information found", and "ambiguous, requires chart check". Zero write access to EHR or EDC and zero eligibility verdict authority.</td>
      <td>Advisory aid only. Disabled cleanly via a single configuration flag (<code>ENABLE_ELIGIBILITY_AI_TRIAGE=false</code>) returning teams immediately to deterministic filters and manual chart review.</td>
    </tr>
    <tr>
      <td>4. Human review and approval boundary</td>
      <td>The CRC verifies every cited snippet against the original EHR chart, confirms context surrounding the quote, and checks for newer addenda or orders. A qualified physician PI or sub-investigator owns all trial-related medical decisions and final eligibility approval (ICH E6 Section 2.7.1(a)).</td>
      <td>Named CRC documents source verification. Qualified physician PI or sub-investigator approves or rejects enrollment eligibility.</td>
    </tr>
    <tr>
      <td>5. System of record</td>
      <td>Approved eligibility outcomes and screen-failure reasons live in the validated eCRF (<code>IE</code> and <code>DS</code> domains) with investigator review and electronic signature (FDA EHR Guidance Section V.C.2 and ICH E6 Sections 2.12.5 through 2.12.6), backed by original EHR source records or certified copies retained for inspection (FDA EHR Guidance Section VI).</td>
      <td>Investigator signs the eCRF eligibility and disposition pages. Site and sponsor retain inspectable source linkage in the TMF and site file.</td>
    </tr>
  </tbody>
</table>

<p>Notice how this five-layer design directly applies the FDA January 2025 draft guidance concept of lowering model influence. By keeping structured thresholds deterministic and forcing the model to output verbatim source pointers rather than pass or fail verdicts, the workflow ensures the model never acts as the sole evidence source for a high-consequence enrollment decision.</p>

<h2>Boundary decision table and single-flag fallback</h2>
<p>When a coordinator opens a screening queue on Monday morning, the team needs explicit rules for each screening step so nobody wonders whether a model suggestion can stand in for a lab calculation or a physician signature. The six-row table below maps routine eligibility screening activities across the deterministic layer, the bounded AI layer, human authority, and mandatory fallback:</p>

<table>
  <thead>
    <tr>
      <th>Screening activity</th>
      <th>Deterministic layer</th>
      <th>Bounded AI layer</th>
      <th>Human authority</th>
      <th>Fallback</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Structured quantitative thresholds</td>
      <td>Runs versioned SQL or FHIR queries for age, vitals, laboratory cutoffs, unit conversions, and washout date arithmetic against locked protocol bounds.</td>
      <td>Prohibited. Models never evaluate lab cutoffs, unit conversions, or calendar day intervals.</td>
      <td>CRC confirms specimen dates and units against the EHR lab viewer. PI reviews out-of-range or borderline values.</td>
      <td>Manual calculation worksheet verified by CRC and PI from original EHR lab reports.</td>
    </tr>
    <tr>
      <td>Unstructured note triage</td>
      <td>Filters eligible note types and date windows, strips prohibited direct identifiers where applicable, and verifies exact substring presence of returned quotes.</td>
      <td>Extracts read-only <code>UNVERIFIED_DRAFT</code> snippets citing note date, document type, and verbatim quote mapped to each narrative criterion.</td>
      <td>CRC opens the original EHR note to verify surrounding context, author role, and any later addenda.</td>
      <td>Flip <code>ENABLE_ELIGIBILITY_AI_TRIAGE=false</code> and run standard manual EHR chart search.</td>
    </tr>
    <tr>
      <td>Missing or ambiguous evidence</td>
      <td>Flags criteria with missing structured records or unresolved AI status tags as incomplete before sign-off.</td>
      <td>Labels output explicitly as "no relevant information found" or "ambiguous, requires chart check" without guessing eligibility.</td>
      <td>CRC checks external referral packets, scanned PDFs, or patient interview history to resolve gaps.</td>
      <td>Treat unresolved criteria as unconfirmed and hold screening progression until source documentation is obtained.</td>
    </tr>
    <tr>
      <td>Medical judgment on borderline criteria</td>
      <td>Surfaces linked medical history, concomitant medications, and prior lab trends beside the criterion text.</td>
      <td>Prohibited. Zero clinical judgment, prognosis estimation, or medical-waiver recommendations.</td>
      <td>Qualified physician PI or sub-investigator makes all trial-related medical decisions (ICH E6 Section 2.7.1(a)) and consults the medical monitor when required.</td>
      <td>Direct PI and medical monitor review documented in the participant source record.</td>
    </tr>
    <tr>
      <td>eCRF entry and signature</td>
      <td>Validates required CDASH and SDTM <code>IE</code> and <code>DS</code> fields, date formats, and criterion codes inside the validated EDC.</td>
      <td>Prohibited. Zero write access to EHR or EDC forms and zero pre-population of final eligibility verdicts.</td>
      <td>Delegated CRC enters verified screening data. Investigator reviews and electronically signs the eCRF (FDA EHR Guidance Section V.C.2).</td>
      <td>Standard validated EDC manual entry with investigator electronic signature.</td>
    </tr>
    <tr>
      <td>Enrollment or randomization</td>
      <td>Enforces hard EDC and IRT/IVRS gates requiring completed eligibility fields, informed consent date, and investigator approval before treatment assignment.</td>
      <td>Prohibited. Zero trigger access to enrollment, randomization, or drug dispensation systems.</td>
      <td>PI confirms final eligibility approval before the site authorizes randomization in IRT/IVRS.</td>
      <td>Enrollment hold until PI approval and source verification are complete.</td>
    </tr>
  </tbody>
</table>

<p>The operational fallback must be dead simple to invoke. Wire the unstructured note triage service behind a single configuration flag, such as <code>ENABLE_ELIGIBILITY_AI_TRIAGE=false</code>, decoupled from both the deterministic SQL/FHIR query layer and the EDC. Flipping that flag off immediately hides the <code>UNVERIFIED_DRAFT</code> snippet panel and returns coordinators straight to structured EHR filters and manual chart review. Screening continues without stalling site accrual, breaking eCRF validation, or altering investigator sign-off workflows.</p>

<h2>Synthetic worked failure mode: 28-day washout and negation confusion</h2>
<p>Benchmarks like TrialGPT show that exclusion criteria fail more often than inclusion criteria (85.9% versus 89.9%), with incorrect reasoning (30.7%) and ambiguous label definitions (26.9%) driving most consensus errors. To see how that failure looks inside a real clinical workflow, walk through a clearly labeled synthetic oncology screening case.</p>
<p>Suppose a synthetic Phase 2 solid-tumor study includes Exclusion Criterion <code>EX04</code>: "Receipt of any systemic anticancer therapy within 28 days prior to Cycle 1 Day 1 screening eligibility confirmation." The synthetic screening date is <code>2026-11-18</code>. A structured EHR medication administration record shows the participant's last systemic checkpoint-inhibitor infusion occurred on <code>2026-10-31</code> (18 days earlier). Alongside that order, the medical oncology progress note dated <code>2026-11-18</code> contains the following synthetic narrative line: "No active autoimmune flare on exam today. Prior systemic immunotherapy discontinued 18 days ago after grade 2 rash resolved without systemic steroids."</p>
<p>When a language model reviews that progress note in isolation without deterministic date math, two common failure patterns collide. First, the leading negation ("No active autoimmune flare", "discontinued", "resolved without systemic steroids") pulls the model toward a benign reading of the sentence. Second, the model confuses "therapy discontinued 18 days ago" with satisfying the washout requirement instead of checking whether 18 days is less than 28 days. The model emits a confident false negative on the exclusion criterion:</p>

<pre><code class="language-text">STATUS: UNVERIFIED_DRAFT
CRITERION: EX04 - Systemic anticancer therapy within 28 days prior to screening
NOTE CITED: 2026-11-18 | Oncology Progress Note
VERBATIM QUOTE: "No active autoimmune flare on exam today. Prior systemic immunotherapy discontinued 18 days ago after grade 2 rash resolved without systemic steroids."
BAD MODEL LABEL: Not excluded (prior therapy discontinued and no active flare)

WHY THIS FAILS:
1. Date arithmetic error: 18 days elapsed is strictly less than the 28-day washout window (10 days remaining).
2. Negation bleed: "No active autoimmune flare" and "discontinued" masked an active washout exclusion.
3. Label authority leak: A model should never emit a binding "Not excluded" verdict.</code></pre>

<p>Left unchecked, that single false inclusion would enroll a participant inside an active immunotherapy washout window, creating overlapping toxicity risk and a reportable protocol deviation. Under the five-layer boundary architecture, three independent defenses catch and block the error before any eCRF entry occurs:</p>
<ol>
  <li>Deterministic washout date math: The non-AI SQL/FHIR layer reads the structured EHR medication administration timestamp (<code>2026-10-31</code>) and computes <code>screening_date - last_systemic_therapy_date = 18 days</code>. Because <code>18 &lt; 28</code>, the deterministic rule engine immediately raises a hard washout exclusion alert and calculates the earliest re-screening date (<code>2026-11-28</code>). Even when a medication was administered at an outside clinic and appears only in a progress note, the AI layer is restricted to extracting the dated quote tagged "evidence found" rather than outputting a "not excluded" conclusion.</li>
  <li>CRC source-chart verification: During chart verification, the CRC opens the original <code>2026-11-18</code> oncology progress note and cross-checks the infusion center administration log in the EHR. Seeing the exact <code>2026-10-31</code> infusion date, the CRC rejects the flawed draft interpretation and documents the 18-day interval in the screening source worksheet.</li>
  <li>PI medical sign-off: The qualified physician PI reviews the source record, confirms that the participant does not meet eligibility on <code>2026-11-18</code> due to <code>EX04</code>, records the screen-failure reason in the validated eCRF <code>IE</code> and <code>DS</code> domains, and determines whether protocol rules permit re-screening once the 28-day washout window clears.</li>
</ol>
<p>This failure mode illustrates a practical engineering rule for clinical teams: never use a probabilistic language model to do calendar subtraction or interpret protocol washout windows. Structured date arithmetic is deterministic, fast, and auditable, and human source verification stays mandatory whenever narrative notes reference prior therapy dates.</p>

<h2>Proposed shadow-mode eligibility screening pilot</h2>
<p>The shadow-mode pilot below is a proposed evaluation method that has not yet been run, and no pilot results or performance gains are claimed here. Following Section IV.A.4.b of the FDA January 2025 AI draft guidance, the pilot evaluates the performance of the complete human-AI team rather than scoring model outputs in isolation.</p>
<p>Before enabling read-only AI evidence snippets on any live study queue, run a paired shadow evaluation on de-identified historical charts or synthetic multi-note charts covering at least two pilot batches. Keep the AI layer strictly read-only with zero connection to live EDC or IRT/IVRS databases, and measure both safety-critical error rates and total CRC plus PI verification time against the deterministic baseline:</p>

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
      <td>Experienced CRCs and PIs running deterministic SQL/FHIR EHR filters plus manual chart review alone, compared against a paired arm using the same deterministic filters plus read-only <code>UNVERIFIED_DRAFT</code> AI evidence snippets on de-identified historical or synthetic charts.</td>
    </tr>
    <tr>
      <td>Critical errors</td>
      <td>Any false inclusion violating a safety or washout exclusion criterion, any fabricated note date or quote citation not present verbatim in the source chart, or any PHI leak outside authorized institutional boundaries.</td>
    </tr>
    <tr>
      <td>Major errors</td>
      <td>Any false exclusion of an eligible candidate, or any confusion between "not excluded" and "no relevant information found" that hides missing source verification.</td>
    </tr>
    <tr>
      <td>Minor errors</td>
      <td>Noisy snippet ordering or verbose quoting that still preserves exact note dates, document types, and accurate verbatim citations.</td>
    </tr>
    <tr>
      <td>Stop and redesign rules</td>
      <td>Halt immediately on any PHI leak or fabricated citation (0% tolerance). Halt progression on any critical false inclusion until deterministic date or rule guardrails block the failure mode. Redesign if the exclusion-label error rate exceeds 5% of reviewed criteria, or if combined CRC and PI verification time increases by more than 15% over the deterministic baseline across two consecutive pilot batches.</td>
    </tr>
  </tbody>
</table>

<p>That 15% verification time ceiling protects sites from a common hidden cost of clinical AI tools. If coordinators spend more time checking noisy snippets and chasing ambiguous tags than they spent running deterministic filters plus manual chart search, the tool adds cognitive burden without improving screening quality. Writing down the exact stop and redesign thresholds before Batch 1 makes it straightforward to flip <code>ENABLE_ELIGIBILITY_AI_TRIAGE=false</code> and stick with deterministic screening whenever the numbers fail to hold up.</p>

<h2>Keeping eligibility anchored to deterministic checks and investigator authority</h2>
<p>Patient eligibility screening is where protocol design meets clinical care. Deterministic SQL and FHIR queries already handle quantitative laboratory thresholds, vital signs, age cutoffs, coded medication checks, and washout calendar math without probabilistic drift, just as deterministic form rules and dataset transforms anchor <a href="/crf">/crf</a> and <a href="/study-data">/study-data</a>.</p>
<p>When a study team evaluates a read-only AI assistant to help locate evidence inside unstructured EHR notes, keep the boundary sharp: stamp every extracted snippet <code>UNVERIFIED_DRAFT</code> with exact note date, document type, and verbatim quote, separate "evidence found", "no relevant information found", and "ambiguous, requires chart check", grant zero write access and zero verdict authority, preserve CRC source-chart verification and physician PI sign-off in the validated eCRF <code>IE</code> and <code>DS</code> domains, maintain a single-flag fallback, and hold the human-AI workflow to zero PHI leaks, zero fabricated citations, and strict shadow-mode stop rules before touching live enrollment.</p>
`.trim(),
};
