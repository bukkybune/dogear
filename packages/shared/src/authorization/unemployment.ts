// The unemployment counter: an estimate of the days SEVIS would count, from
// the user's periods and jobs. Derived every time, never stored. All rules
// come from rules.ts; all dates are calendar days (days.ts).
//
// How a day is decided: from the period start (day 1) through today or the
// end date, whichever is earlier, a day is "employed" when the qualifying
// jobs that day reach 20 hours a week. On OPT, related jobs add up. On STEM
// OPT, each job must reach 20 hours on its own, so only such jobs count (and
// then one is enough). Every other day counts as unemployed, weekends and
// days abroad included.
//
// The work is a sweep over job start and end dates: sort the boundaries, and
// decide each stretch between them once. No loop over individual days.
import type { AuthorizationType } from "./constants";
import { addDays, dayNumber, fromDayNumber, minDay, rangesOverlap, type CalendarDay, type DayRange } from "./days";
import { AUTHORIZATION_RULES, STEM_PAIR_MAX_GAP_DAYS, WARNING_THRESHOLDS } from "./rules";

export type CounterPeriod = { type: AuthorizationType; startDate: CalendarDay; endDate: CalendarDay | null };
export type CounterJob = {
  startDate: CalendarDay;
  endDate: CalendarDay | null;
  hoursPerWeek: number;
  paid: boolean;
  relatedToField: boolean;
};

export type CountedType = "opt" | "stem_opt";
export const hasCounter = (type: AuthorizationType): type is CountedType => type === "opt" || type === "stem_opt";

const rulesFor = (type: CountedType) =>
  type === "opt" ? AUTHORIZATION_RULES.opt : AUTHORIZATION_RULES.stemOpt;

// --- One job ------------------------------------------------------------------

// Why a job does or does not help stop the count, for the Jobs list.
export type JobVerdict =
  | "counts" // stops the count on its own
  | "combines" // OPT only: under 20 hours, but adds up with other related jobs
  | "not_related"
  | "under_hours" // STEM: under 20 hours with this employer
  | "unpaid_on_stem";

export function jobVerdict(job: CounterJob, type: CountedType): JobVerdict {
  const rules = rulesFor(type);
  if (!job.relatedToField) return "not_related";
  if (!job.paid && !rules.unpaidCounts) return "unpaid_on_stem";
  if (job.hoursPerWeek >= rules.minHoursPerWeek) return "counts";
  return rules.combineJobs ? "combines" : "under_hours";
}

// Where a job sits relative to its period, for a note on the card.
export type JobPlacement = "inside" | "starts_before" | "ends_after" | "outside";

export function jobPlacement(job: CounterJob, period: CounterPeriod): JobPlacement {
  const periodEnd = period.endDate;
  if ((job.endDate !== null && job.endDate < period.startDate) || (periodEnd !== null && job.startDate > periodEnd)) {
    return "outside";
  }
  if (job.startDate < period.startDate) return "starts_before";
  if (periodEnd !== null && (job.endDate === null || job.endDate > periodEnd)) return "ends_after";
  return "inside";
}

// Why a saved job does or does not stop the count, for its tag. Like
// jobVerdict, plus two facts only the whole period knows: a job entirely
// outside the period's dates, and whether an OPT job under 20 hours really
// adds up with others (it does only if, without it, some employed day would
// count as unemployed).
// "starts_later": the job has not started yet, so it counts nothing so far
// (never shown as "Counts as employed" before its first day).
export type JobExplanation = Exclude<JobVerdict, "combines"> | "combines" | "outside_period" | "starts_later";

export function explainJob(
  job: CounterJob,
  period: CounterPeriod & { type: CountedType; jobs: CounterJob[] },
  today: CalendarDay,
): JobExplanation {
  if (jobPlacement(job, period) === "outside") return "outside_period";
  if (job.startDate > today) return "starts_later";
  const verdict = jobVerdict(job, period.type);
  if (verdict !== "combines") return verdict;
  const withJob = countUnemployment(period, period.jobs, today).employedRanges;
  const withoutJob = countUnemployment(period, period.jobs.filter((j) => j !== job), today).employedRanges;
  const from = dayNumber(job.startDate);
  const to = job.endDate === null ? Infinity : dayNumber(job.endDate);
  const covered = (day: number) => withoutJob.some((r) => day >= dayNumber(r.start) && day <= dayNumber(r.end));
  for (const range of withJob) {
    const start = Math.max(dayNumber(range.start), from);
    const end = Math.min(dayNumber(range.end), to);
    for (let day = start; day <= end; day++) if (!covered(day)) return "combines";
  }
  return "under_hours";
}

