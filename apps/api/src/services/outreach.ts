// Outreach: people contacted about jobs. Every read and write is filtered by
// the caller (people by user_id; links through both the application and the
// person, in the same statement). Names, roles, links and notes are never
// logged (errors are logged by shape only).
import { and, asc, count, eq, inArray, sql } from "drizzle-orm";
import type { z } from "zod";
import {
  MAX_PEOPLE_PER_APPLICATION,
  MAX_PEOPLE_PER_USER,
  MAX_TOUCHES_PER_PERSON,
  companiesMatch,
  touchOutcome,
  type KnownPerson,
  type OutreachPerson,
  type createPersonSchema,
  type createTouchSchema,
  type updatePersonSchema,
  type updateTouchSchema,
} from "@dogear/shared";
import type { Db } from "../db/client";
import { applications, outreachLinks, outreachPeople, outreachTouches, profiles } from "../db/schema";
import { ApiError, notFound } from "../errors";

type CreateInput = z.output<typeof createPersonSchema>;
type UpdateInput = z.output<typeof updatePersonSchema>;
type CreateTouchInput = z.output<typeof createTouchSchema>;
type UpdateTouchInput = z.output<typeof updateTouchSchema>;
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
    // A date set here is set by hand: no longer "suggested".
    ...(input.followUpOn !== undefined && { followUpOn: input.followUpOn, followUpSuggested: false }),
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

// --- Touches ------------------------------------------------------------------

// Log a touch, in one transaction: lock the person (proves ownership, and
// makes concurrent adds wait, so the cap cannot be raced), insert the touch,
// then set the status and follow-up date by the shared rules (touchOutcome).
// If any step fails, nothing is kept.
export async function createTouch(db: Db, userId: string, personId: string, input: CreateTouchInput): Promise<OutreachPerson> {
  return db.transaction(async (tx) => {
    const [person] = await tx
      .select({ status: outreachPeople.status, followUpOn: outreachPeople.followUpOn, followUpSuggested: outreachPeople.followUpSuggested })
      .from(outreachPeople)
      .where(and(eq(outreachPeople.id, personId), eq(outreachPeople.userId, userId)))
      .for("update");
    if (!person) throw notFoundPerson();

    const [existing] = await tx.select({ n: count() }).from(outreachTouches).where(eq(outreachTouches.personId, personId));
    if ((existing?.n ?? 0) >= MAX_TOUCHES_PER_PERSON) {
      throw new ApiError(409, "too_many_touches", `A person can have at most ${MAX_TOUCHES_PER_PERSON} entries in their history.`);
    }

    await tx.insert(outreachTouches).values({
      personId,
      kind: input.kind,
      occurredOn: input.occurredOn,
      replied: input.replied,
      note: input.note || null,
    });
    const outcome = touchOutcome(person, {
      occurredOn: input.occurredOn,
      replied: input.replied,
      ...(input.followUpOn !== undefined && { followUpOn: input.followUpOn }),
    });
    await tx.update(outreachPeople).set(outcome).where(eq(outreachPeople.id, personId));

    const updated = await findPerson(tx, userId, personId);
    if (!updated) throw notFoundPerson();
    return updated;
  });
}

// Matches only a touch of this person when the person belongs to the user,
// in the same statement as the write.
const ownedTouch = (userId: string, personId: string, touchId: string) =>
  and(
    eq(outreachTouches.id, touchId),
    eq(outreachTouches.personId, personId),
    sql`exists (select 1 from ${outreachPeople} where ${outreachPeople.id} = ${personId} and ${outreachPeople.userId} = ${userId})`,
  );

const notFoundTouch = () => notFound("Entry not found.");

// Edits change the touch only, never the person's status or follow-up date.
export async function updateTouch(db: Db, userId: string, personId: string, touchId: string, input: UpdateTouchInput): Promise<OutreachPerson> {
  const changes = {
    ...(input.kind !== undefined && { kind: input.kind }),
    ...(input.occurredOn !== undefined && { occurredOn: input.occurredOn }),
    ...(input.replied !== undefined && { replied: input.replied }),
    ...(input.note !== undefined && { note: input.note || null }),
  };
  const updated = await db.update(outreachTouches).set(changes).where(ownedTouch(userId, personId, touchId)).returning({ id: outreachTouches.id });
  if (updated.length === 0) throw notFoundTouch();
  const person = await findPerson(db, userId, personId);
  if (!person) throw notFoundTouch();
  return person;
}

export async function deleteTouch(db: Db, userId: string, personId: string, touchId: string) {
  const deleted = await db.delete(outreachTouches).where(ownedTouch(userId, personId, touchId)).returning({ id: outreachTouches.id });
  if (deleted.length === 0) throw notFoundTouch();
}

