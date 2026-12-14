import type { Metadata } from "next";
import { IntentLink } from "@/components/ui/IntentLink";
import { PageLayout } from "@/components/PageLayout";
import { OperationsDashboard } from "@/components/platform/operations/OperationsDashboard";
import {
  REGULATORY_WORDING,
  SYNTHETIC_DATA_NOTICE,
} from "@/lib/clinical-platform/presets";
import { buildRouteMetadata, ROUTE_METADATA_CONFIGS } from "@/lib/seo-metadata";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import { PlatformWorkbenchNav } from "@/components/platform/PlatformWorkbenchNav";
import { getBreadcrumbTrailSchema } from "@/lib/navigation";
import { getBreadcrumbSchema } from "@/lib/seo";

const LINK =
  "text-amber-300 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-amber-400";

export const metadata: Metadata = buildRouteMetadata(
  ROUTE_METADATA_CONFIGS.platformOperations
);

export default function PlatformOperationsPage() {
  return (
    <PageLayout className="overflow-x-hidden bg-[#0d0e11] text-[#f4f4f6]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: getBreadcrumbSchema(
            getBreadcrumbTrailSchema("/platform/operations")
          ),
        }}
      />
      <header className="border-b border-white/[0.08] pb-10">
        <Breadcrumbs path="/platform/operations" />
        <PlatformWorkbenchNav path="/platform/operations" className="mt-4" />
        <p className="mt-6 font-mono text-xs uppercase tracking-[0.18em] text-amber-400">
          Dashboards / Operations
        </p>
        <h1 className="mt-4 max-w-4xl text-4xl font-semibold tracking-[-0.035em] sm:text-6xl">
          Clinical operations dashboards
        </h1>
        <p className="mt-5 max-w-3xl text-slate-300">
          Enrollment, site activation, data management, quality, risk and
          milestones for a synthetic sponsor portfolio. Drill from the portfolio
          to a study, a country and a site. Every number comes from the governed
          metric registry, and every chart has its data table. A study&apos;s
          Risk tab shows its key risk indicators, quality tolerance limits and
          central statistical monitoring. The{" "}
          <IntentLink href="/platform/portfolio" className={LINK}>
            portfolio dashboard
          </IntentLink>{" "}
          puts every study side by side, the{" "}
          <IntentLink href="/platform/explore" className={LINK}>
            metrics explorer
          </IntentLink>{" "}
          takes a question of your own, and the{" "}
          <IntentLink href="/platform/governance" className={LINK}>
            data catalog
          </IntentLink>{" "}
          gives each metric&apos;s definition and owner.
        </p>
        <p className="mt-4 border-l-2 border-amber-500 pl-3 text-sm text-amber-200">
          {SYNTHETIC_DATA_NOTICE} {REGULATORY_WORDING}
        </p>
      </header>
      <div className="pt-10">
        <OperationsDashboard />
      </div>
    </PageLayout>
  );
}
