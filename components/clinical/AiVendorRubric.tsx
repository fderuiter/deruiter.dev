"use client";

import { useId, useState } from "react";
import {
  REVIEW_RULES,
  RUBRIC_QUESTIONS,
  scoreVendorRubric,
  type RubricAnswer,
} from "@/lib/clinical-ai-governance";

const ANSWERS: readonly {
  readonly value: RubricAnswer;
  readonly label: string;
}[] = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
  { value: "unknown", label: "Unknown" },
];

const TIER_LABEL = Object.fromEntries(
  REVIEW_RULES.tiers.map((tier) => [tier.id, tier.label])
) as Record<(typeof REVIEW_RULES.tiers)[number]["id"], string>;

/**
 * AI vendor-evaluation rubric for `/clinical/ai-governance` (#3551).
 *
 * One radio group per GAMP AI theme. The tier and evidence list update as
 * answers change and are announced in a polite live region. Nothing is
 * stored or sent anywhere: answers live in component state only.
 */
export function AiVendorRubric() {
  const id = useId();
  const [answers, setAnswers] = useState<Record<string, RubricAnswer>>({});
  const result = scoreVendorRubric(answers);
  const answered = Object.keys(answers).length;

  return (
    <div className="min-w-0 border border-white/[0.08] bg-[#13151a] p-5 sm:p-6">
      <h3
        id={`${id}-title`}
        className="break-words text-xl font-semibold tracking-[-0.02em]"
      >
        AI vendor-evaluation rubric
      </h3>
      <p className="mt-2 max-w-3xl break-words text-sm text-slate-300">
        Answer one question per theme for a fictional AI vendor. A question left
        unanswered counts as unknown, and each unknown raises the tier by one
        step.
      </p>

      <div className="mt-6 grid min-w-0 gap-4 md:grid-cols-2">
        {RUBRIC_QUESTIONS.map((question) => (
          <fieldset
            key={question.id}
            className="min-w-0 border border-white/[0.08] p-4"
          >
            <legend className="break-words px-1 font-mono text-xs uppercase tracking-[0.14em] text-amber-400">
              {question.theme}
            </legend>
            <p
              id={`${id}-${question.id}-q`}
              className="break-words text-sm text-slate-200"
            >
              {question.question}
            </p>
            <div
              role="radiogroup"
              aria-labelledby={`${id}-${question.id}-q`}
              className="mt-3 flex min-w-0 flex-wrap gap-2"
            >
              {ANSWERS.map((answer) => {
                const inputId = `${id}-${question.id}-${answer.value}`;
                return (
                  <label
                    key={answer.value}
                    htmlFor={inputId}
                    className="inline-flex min-h-11 cursor-pointer items-center gap-2 border border-white/[0.08] px-3 text-sm text-slate-200 active:scale-[0.98] has-[:checked]:border-amber-500 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-amber-400"
                  >
                    <input
                      id={inputId}
                      type="radio"
                      name={`${id}-${question.id}`}
                      value={answer.value}
                      checked={answers[question.id] === answer.value}
                      onChange={() =>
                        setAnswers((previous) => ({
                          ...previous,
                          [question.id]: answer.value,
                        }))
                      }
                      className="accent-amber-500"
                    />
                    {answer.label}
                  </label>
                );
              })}
            </div>
          </fieldset>
        ))}
      </div>

      <div
        role="status"
        aria-live="polite"
        data-testid="vendor-rubric-result"
        className="mt-6 min-w-0 border-l-2 border-amber-500 pl-4"
      >
        <p className="break-words text-base text-slate-100">
          Tier: <strong>{TIER_LABEL[result.tier]}</strong>
          {result.tier !== result.baseTier
            ? ` (raised from ${TIER_LABEL[result.baseTier].toLowerCase()} by ${result.unknownCount} unknown ${result.unknownCount === 1 ? "answer" : "answers"})`
            : ""}
        </p>
        <p className="mt-1 font-mono text-xs text-slate-400">
          {answered} of {RUBRIC_QUESTIONS.length} questions answered
        </p>
        {result.evidenceToRequest.length > 0 ? (
          <>
            <p className="mt-3 text-sm text-slate-300">Evidence to request:</p>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-300">
              {result.evidenceToRequest.map((item) => (
                <li key={item} className="break-words">
                  {item}
                  {result.missingEvidence.includes(item) ? " (missing)" : ""}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="mt-3 text-sm text-slate-300">
            Every theme answered yes. Ask for the evidence anyway before relying
            on the answers.
          </p>
        )}
      </div>
    </div>
  );
}
