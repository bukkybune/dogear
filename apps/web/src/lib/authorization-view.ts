// What the Authorization page shows, worked out from the data and today's
// date. Pure functions (no React), so each wording and number is tested.
import {
  AUTHORIZATION_RULES,
  addDays,
  addMonths,
  countUnemployment,
  fromDayNumber,
  countingJobs,
  formatMonths,
  fullTimeCpt,
  preCompletionUsed,
  typeInSentence,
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
// `job`: for "Starts <date>" (a job that has not started never says it counts).
export function verdictLabel(verdict: JobExplanation, job?: { startDate: CalendarDay }): { text: string; tone: Tone } {
  switch (verdict) {
    case "starts_later":
      return { text: job ? `Starts ${formatLegalDay(job.startDate)}` : "Not started yet", tone: "neutral" };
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
// CPT: full-time, part-time, and "unset" (no schedule saved, or the part
// after today). Pre-completion OPT: its whole authorized period.
export type SegmentKind = "employed" | "unemployed" | "not_started" | "period" | "cpt_full" | "cpt_part" | "unset" | "pre_completion";
// cutStart / cutEnd: the period goes on past the window's edge there.
export type Segment = { kind: SegmentKind; start: CalendarDay; end: CalendarDay; left: number; width: number; cutStart?: boolean; cutEnd?: boolean };
export type Track = { type: AuthorizationType; label: string; segments: Segment[] };
export type Tick = { day: CalendarDay; label: string; left: number };
export type TimelineMode = "around" | "all";
export type TimelineModel = {
  tracks: Track[];
  ticks: Tick[];
  today: number;
  // "Around today": 12 months back, 24 forward. Null when showing everything.
  window: { start: CalendarDay; end: CalendarDay } | null;
  // Periods wholly outside the window (most recent first): listed under the
  // timeline, never dropped silently.
  hiddenBefore: AuthorizationPeriodWithJobs[];
  hiddenAfter: AuthorizationPeriodWithJobs[];
  // A CPT period on screen has no full-time or part-time saved.
  unsetCpt: boolean;
  // Some period touches the "Around today" window (else the toggle is hidden).
  aroundPossible: boolean;
};

// Rows in a fixed order (stage 3 follow-up): CPT, pre-completion OPT, OPT, STEM OPT, then Other.
const TRACK_ORDER: AuthorizationType[] = ["cpt", "pre_completion_opt", "opt", "stem_opt", "other"];
export const TIMELINE_MONTHS_BACK = 12;
export const TIMELINE_MONTHS_FORWARD = 24;
// No bar narrower than this share of the width (readable, never a sliver).
const MIN_BAR_PERCENT = 1;

type RawSegment = { kind: SegmentKind; start: CalendarDay; end: CalendarDay };

// `openTo`: where an open end is drawn to when the period has not started
// yet (the axis end), so it still gets a bar.
function periodSegments(
  period: AuthorizationPeriodWithJobs,
  periods: AuthorizationPeriodWithJobs[],
  today: CalendarDay,
  openTo: CalendarDay,
): RawSegment[] {
  const notStartedOpen = period.endDate === null && period.startDate > today;
  const end = period.endDate ?? (notStartedOpen ? openTo : today);
  const out: RawSegment[] = [];
  if (period.type === "cpt") {
    // Up to today in its schedule's color; what has not happened yet is
    // "not set or not started", like a CPT row with no schedule.
    const pastEnd = end < today ? end : today;
    const kind: SegmentKind = period.workSchedule === "full_time" ? "cpt_full" : period.workSchedule === "part_time" ? "cpt_part" : "unset";
    if (period.startDate <= pastEnd) out.push({ kind, start: period.startDate, end: pastEnd });
    const futureFrom = period.startDate > today ? period.startDate : addDays(today, 1);
    if (futureFrom <= end) out.push({ kind: "unset", start: futureFrom, end });
    return out;
  }
  if (period.type === "pre_completion_opt") return [{ kind: "pre_completion", start: period.startDate, end }];
  if (!hasCounter(period.type)) return [{ kind: "period", start: period.startDate, end }];
  // Every OPT/STEM job counts on every OPT/STEM period it overlaps (shared jobs).
  const count = countUnemployment({ ...period, type: period.type as CountedType }, countingJobs(period, periods), today);
  for (const r of count.employedRanges) out.push({ kind: "employed", start: r.start, end: r.end });
  for (const r of count.unemployedRanges) out.push({ kind: "unemployed", start: r.start, end: r.end });
  // What has not happened yet: the whole period, or the part after today.
  const futureFrom = count.status === "not_started" ? period.startDate : addDays(today, 1);
  const futureTo = period.endDate ?? (notStartedOpen ? openTo : null);
  if (futureTo !== null && futureFrom <= futureTo) out.push({ kind: "not_started", start: futureFrom, end: futureTo });
  return out;
}

// Positions are percentages of the width. Everything: from the earliest
// start to the latest end (or today), with a little room on both sides.
// Around today: exactly the window, with bars cut at its edges.
export function buildTimeline(
  periods: AuthorizationPeriodWithJobs[],
  today: CalendarDay,
  mode: TimelineMode = "all",
): TimelineModel | null {
  if (periods.length === 0) return null;
  const endOf = (period: AuthorizationPeriodWithJobs) => period.endDate ?? (period.startDate > today ? period.startDate : today);
  const around = { start: addMonths(today, -TIMELINE_MONTHS_BACK), end: addMonths(today, TIMELINE_MONTHS_FORWARD) };
  // "Around today" only when some period touches that window; otherwise
  // everything (never a blank timeline).
  const touches = periods.some((p) => endOf(p) >= around.start && p.startDate <= around.end);
  const window = mode === "around" && touches ? around : null;
  const byRecentEnd = (a: AuthorizationPeriodWithJobs, b: AuthorizationPeriodWithJobs) => (endOf(a) < endOf(b) ? 1 : -1);
  const hiddenBefore = window ? periods.filter((p) => endOf(p) < window.start).sort(byRecentEnd) : [];
  const hiddenAfter = window ? periods.filter((p) => p.startDate > window.end).sort((a, b) => (a.startDate < b.startDate ? -1 : 1)) : [];
  const shown = periods.filter((p) => !hiddenBefore.includes(p) && !hiddenAfter.includes(p));

  let axisStart: number;
  let span: number;
  if (window) {
    axisStart = dayNumber(window.start);
    span = dayNumber(window.end) + 1 - axisStart;
  } else {
    const firstDay = Math.min(dayNumber(today), ...periods.map((p) => dayNumber(p.startDate)));
    const lastDay = Math.max(dayNumber(today), ...periods.map((p) => dayNumber(endOf(p))));
    const pad = Math.max(15, Math.round((lastDay - firstDay) * 0.03));
    axisStart = firstDay - pad;
    span = lastDay + 1 + pad - axisStart; // days on the axis
  }
  const x = (day: CalendarDay) => ((dayNumber(day) - axisStart) / span) * 100;
  const place = (raw: RawSegment): Segment | null => {
    let { start, end } = raw;
    let cutStart = false;
    let cutEnd = false;
    if (window) {
      if (end < window.start || start > window.end) return null;
      if (start < window.start) [start, cutStart] = [window.start, true];
      if (end > window.end) [end, cutEnd] = [window.end, true];
    }
    const left = x(start);
    const width = Math.max(MIN_BAR_PERCENT, ((dayNumber(end) - dayNumber(start) + 1) / span) * 100);
    return {
      kind: raw.kind,
      start,
      end,
      // A minimum-width bar near the right edge moves left to stay inside.
      left: Math.min(left, 100 - width),
      width,
      ...(cutStart && { cutStart }),
      ...(cutEnd && { cutEnd }),
    };
  };

  const tracks: Track[] = [];
  for (const type of TRACK_ORDER) {
    const segments = shown
      .filter((p) => p.type === type)
      .flatMap((p) => periodSegments(p, periods, today, fromDayNumber(axisStart + span - 1)))
      .map(place)
      .filter((s): s is Segment => s !== null)
      .sort((a, b) => a.left - b.left);
    if (segments.length > 0) tracks.push({ type, label: TYPE_LABELS[type], segments });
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

  const unsetCpt = shown.some((p) => p.type === "cpt" && p.workSchedule === null);
  return { tracks, ticks, today: x(today) + (0.5 / span) * 100, window, hiddenBefore, hiddenAfter, unsetCpt, aroundPossible: touches };
}

// "Dec 2025".
export const formatMonthYear = (day: CalendarDay) => {
  const [y, m] = parts(day);
  return `${MONTHS[m - 1]} ${y}`;
};

// "CPT 2025, pre-completion OPT 2024": type and end year, once each.
function periodNames(periods: AuthorizationPeriodWithJobs[]): string {
  const names: string[] = [];
  for (const period of periods) {
    const name = `${typeInSentence(period.type)} ${(period.endDate ?? period.startDate).slice(0, 4)}`;
    if (!names.includes(name)) names.push(name);
  }
  return names.join(", ");
}

// The line under the timeline while it shows "Around today".
export function timelineNote(model: TimelineModel): string | null {
  if (!model.window) return null;
  const parts = [`Showing ${formatMonthYear(model.window.start)} to ${formatMonthYear(model.window.end)}.`];
  const n = model.hiddenBefore.length;
  if (n > 0) parts.push(`${n === 1 ? "1 earlier period is" : `${n} earlier periods are`} not shown (${periodNames(model.hiddenBefore)}).`);
  const m = model.hiddenAfter.length;
  if (m > 0) parts.push(`${m === 1 ? "1 later period is" : `${m} later periods are`} not shown (${periodNames(model.hiddenAfter)}).`);
  return parts.join(" ");
}

// --- Full-size cards and "Other periods" (stage 3 follow-up) ------------------

// -1, 0 or 1, for sort chains.
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

// Full-size cards (decided 2026-12-22, replacing previous-plus-next): two
// whenever there are two or more periods of any type, one when there is
// one. Picked in this order: active periods (the two that started first),
// then the next coming up (soonest start), then the most recent ended
// (latest end), then any other coming up, then any other ended. Placed with
// the active one on the LEFT; if neither is active, the earlier start on
// the left. Everything else is "Other periods".
export function pickFullSize<P extends AuthorizationPeriodWithJobs>(periods: P[], today: CalendarDay): { full: P[]; others: P[] } {
  const byStart = (a: P, b: P) => cmp(a.startDate, b.startDate) || cmp(a.id, b.id);
  const statusOf = (p: P) => periodStatus(p, today);
  const active = periods.filter((p) => statusOf(p) === "running").sort(byStart);
  const upcoming = periods.filter((p) => statusOf(p) === "not_started").sort(byStart);
  // The latest end first; on a tie the later start, then the id, so the
  // choice never depends on the order the periods were added.
  const ended = periods
    .filter((p) => statusOf(p) === "ended")
    .sort((a, b) => cmp(b.endDate ?? "", a.endDate ?? "") || cmp(b.startDate, a.startDate) || cmp(a.id, b.id));
  const priority = [...active.slice(0, 2), ...upcoming.slice(0, 1), ...ended.slice(0, 1), ...upcoming.slice(1), ...ended.slice(1)];
  const chosen = priority.slice(0, 2);
  const full = [...chosen].sort((a, b) => {
    const aActive = statusOf(a) === "running";
    const bActive = statusOf(b) === "running";
    if (aActive !== bActive) return aActive ? -1 : 1;
    return byStart(a, b);
  });
  return { full, others: periods.filter((p) => !full.includes(p)) };
}

export type PeriodGroup<P extends AuthorizationPeriodWithJobs = AuthorizationPeriodWithJobs> = { type: AuthorizationType; periods: P[] };

// "Other periods", option C: one group per type; groups with an active or
// coming-up period first (soonest start), then all-ended groups (most
// recent end first). Rows newest first.
export function otherGroups<P extends AuthorizationPeriodWithJobs>(others: P[], today: CalendarDay): PeriodGroup<P>[] {
  const groups = TRACK_ORDER.map((type) => ({
    type,
    // Newest start first; ties by end date, then id (never by input order).
    periods: others
      .filter((p) => p.type === type)
      .sort((a, b) => cmp(b.startDate, a.startDate) || cmp(b.endDate ?? "9999", a.endDate ?? "9999") || cmp(a.id, b.id)),
  })).filter((g) => g.periods.length > 0);
  const live = (g: PeriodGroup<P>) => g.periods.filter((p) => periodStatus(p, today) !== "ended");
  const soonest = (g: PeriodGroup<P>) => live(g).map((p) => p.startDate).sort()[0]!;
  const latestEnd = (g: PeriodGroup<P>) => g.periods.map((p) => p.endDate ?? today).sort().at(-1)!;
  return [
    ...groups.filter((g) => live(g).length > 0).sort((a, b) => (soonest(a) < soonest(b) ? -1 : 1)),
    ...groups.filter((g) => live(g).length === 0).sort((a, b) => (latestEnd(a) < latestEnd(b) ? 1 : -1)),
  ];
}

export type GroupTag = "active" | "coming_up" | null;

// One summary line per group: "1 period", a quiet sub text, and a tag only
// for Active or Coming up (ended is quiet text, no tag).
export function groupSummary(group: PeriodGroup, today: CalendarDay): { count: string; sub: string; tag: GroupTag } {
  const n = group.periods.length;
  const count = n === 1 ? "1 period" : `${n} periods`;
  const statuses = group.periods.map((p) => periodStatus(p, today));
  const tag: GroupTag = statuses.includes("running") ? "active" : statuses.includes("not_started") ? "coming_up" : null;
  const coming = group.periods.filter((p) => periodStatus(p, today) === "not_started").map((p) => p.startDate).sort()[0];
  const lastEnd = group.periods.map((p) => p.endDate ?? today).sort().at(-1)!;
  const when = coming ? `Starts ${formatLegalDay(coming)}` : tag === "active" ? null : `Ended ${formatMonthYear(lastEnd)}`;
  const bits: string[] = [];
  if (group.type === "cpt") {
    const days = fullTimeCpt(group.periods, today).days;
    if (n === 1 && when) bits.push(when);
    if (days > 0) bits.push(`${days} days of full-time`);
  } else if (group.type === "pre_completion_opt") {
    const tenths = preCompletionUsed(group.periods, today)?.tenths ?? 0;
    bits.push(tenths > 120 ? `About ${formatMonths(tenths)} months, more than your 12` : `About ${formatMonths(tenths)} of your 12 months`);
  } else if (when) {
    bits.push(when);
  }
  return { count, sub: bits.join(" · "), tag };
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
// `closes`: the window's last day; after it the opening row says "passed",
// never "already open".
export function opensText(date: CalendarDay, today: CalendarDay, closes?: CalendarDay): string {
  if (closes !== undefined && today > closes) return "passed";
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
