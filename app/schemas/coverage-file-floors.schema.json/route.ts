import coverageFileFloorsSchema from "@/config/coverage-file-floors.schema.json";
import { withOpenApiContract } from "@/lib/route-wrapper";

export const dynamic = "force-static";

export const GET = withOpenApiContract(
  async () =>
    new Response(JSON.stringify(coverageFileFloorsSchema, null, 2), {
      headers: {
        "content-type": "application/schema+json; charset=utf-8",
        "cache-control": "public, max-age=3600",
      },
    }),
  {
    summary: "Retrieve per-file coverage floor policy JSON Schema",
    description:
      "Serves the canonical JSON Schema Draft 2020-12 document validating config/coverage-file-floors.json.",
    responses: {
      200: {
        description: "Per-file coverage floor policy JSON Schema",
        content: {
          "application/schema+json": {
            schema: { jsonSchema: { type: "object" } },
          },
        },
      },
    },
  }
);
