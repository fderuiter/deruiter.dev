import { z } from "zod";
import { validateConstructiveContent } from "@/lib/moderation";
import { CONTENT_PILLARS } from "@/lib/blog/types";

/** Canonical lowercase kebab-case slug pattern shared across content schemas. */
export const BLOG_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/*
 * Editable BlogPost draft fields, shared by the create and partial-update
 * contracts so the admin authoring form and both routes enforce identical
 * bounds and report identical messages.
 */
const blogDraftTitle = z
  .string()
  .trim()
  .min(3, "Title must be at least 3 characters.")
  .max(180, "Title cannot exceed 180 characters.");
const blogDraftSlug = z
  .string()
  .trim()
  .min(3, "Slug must be at least 3 characters.")
  .max(120, "Slug cannot exceed 120 characters.")
  .regex(BLOG_SLUG_PATTERN, "Slug must be lowercase kebab-case");
const blogDraftDek = z
  .string()
  .trim()
  .min(10, "Dek must be at least 10 characters.")
  .max(500, "Dek cannot exceed 500 characters.");
const blogDraftBody = z
  .string()
  .trim()
  .min(1, "Body is required.")
  .max(50_000, "Body cannot exceed 50,000 characters.");
const blogDraftTags = z
  .array(
    z
      .string()
      .trim()
      .min(1, "Tags cannot be empty.")
      .max(50, "Each tag cannot exceed 50 characters.")
  )
  .min(1, "Add at least one tag.")
  .max(12, "Use at most 12 tags.");
const MAX_HTTPS_URL_LENGTH = 2048;
const ALLOWED_REDIS_URL_PROTOCOLS = new Set(["https:", "redis:", "rediss:"]);

/**
 * Validates an absolute `https:` URL with a hostname, at most 2048 characters,
 * and no user name or password. Returns a human-readable error message or
 * `null` when the URL is valid.
 */
export function httpsUrlIssue(value: string, label = "URL"): string | null {
  const trimmed = value.trim();
  if (trimmed.length > MAX_HTTPS_URL_LENGTH) {
    return `${label} cannot exceed ${MAX_HTTPS_URL_LENGTH} characters.`;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return `${label} must be a valid URL.`;
  }
  if (parsed.protocol !== "https:" || !parsed.hostname) {
    return `${label} must start with https://.`;
  }
  if (parsed.username || parsed.password) {
    return `${label} cannot contain a user name or password.`;
  }
  return null;
}

/**
 * Checks a blog hero image URL against the one policy the authoring preview
 * and the admin blog routes share: an absolute `https:` URL with a host and
 * no user name or password, at most 2048 characters. Returns the message to
 * show, or `null` when the URL is supported.
 *
 * The preview loads the image as soon as the author types it, so it checks
 * the URL here first rather than after a save (CodeQL alert 29). This is a
 * client-side rule for what the browser may load, not an SSRF defence; a
 * server that fetches the image needs its own check.
 */
export function blogHeroImageUrlIssue(value: string): string | null {
  return httpsUrlIssue(value, "Hero image URL");
}

function createHttpsUrlSchema(label: string) {
  return z
    .string()
    .trim()
    .check(z.url(`${label} must be a valid URL.`))
    .max(
      MAX_HTTPS_URL_LENGTH,
      `${label} cannot exceed ${MAX_HTTPS_URL_LENGTH} characters.`
    )
    .superRefine((value, ctx) => {
      const issue = httpsUrlIssue(value, label);
      if (issue) ctx.addIssue({ code: "custom", message: issue });
    });
}

const blogDraftHeroImageUrl = createHttpsUrlSchema("Hero image URL")
  .nullable()
  .optional();

/** Runtime contract for a new, server-owned unpublished BlogPost draft. */
export const BlogDraftCreateSchema = z
  .strictObject({
    title: blogDraftTitle,
    slug: blogDraftSlug,
    dek: blogDraftDek,
    body: blogDraftBody,
    pillar: z.enum(CONTENT_PILLARS),
    tags: blogDraftTags,
    heroImageUrl: blogDraftHeroImageUrl,
  })
  .transform((data) => ({
    ...data,
    tags: data.tags.join(", "),
    hero_image_url: data.heroImageUrl || null,
  }));

