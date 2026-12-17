# Clinical Study Studio Randomization Rebuild Traceability

This reference is the durable repository traceability register for epic
[#3997](https://github.com/fderuiter/deruiter.dev/issues/3997) (*rebuild
randomization inside Clinical Study Studio*), established by
[#3998](https://github.com/fderuiter/deruiter.dev/issues/3998) and governed by
[ADR 0073](../../adr/0073-clinical-study-studio-randomization-architecture.md).

It maps all **155 unique requirements** across 18 capability areas to their
primary implementation ticket, code surface, test definition, and latest
verified execution status so implementation and qualification never depend on
an external repository or private document.

## Status vocabulary

- **`Implemented`**: Code and automated tests exist in this repository and
  passed verification on the recorded commit.
- **`Deferred`**: Owned by a downstream leaf ticket (`#3999`–`#4016`) not yet
  implemented on `main`.
- **`Unsupported`**: Capability explicitly disabled or unqualified because the
  required runtime or verification environment is not executed (for example,
  unexecuted SAS/Stata runtime parity until `#4014` qualifies it).

A test definition is always recorded separately from its latest execution
status; checking an issue checkbox is never treated as scientific or
qualification evidence.

## Dependency and fixture provenance

All code in `lib/randomization/` is a fresh clean-room TypeScript
implementation under [ADR 0045](../../adr/0045-source-code-licensing-and-three-layer-reuse-boundary.md).
No AGPL source code, runtime modules, or test fixtures from
`equipose-randomization` (`e2e540d2`) are copied into this repository.

| Category | Item | License / provenance | Governing ticket |
| --- | --- | --- | --- |
| Core contracts & validation | `lib/randomization/types.ts`, `lib/randomization/index.ts`, `lib/randomization/internal/*` | Apache-2.0 (fresh implementation, zero runtime dependencies) | `#3998` |
| Boundary enforcement | `.dependency-cruiser.cjs` (`randomization-engine-purity`) | Apache-2.0 (host repository rule) | `#3998` |
| Contract & traceability tests | `__tests__/randomization-contracts.test.ts`, `__tests__/dependency-cruiser-boundaries.test.ts` | Apache-2.0 (independently derived vectors and fixture trees) | `#3998` |
| PRNG, identity & integrity primitives | `lib/randomization/internal/engines/*`, `internal/identity/*`, `internal/integrity/*` | Apache-2.0 (fresh implementation; NIST FIPS 180-4 SHA-256 & ISO C++11 MT19937 vectors, zero runtime dependencies) | `#3999` |
| Work area UI presets | `lib/randomization/presets.ts`, `__tests__/randomization-presets.test.ts` | Apache-2.0 (fresh implementation; synthetic values from the #4006 acceptance contract) | `#4006` |

## Complete 155-requirement traceability matrix

| Requirement ID | Capability | Primary Ticket | Status | Test Definition | Latest Execution Evidence |
| --- | --- | --- | --- | --- | --- |
| `RND-WORKS-001` | Study metadata | `#4006` | `Implemented` | `__tests__/randomization-run-panel.test.tsx`, `__tests__/randomization-workspace.test.tsx` | Pass (`vitest`, `#4006`, 2026-11-24) |
| `RND-WORKS-002` | Seven-stage design journey | `#4006` | `Implemented` | `__tests__/randomization-workspace.test.tsx`, `__tests__/randomization-run-panel.test.tsx` | Pass (`vitest`, `#4006`, 2026-11-24) |
| `RND-WORKS-003` | Use acknowledgment | `#4006` | `Implemented` | `__tests__/randomization-workspace.test.tsx`, `__tests__/randomization-run-panel.test.tsx` | Pass (`vitest`, `#4006`, 2026-11-24) |
| `RND-WORKS-004` | Simple UI preset | `#4006` | `Implemented` | `__tests__/randomization-presets.test.ts`, `__tests__/randomization-workspace.test.tsx` | Pass (`vitest`, `#4006`, 2026-11-24) |
| `RND-WORKS-005` | Standard UI preset | `#4006` | `Implemented` | `__tests__/randomization-presets.test.ts`, `__tests__/randomization-workspace.test.tsx` | Pass (`vitest`, `#4006`, 2026-11-24) |
| `RND-WORKS-006` | Complex UI preset | `#4006` | `Implemented` | `__tests__/randomization-presets.test.ts`, `__tests__/randomization-workspace.test.tsx` | Pass (`vitest`, `#4006`, 2026-11-24) |
| `RND-WORKS-007` | Preset replacement contract | `#4006` | `Implemented` | `__tests__/randomization-presets.test.ts`, `__tests__/randomization-workspace.test.tsx` | Pass (`vitest`, `#4006`, 2026-11-24) |
| `RND-WORKS-008` | Exploration mode | `#4006` | `Implemented` | `__tests__/randomization-run-panel.test.tsx`, `__tests__/randomization-workspace.test.tsx` | Pass (`vitest`, `#4006`, 2026-11-24) |
| `RND-WORKS-009` | Explicit artifact lifecycle | `#4003` | `Implemented` | `__tests__/study-workspace-randomization.test.ts` (a plan carries an explicit `state` field; a plan named Draft resolves like any other), `__tests__/randomization-workspace.test.tsx` (an exploration becomes a study plan only after the acknowledgment), `__tests__/randomization-simulation-panel.test.tsx` (QA runs on its own, separate from schedule artifacts) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-WORKS-010` | Host study linkage | `#4015` | `Implemented` | `__tests__/study-data-randomization-integration.test.ts`, `__tests__/study-data-pipeline-session.test.ts`, `__tests__/study-data-allocation-plan-field.test.tsx` (the run manifest names the plan's study, version, design and workspace revision; /study-data allocates with a ready Study Studio plan) | Pass (`vitest`, `#4015`, 2026-11-30) |
| `RND-DESIG-001` | Method choice | `#4006` | `Implemented` | `__tests__/randomization-workspace.test.tsx` (choosing Permuted blocks or Minimization shows only that method's controls), `__tests__/randomization-contracts.test.ts` and `__tests__/randomization-minimization.test.ts` (unknown methods and disallowed combinations are refused) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-DESIG-002` | Treatment arm editor | `#4006` | `Implemented` | `__tests__/randomization-workspace.test.tsx` (add and remove arms, at least two kept, new arm IDs never reused) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-DESIG-003` | Arm data validation | `#4006` | `Implemented` | `__tests__/randomization-contracts.test.ts` (duplicate arm IDs and codes, blank labels, zero, negative, NaN and fractional ratios are refused), `__tests__/randomization-workspace.test.tsx` (a zero ratio shows its field in Review) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-DESIG-004` | Reduced allocation ratios | `#4006` | `Implemented` | `__tests__/randomization-contracts.test.ts`, `__tests__/randomization-blocks.test.ts` (2:2 reduces so sizes 2 and 4 are legal), `__tests__/randomization-workspace.test.tsx` (2:4 shows as 1:2) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-DESIG-005` | Sites editor | `#4006` | `Implemented` | `__tests__/randomization-workspace.test.tsx` (add, move and remove sites; each weight stays with its site) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-DESIG-006` | Site identity validation | `#4006` | `Implemented` | `__tests__/randomization-contracts.test.ts` and `__tests__/randomization-workspace.test.tsx` (empty and duplicate site IDs and codes are refused before a run; site order is kept and moving a site is an explicit edit) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-DESIG-007` | Recruitment weights | `#4006` | `Implemented` | `__tests__/randomization-minimization.test.ts` (a zero-weight site is never sampled; all-zero weights are refused), `__tests__/randomization-code-parity.test.ts` (a 2.5-weight site regenerates the same rows), `__tests__/randomization-workspace.test.tsx` (a negative weight shows its field in Review) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-DESIG-008` | Persist recruitment weights | `#4006` | `Implemented` | `__tests__/randomization-verification.test.ts` (an artifact missing a site weight is rejected), `__tests__/randomization-code-parity.test.ts` and the CI parity run (a 2.5-weight site regenerates the same rows in Python and R), `__tests__/randomization-export-data.test.ts` | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-DESIG-009` | Factor editor | `#4006` | `Implemented` | `__tests__/randomization-workspace.test.tsx` (stratum intersections recount after each factor and level change) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-DESIG-010` | Factor reordering | `#4006` | `Implemented` | `__tests__/randomization-workspace.test.tsx` (the move buttons reorder factors with their levels and work by pointer or keyboard; the plan digest preserves array order, so reordering changes the digest that results and the QA report are checked against). There is no drag handle, so the buttons are the one reordering method | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-DESIG-011` | Factor and level validation | `#4006` | `Implemented` | `__tests__/randomization-contracts.test.ts` (duplicate factor IDs and codes, blank and duplicate level codes, and intersection products over the resource limit are refused), `__tests__/randomization-workspace.test.tsx` (the same findings show their fields in Review) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-DESIG-012` | Custom seed | `#3999` | `Implemented` | `__tests__/randomization-primitives.test.ts` | Pass (`vitest`, `#3999`, 2026-11-19) |
| `RND-DESIG-013` | Generated seed | `#3999` | `Implemented` | `__tests__/randomization-primitives.test.ts` | Pass (`vitest`, `#3999`, 2026-11-19) |
| `RND-DESIG-014` | Subject ID mask editor | `#3999` | `Implemented` | `__tests__/randomization-primitives.test.ts` | Pass (`vitest`, `#3999`, 2026-11-19) |
| `RND-BLOCK-001` | Block size editor | `#4000` | `Implemented` | `__tests__/randomization-blocks.test.ts` (engine); UI pending `#4006` | Pass (`vitest`, `#4000`, 2026-11-22) |
| `RND-BLOCK-002` | Allocation preview | `#4000` | `Implemented` | `__tests__/randomization-blocks.test.ts` (engine); UI pending `#4006` | Pass (`vitest`, `#4000`, 2026-11-22) |
| `RND-BLOCK-003` | Random pool | `#4000` | `Implemented` | `__tests__/randomization-blocks.test.ts` | Pass (`vitest`, `#4000`, 2026-11-22) |
| `RND-BLOCK-004` | Fixed size sequence | `#4000` | `Implemented` | `__tests__/randomization-blocks.test.ts` | Pass (`vitest`, `#4000`, 2026-11-22) |
| `RND-BLOCK-005` | Site rule override | `#4000` | `Implemented` | `__tests__/randomization-blocks.test.ts` | Pass (`vitest`, `#4000`, 2026-11-22) |
| `RND-BLOCK-006` | Intersection rule override | `#4000` | `Implemented` | `__tests__/randomization-blocks.test.ts` | Pass (`vitest`, `#4000`, 2026-11-22) |
| `RND-BLOCK-007` | Rule tracking scope | `#4000` | `Implemented` | `__tests__/randomization-blocks.test.ts` | Pass (`vitest`, `#4000`, 2026-11-22) |
| `RND-BLOCK-008` | Block-size usage limits | `#4000` | `Implemented` | `__tests__/randomization-blocks.test.ts` | Pass (`vitest`, `#4000`, 2026-11-22) |
| `RND-BLOCK-009` | Balanced block composition | `#4000` | `Implemented` | `__tests__/randomization-blocks.test.ts` | Pass (`vitest`, `#4000`, 2026-11-22) |
| `RND-BLOCK-010` | Fisher-Yates shuffle | `#4000` | `Implemented` | `__tests__/randomization-blocks.test.ts` | Pass (`vitest`, `#4000`, 2026-11-22) |
| `RND-BLOCK-011` | Partial final blocks | `#4000` | `Implemented` | `__tests__/randomization-blocks.test.ts` | Pass (`vitest`, `#4000`, 2026-11-22) |
| `RND-BLOCK-012` | Standard traversal order | `#4000` | `Implemented` | `__tests__/randomization-blocks.test.ts` | Pass (`vitest`, `#4000`, 2026-11-22) |
| `RND-CAPS-001` | Manual intersection matrix | `#4000` | `Implemented` | `__tests__/randomization-caps.test.ts` | Pass (`vitest`, `#4000`, 2026-11-22) |
| `RND-CAPS-002` | Enrollment scope | `#4000` | `Implemented` | `__tests__/randomization-caps.test.ts` | Pass (`vitest`, `#4000`, 2026-11-22) |
| `RND-CAPS-003` | Proportional percentages | `#4000` | `Implemented` | `__tests__/randomization-caps.test.ts` | Pass (`vitest`, `#4000`, 2026-11-22) |
| `RND-CAPS-004` | Largest remainder allocation | `#4000` | `Implemented` | `__tests__/randomization-caps.test.ts` | Pass (`vitest`, `#4000`, 2026-11-22) |
| `RND-CAPS-005` | Joint distribution assumption | `#4000` | `Implemented` | `__tests__/randomization-caps.test.ts` | Pass (`vitest`, `#4000`, 2026-11-22) |
| `RND-CAPS-006` | Computed matrix editing | `#4000` | `Implemented` | `__tests__/randomization-caps.test.ts` (engine); UI pending `#4006` | Pass (`vitest`, `#4000`, 2026-11-22) |
| `RND-CAPS-007` | Marginal caps | `#4001` | `Implemented` | `__tests__/randomization-marginal.test.ts` | Pass (`vitest`, `#4001`, 2026-11-22) |
| `RND-CAPS-008` | Marginal termination safeguard | `#4001` | `Implemented` | `__tests__/randomization-marginal.test.ts` | Pass (`vitest`, `#4001`, 2026-11-22) |
| `RND-CAPS-009` | Marginal site fairness | `#4001` | `Implemented` | `__tests__/randomization-marginal.test.ts` | Pass (`vitest`, `#4001`, 2026-11-22) |
| `RND-CAPS-010` | Stale derived cap handling | `#4000` | `Implemented` | `__tests__/randomization-caps.test.ts` | Pass (`vitest`, `#4000`, 2026-11-22) |
| `RND-CAPS-011` | Proportional compute precondition | `#4000` | `Implemented` | `__tests__/randomization-caps.test.ts` | Pass (`vitest`, `#4000`, 2026-11-22) |
| `RND-MINIM-001` | Virtual cohort size | `#4002` | `Implemented` | `__tests__/randomization-minimization.test.ts` | Pass (`vitest`, `#4002`, 2026-11-22) |
| `RND-MINIM-002` | Biased coin probability | `#4002` | `Implemented` | `__tests__/randomization-minimization.test.ts` | Pass (`vitest`, `#4002`, 2026-11-22) |
| `RND-MINIM-003` | Expected level distributions | `#4002` | `Implemented` | `__tests__/randomization-minimization.test.ts` | Pass (`vitest`, `#4002`, 2026-11-22) |
| `RND-MINIM-004` | Valid profile sampling | `#4002` | `Implemented` | `__tests__/randomization-minimization.test.ts` | Pass (`vitest`, `#4002`, 2026-11-22) |
| `RND-MINIM-005` | Per-site marginal state | `#4002` | `Implemented` | `__tests__/randomization-minimization.test.ts` | Pass (`vitest`, `#4002`, 2026-11-22) |
| `RND-MINIM-006` | Ratio-normalized scoring | `#4002` | `Implemented` | `__tests__/randomization-minimization.test.ts` | Pass (`vitest`, `#4002`, 2026-11-22) |
| `RND-MINIM-007` | Preferred-group selection | `#4002` | `Implemented` | `__tests__/randomization-minimization.test.ts` | Pass (`vitest`, `#4002`, 2026-11-22) |
| `RND-MINIM-008` | Capacity stop | `#4002` | `Implemented` | `__tests__/randomization-minimization.test.ts` | Pass (`vitest`, `#4002`, 2026-11-22) |
| `RND-MINIM-009` | No block semantics | `#4002` | `Implemented` | `__tests__/randomization-minimization.test.ts` | Pass (`vitest`, `#4002`, 2026-11-22) |
| `RND-MINIM-010` | No inactive candidates | `#4002` | `Implemented` | `__tests__/randomization-minimization.test.ts` | Pass (`vitest`, `#4002`, 2026-11-22) |
| `RND-MINIM-011` | Unsupported combinations | `#4002` | `Implemented` | `__tests__/randomization-minimization.test.ts` (engine and import); UI pending `#4006`, script export pending its ticket | Pass (`vitest`, `#4002`, 2026-11-22) |
| `RND-IDENT-001` | Site token | `#3999` | `Implemented` | `__tests__/randomization-primitives.test.ts` | Pass (`vitest`, `#3999`, 2026-11-19) |
| `RND-IDENT-002` | Stratum token | `#3999` | `Implemented` | `__tests__/randomization-primitives.test.ts` | Pass (`vitest`, `#3999`, 2026-11-19) |
| `RND-IDENT-003` | Sequence token | `#3999` | `Implemented` | `__tests__/randomization-primitives.test.ts` | Pass (`vitest`, `#3999`, 2026-11-19) |
| `RND-IDENT-004` | Random token | `#3999` | `Implemented` | `__tests__/randomization-primitives.test.ts` | Pass (`vitest`, `#3999`, 2026-11-19) |
| `RND-IDENT-005` | Mask grammar | `#3999` | `Implemented` | `__tests__/randomization-primitives.test.ts` | Pass (`vitest`, `#3999`, 2026-11-19) |
| `RND-IDENT-006` | Collision detection | `#3999` | `Implemented` | `__tests__/randomization-primitives.test.ts` | Pass (`vitest`, `#3999`, 2026-11-19) |
| `RND-IDENT-007` | Stratum identity separation | `#3999` | `Implemented` | `__tests__/randomization-primitives.test.ts` | Pass (`vitest`, `#3999`, 2026-11-19) |
| `RND-IDENT-008` | Checksum contract | `#3999` | `Implemented` | `__tests__/randomization-primitives.test.ts` | Pass (`vitest`, `#3999`, 2026-11-19) |
| `RND-IDENT-009` | Legacy mask migration | `#3999` | `Implemented` | `__tests__/randomization-primitives.test.ts` | Pass (`vitest`, `#3999`, 2026-11-19) |
| `RND-REPRO-001` | MT19937 integer stream | `#3999` | `Implemented` | `__tests__/randomization-primitives.test.ts` | Pass (`vitest`, `#3999`, 2026-11-19) |
| `RND-REPRO-002` | Float conversion | `#3999` | `Implemented` | `__tests__/randomization-primitives.test.ts` | Pass (`vitest`, `#3999`, 2026-11-19) |
| `RND-REPRO-003` | Seed compression | `#3999` | `Implemented` | `__tests__/randomization-primitives.test.ts` | Pass (`vitest`, `#3999`, 2026-11-19) |
| `RND-REPRO-004` | Seed character encoding | `#3999` | `Implemented` | `__tests__/randomization-primitives.test.ts` | Pass (`vitest`, `#3999`, 2026-11-19) |
| `RND-REPRO-005` | Separate identifier stream | `#3999` | `Implemented` | `__tests__/randomization-primitives.test.ts` | Pass (`vitest`, `#3999`, 2026-11-19) |
| `RND-REPRO-006` | Generation timestamp | `#3999` | `Implemented` | `__tests__/randomization-primitives.test.ts` | Pass (`vitest`, `#3999`, 2026-11-19) |
| `RND-REPRO-007` | Canonical audit payload | `#3999` | `Implemented` | `__tests__/randomization-primitives.test.ts` | Pass (`vitest`, `#3999`, 2026-11-19) |
| `RND-REPRO-008` | Algorithm and format versions | `#3999` | `Implemented` | `__tests__/randomization-primitives.test.ts` | Pass (`vitest`, `#3999`, 2026-11-19) |
| `RND-REPRO-009` | Immutable result provenance | `#3999` | `Implemented` | `__tests__/randomization-primitives.test.ts` | Pass (`vitest`, `#3999`, 2026-11-19) |
| `RND-EXECU-001` | Background generation | `#4004` | `Implemented` | `__tests__/randomization-client.test.ts`; dedicated worker in `components/randomization/randomization.worker.ts` | Pass (`vitest`, `#4004`, 2026-11-22) |
| `RND-EXECU-002` | Worker correlation | `#4004` | `Implemented` | `__tests__/randomization-cancel-contract.test.ts` | Pass (`vitest`, `#4004`, 2026-11-22) |
| `RND-EXECU-003` | Latest-request publication | `#4004` | `Implemented` | `__tests__/randomization-cancel-contract.test.ts` | Pass (`vitest`, `#4004`, 2026-11-22) |
| `RND-EXECU-004` | Fallback generation | `#4004` | `Implemented` | `__tests__/randomization-client.test.ts` (worker and fallback parity, construction and CSP failure) | Pass (`vitest`, `#4004`, 2026-11-22) |
| `RND-EXECU-005` | Failure completion | `#4004` | `Implemented` | `__tests__/randomization-client.test.ts`, `__tests__/randomization-cancel-contract.test.ts` | Pass (`vitest`, `#4004`, 2026-11-22) |
| `RND-EXECU-006` | Resource budgets | `#4004` | `Implemented` | `__tests__/randomization-client.test.ts` (preflight estimate, fallback row budget, bounded pages) | Pass (`vitest`, `#4004`, 2026-11-22) |
| `RND-EXECU-007` | Ready/busy/result states | `#4004` | `Implemented` | `__tests__/randomization-client.test.ts` (client state contract; the visible states ship with the work area in `#4006`) | Pass (`vitest`, `#4004`, 2026-11-22) |
| `RND-SIMUL-001` | Monte Carlo repetitions | `#4007` | `Implemented` | `__tests__/randomization-simulation.test.ts` (attempted, succeeded, failed and canceled counts; capped at 200 repetitions per the ticket, not 10,000) | Pass (`vitest`, `#4007`, 2026-11-22) |
| `RND-SIMUL-002` | Simulation reproducibility | `#4007` | `Implemented` | `__tests__/randomization-simulation.test.ts` (versioned master-seed derivation; one repetition reproduces its full request) | Pass (`vitest`, `#4007`, 2026-11-22) |
| `RND-SIMUL-003` | Attrition range | `#4007` | `Implemented` | `__tests__/randomization-simulation.test.ts` (0 and 50% boundaries; non-finite or out-of-range input is refused, not clamped) | Pass (`vitest`, `#4007`, 2026-11-22) |
| `RND-SIMUL-004` | Independent attrition stream | `#4007` | `Implemented` | `__tests__/randomization-simulation.test.ts` (separate MT19937 stream per repetition, one draw per row; allocations unchanged) | Pass (`vitest`, `#4007`, 2026-11-22) |
| `RND-SIMUL-005` | Progress reporting | `#4007` | `Implemented` | `__tests__/randomization-simulation.test.ts`, `__tests__/randomization-simulation-panel.test.tsx` (monotonic, throttled to at most 20 messages, announced in a polite live region) | Pass (`vitest`, `#4007`, 2026-11-22) |
| `RND-SIMUL-006` | Cancel simulation | `#4007` | `Implemented` | `__tests__/randomization-simulation.test.ts`, `__tests__/randomization-simulation-panel.test.tsx` | Pass (`vitest`, `#4007`, 2026-11-22) |
| `RND-SIMUL-007` | Worker isolation | `#4007` | `Implemented` | `__tests__/randomization-simulation.test.ts` (simulation runs on its own client; a concurrent generation completes) | Pass (`vitest`, `#4007`, 2026-11-22) |
| `RND-SIMUL-008` | Aggregate arm statistics | `#4007` | `Implemented` | `__tests__/randomization-simulation.test.ts` (expected counts from the matching allocated or retained mean total) | Pass (`vitest`, `#4007`, 2026-11-22) |
| `RND-SIMUL-009` | Deviation display | `#4007` | `Implemented` | `__tests__/randomization-simulation.test.ts`, `__tests__/randomization-simulation-panel.test.tsx` (under 0.1%, under 1%, otherwise; retained warning above 2%) | Pass (`vitest`, `#4007`, 2026-11-22) |
| `RND-SIMUL-010` | QA interpretation | `#4007` | `Implemented` | `__tests__/randomization-simulation.test.ts`, `__tests__/randomization-simulation-panel.test.tsx` (zero successes and incomplete runs never read as a pass) | Pass (`vitest`, `#4007`, 2026-11-22) |
| `RND-SIMUL-011` | Bridge to code | `#4007` | `Implemented` | `__tests__/randomization-simulation-panel.test.tsx` (downloads the Monte Carlo request or one repetition's single-cohort request; the code package itself is `#4012`) | Pass (`vitest`, `#4007`, 2026-11-22) |
| `RND-RESUL-001` | Flat allocation table | `#4008` | `Implemented` | `__tests__/randomization-results.test.tsx` | Pass (`vitest`, `#4008`, 2026-11-24) |
| `RND-RESUL-002` | Grouped block view | `#4008` | `Implemented` | `__tests__/randomization-results.test.tsx` | Pass (`vitest`, `#4008`, 2026-11-24) |
| `RND-RESUL-003` | Sorting | `#4008` | `Implemented` | `__tests__/randomization-results.test.tsx` | Pass (`vitest`, `#4008`, 2026-11-24) |
| `RND-RESUL-004` | Column filters | `#4008` | `Implemented` | `__tests__/randomization-results.test.tsx` | Pass (`vitest`, `#4008`, 2026-11-24) |
| `RND-RESUL-005` | Chart cross-filter | `#4008` | `Implemented` | `__tests__/randomization-results.test.tsx` | Pass (`vitest`, `#4008`, 2026-11-24) |
| `RND-RESUL-006` | Categorical analytics | `#4008` | `Implemented` | `__tests__/randomization-results.test.tsx` | Pass (`vitest`, `#4008`, 2026-11-24) |
| `RND-RESUL-007` | Balance report | `#4008` | `Implemented` | `__tests__/randomization-results.test.tsx` | Pass (`vitest`, `#4008`, 2026-11-24) |
| `RND-RESUL-008` | Minimization marginal report | `#4008` | `Implemented` | `__tests__/randomization-results.test.tsx` | Pass (`vitest`, `#4008`, 2026-11-24) |
| `RND-RESUL-009` | Balance interpretation | `#4008` | `Implemented` | `__tests__/randomization-results.test.tsx` | Pass (`vitest`, `#4008`, 2026-11-24) |
| `RND-RESUL-010` | Audit hash display | `#4008` | `Implemented` | `__tests__/randomization-results.test.tsx` | Pass (`vitest`, `#4008`, 2026-11-24) |
| `RND-RESUL-011` | Row action placeholders | `#4008` | `Implemented` | `__tests__/randomization-results.test.tsx` | Pass (`vitest`, `#4008`, 2026-11-24) |
| `RND-DISCL-001` | Persona choices | `#4005` | `Implemented` | `__tests__/randomization-disclosure.test.tsx` (three personas, Sponsor trial manager default) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-DISCL-002` | Organization segment choices | `#4005` | `Implemented` | `__tests__/randomization-disclosure.test.tsx` (segment change recomputes masking, toggle and export actions) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-DISCL-003` | Treatment masking | `#4005` | `Implemented` | `__tests__/randomization-disclosure.test.tsx` (one masked marker; Biostatistician bypass; Academic unmask; Sponsor and CRO masked) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-DISCL-004` | Host authorization boundary | `#4005` | `Implemented` | `__tests__/randomization-disclosure.test.tsx` (no profile reports protected access; masked exports carry no seed, config, code or full JSON) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-DISCL-005` | Inference-safe export policy | `#4005` | `Implemented` | `__tests__/randomization-disclosure.test.tsx`, `__tests__/randomization-export-data.test.ts` (masked exports leave reconstruction inputs out) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-DISCL-006` | Simulation export restrictions | `#4005` | `Implemented` | `__tests__/randomization-disclosure.test.tsx` (one lifecycle rule for every export while in exploration) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-EXPOR-001` | CSV allocation export | `#4010` | `Implemented` | `__tests__/randomization-export-data.test.ts` (documented columns, formula-leading characters, quoting) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-EXPOR-002` | Excel allocation export | `#4011` | `Implemented` | `__tests__/randomization-export-documents.test.ts` (two sheets, text IDs, frozen and filtered header, audit sheet) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-EXPOR-003` | PDF report | `#4011` | `Implemented` | `__tests__/randomization-export-documents.test.ts` (A4 report, footer on every page, empty and masked schedules) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-EXPOR-004` | Accessible PDF verification | `#4011` | `Unsupported` | `__tests__/randomization-export-documents.test.ts` checks reading order only. No PDF accessibility checker or manual tag review has been run, so the report is not claimed accessible | Not applicable |
| `RND-EXPOR-005` | JSON result export | `#4010` | `Implemented` | `__tests__/randomization-export-data.test.ts`, `__tests__/randomization-verification.test.ts` (artifact JSON reimports and regenerates the same rows) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-EXPOR-006` | CRO validation manifest | `#4010` | `Implemented` | `__tests__/randomization-export-data.test.ts` (every export names the same digests, request and versions) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-EXPOR-007` | Methodology narrative | `#4010` | `Implemented` | `__tests__/randomization-export-data.test.ts` (narrative describes the rules the plan uses and makes no validation claims) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-EXPOR-008` | Filename safety | `#4010` | `Implemented` | `__tests__/randomization-export-data.test.ts` (bounded file names, no paths or control characters) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-EXPOR-009` | Uniform artifact provenance | `#4010` | `Implemented` | `__tests__/randomization-export-data.test.ts` (shared provenance across exports) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-CODE-001` | Four languages | `#4012` | `Implemented` | `__tests__/randomization-code-static.test.ts`, `__tests__/randomization-code-packages.test.ts` | Pass (`vitest`, `#4012`, 2026-11-29) |
| `RND-CODE-002` | Static literal mode | `#4012` | `Implemented` | `__tests__/randomization-code-static.test.ts`, `__tests__/randomization-code-packages.test.ts` | Pass (`vitest`, `#4012`, 2026-11-29) |
| `RND-CODE-003` | Dynamic block mode | `#4013` | `Implemented` | `__tests__/randomization-code-dynamic.test.ts`, `__tests__/randomization-code-parity.test.ts` | Pass (`vitest` with Python 3.13 and R 4.3.3, `#4013`, 2026-11-29); Python and R only |
| `RND-CODE-004` | Minimization export eligibility | `#4013` | `Implemented` | `__tests__/randomization-code-dynamic.test.ts`, `__tests__/randomization-code-static.test.ts` | Pass (`vitest` with Python 3.13 and R 4.3.3, `#4013`, 2026-11-29) |
| `RND-CODE-005` | Both-mode bundle | `#4012` | `Implemented` | `__tests__/randomization-code-dynamic.test.ts` | Pass (`vitest` with Python 3.13 and R 4.3.3, `#4013`, 2026-11-29); Python and R only |
| `RND-CODE-006` | Code preview and clipboard | `#4012` | `Implemented` | `__tests__/randomization-run-panel.test.tsx` | Pass (`vitest`, `#4012`, 2026-11-29) |
| `RND-CODE-007` | Companion ZIP contents | `#4012` | `Implemented` | `__tests__/randomization-code-static.test.ts`, `__tests__/randomization-code-packages.test.ts` | Pass (`vitest`, `#4012`, 2026-11-29) |
| `RND-CODE-008` | Exact companion fixtures | `#4012` | `Implemented` | `__tests__/randomization-code-static.test.ts`, `__tests__/randomization-code-packages.test.ts`, `__tests__/randomization-code-dynamic.test.ts` | Pass (`vitest`, `#4012`, 2026-11-29) |
| `RND-CODE-009` | PRNG validation vector | `#4013` | `Implemented` | `__tests__/randomization-code-dynamic.test.ts` | Pass (`vitest` with Python 3.13 and R 4.3.3, `#4013`, 2026-11-29) |
| `RND-CODE-010` | Mapping and syntax validation | `#4012` | `Implemented` | `__tests__/randomization-code-static.test.ts`, `__tests__/randomization-code-packages.test.ts` | Pass (`vitest`, `#4012`, 2026-11-29); SAS and Stata syntax only |
| `RND-CODE-011` | Runtime parity qualification | `#4014` | `Unsupported` | `scripts/randomization-code-parity.ts`, `__tests__/randomization-code-parity.test.ts` | Python and R match on every reference profile (2026-11-29), and CI's mutation-gate job reruns them with `--require python,r`; SAS and Stata unexecuted, no licensed runtime |
| `RND-CODE-012` | Single canonical source | `#4012` | `Implemented` | `__tests__/randomization-code-static.test.ts`, `__tests__/randomization-code-packages.test.ts` | Pass (`vitest`, `#4012`, 2026-11-29) |
| `RND-VERIF-001` | Local JSON upload | `#4009` | `Implemented` | `__tests__/randomization-verification.test.ts`, `__tests__/randomization-verification-panel.test.tsx` | Pass (`vitest`, `#4009`, 2026-11-24) |
| `RND-VERIF-002` | Regeneration comparison | `#4009` | `Implemented` | `__tests__/randomization-verification.test.ts`, `__tests__/randomization-verification-panel.test.tsx` | Pass (`vitest`, `#4009`, 2026-11-24) |
| `RND-VERIF-003` | Hash validation | `#4009` | `Implemented` | `__tests__/randomization-verification.test.ts`, `__tests__/randomization-verification-panel.test.tsx` | Pass (`vitest`, `#4009`, 2026-11-24) |
| `RND-VERIF-004` | Complete field comparison | `#4009` | `Implemented` | `__tests__/randomization-verification.test.ts`, `__tests__/randomization-verification-panel.test.tsx` | Pass (`vitest`, `#4009`, 2026-11-24) |
| `RND-VERIF-005` | Bounded safe imports | `#4009` | `Implemented` | `__tests__/randomization-verification.test.ts`, `__tests__/randomization-verification-panel.test.tsx` | Pass (`vitest`, `#4009`, 2026-11-24) |
| `RND-PERSI-001` | Draft autosave | `#4003` | `Implemented` | `__tests__/study-workspace-randomization-storage.test.ts` (saves after 750 ms idle, flushes when hidden or unmounted) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-PERSI-002` | Versioned migration | `#4003` | `Implemented` | `__tests__/study-workspace-randomization-storage.test.ts` (migrates bare and version 1 workspaces; isolates unsupported versions) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-PERSI-003` | Recovery export | `#4003` | `Implemented` | `__tests__/study-workspace-randomization-storage.test.ts` (bad JSON quarantined with its original bytes; dismissal). The download button in `components/study-workspace/StudyDesignGrid.tsx` (`QuarantineNotice`) has no UI test | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-PERSI-004` | Non-destructive save lifecycle | `#4003` | `Implemented` | `__tests__/study-workspace-randomization-storage.test.ts` (keeps saving edits after a save; keeps the in-memory workspace when storage is full) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-PERSI-005` | Host persistence adapter | `#4003` | `Implemented` | `__tests__/study-workspace-randomization-storage.test.ts`, `__tests__/study-workspace-repository.test.ts` (writer conflict reported, overwrite only when forced) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-EXPER-001` | Responsive presentation | `#4006` | `Implemented` | `__tests__/e2e/randomization-workspace.spec.ts` (full journey at 375px and 1440px) | Pass (`playwright`, `#4016`, 2026-12-07) |
| `RND-EXPER-002` | Theme and density | `#4006` | `Unsupported` | None. Study Studio uses the host's dark studio theme; there are no Light, System, Comfortable or Compact preferences | Not applicable |
| `RND-EXPER-003` | Keyboard and announcements | `#4006` | `Implemented` | `__tests__/randomization-workspace.test.tsx` (no axe violations on any stage), `__tests__/randomization-run-panel.test.tsx` (no axe violations with results), `__tests__/e2e/randomization-workspace.spec.ts` (keyboard tab moves). Factors reorder with labelled buttons. A keyboard-only run of the whole journey is not scripted | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-EXPER-004` | Rendering scalability | `#4008` | `Implemented` | `__tests__/randomization-results.test.tsx` | Pass (`vitest`, `#4008`, 2026-11-24) |
| `RND-PLATF-001` | Local design computation | `#4004` | `Implemented` | `__tests__/randomization-client.test.ts` (generation runs in the browser with no network call) | Pass (`vitest`, `#4004`, 2026-11-22) |
| `RND-PLATF-002` | Host privacy policy | `#4005` | `Implemented` | `__tests__/randomization-privacy.test.ts` (no network call or URL change; error reports carry codes only), `__tests__/randomization-client.test.ts`, `__tests__/e2e/randomization-workspace.spec.ts` (no request carries the seed) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-PLATF-003` | Offline assets | `#4016` | `Implemented` | Host service worker (`app/sw.ts`): `__tests__/serwist-offline.test.tsx` (offline document fallback, a missing old chunk fails instead of receiving HTML, a clinical studio draft survives an upgrade and offline reload), `__tests__/service-worker-precache-revision.test.ts`. Study Studio is cached at runtime after a successful visit, not precached; offline use is limited to what that visit cached | Pass (`vitest`, modelled service worker, `#4016`, 2026-12-08) |
| `RND-PLATF-004` | Update notification | `#4016` | `Unsupported` | None. By decision on 2026-12-07 the host keeps silent updates: the service worker activates a new version (`skipWaiting`, `clientsClaim`) but never reloads an open page, so unsaved work and a running simulation are not discarded. There is no update-available notice or dismiss control | Not applicable |
| `RND-PLATF-005` | Host shell ownership | `#4006` | `Implemented` | `__tests__/e2e/randomization-workspace.spec.ts` (runs as a view of `/study-studio`), `__tests__/serwist-offline.test.tsx` (only the host service worker) | Pass (`vitest`, `#4016` reconciliation, 2026-12-08) |
| `RND-QUALI-001` | Traceable acceptance | `#3998` | `Implemented` | `__tests__/randomization-contracts.test.ts` (155-ID register assertion) | Pass (`vitest`, `#3998`, 2026-11-19) |
| `RND-QUALI-002` | Meaningful golden vectors | `#4000` | `Implemented` | `__tests__/randomization-blocks.test.ts` (block vector), `__tests__/randomization-minimization.test.ts` (hand-calculated minimization cohort) | Pass (`vitest`, `#4000` and `#4002`, 2026-11-22) |
| `RND-QUALI-003` | Cross-browser consistency | `#4016` | `Implemented` | `__tests__/e2e/randomization-cross-engine.spec.ts` (the default plan with a fixed seed must give one pinned content digest in the Chromium, Mobile Chrome, Mobile Safari and Tablet Safari projects; Firefox has no project and is not covered) | Pass (`playwright`, Chromium and Mobile Chrome locally, `#4016`, 2026-12-08); WebKit runs in the CI Device Coverage Gate |
| `RND-QUALI-004` | Artifact and dependency provenance | `#3998` | `Implemented` | `__tests__/randomization-contracts.test.ts`, `__tests__/dependency-cruiser-boundaries.test.ts` | Pass (`vitest` + `depcruise`, `#3998`, 2026-11-19) |

## Measured resource limits

`RANDOMIZATION_RESOURCE_LIMITS` in `lib/randomization/types.ts` sets the
preflight ceilings: 100,000 rows, 4,096 stratum intersections, 16 arms, 256
sites, 16 factors, 64 levels per factor, 8 MiB imports, 200 Monte Carlo
repetitions and 10,000,000 aggregate simulation rows. Preflight refuses a plan
over any ceiling before it expands intersections or rows (under 2 ms in every
run below).

`scripts/randomization-limits.ts` runs the engines, verifier and exports at
those ceilings on synthetic plans and writes
`.benchmark-results/randomization/limits.json`. Reproduce it with:

```sh
node --import tsx --expose-gc scripts/randomization-limits.ts
```

The figures below come from runs on 2026-12-08: Node v22.23.5, Linux, a
4-core 2.3 GHz Xeon and 16 GB of memory. They describe that machine, run
single-threaded in Node, and are not a browser budget. A browser worker is
usually slower, and a tab has less memory to spare. Minimization figures are
from after the open-intersection index (see below); the PDF figures are from
the first run, since the PDF step did not change.

### At the 100,000-row ceiling

| Step | Block: 4 arms, 256 sites, 4,096 intersections | Minimization: 4 arms, 256 sites, 16 intersections |
| --- | --- | --- |
| Generate | 1.5 s | 1.2 s (493 s before the index) |
| Build artifact and content digest | 2.7 s | 1.5 s |
| CSV export | 0.8 s, 12.3 MB | 0.3 s, 6.0 MB |
| Allocation JSON export | 0.9 s, 73.2 MB | 0.5 s, 42.5 MB |
| Workbook (xlsx) export | 4.5 s, 5.5 MB | 3.0 s, 3.6 MB |
| PDF report export | 62 s, 351 MB, peak RSS 3.8 GB | 44 s, 177 MB, peak RSS 4.9 GB |
| Verify the JSON download at the 8 MiB import limit | Refused: fits about 10,900 rows | Refused: fits about 18,800 rows |
| Verify the same file with the limit raised to fit | 4.1 s, verified | 2.6 s, verified (424 s before the index) |

### Minimization cost per subject

Each subject narrows its site's list of open intersections factor by factor,
so the cost grows with intersections. The lists are built once per site and
filtered again only when a cap closes an intersection.

Before the index, each subject asked the capacity ledger about every
intersection at every site, so cost grew with sites times intersections:
3,240 ms per subject at 256 sites and 4,096 intersections, about 90 hours for
100,000 rows. The index keeps the exact rows: a test pins row digests recorded
from the earlier engine (`__tests__/randomization-open-intersections.test.ts`),
and 303 random plans with closing caps gave identical rows in both engines.

| Sites | Intersections | ms per subject (2,000 subjects) | 100,000 rows, extrapolated | Before the index |
| --- | --- | --- | --- | --- |
| 2 | 2 | 0.01 | 1 s | 0.02 ms |
| 2 | 16 | 0.02 | 2 s | 0.07 ms |
| 2 | 256 | 0.04 | 4 s | 1.9 ms |
| 2 | 4,096 | 0.33 | 33 s | 40 ms |
| 256 | 2 | 0.02 | 2 s | 0.4 ms |
| 256 | 16 | 0.03 | 3 s | 3.8 ms |
| 256 | 256 | 0.05 | 5 s | 139 ms |
| 256 | 4,096 | 0.31 | 31 s | 3,240 ms |

### Monte Carlo QA and cancellation

- 200 repetitions of a 50,000-row minimization plan (2 sites, one binary
  factor), so 10,000,000 aggregate rows: 37 s in all (89 s before the index).
  The slowest single repetition took 0.3 s.
- QA runs one repetition per step and yields between steps, in the worker
  and in the fallback alike, so a cancel stops it within one repetition
  (0.3 s at most in this run). Cancelling after one repetition counted the
  other 199 as canceled.
- In a worker, cancel terminates the worker at once
  (`__tests__/randomization-cancel-contract.test.ts`). The main-thread
  fallback runs generation in three phases (validate, generate, hash) and
  stops at the next phase boundary, so a cancel there waits for the running
  phase. The fallback refuses plans over `MAIN_THREAD_ROW_BUDGET` (20,000
  rows) to keep that wait short.

### Gaps these measurements show

- **Imports:** the allocation JSON that Study Studio exports is larger than
  the 8 MiB import limit above about 10,900 rows (block) or 18,800 rows
  (minimization), so those downloads can't be re-verified in the browser.
- **PDF report:** at 100,000 rows the PDF takes about a minute and needs
  several GB of memory, more than a browser tab can count on. In Node, about
  1.5 GB stayed in the heap after the PDF steps and was not released.
- **Minimization at scale (fixed):** before the open-intersection index,
  generation took over an hour once sites times intersections reached about
  8,000, and days at the ceilings. At 256 sites and 4,096 intersections,
  100,000 rows now extrapolate to about 31 s from a 2,000-subject run.
- **Browser figures (measured in headless Chromium on production build):**
  - Generating a 4,000-row block schedule (2 sites × 2,000 subjects) in the
    randomization Web Worker completed in 396 ms wall time with **0**
    main-thread long tasks (>50 ms), a maximum `requestAnimationFrame` frame
    gap of 16.8 ms (60 fps render budget preserved), and bounded worker
    messaging (3 outbound messages / 1,864 B, 6 inbound messages / 7,104 B;
    full schedule rows stay inside the worker).
  - Running 50 Monte Carlo QA repetitions on that 4,000-row plan (200,000
    aggregate rows) in the dedicated QA Web Worker completed in 900 ms wall
    time with **0** main-thread long tasks (>50 ms), a maximum
    `requestAnimationFrame` frame gap of 16.8 ms, and 1 outbound message
    (1,375 B) plus 19 inbound progress and summary messages (6,542 B).
- **Host page and bundle gates:**
  - `npm run bench:pages` (1 warmup + 3 measured runs against production
    `next start`): `/study-studio` TTFB 5.1 ms, LCP 220 ms, CLS 0.000
    (PASS); `/clinical` TTFB 9.2 ms, LCP 232 ms, CLS 0.000 (PASS);
    `/study-data` TTFB 9.2 ms, LCP 240 ms, CLS 0.000 (PASS) — all within
    the host budgets (LCP <= 2,500 ms, TTFB <= 800 ms, CLS <= 0.1).
  - `npm run analyze:bundle`: initial shared gzip **146.7 kB** (within the
    400 KiB host budget and 525 kB guard limit), 454 production chunks with
    all ordinary chunks within the 350 kB chunk budget; workbook/PDF
    document exporters remain dynamically imported on demand.
