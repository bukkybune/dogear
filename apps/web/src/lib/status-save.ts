import type {
  ApplicationStatus,
  ApplicationWithTimeline,
  CloseReason,
  StatusEvent,
  UpdateEventInput,
  UpdateStatusInput,
} from "@dogear/shared";
import { currentStatusEntry } from "@dogear/shared";
import { localDay, occurredAtForDay } from "./dates";

// What the drawer's status form "Save" should do. A pure function of the form
// and the application, so every rule is unit-tested; the component only
// carries out the returned steps, in order.

export type StatusFormValues = {
  status: ApplicationStatus;
  day: string; // YYYY-MM-DD, "Date of this change"
  note: string;
  closeReason: CloseReason | "";
};

export type SaveStep =
  | { kind: "change-status"; input: UpdateStatusInput }
  | { kind: "edit-event"; eventId: string; input: UpdateEventInput };

// The most recently recorded entry with this status (the same order the API
// uses for the current status). For the current status this is the entry
// that made it current, so a date edit moves that one.
export function latestEventWithStatus(
  timeline: StatusEvent[],
  status: ApplicationStatus,
): StatusEvent | undefined {
  return currentStatusEntry(timeline.filter((e) => e.status === status));
}

// The date the form shows: for the current status, the day it was reached
// (its latest event); for any other status, today.
export function defaultDayFor(
  application: Pick<ApplicationWithTimeline, "currentStatus" | "timeline">,
  status: ApplicationStatus,
  now: Date = new Date(),
): string {
  if (status !== application.currentStatus) return localDay(now);
  const event = latestEventWithStatus(application.timeline, status);
  return event ? localDay(new Date(event.occurredAt)) : localDay(now);
}

// Editing an existing event's date: today means the exact current time (PATCH
// has no "use now"); a past day is local noon, like everywhere else.
export function instantForEditedDay(day: string, now: Date = new Date()): string {
  return occurredAtForDay(day, now) ?? now.toISOString();
}

export function planStatusSave(
  application: Pick<ApplicationWithTimeline, "currentStatus" | "closedReason" | "timeline">,
  form: StatusFormValues,
  now: Date = new Date(),
): SaveStep[] {
  const note = form.note.trim() || null;
  const closeReason = form.status === "closed" && form.closeReason ? form.closeReason : null;

  // A different status: a new event, on the chosen day.
  if (form.status !== application.currentStatus) {
    return [
      {
        kind: "change-status",
        input: { status: form.status, occurredAt: occurredAtForDay(form.day, now), note, closeReason },
      },
    ];
  }

  // Same status: never a bare repeat of it (the API's 409 stays a safety net).
  const steps: SaveStep[] = [];

  // The date changed: move that status's latest event to the new day.
  const target = latestEventWithStatus(application.timeline, form.status);
  if (target && form.day !== localDay(new Date(target.occurredAt))) {
    steps.push({ kind: "edit-event", eventId: target.id, input: { occurredAt: instantForEditedDay(form.day, now) } });
  }

  // A note, or a close reason other than the current one: record it now.
  const newReason = closeReason !== null && closeReason !== application.closedReason;
  if (note || newReason) {
    steps.push({
      kind: "change-status",
      input: { status: form.status, note, ...(newReason && { closeReason }) },
    });
  }

  return steps; // empty: nothing changed, send nothing
}
