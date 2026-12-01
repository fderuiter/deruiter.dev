import * as fs from "fs";
import * as path from "path";
import type { z } from "zod";
import { extractZodQueryParameters, zodToOpenApi } from "../lib/zod-to-openapi";
import {
  isOpenApiContractInspection,
  setOpenApiContractInspection,
  type ApiAuthRequirement,
  type OpenApiMediaTypeContract,
  type OpenApiOperationContract,
  type OpenApiSchemaSource,
} from "../lib/route-wrapper";

const REPO_ROOT = path.resolve(__dirname, "..");

const HTTP_METHODS = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
] as const;

const RESERVED_OPENAPI_HEADERS = new Set([
  "accept",
  "content-type",
  "authorization",
]);

const EAGER_VITE_ROUTE_MODULES: Record<string, Record<string, unknown>> | null =
  "glob" in import.meta && typeof import.meta.glob === "function"
    ? import.meta.glob<Record<string, unknown>>("../app/**/route.{ts,js}", {
        eager: true,
      })
    : null;

interface AnnotatedRouteHandler {
  auth?: ApiAuthRequirement;
  openApi?: OpenApiOperationContract;
  inputSchema?: z.ZodType;
  inputType?: "body" | "query";
}

export interface OpenApiDocument {
  openapi: "3.1.0";
  jsonSchemaDialect: string;
  info: {
    title: string;
    description: string;
    version: string;
  };
  paths: Record<string, Record<string, Record<string, unknown>>>;
  components: {
    securitySchemes: Record<string, Record<string, unknown>>;
    schemas: Record<string, Record<string, unknown>>;
  };
}

function findRouteFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  const list = fs
    .readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of list) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...findRouteFiles(fullPath));
    } else if (/^route\.(ts|js)$/.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

export function routeFileToOpenApiPath(appDir: string, file: string): string {
  const rel = path
    .relative(appDir, path.dirname(file))
    .replace(/\\/g, "/")
    .replace(/\[([^\]/]+)\]/g, "{$1}");
  return rel === "" ? "/" : `/${rel}`;
}

export function getExpectedRoutes(workspaceRoot: string): string[] {
  const appDir = path.join(workspaceRoot, "app");
  return findRouteFiles(appDir)
    .map((file) => routeFileToOpenApiPath(appDir, file))
    .sort((a, b) => a.localeCompare(b));
}

export function getExpectedApiRoutes(workspaceRoot: string): string[] {
  const apiDir = path.join(workspaceRoot, "app", "api");
  const appDir = path.join(workspaceRoot, "app");
  return findRouteFiles(apiDir)
    .map((file) => routeFileToOpenApiPath(appDir, file))
    .sort((a, b) => a.localeCompare(b));
}

function loadRouteModule(
  workspaceRoot: string,
  file: string
): Record<string, unknown> | null {
  if (EAGER_VITE_ROUTE_MODULES && path.resolve(workspaceRoot) === REPO_ROOT) {
    const relFromScripts = `../${path
      .relative(REPO_ROOT, file)
      .replace(/\\/g, "/")}`;
    const hit = EAGER_VITE_ROUTE_MODULES[relFromScripts];
    if (hit) return hit;
  }

  const prevInspection = isOpenApiContractInspection();
  setOpenApiContractInspection(true);
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require(file) as Record<string, unknown>;
  } catch {
    return null;
  } finally {
    setOpenApiContractInspection(prevInspection);
  }
}

function isZodSchema(value: unknown): value is z.ZodType {
  return (
    typeof value === "object" &&
    value !== null &&
    "safeParse" in value &&
    typeof (value as { safeParse?: unknown }).safeParse === "function"
  );
}

