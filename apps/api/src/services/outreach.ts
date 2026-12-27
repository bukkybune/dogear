// Outreach: people contacted about jobs. Every read and write is filtered by
// the caller (people by user_id; links through both the application and the
// person, in the same statement). Names, roles, links and notes are never
// logged (errors are logged by shape only).
import { and, asc, count, eq, inArray, sql } from "drizzle-orm";
import type { z } from "zod";
import {
  MAX_PEOPLE_PER_APPLICATION,
  MAX_PEOPLE_PER_USER,
  type OutreachPerson,
  type createPersonSchema,
  type updatePersonSchema,
} from "@dogear/shared";
import type { Db } from "../db/client";
import { applications, outreachLinks, outreachPeople, outreachTouches, profiles } from "../db/schema";
import { ApiError, notFound } from "../errors";

type CreateInput = z.output<typeof createPersonSchema>;
type UpdateInput = z.output<typeof updatePersonSchema>;
// A transaction handle has the same query API as Db for what we use here.
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

const personColumns = {
  id: outreachPeople.id,
  name: outreachPeople.name,
  role: outreachPeople.role,
  profileUrl: outreachPeople.profileUrl,
  note: outreachPeople.note,
  status: outreachPeople.status,
  followUpOn: outreachPeople.followUpOn,
  followUpSuggested: outreachPeople.followUpSuggested,
  createdAt: outreachPeople.createdAt,
  updatedAt: outreachPeople.updatedAt,
};

// How many jobs a person is linked to. Table names written out, like the
// other correlated subqueries (applications.ts explains why).
const jobCount = sql<number>`(
  select count(*)::int from "outreach_links" as "jobs" where "jobs"."person_id" = "outreach_people"."id"
)`.mapWith(Number);

const notFoundPerson = () => notFound("Person not found.");

// People writes take this lock first, so one user's adds, removals and job
// deletions run one after the other: the caps cannot be raced, and a person
// cannot be deleted while being linked.
async function lockProfile(tx: Tx, userId: string) {
  const [row] = await tx.select({ id: profiles.id }).from(profiles).where(eq(profiles.id, userId)).for("update");
  if (!row) throw notFound(); // the auth hook creates the profile first: a safety net
}

type PersonRow = Omit<OutreachPerson, "touches" | "createdAt" | "updatedAt"> & { createdAt: Date; updatedAt: Date };

// Adds each person's touches (oldest first) to the rows.
async function withTouches(db: Db | Tx, rows: PersonRow[]): Promise<OutreachPerson[]> {
  const ids = rows.map((r) => r.id);
  const touches = ids.length
    ? await db
        .select({
          id: outreachTouches.id,
          personId: outreachTouches.personId,
          kind: outreachTouches.kind,
          occurredOn: outreachTouches.occurredOn,
          replied: outreachTouches.replied,
          note: outreachTouches.note,
          createdAt: outreachTouches.createdAt,
        })
        .from(outreachTouches)
        .where(inArray(outreachTouches.personId, ids))
        .orderBy(asc(outreachTouches.occurredOn), asc(outreachTouches.createdAt), asc(outreachTouches.id))
    : [];
  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    touches: touches
      .filter((t) => t.personId === row.id)
      .map(({ personId: _omit, createdAt, ...t }) => ({ ...t, createdAt: createdAt.toISOString() })),
  }));
}

// For GET /applications/:id: the job's people, first added first. Ownership
// of the application is checked by the caller.
export async function listPeople(db: Db | Tx, applicationId: string): Promise<OutreachPerson[]> {
  const rows = await db
    .select({ ...personColumns, jobCount })
    .from(outreachLinks)
    .innerJoin(outreachPeople, eq(outreachPeople.id, outreachLinks.personId))
    .where(eq(outreachLinks.applicationId, applicationId))
    .orderBy(asc(outreachLinks.createdAt), asc(outreachPeople.id));
  return withTouches(db, rows);
}

async function findPerson(db: Db | Tx, userId: string, personId: string): Promise<OutreachPerson | null> {
  const rows = await db
    .select({ ...personColumns, jobCount })
    .from(outreachPeople)
    .where(and(eq(outreachPeople.id, personId), eq(outreachPeople.userId, userId)));
  const [person] = await withTouches(db, rows);
  return person ?? null;
}

const tooMany = (message: string) => new ApiError(409, "too_many_people", message);

