// Property tests: random users against the reference model
// (reference-model.ts), seeded and repeatable. Defaults are fast enough for
// every `pnpm test`; a big run is
//   PROP_RUNS=50000 PROP_SEED=<n> pnpm vitest run src/authorization/properties.test.ts
// Failing seeds found by a run are pinned in properties.regressions.test.ts.
// fast-check 5's assert returns a promise: every call is awaited, or the
// test would pass without checking anything.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { fullTimeCpt, optMonthsLeft, preCompletionUsed } from "./cpt";
import { optSummary, stemSummary, stemWarningLevel, warningLevel, type PeriodWithJobs } from "./unemployment";
import { refCount, refDay, refFullTimeCptDays, refMonthsLeftFor, refOptWarning, refPreCompletion, refStem, type RefJob, type RefPeriod } from "./reference-model";

// The shared package has no Node types; read the environment through globalThis.
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
export const SEED = Number(env.PROP_SEED ?? 20261222);
export const RUNS = Number(env.PROP_RUNS ?? 1500);
const opts = (extra: Partial<fc.Parameters<unknown>> = {}) => ({ seed: SEED, numRuns: RUNS, ...extra });

// --- Random users -------------------------------------------------------------

const BASE = Math.round(Date.UTC(2023, 0, 1) / 86_400_000); // Jan 1, 2023
const SPAN = 365 * 8; // through 2030
const day = (offset: number) => refDay(BASE + offset);

export type Period = RefPeriod & { id: string };

const periodArb = fc.record({
  type: fc.constantFrom("opt", "stem_opt", "cpt", "pre_completion_opt", "other" as const),
  start: fc.integer({ min: 0, max: SPAN - 1 }),
  // 0 = a one-day period; open ends about one time in five.
  length: fc.option(fc.integer({ min: 0, max: 800 }), { freq: 4 }),
  schedule: fc.constantFrom("full_time", "part_time", null),
  prior: fc.option(fc.integer({ min: 0, max: 90 }), { freq: 2 }),
});

const jobArb = fc.record({
  owner: fc.nat(),
  start: fc.integer({ min: 0, max: SPAN - 1 }),
  length: fc.option(fc.integer({ min: 0, max: 900 }), { freq: 3 }),
  hours: fc.constantFrom(1, 10, 19, 20, 21, 40),
  paid: fc.boolean(),
  related: fc.boolean(),
});

const NON_OVERLAPPING = new Set(["opt", "stem_opt", "pre_completion_opt"]);
const overlaps = (a: { startDate: string; endDate: string | null }, b: { startDate: string; endDate: string | null }) =>
  (a.endDate === null || b.startDate <= a.endDate) && (b.endDate === null || a.startDate <= b.endDate);

export const userArb = fc
  .record({
    periods: fc.array(periodArb, { maxLength: 6 }),
    jobs: fc.array(jobArb, { maxLength: 8 }),
    today: fc.integer({ min: 0, max: SPAN - 1 }),
  })
  .map(({ periods, jobs, today }) => {
    // OPT, STEM OPT and pre-completion OPT never overlap each other (the API
    // refuses it): keep the first of any clash. CPT and Other overlap freely.
    const kept: Period[] = [];
    for (const [i, p] of periods.entries()) {
      const period: Period = {
        id: `p${i}`,
        type: p.type,
        startDate: day(p.start),
        endDate: p.length === null ? null : day(Math.min(SPAN - 1, p.start + p.length)),
        workSchedule: p.type === "pre_completion_opt" ? (p.schedule ?? "full_time") : p.type === "cpt" ? p.schedule : null,
        priorUnemploymentDays: p.type === "stem_opt" ? p.prior : null,
        jobs: [],
      };
      if (NON_OVERLAPPING.has(period.type) && kept.some((k) => NON_OVERLAPPING.has(k.type) && overlaps(k, period))) continue;
      kept.push(period);
    }
    // Jobs go to OPT/STEM periods (or CPT/Other: legacy jobs that never count).
    const owners = kept.filter((p) => p.type !== "pre_completion_opt");
    for (const [i, j] of jobs.entries()) {
      if (owners.length === 0) break;
      const job: RefJob & { id: string } = {
        id: `j${i}`,
        startDate: day(j.start),
        endDate: j.length === null ? null : day(Math.min(SPAN - 1, j.start + j.length)),
        hoursPerWeek: j.hours,
        paid: j.paid,
        relatedToField: j.related,
      };
      owners[j.owner % owners.length]!.jobs.push(job);
    }
    return { periods: kept, today: day(today) };
  });

// --- The real numbers, keyed by period id (so a shuffle can be compared) ----------

