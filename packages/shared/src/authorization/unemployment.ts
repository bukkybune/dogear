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
import { addDays, dayNumber, fromDayNumber, minDay, type CalendarDay, type DayRange } from "./days";
import { AUTHORIZATION_RULES, WARNING_THRESHOLDS } from "./rules";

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
export function findBaseOpt<P extends CounterPeriod>(stem: CounterPeriod, periods: P[]): P | null {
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

export function optSummary(opt: PeriodWithJobs & { type: "opt" }, today: CalendarDay) {
  const count = countUnemployment(opt, opt.jobs, today);
  return { count, ...summarize(AUTHORIZATION_RULES.opt.unemploymentLimitDays, count.used) };
}

export type StemNote = "no_opt" | "dates_not_consecutive";

// STEM OPT: 150 in total, counting the days used on the OPT it extends. Each
// part is counted with its own type's rules.
export function stemSummary<P extends PeriodWithJobs>(stem: P & { type: "stem_opt" }, periods: P[], today: CalendarDay) {
  const base = findBaseOpt(stem, periods);
  const optCount = base ? countUnemployment({ ...base, type: "opt" }, base.jobs, today) : null;
  const stemCount = countUnemployment(stem, stem.jobs, today);
  const optUsed = optCount?.used ?? 0;

  const notes: StemNote[] = [];
  if (!base) notes.push("no_opt");
  else if (base.endDate === null || addDays(base.endDate, 1) !== stem.startDate) notes.push("dates_not_consecutive");

  return {
    base,
    optUsed,
    stemUsed: stemCount.used,
    count: stemCount,
    notes,
    ...summarize(AUTHORIZATION_RULES.stemOpt.aggregateLimitDays, optUsed + stemCount.used),
  };
}

// What the OPT's remaining days would become with STEM OPT added: the 90's
// unused days plus 60 more (150 in total).
export const leftWithStem = (optUsed: number) => Math.max(0, AUTHORIZATION_RULES.stemOpt.aggregateLimitDays - optUsed);

// --- Warning level --------------------------------------------------------------

export type WarningLevel = "calm" | "getting_close" | "at_risk" | "over";

export function warningLevel(summary: Summary, employedToday: boolean, status: CounterStatus): WarningLevel {
  if (summary.over > 0) return "over";
  const t = WARNING_THRESHOLDS;
  if (summary.left <= t.atRiskDaysLeft) return "at_risk";
  if (status === "running" && !employedToday && summary.left <= t.atRiskWhileUnemployedDaysLeft) return "at_risk";
  if (summary.left <= t.gettingCloseDaysLeft) return "getting_close";
  return "calm";
}

// Whole days from one day to another (negative if it is in the past).
export const daysUntil = (from: CalendarDay, to: CalendarDay) => dayNumber(to) - dayNumber(from);
