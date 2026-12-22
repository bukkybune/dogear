// Dates for the first-visit setup, computed from the program end date (the
// I-20). Estimates only: every value comes from OPT_WINDOWS in rules.ts, and
// the program end date is day 0 (an app choice). With no date ("I don't know
// it yet") nothing is computed: each function returns null.
import type { AuthorizationSituation, AuthorizationType } from "./constants";
import { addDays, type CalendarDay } from "./days";
import { OPT_WINDOWS } from "./rules";
import type { AuthorizationSetup } from "./schemas";

// When the OPT application may be filed: from 90 days before the program end
// date to 60 days after it (regulation text in force before the D/S rule).
export function optFilingWindow(programEnd: CalendarDay | null): { opens: CalendarDay; closes: CalendarDay } | null {
  if (programEnd === null) return null;
  return {
    opens: addDays(programEnd, -OPT_WINDOWS.filingDaysBeforeProgramEnd),
    closes: addDays(programEnd, OPT_WINDOWS.filingDaysAfterProgramEnd),
  };
}

// The latest OPT start date that may be requested: 60 days after the end.
export function latestRequestedStart(programEnd: CalendarDay | null): CalendarDay | null {
  return programEnd === null ? null : addDays(programEnd, OPT_WINDOWS.latestStartDaysAfterProgramEnd);
}

// "Applied, waiting": SEVP (OPT page, SEVIS field rules): a post-completion
// start "must be on or after the Program End Date. It cannot be more than 60
// days after the Program End Date." Day 0 is the program end date (D16).
export type RequestedStartProblem = "before_program_end" | "over_60_days";

export function requestedStartProblem(programEnd: CalendarDay | null, start: CalendarDay | null): RequestedStartProblem | null {
  if (programEnd === null || start === null) return null;
  if (start < programEnd) return "before_program_end";
  if (start > latestRequestedStart(programEnd)!) return "over_60_days";
  return null;
}

// "Graduated, not applied": two dates, both estimates.
// - earlierDateToAimFor: program end + 30 days, the grace period under the
//   2026 duration of status rule that was reportedly vacated (it could
//   return on appeal). The conservative target. It is NOT an OPT filing
//   deadline and must never be described as one.
// - laterDate: program end + 60 days, the grace period (and the end of the
//   filing window) in the regulation in force before that rule.
export function notAppliedDates(
  programEnd: CalendarDay | null,
): { earlierDateToAimFor: CalendarDay; laterDate: CalendarDay } | null {
  if (programEnd === null) return null;
  return {
    earlierDateToAimFor: addDays(programEnd, OPT_WINDOWS.conservativeGracePeriodDays),
    laterDate: addDays(programEnd, OPT_WINDOWS.gracePeriodDays),
  };
}

// What the Authorization page should show, from the saved answers and the
// periods. A period with a counter (OPT, STEM OPT) always wins: real EAD
// dates beat survey answers.
export type SetupStage =
  | { stage: "ask" } // never answered: show the setup flow
  | { stage: "skipped" }
  | { stage: "counting" }
  | { stage: "needs_program_end"; situation: "student" | "graduated_not_applied" | "applied_waiting" }
  | { stage: "student"; filingWindow: { opens: CalendarDay; closes: CalendarDay } }
  | {
      stage: "not_applied";
      filingWindow: { opens: CalendarDay; closes: CalendarDay };
      earlierDateToAimFor: CalendarDay;
      laterDate: CalendarDay;
    }
  | { stage: "waiting"; requestedStartDate: CalendarDay | null; latestRequestedStart: CalendarDay | null }
  | { stage: "add_ead_dates" }
  | { stage: "on_stem" }
  | { stage: "not_sure" };

export function setupStage(setup: AuthorizationSetup | null, periods: { type: AuthorizationType }[]): SetupStage {
  if (periods.some((p) => p.type === "opt" || p.type === "stem_opt")) return { stage: "counting" };
  if (setup === null) return { stage: "ask" };
  const end = setup.programEndDate;
  switch (setup.situation) {
    case null:
      return { stage: "skipped" };
    case "student":
      return end === null ? { stage: "needs_program_end", situation: "student" } : { stage: "student", filingWindow: optFilingWindow(end)! };
    case "graduated_not_applied": {
      if (end === null) return { stage: "needs_program_end", situation: "graduated_not_applied" };
      return { stage: "not_applied", filingWindow: optFilingWindow(end)!, ...notAppliedDates(end)! };
    }
    case "applied_waiting":
      // Nothing is counted until the EAD's own dates are entered.
      return { stage: "waiting", requestedStartDate: setup.requestedStartDate, latestRequestedStart: latestRequestedStart(end) };
    case "have_ead":
      return { stage: "add_ead_dates" };
    case "on_stem":
      return { stage: "on_stem" };
    case "not_sure":
      return { stage: "not_sure" };
  }
}

// Whether a program end date fits the situation chosen: a student's end is
// today or later; a graduate's is today or earlier. "Applied, waiting" may
// be either (some apply up to 90 days before the end). No date: no problem.
export type ProgramEndProblem = "passed_for_student" | "future_for_graduate";

export function programEndProblem(
  situation: AuthorizationSituation,
  programEnd: CalendarDay | null,
  today: CalendarDay,
): ProgramEndProblem | null {
  if (programEnd === null) return null;
  if (situation === "student" && programEnd < today) return "passed_for_student";
  if (situation === "graduated_not_applied" && programEnd > today) return "future_for_graduate";
  return null;
}
