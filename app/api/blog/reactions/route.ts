import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  BlogPostReactionGetResponseSchema,
  BlogPostReactionSubmissionSchema,
  ErrorResponseSchema,
  ReactionPostResponseSchema,
  ValidationErrorSchema,
} from "@/lib/schemas";
import {
  type DuplicateBlogReactionDetails,
  GetBlogReactionsHandler,
  SubmitBlogReactionHandler,
  getConnectionHashFromRequest,
} from "@/lib/services";
import {
  createApiHandler,
  openApiRef,
  serviceFailureResponse,
  zodIssueDetails,
} from "@/lib/route-wrapper";
import { checkSubmissionAttemptRateLimit } from "@/lib/moderation";
import { isRedisConfigured, redis, getScopedRedisKey } from "@/lib/redis";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

export const GET = createApiHandler(
  async (req: NextRequest) => {
    const { searchParams } = new URL(req.url);
    const slug = searchParams.get("slug") || searchParams.get("blogPostSlug");

    if (!slug) {
      return NextResponse.json(
        { error: "Missing required query parameter 'slug' or 'blogPostSlug'" },
        { status: 400 }
      );
    }

    const connectionHash = await getConnectionHashFromRequest(req);
    const result = await new GetBlogReactionsHandler().execute({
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
      summary: "Retrieve reaction counts for a blog post",
      description:
        "Returns aggregate reaction counts and caller-specific active reactions for a published blog post slug.",
      queryParams: {
        slug: {
          description: "Blog post slug (primary query parameter)",
          required: false,
          schema: z.string().min(1),
        },
        blogPostSlug: {
          description: "Alternate query parameter alias for the blog post slug",
          required: false,
          schema: z.string().min(1),
        },
      },
      responses: {
        200: {
          description: "Blog post reaction counts and caller reactions",
          schema: openApiRef(
            "BlogPostReactionGetResponse",
            BlogPostReactionGetResponseSchema
          ),
        },
        400: {
          description: "Missing or invalid blog post slug query parameter",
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
          const rateKey = getScopedRedisKey(`blog:ratelimit:${connectionHash}`);
          const attempts = await redis.incr(rateKey);
          if (attempts === 1) {
            await redis.expire(rateKey, 60);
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

      const result = await new SubmitBlogReactionHandler().execute({
        blogPostSlug: data.blogPostSlug,
        reactionType: data.reactionType,
        connectionHash,
      });

      if (!result.success) {
        if (result.error.code === "BLOG_POST_NOT_FOUND") {
          return NextResponse.json(
            {
              error:
                result.error.message || "Blog post not found or not published",
            },
            { status: 404 }
          );
        }

        if (result.error.code === "RATE_LIMITED") {
          const duplicateDetails = result.error.details as
            Partial<DuplicateBlogReactionDetails> | undefined;
          const hasAuthoritativeState =
            Boolean(
              duplicateDetails?.counts &&
              typeof duplicateDetails.counts === "object"
            ) && Array.isArray(duplicateDetails?.userReactions);
          return NextResponse.json(
            {
              error: "Duplicate reaction within the sliding window",
              ...(hasAuthoritativeState
                ? {
                    counts: duplicateDetails!.counts,
                    userReactions: duplicateDetails!.userReactions,
                  }
                : {}),
            },
            { status: 429 }
          );
        }

        return serviceFailureResponse(result, {
          errorMessage:
            "Reaction storage is temporarily unavailable. Your reaction remains queued for retry.",
          logContext: "Blog post reaction persistence failed:",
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
      logger.error("Failed to process blog post reaction submission:", err);
      return NextResponse.json(
        {
          error:
            "Internal server error processing blog post reaction submission",
        },
        { status: 500 }
      );
    }
  },
  {
    auth: "public",
    schema: BlogPostReactionSubmissionSchema,
    type: "body",
    customJsonError: "Invalid JSON body payload",
    customValidationError: (err) => {
      return {
        error: "Validation failed",
        details: zodIssueDetails(err),
      };
    },
    openApi: {
      summary: "Submit a reaction to a published blog post",
      description:
        "Records a rate-limited visitor reaction on a published blog post.",
      requestBody: {
        schemaRef: "BlogPostReactionSubmission",
      },
      responses: {
        200: {
          description: "Updated blog post reaction counts",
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
          description: "Blog post not found or not published",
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
