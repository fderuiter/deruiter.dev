import { prisma } from "@/lib/db";
import { createFailure, createSuccess } from "@/lib/services/service-result";
import { GetCaseStudyBySlugHandler } from "../get-case-study-by-slug/handler";
import type { GetCaseStudyBySlugSpec } from "../get-case-study-by-slug/spec";
import { isPrismaUniqueViolation } from "../shared";
import {
  SubmitCaseStudyFeedbackInputSchema,
  type SubmitCaseStudyFeedbackInput,
  type SubmitCaseStudyFeedbackResult,
  type SubmitCaseStudyFeedbackSpec,
} from "./spec";

export interface CaseStudyFeedbackStoredRow {
  id: string;
  caseStudySlug: string;
  comments: string;
  createdAt: Date | string;
}

export interface SubmitCaseStudyFeedbackPrismaPort {
  findFirst(args: {
    where:
      | { connectionHash: string; operationKey: string }
      | {
          caseStudySlug: string;
          connectionHash: string;
          createdAt: { gte: Date };
        };
  }): Promise<CaseStudyFeedbackStoredRow | null>;
  create(args: {
    data: {
      caseStudySlug: string;
      takeaways: string;
      comments: string;
      connectionHash: string;
      operationKey?: string;
    };
  }): Promise<CaseStudyFeedbackStoredRow>;
}

export interface SubmitCaseStudyFeedbackTxContext {
  feedback: SubmitCaseStudyFeedbackPrismaPort;
  acquireLock: (lockKey: string) => Promise<void>;
}

export type SubmitCaseStudyFeedbackTransactionRunner = <T>(
  fn: (tx: SubmitCaseStudyFeedbackTxContext) => Promise<T>
) => Promise<T>;

export interface SubmitCaseStudyFeedbackDeps {
  feedback?: SubmitCaseStudyFeedbackPrismaPort;
  getCaseStudyBySlug?: GetCaseStudyBySlugSpec;
  runInTransaction?: SubmitCaseStudyFeedbackTransactionRunner;
}

export class SubmitCaseStudyFeedbackHandler implements SubmitCaseStudyFeedbackSpec {
  private readonly feedback: SubmitCaseStudyFeedbackPrismaPort;
  private readonly getCaseStudyBySlug: GetCaseStudyBySlugSpec;
  private readonly runInTransaction: SubmitCaseStudyFeedbackTransactionRunner;

  constructor(deps: SubmitCaseStudyFeedbackDeps = {}) {
    this.feedback =
      deps.feedback ??
      (prisma.caseStudyFeedback as unknown as SubmitCaseStudyFeedbackPrismaPort);
    this.getCaseStudyBySlug =
      deps.getCaseStudyBySlug ?? new GetCaseStudyBySlugHandler();
    if (deps.runInTransaction) {
      this.runInTransaction = deps.runInTransaction;
    } else if (deps.feedback) {
      const injectedFeedback = deps.feedback;
      this.runInTransaction = async (fn) =>
        fn({
          feedback: injectedFeedback,
          acquireLock: async () => {},
        });
    } else {
      this.runInTransaction = (fn) =>
        prisma.$transaction((tx) =>
          fn({
            feedback:
              tx.caseStudyFeedback as unknown as SubmitCaseStudyFeedbackPrismaPort,
            acquireLock: (lockKey: string) =>
              tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`.then(
                () => undefined
              ),
          })
        );
    }
  }

  async execute(
    input: SubmitCaseStudyFeedbackInput
  ): Promise<SubmitCaseStudyFeedbackResult> {
    const parsed = SubmitCaseStudyFeedbackInputSchema.safeParse(input);
    if (!parsed.success) {
      return createFailure(
        "INVALID_FEEDBACK_INPUT",
        parsed.error.issues[0]?.message ?? "Invalid feedback submission",
        { recoverable: false, details: parsed.error.issues }
      );
    }

    const { caseStudySlug, takeaways, comments, connectionHash, operationKey } =
      parsed.data;

    const accepted = (
      row: CaseStudyFeedbackStoredRow,
      replayed: boolean
    ): SubmitCaseStudyFeedbackResult =>
      createSuccess({
        replayed,
        message: "Feedback submitted successfully",
        feedback: {
          id: row.id,
          caseStudySlug: row.caseStudySlug,
          takeaways,
          comments: row.comments,
          createdAt: row.createdAt,
        },
      });

    const findReplay = (port: SubmitCaseStudyFeedbackPrismaPort) =>
      operationKey
        ? port.findFirst({
            where: { connectionHash, operationKey },
          })
        : Promise.resolve(null);

    try {
      const caseStudyResult = await this.getCaseStudyBySlug.execute({
        slug: caseStudySlug,
      });
      if (!caseStudyResult.success || !caseStudyResult.data) {
        return createFailure(
          "CASE_STUDY_NOT_FOUND",
          `Published case study "${caseStudySlug}" was not found.`,
          {
            recoverable: false,
            ...(caseStudyResult.success
              ? {}
              : { details: caseStudyResult.error }),
          }
        );
      }

      const lockKey = `case-study-feedback:${caseStudySlug}:${connectionHash}`;

      return await this.runInTransaction(async ({ feedback, acquireLock }) => {
        await acquireLock(lockKey);

        const replay = await findReplay(feedback);
        if (replay) return accepted(replay, true);

        const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
        const existing = await feedback.findFirst({
          where: {
            caseStudySlug,
            connectionHash,
            createdAt: { gte: oneHourAgo },
          },
        });

        if (existing) {
          return createFailure(
            "RATE_LIMITED",
            "Feedback already submitted for this case study. Please try again later.",
            { recoverable: true }
          );
        }

        const created = await feedback.create({
          data: {
            caseStudySlug,
            takeaways: JSON.stringify(takeaways),
            comments,
            connectionHash,
            ...(operationKey ? { operationKey } : {}),
          },
        });
        return accepted(created, false);
      });
    } catch (dbErr) {
      if (operationKey && isPrismaUniqueViolation(dbErr)) {
        try {
          const winner = await findReplay(this.feedback);
          if (winner) return accepted(winner, true);
        } catch (replayErr) {
          return createFailure(
            "STORAGE_UNAVAILABLE",
            "Case study feedback storage is temporarily unavailable.",
            { recoverable: true, details: replayErr }
          );
        }
      }
      return createFailure(
        "STORAGE_UNAVAILABLE",
        "Case study feedback storage is temporarily unavailable.",
        { recoverable: true, details: dbErr }
      );
    }
  }
}
