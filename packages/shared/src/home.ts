// Home: the greeting, the Today rows, Closing soon and the OPT bar's ticks.
// Pure, so every rule is tested with dates written out. Days are the user's
// calendar days: callers pass `today` and `toDay` (instant → their day).
import type { ApplicationStatus } from "./applications";
import { addDays, dayNumber, type CalendarDay } from "./authorization/days";
import { WARNING_THRESHOLDS } from "./authorization/rules";
import { CALENDAR_RANGE_MAX_DAYS } from "./calendar";

// A job still at Saved this many days (or more) shows as Waiting.
export const WAITING_AFTER_DAYS = 5;
export const TODAY_MAX_ROWS = 6;
export const TODAY_MAX_WAITING = 3;
// Interviews from now through the end of the day after tomorrow.
export const INTERVIEW_DAYS_AHEAD = 2;
// Closing soon: Saved jobs closing from today through today + 7.
export const CLOSING_SOON_DAYS = 7;
export const CLOSING_SOON_MAX = 5;

export type GreetingPart = "morning" | "afternoon" | "evening";

// Morning 5 to 11, afternoon 12 to 17, evening otherwise (the local hour).
export function greetingPart(hour: number): GreetingPart {
  if (hour >= 5 && hour <= 11) return "morning";
  if (hour >= 12 && hour <= 17) return "afternoon";
  return "evening";
}

// What Home needs from a job (an ApplicationListItem has all of it).
export type HomeJob = {
  id: string;
  company: string;
  roleTitle: string;
  currentStatus: ApplicationStatus;
  nextFollowUpOn: CalendarDay | null;
  closesOn: CalendarDay | null;
  lastActivityAt: string;
  nextInterview: { scheduledAt: string; type: string } | null;
};

// From GET /calendar (every interview, and one follow-up per person).
export type HomeInterview = { id: string; applicationId: string; company: string; roleTitle: string; scheduledAt: string; type: string };
export type HomePersonFollowUp = { personId: string; name: string; followUpOn: CalendarDay; applicationId: string; company: string; roleTitle: string };

type JobRef = { key: string; applicationId: string; company: string; roleTitle: string };
export type TodayRow =
  | (JobRef & { kind: "interview"; scheduledAt: string; day: CalendarDay; type: string })
  | (JobRef & { kind: "follow_up"; day: CalendarDay; overdue: boolean; person: { id: string; name: string } | null })
  | (JobRef & { kind: "waiting"; since: CalendarDay; days: number; closesOn: CalendarDay | null });

export type TodayResult = {
  rows: TodayRow[];
  // Every row, shown or not ("N things could use you today").
  total: number;
  // Waiting jobs not shown ("N more saved jobs"), and other rows not shown.
  moreSaved: number;
  moreOther: number;
};

