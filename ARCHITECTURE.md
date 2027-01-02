# Architecture

This document describes how the Portfolio Hub project is organized and the technical decisions behind it.

## System Architecture & Directory Topology

The application structure maps App Router routes, React UI components, developer experience utilities, and automation scripts:

```text
__tests__/                                 # Vitest unit/integration tests, Playwright E2E, & fuzzing
adr/                                       # Architectural Decision Records (ADRs)
app/                                       # Next.js 16 App Router routes, layouts & API endpoints
├── page.tsx                               # Portfolio Hub landing page & bento showcase
├── layout.tsx                             # Global layout shell, Providers & Cmd+K palette portal
├── arcade/                                # Games only: Laser Loon, Study Director, Quasi-Puzzler,
│                                          #   Trial & Error, Retro Labyrinth, Working With Duck,
│                                          #   Meme Vault, Clinical Trial Chaos, Garmin Watch,
│                                          #   Patty's Drive-Thru, For Better or Bulk
├── clinical/                              # Clinical overview, pipeline-simulator/ (the former Protocol Drift
│                                          #   route), standards/ and ai-governance/
├── study-studio/ crf/ study-data/         # Clinical journey tools: Study Studio, CRF Studio, Study Data Pipeline
├── platform/                              # Clinical Data Platform: architecture, governance, operations, SQL and more
├── labs/ simulator/ patrol/ proof/ neuro/ # Labs overview and its studios (Incident Simulator, Patrol Shift,
│                                          #   Proof Workspace, NeuroRecon); m/ holds mobile entry routes
├── work/                                  # Professional work routes (Laser Loon technical breakdown)
├── case-studies/ blog/                    # Editorial case studies and the Systems Dispatch blog
├── merch/ acknowledgments/                # Merch page and Open Source Credits
├── schedule/ stack/ contact/ admin/       # Schedule, stack lab, contact form, Clerk-gated admin
├── wedding/ offline/                      # Wedding archive and the service-worker offline fallback
├── schemas/ fixtures/                     # Static $id JSON Schema endpoints (force-static, Draft 2020-12)
└── api/                                   # Route handlers with co-located OpenAPI 3.1.0 contracts (see openapi.json):
                                           #   admin, blog, case-studies, contact, cron/maintenance,
                                           #   media, newsletter, quasi-perfect, telemetry, webhooks

components/                                # React UI Component Ecosystem
├── ui/                                    # Shared micro-interactions & layout primitives
│                                          #   (Breadcrumbs, ModalContainer, NextPrevNav, Tooltip, ...)
├── nav/                                   # Desktop menus, mobile drawer sections & icons rendered
│                                          #   from lib/navigation.ts (ADR 0058)
├── arcade/ laser-loon/ retro-labyrinth/   # Per-game canvas clients, HUDs & cabinet wrappers
│   study-director/ study-director-world/
│   trial-and-error/ working-with-duck/
│   clinical-trial-chaos/ garmin-watch/
│   patty-drive-thru/ for-better-or-bulk/
├── crf/ neuro/ patrol/ proof/ stack/      # Studio and simulator workspaces (protocol-drift/ is the Trial Data
│   simulator/ protocol-drift/             #   Pipeline Simulator)
├── clinical/ clinical-journey/ platform/  # Clinical tools and the Clinical Data Platform
│   randomization/ study-data/
│   study-workspace/
├── blog/ merch/ acknowledgments/ admin/   # Feature slices for their routes
│   wedding/
├── providers/                             # React context providers (A11y, Audio, Persona, Search,
│                                          #   Terminology, Toast) & Serwist SW registration
├── CommandPalette.tsx                     # Cmd+K spotlight search palette portal
├── Navbar.tsx                             # Top bar shell around the nav data
└── Footer.tsx                             # Global footer & telemetry ticker

config/                                    # Tool configs & JSON Schemas: stryker/, license-policy.json, security-audit-ignore.json, coverage-file-floors.json, *.schema.json
docs/                                      # Diátaxis docs: tutorials/, how-to/, reference/ (api/ is git-ignored TypeDoc), explanation/
hooks/                                     # Custom React hooks (pretext, telemetry, sound, theme)
infra/                                     # AWS: GitHub Actions OIDC role for the always-free data stores (ADR 0070)
lib/                                       # Core TypeScript utilities, DX engine, & domain logic
prisma/                                    # Database schemas, migrations, & seed scripts
public/                                    # Static public assets, fonts, icons, & manifests
scripts/                                   # DX CLI tools, release gates, & benchmark scripts
types/                                     # Shared TypeScript interfaces & ambient declarations
```

## Arcade Games: One Session, Three Views (ADR 0062)

Each arcade game is one headless session and three views, `DesktopView`, `TabletView` and `PhoneView` ([ADR 0062](adr/0062-three-views-per-arcade-game.md)). The session owns the engine state, loop, saves, scoring and action map, and never reads the device. `PlayCabinet` picks the view by form factor, mounts the session once above it, and swaps views live without losing the run. Views share presentation through `components/<game>/parts/`, lay out on `TabletStage` and `PhoneStage`, and build touch controls from the dock presets in `components/arcade/mobile/docks/`. `npm run lint:boundaries` and DX Doctor's `arcade-three-view-guardrails` check enforce the split. Start a new game with `npm run scaffold game <name>`; [Build an arcade game for three views](docs/how-to/build-an-arcade-game-for-three-views.md) is the guide, with Retro Labyrinth as the worked example.

## Next.js 16 & Bundlers

This application is built on **Next.js 16** using the **App Router** paradigm to leverage React Server Components for maximum performance and efficient data fetching.

**Turbopack** runs both the dev server (`next dev --turbo`) and production builds (`next build --turbopack`, called by `scripts/build.js`). After Turbopack exits, `scripts/build-sw.ts` generates the precache manifest with `@serwist/build` and bundles `app/sw.ts` into `public/sw.js` with `esbuild`. Module-graph cycle enforcement runs through `npm run lint:boundaries` and the static worker check in `__tests__/chunk-cycle-guard.test.ts`.

Public pages are prerendered and have no `loading.tsx`. A loading file puts its segment behind a Suspense boundary, and React then ships the skeleton in `<main>` and the finished page in a hidden element that a script swaps in. Only the admin area, which renders per request, has one.

## Tailwind CSS v4 Configuration

This project implements the newest styling engine: **Tailwind CSS v4**.

Tailwind CSS v4 introduces a radical, **CSS-first configuration model**. As such:

- There is **no** `tailwind.config.js` or `tailwind.config.ts` file in this repository.
- All Tailwind utilities are loaded via the `@import "tailwindcss";` directive located at the top of `app/globals.css`.
- Any custom design tokens, colors, and typography (such as the Lexend, Atkinson Hyperlegible and Geist Mono fonts) are managed natively via the new `@theme` and `@theme inline` CSS rules directly in `app/globals.css`.

## Asset Build Scripts & Design Token Compiler Pipeline

To eliminate hidden asset dependencies and provide zero-friction developer onboarding, asset generation and theme compilation workflows are exposed via standardized CLI commands.

### 1. Brand Icon Rasterization Pipeline

- **CLI Command:** `npm run build:icons` (or `npm run generate:icons` / `npx tsx scripts/dx.ts build:icons`)
- **Script Target:** `scripts/generate-brand-icons.ts`
- **Source Input Location:** Vector SVG artwork at `app/icon.svg`.
- **Build Pipeline & Output Asset Targets:**
  - **SVG Synchronization:** Reads source vector definitions and writes `app/icon.svg`.
  - **Multi-Resolution ICO Container:** Utilizes `sharp` to rasterize the source vector into 16x16, 32x32, and 48x48 PNG buffers, then constructs a valid binary Windows ICO file container stored at `app/favicon.ico`.
  - **High-DPI iOS Touch Icon:** Rasterizes 180x180 PNG output targeting `public/apple-touch-icon.png`.
  - **PWA Web App Manifest Icons:** Rasterizes 192x192, 512x512, and maskable 512x512 PNG outputs targeting `public/icon-192.png`, `public/icon-512.png`, and `public/icon-maskable-512.png`.
  - **Validation Contract:** The generator accepts an `outputRoot` (or `--output-root`) so tests can write the complete asset set to a disposable destination. It compares bytes before writing, so unchanged inputs do not create unnecessary writes. A real build uses the repository root as both source and output.

```mermaid
flowchart TD
    A["Vector SVG Source<br/>(app/icon.svg)"] --> B["Headless Sharp Rasterizer<br/>(scripts/generate-brand-icons.ts)"]
    B --> C1["Vector SVG Sync<br/>(app/icon.svg)"]
    B --> C2["Binary ICO Container<br/>16px, 32px, 48px PNG Layers<br/>(app/favicon.ico)"]
    B --> C3["Apple Touch Icon<br/>180x180 PNG<br/>(public/apple-touch-icon.png)"]
    B --> C4["PWA Manifest Icons<br/>192x192, 512x512 & Maskable PNG<br/>(public/icon-192.png, icon-512.png & icon-maskable-512.png)"]
```

### 2. Design Token Compiler Pipeline

- **CLI Command:** `npm run build:theme` (or `npm run generate:theme` / `npx tsx scripts/dx.ts build:theme`)
- **Script Target:** `scripts/generate-theme.ts` (executed automatically during `predev`, `prebuild`, and `dx clean`)
- **Source Input Location:** CSS custom properties declared within the `:root` block of `app/globals.css`.
- **Compiler Pipeline Stages:**
  - **AST / Regex Extraction:** Reads `app/globals.css` and isolates all `--var-name: value;` custom properties declared inside the `:root` selector.
  - **Domain Token Normalization:** Maps raw CSS strings into distinct domain categories:
    - `colors`: Palette colors (`background`, `foreground`, `surface-1`, `surface-2`, `border`, `brand-cyan`, `brand-blue`, `success`, `error`, `warning`).
    - `typography`: Font stack constants (`sans`, `mono`) and text metric objects (`font-size-sm`, `line-height-sm`).
    - `masonry`: LPT column scheduler thresholds (`layout-masonry-*`).
    - `layout`: Spatial and component dimensions (`layout-*`).
    - `breakpoints`: Viewport media query thresholds (`breakpoint-*`).
    - `motion`: Framer Motion spring physics configurations (`motion-spring-*-stiffness`, `motion-spring-*-damping`).
  - **Type Coercion & Validation:** Parses numeric string values into native JavaScript numbers, throwing actionable error diagnostics if malformed tokens are detected.
  - **TypeScript Manifest Emission:** Generates an immutable, auto-documented TypeScript module declaring `export const designManifest = { ... } as const;` and writes it directly to `lib/design-manifest.ts`.
  - **Validation Contract:** Pass `--output <path>` (or the programmatic `outputPath` option) to compile into an isolated destination. The test suite never writes the tracked manifest, and identical source inputs are byte-stable and skipped when already current.
- **Runtime Manifest Consumption:** `lib/design-manifest.ts` is imported across application components, Framer Motion animations, `@chenglou/pretext` text layout calculators, and Bento Grid schedulers, providing 100% type safety and eliminating runtime CSS custom property reads.

```mermaid
flowchart LR
    A["CSS Custom Properties<br/>(app/globals.css :root)"] --> B["Theme Compiler Engine<br/>(scripts/generate-theme.ts)"]
    B --> C1["Extract & Validate Tokens"]
    C1 --> C2["Map Domain Categories<br/>(colors, layout, motion, typography)"]
    C2 --> D["Emit TS Design Manifest<br/>(lib/design-manifest.ts)"]
    D --> E["Runtime UI Ecosystem<br/>(Pretext, Bento Grid, Canvas 2D, Framer Motion)"]
```

## Visual & Component Strategy

### "Copy-and-Paste" Component Model