// --- One period -----------------------------------------------------------------

export type CounterStatus = "not_started" | "running" | "ended";
export type CountedRange = DayRange & { days: number };

export type PeriodCount = {
  status: CounterStatus;
  // The days looked at: start through min(end, today). Null before the start.
  window: DayRange | null;
  used: number;
  unemployedRanges: CountedRange[];
  employedRanges: CountedRange[];
  // Today inside the period and covered by qualifying jobs.
  employedToday: boolean;
  // First day of the employed stretch that includes today.
  employedSince: CalendarDay | null;
};

export function countUnemployment(period: CounterPeriod & { type: CountedType }, jobs: CounterJob[], today: CalendarDay): PeriodCount {
  const status: CounterStatus =
    today < period.startDate ? "not_started" : period.endDate !== null && period.endDate < today ? "ended" : "running";
  if (status === "not_started") {
    return { status, window: null, used: 0, unemployedRanges: [], employedRanges: [], employedToday: false, employedSince: null };
  }

  const window: DayRange = { start: period.startDate, end: period.endDate === null ? today : minDay(period.endDate, today) };
  const rules = rulesFor(period.type);
  const first = dayNumber(window.start);
  const last = dayNumber(window.end);

  // +hours where a job starts, -hours the day after it ends, clipped to the window.
  const changes = new Map<number, number>();
  const add = (day: number, hours: number) => changes.set(day, (changes.get(day) ?? 0) + hours);
  for (const job of jobs) {
    const verdict = jobVerdict(job, period.type);
    if (verdict !== "counts" && verdict !== "combines") continue;
    const from = Math.max(dayNumber(job.startDate), first);
    const to = Math.min(job.endDate === null ? last : dayNumber(job.endDate), last);
    if (from > to) continue; // outside the window
    add(from, job.hoursPerWeek);
    add(to + 1, -job.hoursPerWeek);
  }

  // Walk the stretches between boundaries, merging neighbours in the same state.
  const boundaries = [...new Set([first, ...changes.keys()])].filter((d) => d >= first && d <= last + 1).sort((a, b) => a - b);
  const stretches: { from: number; to: number; employed: boolean }[] = [];
  let hours = 0;
  for (let i = 0; i < boundaries.length; i++) {
    const from = boundaries[i]!;
    if (from > last) break;
    hours += changes.get(from) ?? 0;
    const to = (boundaries[i + 1] ?? last + 1) - 1;
    const employed = hours >= rules.minHoursPerWeek;
    const previous = stretches.at(-1);
    if (previous && previous.employed === employed) previous.to = to;
    else stretches.push({ from, to, employed });
  }

  const toRange = (s: { from: number; to: number }): CountedRange => ({
    start: fromDayNumber(s.from),
    end: fromDayNumber(s.to),
    days: s.to - s.from + 1,
  });
  const unemployedRanges = stretches.filter((s) => !s.employed).map(toRange);
  const employedRanges = stretches.filter((s) => s.employed).map(toRange);
  const todayStretch = status === "running" ? stretches.at(-1) : undefined;
  const employedToday = todayStretch?.employed ?? false;

  return {
    status,
    window,
    used: unemployedRanges.reduce((sum, r) => sum + r.days, 0),
    unemployedRanges,
    employedRanges,
    employedToday,
    employedSince: employedToday && todayStretch ? fromDayNumber(todayStretch.from) : null,
  };
}

// --- OPT, and STEM OPT with its carry-over --------------------------------------

export type PeriodWithJobs<P extends CounterPeriod = CounterPeriod> = P & { jobs: CounterJob[] };

