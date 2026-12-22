// The Authorization page's layout rules (docs/mockups/Authorization · section
// order, · all types, tidier layout, · collapsed rows option C). Pure: which
// periods are full size, how "Other periods" groups the rest, and the
// timeline window. Today is Dec 21, 2026 unless a case says otherwise.
import { describe, expect, it } from "vitest";
import type { AuthorizationPeriodWithJobs, AuthorizationType, WorkSchedule } from "@dogear/shared";
import { buildTimeline, groupSummary, otherGroups, pickFullSize, timelineNote } from "./authorization-view";

const p = (
  id: string,
  type: AuthorizationType,
  startDate: string,
  endDate: string | null,
  workSchedule: WorkSchedule | null = type === "cpt" || type === "pre_completion_opt" ? "full_time" : null,
): AuthorizationPeriodWithJobs => ({
  id,
  type,
  startDate,
  endDate,
  note: null,
  priorUnemploymentDays: null,
  employer: type === "cpt" ? "microsoft" : null,
  workSchedule,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  jobs: [],
});
const ids = (list: { id: string }[]) => list.map((x) => x.id);
const TODAY = "2026-12-21";

describe("pickFullSize: always two when possible (active first, then the next, then the latest ended); active on the left", () => {
  it("1. on CPT, OPT later: CPT | OPT; STEM and an old pre-completion are collapsed", () => {
    const periods = [
      p("pre", "pre_completion_opt", "2024-02-05", "2024-12-04"),
      p("cpt", "cpt", "2026-09-01", "2027-01-15"),
      p("opt", "opt", "2027-06-01", "2028-05-31"),
      p("stem", "stem_opt", "2028-06-01", "2030-05-31"),
    ];
    const { full, others } = pickFullSize(periods, TODAY);
    expect(ids(full)).toEqual(["cpt", "opt"]);
    expect(ids(others).sort()).toEqual(["pre", "stem"]);
  });

  it("2. on OPT, STEM later: OPT | STEM OPT", () => {
    const periods = [p("cpt", "cpt", "2026-05-18", "2026-08-07"), p("opt", "opt", "2026-09-01", "2027-08-31"), p("stem", "stem_opt", "2027-09-01", "2029-08-31")];
    expect(ids(pickFullSize(periods, TODAY).full)).toEqual(["opt", "stem"]);
  });

  it("3. nothing active: the CPT that ended Aug 2026 | the OPT starting Feb 2027 (the test account today)", () => {
    const periods = [
      p("cpt-old", "cpt", "2025-05-19", "2025-08-08"),
      p("pre", "pre_completion_opt", "2024-02-05", "2024-12-04"),
      p("cpt", "cpt", "2026-05-18", "2026-08-07"),
      p("opt", "opt", "2027-02-01", "2028-01-31"),
      p("stem", "stem_opt", "2028-02-01", "2030-01-31"),
    ];
    const { full, others } = pickFullSize(periods, TODAY);
    expect(ids(full)).toEqual(["cpt", "opt"]);
    expect(ids(others).sort()).toEqual(["cpt-old", "pre", "stem"]);
  });

  it("4. nothing ended, only an OPT coming: OPT alone (full width)", () => {
    expect(ids(pickFullSize([p("opt", "opt", "2027-02-01", "2028-01-31")], TODAY).full)).toEqual(["opt"]);
  });

  it("5. on STEM OPT, nothing after: STEM left, the OPT that ended most recently right; the older CPT collapsed", () => {
    const periods = [p("opt", "opt", "2025-01-01", "2025-12-31"), p("stem", "stem_opt", "2026-01-01", "2027-12-31"), p("cpt", "cpt", "2024-05-01", "2024-08-01")];
    const { full, others } = pickFullSize(periods, TODAY);
    expect(ids(full)).toEqual(["stem", "opt"]);
    expect(ids(others)).toEqual(["cpt"]);
  });

  it("the user's examples: two ended CPTs side by side, the earlier on the left, nothing collapsed", () => {
    const { full, others } = pickFullSize([p("b", "cpt", "2025-05-19", "2025-08-08"), p("a", "cpt", "2024-05-20", "2024-08-09")], TODAY);
    expect(ids(full)).toEqual(["a", "b"]);
    expect(others).toEqual([]);
  });

  it("the user's examples: on STEM OPT with one ended OPT: STEM left, OPT right", () => {
    const { full, others } = pickFullSize([p("opt", "opt", "2025-01-01", "2025-12-31"), p("stem", "stem_opt", "2026-01-01", "2027-12-31")], TODAY);
    expect(ids(full)).toEqual(["stem", "opt"]);
    expect(others).toEqual([]);
  });

  it("nothing active, two coming up and nothing ended: both, soonest on the left", () => {
    const { full } = pickFullSize([p("late", "stem_opt", "2028-02-01", "2030-01-31"), p("next", "opt", "2027-02-01", "2028-01-31")], TODAY);
    expect(ids(full)).toEqual(["next", "late"]);
  });

  it("nothing active, a coming-up and two ended: the next and the most recent ended (earlier on the left)", () => {
    const periods = [p("old", "cpt", "2023-01-01", "2023-03-31"), p("prev", "cpt", "2026-05-18", "2026-08-07"), p("next", "opt", "2027-02-01", "2028-01-31")];
    const { full, others } = pickFullSize(periods, TODAY);
    expect(ids(full)).toEqual(["prev", "next"]);
    expect(ids(others)).toEqual(["old"]);
  });

  it("two active at once: both full size (earlier start first), no previous card, the next is collapsed", () => {
    const periods = [
      p("old", "cpt", "2025-05-01", "2025-08-01"),
      p("opt", "opt", "2026-06-01", "2027-05-31"),
      p("cpt", "cpt", "2026-09-01", "2027-01-15"),
      p("stem", "stem_opt", "2027-06-01", "2029-05-31"),
    ];
    const { full, others } = pickFullSize(periods, TODAY);
    expect(ids(full)).toEqual(["opt", "cpt"]);
    expect(ids(others).sort()).toEqual(["old", "stem"]);
  });

  it("nothing active or coming, two ended: both, the earlier on the left", () => {
    const periods = [p("b", "cpt", "2025-01-01", "2025-03-31"), p("a", "opt", "2023-01-01", "2023-12-31")];
    expect(ids(pickFullSize(periods, TODAY).full)).toEqual(["a", "b"]);
  });

  it("an open end counts as active once started; an Other period can be full size too (any type)", () => {
    const periods = [p("o", "other", "2026-01-01", null), p("opt", "opt", "2026-02-01", null)];
    const { full, others } = pickFullSize(periods, TODAY);
    expect(ids(full)).toEqual(["o", "opt"]);
    expect(others).toEqual([]);
  });

  it("one period: it alone; none: no card", () => {
    expect(ids(pickFullSize([p("o", "other", "2026-01-01", "2026-02-01")], TODAY).full)).toEqual(["o"]);
    expect(pickFullSize([], TODAY).full).toEqual([]);
  });
});

