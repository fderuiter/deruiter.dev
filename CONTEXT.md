# Portfolio Domain Context & Glossary

## Delivery Coordination & Issue Governance

- **Governing Map**: A non-executable epic or specification that defines a workstream's boundaries, outcomes, and child tickets. A governing map is not part of the agent work frontier and remains open until its child outcomes are complete.
- **Executable Leaf**: A context-window-sized ticket that delivers one independently verifiable outcome and may be claimed by an agent when all of its hard blockers are closed.
- **Hard Blocker**: An unfinished ticket whose outcome is genuinely required before useful work can begin on another ticket. Hard blockers are represented with native issue dependencies; preferred order alone is not a blocker.
- **Coordination Relationship**: A non-blocking overlap between tickets that share an integration surface, validation environment, or product journey. Coordination relationships describe merge order and handoff expectations without removing tickets from the parallel frontier.
- **Agent Frontier**: The set of unassigned executable leaves with no open hard blockers and no requirement for human-only authority.
- **Human Gate**: A ticket requiring human authorization, protected credentials, destructive cloud action, production promotion, or subjective real-device validation. Human gates are prepared with reproducible evidence before being handed to a person.
- **Completion Evidence**: The commit, pull request, automated results, deployment observation, or human sign-off demonstrating that every acceptance criterion of a ticket is satisfied.

## Agent Tooling & Workflow Capabilities

- **Canonical Agent Skills**: The authoritative, shared catalog of engineering and repository operational skills tracked in `.agents/skills/`, defining structured workflows (such as triage, test-driven development, bug diagnosis, ticket decomposition, prose review, local app driving, and pull-request stewardship) consumed natively by general agent runtimes.
- **Bridged Skills**: Canonical agent skills mapped from `.agents/skills/` into a tool-designated directory (such as `.claude/skills/`) through relative Git symbolic links, enabling single-directory agent tools to discover and run shared workflows without content duplication or synchronization drift.

## Release Branches

- **`main`**: The sole long-lived integration and stable release branch, and the only Vercel production source.
- **`dev`** (retired): The temporary consolidation branch that carried the combined Jules PR work. It merged into `main` in #1029 and no longer exists (ADR 0050). Never a target for new work.
- **Topic Branch**: A short-lived branch cut from `main` for one change and merged into `main` after its pull request gates pass.

## Logical Proof Workspace

### Deductive Inference Rules

Formal inference rules used to derive logical steps from valid premises:

- **Modus Ponens (MP)**: Given $P$ and $P \to Q$, derives $Q$.
- **Modus Tollens (MT)**: Given $P \to Q$ and $\neg Q$, derives $\neg P$.
- **Hypothetical Syllogism (HS)**: Given $P \to Q$ and $Q \to R$, derives $P \to R$.
- **Disjunctive Syllogism (DS)**: Given $P \lor Q$ and $\neg P$, derives $Q$ (or given $P \lor Q$ and $\neg Q$, derives $P$).
- **Clausal Resolution (Res)**: Given $(A \lor B)$ and $(\neg A \lor C)$, cancels complementary literals to derive the resolvent $(B \lor C)$.
- **Conjunction Introduction / Elimination ($\land$-Intro / $\land$-Elim)**: From $P$ and $Q$ derive $P \land Q$; from $P \land Q$ derive $P$ or $Q$.
- **De Morgan's Laws**: $\neg(P \land Q) \iff (\neg P \lor \neg Q)$ and $\neg(P \lor Q) \iff (\neg P \land \neg Q)$.
- **Reductio Ad Absurdum / Contradiction (RAA)**: Assuming $P$ leading to $\bot$ (contradiction) derives $\neg P$.

### Proof Graph Elements

- **Premise Node**: An axiomatic starting hypothesis or given system invariant.
- **Rule Operator / Inference Application**: A deductive step linking premise inputs to a derived conclusion via a formal inference rule.
- **Derived Lemma Node**: A valid proposition proven from preceding premises/lemmas.
- **Target Invariant / Goal Node**: The target theorem or system invariant to be formally discharged (Q.E.D.).

### Verification & Diagnosis

- **Deduction Ledger**: A chronological, step-by-step mathematical proof table documenting step number, formula, applied rule, input premise lines, verification state, and software engineering meaning.
- **Fallacy Engine**: AST-level diagnostic checker that detects invalid deductions (e.g., Affirming the Consequent, Denying the Antecedent, Incompatible Literals, Circular Dependencies) and generates counterexample truth tables.
- **Soundness Checker**: Formal verification evaluator ensuring the proof DAG is acyclic, well-typed, and all inferences are mathematically sound.

### Curriculum Tiers & Domains