/** Runtime contract for an existing BlogPost draft route parameter. */
export const BlogDraftIdParamsSchema = z.strictObject({
  id: z.string().trim().min(1).max(191),
});

/**
 * Runtime contract for a partial, server-owned BlogPost draft edit. Publication,
 * identity, and timestamp fields are intentionally omitted and rejected by strict mode.
 */
export const BlogDraftUpdateSchema = z
  .strictObject({
    title: blogDraftTitle.optional(),
    slug: blogDraftSlug.optional(),
    dek: blogDraftDek.optional(),
    body: blogDraftBody.optional(),
    pillar: z.enum(CONTENT_PILLARS).optional(),
    tags: blogDraftTags.optional(),
    heroImageUrl: blogDraftHeroImageUrl,
    published: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one editable draft field is required",
  });

/** Runtime contract for bounded, deterministic admin draft collection pagination. */
export const BlogDraftPaginationSchema = z.strictObject({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

/**
 * Schema for telemetry POST payload validation
 */
export const TelemetryEventSchema = z.object({
  projectSlug: z.string().min(1, "projectSlug must be a non-empty string"),
  eventType: z.enum(
    [
      "page_view",
      "project_click",
      "route_error",
      "simulator_option_select",
      "simulator_milestone_reached",
      "simulator_report_copy",
    ],
    {
      message:
        "Allowed: 'page_view', 'project_click', 'route_error', 'simulator_option_select', 'simulator_milestone_reached', 'simulator_report_copy'",
    }
  ),
});

/**
 * Schema for sliding window rate limit parameters
 */
export const RateLimitParamsSchema = z.object({
  windowMs: z.number().int().positive().default(60000),
  maxRequests: z.number().int().positive().default(100),
});

/**
 * Schema for fallback secondary memory properties
 */
export const FallbackMemorySchema = z.object({
  redisUrl: z
    .url("Must be a valid redis connection URL")
    .superRefine((value, ctx) => {
      let parsed: URL;
      try {
        parsed = new URL(value);
      } catch {
        ctx.addIssue({
          code: "custom",
          message: "Must be a valid redis connection URL",
        });
        return;
      }
      if (
        !ALLOWED_REDIS_URL_PROTOCOLS.has(parsed.protocol) ||
        !parsed.hostname
      ) {
        ctx.addIssue({
          code: "custom",
          message:
            "Redis URL must use an https:, redis:, or rediss: protocol with a valid hostname",
        });
      }
    })
    .optional(),
  redisToken: z.string().min(1, "Redis token cannot be empty").optional(),
  ttlSeconds: z.number().int().positive().default(172800), // 48 hours
});

/**
 * Schema for background sync cron query parameters
 */
export const SyncParamsSchema = z.object({
  batch: z.coerce
    .number()
    .int()
    .positive("Batch must be a positive integer")
    .max(500, "Batch cannot exceed 500")
    .default(50),
});

/**
 * Schema for Case Study Summary item
 */
export const CaseStudySummarySchema = z.object({
  id: z.string().min(1),
  slug: z.string().min(1),
  title: z.string().min(1),
  primary_language: z.string().min(1),
  tags: z
    .string()
    .describe(
      'Comma-separated tag list exactly as stored on the case study, e.g. "clinical, edc, mapping". Split on commas and trim each entry to get individual tags.'
    ),
});

/**
 * Schema for Case Study list response
 */
export const CaseStudyListResponseSchema = z.array(CaseStudySummarySchema);

/**
 * Schema for published Blog Post summary item returned by public search endpoints
 */
export const BlogPostSummarySchema = z.object({
  slug: z.string().min(1),
  title: z.string().min(1),
  dek: z.string().min(1),
  pillar: z.string().min(1),
  pillarLabel: z.string().min(1),
  tags: z.array(z.string()),
  publishedAt: z.string().min(1),
  updatedAt: z.string().min(1),
  readingTimeMinutes: z.number().int().nonnegative().nullable(),
  heroImageUrl: z.string().nullable(),
});

/**
 * Schema for published Blog Post summary list response
 */
export const BlogPostListResponseSchema = z.array(BlogPostSummarySchema);

/**
 * Schema for Case Study submission POST payload validation
 */
export const CaseStudySubmissionSchema = z
  .object({
    title: z
      .string({ message: "Title is required" })
      .trim()
      .min(1, "Title is required"),
    slug: z
      .string({ message: "Slug is required" })
      .trim()
      .min(1, "Slug is required")
      .regex(
        /^[a-zA-Z0-9-_]+$/,
        "Slug must contain only alphanumeric characters, hyphens, and underscores"
      ),
    primary_language: z.string().trim().optional(),
    language: z.string().trim().optional(),
    editorial_content: z.string().trim().optional(),
    summary: z.string().trim().optional(),
    summary_markdown: z.string().trim().optional(),
    architectural_narrative: z.string().trim().optional(),
    narrative: z.string().trim().optional(),
    architectural_narrative_html: z.string().trim().optional(),
    tags: z.union(
      [
        z.string().trim().min(1, "Tags are required"),
        z
          .array(z.string().trim().min(1, "Tag cannot be empty"))
          .min(1, "At least one tag is required"),
      ],
      { message: "Tags are required" }
    ),
    github_url: z
      .string()
      .trim()
      .max(
        MAX_HTTPS_URL_LENGTH,
        `GitHub URL cannot exceed ${MAX_HTTPS_URL_LENGTH} characters.`
      )
      .superRefine((value, ctx) => {
        if (value.length === 0) return;
        const issue = httpsUrlIssue(value, "GitHub URL");
        if (issue) ctx.addIssue({ code: "custom", message: issue });
      })
      .optional(),
    hero_image_url: blogDraftHeroImageUrl,
    heroImageUrl: blogDraftHeroImageUrl,
  })
  .superRefine((data, ctx) => {
    const lang = data.primary_language || data.language;
    if (!lang) {
      ctx.addIssue({
        code: "custom",
        message: "Primary language is required",
        path: ["primary_language"],
      });
    }

    const ed = data.editorial_content || data.summary || data.summary_markdown;
    if (!ed) {
      ctx.addIssue({
        code: "custom",
        message: "Summary / editorial content is required",
        path: ["editorial_content"],
      });
    }

    const arch =
      data.architectural_narrative ||
      data.narrative ||
      data.architectural_narrative_html;
    if (!arch) {
      ctx.addIssue({
        code: "custom",
        message: "Architectural narrative is required",
        path: ["architectural_narrative"],
      });
    }

    // Content Moderation & Tone Validation
    if (data.title) {
      const check = validateConstructiveContent(data.title);
      if (!check.isValid) {
        ctx.addIssue({
          code: "custom",
          message: check.reason || "Title violates community tone standards",
          path: ["title"],
        });
      }
    }

    if (ed) {
      const check = validateConstructiveContent(ed);
      if (!check.isValid) {
        ctx.addIssue({
          code: "custom",
          message: check.reason || "Summary violates community tone standards",
          path: ["editorial_content"],
        });
      }
    }

    if (arch) {
      const check = validateConstructiveContent(arch);
      if (!check.isValid) {
        ctx.addIssue({
          code: "custom",
          message:
            check.reason ||
            "Architectural narrative violates community tone standards",
          path: ["architectural_narrative"],
        });
      }
    }

    const tagsStr = Array.isArray(data.tags) ? data.tags.join(" ") : data.tags;
    if (tagsStr) {
      const check = validateConstructiveContent(tagsStr);
      if (!check.isValid) {
        ctx.addIssue({
          code: "custom",
          message: check.reason || "Tags violate community tone standards",
          path: ["tags"],
        });
      }
    }
  })
  .transform((data) => {
    const lang = data.primary_language || data.language || "";
    const ed =
      data.editorial_content || data.summary || data.summary_markdown || "";
    const arch =
      data.architectural_narrative ||
      data.narrative ||
      data.architectural_narrative_html ||
      "";
    const tagsStr = Array.isArray(data.tags) ? data.tags.join(", ") : data.tags;

    return {
      title: data.title,
      slug: data.slug,
      primary_language: lang,
      editorial_content: ed,
      architectural_narrative: arch,
      tags: tagsStr,
      github_url: data.github_url || null,
    };
  });

/**
 * Allowed reaction types
 */
export const ALLOWED_REACTIONS = [
  "insightful",
  "mind_blowing",
  "actionable",
  "thorough",
] as const;

function createReactionSlugSchema(fieldName: string) {
  return z
    .string()
    .trim()
    .min(1, `${fieldName} must be a non-empty string`)
    .max(120, `${fieldName} cannot exceed 120 characters`)
    .regex(BLOG_SLUG_PATTERN, `${fieldName} must be lowercase kebab-case`);
}

/**
 * Schema for Feedback POST payload validation
 */
export const FeedbackSubmissionSchema = z
  .object({
    caseStudySlug: createReactionSlugSchema("caseStudySlug"),
    takeaways: z
      .array(
        z
          .string()
          .trim()
          .min(1, "Takeaway cannot be empty")
          .max(120, "Takeaway cannot exceed 120 characters.")
      )
      .min(1, "Please select at least one learning takeaway.")
      .max(10, "Please select at most 10 learning takeaways."),
    comments: z
      .string()
      .min(3, "Please add a comment (at least 3 characters).")
      .max(2000, "Comments cannot exceed 2000 characters."),
  })
  .superRefine((data, ctx) => {
    if (data.comments) {
      const commentsCheck = validateConstructiveContent(data.comments);
      if (!commentsCheck.isValid) {
        ctx.addIssue({
          code: "custom",
          message:
            commentsCheck.reason ||
            "Submission text violates community tone standards",
          path: ["comments"],
        });
      }
    }

    if (Array.isArray(data.takeaways)) {
      data.takeaways.forEach((takeaway, idx) => {
        const takeawayCheck = validateConstructiveContent(takeaway);
        if (!takeawayCheck.isValid) {
          ctx.addIssue({
            code: "custom",
            message:
              takeawayCheck.reason ||
              "Submission text violates community tone standards",
            path: ["takeaways", idx],
          });
        }
      });
    }
  });

/**
 * Schema for Reaction POST payload validation
 */
export const ReactionSubmissionSchema = z.object({
  caseStudySlug: createReactionSlugSchema("caseStudySlug"),
  reactionType: z.enum(ALLOWED_REACTIONS, {
    message:
      "Allowed reactionType values: 'insightful', 'mind_blowing', 'actionable', 'thorough'",
  }),
});

/**
 * Schema for Blog Post Reaction POST payload validation
 */
export const BlogPostReactionSubmissionSchema = z.object({
  blogPostSlug: createReactionSlugSchema("blogPostSlug"),
  reactionType: z.enum(ALLOWED_REACTIONS, {
    message:
      "Allowed reactionType values: 'insightful', 'mind_blowing', 'actionable', 'thorough'",
  }),
});

/**
 * Allowed intent categories for visitor contact submissions
 */
export const CONTACT_INTENTS = [
  "general",
  "collaboration",
  "consulting",
  "recruiting",
  "other",
] as const;
export type ContactIntent = (typeof CONTACT_INTENTS)[number];

/**
 * Schema for Contact submission POST payload validation
 */
export const ContactSubmissionSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Please enter your name (at least 2 characters).")
      .max(100, "Name cannot exceed 100 characters."),
    email: z
      .string()
      .trim()
      .check(z.email("Please provide a valid email address.")),
    intent: z
      .enum(CONTACT_INTENTS, {
        message:
          "Intent must be one of: 'general', 'collaboration', 'consulting', 'recruiting', 'other'",
      })
      .default("general"),
    subject: z
      .string()
      .trim()
      .min(3, "Subject must be at least 3 characters.")
      .max(150, "Subject cannot exceed 150 characters."),
    message: z
      .string()
      .trim()
      .min(10, "Message must be at least 10 characters.")
      .max(5000, "Message cannot exceed 5000 characters."),
    _gotcha: z.string().optional(),
    _elapsedMs: z.number().int().nonnegative().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.name) {
      const check = validateConstructiveContent(data.name);
      if (!check.isValid) {
        ctx.addIssue({
          code: "custom",
          message: check.reason || "Name violates community tone standards",
          path: ["name"],
        });
      }
    }

    if (data.subject) {
      const check = validateConstructiveContent(data.subject);
      if (!check.isValid) {
        ctx.addIssue({
          code: "custom",
          message: check.reason || "Subject violates community tone standards",
          path: ["subject"],
        });
      }
    }

    if (data.message) {
      const check = validateConstructiveContent(data.message);
      if (!check.isValid) {
        ctx.addIssue({
          code: "custom",
          message: check.reason || "Message violates community tone standards",
          path: ["message"],
        });
      }
    }
  });

