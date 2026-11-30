// @vitest-environment node
import { describe, it, expect } from "vitest";
import path from "path";
import fs from "fs";
import {
  generateOpenApi,
  getExpectedApiRoutes,
  getExpectedRoutes,
  validateOpenApi31Spec,
} from "@/scripts/generate-openapi";

describe("OpenAPI Specification & Route Parity Test Suite", () => {
  const workspaceRoot = path.resolve(__dirname, "..");

  it("discovers all 24 app HTTP routes and 18 app/api routes dynamically", () => {
    const apiRoutes = getExpectedApiRoutes(workspaceRoot);
    expect(apiRoutes).toHaveLength(18);
    expect(apiRoutes).toContain("/api/telemetry");
    expect(apiRoutes).toContain("/api/telemetry/sync");
    expect(apiRoutes).toContain("/api/cron/maintenance");
    expect(apiRoutes).toContain("/api/case-studies");

    const allRoutes = getExpectedRoutes(workspaceRoot);
    expect(allRoutes).toHaveLength(24);
    expect(allRoutes).toContain("/blog/rss.xml");
    expect(allRoutes).toContain("/schemas/crf/v1/universal-crf.schema.json");
    expect(allRoutes).toContain("/schemas/license-policy.schema.json");
    expect(allRoutes).toContain("/schemas/coverage-file-floors.schema.json");
    expect(allRoutes).toContain("/schemas/security-audit-ignore.schema.json");
    expect(allRoutes).toContain(
      "/fixtures/usdm/usdm-v4.0.0-wrapper.schema.json"
    );
  });

  it("guarantees 100% route coverage, zero $ref/orphan errors, and zero security drift", () => {
    const {
      missingRoutes,
      securityMismatches,
      contractErrors,
      specErrors,
      hasDrift,
    } = generateOpenApi(workspaceRoot);
    expect(missingRoutes).toEqual([]);
    expect(securityMismatches).toEqual([]);
    expect(contractErrors).toEqual([]);
    expect(specErrors).toEqual([]);
    expect(hasDrift).toBe(false);
  });

  it("conforms to valid OpenAPI 3.1.0 structural requirements and security schemes", () => {
    const openApiFilePath = path.join(workspaceRoot, "openapi.json");
    expect(fs.existsSync(openApiFilePath)).toBe(true);

    const specContent = fs.readFileSync(openApiFilePath, "utf-8");
    const spec = JSON.parse(specContent);

    expect(spec.openapi).toBe("3.1.0");
    expect(spec.jsonSchemaDialect).toBe(
      "https://json-schema.org/draft/2020-12/schema"
    );
    expect(spec.info).toBeDefined();
    expect(spec.info.title).toBe("Portfolio Service API");
    expect(spec.paths).toBeDefined();
    expect(Object.keys(spec.paths)).toHaveLength(24);
    expect(validateOpenApi31Spec(spec)).toEqual([]);

    for (const [routePath, methods] of Object.entries(spec.paths)) {
      expect(
        routePath.startsWith("/api/") ||
          routePath === "/blog/rss.xml" ||
          routePath.startsWith("/schemas/") ||
          routePath.startsWith("/fixtures/")
      ).toBe(true);
      const methodKeys = Object.keys(methods as Record<string, unknown>);
      expect(methodKeys.length).toBeGreaterThan(0);

      for (const method of methodKeys) {
        const operation = (
          methods as Record<string, { summary?: string; responses?: unknown }>
        )[method];
        expect(operation.summary).toBeDefined();
        expect(operation.responses).toBeDefined();
      }
    }

    expect(spec.components?.schemas).toBeDefined();
    expect(spec.components.schemas.CaseStudySummary).toBeDefined();
    expect(spec.components.schemas.TelemetryEvent).toBeDefined();
    expect(spec.components.schemas.BlogPostReactionGetResponse).toBeDefined();
    expect(spec.components.schemas.BlogPostReactionSubmission).toBeDefined();
    expect(
      spec.components.schemas.ProjectImageDeleteResponse.properties.data
        .properties.hero_image_url
    ).toEqual({ type: "null" });

    // Cron query parameters are scalar integers, never object $refs or Authorization headers
    for (const cronPath of ["/api/cron/maintenance", "/api/telemetry/sync"]) {
      const params = spec.paths[cronPath].get.parameters as Array<{
        name: string;
        in: string;
        schema: Record<string, unknown>;
      }>;
      expect(
        params.some(
          (p) => p.in === "header" && p.name.toLowerCase() === "authorization"
        )
      ).toBe(false);
      const batchParam = params.find((p) => p.name === "batch");
      expect(batchParam).toMatchObject({
        name: "batch",
        in: "query",
        required: false,
        schema: {
          type: "integer",
          exclusiveMinimum: 0,
          maximum: 500,
          default: 50,
        },
      });
    }

    // Verify securitySchemes
    expect(spec.components?.securitySchemes).toBeDefined();
    expect(spec.components.securitySchemes.ClerkAuth).toEqual({
      type: "http",
      scheme: "bearer",
      bearerFormat: "JWT",
      description: "Clerk session token or administrative JWT",
    });
    expect(spec.components.securitySchemes.CronSecretAuth).toEqual({
      type: "http",
      scheme: "bearer",
      bearerFormat: "Secret",
      description: "Cron secret bearer authorization header",
    });

    // Verify protected endpoints security requirements
    expect(spec.paths["/api/admin/blog"].get.security).toEqual([
      { ClerkAuth: [] },
    ]);
    expect(spec.paths["/api/admin/blog"].post.security).toEqual([
      { ClerkAuth: [] },
    ]);
    expect(spec.paths["/api/admin/blog/{id}"].get.security).toEqual([
      { ClerkAuth: [] },
    ]);
    expect(spec.paths["/api/admin/blog/{id}"].patch.security).toEqual([
      { ClerkAuth: [] },
    ]);
    expect(spec.paths["/api/admin/blog/{id}"].delete.security).toEqual([
      { ClerkAuth: [] },
    ]);
    expect(
      spec.paths["/api/admin/projects/{slug}/image"].post.security
    ).toEqual([{ ClerkAuth: [] }]);
    expect(
      spec.paths["/api/admin/projects/{slug}/image"].delete.security
    ).toEqual([{ ClerkAuth: [] }]);
    expect(spec.paths["/api/cron/maintenance"].get.security).toEqual([
      { CronSecretAuth: [] },
    ]);
    expect(spec.paths["/api/telemetry/sync"].get.security).toEqual([
      { CronSecretAuth: [] },
    ]);
    expect(spec.paths["/api/case-studies"].post.security).toEqual([
      { ClerkAuth: [] },
    ]);

    // Verify public endpoints do not require security
    expect(spec.paths["/api/case-studies"].get.security).toBeUndefined();
    expect(spec.paths["/api/telemetry"].get.security).toBeUndefined();
    expect(spec.paths["/blog/rss.xml"].get.security).toBeUndefined();
  });
});
