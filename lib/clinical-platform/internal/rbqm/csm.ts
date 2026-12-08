/**
 * Central statistical monitoring (#2631): each site of a study tested
 * against its peers, the study's other sites, on gold data only. Every
 * test is one-sided in the direction that points at a data integrity or
 * reporting problem, and the study's p-values are adjusted together by
 * Benjamini-Hochberg, so the false discovery rate holds across sites and
 * tests at once.
 *
 * Each test compares like with like. Sites differ legitimately in how fast
 * they enter data, so no test asks a site to match its peers' entry lag;
 * the schedule and the query, deviation and adverse event rates are the
 * study's own, so those are what a site is held to.
 */
import type {
  CsmExclusion,
  CsmResult,
  CsmRun,
  Warehouse,
  WarehouseRow,
} from "../../types";
import { CSM_TESTS } from "./library";
import {
  benjaminiHochberg,
  chiSquareCdf,
  fCdf,
  invertMatrix,
  mean,
  poissonCdf,
  regularizedBeta,
} from "./stats";

/** Entered visits a site needs before it is tested. */
export const CSM_MIN_SITE_VISITS = 10;
/** Sites with enough data a study needs before its sites are tested against each other. */
export const CSM_MIN_SITES = 6;
/** The default false discovery rate. */
export const CSM_DEFAULT_FDR = 0.05;

/** Measures in the KRI profile, in vector order. */
const PROFILE_MEASURES = 4;
/**
 * Scheduled (windowed) visits a site needs before its on-day share enters
 * the KRI profile. With fewer, the share moves in steps of a half or a
 * third, and two on-day visits out of two read as a profile far from every
 * peer (#3221).
 */
const MIN_PROFILE_SCHEDULED_VISITS = 10;

/** ISO days of the week that sites are closed: Saturday and Sunday. */
const WEEKEND_ISO_DAYS = new Set([6, 7]);

/** Hours in a day, the entry-hour test's categories. */
const HOURS = 24;
/**
 * Entries a pool of adjacent hours must expect before the chi-square
 * approximation is trusted (Cochran's rule).
 */
const MIN_EXPECTED_PER_POOL = 5;

/**
 * The vital sign columns of `gold.fct_vital_sign`, each with whether it is
 * recorded as a whole number, so its last digit is tested (#2957).
 */
const VITAL_SIGN_COLUMNS: readonly (readonly [string, boolean])[] = [
  ["systolic_bp_mmhg", true],
  ["diastolic_bp_mmhg", true],
  ["pulse_bpm", true],
  ["weight_kg", false],
];
/** Last digits, the digit test's categories. */
const DIGITS = 10;
/**
 * Readings the digit test needs: 5 expected in each of the ten digits
 * (Cochran's rule).
 */
const MIN_DIGIT_READINGS = DIGITS * MIN_EXPECTED_PER_POOL;
/**
 * Repeat readings (degrees of freedom within subjects) the variability test
 * needs before its variance estimate means anything.
 */
const MIN_REPEAT_READINGS = 10;

/** Spread of readings within subjects, for one vital sign at one site. */
interface WithinSpread {
  /** Sum of squared deviations from each subject's own mean. */
  readonly ss: number;
  /** Readings less one per subject. */
  readonly df: number;
}

interface SiteData {
  readonly siteId: string;
  /** Visits made, entered or not. */
  readonly visits: number;
  /** Visits whose data was entered. */
  readonly entered: number;
  readonly queries: number;
  readonly deviations: number;
  readonly adverseEvents: number;
  /** Entry lags in days of the entered visits. */
  readonly lags: readonly number[];
  /** Visits made to planned visits that have a window, by planned visit. */
  readonly scheduled: ReadonlyMap<string, number>;
  /** Of those, the visits made exactly on their planned day. */
  readonly onDay: ReadonlyMap<string, number>;
  /** Entered visits by the UTC hour their data was entered, 0 to 23. */
  readonly entryHours: readonly number[];
  /** Visits made with a known date (#3429). */
  readonly dated: number;
  /** Of those, the visits made on a weekend or public holiday (#3429). */
  readonly closedDay: number;
  /** Whole-number vital sign readings by last digit, 0 to 9 (#2957). */
  readonly lastDigits: readonly number[];
  /** Within-subject spread of the readings, by vital sign (#2957). */
  readonly vitalSpread: ReadonlyMap<string, WithinSpread>;
}

