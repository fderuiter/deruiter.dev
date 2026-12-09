import type { Metadata } from "next";
import { IconRss } from "@tabler/icons-react";
import { IntentLink } from "@/components/ui/IntentLink";
import { getAllPublishedBlogPosts } from "@/lib/blog";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import { PageLayout } from "@/components/PageLayout";
import {
  BlogDispatchIndex,
  type SerializedBlogPostSummary,
} from "@/components/blog/BlogDispatchIndex";
import { buildRouteMetadata, ROUTE_METADATA_CONFIGS } from "@/lib/seo-metadata";
import { getBreadcrumbSchema } from "@/lib/seo";
import { getBreadcrumbTrailSchema } from "@/lib/navigation";

// Daily: each regeneration bills Vercel active CPU, and content writes
// revalidate these paths on demand, so the timer is only a backstop (#2971).
export const revalidate = 86400;

export const metadata: Metadata = buildRouteMetadata(
  ROUTE_METADATA_CONFIGS.blog
);

export default async function BlogIndexPage() {
  const posts = await getAllPublishedBlogPosts();
  const serializedPosts: SerializedBlogPostSummary[] = posts.map((post) => ({
    slug: post.slug,
    title: post.title,
    dek: post.dek,
    pillar: post.pillar,
    tags: post.tags,
    publishedAt: post.publishedAt.toISOString(),
    updatedAt: post.updatedAt.toISOString(),
    readingTimeMinutes: post.readingTimeMinutes,
    heroImageUrl: post.heroImageUrl,
  }));

  return (
    <PageLayout
      variant="standard"
      className="relative bg-zinc-950 text-foreground outline-none"
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: getBreadcrumbSchema(getBreadcrumbTrailSchema("/blog")),
        }}
      />

      <div className="relative z-10 w-full flex flex-col items-center">
        {/* Navigation Breadcrumb */}
        <div className="w-full mb-6 sm:mb-8 flex justify-start">
          <Breadcrumbs path="/blog" />
        </div>

        {/* Page Header */}
        <div className="text-center max-w-3xl mb-10 sm:mb-14">
          <h1 className="type-display font-mono text-white mb-3">
            Engineering Dispatches
          </h1>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <p className="text-xs sm:text-sm font-mono text-zinc-400 tracking-wider uppercase">
              Cross-project retrospectives, technique write-ups, and field
              notes.
            </p>
            <a
              href="/blog/rss.xml"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-11 sm:min-h-0 rounded-full text-xs font-mono font-medium bg-zinc-900/70 border border-zinc-800 text-zinc-300 hover:text-accent hover:border-accent/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
            >
              <IconRss className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
              <span>RSS Feed</span>
            </a>
          </div>
        </div>

        {/* Dispatch Grid */}
        {serializedPosts.length === 0 ? (
          <div className="text-center p-8 sm:p-12 bg-zinc-900/10 border border-zinc-900/40 border-dashed rounded-2xl w-full">
            <p className="text-sm text-zinc-400 italic mb-2">
              No dispatches published yet.
            </p>
            <p className="text-xs text-zinc-500 font-mono">
              The first posts are on the way. In the meantime, the{" "}
              <IntentLink
                href="/case-studies"
                className="text-accent hover:underline"
              >
                case studies
              </IntentLink>{" "}
              cover the same engineering in more depth.
            </p>
          </div>
        ) : (
          <BlogDispatchIndex posts={serializedPosts} />
        )}
      </div>
    </PageLayout>
  );
}
