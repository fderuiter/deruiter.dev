import { cache } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  getAllPublishedBlogPosts,
  getBlogPostBySlug,
  extractAndInjectHeadings,
  calculateRelatedReading,
  getContentPillarLabel,
} from "@/lib/blog";
import { ListCaseStudyListItemsHandler } from "@/lib/services/case-study";
import { RichNarrative } from "@/components/RichNarrative";
import { BlogPostReactions } from "@/components/blog/BlogPostReactions";
import { TableOfContents } from "@/components/blog/TableOfContents";
import { ReadingProgressBar } from "@/components/blog/ReadingProgressBar";
import { RelatedReading } from "@/components/blog/RelatedReading";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import { IntentLink } from "@/components/ui/IntentLink";
import { NextPrevNav } from "@/components/ui/NextPrevNav";
import { PageLayout } from "@/components/PageLayout";
import { resolveBaseUrl } from "@/lib/domain";
import { getBreadcrumbSchema, getBlogPostingSchema } from "@/lib/seo";
import { buildArticleTitle } from "@/lib/seo-metadata";
import { clipText } from "@/lib/html-text";
import { getBreadcrumbTrailSchema } from "@/lib/navigation";

// Daily: each regeneration bills Vercel active CPU, and content writes
// revalidate these paths on demand, so the timer is only a backstop (#2971).
export const revalidate = 86400;
export const dynamicParams = true;

interface PageProps {
  params: Promise<{ slug: string }>;
}

const getCachedBlogPost = cache(async (slug: string) =>
  getBlogPostBySlug(slug)
);

export async function generateStaticParams() {
  const posts = await getAllPublishedBlogPosts();
  return posts.map((post) => ({ slug: post.slug }));
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const post = await getCachedBlogPost(slug);

  if (!post) {
    return {
      title: "Blog Post Not Found",
      description: "The requested blog post was not found.",
    };
  }

  const ogImageUrl = `${resolveBaseUrl()}/blog/${slug}/opengraph-image`;
  const title = buildArticleTitle(post.title, "Blog");
  const description = clipText(post.dek);

  return {
    title,
    description,
    alternates: {
      canonical: `/blog/${slug}`,
    },
    openGraph: {
      title,
      description,
      type: "article",
      url: `${resolveBaseUrl()}/blog/${slug}`,
      publishedTime: post.publishedAt.toISOString(),
      modifiedTime: post.updatedAt.toISOString(),
      tags: post.tags,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImageUrl],
    },
  };
}

