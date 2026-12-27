import { and, asc, eq, lte, sql } from "drizzle-orm";
import type { ActivityResponse } from "@dogear/shared";
import type { Db } from "../db/client";
import { applications, interviews, statusEvents } from "../db/schema";

// Home's Activity chart: timestamps only, the caller's only. Every query
// filters by the user id from the token (through the application for
// events and interviews). The client buckets them in its own days.
export async function getActivity(db: Db, userId: string): Promise<ActivityResponse> {
  const [jobRows, eventRows, interviewRows] = await Promise.all([
    db
      .select({ id: applications.id, createdAt: applications.createdAt })
      .from(applications)
      .where(eq(applications.userId, userId))
      .orderBy(asc(applications.createdAt), asc(applications.id)),
    db
      .select({ applicationId: statusEvents.applicationId, status: statusEvents.status, occurredAt: statusEvents.occurredAt })
      .from(statusEvents)
      .innerJoin(applications, eq(applications.id, statusEvents.applicationId))
      .where(eq(applications.userId, userId)),
    db
      .select({ scheduledAt: interviews.scheduledAt })
      .from(interviews)
      .innerJoin(applications, eq(applications.id, interviews.applicationId))
      // Interviews that have happened (up to now), never future ones.
      .where(and(eq(applications.userId, userId), lte(interviews.scheduledAt, sql`now()`)))
      .orderBy(asc(interviews.scheduledAt)),
  ]);

  const byJob = new Map<string, { first: Date | null; applied: Date[] }>();
  for (const e of eventRows) {
    const entry = byJob.get(e.applicationId) ?? { first: null, applied: [] };
    if (entry.first === null || e.occurredAt < entry.first) entry.first = e.occurredAt;
    if (e.status === "applied") entry.applied.push(e.occurredAt);
    byJob.set(e.applicationId, entry);
  }

  return {
    // No ids or anything else about a job: three kinds of timestamps.
    jobs: jobRows.map((job) => {
      const entry = byJob.get(job.id);
      return {
        createdAt: job.createdAt.toISOString(),
        // Every job has a first event (created in the same transaction).
        firstEventAt: (entry?.first ?? job.createdAt).toISOString(),
        appliedAt: (entry?.applied ?? []).sort((a, b) => a.getTime() - b.getTime()).map((at) => at.toISOString()),
      };
    }),
    interviews: interviewRows.map((row) => row.scheduledAt.toISOString()),
  };
}