interface Draft {
  readonly testId: string;
  readonly siteId: string;
  readonly n: number;
  readonly statistic: number;
  readonly pValue: number;
  readonly detail: string;
}

interface Tally {
  visits: number;
  entered: number;
  queries: number;
  deviations: number;
  adverseEvents: number;
  lags: number[];
  offsets: { plannedVisit: string; offset: number }[];
  entryHours: number[];
  dated: number;
  closedDay: number;
  lastDigits: number[];
  /** Readings by vital sign column, then by subject. */
  vitals: Map<string, Map<string, number[]>>;
}

const num = (row: WarehouseRow, column: string): number | null => {
  const value = row[column];
  return typeof value === "number" ? value : null;
};

const fixed = (value: number, digits = 1) => value.toFixed(digits);
const clamp01 = (p: number) => (p < 0 ? 0 : p > 1 ? 1 : p);
const sum = (values: Iterable<number>) => {
  let total = 0;
  for (const v of values) total += v;
  return total;
};
const add = (map: Map<string, number>, key: string, by = 1) =>
  map.set(key, (map.get(key) ?? 0) + by);

/** Pooled spread of each subject's readings about the subject's own mean. */
function withinSpread(subjects: Iterable<readonly number[]>): WithinSpread {
  let ss = 0;
  let df = 0;
  for (const values of subjects) {
    const centre = sum(values) / values.length;
    ss += sum(values.map((v) => (v - centre) ** 2));
    df += values.length - 1;
  }
  return { ss, df };
}

/** Gathers what the tests read, per site of one study. */
function siteData(warehouse: Warehouse, studyKey: number): SiteData[] {
  const siteIdOf = new Map<unknown, string>(
    warehouse.tables["gold.dim_site"].map((s) => [
      s.site_key,
      String(s.site_id),
    ])
  );
  const closedDays = new Set<unknown>(
    warehouse.tables["gold.dim_date"]
      .filter(
        (d) =>
          WEEKEND_ISO_DAYS.has(Number(d.iso_day_of_week)) ||
          d.is_public_holiday === true
      )
      .map((d) => d.date_key)
  );
  const tallies = new Map<string, Tally>();
  const of = (siteKey: unknown): Tally => {
    const siteId = siteIdOf.get(siteKey);
    if (siteId === undefined) throw new Error(`unknown site key ${siteKey}`);
    let tally = tallies.get(siteId);
    if (tally === undefined) {
      tally = {
        visits: 0,
        entered: 0,
        queries: 0,
        deviations: 0,
        adverseEvents: 0,
        lags: [],
        offsets: [],
        entryHours: Array.from({ length: HOURS }, () => 0),
        dated: 0,
        closedDay: 0,
        lastDigits: Array.from({ length: DIGITS }, () => 0),
        vitals: new Map(),
      };
      tallies.set(siteId, tally);
    }
    return tally;
  };
  // A planned visit that is never off its planned day anywhere in the study
  // (screening, the anchor visit) has no window, so it says nothing about
  // how a site keeps to its schedule.
  const windowed = new Set<string>();
  for (const visit of warehouse.tables["gold.fct_visit"]) {
    if (visit.study_key !== studyKey || visit.visit_status === "missed")
      continue;
    const tally = of(visit.site_key);
    tally.visits += 1;
    const plannedVisit = String(visit.planned_visit_id);
    const offset = num(visit, "day_offset");
    if (offset !== null) {
      tally.offsets.push({ plannedVisit, offset });
      if (offset !== 0) windowed.add(plannedVisit);
    }
    const lag = num(visit, "entry_lag_days");
    if (lag !== null) {
      tally.entered += 1;
      tally.lags.push(lag);
    }
    const hour = num(visit, "entry_hour");
    if (hour !== null) tally.entryHours[hour] += 1;
    const dateKey = num(visit, "visit_date_key");
    if (dateKey !== null) {
      tally.dated += 1;
      if (closedDays.has(dateKey)) tally.closedDay += 1;
    }
  }
  for (const query of warehouse.tables["gold.fct_query"]) {
    if (query.study_key === studyKey) of(query.site_key).queries += 1;
  }
  for (const deviation of warehouse.tables["gold.fct_deviation"]) {
    if (deviation.study_key === studyKey)
      of(deviation.site_key).deviations += 1;
  }
  for (const event of warehouse.tables["gold.fct_adverse_event"]) {
    if (event.study_key === studyKey) of(event.site_key).adverseEvents += 1;
  }
  for (const visit of warehouse.tables["gold.fct_vital_sign"]) {
    if (visit.study_key !== studyKey) continue;
    const tally = of(visit.site_key);
    const subject = String(visit.subject_id);
    for (const [column, wholeNumber] of VITAL_SIGN_COLUMNS) {
      const value = num(visit, column);
      if (value === null) continue;
      if (wholeNumber)
        tally.lastDigits[Math.abs(Math.round(value)) % DIGITS] += 1;
      let bySubject = tally.vitals.get(column);
      if (bySubject === undefined) {
        bySubject = new Map();
        tally.vitals.set(column, bySubject);
      }
      bySubject.set(subject, [...(bySubject.get(subject) ?? []), value]);
    }
  }
  return [...tallies.entries()]
    .map(([siteId, tally]) => {
      const scheduled = new Map<string, number>();
      const onDay = new Map<string, number>();
      for (const { plannedVisit, offset } of tally.offsets) {
        if (!windowed.has(plannedVisit)) continue;
        add(scheduled, plannedVisit);
        if (offset === 0) add(onDay, plannedVisit);
      }
      return {
        siteId,
        visits: tally.visits,
        entered: tally.entered,
        queries: tally.queries,
        deviations: tally.deviations,
        adverseEvents: tally.adverseEvents,
        lags: tally.lags,
        scheduled,
        onDay,
        entryHours: tally.entryHours,
        dated: tally.dated,
        closedDay: tally.closedDay,
        lastDigits: tally.lastDigits,
        vitalSpread: new Map(
          [...tally.vitals].map(([test, bySubject]) => [
            test,
            withinSpread(bySubject.values()),
          ])
        ),
      };
    })
    .sort((a, b) => (a.siteId < b.siteId ? -1 : 1));
}

