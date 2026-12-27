// Outreach rules, slice 2: business days, status after a touch, the
// suggested follow-up date, and the close-out offer. Dates written out;
// Dec 25, 2026 is a Friday.
import { describe, expect, it } from "vitest";
import {
  addBusinessDays,
  CLOSE_OUT_AFTER_TOUCHES,
  FOLLOW_UP_BUSINESS_DAYS,
  followUpAfterTouch,
  OUTREACH_STATUSES,
  shouldOfferCloseOut,
  statusAfterTouch,
  touchOutcome,
  type OutreachStatus,
} from "../index";

describe("addBusinessDays (Saturdays and Sundays skipped, no holidays)", () => {
  it.each([
    ["2026-12-21", 4, "2026-12-25"], // Mon → Fri
    ["2026-12-25", 4, "2026-12-31"], // Fri → Thu
    ["2026-12-23", 4, "2026-12-29"], // Wed → Tue (across a weekend)
    ["2026-12-26", 4, "2026-12-31"], // Sat → Thu (counts from Monday)
    ["2026-12-27", 4, "2026-12-31"], // Sun → Thu
    ["2026-12-31", 4, "2027-01-06"], // across the year
    ["2027-02-25", 4, "2027-03-03"], // across a month (Feb, not a leap year)
    ["2028-02-28", 1, "2028-02-29"], // leap day is a Tuesday
    ["2026-12-25", 0, "2026-12-25"],
    ["2026-12-25", 1, "2026-12-28"], // Fri + 1 → Mon
  ])("%s + %i business days = %s", (day, n, expected) => {
    expect(addBusinessDays(day, n)).toBe(expected);
  });

  it("uses 4 business days for the follow-up", () => {
    expect(FOLLOW_UP_BUSINESS_DAYS).toBe(4);
  });
});

describe("statusAfterTouch", () => {
  const cases: [OutreachStatus, boolean, OutreachStatus][] = [
    ["to_contact", false, "messaged"],
    ["messaged", false, "messaged"],
    ["no_reply", false, "messaged"],
    ["replied", false, "replied"], // never moves back on its own
    ["to_contact", true, "replied"],
    ["messaged", true, "replied"],
    ["no_reply", true, "replied"],
    ["replied", true, "replied"],
  ];
  it.each(cases)("%s, replied %s → %s", (current, replied, expected) => {
    expect(statusAfterTouch(current, replied)).toBe(expected);
  });

  it("covers every status", () => {
    for (const status of OUTREACH_STATUSES) expect(OUTREACH_STATUSES).toContain(statusAfterTouch(status, false));
  });
});

describe("followUpAfterTouch", () => {
  const none = { followUpOn: null, followUpSuggested: false };
  it("suggests the touch date plus 4 business days", () => {
    expect(followUpAfterTouch(none, "messaged", "2026-12-25")).toEqual({ followUpOn: "2026-12-31", followUpSuggested: true });
  });

  it("replaces a suggested date", () => {
    expect(followUpAfterTouch({ followUpOn: "2026-12-29", followUpSuggested: true }, "messaged", "2026-12-25")).toEqual({
      followUpOn: "2026-12-31",
      followUpSuggested: true,
    });
  });

  it("keeps a date set by hand", () => {
    const byHand = { followUpOn: "2027-01-15", followUpSuggested: false };
    expect(followUpAfterTouch(byHand, "messaged", "2026-12-25")).toEqual(byHand);
  });

  it("clears it when the person is now Replied or No reply, even a date set by hand", () => {
    for (const status of ["replied", "no_reply"] as const) {
      expect(followUpAfterTouch({ followUpOn: "2027-01-15", followUpSuggested: false }, status, "2026-12-25")).toEqual(none);
    }
  });
});

describe("touchOutcome (what logging a touch does to the person)", () => {
  const person = { status: "to_contact" as OutreachStatus, followUpOn: null, followUpSuggested: false };

  it("a message: Messaged, follow-up suggested 4 business days on", () => {
    expect(touchOutcome(person, { occurredOn: "2026-12-25", replied: false })).toEqual({
      status: "messaged",
      followUpOn: "2026-12-31",
      followUpSuggested: true,
    });
  });

  it("a reply: Replied, follow-up cleared", () => {
    expect(touchOutcome({ ...person, status: "messaged", followUpOn: "2026-12-31", followUpSuggested: true }, { occurredOn: "2026-12-28", replied: true })).toEqual({
      status: "replied",
      followUpOn: null,
      followUpSuggested: false,
    });
  });

  it("a follow-up date chosen in the dialog counts as set by hand; null clears it", () => {
    expect(touchOutcome(person, { occurredOn: "2026-12-25", replied: false, followUpOn: "2027-01-08" })).toEqual({
      status: "messaged",
      followUpOn: "2027-01-08",
      followUpSuggested: false,
    });
    expect(touchOutcome(person, { occurredOn: "2026-12-25", replied: false, followUpOn: null })).toEqual({
      status: "messaged",
      followUpOn: null,
      followUpSuggested: false,
    });
  });

  it("keeps a date set by hand and still moves the status (regression: the kept date carried the old status)", () => {
    expect(touchOutcome({ status: "to_contact", followUpOn: "2027-01-15", followUpSuggested: false }, { occurredOn: "2026-12-18", replied: false })).toEqual({
      status: "messaged",
      followUpOn: "2027-01-15",
      followUpSuggested: false,
    });
    expect(followUpAfterTouch({ status: "to_contact", followUpOn: "2027-01-15", followUpSuggested: false } as never, "messaged", "2026-12-18")).toEqual({
      followUpOn: "2027-01-15",
      followUpSuggested: false,
    });
  });

  it("a reply clears even a date chosen in the dialog", () => {
    expect(touchOutcome(person, { occurredOn: "2026-12-25", replied: true, followUpOn: "2027-01-08" })).toMatchObject({
      status: "replied",
      followUpOn: null,
    });
  });
});

describe("shouldOfferCloseOut", () => {
  const touch = (replied = false) => ({ replied });
  it(`offers it at ${CLOSE_OUT_AFTER_TOUCHES} or more touches, none replied, while Messaged`, () => {
    expect(CLOSE_OUT_AFTER_TOUCHES).toBe(3);
    expect(shouldOfferCloseOut({ status: "messaged", touches: [touch(), touch()] })).toBe(false);
    expect(shouldOfferCloseOut({ status: "messaged", touches: [touch(), touch(), touch()] })).toBe(true);
    expect(shouldOfferCloseOut({ status: "messaged", touches: [touch(), touch(), touch(), touch()] })).toBe(true);
  });

  it("not when any touch replied, or the status is not Messaged", () => {
    expect(shouldOfferCloseOut({ status: "messaged", touches: [touch(), touch(true), touch()] })).toBe(false);
    for (const status of ["to_contact", "replied", "no_reply"] as const) {
      expect(shouldOfferCloseOut({ status, touches: [touch(), touch(), touch()] })).toBe(false);
    }
  });
});
