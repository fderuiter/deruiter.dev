import CaseStudyPage from "@/app/case-studies/[slug]/page";
import type { Metadata } from "next";
import { buildRouteMetadata, ROUTE_METADATA_CONFIGS } from "@/lib/seo-metadata";
import { FAQAccordion } from "@/components/ui/FAQAccordion";
import { LASER_LOON_FAQ } from "@/lib/faq-content";

// Daily: each regeneration bills Vercel active CPU, and content writes
// revalidate these paths on demand, so the timer is only a backstop (#2971).
export const revalidate = 86400;

export const metadata: Metadata = buildRouteMetadata(
  ROUTE_METADATA_CONFIGS.laserLoonCaseStudy
);

export default async function LaserLoonWorkPage() {
  return (
    <div className="min-h-dvh">
      <CaseStudyPage params={Promise.resolve({ slug: "laser-loon" })} />
      <div className="px-4 sm:px-6 pb-16">
        <FAQAccordion items={LASER_LOON_FAQ} pageUrl="/work/laser-loon" />
      </div>
    </div>
  );
}
