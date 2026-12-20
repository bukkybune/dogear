import { describe, expect, it } from "vitest";
import type { AuthorizationSetup } from "./schemas";
import { setupSchema } from "./schemas";
import { latestRequestedStart, notAppliedDates, optFilingWindow, programEndProblem, setupStage } from "./setup";

// All dates written out. The program end date is day 0.

describe("optFilingWindow (90 days before to 60 days after the program end)", () => {
  it("program end Fri, Dec 18, 2026: opens Sep 19, 2026, closes Feb 16, 2027", () => {
    expect(optFilingWindow("2026-12-18")).toEqual({ opens: "2026-09-19", closes: "2027-02-16" });
  });
  it("across a leap day: program end Jan 31, 2028 closes Mar 31, 2028", () => {
    expect(optFilingWindow("2028-01-31")).toEqual({ opens: "2027-11-02", closes: "2028-03-31" });
  });
  it("no date, no window", () => {
    expect(optFilingWindow(null)).toBeNull();
  });
});

describe("notAppliedDates (earlier date to aim for, and the later date)", () => {
  it("program end Dec 18, 2026: aim for Jan 17, 2027; the later date is Feb 16, 2027", () => {
    expect(notAppliedDates("2026-12-18")).toEqual({ earlierDateToAimFor: "2027-01-17", laterDate: "2027-02-16" });
  });
  it("across Feb 29, 2028: program end Jan 31, 2028 gives Mar 1 and Mar 31, 2028", () => {
    expect(notAppliedDates("2028-01-31")).toEqual({ earlierDateToAimFor: "2028-03-01", laterDate: "2028-03-31" });
  });
  it("in a non-leap year: program end Jan 31, 2027 gives Mar 2 and Apr 1, 2027", () => {
    expect(notAppliedDates("2027-01-31")).toEqual({ earlierDateToAimFor: "2027-03-02", laterDate: "2027-04-01" });
  });
  it("no date, no dates", () => {
    expect(notAppliedDates(null)).toBeNull();
  });
});

describe("latestRequestedStart (60 days after the program end)", () => {
  it("program end May 15, 2027: latest start Jul 14, 2027", () => {
    expect(latestRequestedStart("2027-05-15")).toBe("2027-07-14");
    expect(latestRequestedStart(null)).toBeNull();
  });
});

describe("setupStage", () => {
  const setup = (fields: Partial<AuthorizationSetup>): AuthorizationSetup => ({
    situation: null,
    programEndDate: null,
    requestedStartDate: null,
    skippedAt: null,
    updatedAt: "2026-12-20T12:00:00.000Z",
    ...fields,
  });

  it("asks when nothing was saved, and respects a skip", () => {
    expect(setupStage(null, [])).toEqual({ stage: "ask" });
    expect(setupStage(setup({ skippedAt: "2026-12-20T12:00:00.000Z" }), [])).toEqual({ stage: "skipped" });
  });

  it("a period with a counter always wins over the answers", () => {
    expect(setupStage(null, [{ type: "opt" }])).toEqual({ stage: "counting" });
    expect(setupStage(setup({ situation: "graduated_not_applied", programEndDate: "2026-12-18" }), [{ type: "opt" }])).toEqual({ stage: "counting" });
    expect(setupStage(null, [{ type: "cpt" }])).toEqual({ stage: "ask" }); // CPT has no counter
  });

  it("student: the filing window, or a request for the date", () => {
    expect(setupStage(setup({ situation: "student", programEndDate: "2027-05-15" }), [])).toEqual({
      stage: "student",
      filingWindow: { opens: "2027-02-14", closes: "2027-07-14" },
    });
    expect(setupStage(setup({ situation: "student" }), [])).toEqual({ stage: "needs_program_end", situation: "student" });
  });

  it("graduated, not applied: window, earlier date to aim for, later date", () => {
    expect(setupStage(setup({ situation: "graduated_not_applied", programEndDate: "2026-12-18" }), [])).toEqual({
      stage: "not_applied",
      filingWindow: { opens: "2026-09-19", closes: "2027-02-16" },
      earlierDateToAimFor: "2027-01-17",
      laterDate: "2027-02-16",
    });
    expect(setupStage(setup({ situation: "graduated_not_applied" }), [])).toEqual({
      stage: "needs_program_end",
      situation: "graduated_not_applied",
    });
  });

  it("applied, waiting: no counting; dates only when known", () => {
    expect(setupStage(setup({ situation: "applied_waiting", programEndDate: "2026-12-18", requestedStartDate: "2027-01-04" }), [])).toEqual({
      stage: "waiting",
      requestedStartDate: "2027-01-04",
      latestRequestedStart: "2027-02-16",
    });
    expect(setupStage(setup({ situation: "applied_waiting" }), [])).toEqual({
      stage: "waiting",
      requestedStartDate: null,
      latestRequestedStart: null,
    });
  });

  it("have EAD, on STEM, not sure", () => {
    expect(setupStage(setup({ situation: "have_ead" }), [])).toEqual({ stage: "add_ead_dates" });
    expect(setupStage(setup({ situation: "on_stem" }), [])).toEqual({ stage: "on_stem" });
    expect(setupStage(setup({ situation: "not_sure" }), [])).toEqual({ stage: "not_sure" });
  });
});

