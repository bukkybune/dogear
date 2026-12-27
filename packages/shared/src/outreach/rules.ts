// Outreach rules (slice 2): pure, shared by the API (which applies them in
// the same transaction as the touch) and the web app (the dialog's prefill,
// the close-out offer).
import { addDays, dayNumber, type CalendarDay } from "../authorization/days";
import type { OutreachStatus } from "../outreach";

// A follow-up is suggested this many business days after a touch.
export const FOLLOW_UP_BUSINESS_DAYS = 4;
// The close-out offer comes after this many touches with no reply.
export const CLOSE_OUT_AFTER_TOUCHES = 3;

// 0 = Sunday … 6 = Saturday. Jan 1, 1970 (day 0) was a Thursday.
const weekdayOf = (day: CalendarDay) => (((dayNumber(day) + 4) % 7) + 7) % 7;
const isWeekend = (day: CalendarDay) => {
  const w = weekdayOf(day);
  return w === 0 || w === 6;
};

// n business days after `day`, skipping Saturdays and Sundays only (no
// holidays). From a weekend day the count starts on Monday.
export function addBusinessDays(day: CalendarDay, n: number): CalendarDay {
  let result = day;
  for (let left = n; left > 0; ) {
    result = addDays(result, 1);
    if (!isWeekend(result)) left--;
  }
  return result;
}

// A reply moves the person to Replied; any other touch moves To contact or
// No reply to Messaged. Replied never moves back on its own.
export function statusAfterTouch(current: OutreachStatus, replied: boolean): OutreachStatus {
  if (replied || current === "replied") return "replied";
  return "messaged";
}

export type FollowUpState = { followUpOn: CalendarDay | null; followUpSuggested: boolean };
const NO_FOLLOW_UP: FollowUpState = { followUpOn: null, followUpSuggested: false };

// After a touch: Replied or No reply ends the follow-up. A date set by hand is
// kept; otherwise the touch date plus 4 business days, marked suggested.
export function followUpAfterTouch(current: FollowUpState, statusAfter: OutreachStatus, touchDay: CalendarDay): FollowUpState {
  if (statusAfter === "replied" || statusAfter === "no_reply") return NO_FOLLOW_UP;
  // Only the two follow-up fields: `current` may be a whole person.
  if (current.followUpOn !== null && !current.followUpSuggested) return { followUpOn: current.followUpOn, followUpSuggested: false };
  return { followUpOn: addBusinessDays(touchDay, FOLLOW_UP_BUSINESS_DAYS), followUpSuggested: true };
}

// What logging a touch does to the person. A follow-up date sent with the
// touch (chosen in the dialog) counts as set by hand; null clears it; a reply
// clears it whatever was sent.
export function touchOutcome(
  person: { status: OutreachStatus } & FollowUpState,
  touch: { occurredOn: CalendarDay; replied: boolean; followUpOn?: CalendarDay | null },
): { status: OutreachStatus } & FollowUpState {
  const status = statusAfterTouch(person.status, touch.replied);
  if (status === "replied") return { status, ...NO_FOLLOW_UP };
  if (touch.followUpOn !== undefined) return { status, followUpOn: touch.followUpOn, followUpSuggested: false };
  return { status, ...followUpAfterTouch(person, status, touch.occurredOn) };
}

// "Three tries, no reply. Close it out?": 3 or more touches, none replied,
// while the person is Messaged. Only a suggestion.
export function shouldOfferCloseOut(person: { status: OutreachStatus; touches: readonly { replied: boolean }[] }): boolean {
  return person.status === "messaged" && person.touches.length >= CLOSE_OUT_AFTER_TOUCHES && person.touches.every((t) => !t.replied);
}
