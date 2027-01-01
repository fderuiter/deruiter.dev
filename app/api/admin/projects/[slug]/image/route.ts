import { NextResponse } from "next/server";
import {
  DeleteProjectImageHandler,
  MAX_PROJECT_IMAGE_SIZE_BYTES,
  UploadProjectImageHandler,
  type ProjectImageErrorCode,
} from "@/lib/services/project-image";
import { applySecurityHeaders } from "@/lib/security-headers";
import { createApiHandler, openApiRef } from "@/lib/route-wrapper";
import { logger } from "@/lib/logger";
import {
  ErrorResponseSchema,
  ProjectImageDeleteResponseSchema,
  ProjectImageUploadResponseSchema,
  ProjectSlugParamSchema,
} from "@/lib/schemas";

interface FormFileBlob {
  arrayBuffer(): Promise<ArrayBuffer>;
  type?: string;
}

export const dynamic = "force-dynamic";

/**
 * Upload failures the administrator can correct: their message is returned
 * verbatim with a 400. Every other code is an infrastructure failure and gets
 * a generic 500 so storage and database details stay in the server log.
 */
const CLIENT_ERROR_CODES: ReadonlySet<ProjectImageErrorCode> = new Set([
  "EMPTY_PAYLOAD",
  "FILE_TOO_LARGE",
  "UNSUPPORTED_TYPE",
  "MALFORMED_HEADER",
  "SANITIZED_SVG_EMPTY",
  "CASE_STUDY_NOT_FOUND",
]);

