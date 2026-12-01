import securityAuditIgnoreSchema from "@/config/security-audit-ignore.schema.json";
import { withOpenApiContract } from "@/lib/route-wrapper";

export const dynamic = "force-static";

export const GET = withOpenApiContract(
  async () =>
    new Response(JSON.stringify(securityAuditIgnoreSchema, null, 2), {
      headers: {
        "content-type": "application/schema+json; charset=utf-8",
        "cache-control": "public, max-age=3600",
      },
    }),
  {
    summary: "Retrieve security audit advisory exception policy JSON Schema",
    description:
      "Serves the canonical JSON Schema Draft 2020-12 document validating config/security-audit-ignore.json.",
    responses: {
      200: {
        description: "Security audit advisory exception policy JSON Schema",
        content: {
          "application/schema+json": {
            schema: { jsonSchema: { type: "object" } },
          },
        },
      },
    },
  }
);
