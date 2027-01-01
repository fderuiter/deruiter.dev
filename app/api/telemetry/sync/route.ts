import { NextResponse } from "next/server";
import { validateRouteInitialization } from "@/lib/security";
import {
  ErrorResponseSchema,
  SyncParamsSchema,
  TelemetrySyncResponseSchema,
  ValidationErrorSchema,
} from "@/lib/schemas";
import { RunMaintenancePipelineHandler } from "@/lib/services/maintenance";
import {
  createApiHandler,
  isOpenApiContractInspection,
  openApiRef,
  serviceFailureResponse,
} from "@/lib/route-wrapper";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

if (!isOpenApiContractInspection()) {
  validateRouteInitialization();
}

export const GET = createApiHandler(
  async (_req, { data }) => {
    try {
      const pipelineResult = await new RunMaintenancePipelineHandler().execute({
        batchSize: data.batch,
      });
      if (!pipelineResult.success) {
        return serviceFailureResponse(pipelineResult);
      }

      const summary = pipelineResult.data;
      const telemetry = summary.phases.telemetry;

      if (telemetry.status !== "completed") {
        return NextResponse.json(
          {
            error: "Failed to sync events to primary database",
            maintenance: summary,
          },
          { status: 500 }
        );
      }

      return NextResponse.json({
        success: true,
        processed: telemetry.counts.processed || 0,
        inserted: telemetry.counts.inserted || 0,
        reactions: {
          processed: telemetry.counts.reactionsProcessed || 0,
          inserted: telemetry.counts.reactionsInserted || 0,
        },
        maintenance: summary,
      });
    } catch (err) {
      logger.error("Failed to sync buffered telemetry events:", err);
      return NextResponse.json(
        { error: "Failed to sync events to primary database" },
        { status: 500 }
      );
    }
  },
  {
    schema: SyncParamsSchema,
    type: "query",
    auth: "cron_secret",
    openApi: {
      summary: "Flush buffered telemetry and reaction events to PostgreSQL",
      description:
        "Synchronizes buffered Redis telemetry and reaction events into PostgreSQL and returns phase counters.",
      responses: {
        200: {
          description: "Buffered telemetry events synchronized",
          schema: openApiRef(
            "TelemetrySyncResponse",
            TelemetrySyncResponseSchema
          ),
        },
        400: {
          description: "Invalid batch query parameter",
          schema: openApiRef("ValidationError", ValidationErrorSchema),
        },
        401: {
          description: "Missing or invalid cron bearer secret",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        500: {
          description: "Failed to synchronize buffered events",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
      },
    },
  }
);