/** A count against the peer rate times the site's exposure, lower tail. */
function underReporting(
  testId: string,
  site: SiteData,
  peers: readonly SiteData[],
  count: (s: SiteData) => number,
  exposure: (s: SiteData) => number,
  [one, many]: readonly [string, string],
  per: string
): Draft | CsmExclusion {
  const peerCount = sum(peers.map(count));
  const peerExposure = sum(peers.map(exposure));
  if (peerCount === 0 || peerExposure === 0) {
    return {
      siteId: site.siteId,
      testId,
      reason: `The site's peers report no ${many}, so there is no rate to compare against.`,
    };
  }
  const rate = peerCount / peerExposure;
  const expected = rate * exposure(site);
  const observed = count(site);
  return {
    testId,
    siteId: site.siteId,
    n: exposure(site),
    statistic: observed,
    pValue: clamp01(poissonCdf(observed, expected)),
    detail: `${observed} ${observed === 1 ? one : many} over ${exposure(site)} ${per}; the peer rate of ${fixed(rate * 100)} per 100 predicts ${fixed(expected)}.`,
  };
}

/**
 * Visits on their exact planned day against the peers' rate for each
 * planned visit, upper tail. The Poisson tail is conservative for a sum of
 * Bernoulli trials: its variance is the mean, which is more than theirs.
 */
function exactDayVisits(
  testId: string,
  site: SiteData,
  peers: readonly SiteData[]
): Draft | CsmExclusion {
  let expected = 0;
  let observed = 0;
  let n = 0;
  for (const [plannedVisit, count] of site.scheduled) {
    const peerVisits = sum(
      peers.map((p) => p.scheduled.get(plannedVisit) ?? 0)
    );
    if (peerVisits === 0) continue;
    const peerOnDay = sum(peers.map((p) => p.onDay.get(plannedVisit) ?? 0));
    expected += (count * peerOnDay) / peerVisits;
    observed += site.onDay.get(plannedVisit) ?? 0;
    n += count;
  }
  if (n === 0) {
    return {
      siteId: site.siteId,
      testId,
      reason:
        "The site has made no visits with a window that its peers also made.",
    };
  }
  const pValue = observed === 0 ? 1 : 1 - poissonCdf(observed - 1, expected);
  return {
    testId,
    siteId: site.siteId,
    n,
    statistic: observed,
    pValue: clamp01(pValue),
    detail: `${observed} of ${n} scheduled visits on their exact planned day; the peers' rates predict ${fixed(expected)}.`,
  };
}

