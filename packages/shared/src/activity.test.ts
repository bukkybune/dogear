// Home's Activity chart: Saved, Applied and Interviews bucketed by the
// user's own calendar days. Instants become days in a fixed time zone
// (Chicago), so the midnight cases are real.
import { describe, expect, it } from "vitest";
import { activitySeries, activitySummary, appliedSince, type ActivityResponse } from "./activity";

const CHICAGO = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" });
const toDay = (iso: string) => CHICAGO.format(new Date(iso));
// Noon in Chicago on a day (18:00 UTC in December).
const noon = (day: string) => `${day}T18:00:00.000Z`;
const ctx = (today: string, hour = "18:00") => ({ now: new Date(`${today}T${hour}:00.000Z`), today, toDay });

const job = (createdAt: string, firstEventAt = createdAt, appliedAt: string[] = []) => ({ createdAt, firstEventAt, appliedAt });
const data = (jobs: ActivityResponse["jobs"], interviews: string[] = []): ActivityResponse => ({ jobs, interviews });
const counts = (points: { saved: number; applied: number; interviews: number }[]) => points.map((p) => [p.saved, p.applied, p.interviews]);

describe("what each line counts", () => {
  it("Saved: every job once, on the day of its earliest event or its creation", () => {
    const series = activitySeries(
      data([
        job(noon("2026-12-22"), noon("2026-12-21")), // backdated: Monday, not Tuesday
        job(noon("2026-12-22")), // created and first event the same day: once
        job(noon("2026-12-23"), noon("2026-12-23"), [noon("2026-12-23")]), // added already at Applied: still saved once
      ]),
      "week",
      ctx("2026-12-23"),
    );
    expect(series.points.map((p) => p.saved)).toEqual([1, 1, 1]);
    expect(series.totals.saved).toBe(3);
  });

  it("Applied: the earliest applied event per job, once, even after moving back and forth", () => {
    const series = activitySeries(
      data([job(noon("2026-12-21"), noon("2026-12-21"), [noon("2026-12-23"), noon("2026-12-22")])]),
      "week",
      ctx("2026-12-23"),
    );
    expect(series.points.map((p) => p.applied)).toEqual([0, 1, 0]);
    expect(series.totals.applied).toBe(1);
  });

  it("Interviews: interview rows up to now; later ones (even later today) are left out", () => {
    const series = activitySeries(
      data([], [noon("2026-12-21"), "2026-12-23T15:00:00.000Z", "2026-12-23T22:00:00.000Z", noon("2026-12-30")]),
      "week",
      ctx("2026-12-23"), // now: 12:00 PM Wed in Chicago
    );
    expect(series.points.map((p) => p.interviews)).toEqual([1, 0, 1]);
    expect(series.totals.interviews).toBe(2);
  });

  it("uses the user's days: 11:30 PM local on Monday is Monday, though it is Tuesday in UTC", () => {
    const series = activitySeries(data([job("2026-12-22T05:30:00.000Z")]), "week", ctx("2026-12-23"));
    expect(series.points.map((p) => p.saved)).toEqual([1, 0, 0]);
  });
});

