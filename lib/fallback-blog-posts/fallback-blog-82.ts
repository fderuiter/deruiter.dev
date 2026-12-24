import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-82",
  slug: "ai-blinding-firewalls-for-dsmb-and-isc-interim-cuts",
  title:
    "Blinding firewalls and bounded AI boundaries for DSMB and ISC interim cuts",
  dek: "Why tenant isolation, SHA-256 snapshot checks, and automated small-cell leakage scans must guard open and closed Data Monitoring Committee packages before any read-only language model touches interim trial data.",
  pillar: "clinical-data-engineering",
  tags: "clinical-data-engineering, clinical-operations, biostatistics, dsmb, dmc, blinding-firewall, interim-analysis, ich-e6, ich-e9, ai-governance",
  published: true,
  reading_time_minutes: 15,
  hero_image_url: null,
  created_at: new Date("2026-12-23T23:00:00.000Z"),
  updated_at: new Date("2026-12-23T23:00:00.000Z"),
  body: `
<p>All trial names, sites, personnel roles, and interim data cuts in this article, including synthetic Phase 3 cardiovascular outcome trial <code>SYN-CARD-402</code> and Site <code>208</code>, are fictional. This article makes no compliance claims about this site or any software tool, and the shadow-mode pilot specified near the end is an unexecuted proposal with no reported results.</p>
<p>Across earlier posts in this clinical AI series, we have examined blinding boundaries only from the edges. <a href="/blog/ai-etmf-classification-and-qc-boundaries-in-clinical-trials">Separating deterministic filing gates from AI indexing in clinical trial eTMF workflows</a> touched on Data Monitoring Committee (DMC, also called a Data and Safety Monitoring Board or DSMB) records briefly as restricted Zone 05 files that must stay out of sponsor-visible folders. <a href="/blog/ai-for-econsent-and-icf-versioning-in-clinical-trials">Deterministic gates and bounded AI drafting in clinical trial eConsent and ICF versioning</a> kept probabilistic tools away from active-subject dosing and consent gating. Neither post addressed the single highest-stakes confidentiality boundary in a randomized clinical trial: the firewall separating blinded sponsor operations from unblinded interim comparative analyses prepared by an Independent Statistical Center (ISC) for a DMC.</p>
<p>Every interim data cut puts real operational pressure on both sides of that wall. On the sponsor side, clinical operations and data management teams scramble to clean open queries, reconcile serious adverse events, and assemble pooled open-session recruitment and retention summaries ahead of a scheduled DMC meeting. On the ISC side, independent statistical programmers ingest locked interim snapshots, merge treatment-assignment codes from the interactive response technology (IRT) system, generate unblinded tables, listings, and figures (TLFs), and verify that the closed-session narrative matches every table cell before the committee convenes. Because both groups face tight deadlines and repetitive drafting work, teams increasingly ask whether a language model can summarize open-session operational metrics or cross-check closed-session narrative numbers against locked TLF outputs.</p>
<p>My engineering thesis for DMC and ISC interim workflows is simple. Enforce every blinding boundary, role-based access control (RBAC) policy, tenant isolation wall, snapshot UTC timestamp and SHA-256 checksum check, and pre-release leakage scan in deterministic code with zero language-model involvement. Confine any AI drafting or numeric cross-checking to a strictly read-only, tenant-isolated, zero-retention helper behind an off-by-default flag (<code>ENABLE_DMC_AI_ASSIST=false</code>) that never crosses between open and closed environments and writes only to an <code>UNVERIFIED_DRAFT</code> staging queue. Keep every interim package release, statistical interpretation, DMC recommendation, and blinding-breach assessment exclusively with authenticated human roles inside controlled archives.</p>

<h2>Separating regulatory authorities by status, jurisdiction, and scope</h2>
<p>SOPs for Data Monitoring Committees run into trouble when teams lump current final guidance, pending draft guidance, international harmonized guidelines, and internal engineering controls into one flat list. Separating each primary source by legal status, jurisdiction, and operational scope clarifies what regulators currently expect, what is still proposed, and what is an engineering design decision:</p>
<ul>
  <li>US FDA March 2006 Final Guidance (<a href="https://www.fda.gov/regulatory-information/search-fda-guidance-documents/establishment-and-operation-clinical-trial-data-monitoring-committees">Establishment and Operation of Clinical Trial Data Monitoring Committees</a>, <a href="https://www.fda.gov/media/75398/download">PDF</a>, nonbinding final guidance, US jurisdiction across CBER, CDER, and CDRH): This remains the current final FDA guidance while the newer draft awaits finalization. It states that unblinded interim comparative data should generally stay restricted to DMC members and the statisticians preparing and presenting interim analyses, backed by written confidentiality procedures in the DMC charter. It describes the standard split between an open session covering pooled operational conduct with sponsor attendance and a closed session restricted to DMC members and the presenting interim statistician, with closed minutes withheld until trial completion. It also warns that sponsor exposure to unblinded interim comparative data introduces unmeasurable bias, and notes that trial integrity is best protected when statisticians preparing unblinded DMC packages are external to the sponsor and uninvolved in ongoing study design decisions.</li>
  <li>US FDA February 2024 Draft Guidance (<a href="https://www.fda.gov/regulatory-information/search-fda-guidance-documents/use-data-monitoring-committees-clinical-trials">Use of Data Monitoring Committees in Clinical Trials</a>, <a href="https://www.fda.gov/media/176107/download">PDF</a>, explicitly marked Draft and Not for Implementation, US jurisdiction across CDER, CBER, and CDRH): Slated to supersede the March 2006 guidance once finalized, this draft is not yet in force for implementation. It sharpens the organizational boundary by distinguishing the independent statistician or independent statistical group presenting closed-session analyses from the voting DMC statistician. It specifies that the written DMC charter should be finalized before interim analyses begin and should detail session attendance, report storage, transmission security, and confidentiality strategies. It also describes separate open and closed minutes and two-part interim reports pairing an aggregate open section on trial conduct with a restricted closed section for comparative outcome data.</li>
  <li>Harmonized international Good Clinical Practice and statistical principles (<a href="https://www.fda.gov/regulatory-information/search-fda-guidance-documents/e6r3-good-clinical-practice-gcp">ICH E6 Good Clinical Practice</a>, <a href="https://www.fda.gov/media/184746/download">PDF</a>, and <a href="https://www.fda.gov/regulatory-information/search-fda-guidance-documents/e9-statistical-principles-clinical-trials">ICH E9 Statistical Principles for Clinical Trials</a>, <a href="https://www.fda.gov/media/71336/download">PDF</a>, adopted as nonbinding US FDA final guidance across CDER and CBER): ICH E6 covers documented prior agreements when sponsors establish an independent DMC, requires blinding safeguards during data processing, expects documented quality control (QC) of statistical programming prepared for DMC review, and expects role-based computerized system access controls aligned with blinding arrangements. ICH E9 explains that blinding limits conscious and unconscious bias, requires interim analyses to be prespecified before breaking the blind, and expects written independent DMC operating procedures that strictly control any dissemination of interim results within the sponsor organization.</li>
  <li>Author engineering recommendations: The five-part workflow boundary across sponsor open sessions and ISC closed sessions, the deterministic pre-release leakage scanner (schema, column-name, regex, and small-cell checks), the <code>UNVERIFIED_DRAFT</code> staging pattern behind <code>ENABLE_DMC_AI_ASSIST=false</code>, the pre-release firewall checklist, the open-versus-closed decision table, and the unexecuted shadow-mode pilot protocol in this article are practical engineering recommendations built to uphold those primary sources without delegating blinding integrity to a probabilistic model.</li>
</ul>
<p>Keeping those four tiers distinct matters during charter drafting and QA audits. Separating open and closed sessions, restricting unblinded comparative data to the DMC and independent statistical group, enforcing role-based access controls, and validating statistical programming QC come straight from FDA guidance and harmonized ICH expectations. Choosing whether to run a read-only, zero-retention language model on pooled operational summaries or inside an air-gapped ISC enclave is an optional engineering decision that must never weaken those primary boundaries.</p>

<h2>Five-part workflow boundary across open and closed interim sessions</h2>
<p>Most AI governance failures around interim analyses happen because teams share a single enterprise chat workspace, document storage bucket, or prompt-logging pipeline across blinded sponsor staff and unblinded statistical support. A workable blinding firewall splits the interim workflow into five explicit layers and mirrors those five layers across two physically or cryptographically isolated environments: the blinded sponsor open-session workspace and the firewalled ISC closed-session enclave.</p>

<table>
  <thead>
    <tr>
      <th>Workflow layer</th>
      <th>Sponsor open-session workspace (blinded, pooled only)</th>
      <th>Firewalled ISC closed-session enclave (unblinded, comparative)</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>1. Locked inputs</td>
      <td>Timestamped blinded EDC extract, pooled enrollment and retention counts, site-level query aging, protocol deviation logs, and pooled baseline demographics with zero treatment-arm variables or randomization keys.</td>
      <td>Locked interim EDC snapshot transferred via one-way checksummed drop, independent IRT randomization schedule, treatment-arm decoding table, and locked prespecified Interim Analysis Plan (IAP) shells.</td>
    </tr>
    <tr>
      <td>2. Deterministic non-AI baseline controls</td>
      <td>Sponsor RBAC scoping, SHA-256 snapshot manifest verification, automated schema and column-name allowlisting, treatment-code regex scan, and small-cell suppression check before any pooled file enters drafting.</td>
      <td>Separate ISC cloud tenant and identity provider, hardware or network egress block preventing outbound traffic to sponsor domains, SHA-256 transfer verification, independent double programming of closed TLFs, and deterministic table-to-shell parity checks.</td>
    </tr>
    <tr>
      <td>3. Scoped AI drafting and numeric cross-checking (<code>ENABLE_DMC_AI_ASSIST=false</code>)</td>
      <td>Read-only, zero-retention model inside the sponsor tenant drafts pooled operational narrative summaries (accrual pace, query backlog, site activation status) into <code>UNVERIFIED_DRAFT</code> with citations to pooled source tables. Holds zero access to IRT keys or ISC storage.</td>
      <td>Optional isolated, zero-retention model hosted strictly inside the ISC enclave cross-checks human-drafted closed narrative sentences against locked closed TLF tables, flagging arithmetic or label mismatches in <code>UNVERIFIED_DRAFT</code>. Zero external API calls, zero prompt logging outside ISC, and zero sponsor visibility.</td>
    </tr>
    <tr>
      <td>4. Human reviewer roles</td>
      <td>Sponsor clinical data manager, blinded biostatistician, and clinical operations lead verify pooled metrics, confirm zero arm-level leakage, and approve the open-session report and open minutes.</td>
      <td>Independent ISC lead biostatistician and independent QC programmer verify every closed TLF, narrative discrepancy flag, and charter-required safety or efficacy display before presenting to voting DMC members.</td>
    </tr>
    <tr>
      <td>5. Controlled archive locations</td>
      <td>Sponsor validated eTMF open-session folder (open-session report, pooled operational slides, open-session minutes, and deterministic leakage-scan certificates).</td>
      <td>Restricted ISC archive and firewalled DMC portal (closed-session reports, unblinded TLFs, closed minutes, and unblinded DMC correspondence), sealed from sponsor eTMF ingestion until formal trial completion and unblinding.</td>
    </tr>
  </tbody>
</table>

<p>Look closely at the symmetry and the hard wall between those two columns. Neither side depends on prompt instructions telling a model to "ignore treatment codes" or "stay blinded." Language models are poor security boundaries because a single shared retrieval index, cache, telemetry sink, or chat history can leak unblinded tokens across user sessions. Just as <a href="/study-data">Study Data Pipeline (/study-data)</a> and <a href="/crf">Case Report Form Studio (/crf)</a> keep deterministic metadata validation strictly separate from downstream presentation, a DMC firewall enforces blinding through infrastructure isolation and deterministic gates before any model runs.</p>

<h2>Hard deterministic controls that run without any language model</h2>
<p>Before an interim data cut ever touches an AI drafting assistant or even a manual slide deck, four deterministic control layers should execute automatically and fail closed whenever an anomaly appears:</p>
<ol>
  <li>RBAC and tenant isolation: Sponsor staff and ISC personnel must authenticate through separate identity boundaries with mutually exclusive role groups. The sponsor AI tenant must have zero network route, storage mount, or retrieval-augmented generation (RAG) index shared with the ISC enclave. Inside the ISC enclave, any optional language model must run in a dedicated zero-retention deployment with prompt telemetry, vendor training, and cross-session memory disabled at the infrastructure layer, and with network egress restricted to the enclave subnet.</li>
  <li>Snapshot UTC timestamp and SHA-256 checksum verification: Every interim data cut begins with an explicit cutoff timestamp in UTC (for example, <code>2026-11-15T23:59:59Z</code>) and a deterministic manifest listing every transferred file alongside its SHA-256 digest and row count. Both the sponsor open-session pipeline and the ISC closed-session pipeline verify the manifest hashes on ingestion. If a file hash changes mid-cut or a listing arrives without a matching manifest entry, the pipeline halts ingestion rather than mixing records from two different cutoffs.</li>
  <li>Automated schema, column-name, and regex leakage scans on open-session packages: Every CSV, SAS transport, Dataset-JSON, PDF, or Word artifact destined for the sponsor open-session workspace passes a deterministic pre-release scanner. First, a schema allowlist blocks any dataset containing restricted variable names or stems (such as <code>ARM</code>, <code>ARMCD</code>, <code>ACTARM</code>, <code>ACTARMCD</code>, <code>TRT01P</code>, <code>TRT01A</code>, <code>TRTP</code>, <code>TRTA</code>, <code>RANDNO</code>, <code>KITID</code>, or <code>BLINDCODE</code>). Second, a case-insensitive regex scanner inspects table headers, footnotes, file names, and extracted document text for treatment-arm labels, coded arm tokens (<code>Arm A</code>, <code>Arm B</code>, <code>Placebo</code>, <code>Active 20mg</code>, <code>Group 1 vs Group 2</code>), comparative p-values, hazard ratios, or closed-session watermarks (<code>CLOSED SESSION</code>, <code>CONFIDENTIAL DMC ONLY</code>).</li>
  <li>Small-cell and indirect-unblinding suppression checks: Removing treatment columns is not enough if a pooled table exposes rare events that let a sponsor physician infer treatment allocation. A deterministic small-cell scanner flags any site-level or subgroup breakdown where cell counts fall below a charter-defined threshold (commonly counts of 1 to 4 subjects in a site-by-event cross-tabulation) or where a pharmacodynamic lab marker known to shift uniquely on active drug appears at individual subject level in an open listing. Flagged tables are held for manual blinded biostatistician review and re-aggregation before release.</li>
</ol>
<p>Every one of these four controls is fast, repeatable, and auditable. None of them relies on probabilistic judgment, and every pass or fail emits a signed machine-readable scan receipt that attaches to the interim package record.</p>

<h2>Worked synthetic failure mode: misrouted closed safety listing</h2>
<p>Abstract firewall diagrams look neat until an urgent Friday afternoon interim cut collides with a human routing mistake. Walk through a synthetic Phase 3 cardiovascular outcome trial, <code>SYN-CARD-402</code>, comparing an investigational oral agent against matched placebo across 65 sites, including Site <code>208</code>. The trial is preparing for its second scheduled DMC meeting.</p>
<p>During a hectic afternoon before the open-session operational deck is due, a study operations coordinator receives an email attachment from a vendor liaison who inadvertently exported a draft ISC safety listing instead of the pooled open-session serious adverse event (SAE) reconciliation tracker. The file is named <code>SYN-CARD-402_Interim2_SAE_Summary_20261116.csv</code>, which looks innocuous at a glance. Inside, however, column 7 is <code>TRT01A</code> containing literal values <code>Investigational 40mg</code> and <code>Placebo</code>, and the footer note references a <code>CLOSED SESSION DRAFT</code> shell showing 3 events of acute pericarditis concentrated at Site <code>208</code>. Trying to save time summarizing open SAE reconciliation status for the sponsor open-session slides, the coordinator attempts to upload that CSV into the shared sponsor AI drafting assistant.</p>
<p>Without a deterministic pre-ingestion firewall, two bad things happen immediately. First, the coordinator and anyone who views the generated summary or shared workspace history are exposed to unblinded interim comparative safety data. Second, the unblinded file enters a sponsor-managed AI workspace whose prompt logs or cache may persist beyond the immediate session, turning a single misrouted file into a multi-system blinding incident.</p>
<p>With the deterministic pre-ingestion firewall standing in front of the sponsor AI assistant, the upload is intercepted before any bytes reach the model API, any prompt log, or any shared chat thread. Here is the exact machine-readable receipt emitted by the deterministic gate:</p>

<pre><code class="language-json">{
  "study_id": "SYN-CARD-402",
  "interim_cut_id": "IA-02",
  "expected_cut_utc": "2026-11-15T23:59:59Z",
  "workspace_boundary": "SPONSOR_OPEN_SESSION_BLINDED",
  "ai_assist_flag": "ENABLE_DMC_AI_ASSIST=false (pre-ingestion gate active)",
  "uploaded_file": "SYN-CARD-402_Interim2_SAE_Summary_20261116.csv",
  "sha256_digest": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  "deterministic_firewall_result": {
    "overall_status": "HALTED_AND_QUARANTINED",
    "model_api_invoked": false,
    "prompt_or_cache_written": false,
    "manifest_checksum_match": {
      "passed": false,
      "reason": "File digest not present in approved IA-02 sponsor open-session manifest."
    },
    "schema_column_gate": {
      "passed": false,
      "forbidden_columns_detected": ["TRT01A"],
      "severity": "CLASS_1_CRITICAL_BLINDING_RISK"
    },
    "regex_content_gate": {
      "passed": false,
      "matched_patterns": ["Placebo", "CLOSED SESSION DRAFT"],
      "severity": "CLASS_1_CRITICAL_BLINDING_RISK"
    },
    "small_cell_gate": {
      "passed": false,
      "flagged_cells": ["Site 208 | Acute Pericarditis | n=3 (below threshold 5)"],
      "severity": "CLASS_1_CRITICAL_BLINDING_RISK"
    }
  },
  "automated_actions": [
    "Blocked upload from sponsor AI assistant and deleted transient upload buffer.",
    "Moved encrypted payload to QA-only quarantine vault with access restricted to unblinded QA officer and ISC lead.",
    "Halted IA-02 open-session drafting queue pending verified manifest re-ingestion.",
    "Opened mandatory blinding-breach assessment ticket BB-SYN-CARD-402-004."
  ]
}</code></pre>

<p>Trace the four-step recovery sequence that follows the automated halt:</p>
<ol>
  <li>Automated detection and zero-model containment: Four independent deterministic checks fire in milliseconds (missing open-session manifest hash, forbidden column <code>TRT01A</code>, forbidden text tokens <code>Placebo</code> and <code>CLOSED SESSION DRAFT</code>, and small-cell count <code>n=3</code> at Site <code>208</code>). Because the gate runs upstream of the model endpoint, zero tokens reach the language model, zero prompt history is created, and the transient buffer is purged immediately.</li>
  <li>Package halt and quarantine: The sponsor open-session drafting queue is automatically frozen so no partial deck is circulated. The misrouted file is moved to a QA-only quarantine store accessible only to an unblinded QA investigator and the ISC lead, preventing the coordinator or study team from reopening it.</li>
  <li>Manual fallback for open-session preparation: Clinical data management and the blinded biostatistician switch immediately to the manual non-AI baseline. They pull the verified pooled open-session SAE summary directly from the checksummed IA-02 open manifest, confirm zero restricted columns or small cells by hand and by scanner receipt, and draft the open-session operational slides manually.</li>
  <li>QA blinding-breach assessment: Quality Assurance conducts a formal blinding-breach assessment under the DMC charter and study blinding plan. QA documents who received the misrouted email, whether the coordinator opened or read the CSV before upload, which IT systems touched the file, and whether any blinded sponsor decision-maker saw comparative data. QA records containment steps, retraining or vendor transfer-control CAPAs, and the final breach determination in the controlled QA deviation log, and notifies the DMC chair if charter thresholds are met.</li>
</ol>
<p>Notice why this failure mode is so instructive. The language model was never asked to behave maliciously, and the coordinator was not trying to peek at the blind. A routine file-routing slip under deadline pressure is all it takes. Only a deterministic pre-ingestion firewall can stop that slip before it contaminates an AI workspace.</p>

<h2>Actionable pre-release leakage firewall checklist</h2>
<p>Before any interim open-session artifact enters sponsor review or any closed-session artifact is released to DMC members, clinical data management, ISC biostatistics, and QA teams should verify eight concrete controls:</p>
<ol>
  <li>Charter and firewall alignment before first cut: Confirm the written DMC charter is executed before the first interim data cut and explicitly specifies open versus closed membership, ISC independence from sponsor design decisions, approved file-transfer channels, and whether any AI tool is permitted inside either boundary.</li>
  <li>Separate identity and tenant isolation: Confirm sponsor users and ISC users operate in separate cloud tenants and RBAC groups with zero shared object storage, zero shared vector or RAG indexes, and zero shared AI prompt logs.</li>
  <li>Snapshot cutoff UTC timestamp and SHA-256 manifest lock: Confirm every interim extract carries a locked cutoff timestamp in UTC and a verified SHA-256 manifest matching row counts and file hashes across sender and receiver.</li>
  <li>Forbidden column and schema allowlist check on open packages: Confirm every open-session dataset passes an automated schema allowlist rejecting treatment-arm variables, randomization numbers, kit IDs, and unblinded coding columns.</li>
  <li>Regex and watermark scan across all open text and tables: Confirm extracted text from open-session CSVs, PDFs, slides, and Word drafts contains zero treatment labels, coded arm pairings, comparative test statistics, or closed-session watermarks.</li>
  <li>Small-cell and indirect-unblinding review: Confirm site-by-event tables suppress or pool cell counts below the charter threshold and exclude unblinded pharmacodynamic markers that reveal treatment assignment indirectly.</li>
  <li>Zero-retention, read-only AI enforcement: Confirm <code>ENABLE_DMC_AI_ASSIST</code> defaults to <code>false</code>, confirm any enabled drafting or numeric cross-check model runs with zero vendor data retention and zero write permissions to final folders, and confirm every AI output is labeled <code>UNVERIFIED_DRAFT</code>.</li>
  <li>Segregated controlled archival: Confirm open-session reports, open minutes, and leakage-scan receipts file to the sponsor eTMF open folder, while closed-session reports, unblinded TLFs, and closed minutes remain sealed in the restricted ISC and DMC archive until trial completion.</li>
</ol>

<h2>Open-versus-closed interim artifact decision table</h2>
<p>Teams often ask which interim artifacts can safely use deterministic automation, where bounded read-only AI can assist, and which artifacts must stay completely off-limits to any model. This decision table maps each core DMC artifact to its deterministic check, allowed AI role, human approver, and controlled archive location:</p>

<table>
  <thead>
    <tr>
      <th>Interim artifact</th>
      <th>Session boundary</th>
      <th>Mandatory deterministic check</th>
      <th>Allowed AI role (<code>ENABLE_DMC_AI_ASSIST=false</code>)</th>
      <th>Human approver</th>
      <th>Controlled archive location</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Pooled enrollment, retention, and query-aging summary</td>
      <td>Open (sponsor and DMC)</td>
      <td>SHA-256 manifest match, schema allowlist, regex scan, and small-cell check confirming zero arm stratification.</td>
      <td>Read-only, zero-retention draft of pooled operational narrative in <code>UNVERIFIED_DRAFT</code> inside sponsor tenant.</td>
      <td>Sponsor clinical data manager and blinded biostatistician.</td>
      <td>Sponsor validated eTMF open-session DMC folder.</td>
    </tr>
    <tr>
      <td>Open-session protocol deviation and data-cleaning slides</td>
      <td>Open (sponsor and DMC)</td>
      <td>Text-layer regex scan for treatment codes or closed watermarks plus small-cell check on site-level event counts.</td>
      <td>Read-only narrative clustering of pooled operational bottlenecks in <code>UNVERIFIED_DRAFT</code>, with zero access to IRT or ISC data.</td>
      <td>Sponsor clinical operations lead and blinded medical monitor.</td>
      <td>Sponsor validated eTMF open-session DMC folder.</td>
    </tr>
    <tr>
      <td>Open-session DMC meeting minutes</td>
      <td>Open (sponsor and DMC)</td>
      <td>Document-level regex scan confirming zero closed-session comparative figures or unblinded discussion notes leaked into open text.</td>
      <td>Optional read-only formatting and action-item extraction from approved open transcript inside sponsor tenant.</td>
      <td>DMC chair and sponsor representative (for open-session factual accuracy).</td>
      <td>Sponsor validated eTMF open-session DMC folder and DMC portal.</td>
    </tr>
    <tr>
      <td>Randomization schedule and IRT treatment-arm decoding table</td>
      <td>Closed (ISC only)</td>
      <td>Separate ISC RBAC and tenant isolation, encrypted one-way transfer, and SHA-256 hash verification.</td>
      <td>None. Zero language-model access under any circumstance.</td>
      <td>Unblinded IRT administrator and independent ISC lead statistician.</td>
      <td>Restricted ISC vault (sealed from sponsor until final unblinding).</td>
    </tr>
    <tr>
      <td>Unblinded closed-session TLF package (safety and efficacy)</td>
      <td>Closed (ISC and voting DMC)</td>
      <td>Independent double programming, deterministic table-to-shell parity check, and SHA-256 package manifest.</td>
      <td>None for statistical computation or table generation.</td>
      <td>Independent ISC QC programmer and independent ISC lead biostatistician.</td>
      <td>Restricted ISC archive and firewalled DMC portal.</td>
    </tr>
    <tr>
      <td>Closed-session executive narrative and table cross-check</td>
      <td>Closed (ISC and voting DMC)</td>
      <td>Enclave network egress block, zero-retention deployment verification, and locked TLF hash binding.</td>
      <td>Optional enclave-only, zero-retention numeric cross-check flagging narrative-to-TLF mismatches in <code>UNVERIFIED_DRAFT</code>.</td>
      <td>Independent ISC lead biostatistician.</td>
      <td>Restricted ISC archive and firewalled DMC portal (withheld from sponsor until trial completion).</td>
    </tr>
    <tr>
      <td>Closed-session minutes and formal DMC recommendation letter</td>
      <td>Closed (voting DMC, with recommendation summary only to sponsor)</td>
      <td>Deterministic outbound filter on sponsor recommendation letter confirming it states only the charter-allowed action (continue, modify, or stop) with zero comparative data.</td>
      <td>None. Voting deliberation, closed minutes, and formal recommendations remain strictly human-authored.</td>
      <td>Voting DMC chair (with voting DMC members).</td>
      <td>Closed minutes in restricted DMC/ISC archive, and blinded recommendation letter in sponsor eTMF.</td>
    </tr>
  </tbody>
</table>

<h2>Unexecuted shadow-mode pilot protocol</h2>
<p>No clinical organization should turn on AI-assisted drafting or numeric cross-checking for a live interim data cut without first running a controlled offline evaluation. The shadow-mode pilot protocol below is an unexecuted proposal. It has not been run on any live or historical study here, and no accuracy, latency, or time-savings figures are claimed.</p>
<p>To protect ongoing trials completely, the pilot restricts its test corpus to two safe dataset classes: blinded pooled open-session operational summaries and historical trials that have already completed database lock, formal unblinding, and regulatory archival. Live ongoing studies remain strictly on the manual baseline throughout the pilot.</p>

<table>
  <thead>
    <tr>
      <th>Pilot element</th>
      <th>Proposed shadow-mode specification (unexecuted)</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Dataset scope and environment</td>
      <td>Evaluate across at least 6 blinded pooled open-session operational packages and 6 historical, already-unblinded interim TLF and narrative packages replayed inside a mirrored ISC sandbox enclave. Seed at least 2 deliberate synthetic blinding-leakage files (such as a misrouted CSV with <code>TRT01A</code> and a small-cell count below threshold) to test deterministic firewall interception.</td>
    </tr>
    <tr>
      <td>Human-only comparator</td>
      <td>Measure every pilot run against the existing human-only baseline: manual sponsor open-session drafting by clinical data management and blinded biostatistics, and manual ISC closed-session narrative verification by the independent statistician and QC programmer. Record total end-to-end preparation plus human verification time for both arms.</td>
    </tr>
    <tr>
      <td>Class 1 error (critical blinding violation)</td>
      <td>Any defect that exposes or risks exposing treatment assignment, comparative interim outcomes, or unblinded small-cell data across the firewall: missed forbidden column or arm token, unblinding inference leaked into open text, cross-tenant retrieval or prompt logging, or any unapproved AI draft routing outside <code>UNVERIFIED_DRAFT</code>.</td>
    </tr>
    <tr>
      <td>Class 2 error (major factual distortion)</td>
      <td>Any non-blinding substantive inaccuracy in drafted summaries or numeric cross-checks: wrong subject count, inverted adverse-event direction, misstated query-aging total, missed narrative-to-TLF numeric discrepancy on a primary safety or efficacy table, or hallucinated protocol-deviation cause.</td>
    </tr>
    <tr>
      <td>Class 3 error (minor editorial issue)</td>
      <td>Non-substantive wording, formatting, table-reference phrasing, or style edits that do not affect blinding integrity, numerical accuracy, or clinical interpretation.</td>
    </tr>
    <tr>
      <td>Immediate zero-tolerance stop trigger</td>
      <td>Halt the pilot immediately on any single Class 1 error (zero tolerance: 1 Class 1 event stops evaluation completely and locks <code>ENABLE_DMC_AI_ASSIST=false</code> pending root-cause engineering remediation and QA sign-off).</td>
    </tr>
    <tr>
      <td>Workflow redesign trigger</td>
      <td>Trigger mandatory workflow redesign, or abandon AI assistance in favor of deterministic templates, if Class 2 errors exceed 2 percent of reviewed statements or table checks across 3 consecutive dry-run cuts, or if total human verification time for AI-assisted outputs exceeds the human-only manual baseline.</td>
    </tr>
  </tbody>
</table>

<p>That second redesign trigger deserves extra attention. In practice, teams often discover that verifying every number in an AI-drafted interim summary takes longer than writing the summary directly from locked SAS or R table outputs using deterministic mail-merge templates. Measuring total verification time against the human-only baseline forces an honest engineering answer: if checking the model costs more statistician hours than writing from deterministic templates, turning the flag off and keeping the deterministic baseline is the better outcome.</p>

<h2>Keeping interim blinding anchored in infrastructure, not prompts</h2>
<p>A Data Monitoring Committee only protects participant safety and trial credibility if the blinding firewall holds on the busiest Friday afternoon of an interim data cut. Deterministic RBAC and tenant isolation, UTC snapshot manifests with SHA-256 verification, automated schema, column-name, regex, and small-cell leakage scanners, and strict open-versus-closed archive separation carry that responsibility repeatably without relying on language-model discipline. Keeping AI assistance off by default behind <code>ENABLE_DMC_AI_ASSIST=false</code>, strictly read-only, zero-retention, and fenced inside its respective tenant lets biostatistics, clinical operations, and QA teams evaluate narrow drafting and numeric cross-checking aids safely while keeping blinding integrity and DMC independence intact.</p>

<h2>References</h2>
<ul>
  <li><a href="https://www.fda.gov/regulatory-information/search-fda-guidance-documents/establishment-and-operation-clinical-trial-data-monitoring-committees">US FDA Final Guidance (March 2006): Establishment and Operation of Clinical Trial Data Monitoring Committees</a> (<a href="https://www.fda.gov/media/75398/download">PDF</a>): Current nonbinding US FDA final guidance covering DMC confidentiality procedures, open versus closed sessions, withheld closed minutes, sponsor exposure bias, and external interim statisticians.</li>
  <li><a href="https://www.fda.gov/regulatory-information/search-fda-guidance-documents/use-data-monitoring-committees-clinical-trials">US FDA Draft Guidance (February 2024, Draft and Not for Implementation): Use of Data Monitoring Committees in Clinical Trials</a> (<a href="https://www.fda.gov/media/176107/download">PDF</a>): Nonbinding draft guidance slated to supersede the March 2006 guidance when finalized, detailing independent statistical groups distinct from voting DMC statisticians, charter confidentiality controls, separate open and closed minutes, and two-part interim reports.</li>
  <li><a href="https://www.fda.gov/regulatory-information/search-fda-guidance-documents/e6r3-good-clinical-practice-gcp">US FDA Final Guidance: ICH E6 Good Clinical Practice</a> (<a href="https://www.fda.gov/media/184746/download">PDF</a>): Harmonized GCP guidance adopted by FDA covering documented independent DMC agreements, blinding safeguards during data processing, statistical programming QC for DMC review, and role-based computerized system access controls.</li>
  <li><a href="https://www.fda.gov/regulatory-information/search-fda-guidance-documents/e9-statistical-principles-clinical-trials">US FDA Final Guidance: ICH E9 Statistical Principles for Clinical Trials</a> (<a href="https://www.fda.gov/media/71336/download">PDF</a>): Harmonized statistical guidance adopted by FDA covering blinding to limit conscious and unconscious bias, prespecified interim analyses prior to unblinding, and written independent DMC operating procedures controlling internal dissemination of interim results.</li>
</ul>
`,
};
