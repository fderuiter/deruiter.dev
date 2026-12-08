import type { Metadata } from "next";
import { AiVendorRubric } from "@/components/clinical/AiVendorRubric";
import { PageLayout } from "@/components/PageLayout";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import {
  AI_GOVERNANCE_PAGE_COPY,
  COU_TEMPLATE,
  REVIEW_RULES,
} from "@/lib/clinical-ai-governance";
import { getBreadcrumbTrailSchema } from "@/lib/navigation";
import { getBreadcrumbSchema } from "@/lib/seo";
import { buildRouteMetadata, ROUTE_METADATA_CONFIGS } from "@/lib/seo-metadata";
import { AiGovernanceWorkspace } from "./AiGovernanceWorkspace";
import { loadAiGovernanceEvidence, loadWorkedExample } from "./evidence";

export const metadata: Metadata = buildRouteMetadata(
  ROUTE_METADATA_CONFIGS.clinicalAiGovernance
);

const LINK =
  "underline decoration-zinc-600 underline-offset-4 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400";

/**
 * Interactive AI governance workspace at `/clinical/ai-governance`.
 *
 * Precomputes deterministic CRF linter violations, recorded CDISC CORE views,
 * pinned standard versions and SHA-256 package digests on `DEMO-301` at build
 * time, then mounts client review and evaluation controls.
 */
