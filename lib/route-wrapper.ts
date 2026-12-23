import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { applySecurityHeaders } from "@/lib/security-headers";
import { logger } from "@/lib/logger";
import { isCurrentUserAdmin } from "@/lib/auth/admin";
import { validateSyncRequest } from "@/lib/security";
import { getConnectionHashFromRequest } from "@/lib/privacy";
import { checkDistributedRateLimit } from "@/lib/rate-limit";
import type { ServiceFailure } from "@/lib/services/service-result";

export type ApiAuthRequirement = "clerk_admin" | "cron_secret" | "public";

const OPENAPI_INSPECTION_KEY = Symbol.for("deruiter.openApiContractInspection");

/** Reports whether `scripts/generate-openapi.ts` is importing route modules strictly to inspect OpenAPI contracts. */
export function isOpenApiContractInspection(): boolean {
  return (
    (globalThis as Record<symbol, unknown>)[OPENAPI_INSPECTION_KEY] === true
  );
}

/** Toggles OpenAPI contract inspection mode while `scripts/generate-openapi.ts` loads route modules. */
export function setOpenApiContractInspection(enabled: boolean): void {
  if (enabled) {
    (globalThis as Record<symbol, unknown>)[OPENAPI_INSPECTION_KEY] = true;
  } else {
    delete (globalThis as Record<symbol, unknown>)[OPENAPI_INSPECTION_KEY];
  }
}

/**
 * Maps a typed domain error code from a `ServiceFailure` envelope to its
 * canonical HTTP status code so routes translate domain errors uniformly.
 */
export function mapServiceErrorToHttpStatus(
  code: string,
  fallbackStatus = 500
): number {
  const normalized = code.trim().toUpperCase();

  if (
    normalized === "NOT_FOUND" ||
    normalized.endsWith("_NOT_FOUND") ||
    normalized === "INVALID_TOKEN"
  ) {
    return 404;
  }

  if (normalized === "CONFLICT" || normalized.startsWith("DUPLICATE_")) {
    return 409;
  }

  if (normalized === "RATE_LIMITED" || normalized.startsWith("TOO_MANY_")) {
    return 429;
  }

  if (normalized === "UNAUTHORIZED" || normalized === "INVALID_SIGNATURE") {
    return 401;
  }

  if (normalized === "FORBIDDEN") {
    return 403;
  }

  if (normalized === "PAYLOAD_TOO_LARGE") {
    return 413;
  }

  if (normalized === "UNSUPPORTED_MEDIA_TYPE") {
    return 415;
  }

  if (
    normalized === "UNPROCESSABLE_ENTITY" ||
    normalized === "SCHEMA_VALIDATION_FAILED"
  ) {
    return 422;
  }

  if (
    normalized === "VALIDATION_ERROR" ||
    normalized === "BAD_REQUEST" ||
    normalized.startsWith("INVALID_") ||
    normalized.startsWith("EMPTY_") ||
    normalized.startsWith("MISSING_") ||
    normalized.startsWith("MALFORMED_")
  ) {
    return 400;
  }

  if (
    normalized === "STORAGE_UNAVAILABLE" ||
    normalized === "PERSISTENCE_FAILED" ||
    normalized === "QUEUE_LEASE_FAILED" ||
    normalized === "FLUSH_FAILED" ||
    normalized === "PROVIDER_UNAVAILABLE" ||
    normalized === "EMAIL_QUOTA_EXCEEDED" ||
    normalized.startsWith("STORAGE_") ||
    normalized.startsWith("DATABASE_") ||
    normalized.startsWith("REDIS_")
  ) {
    return 503;
  }

  return fallbackStatus;
}

/** Options controlling how a `ServiceFailure` is converted to an HTTP response. */
export interface ServiceFailureResponseOptions {
  fallbackStatus?: number;
  statusOverrides?: Readonly<Record<string, number>>;
  errorMessage?: string;
  details?: ApiValidationDetail[];
  extraBody?: Readonly<Record<string, unknown>>;
  logContext?: string;
  logMeta?: Record<string, unknown>;
  suppressErrorLog?: boolean;
}

/**
 * Translates a `ServiceFailure` envelope into a JSON `NextResponse` and
 * performs single-pass error logging for 5xx failures, forwarding raw `Error`
 * instances to `StructuredLogger` so Sentry retains multi-frame stack traces.
 */
