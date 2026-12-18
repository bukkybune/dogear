import { and, desc, eq, sql } from "drizzle-orm";
import type { z } from "zod";
import type { createApplicationSchema, listApplicationsQuerySchema } from "@dogear/shared";
import type { Db } from "../db/client";
import { applications, statusEvents } from "../db/schema";

// Data access for applications. Every function takes the user id from the
// verified token and filters by it; none accepts a user id from input.
// `db` is a parameter so tests can pass a wrapped one (e.g. to force a
// failure halfway through a transaction).

type CreateInput = z.output<typeof createApplicationSchema>;
type ListQuery = z.output<typeof listApplicationsQuerySchema>;

// The columns we return. user_id is left out: the client already knows who it is.
const applicationColumns = {
  id: applications.id,
  company: applications.company,
  roleTitle: applications.roleTitle,
  jobUrl: applications.jobUrl,
  source: applications.source,
  currentStatus: applications.currentStatus,
  nextFollowUpOn: applications.nextFollowUpOn,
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
      })
      .returning(applicationColumns);
    if (!application) throw new Error("Insert returned no row");

    await tx.insert(statusEvents).values({
      applicationId: application.id,
      status: input.status,
      // Omitted → the column default, now().
      ...(input.occurredAt && { occurredAt: new Date(input.occurredAt) }),
      via: "manual",
    });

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

export async function listApplications(db: Db, userId: string, query: ListQuery) {
  // Fetch one extra row to know whether there are more than `limit`.
  const rows = await db
    .select({ ...applicationColumns, lastActivityAt })
    .from(applications)
    .where(eq(applications.userId, userId))
    .orderBy(desc(lastActivityAt), desc(applications.createdAt), desc(applications.id))
    .limit(query.limit + 1);

  return { applications: rows.slice(0, query.limit), hasMore: rows.length > query.limit };
}

// Used by tests and, later, by GET /applications/:id.
export async function findApplication(db: Db, userId: string, id: string) {
  const [row] = await db
    .select(applicationColumns)
    .from(applications)
    .where(and(eq(applications.id, id), eq(applications.userId, userId)));
  return row ?? null;
}
