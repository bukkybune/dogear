// The Calendar: one read of everything dated in a range, the user's own
// events, and categories with their colors. Every read and write is filtered
// by the caller's user id (interviews through their application, in the same
// statement). Titles, notes and category names are never logged.
import { and, asc, count, eq, gte, inArray, isNull, lt, lte, ne, sql } from "drizzle-orm";
import type { z } from "zod";
import {
  addDays,
  BUILTIN_CATEGORIES,
  BUILTIN_CATEGORY_NAMES,
  BUILTIN_DEFAULT_COLORS,
  MAX_CUSTOM_CATEGORIES,
  MAX_EVENTS_PER_USER,
  type CalendarCategory,
  type CalendarDay,
  type CalendarEvent,
  type CalendarResponse,
  type createCalendarEventSchema,
  type createCategorySchema,
  type updateCalendarEventSchema,
  type updateCategorySchema,
} from "@dogear/shared";
import type { Db } from "../db/client";
import { applications, calendarCategories, calendarEvents, interviews, profiles } from "../db/schema";
import { ApiError, notFound } from "../errors";
import { personFollowUpsInRange } from "./outreach";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type CreateEvent = z.output<typeof createCalendarEventSchema>;
type UpdateEvent = z.output<typeof updateCalendarEventSchema>;
type CreateCategory = z.output<typeof createCategorySchema>;
type UpdateCategory = z.output<typeof updateCategorySchema>;

const notFoundEvent = () => notFound("Event not found.");
const notFoundCategory = () => notFound("Category not found.");

const eventColumns = {
  id: calendarEvents.id,
  title: calendarEvents.title,
  date: calendarEvents.date,
  time: calendarEvents.time,
  categoryId: calendarEvents.categoryId,
  note: calendarEvents.note,
  createdAt: calendarEvents.createdAt,
  updatedAt: calendarEvents.updatedAt,
};
type EventRow = Omit<CalendarEvent, "createdAt" | "updatedAt"> & { createdAt: Date; updatedAt: Date };

