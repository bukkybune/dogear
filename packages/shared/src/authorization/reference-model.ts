// TEST ONLY: a deliberately simple, slow reference model of the counting
// rules, for the property tests (properties.test.ts). It walks every
// calendar day and decides that day on its own. It shares NO code with the
// real math (days.ts, unemployment.ts, cpt.ts): its own day arithmetic, its
// own copy of the rules, written from rules.ts's text:
//   - OPT: a day is employed when the related jobs that day add up to at
//     least 20 hours a week; unpaid work counts.
//   - STEM OPT: employed when one related, paid job that day has at least 20.
//   - A job counts on every OPT/STEM period its dates touch, whichever period
//     it is logged under (shared jobs). Jobs on CPT/Other periods never count.
//   - Days counted: the period's start through its end or today, if earlier.
//   - STEM total = the paired OPT's days (the latest OPT that starts before
//     the STEM, with no STEM between) + the STEM's days; else the typed
//     number; else unknown.
//   - Full-time CPT: each calendar day once, full-time CPT only, through today.
//   - Pre-completion OPT: the whole authorized period (an open end stops at
//     today); a full-time day counts 1, a part-time day 1/2, a day covered by
//     both counts 1. 12 months = 365 days, shown to one decimal.
// Not imported by any app code.

export type RefJob = { startDate: string; endDate: string | null; hoursPerWeek: number; paid: boolean; relatedToField: boolean };
export type RefPeriod = {
  type: "opt" | "stem_opt" | "cpt" | "pre_completion_opt" | "other";
  startDate: string;
  endDate: string | null;
  workSchedule: "full_time" | "part_time" | null;
  priorUnemploymentDays: number | null;
  jobs: RefJob[];
};

// --- Its own calendar ------------------------------------------------------------

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const toIndex = (day: string) => {
  const [y, m, d] = day.split("-").map((part) => parseInt(part, 10));
  return Math.round(Date.UTC(y!, m! - 1, d!) / MS_PER_DAY);
};
export const refDay = (index: number) => new Date(index * MS_PER_DAY).toISOString().slice(0, 10);

function* eachDay(start: string, end: string) {
  for (let i = toIndex(start); i <= toIndex(end); i++) yield i;
}

const jobOnDay = (job: RefJob, day: number) => toIndex(job.startDate) <= day && (job.endDate === null || day <= toIndex(job.endDate));

// --- OPT and STEM OPT -----------------------------------------------------------

const allCountedJobs = (periods: RefPeriod[]) => periods.filter((p) => p.type === "opt" || p.type === "stem_opt").flatMap((p) => p.jobs);

function employedOn(type: "opt" | "stem_opt", jobs: RefJob[], day: number): boolean {
  const today = jobs.filter((job) => jobOnDay(job, day) && job.relatedToField);
  if (type === "opt") return today.reduce((sum, job) => sum + job.hoursPerWeek, 0) >= 20;
  return today.some((job) => job.paid && job.hoursPerWeek >= 20);
}

export type RefCount = { unemployed: number; employed: number; daysLooked: number };

export function refCount(period: RefPeriod, periods: RefPeriod[], today: string): RefCount {
  const result = { unemployed: 0, employed: 0, daysLooked: 0 };
  if (period.type !== "opt" && period.type !== "stem_opt") return result;
  if (period.startDate > today) return result;
  const last = period.endDate !== null && period.endDate < today ? period.endDate : today;
  const jobs = allCountedJobs(periods);
  for (const day of eachDay(period.startDate, last)) {
    result.daysLooked++;
    if (employedOn(period.type, jobs, day)) result.employed++;
    else result.unemployed++;
  }
  return result;
}

export function refPairedOpt(stem: RefPeriod, periods: RefPeriod[]): RefPeriod | null {
  let best: RefPeriod | null = null;
  for (const p of periods) {
    if (p.type !== "opt" || p.startDate >= stem.startDate) continue;
    if (best === null || p.startDate > best.startDate) best = p;
  }
  if (best === null) return null;
  const between = periods.some((p) => p !== stem && p.type === "stem_opt" && p.startDate > best!.startDate && p.startDate < stem.startDate);
  return between ? null : best;
}

export function refStem(stem: RefPeriod, periods: RefPeriod[], today: string) {
  const stemUsed = refCount(stem, periods, today).unemployed;
  const opt = refPairedOpt(stem, periods);
  const before = opt ? refCount(opt, periods, today).unemployed : stem.priorUnemploymentDays;
  return { stemUsed, before, total: before === null ? null : before + stemUsed };
}

// --- CPT and pre-completion OPT ---------------------------------------------------

export function refFullTimeCptDays(periods: RefPeriod[], today: string): number {
  const days = new Set<number>();
  for (const p of periods) {
    if (p.type !== "cpt" || p.workSchedule !== "full_time" || p.startDate > today) continue;
    const last = p.endDate !== null && p.endDate < today ? p.endDate : today;
    for (const day of eachDay(p.startDate, last)) days.add(day);
  }
  return days.size;
}

export function refPreCompletion(periods: RefPeriod[], today: string): { usedTenths: number; leftTenths: number; daysLeft: number } | null {
  const pres = periods.filter((p) => p.type === "pre_completion_opt");
  if (pres.length === 0) return null;
  const weight = new Map<number, number>(); // 2 = full-time, 1 = part-time
  for (const p of pres) {
    if (p.workSchedule === null) continue;
    const end = p.endDate ?? today;
    if (end < p.startDate) continue;
    for (const day of eachDay(p.startDate, end)) weight.set(day, Math.max(weight.get(day) ?? 0, p.workSchedule === "full_time" ? 2 : 1));
  }
  const halfDays = [...weight.values()].reduce((a, b) => a + b, 0);
  const usedMonths = (halfDays / 2) * (12 / 365);
  const usedTenths = Math.round(usedMonths * 10);
  return { usedTenths, leftTenths: Math.max(0, 120 - usedTenths), daysLeft: Math.max(0, Math.floor(365 - halfDays / 2)) };
}
