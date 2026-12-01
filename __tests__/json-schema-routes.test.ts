// @vitest-environment node
import path from "node:path";
import { describe, expect, it } from "vitest";
import * as licenseSchemaRoute from "@/app/schemas/license-policy.schema.json/route";
import * as coverageSchemaRoute from "@/app/schemas/coverage-file-floors.schema.json/route";
import * as securityAuditSchemaRoute from "@/app/schemas/security-audit-ignore.schema.json/route";
import * as universalCrfSchemaRoute from "@/app/schemas/crf/v1/universal-crf.schema.json/route";
import * as usdmWrapperSchemaRoute from "@/app/fixtures/usdm/usdm-v4.0.0-wrapper.schema.json/route";
import { getUniversalCrfSchemaUrl } from "@/lib/crf";
import {
  checkConfigPoliciesWithAjv,
  checkRepositorySchemaIdRoutes,
} from "@/lib/dx/doctor";

describe("Published force-static JSON Schema routes & Ajv policy validation", () => {
  const workspaceRoot = path.resolve(__dirname, "..");

  it.each([
    {
      name: "license-policy.schema.json",
      mod: licenseSchemaRoute,
      expectedId: "https://deruiter.dev/schemas/license-policy.schema.json",
    },
    {
      name: "coverage-file-floors.schema.json",
      mod: coverageSchemaRoute,
      expectedId:
        "https://deruiter.dev/schemas/coverage-file-floors.schema.json",
    },
    {
      name: "security-audit-ignore.schema.json",
      mod: securityAuditSchemaRoute,
      expectedId:
        "https://deruiter.dev/schemas/security-audit-ignore.schema.json",
    },
    {
      name: "universal-crf.schema.json",
      mod: universalCrfSchemaRoute,
      expectedId: getUniversalCrfSchemaUrl(),
    },
    {
      name: "usdm-v4.0.0-wrapper.schema.json",
      mod: usdmWrapperSchemaRoute,
      expectedId:
        "https://deruiter.dev/fixtures/usdm/usdm-v4.0.0-wrapper.schema.json",
    },
  ])(
    "serves $name from a force-static zero-arg GET() route with matching schema URI and OpenAPI metadata",
    async ({ mod, expectedId }) => {
      expect(mod.dynamic).toBe("force-static");
      expect(mod.GET.openApi?.summary).toBeTruthy();
      expect(Object.keys(mod).sort()).toEqual(["GET", "dynamic"]);

      const res = await mod.GET();
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain(
        "application/schema+json"
      );

      const schema = (await res.json()) as { $id?: string };
      expect(schema.$id).toBe(expectedId);
    }
  );

  it("verifies every repository $id URL maps to a force-static route and validates all 3 config/*.json policy files with Ajv", () => {
    expect(checkRepositorySchemaIdRoutes(workspaceRoot)).toEqual([]);
    expect(checkConfigPoliciesWithAjv(workspaceRoot)).toEqual([]);
  });
});
