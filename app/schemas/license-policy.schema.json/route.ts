import licensePolicySchema from "@/config/license-policy.schema.json";
import { withOpenApiContract } from "@/lib/route-wrapper";

export const dynamic = "force-static";

export const GET = withOpenApiContract(
  async () =>
    new Response(JSON.stringify(licensePolicySchema, null, 2), {
      headers: {
        "content-type": "application/schema+json; charset=utf-8",
        "cache-control": "public, max-age=3600",
      },
    }),
  {
    summary: "Retrieve lockfile license compliance policy JSON Schema",
    description:
      "Serves the canonical JSON Schema document validating config/license-policy.json.",
    responses: {
      200: {
        description: "Lockfile license compliance policy JSON Schema",
        content: {
          "application/schema+json": {
            schema: { jsonSchema: { type: "object" } },
          },
        },
      },
    },
  }
);
