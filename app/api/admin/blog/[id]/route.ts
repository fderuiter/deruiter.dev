import { NextRequest, NextResponse } from "next/server";
import {
  BlogDraftDeleteResponseSchema,
  BlogDraftIdParamsSchema,
  BlogDraftReadResponseSchema,
  BlogDraftUpdateResponseSchema,
  BlogDraftUpdateSchema,
  ErrorResponseSchema,
  ValidationErrorSchema,
} from "@/lib/schemas";
import {
  DeleteBlogPostHandler,
  GetDraftBlogPostHandler,
  UpdateDraftBlogPostHandler,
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

function getDraftId(params: Record<string, string | string[] | undefined>) {
  const parsed = BlogDraftIdParamsSchema.safeParse(params);
  if (!parsed.success) {
    return { error: validationError(parsed.error) };
  }
  return { id: parsed.data.id };
}

export const GET = createApiHandler(
  async (_req: NextRequest, { params }) => {
    const parsed = getDraftId(params);
    if ("error" in parsed) {
      return NextResponse.json(parsed.error, { status: 400 });
    }

    const result = await new GetDraftBlogPostHandler().execute({
      id: parsed.id,
    });
    if (!result.success) {
      if (result.error.code === "BLOG_POST_NOT_FOUND") {
        return NextResponse.json(
          { error: "Blog draft not found" },
          { status: 404 }
        );
      }
      return serviceFailureResponse(result, {
        errorMessage: "Failed to load blog draft",
        logContext: "API admin blog draft read failed:",
      });
    }

    return NextResponse.json({ data: result.data });
  },
  {
    auth: "clerk_admin",
    openApi: {
      summary: "Retrieve a blog post draft by ID",
      description:
        "Loads an existing unpublished blog post draft for administrative editing.",
      pathParams: {
        id: {
          description: "Blog post draft identifier",
          schema: BlogDraftIdParamsSchema.shape.id,
        },
      },
      responses: {
        200: {
          description: "Blog post draft record",
          schema: openApiRef(
            "BlogDraftReadResponse",
            BlogDraftReadResponseSchema
          ),
        },
        400: {
          description: "Invalid draft identifier",
          schema: openApiRef("ValidationError", ValidationErrorSchema),
        },
        403: {
          description: "Administrator access required",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        404: {
          description: "Blog draft not found",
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

export const PATCH = createApiHandler(
  async (_req: NextRequest, { data, params }) => {
    const parsed = getDraftId(params);
    if ("error" in parsed) {
      return NextResponse.json(parsed.error, { status: 400 });
    }

    const result = await new UpdateDraftBlogPostHandler().execute({
      id: parsed.id,
      updates: data,
    });
    if (!result.success) {
      if (result.error.code === "BLOG_POST_NOT_FOUND") {
        return NextResponse.json(
          { error: "Blog draft not found" },
          { status: 404 }
        );
      }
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
        errorMessage: "Failed to update blog draft",
        logContext: "API admin blog draft edit failed:",
      });
    }

    return NextResponse.json({ success: true, data: result.data });
  },
  {
    schema: BlogDraftUpdateSchema,
    type: "body",
    customJsonError: "Invalid JSON payload",
    customValidationError: validationError,
    auth: "clerk_admin",
    openApi: {
      summary: "Partially update a blog post draft",
      description:
        "Applies partial edits or publication state transitions to an existing blog post draft.",
      pathParams: {
        id: {
          description: "Blog post draft identifier",
          schema: BlogDraftIdParamsSchema.shape.id,
        },
      },
      requestBody: {
        schemaRef: "BlogDraftUpdate",
      },
      responses: {
        200: {
          description: "Updated blog post draft",
          schema: openApiRef(
            "BlogDraftUpdateResponse",
            BlogDraftUpdateResponseSchema
          ),
        },
        400: {
          description: "Invalid draft identifier or update payload",
          schema: openApiRef("ValidationError", ValidationErrorSchema),
        },
        403: {
          description: "Administrator access required",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        404: {
          description: "Blog draft not found",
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

export const DELETE = createApiHandler(
  async (_req: NextRequest, { params }) => {
    const parsed = getDraftId(params);
    if ("error" in parsed) {
      return NextResponse.json(parsed.error, { status: 400 });
    }

    const result = await new DeleteBlogPostHandler().execute({
      id: parsed.id,
    });
    if (!result.success) {
      if (result.error.code === "BLOG_POST_NOT_FOUND") {
        return NextResponse.json(
          { error: "Blog draft not found" },
          { status: 404 }
        );
      }
      return serviceFailureResponse(result, {
        errorMessage: "Failed to delete blog post",
        logContext: "API admin blog deletion failed:",
      });
    }

    return NextResponse.json({ success: true, data: { id: parsed.id } });
  },
  {
    auth: "clerk_admin",
    openApi: {
      summary: "Delete a blog post draft",
      description: "Permanently deletes an existing blog post by identifier.",
      pathParams: {
        id: {
          description: "Blog post identifier",
          schema: BlogDraftIdParamsSchema.shape.id,
        },
      },
      responses: {
        200: {
          description: "Blog post deleted",
          schema: openApiRef(
            "BlogDraftDeleteResponse",
            BlogDraftDeleteResponseSchema
          ),
        },
        400: {
          description: "Invalid draft identifier",
          schema: openApiRef("ValidationError", ValidationErrorSchema),
        },
        403: {
          description: "Administrator access required",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        404: {
          description: "Blog draft not found",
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
