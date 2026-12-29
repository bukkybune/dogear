// Outreach wording that depends on numbers, kept pure so it can be tested.

export const peopleCountLabel = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

// The confirm before removing someone from a job. Plain about what happens:
// someone no other job uses is deleted with their history.
export function removePersonPrompt(name: string, jobCount: number): string {
  const ask = `Remove ${name} from this job?`;
  if (jobCount <= 1) return `${ask} ${name} is not on any other job, so ${name} and their history will be deleted.`;
  const others = jobCount - 1;
  return `${ask} ${name} stays on your ${others === 1 ? "other job" : `${others} other jobs`}.`;
}

// "Not now" on the drawer's thank-you nudge, remembered per job in this
// browser. Storage can be blocked or hold junk: never throw. (Entries for the
// removed "applied" nudge may remain in storage; they are ignored.)
export type NudgeKind = "thank_you";
const NUDGES_KEY = "dogear.outreach.nudges";

function readDismissed(): Record<string, NudgeKind[]> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(NUDGES_KEY) ?? "{}");
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, NudgeKind[]>) : {};
  } catch {
    return {};
  }
}

export function isNudgeDismissed(jobId: string, kind: NudgeKind): boolean {
  const kinds = readDismissed()[jobId];
  return Array.isArray(kinds) && kinds.includes(kind);
}

export function dismissNudge(jobId: string, kind: NudgeKind): void {
  try {
    const all = readDismissed();
    const kinds = Array.isArray(all[jobId]) ? all[jobId]! : [];
    if (!kinds.includes(kind)) all[jobId] = [...kinds, kind];
    localStorage.setItem(NUDGES_KEY, JSON.stringify(all));
  } catch {
    // Storage blocked: the nudge just comes back next time.
  }
}
