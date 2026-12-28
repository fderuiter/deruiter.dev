# 0075. Seven-Section Case-Study Template

Date: 2026-12-08

## Status

Accepted on 2026-12-08 under
[#3557](https://github.com/fderuiter/deruiter.dev/issues/3557), recording the
decisions the owner approved on 2026-11-10. Supersedes section 1 (the
mandatory 5-section editorial structure) of
[ADR 0016](0016-case-study-editorial-and-multi-platform-linkage-standard.md).
The rest of ADR 0016 (hero bar, CLI sandbox, issue rollout) still stands.

## Context

ADR 0016 made every case study follow five engineering sections: executive
summary, deep-dive architecture, runtime data flow, code snippets, and
trade-offs. That structure describes code well, but it leaves out what a
reader evaluating clinical data and solutions architecture work needs to see:
who the system served, which standards and regulations shaped it, and how its
quality was measured.

Epic #3530 asked for one template that every case study renders through. Two
mandatory structures cannot both hold, so the template has to replace the
five-section rule rather than sit beside it.

Case-study records are static modules in `lib/case-studies/studies/`, and a
published database row with the same slug takes precedence (ADR 0012). The
database has no column for template content.

## Decision

1. Every case study is written to seven sections, rendered in this order:
   - **Business Context**: the problem and what it cost before the system.
   - **Stakeholders**: who uses, depends on and approves the system.
   - **Architecture Views**: conceptual, logical and physical views.
   - **Standards and Enforcement**: the standards followed and the check that
     enforced each one.
   - **Compliance Constraints**: the regulations and policies, and the design
     choice each one forced.
   - **Quality Metrics**: sourced metrics, their targets and how they were
     collected.
   - **Outcome**: what changed, what is still unsolved and what would change
     next time.
2. Each section's title and authoring prompt live in one module under
   `lib/case-studies/template/`. `CASE_STUDY_TEMPLATE` fixes the order, and
   the barrel `lib/case-studies/index.ts` is its only public entry point
   (AGENTS.md section 21).
3. `CaseStudyData.sections` is optional. When present it holds every section,
   each either a Markdown `body` or `notApplicable` with the reason the section
   does not apply to that system. A not-applicable reason never stands in for
   a fact that has not been sourced yet.
4. `components/case-study/CaseStudySections.tsx` renders the sections in
   template order. A skipped section keeps its heading and shows its reason,
   so no heading is ever empty. The component holds no prompt text.
5. Existing case studies keep rendering only `editorial_content` and
   `architectural_narrative` until #3561 supplies sourced section content. No
   placeholder or "to be sourced" marker is shown.
6. Template content is static. `mapCaseStudyRecordToData` carries a static
   study's `sections` onto its database row, so a published row does not hide
   them. No schema migration is needed.

## Invariant Compliance

- **AGENTS.md Invariants**: section 21 (public barrel only), section 10 (axe
  scan of the rendered sections in `__tests__/case-study-sections.test.tsx`),
  section 13 (`min-w-0` on section containers), section 20 (graphite surfaces
  and Steel accent for the not-applicable label).
- **Verification**: `npm run typecheck`, `npm test --
__tests__/case-study-sections.test.tsx __tests__/case-studies-exports.test.ts
__tests__/case-study-content-integrity.test.tsx`, `npm run lint:boundaries`,
  `npm run check-docs-drift`.

## Consequences

### Positive

- One structure for every case study, written around the reader's questions
  about the system rather than its code alone.
- Authors get the prompt for each section next to the content contract.
- Studies can adopt the template one at a time without a migration.

### Negative / Trade-offs

- Until #3561 lands, the site shows two structures: studies on the template
  and studies still on the editorial and narrative fields.
- Section content edited in the database is not supported; it ships through a
  pull request like the rest of the static dataset.

## Amendment 2026-12-28: existing studies are not converted

[#3561](https://github.com/fderuiter/deruiter.dev/issues/3561) closed as not planned ([ADR 0076](0076-backlog-decisions-and-scope-freeze.md)). Existing studies keep the editorial and
narrative fields for good, and new ones can use the template.
