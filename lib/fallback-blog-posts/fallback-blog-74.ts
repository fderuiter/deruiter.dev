import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-74",
  slug: "ai-etmf-classification-and-qc-boundaries-in-clinical-trials",
  title:
    "Separating deterministic filing gates from AI indexing in clinical trial eTMF workflows",
  dek: "Why TMF Plan completeness matrices, metadata schema checks, byte-hash duplicate detection, and privacy gates must anchor electronic Trial Master File ingestion, while read-only AI stays limited to draft classification behind mandatory human QC.",
  pillar: "clinical-data-engineering",
  tags: "clinical-data-engineering, clinical-operations, etmf, tmf-qc, cdisc-tmf, ich-e6, ema-tmf, 21-cfr-part-11, ai-governance",
  published: true,
  reading_time_minutes: 15,
  hero_image_url: null,
  created_at: new Date("2026-12-22T02:30:00.000Z"),
  updated_at: new Date("2026-12-22T02:30:00.000Z"),
  body: `
<p>All worked examples in this post, including synthetic study <code>SYN-ONC-204</code> and Site <code>104</code>, are fictional. This post makes no compliance claims about this site or any tool, and the shadow-mode pilot described below is an unexecuted proposal with no reported results.</p>
<p>Several earlier posts in this clinical AI series referenced the electronic Trial Master File (eTMF) only as a downstream archive at the end of another workflow: <a href="/blog/stage-8-database-lock-readiness-boundaries-and-pilot">Stage 8 database lock readiness</a> treated archived closeout documentation as a lock prerequisite, <a href="/blog/mid-study-protocol-amendment-impact-and-edc-migration-boundaries">mid-study protocol amendment impact</a> filed approved amendment packages after EDC updates, and <a href="/blog/external-lab-reconciliation-dta-loinc-ai-boundaries">external lab reconciliation</a> stored signed Data Transfer Agreements and reconciliation certificates in the TMF. None of those posts examined the eTMF ingestion, classification, metadata extraction, and TMF quality control (QC) workflow itself.</p>
<p>In an active multi-center trial, the eTMF inbox receives thousands of PDFs across regulatory submissions, IRB and IEC approvals, FDA Form 1572 packets, investigator CVs, medical licenses, blank informed consent form (ICF) templates and translations, monitoring visit letters, and delegation of authority logs. Because clinical operations teams often face filing backlogs before site activation, interim analyses, or sponsor audits, automated document classification and optical character recognition (OCR) metadata extraction look attractive on paper. Yet a misfiled IRB approval, a misread license expiration year, an overwritten superseded protocol version, or a signed participant ICF accidentally uploaded into a sponsor eTMF can turn into a serious inspection finding.</p>
<p>My engineering position for AI-assisted eTMF classification is direct. Keep every TMF Plan expected-artifact completeness check, required metadata schema rule, ISO 8601 effective and expiration date check, controlled vocabulary lookup, SHA-256 byte-hash duplicate detector, PDF/A and legibility gate, role-based blinding and PII boundary filter, and validated eTMF audit-trail entry inside deterministic code. Restrict any AI vision-language or OCR extraction model to a bounded read-only layer that writes candidate CDISC TMF Reference Model codes, extracted metadata suggestions with page and bounding-box pointers, and preliminary anomaly flags strictly into an <code>UNVERIFIED_DRAFT</code> staging queue behind a single feature flag (<code>ENABLE_ETMF_AI_CLASSIFICATION=false</code>). Keep final approval authority exclusively with an authenticated human TMF specialist or study owner inside the validated eTMF.</p>

<h2>Regulatory and standards authority without blurring scope</h2>
<p>Proposals for automated eTMF indexing often collapse binding regional regulations, international GCP guidelines, voluntary taxonomy models, and vendor engineering habits into a single undifferentiated rule set. Separating each primary authority by legal status, jurisdiction, and operational scope keeps TMF SOPs grounded in what each source actually requires:</p>
<ul>
  <li>Binding EU regulation and privacy law (<a href="https://www.ema.europa.eu/en/documents/scientific-guideline/guideline-content-management-and-archiving-clinical-trial-master-file-paper-andor-electronic_en.pdf">EU Clinical Trials Regulation Articles 57 and 58 and GDPR, interpreted by the EMA TMF guideline</a>, scoped to clinical trials in the European Union): Under EU CTR Articles 57 and 58, the TMF must contain essential documents at all times so the conduct of the trial and the quality of generated data can be verified without extra staff explanation, alterations must remain traceable, and sponsor and investigator TMF content must be archived for at least 25 years after trial end (30 years after expiry for ATIMP traceability). The EMA TMF guideline interprets these obligations across filing timelines defined in SOPs or TMF plans, retention of superseded final versions with receipt, approval, and implementation evidence, formally defined eTMF metadata with a predefined document date and standard time zone, sole investigator control over signed ICFs and other direct-identifier participant records under GDPR privacy boundaries, risk-based TMF QC across completeness, filing location, timeliness, indexing, access controls, and audit trails, and document-level QC of certified copies before destroying paper originals.</li>
  <li>Binding US predicate regulations (<a href="https://www.fda.gov/media/166215/download">21 CFR parts 11, 312, and 812, interpreted by non-binding FDA Electronic Systems, Electronic Records, and Electronic Signatures Questions and Answers Guidance</a>, scoped to US FDA-regulated clinical investigations): Binding predicate rules in 21 CFR parts 312 (drugs and biologics) and 812 (devices) establish sponsor and investigator recordkeeping duties, while 21 CFR part 11 governs electronic records and electronic signatures. The non-binding FDA Electronic Systems Questions and Answers Guidance explains how FDA evaluates certified copies (recording creation date and time, preserving context, content, structure, and metadata under written SOPs and validated conversion processes), risk-based validation including user acceptance testing, documented system requirements, data flow diagrams, change control, access controls, audit trails capturing deliberate creation, modification, and deletion with user ID, role, standard time zone or GMT timestamp, old and new values, and change reason without obscuring prior values, and electronic signatures displaying printed name, execution date and time, and meaning while staying linked to the signed record.</li>
  <li>Harmonized international GCP guideline (<a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH E6 Good Clinical Practice</a>, consensus guideline adopted across ICH regions): ICH E6 Appendix C expects essential records to be identifiable, version controlled, timely, complete, readable, directly accessible, and traceable on alteration. It allows prospective structured content lists to define expected essential records, requires copies permanently replacing originals to meet certified copy expectations, requires segregation of sponsor-only and investigator-only records to protect participant privacy and trial blinding, and frames computerized system validation in Section 4 as risk-based across intended use, record importance, participant safety, result reliability, configurations, interfaces, and change control.</li>
  <li>Voluntary Public Domain industry taxonomy (<a href="https://www.cdisc.org/standards/trial-master-file-reference-model">CDISC TMF Reference Model</a>, formerly the DIA TMF Reference Model): A voluntary Public Domain taxonomy organizing TMF content into 11 Zones, Sections, and core versus recommended Artifacts across Trial, Country, and Site levels. Crucially, the CDISC TMF Reference Model is a standardized naming and classification taxonomy rather than a binding law, and it explicitly does not prescribe TMF workflow processes or uniquely enumerate every progeny record a trial might generate.</li>
  <li>Author engineering recommendations: The deterministic-first ingestion architecture, <code>UNVERIFIED_DRAFT</code> staging isolation, multi-page date and version-token conflict detector, single-flag fallback (<code>ENABLE_ETMF_AI_CLASSIFICATION=false</code>), 6-point pre-approval TMF QC checklist, and unexecuted shadow-mode pilot specification below are practitioner engineering recommendations built on top of those primary authorities.</li>
</ul>
<p>Looking at those five layers side by side clarifies what software must enforce mechanically and what stays advisory. Privacy segregation, superseded version retention, traceable audit trails, formal metadata rules, and certified-copy verification trace back to binding regulations and harmonized GCP expectations. Predicting which CDISC TMF Reference Model artifact code fits a freshly uploaded PDF is an indexing aid that must never bypass those controls.</p>

<h2>Five-part eTMF workflow boundary</h2>
<p>Automated TMF pipelines run into trouble when teams let an OCR or vision-language classifier push documents straight into final folders with auto-populated dates and versions. Dividing the eTMF filing lifecycle into five explicit layers keeps deterministic rules in charge of structural integrity, isolates model suggestions in a read-only queue, and preserves human accountability for every regulated filing decision.</p>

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
      <td>1. Controlled ingestion inputs</td>
      <td>Trial, country, and site essential records entering a staging queue: FDA Form 1572 packets, investigator CVs, medical licenses, IRB and IEC approvals, blank ICF templates and translations, monitoring visit letters, and delegation of authority logs. Direct-identifier participant records (signed ICFs, subject identification logs, unredacted clinic notes) are explicitly blocked from sponsor or CRO eTMF ingestion so they remain under sole investigator site control.</td>
      <td>Site coordinators, clinical research associates (CRAs), and regulatory affairs upload files into the staging queue. Sponsor SOPs and TMF Plans define allowed artifact types and filing windows.</td>
    </tr>
    <tr>
      <td>2. Deterministic non-AI baseline</td>
      <td>Programmatic gates execute before any model runs: TMF Plan expected-artifact completeness matrix checks, required metadata schema validation (site ID, investigator ID, ISO 8601 effective and expiration date rules, controlled vocabulary lookups), SHA-256 byte-hash duplicate detection, PDF/A conformance checks, DPI and page-count legibility checks, role-based blinding and PII boundary gates, and validated eTMF audit-trail logging.</td>
      <td>Clinical systems engineering and TMF operations own version-controlled validation rules and TMF Plan tables. This baseline operates completely with zero AI dependency.</td>
    </tr>
    <tr>
      <td>3. Bounded read-only AI layer</td>
      <td>Behind <code>ENABLE_ETMF_AI_CLASSIFICATION=false</code>, a read-only model inspects staged PDFs and proposes candidate CDISC TMF Reference Model Zone, Section, and Artifact codes tagged <code>UNVERIFIED_DRAFT</code>, extracted metadata suggestions (document date, approval date, expiration date, signatory name, version label) with exact page and bounding-box pointers, and preliminary flags for missing signature pages, bundled multi-artifact PDFs, or mismatched site IDs. Holds zero write permission to approve, supersede, lock, or delete eTMF records.</td>
      <td>Advisory indexing and anomaly triage helper only. Cannot transition document lifecycle states, overwrite metadata, or bypass deterministic blocks.</td>
    </tr>
    <tr>
      <td>4. Human reviewer roles</td>
      <td>A TMF specialist or study owner opens the original source PDF side by side with deterministic check outputs and any optional model suggestions inside the validated eTMF, verifies document identity, page completeness, signatures, dates, version lineage, and privacy or blinding boundaries, and resolves any flagged conflicts or packet splits.</td>
      <td>TMF specialist or designated study owner holds operational QC authority and performs mandatory source-PDF verification on high-risk artifacts.</td>
    </tr>
    <tr>
      <td>5. Controlled record of approval</td>
      <td>Only an authenticated human reviewer transitions an artifact from <code>Pending QC</code> to <code>Approved/Final</code> (or <code>Superseded</code> when a newer final version takes effect while preserving the prior final record). Every transition writes user ID, role, timestamp in standard time zone, old and new values, and edit reason into the validated eTMF audit trail.</td>
      <td>Sponsor TMF operations and QA oversight own final approval records, periodic risk-based TMF QC, and 25-year (or regional predicate) archival integrity.</td>
    </tr>
  </tbody>
</table>

<p>That five-part split follows the same deterministic-first pattern used elsewhere on this site. In <a href="/study-data">Study Data Pipeline (/study-data)</a>, dataset construction and conformance checks run in pure deterministic code with inspectable outputs, and in <a href="/crf">Case Report Form Studio (/crf)</a>, structured metadata contracts stay explicit rather than inferred on the fly. An eTMF pipeline benefits from the same discipline: prove file integrity, schema validity, deduplication, and privacy boundaries deterministically before asking a model to suggest a Zone and Artifact code.</p>

<h2>Deterministic non-AI baseline gates</h2>
<p>Before evaluating any vision-language model, ask how much of TMF quality control is already solvable with deterministic code. In practice, deterministic checks handle the highest-frequency structural defects repeatably and cheaply without probabilistic guesswork:</p>

<table>
  <thead>
    <tr>
      <th>Deterministic gate</th>
      <th>Programmatic check at staging ingestion</th>
      <th>Disposition on failure</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>TMF Plan completeness matrix</td>
      <td>Cross-reference expected Trial, Country, and Site artifacts against study milestone triggers (for example site activation, protocol amendment approval, annual continuing review) and SOP filing timelines.</td>
      <td>Surface missing or overdue essential records on the study completeness tracker without waiting for an ad-hoc upload.</td>
    </tr>
    <tr>
      <td>Metadata schema and ISO 8601 date rules</td>
      <td>Validate required fields (study ID, country code, site ID, investigator ID, controlled vocabulary artifact type) and enforce ISO 8601 date formats plus logical date ordering (expiration date strictly after effective date, document date not in the future).</td>
      <td>Block promotion out of <code>Pending QC</code> and highlight exact schema or date rule violations for the reviewer.</td>
    </tr>
    <tr>
      <td>SHA-256 byte-hash duplicate detection</td>
      <td>Hash every incoming PDF payload and compare against existing active and superseded artifacts in the same study and site scope before indexing.</td>
      <td>Quarantine exact byte duplicates as <code>DUPLICATE_CANDIDATE</code> so reviewers avoid filing twin copies across different folders.</td>
    </tr>
    <tr>
      <td>PDF/A, DPI, and legibility checks</td>
      <td>Inspect PDF/A conformance, embedded fonts, raster DPI, blank-page ratio, page count, and page-orientation consistency prior to certified-copy replacement of paper originals.</td>
      <td>Flag low-DPI scans, truncated pages, or corrupted files for rescanning before document-level QC.</td>
    </tr>
    <tr>
      <td>Multi-page date and version-token conflict check</td>
      <td>Scan page-level text layers for distinct document headers, conflicting version tokens (such as <code>Version 3.0</code> on pages 1 to 2 alongside <code>Version 2.1</code> on pages 3 to 9), and multiple effective or approval dates across page clusters.</td>
      <td>Tag the upload <code>BUNDLED_ARTIFACT_CONFLICT</code> and force mandatory human split-and-QC review before classification.</td>
    </tr>
    <tr>
      <td>PII and blinding boundary gates</td>
      <td>Enforce role-based access lists for unblinded artifacts (randomization schedules, unblinded pharmacy or DSMB records) and run deterministic header, form-title, and participant-identifier pattern checks to block signed ICFs or subject ID logs from sponsor staging queues.</td>
      <td>Quarantine suspected direct-identifier or unblinded uploads immediately, restrict visibility to authorized QA/site liaisons, and log an audit-trail alert for removal or redirection to the investigator site file.</td>
    </tr>
  </tbody>
</table>

<p>Notice that every gate in that table produces a repeatable pass or fail decision with an exact reason code. Under the EMA TMF guideline, eTMF metadata must be formally defined with a predefined document date and standard time zone, and file names must never replace visible version details on displays and printouts. Deterministic schema checks enforce that rule on every single upload, regardless of whether an AI classifier is turned on.</p>

<h2>Synthetic failure walkthrough: bundled IRB approval and superseded ICF</h2>
<p>To see where an unconstrained vision-language classifier fails on a routine site upload, walk through a clearly labeled synthetic packet from fictional oncology trial <code>SYN-ONC-204</code>, Site <code>104</code>. A site regulatory coordinator scans a 9-page PDF named <code>Site104_IRB_Approval_2026.pdf</code> and uploads it to the staging queue:</p>
<ul>
  <li>Pages 1 to 2 contain the active IRB continuing-review approval letter dated <code>2026-04-12</code>, valid through <code>2027-04-11</code>, explicitly approving ICF Version 3.0 for Site <code>104</code>.</li>
  <li>Pages 3 to 9 contain an attached copy of the superseded blank ICF Version 2.1, carrying an effective date of <code>2025-05-01</code> in its running footer on every page.</li>
</ul>
<p>This kind of bundled scan happens constantly in clinical operations. A coordinator grabs the approval letter together with an older consent reference packet from a binder, runs them through one office scanner job, and uploads a single PDF with a tidy file name.</p>
<p>When a vision-language classifier evaluates the whole 9-page PDF as one atomic artifact, page-weight bias takes over. Seven of the nine pages repeat the <code>2025-05-01</code> footer and Version 2.1 header, while only two pages carry the <code>2026-04-12</code> approval letter. The classifier outputs a single Zone 04 IRB/IEC approval record with document date <code>2025-05-01</code>, expiration date missing, and version label <code>2.1</code>, silently burying the active <code>2026-04-12</code> approval for ICF Version 3.0 and mixing two distinct TMF artifacts (an IRB approval letter and a superseded blank ICF) into one record.</p>

<pre><code class="language-json">{
  "study_id": "SYN-ONC-204",
  "site_id": "104",
  "staging_file": "Site104_IRB_Approval_2026.pdf",
  "page_count": 9,
  "sha256": "8c3e1b4a7d902f6c51e84a9b2d3f7c01e6a5b4c8d9f1a2b3c4d5e6f708192a3b",
  "ai_unverified_draft_output": {
    "status": "UNVERIFIED_DRAFT",
    "candidate_zone": "Zone 04 - IRB/IEC and Other Approvals",
    "candidate_artifact": "04.01.02 IRB/IEC Approval",
    "suggested_document_date": "2025-05-01",
    "suggested_expiration_date": null,
    "suggested_version": "2.1",
    "evidence_pointers": [
      { "field": "document_date", "page": 3, "bbox": [412, 742, 520, 758] },
      { "field": "version_label", "page": 3, "bbox": [72, 742, 168, 758] }
    ],
    "model_confidence": 0.91
  },
  "deterministic_conflict_gate": {
    "status": "HOLD_FOR_MANDATORY_HUMAN_SPLIT_AND_QC",
    "rule_triggered": "MULTI_PAGE_DATE_AND_VERSION_CONFLICT",
    "page_clusters": [
      {
        "pages": "1-2",
        "detected_header": "Institutional Review Board Continuing Review Approval",
        "detected_dates": ["2026-04-12", "2027-04-11"],
        "detected_version_tokens": ["ICF Version 3.0"]
      },
      {
        "pages": "3-9",
        "detected_header": "Informed Consent Form Template",
        "detected_dates": ["2025-05-01"],
        "detected_version_tokens": ["Version 2.1"]
      }
    ],
    "required_human_action": "Split bundle into separate source artifacts, verify IRB approval date 2026-04-12 (expiring 2027-04-11) for ICF Version 3.0, and check whether superseded ICF Version 2.1 is already retained under its original filing."
  }
}</code></pre>

<p>Look at how the deterministic multi-page date and version-token conflict check intercepts the error even though the model reported <code>0.91</code> confidence. Because pages 1 to 2 declare <code>2026-04-12</code>, <code>2027-04-11</code>, and <code>ICF Version 3.0</code> while pages 3 to 9 declare <code>2025-05-01</code> and <code>Version 2.1</code>, the deterministic gate refuses to accept a single-artifact classification and routes the packet straight to mandatory human split-and-QC review.</p>
<p>When the TMF specialist opens <code>Site104_IRB_Approval_2026.pdf</code> inside the validated eTMF, the bounding-box pointer immediately reveals that the model pulled <code>2025-05-01</code> from page 3 instead of page 1. The specialist splits pages 1 to 2 as the active Zone 04 IRB continuing-review approval letter (effective <code>2026-04-12</code>, expiring <code>2027-04-11</code>, linked to ICF Version 3.0), checks whether superseded blank ICF Version 2.1 is already archived in the TMF as a retained prior version (avoiding duplicate filing if already present, or filing it explicitly as <code>Superseded</code> if missing), and completes the approval transition under their own authenticated user ID and timestamp.</p>

<h2>Three additional high-risk failure modes in eTMF automation</h2>
<p>Bundled PDFs are only one way automated eTMF indexing breaks down. Three other failure modes carry direct regulatory, privacy, or patient-safety consequences and require explicit deterministic barriers alongside human QC.</p>

<h3>1. Misfiling a signed participant ICF with direct identifiers into the sponsor eTMF</h3>
<p>Blank ICF templates and approved local translations belong in the sponsor eTMF. Signed participant ICFs and subject identification logs do not. Under the EMA TMF guideline Section 4.1.3 and ICH E6 Appendix C segregation principles, signed ICFs contain direct participant identifiers (full name, signature, date of birth, contact details) and must remain under sole investigator control at the site rather than inside a sponsor or CRO eTMF.</p>
<p>If an AI classifier trained on visual layout recognizes an ICF header and files a scanned 14-page signed participant consent packet under Zone 05 Informed Consent without checking for handwritten participant signatures or direct-identifier fields, the sponsor eTMF now holds unauthorized personal data. Fixing that leak is never a casual delete: it requires QA incident logging, controlled quarantine, privacy review, and documented removal with audit-trail traceability. A deterministic pre-ingestion PII and signature-page screen that flags filled participant signature blocks, subject full-name patterns, and non-blank consent forms before staging prevents the file from reaching general eTMF folders and escalates it to a restricted privacy quarantine queue.</p>

<h3>2. OCR misreading an expired medical license year before site activation</h3>
<p>Consider a low-contrast scanned state medical license for a sub-investigator at Site <code>104</code> whose printed expiration date is <code>2025-03-31</code>. Ink bleed or a fax crease turns the <code>5</code> into a <code>6</code>, so the OCR layer extracts <code>2026-03-31</code> and proposes <code>VALID</code> status ahead of a <code>2026-02-15</code> site activation review. If an automated workflow trusts the extracted expiration date and marks the Site <code>104</code> investigator qualification checklist green, the sponsor activates a site with an expired medical license on file.</p>
<p>Two safeguards close this gap. First, deterministic ingestion checks flag low-DPI scans, low character-level OCR confidence on date digits, and licenses whose extracted expiration window sits within a short buffer of the activation date. Second, medical licenses sit inside the high-risk essential record tier where mandatory human source-PDF verification is required before <code>Approved/Final</code>. The TMF specialist visually reads the expiration year directly on the source PDF (and requests a clean high-resolution scan if the digit is ambiguous) before certifying the metadata.</p>

<h3>3. Overwriting instead of retaining a superseded final protocol or ICF version</h3>
<p>In general enterprise document repositories, uploading Protocol Version 3.0 often replaces Protocol Version 2.0 in place so users only see the latest file. In a clinical trial eTMF, overwriting a prior final version destroys the trial reconstruction timeline. Both ICH E6 Appendix C and the EMA TMF guideline Section 3.5.2 expect superseded final versions of essential documents (protocols, protocol amendments, investigator brochures, blank ICF versions) to be retained in the TMF alongside evidence of receipt, approval, and implementation so an inspector can reconstruct which version governed participant care on any given date.</p>
<p>If an automated indexing script treats a matching study ID, site ID, and artifact code as an upsert target and overwrites Version 2.0 with Version 3.0, the system violates version-retention rules silently. Deterministic eTMF storage rules must forbid in-place overwrites on finalized artifacts: uploading a new final version creates a distinct versioned record, links it to the prior artifact through a supersession relationship, and requires an authenticated human reviewer to transition the earlier record from <code>Approved/Final</code> to <code>Superseded</code> with a logged reason and standard time zone timestamp.</p>

<h2>Human QC approval boundary and single-flag operational fallback</h2>
<p>Accountability for TMF completeness, accuracy, privacy segregation, and inspection readiness belongs to the sponsor and investigator under binding predicate rules and ICH E6, and cannot be delegated to a classifier. Every high-risk essential record class requires mandatory human source-PDF verification before transitioning from <code>Pending QC</code> to <code>Approved/Final</code>:</p>
<ul>
  <li>IRB and IEC approvals, continuing reviews, and protocol amendment approvals (Zone 04).</li>
  <li>Blank ICF templates, local adaptations, and certified translations, plus privacy quarantine verification confirming zero signed participant ICFs entered the sponsor eTMF (Zone 05).</li>
  <li>FDA Form 1572 packets, investigator CVs, and medical licenses governing site activation and investigator qualification (Zone 05).</li>
  <li>Delegation of authority logs and training records linking site staff signatures to trial duties (Zone 05).</li>
  <li>Unblinded documents (randomization schedules, unblinded monitoring reports, unblinded pharmacy or DSMB records) requiring strict role-based segregation across sponsor and investigator views.</li>
</ul>
<p>To keep TMF operations resilient under inspection timelines, wire the entire AI classification and metadata-extraction layer behind a single configuration flag: <code>ENABLE_ETMF_AI_CLASSIFICATION=false</code>. Whenever the AI service experiences an outage, returns a confidence score below threshold, hits a deterministic conflict (such as a multi-page date or version mismatch), or exhibits drift during periodic QA review, turning that single flag off routes incoming staging uploads immediately to manual TMF Plan indexing and standard risk-based QC. Because the deterministic completeness matrix, metadata schema validator, SHA-256 duplicate detector, PDF/A check, PII boundary screen, and validated eTMF audit trail sit outside the AI flag, zero core controls stop running when AI indexing is disabled.</p>

<h2>Six-point TMF QC checklist before Approved/Final</h2>
<p>Before an authenticated TMF specialist or study owner transitions a staged essential record from <code>Pending QC</code> to <code>Approved/Final</code> (or marks an earlier version <code>Superseded</code>), verify all six items directly against the original source PDF inside the validated eTMF:</p>
<ol>
  <li>Artifact identity and single-document boundary: Confirm the PDF represents a single CDISC TMF Reference Model artifact at the correct Trial, Country, or Site level, with zero unsplit bundled documents (such as an attached prior ICF or unrelated correspondence) hidden on later pages.</li>
  <li>Privacy and blinding boundary check: Confirm zero direct participant identifiers (signed participant ICFs, subject ID logs, unredacted medical charts) appear in the sponsor eTMF staging packet, and confirm unblinded artifacts sit strictly inside restricted role-based access folders.</li>
  <li>Source-PDF legibility and certified-copy check: Confirm every page is present, oriented properly, readable at inspection quality, and matches the page count and content of the original document before any paper original is destroyed under certified-copy SOPs.</li>
  <li>Dates, expiration windows, and visible version lineage: Confirm the predefined document date, approval date, effective date, expiration date (if applicable), and visible version label on the source PDF match the eTMF metadata fields in ISO 8601 format and standard time zone, rather than relying on the uploaded file name.</li>
  <li>Signatures and execution completeness: Confirm required wet-ink or electronic signatures (with printed name, execution date and time, and signature meaning) appear on the expected signature pages with zero missing or unsigned drafts misfiled as final.</li>
  <li>Version retention and audit-trail attribution: Confirm that filing a newer final version preserves the superseded final artifact as <code>Superseded</code> rather than overwriting it, and confirm the approval transition logs the reviewer's authenticated user ID, role, standard time zone timestamp, and edit reason in the validated eTMF audit trail.</li>
</ol>

<h2>Proposed unexecuted shadow-mode pilot design</h2>
<p>Before enabling read-only AI classification suggestions for active study teams, evaluate the model in shadow mode alongside your existing manual TMF Plan indexing workflow. The protocol below is an unexecuted design proposal. No pilot has been run, and no accuracy, precision, or cycle-time results are reported here.</p>

<table>
  <thead>
    <tr>
      <th>Pilot dimension</th>
      <th>Proposed shadow-mode specification (unexecuted)</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Comparator and sampling frame</td>
      <td>Experienced TMF specialists performing standard manual TMF Plan indexing and QC on a stratified sample of newly uploaded high-risk artifacts (Zones 03, 04, and 05: Regulatory, IRB/IEC and Other Approvals, and Site Management) plus routine operational documents, completely blinded to AI suggestions. The read-only AI layer runs in parallel inside an isolated <code>UNVERIFIED_DRAFT</code> shadow log while production filing stays strictly on the manual baseline.</td>
    </tr>
    <tr>
      <td>Critical error tier</td>
      <td>Any defect with direct inspection, privacy, or safety impact: wrong CDISC TMF Reference Model Zone or Section on a high-risk artifact, missed PII or signed participant ICF boundary, missed unblinding access boundary, wrong approval or expiration date (including misread license year), missed missing-signature page, or unflagged bundled multi-artifact PDF.</td>
    </tr>
    <tr>
      <td>Major error tier</td>
      <td>Classification or metadata errors that require reviewer correction without breaching safety, privacy, or Zone boundaries: wrong sub-artifact code within the correct Zone and Section, wrong visible version label, or wrong signatory name extraction.</td>
    </tr>
    <tr>
      <td>Minor error tier</td>
      <td>Non-critical metadata formatting discrepancies with zero impact on filing location, version lineage, or dates (for example capitalization variance or abbreviated institution naming fixed during routine QC).</td>
    </tr>
    <tr>
      <td>Hard stop and redesign criteria</td>
      <td>Halt promotion out of shadow mode immediately if any of five thresholds trigger: (1) critical miss rate exceeds 0 percent on high-risk artifacts escaping deterministic guardrails, (2) overall artifact classification precision falls below 95 percent, (3) required metadata exact-match falls below 98 percent, (4) total reviewer QC time per document increases relative to the blinded manual baseline, or (5) reviewers accept seeded synthetic errors (injected during human-in-the-loop calibration) above 2 percent, indicating automation bias.</td>
    </tr>
  </tbody>
</table>

<p>That fifth stop criterion matters more than teams usually expect. Even a model with 96 percent classification precision can degrade TMF quality if reviewers start rubber-stamping pre-filled fields instead of reading the source PDF. Seeding known synthetic errors (such as a bundled superseded ICF or a one-year expiration shift) into the evaluation queue measures whether human reviewers actually catch model mistakes. If acceptance of seeded errors climbs above 2 percent, or if total reviewer QC time goes up instead of down, keeping <code>ENABLE_ETMF_AI_CLASSIFICATION=false</code> and investing in better site upload templates and deterministic pre-checks is the sound engineering call.</p>

<h2>Keeping eTMF inspection readiness grounded in deterministic controls</h2>
<p>An electronic Trial Master File exists so an independent inspector can reconstruct trial conduct and data quality years after database lock without needing study staff to explain what happened. Deterministic TMF Plan matrices, metadata schema validators, SHA-256 duplicate detectors, multi-page conflict checks, privacy and blinding gates, and validated eTMF audit trails carry that evidentiary load every day without probabilistic drift. When AI classification stays strictly read-only, writes only to an <code>UNVERIFIED_DRAFT</code> queue with page-level pointers behind <code>ENABLE_ETMF_AI_CLASSIFICATION=false</code>, and defers every <code>Approved/Final</code> and <code>Superseded</code> transition to an authenticated human reviewer inspecting the source PDF, clinical operations teams can evaluate indexing assistance safely without putting inspection readiness at risk.</p>

<h2>References</h2>
<ul>
  <li><a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH Harmonised Guideline: Guideline for Good Clinical Practice (ICH E6)</a>: Section 4 (data governance, blinding, and risk-based validation of computerized systems) and Appendix C (essential records management, structured content lists, certified copies, and sponsor versus investigator segregation).</li>
  <li><a href="https://www.ema.europa.eu/en/documents/scientific-guideline/guideline-content-management-and-archiving-clinical-trial-master-file-paper-andor-electronic_en.pdf">EMA Guideline on the content, management and archiving of the clinical trial master file (paper and/or electronic)</a>: Interpreting binding EU CTR Articles 57 and 58 and GDPR across Sections 2, 3.5.2, 3.5.4, 4.1.2, 4.1.3, 4.2, 5.1, and 6.3.</li>
  <li><a href="https://www.cdisc.org/standards/trial-master-file-reference-model">CDISC Trial Master File Reference Model (TMF Standard Model)</a>: Voluntary Public Domain taxonomy of 11 Zones, Sections, and core versus recommended Artifacts across Trial, Country, and Site levels, and explicit non-prescriptive workflow boundary.</li>
  <li><a href="https://www.fda.gov/media/166215/download">FDA Final Guidance: Electronic Systems, Electronic Records, and Electronic Signatures in Clinical Investigations: Questions and Answers</a>: Non-binding US FDA guidance citing binding 21 CFR parts 11, 312, and 812 across Section III.A (certified copies and retention), Section III.B (risk-based validation, UAT, inspection readiness, and audit trails), and Section III.E (electronic signatures).</li>
</ul>
`,
};