function resolveSchemaSource(
  source: OpenApiSchemaSource,
  componentSchemas: Map<string, Record<string, unknown>>
): Record<string, unknown> {
  if (isZodSchema(source)) {
    return zodToOpenApi(source);
  }
  if ("ref" in source) {
    if (!componentSchemas.has(source.ref)) {
      componentSchemas.set(source.ref, zodToOpenApi(source.schema));
    }
    return { $ref: `#/components/schemas/${source.ref}` };
  }
  if ("arrayOfRef" in source) {
    if (!componentSchemas.has(source.arrayOfRef)) {
      componentSchemas.set(source.arrayOfRef, zodToOpenApi(source.schema));
    }
    return {
      type: "array",
      items: { $ref: `#/components/schemas/${source.arrayOfRef}` },
    };
  }
  return { ...source.jsonSchema };
}

function resolveMediaContent(
  content: Readonly<Record<string, OpenApiMediaTypeContract>>,
  componentSchemas: Map<string, Record<string, unknown>>
): Record<string, { schema: Record<string, unknown> }> {
  const resolved: Record<string, { schema: Record<string, unknown> }> = {};
  for (const [mediaType, media] of Object.entries(content)) {
    resolved[mediaType] = {
      schema: resolveSchemaSource(media.schema, componentSchemas),
    };
  }
  return resolved;
}

function securityForAuth(
  auth: ApiAuthRequirement | undefined
): Array<Record<string, string[]>> | undefined {
  if (auth === "clerk_admin") return [{ ClerkAuth: [] }];
  if (auth === "cron_secret") return [{ CronSecretAuth: [] }];
  return undefined;
}