export default async function ClinicalAiGovernancePage() {
  const copy = AI_GOVERNANCE_PAGE_COPY;
  const template = COU_TEMPLATE;
  const rules = REVIEW_RULES;
  const [evidence, example] = await Promise.all([
    loadAiGovernanceEvidence(),
    loadWorkedExample(),
  ]);

  return (
    <PageLayout className="overflow-x-hidden bg-[#0d0e11] text-[#f4f4f6]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: getBreadcrumbSchema(
            getBreadcrumbTrailSchema("/clinical/ai-governance")
          ),
        }}
      />
      <header className="border-b border-white/[0.08] pb-10 sm:pb-14">
        <Breadcrumbs path="/clinical/ai-governance" />
        <p className="mt-8 font-mono text-xs uppercase tracking-[0.2em] text-amber-400">
          {copy.eyebrow}
        </p>
        <h1 className="mt-4 max-w-4xl text-4xl font-semibold tracking-[-0.035em] sm:text-6xl">
          {copy.title}
        </h1>
        <p className="mt-6 max-w-3xl text-base leading-relaxed text-slate-300 sm:text-lg">
          {copy.intro}
        </p>
        <p
          role="note"
          className="mt-6 max-w-3xl border-l-2 border-amber-500 pl-4 text-sm leading-relaxed text-slate-300"
        >
          {copy.banner}
        </p>

        <nav aria-label="On this page" className="mt-8">
          <ul className="flex min-w-0 flex-wrap gap-x-6 gap-y-2 text-sm">
            <li className="min-w-0">
              <a
                href="#context-of-use-template"
                className={`${LINK} inline-flex min-h-11 items-center text-amber-300`}
              >
                {template.heading}
              </a>
            </li>
            <li className="min-w-0">
              <a
                href="#risk-tiers-and-review-rules"
                className={`${LINK} inline-flex min-h-11 items-center text-amber-300`}
              >
                {rules.heading}
              </a>
            </li>
            <li className="min-w-0">
              <a
                href="#worked-example"
                className={`${LINK} inline-flex min-h-11 items-center text-amber-300`}
              >
                {example.heading}
              </a>
            </li>
            {copy.sections.map((section) => (
              <li key={section.id} className="min-w-0">
                <a
                  href={`#${section.id}`}
                  className={`${LINK} inline-flex min-h-11 items-center text-amber-300`}
                >
                  {section.heading}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      <section aria-labelledby="references-title" className="py-10 sm:py-14">
        <h2
          id="references-title"
          className="text-2xl font-semibold tracking-[-0.02em] sm:text-3xl"
        >
          {copy.referencesHeading}
        </h2>
        <p className="mt-3 max-w-3xl text-slate-300">{copy.referencesIntro}</p>
        <ul className="mt-6 grid min-w-0 gap-4 md:grid-cols-3">
          {copy.references.map((ref) => (
            <li
              key={ref.id}
              className="min-w-0 border border-white/[0.08] bg-[#13151a] p-5"
            >
              <h3 className="break-words text-lg font-semibold tracking-[-0.02em]">
                <a href={ref.href} className={LINK}>
                  {ref.title}
                </a>
              </h3>
              <p className="mt-2 break-words font-mono text-xs text-amber-400">
                {ref.status}
              </p>
              <p className="mt-3 break-words text-sm leading-relaxed text-slate-300">
                {ref.summary}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section
        aria-labelledby="context-of-use-template"
        className="section-isolate min-w-0 border-t border-white/[0.08] py-10 sm:py-14"
      >
        <h2
          id="context-of-use-template"
          className="scroll-mt-24 text-2xl font-semibold tracking-[-0.02em] sm:text-3xl"
        >
          {template.heading}
        </h2>
        <p className="mt-3 max-w-3xl break-words text-slate-300">
          {template.intro}
        </p>
        <p
          data-testid="cou-template-status"
          className="mt-4 max-w-3xl break-words font-mono text-xs text-amber-400"
        >
          {template.status}
        </p>
        <ol className="mt-6 grid min-w-0 gap-4 md:grid-cols-2">
          {template.steps.map((step) => (
            <li
              key={step.step}
              className="min-w-0 border border-white/[0.08] bg-[#13151a] p-5"
            >
              <h3 className="break-words text-lg font-semibold tracking-[-0.02em]">
                <span className="font-mono text-sm text-amber-400">
                  Step {step.step}
                </span>{" "}
                {step.title}
              </h3>
              <p className="mt-2 break-words text-sm leading-relaxed text-slate-300">
                {step.purpose}
              </p>
              <p className="mt-4 font-mono text-xs uppercase tracking-[0.14em] text-slate-400">
                Reviewer fills in
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-300">
                {step.reviewerFields.map((field) => (
                  <li key={field} className="break-words">
                    {field}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
        <p className="mt-6 max-w-3xl break-words border-l-2 border-slate-500 pl-4 text-sm leading-relaxed text-slate-300">
          {template.lifecycle}
        </p>
      </section>

      <section
        aria-labelledby="risk-tiers-and-review-rules"
        className="section-isolate min-w-0 border-t border-white/[0.08] py-10 sm:py-14"
      >
        <h2
          id="risk-tiers-and-review-rules"
          className="scroll-mt-24 text-2xl font-semibold tracking-[-0.02em] sm:text-3xl"
        >
          {rules.heading}
        </h2>
        <p className="mt-3 max-w-3xl break-words text-slate-300">
          {rules.intro}
        </p>
        <ul className="mt-6 grid min-w-0 gap-4 lg:grid-cols-3">
          {rules.tiers.map((tier) => (
            <li
              key={tier.id}
              data-testid={`review-tier-${tier.id}`}
              className="min-w-0 border border-white/[0.08] bg-[#13151a] p-5"
            >
              <h3 className="break-words text-lg font-semibold tracking-[-0.02em]">
                {tier.label} tier
              </h3>
              <p className="mt-2 break-words text-sm leading-relaxed text-slate-300">
                {tier.when}
              </p>
              <dl className="mt-4 space-y-3 text-sm">
                <div className="min-w-0">
                  <dt className="font-mono text-xs uppercase tracking-[0.14em] text-slate-400">
                    Synthetic example
                  </dt>
                  <dd className="mt-1 break-words text-slate-300">
                    {tier.exampleStep}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="font-mono text-xs uppercase tracking-[0.14em] text-slate-400">
                    Review before use
                  </dt>
                  <dd className="mt-1 break-words text-slate-300">
                    {tier.reviewBeforeUse}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="font-mono text-xs uppercase tracking-[0.14em] text-slate-400">
                    Evidence to ask for
                  </dt>
                  <dd className="mt-1">
                    <ul className="list-disc space-y-1 pl-5 text-slate-300">
                      {tier.evidence.map((item) => (
                        <li key={item} className="break-words">
                          {item}
                        </li>
                      ))}
                    </ul>
                  </dd>
                </div>
              </dl>
            </li>
          ))}
        </ul>
        <div className="mt-8 grid min-w-0 gap-6 lg:grid-cols-3">
          {rules.ruleLists.map((list) => (
            <div key={list.id} className="min-w-0">
              <h3
                id={list.id}
                className="scroll-mt-24 break-words text-lg font-semibold tracking-[-0.02em]"
              >
                {list.heading}
              </h3>
              <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-300">
                {list.rules.map((rule) => (
                  <li key={rule} className="break-words">
                    {rule}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <h3 className="mt-8 font-mono text-xs uppercase tracking-[0.14em] text-slate-400">
          Sources
        </h3>
        <ul className="mt-2 space-y-2 text-sm text-slate-300">
          {rules.sources.map((source) => (
            <li key={source.title} className="min-w-0 break-words">
              <a href={source.href} className={LINK}>
                {source.title}
              </a>{" "}
              <span className="font-mono text-xs text-amber-400">
                Published {source.published}. Checked on {source.checkedOn}.
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-10">
          <AiVendorRubric />
        </div>
      </section>

      <section
        aria-labelledby="worked-example"
        className="section-isolate min-w-0 border-t border-white/[0.08] py-10 sm:py-14"
      >
        <h2
          id="worked-example"
          className="scroll-mt-24 text-2xl font-semibold tracking-[-0.02em] sm:text-3xl"
        >
          {example.heading}
        </h2>
        <p className="mt-3 max-w-3xl break-words text-slate-300">
          {example.intro}
        </p>
        <p className="mt-4 max-w-3xl break-words font-mono text-sm text-amber-300">
          {example.suggestionLine}
        </p>
        <ol className="mt-6 min-w-0 space-y-3">
          {example.steps.map((step) => (
            <li
              key={step.step}
              className="min-w-0 border-l-2 border-white/[0.08] pl-4 text-sm leading-relaxed text-slate-300"
            >
              <span className="font-mono text-xs text-amber-400">
                Step {step.step}, {step.title}:
              </span>{" "}
              <span className="break-words">{step.entry}</span>
            </li>
          ))}
        </ol>
        <h3 className="mt-8 text-lg font-semibold tracking-[-0.02em]">
          Evidence
        </h3>
        <ul className="mt-3 grid min-w-0 gap-4 md:grid-cols-2">
          {example.evidence.map((line) => (
            <li
              key={line.id}
              data-testid={`worked-evidence-${line.id}`}
              className="min-w-0 border border-white/[0.08] bg-[#13151a] p-5 text-sm"
            >
              <p className="break-words font-semibold text-[#f4f4f6]">
                {line.href ? (
                  <a href={line.href} className={LINK}>
                    {line.label}
                  </a>
                ) : (
                  line.label
                )}
              </p>
              <p className="mt-2 break-words leading-relaxed text-slate-300">
                {line.detail}
              </p>
              {line.unpublishedNote ? (
                <p className="mt-2 break-words font-mono text-xs text-slate-400">
                  {line.unpublishedNote}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <AiGovernanceWorkspace evidence={evidence} />
    </PageLayout>
  );
}
