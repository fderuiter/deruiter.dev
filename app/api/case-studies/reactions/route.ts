import {
  ReactionGetResponseSchema,
  ReactionSubmissionSchema,
} from "@/lib/schemas";
import {
  GetCaseStudyReactionsHandler,
  SubmitCaseStudyReactionHandler,
} from "@/lib/services/case-study";
import { createApiHandler } from "@/lib/route-wrapper";
import { createReactionRouteHandlers } from "@/lib/reaction-route";

export const dynamic = "force-dynamic";

const reactionRoute = createReactionRouteHandlers({
  slugQueryAlias: "caseStudySlug",
  rateLimitNamespace: "ratelimit:case-study-reactions",
  postBodySchema: ReactionSubmissionSchema,
  getReactions: ({ slug, connectionHash }) =>
    new GetCaseStudyReactionsHandler().execute({ slug, connectionHash }),
  submitReaction: ({ data, connectionHash }) =>
    new SubmitCaseStudyReactionHandler().execute({
      caseStudySlug: data.caseStudySlug,
      reactionType: data.reactionType,
      connectionHash,
    }),
  notFoundErrorCode: "CASE_STUDY_NOT_FOUND",
  notFoundFallbackMessage: "Case study not found or not published",
  persistenceFailureLogContext: "Case study reaction persistence failed:",
  unexpectedErrorLogContext: "Failed to process reaction submission:",
  unexpectedErrorMessage:
    "Internal server error processing reaction submission",
  openApi: {
    getSummary: "Retrieve reaction counts for a case study",
    getDescription:
      "Returns aggregate reaction counts and caller-specific active reactions for a case study slug.",
    getSlugDescription: "Case study slug (primary query parameter)",
    getAliasDescription:
      "Alternate query parameter alias for the case study slug",
    get200Description: "Case study reaction counts and caller reactions",
    get200SchemaName: "ReactionGetResponse",
    get200Schema: ReactionGetResponseSchema,
    get400Description: "Missing or invalid case study slug query parameter",
    postSummary: "Submit a reaction to a case study",
    postDescription:
      "Records a rate-limited visitor reaction on a published case study.",
    postRequestBodySchemaRef: "ReactionSubmission",
    post200Description: "Updated case study reaction counts",
    post404Description: "Case study not found or not published",
  },
});

export const GET = createApiHandler(reactionRoute.handleGet, {
  auth: "public",
  openApi: reactionRoute.getOpenApi,
});

export const POST = createApiHandler(reactionRoute.handlePost, {
  auth: "public",
  rateLimit: reactionRoute.postRateLimit,
  schema: ReactionSubmissionSchema,
  type: "body",
  customJsonError: reactionRoute.customJsonError,
  customValidationError: reactionRoute.customValidationError,
  openApi: reactionRoute.postOpenApi,
});
