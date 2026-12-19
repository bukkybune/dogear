import { describe, expect, it } from "vitest";
import type { ApplicationStatus, ApplicationWithTimeline, StatusEvent } from "@dogear/shared";
import { localDay } from "./dates";
import { defaultDayFor, latestEventWithStatus, planStatusSave, type StatusFormValues } from "./status-save";

const now = new Date(2026, 11, 19, 15, 30); // Dec 19, 3:30 PM local
const today = localDay(now);
const localNoon = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).toISOString();

let seq = 0;
const event = (status: ApplicationStatus, occurredAt: string, extra: Partial<StatusEvent> = {}): StatusEvent => ({
  id: `e${++seq}`,
  status,
  occurredAt,
  note: null,
  via: "manual",
  closedReason: null,
  createdAt: new Date(Date.parse("2026-12-01T00:00:00Z") + seq * 1000).toISOString(),
  ...extra,
});

function app(currentStatus: ApplicationStatus, timeline: StatusEvent[], closedReason: ApplicationWithTimeline["closedReason"] = null) {
  return { currentStatus, closedReason, timeline };
}

const form = (values: Partial<StatusFormValues> & { status: ApplicationStatus }): StatusFormValues => ({
  day: today,
  note: "",
  closeReason: "",
  ...values,
});

describe("planStatusSave: a different status", () => {
  it("adds a new event; today lets the server use the exact time", () => {
    const a = app("applied", [event("applied", localNoon(2026, 12, 1))]);
    expect(planStatusSave(a, form({ status: "screen", note: " Recruiter call " }), now)).toEqual([
      { kind: "change-status", input: { status: "screen", occurredAt: undefined, note: "Recruiter call", closeReason: null } },
    ]);
  });

  it("uses local noon for a past day, and sends a close reason only for closed", () => {
    const a = app("applied", [event("applied", localNoon(2026, 12, 1))]);
    expect(planStatusSave(a, form({ status: "closed", day: "2026-12-10", closeReason: "rejected" }), now)).toEqual([
      { kind: "change-status", input: { status: "closed", occurredAt: localNoon(2026, 12, 10), note: null, closeReason: "rejected" } },
    ]);
    const screen = planStatusSave(a, form({ status: "screen", closeReason: "rejected" }), now);
    expect(screen[0]).toMatchObject({ input: { closeReason: null } });
  });
});

describe("planStatusSave: the same status", () => {
  const interviewOn10th = event("interview", localNoon(2026, 12, 10));
  const a = app("interview", [event("applied", localNoon(2026, 12, 1)), interviewOn10th]);

  it("does nothing when nothing changed (no request, never a 409)", () => {
    expect(planStatusSave(a, form({ status: "interview", day: "2026-12-10" }), now)).toEqual([]);
  });

  it("edits the date of that status's latest event", () => {
    expect(planStatusSave(a, form({ status: "interview", day: "2026-12-08" }), now)).toEqual([
      { kind: "edit-event", eventId: interviewOn10th.id, input: { occurredAt: localNoon(2026, 12, 8) } },
    ]);
  });

  it("uses the exact current time when the date is moved to today", () => {
    expect(planStatusSave(a, form({ status: "interview", day: today }), now)).toEqual([
      { kind: "edit-event", eventId: interviewOn10th.id, input: { occurredAt: now.toISOString() } },
    ]);
  });

  it("adds a note as a new event dated now", () => {
    expect(planStatusSave(a, form({ status: "interview", day: "2026-12-10", note: "Second round booked" }), now)).toEqual([
      { kind: "change-status", input: { status: "interview", note: "Second round booked" } },
    ]);
  });

  it("does both when the date changed and a note was entered", () => {
    const steps = planStatusSave(a, form({ status: "interview", day: "2026-12-08", note: "Rescheduled" }), now);
    expect(steps.map((s) => s.kind)).toEqual(["edit-event", "change-status"]);
  });

  it("targets the latest event of that status when there are several", () => {
    const noteEvent = event("interview", localNoon(2026, 12, 12), { note: "Prep call" });
    const several = app("interview", [...a.timeline, noteEvent]);
    expect(planStatusSave(several, form({ status: "interview", day: "2026-12-13" }), now)).toEqual([
      { kind: "edit-event", eventId: noteEvent.id, input: { occurredAt: localNoon(2026, 12, 13) } },
    ]);
  });

  it("records a new close reason, but not the one it already has", () => {
    const closed = app("closed", [event("applied", localNoon(2026, 12, 1)), event("closed", localNoon(2026, 12, 9), { closedReason: "rejected" })], "rejected");
    expect(planStatusSave(closed, form({ status: "closed", day: "2026-12-09", closeReason: "rejected" }), now)).toEqual([]);
    expect(planStatusSave(closed, form({ status: "closed", day: "2026-12-09", closeReason: "withdrawn" }), now)).toEqual([
      { kind: "change-status", input: { status: "closed", note: null, closeReason: "withdrawn" } },
    ]);
  });
});

describe("defaultDayFor (the date field's pre-fill)", () => {
  const a = app("interview", [event("applied", localNoon(2026, 12, 1)), event("interview", localNoon(2026, 12, 10))]);

  it("shows the current status's latest event date", () => {
    expect(defaultDayFor(a, "interview", now)).toBe("2026-12-10");
  });

  it("shows today for any other status", () => {
    expect(defaultDayFor(a, "offer", now)).toBe(today);
  });

  it("finds the most recently recorded entry of that status, not the latest dated", () => {
    // Recorded second but dated earlier: still the one that made it current.
    const first = event("screen", "2026-12-10T12:00:00.000Z");
    const second = event("screen", "2026-12-05T12:00:00.000Z");
    expect(latestEventWithStatus([first, second], "screen")?.id).toBe(second.id);
  });
});
