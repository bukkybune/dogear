import { describe, expect, it } from "vitest";
import {
  AUTHORIZATION_RULES,
  OPT_WINDOWS,
  RULES_STALE_AFTER_MONTHS,
  WATCH,
  PERIOD_LENGTH_MONTHS,
  PERIOD_MAX_MONTHS,
  RULE_BASIS,
  RULES_CHECKED_ON,
  SOURCES,
  STEM_HINT_DAYS_BEFORE_OPT_END,
  WARNING_THRESHOLDS,
} from "./rules";

// Pinned on purpose: changing a rule must be a deliberate edit of this test
// too, with the sources re-read and RULES_CHECKED_ON moved.
describe("authorization rules (checked 2026-12-21)", () => {
  it("are dated", () => {
    expect(RULES_CHECKED_ON).toBe("2026-12-21");
  });

  it("pin the numbers and yes/no rules", () => {
    expect(AUTHORIZATION_RULES).toEqual({
      opt: { unemploymentLimitDays: 90, minHoursPerWeek: 20, combineJobs: true, unpaidCounts: true },
      stemOpt: { aggregateLimitDays: 150, minHoursPerWeek: 20, combineJobs: false, unpaidCounts: false },
      cpt: { counter: false },
      other: { counter: false },
      counting: {
        weekendsCount: true,
        startDateIsDayOne: true,
        todayCounts: true,
        daysAbroadCount: true,
        capGapInsideLimit: true,
      },
    });
    expect(PERIOD_LENGTH_MONTHS).toEqual({ opt: 12, stem_opt: 24, pre_completion_opt: 12 });
    expect(PERIOD_MAX_MONTHS).toEqual({ opt: 24, stem_opt: 36, pre_completion_opt: 24 });
    // Confirmed 2026-12-21: the final rule (effective 2025-01-17) moved
    // cap-gap to April 1, after the CFR 2025 edition (Jan 1, 2025) was cut.
    expect(RULE_BASIS.capGapExtension).toMatchObject({
      status: "confirmed",
      quote: "will be automatically extended until April 1 of the fiscal year for which such H-1B status is being requested",
    });
    expect(RULE_BASIS.capGapExtension.sources).toEqual(["capGapPage", "capGapFinalRule"]);
    expect(RULE_BASIS.capGapExtension.note).not.toContain("until October 1 of the fiscal year"); // the old text is no longer quoted as a disagreement
    expect(SOURCES.capGapFinalRule).toMatchObject({
      url: "https://www.federalregister.gov/documents/2024/12/18/2024-29354/modernizing-h-1b-requirements-providing-flexibility-in-the-f-1-program-and-program-improvements",
      checkUrl: "https://www.federalregister.gov/documents/full_text/text/2024/12/18/2024-29354.txt",
      updated: "2025-01-17",
    });
    expect(SOURCES.capGapFinalRule.expect).toContain("This final rule is effective January 17, 2025.");
    expect(RULE_BASIS.capGapInsideLimit.note).toContain("STEM OPT");
    expect(SOURCES.capGapPage).toMatchObject({
      url: "https://studyinthestates.dhs.gov/sevis-help-hub/student-records/fm-status/f-1-cap-gap-extension",
      updated: "2026-11-27",
    });
    expect(RULE_BASIS.periodMaxLength.status).toBe("app_choice");
    expect(STEM_HINT_DAYS_BEFORE_OPT_END).toBe(90); // D-S7: the STEM window's 90 days
    expect(RULE_BASIS.prefillEndDate.status).toBe("app_choice");
    expect(RULE_BASIS.stemHintTiming.status).toBe("app_choice");
    expect(WARNING_THRESHOLDS).toEqual({ gettingCloseDaysLeft: 30, atRiskDaysLeft: 10, atRiskWhileUnemployedDaysLeft: 30 });
  });

  it("STEM adds 60 to OPT's 90", () => {
    expect(AUTHORIZATION_RULES.stemOpt.aggregateLimitDays - AUTHORIZATION_RULES.opt.unemploymentLimitDays).toBe(60);
  });

  it("mark the unconfirmed rules as such", () => {
    expect(RULE_BASIS.capGapInsideLimit.status).toBe("not_confirmed");
    expect(RULE_BASIS.stemUnpaidDoesNotCount.status).toBe("not_confirmed");
    expect(RULE_BASIS.optCombineJobs.status).toBe("partly_confirmed");
    expect(RULE_BASIS.todayCounts.status).toBe("app_choice");
  });

  it("link only to official https sources", () => {
    const official = new Set(["www.ecfr.gov", "studyinthestates.dhs.gov", "www.uscis.gov", "www.ice.gov", "www.federalregister.gov"]);
    for (const source of Object.values(SOURCES)) {
      const host = /^https:\/\/([^/]+)\//.exec(source.url)?.[1];
      expect(host && official.has(host), source.url).toBe(true);
    }
  });

  it("every rule cites sources that exist, except the one with none", () => {
    for (const [name, basis] of Object.entries(RULE_BASIS)) {
      for (const key of basis.sources) expect(Object.keys(SOURCES), name).toContain(key);
      if (basis.sources.length === 0) expect(["not_confirmed", "app_choice"], name).toContain(basis.status);
    }
  });
});

