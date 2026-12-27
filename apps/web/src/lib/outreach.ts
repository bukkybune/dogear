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