/**
 * Visits on weekends and public holidays against the peers' pooled share,
 * upper tail of a binomial count (#3429). Ordinary sites are closed on those
 * days, so their share is near zero; half a visit is added to the peers'
 * count and one to their total (a Jeffreys-style correction) so a share of
 * exactly zero still gives a rate, and a site is not flagged for a single
 * such visit when its peers happen to have none.
 */
function closedDayVisits(
  testId: string,
  site: SiteData,
  peers: readonly SiteData[]
): Draft | CsmExclusion {
  const n = site.dated;
  const peerDated = sum(peers.map((p) => p.dated));
  if (n === 0 || peerDated === 0) {
    return {
      siteId: site.siteId,
      testId,
      reason:
        n === 0
          ? "The site has no visits with a known date."
          : "The site's peers have no visits with a known date, so there is no share to compare against.",
    };
  }
  const peerClosed = sum(peers.map((p) => p.closedDay));
  const rate = (peerClosed + 0.5) / (peerDated + 1);
  const observed = site.closedDay;
  // P(X >= k) for X ~ Binomial(n, rate) is I_rate(k, n - k + 1).
  const pValue =
    observed === 0 ? 1 : regularizedBeta(rate, observed, n - observed + 1);
  return {
    testId,
    siteId: site.siteId,
    n,
    statistic: observed,
    pValue: clamp01(pValue),
    detail: `${observed} of ${n} visits on a weekend or public holiday; the peers' share of ${fixed((peerClosed / peerDated) * 100)}% predicts ${fixed(rate * n)}.`,
  };
}

/**
 * The site's entry hours against the peers' pooled distribution, upper tail
 * of a chi-square goodness of fit. Hours are pooled in clock order until
 * each pool expects at least `MIN_EXPECTED_PER_POOL` entries, and a short
 * remainder joins the last pool, so every pool the statistic divides by has
 * a positive expectation, including hours the peers never enter data in.
 */
function entryHour(
  testId: string,
  site: SiteData,
  peers: readonly SiteData[]
): Draft | CsmExclusion {
  const peerHours = Array.from({ length: HOURS }, (_, h) =>
    sum(peers.map((p) => p.entryHours[h]))
  );
  const peerTotal = sum(peerHours);
  const n = sum(site.entryHours);
  if (peerTotal === 0 || n === 0) {
    return {
      siteId: site.siteId,
      testId,
      reason:
        n === 0
          ? "The site has no entered visits with an entry time."
          : "The site's peers have no entered visits with an entry time, so there is no distribution to compare against.",
    };
  }
  const pools: { observed: number; expected: number }[] = [];
  let observed = 0;
  let expected = 0;
  for (let h = 0; h < HOURS; h++) {
    observed += site.entryHours[h];
    expected += (n * peerHours[h]) / peerTotal;
    if (expected >= MIN_EXPECTED_PER_POOL) {
      pools.push({ observed, expected });
      observed = 0;
      expected = 0;
    }
  }
  const last = pools.at(-1);
  if (last !== undefined) {
    last.observed += observed;
    last.expected += expected;
  }
  if (pools.length < 2) {
    return {
      siteId: site.siteId,
      testId,
      reason: `${n} entered visits expect fewer than ${MIN_EXPECTED_PER_POOL} entries in all but one pool of hours, too few for a chi-square test.`,
    };
  }
  const statistic = sum(
    pools.map((p) => (p.observed - p.expected) ** 2 / p.expected)
  );
  const df = pools.length - 1;
  const busiest = site.entryHours.indexOf(Math.max(...site.entryHours));
  const hh = String(busiest).padStart(2, "0");
  return {
    testId,
    siteId: site.siteId,
    n,
    statistic,
    pValue: clamp01(1 - chiSquareCdf(statistic, df)),
    detail: `${site.entryHours[busiest]} of ${n} entries in the ${hh}:00 UTC hour, against ${fixed((peerHours[busiest] / peerTotal) * 100)}% of the peers' entries; chi-square ${fixed(statistic)} on ${df} degrees of freedom.`,
  };
}

/**
 * Last digits of the site's whole-number vital signs against a uniform
 * spread, upper tail of a chi-square goodness of fit on 9 degrees of
 * freedom. Readings rounded to 0 or 5 leave eight digits nearly empty.
 */
