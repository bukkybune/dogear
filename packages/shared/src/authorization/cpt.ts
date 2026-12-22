// Stage 3: the full-time CPT total and the months of pre-completion OPT.
// Neither is an unemployment count, and nothing here is a limit the
// government publishes in days: the 365/274 lines are app choices
// (RULE_BASIS.cptYearDays), and the months are an estimate. The page always
// says "estimate, confirm with your DSO".
import type { AuthorizationType, WorkSchedule } from "./constants";
import { dayNumber, minDay, rangesOverlap, type CalendarDay } from "./days";
import { CPT_GETTING_CLOSE_DAYS, CPT_YEAR_DAYS } from "./rules";

export type SchedulePeriod = {
  type: AuthorizationType;
  startDate: CalendarDay;
  endDate: CalendarDay | null;
  workSchedule: WorkSchedule | null;
};

// Every calendar day from start to end (inclusive), as day numbers.
function addDaysTo(set: Set<number>, start: CalendarDay, end: CalendarDay) {
  for (let n = dayNumber(start), last = dayNumber(end); n <= last; n++) set.add(n);
}

// --- Full-time CPT ------------------------------------------------------------

export type CptLevel = "none" | "getting_close" | "one_year";

export const cptLevel = (days: number): CptLevel =>
  days >= CPT_YEAR_DAYS ? "one_year" : days >= CPT_GETTING_CLOSE_DAYS ? "getting_close" : "none";

export type FullTimeCpt = {
  days: number; // each calendar day once, through today
  tenths: number; // the same in tenths of a month
  level: CptLevel;
  hasFullTime: boolean;
  hasPartTime: boolean; // shown: "Ask your DSO if part-time CPT affects your OPT."
  notIncluded: number; // CPT periods saved without full-time or part-time
};

// "Full-time CPT so far": the union of the days of every full-time CPT period
// from its start through today (or its end, if earlier). CPT periods may
// overlap, so a day covered twice counts once. Part-time and unset periods
// never add a day.
export function fullTimeCpt(periods: SchedulePeriod[], today: CalendarDay): FullTimeCpt {
  const cpts = periods.filter((p) => p.type === "cpt");
  const days = new Set<number>();
  for (const p of cpts) {
    if (p.workSchedule !== "full_time" || p.startDate > today) continue;
    addDaysTo(days, p.startDate, p.endDate === null ? today : minDay(p.endDate, today));
  }
  return {
    days: days.size,
    tenths: monthsTenths(2 * days.size),
    level: cptLevel(days.size),
    hasFullTime: cpts.some((p) => p.workSchedule === "full_time"),
    hasPartTime: cpts.some((p) => p.workSchedule === "part_time"),
    notIncluded: cpts.filter((p) => p.workSchedule === null).length,
  };
}

// --- Pre-completion OPT -----------------------------------------------------

// How much of the 12 months of OPT pre-completion OPT takes (USCIS: the time
// approved is deducted at the same level; part-time counts as half). Counted
// on the whole authorized period, even past today, because approved time
// counts, not time worked. An open end stops at today. A day covered by
// full-time and part-time counts once, as full-time. Null when there is no
// pre-completion period at all.
export function preCompletionUsed(periods: SchedulePeriod[], today: CalendarDay): { halfDays: number; tenths: number } | null {
  const pres = periods.filter((p) => p.type === "pre_completion_opt");
  if (pres.length === 0) return null;
  const full = new Set<number>();
  const part = new Set<number>();
  for (const p of pres) {
    const end = p.endDate ?? today;
    if (p.workSchedule === null || end < p.startDate) continue;
    addDaysTo(p.workSchedule === "full_time" ? full : part, p.startDate, end);
  }
  let partOnly = 0;
  for (const n of part) if (!full.has(n)) partOnly++;
  const halfDays = 2 * full.size + partOnly;
  return { halfDays, tenths: monthsTenths(halfDays) };
}

// --- Months -----------------------------------------------------------------

// Half days to tenths of a month, with 12 months = 365 days. Integer math:
// tenths = days * 120 / 365 = halfDays * 60 / 365. No exact ties exist.
export const monthsTenths = (halfDays: number) => Math.round((halfDays * 60) / 365);

// "6", "7.5": one decimal place, a trailing ".0" dropped.
export const formatMonths = (tenths: number) => (tenths % 10 === 0 ? String(tenths / 10) : (tenths / 10).toFixed(1));

// --- Soft notes (never blocking) ------------------------------------------------

export type ScheduleNote =
  | { kind: "ends_after_program_end"; programEnd: CalendarDay }
  | { kind: "overlaps_opt"; opt: { startDate: CalendarDay; endDate: CalendarDay | null } };

// The end date is after the survey's program end date (CPT and pre-completion
// OPT happen before it). An open end says nothing.
function endsAfter(period: SchedulePeriod, programEnd: CalendarDay | null): ScheduleNote[] {
  return programEnd !== null && period.endDate !== null && period.endDate > programEnd
    ? [{ kind: "ends_after_program_end", programEnd }]
    : [];
}

export function cptNotes(period: SchedulePeriod, periods: SchedulePeriod[], programEnd: CalendarDay | null): ScheduleNote[] {
  const notes = endsAfter(period, programEnd);
  const self = { start: period.startDate, end: period.endDate };
  const opt = periods.find((p) => p.type === "opt" && rangesOverlap(self, { start: p.startDate, end: p.endDate }));
  if (opt) notes.push({ kind: "overlaps_opt", opt: { startDate: opt.startDate, endDate: opt.endDate } });
  return notes;
}

export const preCompletionNotes = (period: SchedulePeriod, programEnd: CalendarDay | null): ScheduleNote[] =>
  endsAfter(period, programEnd);
