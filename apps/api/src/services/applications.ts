import { and, asc, count, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { cleanJobUrl, findJobMatch, JOB_EXTRA_URLS_MAX, tidyJobUrl } from "@dogear/shared";
import type {
  CloseReason,
  InterviewType,
  createApplicationSchema,
  applicationMatchSchema,
  listApplicationsQuerySchema,
  updateApplicationSchema,
  updateStatusSchema,
  UpdateEventInput,
} from "@dogear/shared";
import type { Db } from "../db/client";
import { applications, statusEvents } from "../db/schema";
import { ApiError, notFound } from "../errors";
import { insertInterview, listInterviews } from "./interviews";
import { deleteApplicationWithPeople, listPeople } from "./outreach";

// Data access for applications. Every function takes the user id from the
// verified token and filters by it; none accepts a user id from input.
// `db` is a parameter so tests can pass a wrapped one (e.g. to force a
// failure halfway through a transaction).

// `via` is optional here (the schema defaults it): server code and tests that
// call these directly mean "manual" when they leave it out.
type WithOptionalVia<T> = Omit<T, "via"> & { via?: "manual" | "extension" };
type CreateInput = WithOptionalVia<z.output<typeof createApplicationSchema>>;
type ListQuery = z.output<typeof listApplicationsQuerySchema>;
type UpdateStatusInput = WithOptionalVia<z.output<typeof updateStatusSchema>>;
type UpdateFieldsInput = z.output<typeof updateApplicationSchema>;
type MatchInput = z.output<typeof applicationMatchSchema>;

// Derived closedReason: while the application is closed, the most recent
// close reason recorded since it was last open. Uses the same order as the
// current status: the order entries were RECORDED (created_at, then
// occurred_at, then id), not their dates. A closed entry counts only if no
// non-closed entry was recorded after it, so reopening clears the reason,
// closing again later does not bring an old one back, and a note-only
// closed entry keeps it.
//
// Written as plain SQL with every table named, so the columns cannot render
// unqualified (the bare "id" trap from lastActivityAt). Works in SELECT and
// in INSERT/UPDATE ... RETURNING, where "applications" is the written row.
const closedReason = sql<CloseReason | null>`(
  case when "applications"."current_status" = 'closed' then (
    select "reason"."close_reason" from "status_events" as "reason"
    where "reason"."application_id" = "applications"."id"
      and "reason"."close_reason" is not null
      and not exists (
        select 1 from "status_events" as "later"
        where "later"."application_id" = "reason"."application_id"
          and "later"."status" <> 'closed'
          and ("later"."created_at", "later"."occurred_at", "later"."id")
            > ("reason"."created_at", "reason"."occurred_at", "reason"."id")
      )
    order by "reason"."created_at" desc, "reason"."occurred_at" desc, "reason"."id" desc
    limit 1
  ) end
)`;

// The columns we return. user_id is left out: the client already knows who it is.
const applicationColumns = {
  id: applications.id,
  company: applications.company,
  roleTitle: applications.roleTitle,
  jobUrl: applications.jobUrl,
  source: applications.source,
  currentStatus: applications.currentStatus,
  closedReason,
  nextFollowUpOn: applications.nextFollowUpOn,
  closesOn: applications.closesOn,
  optFit: applications.optFit,
  sponsorship: applications.sponsorship,
  workAuthNote: applications.workAuthNote,
  linkedinCompanyUrl: applications.linkedinCompanyUrl,
  notes: applications.notes,
  createdAt: applications.createdAt,
  updatedAt: applications.updatedAt,
};

// Creating an application always writes its first status event in the same
// transaction (CLAUDE.md). If either insert fails, neither is kept.
export async function createApplication(db: Db, userId: string, input: CreateInput) {
  return db.transaction(async (tx) => {
    const [application] = await tx
      .insert(applications)
      .values({
        userId,
        company: input.company,
        roleTitle: input.roleTitle,
        jobUrl: input.jobUrl ?? null,
        source: input.source ?? null,
        currentStatus: input.status,
        nextFollowUpOn: input.nextFollowUpOn ?? null,
        notes: input.notes || null,
        closesOn: input.closesOn ?? null,
        // Omitted → the column default, unknown.
        ...(input.optFit && { optFit: input.optFit }),
        ...(input.sponsorship && { sponsorship: input.sponsorship }),
        workAuthNote: input.workAuthNote ?? null,
        linkedinCompanyUrl: input.linkedinCompanyUrl ?? null,
      })
      .returning(applicationColumns);
    if (!application) throw new Error("Insert returned no row");

    await tx.insert(statusEvents).values({
      applicationId: application.id,
      status: input.status,
      // Omitted → the column default, now().
      ...(input.occurredAt && { occurredAt: new Date(input.occurredAt) }),
      via: input.via ?? "manual",
    });

    // Optional first interview (Screen or Interview only; the schema checks).
    // Same transaction: if it fails, the application is not kept either.
    if (input.nextInterview) await insertInterview(tx, application.id, input.nextInterview);

    return application;
  });
}

// The latest event time for each application, as a correlated subquery. It
// runs once per returned row and is answered from the
// (application_id, occurred_at) index, so it never scans other users' events.
//
// Table names are written out on purpose. In a single-table SELECT list,
// Drizzle renders columns without their table ("id"), and inside this
// subquery a bare "id" would mean status_events.id, not applications.id:
// the subquery would silently return NULL. Explicit identifiers compile the
// same in SELECT and ORDER BY.
const se = sql.identifier("status_events");
const app = sql.identifier("applications");
const lastActivityAt = sql<Date>`(
  select max(${se}.${sql.identifier("occurred_at")}) from ${se}
  where ${se}.${sql.identifier("application_id")} = ${app}.${sql.identifier("id")}
)`.mapWith(statusEvents.occurredAt);

// The earliest interview that has not happened yet, as { scheduledAt, type },
// or null. Same plain-SQL, every-table-named approach as closedReason.
// Answered from the (application_id, scheduled_at) index.
type NextInterviewRow = { scheduledAt: string; type: InterviewType } | null;
const nextInterview = sql<NextInterviewRow>`(
  select json_build_object('scheduledAt', "upcoming"."scheduled_at", 'type', "upcoming"."type")
  from "interviews" as "upcoming"
  where "upcoming"."application_id" = "applications"."id"
    and "upcoming"."scheduled_at" > now()
  order by "upcoming"."scheduled_at" asc
  limit 1
)`.mapWith((value: NextInterviewRow) =>
  // json_build_object renders timestamps as "2027-01-08T19:00:00+00:00";
  // normalize to the same ISO format as every other timestamp we return.
  value ? { scheduledAt: new Date(value.scheduledAt).toISOString(), type: value.type } : null,
);

// --- Paging ------------------------------------------------------------------
// Pages are in creation order, newest first: (created_at desc, id desc). That
// order never changes, so new activity on a job between page requests cannot
// move it across the cursor (paging by last activity could skip it). The
// cursor carries created_at as Postgres TEXT: timestamps have microseconds,
// and a JS Date would round them to milliseconds and could skip or repeat
// rows that share a millisecond.

const cursorSchema = z.strictObject({
  c: z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?[+-]\d{2}(:\d{2})?$/),
  i: z.uuid(),
});

