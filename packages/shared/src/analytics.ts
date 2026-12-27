// The Analytics page: GET /analytics/summary (counts only) and the pure
// helpers that lay the counts out (stage bar widths, percentages, donut
// slices). Tested with numbers written out.
import { z } from "zod";
import type { ApplicationStatus, FitAnswer } from "./applications";

// No query: the user comes only from the token; any key (a userId, say) is refused.
export const analyticsQuerySchema = z.strictObject({});

// Counts only: no ids, titles or anything else about a job.
// - byStatus: jobs by current status.
// - everApplied: jobs with an applied event, or currently Applied, Screen,
//   Interview or Offer.
// - reachedScreenOrLater: jobs with a Screen, Interview or Offer event, or
//   currently one of those (closed jobs that had them count).
// - reachedInterviewOrLater: jobs that ever applied and have an Interview or
//   Offer event, or are currently Interview or Offer.
// - people, touches: Outreach people and their logged touches.
// - appliedWithPerson: jobs that ever applied and have a linked person.
export type AnalyticsSummary = {
  byStatus: Record<ApplicationStatus, number>;
  everApplied: number;
  reachedScreenOrLater: number;
  reachedInterviewOrLater: number;
  people: number;
  touches: number;
  appliedWithPerson: number;
  optFit: Record<FitAnswer, number>;
  sponsorship: Record<FitAnswer, number>;
};

export const STAGE_ORDER = ["saved", "applied", "screen", "interview", "offer", "closed"] as const satisfies readonly ApplicationStatus[];

// One row per stage, in order; width = count / the largest count (0 if none).
export function stageBars(byStatus: Record<ApplicationStatus, number>): { status: ApplicationStatus; count: number; width: number }[] {
  const max = Math.max(0, ...STAGE_ORDER.map((s) => byStatus[s] ?? 0));
  return STAGE_ORDER.map((status) => {
    const count = byStatus[status] ?? 0;
    return { status, count, width: max === 0 ? 0 : count / max };
  });
}

// A whole percent; 0 when the total is 0.
export const percentOf = (part: number, total: number) => (total === 0 ? 0 : Math.round((part / total) * 100));

// A donut's slices: zero values left out; each slice's start and share of the whole (0 to 1).
export function donutSlices<K extends string>(values: readonly { key: K; value: number }[]): { key: K; value: number; start: number; share: number }[] {
  const total = values.reduce((sum, v) => sum + Math.max(0, v.value), 0);
  if (total === 0) return [];
  let start = 0;
  return values
    .filter((v) => v.value > 0)
    .map((v) => {
      const share = v.value / total;
      const slice = { key: v.key, value: v.value, start, share };
      start += share;
      return slice;
    });
}
// "50%": a whole percent for text, always beside its count. Never NaN or
// Infinity: a zero, negative or broken total (or part) reads "0%".
export function percentText(part: number, total: number): string {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0 || part <= 0) return "0%";
  return `${Math.round((part / total) * 100)}%`;
}
