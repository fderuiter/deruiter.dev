import { CLINICAL_STANDARDS_PROFILE } from "@/lib/clinical-standards";
import usdmWrapperSchema from "@/lib/clinical-standards/usdm-v4.0.0-wrapper.schema.json";
import { withOpenApiContract } from "@/lib/route-wrapper";

export const dynamic = "force-static";

const USDM = `USDM v${CLINICAL_STANDARDS_PROFILE.USDM}`;

export const GET = withOpenApiContract(
  async () =>
    new Response(JSON.stringify(usdmWrapperSchema, null, 2), {
      headers: {
        "content-type": "application/schema+json; charset=utf-8",
        "cache-control": "public, max-age=3600",
      },
    }),
  {
    summary: `Retrieve CDISC ${USDM} Wrapper JSON Schema`,
    description: `Serves the vendored CDISC DDF-RA ${USDM} Wrapper input JSON Schema Draft 2020-12 document.`,
    responses: {
      200: {
        description: `CDISC ${USDM} Wrapper JSON Schema`,
        content: {
          "application/schema+json": {
            schema: { jsonSchema: { type: "object" } },
          },
        },
      },
    },
  }
);
