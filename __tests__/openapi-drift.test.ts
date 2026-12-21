// @vitest-environment node
import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import path from "path";
import fs from "fs";
import { ESLint } from "eslint";
import { fromPartial } from "@total-typescript/shoehorn";
import {
  generateOpenApi,
  getExpectedApiRoutes,
  getExpectedRoutes,
  routeFileToOpenApiPath,
  validateOpenApi31Spec,
} from "@/scripts/generate-openapi";
import {
  appRouteFileToOpenApiPath,
  validateOpenApiDocumentIntegrity,
} from "@/lib/dx/openapi-integrity";
import { validateOpenApiDocumentIntegrity as doctorValidateOpenApiDocumentIntegrity } from "@/lib/dx/doctor";

describe("OpenAPI Specification & Route Parity Test Suite", () => {
  const workspaceRoot = path.resolve(__dirname, "..");

  it("discovers all 25 app HTTP routes and 19 app/api routes dynamically", () => {
    const apiRoutes = getExpectedApiRoutes(workspaceRoot);
    expect(apiRoutes).toHaveLength(19);
    expect(apiRoutes).toContain("/api/telemetry");
    expect(apiRoutes).toContain("/api/telemetry/sync");
    expect(apiRoutes).toContain("/api/cron/maintenance");
    expect(apiRoutes).toContain("/api/case-studies");
    expect(apiRoutes).toContain("/api/blog");

    const allRoutes = getExpectedRoutes(workspaceRoot);
    expect(allRoutes).toHaveLength(25);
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
    expect(Object.keys(spec.paths)).toHaveLength(25);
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
    expect(spec.components.schemas.BlogPostSummary).toBeDefined();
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
    expect(spec.paths["/api/blog"].get.security).toBeUndefined();
    expect(spec.paths["/api/case-studies"].get.security).toBeUndefined();
    expect(spec.paths["/api/telemetry"].get.security).toBeUndefined();
    expect(spec.paths["/blog/rss.xml"].get.security).toBeUndefined();
  });

  it("generates OpenAPI 3.1.0 in a clean production environment with zero secrets", () => {
    const tsxBin = path.join(workspaceRoot, "node_modules", ".bin", "tsx");
    const cleanEnv = fromPartial<NodeJS.ProcessEnv>({
      PATH: process.env.PATH ?? "",
      HOME: process.env.HOME ?? "",
      NODE_ENV: "production",
      VERCEL_ENV: "production",
      CI: "true",
    });
    const output = execFileSync(tsxBin, ["scripts/generate-openapi.ts"], {
      cwd: workspaceRoot,
      env: cleanEnv,
      encoding: "utf8",
    });

    expect(output).toContain("openapi.json is fully up-to-date");
  });

  it("blocks @/lib/dx imports from app/, components/, and hooks/ via ESLint", async () => {
    const eslint = new ESLint({ cwd: workspaceRoot });
    const restrictedTargets = [
      path.join(workspaceRoot, "app/dx-import-probe.ts"),
      path.join(workspaceRoot, "components/DxImportProbe.tsx"),
      path.join(workspaceRoot, "hooks/useDxImportProbe.ts"),
    ];

    for (const filePath of restrictedTargets) {
      const [aliasResult] = await eslint.lintText(
        'import { runDoctor } from "@/lib/dx";\nexport const probe = runDoctor;\n',
        { filePath }
      );
      expect(
        aliasResult.messages.some(
          (msg) => msg.ruleId === "no-restricted-imports" && msg.severity === 2
        ),
        `expected no-restricted-imports error for @/lib/dx in ${filePath}`
      ).toBe(true);

      const [relativeResult] = await eslint.lintText(
        'import { runDoctor } from "../lib/dx";\nexport const probe = runDoctor;\n',
        { filePath }
      );
      expect(
        relativeResult.messages.some(
          (msg) => msg.ruleId === "no-restricted-imports" && msg.severity === 2
        ),
        `expected no-restricted-imports error for relative lib/dx import in ${filePath}`
      ).toBe(true);
    }

    const [allowedScriptResult] = await eslint.lintText(
      'import { runDoctor } from "@/lib/dx";\nexport const probe = runDoctor;\n',
      { filePath: path.join(workspaceRoot, "scripts/dx-import-probe.ts") }
    );
    expect(
      allowedScriptResult.messages.some(
        (msg) => msg.ruleId === "no-restricted-imports"
      )
    ).toBe(false);
  });

  describe("validateOpenApiDocumentIntegrity", () => {
    it("shares the exact canonical functions across openapi-integrity, doctor, and generate-openapi", () => {
      expect(validateOpenApi31Spec).toBe(validateOpenApiDocumentIntegrity);
      expect(doctorValidateOpenApiDocumentIntegrity).toBe(
        validateOpenApiDocumentIntegrity
      );
      expect(routeFileToOpenApiPath).toBe(appRouteFileToOpenApiPath);
    });

    it("normalizes app route files into OpenAPI path templates", () => {
      const appDir = path.join(workspaceRoot, "app");
      expect(
        appRouteFileToOpenApiPath(appDir, path.join(appDir, "route.ts"))
      ).toBe("/");
      expect(
        appRouteFileToOpenApiPath(
          appDir,
          path.join(appDir, "api", "admin", "blog", "[id]", "route.ts")
        )
      ).toBe("/api/admin/blog/{id}");
    });

    it("reports version mismatches, nullable keywords, reserved headers, broken $ref pointers, and orphaned schemas", () => {
      const errors = validateOpenApiDocumentIntegrity({
        openapi: "3.0.3",
        paths: {
          "/api/example": {
            get: {
              parameters: [
                {
                  name: "Authorization",
                  in: "header",
                  schema: { type: "string" },
                },
                {
                  name: "Content-Type",
                  in: "header",
                  schema: { type: "string" },
                },
                {
                  name: "Accept",
                  in: "header",
                  schema: { type: "string" },
                },
              ],
              responses: {
                200: {
                  description: "OK",
                  content: {
                    "application/json": {
                      schema: {
                        type: "object",
                        nullable: true,
                        properties: {
                          ok: { $ref: "#/components/schemas/UsedSchema" },
                          broken: {
                            $ref: "#/components/schemas/MissingSchema",
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        components: {
          schemas: {
            UsedSchema: { type: "string" },
            OrphanedSchema: { type: "object" },
          },
        },
      });

      expect(errors).toEqual([
        "openapi.json declares version '3.0.3'; expected '3.1.0'",
        "Reserved OpenAPI header parameter 'Authorization' at $.paths./api/example.get.parameters[0]",
        "Reserved OpenAPI header parameter 'Content-Type' at $.paths./api/example.get.parameters[1]",
        "Reserved OpenAPI header parameter 'Accept' at $.paths./api/example.get.parameters[2]",
        "OpenAPI 3.0 'nullable' keyword at $.paths./api/example.get.responses.200.content.application/json.schema; use Draft 2020-12 'null' types",
        "Unresolved $ref pointer '#/components/schemas/MissingSchema' at $.paths./api/example.get.responses.200.content.application/json.schema.properties.broken",
        "Orphaned component schema '#/components/schemas/OrphanedSchema' has zero $ref references",
      ]);
    });
  });
});