export type ContactSubmission = z.infer<typeof ContactSubmissionSchema>;

/**
 * Schema for Contact submission API response (HTTP 201)
 */
export const ContactResponseSchema = z.object({
  success: z.literal(true),
  message: z.string(),
  messageId: z.string().optional(),
  simulated: z.boolean().optional(),
});

export type ContactResponse = z.infer<typeof ContactResponseSchema>;

/**
 * Machine-readable anti-spam rejection reason codes for POST /api/contact
 */
export const CONTACT_SPAM_REJECTION_REASONS = [
  "honeypot_triggered",
  "submitted_too_fast",
] as const;
export type ContactSpamRejectionReason =
  (typeof CONTACT_SPAM_REJECTION_REASONS)[number];

/**
 * Schema for Contact submission anti-spam rejection response (HTTP 422)
 */
export const ContactRejectionResponseSchema = z.object({
  error: z.string(),
  reason: z.enum(CONTACT_SPAM_REJECTION_REASONS),
});

export type ContactRejectionResponse = z.infer<
  typeof ContactRejectionResponseSchema
>;

/**
 * Schema for Newsletter subscription POST payload validation
 */
export const NewsletterSubscriptionSchema = z.object({
  email: z
    .string()
    .trim()
    .check(z.email("Please enter a valid email address.")),
  _gotcha: z.string().optional(),
  _clientTimestamp: z.number().int().positive().optional(),
});