type Real = PeriodWithJobs & Period;
export function realNumbers(periods: Period[], today: string) {
  const all = periods as Real[];
  const byId: Record<string, unknown> = {};
  for (const p of [...all].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (p.type === "opt") {
      const s = optSummary({ ...p, type: "opt" }, today, all);
      byId[p.id] = {
        used: s.used,
        employed: s.count.employedRanges.reduce((n, r) => n + r.days, 0),
        looked: s.count.window ? s.count.unemployedRanges.concat(s.count.employedRanges).reduce((n, r) => n + r.days, 0) : 0,
        warning: warningLevel(s, s.count.employedToday, s.count.status),
        over90: s.over > 0,
        monthsLeft: optMonthsLeft(all, today, p.startDate),
      };
    } else if (p.type === "stem_opt") {
      const s = stemSummary({ ...p, type: "stem_opt" }, all, today);
      byId[p.id] = { stemUsed: s.stemUsed, before: s.before.days, total: s.total, warning: stemWarningLevel(s) };
    }
  }
  return {
    periods: byId,
    cpt: fullTimeCpt(all, today).days,
    pre: preCompletionUsed(all, today)?.tenths ?? null,
    left: optMonthsLeft(all, today),
  };
}

const shuffled = <T,>(list: T[], order: number[]) =>
  list
    .map((item, i) => ({ item, key: order[i % Math.max(1, order.length)]! + i / 1000 }))
    .sort((a, b) => a.key - b.key)
    .map((x) => x.item);

// --- a. The real numbers equal the reference model -----------------------------------

describe(`property: real numbers equal the reference model (seed ${SEED}, ${RUNS} runs each)`, () => {
  it("unemployment days per period, the STEM total, the CPT total, months used and left", async () => {
    await fc.assert(
      fc.property(userArb, ({ periods, today }) => {
        const real = realNumbers(periods, today);
        for (const p of periods) {
          if (p.type === "opt") {
            const ref = refCount(p, periods, today);
            expect(real.periods[p.id]).toMatchObject({
              used: ref.unemployed,
              employed: ref.employed,
              looked: ref.daysLooked,
              warning: refOptWarning(p, periods, today),
              over90: ref.unemployed > 90,
              monthsLeft: refMonthsLeftFor(p, periods, today),
            });
          }
          if (p.type === "stem_opt") {
            const ref = refStem(p, periods, today);
            expect(real.periods[p.id]).toMatchObject({ stemUsed: ref.stemUsed, before: ref.before, total: ref.total });
          }
        }
        expect(real.cpt).toBe(refFullTimeCptDays(periods, today));
        const pre = refPreCompletion(periods, today);
        expect(real.pre).toBe(pre?.usedTenths ?? null);
        expect(real.left).toEqual(pre);
      }),
      opts(),
    );
  });
});

// --- b. Order independence -------------------------------------------------------

describe("property: the order periods and jobs were added never changes a number or a warning", () => {
  it("shuffling periods and each period's jobs", async () => {
    await fc.assert(
      fc.property(userArb, fc.array(fc.nat({ max: 1000 }), { minLength: 1, maxLength: 10 }), ({ periods, today }, order) => {
        const before = realNumbers(periods, today);
        const mixed = shuffled(periods, order).map((p) => ({ ...p, jobs: shuffled(p.jobs, [...order].reverse()) }));
        expect(realNumbers(mixed, today)).toEqual(before);
      }),
      opts(),
    );
  });
});

// --- c. Add then delete; edit then edit back -----------------------------------------

describe("property: add then delete, and edit then edit back, return exactly to the earlier state", () => {
  it("a job added to any OPT/STEM period and deleted again; a job's start moved and moved back", async () => {
    await fc.assert(
      fc.property(userArb, jobArb, fc.integer({ min: -400, max: 400 }), ({ periods, today }, extra, shift) => {
        const before = realNumbers(periods, today);
        const owners = periods.filter((p) => p.type === "opt" || p.type === "stem_opt");
        if (owners.length === 0) return;
        const owner = owners[extra.owner % owners.length]!;
        const job = { startDate: day(extra.start), endDate: null, hoursPerWeek: extra.hours, paid: extra.paid, relatedToField: extra.related };
        const added = periods.map((p) => (p === owner ? { ...p, jobs: [...p.jobs, job] } : p));
        realNumbers(added, today);
        const deleted = added.map((p) => (p.id === owner.id ? { ...p, jobs: p.jobs.filter((j) => j !== job) } : p));
        expect(realNumbers(deleted, today)).toEqual(before);

        const withJob = periods.find((p) => p.jobs.length > 0);
        if (!withJob) return;
        const original = withJob.jobs[0]!;
        const moved = { ...original, startDate: refDay(Math.max(BASE, Math.min(BASE + SPAN - 1, Math.round(Date.parse(original.startDate) / 86_400_000) + shift))) };
        const edited = periods.map((p) => (p === withJob ? { ...p, jobs: [moved, ...p.jobs.slice(1)] } : p));
        realNumbers(edited, today);
        const back = edited.map((p) => (p.id === withJob.id ? { ...p, jobs: [original, ...p.jobs.slice(1)] } : p));
        expect(realNumbers(back, today)).toEqual(before);
      }),
      opts(),
    );
  });
});