describe("otherGroups: by type; coming-up groups first (soonest), then ended (most recent end)", () => {
  it("orders groups and rows (rows newest first)", () => {
    const others = [
      p("pre", "pre_completion_opt", "2024-02-05", "2024-12-04"),
      p("cpt-a", "cpt", "2025-05-19", "2025-08-08"),
      p("cpt-b", "cpt", "2023-05-19", "2023-08-08"),
      p("stem", "stem_opt", "2028-02-01", "2030-01-31"),
      p("opt-late", "opt", "2029-01-01", "2029-12-31"),
    ];
    const groups = otherGroups(others, TODAY);
    expect(groups.map((g) => g.type)).toEqual(["stem_opt", "opt", "cpt", "pre_completion_opt"]);
    expect(ids(groups.find((g) => g.type === "cpt")!.periods)).toEqual(["cpt-a", "cpt-b"]);
  });
});

describe("groupSummary: count, quiet sub text, and the tag rule", () => {
  it("CPT, one ended period: 'Ended Aug 2025 · 82 days of full-time', no tag", () => {
    const [g] = otherGroups([p("c", "cpt", "2025-05-19", "2025-08-08")], TODAY);
    expect(groupSummary(g!, TODAY)).toEqual({ count: "1 period", sub: "Ended Aug 2025 · 82 days of full-time", tag: null });
  });

  it("CPT, two periods: the full-time days of the group only (part-time and unset left out)", () => {
    const [g] = otherGroups(
      [
        p("a", "cpt", "2025-05-19", "2025-08-08"),
        p("b", "cpt", "2024-05-20", "2024-08-09"),
        p("c", "cpt", "2024-01-01", "2024-03-31", "part_time"),
        p("d", "cpt", "2023-01-01", "2023-03-31", null),
      ],
      TODAY,
    );
    expect(groupSummary(g!, TODAY)).toEqual({ count: "4 periods", sub: "164 days of full-time", tag: null });
  });

  it("a single part-time CPT has no days in the sub text", () => {
    const [g] = otherGroups([p("c", "cpt", "2025-05-19", "2025-08-08", "part_time")], TODAY);
    expect(groupSummary(g!, TODAY).sub).toBe("Ended Aug 2025");
  });

  it("pre-completion: 'About 10 of your 12 months'", () => {
    const [g] = otherGroups([p("pre", "pre_completion_opt", "2024-02-05", "2024-12-04")], TODAY);
    expect(groupSummary(g!, TODAY)).toEqual({ count: "1 period", sub: "About 10 of your 12 months", tag: null });
  });

  it("STEM coming up: 'Starts Feb 1, 2028', the Coming up tag", () => {
    const [g] = otherGroups([p("s", "stem_opt", "2028-02-01", "2030-01-31")], TODAY);
    expect(groupSummary(g!, TODAY)).toEqual({ count: "1 period", sub: "Starts Feb 1, 2028", tag: "coming_up" });
  });

  it("OPT, several: 'Starts <date>' of the soonest coming one, else 'Ended <month year>'", () => {
    const [coming] = otherGroups([p("a", "opt", "2022-01-01", "2022-12-31"), p("b", "opt", "2029-01-01", "2029-12-31")], TODAY);
    expect(groupSummary(coming!, TODAY)).toEqual({ count: "2 periods", sub: "Starts Jan 1, 2029", tag: "coming_up" });
    const [ended] = otherGroups([p("a", "opt", "2022-01-01", "2022-12-31"), p("b", "opt", "2023-06-01", "2024-05-31")], TODAY);
    expect(groupSummary(ended!, TODAY)).toEqual({ count: "2 periods", sub: "Ended May 2024", tag: null });
  });

  it("only Active or Coming up get a tag; Active wins", () => {
    const [g] = otherGroups([p("a", "cpt", "2026-12-01", "2027-01-31"), p("b", "cpt", "2027-05-01", "2027-08-01")], TODAY);
    expect(groupSummary(g!, TODAY).tag).toBe("active");
  });
});

