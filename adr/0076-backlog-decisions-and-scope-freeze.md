# 0076. Backlog Decisions and Scope Freeze

Date: 2026-12-28

## Status

Accepted on 2026-12-28 by the owner, after a review of all 86 open issues.
Amends [ADR 0014](0014-clerk-auth-admin-portal.md),
[ADR 0062](0062-three-views-per-arcade-game.md),
[ADR 0066](0066-clinical-data-platform-architecture.md),
[ADR 0067](0067-crf-agent-beta-contract.md),
[ADR 0070](0070-always-free-aws-data-stores.md) and
[ADR 0075](0075-seven-section-case-study-template.md).

## Context

Most open issues described optional growth: more views, more studies, more
studios. Many were blocked on each other, on source files the site does not
have, or on people who were never recruited. Several decisions were recorded
only in issue text, chiefly the decision table on [#3172](https://github.com/fderuiter/deruiter.dev/issues/3172). Closing the
issues without moving those decisions would lose them.

## Decision

The site stays as it is. An issue stays open only if it protects the live site,
needs the owner's hands, or carries out a decision already approved. Anything
below can come back as a new issue when there is a reason to build it.

### Kept open

| Issue                                                          | Why it stays                                       |
| -------------------------------------------------------------- | -------------------------------------------------- |
| [#3586](https://github.com/fderuiter/deruiter.dev/issues/3586) | There is no working database backup.               |
| [#3036](https://github.com/fderuiter/deruiter.dev/issues/3036) | Account settings only the owner can change.        |
| [#3471](https://github.com/fderuiter/deruiter.dev/issues/3471) | The visitor connection hash is not keyed yet.      |
| [#3667](https://github.com/fderuiter/deruiter.dev/issues/3667) | Dated dependency exceptions and upstream upgrades. |

### Not being built

| Area                                                  | Decision                                                                                                                                                                                              | Issues                                                                                                                                                                                         |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Clinical Study Studio                                 | The shipped design, schedule and randomization views are the scope. No M11 narrative editor, DOCX export, findings panel or CDISC CORE run over its templates.                                        | [#3071](https://github.com/fderuiter/deruiter.dev/issues/3071)                                                                                                                                 |
| Study data links                                      | The trace ends at the collected record. Define-XML does not cite aCRF pages.                                                                                                                          | [#3088](https://github.com/fderuiter/deruiter.dev/issues/3088), [#3755](https://github.com/fderuiter/deruiter.dev/issues/3755)                                                                 |
| Evaluation set and readiness scorecard                | Not built. If this returns: synthetic data under CC0, code under Apache-2.0, a match needs both domain and variable, and a zero denominator reads "not scored".                                       | [#3528](https://github.com/fderuiter/deruiter.dev/issues/3528), [#3529](https://github.com/fderuiter/deruiter.dev/issues/3529), [#3535](https://github.com/fderuiter/deruiter.dev/issues/3535) |
| CDASHIG 2.3 and ADaM OCCDS 1.1                        | Pins stay at CDASHIG 2.2 and OCCDS 1.0. An upgrade needs CDISC's own release package; no unofficial mirror and no paid API.                                                                           | [#3096](https://github.com/fderuiter/deruiter.dev/issues/3096), [#3097](https://github.com/fderuiter/deruiter.dev/issues/3097)                                                                 |
| Platform modernization case study and operating model | Not written. They need first-hand facts, and no employer is named on the site.                                                                                                                        | [#2647](https://github.com/fderuiter/deruiter.dev/issues/2647)                                                                                                                                 |
| Platform capabilities                                 | dbt, SQL Server in CI, Power BI, the migration lab, interoperability adapters, the controls matrix, the validation package and vendor oversight are not planned. `/platform` lists only what shipped. | [#2620](https://github.com/fderuiter/deruiter.dev/issues/2620)                                                                                                                                 |
| Warehouse database                                    | No separate Neon warehouse and no build-time reads of a load manifest or run history. The manual loader stays.                                                                                        | [#2974](https://github.com/fderuiter/deruiter.dev/issues/2974), [#3778](https://github.com/fderuiter/deruiter.dev/issues/3778)                                                                 |
| CRF Studio user sessions                              | No recruited sessions. The gate still holds the AI beta (see ADR 0067).                                                                                                                               | [#2681](https://github.com/fderuiter/deruiter.dev/issues/2681)                                                                                                                                 |
| Working With Duck                                     | Reopened the same day; see the amendment below.                                                                                                                                                       | [#3902](https://github.com/fderuiter/deruiter.dev/issues/3902)                                                                                                                                 |
| Retro Labyrinth touch tuning and per-view telemetry   | Boss timing stays. Nothing counts launches or completions by view.                                                                                                                                    | [#2383](https://github.com/fderuiter/deruiter.dev/issues/2383), [#2372](https://github.com/fderuiter/deruiter.dev/issues/2372)                                                                 |
| Newsletter                                            | One email per confirmed subscriber stays. No Resend broadcast, and no full-access Resend key.                                                                                                         | [#3203](https://github.com/fderuiter/deruiter.dev/issues/3203)                                                                                                                                 |
| Case-study sections                                   | Existing studies keep their format. New ones can use the ADR 0075 template.                                                                                                                           | [#3561](https://github.com/fderuiter/deruiter.dev/issues/3561)                                                                                                                                 |
| Route lists and DX Doctor layout                      | Hand-written route lists stay, with DX Doctor checking that they agree.                                                                                                                               | [#3494](https://github.com/fderuiter/deruiter.dev/issues/3494), [#3496](https://github.com/fderuiter/deruiter.dev/issues/3496)                                                                 |
| Issue Hygiene                                         | Stays in dry-run.                                                                                                                                                                                     | [#3591](https://github.com/fderuiter/deruiter.dev/issues/3591)                                                                                                                                 |
| Lint toolchain                                        | `eslint-config-next` stays; no replacement stack to clear an audit finding.                                                                                                                           | [#3671](https://github.com/fderuiter/deruiter.dev/issues/3671)                                                                                                                                 |
| Type scale                                            | Stays in `px` for now. The approved approach (move to `rem`) still applies if it is picked up again.                                                                                                  | [#3977](https://github.com/fderuiter/deruiter.dev/issues/3977)                                                                                                                                 |
| Real-device checks                                    | Not scheduled for now. No game becomes phone-ready without one, and gamepad support is tested only with simulated controllers.                                                                        | [#2898](https://github.com/fderuiter/deruiter.dev/issues/2898)                                                                                                                                 |

## Invariant Compliance

- **AGENTS.md Invariants**: section 9 (docs and code agree: `/platform` and the
  README no longer promise unbuilt work), section 18 (no routes change),
  section 20 (no claim without evidence).
- **Verification**: `npm run quality`, `npm test`, and
  `npx vitest run __tests__/platform-hub.test.tsx __tests__/clinical-journey.test.ts __tests__/clinical-journey-nav.test.tsx`.

## Consequences

### Positive

- An open issue now means something will be done.
- Visitors see what exists rather than a list of plans.

### Negative / Trade-offs

- Detailed specifications sit in closed issues. The links above lead to them.
- The site shows older CDASHIG and OCCDS versions than the newest published.
  The standards page already states both versions.

## Amendment 2026-12-28: Working With Duck

The owner reopened Working With Duck after this record was accepted. A review
of the game found that it could be won without playing it, so the change covers
the rules as well as the controls.

- **Rules**: a sprint is won by answering what Duck needs. Holding him,
  mashing treats and throwing the ball no longer cancel an emergency or stand
  in for work. Picking him up slows a potty countdown but never resets it.
  `__tests__/working-with-duck-fair-play.test.ts` simulates each of those
  strategies, and a player who looks after Duck, in every sprint.
- **Controls**: every place and action has a key, and the park, the whistle
  and leaving the bath have a gamepad button. One key (C) covers belly rubs, mopping and refilling
  bowls, and Space does the next useful thing in the park and the bath. A tap
  on Duck calls Sit or Drop It, and a drag carries him.
- **Not taken up**: a toy tray and draggable props from
  [#3902](https://github.com/fderuiter/deruiter.dev/issues/3902). The game is
  still not phone-ready, since no real-device check has been made.