describe("Week: Monday to Sunday, cut at today", () => {
  it("on a Wednesday: Monday, Tuesday, Wednesday; last Sunday belongs to the week before", () => {
    const series = activitySeries(data([job(noon("2026-12-20")), job(noon("2026-12-23"))]), "week", ctx("2026-12-23"));
    expect(series.points.map((p) => [p.label, p.start, p.end])).toEqual([
      ["Mon", "2026-12-21", "2026-12-21"],
      ["Tue", "2026-12-22", "2026-12-22"],
      ["Wed", "2026-12-23", "2026-12-23"],
    ]);
    expect(series.totals.saved).toBe(1);
  });

  it("on a Sunday: all seven days", () => {
    expect(activitySeries(data([]), "week", ctx("2026-12-27")).points.map((p) => p.label)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  });

  it("on a Monday: just today", () => {
    expect(activitySeries(data([]), "week", ctx("2026-12-28")).points.map((p) => p.start)).toEqual(["2026-12-28"]);
  });
});

describe("Month: Monday-to-Sunday weeks inside the month, cut at the month's edges", () => {
  it("December 2026 on the 27th: Dec 1–6 (starts Tuesday), then three full weeks; the week not started yet is left out", () => {
    const series = activitySeries(
      data([job(noon("2026-11-30")), job(noon("2026-12-01")), job(noon("2026-12-06")), job(noon("2026-12-27"))]),
      "month",
      ctx("2026-12-27"),
    );
    expect(series.points.map((p) => [p.label, p.start, p.end])).toEqual([
      ["Wk 1", "2026-12-01", "2026-12-06"],
      ["Wk 2", "2026-12-07", "2026-12-13"],
      ["Wk 3", "2026-12-14", "2026-12-20"],
      ["Wk 4", "2026-12-21", "2026-12-27"],
    ]);
    // Nov 30 is the same Monday-to-Sunday week as Dec 1, but outside the month.
    expect(series.points.map((p) => p.saved)).toEqual([2, 0, 0, 1]);
  });

  it("on the 31st: the last week is cut at the month's end, not at Sunday", () => {
    const points = activitySeries(data([]), "month", ctx("2026-12-31")).points;
    expect(points.at(-1)).toMatchObject({ label: "Wk 5", start: "2026-12-28", end: "2026-12-31" });
  });

  it("a month that starts on Monday has no partial first week", () => {
    expect(activitySeries(data([]), "month", ctx("2027-02-10")).points.map((p) => [p.start, p.end])).toEqual([
      ["2027-02-01", "2027-02-07"],
      ["2027-02-08", "2027-02-14"],
    ]);
  });
});

describe("All: one point per calendar month since the first activity", () => {
  it("from the first month with anything to this month, empty months at zero", () => {
    const series = activitySeries(
      data([job(noon("2026-10-05"), noon("2026-10-05"), [noon("2026-12-02")])], [noon("2026-12-10")]),
      "all",
      ctx("2026-12-27"),
    );
    expect(series.points.map((p) => p.label)).toEqual(["Oct", "Nov", "Dec"]);
    expect(counts(series.points)).toEqual([
      [1, 0, 0],
      [0, 0, 0],
      [0, 1, 1],
    ]);
  });

  it("across years, every label shows the year", () => {
    const labels = activitySeries(data([job(noon("2025-11-10"))]), "all", ctx("2026-01-20")).points.map((p) => p.label);
    expect(labels).toEqual(["Nov ’25", "Dec ’25", "Jan ’26"]);
  });

  it("a future interview alone is not activity", () => {
    expect(activitySeries(data([], [noon("2027-01-05")]), "all", ctx("2026-12-27"))).toMatchObject({ points: [], hasActivity: false });
  });
});

describe("hasActivity and empty ranges", () => {
  it("false only when there is nothing at all", () => {
    expect(activitySeries(data([]), "week", ctx("2026-12-27")).hasActivity).toBe(false);
  });

  it("a range with nothing in it, while others have data: real points at zero", () => {
    const series = activitySeries(data([job(noon("2026-10-05"))]), "week", ctx("2026-12-23"));
    expect(series.hasActivity).toBe(true);
    expect(counts(series.points)).toEqual([
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ]);
  });
});

describe("activitySummary", () => {
  it("one line for the range shown", () => {
    expect(activitySummary("week", { saved: 4, applied: 2, interviews: 1 })).toBe("This week: 4 saved, 2 applied, 1 interview.");
    expect(activitySummary("month", { saved: 0, applied: 0, interviews: 0 })).toBe("This month: 0 saved, 0 applied, 0 interviews.");
    expect(activitySummary("all", { saved: 12, applied: 9, interviews: 2 })).toBe("All time: 12 saved, 9 applied, 2 interviews.");
  });
});

describe("appliedSince: jobs whose first applied time is on or after a day", () => {
  it("counts by each job's first applied event, in the user's days", () => {
    const series = data([
      job(noon("2026-11-30"), noon("2026-11-30"), [noon("2026-12-02")]), // first applied Dec 2: counts
      job(noon("2026-11-20"), noon("2026-11-20"), [noon("2026-11-25"), noon("2026-12-05")]), // first applied Nov 25: does not
      job(noon("2026-12-01"), noon("2026-12-01"), [noon("2026-12-01")]), // on the start day: counts
      job(noon("2026-12-03")), // never applied
      // Applied → Saved → Applied: two applied events, counted once.
      job(noon("2026-12-04"), noon("2026-12-04"), [noon("2026-12-06"), noon("2026-12-10")]),
    ]);
    expect(appliedSince(series, "2026-12-01", toDay)).toBe(3);
  });

  it("uses the local day: 11:30 PM on Nov 30 in Chicago is before a Dec 1 start", () => {
    expect(appliedSince(data([job(noon("2026-11-30"), noon("2026-11-30"), ["2026-12-01T05:30:00.000Z"])]), "2026-12-01", toDay)).toBe(0);
    expect(appliedSince(data([job(noon("2026-11-30"), noon("2026-11-30"), ["2026-12-01T07:00:00.000Z"])]), "2026-12-01", toDay)).toBe(1);
  });

  it("nothing: 0", () => {
    expect(appliedSince(data([]), "2026-12-01", toDay)).toBe(0);
  });
});