- **Foundations of Deductive Logic**: Direct & indirect inferences (Modus Ponens, Modus Tollens, De Morgan's, Disjunctive Syllogism) mapped to compiler & CI/CD invariants.
- **Distributed Systems Consensus**: High-assurance invariants (Raft Leader Election, Two-Phase Commit Atomicity, Quorum Overlap, Split-Brain Prevention).
- **Concurrency & Memory Safety**: Deadlock freedom via clausal resolution refutation, lock-free wait graph cycle elimination, bounded buffer memory safety.
- **Custom Invariant Studio**: User-authored propositions and premises sandbox with live syntax parsing, proof builder, automated SAT/tableau solver verification, and multi-format exports.

## CRF Studio (Clinical Form & Protocol Designer)

### AI-assisted design review

- **CRF Agent Proposal**: A typed, reviewable candidate change to synthetic study design metadata at a specific draft revision. It has no authority to change the study until the author accepts it.
- **Deterministic Finding**: A reproducible result from a named schema, rule, linter, or simulator version against a specific study revision. Its conclusion is limited to the rule actually executed.
- **Source-Backed Fact**: A statement tied to a reviewable source location or a named, versioned standards or catalog entry; its application to the current study still requires human review.
- **Model Hypothesis**: An inferred requirement or explanation that lacks sufficient source or deterministic proof and remains marked for review.
- **CRF Agent Entitlement**: A separately granted permission to request AI design proposals; it does not grant admin access or change anonymous manual editing rights.

### Clinical Data Architecture & CDISC Standards

- **CDASH (Clinical Data Acquisition Standards Harmonization)**: CDISC standard establishing basic rules for clinical data acquisition and standard variable names (e.g. `DM`, `VS`, `AE`, `CM`, `LB`).
- **NCI Thesaurus Controlled Terminology**: Standardized biomedical concepts and C-codes (e.g. C66731 for the Sex codelist, C49487 for the term No). A codelist CDISC publishes carries its NCI codelist code from the CDISC CT package; a sponsor-defined codelist (such as AE causality) carries none.
- **CDISC Conformance & Regulatory Validation Engine**: Automated regulatory rule engine validating dataset variable names (length <= 8 characters), core CDASH requirements (HR/O/R), NCI Thesaurus CT codelist codes, and ISO 8601 date formats adhering to FDA and PMDA Technical Conformance Guides with 1-click automated remediation.
- **CDISC ODM-XML v1.3.2**: International vendor-neutral XML format representing clinical metadata (`MetaDataVersion`, `StudyEventDef`, `FormDef`, `ItemGroupDef`, `ItemDef`, `CodeList`).
- **HL7 FHIR Structured Data Capture (SDC)**: FHIR R4/R5 Questionnaire resources for EHR-to-EDC clinical data interoperability.

### AST Logic & Calculation Engine

- **Safe Recursive Descent AST**: Zero-eval mathematical formula evaluator supporting arithmetic operators, functions (`round`, `sqrt`, `abs`, `max`, `min`), and clinical derivations (BMI, Mosteller BSA, eGFR, RECIST 1.1 SLD % change, QTc).
- **Dynamic Edit Checks**: Cross-field conditional triggers for showing/hiding questions, dynamic mandatory flags, boundary checking, and discrepancy query firing.
- **Logic Dependency DAG (Rule Graph)**: Directed Acyclic Graph modeling cascading edit check trigger fields, rule operators, action targets, and circular dependency detection.

### Part 11-Style Electronic Data Capture (EDC) Simulation

- **Multi-Role Simulation**: Role-based access control modeling Site Coordinator (data entry), Principal Investigator (e-signature & review), CRA Monitor (SDV & discrepancy management), and Data Manager.
- **Subject Status Matrix**: Medidata Rave / Veeva Vault CDMS style 2D matrix visualizing multi-subject longitudinal visit progression and form completeness (Complete, Incomplete, Locked, Open Query, SDV Verified).
- **Source Data Verification (SDV)**: CRA clinical monitoring activity verifying that electronic data captured in the EDC accurately reflects raw subject medical records / source charts.
- **Reason for Change Prompt**: Mandatory justification audit prompts when modifying existing clinical data points.
- **Chronological Audit Log (simulation)**: Timestamped record tracking previous value, new value, user identity, role, and justification. It lives in browser state, so it is append-only by convention, not tamper-proof.
- **Electronic Signatures (simulation)**: Simulated investigator sign-offs for review and data lock. Each records who signed, when and why, with a random reference token. Nothing is hashed or signed with a key, so they are not Part 11 electronic signatures.
- **Universal CRF Specification (`.crf.json` / `.crf.yaml`)**: The canonical, human-readable, and machine-verifiable clinical protocol schema defined via strict Zod validation that acts as the single source of truth across Web Studio and CLI tooling, with exports to CDISC ODM-XML 1.3.2, HL7 FHIR SDC, SAS, R, and Docx/PDF. The exports are not guaranteed to be lossless.
- **Unified Clinical Protocol Business Logic Engine (`StudyProtocolEngine`)**: A pure, framework-agnostic functional service and command reducer encapsulating all clinical protocol mutations, AST dependency reconciliation, Schedule of Activities (SoA) synchronization, CDISC CDASH 2.2 invariants, and multi-standard exports across both Web Studio and CLI environments.
- **Context-Aware Tri-Pane Workspace**: A fluid 3-column clinical IDE layout composing the Study Spine & Library (Left), WYSIWYG Canvas or Bi-Directional Grid (Center), and Dynamic Context-Aware Inspector (Right), eliminating tab-switching during form and rule design.
- **Study Spine**: A unified left-hand study navigation tree representing the longitudinal trial timeline (Screening ➔ Baseline ➔ Treatment Cycles ➔ Follow-up) paired with a drag-and-drop Global Library of standardized clinical forms and smart blocks.
- **Clinical Smart Blocks**: Compound, pre-validated collections of CDASH/SDTM variables (e.g. `/vitals`, `/recist`, `/conmeds`, `/lab-panel`) that drop onto the canvas with standard variable names, unit definitions, NCI Thesaurus CT mappings, and pre-wired AST edit checks.
- **In-Canvas Slash Commands**: A keyboard-first Notion-like block inserter invoked via `/` in canvas blanks, enabling rapid drop-in of clinical widgets, smart blocks, and sections without taking hands off the keyboard.
- **Natural Language Logic (NLL)**: A plain-English, visual sentence-based conditional logic builder (`[IF] [Field] [Operator] [Value] ➔ [ACTION] [Target]`) that lowers into safe AST execution rules without manual pseudo-code syntax.
- **Visual Logic Wires**: An interactive canvas wiring mode (Figma-style node connection) allowing clinical designers to visually drag connection bezier wires from option triggers to dependent sections and fields.
- **Bi-Directional Grid View (Spreadsheet Mode)**: A high-density, dual-mode tabular view of form and variable metadata (OIDs, labels, data types, unit lists, core tiers) enabling bulk biostatistical editing with instant two-way synchronization to the visual canvas.
- **In-Builder Split-Screen Live Simulator**: A zero-friction split-screen EDC preview pane docked alongside the active WYSIWYG builder, providing live reactive evaluation of AST formulas and validation rules against mock subject data in real time.
- **Dependency Web Sentinel**: A proactive dependency graph analyzer that intercepts field and variable deletions or renames, calculating blast radius across edit checks, calculations, SoA matrices, and cross-visit rules with 1-click safe refactoring.
- **Time-Machine Visual Diffs**: An interactive protocol version slider that computes and visually highlights structural additions (green), deletions (strikethrough red), and field modifications (amber) for 21 CFR Part 11 amendment governance.
- **In-Studio Clinical Omnibar (Cmd+K)**: A contextual command launcher over the canvas providing instant access to master dictionary lookups (MedDRA/WHODrug), domain scaffolding, rule synthesis, and navigation without modal context-switching.
- **Document-Driven Clinical CLI & TUI Guided Wizard (`crf` / `scripts/crf.ts`)**: A zero-dependency developer and clinical data management CLI tool providing an interactive step-by-step TUI authoring wizard (`crf wizard` / `crf init`) alongside atomic scriptable subcommands (`validate`, `add form`, `add field`, `export`, `diff`, `info`) adhering to ANSI document rendering, machine-readable JSON flags, and dry-run safety rails.
- **Study command line (`study` / `scripts/study.ts`)**: The terminal side of the Clinical Study Studio. It runs the same study workspace operations the screens call: `study import` opens a USDM v4 file as a workspace (asking for a study version and design when there is more than one), `study info` reports a saved workspace and `study export` writes its USDM back out. A named file must exist, `--json` prints one object, and exit codes are 0 ok, 1 findings, 2 bad input, 3 revision conflict. `study crf` runs the CRF CLI.
- **Interactive Clinical Study Authoring Wizard (`WorkflowWizardModal.tsx` & `crf wizard`)**: A 5-stage interactive guided authoring system spanning protocol profile configuration, CDASH domain selection, Schedule of Activities visit matrix planning, AST calculation/edit check enablement, and regulatory conformance auditing with 1-click studio deployment and dual-mode CLI/UI parity.
- **In-Studio Interactive Terminal Drawer (`StudioTerminal.tsx`)**: An embedded terminal console inside the Web Studio enabling real-time bidirectional state synchronization where terminal CLI invocations update the visual canvas dynamically and visual elements offer 1-click CLI command reproduction.
- **2-Tier Resilient Studio Header**: An architectural header structure separating study-level branding and utility controls (Tier 1) from 6-mode segmented navigation and workspace visibility toggles (Tier 2), preventing text and control collisions across all viewport widths.
- **Executive Form Health Dashboard**: An interactive telemetry summary in the Inspector presenting CDASH conformance score, total variable counts, SDV readiness, and domain settings when no individual field is selected.
- **Progressive Micro-Toolbar**: A contextual, floating action bar on clinical canvas cards that selectively surfaces column width steppers, inline label editors, and deletion controls only during active hover or focus states.
- **Studio Scoped Theming**: The container-level theme isolation pattern applied to interactive workspaces (such as CRF Studio via `[data-studio-theme="light"]` / `[data-studio-theme="dark"]`) using CSS custom property cascades and standard palette utilities without altering the document root or leaking light mode tokens into the global dark-mode frame.

## Mobile Touch & Responsive Architecture

### Multi-Modal Mobile Stack

- **Mobile Stack View**: A segmented view navigation paradigm for complex desktop studio tools (CRF Studio, Proof Canvas, Neuro Simulator) that decomposes multi-column desktop layouts into discrete, focused views (e.g. Canvas, Inspector, Ledger, Terminal) accessible via bottom tab bars on screens < 768px.
- **Canvas-Priority Auto-Dock**: A responsive workspace layout protocol on tablet and compact screens (`768px` to `1199px`) that collapses sidebar panels into floating overlay drawers to preserve 100% width for the multi-column clinical canvas.
- **Slide-Up Action Sheet (Bottom Sheet)**: A mobile modal drawer pattern used for widget palettes, command inputs, and tool selectors that slides up from the bottom of the viewport with backdrop blur and swipe-to-dismiss capabilities.
- **Horizontal Overflow Invariant**: The structural requirement that all rendered pages, canvas elements, tables, and overlays must satisfy `element.scrollWidth <= element.clientWidth` to prevent unintended horizontal scrolling or layout tearing on mobile viewports (320px to 480px).

### Virtual Gamepad & Canvas Ergonomics

- **Viewport-Budgeted Game Shell (Single-Screen Viewport Fit)**: An arcade cabinet container layout standard that dynamically clamps game canvas heights to available vertical viewport space (`100dvh` minus safe-area insets, HUD bar, and touch controls dock) on mobile and tablet screens, ensuring that the canvas, game HUD, and interactive touch controls fit completely within a single screen fold with zero page scrolling required during active gameplay.
- **Archetype-Based Control Docks**: A structured taxonomy of four standardized responsive touch control layouts (`DpadActionDock`, `TwinStickAimDock`, `BezelClusterDock`, `ActionStripDock`) providing accessible 48×48px minimum touch targets, pointer capture, active tactile animations (`scale-[0.96]`), and Web Audio synthesis for different arcade game genres.
- **Virtual D-Pad**: An on-screen, high-contrast touch controller component with minimum 48x48px directional buttons supporting rapid touch/mouse down-up events, haptic/audio feedback, and pointer capture for responsive action in arcade games.
- **Canvas Touch Action Isolation**: The explicit setting of `touch-action: none` or `touch-action: pan-y` on interactive HTML5 / WebGL canvas elements during active gameplay to prevent touch gestures from triggering browser pull-to-refresh or unwanted page scrolling.
- **Safe Area Inset Adaptation**: Dynamic spacing integration using CSS `env(safe-area-inset-top)`, `env(safe-area-inset-bottom)`, `env(safe-area-inset-left)`, and `env(safe-area-inset-right)` to protect fixed navigation bars, floating buttons, and game controllers from iPhone notches, Dynamic Islands, and mobile home indicator bars.
- **Arcade Safe Zone & Bleed Matrix**: Matrix transformation scaling a core logical game coordinate space with dynamic high-DPI Retina DPR awareness and aspect-ratio bleed rendering.
- **Headless Arcade Engine Lifecycle**: Pure TypeScript framework-agnostic game engine architecture (`init`, `update(dt)`, `render(ctx)`, `destroy`) decoupled from React lifecycles.
- **HTML/DOM HUD Overlay Pattern**: UI design standard placing static game UI, health bars, inventory, and action docks in absolute-positioned responsive HTML/CSS overlays while restricting Canvas rendering to in-world diegetic elements.
- **Unified Arcade Input Manager**: Input abstraction layer normalizing pointer events, keyboard keys, and virtual touch docks into a uniform coordinate and action vector.
- **Deterministic Object Pool**: Zero-allocation memory management mechanism pre-allocating reusable entity instances (projectiles, particles, damage text) to eliminate garbage collection stutters.
- **Field Manual**: The unified instructional and reference dossier available for an interactive application (arcade game cabinet or engineering tool), detailing objectives, controls, rules, pro tips, and engineering lore.
- **Field Manual Registry**: The centralized catalog mapping each application identifier to its canonical Field Manual dossier, rendered uniformly across all experiences via the field manual modal.

## Accessibility Architecture & WCAG 2.1 Compliance

### Continuous Auditing & Enforcement

- **Multi-Tiered Accessibility Guard**: An automated testing hierarchy comprising static invariant analysis (`lib/dx/doctor.ts`), unit component testing (Vitest), and comprehensive end-to-end axe-core browser evaluation (`@axe-core/playwright`).
- **WCAG 2.1 Level AA Conformance Invariant**: The structural requirement that all public routes, interactive modals, drawers, and form controls pass axe-core scans with zero critical, serious, or moderate violations.
- **Internal Developer Tool Boundary**: Clear demarcation excluding CLI developer tasks (`scripts/dx.ts`), database seed scripts, and headless build pipelines from end-user accessibility audits while maintaining strict audit coverage across 100% of user-facing production interfaces.

### Navigation & Focus Management

- **Skip Navigation Link**: An accessible, high-contrast bypass mechanism at the root DOM level (`<SkipToContent />`) enabling keyboard and screen reader users to skip global navigation and jump directly to `<main id="main-content">`.
- **Modal Focus Trap**: An event-controlled keyboard boundary (`useFocusTrap`) that restricts `Tab` / `Shift+Tab` cycling strictly within active dialogs, bottom sheets, or command palettes until dismissed via `Escape` or interactive trigger, automatically restoring focus to the originating element.
- **Dynamic Live Region (Live Announcer)**: An off-screen `aria-live="polite"` / `role="status"` notification hub (`useAnnouncer`) providing timely audio cues for asynchronous state mutations, mathematical proof discharges, telemetry streams, and form validation alerts.
- **Canvas Accessible Alternative**: Contextual screen-reader accessible DOM descriptors, tabular mirrors, and high-contrast status overlays providing equivalent functional information for 2D/3D WebGL and HTML5 canvas experiences.
- **Arcade 3-Pillar Accessibility Protocol**: The unified accessibility standard for interactive arcade games combining 1. Live screen reader state mirrors (`aria-live="polite"`), 2. High-contrast focus rings with keyboard trap safety, and 3. Complete 1:1 keyboard-to-touch input parity.

## Graphics & Context Loss Resilience

### GPU Context Management

- **Responsive Canvas Lifecycle Engine**: A centralized canvas management protocol providing dynamic device pixel ratio (DPR) clamping ($\le 2.0$ on desktop/tablet, $\le 1.0$ on mobile/CRT), zero-division-by-zero touch coordinate normalization, debounced resize handling, and automatic 2D/WebGL context loss recovery.
- **WebGL Context Loss Handler**: An isolated browser event management protocol intercepting `webglcontextlost` (calling `preventDefault()` to enable automatic recovery) and pausing active animation frame loops to guard GPU state.
- **WebGL Context Restoration Lifecycle**: An automated re-instantiation pipeline triggered upon `webglcontextrestored` that re-binds GPU vertex buffers, shader programs, and materials while preserving exact user session state (camera rotation, surface modes, crosshairs, active tools).
- **Canvas 2D Context Resilience**: Event-driven restoration managing HTML5 2D canvas `contextlost` / `contextrestored` events to preserve simulation states and rendering pipelines across mobile tab suspension and GPU power state switches.

## Command Palette Discovery & Intuitive Navigation

### Master-Detail Search Architecture

- **Command Palette Preview Pane**: A high-density master-detail split-pane preview surface in `CommandPalette.tsx` presenting real-time technical context (tech stack badges, live route status, architectural highlights, capability bullet points) for focused search outcomes.
- **Contextual Preview Metadata**: Structured metadata attached to indexable static navigation routes and case studies (including route category, status badges, tech stack pills, capability highlights, and destination URLs) enabling zero-latency contextual discovery prior to page routing.
- **Progressive ARIA Preview Association**: Accessible WAI-ARIA Combobox 1.2 integration linking active search options to preview descriptors via `aria-describedby`, ensuring screen reader users receive rich contextual metadata without disrupting keyboard traversal speed.
- **Studio Hash State Persistence**: A bidirectional URL hash synchronization mechanism (`window.location.hash`) that preserves and restores active studio sub-modes, inspected entities, and viewport configurations across browser navigation, page reloads, and shared hyperlinks without server roundtrips.

## Documentation Synchronization & Architectural Invariants

### Governance & Drift Management

- **Full-Spectrum Documentation Governance**: The unified taxonomy and policy governing formal OpenAPI contracts (`openapi.json`), compiled TypeDoc markdown references (`docs/`), Architectural Decision Records (`adr/`), and System Architecture blueprints (`ARCHITECTURE.md`), while strictly isolating transient agent traces and scratch notes.
- **Specification Drift**: A desynchronization state where codebase mutations (such as modified route signatures, altered Zod validation schemas, or renamed exported hooks) diverge from committed documentation files or OpenAPI schemas.
- **Transient Scratchpad Boundary**: Strict repository isolation demarcating temporary planning logs, intermediate agent scratchpads, and adversarial testing directories (`.scratch/`, `scratch/`, `tmp/`) from tracked repository documentation and markdown linting pipelines. Curated agent skills (`.agents/skills/`) remain tracked configuration.
- **Lockstep Synchronization Gate**: An automated enforcement mechanism across pre-commit hooks, DX invariant suites, and CI pipelines that asserts zero drift across all public endpoints and exported TypeScript interfaces.
- **Zero-Drift Invariant Gate**: A strict verification rule where CI and pre-commit hooks abort with exit code 1 if any uncommitted documentation mutations, untracked generated markdown files, or undocumented API routes exist.
- **One-Command Auto-Remediation (`npm run doctor:fix`)**: A single idempotent task runner command that synchronizes OpenAPI 3.1.0 specifications (`openapi.json`) and resolves fixable architectural discrepancies across the codebase.
- **Declarative Schema Registry (`lib/schemas.ts` & `lib/zod-to-openapi.ts`)**: The central repository of runtime Zod validation schemas compiled via `z.toJSONSchema()` (`draft-2020-12`) and co-located `createApiHandler` / `withOpenApiContract` metadata into OpenAPI 3.1.0 request payloads, query parameters, and `#/components/schemas/*` definitions.
- **Dynamic Route Discovery**: Automated filesystem scanning traversing `app/**/route.ts` (including `app/api/**`, `/blog/rss.xml`, and `force-static` `$id` JSON Schema endpoints under `app/schemas/**` and `app/fixtures/**`) to assert 100% route and HTTP method coverage in `openapi.json` alongside `typedoc.json` (`entryPointStrategy: "resolve"`) package barrel parity.
- **Vertical Slice Scaffolding (`scripts/dx.ts scaffold`)**: Automated code generation that simultaneously creates route handlers, companion Zod contracts, Vitest unit test suites, and registers entries in `CommandPalette.tsx` and `scripts/generate-openapi.ts` to prevent initial drift.
- **Architectural Decision Record (ADR) Registry**: Sequentially indexed markdown documents in `adr/` capturing immutable, high-context architectural rationale, trade-offs, and invariants.
- **Dual Spec Consumption Model**: Co-location of standard machine-readable schema artifacts (`openapi.json` for CI/linting/tooling) alongside human-readable GitHub-native markdown docs (`docs/`, `adr/`, `ARCHITECTURE.md`) to support both automated validation tooling and frictionless human onboarding.
- **Diátaxis 4-Quadrant Documentation Architecture**: A user-centric documentation standard structuring technical documentation into four mutually exclusive categories: Tutorials (`docs/tutorials/` for onboarding learning journeys), How-To Guides (`docs/how-to/` for task-focused workflows), Reference (`docs/reference/` for machine-compiled TypeDoc and API contracts), and Explanation (`docs/explanation/` for deep architectural concepts and design rationales).

## Defect Remediation & Quality Engineering

### Multi-Layer Defect Detection

- **Multi-Layer Defect Scanner**: A unified verification pipeline combining compile-time static AST analysis, runtime telemetry error monitors, and edge-case property/fuzz test harnesses.
- **Automated Invariant Gate**: A strict pre-commit and CI verification gate that halts builds upon detecting structural anti-patterns, memory leak vectors, unhandled Promise rejections, or API contract violations.
- **Proactive Defect Eradication**: The continuous process of eliminating latent root-cause defects in codebase modules before release, supported by automated regression validation.

### Legacy Triage & Defect Classification

- **Risk & Impact Matrix**: A four-tier defect classification hierarchy (P0: System Crash/Data Loss, P1: Calculation/AST Logic Invariant Failure, P2: Visual/A11y Regression, P3: Cosmetic/Minor) used to prioritize remediation effort.
- **Legacy Module Audit**: Systematic inspection and verification of foundational state and calculation engines to identify and isolate unhandled edge cases, floating-point drift, circular reference traps, or unhandled null states.

### Root-Cause Remediation & Regression Verification

- **Red-Green Remediation Protocol**: The mandatory practice of authoring a failing reproduction test isolating a bug's precise root cause prior to applying architectural fixes, proving the patch's efficacy when the test turns green.
- **Verified Regression Patch**: A comprehensive code modification that eliminates the root structural defect rather than masking symptoms, paired with automated regression tests committed in lockstep.
- **Defect Invariant Gate**: An automated rule in the DX doctor suite ensuring all core modules satisfy mathematical invariants, boundary conditions, error sanitization, and state determinism.

## Layout Integrity & Text-Clipping Invariants

### Container Sizing & Flexbox Boundary Defenses

- **Flexible Container Bounds (`min-h-*` over fixed `h-*`)**: The architectural requirement to utilize minimum height constraints (`min-h-*`, `h-auto`) rather than rigid fixed heights (`h-48`, `h-64`) on content containers, ensuring containers dynamically expand as localized text wraps on narrow viewports.
- **Flexbox/Grid Intrinsic Width Neutralization (`min-w-0` / `min-h-0`)**: The mandatory application of `min-w-0` (or `min-h-0` in vertical flex layouts) on flex and grid children containing text elements, overriding CSS `min-width: auto` to permit proper word wrapping and truncation without layout expansion.
- **Differentiated Word Wrapping**: The structural pattern applying `break-words` (`overflow-wrap: break-word`) to editorial prose and headings, `break-all` / `overflow-wrap: anywhere` to unbroken identifiers/URLs, and horizontal scroll boundaries to complex mathematical AST ledgers.

### Stacking Contexts & Semantic Layer Scale

- **Section Stacking Isolation (`isolate`)**: The explicit application of CSS `isolation: isolate` on composite and layered multi-element sections, scoping internal `z-index` hierarchies and preventing z-index escalation bugs across sibling page components.
- **Standardized Layer Scale**: A bounded system-wide elevation hierarchy (background: `-z-10`, content: `relative z-10`, sticky navigation: `z-40`, modals and search palettes: `z-50`) replacing unmanaged arbitrary z-index values (`z-[9999]`).
- **Dynamic Viewport Height Adaptation (`dvh`)**: The responsive viewport scaling standard utilizing `min-h-dvh` across page wrappers and modal layouts to account for mobile browser dynamic UI expansion (address bars, bottom sheets).

### Defensive CSS & Component Independence

- **Container Query Encapsulation (`@container`)**: The practice of wrapping modular cards and widgets in CSS container contexts (`@container`) so internal layout shifts, font sizing, and flex directions react directly to parent container width rather than global viewport dimensions (`@media`).
- **Tablet-Adaptive Layout Invariant**: The structural layout rule ensuring mid-sized viewports (640px to 1023px) receive dedicated layout composition (e.g. 2-column bento grids, vertical hero console docking with balanced margins, slide-out tablet drawer navigation) preventing the cramped layouts caused by prematurely applying desktop-wide rules to tablet viewports.
- **Dynamic Content Stress Invariant**: The requirement that all text containers and card wrappers maintain visual integrity when populated with edge-case data: localized translations (+40% character expansion), long unbroken URLs/identifiers (100+ characters without spaces), and 200% simulated browser zoom.
- **Design Token Governance**: The architectural enforcement preventing arbitrary inline magic numbers (e.g. ad-hoc `h-[...px]`, `text-[...px]`, `z-[9999]`) in favor of centralized design manifest tokens and responsive clamp scales.

### Production Layout Validation Protocol

- **The 320px Squeeze Invariant**: The mobile boundary stress test validating that all rendered components, interactive studios, and cards operate without text truncation, layout distortion, or horizontal page scrolling on 320px-wide viewports (iPhone SE class).
- **Horizontal Overflow Detector (`right > clientWidth`)**: The automated DOM inspection probe evaluating `element.getBoundingClientRect().right > document.documentElement.clientWidth` across all rendered DOM nodes to catch invisible horizontal layout leaks.
- **WCAG 1.4.4 200% Zoom Restacking**: The accessibility requirement asserting that when browser zoom increases to 200% at desktop viewport widths, all elements dynamically re-stack and expand vertically with zero horizontal clipping or content collision.
- **Real-Device Dynamic Viewport Adaptation**: Verification on real iOS Safari and Android devices confirming proper `min-h-dvh` expansion beneath floating browser bars and accommodation of system-level "Largest" font accessibility preferences.

## Developer Experience (DX) & Tooling Integrity

### Environment & Secret Governance

- **Typed Environment Schema (`lib/env.ts`)**: Declarative Zod validation rules establishing runtime safety and contract isolation between server-side secrets and client-safe public variables (`NEXT_PUBLIC_`).
- **Environment Drift Sentinel**: Automated synchronization mechanism asserting 100% parity between active runtime schema keys and `.env.example` templates without exposing sensitive credentials.
- **One-Command Environment Auto-Sync (`npm run dx env -- --fix` / `npm run doctor:fix`)**: Idempotent task that reconciles environment configuration templates with declared TypeScript schemas.

### Git Hygiene & Conventional Commits

- **Conventional Commits Invariant**: Strict format enforcement (`<type>(<scope>): <subject>`) validating commit message semantics, length limits (<=100 chars), and imperative phrasing across standard types (`feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`, `dx`).
- **Git Guardrail Interceptor (`scripts/git-guardrail.sh`)**: An agent-agnostic shell guard intercepting and blocking destructive git operations (`git push --force`, `git push origin main`, `git reset --hard`, `git clean -f/-fd`, `git branch -D`, `git checkout .`, `git restore .`) across autonomous agent tool invocations and CLI environments, supporting intentional bypass via `ALLOW_DANGEROUS_GIT=1`.
- **Native Git Pre-Push Protection (`.husky/pre-push`)**: An invariant git hook intercepting outgoing push references to block direct pushes targeting `main` from local developer environments, ensuring all changes merge through pull requests.
- **Early Fail-Fast Boundary Enforcement**: The pre-commit pipeline execution policy in `.husky/pre-commit` positioning deep-module boundary linting (`npm run lint:boundaries`) immediately after TypeScript compilation (`typecheck`) and before test execution, failing within ~1.5s on architectural leaks.
- **Husky Commit Guard (`.husky/commit-msg`)**: Pre-commit hook interceptor preventing malformed or unclassified git commits from entering repository history.
- **Interactive Commit Wizard (`npm run dx commit`)**: Guided command-line interface generating compliant Conventional Commits with scope validation and breaking change indicators.
- **Branch Naming Standard**: Team-wide git branch naming convention requiring categorical prefixes (`feat/*`, `fix/*`, `chore/*`, `refactor/*`, `docs/*`, `perf/*`, `dx/*`, `test/*`, `main`).
- **Dual-Tracker Issue Slicing Pattern**: The engineering issue workflow combining local tracer-bullet ticket files (`.scratch/issues/*.md`) for isolated context-bounded autonomous implementation with bi-directional GitHub CLI integration (`npm run dx issues:sync`, implemented in `scripts/sync-issues.ts`; see `docs/agents/issue-tracker.md`), preserving dependency edges, automated triage labels, and verification checklists.

### Static Analysis & Performance Budgets

- **Dead Code & Unused Export Scanner (`lib/dx/dead-code.ts`)**: Fast static AST analysis engine traversing project source files to discover orphaned symbols, unreferenced types, and dead modules.
- **Bundle Chunk Budget Guard (`lib/dx/bundle-guard.ts`)**: Post-build asset analyzer evaluating production gzip and raw byte footprints against hard performance budgets (initial shared <= 400 kB gzip, single chunk <= 350 kB gzip, with per-vendor overrides for lazy-loaded chunks such as `elkjs` <= 500 kB gzip).
- **Workspace IDE Standard (`.vscode/`, `.editorconfig`)**: Centralized editor profiles establishing consistent formatting, TypeScript SDK resolution, Tailwind IntelliSense rules, and one-click debugger profiles across all developer environments.

### Agent-First CLI Ergonomics & Machine-Readable DX

- **Agent-First CLI Standard (Agent DX CLI Scale)**: The architectural standard evaluating CLI surfaces across 7 agent-readiness axes (Machine-Readable Output, Raw Payload Input, Schema Introspection, Context Window Discipline, Input Hardening, Safety Rails, and Agent Knowledge Packaging) ensuring zero parsing friction for autonomous AI agents.
- **Uniform Actionable JSON Envelope (`--json`)**: The standardized programmatic output envelope (`{ success, command, timestamp, durationMs, data, remediations }`) emitted across all DX CLI commands enabling deterministic JSON ingestion without regex heuristics.
- **Autonomous Non-Interactive CLI Bypass**: The design pattern guaranteeing all interactive CLI wizards (`commit`, `scaffold`, `branch`, `setup`) accept comprehensive command-line flags (`--type`, `--name`, `--yes`, `--dry-run`) to execute headlessly in automated environments.
- **Single-Command Actionable Remediation CTA**: Deterministic copy-pasteable shell commands (`npm run doctor:fix`, `npm run dx env -- --fix`) embedded in both ANSI visual output and structured JSON remediation arrays whenever an architectural or environmental invariant fails.
- **Runtime CLI Schema Introspection (`dx describe` / `--help --json`)**: Self-describing command discovery protocol exposing complete command specifications, option types, default values, mutability indicators, and payload schemas as JSON at runtime.

## Study Data Pipeline

- **Study Definition**: The protocol design read from a USDM v4 study document, including arms, planned visits, and the schedule of activities. It contains no subject observations.
- **Schedule of Activities**: The protocol's mapping of planned activities to visits. An activity may define measurements, while a visit supplies planned timing and its allowed window.
- **Screened Subject**: A synthetic person who has consented and entered screening, whether or not they later qualify for randomization. `nSubjects` counts screened subjects; avoid _enrolled subject_ for this whole group.
- **Randomized Subject**: A screened subject assigned to one of the study's protocol arms. Only randomized subjects can have study treatment exposure.
- **Collected Record**: A synthetic source observation or event produced for one subject before SDTM tabulation. Each record has a stable collected-source identifier for later lineage; it is distinct from an SDTM or analysis record.
- **Consent Date**: The complete date on which a synthetic subject enters the study. No visit may precede it; partial dates belong to selected source observations, not consent.
- **Safety Set**: Subjects who received at least one dose of study treatment, classified by treatment received. Represented by `SAFFL` in ADSL.
- **Full Analysis Set**: Randomized subjects who received at least one dose, classified by assigned treatment. DEMO-301 represents this population with `ITTFL`; avoid treating all randomized subjects as the Full Analysis Set.
- **Efficacy Evaluable Set**: Full Analysis Set subjects with a usable baseline and at least one postbaseline efficacy assessment. Represented by `EFFFL`.
- **Baseline Assessment**: The last eligible nonmissing measurement for a subject and parameter at or before first dose; a measurement at the designated Baseline visit on first-dose day is eligible.
- **Analysis Visit**: A protocol visit to which an observed measurement is assigned for analysis using the visit's allowed timing window. Scheduled and unscheduled measurements can both be assigned.
- **AE-Related Treatment Discontinuation**: A treatment withdrawal attributed to an adverse event and corroborated by both the adverse-event action and the subject's disposition record.
- **Treatment-Emergent Adverse Event**: An adverse event whose observed or explicitly imputed start falls from first dose through the study's post-treatment safety window, before last known contact.
- **Censoring Record**: The subject contact or disposition record that supplies the end of observed time when the specified event has not occurred.
- **Number at Risk**: The subjects whose time to event or censoring (ADTTE `AVAL`) is on or after a given day. A subject censored on a day is still at risk on that day; the Kaplan-Meier figure reports it on each scheduled visit day.
- **LOCF Sensitivity Row**: A clearly flagged analysis row that carries an earlier postbaseline value into a missing planned visit for sensitivity analysis; it is not a primary observed assessment.
- **Reporting Event**: Everything a run reports, as an ARS 1.0 reporting event: analysis sets, groupings, data subsets, methods, analyses, outputs and their results. It is declared as data and holds no timestamps. Its file validates against the official ARS 1.0 JSON schema; the lineage that links each result to its ADaM rows is written beside it as the result lineage file.
- **Analysis Result**: The value of one operation of one analysis for one combination of groups, such as the mean age in the Placebo arm. It names the ADaM rows it was computed from: the ADSL rows of its population (the denominator) and the records it counted or summarised. A displayed table cell shows one or more analysis results.

## Synthetic Reliability, Telemetry & Watch Emulation

### Headless Synthetic Journey Probing

- **Headless Synthetic User Probes**: Continuous real-browser Playwright test probes (`__tests__/e2e/synthetic-probes.spec.ts`) validating 9 critical end-to-end user journeys (probes numbered 1–6 and 8–10), run on Chromium by the scheduled workflow (`.github/workflows/synthetic-probes.yml`): Pretext text layout rendering, Spotlight Command Palette traversal and fuzzy search routing, Proof Assistant DAG theorem verification and export, Arcade Canvas 2D engine lifecycle, Telemetry API ingestion with schema rejection guards, Patrol Shift dispatch to debrief, canonical host redirect and metadata parity, the Trial & Error Card Table, and Patty's Drive-Thru.
- **Multi-Device Discovery Matrix**: Cross-platform testing matrix verifying touch interaction, keyboard boundaries, modal focus trapping, and responsive viewport sizing across mobile (375x667, 393x851), tablet (810x1080), and desktop (1280x720) viewports.

### Production Canary Analysis & Health Governance

- **Canary Analysis (manual tooling)**: A library and demo command (`scripts/canary-analyzer.ts`, `npm run canary:eval`) that compares caller-supplied canary and baseline metric windows against fixed thresholds (5xx error rate <= 0.5%, p95 latency <= 800ms, Sentry exception spike ratio <= 2.0x) and returns HEALTHY, DEGRADED or ROLLBACK_REQUIRED. It is not wired into any deployment step: no automatic promotion or rollback exists, and acting on a verdict means a person using Vercel's Instant Rollback (ADR 0051).
- **Telemetry Event Ingestion Guard**: Validated REST API endpoint (`/api/telemetry`) enforcing strict Zod schema parsing, origin sanitization, rate-limiting, and error-boundary isolation on client performance and user interaction metrics.

### Garmin Watch Hardware & Thermal Emulation

- **Garmin Thermal & CPU Telemetry Engine**: Deterministic physical simulation engine (`lib/garmin/engine.ts`, `components/arcade/GarminWatchClient.tsx`) modeling Connect IQ runtime CPU workloads, heat generation curves, passive wrist thermal dissipation, battery discharge profiles, and ANT+ heart rate sensor telemetry under active workload stress.
- **Monkey C Bytecode Emulation Scaffold**: Canvas-driven graphical rendering pipeline emulating high-contrast MIP (Memory-in-Pixel) transflective smartwatch displays, hardware bezel buttons, and Connect IQ OS lifecycle states with zero native C dependencies.

## Scientific & Engineering Editorial Design System

### Visual Identity & Interactive Telemetry

- **Hero Engineering Console**: An interactive, multi-modal hero telemetry component allowing visitors to interactively test and verify domain invariants (AST Premise Discharging in Formal Logic, Part 11-style CDISC audit simulation, and Garmin 32KB Memory Heap Allocation) with contextual handoff links to full interactive studio workspaces.
- **Scientific & Engineering Editorial Design System**: A high-assurance visual and interaction design architecture emphasizing Swiss grid precision, deep architectural graphite surfaces (`#0d0e11`, `#13151a`), crisp hairline structural borders (`rgba(255, 255, 255, 0.08)` / `border-zinc-800`), and semantic status indicators (Precision Amber `#f59e0b`, Emerald `#10b981`, Steel `#94a3b8`) eliminating generic AI tropes (falling collision particles, diffuse neon glows).
- **Dual-Layer Editorial Persona**: An editorial and narrative framework blending warm, self-deprecating storytelling with dry, battle-tested engineering and clinical operations wit as the baseline voice, while using the Dual-Layer Narrative Perspective toggles ("Professional vs. Behind the Scenes") and micro-copy to expose unvarnished, hilarious technical reality.
- **Dual-Layer Narrative Perspective**: The site-wide reading mode (`PersonaProvider`, `lib/persona.ts`) that lets a visitor read every surface in two layers: Professional Mode or Behind the Scenes Mode. The site is a peer engineering showcase written by someone happy in their current role, so neither layer is addressed to hiring audiences (ADR 0047).
- **Professional Mode**: The default reading mode (`"professional"`): a concise overview of technical responsibilities and systems impact. On the career timeline it renders the Professional Summary. Short label `PRO`.
- **Behind the Scenes Mode**: The candid reading mode (`"behind-the-scenes"`): the reality and engineering stories behind the same work. On the career timeline it renders the Behind the Scenes Reality. Short label `STORY`.
- **Legacy Persona Value**: A reading-mode value persisted before ADR 0047 (`LEGACY_SUMMARY_PERSONA_VALUE`, `LEGACY_DEEP_DIVE_PERSONA_VALUE`). It is read under the unchanged `global-persona` key, mapped to its renamed mode, and rewritten; it is never written.
  _Avoid_: Recruiter Mode, Recruiter vs. Reality, Technical Mode, Formal Summary, Hands-On Reality (the retired names of the two layers).
- **The "Make Things Better" Ethos**: The personal philosophy and track record defining Frederick's journey: finding practical solutions to real human problems and leaving every environment better than he found it, from securing free menstrual products in campus bathrooms and serving as university liaison for the Minnesota Vikings Training Camp, to 3D printing MRI brain models at Mayo Clinic, sparking the cultural Laser Loon phenomenon, and engineering intuitive, bulletproof software.
- **System-Agnostic Problem Solver**: The core positioning and ethos defining Frederick not by rigid software titles or academic jargon, but as a pragmatic, relentless troubleshooter who dives into any system (campus initiatives, hospital EHRs, Linux pipelines, smartwatches, or modern web apps) to find fixes, help people out, and make things work smoothly.
- **Plain-Language Clarity Invariant**: The requirement that the primary narrative, headlines, hero copy, and project introductions must pass the "Family & Friends" test, explaining who Frederick is, what was built, why it matters, and why it's cool in clear, relatable, engaging human terms with zero alienating buzzwords before offering optional deep-dive technical telemetry.
- **Systems Dossier & Spec Index**: A numbered engineering project showcase (`SYS-01`, `SYS-02`, `SYS-03`, `SYS-04`) surfacing explicit architectural constraints, test coverage badges, language specs, and direct pathways to deep-dive case studies.

## Resilient Hybrid Fallback Data Architecture

### Serverless Prerender Resilience & Data Sourcing

- **Resilient Hybrid Fallback**: The unified data retrieval strategy implemented in `CaseStudyService` that queries the remote PostgreSQL/Neon database first, seamlessly unions or falls back to static compilation data (`FALLBACK_CASE_STUDIES`) upon missing records or connection errors, and returns `notFound()` for invalid entities rather than failing static builds.
- **Database-Priority Sourcing**: Sourcing protocol where live database records take precedence for matching entity slugs, while any newly introduced or unseeded static case studies in the codebase are automatically appended to the collection.
- **5-Point Discovery Matrix**: The unified multi-surface synchronization invariant linking every first-class case study and interactive tool across Command Palette (`CommandPalette.tsx`), the shared navigation data (`lib/navigation.ts`, which renders the top bar, mobile drawer and footer; ADR 0058), SEO/Sitemap registries (`sitemap.ts`, `seo-metadata.ts`), and Real-Browser Benchmark configs (`page-bench.ts`).
- **Deterministic SSG Telemetry Fallback**: The resilient build-time data acquisition strategy in `lib/github.ts` that gracefully absorbs GitHub API 404/403 rate-limit states during static page prerendering, returning mathematical simulated commit and language telemetry without emitting false-alarm stderr noise.

## Identity, Authentication & Admin Governance

### Edge Authentication & Access Control

- **Next.js 16 Edge Proxy**: The request interception handler (`proxy.ts`) in Next.js 16. It runs only on the admin area and the case study API, where it puts Clerk in front of admin pages and mutating requests and attaches the security headers. Every other route gets its headers and phone redirects from `next.config.ts`. It does not rate limit or hash connections (#3205).
- **Admin & Author Portal**: A dedicated protected workspace (`/admin`, `/api/admin`) providing administrative tools for drafting case studies, modifying editorial content, and inspecting raw analytics telemetry without exposing write capabilities to public visitors.
- **Clerk Edge Middleware Chaining**: The edge pipeline composing `@clerk/nextjs` `clerkMiddleware` with standard HTTP security headers (`applySecurityHeaders`) and privacy-preserving client connection hashing (`generateClientConnectionHash`), enforcing route protection via `createRouteMatcher` while allowing public route bypass.
- **Environment-Gated Admin Authorization**: Server-side access control validating authenticated Clerk identities (`userId`, `emailAddress`) against typed environment variable allowlists (`ADMIN_USER_IDS`, `ADMIN_EMAILS`) declared in `lib/env.ts`.
- **In-Route Access Denied Console**: An in-route 403 authorization boundary surface on `/admin` that gracefully displays an authenticated visitor's Clerk UID, primary email address, and 1-click copyable environment configuration instructions alongside account-switching actions, preventing unhandled server exception crashes and false-alarm Sentry error reports.

## Case Study Domain & Editorial Architecture

### Content Structure & Bidirectional Discovery

- **High-Assurance Systems Case Study Standard**: The canonical seven-section template governing all portfolio case studies ([ADR 0075](adr/0075-seven-section-case-study-template.md), superseding the 5-section structure of ADR 0016): Business Context, Stakeholders, Architecture Views (conceptual, logical, physical), Standards and Enforcement, Compliance Constraints, Quality Metrics, and Outcome. A section may be marked not applicable with a reason, never to fill a missing fact. Studies keep their editorial and narrative fields until sourced section content exists.
- **Bidirectional Project Seam**: The linkage contract ensuring every case study explicitly pairs its external source repository (`github_url`) or primary artifact (e.g. Kaggle notebook) with relevant internal interactive tools or live simulators (`interactive_url`) and vice versa.
- **Multi-Action Hero Bar**: A prominent action header on case study pages rendering primary source links (GitHub repository, Kaggle notebook, PyPI/npm package), live/simulated repository telemetry, and internal interactive studio launcher shortcuts.
- **Platform-Agnostic Source Linking**: A flexible source linkage model gracefully supporting projects where the primary artifact is an external platform (e.g. Kaggle notebook or package registry) rather than a traditional GitHub repository, adapting badges and telemetry without build-time or runtime exceptions.
- **Interactive CLI Developer Sandbox**: The client-side terminal interface (`commands_json`, `playback_json`, `SandboxTerminal`) rendering realistic command outputs and step-by-step playback workflows directly inside case study pages.
- **FluentUI Case Study Easter Egg**: A scoped Office Fluent Design System visual override active on `/case-studies/crf-xl` evoking classic Microsoft Excel taskpane aesthetics without compromising global dark-mode layout integrity.
- **Tracer-Bullet Case Study Rollout**: The phased verification protocol establishing generalized UI contracts and multi-source telemetry first before sequentially integrating, testing, and closing individual case study issues.
- **Per-Study Content Modules**: The deep-module content architecture (`lib/case-studies/`) decomposing the monolithic fallback dataset into private per-study modules (`lib/case-studies/studies/`), each co-locating editorial narrative, architecture diagrams, and terminal sandbox payloads, exposed through a public package entry point (`lib/case-studies/index.ts`) and preserved under `lib/case-studies-data.ts` as a 100% backward-compatible re-export facade.

## Blog & Engineering Dispatch Editorial Architecture

### Scope & Governance

- **`BlogPost`**: The Prisma-backed content type (governed by ADR 0041) representing a single long-form blog post, cross-project, retrospective, or narrative writing that carries no requirement to be anchored to a shippable artifact. Authored via `/admin` through the same content pipeline and sanitization boundary as `CaseStudy`, not as in-repo MDX.
- **Blog/Case-Study Scope Boundary**: The governing distinction (ADR 0041 §2) that a piece requiring a `github_url` or primary artifact to make sense is a `CaseStudy`, while a piece that would still make sense with zero code attached is a `BlogPost`. `BlogPost` never adopts the mandatory High-Assurance Systems Case Study Standard.
- **Systems Dispatch Archive**: The blog's role as the permanent, indexable, RSS-syndicated home for the previously-homeless **Systems Dispatch Newsletter** (`NewsletterService` in `lib/services/newsletter-service.ts`), giving periodic technical retrospectives a permalink instead of only an outbound email.
- **Content Pillar Taxonomy**: The closed six-value enum (`BlogPost.pillar`) organizing all posts (Clinical Data Engineering & CDISC Standards, Formal Verification & AST/Compiler Theory, Accessibility & Cognitive-Reading Engineering, Browser Graphics/Canvas & Game Engineering, Agent-First DX & Tooling, and Field Notes: Make Things Better) each mapped to a tier of the Target Search Intent Hierarchy.
- **`BlogPostReaction`**: The reader-engagement schema mirroring `CaseStudyReaction` exactly (keyed by `blogPostSlug` instead of `caseStudySlug`), providing the blog's entire reader-response surface, deliberately excluding any discussion-forum-style comment system.

## Search Engine Optimization & Discovery Architecture

### Search Strategy & Intent Hierarchy

- **Omni-Channel Tiered Search Funnel**: A three-tier organic discovery architecture that captures broad top-of-funnel traffic via viral cultural asset hubs (Laser Loon vector distribution) and interactive browser utilities (CRF Studio, Proof Workspace, NeuroRecon), seamlessly channeling high-intent visitors toward high-assurance systems case studies, technical dossiers, and peer coffee chats or tech talks (`/schedule`).
- **Target Search Intent Hierarchy**: The structured segmentation of search queries into three distinct intent classes: 1. High-Intent Systems & Peer Engineer Discovery (clinical software architecture, formal verification, embedded systems), 2. Open Creative Commons Asset Distribution (Laser Loon vector downloads, Minnesota state flag submission F277), and 3. Public Web Utility Tooling (online CDASH/ODM-XML validators, deductive logic solvers, FreeSurfer mesh repair).
- **Generative Engine Optimization (GEO) & AEO**: The dual-track search strategy complementing traditional search engine indexation with machine-readable LLM retrieval surfaces (`/llms.txt`, `/llms-full.txt`, and clean markdown endpoints) alongside structured entity authority bindings (`sameAs` profiles) for AI answer engines.
- **Contextual Engineering Bridge**: An accessible in-DOM semantic section embedded beneath interactive games, utilities, and cultural asset hubs linking runtime mechanics to technical case studies and architectural decision records (ADRs) to distribute internal PageRank and convert casual visitors into technical readers.

### Structured Data & Entity Graph Architecture

- **Unified Schema.org `@graph` Engine**: A centralized structured data generator (`lib/seo.ts`) linking all page-level entities (`Person`, `WebSite`, `WebPage`, `BreadcrumbList`, `SoftwareApplication`, `TechArticle`, `VisualArtwork`) into a single interconnected JSON-LD `@graph` with deterministic `@id` URI nodes (`#person`, `#website`).
- **Specialized Schema Dispatcher**: A tier-aware schema generator routing page types to optimal Schema.org definitions (e.g. `VisualArtwork` & `MediaObject` with Creative Commons licensing for graphic design assets like Laser Loon, `WebApplication` for browser-based interactive studios, and `SoftwareSourceCode` / `TechArticle` for deep-dive systems case studies).
- **Expanded Rich Result Suite**: The structured data extension integrating Schema.org `FAQPage` entities into high-value utilities and consultation surfaces to qualify for Google rich snippet accordion expanders.
- **Visible FAQ Accordion Standard**: The accessibility and search governance rule requiring that all `FAQPage` Schema.org structured entities correspond to an accessible, visible `<FAQAccordion />` component rendered in the DOM to comply with Google anti-cloaking guidelines.

### Visual & Media Discovery

- **Tiered Dynamic Social Preview Generator**: The Satori-based OpenGraph and Twitter card rendering pipeline (`lib/og-image.tsx`) providing tier-specific visual presets (`CLINICAL_SYSTEMS`, `FORMAL_VERIFICATION`, `VECTOR_ARTWORK`, `EMBEDDED_SIMULATOR`) with live GitHub telemetry badges and 1200x630 dimension compliance.
- **Multi-Platform Social Preview Standard**: The cross-platform metadata specification guaranteeing high-fidelity rich link previews across iMessage, Slack, LinkedIn, Discord, and WhatsApp, enforcing strict sub-250KB image payloads, branded `theme-color` meta tags, and platform-specific truncation boundaries.
- **Satori Brand Font Cache**: In-memory caching of local WOFF font buffers (`Lexend`, `Geist Mono`) within the Satori OpenGraph rendering pipeline (`lib/og-image.tsx`) to guarantee typographic parity with the live site across social platforms.
- **Technical Dossier Social Chip**: Standardized social preview card metadata elements displaying estimated reading time, publication date, primary language/technology badge, and architecture verification status for deep-dive case studies and blog posts.
- **Google Image Sitemap Extension**: XML image metadata integration in `app/sitemap.ts` attaching image locations, captions, titles, and Creative Commons licensing tags directly to canonical route entries for Google Image Search crawling.

### Semantic Metadata & Search Copy Standards

- **Front-Loaded SERP Optimization Standard**: The metadata authoring rule in `lib/seo-metadata.ts` restricting page titles to 50–60 characters with high-intent primary capability keywords front-loaded before brand suffixes, pairing 140–160 character action-oriented descriptions with active CTR verbs (_Explore_, _Download_, _Simulate_, _Verify_).
- **Long-Tail Semantic Tagging**: The practice of replacing generic single-word tags (`"React"`, `"TypeScript"`) with specialized multi-word domain search phrases (`"CDISC ODM-XML validator"`, `"Laser Loon vector download"`, `"Lean formal proof simulator"`).
- **Structured Architectural Dossier**: The curation standard for `/llms-full.txt` providing token-efficient multi-paragraph technical abstracts, architectural trade-offs, and direct canonical links to raw markdown endpoints.

### Crawl Governance & Sitemap Invariants

- **Dynamic Sitemap Registry**: The automated route compilation architecture in `app/sitemap.ts` dynamically aggregating routes from `ROUTE_METADATA_CONFIGS` in `lib/seo-metadata.ts` and dynamic database records in `CaseStudyService` to guarantee 100% route indexing coverage with zero manual drift.
- **Robots Crawl Boundary Invariant**: The robots governance policy in `app/robots.ts` ensuring private routes (`/admin`, `/api/`, `/_next/`) remain strictly excluded from search crawler indexing while publishing canonical sitemap endpoints.
- **SEO & Social Integrity Invariant Audit**: The continuous verification and diagnostics suite asserting that all application routes possess valid social preview configurations, bounded metadata lengths, non-duplicated brand suffixes, root viewport theme coloring, and synchronized `/llms.txt` manifests.

## Transactional Communication & Outbound Notification Architecture

### Inbound & Outbound Messaging

- **Inbound Visitor Inquiry**: A direct message submitted through the portfolio contact surface containing visitor contact coordinates, intent category (e.g. general, collaboration, consulting), subject, and message content.
- **Admin Feedback Alert**: An automated notification dispatched to site administrators upon new case study feedback submissions, telemetry anomalies, or critical system events.
- **Transactional Email Dispatcher**: The unified outbound communication engine responsible for validating payloads, enforcing anti-abuse rate limits, orchestrating message delivery via Resend, and providing environment-isolated mock fallbacks.
- **Architectural Email Template**: High-contrast, responsive HTML email markup adhering to Swiss typography and portfolio design tokens (`#0d0e11`, Precision Amber `#f59e0b`, hairline micro-borders) with DOM-purified content.
- **Frictionless Bot Barrier**: Multi-layered anti-abuse defense combining invisible honeypot traps, timestamp duration gates, anonymous connection-hash rate limiting, and content tone moderation without third-party CAPTCHA scripts.
- **Systems Dispatch Newsletter**: A lightweight subscription mechanism delivering periodic technical retrospectives on formal verification, AST compilers, CDISC clinical data systems, and browser physics, managed through `NewsletterService` (`lib/services/newsletter-service.ts`) and `/api/newsletter` (with `confirm/` and `unsubscribe/` sub-routes).
- **Zero-Exfiltration Channel Isolation**: The architectural standard requiring that direct personal email addresses (`fpderuiter@gmail.com`) and unauthenticated `mailto:` links are completely scrubbed from public DOM nodes, footer components, and JSON-LD structured schemas (`lib/seo.ts`), directing all inbound communications exclusively through authenticated, rate-limited, and honeypot-protected endpoints (`/contact`, `<ContactForm />`, and `/api/contact`).
- **Resend Inbound Webhook & Bounce Processing Engine**: The deliverability ingestion pipeline (`/api/webhooks/resend`) utilizing cryptographic signature verification (Svix) to process deliverability lifecycle events (`email.sent`, `email.delivered`, `email.bounced`, `email.complained`), maintaining suppression lists and recording telemetry.
- **Resilient Transactional Outbound Retry Queue**: A decoupled retry queue mechanism safeguarding transactional dispatches (visitor inquiries, newsletter welcomes, admin alerts) against upstream provider rate limits (429) and transient API faults with exponential backoff and persistent state fallback.

## Design System & Layout Architecture

### High-Assurance UI/UX & Responsive Primitives

- **High-Assurance Architectural Design System**: The unified frontend styling and layout architecture combining warm architectural graphite (`#0d0e11`, `#13151a`), amber/cyan accents, hairline micro-borders (`rgba(255,255,255,0.08)`), CSS Container Queries (`@container`), fluid typography, and tactile micro-interactions (`active:scale-[0.98]`).
- **Defensive Container Query Layout**: The responsive strategy utilizing CSS `@container`, `@sm:`, `@md:` and `min-w-0` on dynamic modular cards and interactive tools to isolate internal component layout adaptations from global viewport media queries and prevent layout blowouts.
- **Fluid Responsive SVG Viewport Standard**: The responsive design standard replacing fixed width limits (`min-w-[760px]`, `min-w-[800px]`) in SVG viewports (`ProofCanvas`, `ProofWorkspaceSkeleton`, `VectorComparisonViewer`) with fluid `w-full` sizing, container query width units (`w-[100cqw]`), and dynamic `ResizeObserver` coordinate boundary tracking (`maxGuideX`) for accurate viewport-relative rendering.
- **Tactile Interaction Standard**: Micro-interaction feedback across all interactive cards, modals, and buttons combining calibrated spring physics (`--motion-spring-snappy`), active tactile scaling (`active:scale-[0.98]`), high-contrast focus rings (`focus-visible:ring-2 focus-visible:ring-amber-500/50`), and `reduced-motion` accessibility fallbacks.
- **High-Assurance Modular Bento**: A responsive layout pattern using CSS Container Queries (`@container`), adaptive typography, and structured hierarchy to present complex technical case studies, live telemetry, and interactive sandbox tools side-by-side without layout blowouts.
- **Bidirectional Studio Seam**: Direct deep-linking navigation between written technical case studies and their live interactive workspace counterparts (e.g. `/case-studies/crf-xl` ↔ `/crf`, `/case-studies/formal-verification` ↔ `/proof`).
- **Proof Workspace Modular Architecture**: The decoupled decomposition of the formal verification DAG studio into distinct single-responsibility sub-modules (`ProofHeader`, `ProofCanvas`, `ProofInspector`, `ProofLedger`, `ProofExportModal`, `InteractiveTruthTable`) sharing typed hook state.
- **Segmented Mobile Studio Paradigm**: The responsive interaction model decomposing multi-pane desktop studios (CRF Studio, Proof Workspace) into focused single-pane views switched via a native segmented bottom bar on viewports `< 768px`.
- **Dynamic 100dvh Fullscreen Stage**: An isolated, touch-safe, zero-overflow full-viewport presentation mode (`fixed inset-0 z-50 w-full h-[100dvh] bg-black select-none touch-none overflow-hidden`) that uses CSS aspect containment to fit canvas games, HUDs, and touch triggers within dynamic mobile browser viewports with zero layout shift or vertical scrolling.
- **Game-Aware Touch Ergonomics**: Selective touch control mounting where directional arcade games render compact D-pads and action buttons, while drag/puzzle/tap games suppress overlays in favor of direct canvas gesture manipulation.

## Type-Safe Contracts & Test Fixture Hygiene

### Spec & Handler Architecture

- **Spec & Handler Pattern**: Architectural pattern separating an operation's capability contract (`spec.ts` defining input schema, error taxonomy enum, result type, and interface) from its execution logic (`handler.ts` containing side effects, orchestration, and zero-throw error mappings).
- **Dual-Seam Architecture**: High-performance engine integration pattern keeping core 60 FPS physics and AST mathematical evaluators synchronous and fast, while wrapping boundary state mutations and external commands in typed Spec & Handler contracts.
- **ServiceResult Envelope**: Standardized discriminated union envelope (`{ success: true, data: T } | { success: false, error: ServiceError<E> }`) returning typed values instead of throwing unhandled exceptions.
- **Exhaustive Error Code Enums**: Domain-specific Zod string enums defining all possible failure modes for an operation, guaranteeing comprehensive error branch handling without generic catch-all strings.

### Test Fixture Hygiene & Shoehorn

- **Shoehorn Test Fixture Hygiene**: The testing standard replacing unsafe type assertions (`as unknown as TargetType` or `as TargetType`) in test suites with `@total-typescript/shoehorn`'s `fromPartial()` (for partial data DTOs) and `fromAny()` (for intentionally invalid test payloads), ensuring test fixtures do not mask underlying schema regressions.
- **Contract Test / Logic Test Separation**: The practice of splitting test coverage into contract tests (`spec.test.ts` testing schema parsing and edge-case rejections) and handler logic tests (`handler.test.ts` asserting business logic and error mapping).

## Free-Tier Offloading & Cloud Provider Quota Governance

### Provider Quotas & Edge Protection

- **Free-Tier Offloading Architecture**: The architectural pattern of delegating high-frequency, long-running, or state-heavy operations (caching, rate-limiting, event buffering, background retry queues, asset storage) away from Vercel Hobby serverless limits onto external generous free tiers to eliminate hosting costs while providing production-grade scalability.
- **Edge Rate-Limit Shield**: The practice of evaluating client rate limits via `@upstash/ratelimit` inside mutative route handlers and the service layer (e.g. `lib/services/telemetry-service.ts`), using the anonymous connection hash each handler computes with `getConnectionHashFromRequest`, rejecting automated traffic and bot attacks before downstream provider quotas are consumed. The proxy itself does not rate limit.
- **Provider Quota Boundary**: Explicit operating constraints matching free-tier service caps (Resend: 100 emails/day, Upstash Redis: 10,000 commands/day, Sentry: 10,000 performance spans/month, Neon: 0.5 GiB storage and auto-suspending compute) configured with defense-in-depth fallbacks to prevent silent drops or surprise provider billing.
- **Read-Through Compute Shield**: Caching remote relational database queries (such as published case studies, author records, and aggregate interaction counters) in a globally distributed Redis store (Upstash) with stale-while-revalidate or mutation-based invalidation, allowing serverless Postgres compute (Neon) to remain suspended in zero-compute sleep states across public visitor browsing.
- **Unified Maintenance Pipeline**: A consolidated, time-budgeted scheduled execution model consolidating disparate recurring tasks (telemetry rollups, outbound retry queue processing, and retention data pruning) into a single secured invocation satisfying Vercel Hobby's strict limitation of one daily scheduled job.
- **Two-Tier Cache Shield**: The tiered caching strategy pairing Vercel Edge Incremental Static Regeneration (ISR) for static long-lived page rendering with Upstash Redis for volatile interactive counters and write-buffering, eliminating database read compute while providing real-time UI interactivity.
- **Sub-Daily Event-Driven Dispatch**: The execution pattern using external free-tier webhooks or schedulers (such as Upstash QStash) to dispatch time-sensitive background retries with exponential backoff, overcoming Vercel Hobby's single daily cron restriction without requiring paid infrastructure upgrades.
- **GitHub Actions Resource Governance**: The operating discipline of using standard hosted runners and bounded jobs, avoiding duplicate gating runs, and tracking artifact/cache storage separately; this repository currently receives free standard-runner minutes as a public repository.
- **Zero-Neon-Wake Read Boundary**: The architectural invariant ensuring that public unauthenticated reads (such as blog reaction counts, post views, or public metadata) read exclusively from Upstash Redis or static ISR and never wake sleeping Neon database compute when cache keys are cold or uninitialized.
- **MediaStorageProvider**: A pluggable, typed storage abstraction (`lib/services/media-storage.ts`) decoupling application media operations from serverless ephemeral runtimes, directing assets to Vercel Blob in production while falling back to deterministic local disk persistence (`.media-storage/`) during development and testing.
- **SVG Defense-in-Depth**: A multi-layered sanitization and transport security standard for user-uploaded vector assets, combining strict server-side DOMPurify tag/attribute scrubbing (eliminating `<script>`, inline event handlers, and foreign objects) with transport-level isolation headers (`Content-Security-Policy: default-src 'none'`).
- **Atomic Buffer Mutation**: A concurrent mutation technique utilizing Upstash Redis pipelines to atomically evaluate duplicate rate-limiting rules (via SHA-256 connection hashes) and increment aggregate counters in a single round-trip, returning explicit HTTP 429 semantics upon duplicate submission without leaking compute into relational persistence.

## Dyslexia-First Typography & Cognitive Accessibility Architecture

### Typographic Engines & Reading Science

- **Dyslexia-First Typography Stack**: A multi-tiered typographic hierarchy engineered for readers with dyslexia and cognitive reading fatigue, combining Atkinson Hyperlegible (low-vision character disambiguation), Lexend (empirically validated character pacing and reading fluency), and OpenDyslexic (spatial anchoring via heavy bottom-weighted letterforms).
- **Character Disambiguation**: The typographic design principle (pioneered by the Braille Institute's Atkinson Hyperlegible) of giving distinct visual shapes to historically ambiguous glyph pairs (e.g. uppercase `I`, lowercase `l`, and numeral `1`; numeral `0` and letter `O`; mirrored pairs `b`/`d` and `p`/`q`; and character clusters `rn` vs `m`).
- **Typographic Pacing & Fluency**: The cognitive reading optimization (embodied in Lexend) that systematically scales character width and inter-glyph tracking to prevent visual crowding, line skipping, and perceptual letter merging.
- **Dynamic Dyslexia Mode**: A client-side persistent accessibility state (`useFontPreference` / `A11yProvider`) that dynamically toggles the active DOM font stack between the default Atkinson/Lexend hybrid and OpenDyslexic across all public UI surfaces and the userland Pretext text measurement engine.
- **Family-Anchored Accessibility Invariant**: The foundational design commitment ensuring that every interface, navigation element, and technical article in the portfolio is directly legible, usable, and comfortable for Frederick's brother and readers with dyslexia, prioritizing human reading accessibility above conventional design aesthetics.

## Patrol Shift (Ski Patrol Judgment Simulator)

### Mountain Operations & Geospatial Terrain Engine

- **Patrol Shift Simulator**: An interactive Midwest ski patrol judgment and triage simulation (`/patrol`) modeling Welch Village field operations, Outdoor Emergency Care (OEC) clinical triage, Outdoor Emergency Transportation (OET) toboggan descent, and non-clinical mountain management.
- **Interactive Mountain Viewport**: A responsive pan-and-zoom SVG canvas representing Welch Village's terrain, trails, lifts, and infrastructure across multiple sectors with dual-zone toggling, real-time coordinate transformations, minimap radar tracking, and altitude interpolation.
- **Dual-Zone Sector View**: The geospatial partitioning of Welch Village into two primary operational camera zones (East & West Slopes (Main Mountain) and The Back Bowl) each with dedicated viewport framing, trail visibility, and elevation context.
- **Catmull-Rom Spline Pipeline**: The mathematical interpolation technique converting discrete geographic survey points into smooth, continuous cubic Bézier curve paths for trail centerlines, supporting double-pass rendering (casing + core) and grooming textures (solid corduroy vs. dashed moguls).
- **Slope Profile Sparkline**: An SVG elevation cross-section graph rendered in the trail inspector card, visualizing trail altitude loss from summit to base alongside calculated average gradient percentage.
- **Parametric Skier Run Simulation**: A physics-driven animation mode descending Catmull-Rom trail splines with tangent angle derivation, carving roll, and dynamic snow spray particle generation.
- **Aerial Chairlift Physics Loop**: Continuous kinetic evaluation of aerial cable lines and chair carriers with tower pylon crossarms, counter-rotating carrier offsets, and strict `prefers-reduced-motion` fallbacks.
- **Emergency Dispatch Beacon**: An animated, pulsing radar beacon ring anchored to exact trail or lift tower coordinates on the mountain map during active incident dispatch and response states.
- **Ambient Operational Mini-Event**: A brief (10–30s) non-clinical mountain event occurring on the map hub between dispatches (guest assistance, boundary control, trail hazard mitigation, lift coordination, dispatch radio checks) reflecting that patrol manages the entire mountain environment.
- **Your Responsibility Code**: The 10-point National Ski Areas Association (NSAA) skier and snowboarder safety ruleset accessible directly from the mountain hub to reinforce operational mountain safety culture.

## Trial & Error: Biostat Ops (Clinical-Output Deckbuilder)

Fictional teaching material; nothing in the game is clinical or regulatory advice. See [ADR 0046](adr/0046-trial-and-error-biostat-ops-architecture.md).

- **SAP (Statistical Analysis Plan)**: The scenario's authoritative rulebook. It declares the population suit, any population aliases, decimal precision and rounding mode, and the rules a staged output is validated against. No precision or rounding convention is assumed outside it.
- **TLF (Tables, Listings & Figures)**: The outputs of a clinical study report. In the game they are the cards that form scoring hands.
- **Table Shell**: The planned specification of an output (`TableShellSpec`): number, title, card type, target population, Chips and +Mult weight, and required rulebook.
- **Population Snapshot**: An immutable, versioned record of which subjects belong to which analysis population. Every denominator is derived from it, never from the table under review.
- **Analysis Population (Suit)**: `SCREENED`, `ITT`, `SAFETY`, `PER_PROTOCOL` or `FAS`. FAS and ITT are distinct unless a scenario's SAP declares an alias.
- **QC Discrepancy (Finding)**: A validator result that ties one cell to one SAP rule, with category (denominator, value, precision, rounding), severity, observed and expected values, evidence, and consequence.
- **QC Desk**: The review surface where a staged output is inspected cell by cell, findings are revealed and corrected, and the hand is approved and played or rejected and discarded.
- **Chips**: A hand's base weight: the hand's base Chips plus output, rule and relic Chips.
- **+Mult / ×Mult**: Additive and multiplicative multipliers. A hand scores `Chips × (Σ +Mult) × (Π ×Mult)`.
- **Zero-Score Rule**: Any rule result carrying ×0 (an uncorrected fatal denominator error, or closed-session unblinding) sets final Mult to 0.
- **Redline**: A revealed, uncorrected non-fatal finding that subtracts its rule's penalty from +Mult.
- **Blind**: A milestone delivery quota (Small, Big or Boss) the round score must reach. The Small Blind is the player's own team, the Big Blind is the client or an open committee session, and the Boss is someone who can stop the program.
- **Hand**: A scored combination of outputs, from High Table (15 Chips / +1 Mult) to MedDRA Five of a Kind (200 / +18).
- **CPU**: The action budget: the milestone's allocation on the statistics compute grid. Approve & Play costs 2 CPU; Reject & Discard costs 1 CPU.
- **Draw Pile**: The ordered drafts a scenario stages; each draw is a programmer compiling one of the player's shells against the current snapshot. It is fixed per scenario; seeded randomness is reserved for the crisis deck and the shop.
- **Card Table**: The main screen. It shows a hand of TLF cards, from which the player selects up to five to play as a poker hand against the Blind.
- **Inspect**: Opening a card's QC Desk for CPU to reveal and correct its hidden defects, standing for the independent double-programming compare. Playing an uninspected card is a gamble, because an undiscovered fatal defect still zeroes the hand.
- **Loud Moment**: A discrete, event-driven burst of saturated colour, glow, shake or CRT effect (score resolution, Blind cleared, shop, boss intro), scoped inside the cabinet. It is disabled under reduced motion and below 768px.
- **Card Face**: The live mini-output printed on a card from its data: a miniature table, subject listing, plot or cohort chip, with the population suit written in text and a stamp slot (REDLINE, QC ✓).
- **Card Back**: The shared face-down design. It renders only a redacted slot, so an undealt or blinded card carries no face values.
- **Juice Kit**: The cabinet's reusable effects: named synthesized sound cues, an ambient music loop, and CSS-only loud-moment layers (CRT, swirl, capped shake, flame and glow). Later features trigger effects by name.
- **Score Timeline**: The ordered, pure sequence of scoring events derived from `HandEvaluation`. The UI plays it back as animation, instant tally and screen-reader narration, and never computes a score itself.
- **Guidance Card**: A consumable named after real guidance (ICH E3, E9, E2A, CDISC IGs) that permanently levels up one hand type for the run. Documents are always Guidance cards, never relics.
- **SAP Amendment**: A consumable that amends the SAP rulebook for the rest of the run, raising one non-fatal rule's correction bonus and redline penalty. The rulebook in force takes the amendment's code as an id suffix (SAP-DM-001-AR), and every output in hand compiled under the superseded rulebook goes stale until recompiled. Amendments carry into later studies and apply to each study's own SAP.
- **Protocol Deviation**: A seeded study event in Acts II and III. At a Small or Big Blind's start the seed may schedule one from the act's deck, drawn without replacement for the run, to land after hand 1 or 2 while the Blind is still in review. It removes one subject from named populations as a PROTOCOL_DEVIATION transition, which moves the snapshot and stales every output in hand built on those populations. Act III deviations keep the subject in ITT, since the pivotal study analyses ITT as randomized.
- **Guided Blind**: The first-run tutorial. A fixed five-card Small Blind with no crisis and no shop, in which a coach walks a first-time player through inspecting a Table, correcting its one finding, and playing it with its Listing as a TLF Pair. Its quota is reached only once the finding is corrected. It is offered until finished or skipped, and the Field Manual can replay it.
- **Act (Study)**: One of the run's three studies of the same compound: Phase I (First in Human), Phase II (Proof of Concept) and Phase III (Blinded Pivotal). The deck, relics, hand levels and budget carry over; subjects, snapshots, the SAP and compiled outputs reset.
- **Campaign**: The run: Acts I, II and III played in order, three Blinds each, ending at CSR Lock. Losing any Blind ends it. Each act's Boss is drawn as its study starts.
- **Post-marketing (Endless round)**: The optional rounds after the campaign is won at CSR Lock. Each round is a post-marketing study drawn by the seed (Safety surveillance or a Post-authorisation safety study) with every quota raised by the growth factor once per round. The campaign win is kept; the first failed Blind ends the run and records the round reached.
- **Act card**: The interstitial shown as a new study starts. It names the act and the Boss waiting at its end, and lists what the new study reset and what the run carried into it.
- **Boss Pool**: The bosses an act can draw from the seeded event draw. Act I draws the Dose Escalation Committee, Act II draws a DMC closed session or an End-of-Phase-2 FDA Information Request, and Act III is always CSR Lock.
- **FDA Information Request (IR)**: The End-of-Phase-2 boss. Each targeted question names the output that answers it, and a scored hand containing that output answers it once the hand's score covers the question's share of the quota. The response goes in at most two hands, against a deterministic 48-hour clock that every move spends.
- **Clinical Hold**: The loss of an FDA Information Request: the clock no longer leaves time to play a hand while questions are open. It ends the run.
- **Rulebook drift**: A later act's SAP changing a rule an earlier act's outputs were built to. Act II's Phase II SAP reports incidence percentages as whole numbers, so a Phase I output printed to 1 dp is a precision redline until it is recompiled.
- **Blinded data review**: Act III's Small Blind. Before database lock the study team reviews pooled safety outputs and dry-runs the efficacy tables and figures, so they are validated before the treatment codes arrive.
- **Topline review**: Act III's Big Blind. After unblinding, the sponsor reads the primary and secondary efficacy results by arm, their figures, and the key safety tables.
- **CSR Lock**: Act III's Boss and the run's final boss. It accepts only a CSR Straight, played in pipeline order (Disposition, Baseline, Efficacy, Safety AE, Listing), and is won only when that Straight's package reconciles and locks. The package locks once, so the one Straight must reach the quota.
- **Package reconciliation**: The CSR Lock check that each sequence slot holds an output of its CSR stage that is current, validated (inspected with every cell reviewed), printed under the active SAP and free of open findings. It names the first slot that breaks the Straight and why.
- **Protocol amendment**: The only way to change a locked CSR package. It unlocks the package, withdraws the lock hand and invalidates its outputs' reviews until they are validated again.
- **Campaign score**: The final score a CSR lock computes: every cleared Blind's score, weighted up by each DMC defense and FDA Information Request the run resolved.
- **Pooled output**: An open-session DMC output that shows only the Total column, so no treatment arm can be read from it. Its by-arm counterpart is a closed-session output, dealt face down.
- **Relic (SOP Relic)**: A passive modifier that is a person or a tool on the player's team, such as a lead programmer, a validated macro suite or a double-programming SOP.
- **Relic phase**: When a relic fires: Hand played (every hand, or when its condition holds), Card scored (once per matching output, or a retrigger of it), On discard (free discards each Blind) or Blind start (extra CPU each Blind). A relic without a trigger fires on Hand played. Relic effects add to the score, so their order never changes the total.
- **Site Activation Pack**: A booster pack that enrolls new subjects into the current study, adding Chips and creating a new population snapshot that stales dependent outputs.
- **Blinding Firewall**: The CRO's separation between its blinded study team and its independent DMC statisticians. The player works both seats; peeking across triggers the zero-score rule.
- **Stake (GCP Audit Level)**: A cumulative difficulty tier for a run, from Routine Monitoring to Warning Letter.
- **Sponsor (Starter Sponsor)**: A starting configuration for a run: starting deck, starting item and one rule twist, such as Oncology Pharma or Virtual Biotech (the default). The sponsor is the client whose compound the player is developing.

## Critical-Path Performance & Web Vitals Architecture

### Pretext LCP Candidacy & Hydration Layout Isolation

- **Visible Pretext LCP Candidacy**: The architectural requirement (ADR 0052, #817) that above-the-fold heading and text elements rendered via the Pretext text layout engine (`HeroHeadline`, `HeroText`) present an authentic, visible, and fully opaque semantic element on initial server paint (SSR) rather than a transparent semantic twin overlay (`color: transparent`), allowing Chromium and WebKit paint engines to immediately attribute Largest Contentful Paint (LCP) to the semantic heading without animation render delays.
- **Transform-Only Hero Entrance**: Staggered typography entrance animations bounded strictly to GPU compositor properties (`transform: translate3d(...)` / `scale(...)`) without initial `opacity: 0`, ensuring continuous paint candidacy across all animation frames and zero layout thrash.
- **Pervasive Lazy Geometry**: The performance pattern deferring layout reads (`getBoundingClientRect()`) away from component mount and hydration loops, caching geometry lazily on user pointer interaction (`onPointerMove`) and invalidating via `rectRef.current = null` on window/container resize.
- **Non-Reflowing Dimension Estimation**: Prioritizing non-blocking ResizeObserver entries (`entry.contentRect.width`) and cached metrics over synchronous DOM layout queries during React hydration.
- **Route-Scoped CSS Partitioning**: Decoupling heavyweight route-specific animation and cabinet styling (such as arcade tokens, CRT scanlines, and landscape orientation media queries) into dedicated route stylesheets (`app/arcade/arcade.css`) imported by route layouts (`app/arcade/layout.tsx`), minimizing the critical render-blocking CSS payload on the root landing page (`/`).
- **Throttled Mobile Benchmark Profile**: Standardized Chrome DevTools Protocol (CDP) emulation profile (4x CPU slowdown, 1.6 Mbps download, 750 kbps upload, 150 ms RTT) configured in page benchmarking tooling (`scripts/benchmark-pages.ts`, `lib/dx/page-bench.ts`) providing reproducible Core Web Vitals evidence under constrained mobile network and CPU conditions.

## Editorial & Prose Punctuation Standard

Authored reader-facing prose across the portfolio avoids em-dash punctuation. Sentences rely instead on positive syntactic structure: colons introduce explanations or subtitles, commas separate dependent clauses, semicolons join closely paired assertions, and periods mark distinct complete thoughts.

### Display Contracts & Invariant Boundaries

Not every horizontal bar represents prose punctuation. To prevent destructive global character replacements, maintain a strict boundary between authored prose and functional code or data artifacts:

- **Missing-Value Placeholders**: Constants such as `NOT_ESTIMABLE = "—"` in clinical calculation engines, empty table cells (`| — |`) in inventory reports, and UI fallback indicators (`{value || "—"}`) are semantic display contracts. They are not prose and must remain unchanged.
- **Syntax, Code Identifiers & Regex**: Property keys, terminal prompt formatting, and regular expressions containing unicode characters or escape sequences are out of scope.
- **Verbatim Legal Text & Quotes**: Third-party license agreements (for example, `public/files/LICENSE.txt`) and exact historical citations remain unchanged.

### Context-Sensitive Replacement Matrix

When refactoring authored copy, select replacement punctuation based on the grammatical relationship and semantic intent of the sentence:

| Syntactic Context                       | Target Punctuation                            | Before (Em-Dash)                                      | After (Positive Replacement)                            |
| :-------------------------------------- | :-------------------------------------------- | :---------------------------------------------------- | :------------------------------------------------------ |
| **Title / Subtitle & Mode Tooltips**    | Colon (`:`)                                   | `Behind the Scenes Mode — Candid reality`             | `Behind the Scenes Mode: Candid reality`                |
| **Metadata Tags & Status Delimiters**   | Middle Dot (`·`) or Hyphen (`-`)              | `${study.primary_language} — ${study.tags}`           | `${study.primary_language} · ${study.tags}`             |
| **Date Ranges & Temporal Spans**        | Preposition ("to")                            | `March 2023 — Present`                                | `March 2023 to Present`                                 |
| **Dialogue & Radio Transmissions**      | Colon (`:`) or Semicolon (`;`)                | `Patrol 6, radio check — what's your status?`         | `Patrol 6, radio check: what is your status?`           |
| **Conversational Thought Interruption** | Semicolon (`;`), Period (`.`), or Comma (`,`) | `Vitals are stable — we'll self-transport.`           | `Vitals are stable; we will self-transport.`            |
| **Quotation Attributions**              | Typography / `<cite>` Tag                     | `"${q.quote}" — ${q.author}`                          | `"${q.quote}"` with `<cite>by ${q.author}</cite>`       |
| **Parenthetical Elaboration**           | Parentheses or Sentence Split                 | `Tuning systems—like prompt engineering—takes rigor.` | `Tuning systems (like prompt engineering) takes rigor.` |

### Editorial Governance & Workflow Invariants

- **Accessible Name Parity**: In interactive navigation and toggle controls, maintain 100% semantic parity between `aria-label` descriptions and hover `title` tooltips.
- **Documentation Synchronization**: When editing exported JSDoc comments or public API descriptions, run `npm run check-docs-drift`, which compiles the TypeDoc reference with warnings as errors. The compiled reference is git-ignored and never committed.
- **Database-Backed CMS Content**: Update repository-controlled seed data (`prisma/seed.ts`) and static fallbacks (`lib/fallback-blog-posts.ts`) within the pull request. For live Neon PostgreSQL records, provide an explicit record-by-record checklist for the content owner to update through the authorized `/admin` CMS flow.
- **Verification Standard**: Verify copy changes with desktop and narrow-mobile smoke tests (320px viewport clearance) to ensure replacement punctuation introduces no text overflow or layout wrapping regressions.

## Clinical Data Platform Metrics

- **Governed Metric**: An operational measure of the platform's synthetic portfolio defined once in `METRIC_REGISTRY` (`lib/clinical-platform`) over the gold star schema, with an owner, a steward, a unit, a version and a status. Dashboards, SQL, MetricFlow YAML and Power BI measures are compiled from that one definition and never compute the metric themselves (ADR 0066).
- **Metric Status**: `draft`, `certified` or `deprecated`. A certified report may use only certified metrics; a deprecated metric is kept for history and cannot return to use.
- **Metric Contract**: The parts of a definition that decide its numbers: formula, grain, unit, default filters and allowed dimensions. Names, descriptions and display folders are not part of it.
- **Breaking Metric Change**: A change to a certified metric's formula, grain, unit or default filters, or the removal of an allowed dimension. It needs a major version bump, and the registry lock records the new release.
- **Metric Grain**: `portfolio` for a metric that rolls up to one value across every study, or `study` for one defined only per study, such as the days from first patient in to last patient in. A study grain metric is always grouped by study.
- **Data Cut**: The date a metric is measured as of, such as the age of a query still open. It is the warehouse's `asOf` date for the TypeScript evaluator, and an option of the SQL compiler that writes it into the query as a date literal; it is never the current date.
- **Metric Gap**: A metric the platform needs but the gold model cannot compute, listed in `METRIC_GAPS` with the data it is missing rather than approximated.

## Arcade Seam Architecture & Laser Loon

- **Arcade Action Map (`ActionMap`)**: A typed, declarative dictionary constructed via `defineActions` in `lib/arcade/input/actions.ts` mapping game actions to hardware keys (`KeyboardEvent.code`), gamepad controls, and touch triggers. It serves as the single source of truth for runtime listeners, cabinet controls lists, and field manual documentation.
- **Action Context**: A scoped runtime phase (such as `"playing"` or `"card"`) during which a designated subset of action keys is live, preventing input collisions between modal cards and active gameplay.
- **Action Sink (`ActionSinkProvider`)**: A React context provider that exposes a dispatch channel for touch controls and on-screen buttons to transmit normalized `ActionInput` events (`down`, `up`, `change`) directly into the session hook.
- **Game Session Seam (`use<Game>Session`)**: The headless, state-and-simulation hook holding physics, score, progression, RNG streams, and action reducers. In accordance with ADR 0062 and dependency-cruiser boundary rules, it never imports browser or device hooks.
- **Game View Slot (`defineGameViews`)**: The view router dynamically mounting dedicated layouts (`DesktopView`, `TabletView`, `PhoneView`) above which the game session sits, enabling view switches across viewports without dropping the running simulation.
- **Optic Arsenal**: Laser Loon's selectable laser weapon types (`ruby-laser`, `cyan-pulse`, `aurora-wave`, `ice-cannon`) mapped to numeric optic actions (`optic-ruby` through `optic-cryo`).
- **Tremolo Blast**: Laser Loon's emergency defensive pulse attack mapped to `tremolo` (`KeyU` / gamepad Y / touch dock tap).
