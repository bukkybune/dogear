// Property (g): the ordering rule (full-size vs collapsed) is the same for
// every shuffle of the same data, never shows a period twice, and every
// period is shown exactly once (full size or in one "Other periods" group).
// Seeded; PROP_RUNS / PROP_SEED as in packages/shared properties.test.ts.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { AuthorizationPeriodWithJobs, AuthorizationType } from "@dogear/shared";
import { otherGroups, pickFullSize } from "./authorization-view";

const SEED = Number(process.env.PROP_SEED ?? 20261222);
const RUNS = Number(process.env.PROP_RUNS ?? 1500);
const BASE = Math.round(Date.UTC(2023, 0, 1) / 86_400_000);
const day = (offset: number) => new Date((BASE + offset) * 86_400_000).toISOString().slice(0, 10);
const TYPES: AuthorizationType[] = ["opt", "stem_opt", "cpt", "pre_completion_opt", "other"];

const userArb = fc
  .record({
    periods: fc.array(
      fc.record({
        type: fc.constantFrom(...TYPES),
        start: fc.integer({ min: 0, max: 2900 }),
        length: fc.option(fc.integer({ min: 0, max: 800 }), { freq: 4 }),
      }),
      { maxLength: 6 },
    ),
    today: fc.integer({ min: 0, max: 2900 }),
  })
  .map(({ periods, today }) => ({
    periods: periods.map(
      (p, i): AuthorizationPeriodWithJobs => ({
        id: `p${i}`,
        type: p.type,
        startDate: day(p.start),
        endDate: p.length === null ? null : day(p.start + p.length),
        note: null,
        priorUnemploymentDays: null,
        employer: null,
        workSchedule: p.type === "cpt" || p.type === "pre_completion_opt" ? "full_time" : null,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        jobs: [],
      }),
    ),
    today: day(today),
  }));

const layout = (periods: AuthorizationPeriodWithJobs[], today: string) => {
  const { full, others } = pickFullSize(periods, today);
  return { full: full.map((p) => p.id), groups: otherGroups(others, today).map((g) => ({ type: g.type, ids: g.periods.map((p) => p.id) })) };
};

describe(`property (g): the ordering rule (seed ${SEED}, ${RUNS} runs)`, () => {
  it("is the same for every shuffle, shows each period exactly once, and at most two full size", async () => {
    await fc.assert(
      fc.property(userArb, fc.array(fc.nat(1000), { minLength: 1, maxLength: 8 }), ({ periods, today }, keys) => {
        const before = layout(periods, today);
        const shuffled = periods
          .map((p, i) => ({ p, k: keys[i % keys.length]! + i / 1000 }))
          .sort((a, b) => a.k - b.k)
          .map((x) => x.p);
        expect(layout(shuffled, today)).toEqual(before);
        const shown = [...before.full, ...before.groups.flatMap((g) => g.ids)];
        expect(new Set(shown).size).toBe(shown.length); // never twice
        expect([...shown].sort()).toEqual(periods.map((p) => p.id).sort()); // never dropped
        expect(before.full.length).toBeLessThanOrEqual(2);
        expect(new Set(before.groups.map((g) => g.type)).size).toBe(before.groups.length); // one group per type
      }),
      { seed: SEED, numRuns: RUNS },
    );
  });
});

import { buildTimeline } from "./authorization-view";

describe(`property: the timeline is never blank (seed ${SEED}, ${RUNS} runs)`, () => {
  it("with at least one period, at least one bar is drawn, in both modes, and every bar stays inside the chart", async () => {
    await fc.assert(
      fc.property(userArb, ({ periods, today }) => {
        if (periods.length === 0) return;
        for (const mode of ["around", "all"] as const) {
          const model = buildTimeline(periods, today, mode)!;
          const bars = model.tracks.flatMap((t) => t.segments);
          expect(bars.length, mode).toBeGreaterThan(0);
          for (const s of bars) {
            expect(s.left).toBeGreaterThanOrEqual(-0.0001);
            expect(s.left + s.width).toBeLessThanOrEqual(100.0001);
          }
        }
      }),
      { seed: SEED, numRuns: RUNS },
    );
  });
});

// A slow, separate statement of the full-size rule (decided 2026-12-22), from
// its text: "Pick the two by this priority: active periods first (if more
// than two are active, the two that started first), then the next coming up
// (soonest start), then the most recent ended (latest end date). The active
// one on the left; if neither is active, the earlier one on the left."
// Then any other coming up, then any other ended, so there are always two.
function refFullSize(periods: AuthorizationPeriodWithJobs[], today: string): string[] {
  const status = (p: AuthorizationPeriodWithJobs) =>
    p.startDate > today ? "coming" : p.endDate !== null && p.endDate < today ? "ended" : "active";
  const pickBest = (pool: AuthorizationPeriodWithJobs[], better: (a: AuthorizationPeriodWithJobs, b: AuthorizationPeriodWithJobs) => boolean) =>
    pool.reduce<AuthorizationPeriodWithJobs | null>((best, p) => (best === null || better(p, best) ? p : best), null);
  const earlierStart = (a: AuthorizationPeriodWithJobs, b: AuthorizationPeriodWithJobs) => a.startDate < b.startDate || (a.startDate === b.startDate && a.id < b.id);
  const laterEnd = (a: AuthorizationPeriodWithJobs, b: AuthorizationPeriodWithJobs) =>
    a.endDate! > b.endDate! || (a.endDate === b.endDate && (a.startDate > b.startDate || (a.startDate === b.startDate && a.id < b.id)));
  const chosen: AuthorizationPeriodWithJobs[] = [];
  const left = () => periods.filter((p) => !chosen.includes(p));
  const take = (kind: string, better: typeof earlierStart, max: number) => {
    for (let i = 0; i < max && chosen.length < 2; i++) {
      const best = pickBest(left().filter((p) => status(p) === kind), better);
      if (best) chosen.push(best);
    }
  };
  take("active", earlierStart, 2);
  take("coming", earlierStart, 1);
  take("ended", laterEnd, 1);
  take("coming", earlierStart, 2);
  take("ended", laterEnd, 2);
  chosen.sort((a, b) => {
    const aa = status(a) === "active";
    const bb = status(b) === "active";
    if (aa !== bb) return aa ? -1 : 1;
    return earlierStart(a, b) ? -1 : 1;
  });
  return chosen.map((p) => p.id);
}

describe(`property: the full-size cards follow the rule (seed ${SEED}, ${RUNS} runs)`, () => {
  it("equal to the slow statement; two whenever there are two or more periods; Other periods only above two", async () => {
    await fc.assert(
      fc.property(userArb, ({ periods, today }) => {
        const { full, others } = pickFullSize(periods, today);
        expect(full.map((p) => p.id)).toEqual(refFullSize(periods, today));
        expect(full.length).toBe(Math.min(2, periods.length));
        expect(others.length > 0).toBe(periods.length > 2);
      }),
      { seed: SEED, numRuns: RUNS },
    );
  });
});