function encodeCursor(createdAtText: string, id: string): string {
  return Buffer.from(JSON.stringify({ c: createdAtText, i: id })).toString("base64url");
}

function decodeCursor(cursor: string) {
  try {
    const parsed = cursorSchema.safeParse(JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")));
    if (parsed.success) return parsed.data;
  } catch {
    // fall through
  }
  throw new ApiError(400, "invalid_input", "Some fields are missing or invalid.", [
    { path: "cursor", message: "Not a valid cursor. Start again without one." },
  ]);
}

const createdAtText = sql<string>`${applications.createdAt}::text`;

// How many people (Outreach) are linked to each job, answered from the links
// primary key (application_id first). Table names written out, as above.
const peopleCount = sql<number>`(
  select count(*)::int from "outreach_links" as "linked" where "linked"."application_id" = "applications"."id"
)`.mapWith(Number);

export async function listApplications(db: Db, userId: string, query: ListQuery) {
  const after = query.cursor ? decodeCursor(query.cursor) : null;
  // Fetch one extra row to know whether there is another page.
  const rows = await db
    .select({ ...applicationColumns, lastActivityAt, nextInterview, peopleCount, createdAtText })
    .from(applications)
    .where(
      and(
        eq(applications.userId, userId),
        query.status ? eq(applications.currentStatus, query.status) : undefined,
        after
          ? sql`(${applications.createdAt}, ${applications.id}) < (${after.c}::timestamptz, ${after.i}::uuid)`
          : undefined,
      ),
    )
    .orderBy(desc(applications.createdAt), desc(applications.id))
    .limit(query.limit + 1);

  const page = rows.slice(0, query.limit);
  const hasMore = rows.length > query.limit;
  const last = page.at(-1);
  return {
    // createdAtText is only for the cursor; do not return it.
    applications: page.map(({ createdAtText: _omit, ...item }) => item),
    hasMore,
    nextCursor: hasMore && last ? encodeCursor(last.createdAtText, last.id) : null,
  };
}

export async function findApplication(db: Db, userId: string, id: string) {
  const [row] = await db
    .select(applicationColumns)
    .from(applications)
    .where(and(eq(applications.id, id), eq(applications.userId, userId)));
  return row ?? null;
}

// Edit the allowlisted fields. Only keys present in the input are written;
// updated_at is refreshed by the schema's $onUpdate. Filtering by user id in
// the UPDATE itself means another user's id matches no row → 404.
// Chrome extension: is this page a job the caller already saved? Reads only
// the caller's rows (newest first, so the newest wins a tie on the link) and
// matches in code with the shared rules, so a rule change never leaves stale
// stored keys. A few thousand short rows at most; then the one match is read
// in full.
export async function matchApplication(
  db: Db,
  userId: string,
  input: MatchInput,
) {
  const candidates = await db
    .select({
      id: applications.id,
      company: applications.company,
      roleTitle: applications.roleTitle,
      jobUrl: applications.jobUrl,
      extraUrls: applications.extraUrls,
    })
    .from(applications)
    .where(eq(applications.userId, userId))
    .orderBy(desc(applications.createdAt), desc(applications.id));

  const found = findJobMatch(candidates, input);
  const application = found && (await findApplication(db, userId, found.id));
  return { match: found && application ? { kind: found.kind, application } : null };
}

// Chrome extension: remember another address for a job (an apply form on
// another address or site), so the page is recognized next time. Saved
// tidied; skipped when its canonical key is already the job's link or one of
// its addresses. The row is locked, so two adds at once cannot pass the cap.
export async function addJobUrl(db: Db, userId: string, id: string, rawUrl: string): Promise<{ urls: string[] }> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ jobUrl: applications.jobUrl, extraUrls: applications.extraUrls })
      .from(applications)
      .where(and(eq(applications.id, id), eq(applications.userId, userId)))
      .for("update");
    if (!row) throw notFound("Application not found.");

    const url = tidyJobUrl(rawUrl);
    const key = url && cleanJobUrl(url);
    // The schema already refused anything but http(s); this cannot happen.
    if (!url || !key) throw new ApiError(400, "invalid_input", "Use a link that starts with http:// or https://.");
    const known = [row.jobUrl, ...row.extraUrls].filter((u): u is string => u !== null).map(cleanJobUrl);
    if (known.includes(key)) return { urls: row.extraUrls };
    if (row.extraUrls.length >= JOB_EXTRA_URLS_MAX) {
      throw new ApiError(409, "too_many_urls", `A job keeps at most ${JOB_EXTRA_URLS_MAX} extra addresses.`);
    }
    const urls = [...row.extraUrls, url];
    await tx
      .update(applications)
      .set({ extraUrls: urls })
      .where(and(eq(applications.id, id), eq(applications.userId, userId)));
    return { urls };
  });
}

