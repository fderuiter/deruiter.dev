/**
 * Central Compatibility Barrel for Domain Services & Typed Service Contracts.
 * Adheres to ADR 0028 vertical slice architecture.
 *
 * Production code in `app/` and `lib/` must import focused depth-2 domain entry
 * points (`@/lib/services/<domain>`) rather than this barrel so server routes
 * do not inherit unrelated domain dependencies.
 */

export * from "./client";
export * from "./privacy";
export * from "./telemetry";
export * from "./email";
export * from "./newsletter";
export * from "./case-study";
export * from "./blog";
export * from "./project-image";
export * from "./maintenance";