export function serviceFailureResponse(
  failure: ServiceFailure<string>,
  options?: ServiceFailureResponseOptions
): NextResponse {
  const status =
    options?.statusOverrides?.[failure.error.code] ??
    mapServiceErrorToHttpStatus(
      failure.error.code,
      options?.fallbackStatus ?? 500
    );

  if (!options?.suppressErrorLog && status >= 500) {
    const rawCause =
      failure.error.details instanceof Error
        ? failure.error.details
        : new Error(failure.error.message);
    logger.error(
      options?.logContext ?? `API service failure (${failure.error.code}):`,
      rawCause,
      options?.logMeta
    );
  }

  return NextResponse.json(
    {
      error: options?.errorMessage ?? failure.error.message,
      ...(options?.details ? { details: options.details } : {}),
      ...(options?.extraBody ?? {}),
    },
    { status }
  );
}

/**
 * Schema source accepted in co-located OpenAPI operation contracts.
 *
 * Accepts an inline Zod schema, a named component reference built with
 * {@link openApiRef}, an array of a named component reference, or a raw JSON
 * Schema Draft 2020-12 object.
 */
export type OpenApiSchemaSource =
  | z.ZodType
  | { readonly ref: string; readonly schema: z.ZodType }
  | { readonly arrayOfRef: string; readonly schema: z.ZodType }
  | { readonly jsonSchema: Readonly<Record<string, unknown>> };

/**
 * Declares a named OpenAPI `components.schemas` reference backed by a canonical Zod schema.
 */
export function openApiRef(
  ref: string,
  schema: z.ZodType
): { readonly ref: string; readonly schema: z.ZodType } {
  return { ref, schema };
}

/** Co-located OpenAPI parameter contract for path, query, or non-reserved header inputs. */
export interface OpenApiParameterContract {
  description?: string;
  required?: boolean;
  schema: OpenApiSchemaSource;
}

/** Co-located OpenAPI media type payload contract. */
export interface OpenApiMediaTypeContract {
  schema: OpenApiSchemaSource;
}

/** Co-located OpenAPI request body contract. */
export interface OpenApiRequestBodyContract {
  description?: string;
  required?: boolean;
  /** Component schema name when deriving `application/json` from `options.schema`. */
  schemaRef?: string;
  /** Explicit schema for `application/json` payloads. */
  schema?: OpenApiSchemaSource;
  /** Explicit media-type map for non-JSON payloads such as `multipart/form-data`. */
  content?: Readonly<Record<string, OpenApiMediaTypeContract>>;
}

/** Co-located OpenAPI response contract for a single HTTP status code. */
export interface OpenApiResponseContract {
  description: string;
  /** Shorthand for `content: { "application/json": { schema } }`. */
  schema?: OpenApiSchemaSource;
  /** Explicit media-type map (for example `application/xml`, `application/schema+json`, or `text/html`). */
  content?: Readonly<Record<string, OpenApiMediaTypeContract>>;
}

/** Co-located OpenAPI 3.1.0 operation contract attached to an exported HTTP handler. */
export interface OpenApiOperationContract {
  summary: string;
  description?: string;
  tags?: readonly string[];
  operationId?: string;
  pathParams?: Readonly<
    Record<string, Omit<OpenApiParameterContract, "required">>
  >;
  queryParams?: Readonly<Record<string, OpenApiParameterContract>>;
  headers?: Readonly<Record<string, OpenApiParameterContract>>;
  requestBody?: OpenApiRequestBodyContract;
  responses: Readonly<Record<number | string, OpenApiResponseContract>>;
}

/** Declarative pre-parse distributed rate-limit configuration for `createApiHandler`. */
export interface ApiRateLimitOptions {
  /** Endpoint-specific key namespace passed to `checkDistributedRateLimit`. */
  namespace: string;
  /** Maximum number of allowed requests inside the sliding window. */
  maxAttempts: number;
  /** Sliding window duration in milliseconds. */
  windowMs: number;
  /** Optional Upstash request timeout in milliseconds. */
  timeoutMs?: number;
  /** Error message returned with HTTP 429 when rate limited. */
  rateLimitedMessage?: string;
  /** Error message returned with HTTP 503 when Redis is unavailable in production. */
  unavailableMessage?: string;
  /** Whether to attach rate-limit headers to allowed responses as well. */
  attachHeadersOnSuccess?: boolean;
}