export async function updateApplication(db: Db, userId: string, id: string, input: UpdateFieldsInput) {
  const changes = {
    ...(input.company !== undefined && { company: input.company }),
    ...(input.roleTitle !== undefined && { roleTitle: input.roleTitle }),
    ...(input.jobUrl !== undefined && { jobUrl: input.jobUrl }),
    ...(input.source !== undefined && { source: input.source }),
    ...(input.nextFollowUpOn !== undefined && { nextFollowUpOn: input.nextFollowUpOn }),
    // An emptied notes box clears the notes.
    ...(input.notes !== undefined && { notes: input.notes || null }),
    ...(input.closesOn !== undefined && { closesOn: input.closesOn }),
    ...(input.optFit !== undefined && { optFit: input.optFit }),
    ...(input.sponsorship !== undefined && { sponsorship: input.sponsorship }),
    ...(input.workAuthNote !== undefined && { workAuthNote: input.workAuthNote }),
    ...(input.linkedinCompanyUrl !== undefined && { linkedinCompanyUrl: input.linkedinCompanyUrl }),
  };
  const [row] = await db
    .update(applications)
    .set(changes)
    .where(and(eq(applications.id, id), eq(applications.userId, userId)))
    .returning(applicationColumns);
  if (!row) throw notFound("Application not found.");
  return row;
}