function digitPreference(testId: string, site: SiteData): Draft | CsmExclusion {
  const n = sum(site.lastDigits);
  if (n < MIN_DIGIT_READINGS) {
    return {
      siteId: site.siteId,
      testId,
      reason: `${n} blood pressure and pulse readings; the digit test needs ${MIN_DIGIT_READINGS}, 5 for each last digit.`,
    };
  }
  const expected = n / DIGITS;
  const statistic = sum(
    site.lastDigits.map((o) => (o - expected) ** 2 / expected)
  );
  const df = DIGITS - 1;
  const zeroOrFive = site.lastDigits[0] + site.lastDigits[5];
  return {
    testId,
    siteId: site.siteId,
    n,
    statistic,
    pValue: clamp01(1 - chiSquareCdf(statistic, df)),
    detail: `${zeroOrFive} of ${n} blood pressure and pulse readings end in 0 or 5, against 20% if every last digit is as likely; chi-square ${fixed(statistic)} on ${df} degrees of freedom.`,
  };
}

/**
 * Within-subject variance of the site's vital signs against its peers',
 * lower tail of an F test. Each sign's spread is scaled by the peers'
 * pooled within-subject variance for that sign, so blood pressure, pulse
 * and weight count alike, and the scaled sums pool into one ratio.
 */
function lowVariability(
  testId: string,
  site: SiteData,
  peers: readonly SiteData[]
): Draft | CsmExclusion {
  let scaled = 0;
  let siteDf = 0;
  let peerDf = 0;
  for (const [test, spread] of site.vitalSpread) {
    const peerSpreads = peers.flatMap((p) => p.vitalSpread.get(test) ?? []);
    const pooledSs = sum(peerSpreads.map((p) => p.ss));
    const pooledDf = sum(peerSpreads.map((p) => p.df));
    if (spread.df === 0 || pooledDf === 0 || pooledSs === 0) continue;
    scaled += spread.ss / (pooledSs / pooledDf);
    siteDf += spread.df;
    peerDf += pooledDf;
  }
  if (siteDf < MIN_REPEAT_READINGS) {
    return {
      siteId: site.siteId,
      testId,
      reason: `${siteDf} repeat vital sign readings within subjects; the variability test needs ${MIN_REPEAT_READINGS}.`,
    };
  }
  const ratio = scaled / siteDf;
  return {
    testId,
    siteId: site.siteId,
    n: siteDf,
    statistic: ratio,
    pValue: clamp01(fCdf(ratio, siteDf, peerDf)),
    detail: `Readings vary from visit to visit ${fixed(ratio * 100, 0)}% as much as at peer sites (variance ratio ${fixed(ratio, 2)} on ${siteDf} and ${peerDf} degrees of freedom).`,
  };
}

/** Share of the site's scheduled visits made on their exact planned day. */
function onDayShare(site: SiteData): number {
  const n = sum(site.scheduled.values());
  return n === 0 ? 0 : sum(site.onDay.values()) / n;
}

function profile(site: SiteData): number[] {
  return [
    site.queries / site.entered,
    site.deviations / site.visits,
    mean(site.lags) ?? 0,
    onDayShare(site),
  ];
}

/** Hotelling's T² for one new observation against its peers, upper tail. */
function kriProfile(
  testId: string,
  site: SiteData,
  peers: readonly SiteData[]
): Draft | CsmExclusion {
  const n = peers.length;
  const k = PROFILE_MEASURES;
  if (n < k + 2) {
    return {
      siteId: site.siteId,
      testId,
      reason: `A ${k}-measure profile needs at least ${k + 2} peer sites; the site has ${n}.`,
    };
  }
  const scheduled = sum(site.scheduled.values());
  if (scheduled < MIN_PROFILE_SCHEDULED_VISITS) {
    return {
      siteId: site.siteId,
      testId,
      reason: `${scheduled} scheduled visits with a window; the profile's on-day share needs ${MIN_PROFILE_SCHEDULED_VISITS}.`,
    };
  }
  const rows = peers.map(profile);
  const centre = Array.from(
    { length: k },
    (_, j) => sum(rows.map((r) => r[j])) / n
  );
  const covariance = Array.from({ length: k }, (_, a) =>
    Array.from(
      { length: k },
      (_, b) =>
        sum(rows.map((r) => (r[a] - centre[a]) * (r[b] - centre[b]))) / (n - 1)
    )
  );
  const inverse = invertMatrix(covariance);
  if (inverse === null) {
    return {
      siteId: site.siteId,
      testId,
      reason:
        "The peers' measures are collinear, so the profile's covariance has no inverse.",
    };
  }
  const delta = profile(site).map((v, j) => v - centre[j]);
  const distance = Math.max(
    0,
    sum(
      delta.map((da, a) => sum(delta.map((db, b) => da * inverse[a][b] * db)))
    )
  );
  const f = (distance * n * (n - k)) / ((n + 1) * (n - 1) * k);
  return {
    testId,
    siteId: site.siteId,
    n: site.visits,
    statistic: distance,
    pValue: clamp01(1 - fCdf(f, k, n - k)),
    detail: `Mahalanobis distance ${fixed(Math.sqrt(distance), 2)} from the mean of ${n} peer sites.`,
  };
}

