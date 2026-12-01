import fs from "node:fs";
import path from "node:path";
import Ajv from "ajv";
import Ajv2020 from "ajv/dist/2020";
import { GENERATED_FILE_REGISTRY } from "../generated-artifacts";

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

const CANONICAL_SCHEMA_ORIGIN = "https://deruiter.dev";
const UNIVERSAL_CRF_SCHEMA_ID =
  "https://deruiter.dev/schemas/crf/v1/universal-crf.schema.json";

function collectFiles(
  dir: string,
  predicate: (name: string) => boolean
): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  const entries = fs
    .readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name === ".next") continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(fullPath, predicate));
    } else if (predicate(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

/** Converts an `app/**` route file path into its OpenAPI path template. */
export function appRouteFileToOpenApiPath(
  appDir: string,
  file: string
): string {
  const rel = path
    .relative(appDir, path.dirname(file))
    .replace(/\\/g, "/")
    .replace(/\[([^\]/]+)\]/g, "{$1}");
  return rel === "" ? "/" : `/${rel}`;
}

/**
 * Validates OpenAPI 3.1.0 document integrity:
 * checks `"openapi": "3.1.0"`, rejects OpenAPI 3.0 `nullable` properties and
 * reserved `in: "header"` parameters, resolves 100% of `#/...` `$ref` links,
 * and ensures zero orphaned schemas exist in `components.schemas`.
 */
export function validateOpenApiDocumentIntegrity(
  spec: Record<string, unknown>
): string[] {
  const errors: string[] = [];
  if (spec.openapi !== "3.1.0") {
    errors.push(
      `openapi.json declares version '${String(spec.openapi)}'; expected '3.1.0'`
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
        `OpenAPI 3.0 'nullable' keyword at ${trail}; use Draft 2020-12 'null' types`
      );
    }

    if (
      record.in === "header" &&
      typeof record.name === "string" &&
      RESERVED_OPENAPI_HEADERS.has(record.name.toLowerCase())
    ) {
      errors.push(
        `Reserved OpenAPI header parameter '${record.name}' at ${trail}`
      );
    }

    if (typeof record.$ref === "string") {
      const ref = record.$ref;
      if (ref.startsWith("#/")) {
        if (resolvePointer(ref) === undefined) {
          errors.push(`Unresolved $ref pointer '${ref}' at ${trail}`);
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
  for (const schemaName of Object.keys(components?.schemas ?? {})) {
    if (!referencedSchemas.has(schemaName)) {
      errors.push(
        `Orphaned component schema '#/components/schemas/${schemaName}' has zero $ref references`
      );
    }
  }

  return errors;
}

/**
 * Checks every `app/**\/route.ts` file against `openapi.json` paths and verifies
 * co-located OpenAPI contract metadata (`openApi:` or `withOpenApiContract`).
 */
export function findRouteOpenApiMetadataIssues(
  root: string,
  parsedSpec: { paths?: Record<string, unknown> }
): {
  missingRoutes: string[];
  metadataErrors: string[];
} {
  const appDir = path.join(root, "app");
  const routeFiles = collectFiles(appDir, (name) =>
    /^route\.(ts|js)$/.test(name)
  );
  const documentedPaths = parsedSpec.paths ?? {};

  const missingRoutes: string[] = [];
  const metadataErrors: string[] = [];
  const methodsPattern = HTTP_METHODS.join("|");

  for (const file of routeFiles) {
    const routePath = appRouteFileToOpenApiPath(appDir, file);
    if (!(routePath in documentedPaths)) {
      missingRoutes.push(routePath);
      continue;
    }

    const source = fs.readFileSync(file, "utf8");
    const relFile = path.relative(root, file).replace(/\\/g, "/");
    const pathItem = (documentedPaths[routePath] ?? {}) as Record<
      string,
      unknown
    >;

    const plainFnRegex = new RegExp(
      `export\\s+(?:async\\s+)?function\\s+(${methodsPattern})\\b`,
      "g"
    );
    for (const match of source.matchAll(plainFnRegex)) {
      metadataErrors.push(
        `${relFile}: ${match[1]} is a plain function without createApiHandler/withOpenApiContract metadata`
      );
    }

    const constRegex = new RegExp(
      `export\\s+const\\s+(${methodsPattern})\\s*=\\s*([A-Za-z0-9_]+)`,
      "g"
    );
    let exportedCount = 0;
    for (const match of source.matchAll(constRegex)) {
      exportedCount += 1;
      const method = match[1];
      const wrapperName = match[2];
      if (
        wrapperName !== "createApiHandler" &&
        wrapperName !== "withApiWrapper" &&
        wrapperName !== "withOpenApiContract"
      ) {
        metadataErrors.push(
          `${relFile}: ${method} uses '${wrapperName}' instead of createApiHandler or withOpenApiContract`
        );
        continue;
      }

      if (
        (wrapperName === "createApiHandler" ||
          wrapperName === "withApiWrapper") &&
        !/\bopenApi\s*:/.test(source)
      ) {
        metadataErrors.push(
          `${relFile}: ${method} is missing co-located openApi contract metadata`
        );
      }

      if (!(method.toLowerCase() in pathItem)) {
        metadataErrors.push(
          `${relFile}: exported ${method} operation is missing from openapi.json path '${routePath}'`
        );
      }
    }

    if (exportedCount === 0 && !plainFnRegex.test(source)) {
      metadataErrors.push(`${relFile}: exports no HTTP method handlers`);
    }
  }

  return { missingRoutes, metadataErrors };
}

/**
 * Verifies every repository JSON Schema declaring a canonical `https://deruiter.dev/...`
 * `$id` URL is served by a matching `export const dynamic = "force-static"` route
 * with a zero-argument `GET` handler.
 */
export function checkRepositorySchemaIdRoutes(root: string): string[] {
  const errors: string[] = [];
  const schemaFiles = [
    ...collectFiles(path.join(root, "config"), (n) =>
      n.endsWith(".schema.json")
    ),
    ...collectFiles(path.join(root, "lib"), (n) => n.endsWith(".schema.json")),
  ];

  const expectedSchemas: Array<{ sourceLabel: string; idUrl: string }> = [];
  for (const file of schemaFiles) {
    const rel = path.relative(root, file).replace(/\\/g, "/");
    try {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as {
        $id?: unknown;
      };
      if (
        typeof parsed.$id === "string" &&
        parsed.$id.startsWith(`${CANONICAL_SCHEMA_ORIGIN}/`)
      ) {
        expectedSchemas.push({ sourceLabel: rel, idUrl: parsed.$id });
      } else {
        errors.push(
          `${rel}: missing canonical '${CANONICAL_SCHEMA_ORIGIN}/...' $id URI`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`${rel}: invalid JSON Schema file (${msg})`);
    }
  }

  if (fs.existsSync(path.join(root, "lib", "crf"))) {
    expectedSchemas.push({
      sourceLabel: "lib/crf (Universal CRF protocol schema)",
      idUrl: UNIVERSAL_CRF_SCHEMA_ID,
    });
  }

  for (const { sourceLabel, idUrl } of expectedSchemas) {
    let pathname: string;
    try {
      pathname = new URL(idUrl).pathname;
    } catch {
      errors.push(`${sourceLabel}: invalid $id URL '${idUrl}'`);
      continue;
    }

    const routeFile = path.join(
      root,
      "app",
      pathname.replace(/^\//, ""),
      "route.ts"
    );
    const relRoute = path.relative(root, routeFile).replace(/\\/g, "/");
    if (!fs.existsSync(routeFile)) {
      errors.push(
        `${sourceLabel} ($id '${idUrl}') has no matching route handler at ${relRoute}`
      );
      continue;
    }

    const routeSource = fs.readFileSync(routeFile, "utf8");
    if (
      !/export\s+const\s+dynamic\s*=\s*["']force-static["']/.test(routeSource)
    ) {
      errors.push(
        `${relRoute}: schema route for '${idUrl}' must declare export const dynamic = "force-static"`
      );
    }

    const hasZeroArgGet =
      /withOpenApiContract\(\s*(?:async\s*)?\(\s*\)\s*=>/.test(routeSource) ||
      /export\s+(?:async\s+)?function\s+GET\s*\(\s*\)/.test(routeSource);
    if (!hasZeroArgGet) {
      errors.push(
        `${relRoute}: schema route for '${idUrl}' must use a zero-argument GET() handler`
      );
    }
  }

  return errors;
}

/**
 * Validates authored `config/*.json` policies against their sibling
 * `config/*.schema.json` contract using Ajv (Draft-07 and Draft 2020-12).
 */
export function checkConfigPoliciesWithAjv(root: string): string[] {
  const configDir = path.join(root, "config");
  if (!fs.existsSync(configDir)) return [];
  const driftCheckedArtifacts = new Set(
    GENERATED_FILE_REGISTRY.filter(({ driftGroup }) => driftGroup).map(
      ({ path: artifactPath }) => artifactPath
    )
  );

  const policyFiles = fs
    .readdirSync(configDir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        entry.name.endsWith(".json") &&
        !entry.name.endsWith(".schema.json") &&
        !driftCheckedArtifacts.has(`config/${entry.name}`)
    )
    .map((entry) => path.join(configDir, entry.name))
    .sort();

  const errors: string[] = [];
  const ajvDraft07 = new Ajv({ allErrors: true, strict: false });
  const ajvDraft2020 = new Ajv2020({ allErrors: true, strict: false });

  for (const policyFile of policyFiles) {
    const relPolicy = path.relative(root, policyFile).replace(/\\/g, "/");
    const schemaFile = policyFile.replace(/\.json$/, ".schema.json");
    const relSchema = path.relative(root, schemaFile).replace(/\\/g, "/");

    if (!fs.existsSync(schemaFile)) {
      errors.push(
        `${relPolicy}: missing companion JSON Schema at ${relSchema}`
      );
      continue;
    }

    let schemaObj: Record<string, unknown>;
    let policyData: unknown;
    try {
      schemaObj = JSON.parse(fs.readFileSync(schemaFile, "utf8")) as Record<
        string,
        unknown
      >;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`${relSchema}: invalid JSON (${msg})`);
      continue;
    }

    try {
      policyData = JSON.parse(fs.readFileSync(policyFile, "utf8"));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`${relPolicy}: invalid JSON (${msg})`);
      continue;
    }

    const dialect =
      typeof schemaObj.$schema === "string" ? schemaObj.$schema : "";
    const validator = dialect.includes("2020-12") ? ajvDraft2020 : ajvDraft07;
    const validate = validator.compile(schemaObj);
    const valid = validate(policyData);
    if (!valid) {
      for (const issue of validate.errors ?? []) {
        const loc = issue.instancePath || "/";
        errors.push(
          `${relPolicy} failed ${relSchema} at '${loc}': ${issue.message ?? "invalid value"}`
        );
      }
    }
  }

  return errors;
}

/** Combined JSON Schema `$id` route parity and Ajv policy validation check. */
export function checkJsonSchemaIdsAndPolicies(root: string): {
  schemaIdErrors: string[];
  policyValidationErrors: string[];
} {
  return {
    schemaIdErrors: checkRepositorySchemaIdRoutes(root),
    policyValidationErrors: checkConfigPoliciesWithAjv(root),
  };
}
