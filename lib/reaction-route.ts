import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  ErrorResponseSchema,
  ReactionPostResponseSchema,
  ValidationErrorSchema,
} from "@/lib/schemas";
import {
  getConnectionHashFromRequest,
  type DuplicateBlogReactionDetails,
  type ServiceResult,
} from "@/lib/services";
import {
  openApiRef,
  serviceFailureResponse,
  zodIssueDetails,
  type ApiValidationDetail,
  type OpenApiOperationContract,
} from "@/lib/route-wrapper";
import { checkDistributedRateLimit } from "@/lib/rate-limit";
import { logger } from "@/lib/logger";

/** Default maximum reaction POST attempts per rate-limit window. */
export const REACTION_RATE_LIMIT_MAX_ATTEMPTS = 10;

/** Default sliding-window duration in milliseconds for reaction POST rate limiting. */
export const REACTION_RATE_LIMIT_WINDOW_MS = 60_000;

/** Standard payload shape returned by reaction submission service handlers. */
export interface ReactionSubmitData {
  /** Reaction identifier recorded for the visitor. */
  reactionType: string;
  /** Aggregate reaction counts keyed by reaction type. */
  counts: Record<string, number>;
  /** Active reaction types for the requesting visitor. */
  userReactions: string[];
}

/** OpenAPI contract metadata for a reaction resource route pair. */
export interface ReactionRouteOpenApiConfig {
  /** Summary for the GET operation. */
  getSummary: string;
  /** Description for the GET operation. */
  getDescription: string;
  /** Description for the primary `slug` query parameter. */
  getSlugDescription: string;
  /** Description for the entity-specific slug alias query parameter. */
  getAliasDescription: string;
  /** Description for the GET 200 response. */
  get200Description: string;
  /** Component schema name for the GET 200 response. */
  get200SchemaName: string;
  /** Zod schema for the GET 200 response. */
  get200Schema: z.ZodType;
  /** Description for the GET 400 response. */
  get400Description: string;
  /** Summary for the POST operation. */
  postSummary: string;
  /** Description for the POST operation. */
  postDescription: string;
  /** Component schema reference name for the POST request body. */
  postRequestBodySchemaRef: string;
  /** Description for the POST 200 response. */
  post200Description: string;
  /** Description for the POST 404 response. */
  post404Description: string;
}

/** Configuration for {@link createReactionRouteHandlers}. */
export interface ReactionRouteConfig<
  TBodySchema extends z.ZodType,
  TGetData extends object,
  TGetError extends string,
  TSubmitError extends string,
> {
  /** Alternate query parameter name accepted alongside `slug` on GET requests. */
  slugQueryAlias: string;
  /** Distributed rate-limit namespace passed to `checkDistributedRateLimit`. */
  rateLimitNamespace: string;
  /** Zod schema used to validate the POST JSON body. */
  postBodySchema: TBodySchema;
  /** Service call that loads aggregate counts and caller reactions for a slug. */
  getReactions: (input: {
    slug: string;
    connectionHash: string;
  }) => Promise<ServiceResult<TGetData, TGetError>>;
  /** Service call that records a validated reaction submission. */
  submitReaction: (input: {
    data: z.infer<TBodySchema>;
    connectionHash: string;
  }) => Promise<ServiceResult<ReactionSubmitData, TSubmitError>>;
  /** Domain error code mapped to HTTP 404 when the target entity does not exist. */
  notFoundErrorCode: TSubmitError;
  /** Fallback error message when a 404 service failure has no message. */
  notFoundFallbackMessage: string;
  /** Log prefix recorded when reaction persistence fails. */
  persistenceFailureLogContext: string;
  /** Log prefix recorded when an unexpected exception escapes POST handling. */
  unexpectedErrorLogContext: string;
  /** Response error message returned on unexpected HTTP 500 errors. */
  unexpectedErrorMessage: string;
  /** OpenAPI operation metadata for GET and POST handlers. */
  openApi: ReactionRouteOpenApiConfig;
}

/** Unified handlers and route contracts returned by {@link createReactionRouteHandlers}. */
export interface ReactionRouteHandlers<TBodySchema extends z.ZodType> {
  /** Core GET handler for `createApiHandler`. */
  handleGet: (req: NextRequest) => Promise<NextResponse>;
  /** Core POST handler for `createApiHandler`. */
  handlePost: (
    req: NextRequest,
    context: { data: z.infer<TBodySchema> }
  ) => Promise<NextResponse>;
  /** OpenAPI metadata for the GET route. */
  getOpenApi: OpenApiOperationContract;
  /** OpenAPI metadata for the POST route. */
  postOpenApi: OpenApiOperationContract;
  /** Standard JSON parse error message for POST requests. */
  customJsonError: string;
  /** Standard Zod validation error formatter for POST requests. */
  customValidationError: (err: unknown) => {
    error: string;
    details: ApiValidationDetail[];
  };
}