export type NewsletterSubscription = z.infer<
  typeof NewsletterSubscriptionSchema
>;

/**
 * Schema for Newsletter subscription API response
 */
export const NewsletterResponseSchema = z.object({
  success: z.boolean(),
  message: z.string(),
  subscriberId: z.string().optional(),
  simulated: z.boolean().optional(),
});

export type NewsletterResponse = z.infer<typeof NewsletterResponseSchema>;

/**
 * Schema for the token query parameter on the newsletter confirmation and
 * one-click unsubscribe links (#841).
 */
export const NewsletterTokenQuerySchema = z.object({
  token: z
    .string()
    .trim()
    .min(16, "Invalid or expired link")
    .max(128, "Invalid or expired link"),
});

export type NewsletterTokenQuery = z.infer<typeof NewsletterTokenQuerySchema>;

/**
 * Allowed Resend webhook lifecycle event types
 */
export const RESEND_EVENT_TYPES = [
  "email.sent",
  "email.delivered",
  "email.delivery_delayed",
  "email.complained",
  "email.bounced",
  "email.opened",
  "email.clicked",
] as const;

export type ResendEventType = (typeof RESEND_EVENT_TYPES)[number];

/**
 * Schema for Resend Webhook POST payload validation
 */
export const ResendWebhookEventSchema = z.object({
  type: z.enum(RESEND_EVENT_TYPES, {
    message: "Invalid or unsupported Resend event type",
  }),
  created_at: z.string().optional(),
  data: z.looseObject({
    id: z.string().optional(),
    from: z.string().optional(),
    to: z.array(z.string()).optional(),
    subject: z.string().optional(),
    created_at: z.string().optional(),
    status: z.string().optional(),
    bounce: z
      .object({
        message: z.string().optional(),
        type: z.string().optional(),
      })
      .optional(),
  }),
});