// --- d. Bounds -----------------------------------------------------------------------

describe("property: counts are never negative, never more than the days in the period, and add up", () => {
  it("unemployed + employed = the days looked at (start through min(end, today))", async () => {
    await fc.assert(
      fc.property(userArb, ({ periods, today }) => {
        const real = realNumbers(periods, today);
        for (const p of periods) {
          if (p.type !== "opt") continue;
          const r = real.periods[p.id] as { used: number; employed: number; looked: number };
          expect(r.used).toBeGreaterThanOrEqual(0);
          expect(r.employed).toBeGreaterThanOrEqual(0);
          expect(r.used + r.employed).toBe(r.looked);
          expect(r.looked).toBe(refCount(p, periods, today).daysLooked);
        }
        expect(real.cpt).toBeGreaterThanOrEqual(0);
        if (real.left) {
          expect(real.left.leftTenths).toBeGreaterThanOrEqual(0);
          expect(real.left.daysLeft).toBeGreaterThanOrEqual(0);
          expect(real.left.leftTenths).toBeLessThanOrEqual(120);
        }
      }),
      opts(),
    );
  });
});

// --- e. Moving today forward never decreases a count ------------------------------------

describe("property: moving today forward never decreases a count", () => {
  it("unemployment days, STEM days, the full-time CPT total, months used", async () => {
    await fc.assert(
      fc.property(userArb, fc.integer({ min: 0, max: 900 }), ({ periods, today }, step) => {
        const later = refDay(Math.round(Date.parse(today) / 86_400_000) + step);
        const a = realNumbers(periods, today);
        const b = realNumbers(periods, later);
        for (const p of periods) {
          if (p.type === "opt") expect((b.periods[p.id] as { used: number }).used).toBeGreaterThanOrEqual((a.periods[p.id] as { used: number }).used);
          if (p.type === "stem_opt") expect((b.periods[p.id] as { stemUsed: number }).stemUsed).toBeGreaterThanOrEqual((a.periods[p.id] as { stemUsed: number }).stemUsed);
        }
        expect(b.cpt).toBeGreaterThanOrEqual(a.cpt);
        if (a.pre !== null) expect(b.pre!).toBeGreaterThanOrEqual(a.pre);
      }),
      opts(),
    );
  });
});

// --- f. Overlapping jobs count each day once -------------------------------------------

describe("property: overlapping jobs count each day once", () => {
  it("adding a copy of a job that qualifies on its own (20+ hours) changes nothing", async () => {
    await fc.assert(
      fc.property(userArb, ({ periods, today }) => {
        const owner = periods.find((p) => p.jobs.some((j) => j.hoursPerWeek >= 20));
        if (!owner) return;
        const job = owner.jobs.find((j) => j.hoursPerWeek >= 20)!;
        const before = realNumbers(periods, today);
        const doubled = periods.map((p) => (p === owner ? { ...p, jobs: [...p.jobs, { ...job }] } : p));
        expect(realNumbers(doubled, today)).toEqual(before);
      }),
      opts(),
    );
  });
});

// --- Future jobs (decided 2026-12-22) ----------------------------------------------

import { explainJob } from "./unemployment";

describe("property: a job that has not started never says it counts", () => {
  it("explainJob is 'starts_later' for every job starting after today, on every OPT/STEM period", async () => {
    await fc.assert(
      fc.property(userArb, ({ periods, today }) => {
        for (const p of periods) {
          if (p.type !== "opt" && p.type !== "stem_opt") continue;
          for (const job of periods.flatMap((q) => (q.type === "opt" || q.type === "stem_opt" ? q.jobs : []))) {
            const overlaps = (job.endDate === null || job.endDate >= p.startDate) && (p.endDate === null || job.startDate <= p.endDate);
            if (!overlaps || job.startDate <= today) continue;
            expect(explainJob(job, { ...p, type: p.type }, today)).toBe("starts_later");
          }
        }
      }),
      opts(),
    );
  });
});
