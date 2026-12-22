// Small helpers about periods themselves (not the day count).
import type { AuthorizationType } from "./constants";
import { addDays, addMonths, addMonthsClamped, dayNumber, isCalendarDay, type CalendarDay } from "./days";
import { typeInSentence } from "./jobs";
import { OPT_WINDOWS, PERIOD_LENGTH_MONTHS, PERIOD_MAX_MONTHS, RULES_CHECKED_ON, RULES_STALE_AFTER_MONTHS, STEM_HINT_DAYS_BEFORE_OPT_END } from "./rules";

// A suggested end date for the form: start + 12 months - 1 day for OPT,
// 24 months for STEM OPT. Null for types without a usual length, or a start
// that is not a real day yet (while typing). Only a suggestion: the EAD card
// decides, and the form saves whatever is in the field.
export function suggestedEndDate(type: AuthorizationType, start: string): CalendarDay | null {
  if (!isCalendarDay(start)) return null;
  if (type !== "opt" && type !== "stem_opt") return null;
  return addDays(addMonths(start, PERIOD_LENGTH_MONTHS[type]), -1);
}

// Whether to mention STEM OPT's 150-day total (an app choice, rules.ts): when
// a STEM OPT period exists, or when the OPT ends within 120 days from today
// (today included, past end dates not).
export function showStemTotal(
  periods: { type: AuthorizationType }[],
  optEndDate: CalendarDay | null,
  today: CalendarDay,
): boolean {
  if (periods.some((p) => p.type === "stem_opt")) return true;
  if (optEndDate === null || !isCalendarDay(optEndDate)) return false;
  const daysLeft = dayNumber(optEndDate) - dayNumber(today);
  return daysLeft >= 0 && daysLeft <= STEM_HINT_DAYS_BEFORE_OPT_END;
}

// How old the rules are: "stale" from RULES_STALE_AFTER_MONTHS calendar
// months after they were last checked (an app choice, rules.ts).
export function rulesAge(today: CalendarDay, checkedOn: CalendarDay = RULES_CHECKED_ON) {
  const staleFrom = addMonthsClamped(checkedOn, RULES_STALE_AFTER_MONTHS);
  return { checkedOn, staleFrom, stale: today >= staleFrom };
}

// The STEM OPT filing window for the nudge: from 90 days before the OPT ends
// ("up to 90 days prior to the expiration date", 8 CFR 214.2(f)(11)(i)(C))
// through the OPT end date. Null outside it. Not a rule for everyone: the
// page says "if your degree is STEM-eligible".
// `optStart`: the window never opens before the OPT itself started (a short
// OPT would otherwise "open" before its first day).
export function stemWindow(optEnd: CalendarDay | null, today: CalendarDay, optStart?: CalendarDay): { opens: CalendarDay } | null {
  if (optEnd === null) return null;
  const opens = stemWindowOpens(optEnd, optStart);
  return today >= opens && today <= optEnd ? { opens } : null;
}

// The first day of the STEM OPT window: 90 days before the OPT ends, never
// before the OPT started. Also used by the calendar, which shows it ahead.
export function stemWindowOpens(optEnd: CalendarDay, optStart?: CalendarDay): CalendarDay {
  const ninetyBefore = addDays(optEnd, -OPT_WINDOWS.stemFilingDaysBeforeOptEnd);
  return optStart !== undefined && optStart > ninetyBefore ? optStart : ninetyBefore;
}

// Soft length warnings for the period form (never blocking): an OPT period
// longer than 12 months, a STEM OPT period longer than 24 months. "Exactly"
// is start + 12 (or 24) months - 1 day, the same as the suggested end date.
// Pre-completion OPT reuses the OPT lengths (stage 3, an app choice) but never
// gets a suggested end date: it is often a few months. CPT has no length rule.
export type PeriodLengthWarning = "opt_over_12_months" | "stem_over_24_months" | "pre_over_12_months";

const LENGTH_WARNING: Record<keyof typeof PERIOD_LENGTH_MONTHS, PeriodLengthWarning> = {
  opt: "opt_over_12_months",
  stem_opt: "stem_over_24_months",
  pre_completion_opt: "pre_over_12_months",
};

const hasLengthRule = (type: AuthorizationType): type is keyof typeof PERIOD_LENGTH_MONTHS => type in PERIOD_LENGTH_MONTHS;

export function periodLengthWarning(type: AuthorizationType, start: string, end: string | null): PeriodLengthWarning | null {
  if (!hasLengthRule(type) || end === null || !isCalendarDay(start) || !isCalendarDay(end)) return null;
  const longest = addDays(addMonths(start, PERIOD_LENGTH_MONTHS[type]), -1);
  return end > longest ? LENGTH_WARNING[type] : null;
}

// The firm limit (an app choice, rules.ts): OPT and pre-completion OPT longer
// than 24 months, STEM OPT longer than 36, are refused. Calendar months like
// the soft warning (exactly 24 months = start + 24 months - 1 day).
export function periodTooLong(type: AuthorizationType, start: string, end: string | null): boolean {
  if (!hasLengthRule(type)) return false;
  if (end === null || !isCalendarDay(start) || !isCalendarDay(end)) return false;
  return end > addDays(addMonths(start, PERIOD_MAX_MONTHS[type]), -1);
}

export const periodTooLongMessage = (type: AuthorizationType) =>
  `That's longer than any ${typeInSentence(type)} period we know of. Check the dates on your EAD card.`;