function buildOperationObject(
  routePath: string,
  method: string,
  handler: AnnotatedRouteHandler,
  componentSchemas: Map<string, Record<string, unknown>>,
  contractErrors: string[]
): Record<string, unknown> | null {
  const contract = handler.openApi;
  if (!contract) {
    contractErrors.push(
      `Route ${routePath} [${method}] is missing co-located openApi contract metadata`
    );
    return null;
  }

  const parameters: Array<Record<string, unknown>> = [];

  for (const match of routePath.matchAll(/\{([^}]+)\}/g)) {
    const paramName = match[1];
    const configured = contract.pathParams?.[paramName];
    parameters.push({
      name: paramName,
      in: "path",
      required: true,
      ...(configured?.description
        ? { description: configured.description }
        : {}),
      schema: configured
        ? resolveSchemaSource(configured.schema, componentSchemas)
        : { type: "string", minLength: 1 },
    });
  }

  const queryParamByName = new Map<string, Record<string, unknown>>();
  if (
    handler.inputSchema &&
    (handler.inputType === "query" || method === "GET")
  ) {
    for (const extracted of extractZodQueryParameters(handler.inputSchema)) {
      queryParamByName.set(extracted.name, {
        name: extracted.name,
        in: "query",
        required: extracted.required,
        ...(extracted.description
          ? { description: extracted.description }
          : {}),
        schema: extracted.schema,
      });
    }
  }

  if (contract.queryParams) {
    for (const [paramName, param] of Object.entries(contract.queryParams)) {
      queryParamByName.set(paramName, {
        name: paramName,
        in: "query",
        required: param.required ?? false,
        ...(param.description ? { description: param.description } : {}),
        schema: resolveSchemaSource(param.schema, componentSchemas),
      });
    }
  }
  parameters.push(...queryParamByName.values());

  if (contract.headers) {
    for (const [headerName, header] of Object.entries(contract.headers)) {
      if (RESERVED_OPENAPI_HEADERS.has(headerName.toLowerCase())) {
        contractErrors.push(
          `Route ${routePath} [${method}] declares reserved OpenAPI header parameter '${headerName}'`
        );
        continue;
      }
      parameters.push({
        name: headerName,
        in: "header",
        required: header.required ?? false,
        ...(header.description ? { description: header.description } : {}),
        schema: resolveSchemaSource(header.schema, componentSchemas),
      });
    }
  }

  let requestBody: Record<string, unknown> | undefined;
  const bodyContract = contract.requestBody;
  if (bodyContract?.content) {
    requestBody = {
      required: bodyContract.required ?? true,
      ...(bodyContract.description
        ? { description: bodyContract.description }
        : {}),
      content: resolveMediaContent(bodyContract.content, componentSchemas),
    };
  } else if (bodyContract?.schema) {
    requestBody = {
      required: bodyContract.required ?? true,
      ...(bodyContract.description
        ? { description: bodyContract.description }
        : {}),
      content: {
        "application/json": {
          schema: resolveSchemaSource(bodyContract.schema, componentSchemas),
        },
      },
    };
  } else if (bodyContract?.schemaRef && handler.inputSchema) {
    if (!componentSchemas.has(bodyContract.schemaRef)) {
      componentSchemas.set(
        bodyContract.schemaRef,
        zodToOpenApi(handler.inputSchema)
      );
    }
    requestBody = {
      required: bodyContract.required ?? true,
      ...(bodyContract.description
        ? { description: bodyContract.description }
        : {}),
      content: {
        "application/json": {
          schema: {
            $ref: `#/components/schemas/${bodyContract.schemaRef}`,
          },
        },
      },
    };
  } else if (
    handler.inputSchema &&
    handler.inputType !== "query" &&
    method !== "GET"
  ) {
    requestBody = {
      required: bodyContract?.required ?? true,
      ...(bodyContract?.description
        ? { description: bodyContract.description }
        : {}),
      content: {
        "application/json": {
          schema: zodToOpenApi(handler.inputSchema),
        },
      },
    };
  }

  const responses: Record<string, Record<string, unknown>> = {};
  const sortedResponses = Object.entries(contract.responses).sort(([a], [b]) =>
    a.localeCompare(b, undefined, { numeric: true })
  );
  for (const [statusCode, resp] of sortedResponses) {
    if (resp.content) {
      responses[statusCode] = {
        description: resp.description,
        content: resolveMediaContent(resp.content, componentSchemas),
      };
    } else if (resp.schema) {
      responses[statusCode] = {
        description: resp.description,
        content: {
          "application/json": {
            schema: resolveSchemaSource(resp.schema, componentSchemas),
          },
        },
      };
    } else {
      responses[statusCode] = {
        description: resp.description,
      };
    }
  }

  const security = securityForAuth(handler.auth);

  return {
    summary: contract.summary,
    ...(contract.description ? { description: contract.description } : {}),
    ...(contract.tags && contract.tags.length > 0
      ? { tags: [...contract.tags] }
      : {}),
    ...(contract.operationId ? { operationId: contract.operationId } : {}),
    ...(security ? { security } : {}),
    ...(parameters.length > 0 ? { parameters } : {}),
    ...(requestBody ? { requestBody } : {}),
    responses,
  };
}

