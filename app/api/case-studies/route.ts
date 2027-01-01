import { NextResponse, NextRequest } from "next/server";
import {
  CaseStudyPostResponseSchema,
  CaseStudySubmissionSchema,
  CaseStudySummarySchema,
  ErrorResponseSchema,
  ValidationErrorSchema,
} from "@/lib/schemas";
import {
  CreateCaseStudyDraftHandler,
  ListCaseStudySummariesHandler,
} from "@/lib/services/case-study";
import {
  createApiHandler,
  openApiRef,
  serviceFailureResponse,
  zodIssueDetails,
} from "@/lib/route-wrapper";
import { checkRequestSubmissionRateLimit } from "@/lib/moderation-server";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

export const GET = createApiHandler(
  async () => {
    try {
      const result = await new ListCaseStudySummariesHandler().execute();
      if (!result.success) {
        return serviceFailureResponse(result, {
          errorMessage: "Failed to load case studies telemetry data",
          logContext: "API Case Studies search data fetch failed:",
        });
      }
      return NextResponse.json(result.data, {
        headers: {
          "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600",
        },
      });
    } catch (err) {
      logger.error("API Case Studies search data fetch failed:", err);
      return NextResponse.json(
        { error: "Failed to load case studies telemetry data" },
        { status: 500 }
      );
    }
  },
  {
    auth: "public",
    openApi: {
      summary: "Retrieve published case studies",
      description:
        "Fetches a list of published case studies including title, slug, primary language, and tags.",
      responses: {
        200: {
          description: "Successful retrieval of case studies",
          schema: {
            arrayOfRef: "CaseStudySummary",
            schema: CaseStudySummarySchema,
          },
        },
        500: {
          description: "Internal server error",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        503: {
          description: "Case study storage temporarily unavailable",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
      },
    },
  }
);

export const POST = createApiHandler(
  async (req: NextRequest, { data }) => {
    try {
      const rateLimitCheck = checkRequestSubmissionRateLimit(req);
      if (rateLimitCheck.isRateLimited) {
        return NextResponse.json(
          { error: "Too many submission attempts. Please try again later." },
          { status: 429 }
        );
      }

      const result = await new CreateCaseStudyDraftHandler().execute(data);
      if (!result.success) {
        if (result.error.code === "DUPLICATE_CASE_STUDY_SLUG") {
          return serviceFailureResponse(result, {
            statusOverrides: { DUPLICATE_CASE_STUDY_SLUG: 400 },
            errorMessage: "A case study with this slug already exists",
            details: [
              {
                path: "slug",
                message: "A case study with this slug already exists",
              },
            ],
          });
        }
        return serviceFailureResponse(result, {
          statusOverrides: { STORAGE_UNAVAILABLE: 500 },
          errorMessage: "Failed to submit case study",
          logContext: "API Case Study submission failed:",
        });
      }

      return NextResponse.json(
        {
          success: true,
          data: result.data,
        },
        { status: 201 }
      );
    } catch (err: unknown) {
      logger.error("API Case Study submission failed:", err);
      return NextResponse.json(
        { error: "Failed to submit case study" },
        { status: 500 }
      );
    }
  },
  {
    schema: CaseStudySubmissionSchema,
    type: "body",
    customJsonError: "Invalid JSON payload",
    customValidationError: (err) => {
      const issues = (
        err as {
          issues: Array<{ path: Array<string | number>; message: string }>;
        }
      ).issues;
      const details = zodIssueDetails(err, "payload");
      const isToneViolation = issues.some(
        (i) =>
          i.message.toLowerCase().includes("tone") ||
          i.message.toLowerCase().includes("constructive") ||
          i.message.toLowerCase().includes("profanity")
      );
      return {
        error: isToneViolation
          ? "Submission rejected: Content violates community tone standards."
          : "Missing or invalid case study submission fields",
        details,
      };
    },
    auth: "clerk_admin",
    openApi: {
      summary: "Submit draft technical post-mortem case study",
      description:
        "Submits a new technical case study or prototype post-mortem as an unpublished draft record.",
      requestBody: {
        schemaRef: "CaseStudySubmission",
      },
      responses: {
        201: {
          description: "Case study draft created",
          schema: openApiRef(
            "CaseStudyPostResponse",
            CaseStudyPostResponseSchema
          ),
        },
        400: {
          description: "Validation error or duplicate slug",
          schema: openApiRef("ValidationError", ValidationErrorSchema),
        },
        403: {
          description: "Administrator access required",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        429: {
          description: "Too many submission attempts",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        500: {
          description: "Failed to submit case study",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
      },
    },
  }
);
