import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BlogPost, BlogPostSummary } from "@/lib/blog";
import type { CaseStudyData, CaseStudyListItem } from "@/lib/services";

const {
  createCacheStore,
  clearRequestCaches,
  getBlogPostBySlugMock,
  getAllPublishedBlogPostsMock,
  getCaseStudyBySlugExecuteMock,
  listCaseStudyListItemsExecuteMock,
  notFoundMock,
} = vi.hoisted(() => {
  const stores = new Set<Map<string, unknown>>();
  return {
    createCacheStore: () => {
      const store = new Map<string, unknown>();
      stores.add(store);
      return store;
    },
    clearRequestCaches: () => {
      for (const store of stores) {
        store.clear();
      }
    },
    getBlogPostBySlugMock: vi.fn(),
    getAllPublishedBlogPostsMock: vi.fn(),
    getCaseStudyBySlugExecuteMock: vi.fn(),
    listCaseStudyListItemsExecuteMock: vi.fn(),
    notFoundMock: vi.fn(() => {
      throw new Error("NEXT_NOT_FOUND");
    }),
  };
});

// Per-test request-scoped React.cache stub: simulates a single RSC render pass
// where repeated calls with the same key reuse the memoized promise/result.
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  const cacheStub = <T extends (...args: never[]) => unknown>(fn: T): T => {
    const store = createCacheStore();
    return ((...args: Parameters<T>) => {
      const key = JSON.stringify(args);
      if (store.has(key)) {
        return store.get(key);
      }
      const value = fn(...args);
      store.set(key, value);
      return value;
    }) as T;
  };
  return {
    ...actual,
    cache: cacheStub,
    default: {
      ...actual,
      cache: cacheStub,
    },
  };
});

vi.mock("next/navigation", () => ({
  notFound: notFoundMock,
}));

vi.mock("@/lib/blog", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/blog")>();
  return {
    ...actual,
    getBlogPostBySlug: getBlogPostBySlugMock,
    getAllPublishedBlogPosts: getAllPublishedBlogPostsMock,
  };
});

vi.mock("@/lib/services/case-study", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/services/case-study")>();
  class MockGetCaseStudyBySlugHandler {
    execute(input: { slug: string }) {
      return getCaseStudyBySlugExecuteMock(input);
    }
  }
  class MockListCaseStudyListItemsHandler {
    execute() {
      return listCaseStudyListItemsExecuteMock();
    }
  }
  return {
    ...actual,
    GetCaseStudyBySlugHandler: MockGetCaseStudyBySlugHandler,
    ListCaseStudyListItemsHandler: MockListCaseStudyListItemsHandler,
  };
});

import BlogPostPage, {
  generateMetadata as generateBlogMetadata,
} from "@/app/blog/[slug]/page";
import CaseStudyPage, {
  generateMetadata as generateCaseStudyMetadata,
} from "@/app/case-studies/[slug]/page";
import DesigningForMyBrotherRoutePage, {
  generateMetadata as generateDesigningForMyBrotherMetadata,
} from "@/app/case-studies/designing-for-my-brother/page";
import LaserLoonWorkPage from "@/app/work/laser-loon/page";

function makeBlogPost(slug: string): BlogPost {
  return {
    slug,
    title: `Title for ${slug}`,
    dek: `Summary for ${slug}`,
    pillar: "agent-first-dx",
    tags: ["nextjs", "performance"],
    publishedAt: new Date("2026-06-01T00:00:00.000Z"),
    updatedAt: new Date("2026-06-01T00:00:00.000Z"),
    readingTimeMinutes: 5,
    heroImageUrl: null,
    body: "<h2>Overview</h2><p>Body content.</p>",
  };
}

function makeBlogSummary(post: BlogPost): BlogPostSummary {
  const { body: _body, ...summary } = post;
  void _body;
  return summary;
}

function makeCaseStudy(slug: string): CaseStudyData {
  return {
    id: `study-${slug}`,
    slug,
    title: `Case Study ${slug}`,
    primary_language: "TypeScript",
    github_url: "https://github.com/fderuiter/deruiter.dev",
    external_platform_url: null,
    external_platform_type: null,
    interactive_url: null,
    interactive_label: null,
    hero_image_url: null,
    published: true,
    simulated_telemetry: true,
    tags: "TypeScript, Next.js",
    editorial_content: `Editorial summary for ${slug}`,
    architectural_narrative: "<h2>Architecture</h2><p>Details.</p>",
    commands_json: undefined,
    playback_json: undefined,
    sections: undefined,
    created_at: new Date("2026-06-01T00:00:00.000Z"),
    updated_at: new Date("2026-06-01T00:00:00.000Z"),
  };
}

