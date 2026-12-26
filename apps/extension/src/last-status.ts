import { APPLICATION_STATUSES, type ApplicationStatus } from "@dogear/shared";

// The status the next new job starts on: the last one picked in the popup.
// Kept in chrome.storage.local (never localStorage). Closed is never a
// starting status, so it is never stored and never read back; anything
// missing or unknown means Saved.
export const LAST_STATUS_KEY = "dogear.newJobStatus";

// A new job starts at any status up to Offer.
export const NEW_JOB_STATUSES: readonly ApplicationStatus[] = APPLICATION_STATUSES.filter((s) => s !== "closed");

const isNewJobStatus = (value: unknown): value is ApplicationStatus =>
  typeof value === "string" && (NEW_JOB_STATUSES as readonly string[]).includes(value);

export async function loadLastStatus(): Promise<ApplicationStatus> {
  try {
    const value = (await chrome.storage.local.get(LAST_STATUS_KEY))[LAST_STATUS_KEY];
    return isNewJobStatus(value) ? value : "saved";
  } catch {
    return "saved";
  }
}

export async function saveLastStatus(status: ApplicationStatus): Promise<void> {
  if (!isNewJobStatus(status)) return;
  await chrome.storage.local.set({ [LAST_STATUS_KEY]: status });
}
