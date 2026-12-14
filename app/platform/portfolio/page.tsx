import type { Metadata } from "next";
import { IntentLink } from "@/components/ui/IntentLink";
import { PageLayout } from "@/components/PageLayout";
import { PortfolioDashboard } from "@/components/platform/portfolio/PortfolioDashboard";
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
  ROUTE_METADATA_CONFIGS.platformPortfolio
);

export default function PlatformPortfolioPage() {
  return (
    <PageLayout className="overflow-x-hidden bg-[#0d0e11] text-[#f4f4f6]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: getBreadcrumbSchema(
            getBreadcrumbTrailSchema("/platform/portfolio")
          ),
        }}
      />
      <header className="border-b border-white/[0.08] pb-10">
        <Breadcrumbs path="/platform/portfolio" />
        <PlatformWorkbenchNav path="/platform/portfolio" className="mt-4" />
        <p className="mt-6 font-mono text-xs uppercase tracking-[0.18em] text-amber-400">
          Dashboards / Portfolio
        </p>
        <h1 className="mt-4 max-w-4xl text-4xl font-semibold tracking-[-0.035em] sm:text-6xl">
          Portfolio dashboard
        </h1>
        <p className="mt-5 max-w-3xl text-slate-300">
          Eight synthetic studies, each compared with its plan. Stated rules
          rate every study on schedule, budget and quality, and one timeline
          shows every study&apos;s milestones with the slips highlighted. The
          dashboard compares how long each study took to start up, recruit and
          lock its database, forecasts each one&apos;s cost against its budget,
          and estimates when each study still enrolling will enroll its last
          subject, with a what-if that adds sites. Every measure comes from the
          governed metric registry, the enrollment forecast comes from a seeded
          Monte Carlo model, and every chart has its data table. To drill into
          one study, open the{" "}
          <IntentLink
            href="/platform/operations"
            className="text-amber-300 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            operations dashboards
          </IntentLink>
          .
        </p>
        <p className="mt-4 border-l-2 border-amber-500 pl-3 text-sm text-amber-200">
          {SYNTHETIC_DATA_NOTICE} {REGULATORY_WORDING}
        </p>
      </header>
      <div className="pt-10">
        <PortfolioDashboard />
      </div>
    </PageLayout>
  );
}
