import { cache } from "react";
import {
  GetCaseStudyBySlugHandler,
  ListCaseStudyListItemsHandler,
} from "@/lib/services/case-study";
import { logger } from "@/lib/logger";
import { plainTextSummary } from "@/lib/html-text";
import { buildArticleTitle } from "@/lib/seo-metadata";
import { notFound } from "next/navigation";
import Image from "next/image";
import { SandboxTerminal } from "@/components/SandboxTerminal";
import { IconTerminal } from "@tabler/icons-react";
import { TracingBeam } from "@/components/ui/TracingBeam";
import { RichNarrative } from "@/components/RichNarrative";
import { InlineMarkdown } from "@/components/ui/InlineMarkdown";
import { Tooltip } from "@/components/ui/Tooltip";
import {
  getGitHubStats,
  parseGitHubUrl,
  getSimulatedStats,
} from "@/lib/github";
import {
  getSoftwareSourceCodeSchema,
  getBreadcrumbSchema,
  getVisualArtworkSchema,
} from "@/lib/seo";
import { TelemetryTracker } from "@/components/TelemetryTracker";
import { TerminologyToggle } from "@/components/TerminologyToggle";
import { CaseStudyHeroActions } from "@/components/CaseStudyHeroActions";
import { VectorComparisonViewer } from "@/components/laser-loon/VectorComparisonViewer";
import { AssetDistributionHub } from "@/components/laser-loon/AssetDistributionHub";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import { ClinicalJourneyNav } from "@/components/clinical-journey/ClinicalJourneyNav";
import { NextPrevNav } from "@/components/ui/NextPrevNav";
import { PageLayout } from "@/components/PageLayout";
import { resolveBaseUrl } from "@/lib/domain";
import { CaseStudyFeedbackSection } from "@/components/CaseStudyFeedbackSection";
import { CaseStudySections } from "@/components/case-study/CaseStudySections";
import { ReadingProgressBar } from "@/components/blog/ReadingProgressBar";
import { TableOfContents } from "@/components/blog/TableOfContents";
import { RelatedReading } from "@/components/blog/RelatedReading";
import {
  calculateRelatedReading,
  extractAndInjectHeadings,
  getAllPublishedBlogPosts,
  type HeadingItem,
} from "@/lib/blog";
import { CASE_STUDY_TEMPLATE } from "@/lib/case-studies";

import type { Metadata } from "next";
import { getBreadcrumbTrailSchema } from "@/lib/navigation";

// Daily: each regeneration bills Vercel active CPU, and content writes
// revalidate these paths on demand, so the timer is only a backstop (#2971).
export const revalidate = 86400;
export const dynamicParams = true;

interface PageProps {
  params: Promise<{ slug: string }>;
}

const getCachedCaseStudy = cache(async (slug: string) => {
  const studyResult = await new GetCaseStudyBySlugHandler().execute({ slug });
  return studyResult.success ? studyResult.data : null;
});

export async function generateStaticParams() {
  const studiesResult = await new ListCaseStudyListItemsHandler().execute();
  const studies = studiesResult.success ? studiesResult.data : [];
  return studies.map((study) => ({ slug: study.slug }));
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const study = await getCachedCaseStudy(slug);

  if (!study) {
    return {
      title: "Case Study Not Found",
      description: "The requested case study was not found.",
    };
  }

  const cleanDescription = plainTextSummary(study.editorial_content || "");

  const ogImageUrl = `${resolveBaseUrl()}/case-studies/${slug}/opengraph-image`;
  const title = buildArticleTitle(study.title, "Case Study");

  return {
    title,
    description: cleanDescription,
    alternates: {
      canonical: `/case-studies/${slug}`,
    },
    openGraph: {
      title,
      description: cleanDescription,
      type: "article",
      url: `${resolveBaseUrl()}/case-studies/${slug}`,
      publishedTime: study.created_at.toISOString(),
      modifiedTime: study.updated_at.toISOString(),
      tags: (study.tags || "")
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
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
      description: cleanDescription,
      creator: "@laser_loon",
      images: [ogImageUrl],
    },
  };
}