function makeCaseStudyListItem(study: CaseStudyData): CaseStudyListItem {
  return {
    id: study.id,
    slug: study.slug,
    title: study.title,
    primary_language: study.primary_language,
    github_url: study.github_url,
    hero_image_url: study.hero_image_url ?? null,
    published: study.published,
    simulated_telemetry: study.simulated_telemetry,
    tags: study.tags,
    editorial_content: study.editorial_content,
    created_at: study.created_at,
    updated_at: study.updated_at,
    narrative_length: study.architectural_narrative.length,
  };
}

interface ElementLike {
  type?: unknown;
  props?: Record<string, unknown>;
}

function findDelegatedCaseStudyElement(node: unknown): ElementLike | null {
  if (!node || typeof node !== "object") {
    return null;
  }
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findDelegatedCaseStudyElement(child);
      if (found) return found;
    }
    return null;
  }
  const el = node as ElementLike;
  if (el.type === CaseStudyPage) {
    return el;
  }
  if (el.props?.children !== undefined) {
    return findDelegatedCaseStudyElement(el.props.children);
  }
  return null;
}

describe("Slug page React.cache request deduplication", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearRequestCaches();
  });

  describe("app/blog/[slug]/page.tsx", () => {
    it("deduplicates getBlogPostBySlug between generateMetadata and BlogPostPage for the same slug", async () => {
      const post = makeBlogPost("request-memoization");
      getBlogPostBySlugMock.mockResolvedValue(post);
      getAllPublishedBlogPostsMock.mockResolvedValue([makeBlogSummary(post)]);
      listCaseStudyListItemsExecuteMock.mockResolvedValue({
        success: true,
        data: [],
      });

      const meta = await generateBlogMetadata({
        params: Promise.resolve({ slug: post.slug }),
      });
      const element = await BlogPostPage({
        params: Promise.resolve({ slug: post.slug }),
      });

      expect(meta.title).toContain(post.title);
      expect(element).toBeDefined();
      expect(getBlogPostBySlugMock).toHaveBeenCalledTimes(1);
      expect(getBlogPostBySlugMock).toHaveBeenCalledWith(post.slug);
    });

    it("triggers separate lookups for distinct blog slugs", async () => {
      const postA = makeBlogPost("slug-alpha");
      const postB = makeBlogPost("slug-beta");
      getBlogPostBySlugMock.mockImplementation(async (slug: string) =>
        slug === postA.slug ? postA : slug === postB.slug ? postB : null
      );
      getAllPublishedBlogPostsMock.mockResolvedValue([
        makeBlogSummary(postA),
        makeBlogSummary(postB),
      ]);
      listCaseStudyListItemsExecuteMock.mockResolvedValue({
        success: true,
        data: [],
      });

      await generateBlogMetadata({
        params: Promise.resolve({ slug: postA.slug }),
      });
      await BlogPostPage({
        params: Promise.resolve({ slug: postA.slug }),
      });
      await generateBlogMetadata({
        params: Promise.resolve({ slug: postB.slug }),
      });
      await BlogPostPage({
        params: Promise.resolve({ slug: postB.slug }),
      });

      expect(getBlogPostBySlugMock).toHaveBeenCalledTimes(2);
      expect(getBlogPostBySlugMock).toHaveBeenNthCalledWith(1, postA.slug);
      expect(getBlogPostBySlugMock).toHaveBeenNthCalledWith(2, postB.slug);
    });
  });

  describe("app/case-studies/[slug]/page.tsx", () => {
    it("deduplicates GetCaseStudyBySlugHandler between generateMetadata and CaseStudyPage for the same slug", async () => {
      const study = makeCaseStudy("schemaflow");
      getCaseStudyBySlugExecuteMock.mockResolvedValue({
        success: true,
        data: study,
      });
      listCaseStudyListItemsExecuteMock.mockResolvedValue({
        success: true,
        data: [makeCaseStudyListItem(study)],
      });
      getAllPublishedBlogPostsMock.mockResolvedValue([]);

      const meta = await generateCaseStudyMetadata({
        params: Promise.resolve({ slug: study.slug }),
      });
      const element = await CaseStudyPage({
        params: Promise.resolve({ slug: study.slug }),
      });

      expect(meta.title).toContain(study.title);
      expect(element).toBeDefined();
      expect(getCaseStudyBySlugExecuteMock).toHaveBeenCalledTimes(1);
      expect(getCaseStudyBySlugExecuteMock).toHaveBeenCalledWith({
        slug: study.slug,
      });
    });

    it("triggers separate lookups for distinct case study slugs", async () => {
      const studyA = makeCaseStudy("study-alpha");
      const studyB = makeCaseStudy("study-beta");
      getCaseStudyBySlugExecuteMock.mockImplementation(
        async ({ slug }: { slug: string }) => ({
          success: true,
          data: slug === studyA.slug ? studyA : studyB,
        })
      );
      listCaseStudyListItemsExecuteMock.mockResolvedValue({
        success: true,
        data: [makeCaseStudyListItem(studyA), makeCaseStudyListItem(studyB)],
      });
      getAllPublishedBlogPostsMock.mockResolvedValue([]);

      await generateCaseStudyMetadata({
        params: Promise.resolve({ slug: studyA.slug }),
      });
      await CaseStudyPage({
        params: Promise.resolve({ slug: studyA.slug }),
      });
      await generateCaseStudyMetadata({
        params: Promise.resolve({ slug: studyB.slug }),
      });
      await CaseStudyPage({
        params: Promise.resolve({ slug: studyB.slug }),
      });

      expect(getCaseStudyBySlugExecuteMock).toHaveBeenCalledTimes(2);
      expect(getCaseStudyBySlugExecuteMock).toHaveBeenNthCalledWith(1, {
        slug: studyA.slug,
      });
      expect(getCaseStudyBySlugExecuteMock).toHaveBeenNthCalledWith(2, {
        slug: studyB.slug,
      });
    });

    it("preserves not-found handling and deduplicates when handler returns failure", async () => {
      getCaseStudyBySlugExecuteMock.mockResolvedValue({
        success: false,
        error: { code: "NOT_FOUND", message: "Missing", recoverable: false },
      });
      listCaseStudyListItemsExecuteMock.mockResolvedValue({
        success: true,
        data: [],
      });
      getAllPublishedBlogPostsMock.mockResolvedValue([]);

      const meta = await generateCaseStudyMetadata({
        params: Promise.resolve({ slug: "missing-study" }),
      });
      expect(meta.title).toBe("Case Study Not Found");

      await expect(
        CaseStudyPage({
          params: Promise.resolve({ slug: "missing-study" }),
        })
      ).rejects.toThrow("NEXT_NOT_FOUND");
      expect(notFoundMock).toHaveBeenCalledTimes(1);
      expect(getCaseStudyBySlugExecuteMock).toHaveBeenCalledTimes(1);
    });
  });

  describe("delegating static case study routes", () => {
    it("deduplicates lookup for app/case-studies/designing-for-my-brother/page.tsx", async () => {
      const study = makeCaseStudy("designing-for-my-brother");
      getCaseStudyBySlugExecuteMock.mockResolvedValue({
        success: true,
        data: study,
      });
      listCaseStudyListItemsExecuteMock.mockResolvedValue({
        success: true,
        data: [makeCaseStudyListItem(study)],
      });
      getAllPublishedBlogPostsMock.mockResolvedValue([]);

      const meta = await generateDesigningForMyBrotherMetadata();
      const wrapper = await DesigningForMyBrotherRoutePage();
      const delegated = findDelegatedCaseStudyElement(wrapper);

      expect(meta.title).toContain(study.title);
      expect(delegated).not.toBeNull();

      const rendered = await CaseStudyPage(
        delegated!.props as { params: Promise<{ slug: string }> }
      );
      expect(rendered).toBeDefined();
      expect(getCaseStudyBySlugExecuteMock).toHaveBeenCalledTimes(1);
      expect(getCaseStudyBySlugExecuteMock).toHaveBeenCalledWith({
        slug: "designing-for-my-brother",
      });
    });

    it("deduplicates lookup for app/work/laser-loon/page.tsx", async () => {
      const study = makeCaseStudy("laser-loon");
      getCaseStudyBySlugExecuteMock.mockResolvedValue({
        success: true,
        data: study,
      });
      listCaseStudyListItemsExecuteMock.mockResolvedValue({
        success: true,
        data: [makeCaseStudyListItem(study)],
      });
      getAllPublishedBlogPostsMock.mockResolvedValue([]);

      const meta = await generateCaseStudyMetadata({
        params: Promise.resolve({ slug: "laser-loon" }),
      });
      const wrapper = await LaserLoonWorkPage();
      const delegated = findDelegatedCaseStudyElement(wrapper);

      expect(meta.title).toContain(study.title);
      expect(delegated).not.toBeNull();

      const rendered = await CaseStudyPage(
        delegated!.props as { params: Promise<{ slug: string }> }
      );
      expect(rendered).toBeDefined();
      expect(getCaseStudyBySlugExecuteMock).toHaveBeenCalledTimes(1);
      expect(getCaseStudyBySlugExecuteMock).toHaveBeenCalledWith({
        slug: "laser-loon",
      });
    });
  });
});