export async function createPerson(db: Db, userId: string, applicationId: string, input: CreateInput): Promise<OutreachPerson> {
  return db.transaction(async (tx) => {
    await lockProfile(tx, userId);
    const [owned] = await tx
      .select({ id: applications.id })
      .from(applications)
      .where(and(eq(applications.id, applicationId), eq(applications.userId, userId)));
    if (!owned) throw notFound("Application not found.");

    const [onJob] = await tx.select({ n: count() }).from(outreachLinks).where(eq(outreachLinks.applicationId, applicationId));
    if ((onJob?.n ?? 0) >= MAX_PEOPLE_PER_APPLICATION) {
      throw tooMany(`A job can have at most ${MAX_PEOPLE_PER_APPLICATION} people.`);
    }
    const [mine] = await tx.select({ n: count() }).from(outreachPeople).where(eq(outreachPeople.userId, userId));
    if ((mine?.n ?? 0) >= MAX_PEOPLE_PER_USER) {
      throw tooMany(`You can keep at most ${MAX_PEOPLE_PER_USER} people. Remove someone you no longer need first.`);
    }

    const [person] = await tx
      .insert(outreachPeople)
      .values({
        userId,
        name: input.name,
        role: input.role || null,
        profileUrl: input.profileUrl || null,
        note: input.note || null,
        status: input.status,
      })
      .returning({ id: outreachPeople.id });
    if (!person) throw new Error("Insert returned no row");
    await tx.insert(outreachLinks).values({ applicationId, personId: person.id });
    const created = await findPerson(tx, userId, person.id);
    if (!created) throw new Error("Created person not found");
    return created;
  });
}

export async function updatePerson(db: Db, userId: string, personId: string, input: UpdateInput): Promise<OutreachPerson> {
  // A reply or a close-out ends the follow-up.
  const endsFollowUp = input.status === "replied" || input.status === "no_reply";
  const changes = {
    ...(input.name !== undefined && { name: input.name }),
    ...(input.role !== undefined && { role: input.role || null }),
    ...(input.profileUrl !== undefined && { profileUrl: input.profileUrl || null }),
    ...(input.note !== undefined && { note: input.note || null }),
    ...(input.status !== undefined && { status: input.status }),
    ...(endsFollowUp && { followUpOn: null, followUpSuggested: false }),
  };
  // updated_at is refreshed by the schema's $onUpdate.
  const updated = await db
    .update(outreachPeople)
    .set(changes)
    .where(and(eq(outreachPeople.id, personId), eq(outreachPeople.userId, userId)))
    .returning({ id: outreachPeople.id });
  if (updated.length === 0) throw notFoundPerson();
  const person = await findPerson(db, userId, personId);
  if (!person) throw notFoundPerson();
  return person;
}

// Deletes those of the given people that the user owns and that no job uses
// any more; their touches go by cascade. Runs inside the caller's transaction.
async function deleteUnlinkedPeople(tx: Tx, userId: string, personIds: string[]) {
  if (personIds.length === 0) return;
  await tx
    .delete(outreachPeople)
    .where(
      and(
        eq(outreachPeople.userId, userId),
        inArray(outreachPeople.id, personIds),
        sql`not exists (select 1 from "outreach_links" as "still" where "still"."person_id" = "outreach_people"."id")`,
      ),
    );
}

// Remove a person from a job. If no other job uses them, they and their
// history are deleted.
export async function removePersonFromJob(db: Db, userId: string, applicationId: string, personId: string) {
  await db.transaction(async (tx) => {
    await lockProfile(tx, userId);
    const removed = await tx
      .delete(outreachLinks)
      .where(
        and(
          eq(outreachLinks.applicationId, applicationId),
          eq(outreachLinks.personId, personId),
          sql`exists (select 1 from ${applications} where ${applications.id} = ${applicationId} and ${applications.userId} = ${userId})`,
          sql`exists (select 1 from ${outreachPeople} where ${outreachPeople.id} = ${personId} and ${outreachPeople.userId} = ${userId})`,
        ),
      )
      .returning({ personId: outreachLinks.personId });
    if (removed.length === 0) throw notFoundPerson();
    await deleteUnlinkedPeople(tx, userId, [personId]);
  });
}

// Deleting a job: its links go by cascade; then, in the same transaction, the
// people it leaves with no job. Returns false when there is no such job.
export async function deleteApplicationWithPeople(db: Db, userId: string, applicationId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    await lockProfile(tx, userId);
    const linked = await tx
      .select({ personId: outreachLinks.personId })
      .from(outreachLinks)
      .innerJoin(applications, eq(applications.id, outreachLinks.applicationId))
      .where(and(eq(outreachLinks.applicationId, applicationId), eq(applications.userId, userId)));
    const deleted = await tx
      .delete(applications)
      .where(and(eq(applications.id, applicationId), eq(applications.userId, userId)))
      .returning({ id: applications.id });
    if (deleted.length === 0) return false;
    await deleteUnlinkedPeople(
      tx,
      userId,
      linked.map((l) => l.personId),
    );
    return true;
  });
}
