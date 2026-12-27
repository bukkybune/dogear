// Work authorization fit and closing date on a job: the user's own answers
// (Open to OPT or STEM OPT? Visa sponsorship? a short note) and the
// posting's closing date. Nothing is required; the answers default to unknown.
import { describe, expect, it } from "vitest";
import {
  createApplicationSchema,
  FIT_ANSWERS,
  updateApplicationSchema,
  WORK_AUTH_NOTE_MAX,
} from "./applications";

const paths = (result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.success ? [] : result.error!.issues.map((issue) => issue.path.join("."));

const job = { company: "Acme", roleTitle: "Data Analyst" };

describe("fit answers", () => {
  it("are yes, no and unknown, in that order", () => {
    expect(FIT_ANSWERS).toEqual(["yes", "no", "unknown"]);
    expect(WORK_AUTH_NOTE_MAX).toBe(500);
  });
});

describe("createApplicationSchema: fit and closing date", () => {
  it("leaves them out when not sent (the database defaults the answers to unknown)", () => {
    const parsed = createApplicationSchema.parse(job);
    expect(parsed).not.toHaveProperty("optFit");
    expect(parsed).not.toHaveProperty("sponsorship");
    expect(parsed).not.toHaveProperty("closesOn");
  });

  it("accepts every answer, a note and a closing date", () => {
    for (const answer of FIT_ANSWERS) {
      expect(createApplicationSchema.safeParse({ ...job, optFit: answer, sponsorship: answer }).success, answer).toBe(true);
    }
    expect(createApplicationSchema.parse({ ...job, workAuthNote: "  Recruiter said yes on the call  ", closesOn: "2026-12-31" })).toMatchObject({
      workAuthNote: "Recruiter said yes on the call",
      closesOn: "2026-12-31",
    });
  });

  it.each([
    ["an unknown answer", { optFit: "maybe" }, "optFit"],
    ["an answer as a boolean", { sponsorship: true }, "sponsorship"],
    ["a null answer", { optFit: null }, "optFit"],
    ["a note over 500 characters", { workAuthNote: "x".repeat(501) }, "workAuthNote"],
    ["a closing date as a timestamp", { closesOn: "2026-12-31T00:00:00Z" }, "closesOn"],
    ["Feb 30", { closesOn: "2026-02-30" }, "closesOn"],
  ])("rejects %s", (_label, change, path) => {
    expect(paths(createApplicationSchema.safeParse({ ...job, ...change }))).toContain(path);
  });
});

describe("updateApplicationSchema: fit and closing date", () => {
  it("changes each on its own", () => {
    expect(updateApplicationSchema.parse({ optFit: "yes" })).toEqual({ optFit: "yes" });
    expect(updateApplicationSchema.parse({ sponsorship: "no" })).toEqual({ sponsorship: "no" });
    expect(updateApplicationSchema.parse({ closesOn: "2027-01-03" })).toEqual({ closesOn: "2027-01-03" });
    expect(updateApplicationSchema.parse({ workAuthNote: "Posting says no sponsorship" })).toEqual({ workAuthNote: "Posting says no sponsorship" });
  });

  it("null clears the note and the closing date; a blank note counts as none", () => {
    expect(updateApplicationSchema.parse({ workAuthNote: null, closesOn: null })).toEqual({ workAuthNote: null, closesOn: null });
    expect(updateApplicationSchema.parse({ workAuthNote: "   " })).toEqual({ workAuthNote: null });
  });

  it("an answer cannot be cleared with null: choose unknown instead", () => {
    expect(paths(updateApplicationSchema.safeParse({ optFit: null }))).toContain("optFit");
    expect(paths(updateApplicationSchema.safeParse({ sponsorship: null }))).toContain("sponsorship");
    expect(updateApplicationSchema.safeParse({ optFit: "unknown" }).success).toBe(true);
  });

  it("refuses a note over 500 characters, an unknown answer and a user id", () => {
    expect(paths(updateApplicationSchema.safeParse({ workAuthNote: "x".repeat(501) }))).toContain("workAuthNote");
    expect(updateApplicationSchema.safeParse({ workAuthNote: "x".repeat(500) }).success).toBe(true);
    expect(paths(updateApplicationSchema.safeParse({ sponsorship: "sometimes" }))).toContain("sponsorship");
    expect(updateApplicationSchema.safeParse({ optFit: "yes", userId: "00000000-0000-0000-0000-000000000000" }).success).toBe(false);
  });
});
