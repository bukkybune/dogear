import {
  countingJobs,
  daysInclusive,
  daysUntil,
  jobVerdict,
  optSummary,
  optTicks,
  stemSummary,
  stemWarningLevel,
  tense,
  warningLevel,
  type ActivityPoint,
  type ActivityRange,
  type AuthorizationResponse,
  type CalendarDay,
  type GreetingPart,
  type TodayRow,
  type WarningLevel,
} from "@dogear/shared";
import { currentPeriod, periodStatus } from "./authorization-view";
import { formatWallTime, localTime } from "./calendar-view";
import { formatDay } from "./dates";

// The Home OPT bar. It reuses exactly what the Authorization page uses, so
// the two never disagree: the current period (currentPeriod), its count
// (optSummary or stemSummary, with every period's jobs), whether you are
// working today (count.employedToday) and the warning word (warningLevel or
// stemWarningLevel). Nothing is stored; null means "no bar".
export type OptBarTick = { day: number; percent: number };

export type OptBar = {
  label: "OPT" | "STEM OPT";
  // The current period's first day (Analytics counts applications since it).
  startDate: CalendarDay;
  limit: number;
  // Days used against the limit (STEM: including the days before it). Null
  // while the STEM days before are unknown: no total, no days left.
  used: number | null;
  left: number | null;
  // Days used on STEM OPT itself (STEM only), for the unknown case.
  stemUsed: number | null;
  level: WarningLevel | "unknown";
  working: boolean;
  // Who you work for today (the counting jobs that cover today), in start order.
  employers: string[];
  endDate: CalendarDay | null;
  periodDaysLeft: number | null;
  // Bar fills, 0 to 100: days used of the limit; how much of the period has
  // passed (working state; null without an end date).
  usedPercent: number;
  passedPercent: number | null;
  // The warning thresholds (60 and 80 of 90; 120 and 140 of 150); none when unknown.
  ticks: OptBarTick[];
  // No end date saved, or the STEM days before are unknown: link to Authorization.
  needsAuthorizationLink: boolean;
};

const percent = (part: number, whole: number) => Math.min(100, Math.max(0, (part / whole) * 100));

export function optBarModel(auth: AuthorizationResponse | undefined, today: CalendarDay): OptBar | null {
  if (!auth?.enabled) return null;
  const { periods } = auth;
  const period = currentPeriod(periods, today, ["opt", "stem_opt"]);
  // Only while the period is running: hidden before it starts and after it ends.
  if (!period || periodStatus(period, today) !== "running") return null;
  const type = period.type as "opt" | "stem_opt";

  let count;
  let limit: number;
  let used: number | null;
  let left: number | null;
  let stemUsed: number | null = null;
  let level: WarningLevel | "unknown";
  if (type === "opt") {
    const summary = optSummary({ ...period, type }, today, periods);
    count = summary.count;
    ({ limit, used, left } = summary);
    level = warningLevel(summary, count.employedToday, count.status);
  } else {
    const summary = stemSummary({ ...period, type }, periods, today);
    count = summary.count;
    limit = summary.limit;
    used = summary.total;
    left = summary.left;
    stemUsed = summary.stemUsed;
    level = stemWarningLevel(summary);
  }

  const working = count.employedToday;
  // The jobs behind "working": counting jobs (any OPT or STEM OPT period's,
  // like the counter) whose dates cover today and that help stop the count.
  const employers = working
    ? countingJobs(period, periods)
        .filter((job) => job.startDate <= today && (job.endDate === null || job.endDate >= today))
        .filter((job) => ["counts", "combines"].includes(jobVerdict(job, type)))
        .sort((a, b) => (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0))
        .map((job) => job.employer)
        .filter((name, i, all) => all.indexOf(name) === i)
    : [];

  const { endDate } = period;
  return {
    label: type === "opt" ? "OPT" : "STEM OPT",
    startDate: period.startDate,
    limit,
    used,
    left,
    stemUsed,
    level,
    working,
    employers,
    endDate,
    periodDaysLeft: endDate === null ? null : daysUntil(today, endDate),
    usedPercent: percent(used ?? stemUsed ?? 0, limit),
    passedPercent: endDate === null ? null : percent(daysInclusive(period.startDate, today), daysInclusive(period.startDate, endDate)),
    ticks: used === null ? [] : optTicks(limit).map((day) => ({ day, percent: percent(day, limit) })),
    needsAuthorizationLink: endDate === null || used === null,
  };
}

// --- Text -------------------------------------------------------------------------

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// "Good morning, Sam": the first word of Your name (Settings), or "Good morning".
export function greetingText(part: GreetingPart, name: string | null | undefined): string {
  const first = name?.trim().split(/\s+/)[0];
  return first ? `Good ${part}, ${first}` : `Good ${part}`;
}

export const thingsText = (n: number) => (n === 1 ? "1 thing could use you today" : `${n} things could use you today`);

// "Sunday, Dec 27" for the local day.
export function todayLabel(now: Date): string {
  return `${WEEKDAYS[now.getDay()]}, ${now.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
}

export const TODAY_TAGS: Record<TodayRow["kind"], string> = { follow_up: "Follow-up", interview: "Interview", waiting: "Waiting" };

export function todayTitle(row: TodayRow): string {
  if (row.kind === "follow_up" && row.person) return `${row.person.name} · ${row.company}`;
  return `${row.company} · ${row.roleTitle}`;
}

// The muted line under a row's title.
export function todayLine(row: TodayRow, today: CalendarDay, now: Date): string {
  if (row.kind === "follow_up") return row.overdue ? `Follow-up date was ${formatDay(row.day, now)}` : "Follow-up date is today";
  if (row.kind === "interview") {
    const offset = daysUntil(today, row.day);
    const day = offset === 0 ? "Today" : offset === 1 ? "Tomorrow" : WEEKDAYS[new Date(row.scheduledAt).getDay()];
    return `${day}, ${formatWallTime(localTime(row.scheduledAt))}`;
  }
  const saved = row.days === 1 ? "Saved 1 day ago" : `Saved ${row.days} days ago`;
  if (!row.closesOn) return `${saved}, not applied yet`;
  // "closes Dec 30", "closes today", "closed Dec 26" (the user's day).
  const when = row.closesOn === today ? "today" : formatDay(row.closesOn, now);
  return `${saved} · ${tense("closes", row.closesOn, today)} ${when}`;
}

// The Activity chart's aria-label: every group and its non-zero values.
// "Activity chart, this week. Mon: 1 saved. Tue: none. Wed: 1 interview."
const RANGE_PHRASE: Record<ActivityRange, string> = { week: "this week", month: "this month", all: "all time" };
export function activityAriaLabel(range: ActivityRange, points: readonly ActivityPoint[]): string {
  const groups = points.map((p) => {
    const parts = [
      ...(p.saved ? [`${p.saved} saved`] : []),
      ...(p.applied ? [`${p.applied} applied`] : []),
      ...(p.interviews ? [p.interviews === 1 ? "1 interview" : `${p.interviews} interviews`] : []),
    ];
    return `${p.label}: ${parts.length ? parts.join(", ") : "none"}.`;
  });
  return [`Activity chart, ${RANGE_PHRASE[range]}.`, ...groups].join(" ");
}