export function buildOpenApiSpec(workspaceRoot: string = REPO_ROOT): {
  spec: OpenApiDocument;
  contractErrors: string[];
} {
  const appDir = path.join(workspaceRoot, "app");
  const routeFiles = findRouteFiles(appDir);
  const componentSchemas = new Map<string, Record<string, unknown>>();
  const contractErrors: string[] = [];
  const entries: Array<[string, Record<string, Record<string, unknown>>]> = [];

  for (const file of routeFiles) {
    const routePath = routeFileToOpenApiPath(appDir, file);
    const routeModule = loadRouteModule(workspaceRoot, file);
    if (!routeModule) {
      contractErrors.push(
        `Failed to load route module ${path.relative(workspaceRoot, file)}`
      );
      continue;
    }

    const pathItem: Record<string, Record<string, unknown>> = {};
    for (const method of HTTP_METHODS) {
      const exported = routeModule[method];
      if (typeof exported !== "function") continue;
      const operation = buildOperationObject(
        routePath,
        method,
        exported as unknown as AnnotatedRouteHandler,
        componentSchemas,
        contractErrors
      );
      if (operation) {
        pathItem[method.toLowerCase()] = operation;
      }
    }

    if (Object.keys(pathItem).length > 0) {
      entries.push([routePath, pathItem]);
    } else {
      contractErrors.push(
        `Route ${routePath} exports no documented HTTP method handlers`
      );
    }
  }

  entries.sort(([a], [b]) => a.localeCompare(b));
  const paths: Record<string, Record<string, Record<string, unknown>>> = {};
  for (const [routePath, pathItem] of entries) {
    paths[routePath] = pathItem;
  }

  const schemas: Record<string, Record<string, unknown>> = {};
  for (const [name, schema] of [...componentSchemas.entries()].sort(
    ([a], [b]) => a.localeCompare(b)
  )) {
    schemas[name] = schema;
  }

  return {
    spec: {
      openapi: "3.1.0",
      jsonSchemaDialect: "https://json-schema.org/draft/2020-12/schema",
      info: {
        title: "Portfolio Service API",
        description:
          "Declarative Zod Validated & Programmatically Generated API Spec",
        version: "1.0.0",
      },
      paths,
      components: {
        securitySchemes: {
          ClerkAuth: {
            type: "http",
            scheme: "bearer",
            bearerFormat: "JWT",
            description: "Clerk session token or administrative JWT",
          },
          CronSecretAuth: {
            type: "http",
            scheme: "bearer",
            bearerFormat: "Secret",
            description: "Cron secret bearer authorization header",
          },
        },
        schemas,
      },
    },
    contractErrors,
  };
}

export const openApiSpec: OpenApiDocument = buildOpenApiSpec(REPO_ROOT).spec;

