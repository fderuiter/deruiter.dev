/**
 * Newsletter domain vertical slices.
 */

export * from "./newsletter/shared";
export * from "./newsletter/subscribe-newsletter/spec";
export * from "./newsletter/subscribe-newsletter/handler";
export * from "./newsletter/confirm-subscriber/spec";
export * from "./newsletter/confirm-subscriber/handler";
export * from "./newsletter/unsubscribe-subscriber/spec";
export * from "./newsletter/unsubscribe-subscriber/handler";
export * from "./newsletter/queue-post-announcement/spec";
export * from "./newsletter/queue-post-announcement/handler";
export * from "./newsletter/dispatch-due/spec";
export * from "./newsletter/dispatch-due/handler";
export * from "./newsletter/audit-null-queue-deliveries/spec";
export * from "./newsletter/audit-null-queue-deliveries/handler";
