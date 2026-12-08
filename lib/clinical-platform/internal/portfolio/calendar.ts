/**
 * Calendar arithmetic for the portfolio generator. Dates are whole UTC days
 * since the Unix epoch and timestamps are whole UTC minutes, so every value
 * is an integer and formats the same in every time zone.
 */

const MS_PER_DAY = 86_400_000;
const MS_PER_MINUTE = 60_000;

/** Minutes in one day. */
export const MINUTES_PER_DAY = 1_440;

/** Day number of an ISO 8601 date (`YYYY-MM-DD`). */
export function toDay(iso: string): number {
  const year = Number(iso.slice(0, 4));
  const month = Number(iso.slice(5, 7));
  const day = Number(iso.slice(8, 10));
  return Date.UTC(year, month - 1, day) / MS_PER_DAY;
}

/** ISO 8601 date of a day number. */
export function isoDate(day: number): string {
  return new Date(day * MS_PER_DAY).toISOString().slice(0, 10);
}

/** ISO 8601 UTC timestamp, to the minute, of a minute number. */
export function isoMinute(minute: number): string {
  return `${new Date(minute * MS_PER_MINUTE).toISOString().slice(0, 16)}:00Z`;
}

/** Calendar quarter label, for example `2026-Q3`, of a day number. */
export function quarterOf(day: number): string {
  const iso = isoDate(day);
  const quarter = Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1;
  return `${iso.slice(0, 4)}-Q${quarter}`;
}

/** Day number of the first day of the quarter after the one holding `day`. */
export function nextQuarterStart(day: number): number {
  const date = new Date(day * MS_PER_DAY);
  const year = date.getUTCFullYear();
  const month = Math.floor(date.getUTCMonth() / 3) * 3 + 3;
  return Date.UTC(year, month, 1) / MS_PER_DAY;
}

/**
 * Fictional public holidays, as `MM-DD`, that every ordinary site in the
 * portfolio closes for (#2958). They are invented so that no real country's
 * calendar is implied, and none falls next to another, so a site is never
 * closed for more than three days in a row.
 */
export const SITE_HOLIDAYS: readonly string[] = [
  "02-17", // Founding Day
  "04-21", // Spring Day
  "06-24", // Midsummer Day
  "09-29", // Harvest Day
  "12-27", // Winter Day
];

const HOLIDAY_SET = new Set(SITE_HOLIDAYS);

/** Day of the week of a day number, 0 for Sunday to 6 for Saturday. */
export function weekdayOf(day: number): number {
  // Day 0, 1970-01-01, was a Thursday.
  return (((day + 4) % 7) + 7) % 7;
}

/** Whether an ordinary site is closed on a day: a weekend or a holiday. */
export function isSiteClosed(day: number): boolean {
  const weekday = weekdayOf(day);
  return (
    weekday === 0 || weekday === 6 || HOLIDAY_SET.has(isoDate(day).slice(5))
  );
}

/**
 * The open day nearest `day` within `[earliest, latest]`, the earlier one on
 * a tie, or `null` when every day in the range is closed. `day` itself is
 * returned when it is open and in range.
 */
export function nearestOpenDay(
  day: number,
  earliest: number,
  latest: number
): number | null {
  const reach = Math.max(day - earliest, latest - day);
  for (let distance = 0; distance <= reach; distance += 1) {
    for (const candidate of [day - distance, day + distance]) {
      if (
        candidate >= earliest &&
        candidate <= latest &&
        !isSiteClosed(candidate)
      ) {
        return candidate;
      }
    }
  }
  return null;
}
