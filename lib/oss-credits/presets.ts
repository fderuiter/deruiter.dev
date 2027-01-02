import { CLINICAL_STANDARDS_PROFILE } from "@/lib/clinical-standards";
import type { DirectAnnotation } from "./types";

/**
 * Curated purpose and reason for every direct dependency. A test fails when a
 * dependency is added to package.json without an entry here.
 */
export const RUNTIME_ANNOTATIONS: Record<string, DirectAnnotation> = {
  next: {
    group: "Framework and runtime",
    reason:
      "The React framework that routes, renders and builds the whole site.",
  },
  react: {
    group: "Framework and runtime",
    reason: "The UI library every page and game is written in.",
  },
  "react-dom": {
    group: "Framework and runtime",
    reason: "Renders React in the browser and on the server.",
  },
  ws: {
    group: "Framework and runtime",
    reason:
      "WebSocket transport the Neon serverless driver uses outside edge runtimes.",
  },
  zod: {
    group: "Framework and runtime",
    reason:
      "Validates every API request body and shared data shape at runtime.",
  },
  zustand: {
    group: "Framework and runtime",
    reason:
      "Small state store behind the Trial Data Pipeline Simulator workbench and the Patty's Drive-Thru booth.",
  },
  clsx: {
    group: "Framework and runtime",
    reason: "Composes conditional class names.",
  },
  "tailwind-merge": {
    group: "Framework and runtime",
    reason:
      "Resolves conflicting Tailwind classes when components are composed.",
  },
  "framer-motion": {
    group: "Interface and motion",
    reason: "Page, card and modal animation.",
  },
  "@tabler/icons-react": {
    group: "Interface and motion",
    reason: "The icon set used across navigation and tools.",
  },
  "@chenglou/pretext": {
    group: "Interface and motion",
    reason:
      "Measures and lays out text without DOM reflow, for zero layout shift.",
  },
  "@xyflow/react": {
    group: "Interface and motion",
    reason:
      "Node-and-wire canvas for the Trial Data Pipeline Simulator pipeline editor.",
  },
  three: {
    group: "Visualization and 3D",
    reason: "WebGL engine for the neuroimaging viewer and 3D scenes.",
  },
  "@react-three/fiber": {
    group: "Visualization and 3D",
    reason: "Declarative React renderer for the Patty's Drive-Thru booth.",
  },
  mermaid: {
    group: "Visualization and 3D",
    reason: "Renders proof diagrams in the Proof Workspace.",
  },
  "@prisma/client": {
    group: "Data and storage",
    reason: "Type-safe database client.",
  },
  "@prisma/adapter-neon": {
    group: "Data and storage",
    reason: "Connects Prisma to Neon serverless Postgres.",
  },
  "@neondatabase/serverless": {
    group: "Data and storage",
    reason: "Serverless Postgres driver for Neon.",
  },
  "@duckdb/duckdb-wasm": {
    group: "Data and storage",
    reason:
      "DuckDB compiled to WebAssembly, the in-browser engine behind the Clinical Data Platform's SQL workbench.",
  },
  "apache-arrow": {
    group: "Data and storage",
    reason: "Reads the columnar results the SQL workbench's engine returns.",
  },
  "@upstash/redis": {
    group: "Data and storage",
    reason: "Serverless Redis for read-through caching and buffered counters.",
  },
  "@upstash/ratelimit": {
    group: "Data and storage",
    reason: "Rate limiting for the few mutating API routes.",
  },
  "@upstash/qstash": {
    group: "Data and storage",
    reason: "Durable delayed retries for outbound email.",
  },
  "@clerk/nextjs": {
    group: "Authentication and email",
    reason: "Sign-in for the administrator area.",
  },
  "@clerk/themes": {
    group: "Authentication and email",
    reason: "Matches the Clerk sign-in screen to the site theme.",
  },
  resend: {
    group: "Authentication and email",
    reason: "Sends contact and newsletter email.",
  },
  "@sentry/nextjs": {
    group: "Observability and delivery",
    reason: "Error and performance monitoring.",
  },
  "@vercel/analytics": {
    group: "Observability and delivery",
    reason: "Privacy-friendly page analytics.",
  },
  "@vercel/speed-insights": {
    group: "Observability and delivery",
    reason: "Real-user Core Web Vitals measurement.",
  },
  "@serwist/build": {
    group: "Offline and PWA",
    reason:
      "Generates the precache manifest for the post-build service worker.",
  },
  "@serwist/next": {
    group: "Offline and PWA",
    reason: "Provides Next.js runtime caching defaults for the service worker.",
  },
  serwist: {
    group: "Offline and PWA",
    reason: "Service worker runtime and caching strategies.",
  },
  sharp: {
    group: "Documents and export",
    reason:
      "Rasterizes and compresses OpenGraph preview cards and optimizes images.",
  },
  docx: {
    group: "Documents and export",
    reason: "Exports CRF studies as Word documents.",
  },
  jspdf: {
    group: "Documents and export",
    reason: "Exports CRF studies and review packages as PDF.",
  },
  "jspdf-autotable": {
    group: "Documents and export",
    reason: "Table layout inside the PDF exports.",
  },
  jszip: {
    group: "Documents and export",
    reason: "Bundles review packages into a single ZIP.",
  },
  "isomorphic-dompurify": {
    group: "Documents and export",
    reason: "Sanitizes rich text and uploaded SVG before it is rendered.",
  },
};