export default async function CaseStudyPage({ params }: PageProps) {
  const { slug } = await params;

  const [allStudiesResult, study, allPosts] = await Promise.all([
    new ListCaseStudyListItemsHandler().execute(),
    getCachedCaseStudy(slug),
    getAllPublishedBlogPosts(),
  ]);
  const allStudies = allStudiesResult.success ? allStudiesResult.data : [];

  if (!study) {
    notFound();
  }

  const currentIndex = allStudies.findIndex((s) => s.slug === slug);
  const prevStudy =
    currentIndex > 0
      ? allStudies[currentIndex - 1]
      : allStudies[allStudies.length - 1];
  const nextStudy =
    currentIndex < allStudies.length - 1
      ? allStudies[currentIndex + 1]
      : allStudies[0];

  let stats = null;
  if (study.simulated_telemetry) {
    stats = getSimulatedStats(study.primary_language, study.slug);
  } else if (study.github_url) {
    const parsed = parseGitHubUrl(study.github_url);
    if (parsed) {
      stats = await getGitHubStats(
        parsed.owner,
        parsed.repo,
        study.primary_language,
        study.slug
      );
    }
  }

  const tagsList = study.tags
    ? study.tags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)
    : [];

  let commands = undefined;
  let playback = undefined;
  try {
    if (study.commands_json) {
      commands = JSON.parse(study.commands_json);
    }
  } catch (err) {
    logger.error("Failed to parse commands_json:", err);
  }
  try {
    if (study.playback_json) {
      playback = JSON.parse(study.playback_json);
    }
  } catch (err) {
    logger.error("Failed to parse playback_json:", err);
  }

  const hasSampleCommands =
    Boolean(commands || study.commands_json) || slug === "imednet-python-sdk";

  const { html: processedNarrativeHtml, headings: narrativeHeadings } =
    extractAndInjectHeadings(study.architectural_narrative);

  const headings: HeadingItem[] = [];
  if (hasSampleCommands) {
    headings.push({
      id: "sample-commands",
      text: "Try the Sample Commands",
      level: 2,
    });
  }
  if (study.sections) {
    for (const section of CASE_STUDY_TEMPLATE) {
      headings.push({
        id: `case-study-section-${section.id}`,
        text: section.title,
        level: 2,
      });
    }
  }
  headings.push({
    id: "how-it-works",
    text: "How It Works",
    level: 2,
  });
  headings.push(...narrativeHeadings);

  const relatedItems = calculateRelatedReading(
    {
      slug: study.slug,
      tags: tagsList,
    },
    {
      posts: allPosts,
      caseStudies: allStudies,
      limit: 3,
    }
  );

  return (
    <PageLayout
      variant="standard"
      className="py-24 md:py-32 px-6 md:px-12 lg:px-24 bg-zinc-950 text-foreground flex flex-col items-center relative overflow-x-clip outline-none"
    >
      <ReadingProgressBar />
      <TelemetryTracker slug={slug} />
      {/* Dynamic JSON-LD Schema: VisualArtwork for Laser Loon, SoftwareSourceCode for systems engineering */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html:
            study.slug === "laser-loon"
              ? getVisualArtworkSchema({
                  name: study.title,
                  description: study.editorial_content
                    .replace(/\*\*/g, "")
                    .replace(/`/g, "")
                    .slice(0, 200),
                  url: `/case-studies/${study.slug}`,
                  imageUrl: `${resolveBaseUrl()}/images/laser-loon-preview.png`,
                  formats: [
                    "image/svg+xml",
                    "application/illustrator",
                    "application/pdf",
                    "image/png",
                  ],
                  license: "https://creativecommons.org/licenses/by/4.0/",
                })
              : getSoftwareSourceCodeSchema(study, stats),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: getBreadcrumbSchema(
            getBreadcrumbTrailSchema(`/case-studies/${study.slug}`, study.title)
          ),
        }}
      />

      <div className="relative z-10 w-full max-w-5xl">
        <TracingBeam className="max-w-none">
          <div className="w-full max-w-3xl">
            {/* Breadcrumbs Navigation */}
            <div className="mb-8">
              <Breadcrumbs
                path={`/case-studies/${study.slug}`}
                label={study.title}
              />
            </div>

            <ClinicalJourneyNav
              path={`/case-studies/${study.slug}`}
              className="mb-8"
            />

            {/* Title */}
            <h1 className="type-title text-neutral-100 mb-4">{study.title}</h1>

            {/* Project Hero Image Banner */}
            {study.hero_image_url && (
              <div className="relative w-full h-64 md:h-80 rounded-xl border border-zinc-800 overflow-hidden mb-6 bg-zinc-900 shadow-lg">
                <Image
                  src={study.hero_image_url}
                  alt={`${study.title} project overview`}
                  fill
                  className="object-cover"
                  unoptimized
                  loading="eager"
                  fetchPriority="high"
                />
              </div>
            )}

            {/* Metadata badges row */}
            <div className="flex flex-wrap items-center justify-between gap-3 mb-6 border-b border-zinc-900 pb-6">
              <div className="flex flex-wrap items-center gap-3">
                <span className="px-3 py-1 text-xs font-mono font-bold bg-accent/5 border border-accent/20 text-accent rounded-md">
                  {study.primary_language}
                </span>
              </div>
              <TerminologyToggle />
            </div>

            {/* Multi-Action Hero Bar: Source Code, Kaggle Notebook & Live Studio Links */}
            <CaseStudyHeroActions
              slug={slug}
              githubUrl={study.github_url}
              externalPlatformUrl={study.external_platform_url}
              externalPlatformType={study.external_platform_type}
              interactiveUrl={study.interactive_url}
              interactiveLabel={study.interactive_label}
              primaryLanguage={study.primary_language}
              stats={stats}
            />
          </div>

          <div className="mt-8 grid w-full grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_14rem] lg:gap-8">
            <aside className="blog-reader-toc-rail lg:col-start-2 lg:row-start-1">
              <TableOfContents headings={headings} />
            </aside>

            {/* Long-form Article Narrative */}
            <article className="prose prose-invert min-w-0 max-w-none text-neutral-300 leading-relaxed space-y-8 lg:col-start-1 lg:row-start-1">
              {/* Editorial Content Highlight block.
                  `editorial_content` is Markdown, not HTML -- rendering it through
                  RichNarrative printed the asterisks and backticks literally on
                  every case study. */}
              <div className="text-lg text-muted-strong font-medium border-l-2 border-accent/60 pl-6 py-2 italic bg-zinc-900/10 rounded-r-xl">
                <InlineMarkdown
                  text={study.editorial_content}
                  codeClassName="px-1.5 py-0.5 mx-0.5 text-sm font-mono not-italic bg-amber-500/10 border border-amber-500/20 text-amber-300 rounded"
                />
              </div>

              {/* Tags list row */}
              <div className="flex flex-wrap gap-2 pt-4">
                {tagsList.map((tag, idx) => (
                  <span
                    key={idx}
                    className="px-2.5 py-0.5 text-xs font-mono font-medium bg-zinc-900/60 border border-zinc-800/80 text-muted-strong rounded"
                  >
                    {tag}
                  </span>
                ))}
              </div>

              {/* Interactive Sandbox Terminal Shell */}
              {hasSampleCommands && (
                <div
                  id="sample-commands"
                  className="mt-12 scroll-mt-nav-24 border-t border-zinc-900/50 pt-10"
                >
                  <h2 className="text-xl font-bold font-sans text-neutral-100 mb-3 flex items-center gap-2">
                    <IconTerminal className="w-5 h-5 text-accent" />
                    Try the Sample Commands
                  </h2>
                  <p className="text-xs font-mono text-muted mb-6 leading-relaxed">
                    Explore recorded sample responses in this browser demo.
                    Choose a command or type &apos;help&apos; to see what’s
                    available.
                  </p>
                  <SandboxTerminal
                    commands={commands}
                    playback={playback}
                    slug={slug}
                  />
                </div>
              )}

              {/* Interactive Vector Comparison Viewer & Asset Distribution Hub */}
              {slug === "laser-loon" && (
                <div className="mt-12 border-t border-zinc-900/50 pt-10 space-y-12">
                  <VectorComparisonViewer />
                  <AssetDistributionHub />
                </div>
              )}

              {/* Seven-section template (ADR 0075). Studies without sourced
                  section content keep only the editorial and narrative fields. */}
              {study.sections && (
                <CaseStudySections sections={study.sections} />
              )}

              {/* Technical Deep Dive Narrative */}
              <div className="mt-12 border-t border-zinc-900/50 pt-10">
                <h2
                  id="how-it-works"
                  className="text-xl font-bold font-sans text-neutral-100 mb-3 scroll-mt-nav-24"
                >
                  <Tooltip text="The human story behind the code: why this was built and who it helps.">
                    How It Works
                  </Tooltip>
                </h2>
                <RichNarrative
                  html={processedNarrativeHtml}
                  className="space-y-6 text-sm md:text-base leading-relaxed text-muted-strong"
                />
              </div>
            </article>
          </div>

          <div className="mt-8 w-full max-w-3xl">
            {/* Structured Learning Feedback & Reaction Engine */}
            <CaseStudyFeedbackSection slug={slug} />

            {/* Contextual Related Dispatches & Case Studies */}
            <RelatedReading items={relatedItems} />

            {/* Sequential Next / Previous Case Study Navigation */}
            {prevStudy && nextStudy && (
              <NextPrevNav
                prev={
                  prevStudy.slug !== slug
                    ? {
                        title: prevStudy.title,
                        href: `/case-studies/${prevStudy.slug}`,
                        label: "Previous Case Study",
                        tag: prevStudy.primary_language,
                      }
                    : null
                }
                next={
                  nextStudy.slug !== slug
                    ? {
                        title: nextStudy.title,
                        href: `/case-studies/${nextStudy.slug}`,
                        label: "Next Case Study",
                        tag: nextStudy.primary_language,
                      }
                    : null
                }
                backToHub={{
                  title: "View All Case Studies",
                  href: "/case-studies",
                }}
              />
            )}
          </div>
        </TracingBeam>
      </div>
    </PageLayout>
  );
}