export type ResendWebhookEvent = z.infer<typeof ResendWebhookEventSchema>;

/**
 * Schema for Resend Webhook response
 */
export const ResendWebhookResponseSchema = z.object({
  received: z.boolean(),
  processedEvent: z.string().optional(),
  suppressed: z.boolean().optional(),
});

export type ResendWebhookResponse = z.infer<typeof ResendWebhookResponseSchema>;

/**
 * Body of the delayed QStash message that asks the app to retry one queued
 * outbound email (#715). The message content stays in the database.
 */
export const QStashRetryPayloadSchema = z.object({
  queueId: z.string().min(1).max(64),
  followUps: z.number().int().nonnegative().optional(),
});

export type QStashRetryPayload = z.infer<typeof QStashRetryPayloadSchema>;

/** Response of the QStash email-retry webhook. */
export const QStashRetryResponseSchema = z.object({
  received: z.boolean(),
  queueId: z.string().optional(),
  processed: z.number().int().nonnegative().optional(),
  succeeded: z.number().int().nonnegative().optional(),
  failed: z.number().int().nonnegative().optional(),
  rescheduled: z.boolean().optional(),
  ignored: z.string().optional(),
});

export type QStashRetryResponse = z.infer<typeof QStashRetryResponseSchema>;

/** Alias for NewsletterSubscriptionSchema to match OpenAPI naming convention */
export const NewsletterSubmissionSchema = NewsletterSubscriptionSchema;

