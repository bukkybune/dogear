// Home's Activity chart: how many jobs were saved and applied to, and how
// many interviews happened, per day, week or month, in the user's own days.
// Pure, so every bucketing rule is tested with dates written out. The
// server sends timestamps only (GET /activity); callers pass `today`,
// `now` and `toDay` (instant → their calendar day).
import { z } from "zod";
import { addDays, dayNumber, fromDayNumber, type CalendarDay } from "./authorization/days";
import { weekday } from "./calendar";

// GET /activity. Per job: when it was added, its earliest status event, and
// every "applied" event; interview times up to now. Nothing else.
export type ActivityJob = { createdAt: string; firstEventAt: string; appliedAt: string[] };
export type ActivityResponse = { jobs: ActivityJob[]; interviews: string[] };

// GET /activity takes no query: the user comes only from the token, and any
// key (a userId, say) is refused.
export const activityQuerySchema = z.strictObject({});

export const ACTIVITY_RANGES = ["week", "month", "all"] as const;
export type ActivityRange = (typeof ACTIVITY_RANGES)[number];

export type ActivityCounts = { saved: number; applied: number; interviews: number };
export type ActivityPoint = ActivityCounts & { label: string; start: CalendarDay; end: CalendarDay };
export type ActivitySeries = {
  points: ActivityPoint[];
  totals: ActivityCounts;
  // False only when there is nothing at all (the ghost chart).
  hasActivity: boolean;
};

type Context = { now: Date; today: CalendarDay; toDay: (iso: string) => CalendarDay };

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const earliest = (instants: readonly string[]) =>
  instants.reduce<string | null>((min, at) => (min === null || Date.parse(at) < Date.parse(min) ? at : min), null);

// The calendar day of each counted thing, once each.
function activityDays(data: ActivityResponse, { now, toDay }: Context) {
  const saved = data.jobs.map((job) => toDay(earliest([job.createdAt, job.firstEventAt])!));
  const applied = data.jobs.flatMap((job) => {
    const first = earliest(job.appliedAt);
    return first ? [toDay(first)] : [];
  });
  const interviews = data.interviews.filter((at) => Date.parse(at) <= now.getTime()).map(toDay);
  return { saved, applied, interviews };
}

// Monday of the week a day is in (weeks run Monday to Sunday).
const mondayOf = (day: CalendarDay) => addDays(day, -((weekday(day) + 6) % 7));
const monthStart = (day: CalendarDay) => `${day.slice(0, 7)}-01`;
const monthEnd = (day: CalendarDay) => {
  const [y, m] = day.split("-").map(Number) as [number, number];
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  return addDays(next, -1);
};
const nextMonth = (start: CalendarDay) => addDays(monthEnd(start), 1);

type Bucket = { label: string; start: CalendarDay; end: CalendarDay };

function buckets(range: ActivityRange, today: CalendarDay, firstDay: CalendarDay | null): Bucket[] {
  if (range === "week") {
    // Monday through today.
    const out: Bucket[] = [];
    for (let n = dayNumber(mondayOf(today)); n <= dayNumber(today); n++) {
      const day = fromDayNumber(n);
      out.push({ label: WEEKDAY_SHORT[weekday(day)]!, start: day, end: day });
    }
    return out;
  }
  if (range === "month") {
    // Monday-to-Sunday weeks that have started, cut at the month's edges.
    const first = monthStart(today);
    const last = monthEnd(today);
    const out: Bucket[] = [];
    for (let start = first; start <= today; start = addDays(mondayOf(start), 7)) {
      const sunday = addDays(mondayOf(start), 6);
      out.push({ label: `Wk ${out.length + 1}`, start, end: sunday < last ? sunday : last });
    }
    return out;
  }
  // All: each calendar month from the first activity through this month.
  if (firstDay === null) return [];
  const out: Bucket[] = [];
  for (let start = monthStart(firstDay); start <= today; start = nextMonth(start)) out.push({ label: "", start, end: monthEnd(start) });
  const years = new Set(out.map((b) => b.start.slice(0, 4)));
  for (const b of out) {
    const month = MONTH_SHORT[Number(b.start.slice(5, 7)) - 1]!;
    b.label = years.size > 1 ? `${month} ’${b.start.slice(2, 4)}` : month;
  }
  return out;
}

export function activitySeries(data: ActivityResponse, range: ActivityRange, ctx: Context): ActivitySeries {
  const days = activityDays(data, ctx);
  const all = [...days.saved, ...days.applied, ...days.interviews];
  const firstDay = all.length ? all.reduce((min, d) => (d < min ? d : min)) : null;
  const count = (list: CalendarDay[], b: Bucket) => list.filter((d) => d >= b.start && d <= b.end).length;
  const points = buckets(range, ctx.today, firstDay).map((b) => ({
    ...b,
    saved: count(days.saved, b),
    applied: count(days.applied, b),
    interviews: count(days.interviews, b),
  }));
  const totals = points.reduce<ActivityCounts>(
    (sum, p) => ({ saved: sum.saved + p.saved, applied: sum.applied + p.applied, interviews: sum.interviews + p.interviews }),
    { saved: 0, applied: 0, interviews: 0 },
  );
  return { points, totals, hasActivity: all.length > 0 };
}

const RANGE_WORDS: Record<ActivityRange, string> = { week: "This week", month: "This month", all: "All time" };

// "This week: 4 saved, 2 applied, 1 interview."
export function activitySummary(range: ActivityRange, totals: ActivityCounts): string {
  const interviews = totals.interviews === 1 ? "1 interview" : `${totals.interviews} interviews`;
  return `${RANGE_WORDS[range]}: ${totals.saved} saved, ${totals.applied} applied, ${interviews}.`;
}
// How many jobs first applied on or after a day (the user's day): each job's
// earliest applied event, as the Applied line counts it, so a job moved
// Applied → Saved → Applied counts once, by its first time.
export function appliedSince(data: ActivityResponse, day: CalendarDay, toDay: (iso: string) => CalendarDay): number {
  return data.jobs.filter((job) => {
    const first = earliest(job.appliedAt);
    return first !== null && toDay(first) >= day;
  }).length;
}