// --- Calendar -----------------------------------------------------------------

// People's follow-up dates in a range, ONE per person (Point A, approved
// 2026-12-26): each names the job the person was most recently linked to
// (latest link created_at, then the higher job id), so someone on two jobs
// shows once. DISTINCT ON keeps the first row per person in that order.
export async function personFollowUpsInRange(db: Db, userId: string, from: string, to: string) {
  const rows = await db.execute<{
    person_id: string;
    name: string;
    status: OutreachPerson["status"];
    follow_up_on: string;
    application_id: string;
    company: string;
    role_title: string;
  }>(sql`
    select distinct on ("p"."id")
      "p"."id" as "person_id", "p"."name", "p"."status", "p"."follow_up_on"::text as "follow_up_on",
      "l"."application_id", "a"."company", "a"."role_title"
    from "outreach_people" as "p"
    join "outreach_links" as "l" on "l"."person_id" = "p"."id"
    join "applications" as "a" on "a"."id" = "l"."application_id"
    where "p"."user_id" = ${userId}
      and "a"."user_id" = ${userId}
      and "p"."follow_up_on" between ${from} and ${to}
    order by "p"."id", "l"."created_at" desc, "l"."application_id" desc
  `);
  return [...rows]
    .map((r) => ({
      personId: r.person_id,
      name: r.name,
      status: r.status,
      followUpOn: r.follow_up_on,
      applicationId: r.application_id,
      company: r.company,
      roleTitle: r.role_title,
    }))
    .sort((a, b) => (a.followUpOn < b.followUpOn ? -1 : a.followUpOn > b.followUpOn ? 1 : a.name < b.name ? -1 : a.name > b.name ? 1 : a.personId < b.personId ? -1 : 1));
}

// --- Someone already added (slice 3b) --------------------------------------------

// Link one of the caller's people to another of their jobs. Same lock as
// adding a person, so the per-job cap cannot be raced. No new person, so the
// per-user cap is unaffected.
export async function linkPerson(db: Db, userId: string, applicationId: string, personId: string): Promise<OutreachPerson> {
  return db.transaction(async (tx) => {
    await lockProfile(tx, userId);
    const [owned] = await tx
      .select({ id: applications.id })
      .from(applications)
      .where(and(eq(applications.id, applicationId), eq(applications.userId, userId)));
    if (!owned) throw notFound("Application not found.");
    const [person] = await tx
      .select({ id: outreachPeople.id, name: outreachPeople.name })
      .from(outreachPeople)
      .where(and(eq(outreachPeople.id, personId), eq(outreachPeople.userId, userId)));
    if (!person) throw notFoundPerson();

    const [already] = await tx
      .select({ personId: outreachLinks.personId })
      .from(outreachLinks)
      .where(and(eq(outreachLinks.applicationId, applicationId), eq(outreachLinks.personId, personId)));
    if (already) throw new ApiError(409, "already_on_job", `${person.name} is already on this job.`);

    const [onJob] = await tx.select({ n: count() }).from(outreachLinks).where(eq(outreachLinks.applicationId, applicationId));
    if ((onJob?.n ?? 0) >= MAX_PEOPLE_PER_APPLICATION) throw tooMany(`A job can have at most ${MAX_PEOPLE_PER_APPLICATION} people.`);

    await tx.insert(outreachLinks).values({ applicationId, personId });
    const linked = await findPerson(tx, userId, personId);
    if (!linked) throw notFoundPerson();
    return linked;
  });
}

// GET /people: the caller's people with the companies of their jobs; those
// at `company` (same company after normalizing, as the extension matches it)
// first, then by name. At most 500 rows (the per-user cap).
export async function listKnownPeople(db: Db, userId: string, company?: string): Promise<KnownPerson[]> {
  const rows = await db.execute<{ id: string; name: string; role: string | null; companies: string[] | null }>(sql`
    select "p"."id", "p"."name", "p"."role",
      array_remove(array_agg(distinct "a"."company"), null) as "companies"
    from "outreach_people" as "p"
    left join "outreach_links" as "l" on "l"."person_id" = "p"."id"
    left join "applications" as "a" on "a"."id" = "l"."application_id" and "a"."user_id" = ${userId}
    where "p"."user_id" = ${userId}
    group by "p"."id"
  `);
  const people = [...rows].map((r) => {
    const companies = [...(r.companies ?? [])].sort();
    return { id: r.id, name: r.name, role: r.role, companies, atCompany: !!company && companies.some((c) => companiesMatch(c, company)) };
  });
  return people.sort((a, b) => Number(b.atCompany) - Number(a.atCompany) || a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1));
}