// The OPT a STEM period extends: the latest OPT that starts before it, with
// no other STEM period in between. Null when there is none.
// The latest OPT that starts before the STEM, with no other STEM between:
// the one it would extend, before the 180-day check.
function latestEarlierOpt<P extends CounterPeriod>(stem: CounterPeriod, periods: P[]): P | null {
  const earlierOpts = periods
    .filter((p) => p.type === "opt" && p.startDate < stem.startDate)
    .sort((a, b) => (a.startDate < b.startDate ? 1 : -1));
  const base = earlierOpts[0];
  if (!base) return null;
  const stemBetween = periods.some(
    (p) => p !== stem && p.type === "stem_opt" && p.startDate > base.startDate && p.startDate < stem.startDate,
  );
  return stemBetween ? null : base;
}

// Ends too long before the STEM to be the OPT it extends (decided 2026-12-22).
const endsTooEarly = (opt: CounterPeriod, stem: CounterPeriod) =>
  opt.endDate !== null && dayNumber(stem.startDate) - dayNumber(opt.endDate) > STEM_PAIR_MAX_GAP_DAYS;

// The OPT a STEM period extends: the latest OPT that starts before it, with
// no other STEM period in between, and that ended at most 180 days before
// it. Null when there is none.
export function findBaseOpt<P extends CounterPeriod>(stem: CounterPeriod, periods: P[]): P | null {
  const base = latestEarlierOpt(stem, periods);
  return base && !endsTooEarly(base, stem) ? base : null;
}

// That OPT, when it was skipped only because it ended more than 180 days
// before the STEM (the STEM card says so). Null otherwise.
export function optNotPaired<P extends CounterPeriod>(stem: CounterPeriod, periods: P[]): P | null {
  const base = latestEarlierOpt(stem, periods);
  return base && endsTooEarly(base, stem) ? base : null;
}

export type Summary = {
  limit: number;
  used: number;
  left: number; // never below 0
  over: number; // days past the limit, 0 if none
};

const summarize = (limit: number, used: number): Summary => ({
  limit,
  used,
  left: Math.max(0, limit - used),
  over: Math.max(0, used - limit),
});

// A job is a fact about dates, not about one period: every OPT and STEM OPT
// period counts every job logged under any OPT or STEM OPT period, clipped
// to its own dates (countUnemployment clips) and judged by its own rules
// (hours, paid, related). The job stays one record owned by one period.
// Jobs on CPT or Other periods (saved before jobs were limited) never count.
export function countingJobs<J extends CounterJob>(
  period: CounterPeriod,
  periods: readonly (CounterPeriod & { jobs: readonly J[] })[],
): J[] {
  const self = { start: period.startDate, end: period.endDate };
  const seen = new Set<J>();
  for (const p of periods) {
    if (!hasCounter(p.type)) continue;
    for (const job of p.jobs) {
      if (rangesOverlap(self, { start: job.startDate, end: job.endDate })) seen.add(job);
    }
  }
  return [...seen];
}

// The other OPT or STEM OPT period that also counts a job's days before
// this period starts ("Counted on your OPT period too."). Null if the job
// starts inside the period or no other such period covers those days.
export function alsoCountedOn<P extends CounterPeriod>(
  job: { startDate: CalendarDay; endDate: CalendarDay | null },
  period: CounterPeriod,
  periods: readonly P[],
): P | null {
  if (job.startDate >= period.startDate) return null;
  const before = { start: job.startDate, end: minDay(job.endDate ?? period.startDate, addDays(period.startDate, -1)) };
  // The same period may be a fresh copy (after a refetch): OPT and STEM OPT
  // periods never overlap, so type and start date identify it.
  const isSelf = (p: CounterPeriod) => p === period || (p.type === period.type && p.startDate === period.startDate);
  return periods.find((p) => !isSelf(p) && hasCounter(p.type) && rangesOverlap(before, { start: p.startDate, end: p.endDate })) ?? null;
}

// `periods` (all of them) lets other periods' jobs count; without it, only
// the period's own jobs do.
export function optSummary(opt: PeriodWithJobs & { type: "opt" }, today: CalendarDay, periods?: readonly PeriodWithJobs[]) {
  const count = countUnemployment(opt, periods ? countingJobs(opt, [opt, ...periods]) : opt.jobs, today);
  return { count, ...summarize(AUTHORIZATION_RULES.opt.unemploymentLimitDays, count.used) };
}

