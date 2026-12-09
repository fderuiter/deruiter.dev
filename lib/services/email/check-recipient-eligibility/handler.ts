import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { createFailure, createSuccess } from "../../service-result";
import type {
  CheckRecipientEligibilityInput,
  CheckRecipientEligibilityResult,
  CheckRecipientEligibilitySpec,
} from "./spec";
import { CheckRecipientEligibilityInputSchema } from "./spec";

export interface CheckRecipientEligibilityPrismaPort {
  suppressionList: {
    findMany(args: {
      where: { email: { in: string[] } };
      select: { email: true; reason: true };
    }): Promise<Array<{ email?: string; reason: string }>>;
  };
}

export interface CheckRecipientEligibilityDeps {
  prisma?: CheckRecipientEligibilityPrismaPort;
}

export class CheckRecipientEligibilityHandler implements CheckRecipientEligibilitySpec {
  private readonly db: CheckRecipientEligibilityPrismaPort;

  constructor(deps?: CheckRecipientEligibilityDeps) {
    this.db = deps?.prisma ?? prisma;
  }

  async execute(
    input: CheckRecipientEligibilityInput
  ): Promise<CheckRecipientEligibilityResult> {
    const parsed = CheckRecipientEligibilityInputSchema.safeParse(input);
    if (!parsed.success) {
      return createFailure(
        "INVALID_INPUT",
        "At least one recipient email is required",
        { recoverable: false, details: parsed.error }
      );
    }

    const recipients = Array.isArray(parsed.data.recipients)
      ? parsed.data.recipients
      : [parsed.data.recipients];

    const normalized = Array.from(
      new Set(recipients.map((recipient) => recipient.toLowerCase().trim()))
    );

    try {
      const records = await this.db.suppressionList.findMany({
        where: { email: { in: normalized } },
        select: { email: true, reason: true },
      });

      if (records.length > 0) {
        const reasonByEmail = new Map<string, string>();
        for (const record of records) {
          if (typeof record.email === "string") {
            reasonByEmail.set(record.email.toLowerCase().trim(), record.reason);
          }
        }
        const matchedReason =
          normalized.map((email) => reasonByEmail.get(email)).find(Boolean) ??
          records[0].reason;
        return createSuccess({
          status: "suppressed",
          reason: matchedReason,
        });
      }

      return createSuccess({ status: "eligible" });
    } catch (err) {
      logger.error(
        "Suppression lookup failed; recipient eligibility unknown:",
        err
      );
      return createSuccess({
        status: "unknown",
        code: "SUPPRESSION_LOOKUP_FAILED",
      });
    }
  }
}
