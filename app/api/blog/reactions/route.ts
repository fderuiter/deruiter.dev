import {
  BlogPostReactionGetResponseSchema,
  BlogPostReactionSubmissionSchema,
} from "@/lib/schemas";
import {
  GetBlogReactionsHandler,
  SubmitBlogReactionHandler,
} from "@/lib/services/blog";
import { createApiHandler } from "@/lib/route-wrapper";
import { createReactionRouteHandlers } from "@/lib/reaction-route";

export const dynamic = "force-dynamic";

const reactionRoute = createReactionRouteHandlers({
  slugQueryAlias: "blogPostSlug",
  rateLimitNamespace: "ratelimit:blog-reactions",
  postBodySchema: BlogPostReactionSubmissionSchema,
  getReactions: ({ slug, connectionHash }) =>
    new GetBlogReactionsHandler().execute({ slug, connectionHash }),
  submitReaction: ({ data, connectionHash }) =>
    new SubmitBlogReactionHandler().execute({
      blogPostSlug: data.blogPostSlug,
      reactionType: data.reactionType,
      connectionHash,
    }),
  notFoundErrorCode: "BLOG_POST_NOT_FOUND",
  notFoundFallbackMessage: "Blog post not found or not published",
  persistenceFailureLogContext: "Blog post reaction persistence failed:",
  unexpectedErrorLogContext: "Failed to process blog post reaction submission:",
  unexpectedErrorMessage:
    "Internal server error processing blog post reaction submission",
  openApi: {
    getSummary: "Retrieve reaction counts for a blog post",
    getDescription:
      "Returns aggregate reaction counts and caller-specific active reactions for a published blog post slug.",
    getSlugDescription: "Blog post slug (primary query parameter)",
    getAliasDescription:
      "Alternate query parameter alias for the blog post slug",
    get200Description: "Blog post reaction counts and caller reactions",
    get200SchemaName: "BlogPostReactionGetResponse",
    get200Schema: BlogPostReactionGetResponseSchema,
    get400Description: "Missing or invalid blog post slug query parameter",
    postSummary: "Submit a reaction to a published blog post",
    postDescription:
      "Records a rate-limited visitor reaction on a published blog post.",
    postRequestBodySchemaRef: "BlogPostReactionSubmission",
    post200Description: "Updated blog post reaction counts",
    post404Description: "Blog post not found or not published",
  },
});

export const GET = createApiHandler(reactionRoute.handleGet, {
  auth: "public",
  openApi: reactionRoute.getOpenApi,
});

export const POST = createApiHandler(reactionRoute.handlePost, {
  auth: "public",
  rateLimit: reactionRoute.postRateLimit,
  schema: BlogPostReactionSubmissionSchema,
  type: "body",
  customJsonError: reactionRoute.customJsonError,
  customValidationError: reactionRoute.customValidationError,
  openApi: reactionRoute.postOpenApi,
});