// Postgres returns a time as "10:00:00"; the API speaks "10:00".
const toEvent = (row: EventRow): CalendarEvent => ({
  ...row,
  time: row.time === null ? null : row.time.slice(0, 5),
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

// Writes take this lock first, so two requests from the same user run one
// after the other: neither a cap count nor the "name taken" check can be raced.
async function lockProfile(tx: Tx, userId: string) {
  const [row] = await tx.select({ id: profiles.id }).from(profiles).where(eq(profiles.id, userId)).for("update");
  if (!row) throw notFound(); // the auth hook creates the profile first: a safety net
}

// --- The range read -------------------------------------------------------------

const utcMidnight = (day: CalendarDay) => new Date(`${day}T00:00:00.000Z`);

export async function getCalendar(db: Db, userId: string, from: CalendarDay, to: CalendarDay): Promise<CalendarResponse> {
  // Interviews are instants, and the range is in the user's days, which the
  // server does not know. Every UTC offset is within a day of UTC, so a day of
  // slack on each side catches every interview whose local day is in range;
  // the client keeps those that fall on its own days.
  const interviewRows = await db
    .select({
      id: interviews.id,
      applicationId: interviews.applicationId,
      company: applications.company,
      roleTitle: applications.roleTitle,
      scheduledAt: interviews.scheduledAt,
      type: interviews.type,
      durationMinutes: interviews.durationMinutes,
      linkOrLocation: interviews.linkOrLocation,
      notes: interviews.notes,
    })
    .from(interviews)
    .innerJoin(applications, eq(applications.id, interviews.applicationId))
    .where(
      and(
        eq(applications.userId, userId),
        gte(interviews.scheduledAt, utcMidnight(addDays(from, -1))),
        lt(interviews.scheduledAt, utcMidnight(addDays(to, 2))),
      ),
    )
    .orderBy(asc(interviews.scheduledAt), asc(interviews.id));

  const followUps = await db
    .select({
      applicationId: applications.id,
      company: applications.company,
      roleTitle: applications.roleTitle,
      nextFollowUpOn: applications.nextFollowUpOn,
      currentStatus: applications.currentStatus,
      notes: applications.notes,
    })
    .from(applications)
    .where(and(eq(applications.userId, userId), gte(applications.nextFollowUpOn, from), lte(applications.nextFollowUpOn, to)))
    .orderBy(asc(applications.nextFollowUpOn), asc(applications.company), asc(applications.id));

  const events = await db
    .select(eventColumns)
    .from(calendarEvents)
    .where(and(eq(calendarEvents.userId, userId), gte(calendarEvents.date, from), lte(calendarEvents.date, to)))
    // All-day first on a day (nulls first), then by time.
    .orderBy(asc(calendarEvents.date), sql`${calendarEvents.time} asc nulls first`, asc(calendarEvents.createdAt), asc(calendarEvents.id));

  return {
    interviews: interviewRows.map((row) => ({ ...row, scheduledAt: row.scheduledAt.toISOString() })),
    followUps: followUps.map((row) => ({ ...row, nextFollowUpOn: row.nextFollowUpOn! })),
    personFollowUps: await personFollowUpsInRange(db, userId, from, to),
    events: events.map(toEvent),
  };
}

// --- Events -------------------------------------------------------------------------

// An event's category must be one of the caller's own (not a built-in, not
// anyone else's). The same 400 for every other id, so it reveals nothing.
async function assertOwnCategory(tx: Tx, userId: string, categoryId: string | null | undefined) {
  if (categoryId === undefined || categoryId === null) return;
  const [row] = await tx
    .select({ id: calendarCategories.id })
    .from(calendarCategories)
    .where(and(eq(calendarCategories.id, categoryId), eq(calendarCategories.userId, userId), isNull(calendarCategories.builtin)));
  if (!row) {
    throw new ApiError(400, "invalid_input", "Some fields are missing or invalid.", [
      { path: "categoryId", message: "Choose one of your categories." },
    ]);
  }
}

export function createEvent(db: Db, userId: string, input: CreateEvent): Promise<CalendarEvent> {
  return db.transaction(async (tx) => {
    await lockProfile(tx, userId);
    const [{ n }] = (await tx.select({ n: count() }).from(calendarEvents).where(eq(calendarEvents.userId, userId))) as [{ n: number }];
    if (n >= MAX_EVENTS_PER_USER) {
      throw new ApiError(409, "too_many_events", `You can have up to ${MAX_EVENTS_PER_USER} events. Delete some to add more.`);
    }
    await assertOwnCategory(tx, userId, input.categoryId);
    const [row] = await tx
      .insert(calendarEvents)
      .values({
        userId,
        title: input.title,
        date: input.date,
        time: input.time ?? null,
        categoryId: input.categoryId ?? null,
        note: input.note ?? null,
      })
      .returning(eventColumns);
    return toEvent(row!);
  });
}

export function updateEvent(db: Db, userId: string, id: string, input: UpdateEvent): Promise<CalendarEvent> {
  return db.transaction(async (tx) => {
    await assertOwnCategory(tx, userId, input.categoryId);
    const [row] = await tx
      .update(calendarEvents)
      .set(input)
      .where(and(eq(calendarEvents.id, id), eq(calendarEvents.userId, userId)))
      .returning(eventColumns);
    if (!row) throw notFoundEvent();
    return toEvent(row);
  });
}

export async function deleteEvent(db: Db, userId: string, id: string): Promise<void> {
  const rows = await db
    .delete(calendarEvents)
    .where(and(eq(calendarEvents.id, id), eq(calendarEvents.userId, userId)))
    .returning({ id: calendarEvents.id });
  if (rows.length === 0) throw notFoundEvent();
}

// --- Categories ------------------------------------------------------------------------

// One row per built-in, created on first read (ON CONFLICT DO NOTHING), so
// every category has an id the UI can recolor.
async function ensureBuiltins(db: Db | Tx, userId: string) {
  await db
    .insert(calendarCategories)
    .values(BUILTIN_CATEGORIES.map((builtin) => ({ userId, builtin, color: BUILTIN_DEFAULT_COLORS[builtin] })))
    .onConflictDoNothing({ target: [calendarCategories.userId, calendarCategories.builtin] });
}

export async function listCategories(db: Db, userId: string): Promise<{ categories: CalendarCategory[] }> {
  await ensureBuiltins(db, userId);
  const rows = await db
    .select({
      id: calendarCategories.id,
      builtin: calendarCategories.builtin,
      name: calendarCategories.name,
      color: calendarCategories.color,
      createdAt: calendarCategories.createdAt,
    })
    .from(calendarCategories)
    .where(eq(calendarCategories.userId, userId))
    .orderBy(asc(calendarCategories.createdAt), asc(calendarCategories.id));
  const counts = rows.length
    ? await db
        .select({ categoryId: calendarEvents.categoryId, n: count() })
        .from(calendarEvents)
        .where(and(eq(calendarEvents.userId, userId), inArray(calendarEvents.categoryId, rows.map((r) => r.id))))
        .groupBy(calendarEvents.categoryId)
    : [];
  const countOf = new Map(counts.map((c) => [c.categoryId, Number(c.n)]));
  const order = (r: (typeof rows)[number]) => (r.builtin ? BUILTIN_CATEGORIES.indexOf(r.builtin) : BUILTIN_CATEGORIES.length);
  const sorted = [...rows].sort((a, b) => order(a) - order(b)); // stable: own ones keep creation order
  return {
    categories: sorted.map((r) => ({ ...r, eventCount: countOf.get(r.id) ?? 0, createdAt: r.createdAt.toISOString() })),
  };
}

const nameTaken = () => new ApiError(409, "category_exists", "You already have a category with that name.");
const BUILTIN_NAMES_LOWER = new Set(Object.values(BUILTIN_CATEGORY_NAMES).map((n) => n.toLowerCase()));

async function assertNameFree(tx: Tx, userId: string, name: string, exceptId?: string) {
  if (BUILTIN_NAMES_LOWER.has(name.toLowerCase())) throw nameTaken();
  const [clash] = await tx
    .select({ id: calendarCategories.id })
    .from(calendarCategories)
    .where(
      and(
        eq(calendarCategories.userId, userId),
        sql`lower(${calendarCategories.name}) = lower(${name})`,
        ...(exceptId ? [ne(calendarCategories.id, exceptId)] : []),
      ),
    );
  if (clash) throw nameTaken();
}

async function categoryResult(tx: Tx, userId: string, id: string): Promise<CalendarCategory> {
  const [row] = await tx
    .select({
      id: calendarCategories.id,
      builtin: calendarCategories.builtin,
      name: calendarCategories.name,
      color: calendarCategories.color,
      createdAt: calendarCategories.createdAt,
    })
    .from(calendarCategories)
    .where(and(eq(calendarCategories.id, id), eq(calendarCategories.userId, userId)));
  if (!row) throw notFoundCategory();
  const [{ n }] = (await tx
    .select({ n: count() })
    .from(calendarEvents)
    .where(and(eq(calendarEvents.userId, userId), eq(calendarEvents.categoryId, id)))) as [{ n: number }];
  return { ...row, eventCount: Number(n), createdAt: row.createdAt.toISOString() };
}

export function createCategory(db: Db, userId: string, input: CreateCategory): Promise<CalendarCategory> {
  return db.transaction(async (tx) => {
    await lockProfile(tx, userId);
    const [{ n }] = (await tx
      .select({ n: count() })
      .from(calendarCategories)
      .where(and(eq(calendarCategories.userId, userId), isNull(calendarCategories.builtin)))) as [{ n: number }];
    if (n >= MAX_CUSTOM_CATEGORIES) {
      throw new ApiError(409, "too_many_categories", `You can have up to ${MAX_CUSTOM_CATEGORIES} categories of your own.`);
    }
    await assertNameFree(tx, userId, input.name);
    const [row] = await tx
      .insert(calendarCategories)
      .values({ userId, name: input.name, color: input.color })
      .returning({ id: calendarCategories.id });
    return categoryResult(tx, userId, row!.id);
  });
}

export function updateCategory(db: Db, userId: string, id: string, input: UpdateCategory): Promise<CalendarCategory> {
  return db.transaction(async (tx) => {
    await lockProfile(tx, userId);
    const [current] = await tx
      .select({ builtin: calendarCategories.builtin })
      .from(calendarCategories)
      .where(and(eq(calendarCategories.id, id), eq(calendarCategories.userId, userId)));
    if (!current) throw notFoundCategory();
    if (input.name !== undefined) {
      if (current.builtin) {
        throw new ApiError(400, "invalid_input", "Some fields are missing or invalid.", [
          { path: "name", message: "Built-in categories cannot be renamed." },
        ]);
      }
      await assertNameFree(tx, userId, input.name, id);
    }
    await tx
      .update(calendarCategories)
      .set(input)
      .where(and(eq(calendarCategories.id, id), eq(calendarCategories.userId, userId)));
    return categoryResult(tx, userId, id);
  });
}

// Its events stay, with no category (ON DELETE SET NULL).
export function deleteCategory(db: Db, userId: string, id: string): Promise<void> {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select({ builtin: calendarCategories.builtin })
      .from(calendarCategories)
      .where(and(eq(calendarCategories.id, id), eq(calendarCategories.userId, userId)));
    if (!current) throw notFoundCategory();
    if (current.builtin) throw new ApiError(409, "builtin_category", "Built-in categories can only change color.");
    await tx.delete(calendarCategories).where(and(eq(calendarCategories.id, id), eq(calendarCategories.userId, userId)));
  });
}
