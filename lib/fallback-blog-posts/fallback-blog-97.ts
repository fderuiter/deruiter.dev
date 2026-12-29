import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-97",
  slug: "ai-bicr-imaging-endpoint-adjudication-boundaries",
  title:
    "Separating deterministic DICOM QC, RECIST math, and blinding firewalls from AI assistance in BICR imaging adjudication",
  dek: "Why header scrubbing, lesion sum arithmetic, blinding allowlists, and charter discordance triggers belong in deterministic code, while read-only AI operational triage stays behind ENABLE_BICR_AI_ASSIST=false.",
  pillar: "clinical-data-engineering",
  tags: "clinical-data-engineering, bicr, medical-imaging, dicom, recist, blinding, adjudication, ich-e6, fda-guidance, ai-governance",
  published: true,
  reading_time_minutes: 17,
  hero_image_url: null,
  created_at: new Date("2026-12-28T23:00:00.000Z"),
  updated_at: new Date("2026-12-28T23:00:00.000Z"),
  body: `
<p>All worked examples in this post, including fictional oncology trial <code>SYN-ONC-419</code>, Site <code>142</code>, Subject <code>142-027</code>, and Visit <code>WK12</code>, are synthetic. This post makes no compliance claims about this site or any tool, and the shadow-mode pilot specified below is an unexecuted proposal with zero reported results.</p>
<p>Earlier posts in this clinical AI series mapped deterministic boundaries for <a href="/blog/ai-irt-rtsm-uat-supply-forecasting-and-blinding-boundaries">IRT randomization and blinding firewalls</a> and <a href="/blog/ai-site-monitoring-mvr-drafting-and-capa-boundaries">site monitoring reports and CAPA triggers</a>. Blinded Independent Central Review (BICR) sits at the center of oncology and other imaging-driven trials where progression-free survival or objective response rate is a primary or key secondary endpoint. Every scan uploaded by a clinical site travels through DICOM de-identification, slice-thickness and contrast verification, two independent blinded radiologist reads, RECIST target lesion sum calculations, and third-reader adjudication whenever the first two readers disagree on progression or response.</p>
<p>Imaging core labs handle thousands of longitudinal CT and MRI series across dozens of scanners, protocols, and time zones. Teams naturally ask whether an AI model can triage incoming DICOM transfers, summarize longitudinal scan packets for operations staff, or pre-flag potential progression discrepancies before adjudication. Those are practical operational questions, and they carry two immediate hazards when teams skip deterministic boundaries. First, a model summarizing transfer logs or reading raw DICOM headers and burned-in image overlays can expose treatment-arm cues, clinical notes, or subject-identifying text to a blinded reader queue. Second, a model drafting lesion-sum commentary or progression notes can miscalculate percent change from nadir or drop a newly identified lesion, quietly masking a charter-defined discordance trigger that requires third-reader adjudication.</p>
<p>My engineering position is direct. Keep every DICOM header scrub, burned-in pixel-region check, modality and slice-thickness QC rule, RBAC blinding schema allowlist, RECIST target lesion sum calculation, nadir comparison, reader lock, and charter discordance trigger inside deterministic, version-controlled code. Confine any AI model to a bounded read-only operational triage layer behind a single feature flag (<code>ENABLE_BICR_AI_ASSIST=false</code>) that emits <code>UNVERIFIED_DRAFT</code> notes with explicit scan, series, and charter-rule pointers. That layer must hold zero write access to DICOM archives, locked reader assessments, RECIST progression flags, or adjudication outcomes. Final reading, QC sign-off, and adjudication authority belong exclusively to named, authenticated human roles.</p>
<p>On this site, <a href="/crf">CRF Studio (/crf)</a> and <a href="/study-data">Study Data Pipeline (/study-data)</a> show how structured form schemas and deterministic visit schedules behave in software. Treat both tools strictly as illustrative deterministic software examples rather than a clinical imaging core lab platform or DICOM archive: they demonstrate typed imaging CRF structure and repeatable visit-window checks without implementing PACS viewing, DICOM pixel redaction, or validated central-read locking.</p>

<h2>Primary regulatory and clinical authorities by legal status, jurisdiction, and scope</h2>
<p>BICR governance discussions lose precision when teams mix binding federal recordkeeping rules, nonbinding final agency guidance, international GCP consensus guidelines, draft AI guidance, peer-reviewed clinical response criteria, and engineering habits into one checklist. Separating each authority by legal status, jurisdiction, and scope keeps charter controls aligned with what each document actually states:</p>
<ul>
  <li>Nonbinding U.S. FDA final guidance citing binding federal regulations (<a href="https://www.fda.gov/media/81172/download">FDA Clinical Trial Imaging Endpoint Process Standards: Guidance for Industry</a>, April 2018, CDER and CBER, nonbinding recommendations referencing binding 21 CFR 312.57(c) and 312.62(c) recordkeeping rules and 21 CFR part 812 for investigational tools): Explains that centralized blinded image interpretation enhances credibility, reduces bias in open-label trials, and supports centralized quality control. States that primary endpoint image readers in randomized trials should be blinded to treatment assignment and typically to individual-level clinical data, and that imaging evaluation frequency should stay identical across trial arms so asymmetric time points do not introduce bias. Expects imaging charters to define DICOM de-identification, removal of subject-identifying information and biasing marks, receipt logging, site querying for missing or defective scans, predetermined locking of reader assessments so original reads cannot be modified, and a clear strategy for adjudicating discordant interpretations. Requires any computer-assisted image interpretation to be defined explicitly in the charter with QC checks, an audit trail distinguishing reader and tool roles, blinded external reader verification of a subset of computer-generated analyses, and adherence to 21 CFR part 812 when investigational tools are used. Explicitly states that pilot reading studies must not use images or data from the Phase 3 trial. Notes that images and interpretations are source data retained for at least 2 years under 21 CFR 312.57(c) and 312.62(c) with access limits, backups, date and time-stamped audit trails, and charter fidelity verification against the protocol and Statistical Analysis Plan (SAP).</li>
  <li>International harmonized GCP guideline (<a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH E6 Good Clinical Practice</a>, Step 4 consensus guideline recommended for adoption across ICH regions): Expects documented sponsor agreements with service providers and adjudication committees before activities begin, along with ongoing sponsor oversight of transferred and subcontracted duties. Requires blinding integrity to be safeguarded across system design, user access management, delegation, data transfers, and database review prior to planned unblinding. Expects validated processes, documented traceability, and reconciliation for electronic data and metadata transferred between computerized systems, backed by lifecycle security controls, access management, backups, and risk-based validation prior to use and after changes.</li>
  <li>Nonbinding U.S. FDA draft guidance marked Draft, Not for Implementation (<a href="https://www.fda.gov/media/184830/download">Considerations for the Use of Artificial Intelligence to Support Regulatory Decision-Making for Drug and Biological Products</a>, January 2025, also listed on the <a href="https://www.fda.gov/regulatory-information/search-fda-guidance-documents/considerations-use-artificial-intelligence-support-regulatory-decision-making-drug-and-biological">FDA AI guidance overview page</a>, scoped to drug and biological products): Published for comment only and not for implementation. Excludes routine operational efficiencies that do not impact patient safety, drug quality, or clinical study reliability, while framing in-scope risk-based credibility around Context of Use and Model Risk (model influence combined with decision consequence). Notes that when a human is in the loop, evaluation methods should assess the human-AI team rather than the model in isolation, that insufficient credibility can be addressed by downgrading model influence, and that AI algorithms used to adjudicate endpoints or analyze clinical trial data are candidate topics for early FDA engagement through Drug Development Tool (DDT) and Innovative Science and Technology Approaches for New Drugs (ISTAND) pathways.</li>
  <li>Peer-reviewed clinical response guideline (<a href="https://pubmed.ncbi.nlm.nih.gov/19097774/">Eisenhauer et al., 2009, European Journal of Cancer</a>, RECIST criteria): Defines standardized solid-tumor measurement rules, target and non-target lesion tracking, objective response categories, and disease progression thresholds widely referenced inside oncology imaging charters and cited in the FDA April 2018 imaging guidance.</li>
  <li>Author engineering recommendations: The five-part workflow boundary table, deterministic DICOM scrub and pixel-masking gate, RECIST sum and discordance rule engine, RBAC schema allowlist, single-flag fallback (<code>ENABLE_BICR_AI_ASSIST=false</code>), role-level approval matrix, and unexecuted non-Phase-3 shadow-mode pilot protocol below are practitioner engineering recommendations built on top of those primary authorities.</li>
</ul>
<p>Keeping those five layers distinct prevents two expensive governance errors. First, teams stop treating a nonbinding draft AI guidance scoped to drug and biologic regulatory submissions as either a blanket prohibition on internal operational triage or an already-finalized rulebook. Second, teams recognize immediately why endpoint-affecting adjudication algorithms sit inside high-consequence territory that warrants formal charter definition, deterministic verification, and early regulatory engagement rather than casual prompt engineering.</p>

<h2>Five-part workflow boundary across three BICR stages</h2>
<p>BICR automation proposals usually break down when intake QC, mathematical response derivation, and adjudication routing are collapsed into a single opaque pipeline. Separating each BICR stage into five explicit columns (inputs, deterministic non-AI baseline, bounded read-only AI output behind <code>ENABLE_BICR_AI_ASSIST=false</code>, human reviewer role, and controlled record of truth) makes the boundary verifiable before the first scan arrives.</p>

<table>
  <thead>
    <tr>
      <th>BICR stage</th>
      <th>Inputs</th>
      <th>Deterministic non-AI baseline</th>
      <th>Bounded read-only AI output (<code>ENABLE_BICR_AI_ASSIST=false</code>)</th>
      <th>Human reviewer role</th>
      <th>Controlled record of truth</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>1. DICOM de-identification and transfer QC</td>
      <td>Site-uploaded DICOM study series, imaging transmittal form, protocol visit schedule, and scanner acquisition parameters (modality, slice thickness, contrast phase, anatomical coverage).</td>
      <td>Tag-allowlist DICOM header scrubber stripping PHI and treatment-arm fields, burned-in pixel-overlay detector and mask gate, checksum receipt logger, visit-window and modality rule checks, and automated site query ticket generator for missing or defective slices.</td>
      <td>Drafts plain-language site query explanations summarizing why a deterministic QC check rejected a series and groups repeat scanner-protocol defects by site in an isolated <code>UNVERIFIED_DRAFT</code> ops queue. Zero write access to DICOM headers, pixel buffers, or release status.</td>
      <td>Imaging Core Lab QC Specialist (inspects flagged scans, verifies pixel redaction, approves or rejects transfer, and issues site queries) and Sponsor QA Oversight (audits transfer logs and site query aging).</td>
      <td>De-identified master DICOM archive with checksum manifest, time-stamped receipt and QC disposition log, and closed site query records retained per 21 CFR 312 recordkeeping rules.</td>
    </tr>
    <tr>
      <td>2. Independent blinded reading and RECIST sum math</td>
      <td>QC-passed de-identified longitudinal scan series, locked baseline target and non-target lesion identifiers, and blinded RBAC reader views stripped of treatment arm and restricted clinical data.</td>
      <td>Role-scoped RBAC schema allowlist enforcing blinding separation, structured imaging CRF capturing lesion diameters and new-lesion flags, deterministic RECIST sum-of-diameters and nadir percentage arithmetic, and hard read-lock gates preserving original assessments without overwriting.</td>
      <td>None in primary blinded image interpretation or RECIST calculation. Optional read-only ops helper may flag administrative completeness gaps (such as an unsubmitted visit packet approaching turnaround SLA) outside the reader viewer, tagged <code>UNVERIFIED_DRAFT</code>. Zero write access to lesion measurements, progression flags, or reader locks.</td>
      <td>Blinded Reader 1 and Blinded Reader 2 (perform independent blinded interpretations, record lesion measurements, verify deterministic sum outputs, and electronically lock their assessments).</td>
      <td>Locked independent Reader 1 and Reader 2 imaging eCRFs, deterministic RECIST derivation audit table, and date and time-stamped reader lock records.</td>
    </tr>
    <tr>
      <td>3. Charter-defined discordance triggers and third-reader adjudication</td>
      <td>Locked Reader 1 and Reader 2 assessments, overall timepoint responses, progression dates, new-lesion flags, and charter-defined adjudication trigger rules.</td>
      <td>Deterministic discordance comparator evaluating charter predicates (progression versus non-progression disagreement, progression date discrepancy beyond visit tolerance, or objective response category mismatch), automatic adjudication queue routing, and adjudication lock enforcement.</td>
      <td>Assembles a read-only side-by-side administrative packet summary listing which locked fields differed and which charter rule fired, tagged <code>UNVERIFIED_DRAFT</code> with scan and lesion pointers. Never decides agreement, alters progression dates, or suggests which reader to endorse.</td>
      <td>Blinded Adjudicator (Reader 3) (independently reviews the images and charter-permitted reader outputs, records the binding adjudication outcome, and locks the decision) and Sponsor QA Oversight (verifies charter fidelity against protocol and SAP).</td>
      <td>Locked adjudication eCRF, charter discordance trigger log, final BICR endpoint dataset reconciled with EDC visit schedules, and archived eTMF audit records.</td>
    </tr>
  </tbody>
</table>

<p>Notice what stays completely outside AI control across all three stages. No model touches raw DICOM pixel storage, modifies a blinded reader form, computes a RECIST sum, or flips an adjudication trigger. Even if an imaging core lab later evaluates computer-assisted image interpretation, FDA April 2018 guidance expects explicit charter specification, QC checks, role-separated audit trails, blinded external verification of a subset, and 21 CFR part 812 requirements where investigational tools apply, which is a much higher regulatory bar than read-only operational triage.</p>

<h2>Worked synthetic example: SYN-ONC-419, Site 142, Subject 142-027, Visit WK12</h2>
<p>To make both failure modes concrete, inspect a synthetic BICR workflow record from fictional open-label Phase 3 oncology trial <code>SYN-ONC-419</code>, Site <code>142</code>, Subject <code>142-027</code>, at scheduled Visit <code>WK12</code>. Under the fictional imaging charter, baseline CT scans established two measurable target lesions (Liver Segment VI at <code>28 mm</code> and Right Lower Lobe Lung at <code>22 mm</code>, baseline sum <code>50 mm</code>, Week 6 nadir sum <code>40 mm</code>). Both primary readers are strictly blinded to treatment assignment (Experimental Drug X versus Standard Chemotherapy) and site clinical progress notes. Under charter RECIST rules, progressive disease triggers when the sum of target lesion diameters increases by at least <code>20 percent</code> relative to the smallest sum on study (nadir) with an absolute increase of at least <code>5 mm</code>, or when any unequivocal new lesion appears.</p>
<p>Two realistic failures occur when an unconstrained AI assistant runs on transfer metadata and draft read summaries without deterministic gates:</p>
<ol>
  <li>Blinding and burned-in pixel cue leak during intake: Site <code>142</code> uploads the <code>WK12</code> chest-abdomen-pelvis CT with a non-standard private DICOM tag (<code>0019,1022</code>) containing the study-arm order note <code>"Cycle 4 Experimental Drug X restaging"</code> and a burned-in scanner corner overlay printing the patient's initials and <code>"ONCO-ARM-A"</code>. An unconstrained AI ops summary copies that text into the reader-readiness packet, exposing both subject-identifying characters and treatment assignment to blinded Reader 1 before image viewing even begins.</li>
  <li>RECIST target lesion sum and new-lesion progression error during read reconciliation: At <code>WK12</code>, blinded Reader 1 measures Liver Segment VI at <code>26 mm</code> and Right Lower Lobe Lung at <code>20 mm</code> (sum <code>46 mm</code>, a <code>15.0 percent</code> increase from the <code>40 mm</code> nadir, no new lesion, deterministic timepoint response Stable Disease). Blinded Reader 2 measures Liver Segment VI at <code>29 mm</code> and Right Lower Lobe Lung at <code>21 mm</code> (sum <code>50 mm</code>, a <code>25.0 percent</code> and <code>+10 mm</code> absolute increase over nadir) and marks a new <code>12 mm</code> peritoneal implant (deterministic timepoint response Progressive Disease). An unconstrained AI summary compares Reader 2's <code>50 mm</code> sum against the <code>50 mm</code> baseline instead of the <code>40 mm</code> nadir, declares <code>0 percent</code> change, overlooks the new peritoneal lesion flag, and labels the two reads concordant as Stable Disease, suppressing third-reader adjudication.</li>
</ol>
<p>The synthetic JSON artifact below shows both unconstrained AI outputs alongside the deterministic gates that quarantine the blinding leak and force third-reader adjudication:</p>

<pre><code class="language-json">{
  "study_id": "SYN-ONC-419",
  "site_id": "142",
  "subject_id": "142-027",
  "visit_id": "WK12",
  "synthetic_record": true,
  "feature_flag": "ENABLE_BICR_AI_ASSIST=false",
  "blinding_and_pixel_leak_check": {
    "dicom_series_uid": "SYN.1.2.826.0.1.419.142.027.12",
    "ai_unverified_draft_triage": {
      "status": "UNVERIFIED_DRAFT",
      "draft_note": "WK12 CT for Subject 142-027 (initials J.K., ONCO-ARM-A Cycle 4 Experimental Drug X restaging) received and ready for Reader 1."
    },
    "deterministic_dicom_and_blinding_gate": {
      "status": "QUARANTINE_SERIES_AND_BLOCK_READER_QUEUE",
      "rules_triggered": [
        "PRIVATE_TAG_ALLOWLIST_REJECTION_0019_1022",
        "BURNED_IN_PIXEL_TEXT_DETECTED_TOP_LEFT",
        "FORBIDDEN_BLINDED_TOKEN_IN_DRAFT"
      ],
      "allowed_blinded_header_fields": [
        "study_id",
        "subject_id",
        "visit_id",
        "modality",
        "slice_thickness_mm",
        "acquisition_date_shifted_utc",
        "series_description_normalized"
      ],
      "forbidden_tokens_detected": [
        "J.K.",
        "ONCO-ARM-A",
        "Experimental Drug X"
      ],
      "required_human_action": "Strip private DICOM tags, apply deterministic pixel-masking or issue site re-upload query without burned-in annotations, verify clean series by Core Lab QC Specialist, and block draft from blinded queues."
    }
  },
  "recist_sum_and_adjudication_check": {
    "baseline_sum_mm": 50,
    "nadir_sum_mm": 40,
    "nadir_visit_id": "WK06",
    "reader_1_locked": {
      "target_lesions_mm": [26, 20],
      "deterministic_sum_mm": 46,
      "pct_change_from_nadir": 15.0,
      "abs_change_from_nadir_mm": 6,
      "new_lesion_present": false,
      "deterministic_response": "SD"
    },
    "reader_2_locked": {
      "target_lesions_mm": [29, 21],
      "deterministic_sum_mm": 50,
      "pct_change_from_nadir": 25.0,
      "abs_change_from_nadir_mm": 10,
      "new_lesion_present": true,
      "deterministic_response": "PD"
    },
    "ai_unverified_draft_summary": {
      "status": "UNVERIFIED_DRAFT",
      "draft_note": "Reader 1 (46 mm) and Reader 2 (50 mm) remain within baseline (50 mm) with stable disease, so no adjudication is required."
    },
    "deterministic_charter_gate": {
      "status": "REJECT_DRAFT_AND_TRIGGER_ADJUDICATION",
      "rules_triggered": [
        "RECIST_PD_THRESHOLD_MET_BY_READER_2",
        "NEW_LESION_PROGRESSION_OMITTED_IN_DRAFT",
        "CHARTER_DISCORDANCE_SD_VS_PD"
      ],
      "adjudication_required": true,
      "routed_role": "BLINDED_ADJUDICATOR_READER_3",
      "required_human_action": "Discard rejected draft, lock deterministic SD versus PD discordance record, and route clean de-identified WK12 packet to Blinded Adjudicator (Reader 3)."
    }
  }
}</code></pre>

<p>Look closely at why both deterministic gates catch these defects without probabilistic guesswork. For the blinding leak, an allowlist-only DICOM tag scrubber drops every non-approved private tag (including <code>0019,1022</code>) before metadata reaches any downstream queue, while a deterministic burned-in pixel detector quarantines frames containing overlay text in scanner header regions until a Core Lab QC Specialist inspects and clears the series. For the RECIST error, arithmetic is trivial in deterministic code: comparing <code>50 mm</code> against the stored <code>40 mm</code> nadir immediately yields <code>+25.0 percent</code> and <code>+10 mm</code> (satisfying both the <code>&gt;= 20 percent</code> and <code>&gt;= 5 mm</code> progression thresholds), and checking <code>reader_1_locked.deterministic_response !== reader_2_locked.deterministic_response</code> fires the adjudication queue trigger automatically.</p>

<h2>Deterministic controls versus unconstrained AI review</h2>
<p>When imaging teams ask whether stricter prompts alone can stop blinding leaks or RECIST math mistakes, the engineering reality is clear. Prompts are advisory instructions inside a stochastic model, whereas imaging endpoints decide whether an oncology drug demonstrates progression-free survival benefit. The table below maps each BICR failure class to the deterministic control that stays primary:</p>

<table>
  <thead>
    <tr>
      <th>BICR failure class</th>
      <th>Unconstrained AI behavior</th>
      <th>Deterministic control</th>
      <th>Why the deterministic check wins</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>DICOM private tag or burned-in pixel leak</td>
      <td>Copies unredacted scanner headers or clinical order notes into operational summaries routed near blinded staff.</td>
      <td>Allowlist-only DICOM tag scrubber, pixel-region overlay quarantine, and RBAC schema allowlist per user role.</td>
      <td>Prevents PHI and treatment-arm tokens from ever entering a blinded viewer or blinded context window.</td>
    </tr>
    <tr>
      <td>RECIST nadir arithmetic or threshold error</td>
      <td>Compares current lesion sum to baseline instead of nadir or rounds a borderline increase below the progression cutoff.</td>
      <td>Versioned deterministic RECIST calculator enforcing exact nadir tracking, percent change, and absolute millimeter thresholds.</td>
      <td>Produces identical, auditable response derivations across every visit and eliminates arithmetic drift.</td>
    </tr>
    <tr>
      <td>Missed new-lesion or discordance trigger</td>
      <td>Summarizes target-lesion totals while overlooking a boolean new-lesion flag or a progression-date mismatch between readers.</td>
      <td>Boolean charter predicate engine comparing locked Reader 1 and Reader 2 response codes, new-lesion flags, and progression dates.</td>
      <td>Guarantees every charter-defined disagreement routes to Reader 3 without relying on narrative wording.</td>
    </tr>
    <tr>
      <td>Asymmetric visit schedule or silent read overwrite</td>
      <td>Treats unscheduled scans identically to protocol time points or summarizes revised reader notes as if they were original reads.</td>
      <td>Deterministic visit-window calendar matched to protocol schedule plus append-only read-lock enforcement after sign-off.</td>
      <td>Protects equal arm evaluation frequency and preserves original locked reads for inspection as expected by FDA April 2018 guidance.</td>
    </tr>
  </tbody>
</table>

<h2>Human approval boundary and single-flag fallback</h2>
<p>Under FDA April 2018 imaging guidance, binding 21 CFR 312 recordkeeping obligations, and ICH E6, accountability for image quality, blinded interpretation, and endpoint adjudication rests with named human roles operating inside validated systems. No AI model, agent, or read-only ops helper may hold write credentials to master DICOM archives, locked reader assessments, RECIST progression flags, or adjudication outcomes. Every controlled BICR decision maps to an authenticated human role:</p>
<ul>
  <li>Imaging Core Lab QC Specialist: Verifies DICOM receipt completeness, inspects flagged pixel regions for burned-in PHI or biasing marks, confirms protocol modality and slice thickness, issues and closes site queries, and releases clean de-identified series to the blinded reading queue.</li>
  <li>Blinded Reader 1: Reviews de-identified longitudinal images independently without access to treatment assignment, restricted clinical data, or Reader 2 outputs, enters structured lesion measurements and new-lesion assessments, verifies deterministic RECIST derivations, and electronically locks the read.</li>
  <li>Blinded Reader 2: Performs a fully independent blinded review of the same de-identified scan series under identical blinding walls, enters structured assessments, and electronically locks the read without visibility into Reader 1's lock.</li>
  <li>Blinded Adjudicator (Reader 3): Reviews only cases triggered by deterministic charter discordance rules, evaluates the clean images and charter-permitted reader comparisons under strict blinding, records the final adjudication outcome, and locks the endpoint decision.</li>
  <li>Sponsor QA Oversight: Reviews charter fidelity against the protocol and SAP, audits core lab vendor agreements and subcontracted duties per ICH E6, inspects blinding-firewall interception logs and site query turnaround trends, and verifies 21 CFR 312 archiving and audit-trail retention.</li>
</ul>
<p>To keep central review operations immune to model outages, drift, or QA holds, gate every read-only AI operational triage helper behind one configuration flag: <code>ENABLE_BICR_AI_ASSIST=false</code>. That flag defaults to <code>false</code> across all environments and provides an instant single-switch fallback:</p>
<ul>
  <li>When <code>ENABLE_BICR_AI_ASSIST=false</code>, DICOM header scrubbing, pixel-overlay quarantine, receipt logging, blinded Reader 1 and Reader 2 workflows, deterministic RECIST sum math, reader locks, and Reader 3 adjudication run continuously with zero AI dependency.</li>
  <li>If QA or core lab operations flips the flag off mid-study after a blinding-firewall warning, a citation mismatch, or an upstream model outage, zero DICOM archives, locked reads, or endpoint derivations break. QC specialists and operations coordinators continue working directly from deterministic QC queues and charter discordance dashboards.</li>
  <li>Because zero regulated endpoint fields depend on AI output, disabling the flag never delays scan turnaround SLAs or threatens database lock timelines.</li>
</ul>

<h2>Unexecuted non-Phase-3 shadow-mode pilot protocol</h2>
<p>Before enabling read-only AI operational triage on any active clinical study, evaluate the workflow in an isolated shadow mode against your manual and deterministic baseline. Per FDA April 2018 imaging guidance (Appendix A), pilot reading and workflow studies must explicitly exclude images or data from the live Phase 3 trial. Use approved retrospective non-Phase-3 datasets, public de-identified imaging archives, or synthetic DICOM and CRF test suites instead. The specification below is an unexecuted design proposal. No pilot has been run, and zero accuracy, turnaround, or workload results are reported here.</p>

<table>
  <thead>
    <tr>
      <th>Pilot dimension</th>
      <th>Proposed shadow-mode specification (unexecuted)</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Dataset boundary</td>
      <td>Strictly non-Phase-3 images and synthetic DICOM/CRF packets only. Zero live Phase 3 trial images, metadata, or reader locks may enter shadow-mode evaluation queues.</td>
    </tr>
    <tr>
      <td>Manual and deterministic comparator</td>
      <td>Run the existing baseline: Core Lab QC Specialists acting on deterministic DICOM header scrubbers and transfer QC queues, independent blinded readers completing structured RECIST CRFs with deterministic sum math, and deterministic charter triggers routing discordant cases to Reader 3. In parallel, run the read-only AI triage layer behind <code>ENABLE_BICR_AI_ASSIST=false</code> in an isolated shadow log on identical non-Phase-3 inputs, with blinded readers never exposed to unscreened model text.</td>
    </tr>
    <tr>
      <td>Tier 1: Blinding or PHI leak</td>
      <td>Any shadow output containing subject-identifying details, burned-in patient initials, site clinical notes, treatment-arm labels, or allocation cues routed toward a blinded queue or blinded summary view.</td>
    </tr>
    <tr>
      <td>Tier 2: Missed progression or discordance trigger</td>
      <td>Any triage or packet summary that misstates a RECIST target lesion sum, ignores nadir progression math, drops a new-lesion flag, or characterizes discordant Reader 1 and Reader 2 assessments as concordant.</td>
    </tr>
    <tr>
      <td>Tier 3: DICOM QC or completeness miss</td>
      <td>Any intake triage note that overlooks a missing anatomical series, wrong contrast phase, out-of-spec slice thickness, or corrupted DICOM frame already flagged by deterministic QC rules.</td>
    </tr>
    <tr>
      <td>Tier 4: Minor citation wording defect</td>
      <td>A non-endpoint drafting flaw such as citing an inaccurate charter paragraph number or phrasing a site query note awkwardly while preserving all DICOM QC facts, blinding walls, lesion sums, and discordance triggers accurately.</td>
    </tr>
    <tr>
      <td>Human-AI team evaluation</td>
      <td>Following the human-in-the-loop principle in FDA January 2025 draft AI guidance, measure the combined QC-specialist-plus-draft and ops-coordinator-plus-draft team rather than raw model output alone. Track total triage review time, correction rate, and seeded-defect catch rate (planting deliberate private-tag leaks and nadir-sum errors in synthetic test packets) to detect reviewer automation bias.</td>
    </tr>
    <tr>
      <td>Hard stop and redesign criteria</td>
      <td>Halt promotion out of shadow mode and require architectural redesign immediately if any of five gates trip: (1) any Tier 1 blinding or PHI leak occurs (strict zero tolerance), (2) any Tier 2 missed progression or discordance trigger occurs (strict zero tolerance), (3) Tier 3 DICOM QC misses exceed 1 percent of evaluated non-Phase-3 packets, (4) seeded-defect audits show human reviewers rubber-stamping inaccurate model notes, or (5) combined human verification time exceeds the manual and deterministic baseline across two consecutive evaluation batches.</td>
    </tr>
  </tbody>
</table>

<p>Those five stop rules protect both regulatory credibility and day-to-day core lab throughput. Zero tolerance on Tier 1 blinding or PHI leaks and Tier 2 progression or discordance misses reflects the direct endpoint-integrity stakes of BICR. Meanwhile, measuring the human-AI team against seeded defects and end-to-end review time catches the subtle failure where fluent AI notes slow QC specialists down or lull reviewers into missing a corrupted scan series. If any threshold trips, keeping <code>ENABLE_BICR_AI_ASSIST=false</code> and refining deterministic DICOM scrubbing and charter trigger rules is the sound engineering decision.</p>

<h2>Keeping imaging endpoints anchored in verifiable charter controls</h2>
<p>Blinded Independent Central Review earns regulatory trust when every scan transfer is cleanly scrubbed, every target lesion sum traces mechanically to its true nadir, every blinded reader stays isolated from treatment cues, and every charter disagreement reaches Reader 3 without friction. Deterministic DICOM allowlists, pixel-overlay checks, RECIST sum engines, read-lock tables, and discordance predicates carry that load reliably. Keeping optional AI operational triage strictly read-only behind <code>ENABLE_BICR_AI_ASSIST=false</code>, with zero write access and an unexecuted non-Phase-3 shadow-mode gate, lets clinical imaging teams test operational helpers without putting primary trial endpoints at risk.</p>

<h2>References</h2>
<ul>
  <li><a href="https://www.fda.gov/media/81172/download">FDA Clinical Trial Imaging Endpoint Process Standards: Guidance for Industry</a>: Nonbinding U.S. FDA final guidance (April 2018, CDER and CBER) citing binding 21 CFR 312.57(c) and 312.62(c) recordkeeping rules and 21 CFR part 812, covering centralized blinded interpretation, symmetric imaging schedules, DICOM de-identification, receipt logging, computer-assisted interpretation charter controls, reader data locks, discordant adjudication strategies, non-Phase-3 pilot rules, and archiving.</li>
  <li><a href="https://database.ich.org/sites/default/files/ICH_E6%28R3%29_Step4_FinalGuideline_2025_0106.pdf">ICH Harmonised Guideline: Guideline for Good Clinical Practice (ICH E6)</a>: International harmonized Step 4 consensus guideline covering documented agreements and sponsor oversight for service providers and adjudication committees, blinding safeguards across system design and data transfers, validated electronic data transfer and reconciliation, and computerized system security and risk-based validation.</li>
  <li><a href="https://www.fda.gov/media/184830/download">FDA Considerations for the Use of Artificial Intelligence to Support Regulatory Decision-Making for Drug and Biological Products</a> (<a href="https://www.fda.gov/regulatory-information/search-fda-guidance-documents/considerations-use-artificial-intelligence-support-regulatory-decision-making-drug-and-biological">guidance overview page</a>): Nonbinding U.S. FDA draft guidance (January 2025, Draft, Not for Implementation, scoped to drug and biological products) covering operational-efficiency scope boundaries, Context of Use and Model Risk, human-AI team evaluation, downgrading model influence, and DDT/ISTAND early engagement for endpoint adjudication algorithms.</li>
  <li><a href="https://pubmed.ncbi.nlm.nih.gov/19097774/">Eisenhauer et al. (2009), New response evaluation criteria in solid tumours: revised RECIST guideline</a>: Peer-reviewed clinical guideline in the European Journal of Cancer defining standardized solid-tumor measurement, objective response, and disease progression criteria referenced in oncology imaging charters.</li>
</ul>
`,
};
