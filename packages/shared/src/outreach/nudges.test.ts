// The two Outreach nudges in the job drawer. Dates written out; a fixed
// "now" and a UTC day function keep them repeatable.
import { describe, expect, it } from "vitest";
import { appliedNudge, thankYouNudge, type NudgeJob } from "../index";

const toDay = (iso: string) => iso.slice(0, 10);
const now = new Date("2026-12-26T15:00:00Z");
const touch = (kind: "connection_request" | "message" | "email" | "call", occurredOn: string) => ({ kind, occurredOn, replied: false });
const person = (touches: ReturnType<typeof touch>[] = []) => ({ touches });
const job = (over: Partial<NudgeJob>): NudgeJob => ({
  currentStatus: "interview",
  people: [person()],
  interviews: [],
  timeline: [
    { status: "applied", occurredAt: "2026-12-01T10:00:00Z" },
    { status: "interview", occurredAt: "2026-12-15T10:00:00Z" },
  ],
  ...over,
});

describe("appliedNudge", () => {
  it("shows at Applied with no people", () => {
    expect(appliedNudge({ currentStatus: "applied", people: [] })).toBe(true);
  });
  it("not with someone added, and not at any other status", () => {
    expect(appliedNudge({ currentStatus: "applied", people: [person()] })).toBe(false);
    for (const s of ["saved", "screen", "interview", "offer", "closed"] as const) expect(appliedNudge({ currentStatus: s, people: [] })).toBe(false);
  });
});

describe("thankYouNudge", () => {
  it("shows at Interview with a person and no message or email since the day it moved to Interview", () => {
    expect(thankYouNudge(job({}), now, toDay)).toBe(true);
  });

  it("a message or email on or after that day hides it; earlier ones, calls and requests do not", () => {
    expect(thankYouNudge(job({ people: [person([touch("message", "2026-12-15")])] }), now, toDay)).toBe(false);
    expect(thankYouNudge(job({ people: [person(), person([touch("email", "2026-12-20")])] }), now, toDay)).toBe(false);
    expect(thankYouNudge(job({ people: [person([touch("message", "2026-12-14")])] }), now, toDay)).toBe(true);
    expect(thankYouNudge(job({ people: [person([touch("call", "2026-12-20"), touch("connection_request", "2026-12-21")])] }), now, toDay)).toBe(true);
  });

  it("counts from the latest interview that has happened, if any", () => {
    const interviews = [{ scheduledAt: "2026-12-18T16:00:00Z" }, { scheduledAt: "2026-12-22T16:00:00Z" }, { scheduledAt: "2027-01-05T16:00:00Z" }];
    // A message on Dec 20 is before the latest past interview (Dec 22): still nudge.
    expect(thankYouNudge(job({ interviews, people: [person([touch("message", "2026-12-20")])] }), now, toDay)).toBe(true);
    expect(thankYouNudge(job({ interviews, people: [person([touch("message", "2026-12-22")])] }), now, toDay)).toBe(false);
  });

  it("only future interviews: counts from the day it moved to Interview", () => {
    const interviews = [{ scheduledAt: "2027-01-05T16:00:00Z" }];
    expect(thankYouNudge(job({ interviews, people: [person([touch("email", "2026-12-16")])] }), now, toDay)).toBe(false);
  });

  it("uses the most recent move to Interview (moved back and forth)", () => {
    const timeline = [
      { status: "interview" as const, occurredAt: "2026-12-05T10:00:00Z" },
      { status: "screen" as const, occurredAt: "2026-12-08T10:00:00Z" },
      { status: "interview" as const, occurredAt: "2026-12-19T10:00:00Z" },
    ];
    expect(thankYouNudge(job({ timeline, people: [person([touch("message", "2026-12-10")])] }), now, toDay)).toBe(true);
  });

  it("not without people, and not at any other status", () => {
    expect(thankYouNudge(job({ people: [] }), now, toDay)).toBe(false);
    for (const s of ["saved", "applied", "screen", "offer", "closed"] as const) expect(thankYouNudge(job({ currentStatus: s }), now, toDay)).toBe(false);
  });
});
