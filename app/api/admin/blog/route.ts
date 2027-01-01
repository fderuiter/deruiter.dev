import { NextRequest, NextResponse } from "next/server";
import {
  BlogDraftCollectionSchema,
  BlogDraftCreateResponseSchema,
  BlogDraftCreateSchema,
  BlogDraftPaginationSchema,
  ErrorResponseSchema,
  ValidationErrorSchema,
} from "@/lib/schemas";
import {
  CreateDraftBlogPostHandler,
  ListDraftBlogPostsHandler,
} from "@/lib/services/blog";
import {
  createApiHandler,
  openApiRef,
  serviceFailureResponse,
  zodIssueDetails,
} from "@/lib/route-wrapper";

export const dynamic = "force-dynamic";

function validationError(error: unknown) {
  return {
    error: "Invalid blog draft request",
    details: zodIssueDetails(error, "payload"),
  };
}

export const GET = createApiHandler(
  async (_req: NextRequest, { data }) => {
    const result = await new ListDraftBlogPostsHandler().execute(data);
    if (!result.success) {
      return serviceFailureResponse(result, {
        errorMessage: "Failed to load blog drafts",
        logContext: "API admin blog draft list failed:",
      });
    }

    return NextResponse.json({
      data: result.data.drafts,
      pagination: {
        page: data.page,
        pageSize: data.pageSize,
        total: result.data.total,
      },
    });
  },
  {
    schema: BlogDraftPaginationSchema,
    type: "query",
    customValidationError: validationError,
    auth: "clerk_admin",
    openApi: {
      summary: "List unpublished blog post drafts",
      description:
        "Returns a bounded, deterministically paginated collection of unpublished blog post drafts.",
      responses: {
        200: {
          description: "Paginated blog draft collection",
          schema: openApiRef("BlogDraftCollection", BlogDraftCollectionSchema),
        },
        400: {
          description: "Invalid pagination query parameters",
          schema: openApiRef("ValidationError", ValidationErrorSchema),
        },
        403: {
          description: "Administrator access required",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        500: {
          description: "Internal server error",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        503: {
          description: "Draft storage temporarily unavailable",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
      },
    },
  }
);

export const POST = createApiHandler(
  async (_req: NextRequest, { data }) => {
    const result = await new CreateDraftBlogPostHandler().execute(data);
    if (!result.success) {
      if (result.error.code === "DUPLICATE_BLOG_SLUG") {
        return serviceFailureResponse(result, {
          errorMessage: "A blog post with this slug already exists",
          details: [
            {
              path: "slug",
              message: "A blog post with this slug already exists",
            },
          ],
        });
      }
      return serviceFailureResponse(result, {
        errorMessage: "Failed to create blog draft",
        logContext: "API admin blog draft creation failed:",
      });
    }

    return NextResponse.json(
      { success: true, data: result.data },
      { status: 201 }
    );
  },
  {
    schema: BlogDraftCreateSchema,
    type: "body",
    customJsonError: "Invalid JSON payload",
    customValidationError: validationError,
    auth: "clerk_admin",
    openApi: {
      summary: "Create a new unpublished blog post draft",
      description:
        "Creates an unpublished blog post draft validated against the authoring schema.",
      requestBody: {
        schemaRef: "BlogDraftCreate",
      },
      responses: {
        201: {
          description: "Blog post draft created",
          schema: openApiRef(
            "BlogDraftCreateResponse",
            BlogDraftCreateResponseSchema
          ),
        },
        400: {
          description: "Invalid blog draft payload",
          schema: openApiRef("ValidationError", ValidationErrorSchema),
        },
        403: {
          description: "Administrator access required",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        409: {
          description: "A blog post with this slug already exists",
          schema: openApiRef("ValidationError", ValidationErrorSchema),
        },
        500: {
          description: "Internal server error",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        503: {
          description: "Draft storage temporarily unavailable",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
      },
    },
  }
);