describe("setupSchema", () => {
  it("accepts each situation with only its own dates, null for 'I don't know'", () => {
    for (const body of [
      { skipped: true },
      { situation: "student", programEndDate: "2027-05-15" },
      { situation: "student", programEndDate: null },
      { situation: "graduated_not_applied", programEndDate: "2026-12-18" },
      { situation: "applied_waiting", programEndDate: null, requestedStartDate: "2027-01-04" },
      { situation: "have_ead" },
      { situation: "on_stem" },
      { situation: "not_sure" },
    ]) {
      expect(setupSchema.safeParse(body).success, JSON.stringify(body)).toBe(true);
    }
  });

  it("rejects dates a situation does not use, missing dates, bad dates, and unknown keys", () => {
    for (const body of [
      {},
      { skipped: false },
      { situation: "student" }, // the date must be sent, even as null
      { situation: "student", programEndDate: "2027-05-15", requestedStartDate: "2027-06-01" },
      { situation: "have_ead", programEndDate: "2026-12-18" },
      { situation: "graduated_not_applied", programEndDate: "2026-02-30" },
      { situation: "graduated_not_applied", programEndDate: "1999-12-31" },
      { situation: "nope" },
      { situation: "not_sure", userId: "00000000-0000-0000-0000-000000000000" },
      { skipped: true, situation: "student", programEndDate: null },
    ]) {
      expect(setupSchema.safeParse(body).success, JSON.stringify(body)).toBe(false);
    }
  });
});

describe("programEndProblem (does the date fit the chosen situation? today Dec 20, 2026)", () => {
  it("a student's program end date must be today or later", () => {
    expect(programEndProblem("student", "2026-12-19", "2026-12-20")).toBe("passed_for_student");
    expect(programEndProblem("student", "2026-12-20", "2026-12-20")).toBeNull();
    expect(programEndProblem("student", "2027-05-15", "2026-12-20")).toBeNull();
  });

  it("a graduate's program end date must be today or earlier", () => {
    expect(programEndProblem("graduated_not_applied", "2026-12-21", "2026-12-20")).toBe("future_for_graduate");
    expect(programEndProblem("graduated_not_applied", "2026-12-20", "2026-12-20")).toBeNull();
    expect(programEndProblem("graduated_not_applied", "2026-12-12", "2026-12-20")).toBeNull();
  });

  it("'applied, waiting' accepts any date, and no date is never a problem", () => {
    expect(programEndProblem("applied_waiting", "2027-05-15", "2026-12-20")).toBeNull();
    expect(programEndProblem("applied_waiting", "2026-05-15", "2026-12-20")).toBeNull();
    expect(programEndProblem("student", null, "2026-12-20")).toBeNull();
  });
});