export default async function BlogPostPage({ params }: PageProps) {
  const { slug } = await params;

  const [allPosts, post, caseStudiesResult] = await Promise.all([
    getAllPublishedBlogPosts(),
    getCachedBlogPost(slug),
    new ListCaseStudyListItemsHandler().execute(),
  ]);
  const allCaseStudies = caseStudiesResult.success
    ? caseStudiesResult.data
    : [];

  if (!post) {
    notFound();
  }

  const relatedItems = calculateRelatedReading(
    {
      slug: post.slug,
      pillar: post.pillar,
      tags: post.tags,
    },
    {
      posts: allPosts,
      caseStudies: allCaseStudies,
      limit: 3,
    }
  );

  const currentIndex = allPosts.findIndex((p) => p.slug === slug);
  const prevPost =
    currentIndex > 0
      ? allPosts[currentIndex - 1]
      : allPosts[allPosts.length - 1];
  const nextPost =
    currentIndex < allPosts.length - 1
      ? allPosts[currentIndex + 1]
      : allPosts[0];

  const { html: processedHtml, headings } = extractAndInjectHeadings(post.body);

  const formattedDate = post.publishedAt.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

  const isUpdated =
    post.updatedAt.getTime() > post.publishedAt.getTime() + 86400000;
  const formattedUpdatedDate = isUpdated
    ? post.updatedAt.toLocaleDateString("en-US", {
        month: "long",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      })
    : null;

  const pillarLabel = getContentPillarLabel(post.pillar);

  return (
    <PageLayout
      variant="standard"
      className="py-24 md:py-32 px-6 md:px-12 lg:px-24 bg-zinc-950 text-foreground flex flex-col items-center relative overflow-x-clip outline-none"
    >
      <ReadingProgressBar />

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: getBreadcrumbSchema(
            getBreadcrumbTrailSchema(`/blog/${post.slug}`, post.title)
          ),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: getBlogPostingSchema(post),
        }}
      />

      <div className="relative z-10 w-full max-w-5xl">
        {/* Breadcrumbs Navigation */}
        <div className="mb-6">
          <Breadcrumbs path={`/blog/${post.slug}`} label={post.title} />
        </div>

        {/* Content Pillar Badge */}
        <div className="mb-4">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono font-medium bg-accent/10 text-accent border border-accent/20">
            <span
              className="w-1.5 h-1.5 rounded-full bg-accent"
              aria-hidden="true"
            />
            {pillarLabel}
          </span>
        </div>

        {/* Article Header */}
        <header className="w-full max-w-3xl">
          <h1 className="type-title text-neutral-100 mb-4">{post.title}</h1>

          <p className="text-lg text-muted-strong font-medium mb-6 leading-relaxed">
            {post.dek}
          </p>

          {/* Article Metadata Row */}
          <div className="flex flex-wrap items-center gap-y-2 gap-x-4 text-xs font-mono text-zinc-400 pb-6 border-b border-zinc-900/80">
            <span className="text-zinc-200 font-semibold">
              By Frederick de Ruiter
            </span>
            <span className="text-zinc-600" aria-hidden="true">
              •
            </span>
            <time dateTime={post.publishedAt.toISOString()}>
              {formattedDate}
            </time>
            {formattedUpdatedDate && (
              <>
                <span className="text-zinc-600" aria-hidden="true">
                  •
                </span>
                <span>Updated {formattedUpdatedDate}</span>
              </>
            )}
            {typeof post.readingTimeMinutes === "number" &&
              post.readingTimeMinutes > 0 && (
                <>
                  <span className="text-zinc-600" aria-hidden="true">
                    •
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-zinc-300">
                    <svg
                      className="w-3.5 h-3.5 text-zinc-400"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                      aria-hidden="true"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                      />
                    </svg>
                    {post.readingTimeMinutes} min read
                  </span>
                </>
              )}
          </div>
        </header>

        <div className="mt-8 grid w-full grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_14rem] lg:gap-8">
          <aside className="blog-reader-toc-rail lg:col-start-2 lg:row-start-1">
            <TableOfContents headings={headings} />
          </aside>

          {/* Long-form Article Narrative */}
          <article className="prose prose-invert blog-prose min-w-0 max-w-none text-neutral-300 leading-relaxed lg:col-start-1 lg:row-start-1">
            <RichNarrative html={processedHtml} />

            <footer
              aria-label="Article topics"
              className="mt-10 flex flex-wrap gap-2 border-t border-zinc-800/80 pt-5"
            >
              <span className="sr-only">Topics:</span>
              {post.tags.map((tag) => (
                <IntentLink
                  key={tag}
                  href={`/blog#tag=${encodeURIComponent(tag)}`}
                  className="inline-flex items-center min-h-11 sm:min-h-0 rounded border border-zinc-800/80 bg-zinc-900/60 px-2.5 py-1.5 font-mono text-xs font-medium text-muted-strong transition-colors hover:border-accent/40 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
                >
                  #{tag}
                </IntentLink>
              ))}
            </footer>
          </article>
        </div>

        {/* Reader Reactions Control */}
        <div className="mt-8 w-full max-w-3xl">
          <BlogPostReactions slug={post.slug} />

          {/* Contextual Related Dispatches & Case Studies */}
          <RelatedReading items={relatedItems} />

          {/* Sequential Next / Previous Dispatch Navigation */}
          {prevPost && nextPost && (
            <NextPrevNav
              prev={
                prevPost.slug !== slug
                  ? {
                      title: prevPost.title,
                      href: `/blog/${prevPost.slug}`,
                      label: "Previous Dispatch",
                      tag: getContentPillarLabel(prevPost.pillar),
                    }
                  : null
              }
              next={
                nextPost.slug !== slug
                  ? {
                      title: nextPost.title,
                      href: `/blog/${nextPost.slug}`,
                      label: "Next Dispatch",
                      tag: getContentPillarLabel(nextPost.pillar),
                    }
                  : null
              }
              backToHub={{
                title: "View All Dispatches",
                href: "/blog",
              }}
            />
          )}
        </div>
      </div>
    </PageLayout>
  );
}
