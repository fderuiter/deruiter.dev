"use client";

import { UnifiedErrorLayout } from "@/components/UnifiedErrorLayout";

export default function CaseStudyNotFound() {
  return (
    <UnifiedErrorLayout
      badge="ERROR 404"
      title="Case study not found."
      description="The requested case study does not exist or has not been published yet."
      secondaryActionText="Back to Case Studies"
      secondaryActionHref="/case-studies"
      showRetroLabyrinth={true}
    />
  );
}
