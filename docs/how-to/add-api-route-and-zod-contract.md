# How-To: Add an API Route with a Zod Contract

Goal: add a new `app/api/**/route.ts` (or standalone `app/**/route.ts`) endpoint
that is validated at runtime with Zod and shows up in the OpenAPI 3.1.0
specification (`openapi.json`) automatically, with no drift reported by
`npm run check-docs-drift`.

## 1. Define the request and response contracts in `lib/schemas.ts`

Every route that accepts a body or query parameters—or returns a structured JSON
payload—declares Zod schemas in [`lib/schemas.ts`](../../lib/schemas.ts). Reuse
existing primitive schemas where they fit rather than redefining validation
rules ad hoc:

```ts
export const ExampleSubmissionSchema = z.object({
  message: z.string().min(1).max(2000),
  email: z.string().email().optional(),
});

export const ExampleSubmissionResponseSchema = z.object({
  success: z.literal(true),
});
```

## 2. Write the route handler with explicit `auth` and co-located `openApi`

Wrap the handler with [`createApiHandler`](../../lib/route-wrapper.ts) rather
than exporting a bare `POST`/`GET` function. Pass an explicit `auth` mode
(`"public"`, `"admin"`, `"cron"`, or `"webhook"`, `#3472`) and co-located
`openApi` metadata so `scripts/generate-openapi.ts` compiles the route directly
into `openapi.json` (`openapi: "3.1.0"`, JSON Schema `draft-2020-12`). Use
`openApiRef(name, schema)` to register shared schemas under
`#/components/schemas/<name>`:

```ts
// app/api/example/route.ts
import { NextRequest, NextResponse } from "next/server";
import {
  ExampleSubmissionResponseSchema,
  ExampleSubmissionSchema,
} from "@/lib/schemas";
import { createApiHandler, openApiRef } from "@/lib/route-wrapper";

export const dynamic = "force-dynamic";

export const POST = createApiHandler(
  async (_req: NextRequest, { data }) => {
    // `data` is validated and typed as z.infer<typeof ExampleSubmissionSchema>
    return NextResponse.json({ success: true }, { status: 201 });
  },
  {
    auth: "public",
    schema: ExampleSubmissionSchema,
    type: "body",
    openApi: {
      summary: "Submit an example message",
      description: "Validates and records an example submission.",
      responses: {
        201: {
          description: "Submission accepted",
          schema: openApiRef(
            "ExampleSubmissionResponse",
            ExampleSubmissionResponseSchema
          ),
        },
        400: { description: "Invalid request payload" },
      },
    },
  }
);
```

Set `type: "query"` instead of `"body"` for a `GET` route that validates search
params rather than a JSON body (`createApiHandler` automatically emits query
parameters or a JSON `requestBody` from `schema` + `type`). See
[`app/api/contact/route.ts`](../../app/api/contact/route.ts) for a fuller
example, including a custom validation-error formatter and rate limiting.

### Standalone static routes (`withOpenApiContract`) and `$id` JSON Schemas

Routes outside `app/api/` that serve static XML or JSON Schema documents (such
as `app/blog/rss.xml/route.ts`, `app/schemas/**/route.ts`, and
`app/fixtures/**/route.ts`) wrap their `GET` handler with
`withOpenApiContract(handler, metadata)` from `@/lib/route-wrapper`. Any JSON
Schema file in `config/*.schema.json` (or clinical standards profile) declaring
a canonical `https://deruiter.dev/...` `$id` URL must have a matching
`export const dynamic = "force-static"` route handler serving that schema.

### Module-scope initialization guard (`isOpenApiContractInspection`)

`scripts/generate-openapi.ts` dynamically imports every `app/**/route.ts` module
with `OPENAPI_CONTRACT_INSPECTION=1` during local and CI drift checks—where
production secrets (`CRON_SECRET`, `CLERK_SECRET_KEY`, database URLs) are unset.
Never construct external network clients or read required secrets eagerly at
module scope. When a cron route calls `validateRouteInitialization()` at module
load time (such as `/api/cron/maintenance` or `/api/telemetry/sync`), guard it
with `if (!isOpenApiContractInspection())` from `@/lib/route-wrapper`.

## 3. Regenerate the OpenAPI contract

`scripts/generate-openapi.ts` walks every `app/**/route.ts` module, verifies
100% route and HTTP method coverage, checks that `auth` matches emitted
`securitySchemes` (`ClerkAuth`, `CronSecretAuth`), and validates the generated
OpenAPI 3.1.0 document (`$ref` targets, path templates, no orphan component
schemas). Regenerate it:

```bash
npm run doctor:fix
```

`doctor:fix` also fixes the other invariants it can. To regenerate only the
contract, run `npx tsx scripts/generate-openapi.ts`. `npm run compile-docs` does
not touch `openapi.json`; it reads [`typedoc.json`](../../typedoc.json)
(`entryPointStrategy: "resolve"`) to compile the TypeDoc reference for public
`lib/*/index.ts` barrels, root `lib/*.ts` modules, `hooks/`, and `types/`.

## 4. Verify zero drift and stage the result

```bash
npm run check-docs-drift
```

If this reports drift, stage the regenerated `openapi.json` alongside your code
change. The TypeDoc reference under `docs/reference/api/` is git-ignored, so
there is nothing else to stage:

```bash
git add openapi.json
```

## 5. Add a test

Route handlers in this repository are covered by Vitest tests that call the
exported handler directly (no HTTP server needed) with a constructed
`NextRequest`. Follow an existing `__tests__/api-*.test.ts` file for the
request-construction pattern, and assert on both the success path and at least
one Zod validation failure.

## Common mistakes this prevents

- **Forgetting `auth` or `openApi`**: every HTTP export in `app/**/route.ts`
  must declare explicit `auth` (`#3472`) and co-located `openApi` metadata, or
  `scripts/generate-openapi.ts` and DX Doctor fail.
- **Eager module-scope clients or secrets**: reading required secrets at module
  top level breaks `check-docs-drift` in unauthenticated CI environments. Keep
  service construction inside the request handler or guard startup checks with
  `isOpenApiContractInspection()`.
- **Hand-rolling error responses**: `createApiHandler` already sanitizes errors
  and reports them to Sentry. A bare `try/catch` that swallows or reformats
  errors repeats that work and can leak internals.
- **Shipping a route the OpenAPI gate doesn't know about**: `npm run
  check-docs-drift` (and CI's `static-gate` job, summarized by Merge Gate)
  fails on it before review.