/** Curated purpose and reason for every direct dev dependency. */
export const TOOLING_ANNOTATIONS: Record<string, DirectAnnotation> = {
  vitest: { group: "Testing", reason: "Unit and integration test runner." },
  "@vitest/coverage-v8": {
    group: "Testing",
    reason: "Coverage reporting and thresholds.",
  },
  "@testing-library/react": {
    group: "Testing",
    reason: "Renders components in tests the way a user sees them.",
  },
  "@testing-library/dom": {
    group: "Testing",
    reason: "DOM queries for component tests.",
  },
  jsdom: {
    group: "Testing",
    reason: "Browser-like DOM for unit tests and server-side sanitizing.",
  },
  "@playwright/test": {
    group: "Testing",
    reason: "Real-browser end-to-end and benchmark tests.",
  },
  "@axe-core/playwright": {
    group: "Testing",
    reason: "Automated accessibility checks in the browser.",
  },
  "axe-core": {
    group: "Testing",
    reason: "Accessibility rules that the component unit tests run in jsdom.",
  },
  "fast-check": {
    group: "Testing",
    reason: "Property-based fuzz testing of the engines.",
  },
  "fake-indexeddb": {
    group: "Testing",
    reason:
      "In-memory IndexedDB for the offline queue store tests, with two connections standing in for two tabs.",
  },
  "@duckdb/node-api": {
    group: "Testing",
    reason:
      "Runs the Clinical Data Platform's generated DuckDB DDL and integrity checks in a unit test.",
  },
  "@react-three/test-renderer": {
    group: "Testing",
    reason:
      "Renders the Patty's Drive-Thru booth scene in tests without WebGL.",
  },
  "@stryker-mutator/api": {
    group: "Testing",
    reason: "Configuration types for the Stryker mutation runner.",
  },
  "@stryker-mutator/core": {
    group: "Testing",
    reason: "Mutation testing that checks the tests catch bugs.",
  },
  "@stryker-mutator/vitest-runner": {
    group: "Testing",
    reason: "Runs Vitest under Stryker.",
  },
  "@next/env": {
    group: "Testing",
    reason:
      "Next.js environment loader, checked against the setup writer in unit tests.",
  },
  "@tailwindcss/node": {
    group: "Testing",
    reason: "Compiles global CSS in layout and scroll-padding unit tests.",
  },
  ajv: {
    group: "Testing",
    reason:
      "Validates the study data package's Dataset-JSON files against the published CDISC JSON schema.",
  },
  "xmllint-wasm": {
    group: "Testing",
    reason: `Checks the study data pipeline's Define-XML files against the Define-XML ${CLINICAL_STANDARDS_PROFILE["Define-XML"]}.0 schema in a unit test, with libxml2 compiled to WebAssembly.`,
  },
  "@total-typescript/shoehorn": {
    group: "Testing",
    reason: "Type-safe partial mocks in tests.",
  },
  yaml: {
    group: "Testing",
    reason:
      "Parses GitHub Actions workflow and Dependabot YAML in CI pinning tests.",
  },
  "@typescript/native": {
    group: "Build and types",
    reason:
      "TypeScript 7, the compiler that type-checks the whole codebase (ADR 0072).",
  },
  typescript: {
    group: "Build and types",
    reason:
      "TypeScript 6, kept as the library that ESLint, TypeDoc and Next.js load until TypeScript 7.1 ships an API (ADR 0072).",
  },
  tsx: {
    group: "Build and types",
    reason: "Runs TypeScript scripts directly.",
  },
  esbuild: {
    group: "Build and types",
    reason: "Bundles the standalone engine files.",
  },
  tailwindcss: {
    group: "Build and types",
    reason: "Utility-first CSS framework.",
  },
  "@tailwindcss/postcss": {
    group: "Build and types",
    reason: "Tailwind's PostCSS integration.",
  },
  prisma: {
    group: "Build and types",
    reason: "Schema, migrations and client generation.",
  },
  "@types/node": {
    group: "Build and types",
    reason: "Node.js type definitions.",
  },
  "@types/react": {
    group: "Build and types",
    reason: "React type definitions.",
  },
  "@types/react-dom": {
    group: "Build and types",
    reason: "React DOM type definitions.",
  },
  "@types/three": {
    group: "Build and types",
    reason: "Type definitions for three.",
  },
  "@types/jsdom": {
    group: "Build and types",
    reason: "jsdom type definitions.",
  },
  "@types/ws": { group: "Build and types", reason: "ws type definitions." },
  "@types/pg": { group: "Build and types", reason: "pg type definitions." },
  eslint: {
    group: "Linting and docs",
    reason: "Static analysis with zero warnings allowed.",
  },
  "eslint-config-next": {
    group: "Linting and docs",
    reason: "Next.js lint rules.",
  },
  "eslint-plugin-jsx-a11y": {
    group: "Linting and docs",
    reason: "Static WCAG accessibility rules for JSX.",
  },
  "eslint-plugin-react-hooks": {
    group: "Linting and docs",
    reason: "Enforces React hook correctness.",
  },
  prettier: { group: "Linting and docs", reason: "Code formatting." },
  "markdownlint-cli": {
    group: "Linting and docs",
    reason: "Lints the documentation.",
  },
  typedoc: {
    group: "Linting and docs",
    reason: "Generates the API reference.",
  },
  "typedoc-plugin-markdown": {
    group: "Linting and docs",
    reason: "Emits the API reference as Markdown.",
  },
  "dependency-cruiser": {
    group: "Linting and docs",
    reason: "Enforces module boundaries and forbids cycles.",
  },
  husky: {
    group: "Developer workflow",
    reason: "Git hooks for commit, push and branch rules.",
  },
  "lint-staged": {
    group: "Developer workflow",
    reason: "Runs checks only on staged files.",
  },
  concurrently: {
    group: "Developer workflow",
    reason: "Runs the dev server and type checker together.",
  },
  dotenv: {
    group: "Developer workflow",
    reason: "Reads environment files in the setup tooling.",
  },
  pg: {
    group: "Developer workflow",
    reason:
      "PostgreSQL client that loads and reads Aurora DSQL from CI and builds.",
  },
};

