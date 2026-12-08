/**
 * An independent reference for DEMO-301's ADSL population flags (#3538).
 * SYNTHETIC: it reads only the synthetic DEMO-301 datasets a test passes in.
 *
 * Written from the rule in adr/0069-demo-301-analysis-derivation-policy.md
 * alone, without reading the pipeline's ADSL code, and importing nothing
 * from lib/:
 *
 * - SAFFL is "Y" when the subject was dosed: EX holds a record with a full
 *   start date (YYYY-MM-DD).
 * - ITTFL, DEMO-301's Full Analysis Set, is "Y" when the subject was
 *   randomized and dosed. Randomization is read from DS, as the
 *   RANDOMIZED protocol milestone, not from DM's planned arm, so the two
 *   implementations reach "randomized" through different variables.
 *
 * Each input is an array of plain records, one object per row, keyed by
 * variable name. The output has one entry per DM subject, in DM order.
 */

/** A full ISO 8601 date, the only form that dates a dose. */
const FULL_DATE = /^\d{4}-\d{2}-\d{2}/;

/**
 * @typedef {Record<string, string | number | null>} Row
 * @typedef {{ USUBJID: string, SAFFL: "Y" | "N", ITTFL: "Y" | "N" }} Flags
 */

/**
 * @param {{ dm: readonly Row[], ex: readonly Row[], ds: readonly Row[] }} sdtm
 * @param {{ dosed?: (subject: string, exposure: readonly Row[], randomized: boolean) => boolean }} [options]
 *   `dosed` replaces the dosing rule; a test uses it to seed a defect.
 * @returns {Flags[]}
 */
export function referenceAdslFlags({ dm, ex, ds }, options = {}) {
  const exposure = new Map();
  for (const row of ex) {
    const subject = String(row.USUBJID);
    exposure.set(subject, [...(exposure.get(subject) ?? []), row]);
  }
  const randomizedSubjects = new Set(
    ds
      .filter(
        (row) =>
          row.DSCAT === "PROTOCOL MILESTONE" && row.DSDECOD === "RANDOMIZED"
      )
      .map((row) => String(row.USUBJID))
  );
  const dosedRule =
    options.dosed ??
    ((_subject, records) =>
      records.some((row) => FULL_DATE.test(String(row.EXSTDTC ?? ""))));
  return dm.map((row) => {
    const subject = String(row.USUBJID);
    const randomized = randomizedSubjects.has(subject);
    const dosed = dosedRule(subject, exposure.get(subject) ?? [], randomized);
    return {
      USUBJID: subject,
      SAFFL: dosed ? "Y" : "N",
      ITTFL: dosed && randomized ? "Y" : "N",
    };
  });
}