const isExclusion = (d: Draft | CsmExclusion): d is CsmExclusion =>
  "reason" in d;

/**
 * Runs the central statistical monitoring tests on one study's sites.
 *
 * @param warehouse - A warehouse from `buildWarehouse`.
 * @param studyId - The study to monitor.
 * @param fdr - False discovery rate, above 0 and below 1.
 * @returns Every test at every site with enough data, with what was left out and why.
 * @throws RangeError when `fdr` is outside (0, 1); Error for an unknown study.
 */
export function centralMonitoring(
  warehouse: Warehouse,
  studyId: string,
  fdr: number = CSM_DEFAULT_FDR
): CsmRun {
  if (!(fdr > 0 && fdr < 1)) {
    throw new RangeError(`fdr must be between 0 and 1, got ${fdr}`);
  }
  const study = warehouse.tables["gold.dim_study"].find(
    (s) => s.study_id === studyId
  );
  if (study === undefined) throw new Error(`unknown study ${studyId}`);
  const all = siteData(warehouse, Number(study.study_key));
  const excluded: CsmExclusion[] = [];
  const eligible = all.filter((site) => {
    if (site.entered >= CSM_MIN_SITE_VISITS) return true;
    excluded.push({
      siteId: site.siteId,
      testId: null,
      reason: `${site.entered} entered visits; a site needs ${CSM_MIN_SITE_VISITS} to be tested.`,
    });
    return false;
  });
  if (eligible.length < CSM_MIN_SITES) {
    excluded.push({
      siteId: null,
      testId: null,
      reason: `${eligible.length} sites have enough data; comparing sites with each other needs at least ${CSM_MIN_SITES}.`,
    });
    return { fdr, sites: [], results: [], excluded };
  }

  const drafts: Draft[] = [];
  for (const site of eligible) {
    const peers = eligible.filter((p) => p !== site);
    const outcomes = [
      underReporting(
        "csm-query-under-reporting",
        site,
        peers,
        (s) => s.queries,
        (s) => s.entered,
        ["query", "queries"],
        "entered visits"
      ),
      underReporting(
        "csm-deviation-under-reporting",
        site,
        peers,
        (s) => s.deviations,
        (s) => s.visits,
        ["deviation", "deviations"],
        "visits"
      ),
      underReporting(
        "csm-ae-under-reporting",
        site,
        peers,
        (s) => s.adverseEvents,
        (s) => s.entered,
        ["adverse event", "adverse events"],
        "entered visits"
      ),
      exactDayVisits("csm-exact-day-visits", site, peers),
      closedDayVisits("csm-closed-day-visits", site, peers),
      entryHour("csm-entry-hour", site, peers),
      digitPreference("csm-vs-digit-preference", site),
      lowVariability("csm-vs-low-variability", site, peers),
      kriProfile("csm-kri-profile", site, peers),
    ];
    for (const outcome of outcomes) {
      if (isExclusion(outcome)) excluded.push(outcome);
      else drafts.push(outcome);
    }
  }

  const order = new Map(CSM_TESTS.map((t, i) => [t.id, i]));
  const q = benjaminiHochberg(drafts.map((d) => d.pValue));
  const results: CsmResult[] = drafts
    .map((d, i) => ({ ...d, qValue: q[i], flagged: q[i] <= fdr }))
    .sort(
      (a, b) =>
        (a.siteId < b.siteId ? -1 : a.siteId > b.siteId ? 1 : 0) ||
        order.get(a.testId)! - order.get(b.testId)!
    );
  return {
    fdr,
    sites: eligible.map((s) => s.siteId),
    results,
    excluded,
  };
}
