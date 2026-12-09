import path from "node:path";

/** Supported HTTP method export names for Next.js route handlers. */
export const HTTP_METHODS = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
] as const;

/** Lowercased HTTP header names forbidden as OpenAPI `in: "header"` parameters. */
export const RESERVED_OPENAPI_HEADERS = new Set([
  "accept",
  "content-type",
  "authorization",
]);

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