describe("timeline window: around today (12 months back, 24 forward) or everything", () => {
  const periods = [
    p("pre", "pre_completion_opt", "2024-02-05", "2024-12-04"),
    p("cpt-old", "cpt", "2025-05-19", "2025-08-08"),
    p("cpt-old2", "cpt", "2025-01-06", "2025-03-28"),
    p("cpt", "cpt", "2026-05-18", "2026-08-07"),
    p("opt", "opt", "2027-02-01", "2028-01-31"),
    p("stem", "stem_opt", "2028-02-01", "2030-01-31"),
  ];

  it("around today: Dec 21, 2025 to Dec 21, 2028; periods fully outside are listed, never drawn", () => {
    const model = buildTimeline(periods, TODAY, "around")!;
    expect(model.window).toEqual({ start: "2025-12-21", end: "2028-12-21" });
    expect(model.tracks.map((t) => t.type)).toEqual(["cpt", "opt", "stem_opt"]);
    expect(ids(model.hiddenBefore)).toEqual(["cpt-old", "cpt-old2", "pre"]);
    expect(model.hiddenAfter).toEqual([]);
  });

  it("a period cut by the window is drawn cut off, and marked", () => {
    const model = buildTimeline(periods, TODAY, "around")!;
    const stem = model.tracks.find((t) => t.type === "stem_opt")!.segments;
    expect(stem.at(-1)).toMatchObject({ end: "2028-12-21", cutEnd: true });
    expect(stem.every((s) => s.left >= 0 && s.left + s.width <= 100.0001)).toBe(true);
  });

  it("bars stay readable: no segment narrower than 1% of the width", () => {
    const model = buildTimeline([p("short", "cpt", "2026-12-01", "2026-12-02"), p("opt", "opt", "2027-02-01", "2028-01-31")], TODAY, "around")!;
    for (const t of model.tracks) for (const s of t.segments) expect(s.width).toBeGreaterThanOrEqual(1);
  });

  it("everything: no window, nothing hidden, rows in fixed order", () => {
    const model = buildTimeline(periods, TODAY, "all")!;
    expect(model.window).toBeNull();
    expect(model.hiddenBefore).toEqual([]);
    expect(model.tracks.map((t) => t.type)).toEqual(["cpt", "pre_completion_opt", "opt", "stem_opt"]);
  });

  it("the note under the timeline names the periods not shown (type and year, most recent first)", () => {
    const model = buildTimeline(periods, TODAY, "around")!;
    expect(timelineNote(model)).toBe("Showing Dec 2025 to Dec 2028. 3 earlier periods are not shown (CPT 2025, pre-completion OPT 2024).");
    const one = buildTimeline([p("pre", "pre_completion_opt", "2024-02-05", "2024-12-04"), p("opt", "opt", "2027-02-01", "2028-01-31")], TODAY, "around")!;
    expect(timelineNote(one)).toBe("Showing Dec 2025 to Dec 2028. 1 earlier period is not shown (pre-completion OPT 2024).");
    const none = buildTimeline([p("opt", "opt", "2027-02-01", "2028-01-31")], TODAY, "around")!;
    expect(timelineNote(none)).toBe("Showing Dec 2025 to Dec 2028.");
  });
});

