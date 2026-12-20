import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-18",
  slug: "an-export-is-a-claim-until-the-schema-agrees",
  title: "An Export Is a Claim Until the Official Schema Agrees",
  dek: "Every form CRF Studio exported failed CDISC's own ODM schema, and nothing on the site had noticed. Here is what turned up when I checked the exports against the standards' own tools.",
  pillar: "clinical-data-engineering",
  tags: "cdisc, odm, usdm, ars, controlled-terminology, conformance, ci",
  published: true,
  reading_time_minutes: 7,
  hero_image_url: null,
  created_at: new Date("2026-10-27T14:00:00.000Z"),
  updated_at: new Date("2026-10-27T14:00:00.000Z"),
  body: `
<h2>Shaped like the standard</h2>
<p><a href="/crf">CRF Studio</a> builds case report forms and exports them as CDISC ODM XML, the format EDC systems use to exchange study metadata. It also exports a USDM study design. The <a href="/study-data">study data pipeline</a> writes an ARS reporting event that describes its analysis results. All of those files looked right. The element names matched the specifications, the structure was plausible, and our own importer read every file back without complaint.</p>
<p>Then I checked every preset's ODM export against the official XSD that CDISC publishes. Every one failed, for four reasons:</p>
<ul>
  <li>Item definitions carried a <code>CodeListOID</code> attribute where the schema expects a <code>CodeListRef</code> child element.</li>
  <li>An annotated-CRF element sat inside the item definition, where the schema does not allow it.</li>
  <li>NCI codes were written as an attribute that neither ODM nor Define-XML defines.</li>
  <li>The design audit trail was written as ODM elements that do not exist.</li>
</ul>
<p>Nothing had caught these because the only reader of the files was our own importer, written alongside the exporter. A round trip proves the two halves agree with each other. It says nothing about the standard.</p>

<h2>Use the schema the authors publish</h2>
<p>Each fix was small (#3039). The audit trail moved into a CRF Studio namespace in ODM's extension slot, which is how Define-XML extends ODM, with its own small extension schema. The importer still reads files saved before the change. The test matters most: every preset is now checked against the vendored official XSD on every run, so the next drift fails CI instead of somebody's import.</p>
<p>The ARS reporting event got the same treatment (#3045). Checked against the official ARS JSON schema, it failed in five ways. Lineage fields sat on classes that do not define them. Some analyses had no purpose. Nested where clauses had no level or order. Two file types were outside ARS's enumeration. Results carried ids ARS has no place for. The lineage was worth keeping, so it moved to its own file beside the ARS file, and a test proves the two files together rebuild the whole event. The schema test runs over the default study, two other seeds and all sixteen messy-data scenarios.</p>

<h2>Codes that looked right</h2>
<p>In controlled terminology, plausible and wrong are hard to tell apart, because a C-code is a letter and some digits. I swept the 213 NCI codes cited in the site's code against the published NCI EVS release of CDISC terminology (#3050). Some were wrong in ways nobody would catch by eye:</p>
<ul>
  <li>The USDM screening and follow-up epochs used general NCI Thesaurus concepts instead of the DDF epoch type terms.</li>
  <li>The code given for the NYHA class codelist belonged to a different codelist, and the PHQ-9 codelist code belonged to another questionnaire.</li>
  <li>One concept that exists only in the NCI Thesaurus was filed under the CDISC code system.</li>
</ul>
<p>The gate is a script that reads the hash-pinned EVS exports and writes a subset of only the codes the repository cites: 34 codelists and 186 concepts. A test fails if a cited code is not published, if the subset holds a code nothing cites, or if a CRF Studio term is not a term of its own codelist. EVS answers a request for a missing archive with an HTML page instead of an error, so the script also refuses HTML.</p>

<h2>Then the rules engine</h2>
<p>A schema checks shape. CDISC CORE, the open-source conformance engine CDISC publishes, checks rules on top of it. <a href="/blog/the-engine-checks-the-standard-not-the-study">An earlier post</a> covered running CORE over the study data pipeline. On 27 October we ran its USDM rules over every CRF Studio preset's export as well (#3055). It reported 103 findings, which came down to 19 explanations.</p>
<p>Three of the nineteen were CORE's own mistakes: a rule that flags next and previous chains that are correct, one that reports a study's only title twice, and one that reports governance dates the export does not contain. Those are recorded as engine limitations, each with its reason. Changing the export to silence them would have made it worse. The other sixteen were real export defects, among them missing eligibility criteria and five of the six presets with no arms, epochs or cells.</p>
<p>A follow-up fixed the ones the export code caused (#3061). The sponsor is now named as a study role. Every visit falls in an epoch, an unscheduled one in the epoch of the visit before it. The timeline orders visits the same way the visits order themselves. A one-arm design is labelled single group instead of parallel. That removed seven of the sixteen allowlist entries and narrowed two more. What remains is content CRF Studio does not hold yet, such as eligibility and endpoints, and the allowlist names each gap.</p>

<h2>Check the checker too</h2>
<p>I would point to the three misfires when someone asks how to evaluate a tool, from a vendor or from your own team. An outside reference helps only if you read what it says and are willing to disagree with it in writing. A suppressed finding needs a reason a reviewer can read. A finding you cannot explain needs a fix.</p>
<p>What I would take to any team that exports a standard:</p>
<ul>
  <li>Get the official schema and run it in CI. A round trip through your own importer only proves you agree with yourself.</li>
  <li>Pin every reference: the schema, the terminology release, the engine version. A result can be reproduced only with its inputs.</li>
  <li>Check terminology codes against the published release instead of a list someone typed once.</li>
  <li>Treat the reference engine as a second opinion to evaluate. Record its false positives with reasons, and fix everything else.</li>
</ul>
<p>CDISC CORE and these schemas are CDISC's. Using them here does not imply CDISC endorsement.</p>
`.trim(),
};