type Context = { now: Date; today: CalendarDay; toDay: (iso: string) => CalendarDay };

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function todayRows(
  input: { jobs: readonly HomeJob[]; interviews: readonly HomeInterview[]; personFollowUps: readonly HomePersonFollowUp[] },
  { now, today, toDay }: Context,
): TodayResult {
  const lastInterviewDay = addDays(today, INTERVIEW_DAYS_AHEAD);
  type Interview = Extract<TodayRow, { kind: "interview" }>;
  const interviews: Interview[] = input.interviews
    .filter((i) => Date.parse(i.scheduledAt) >= now.getTime() && toDay(i.scheduledAt) <= lastInterviewDay)
    .sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt) || byText(a.id, b.id))
    .map((i) => ({
      kind: "interview",
      key: `interview:${i.id}`,
      applicationId: i.applicationId,
      company: i.company,
      roleTitle: i.roleTitle,
      scheduledAt: i.scheduledAt,
      day: toDay(i.scheduledAt),
      type: i.type,
    }));

  type FollowUp = Extract<TodayRow, { kind: "follow_up" }>;
  const followUps: FollowUp[] = [
    ...input.jobs
      .filter((j) => j.nextFollowUpOn !== null && j.nextFollowUpOn <= today)
      .map((j): FollowUp => ({
        kind: "follow_up",
        key: `follow_up:${j.id}`,
        applicationId: j.id,
        company: j.company,
        roleTitle: j.roleTitle,
        day: j.nextFollowUpOn!,
        overdue: j.nextFollowUpOn! < today,
        person: null,
      })),
    ...input.personFollowUps
      .filter((p) => p.followUpOn <= today)
      .map((p): FollowUp => ({
        kind: "follow_up",
        key: `person_follow_up:${p.personId}`,
        applicationId: p.applicationId,
        company: p.company,
        roleTitle: p.roleTitle,
        day: p.followUpOn,
        overdue: p.followUpOn < today,
        person: { id: p.personId, name: p.name },
      })),
  ].sort((a, b) => byText(a.day, b.day) || byText(a.key, b.key));

  type Waiting = Extract<TodayRow, { kind: "waiting" }>;
  const waiting: Waiting[] = input.jobs
    .filter((j) => j.currentStatus === "saved" && j.nextInterview === null)
    .map((j): Waiting => {
      const since = toDay(j.lastActivityAt);
      return {
        kind: "waiting",
        key: `waiting:${j.id}`,
        applicationId: j.id,
        company: j.company,
        roleTitle: j.roleTitle,
        since,
        days: dayNumber(today) - dayNumber(since),
        closesOn: j.closesOn,
      };
    })
    .filter((w) => w.days >= WAITING_AFTER_DAYS)
    // A closing date first (soonest first), then the oldest.
    .sort((a, b) => {
      if (a.closesOn !== b.closesOn) {
        if (a.closesOn === null) return 1;
        if (b.closesOn === null) return -1;
        return byText(a.closesOn, b.closesOn);
      }
      return byText(a.since, b.since) || byText(a.key, b.key);
    });

  const others: TodayRow[] = [
    ...interviews.filter((i) => i.day === today),
    ...followUps,
    ...interviews.filter((i) => i.day !== today),
  ];
  const shownOthers = others.slice(0, TODAY_MAX_ROWS);
  const shownWaiting = waiting.slice(0, Math.min(TODAY_MAX_WAITING, TODAY_MAX_ROWS - shownOthers.length));
  return {
    rows: [...shownOthers, ...shownWaiting],
    total: others.length + waiting.length,
    moreSaved: waiting.length - shownWaiting.length,
    moreOther: others.length - shownOthers.length,
  };
}

// Saved jobs whose closing date is today through today + 7, soonest first.
export function closingSoon<J extends HomeJob>(jobs: readonly J[], today: CalendarDay): J[] {
  const last = addDays(today, CLOSING_SOON_DAYS);
  return jobs
    .filter((j) => j.currentStatus === "saved" && j.closesOn !== null && j.closesOn >= today && j.closesOn <= last)
    .sort((a, b) => byText(a.closesOn!, b.closesOn!) || byText(a.company, b.company))
    .slice(0, CLOSING_SOON_MAX);
}

// The OPT bar's ticks: where "Getting close" and "Limit at risk" start
// (30 and 10 days left), so a tick means what the warning word means.
export function optTicks(limit: number): number[] {
  return [limit - WARNING_THRESHOLDS.gettingCloseDaysLeft, limit - WARNING_THRESHOLDS.atRiskDaysLeft];
}

// The GET /calendar range Home reads: through the day after tomorrow (the
// last interviews shown), reaching back as far as one request allows, so
// overdue follow-ups are found (the same reach as the Calendar's agenda).
export function homeCalendarRange(today: CalendarDay): { from: CalendarDay; to: CalendarDay } {
  const to = addDays(today, INTERVIEW_DAYS_AHEAD);
  return { from: addDays(to, -(CALENDAR_RANGE_MAX_DAYS - 1)), to };
}
