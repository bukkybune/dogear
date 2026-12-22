// Small helpers about periods themselves (not the day count).
import type { AuthorizationType } from "./constants";
import { addDays, addMonths, addMonthsClamped, dayNumber, isCalendarDay, type CalendarDay } from "./days";
import { AUTHORIZATION_TYPE_LABELS } from "./jobs";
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
export function stemWindow(optEnd: CalendarDay | null, today: CalendarDay): { opens: CalendarDay } | null {
  if (optEnd === null) return null;
  const opens = addDays(optEnd, -OPT_WINDOWS.stemFilingDaysBeforeOptEnd);
  return today >= opens && today <= optEnd ? { opens } : null;
}

// Soft length warnings for the period form (never blocking): an OPT period
// longer than 12 months, a STEM OPT period longer than 24 months. "Exactly"
// is start + 12 (or 24) months - 1 day, the same as the suggested end date.
export type PeriodLengthWarning = "opt_over_12_months" | "stem_over_24_months";

export function periodLengthWarning(type: AuthorizationType, start: string, end: string | null): PeriodLengthWarning | null {
  if (end === null || !isCalendarDay(end)) return null;
  const longest = suggestedEndDate(type, start);
  if (longest === null || end <= longest) return null;
  return type === "opt" ? "opt_over_12_months" : "stem_over_24_months";
}

// The firm limit (an app choice, rules.ts): an OPT period longer than 18
// months or a STEM OPT period longer than 30 is refused, counted in calendar
// months like the soft warning (exactly 18 months = start + 18 months - 1 day).
export function periodTooLong(type: AuthorizationType, start: string, end: string | null): boolean {
  if (type !== "opt" && type !== "stem_opt") return false;
  if (end === null || !isCalendarDay(start) || !isCalendarDay(end)) return false;
  return end > addDays(addMonths(start, PERIOD_MAX_MONTHS[type]), -1);
}

export const periodTooLongMessage = (type: AuthorizationType) =>
  `That's longer than any ${AUTHORIZATION_TYPE_LABELS[type]} period we know of. Check the dates on your EAD card.`;
