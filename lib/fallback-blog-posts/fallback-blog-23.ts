import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-23",
  slug: "validating-a-clinical-suggestion-tool-by-context-of-use",
  title: "Validating a clinical suggestion tool by context of use",
  dek: "Why I judge a clinical mapping suggester against a stated context of use before looking at an accuracy score, how review speed trades off against verification cost, and what happens on a synthetic CRF-to-SDTM example.",
  pillar: "clinical-data-engineering",
  tags: "clinical-data-engineering, ai-governance, context-of-use, sdtm, crf, cdisc, define-xml",
  published: true,
  reading_time_minutes: 5,
  hero_image_url: null,
  created_at: new Date("2026-12-16T17:00:00.000Z"),
  updated_at: new Date("2026-12-16T17:00:00.000Z"),
  body: `
<p>This post uses synthetic data. It makes no compliance claim about this site or any tool.</p>
<p>When someone shows me a tool that suggests mappings from case report forms to SDTM variables, the first number on the slide is almost always an accuracy percentage. Eighty-eight percent correct on a benchmark. Ninety-two percent top-one match. I used to start with that number too. Now I skip past it and ask a quieter question first: what exact decision is this suggestion allowed to inform, and what checks stand between the suggestion and the study dataset?</p>
<p>That is the decision I settled on while building the governance pages on this site. Before anyone quotes an accuracy score for a clinical suggestion tool, write down its context of use. Until the boundary is written down, a percentage has nothing to measure itself against.</p>

<h2>The decision: context of use before accuracy</h2>
<p>An accuracy score averages over errors that have very different consequences. A suggestion tool that proposes plain-language help text for a CRF field can be wrong ten percent of the time and cost a few minutes of editing. The same error rate on an SDTM variable origin or a seriousness flag carries a different bill, because a wrong origin misdescribes how the data was produced in Define-XML and a missed seriousness flag affects safety review.</p>
<p>Judging the tool by its context of use reverses the usual order of work. Instead of testing a model on a grab bag of columns and hoping the score looks good enough, you bound what the tool produces, what inputs it may read, what deterministic checks run beside it, and who signs off on each accepted proposal. Only then do you pick a reference set and a pass threshold.</p>
<p>The <a href="/clinical/ai-governance#context-of-use-template">context-of-use template</a> (<code>COU_TEMPLATE</code> on the clinical AI governance page) puts that order into seven steps, following the sequence of the January 2025 FDA draft guidance (docket FDA-2024-D-4689):</p>
<ol>
  <li>Define the question of interest: state the task the output feeds, who acts on it, and what happens today without the suggestion step.</li>
  <li>Define the context of use: bound what the tool outputs, which inputs it reads, what it must not see, and what deterministic checks sit beside it.</li>
  <li>Assess the model risk: rate model influence and decision consequence as low, medium or high, then read off the risk tier.</li>
  <li>Plan the credibility assessment: name the reference set, the acceptance threshold and how test data stays separate from tuning data before running any test.</li>
  <li>Run the plan: record the model, prompt and configuration versions, the date, where the raw results live, and who ran or witnessed the test.</li>
  <li>Document results and deviations: report performance against each threshold, note any departure from the plan, and assign owners to open issues.</li>
  <li>Decide whether the model is adequate for the context of use: accept, accept with restrictions, or reject the step for that stated use, with a named sign-off.</li>
</ol>
<p>If the prompt, model, input schema or intended use changes after sign-off, the template reopens at step 2. A tool that was adequate for proposing draft labels does not automatically qualify to write derivations.</p>

<h2>The trade-off: review speed against verification cost</h2>
<p>A suggestion tool saves typing time. It also creates reading and checking time, and those two clocks do not run at the same speed.</p>
<p>Checking a wrong suggestion that looks plausible is slower than writing a simple mapping from scratch. Suppose a suggester maps 60 CRF columns in ten seconds. Fifty-four are right, three are obviously wrong, and three are subtly wrong, such as marking a derived variable as collected or pointing a follow-up date at a screening variable. The reviewer cannot know in advance which three belong in the third pile. To trust the batch, the reviewer has to inspect the source column, the target SDTMIG variable, the origin and the rationale for every row.</p>
<p>Faster drafting helps only when the cost of verifying each suggestion stays lower than doing the step by hand. Two design choices shift that balance in the reviewer's favor:</p>
<ul>
  <li>Narrow the output. Asking a suggester to propose only the target variable and origin keeps the review surface small. Asking it to generate the transformation code, the Define-XML metadata and the test cases in one pass multiplies what the reviewer has to untangle when one assumption is off.</li>
  <li>Pair every suggestion with a deterministic check. If a linter, a schema build or CDISC CORE can test a claim mechanically, the human reviewer spends time on clinical meaning and edge cases instead of syntax and codelist spelling.</li>
</ul>
<p>Even with both safeguards, I count the rejected suggestions and the minutes spent checking them. If the reviewer override rate climbs, the tool is adding work while looking busy.</p>

<h2>The result on a synthetic CRF-to-SDTM example</h2>
<p>On the <a href="/clinical/ai-governance#context-of-use-template">clinical AI governance page</a>, the worked example takes one recorded mapping suggestion from the synthetic <code>DEMO-301</code> study through all seven steps of <code>COU_TEMPLATE</code>. There is no live model call on the site: the suggestion sits in a committed static fixture, and the deterministic checks run when the page is built.</p>
<p>The raw collected column is <code>AE.AEREL</code>, the adverse event causality field. The recorded suggestion proposes mapping <code>AE.AEREL</code> to SDTM <code>AE.AEREL</code> with origin <code>Derived</code>, accompanied by the rationale "Collected relationship maps to standardized causality in AE.AEREL."</p>
<p>Walking that single row through the template shows what context-of-use gating catches and what it leaves to a person:</p>
<ul>
  <li>Question of interest and context of use (steps 1 and 2): the suggester proposes only the target SDTM variable and its Define-XML origin. The SDTM derivation and Define-XML build remain deterministic, and a human reviewer accepts or rejects each proposal.</li>
  <li>Model risk (step 3): moderate tier. A wrong origin misdescribes <code>AE.AEREL</code> in Define-XML, while deterministic checks and the reviewer stand in the path before anything merges.</li>
  <li>Credibility plan and run (steps 4 and 5): the plan sets two objective checks before looking at the output. First, the suggested origin must match the pipeline's own Define-XML origin for <code>AE.AEREL</code>. Second, the recorded CDISC CORE run must match the current build's SDTM and Define-XML input digest so no one relies on stale results.</li>
  <li>Results, deviations and adequacy (steps 6 and 7): on <code>DEMO-301</code>, the pipeline's Define-XML origin for <code>AE.AEREL</code> is compared directly against the suggested origin <code>Derived</code>, and the CORE freshness check verifies the input SHA-256 fingerprint. When both match, the step lands at "adequate with review", meaning a named reviewer still signs off on each accepted row. If the origin differs or the CORE digest is stale, the decision stays open until someone resolves the mismatch.</li>
</ul>
<p>Those deterministic checks verify internal agreement with the pipeline and confirm that the CORE run matches the current package. They do not decide whether <code>Derived</code> is the right origin for a real protocol where an investigator picks a standardized causality value directly on the CRF page. In a real study, that distinction depends on the protocol and the CRF design, and a human reviewer still has to read the rationale and decide whether "Collected relationship maps to standardized causality" describes a direct collection or a derivation.</p>

<h2>What I keep from this exercise</h2>
<p>Writing the boundary down before testing changes how I read every demo of clinical AI. A tool that produces a narrow, inspectable proposal beside deterministic checks is easy to evaluate against a seven-step template. A tool that produces an ungrounded score without saying what decision it feeds, what checks catch its mistakes, or how long review takes is asking the team to absorb the verification cost without measuring it.</p>
<p>If you want to inspect the full seven-step template, the three risk tiers and the live synthetic <code>DEMO-301</code> worked example, they are on <a href="/clinical/ai-governance#context-of-use-template">/clinical/ai-governance</a>.</p>
`.trim(),
};