// Where the days used before a STEM period come from, in this order:
// (1) the paired OPT period, counted with OPT rules (wins when present);
// (2) the number the user typed on the STEM period;
// (3) unknown. Unknown is never treated as 0: no total, no remaining days.
export type BeforeStem<P> =
  | { source: "paired_opt"; days: number; opt: P; typedDays: number | null }
  | { source: "typed"; days: number }
  | { source: "unknown"; days: null };

export type StemNote = "typed_differs" | "gap";

export type StemSummary<P> = {
  before: BeforeStem<P>;
  stemUsed: number;
  count: PeriodCount;
  limit: number;
  // Null while the days before STEM are unknown.
  total: number | null;
  left: number | null;
  over: number | null;
  notes: StemNote[];
  // Days between the paired OPT's end and the STEM start: not counted.
  gapDays: number;
};

export function stemSummary<P extends PeriodWithJobs>(
  stem: P & { type: "stem_opt"; priorUnemploymentDays?: number | null },
  periods: P[],
  today: CalendarDay,
): StemSummary<P> {
  const limit = AUTHORIZATION_RULES.stemOpt.aggregateLimitDays;
  const base = findBaseOpt(stem, periods);
  const typed = stem.priorUnemploymentDays ?? null;
  const all = [stem, ...periods];
  const count = countUnemployment(stem, countingJobs(stem, all), today);
  const notes: StemNote[] = [];

  let before: BeforeStem<P>;
  let gapDays = 0;
  if (base) {
    const optUsed = countUnemployment({ ...base, type: "opt" }, countingJobs(base, all), today).used;
    before = { source: "paired_opt", days: optUsed, opt: base, typedDays: typed };
    if (typed !== null && typed !== optUsed) notes.push("typed_differs");
    if (base.endDate !== null && addDays(base.endDate, 1) < stem.startDate) {
      gapDays = dayNumber(stem.startDate) - dayNumber(base.endDate) - 1;
      notes.push("gap");
    }
  } else if (typed !== null) {
    before = { source: "typed", days: typed };
  } else {
    before = { source: "unknown", days: null };
  }

  if (before.days === null) {
    return { before, stemUsed: count.used, count, limit, total: null, left: null, over: null, notes, gapDays };
  }
  const { used, left, over } = summarize(limit, before.days + count.used);
  return { before, stemUsed: count.used, count, limit, total: used, left, over, notes, gapDays };
}

// The STEM warning. While the days before STEM are unknown, only warnings
// that are certain from the STEM days alone are given (they are a minimum);
// otherwise "unknown", never "calm".
export type StemWarningLevel = WarningLevel | "unknown";

export function stemWarningLevel(summary: StemSummary<unknown>): StemWarningLevel {
  if (summary.total !== null) {
    return warningLevel(
      { limit: summary.limit, used: summary.total, left: summary.left!, over: summary.over! },
      summary.count.employedToday,
      summary.count.status,
    );
  }
  const atLeast = summary.stemUsed;
  if (atLeast > summary.limit) return "over";
  if (summary.count.status === "ended") return "unknown";
  if (summary.limit - atLeast <= WARNING_THRESHOLDS.atRiskDaysLeft) return "at_risk";
  return "unknown";
}

// What the OPT's remaining days would become with STEM OPT added: the 90's
// unused days plus 60 more (150 in total).
export const leftWithStem = (optUsed: number) => Math.max(0, AUTHORIZATION_RULES.stemOpt.aggregateLimitDays - optUsed);

// --- Warning level --------------------------------------------------------------

export type WarningLevel = "calm" | "getting_close" | "at_risk" | "over";

export function warningLevel(summary: Summary, employedToday: boolean, status: CounterStatus): WarningLevel {
  if (summary.over > 0) return "over";
  // An ended period cannot add days: no warning but "over" (decided 2026-12-22).
  if (status === "ended") return "calm";
  const t = WARNING_THRESHOLDS;
  if (summary.left <= t.atRiskDaysLeft) return "at_risk";
  if (status === "running" && !employedToday && summary.left <= t.atRiskWhileUnemployedDaysLeft) return "at_risk";
  if (summary.left <= t.gettingCloseDaysLeft) return "getting_close";
  return "calm";
}

// Whole days from one day to another (negative if it is in the past).
export const daysUntil = (from: CalendarDay, to: CalendarDay) => dayNumber(to) - dayNumber(from);
