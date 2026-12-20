import type { Metadata } from "next";
import { IntentLink } from "@/components/ui/IntentLink";
import { GlossaryTerm } from "@/components/ui/GlossaryTerm";
import { PageLayout } from "@/components/PageLayout";
import { ClinicalJourneyNav } from "@/components/clinical-journey/ClinicalJourneyNav";
import { JourneyStepLabel } from "@/components/clinical-journey/JourneyStepLabel";
import {
  MEDALLION_LAYERS,
  REGULATORY_WORDING,
  SYNTHETIC_DATA_NOTICE,
} from "@/lib/clinical-platform/presets";
import { buildRouteMetadata, ROUTE_METADATA_CONFIGS } from "@/lib/seo-metadata";
import {
  PLATFORM_CAPABILITIES,
  capabilityStatus,
  isArcadeEvidence,
  platformLiveCoverageLabel,
} from "./capabilities";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import { getBreadcrumbTrailSchema } from "@/lib/navigation";
import { getBreadcrumbSchema } from "@/lib/seo";

export const metadata: Metadata = buildRouteMetadata(
  ROUTE_METADATA_CONFIGS.platform
);

const flow = [
  ...MEDALLION_LAYERS.map((layer) => ({
    label: layer.label,
    summary: layer.summary,
  })),
  {
    label: "Semantic",
    summary: "Governed metrics compiled once for every consumer.",
  },
  {
    label: "Decisions",
    summary: "Dashboards, SQL, BI and reviewable evidence.",
  },
];

const LIVE_CAPABILITIES = PLATFORM_CAPABILITIES.filter(
  (capability) => capabilityStatus(capability) === "Live demo"
);
const PLANNED_CAPABILITIES = PLATFORM_CAPABILITIES.filter(
  (capability) => capabilityStatus(capability) === "In progress"
);

const INTERNAL_ROUTE_PILL =
  "inline-flex max-w-full items-center gap-1.5 break-words border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-100 transition-colors hover:border-amber-400 hover:bg-amber-500/20 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400";

const ARCADE_ROUTE_PILL =
  "inline-flex max-w-full items-center gap-1.5 break-words border border-cyan-500/35 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-200 transition-colors hover:border-cyan-400 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400";

const EXTERNAL_LINK_PILL =
  "inline-flex max-w-full items-center gap-1.5 break-words border border-dashed border-white/[0.16] bg-[#13151a] px-3 py-2 text-xs text-slate-300 transition-colors hover:border-slate-400 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400";

const PLANNED_STATUS_BADGE =
  "inline-flex max-w-full items-center break-words border border-white/[0.08] bg-[#13151a] px-3 py-2 font-mono text-xs text-slate-400 select-none cursor-default";