/** Context passed to a custom `preParse` hook before body or query parsing. */
export interface ApiPreParseContext {
  params: Record<string, string | string[] | undefined>;
  /** Anonymous connection hash populated when declarative `rateLimit` ran. */
  connectionHash?: string;
}

/** Result returned by a custom `preParse` hook to short-circuit or forward metadata. */
export interface ApiPreParseResult<TPreParse = unknown> {
  /** Early response returned immediately before JSON parsing or schema validation. */
  response?: NextResponse;
  /** Optional connection hash computed by the hook for reuse inside `handler`. */
  connectionHash?: string;
  /** Optional response headers merged onto the final `NextResponse`. */
  headers?: Readonly<Record<string, string>>;
  /** Optional custom payload forwarded to `handler` via `context.preParse`. */
  data?: TPreParse;
}

/** Hook executed after auth checks and before `req.json()` or schema validation. */
export type ApiPreParseHook<TPreParse = unknown> = (
  req: NextRequest,
  context: ApiPreParseContext
) =>
  | Promise<NextResponse | ApiPreParseResult<TPreParse> | void>
  | NextResponse
  | ApiPreParseResult<TPreParse>
  | void;

export interface ApiWrapperOptions<
  TSchema extends z.ZodType = z.ZodType,
  TPreParse = unknown,
> {
  schema?: TSchema;
  type?: "body" | "query";
  customValidationError?: (
    error: unknown,
    req: NextRequest
  ) => { error: string; details?: ApiValidationDetail[] };
  customJsonError?: string;
  defaultStatus?: number;
  /** Who may call the route. Defaults to `"public"`; name it anyway (#3472). */
  auth?: ApiAuthRequirement;
  /**
   * Declarative distributed rate limit evaluated after auth checks and before
   * request body or query parsing.
   */
  rateLimit?: ApiRateLimitOptions;
  /**
   * Custom pre-parse guard executed after auth and declarative `rateLimit`
   * checks, and before `req.json()` or `options.schema.safeParse()`.
   */
  preParse?: ApiPreParseHook<TPreParse>;
  /**
   * Replaces the Content-Security-Policy after the standard security headers
   * are applied, for responses such as raw media that must not run anything.
   */
  contentSecurityPolicy?: string;
  /** Co-located OpenAPI 3.1.0 contract metadata extracted by `scripts/generate-openapi.ts`. */
  openApi?: OpenApiOperationContract;
}

/** One Zod issue as an API error detail. */
export interface ApiValidationDetail {
  path: string;
  message: string;
}

/**
 * Maps a Zod error's issues to API error details: each issue's dotted path
 * and message. An issue at the top level has an empty path; `fallbackPath`
 * names it instead (`"payload"`, `"query"`), and is empty by default.
 */
export function zodIssueDetails(
  error: unknown,
  fallbackPath = ""
): ApiValidationDetail[] {
  const issues =
    (error as { issues?: Array<{ path: PropertyKey[]; message: string }> })
      ?.issues ?? [];
  return issues.map((issue) => ({
    path: issue.path.map(String).join(".") || fallbackPath,
    message: issue.message,
  }));
}

function finalizeResponse(
  response: NextResponse,
  req: NextRequest,
  options?: { contentSecurityPolicy?: string },
  extraHeaders?: Readonly<Record<string, string>>
): NextResponse {
  if (extraHeaders) {
    for (const [key, value] of Object.entries(extraHeaders)) {
      if (!response.headers.has(key)) {
        response.headers.set(key, value);
      }
    }
  }
  applySecurityHeaders(response, req);
  if (options?.contentSecurityPolicy) {
    response.headers.set(
      "Content-Security-Policy",
      options.contentSecurityPolicy
    );
  }
  return response;
}

function validationError(
  options: ApiWrapperOptions<z.ZodType, unknown>,
  error: unknown,
  req: NextRequest,
  fallbackPath: string
): NextResponse {
  const formatted = options.customValidationError
    ? options.customValidationError(error, req)
    : {
        error: "Validation failed",
        details: zodIssueDetails(error, fallbackPath),
      };
  return finalizeResponse(
    NextResponse.json(formatted, { status: 400 }),
    req,
    options
  );
}