For our visual micro-interactions and macro-layouts, we utilize a "copy-and-paste" component model sourced from [Aceternity UI](https://ui.aceternity.com/) and [Magic UI](https://magicui.design/). Rather than relying on heavy, monolithic npm packages, this approach allows us to own the source code for complex Framer Motion physics and Tailwind styling directly within our repository.

### Shared Utilities

The visual ecosystem relies on a shared `cn()` utility function located in `lib/utils.ts`. This function merges `clsx` and `tailwind-merge` to safely construct dynamic class strings and properly resolve conflicts within our Tailwind CSS v4 setup.

### Layout Engine Integration

Crucially, our visual components must interface with our advanced layout physics. Rather than relying on rigid row configurations in a standard CSS Grid, our **Zero-Whitespace Masonry Bento Grid (Issue #24)** completely decouples the grid's visual assembly from standard browser flow:

1. **Parent-Level Sizing calculations:** The parent component `CaseStudyShowcase` intercepts layout container updates using a single `ResizeObserver`.
2. **Dynamic Breakpoints:** Based on container bounds, it determines the active column count (3 columns on desktop, 2 on tablet, 1 on mobile) and computes the exact pixel column width.
3. **Pretext Height Predictions:** It loops over all active case study descriptions, querying Pretext for their exact text heights given the active width (subtracting card padding), and aggregates them with dynamic sub-component paddings to determine precise card heights.
4. **Greedy Column Scheduler:** Using an optimization schedule (greedy LPT-inspired scheduler), it routes each card into the vertical column that currently has the shortest accumulated height.
5. **Zero-Reflow Assembly:** Columns are rendered as separate, self-contained flexbox columns (`flex flex-col gap-4`), ensuring mathematically perfect vertical layouts with absolutely zero vertical gaps, and allowing Framer Motion's `layout` mechanics to handle column-swapping transitions smoothly at 60FPS.

## Core Layout Engine: `@chenglou/pretext`

To achieve fluid, 60FPS animations and circumvent performance bottlenecks inherent in modern web browsers, this project utilizes custom React hooks powered by the `@chenglou/pretext` library.

### The Layout Thrashing Problem

Historically, using standard DOM measurements like `getBoundingClientRect` or `offsetHeight` forces the browser to synchronously recalculate the entire page geometry (a reflow). This layout thrashing can incur severe 30+ millisecond penalties. We utilize `pretext` to completely side-step this expensive operation for text-dense components by executing multiline text measurement entirely in userland JavaScript/TypeScript.

### The Two-Phase Architecture

Our layout hooks strictly enforce a two-phase layout mechanism to eliminate DOM reflows:

- **Phase 1 (Initialization):** The preparation function (`prepare` for raw text, `prepareRichInline` for styled segments) is invoked once to normalize whitespace, apply segmentation rules, and measure individual word widths using the native Canvas engine. These results are cached efficiently in memory.
- **Phase 2 (Execution):** The layout calculations represent the hot path. We hook this execution to a `ResizeObserver`. Whenever the container resizes, the hooks run pure arithmetic over the cached widths, recalculating the layout in under a millisecond without ever touching the DOM or allocating new memory.

### Rich Text & Monospace Code Chips (Issue #45)

Case study cards render native Markdown in `CaseStudyBentoCard` ([ADR 0052](adr/0052-critical-path-css-partitioning-and-visible-pretext-lcp-candidacy.md)). `parseMarkdownToRichItems` in `lib/pretext-block-parser.ts` and `ExtendedRichInlineItem` (built on `@chenglou/pretext/rich-inline`) remain only for masonry height estimation. `parseMarkdownToRichItems` splits paragraphs on bold (`**`), italic (`*`), and inline code (`` ` ``) spans; inline code segments use a monospace font with `break: "never"` and `resolveCodeChipExtraWidth()` (`12` px fallback) so Canvas width measurements include chip padding and borders. `preparePretextBlocks` passes those items to `prepareRichInline`, and `useMasonryLayout` with `lib/masonry.ts` walks the prepared line ranges to estimate card heights before column scheduling.

### Tailwind v4 Font Synchronization

To guarantee that the Canvas measurements perfectly align with the UI, we dynamically synchronize the Canvas API with our CSS-first Tailwind configuration. During Phase 1, the hooks extract the exact resolved font family string from the DOM root via:
`window.getComputedStyle(document.documentElement).getPropertyValue('--font-inter')`
This dynamically resolved string is passed directly into Pretext, ensuring mathematically perfect parity between the layout engine and Tailwind CSS v4 styling.

### SSR Safety Protocol

Because the native Canvas `measureText` API is strictly a browser-only feature, our layout engine implements a rigid Server-Side Rendering (SSR) safety boundary:

1. The Next.js `"use client"` directive is applied to `usePretextLayout.tsx` to prevent server-side execution.
2. During the initial Next.js SSR pass, the hooks bypass measurement and default to an `isReady: false` state with standard fallback heights.
3. Only after the component has safely mounted on the client (via `useLayoutEffect`), the component invokes the Canvas logic and updates the state to `isReady: true`. This prevents hydration mismatches and server crashes.

## Resilient GitHub Integration & Caching Layer (`lib/github.ts`)

To ensure rapid initial page loading and prevent hitting GitHub's strict rate limits (60 requests/hour for unauthenticated clients), we decoupled data collection into a dedicated, hardened API abstraction layer.

### Hybrid Caching Topology

1. **Server Contexts (Next.js App Router):** Calls to `getGitHubStats` utilize Next.js `unstable_cache` with a `revalidate` window of 3600 seconds (1 hour) tagged under `"github"`.
2. **Standalone / CLI Contexts (Seeding Pipeline & Builds):** When executed outside the active Next.js runtime environment (which lacks the full incremental cache layer), `unstable_cache` throws an `Invariant: incrementalCache missing` exception. The API client catches this error gracefully and automatically falls back to raw HTTP requests via `fetchRawGitHubStats`.

### Telemetry Hardening & Dev Diagnostics

- **Authenticated Fallback:** Inspects `process.env.GITHUB_TOKEN` to append authorized headers.
- **Fail-Safe Warnings:** Produces non-blocking terminal warnings in `development` environments if no token is detected, preparing developers for potential unauthenticated rate limiting.
- **Payload Sanitization:** Safely parses dynamic fields, maps commit strings (parsing only the first line of headers), handles index safety bounds, and formats language distribution bytes into precise, rounded percentages.

## Interactive CLI Terminal Sandbox Engine (`components/SandboxTerminal.tsx`)

For the Python SDK detail views, we built a fully functional interactive terminal CLI sandbox simulation. It is engineered with premium aesthetics and state-of-the-art interactive micro-interactions:

### 1. Pure React State Purity Compliance

Next.js 16/React 19 strict compiler pipelines enforce pure rendering rules. Traditional token generation (e.g. `Math.random()`) inside rendering functions results in hydration warnings. The Sandbox Terminal implements a pure static sequential ID counter (`idCounter` and `generateLogId()`) outside the component body, ensuring perfect render determinism.

### 2. Full Console Ergonomics

- **Curated Shortcuts:** Clickable quick-command badges instantly execute primary trials operations.
- **Command History Buffer:** Keeps an active array of typed queries, fully navigable using `ArrowUp` and `ArrowDown` keys.
- **Tab Auto-Completion:** Leverages custom key listeners (`e.preventDefault()`) to capture `Tab` triggers, matching inputs to registered SDK operations instantly.
- **Regex JSON Syntactic Highlighting:** Splits JSON outputs by line and matches tokens using strict regular expressions to style keys (`purple-400`), string values (`emerald-400`), booleans (`amber-500`), nulls (`red-400`), and numeric variables (`blue-400`) uniquely.

## Scroll-Driven Tracing Beam Physics (`components/ui/TracingBeam.tsx`)

To guide readers down deep-dive technical narratives, we engineered a custom Tracing Beam margin rail:

- **Scroll Hook Synchronization:** Hooks into Framer Motion `useScroll` tracking container viewport offsets (`scrollYProgress`).
- **Spring Smoothing:** Applies Framer Motion `useSpring` physics (stiffness `80`, damping `22`) to smooth scroll jitters and deliver a high-premium, elegant trailing line.
- **Pulsating Focus Head:** Positioned at the dynamic terminus of the visual line, utilizing localized CSS `@keyframes ping` animations to draw user focus.
- **Desktop Margin Shift:** Seamlessly shifts content container margins (`md:pl-8 lg:pl-12`) on larger viewports to accommodate the vertical rail without layout shifts.

## Serverless PostgreSQL & Connection Adapter Architecture (`lib/db.ts`)

To support serverless operational profiles, we transitioned the database core from a local SQLite setup to Neon serverless PostgreSQL.

### 1. WebSocket Pooling

Because serverless functions terminate database connections rapidly, standard TCP socket wrappers cause overhead. We configured Neon to use the native `ws` (WebSockets) package inside Node.js environments (`neonConfig.webSocketConstructor = ws`), enabling extremely low-latency pooling.

### 2. Dynamic Prisma Client Pooling

To prevent connection leaks across Next.js Hot Module Replacement (HMR) refreshes during development, the client caches the active connection inside a global object (`globalThis.prisma`). It instantiates a fresh connection pool only when the global instance is undefined.

## Interactive Case Study Feedback & Reaction Subsystem

To capture reader engagement and quantitative feedback on published technical post-mortems, the portfolio integrates an interactive feedback and quick reaction subsystem backed by Prisma PostgreSQL models and declarative Zod validation handlers.

### 1. Database Data Models & Relations

The interaction subsystem is structured around two dedicated Prisma models:

- **`CaseStudyFeedback` Model:**
  - `id`: Unique string primary key (`cuid`).
  - `caseStudySlug`: String slug linking feedback to the target case study.
  - `takeaways`: String storing a JSON-serialized array of key takeaway selections (e.g., `["architectural_narrative", "telemetry"]`).
  - `comments`: Free-form constructive user text feedback (3–2000 characters).
  - `connectionHash`: SHA-256 hash derived from the client's connection context (`IP:User-Agent`).
  - `createdAt`: Timestamp defaults to current date/time.
  - Indexes: Single-field indexes on `caseStudySlug` and `connectionHash`, plus compound indexes on `[caseStudySlug, createdAt]` and `[caseStudySlug, connectionHash, createdAt]`.

- **`CaseStudyReaction` Model:**
  - `id`: Unique string primary key (`cuid`).
  - `caseStudySlug`: String slug linking reaction to the target case study.
  - `reactionType`: String enum token (`"insightful"`, `"mind_blowing"`, `"actionable"`, or `"thorough"`).
  - `connectionHash`: SHA-256 hash derived from the client's connection context (`IP:User-Agent`).
  - `createdAt`: Timestamp defaults to current date/time.
  - Constraints & indexes: Unique constraint on `[caseStudySlug, connectionHash, reactionType]`, single-field index on `caseStudySlug`, compound index on `[caseStudySlug, reactionType]`, and single-field index on `connectionHash`.

- **Relationship to Core `CaseStudy` Content:**
  - Feedback and reaction records maintain a decoupled slug-based relation (`caseStudySlug` matching `CaseStudy.slug`), eliminating foreign key constraints for fast serverless execution.

- **Privacy-Preserving Connection Hashing:**
  - Client identifiers (`connectionHash`) are generated using SHA-256 hashing (`crypto`) over normalized `ip:userAgent` strings.
  - Guarantees zero plain-text storage or logging of IP addresses or personal identifiable information (PII).

### 2. Feedback & Reaction API Endpoint Specification

#### `/api/case-studies/feedback` Route Handler

- **`GET /api/case-studies/feedback`**
  - **Query Parameters:** `slug` or `caseStudySlug` (string, required).
  - **Behavior:** Queries the 20 most recent feedback entries for the specified case study slug and determines whether the active client has already submitted feedback using `connectionHash`.
  - **Response Payload (200 OK):**
    ```json
    {
      "success": true,
      "caseStudySlug": "clinical-data-mapper",
      "hasSubmitted": false,
      "totalFeedback": 12,
      "feedback": [
        {
          "id": "clx...",
          "takeaways": ["architectural_narrative", "telemetry"],
          "comments": "Exceptional post-mortem detailing serverless migration.",
          "createdAt": "2026-08-18T10:00:00.000Z"
        }
      ]
    }
    ```
  - **Error Responses:** 400 Bad Request if `slug` query parameter is missing; 500 Internal Server Error.

- **`POST /api/case-studies/feedback`**
  - **Request Body Payload:**
    ```json
    {
      "caseStudySlug": "clinical-data-mapper",
      "takeaways": ["architectural_narrative"],
      "comments": "Comprehensive breakdown of serverless architecture."
    }
    ```
  - **Validation (`FeedbackSubmissionSchema`):** Validates `caseStudySlug` (non-empty string), `takeaways` (string array, min 1 item), and `comments` (string, min 3, max 2000 chars).
  - **Rate-Limiting & Duplicate Submission Protection:** Checks whether the same `connectionHash` has submitted feedback for the target `caseStudySlug` within a 1-hour sliding window. If found, returns HTTP 429 Too Many Requests (`{ "error": "Feedback already submitted for this case study. Please try again later." }`).
  - **Response Payload (201 Created):**
    ```json
    {
      "success": true,
      "message": "Feedback submitted successfully",
      "feedback": {
        "id": "clx...",
        "caseStudySlug": "clinical-data-mapper",
        "takeaways": ["architectural_narrative"],
        "comments": "Comprehensive breakdown of serverless architecture.",
        "createdAt": "2026-08-18T11:00:00.000Z"
      }
    }
    ```
  - **Error Responses:** 400 Bad Request (validation failure), 429 Too Many Requests (duplicate submission rate limit), 500 Internal Server Error.

#### `/api/case-studies/reactions` Route Handler

- **`GET /api/case-studies/reactions`**
  - **Query Parameters:** `slug` or `caseStudySlug` (string, required).
  - **Behavior:** Executes Prisma `groupBy` query on `reactionType` to aggregate reaction counts (`insightful`, `mind_blowing`, `actionable`, `thorough`) for the target case study slug, and fetches all reaction types registered by the active client `connectionHash`.
  - **Response Payload (200 OK):**
    ```json
    {
      "success": true,
      "caseStudySlug": "clinical-data-mapper",
      "counts": {
        "insightful": 14,
        "mind_blowing": 8,
        "actionable": 5,
        "thorough": 11
      },
      "userReactions": ["insightful", "thorough"]
    }
    ```
  - **Error Responses:** 400 Bad Request if `slug` parameter is missing; 500 Internal Server Error.

- **`POST /api/case-studies/reactions`**
  - **Request Body Payload:**
    ```json
    {
      "caseStudySlug": "clinical-data-mapper",
      "reactionType": "insightful"
    }
    ```
  - **Validation (`ReactionSubmissionSchema`):** Validates `caseStudySlug` (non-empty string) and `reactionType` (`enum`: `"insightful"`, `"mind_blowing"`, `"actionable"`, `"thorough"`).
  - **Idempotent Reaction Registration:** Idempotently inserts reaction record if no existing entry matches `caseStudySlug`, `reactionType`, and `connectionHash`, then returns updated aggregate counts.
  - **Response Payload (200 OK):**
    ```json
    {
      "success": true,
      "reactionType": "insightful",
      "counts": {
        "insightful": 15,
        "mind_blowing": 8,
        "actionable": 5,
        "thorough": 11
      },
      "userReactions": ["insightful", "thorough"]
    }
    ```
  - **Error Responses:** 400 Bad Request (validation error), 500 Internal Server Error.

## Safe Rich-Text Rendering Pipeline (Issue #35)

To prevent Stored Cross-Site Scripting (XSS) attacks when rendering complex HTML strings stored in the database's `architectural_narrative` field, we implement a secure HTML sanitization strategy (Option A):

- **isomorphic-dompurify:** We selected `isomorphic-dompurify` because it seamlessly resolves to standard `dompurify` in browser environments and transparently handles JSDOM simulation in Server-Side Rendering (SSR) / React Server Components (RSC).
- **Strict Security Allowlist:** Sanitization is handled by the dedicated `<RichNarrative className="..." html="..." />` component, which forces an audited allowlist:
  - Allowed Tags: `h2`, `h3`, `h4`, `p`, `code`, `pre`, `strong`, `em`, `a`, `ul`, `ol`, `li`, `span`, `abbr`
  - Allowed Attributes: `id`, `href`, `target`, `rel`, `class`, `data-term`, `data-definition`, `data-key`, `role`, `tabindex`, `aria-label`, `aria-describedby`, `aria-hidden`, `aria-expanded`, `aria-checked`
- **Hydration & Parsing Safety:** Strips malicious nodes (such as `<script>`, `<iframe/>`, or event triggers like `<img onerror="...">`) server-side to guarantee that browser parser states hydrations are safe and match server outputs identically.

## SEO, Open Graph & Crawling Optimization (Issue #36)

To optimize discovering technical showcase materials for peer engineers and crawler bots, we integrate Next.js 16 native metadata features:

- **Canonical Alternates:** Automatically generates unique dynamic `<link rel="canonical">` elements on per-page view states using Next.js Metadata API.
- **Dynamic Case Study Serialization:** Implements custom `generateMetadata()` on `/case-studies/[slug]` routes to dynamically extract and construct SEO/Open Graph descriptions, article tags, and published timelines directly from Prisma database schemas.
- **Sitemap & Robots Automation:**
  - `app/sitemap.ts` programmatically compiles primary routes (`/arcade/*`, `/proof`, `/simulator`, `/schedule`) Neon DB published case study slugs, and published blog post slugs into a standards-compliant XML sitemap.
  - `app/robots.ts` restricts crawlers from access logs and internal compilation maps while routing standard bots directly to our primary indexing endpoints.

## Staggered Bento Skills & Scroll-Driven Career Timeline (Issue #37)

To deliver a premium, high-fidelity landing page showcase, we integrated dynamic telemetry metrics with fluid scroll animations:

- **Option B (In-Page Anchor Composition):** We chose Option B to maintain full compatibility with the existing navbar intersection observer and scroll-spy structure. This avoids separate page transitions, ensuring 60FPS seamless scroll navigations across `#case-studies`, `#about`, and `#contact`.
- **Dynamic Telemetry Language Aggregator:** In `app/page.tsx`, we dynamically combine individual repository languages fetched from the serverless Neon database/GitHub cache pipeline. Normalizing these values server-side generates a telemetry skills chip array without incurring rendering overhead.
- **Bento Skills Matrix:** Implements `<SkillsGrid />` using CSS Flex layout containing customized initials SVG badges and dynamic glowing progress meters mapped to current language metrics.
- **Scroll-Triggered Career Timeline:** We developed `<Timeline />` as a client-side component using Framer Motion. Timeline cards fade in and slide up using custom spring physics (`stiffness: 60, duration: 0.8`), aligned on a vertical gradient rail.
- **Accessible Contact Anchors:** Contact buttons are wrapped in semantic `<a>` tags featuring accessible descriptions (`aria-label`) and robust keyboard outline targets to guarantee a WCAG 2.1 AA compliant composition.

## Dynamic Open Graph Image & JSON-LD Structured Data (Issue #28)

To support rich social card visual motifs and compliant structural metadata representations for AI/search parsers, we implement dynamic image calculations and strict schema bindings:

- **Dynamic ImageResponse Routes:** Rather than statically exporting templates, we place `opengraph-image.tsx` inside `/case-studies/[slug]/`. It leverages the Next.js `ImageResponse` canvas compilation API running on a standard NodeJS runtime to guarantee pooled, safe connection fetches from serverless Neon PostgreSQL instances.
- **Visual Motif Design:** Programmatically compiles dynamic titles, primary languages, and category tag chips on a deep charcoal card featuring glowing radial ambient overlays in brand-cyan (`rgba(6, 182, 212, 0.08)`) and high-tech blue (`rgba(59, 130, 246, 0.05)`).
- **JSON-LD Schema Utility Layer (`lib/seo.ts`):** Establishes type-safe constructors for Schema.org formats:
  - **getUnifiedGraphSchema:** Serializes a single `@graph` of the professional developer profile and website nodes (`getUnifiedGraphSchema([getPersonNode(), getWebsiteNode()])`) loaded site-wide in `app/layout.tsx`.
  - **getSoftwareSourceCodeSchema:** Serializes dynamic case study items in `app/case-studies/[slug]/page.tsx`, directly incorporating cached stars and forks telemetry fetched from the GitHub client.
- **XSS Sanitization Compliance:** Prevents stored script vectors from escaping structured data by programmatically replacing `<` bracket tags with unicode escapes (`\u003c`) inside the JSON-LD serialization pipeline.

## Dynamic Bezier Commit Sparkline Visualizations (Issue #44)

To visually showcase developmental pace metrics on dynamic case study cards, we engineered dynamic inline SVG sparkline timelines:

- **Cached Weekly Activity Fetching:** We extended the decoupled `lib/github.ts` API client to fetch weekly commit counts directly from GitHub's `/stats/commit_activity` endpoint. These metrics are stored in the cached `GitHubStats` payload, returning a 52-week activity integer array refreshed every 3600 seconds.
- **Resilient Fallback Generation:** To protect development environments and offline builds against API rate limit blocks, the client auto-generates a mock 52-week activity sine-wave pattern via `generateMockCommitActivity()` (`max(1, 4 + round(sin(i / 2.5) * 3) + (i % 7 === 0 ? 4 : 0))`) mimicking active repo commit patterns.
- **Cubic Bezier Path Mapping:** The `<CommitSparkline />` component maps the 52-week dataset into a dynamic coordinate grid bounded inside `(0, 0)` and `(300, 60)`. It connects the points using mathematically smooth SVG cubic bezier commands (`C cp1X cp1Y, cp2X cp2Y, targetX targetY`), yielding zero jagged edges.
- **High-Tech Aesthetic HUD Graping:** The SVG path is styled with glowing linear gradients sweeping from cyan (`#06b6d4`) to blue (`#3b82f6`), coupled with stdDeviation blur filters and a fading, semi-transparent backdrop area fill.
- **Zero-Reflow Layout Constraints:** Swapping the bulky badges row for sparkline timelines increases bento grid paddings by `70px`. To ensure absolutely zero visual layout shifts (CLS) during client-side hydration, we synchronized the Pretext predicted layout limits from `390px` to `460px` across both `CaseStudyShowcase.tsx` and `components/ui/CaseStudyBentoCard.tsx`.

## Spotlight Cmd+K Command Palette Navigation Shell (Issue #43)

To deliver a premium, centralized navigation HUD accessible from any section of the portfolio, we engineered a unified command palette interface:

- **Dynamic Case Study Indexing API Route (`/api/case-studies`):** Queries Prisma database records serverless pools using a force-dynamic fetch handler. Selects and returns lightweight search tokens (`id`, `slug`, `title`, `primary_language`, `tags`) to keep initial connection payloads highly optimized.
- **Lazy-Loaded Dynamic Import (`ssr: false`):** To preserve strict compile-time server component purity and bypass hydration failures, the `<CommandPalette />` container is loaded dynamically by the client `components/SearchWrapper.tsx` (rendered in the `app/layout.tsx` layout shell) using Next.js `dynamic()` with server-side rendering disabled.
- **React Portals & Body Mounting:** Teleports the active React DOM nodes directly to the root layout's `document.body` layer using `createPortal`, isolating key events, animations, and stacking contexts from standard container bounds.
- **Rigorous Keyboard Listeners & Fuzzy Search:**
  - Listens globally for trigger shortcuts (`Cmd+K` on macOS, `Ctrl+K` on Windows/Linux).
  - Integrates arrow keys (`ArrowUp`/`ArrowDown`) with modulo index wrapping to navigate search outcomes seamlessly.
  - Implements rapid, client-side fuzzy keyword matching against static navbar anchor channels, the UI developer sandbox, and dynamically loaded case studies.
- **Focus Trap, Scroll Locking, & State Restore:**
  - Automatically captures the pre-existing DOM active element upon opening the overlay (`originalFocusRef.current = document.activeElement`).
  - Imposes absolute focus traps inside the palette query input field using dynamic client timeouts.
  - Restricts parent viewport body scrollbars from reflowing by applying `document.body.style.overflow = "hidden"` while the dialog is active.
  - Returns browser focus perfectly back to the original triggering interactive element when closed via the backdrop click, selection confirm, or `Escape` key.
- **Screen Reader ARIA Accessibility:** Implements strict WCAG-compliant attributes (`role="combobox"`, `aria-autocomplete="list"`, `aria-controls="palette-results-list"`, `aria-expanded`, and descriptive `aria-label` tags) ensuring command inputs are accessible to assistive technologies.

## Serverless Telemetry Pipeline & Optimistic SWR Hook (Issue #46)

To capture and display user engagement metrics in real-time without introducing main-thread latency or degrading SEO crawler indexing speeds, we implemented an optimized telemetry pipeline:

- **Append-Only Schema Partitioning (`TelemetryEvent`):** Addressed transactional analytics overhead by storing events in a partitioned, append-only `TelemetryEvent` model indexed on `projectSlug` and `eventType`. This isolates metrics from case study core contents, allowing swift Neon Postgres DB writes.
- **Serverless Edge-Cached API Route (`/api/telemetry`):**
  - **GET**: Reads the aggregate view and click counts from the Redis key `telemetry:aggregate` and never queries Postgres. The daily maintenance run (`/api/cron/maintenance`) computes the counts once, after the telemetry flush, and writes that key; until it has, the GET returns `{}` (#3201). The response carries `Cache-Control: public, max-age=10, s-maxage=3600, stale-while-revalidate=600`, so the CDN serves it for an hour.
  - **POST**: Commits dynamic transactional events into serverless pools. Accepted `eventType` values (`TelemetryEventSchema` in `lib/schemas.ts`): `page_view`, `project_click`, `route_error`, `simulator_option_select`, `simulator_milestone_reached`, and `simulator_report_copy`.
- **Anonymized IP Sliding-Window Rate Limiter:** To safeguard the Neon database from spam and DoS attempts without harvesting PII, the API route processes client IPs, hashes them instantly using a native SHA-256 digest wrapper (`crypto`), and checks request timestamps against a sliding 60-second limit (max 100 req/min).
- **Instant Stale-While-Revalidate (SWR) Client Sync:**
  - The client `useTelemetry()` hook extracts stats from `localStorage` immediately upon DOM initialization, ensuring the Bento grid mounts instantly with **zero Cumulative Layout Shift (CLS)**.
  - Launches a non-blocking background SWR fetch to synchronize metrics with live datastores.
  - Features an **Optimistic UI state mutator**: increments local counters instantly on clicks and views before waiting for the network API to resolve.
- **Resilient Offline HUD Sync Warning:** If background updates are blocked by network drops, the SWR cache silently maintains local variables. To inform developers/users of cached-only states without interrupting layout integrity, the UI renders a small, pulsing orange warning indicator next to active view totals.
- **Isolated Client-Side Tracker Boundary (`TelemetryTracker`):** Embedded `<TelemetryTracker slug={slug} />` inside Server dynamic pages. It manages client-side mount hooks (`useEffect` with React strict-mode double-run prevention refs) to trigger dynamic `page_view` records without making the parent route a Client Component.
- **Zero-Reflow predicted height boundaries:** Adjusted masonry grid Pretext column precalculation paddings from `460` and `170` to `484` and `194` across both `CaseStudyShowcase.tsx` and `components/ui/CaseStudyBentoCard.tsx`. This perfectly maps layout spacing constraints on both server pre-renders and dynamic client loads.

## Sortify Backend Core Package Utilities (External Repository)

These Python modules are **not part of this repository**. They live in the separate Sortify project and are summarized here because the portfolio showcases that case study; the full deep dives are in `docs/explanation/inbody-qr-decoder-case-study.md`. Paths below are relative to the Sortify repository root. They power air-gapped document ingestion, encrypted storage, and forensic data classification:

- **`app/core/crypto.py` (Encrypted Database Concurrency & Lifecycle):**
  - Manages SQLCipher database encryption keys, concurrent session pooling, and cryptographically secure key derivation routines.
  - Ensures zero-plaintext persistence for sensitive clinical trial registries and audit records across thread boundaries.
- **`app/core/resilient_file_ops.py` (Crash-Resilient Two-Phase Operations):**
  - Implements atomic staging, SHA-256 pre/post relocation verification, and shadow copy generation.
  - Automatically triggers rollback recovery if disk writes fail or hash mismatches occur during file movements.
- **`app/core/analyzer_strategies.py` (Hybrid Offline Feature Extraction):**
  - Combines sparse TF-IDF keyword scoring with dense ONNX embeddings for document taxonomy categorization.
  - Evaluates clinical domain rules and compliance policies with deterministic confidence scoring without external cloud dependencies.

## Automated Specification & API Synchronization Engine

To guarantee that technical specifications, API documentation, and internal architectural guidelines evolve in lockstep with codebase mutations without developer friction, we implemented a zero-drift synchronization architecture:

- **Co-Located OpenAPI 3.1.0 Route Contracts (`lib/route-wrapper.ts`, `lib/zod-to-openapi.ts` & `openapi.json`):**
  - Every `app/api/**/route.ts` handler declares its Zod contract, explicit `auth` classification (`#3472`), and co-located `openApi` metadata via `createApiHandler` (with shared component schemas registered through `openApiRef`), while standalone static routes (`app/blog/rss.xml/route.ts`, `app/schemas/**/route.ts`, `app/fixtures/**/route.ts`) attach metadata via `withOpenApiContract`.
  - The OpenAPI generator (`scripts/generate-openapi.ts`) dynamically imports every `app/**/route.ts` module under `OPENAPI_CONTRACT_INSPECTION=1` and compiles Zod schemas via `z.toJSONSchema()` into a validated OpenAPI 3.1.0 specification (`jsonSchemaDialect: "https://json-schema.org/draft/2020-12/schema"`).
  - Automated route discovery enforces 100% route and method coverage across `app/**/route.ts`, security-scheme parity (`ClerkAuth`, `CronSecretAuth`), and `$id` JSON Schema parity across `config/*.schema.json` (validated against `config/*.json` with Ajv 2020-12).
- **TypeDoc API Reference (`typedoc.json` & `docs/reference/api/`, git-ignored):**
  - `typedoc.json` (`entryPointStrategy: "resolve"`, `readme: "none"`, `treatWarningsAsErrors: true`) compiles public package barrels (`lib/*/index.ts`), root `lib/*.ts` modules, `hooks/`, and `types/` without crawling private `internal/`, `core/`, or `presets/` subfolders. The output is not committed; `npm run check-docs-drift` compiles it into a scratch directory on every commit and CI run.
- **Local Documentation Drift Verification (`scripts/check-drift.ts`):**
  - Contributors run `npm run check-docs-drift` prior to committing to detect uncommitted documentation mutations or undocumented API routes.
  - `scripts/check-drift.ts` verifies zero uncommitted modifications and zero untracked documentation files.
- **DX Doctor Invariant Verification & One-Command Auto-Remediation:**
  - `npm run dx doctor` and `npm run verify` check documentation and API parity alongside the architectural invariants registered in `lib/dx/doctor.ts`.
  - Running `npm run doctor:fix` automatically synchronizes `openapi.json`.
- **Strict Hygiene Boundaries:**
  - Brainstorming notes, intermediate agent traces, and temporary scratchpad directories (`.scratch/`, `scratch/`, `tmp/`) are excluded from markdown linting and repository tracking to preserve documentation integrity.

## Defect Remediation & Root-Cause Quality Architecture

To maintain high stability across complex domain simulation and calculation engines, the repository implements a proactive defect eradication framework:

- **Multi-Layer Defect Detection Pipeline:**
  - **Static AST & Computational Guards:** Scans AST parsers and mathematical engines for unguarded division-by-zero, cyclic graph traversals, and unchecked recursion limits.
  - **Runtime Observability & Path Sanitization:** Sentry error hooks and `lib/error-sanitization.ts` intercept production exceptions while scrubbing absolute filesystem paths and stack traces.
  - **Targeted Property & Boundary Fuzzing:** Automated regression harnesses assert state machine determinism and numerical stability across edge-case parameter combinations.
- **Legacy Computational Engine Hardening:**
  - **Proof AST Solver (`lib/proof-utils.ts`):** Enforces cycle-safe evaluation and max-depth guards on propositional ASTs to prevent stack overflow on deeply nested formulas.
  - **CRF Clinical Evaluator (`lib/crf/internal/ast-evaluator.ts`):** Guarantees zero-divisor protection and safe token evaluation for anthropometric and oncology clinical formulas.
  - **Garmin Telemetry Engine (`lib/garmin/engine.ts`):** Defends against zero-duration pace divisions, negative heap allocation readings, and thermal boundary overruns.
  - **Deterministic Duck State Machine (`lib/working-with-duck/internal/engine.ts`):** Guards out-of-bounds drag coordinates, eliminates illegal concurrent states, and isolates item hazard interactions.
- **Strict Red-Green Remediation Protocol:**
  - Every reported defect requires an isolated reproduction test in `__tests__/` written before patching.
  - Fixes must eradicate the root architectural flaw rather than masking symptoms.
  - Continuous CI verification via `__tests__/defect-remediation-regression.test.ts` guarantees zero regression drift.

## Responsive Layout Integrity, Stacking Isolation & Defensive CSS Architecture

To eliminate visual clipping, text overlapping, and unmanaged z-index escalation across variable screen sizes (320px mobile to 4K desktop) and dynamic localized content (+40% text expansion), the codebase adheres to a strict defensive CSS architecture:

- **Semantic `<PageLayout />` Sizing Standard:**
  - Standardizes all routes on `min-h-dvh` (Dynamic Viewport Height) and `overflow-x-hidden`.
  - Preserves single global `<main id="main-content">` landmark in `app/layout.tsx` for full WCAG AA accessibility compliance without duplicate nested landmarks.
  - Enforces intrinsic flexible container bounds (`min-h-*`, `h-auto`) rather than rigid fixed heights (`h-48`, `h-64`) to accommodate dynamic text wrapping.
- **Flexbox/Grid Defensive Neutralization (`min-w-0` / `min-h-0`):**
  - Overrides CSS `min-width: auto` on flex and grid children hosting text or truncation badges to prevent layout blowouts and neighbor squishing.
  - Enforces `break-words` on prose/headings and `text-token-break` (`overflow-wrap: anywhere; word-break: break-word;`) on long URLs/hashes.
- **Stacking Context Isolation & Standardized Elevation Scale:**
  - Applies CSS `isolation: isolate` (`.section-isolate`) to multi-layered composite sections, preventing internal z-indexes from bleeding into sibling components.
  - Replaces arbitrary `z-[9999]` inflations with a bounded 4-tier elevation scale (`-z-10` background, `z-10` content, `z-40` fixed nav, `z-50` dialogs/modals).
- **Component Independence via Container Queries (`@container`) & Fluid Viewports:**
  - Card modules (`BentoGrid`, `PretextCard`, `ProjectTeaserGrid`, `CaseStudyShowcase`) declare `@container` contexts, allowing internal typography, padding, and flex flows to adapt relative to parent column width.
  - Interactive SVG viewports and canvas workspace wrappers (`ProofCanvas`, `ProofWorkspaceSkeleton`, `VectorComparisonViewer`) eliminate fixed horizontal bounds (`min-w-[760px]`, `min-w-[800px]`) in favor of fluid `w-full` wrappers, container query width units (`w-[100cqw]`), and dynamic `ResizeObserver` coordinate boundary tracking (`maxGuideX`).
- **Dynamic Content & Zoom Stress Invariant:**
  - Verified via `__tests__/defensive-css-stress.test.tsx` simulating +40% elongated strings, 100-character unbroken tokens, and 200% font scaling.

### Four-Layer Production Layout Validation Protocol

To guarantee that layouts remain resilient across all devices, viewports, and edge-case copy, the portfolio enforces a 4-layer validation strategy:

1. **The DevTools "Stress-Test" Routine:**
   - **The 320px Squeeze:** Viewport dragged down to 320px (iPhone SE standard minimum). Asserts zero text clipping and zero horizontal page scrolling.
   - **The 200% Zoom Check (WCAG 1.4.4):** Desktop browser zoomed to 200%. Elements must naturally re-stack and expand vertically without overlap.
   - **Content Fuzzing:** Live DOM edit tests with 100-character unbroken URLs, 3x tripled localized text length, and empty card states.
2. **The Horizontal Overflow Detector (`right > clientWidth`):**
   - Automated evaluation across all DOM nodes:
     ```javascript
     document.querySelectorAll("*").forEach((el) => {
       if (
         el.getBoundingClientRect().right > document.documentElement.clientWidth
       ) {
         console.log("Overflowing element:", el);
         el.style.outline = "2px solid red";
       }
     });
     ```
3. **Automated Visual & Multi-Viewport Regression (Playwright):**
   - Matrix testing across Mobile 320px, Mobile 375px, Tablet 768px, and Desktop 1440px in `__tests__/e2e/visual.spec.ts`.
4. **Real-Device Verification Checklist:**
   - **iOS Safari Dynamic Viewport:** Validates `min-h-dvh` bottom clearance beneath floating browser bars.
   - **Android System Font Scaling:** Verifies vertical container expansion under system-level "Largest" font size.

## Standalone Deployment Operations & Synthetic Monitoring

Production ships once a week through the weekly release train, which fires a Vercel Deploy Hook after Merge Gate and a release-candidate browser suite pass, then smoke-tests the live site before publishing a versioned GitHub Release; Vercel Dashboard → Deployments → Create Deployment remains the break-glass path ([ADR 0063](adr/0063-weekly-release-train.md), which superseded [ADR 0051](adr/0051-manual-production-releases.md); procedure in [`docs/how-to/release-and-deploy.md`](docs/how-to/release-and-deploy.md)). Around that flow:

- **Manual Canary Analysis (`scripts/canary-analyzer.ts`)**: A library and demo command that compares caller-supplied metric windows against 0.5% 5xx error limits, 800ms p95 latency ceilings, 25% relative latency regression limits, and 2.0x Sentry exception spike ratios. No workflow or build step invokes it, and it has no live metrics source.
- **Rollback**: A person uses Vercel's Instant Rollback. The `executeAutomatedRollback` helper only builds a webhook payload and has no caller; nothing rolls back automatically.
- **Scheduled Synthetic Journey Monitoring (`.github/workflows/synthetic-probes.yml`)**: A daily cron (`17 7 * * *`) executing Playwright headless probes on Chromium across 9 critical user journeys (probes numbered 1–6 and 8–10: Landing Pretext layout, Command Palette discovery, Proof Assistant DAG studio, Arcade canvas lifecycle, Telemetry API schemas, Patrol Shift dispatch to debrief, canonical host redirect and metadata parity, Trial & Error Card Table, and Patty's Drive-Thru).

Detailed operational evaluation commands, webhook payload structures, custom target URL overrides, and step-by-step failure triage runbooks are maintained in [**`DEPLOYMENT.md`**](DEPLOYMENT.md).
