import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  ErrorResponseSchema,
  ReactionGetResponseSchema,
  ReactionPostResponseSchema,
  ReactionSubmissionSchema,
  ValidationErrorSchema,
} from "@/lib/schemas";
import {
  GetCaseStudyReactionsHandler,
  SubmitCaseStudyReactionHandler,
  getConnectionHashFromRequest,
} from "@/lib/services";
import {
  createApiHandler,
  openApiRef,
  serviceFailureResponse,
  zodIssueDetails,
} from "@/lib/route-wrapper";
import { checkSubmissionAttemptRateLimit } from "@/lib/moderation";
import { getScopedRedisKey, isRedisConfigured, redis } from "@/lib/redis";
import { withRedisTimeout } from "@/lib/redis-timeout";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

export const GET = createApiHandler(
  async (req: NextRequest) => {
    const { searchParams } = new URL(req.url);
    const slug = searchParams.get("slug") || searchParams.get("caseStudySlug");

    if (!slug) {
      return NextResponse.json(
        { error: "Missing required query parameter 'slug' or 'caseStudySlug'" },
        { status: 400 }
      );
    }

    const connectionHash = await getConnectionHashFromRequest(req);
    const result = await new GetCaseStudyReactionsHandler().execute({
      slug,
      connectionHash,
    });
    if (!result.success) {
      return serviceFailureResponse(result);
    }
    return NextResponse.json({
      success: true,
      ...result.data,
    });
  },
  {
    auth: "public",
    openApi: {
      summary: "Retrieve reaction counts for a case study",
      description:
        "Returns aggregate reaction counts and caller-specific active reactions for a case study slug.",
      queryParams: {
        slug: {
          description: "Case study slug (primary query parameter)",
          required: false,
          schema: z.string().min(1),
        },
        caseStudySlug: {
          description:
            "Alternate query parameter alias for the case study slug",
          required: false,
          schema: z.string().min(1),
        },
      },
      responses: {
        200: {
          description: "Case study reaction counts and caller reactions",
          schema: openApiRef("ReactionGetResponse", ReactionGetResponseSchema),
        },
        400: {
          description: "Missing or invalid case study slug query parameter",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        500: {
          description: "Internal server error",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
      },
    },
  }
);

export const POST = createApiHandler(
  async (req: NextRequest, { data }) => {
    try {
      const connectionHash = await getConnectionHashFromRequest(req);

      if (isRedisConfigured()) {
        try {
          const rateKey = getScopedRedisKey(`cs:ratelimit:${connectionHash}`);
          const attempts = await withRedisTimeout(
            redis.incr(rateKey),
            1500,
            "Redis rate limit incr timeout"
          );
          if (attempts === 1) {
            await withRedisTimeout(
              redis.expire(rateKey, 60),
              1500,
              "Redis rate limit expire timeout"
            );
          }
          if (attempts > 10) {
            return NextResponse.json(
              {
                error: "Too many submission attempts. Please try again later.",
              },
              { status: 429 }
            );
          }
        } catch {
          const rateLimitCheck =
            checkSubmissionAttemptRateLimit(connectionHash);
          if (rateLimitCheck.isRateLimited) {
            return NextResponse.json(
              {
                error: "Too many submission attempts. Please try again later.",
              },
              { status: 429 }
            );
          }
        }
      } else {
        const rateLimitCheck = checkSubmissionAttemptRateLimit(connectionHash);
        if (rateLimitCheck.isRateLimited) {
          return NextResponse.json(
            { error: "Too many submission attempts. Please try again later." },
            { status: 429 }
          );
        }
      }

      const result = await new SubmitCaseStudyReactionHandler().execute({
        caseStudySlug: data.caseStudySlug,
        reactionType: data.reactionType,
        connectionHash,
      });

      if (!result.success) {
        if (result.error.code === "CASE_STUDY_NOT_FOUND") {
          return NextResponse.json(
            {
              error:
                result.error.message || "Case study not found or not published",
            },
            { status: 404 }
          );
        }

        return serviceFailureResponse(result, {
          errorMessage:
            "Reaction storage is temporarily unavailable. Your reaction remains queued for retry.",
          logContext: "Case study reaction persistence failed:",
        });
      }

      return NextResponse.json(
        {
          success: true,
          reactionType: result.data.reactionType,
          counts: result.data.counts,
          userReactions: result.data.userReactions,
        },
        { status: 200 }
      );
    } catch (err) {
      logger.error("Failed to process reaction submission:", err);
      return NextResponse.json(
        { error: "Internal server error processing reaction submission" },
        { status: 500 }
      );
    }
  },
  {
    auth: "public",
    schema: ReactionSubmissionSchema,
    type: "body",
    customJsonError: "Invalid JSON body payload",
    customValidationError: (err) => {
      return {
        error: "Validation failed",
        details: zodIssueDetails(err),
      };
    },
    openApi: {
      summary: "Submit a reaction to a case study",
      description:
        "Records a rate-limited visitor reaction on a published case study.",
      requestBody: {
        schemaRef: "ReactionSubmission",
      },
      responses: {
        200: {
          description: "Updated case study reaction counts",
          schema: openApiRef(
            "ReactionPostResponse",
            ReactionPostResponseSchema
          ),
        },
        400: {
          description: "Invalid JSON or reaction payload",
          schema: openApiRef("ValidationError", ValidationErrorSchema),
        },
        404: {
          description: "Case study not found or not published",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        429: {
          description: "Rate limited or duplicate reaction within window",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        500: {
          description: "Internal server error",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        503: {
          description: "Reaction storage temporarily unavailable",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
      },
    },
  }
);
