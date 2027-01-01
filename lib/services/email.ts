/**
 * Outbound email domain vertical slices.
 */

export * from "./email/shared";
export * from "./email/check-recipient-eligibility/spec";
export * from "./email/check-recipient-eligibility/handler";
export * from "./email/get-suppressed-emails/spec";
export * from "./email/get-suppressed-emails/handler";
export * from "./email/record-suppression/spec";
export * from "./email/record-suppression/handler";
export * from "./email/enqueue-email/spec";
export * from "./email/enqueue-email/handler";
export * from "./email/send-raw-email/spec";
export * from "./email/send-raw-email/handler";
export * from "./email/send-contact-inquiry/spec";
export * from "./email/send-contact-inquiry/handler";
export * from "./email/send-feedback-notification/spec";
export * from "./email/send-feedback-notification/handler";
export * from "./email/process-retry-queue/spec";
export * from "./email/process-retry-queue/handler";
export * from "./email/get-retry-queue-health/spec";
export * from "./email/get-retry-queue-health/handler";
export * from "./email/handle-resend-webhook/spec";
export * from "./email/handle-resend-webhook/handler";