/** Every curated annotation, runtime and tooling. */
export const DIRECT_ANNOTATIONS: Record<string, DirectAnnotation> = {
  ...RUNTIME_ANNOTATIONS,
  ...TOOLING_ANNOTATIONS,
};

/** Display order of the purpose groups on the acknowledgments page. */
export const GROUP_ORDER: readonly string[] = [
  "Framework and runtime",
  "Interface and motion",
  "Visualization and 3D",
  "Data and storage",
  "Authentication and email",
  "Observability and delivery",
  "Offline and PWA",
  "Documents and export",
  "Testing",
  "Build and types",
  "Linting and docs",
  "Developer workflow",
];

/**
 * Packages that publish no license file of their own but come from a parent
 * package that does (one repository, one license). They reuse the parent's text
 * so the notice carries the real copyright holder. `prefix` matches the start of
 * a package name; `name` matches exactly. The parent must be in the lockfile
 * and ship a license file, or generation fails.
 */
export const LICENSE_TEXT_INHERITANCE: readonly {
  prefix?: string;
  name?: string;
  parent: string;
}[] = [
  { prefix: "@rollup/rollup-", parent: "rollup" },
  { prefix: "@next/swc-", parent: "next" },
  { name: "@next/env", parent: "next" },
  { prefix: "@oxc-parser/binding-", parent: "oxc-parser" },
  { prefix: "@sentry/server-", parent: "@sentry/core" },
  { name: "@radix-ui/react-compose-refs", parent: "@radix-ui/react-slot" },
  {
    name: "@radix-ui/react-use-layout-effect",
    parent: "@radix-ui/react-slot",
  },
];

/**
 * Copyright holder for a package that ships no license file, declares no author
 * and has no parent to inherit from. Without an entry here, generation fails
 * rather than guess. Reviewed against each package's registry page.
 */
export const LICENSE_HOLDER_OVERRIDES: Record<string, string> = {
  // The line in the LICENSE of the duckdb/duckdb-wasm repository.
  "@duckdb/duckdb-wasm": "2018-2025 Stichting DuckDB Foundation",
  "client-only":
    "client-only package authors (the package publishes no copyright line)",
  // The copyright line at the top of the package's own source files.
  "react-compiler-runtime": "Meta Platforms, Inc. and affiliates",
  "server-only":
    "server-only package authors (the package publishes no copyright line)",
};