/** Context passed to an API handler wrapped by `createApiHandler`. */
export interface ApiHandlerContext<TData = unknown, TPreParse = unknown> {
  data: TData;
  params: Record<string, string | string[] | undefined>;
  /** Anonymous connection hash populated during the pre-parse stage. */
  connectionHash?: string;
  /** Custom data returned by `options.preParse`, if any. */
  preParse?: TPreParse;
  /** Response headers collected during the pre-parse stage. */
  preParseHeaders?: Readonly<Record<string, string>>;
}

export type ApiHandler<TData = unknown, TPreParse = unknown> = (
  req: NextRequest,
  context: ApiHandlerContext<TData, TPreParse>
) => Promise<NextResponse>;

export type ApiRouteHandler = {
  (
    req?: NextRequest,
    routeParams?: {
      params?:
        | Promise<Record<string, string | string[] | undefined>>
        | Record<string, string | string[] | undefined>;
    }
  ): Promise<NextResponse>;
  (
    req: NextRequest,
    routeContext: {
      params: Promise<Record<string, string | string[] | undefined>>;
    }
  ): Promise<NextResponse>;
  auth?: ApiAuthRequirement;
  openApi?: OpenApiOperationContract;
  inputSchema?: z.ZodType;
  inputType?: "body" | "query";
};

/** Non-wrapped HTTP route handler annotated with OpenAPI 3.1.0 contract metadata. */
export type OpenApiAnnotatedHandler<
  THandler extends (...args: never[]) => Response | Promise<Response>,
> = THandler & {
  auth: ApiAuthRequirement;
  openApi: OpenApiOperationContract;
};

/**
 * Attaches co-located OpenAPI 3.1.0 contract metadata onto a standalone route
 * handler (such as `force-static` zero-arg schema routes or XML feed routes)
 * while preserving its exact call signature.
 */
export function withOpenApiContract<
  THandler extends (...args: never[]) => Response | Promise<Response>,
>(
  handler: THandler,
  openApi: OpenApiOperationContract,
  auth: ApiAuthRequirement = "public"
): OpenApiAnnotatedHandler<THandler> {
  const annotated = ((...args: Parameters<THandler>) =>
    handler(...args)) as OpenApiAnnotatedHandler<THandler>;
  annotated.auth = auth;
  annotated.openApi = openApi;
  return annotated;
}

/**
 * Higher-order API route handler wrapper.
 * Provides automated Zod request schema validation, uniform error transformation,
 * Sentry exception logging, error sanitization, and security header enforcement.
 */
export function createApiHandler<
  TSchema extends z.ZodType,
  TPreParse = undefined,
>(
  handler: ApiHandler<z.infer<TSchema>, NoInfer<TPreParse>>,
  options: ApiWrapperOptions<TSchema, TPreParse> & { schema: TSchema }
): ApiRouteHandler;

export function createApiHandler<TPreParse = undefined>(
  handler: ApiHandler<undefined, NoInfer<TPreParse>>,
  options?: ApiWrapperOptions<z.ZodType, TPreParse>
): ApiRouteHandler;

export function createApiHandler<
  TSchema extends z.ZodType,
  TPreParse = unknown,
