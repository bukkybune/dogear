import type { ApplicationListItem, Interview } from "@dogear/shared";

// An interview is upcoming until its start time. The list's nextInterview was
// computed by the server when the list was fetched; a page left open can be
// hours old, so always compare against the current time before showing it.

export function isUpcoming(scheduledAt: string, now: Date): boolean {
  return Date.parse(scheduledAt) > now.getTime();
}

// The list item's next interview, or null if it has started since the list
// was fetched.
export function upcomingNextInterview(application: Pick<ApplicationListItem, "nextInterview">, now: Date) {
  const next = application.nextInterview;
  return next && isUpcoming(next.scheduledAt, now) ? next : null;
}

// Upcoming soonest first; past most recent first.
export function splitInterviews(interviews: Interview[], now: Date) {
  const upcoming = interviews
    .filter((i) => isUpcoming(i.scheduledAt, now))
    .sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt));
  const past = interviews
    .filter((i) => !isUpcoming(i.scheduledAt, now))
    .sort((a, b) => Date.parse(b.scheduledAt) - Date.parse(a.scheduledAt));
  return { upcoming, past };
}

// "Thu, Jan 8, 2:00 PM" in local time (or the given zone), with the year when
// it is not this year.
export function formatInterviewTime(iso: string, now: Date = new Date(), timeZone?: string): string {
  const date = new Date(iso);
  const yearOf = (d: Date) =>
    Number(new Intl.DateTimeFormat("en-US", { year: "numeric", ...(timeZone && { timeZone }) }).format(d));
  return date.toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    ...(timeZone && { timeZone }),
    ...(yearOf(date) !== yearOf(now) && { year: "numeric" }),
  });
}