/** Alias for ContactResponseSchema to match OpenAPI naming convention */
export const ContactPostResponseSchema = ContactResponseSchema;

/** Schema for validation error details */
export const ValidationErrorItemSchema = z.object({
  path: z.string(),
  message: z.string(),
});

/** Schema for standardized validation error responses */
export const ValidationErrorSchema = z.object({
  error: z.string(),
  details: z.array(ValidationErrorItemSchema).optional(),
});

/** Schema for individual maintenance phase summary counters */
export const MaintenancePhaseSummarySchema = z.object({
  status: z.enum(["completed", "failed", "timed_out", "skipped"]),
  durationMs: z.number().int(),
  counts: z.record(z.string(), z.number().int().nullable()),
  error: z.string().optional(),
});

/** Schema for maintenance execution pipeline summary */
export const MaintenanceSummarySchema = z.object({
  success: z.boolean(),
  partial: z.boolean(),
  startedAt: z.iso.datetime(),
  completedAt: z.iso.datetime(),
  durationMs: z.number().int(),
  deadlineMs: z.number().int().max(8000),
  phases: z.record(z.string(), MaintenancePhaseSummarySchema),
});

/** Schema for standardized simple error responses */
export const ErrorResponseSchema = z.object({
  error: z.string(),
});

/** Schema for persisted BlogDraft entity */
export const BlogDraftSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  dek: z.string(),
  body: z.string(),
  pillar: z.string(),
  tags: z.string(),
  published: z.literal(false),
  reading_time_minutes: z.number().int().min(1).nullable().optional(),
  hero_image_url: blogDraftHeroImageUrl,
  created_at: z.iso.datetime(),
  updated_at: z.iso.datetime(),
});

/** Schema for paginated BlogDraft collection */
export const BlogDraftCollectionSchema = z.object({
  data: z.array(BlogDraftSchema),
  pagination: z.object({
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1).max(100),
    total: z.number().int().min(0),
  }),
});

/** Schema for BlogDraft create response */
export const BlogDraftCreateResponseSchema = z.object({
  success: z.literal(true),
  data: BlogDraftSchema,
});

/** Schema for BlogDraft read response */
export const BlogDraftReadResponseSchema = z.object({
  data: BlogDraftSchema,
});

/** Schema for BlogDraft update response */
export const BlogDraftUpdateResponseSchema = z.object({
  success: z.literal(true),
  data: BlogDraftSchema,
});

/** Schema for Feedback POST response */
export const FeedbackPostResponseSchema = z.object({
  success: z.boolean(),
  message: z.string(),
  feedback: z.object({
    id: z.string(),
    caseStudySlug: z.string(),
    takeaways: z.array(z.string()),
    comments: z.string(),
    createdAt: z.iso.datetime(),
  }),
});

/** Schema for Reaction counts breakdown */
export const ReactionCountsSchema = z.object({
  insightful: z.number().int(),
  mind_blowing: z.number().int(),
  actionable: z.number().int(),
  thorough: z.number().int(),
});

