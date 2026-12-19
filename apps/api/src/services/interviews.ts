import { and, asc, count, eq, sql } from "drizzle-orm";
import type { z } from "zod";
import {
  MAX_INTERVIEWS_PER_APPLICATION,
  type createInterviewSchema,
  type updateInterviewSchema,
} from "@dogear/shared";
import type { Db } from "../db/client";
import { applications, interviews } from "../db/schema";
import { ApiError, notFound } from "../errors";

type CreateInput = z.output<typeof createInterviewSchema>;
type UpdateInput = z.output<typeof updateInterviewSchema>;
// A transaction handle has the same query API as Db for what we use here.
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export const interviewColumns = {
  id: interviews.id,
  scheduledAt: interviews.scheduledAt,
  type: interviews.type,
  durationMinutes: interviews.durationMinutes,
  linkOrLocation: interviews.linkOrLocation,
  notes: interviews.notes,
  createdAt: interviews.createdAt,
  updatedAt: interviews.updatedAt,
};

const notFoundInterview = () => notFound("Interview not found.");

// Insert one interview. Used by POST .../interviews and by POST /applications
// (with nextInterview), always inside a transaction.
export async function insertInterview(tx: Tx, applicationId: string, input: CreateInput) {
  const [row] = await tx
    .insert(interviews)
    .values({
      applicationId,
      scheduledAt: new Date(input.scheduledAt),
      type: input.type,
      durationMinutes: input.durationMinutes ?? null,
      linkOrLocation: input.linkOrLocation || null,
      notes: input.notes || null,
    })
    .returning(interviewColumns);
  if (!row) throw new Error("Insert returned no row");
  return row;
}

export async function createInterview(db: Db, userId: string, applicationId: string, input: CreateInput) {
  return db.transaction(async (tx) => {
    // Lock the user's application row: proves ownership, and makes two
    // concurrent adds wait for each other, so the count below cannot be raced
    // past the cap.
    const [owned] = await tx
      .select({ id: applications.id })
      .from(applications)
      .where(and(eq(applications.id, applicationId), eq(applications.userId, userId)))
      .for("update");
    if (!owned) throw notFound("Application not found.");

    const [existing] = await tx
      .select({ n: count() })
      .from(interviews)
      .where(eq(interviews.applicationId, applicationId));
    if ((existing?.n ?? 0) >= MAX_INTERVIEWS_PER_APPLICATION) {
      throw new ApiError(
        409,
        "too_many_interviews",
        `An application can have at most ${MAX_INTERVIEWS_PER_APPLICATION} interviews.`,
      );
    }

    return insertInterview(tx, applicationId, input);
  });
}

// Matches only when the interview belongs to this application AND the
// application belongs to this user, in the same statement as the write.
const ownedInterview = (userId: string, applicationId: string, interviewId: string) =>
  and(
    eq(interviews.id, interviewId),
    eq(interviews.applicationId, applicationId),
    sql`exists (select 1 from ${applications} where ${applications.id} = ${applicationId} and ${applications.userId} = ${userId})`,
  );

export async function updateInterview(
  db: Db,
  userId: string,
  applicationId: string,
  interviewId: string,
  input: UpdateInput,
) {
  const changes = {
    ...(input.scheduledAt !== undefined && { scheduledAt: new Date(input.scheduledAt) }),
    ...(input.type !== undefined && { type: input.type }),
    ...(input.durationMinutes !== undefined && { durationMinutes: input.durationMinutes }),
    ...(input.linkOrLocation !== undefined && { linkOrLocation: input.linkOrLocation || null }),
    ...(input.notes !== undefined && { notes: input.notes || null }),
  };
  // updated_at is refreshed by the schema's $onUpdate.
  const [row] = await db
    .update(interviews)
    .set(changes)
    .where(ownedInterview(userId, applicationId, interviewId))
    .returning(interviewColumns);
  if (!row) throw notFoundInterview();
  return row;
}

export async function deleteInterview(db: Db, userId: string, applicationId: string, interviewId: string) {
  const deleted = await db
    .delete(interviews)
    .where(ownedInterview(userId, applicationId, interviewId))
    .returning({ id: interviews.id });
  if (deleted.length === 0) throw notFoundInterview();
}

// For GET /applications/:id. Ownership of the application is checked by the caller.
export function listInterviews(db: Db, applicationId: string) {
  return db
    .select(interviewColumns)
    .from(interviews)
    .where(eq(interviews.applicationId, applicationId))
    .orderBy(asc(interviews.scheduledAt), asc(interviews.createdAt));
}
