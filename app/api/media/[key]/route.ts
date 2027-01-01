import { NextResponse } from "next/server";
import { z } from "zod";
import { GetMediaAssetHandler } from "@/lib/services/project-image";
import { createApiHandler, openApiRef } from "@/lib/route-wrapper";
import { ErrorResponseSchema } from "@/lib/schemas";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

export const GET = createApiHandler(
  async (_req, { params }) => {
    const key = typeof params.key === "string" ? params.key : "";
    if (!key) {
      return NextResponse.json(
        { error: "Media asset key is required" },
        { status: 400 }
      );
    }

    const result = await new GetMediaAssetHandler().execute({ key });
    if (!result.success) {
      if (result.error.code === "INVALID_MEDIA_KEY") {
        return NextResponse.json(
          { error: "Media asset not found" },
          { status: 404 }
        );
      }
      logger.error(
        `Media asset read failed (${result.error.code}):`,
        result.error.details ?? new Error(result.error.message)
      );
      return NextResponse.json(
        { error: "Media asset could not be read" },
        { status: 500 }
      );
    }

    const asset = result.data;
    if (!asset) {
      return NextResponse.json(
        { error: "Media asset not found" },
        { status: 404 }
      );
    }

    return new NextResponse(new Uint8Array(asset.buffer), {
      status: 200,
      headers: {
        "Content-Type": asset.contentType,
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  },
  // Stored uploads are served as-is, so nothing in them may run.
  {
    auth: "public",
    contentSecurityPolicy: "default-src 'none'",
    openApi: {
      summary: "Retrieve a stored media asset by key",
      description:
        "Streams an immutable uploaded project image asset with strict sandboxed Content-Security-Policy headers.",
      pathParams: {
        key: {
          description: "Stored media asset key",
          schema: z.string().min(1),
        },
      },
      responses: {
        200: {
          description: "Binary image asset payload",
          content: {
            "image/*": {
              schema: {
                jsonSchema: {
                  type: "string",
                  contentMediaType: "application/octet-stream",
                },
              },
            },
          },
        },
        400: {
          description: "Missing media asset key",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        404: {
          description: "Media asset not found",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        500: {
          description: "Media asset could not be read",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
      },
    },
  }
);