// Hard delete: the row is really gone, and ON DELETE CASCADE removes its
// status events. Deleting twice, or deleting someone else's, is a 404.
// Hard delete: the timeline, interviews and Outreach links go by cascade, and
// the people it leaves with no job are deleted in the same transaction.
export async function deleteApplication(db: Db, userId: string, id: string) {
  if (!(await deleteApplicationWithPeople(db, userId, id))) throw notFound("Application not found.");
}

const eventColumns = {
  id: statusEvents.id,
  status: statusEvents.status,
  occurredAt: statusEvents.occurredAt,
  note: statusEvents.note,
  via: statusEvents.via,
  closedReason: statusEvents.closeReason,
  createdAt: statusEvents.createdAt,
};

// One application plus its timeline, oldest first. Ownership is checked on
// the application; events are only read for an application the user owns.
export async function getApplicationWithTimeline(db: Db, userId: string, id: string) {
  const application = await findApplication(db, userId, id);
  if (!application) return null;
  const timeline = await db
    .select(eventColumns)
    .from(statusEvents)
    .where(eq(statusEvents.applicationId, id))
    .orderBy(asc(statusEvents.occurredAt), asc(statusEvents.createdAt));
  const interviewList = await listInterviews(db, id);
  const people = await listPeople(db, id);
  return { ...application, timeline, interviews: interviewList, people };
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

// Lock this user's application row, or 404. Every change to the timeline goes
// through here first: it proves ownership (filtered by user id), and a
// concurrent change to the same application waits until this transaction
// finishes, so the recompute below always sees every committed event.
async function lockOwnedApplication(tx: Tx, userId: string, id: string) {
  const [locked] = await tx
    .select({ currentStatus: applications.currentStatus })
    .from(applications)
    .where(and(eq(applications.id, id), eq(applications.userId, userId)))
    .for("update");
  if (!locked) throw notFound("Application not found.");
  return locked;
}

// current_status is always the status of the most recently RECORDED entry
// (created_at; ties, which clock_timestamp() makes practically impossible,
// fall back to occurred_at, then id). occurred_at only orders the timeline
// and feeds last activity, No reply, and charts: backdating an entry, or
// editing its date, never changes the status. A status move always becomes
// current, whatever date it is given. Never set directly; deleting the most
// recently recorded entry reverts to the one recorded before it. The UPDATE
// also refreshes updated_at (the schema's $onUpdate).
async function recomputeCurrentStatus(tx: Tx, userId: string, id: string) {
  const [latest] = await tx
    .select({ status: statusEvents.status })
    .from(statusEvents)
    .where(eq(statusEvents.applicationId, id))
    .orderBy(desc(statusEvents.createdAt), desc(statusEvents.occurredAt), desc(statusEvents.id))
    .limit(1);
  if (!latest) throw new Error("An application has no status events");
  await tx
    .update(applications)
    .set({ currentStatus: latest.status })
    .where(and(eq(applications.id, id), eq(applications.userId, userId)));
}

async function readBack(db: Db, userId: string, id: string) {
  const result = await getApplicationWithTimeline(db, userId, id);
  if (!result) throw notFound("Application not found.");
  return result;
}

// Status changes write an event and update current_status in one transaction
// (CLAUDE.md).
export async function changeStatus(db: Db, userId: string, id: string, input: UpdateStatusInput) {
  await db.transaction(async (tx) => {
    const locked = await lockOwnedApplication(tx, userId, id);

    const note = input.note || null;
    // Only set for "closed" (the schema refuses it otherwise; the CHECK
    // constraint would too).
    const closeReason = input.closeReason ?? null;
    // Moving to the status it already has adds nothing, unless it records
    // something new: a note ("second round scheduled" while in interview) or
    // a close reason (adding or correcting why it closed). The web app never
    // sends this case; the 409 is a safety net for other clients.
    if (input.status === locked.currentStatus && !note && !closeReason) {
      throw new ApiError(409, "already_in_status", "This application is already in that status.");
    }

    await tx.insert(statusEvents).values({
      applicationId: id,
      status: input.status,
      // clock_timestamp() is the time this statement runs, after the lock.
      // now() would be when the transaction started, which can put a later
      // change before an earlier one when two changes race.
      occurredAt: input.occurredAt ? new Date(input.occurredAt) : sql`clock_timestamp()`,
      note,
      closeReason,
      via: input.via ?? "manual",
      createdAt: sql`clock_timestamp()`,
    });

    await recomputeCurrentStatus(tx, userId, id);
  });
  return readBack(db, userId, id);
}

const eventNotFound = () => notFound("Timeline entry not found.");

// Edit a timeline entry's date or note. The event must belong to this
// application (filtered in the UPDATE), which belongs to this user (the lock).
export async function updateEvent(
  db: Db,
  userId: string,
  id: string,
  eventId: string,
  input: UpdateEventInput,
) {
  await db.transaction(async (tx) => {
    await lockOwnedApplication(tx, userId, id);
    const changes = {
      ...(input.occurredAt !== undefined && { occurredAt: new Date(input.occurredAt) }),
      // A blank note clears it, like null.
      ...(input.note !== undefined && { note: input.note || null }),
    };
    const updated = await tx
      .update(statusEvents)
      .set(changes)
      .where(and(eq(statusEvents.id, eventId), eq(statusEvents.applicationId, id)))
      .returning({ id: statusEvents.id });
    if (updated.length === 0) throw eventNotFound();
    // A new date can make a different event the latest.
    await recomputeCurrentStatus(tx, userId, id);
  });
  return readBack(db, userId, id);
}

// Delete a timeline entry. Every application keeps at least one event: its
// status comes from them.
export async function deleteEvent(db: Db, userId: string, id: string, eventId: string) {
  await db.transaction(async (tx) => {
    await lockOwnedApplication(tx, userId, id);
    const [event] = await tx
      .select({ id: statusEvents.id })
      .from(statusEvents)
      .where(and(eq(statusEvents.id, eventId), eq(statusEvents.applicationId, id)));
    if (!event) throw eventNotFound();

    const [total] = await tx
      .select({ n: count() })
      .from(statusEvents)
      .where(eq(statusEvents.applicationId, id));
    if ((total?.n ?? 0) <= 1) {
      throw new ApiError(409, "last_event", "This is the only entry in the timeline, so it cannot be removed.");
    }

    await tx.delete(statusEvents).where(eq(statusEvents.id, eventId));
    await recomputeCurrentStatus(tx, userId, id);
  });
  return readBack(db, userId, id);
}
