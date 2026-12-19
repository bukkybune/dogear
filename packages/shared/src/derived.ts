import type { ApplicationStatus } from "./applications";

// Values derived from stored data, never stored themselves (CLAUDE.md:
// "derive, don't store"). Pure functions with `now` passed in, so the web
// app, the API, and tests all compute them the same way.

const DAY_MS = 24 * 60 * 60 * 1000;

// "Ghosted": still applied, with no status event for this many days.
export const GHOSTED_AFTER_DAYS = 14;

// Whole days since an ISO timestamp. Never negative: a timestamp a little in
// the future (clock drift, the 5-minute tolerance) counts as 0.
export function daysSince(iso: string, now: Date): number {
  const elapsed = now.getTime() - Date.parse(iso);
  return Math.max(0, Math.floor(elapsed / DAY_MS));
}

export function isGhosted(
  application: { currentStatus: ApplicationStatus; lastActivityAt: string },
  now: Date,
): boolean {
  return (
    application.currentStatus === "applied" &&
    daysSince(application.lastActivityAt, now) >= GHOSTED_AFTER_DAYS
  );
}
