import { z } from "zod";
import {
  UniversalCrfProtocolSchema,
  getUniversalCrfSchemaUrl,
} from "@/lib/crf/core";
import { withOpenApiContract } from "@/lib/route-wrapper";

// Every Universal CRF export points its `$schema` here (#1202). Generating
// the document from the Zod schema keeps the published contract identical to
// the one `validateUniversalCrf` enforces.
export const dynamic = "force-static";

export const GET = withOpenApiContract(
  async () => {
    const schema = {
      ...z.toJSONSchema(UniversalCrfProtocolSchema, {
        io: "input",
        unrepresentable: "any",
      }),
      $id: getUniversalCrfSchemaUrl(),
      title: "Universal CRF Study Protocol",
    };

    return new Response(JSON.stringify(schema, null, 2), {
      headers: {
        "content-type": "application/schema+json; charset=utf-8",
        "cache-control": "public, max-age=3600",
      },
    });
  },
  {
    summary: "Retrieve Universal CRF v1 Study Protocol JSON Schema",
    description:
      "Serves the canonical JSON Schema Draft 2020-12 document generated from UniversalCrfProtocolSchema.",
    responses: {
      200: {
        description: "Universal CRF Study Protocol JSON Schema",
        content: {
          "application/schema+json": {
            schema: { jsonSchema: { type: "object" } },
          },
        },
      },
    },
  }
);
