// The two Outreach nudges in the job drawer (slice 3b). Pure: the caller
// passes "now" and how to turn an instant into the user's calendar day.
import type { ApplicationStatus } from "../applications";
import type { TouchKind } from "../outreach";

export type NudgeJob = {
  currentStatus: ApplicationStatus;
  people: { touches: { kind: TouchKind; occurredOn: string }[] }[];
  interviews: { scheduledAt: string }[];
  timeline: { status: ApplicationStatus; occurredAt: string }[];
};

// "You applied to this job. Reach out to someone on the team?"
export function appliedNudge(job: Pick<NudgeJob, "currentStatus" | "people">): boolean {
  return job.currentStatus === "applied" && job.people.length === 0;
}

// A thank-you after an interview: at Interview, with at least one person,
// and no message or email on or after the reference day. The reference day
// is the latest interview that has already happened; if none has, the day
// the job (most recently) moved to Interview.
export function thankYouNudge(job: NudgeJob, now: Date, toDay: (iso: string) => string): boolean {
  if (job.currentStatus !== "interview" || job.people.length === 0) return false;
  const past = job.interviews.map((i) => i.scheduledAt).filter((at) => Date.parse(at) <= now.getTime());
  const latestInterview = past.sort().at(-1);
  const movedToInterview = job.timeline
    .filter((e) => e.status === "interview")
    .map((e) => e.occurredAt)
    .sort()
    .at(-1);
  const since = latestInterview ?? movedToInterview;
  if (!since) return true;
  const sinceDay = toDay(since);
  const thanked = job.people.some((p) => p.touches.some((t) => (t.kind === "message" || t.kind === "email") && t.occurredOn >= sinceDay));
  return !thanked;
}