function CapabilityList({
  capabilities,
  startIndex,
}: {
  readonly capabilities: readonly (typeof PLATFORM_CAPABILITIES)[number][];
  readonly startIndex: number;
}) {
  return (
    <div className="mt-4 divide-y divide-white/[0.08] border-y border-white/[0.08]">
      {capabilities.map((capability, offset) => {
        const status = capabilityStatus(capability);
        const displayNumber = String(startIndex + offset + 1).padStart(2, "0");
        return (
          <article
            key={capability.id}
            className="grid min-w-0 gap-4 py-6 md:grid-cols-[3rem_minmax(0,1fr)_minmax(16rem,0.8fr)] md:gap-6"
          >
            <span className="font-mono text-xs tabular-nums text-slate-400">
              {displayNumber}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-3">
                <h4 className="break-words text-lg font-semibold tracking-[-0.035em]">
                  {capability.name}
                </h4>
                <span
                  className={
                    status === "Live demo"
                      ? "border border-emerald-500/40 px-2 py-1 font-mono text-[10px] uppercase text-emerald-300"
                      : "border border-slate-500/40 px-2 py-1 font-mono text-[10px] uppercase text-slate-300"
                  }
                >
                  {status}
                </span>
              </div>
              <p className="mt-2 break-words text-sm leading-relaxed text-slate-300">
                {capability.summary}
              </p>
            </div>
            <ul
              className="flex min-w-0 flex-wrap content-start gap-2"
              aria-label={`${capability.name} evidence`}
            >
              {capability.evidence.map((evidence) => (
                <li
                  key={
                    evidence.kind === "planned" ? evidence.label : evidence.href
                  }
                  className="min-w-0"
                >
                  {evidence.kind === "route" ? (
                    <IntentLink
                      className={
                        isArcadeEvidence(evidence)
                          ? ARCADE_ROUTE_PILL
                          : INTERNAL_ROUTE_PILL
                      }
                      href={evidence.href}
                    >
                      <span>{evidence.label}</span>
                      <span aria-hidden="true">→</span>
                    </IntentLink>
                  ) : evidence.kind === "planned" ? (
                    <span className={PLANNED_STATUS_BADGE}>
                      {evidence.label}
                    </span>
                  ) : (
                    <a
                      className={EXTERNAL_LINK_PILL}
                      href={evidence.href}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <span>{evidence.label}</span>
                      <span aria-hidden="true">↗</span>
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </article>
        );
      })}
    </div>
  );
}

export default function PlatformPage() {
  const liveCoverageLabel = platformLiveCoverageLabel();
  return (
    <PageLayout className="bg-[#0d0e11] text-[#f4f4f6]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: getBreadcrumbSchema(getBreadcrumbTrailSchema("/platform")),
        }}
      />
      <header className="border-b border-white/[0.08] pb-12 sm:pb-16">
        <Breadcrumbs path="/platform" className="mb-6" />
        <JourneyStepLabel path="/platform" fallback="Clinical Data Platform" />
        <h1 className="mt-5 max-w-4xl text-4xl font-semibold tracking-[-0.035em] sm:text-6xl">
          Clinical Data Platform
        </h1>
        <ClinicalJourneyNav path="/platform" className="mt-6" />
        <p className="mt-6 max-w-3xl text-base leading-relaxed text-slate-300 sm:text-lg">
          A synthetic sponsor portfolio, designed as a connected data and
          reporting system. Follow how operational feeds become governed data
          products, shared measures and decisions a study team can inspect.
        </p>
        <div className="mt-8 flex flex-wrap gap-3 font-mono text-xs">
          <span className="border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-amber-300">
            SYNTHETIC PORTFOLIO
          </span>
          <span className="border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-emerald-300">
            {liveCoverageLabel}
          </span>
        </div>
      </header>

      <section aria-labelledby="flow-title" className="py-12 sm:py-16">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.18em] text-amber-400">
              System flow
            </p>
            <h2
              id="flow-title"
              className="mt-2 text-2xl font-semibold tracking-[-0.035em] sm:text-3xl"
            >
              From source to decision
            </h2>
          </div>
          <a
            className="text-sm text-slate-300 underline decoration-zinc-600 underline-offset-4 hover:text-white"
            href="https://github.com/fderuiter/deruiter.dev/blob/main/adr/0066-clinical-data-platform-architecture.md"
          >
            Read the architecture decision
          </a>
        </div>
        <ol
          className="grid gap-2 md:grid-cols-5"
          aria-label="Data platform layers"
        >
          {flow.map((step, index) => (
            <li
              key={step.label}
              className="section-isolate min-w-0 border border-white/[0.08] bg-[#13151a] p-5"
            >
              <span className="font-mono text-xs tabular-nums text-amber-400">
                0{index + 1} / 05
              </span>
              <h3 className="mt-5 text-lg font-semibold tracking-[-0.035em]">
                {step.label}
              </h3>
              <p className="mt-2 break-words text-sm leading-relaxed text-slate-300">
                {step.summary}
              </p>
            </li>
          ))}
        </ol>
        <p className="mt-4 border-l-2 border-emerald-500 pl-4 text-sm leading-relaxed text-slate-300">
          Governance, quality, lineage and validation evidence span every layer.
          The gold layer&apos;s <GlossaryTerm term="sdtm" /> and{" "}
          <GlossaryTerm term="adam" /> come from the{" "}
          <IntentLink
            href="/study-data"
            className="text-slate-100 underline decoration-zinc-600 underline-offset-4 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
          >
            Study Data Pipeline
          </IntentLink>
          , which you can run and trace end to end.
        </p>
      </section>

      <section
        aria-labelledby="capability-title"
        className="border-t border-white/[0.08] py-12 sm:py-16"
      >
        <p className="font-mono text-xs uppercase tracking-[0.18em] text-amber-400">
          Evidence index
        </p>
        <h2
          id="capability-title"
          className="mt-2 text-2xl font-semibold tracking-[-0.035em] sm:text-3xl"
        >
          Capability map
        </h2>
        <p className="mt-3 max-w-3xl text-sm leading-relaxed text-slate-300">
          Live links open internal demonstrations on this site (→). Reference
          notes open architecture decisions in a new tab (↗), and upcoming items
          are labeled as planned.
        </p>
        <div className="mt-8 space-y-10">
          <section aria-labelledby="live-capabilities-title">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3
                id="live-capabilities-title"
                className="font-mono text-xs uppercase tracking-[0.18em] text-emerald-300"
              >
                Live capabilities ({LIVE_CAPABILITIES.length})
              </h3>
              <p className="text-xs text-slate-400">
                Interactive workbenches and pipelines available now
              </p>
            </div>
            <CapabilityList capabilities={LIVE_CAPABILITIES} startIndex={0} />
          </section>

          <section aria-labelledby="planned-capabilities-title">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3
                id="planned-capabilities-title"
                className="font-mono text-xs uppercase tracking-[0.18em] text-slate-300"
              >
                Planned capabilities ({PLANNED_CAPABILITIES.length})
              </h3>
              <p className="text-xs text-slate-400">
                Upcoming capabilities in active design
              </p>
            </div>
            <CapabilityList
              capabilities={PLANNED_CAPABILITIES}
              startIndex={LIVE_CAPABILITIES.length}
            />
          </section>
        </div>
      </section>

      <aside
        className="section-isolate border border-white/[0.08] bg-[#13151a] p-5 sm:p-7"
        aria-label="Demonstration scope"
      >
        <h2 className="font-mono text-xs uppercase tracking-[0.18em] text-amber-400">
          Scope & evidence
        </h2>
        <p className="mt-3 break-words text-sm leading-relaxed text-slate-200">
          {SYNTHETIC_DATA_NOTICE}
        </p>
        <p className="mt-2 break-words text-sm leading-relaxed text-slate-300">
          {REGULATORY_WORDING} No visitor request reaches AWS; the{" "}
          <IntentLink
            className="text-amber-300 underline underline-offset-2"
            href="/platform/architecture"
          >
            physical view
          </IntentLink>{" "}
          shows what is provisioned.
        </p>
      </aside>
    </PageLayout>
  );
}