>(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  handler: ApiHandler<any, any>,
  options?: ApiWrapperOptions<TSchema, TPreParse>
) {
  const wrapped: ApiRouteHandler = async (
    rawReq?: NextRequest,
    routeParams?: {
      params?:
        | Promise<Record<string, string | string[] | undefined>>
        | Record<string, string | string[] | undefined>;
    }
  ): Promise<NextResponse> => {
    const req = rawReq || new NextRequest("http://localhost:3000");
    try {
      if (options?.auth === "clerk_admin") {
        if (!(await isCurrentUserAdmin())) {
          const response = NextResponse.json(
            { error: "Administrator access required" },
            { status: 403 }
          );
          return finalizeResponse(response, req, options);
        }
      } else if (options?.auth === "cron_secret") {
        const authResult = validateSyncRequest(req);
        if (!authResult.isValid) {
          const response =
            authResult.errorResponse ??
            NextResponse.json({ error: "Unauthorized" }, { status: 401 });
          return finalizeResponse(response, req, options);
        }
      }

      const resolvedParams = routeParams?.params
        ? await Promise.resolve(routeParams.params)
        : {};

      let connectionHash: string | undefined;
      let preParseData: TPreParse | undefined;
      let preParseHeaders: Record<string, string> | undefined;

      if (options?.rateLimit) {
        connectionHash = await getConnectionHashFromRequest(req);
        const rateLimitCheck = await checkDistributedRateLimit({
          namespace: options.rateLimit.namespace,
          identifier: connectionHash,
          maxAttempts: options.rateLimit.maxAttempts,
          windowMs: options.rateLimit.windowMs,
          timeoutMs: options.rateLimit.timeoutMs,
        });

        if (rateLimitCheck.status === "unavailable") {
          const response = NextResponse.json(
            {
              error:
                options.rateLimit.unavailableMessage ??
                "Rate limiting service is temporarily unavailable. Please try again later.",
            },
            {
              status: 503,
              headers: rateLimitCheck.headers,
            }
          );
          return finalizeResponse(response, req, options);
        }

        if (rateLimitCheck.status === "rate_limited") {
          const response = NextResponse.json(
            {
              error:
                options.rateLimit.rateLimitedMessage ??
                "Too many submission attempts. Please try again later.",
            },
            {
              status: 429,
              headers: rateLimitCheck.headers,
            }
          );
          return finalizeResponse(response, req, options);
        }

        if (options.rateLimit.attachHeadersOnSuccess) {
          preParseHeaders = { ...rateLimitCheck.headers };
        }
      }

      if (options?.preParse) {
        const preParseResult = await options.preParse(req, {
          params: resolvedParams,
          connectionHash,
        });
        if (preParseResult instanceof NextResponse) {
          return finalizeResponse(
            preParseResult,
            req,
            options,
            preParseHeaders
          );
        }
        if (preParseResult) {
          if (preParseResult.connectionHash !== undefined) {
            connectionHash = preParseResult.connectionHash;
          }
          if (preParseResult.headers) {
            preParseHeaders = {
              ...(preParseHeaders ?? {}),
              ...preParseResult.headers,
            };
          }
          if (preParseResult.data !== undefined) {
            preParseData = preParseResult.data;
          }
          if (preParseResult.response) {
            return finalizeResponse(
              preParseResult.response,
              req,
              options,
              preParseHeaders
            );
          }
        }
      }

      let validatedData: unknown = undefined;

      if (options?.schema) {
        if (options.type === "query" || req.method === "GET") {
          const url = new URL(req.url);
          const queryObj: Record<string, string> = {};
          url.searchParams.forEach((val, key) => {
            queryObj[key] = val;
          });
          const result = options.schema.safeParse(queryObj);
          if (!result.success) {
            return validationError(options, result.error, req, "query");
          }
          validatedData = result.data;
        } else {
          let body: unknown;
          try {
            body = await req.json();
          } catch {
            const customJsonMsg =
              options.customJsonError || "Invalid JSON payload";
            const response = NextResponse.json(
              {
                error: customJsonMsg,
                details: [
                  { path: "body", message: "Request body must be valid JSON" },
                ],
              },
              { status: 400 }
            );
            return finalizeResponse(response, req, options);
          }

          const result = options.schema.safeParse(body);
          if (!result.success) {
            return validationError(options, result.error, req, "payload");
          }
          validatedData = result.data;
        }
      }

      const response = await handler(req, {
        data: validatedData,
        params: resolvedParams,
        connectionHash,
        preParse: preParseData,
        preParseHeaders,
      });

      return finalizeResponse(response, req, options, preParseHeaders);
    } catch (err: unknown) {
      // Check for unique constraint failure (e.g. Prisma P2002)
      const errorObj = err as { code?: string; message?: string };
      if (
        errorObj?.code === "P2002" ||
        (typeof errorObj?.message === "string" &&
          errorObj.message.includes("Unique constraint failed"))
      ) {
        const response = NextResponse.json(
          {
            error: "A conflicting resource already exists",
          },
          { status: 409 }
        );
        return finalizeResponse(response, req, options);
      }

      logger.error("Unhandled API route exception:", err);
      const response = NextResponse.json(
        { error: "Internal server error" },
        { status: 500 }
      );
      return finalizeResponse(response, req, options);
    }
  };
  wrapped.auth = options?.auth ?? "public";
  wrapped.openApi = options?.openApi;
  wrapped.inputSchema = options?.schema;
  wrapped.inputType = options?.type;
  return wrapped;
}

export const withApiWrapper = createApiHandler;
