import type { CalendarDay } from "./authorization/days";

// Date labels in the right tense for the user's own calendar day: a day
// before today is past ("Program ended"), today and later are present
// ("Program ends", "ends today"). Calendar days compare as text (YYYY-MM-DD).
// Pass the user's local day (localDay() on the web), never a UTC one.

export const TENSE_VERBS = {
  ends: "ended",
  starts: "started",
  opens: "opened",
  closes: "closed",
  expires: "expired",
  "is due": "was due",
} as const;
export type TenseVerb = keyof typeof TENSE_VERBS;

export function tense(verb: TenseVerb, day: CalendarDay, today: CalendarDay): string {
  return day < today ? TENSE_VERBS[verb] : verb;
}
