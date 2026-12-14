import type { Metadata } from "next";
import { IntentLink } from "@/components/ui/IntentLink";
import { PageLayout } from "@/components/PageLayout";
import { GovernanceWorkspace } from "@/components/platform/governance/GovernanceWorkspace";
import { buildGovernanceContent } from "@/components/platform/governance/governance-session";
import {
  REGULATORY_WORDING,
  SYNTHETIC_DATA_NOTICE,
} from "@/lib/clinical-platform/presets";
import { buildRouteMetadata, ROUTE_METADATA_CONFIGS } from "@/lib/seo-metadata";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import { PlatformWorkbenchNav } from "@/components/platform/PlatformWorkbenchNav";
import { getBreadcrumbTrailSchema } from "@/lib/navigation";
import { getBreadcrumbSchema } from "@/lib/seo";

export const metadata: Metadata = buildRouteMetadata(
  ROUTE_METADATA_CONFIGS.platformGovernance
);

const SECTIONS = [
  { id: "catalog", name: "Data catalog" },
  { id: "lineage", name: "Lineage" },
  { id: "quality", name: "Data quality" },
  { id: "glossary", name: "Business glossary" },
  { id: "stewardship", name: "Stewardship" },
  { id: "policies", name: "Policies" },
] as const;

const linkClass =
  "text-amber-300 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-amber-400";

export default function PlatformGovernancePage() {
  const content = buildGovernanceContent();
  return (
    <PageLayout className="overflow-x-hidden bg-[#0d0e11] text-[#f4f4f6]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: getBreadcrumbSchema(
            getBreadcrumbTrailSchema("/platform/governance")
          ),
        }}
      />
      <header className="border-b border-white/[0.08] pb-10">
        <Breadcrumbs path="/platform/governance" />
        <PlatformWorkbenchNav path="/platform/governance" className="mt-4" />
        <p className="mt-6 font-mono text-xs uppercase tracking-[0.18em] text-amber-400">
          Governance / Catalog
        </p>
        <h1 className="mt-4 max-w-4xl text-4xl font-semibold tracking-[-0.035em] sm:text-6xl">
          Data rules and catalog (Data Governance)
        </h1>
        <p className="mt-5 max-w-3xl text-slate-300">
          Every data product and governed metric on the platform, in one
          catalog: who owns it, who looks after it, how it is classified,
          whether it met its contract, how it scores on data quality, and what
          reads it. The business glossary holds the terms the metrics are
          defined in, the stewardship model says who decides what, and the
          policies set the rules, each one saying whether code or a person
          applies it. All of it is derived from the same definitions that build
          the{" "}
          <IntentLink href="/platform/operations" className={linkClass}>
            dashboards
          </IntentLink>{" "}
          and the{" "}
          <IntentLink href="/platform/explore" className={linkClass}>
            explorer
          </IntentLink>
          , so the catalog cannot drift from them.
        </p>
        <p className="mt-4 border-l-2 border-amber-500 pl-3 text-sm text-amber-200">
          {SYNTHETIC_DATA_NOTICE} {REGULATORY_WORDING}
        </p>
        <nav aria-label="On this page" className="mt-8">
          <ul className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
            {SECTIONS.map((section) => (
              <li key={section.id}>
                <a
                  href={`#${section.id}`}
                  className={`${linkClass} inline-flex min-h-12 items-center`}
                >
                  {section.name}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      <div className="pt-10">
        <GovernanceWorkspace initialContent={content} />
      </div>
    </PageLayout>
  );
}
