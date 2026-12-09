/**
 * Developer Experience (DX) tooling and invariant diagnostics for Node.js
 * scripts and CLIs only (`node:fs`, `node:child_process`).
 *
 * Never import `@/lib/dx` from `app/`, `components/`, or `hooks/`.
 *
 * @module
 */

export * from "./bench";
export * from "./benchmark-evidence";
export * from "./benchmark-runner";
export * from "./browser-launch";
export * from "./bundle-guard";
export * from "./chunk-cycle-guard";
export * from "./cli-parser";
export * from "./crf-workloads";
export * from "./dead-code";
export * from "./doctor";
export * from "./env-guard";
export * from "./generated-artifacts";
export * from "./git-guard";
export * from "./openapi-integrity";
export * from "./page-bench";
export * from "./preflight";
export * from "./route-filter";
export * from "./scaffold-game";
export * from "./scaffolder";
export * from "./setup";
export * from "./source-state";
export * from "./three-view-guard";
export * from "./trackers";
export * from "./utils";
export * from "./vercel-policy";
export * from "./workspace-config";