/**
 * Builds unified GET and POST route handlers and OpenAPI contracts for blog
 * and case-study reactions.
 *
 * Enforces distributed sliding-window rate limiting via `checkDistributedRateLimit`
 * with fail-closed HTTP 503 responses on production Redis outages and standard
 * rate-limit headers on HTTP 429 responses.
 */
export function createReactionRouteHandlers<
  TBodySchema extends z.ZodType,
  TGetData extends object,
  TGetError extends string,
  TSubmitError extends string,
>(
  config: ReactionRouteConfig<TBodySchema, TGetData, TGetError, TSubmitError>
): ReactionRouteHandlers<TBodySchema> {
  const handleGet = async (req: NextRequest): Promise<NextResponse> => {
    const { searchParams } = new URL(req.url);
    const slug =
      searchParams.get("slug") || searchParams.get(config.slugQueryAlias);

    if (!slug) {
      return NextResponse.json(
        {
          error: `Missing required query parameter 'slug' or '${config.slugQueryAlias}'`,
        },
        { status: 400 }
      );
    }

    const connectionHash = await getConnectionHashFromRequest(req);
    const result = await config.getReactions({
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
  };

  const handlePost = async (
    req: NextRequest,
    { data }: { data: z.infer<TBodySchema> }
  ): Promise<NextResponse> => {
    try {
      const connectionHash = await getConnectionHashFromRequest(req);

      const rateLimitCheck = await checkDistributedRateLimit({
        namespace: config.rateLimitNamespace,
        identifier: connectionHash,
        maxAttempts: REACTION_RATE_LIMIT_MAX_ATTEMPTS,
        windowMs: REACTION_RATE_LIMIT_WINDOW_MS,
      });
      if (rateLimitCheck.status === "unavailable") {
        return NextResponse.json(
          {
            error:
              "Rate limiting service is temporarily unavailable. Please try again later.",
          },
          {
            status: 503,
            headers: rateLimitCheck.headers,
          }
        );
      }
      if (rateLimitCheck.status === "rate_limited") {
        return NextResponse.json(
          {
            error: "Too many submission attempts. Please try again later.",
          },
          {
            status: 429,
            headers: rateLimitCheck.headers,
          }
        );
      }

      const result = await config.submitReaction({
        data,
        connectionHash,
      });

      if (!result.success) {
        if (result.error.code === config.notFoundErrorCode) {
          return NextResponse.json(
            {
              error: result.error.message || config.notFoundFallbackMessage,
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
          logContext: config.persistenceFailureLogContext,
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
      logger.error(config.unexpectedErrorLogContext, err);
      return NextResponse.json(
        {
          error: config.unexpectedErrorMessage,
        },
        { status: 500 }
      );
    }
  };

  const getOpenApi: OpenApiOperationContract = {
    summary: config.openApi.getSummary,
    description: config.openApi.getDescription,
    queryParams: {
      slug: {
        description: config.openApi.getSlugDescription,
        required: false,
        schema: z.string().min(1),
      },
      [config.slugQueryAlias]: {
        description: config.openApi.getAliasDescription,
        required: false,
        schema: z.string().min(1),
      },
    },
    responses: {
      200: {
        description: config.openApi.get200Description,
        schema: openApiRef(
          config.openApi.get200SchemaName,
          config.openApi.get200Schema
        ),
      },
      400: {
        description: config.openApi.get400Description,
        schema: openApiRef("ErrorResponse", ErrorResponseSchema),
      },
      500: {
        description: "Internal server error",
        schema: openApiRef("ErrorResponse", ErrorResponseSchema),
      },
    },
  };

  const postOpenApi: OpenApiOperationContract = {
    summary: config.openApi.postSummary,
    description: config.openApi.postDescription,
    requestBody: {
      schemaRef: config.openApi.postRequestBodySchemaRef,
    },
    responses: {
      200: {
        description: config.openApi.post200Description,
        schema: openApiRef("ReactionPostResponse", ReactionPostResponseSchema),
      },
      400: {
        description: "Invalid JSON or reaction payload",
        schema: openApiRef("ValidationError", ValidationErrorSchema),
      },
      404: {
        description: config.openApi.post404Description,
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
        description:
          "Rate limiting service or reaction storage temporarily unavailable",
        schema: openApiRef("ErrorResponse", ErrorResponseSchema),
      },
    },
  };

  return {
    handleGet,
    handlePost,
    getOpenApi,
    postOpenApi,
    customJsonError: "Invalid JSON body payload",
    customValidationError: (err) => ({
      error: "Validation failed",
      details: zodIssueDetails(err),
    }),
  };
}