/** Schema for Reaction GET response */
export const ReactionGetResponseSchema = z.object({
  success: z.boolean(),
  caseStudySlug: z.string(),
  counts: ReactionCountsSchema,
  userReactions: z.array(z.string()),
});

/** Schema for Reaction POST response */
export const ReactionPostResponseSchema = z.object({
  success: z.boolean(),
  reactionType: z.enum(ALLOWED_REACTIONS),
  counts: ReactionCountsSchema,
  userReactions: z.array(z.string()),
});

/** Schema for Blog Post Reaction GET response */
export const BlogPostReactionGetResponseSchema = z.object({
  success: z.boolean(),
  blogPostSlug: z.string(),
  counts: ReactionCountsSchema,
  userReactions: z.array(z.string()),
});

/** Schema for BlogDraft delete response */
export const BlogDraftDeleteResponseSchema = z.object({
  success: z.literal(true),
  data: z.object({
    id: z.string(),
  }),
});

/** Schema for Project Image upload response */
export const ProjectImageUploadResponseSchema = z.object({
  success: z.literal(true),
  data: z.object({
    slug: z.string(),
    hero_image_url: z.string(),
    key: z.string(),
  }),
});

/** Schema for Project Image delete response */
export const ProjectImageDeleteResponseSchema = z.object({
  success: z.literal(true),
  data: z.object({
    slug: z.string(),
    hero_image_url: z.null(),
  }),
});

/** Schema for CaseStudy POST response */
export const CaseStudyPostResponseSchema = z.object({
  success: z.boolean(),
  data: z.object({
    id: z.string(),
    slug: z.string(),
    title: z.string(),
    primary_language: z.string(),
    editorial_content: z.string(),
    architectural_narrative: z.string(),
    published: z.boolean(),
    tags: z.string(),
    created_at: z.iso.datetime().optional(),
  }),
});

/** Schema for Telemetry POST response */
export const TelemetryPostResponseSchema = z.object({
  success: z.boolean(),
  durable: z.boolean(),
  event: z.object({
    id: z.string(),
    projectSlug: z.string(),
    eventType: z.string(),
    createdAt: z.iso.datetime(),
  }),
});

/** Schema for Telemetry sync cron response */
export const TelemetrySyncResponseSchema = z.object({
  success: z.boolean(),
  processed: z.number().int(),
  inserted: z.number().int().optional(),
  reactions: z
    .object({
      processed: z.number().int(),
      inserted: z.number().int(),
    })
    .optional(),
  maintenance: MaintenanceSummarySchema.optional(),
});

/**
 * Schema for route parameters targeting a specific project/case study slug.
 */
export const ProjectSlugParamSchema = z.object({
  slug: z.string().trim().min(1, "Project slug is required"),
});

/**
 * Collapses a Zod validation error into one message per top-level field, the
 * shape client forms render inline beside each input. Nested issues (such as
 * `tags[2]`) are reported under their owning field, and the first issue for a
 * field wins so messages follow the schema's declaration order. Issues not
 * tied to a field are omitted; read `error.issues` for those.
 *
 * @param error - The error from a failed `safeParse` of a form schema.
 * @returns A map from field name to its first validation message.
 */
export function toFieldErrors(error: z.ZodError): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const field = issue.path[0];
    if (typeof field !== "string" || field in fieldErrors) continue;
    fieldErrors[field] = issue.message;
  }
  return fieldErrors;
}

/**
 * Response of `GET /api/version`: which commit the serving deployment was
 * built from (#2534). Every field is public build metadata.
 */
export const VersionResponseSchema = z.object({
  /** Full commit SHA, or "unknown" outside a Vercel build. */
  sha: z.string(),
  /** Branch the deployment was built from, or null outside a Vercel build. */
  ref: z.string().nullable(),
  /** Vercel environment: production, preview or development; null locally. */
  env: z.enum(["production", "preview", "development"]).nullable(),
  /** ISO 8601 build time, or null outside a build. */
  builtAt: z.string().nullable(),
});
export type VersionResponse = z.infer<typeof VersionResponseSchema>;