describe("windows, staleness and the watch list", () => {
  it("pin the windows and the staleness threshold", () => {
    expect(OPT_WINDOWS).toEqual({
      filingDaysBeforeProgramEnd: 90,
      filingDaysAfterProgramEnd: 60,
      filingDaysAfterDsoRecommendation: 30,
      latestStartDaysAfterProgramEnd: 60,
      gracePeriodDays: 60,
      conservativeGracePeriodDays: 30,
      stemFilingDaysBeforeOptEnd: 90,
      stemFilingDaysAfterDsoRecommendation: 60,
    });
    expect(RULES_STALE_AFTER_MONTHS).toBe(3);
    expect(RULE_BASIS.dayZeroIsProgramEnd.status).toBe("app_choice");
    expect(RULE_BASIS.stemFilingWindow.status).toBe("partly_confirmed");
    expect(RULE_BASIS.preCompletionNoCounter.status).toBe("confirmed");
    expect(RULE_BASIS.stemGapNotCounted.status).toBe("not_confirmed");
    expect(RULE_BASIS.optAtMostTwelveMonths).toMatchObject({ status: "confirmed", quote: "A student may be authorized 12 months of practical training" });
    expect(RULE_BASIS.stemAtMostTwentyFourMonths).toMatchObject({
      status: "confirmed",
      quote: "DHS grants the STEM OPT 24-month extension for a fixed and uninterrupted period of 24 consecutive months.",
    });
    expect(RULE_BASIS.stemGapNotCounted.note).toContain("aren't counted");
  });

  it("every watch item says who reports it; the vacatur is marked unconfirmed", () => {
    for (const item of WATCH) {
      expect(item.reportedBy, item.key).toMatch(/^Reported by /);
      for (const key of item.officialSources) expect(Object.keys(SOURCES)).toContain(key);
    }
    const ds = WATCH.find((w) => w.key === "durationOfStatusRule")!;
    expect(ds.reportedBy).toBe("Reported by law firms and universities, not yet confirmed on a government page.");
  });

  it("never states a 30-day OPT filing deadline after the program end (not confirmed)", () => {
    const allText = JSON.stringify({ AUTHORIZATION_RULES, RULE_BASIS, WATCH, SOURCES });
    expect(allText).not.toMatch(/30[- ]days? (after|following|from) (the |your |his or her )?program end/i);
    expect(allText).not.toMatch(/(file|filing|apply)[^.]{0,60}within 30 days (after|of) (the |your )?program/i);
  });
});

describe("stage 3 rows (checked 2026-12-21)", () => {
  it("CPT rows, each with its status", () => {
    expect(RULE_BASIS.cptFullTimeYearEndsOpt).toMatchObject({
      status: "confirmed",
      quote: "Students who have received one year or more of full time curricular practical training are ineligible for post-completion academic training.",
    });
    expect(RULE_BASIS.cptFullTimeYearEndsOpt.sources).toEqual(["regulation", "uscisPolicyManual", "opt"]);
    expect(RULE_BASIS.cptPartTimeNotAdded.status).toBe("not_confirmed");
    expect(RULE_BASIS.cptYearDays.status).toBe("app_choice");
    expect(RULE_BASIS.cptDsoBeforeStart).toMatchObject({
      status: "confirmed",
      quote: "A student may begin curricular practical training only after receiving their Form I-20 or successor form with the DSO endorsement.",
    });
    expect(RULE_BASIS.cptOnI20).toMatchObject({ status: "confirmed", quote: "DSO authorizes CPT in SEVIS, and the authorization prints on the student's Form I-20." });
    expect(RULE_BASIS.cptOnI20.note).toContain("No source read names a page");
    expect(RULE_BASIS.cptFullTimeDefinition).toMatchObject({ status: "confirmed", sources: ["cpt"], quote: "Full Time : More than 20 hours per week" });
  });

  it("pre-completion OPT rows", () => {
    expect(RULE_BASIS.preCompletionDeducted).toMatchObject({
      status: "confirmed",
      quote: "the amount of time approved for pre-completion OPT is deducted from the post-completion OPT authorized period",
    });
    expect(RULE_BASIS.preCompletionPartTimeHalf).toMatchObject({
      status: "confirmed",
      quote: "the total remaining OPT time still available would be reduced by 6 months, half of the previously authorized year",
    });
    expect(RULE_BASIS.preCompletionPartTimeInSession).toMatchObject({
      status: "confirmed",
      quote: "provided that practical training does not exceed 20 hours a week while school is in session",
    });
    expect(RULE_BASIS.optPeriodsNoOverlap).toMatchObject({ status: "confirmed", sources: ["cpt", "opt"], quote: "Periods of OPT cannot overlap." });
    expect(RULE_BASIS.preCompletionLength.status).toBe("app_choice");
  });

  it("the 2608-01 source, and the watch item names both broadcasts with ICE's own status", () => {
    expect(SOURCES.cptBroadcast260801).toMatchObject({ url: "https://www.ice.gov/doclib/sevis/pdf/bcm260801.pdf", updated: "2026-08-12" });
    expect(SOURCES.cptBroadcast260801.expect).toContain("enjoined and stayed");
    const item = WATCH.find((w) => w.key === "cptGuidance")!;
    expect(item).toMatchObject({
      title: "SEVP guidance on CPT (August 2026)",
      status: "ICE says these notices are on hold by a court order. Ask your DSO.",
      reportedBy: "Reported by ICE (SEVP) on the broadcast messages themselves.",
      wouldChange: "CPT only where the training is required for every student in the program.",
      checkedOn: "2026-12-21",
    });
    expect(item.officialSources).toEqual(["cptBroadcast260801", "cptBroadcast260802"]);
    expect(item.otherSources).toEqual([]); // the court order is never cited in the app
  });
});
