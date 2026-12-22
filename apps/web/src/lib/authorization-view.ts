// What the Authorization page shows, worked out from the data and today's
// date. Pure functions (no React), so each wording and number is tested.
import {
  AUTHORIZATION_RULES,
  addDays,
  countUnemployment,
  dayNumber,
  hasCounter,
  type AuthorizationPeriodWithJobs,
  type AuthorizationType,
  type CalendarDay,
  type CountedType,
  type CounterStatus,
  type JobExplanation,
  type JobPlacement,
  type PeriodCount,
  type WarningLevel,
} from "@dogear/shared";

export const TYPE_LABELS: Record<AuthorizationType, string> = {
  opt: "OPT",
  stem_opt: "STEM OPT",
  cpt: "CPT",
  other: "Other",
  pre_completion_opt: "Pre-completion OPT",
};

// --- Dates ------------------------------------------------------------------
// Authorization dates are legal dates: the year is always shown.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const parts = (day: CalendarDay) => day.split("-").map(Number) as [number, number, number];

export function formatLegalDay(day: CalendarDay): string {
  const [y, m, d] = parts(day);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

// "Oct 1 – Nov 16, 2026"; "Oct 1, 2026 – Sep 30, 2027"; an open end reads
// as `openEnd` ("present" for a job, "end date not set" for a period).
export function formatRange(start: CalendarDay, end: CalendarDay | null, openEnd = "end date not set"): string {
  if (end === null) return `${formatLegalDay(start)} – ${openEnd}`;
  if (start === end) return formatLegalDay(start);
  const [sy, sm, sd] = parts(start);
  const [ey] = parts(end);
  if (sy === ey) return `${MONTHS[sm - 1]} ${sd} – ${formatLegalDay(end)}`;
  return `${formatLegalDay(start)} – ${formatLegalDay(end)}`;
}

export const pluralDays = (n: number) => (n === 1 ? "1 day" : `${n} days`);

// --- Which period the summary follows -------------------------------------------

// The period whose dates include today; else the next one to start; else the
// one that ended most recently. Among the given types only.
export function currentPeriod<P extends AuthorizationPeriodWithJobs>(periods: P[], today: CalendarDay, types: AuthorizationType[]): P | null {
  const candidates = periods.filter((p) => types.includes(p.type));
  const active = candidates.find((p) => p.startDate <= today && (p.endDate === null || p.endDate >= today));
  if (active) return active;
  const upcoming = candidates.filter((p) => p.startDate > today).sort((a, b) => (a.startDate < b.startDate ? -1 : 1));
  if (upcoming[0]) return upcoming[0];
  const ended = candidates.sort((a, b) => ((a.endDate ?? "") > (b.endDate ?? "") ? -1 : 1));
  return ended[0] ?? null;
}

// --- Labels ---------------------------------------------------------------------

export const STATUS_TEXT: Record<CounterStatus, string> = {
  running: "Active",
  not_started: "Not started",
  ended: "Ended",
};

export const LEVEL_TEXT: Record<WarningLevel, string> = {
  calm: "Not at risk",
  getting_close: "Getting close",
  at_risk: "Limit at risk",
  over: "Over the limit",
};

export type Tone = "sage" | "neutral" | "straw" | "clay" | "error";

export const LEVEL_TONE: Record<WarningLevel, Tone | null> = {
  calm: null,
  getting_close: "straw",
  at_risk: "clay",
  over: "error",
};

// The tag on a saved job: whether it stops the count, and if not, why.
export function verdictLabel(verdict: JobExplanation): { text: string; tone: Tone } {
  switch (verdict) {
    case "counts":
      return { text: "Counts as employed", tone: "sage" };
    case "combines":
      return { text: "Counts with other jobs to reach 20 hours", tone: "sage" };
    case "under_hours":
      return { text: "Doesn't stop the count: under 20 hours a week", tone: "neutral" };
    case "not_related":
      return { text: "Doesn't stop the count: not related to your field", tone: "neutral" };
    case "unpaid_on_stem":
      return { text: "Unpaid: may not count on STEM OPT", tone: "neutral" };
    case "outside_period":
      return { text: "Doesn't stop the count: outside this period's dates", tone: "neutral" };
  }
}

export const PLACEMENT_NOTE: Record<JobPlacement, string | null> = {
  inside: null,
  starts_before: "Starts before this period. Only the days inside it count.",
  ends_after: null,
  outside: "Outside this period's dates: not counted here.",
};

// "Right now" in Where things stand.
export function rightNowText(count: PeriodCount): string {
  if (count.status === "not_started") return "Not started yet";
  if (count.status === "ended") return "This period has ended";
  if (count.employedToday && count.employedSince) return `Employed since ${formatLegalDay(count.employedSince)}`;
  return "Not employed: the count is running";
}

// --- Timeline -------------------------------------------------------------------

// CPT: full-time, part-time, and "unset" (no schedule saved, or the part
// after today). Pre-completion OPT: its whole authorized period.
export type SegmentKind = "employed" | "unemployed" | "not_started" | "period" | "cpt_full" | "cpt_part" | "unset" | "pre_completion";
export type Segment = { kind: SegmentKind; start: CalendarDay; end: CalendarDay; left: number; width: number };
export type Track = { type: AuthorizationType; label: string; segments: Segment[] };
export type Tick = { day: CalendarDay; label: string; left: number };
export type TimelineModel = { tracks: Track[]; ticks: Tick[]; today: number };

const TRACK_ORDER: AuthorizationType[] = ["cpt", "pre_completion_opt", "opt", "stem_opt", "other"];

// Positions are percentages of the width, from the earliest start to the
// latest end (or today), with a little room on both sides.
export function buildTimeline(periods: AuthorizationPeriodWithJobs[], today: CalendarDay): TimelineModel | null {
  if (periods.length === 0) return null;
  const firstDay = Math.min(dayNumber(today), ...periods.map((p) => dayNumber(p.startDate)));
  const lastDay = Math.max(dayNumber(today), ...periods.map((p) => dayNumber(p.endDate ?? today)));
  const pad = Math.max(15, Math.round((lastDay - firstDay) * 0.03));
  const axisStart = firstDay - pad;
  const span = lastDay + 1 + pad - axisStart; // days on the axis
  const x = (day: CalendarDay) => ((dayNumber(day) - axisStart) / span) * 100;
  const segment = (kind: SegmentKind, start: CalendarDay, end: CalendarDay): Segment => ({
    kind,
    start,
    end,
    left: x(start),
    width: ((dayNumber(end) - dayNumber(start) + 1) / span) * 100,
  });

  const tracks: Track[] = [];
  for (const type of TRACK_ORDER) {
    const ofType = periods.filter((p) => p.type === type);
    if (ofType.length === 0) continue;
    const segments: Segment[] = [];
    for (const period of ofType) {
      const end = period.endDate ?? today;
      if (period.type === "cpt") {
        // Up to today in its schedule's color; what has not happened yet is
        // "not set or not started", like a CPT row with no schedule.
        const pastEnd = end < today ? end : today;
        const kind: SegmentKind = period.workSchedule === "full_time" ? "cpt_full" : period.workSchedule === "part_time" ? "cpt_part" : "unset";
        if (period.startDate <= pastEnd) segments.push(segment(kind, period.startDate, pastEnd));
        const futureFrom = period.startDate > today ? period.startDate : addDays(today, 1);
        if (futureFrom <= end) segments.push(segment("unset", futureFrom, end));
        continue;
      }
      if (period.type === "pre_completion_opt") {
        segments.push(segment("pre_completion", period.startDate, end));
        continue;
      }
      if (!hasCounter(period.type)) {
        segments.push(segment("period", period.startDate, end));
        continue;
      }
      const count = countUnemployment({ ...period, type: period.type as CountedType }, period.jobs, today);
      for (const r of count.employedRanges) segments.push(segment("employed", r.start, r.end));
      for (const r of count.unemployedRanges) segments.push(segment("unemployed", r.start, r.end));
      // What has not happened yet: the whole period, or the part after today.
      const futureFrom = count.status === "not_started" ? period.startDate : addDays(today, 1);
      if (period.endDate !== null && futureFrom <= period.endDate) segments.push(segment("not_started", futureFrom, period.endDate));
    }
    segments.sort((a, b) => a.left - b.left);
    tracks.push({ type, label: TYPE_LABELS[type], segments });
  }

  // A tick on Jan 1 and Jul 1 of each year on the axis.
  const ticks: Tick[] = [];
  const startYear = Number(new Date(axisStart * 86_400_000).toISOString().slice(0, 4));
  const endYear = Number(new Date((axisStart + span) * 86_400_000).toISOString().slice(0, 4));
  for (let year = startYear; year <= endYear; year++) {
    for (const month of ["01", "07"]) {
      const day = `${year}-${month}-01`;
      const left = x(day);
      if (left >= 0 && left <= 100) ticks.push({ day, label: `${month === "01" ? "Jan" : "Jul"} ${year}`, left });
    }
  }

  return { tracks, ticks, today: x(today) + 0.5 / span * 100 };
}

// The STEM line under the OPT counter (stage 1 wording; STEM itself comes in stage 2).
export const stemLimitText = (leftWithStem: number) =>
  `With STEM OPT the limit becomes ${AUTHORIZATION_RULES.stemOpt.aggregateLimitDays} in total, which would leave ${leftWithStem}.`;


// "22 days left" for a date to act before; "today"; "passed" once it is gone.
export function daysLeftText(date: CalendarDay, today: CalendarDay): string {
  const days = dayNumber(date) - dayNumber(today);
  if (days < 0) return "passed";
  if (days === 0) return "today";
  return days === 1 ? "1 day left" : `${days} days left`;
}

// For a window that opens on a date: "already open", or "opens in 5 days".
export function opensText(date: CalendarDay, today: CalendarDay): string {
  const days = dayNumber(date) - dayNumber(today);
  if (days <= 0) return "already open";
  return days === 1 ? "opens tomorrow" : `opens in ${days} days`;
}

// Axis labels must stay inside the chart. Each label is about `labelPx` wide
// (12px text: "Jan 2028" is about 50px). A label is centred on its tick when
// it fits; near an edge it is anchored inward (left edge: starts at the
// tick; right edge: ends at it); with no room it is hidden. A label that
// would touch the previous visible one is hidden too.
export type AxisLabel = { left: number; anchor: "start" | "middle" | "end"; visible: boolean };
export const AXIS_LABEL_PX = 60;

export function placeAxisLabels(lefts: number[], widthPx: number, labelPx = AXIS_LABEL_PX, gapPx = 8): AxisLabel[] {
  let previousEnd = -Infinity;
  return lefts.map((left) => {
    const x = (left / 100) * widthPx;
    const options: [AxisLabel["anchor"], number, number][] = [
      ["middle", x - labelPx / 2, x + labelPx / 2],
      ["start", x, x + labelPx],
      ["end", x - labelPx, x],
    ];
    const fit = options.find(([, from, to]) => from >= 0 && to <= widthPx);
    if (!fit || fit[1] < previousEnd + gapPx) return { left, anchor: fit?.[0] ?? "middle", visible: false };
    previousEnd = fit[2];
    return { left, anchor: fit[0], visible: true };
  });
}

// What "Delete all" will remove, in words: "2 periods, 3 jobs and your setup
// answers", "1 period and 0 jobs", or "your setup answers".
export function deleteAllSummary(periods: number, jobs: number, hasSetup: boolean): string {
  const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
  const items = periods > 0 ? [count(periods, "period"), count(jobs, "job")] : [];
  if (hasSetup) items.push("your setup answers");
  return items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : (items[0] ?? "nothing");
}

// Notes on a STEM period's "Before STEM OPT" block (approved wording).
export const typedDiffersNote = (optDays: number, typedDays: number) =>
  `Dogear uses your OPT period's ${optDays} days. You entered ${typedDays}.`;

export const gapNote = (days: number) =>
  `These ${days} days between your OPT and STEM OPT aren't counted. If your OPT was extended while your STEM application was pending, extend your OPT end date so those days count. Ask your DSO.`;

export const PRIOR_DAYS_LABEL = "Unemployment days you had already used before this STEM period";

// "Active", "Not started", "Ended" for a period with no counter, by its dates
// (an open end has not ended).
export function periodStatus(period: { startDate: CalendarDay; endDate: CalendarDay | null }, today: CalendarDay): CounterStatus {
  if (period.startDate > today) return "not_started";
  if (period.endDate !== null && period.endDate < today) return "ended";
  return "running";
}
