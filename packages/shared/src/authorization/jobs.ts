// A job's dates against its period. A job must share at least one day with
// its period (otherwise it is refused: 422 job_outside_period); a job that
// starts before or runs past the period is fine, and only the days inside
// count (the counter clips it). One wording for the API and the form.
import type { AuthorizationType } from "./constants";
import { rangesOverlap, type CalendarDay } from "./days";

export const AUTHORIZATION_TYPE_LABELS: Record<AuthorizationType, string> = {
  opt: "OPT",
  stem_opt: "STEM OPT",
  cpt: "CPT",
  other: "Other",
  pre_completion_opt: "Pre-completion OPT",
};

// The name in the middle of a sentence ("your pre-completion OPT period").
export const typeInSentence = (type: AuthorizationType) =>
  type === "pre_completion_opt" ? "pre-completion OPT" : AUTHORIZATION_TYPE_LABELS[type];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "Dec 22, 2025": authorization dates always show the year.
export function formatDayLong(day: CalendarDay): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

type Dates = { startDate: CalendarDay; endDate: CalendarDay | null };

export function jobOverlapsPeriod(job: Dates, period: Dates): boolean {
  return rangesOverlap({ start: job.startDate, end: job.endDate }, { start: period.startDate, end: period.endDate });
}

export function jobOutsidePeriodMessage(period: Dates & { type: AuthorizationType }): string {
  const dates = period.endDate
    ? `${formatDayLong(period.startDate)} – ${formatDayLong(period.endDate)}`
    : `from ${formatDayLong(period.startDate)}, no end date`;
  return `These dates are outside your ${AUTHORIZATION_TYPE_LABELS[period.type]} period (${dates}). Pick dates inside it.`;
}

// The soft warning: an OPT job that starts before the OPT start date (and
// still overlaps). Nobody may work on OPT before the start date on the EAD
// (RULE_BASIS.noWorkBeforeEad), so this is likely a typo. Not for STEM OPT.
export function jobStartsBeforeOpt(job: Dates, period: Dates & { type: AuthorizationType }): boolean {
  return period.type === "opt" && job.startDate < period.startDate && jobOverlapsPeriod(job, period);
}