export const POST = createApiHandler(
  async (req, { params }) => {
    const slug =
      typeof params.slug === "string"
        ? params.slug
        : Array.isArray(params.slug)
          ? params.slug[0] || ""
          : "";

    if (!slug) {
      const res = NextResponse.json(
        { error: "Project slug parameter is required" },
        { status: 400 }
      );
      return applySecurityHeaders(res, req);
    }

    // Parse Multipart Form Data Payload
    try {
      const contentLength = req.headers.get("content-length");
      if (
        contentLength &&
        parseInt(contentLength, 10) > MAX_PROJECT_IMAGE_SIZE_BYTES + 64 * 1024
      ) {
        const res = NextResponse.json(
          { error: "File size exceeds maximum allowed limit of 5MB." },
          { status: 400 }
        );
        return applySecurityHeaders(res, req);
      }

      const formData = await req.formData();
      const file = formData.get("file") || formData.get("image");

      if (
        !file ||
        typeof file === "string" ||
        typeof (file as unknown as FormFileBlob).arrayBuffer !== "function"
      ) {
        const res = NextResponse.json(
          { error: "Image file is required in 'file' or 'image' field" },
          { status: 400 }
        );
        return applySecurityHeaders(res, req);
      }

      const fileBlob = file as unknown as FormFileBlob & { size?: number };
      if (
        typeof fileBlob.size === "number" &&
        fileBlob.size > MAX_PROJECT_IMAGE_SIZE_BYTES
      ) {
        const res = NextResponse.json(
          { error: "File size exceeds maximum allowed limit of 5MB." },
          { status: 400 }
        );
        return applySecurityHeaders(res, req);
      }

      const arrayBuffer = await fileBlob.arrayBuffer();
      if (arrayBuffer.byteLength > MAX_PROJECT_IMAGE_SIZE_BYTES) {
        const res = NextResponse.json(
          { error: "File size exceeds maximum allowed limit of 5MB." },
          { status: 400 }
        );
        return applySecurityHeaders(res, req);
      }

      const buffer = Buffer.from(arrayBuffer);
      const mimeType = fileBlob.type || "application/octet-stream";

      // 3. Process, Validate & Upload Project Image Asset
      const result = await new UploadProjectImageHandler().execute({
        slug,
        fileBuffer: buffer,
        mimeType,
      });

      if (!result.success) {
        if (CLIENT_ERROR_CODES.has(result.error.code)) {
          const res = NextResponse.json(
            { error: result.error.message },
            { status: 400 }
          );
          return applySecurityHeaders(res, req);
        }

        logger.error(
          "Project image upload failed:",
          result.error.details ?? new Error(result.error.message),
          { code: result.error.code }
        );
        const res = NextResponse.json(
          { error: "Failed to process and store project image" },
          { status: 500 }
        );
        return applySecurityHeaders(res, req);
      }

      const res = NextResponse.json(
        {
          success: true,
          data: {
            slug,
            hero_image_url: result.data.hero_image_url,
            key: result.data.key,
          },
        },
        { status: 200 }
      );
      return applySecurityHeaders(res, req);
    } catch (err: unknown) {
      // Only request parsing (multipart form data) can throw here.
      logger.error("Project image upload failed:", err);
      const res = NextResponse.json(
        { error: "Failed to process and store project image" },
        { status: 500 }
      );
      return applySecurityHeaders(res, req);
    }
  },
  {
    auth: "clerk_admin",
    openApi: {
      summary: "Upload or replace a project hero image",
      description:
        "Validates, sanitizes, and stores a multipart hero image asset (up to 5 MB) for the specified case study slug.",
      pathParams: {
        slug: {
          description: "Target project / case study slug",
          schema: ProjectSlugParamSchema.shape.slug,
        },
      },
      requestBody: {
        required: true,
        description:
          "Multipart form payload containing the image binary in either the 'file' or 'image' field.",
        content: {
          "multipart/form-data": {
            schema: {
              jsonSchema: {
                type: "object",
                properties: {
                  file: {
                    type: "string",
                    contentMediaType: "application/octet-stream",
                    description: "Project hero image file upload",
                  },
                  image: {
                    type: "string",
                    contentMediaType: "application/octet-stream",
                    description:
                      "Alternate form field alias for the project hero image file upload",
                  },
                },
                anyOf: [{ required: ["file"] }, { required: ["image"] }],
              },
            },
          },
        },
      },
      responses: {
        200: {
          description: "Project hero image stored and linked",
          schema: openApiRef(
            "ProjectImageUploadResponse",
            ProjectImageUploadResponseSchema
          ),
        },
        400: {
          description:
            "Missing file, unsupported MIME/magic bytes, oversized file, or unknown case study slug",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        403: {
          description: "Administrator access required",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        500: {
          description: "Failed to process and store project image",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
      },
    },
  }
);

export const DELETE = createApiHandler(
  async (req, { params }) => {
    const slug =
      typeof params.slug === "string"
        ? params.slug
        : Array.isArray(params.slug)
          ? params.slug[0] || ""
          : "";

    if (!slug) {
      const res = NextResponse.json(
        { error: "Project slug parameter is required" },
        { status: 400 }
      );
      return applySecurityHeaders(res, req);
    }

    try {
      const cleared = await new DeleteProjectImageHandler().execute({ slug });
      if (!cleared.success) {
        if (cleared.error.code === "CASE_STUDY_NOT_FOUND") {
          const res = NextResponse.json(
            { error: cleared.error.message },
            { status: 404 }
          );
          return applySecurityHeaders(res, req);
        }
        logger.error(
          "Failed to clear project image:",
          cleared.error.details ?? new Error(cleared.error.message)
        );
        const res = NextResponse.json(
          { error: "Failed to clear project image" },
          { status: 500 }
        );
        return applySecurityHeaders(res, req);
      }

      const res = NextResponse.json(
        { success: true, data: cleared.data },
        { status: 200 }
      );
      return applySecurityHeaders(res, req);
    } catch (err) {
      logger.error("Failed to clear project image:", err);
      const res = NextResponse.json(
        { error: "Failed to clear project image" },
        { status: 500 }
      );
      return applySecurityHeaders(res, req);
    }
  },
  {
    auth: "clerk_admin",
    openApi: {
      summary: "Clear a project hero image",
      description:
        "Clears the hero_image_url reference on the specified case study and removes the stored media asset when applicable.",
      pathParams: {
        slug: {
          description: "Target project / case study slug",
          schema: ProjectSlugParamSchema.shape.slug,
        },
      },
      responses: {
        200: {
          description: "Project hero image cleared",
          schema: openApiRef(
            "ProjectImageDeleteResponse",
            ProjectImageDeleteResponseSchema
          ),
        },
        400: {
          description: "Missing project slug parameter",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        403: {
          description: "Administrator access required",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        404: {
          description: "Case study not found",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        500: {
          description: "Failed to clear project image",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
      },
    },
  }
);
