import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-23",
  slug: "validating-a-clinical-suggestion-tool-by-context-of-use",
  title:
    "Validating a Clinical AI Mapping Suggester by Context of Use Before Accuracy Scores",
  dek: "Why clinical data teams should define context of use, risk tier, and deterministic checks before measuring accuracy, how review speed trades off against verification cost, and a synthetic CRF-to-SDTM worked example.",
  pillar: "clinical-data-engineering",
  tags: "clinical-data-engineering, ai-governance, context-of-use, sdtm, crf, cdisc, define-xml",
  published: true,
  reading_time_minutes: 7,
  hero_image_url: null,
  created_at: new Date("2026-12-16T17:00:00.000Z"),
  updated_at: new Date("2026-12-30T14:50:00.000Z"),
  body: `
<p>This post uses synthetic data. It makes no compliance claim about this site or any tool.</p>

<p>Before evaluating any clinical AI mapping tool on a benchmark accuracy score, write down its exact context of use: what decision the suggestion feeds, which inputs it may read, which deterministic checks inspect its output, and who holds sign-off authority. Without that boundary written down first, a headline score like 90 percent accuracy hides whether the remaining 10 percent consists of harmless wording edits or quiet metadata defects that misdescribe how study data was collected.</p>

<p>Whenever someone demonstrates a tool that suggests mappings from case report forms to CDISC SDTM variables, the first slide almost always features an accuracy percentage. Eighty-eight percent correct on a benchmark. Ninety-two percent top-one match. I used to look at that number first as well. While building the <a href="/clinical/ai-governance#context-of-use-template">clinical AI governance workbench</a> on this site, I reversed that habit. Until you define what a suggestion is allowed to touch and how errors get caught, a percentage has nothing concrete to measure itself against.</p>

<h2>Why context of use comes before benchmark accuracy</h2>

<p>An aggregate accuracy score blends together errors with completely different operational and regulatory bills. A tool that drafts plain-language help text for a case report form field can miss one prompt in ten and cost a data manager three minutes of editing. That same error rate on an SDTM variable origin or an adverse event seriousness flag carries a far heavier cost: a wrong origin misrepresents data lineage inside Define-XML, and a mishandled seriousness flag compromises safety review.</p>

<p>Evaluating by context of use puts the engineering order right side up. Rather than running a model across an unsorted pile of columns and hoping the score clears an arbitrary bar, you constrain the tool's output shape, specify allowed and prohibited inputs, attach deterministic checks beside the output, and assign named human sign-off. Only after those boundaries exist do you select a reference dataset and define pass thresholds.</p>

<p>On this site's <a href="/clinical/ai-governance#context-of-use-template">context-of-use template</a>, that discipline follows a seven-step sequence informed by FDA's <a href="https://www.fda.gov/regulatory-information/search-fda-guidance-documents/considerations-use-artificial-intelligence-support-regulatory-decision-making-drug-and-biological">January 2025 draft AI guidance for drug and biological products</a>:</p>

<ol>
  <li>Define the question of interest by naming the exact workflow step the suggestion feeds, who acts on it, and how the team executes that step today without model assistance.</li>
  <li>Define the context of use by bounding what the tool outputs, which source fields it reads, what sensitive or unapproved data it must never see, and which deterministic checks sit beside every suggestion.</li>
  <li>Assess model risk by rating model influence and decision consequence as low, medium, or high, then deriving the overall risk tier from their combination.</li>
  <li>Plan the credibility assessment before running any evaluation by specifying the reference set, acceptance thresholds, and how evaluation cases stay isolated from prompt or configuration tuning.</li>
  <li>Execute the evaluation plan while recording the exact model, prompt, and configuration versions, execution date, storage location of raw results, and the person who ran or witnessed the test.</li>
  <li>Document results and deviations by reporting performance against each predefined threshold, recording any departure from the plan, and assigning owners to unresolved issues.</li>
  <li>Record the adequacy decision by accepting, accepting with restrictions, or rejecting the tool for that stated context of use, backed by a named sign-off.</li>
</ol>

<p>Any change to the prompt, underlying model, input schema, or intended scope reopens the assessment at step two. A suggester deemed adequate for proposing draft variable labels does not automatically inherit approval to write executable derivation code.</p>

<h2>Review speed versus verification cost</h2>

<p>Suggestion tools compress typing time, yet they expand reading and verification time, and those two clocks rarely balance automatically. Auditing a plausible wrong suggestion often takes longer than writing a straightforward mapping from scratch.</p>

<p>Imagine a suggester maps 60 case report form columns in ten seconds. Fifty-four are accurate, three are obviously wrong, and three are subtly wrong, such as labeling a derived variable as collected or mapping a follow-up assessment date to a screening variable. Because the reviewer does not know which three rows hold subtle errors, trusting the batch requires checking the source column, target SDTMIG variable, origin, and written rationale on every single row. If the reviewer override rate climbs or verification minutes exceed manual authoring time, the tool is creating friction while looking fast.</p>

<p>Two architectural choices tilt that equation back toward the reviewer:</p>

<ul>
  <li>Keep the output surface narrow. Asking a suggester to propose only the target variable name and Define-XML origin produces a small, auditable diff. Asking it to generate transformation scripts, Define-XML metadata, and test cases in a single pass multiplies what a reviewer has to untangle whenever one early assumption is wrong.</li>
  <li>Offload mechanical verification to deterministic checks. When a schema validator, controlled terminology check, or CDISC CORE rule verifies structural syntax and codelist membership automatically, the human reviewer can focus on clinical intent and protocol edge cases.</li>
</ul>

<h2>Walking a synthetic CRF-to-SDTM row through all seven steps</h2>

<p>To make this concrete without running live model calls in production, the <a href="/clinical/ai-governance#context-of-use-template">clinical AI governance page</a> walks one static, recorded mapping suggestion from the synthetic DEMO-301 study through all seven steps, paired with deterministic checks that execute at build time. The source column is the adverse event causality field (AE.AEREL). The recorded suggestion proposes mapping it to SDTM AE.AEREL with a Define-XML origin of Derived, accompanied by the rationale that the collected relationship maps to standardized causality.</p>

<p>Tracing that single row through the template highlights exactly what automated gating catches and what remains human judgment:</p>

<ul>
  <li>For steps one and two (question of interest and context of use), the suggester is limited strictly to proposing a target SDTM variable and its Define-XML origin. All actual SDTM derivations and Define-XML assembly remain deterministic, and a human reviewer must accept or reject each row.</li>
  <li>For step three (model risk), the task lands in the moderate risk tier. A misclassified origin corrupts lineage reporting in Define-XML, while deterministic pipeline checks and mandatory human sign-off sit between the proposal and the study package.</li>
  <li>For steps four and five (credibility plan and execution), two objective automated checks are fixed in advance: the proposed origin must agree with the deterministic pipeline's own Define-XML origin for AE.AEREL, and the recorded CDISC CORE conformance run must match the current build's cryptographic input digest so nobody evaluates against stale validation output.</li>
  <li>For steps six and seven (results and adequacy decision), matching both the pipeline origin and the fresh CORE input fingerprint moves the step to adequate with review, requiring named sign-off on each accepted mapping. Any origin mismatch or stale validation digest halts acceptance until resolved.</li>
</ul>

<h3>What the deterministic checks cannot decide</h3>

<p>Even when both automated checks pass, they prove only internal consistency with the existing pipeline and freshness of the conformance run. They cannot determine whether Derived is truly the right origin for a real protocol where an investigator selects a standardized causality category directly on the case report form page. In an actual clinical trial, distinguishing Collected from Derived depends on reading the protocol, inspecting the exact CRF layout, and judging whether the rationale accurately describes how the value entered the database. That decision stays with a qualified clinical data manager, with manual mapping as the immediate fallback whenever a proposal is uncertain or rejected.</p>

<h2>Practical criteria for judging clinical suggestion demos</h2>

<p>Evaluating tools through a written context of use changes how every product pitch reads. A system that emits narrow, inspectable proposals alongside deterministic checks and explicit human sign-off can be piloted cleanly with a clear stop rule: if reviewer correction time exceeds the manual baseline or subtle origin errors slip past review, stop and redesign the workflow. A system that leads with an ungrounded accuracy percentage without stating its risk tier, deterministic guardrails, or verification time is asking your team to absorb an unmeasured audit cost.</p>

<p>You can inspect the full seven-step template, risk tier matrix, and live synthetic DEMO-301 example on the <a href="/clinical/ai-governance#context-of-use-template">Clinical AI Governance</a> page, or trace the underlying synthetic datasets in <a href="/study-data">Study Data Pipeline</a> and <a href="/crf">CRF Builder</a>. For related clinical engineering notes, read <a href="/blog/ai-in-clinical-data-management-show-me-the-source">AI in Clinical Data Management: Source Traceability and Practical Boundaries</a>, <a href="/blog/the-engine-checks-the-standard-not-the-study">The Engine Checks the Standard, Not the Study</a>, and <a href="/blog/stage-7-sdtm-adam-define-xml-traceability-ai-boundaries">Stage 7 SDTM, ADaM, and Define-XML Traceability Boundaries</a>.</p>
`.trim(),
};
