"use client";

import { UnifiedErrorLayout } from "@/components/UnifiedErrorLayout";

export default function BlogPostNotFound() {
  return (
    <UnifiedErrorLayout
      badge="ERROR 404"
      title="Blog post not found."
      description="The requested blog post does not exist or has not been published yet."
      secondaryActionText="Back to Blog"
      secondaryActionHref="/blog"
      showRetroLabyrinth={true}
    />
  );
}