function getRouteFileAuthMetadata(
  workspaceRoot: string,
  file: string
): Record<string, ApiAuthRequirement> {
  const result: Record<string, ApiAuthRequirement> = {};
  const routeModule = loadRouteModule(workspaceRoot, file);
  const content = fs.readFileSync(file, "utf8");

  for (const method of HTTP_METHODS) {
    const handler = routeModule ? routeModule[method] : null;
    if (handler && typeof handler === "function") {
      const fn = handler as unknown as { auth?: ApiAuthRequirement };
      result[method.toLowerCase()] = fn.auth || "public";
      continue;
    }

    const methodRegex = new RegExp(
      `export\\s+(const|async\\s+function)\\s+${method}\\b([\\s\\S]*?)(?=(export\\s+|$))`
    );
    const match = methodRegex.exec(content);
    if (match) {
      const block = match[0];
      const authMatch =
        /auth\s*:\s*["'](clerk_admin|cron_secret|public)["']/.exec(block);
      result[method.toLowerCase()] = authMatch
        ? (authMatch[1] as ApiAuthRequirement)
        : "public";
    }
  }

  return result;
}

export function checkRouteSecurityDrift(
  workspaceRoot: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  spec: any
): string[] {
  const mismatches: string[] = [];
  const appDir = path.join(workspaceRoot, "app");
  const routeFiles = findRouteFiles(appDir);

  const schemes = spec.components?.securitySchemes;
  if (!schemes?.ClerkAuth) {
    mismatches.push(
      "Missing components.securitySchemes.ClerkAuth definition in OpenAPI spec"
    );
  }
  if (!schemes?.CronSecretAuth) {
    mismatches.push(
      "Missing components.securitySchemes.CronSecretAuth definition in OpenAPI spec"
    );
  }

  for (const file of routeFiles) {
    const routePath = routeFileToOpenApiPath(appDir, file);
    const methodAuthMap = getRouteFileAuthMetadata(workspaceRoot, file);

    for (const [method, auth] of Object.entries(methodAuthMap)) {
      const expectedSecurity = securityForAuth(auth);
      const pathItem = spec.paths?.[routePath];
      if (!pathItem) {
        mismatches.push(
          `Route ${routePath} is defined on disk but missing from openapi.json paths`
        );
        continue;
      }

      const operation = pathItem[method];
      if (!operation) {
        mismatches.push(
          `Route ${routePath} [${method.toUpperCase()}] is exported on disk but missing from openapi.json operation spec`
        );
        continue;
      }

      const actualSecurity = operation.security;
      if (JSON.stringify(actualSecurity) !== JSON.stringify(expectedSecurity)) {
        mismatches.push(
          `Route ${routePath} [${method.toUpperCase()}] handler auth is '${auth}', but OpenAPI spec security is ${JSON.stringify(
            actualSecurity
          )}`
        );
      }
    }
  }

  return mismatches;
}

/**
 * Validates OpenAPI 3.1.0 structural invariants on a parsed specification:
 * - Declares `"openapi": "3.1.0"`
 * - Contains zero OpenAPI 3.0 `nullable` properties
 * - Contains zero reserved `in: "header"` parameters (`Accept`, `Content-Type`, `Authorization`)
 * - Resolves 100% of JSON Pointer `$ref` links
 * - Leaves 0 orphaned schemas in `components.schemas`
 */
export function validateOpenApi31Spec(spec: Record<string, unknown>): string[] {
  const errors: string[] = [];
  if (spec.openapi !== "3.1.0") {
    errors.push(
      `Expected openapi version '3.1.0', received '${String(spec.openapi)}'`
    );
  }

  const referencedSchemas = new Set<string>();

  function resolvePointer(pointer: string): unknown {
    if (!pointer.startsWith("#/")) return undefined;
    const segments = pointer
      .slice(2)
      .split("/")
      .map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"));
    let current: unknown = spec;
    for (const seg of segments) {
      if (
        current === null ||
        typeof current !== "object" ||
        !(seg in current)
      ) {
        return undefined;
      }
      current = (current as Record<string, unknown>)[seg];
    }
    return current;
  }

  function visit(node: unknown, trail: string): void {
    if (node === null || typeof node !== "object") return;
    if (Array.isArray(node)) {
      node.forEach((item, index) => visit(item, `${trail}[${index}]`));
      return;
    }

    const record = node as Record<string, unknown>;
    if ("nullable" in record) {
      errors.push(
        `OpenAPI 3.0 'nullable' keyword found at ${trail} (use Draft 2020-12 'null' types instead)`
      );
    }

    if (
      record.in === "header" &&
      typeof record.name === "string" &&
      RESERVED_OPENAPI_HEADERS.has(record.name.toLowerCase())
    ) {
      errors.push(
        `Reserved OpenAPI header parameter '${record.name}' declared at ${trail}`
      );
    }

    if (typeof record.$ref === "string") {
      const ref = record.$ref;
      if (ref.startsWith("#/")) {
        if (resolvePointer(ref) === undefined) {
          errors.push(`Broken $ref pointer '${ref}' at ${trail}`);
        }
        const match = /^#\/components\/schemas\/([^/]+)$/.exec(ref);
        if (match) {
          referencedSchemas.add(
            match[1].replace(/~1/g, "/").replace(/~0/g, "~")
          );
        }
      }
    }

    for (const [key, value] of Object.entries(record)) {
      visit(value, `${trail}.${key}`);
    }
  }

  visit(spec, "$");

  const components = spec.components as
    { schemas?: Record<string, unknown> } | undefined;
  const declaredSchemas = Object.keys(components?.schemas ?? {});
  for (const schemaName of declaredSchemas) {
    if (!referencedSchemas.has(schemaName)) {
      errors.push(
        `Orphaned schema '#/components/schemas/${schemaName}' is never referenced`
      );
    }
  }

  return errors;
}

export function generateOpenApi(workspaceRoot: string = REPO_ROOT): {
  generatedJson: string;
  missingRoutes: string[];
  securityMismatches: string[];
  contractErrors: string[];
  specErrors: string[];
  hasDrift: boolean;
} {
  const specFilePath = path.join(workspaceRoot, "openapi.json");
  const { spec, contractErrors } =
    path.resolve(workspaceRoot) === REPO_ROOT
      ? buildOpenApiSpec(REPO_ROOT)
      : buildOpenApiSpec(workspaceRoot);

  const expectedRoutes = getExpectedRoutes(workspaceRoot);
  const documentedRoutes = Object.keys(spec.paths);
  const missingRoutes = expectedRoutes.filter(
    (r) => !documentedRoutes.includes(r)
  );

  const securityMismatches = checkRouteSecurityDrift(workspaceRoot, spec);
  const specErrors = validateOpenApi31Spec(
    spec as unknown as Record<string, unknown>
  );
  const generatedJson = JSON.stringify(spec, null, 2);

  let existingJson = "";
  let diskSpecErrors: string[] = [];
  if (fs.existsSync(specFilePath)) {
    existingJson = fs.readFileSync(specFilePath, "utf8");
    try {
      diskSpecErrors = validateOpenApi31Spec(
        JSON.parse(existingJson) as Record<string, unknown>
      );
    } catch {
      diskSpecErrors = ["openapi.json on disk is not valid JSON"];
    }
  }

  const combinedSpecErrors = Array.from(
    new Set([...specErrors, ...diskSpecErrors])
  );

  const hasDrift =
    existingJson !== generatedJson ||
    missingRoutes.length > 0 ||
    securityMismatches.length > 0 ||
    contractErrors.length > 0 ||
    combinedSpecErrors.length > 0;

  return {
    generatedJson,
    missingRoutes,
    securityMismatches,
    contractErrors,
    specErrors: combinedSpecErrors,
    hasDrift,
  };
}

function main() {
  const root = REPO_ROOT;
  const {
    generatedJson,
    missingRoutes,
    securityMismatches,
    contractErrors,
    specErrors,
  } = generateOpenApi(root);
  const specFilePath = path.join(root, "openapi.json");

  if (contractErrors.length > 0) {
    console.error(
      "❌ [OPENAPI ERROR] Route contract metadata errors detected:"
    );
    for (const err of contractErrors) {
      console.error(`  • ${err}`);
    }
    process.exit(1);
  }

  if (missingRoutes.length > 0) {
    console.error(
      "❌ [OPENAPI ERROR] The following app routes are not documented in OpenAPI spec:"
    );
    for (const r of missingRoutes) {
      console.error(`  • ${r}`);
    }
    process.exit(1);
  }

  if (securityMismatches.length > 0) {
    console.error(
      "❌ [OPENAPI ERROR] Security scheme or route operation security mismatches detected:"
    );
    for (const m of securityMismatches) {
      console.error(`  • ${m}`);
    }
    process.exit(1);
  }

  // Validate freshly generated spec before writing
  const generatedSpecErrors = validateOpenApi31Spec(
    JSON.parse(generatedJson) as Record<string, unknown>
  );
  if (generatedSpecErrors.length > 0) {
    console.error(
      "❌ [OPENAPI ERROR] Generated OpenAPI 3.1.0 specification failed validation:"
    );
    for (const err of generatedSpecErrors) {
      console.error(`  • ${err}`);
    }
    process.exit(1);
  }

  const existingJson = fs.existsSync(specFilePath)
    ? fs.readFileSync(specFilePath, "utf8")
    : "";
  const isOutOfSync = existingJson !== generatedJson || specErrors.length > 0;

  const isCI =
    process.env.CI === "true" || process.env.GITHUB_ACTIONS === "true";

  if (isOutOfSync) {
    if (isCI) {
      console.error(
        "❌ ERROR: The API schemas or security contracts have been modified, but openapi.json is not updated!"
      );
      console.error(
        "Please run the generation script locally ('npx tsx scripts/generate-openapi.ts') and commit the updated 'openapi.json' file."
      );
      process.exit(1);
    } else {
      fs.writeFileSync(specFilePath, generatedJson, "utf8");
      console.log("✅ Successfully updated openapi.json in the repository.");
    }
  } else {
    console.log(
      "✅ openapi.json is fully up-to-date with current schemas and all 24 HTTP routes are covered."
    );
  }
}

if (typeof process.env.VITEST === "undefined" && require.main === module) {
  main();
}
