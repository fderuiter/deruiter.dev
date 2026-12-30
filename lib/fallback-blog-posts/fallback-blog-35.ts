import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-35",
  slug: "ai-edit-checks-and-uat-boundaries-in-clinical-trials",
  title:
    "Separating AI Edit Check Drafting from UAT Verification in Clinical Trials",
  dek: "A practical governance workflow for protocol-to-EDC traceability, cross-form edit check drafting, and independent user acceptance testing across Stages 2 through 4, using the synthetic DEMO-301 study and a proposed shadow-mode pilot.",
  pillar: "clinical-data-engineering",
  tags: "clinical-data-engineering, clinical-data-management, edit-checks, uat, usdm, ich-m11, ich-e6, ai-governance",
  published: true,
  reading_time_minutes: 12,
  hero_image_url: null,
  created_at: new Date("2026-12-18T18:00:00.000Z"),
  updated_at: new Date("2026-12-30T18:20:00.000Z"),
  body: `
<p>This post uses synthetic data from the fictional DEMO-301 study. It makes no compliance claim about this site or any tool, and the shadow-mode pilot described below is a proposed method that has not yet been run.</p>

<p>Earlier clinical AI posts on this site examined <a href="/blog/ai-in-clinical-data-management-show-me-the-source">industry trends and source provenance</a> and <a href="/blog/validating-a-clinical-suggestion-tool-by-context-of-use">context-of-use evaluation for Stage 7 SDTM mapping</a>. Between study design and database lock sits a harder operational stretch: Stages 2 through 4, covering protocol-to-EDC traceability, edit check specification drafting, and user acceptance testing (UAT). My position for those three stages is straightforward: separate drafting, deterministic checking, and independent human approval, and never let the model that drafted an edit check author the expected outcomes used to test it.</p>

<p>That boundary matters more as vendor announcements describe AI agents configuring EDC forms, visits, edit checks, and test data from structured protocols in as little as one day. In September 2026, <a href="https://www.veeva.com/resources/new-veeva-study-builder-agent-to-configure-clinical-studies-in-as-little-as-one-day/">Veeva announced its Study Builder Agent</a> to configure forms, visits, edit checks, and test data from USDM protocols, without publishing independent error rates across protocol amendments. Meanwhile, the <a href="https://scdm.org/gcdmp/">SCDM Good Clinical Data Management Practices (GCDMP) portal</a> lists Edit Check Design for upcoming public review and does not yet define UAT separation boundaries for model-drafted specifications. When configuration and test generation collapse into one automated pass, a single missed protocol footnote can look like a clean build.</p>

<h2>Start from the deterministic baseline</h2>

<p>Before adding a language model to Stages 2 through 4, a study team should inventory what deterministic software already handles without probabilistic guesswork. On this site, the <a href="/crf">CRF Studio</a> and <a href="/study-studio">Clinical Study Studio</a> implement a small, inspectable non-AI baseline for the synthetic DEMO-301 hypertension study:</p>

<ul>
  <li>Deterministic USDM-to-CRF import scaffolds standard CDASH domains directly from the structured study definition and enriches vital signs, laboratory, and ECG fields with controlled terminology codelists and biomedical concept metadata.</li>
  <li>Structured ICH M11 protocol sections render directly from the workspace model, formatting visit timing windows such as Day 28 (-3/+3 days) straight from structured visit fields rather than free-text copy.</li>
  <li>Static expression parsing and form-level rule linting validate variable references, catch unmatched brackets or non-numeric operands, and verify single-form constraints before anyone enters UAT.</li>
</ul>

<p>At the industry standard level, <a href="https://www.cdisc.org/ddf">CDISC Digital Data Flow</a> and USDM model study definitions in machine-readable JSON, and the open-source <a href="https://cdisc-org.github.io/data-definition-engine/">CDISC Data Definition Engine</a> generates Define-XML and ODM CRF artifacts from those definitions. Even there, CDISC documentation notes incomplete biomedical concept coverage and visit links that still require manual refinement. Deterministic pipelines carry structured visit schedules, required fields, codelist membership, and formula syntax reliably. They stop short where protocols hide conditional exceptions in prose, amendments, and table footnotes.</p>

<p>That seam defines where a model can reasonably assist. Keep visit schedules, standard CDASH scaffolding, and formula syntax linting deterministic. Restrict the language model to drafting candidate cross-form edit check specifications and protocol-amendment impact lists with explicit source citations, leaving execution checks and approval outside the model.</p>

<h2>Operational boundaries across Stages 2 through 4</h2>

<p>When a clinical data manager or QA reviewer evaluates an AI drafting step, a five-column boundary table keeps responsibilities explicit before any pilot begins. Each row below separates the inputs, the current non-AI baseline, what the model produces, who reviews it, and where the approved decision or evidence lives.</p>

<table>
  <thead>
    <tr>
      <th>Inputs</th>
      <th>Current non-AI baseline</th>
      <th>What the model produces</th>
      <th>Who reviews it</th>
      <th>Where approved decision or evidence is recorded</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Stage 2 (protocol-to-EDC schedule and form traceability): Approved protocol, USDM study JSON, and ICH M11 sections.</td>
      <td>Deterministic USDM-to-CRF import and structured visit-window schedule diff.</td>
      <td>Candidate traceability links for prose exceptions, amendment deltas, and footnote conditions that are not yet encoded in USDM.</td>
      <td>Lead clinical data manager (CDM) and study builder, with medical monitor input on clinical exceptions.</td>
      <td>Versioned traceability matrix and change control ticket referencing the approved protocol version and section IDs.</td>
    </tr>
    <tr>
      <td>Stage 3a (single-form range, required-field, and syntax edit checks): CDASH form metadata, codelists, and field data types.</td>
      <td>Deterministic form scaffolding plus static formula linting and deterministic expression evaluation.</td>
      <td>None required. Deterministic metadata rules and static linters handle single-form bounds and syntax checks directly.</td>
      <td>EDC programmer and CDM during specification review.</td>
      <td>Edit check specification repository and automated linter log attached to the build package.</td>
    </tr>
    <tr>
      <td>Stage 3b (cross-form and footnote-driven edit checks): Approved protocol body, appendices, amendment summary, and structured CRF schema.</td>
      <td>Manual CDM authoring from protocol review checklists.</td>
      <td>Draft check logic, human-readable query text, and exact protocol section and footnote citations, plus an explicit ambiguity flag when the protocol is silent.</td>
      <td>Lead CDM for data logic, biostatistician for endpoint impact, and medical monitor for safety or rescue-therapy conditions.</td>
      <td>Signed edit check specification under change control, recording accepted edits, rejected drafts, and resolved protocol clarifications.</td>
    </tr>
    <tr>
      <td>Stage 4 (UAT test cases, expected outcomes, and execution): Approved protocol, locked edit check specification, and isolated UAT environment.</td>
      <td>Independent CDM and QA test scripts executed against synthetic subject records.</td>
      <td>At most synthetic boundary-value data suggestions that do not assert expected pass or fail outcomes. Model-authored expected results are prohibited.</td>
      <td>Independent UAT tester (distinct from the check author) and QA or validation reviewer.</td>
      <td>Validation plan, executed UAT scripts with objective pass/fail evidence, discrepancy log, and formal release approval prior to site activation.</td>
    </tr>
  </tbody>
</table>

<h2>Worked failure mode: the synthetic DEMO-301 rescue-therapy footnote</h2>

<p>To see why UAT independence matters, consider a clearly labeled synthetic failure mode built on the fictional DEMO-301 hypertension protocol. In the main Schedule of Activities table, Visit 4 (Day 28) lists systolic blood pressure with a standard window of -3/+3 days, covering Study Days 25 through 31. In Amendment 1, an appendix footnote tightens that window to -1/+2 days (Study Days 27 through 30) for any participant who initiated rescue antihypertensive therapy in the Concomitant Medications form prior to Day 28.</p>

<p>Suppose a team asks a language model to draft both the updated Day 28 visit-window edit check and the UAT script for Amendment 1. If the retrieval step pulls the main Schedule of Activities table and misses the appendix footnote, two coupled errors happen in sequence:</p>

<ol>
  <li>The model drafts a single-window check that flags Day 28 systolic blood pressure only when the actual study day falls before Day 25 or after Day 31. The rule passes static formula linting cleanly because every variable name and operator is syntactically valid.</li>
  <li>The same model generates a UAT test case for a synthetic participant on rescue antihypertensive therapy with a Day 31 systolic blood pressure reading, and marks the expected result as "No query fired (within -3/+3 day window)."</li>
</ol>

<p>When the EDC runs that script, the test passes. A reviewer skimming a green UAT report sees a syntactically valid rule, a plausible rationale, and a passing test case. Yet the study database will accept out-of-window primary blood pressure assessments on Day 31 for rescue-therapy participants without firing a query. Under the <a href="https://ich.org/wp-content/uploads/2026/10/ICH_Step4_M11_Final_Guideline_2025_1119.pdf">ICH M11 guideline</a>, protocol appendix content carries equal weight and rigor to the main body. Missing an appendix footnote is a protocol fidelity failure, even when every automated check in the build is green.</p>

<h2>Three controls to catch coupled hallucinations</h2>

<p>Preventing that failure mode takes three controls that sit outside the model prompt.</p>

<p>First, run a deterministic USDM-to-CRF schedule diff before any AI drafting starts. Whenever a protocol amendment changes a visit window, arm condition, or assessment trigger in the structured study definition, compare the updated USDM schedule against the live CRF configuration and structured M11 visit windows. Any discrepancy between the structured schedule and the EDC setup surfaces mechanically before anyone reads model prose.</p>

<p>Second, enforce mandatory protocol section and footnote citation checks at intake. Every model-drafted edit check must include a structured reference naming the protocol version, section number, table identifier, and every footnote attached to that table or assessment. A lightweight deterministic intake validator should reject any draft that omits citations, points to a superseded amendment, or references a table whose footnotes were not listed in the prompt context. Reviewers then inspect the cited passage beside the draft rather than trusting a fluent summary.</p>

<p>Third, keep UAT strictly independent of the drafting pipeline. Expected UAT outcomes must be authored directly from the approved protocol and locked specification by someone who did not accept the model draft verbatim. If a team uses synthetic test data generators to speed up data entry, the expected pass or fail oracle still comes from the human-reviewed protocol matrix. In the synthetic DEMO-301 example, an independent UAT matrix built from Amendment 1 includes a rescue-therapy participant at Day 31 with an expected result of "Query fired." Running that independent case immediately exposes the missing footnote.</p>

<h2>Approval boundary and automatic fallback queue</h2>

<p>For edit checks that touch participant safety (such as adverse event seriousness or laboratory toxicity thresholds), eligibility criteria, primary or secondary endpoints, or regulated electronic records, the approval boundary is non-negotiable. A model output is a draft input to specification authoring, never an approved study artifact. Named CDM, biostatistics, or medical monitor sign-off under change control is required before the check enters UAT, and QA or validation review is required before EDC release or activation for sites.</p>

<p>Equally important is defining what happens when the model is uncertain or wrong. Rather than letting reviewers spend half an hour repairing a broken draft, route the check automatically to a manual fallback queue whenever any of three triggers fire:</p>

<ul>
  <li>The draft omits a protocol section or footnote citation, or cites text that does not match the current approved amendment.</li>
  <li>The model flags protocol ambiguity, such as an unstated boundary rule for partial concomitant medication dates or unscheduled visits.</li>
  <li>The drafted expression fails static formula or form linting in the deterministic evaluator, including unknown variables, type mismatches, or circular references.</li>
</ul>

<p>Items in the fallback queue go directly to manual CDM authoring and, where clinical interpretation is needed, to medical monitor clarification before UAT begins. Treating fallback as a normal, counted path keeps teams from nudging weak drafts past review just to preserve a headline automation rate.</p>

<h2>Regulatory and standards context</h2>

<p>Clinical teams often run into trouble when they blur binding regulations, final regulatory guidance, draft guidance, industry standards, and local SOP recommendations. Keeping those categories separate clarifies what applies to Stage 2 through 4 edit checks.</p>

<p>In U.S. clinical investigations operating under 21 CFR Part 11, the <a href="https://www.fda.gov/media/166215/download">FDA final guidance on electronic systems, records, and signatures</a> (nonbinding recommendations) states that validation, including UAT, establishes and documents that specified requirements can be fulfilled across the lifecycle, including protocol-specific configurations. It defines UAT as users testing the electronic system to confirm required tasks can be performed according to specifications before deployment, notes that sponsor inspection documentation should include validation plans, execution, reports, UAT, change control procedures, and retained audit trails, and states that when an edit check prompts a user to correct submitted data, the audit trail should record the original response, the prompt, and any resulting change.</p>

<p>At the international GCP level, the <a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH E6 guideline</a> (final international consensus guideline and FDA final guidance for interventional clinical trials of medicinal products) states that automated data validation checks at data capture should be considered based on risk, with controlled and documented implementation. It further states that standard functionality and protocol-specific configurations, including automated data entry checks and calculations, should be validated under change control, and that trial-specific systems and protocol amendment updates should only be released or activated for sites after all necessary approvals are received.</p>

<p>On the AI side, the <a href="https://www.fda.gov/media/184830/download">FDA draft AI guidance</a> (marked draft, not for implementation, and scoped specifically to drug and biological products) explicitly excludes internal operational efficiencies that do not impact patient safety, drug quality, or study result reliability. Where an AI model does support regulatory decision-making within that scope and operates with a human in the loop, the draft guidance notes that credibility evaluations should measure performance of the human-AI team rather than the model in isolation. Teams should not treat that drug and biologic draft document as a blanket rule for medical-device studies or routine internal drafting tools that stay behind independent deterministic checks and full human UAT.</p>

<p>Finally, ICH M11 structures protocols for reuse in standardized clinical data capture and gives appendices equal weight to the main body, while CDISC USDM, CDASH, SDTMIG, Define-XML, and ODM supply the machine-readable schema layer. The five-column boundary table, automatic fallback queue, and shadow-mode pilot thresholds in this post are my own practitioner recommendations, not regulatory mandates. If your team wants a structured way to document where a drafting helper sits relative to regulated records, the <a href="/clinical/ai-governance#context-of-use-template">context-of-use template on the Clinical AI Governance page</a> walks through scoping inputs, deterministic checks, and sign-off boundaries before running an evaluation.</p>

<h2>Proposed shadow-mode pilot protocol</h2>

<p>The pilot design below is an illustrative, proposed method that has not yet been executed. It is meant for study leads, CDMs, and QA reviewers who want evidence from their own protocols before putting AI edit check drafting in front of a live EDC release.</p>

<p>For the comparator, select one to two historical locked protocols from the organization's own archive, making sure at least one includes a protocol amendment with table footnotes that altered visit windows or conditional assessments. Run the AI drafting pipeline in shadow mode against the protocol text and compare the resulting specifications and total human effort against the historical manual build records.</p>

<p>Score every drafted check across a five-category error taxonomy so critical clinical misses do not hide inside a single accuracy average:</p>

<ol>
  <li>Missed footnote, amendment delta, or eligibility or therapy condition (such as the synthetic DEMO-301 rescue-therapy window error).</li>
  <li>Wrong visit window, numeric threshold, or cross-form join logic.</li>
  <li>Syntax, unknown-variable, or data-type defect caught mechanically by deterministic formula or form linting.</li>
  <li>Missing, superseded, or mismatched protocol citation.</li>
  <li>Mis-specified or self-confirming UAT expectation, recorded whenever a model-suggested test script contradicts the independent protocol matrix.</li>
</ol>

<p>Borrowing the human-AI team framing from the FDA draft AI guidance, measure total elapsed minutes across the entire team workflow rather than draft generation time alone. Record four clocks per build: model drafting and prompt setup minutes, CDM and medical monitor review minutes, rework and manual fallback authoring minutes, and UAT defect resolution minutes. Compare the sum against the historical manual baseline.</p>

<p>Define three objective stop or redesign thresholds before the pilot starts so the team knows when to pause or narrow the workflow:</p>

<ul>
  <li>Zero escaped critical safety or endpoint errors after review and independent UAT. Even one escaped error affecting participant safety, eligibility, or primary endpoints stops rollout until the root cause is fixed.</li>
  <li>Total human review, rework, and defect resolution time must sit below the historical manual baseline across two consecutive study builds. If verifying plausible drafts costs more minutes than manual authoring, the workflow is not helping the team.</li>
  <li>Reviewer override rate on cross-form checks must remain at or below 30 percent. An override rate above 30 percent indicates that reviewers are rewriting drafts from scratch and signals that the scope should narrow further or return to deterministic templates.</li>
</ul>

<h2>Practical takeaway for study governance</h2>

<p>Fast study configuration only helps a clinical team when the verification bill stays small and the UAT oracle stays independent. Deterministic USDM imports, structured M11 visit windows, and static formula linters like those in the <a href="/crf">CRF Studio</a> already remove a large slice of repetitive build errors without probabilistic drift. If you add a language model to draft cross-form edit checks on top of that baseline, require protocol and footnote citations on every draft, route lint failures and ambiguities straight to a manual fallback queue, keep UAT expected outcomes authored independently from the approved protocol, and measure the full human-AI clock before trusting a one-day build claim. For what happens when an amendment lands after sites are already live, read <a href="/blog/mid-study-protocol-amendment-impact-and-edc-migration-boundaries">Mid-Study Protocol Amendment Impact and EDC Migration Boundaries</a>.</p>
`.trim(),
};
