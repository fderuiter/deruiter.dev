import {
  CASE_STUDY_TEMPLATE,
  type CaseStudySections as CaseStudySectionsData,
} from "@/lib/case-studies";
import { InlineMarkdown } from "@/components/ui/InlineMarkdown";

interface CaseStudySectionsProps {
  sections: CaseStudySectionsData;
}

/**
 * Renders a case study's seven template sections in template order
 * (ADR 0075, #3557). Titles come from `lib/case-studies/template/`; a section
 * marked not applicable shows its reason under its title instead of a body.
 */
export function CaseStudySections({ sections }: CaseStudySectionsProps) {
  return (
    <div className="space-y-10" data-testid="case-study-sections">
      {CASE_STUDY_TEMPLATE.map(({ id, title }) => {
        const content = sections[id];
        const headingId = `case-study-section-${id}`;
        return (
          <section
            key={id}
            aria-labelledby={headingId}
            data-section-id={id}
            className="min-w-0 border-t border-zinc-900/50 pt-10"
          >
            <h2
              id={headingId}
              className="text-xl font-bold font-sans text-neutral-100 mb-3"
            >
              {title}
            </h2>
            {content.notApplicable !== undefined ? (
              <p className="text-sm text-muted">
                <span className="font-mono text-xs uppercase tracking-wide text-slate-400 mr-2">
                  Not applicable
                </span>
                {content.notApplicable}
              </p>
            ) : (
              <div className="space-y-4 text-sm md:text-base leading-relaxed text-muted-strong">
                {content.body
                  .split(/\n\s*\n/)
                  .map((paragraph) => paragraph.trim())
                  .filter(Boolean)
                  .map((paragraph, index) => (
                    <p key={index}>
                      <InlineMarkdown text={paragraph} />
                    </p>
                  ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
