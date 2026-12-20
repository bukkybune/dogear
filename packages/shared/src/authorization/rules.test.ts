import { describe, expect, it } from "vitest";
import {
  AUTHORIZATION_RULES,
  PERIOD_LENGTH_MONTHS,
  RULE_BASIS,
  RULES_CHECKED_ON,
  SOURCES,
  STEM_HINT_DAYS_BEFORE_OPT_END,
  WARNING_THRESHOLDS,
} from "./rules";

// Pinned on purpose: changing a rule must be a deliberate edit of this test
// too, with the sources re-read and RULES_CHECKED_ON moved.
describe("authorization rules (checked 2026-12-19)", () => {
  it("are dated", () => {
    expect(RULES_CHECKED_ON).toBe("2026-12-19");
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
    expect(PERIOD_LENGTH_MONTHS).toEqual({ opt: 12, stem_opt: 24 });
    expect(STEM_HINT_DAYS_BEFORE_OPT_END).toBe(120);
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
    const official = new Set(["www.ecfr.gov", "studyinthestates.dhs.gov", "www.uscis.gov", "www.ice.gov"]);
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
