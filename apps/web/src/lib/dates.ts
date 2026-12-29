// Date handling for the UI. Two kinds of values, never mixed:
// - instants (ISO timestamps, e.g. occurredAt): shown in the user's local time
// - calendar days ("YYYY-MM-DD", e.g. nextFollowUpOn): shown exactly as stored

import { tense } from "@dogear/shared";

const pad = (n: number) => String(n).padStart(2, "0");

// Today's calendar day in the user's time zone, as "YYYY-MM-DD".
export function localDay(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// Turn a day picked in a date input ("when did this happen?") into the
// occurredAt to send. Today → undefined, so the server uses the exact
// current time. A past day → noon local time on that day: midnight would
// show as the previous day for anyone west of UTC.
export function occurredAtForDay(day: string, now: Date = new Date()): string | undefined {
  if (day === localDay(now)) return undefined;
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y!, m! - 1, d!, 12, 0, 0).toISOString();
}

// Show the year only when a date is more than about six months away (either
// way). Near dates read better without it ("Jan 8" in late December), and
// far ones need it to be unambiguous.
export const YEAR_SHOWN_BEYOND_DAYS = 183;

export function showYear(date: Date, now: Date): boolean {
  return Math.abs(date.getTime() - now.getTime()) > YEAR_SHOWN_BEYOND_DAYS * 86_400_000;
}

// "Jan 5" for a calendar day (with the year when far away, see showYear).
// Built in UTC on both sides, so no time zone can move it to another day.
export function formatDay(day: string, now: Date = new Date()): string {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(Date.UTC(y!, m! - 1, d!));
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
    ...(showYear(date, now) && { year: "numeric" }),
  });
}

// "Dec 14, 4:00 PM" for an instant, in the user's local time.
export function formatInstant(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

// "today", "1 day ago", "6 days ago".
export function formatDaysAgo(days: number): string {
  if (days === 0) return "today";
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

// A follow-up day on a card or a person's strip: "Follow up Dec 30" today and
// later, "Follow-up was due Dec 20" once the day has passed (the user's day).
export function followUpText(day: string, now: Date = new Date()): string {
  const when = formatDay(day, now);
  return day < localDay(now) ? `Follow-up ${tense("is due", day, localDay(now))} ${when}` : `Follow up ${when}`;
}