describe("ties never depend on the order periods were added (found by the ordering property)", () => {
  it("two periods that ended the same day, one place left: the same one wins either way", () => {
    const now = p("now", "opt", "2026-06-01", "2027-05-31");
    const a = p("a", "cpt", "2025-01-01", "2025-08-08");
    const b = p("b", "cpt", "2025-05-19", "2025-08-08");
    expect(ids(pickFullSize([now, a, b], TODAY).full)).toEqual(ids(pickFullSize([b, a, now], TODAY).full));
    // The later start wins the tie (the more recent period).
    expect(ids(pickFullSize([now, a, b], TODAY).full)).toEqual(["now", "b"]);
  });

  it("rows with the same start date keep one order", () => {
    const a = p("a", "cpt", "2030-08-26", null);
    const b = p("b", "cpt", "2030-08-26", null);
    const rows = (list: AuthorizationPeriodWithJobs[]) => otherGroups(list, TODAY).flatMap((g) => ids(g.periods));
    expect(rows([a, b])).toEqual(rows([b, a]));
  });
});

describe("fix 1: the timeline is never blank while periods exist", () => {
  const bars = (m: ReturnType<typeof buildTimeline>) => m!.tracks.flatMap((t) => t.segments).length;

  it("only an old CPT (2025): shows everything by default, with no 'not shown' note", () => {
    const model = buildTimeline([p("old", "cpt", "2025-05-19", "2025-08-08")], "2026-12-21", "around")!;
    expect(model.window).toBeNull();
    expect(model.aroundPossible).toBe(false); // no toggle: nothing near today to zoom into
    expect(bars(model)).toBeGreaterThan(0);
    expect(timelineNote(model)).toBeNull();
  });

  it("only a far-future period (2030): the same", () => {
    const model = buildTimeline([p("far", "opt", "2030-06-01", "2031-05-31")], "2026-12-21", "around")!;
    expect(model.window).toBeNull();
    expect(bars(model)).toBeGreaterThan(0);
  });

  it("one in the window and one far away: the window, and the far one is named", () => {
    const model = buildTimeline([p("near", "opt", "2027-02-01", "2028-01-31"), p("old", "cpt", "2023-05-01", "2023-08-01")], "2026-12-21", "around")!;
    expect(model.window).not.toBeNull();
    expect(timelineNote(model)).toContain("1 earlier period is not shown (CPT 2023)");
  });

  it("an open-ended period that has not started yet gets a bar, in both modes", () => {
    for (const mode of ["around", "all"] as const) {
      for (const type of ["opt", "cpt", "pre_completion_opt", "other"] as const) {
        const model = buildTimeline([p("x", type, "2027-03-01", null)], "2026-12-21", mode)!;
        expect(bars(model), `${type} ${mode}`).toBeGreaterThan(0);
        for (const s of model.tracks.flatMap((t) => t.segments)) {
          expect(s.left).toBeGreaterThanOrEqual(0);
          expect(s.left + s.width).toBeLessThanOrEqual(100.0001);
        }
      }
    }
  });
});
