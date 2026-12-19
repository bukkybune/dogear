import type { ApplicationStatus } from "./applications";

// Values derived from stored data, never stored themselves (CLAUDE.md:
// "derive, don't store"). Pure functions with `now` passed in, so the web
// app, the API, and tests all compute them the same way.

const DAY_MS = 24 * 60 * 60 * 1000;

// "No reply": still applied, with no status event for this many days, and no
// upcoming interview. The single place this number lives; change it here.
export const NO_REPLY_AFTER_DAYS = 30;

// Whole days since an ISO timestamp. Never negative: a timestamp a little in
// the future (clock drift, the 5-minute tolerance) counts as 0.
export function daysSince(iso: string, now: Date): number {
  const elapsed = now.getTime() - Date.parse(iso);
  return Math.max(0, Math.floor(elapsed / DAY_MS));
}

export function isNoReply(
  application: {
    currentStatus: ApplicationStatus;
    lastActivityAt: string;
    // The next interview that has not happened yet, if any (list items carry
    // it from the API). Optional so callers without interviews still work.
    nextInterview?: { scheduledAt: string } | null;
  },
  now: Date,
): boolean {
  // An interview on the calendar is a reply, whatever the status says.
  const hasUpcomingInterview =
    application.nextInterview != null && Date.parse(application.nextInterview.scheduledAt) > now.getTime();
  return (
    application.currentStatus === "applied" &&
    !hasUpcomingInterview &&
    daysSince(application.lastActivityAt, now) >= NO_REPLY_AFTER_DAYS
  );
}

// The entry that decides the current status: the most recently RECORDED one
// (createdAt, then occurredAt, then id), the same order the API uses. Dates
// (occurredAt) only order the timeline; they never decide the status.
type RecordedEntry = { id: string; createdAt: string; occurredAt: string };

export function compareByRecorded(a: RecordedEntry, b: RecordedEntry): number {
  return (
    Date.parse(b.createdAt) - Date.parse(a.createdAt) ||
    Date.parse(b.occurredAt) - Date.parse(a.occurredAt) ||
    (b.id > a.id ? 1 : b.id < a.id ? -1 : 0)
  );
}

export function currentStatusEntry<T extends RecordedEntry>(timeline: readonly T[]): T | undefined {
  return [...timeline].sort(compareByRecorded)[0];
}
