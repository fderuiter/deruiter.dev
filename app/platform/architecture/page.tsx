import type { Metadata } from "next";
import { PageLayout } from "@/components/PageLayout";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import { PlatformWorkbenchNav } from "@/components/platform/PlatformWorkbenchNav";
import { CASE_STUDY_TEMPLATE } from "@/lib/case-studies";
import {
  REGULATORY_WORDING,
  SYNTHETIC_DATA_NOTICE,
} from "@/lib/clinical-platform/presets";
import { getBreadcrumbTrailSchema } from "@/lib/navigation";
import { getBreadcrumbSchema } from "@/lib/seo";
import { buildRouteMetadata, ROUTE_METADATA_CONFIGS } from "@/lib/seo-metadata";
import ArchitectureViews from "./ArchitectureViews";

export const metadata: Metadata = buildRouteMetadata(
  ROUTE_METADATA_CONFIGS.platformArchitecture
);

/** The case-study template's architecture section (ADR 0075). */
const section = CASE_STUDY_TEMPLATE.find((s) => s.id === "architecture-views")!;

export default function PlatformArchitecturePage() {
  return (
    <PageLayout className="overflow-x-hidden bg-[#0d0e11] text-[#f4f4f6]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: getBreadcrumbSchema(
            getBreadcrumbTrailSchema("/platform/architecture")
          ),
        }}
      />
      <header className="border-b border-white/[0.08] pb-10">
        <Breadcrumbs path="/platform/architecture" />
        <PlatformWorkbenchNav path="/platform/architecture" className="mt-4" />
        <p className="mt-6 font-mono text-xs uppercase tracking-[0.18em] text-amber-400">
          Clinical Data Platform / Architecture
        </p>
        <h1 className="mt-4 max-w-4xl text-4xl font-semibold tracking-[-0.035em] sm:text-6xl">
          Platform architecture views
        </h1>
        <p className="mt-5 max-w-3xl text-slate-300">
          The same platform drawn three ways. Pick a view to change the diagram
          and the list under it. A component keeps its name in every view it
          appears in.
        </p>
        <p className="mt-4 border-l-2 border-amber-500 pl-3 text-sm text-amber-200">
          {SYNTHETIC_DATA_NOTICE} {REGULATORY_WORDING}
        </p>
      </header>
      <section aria-labelledby="architecture-views" className="py-10">
        <h2
          id="architecture-views"
          className="text-2xl font-semibold tracking-[-0.035em]"
        >
          {section.title}
        </h2>
        <ArchitectureViews />
      </section>
    </PageLayout>
  );
}
