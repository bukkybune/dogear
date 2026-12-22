// Work authorization periods and jobs. Immigration data: every read and write
// is filtered by the caller's user id (jobs through their period, in the same
// statement), and nothing here is ever logged.
import { and, asc, count, eq, inArray, ne, sql } from "drizzle-orm";
import type { z } from "zod";
import {
  hasCounter,
  MAX_JOBS_PER_PERIOD,
  MAX_PERIODS_PER_USER,
  takesSchedule,
  typeInSentence,
  jobOutsidePeriodMessage,
  jobOverlapsPeriod,
  NON_OVERLAPPING_TYPES,
  periodTooLong,
  periodTooLongMessage,
  rangesOverlap,
  type AuthorizationResponse,
  type AuthorizationSetup,
  type setupSchema,
  type AuthorizationType,
  type CalendarDay,
  type createJobSchema,
  type createPeriodSchema,
  type updateJobSchema,
  type updatePeriodSchema,
} from "@dogear/shared";
import type { Db } from "../db/client";
import { authorizationPeriods, authorizationSetup, employmentRecords, profiles } from "../db/schema";
import { ApiError, notFound } from "../errors";

type CreatePeriod = z.output<typeof createPeriodSchema>;
type UpdatePeriod = z.output<typeof updatePeriodSchema>;
type CreateJob = z.output<typeof createJobSchema>;
type UpdateJob = z.output<typeof updateJobSchema>;
type SetupInput = z.output<typeof setupSchema>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

const periodColumns = {
  id: authorizationPeriods.id,
  type: authorizationPeriods.type,
  startDate: authorizationPeriods.startDate,
  endDate: authorizationPeriods.endDate,
  note: authorizationPeriods.note,
  priorUnemploymentDays: authorizationPeriods.priorUnemploymentDays,
  employer: authorizationPeriods.employer,
  workSchedule: authorizationPeriods.workSchedule,
  createdAt: authorizationPeriods.createdAt,
  updatedAt: authorizationPeriods.updatedAt,
};

const jobColumns = {
  id: employmentRecords.id,
  employer: employmentRecords.employer,
  jobTitle: employmentRecords.jobTitle,
  startDate: employmentRecords.startDate,
  endDate: employmentRecords.endDate,
  hoursPerWeek: employmentRecords.hoursPerWeek,
  paid: employmentRecords.paid,
  relatedToField: employmentRecords.relatedToField,
  createdAt: employmentRecords.createdAt,
  updatedAt: employmentRecords.updatedAt,
};

const notFoundPeriod = () => notFound("Period not found.");
const notFoundJob = () => notFound("Job not found.");

const endBeforeStart = () =>
  new ApiError(400, "invalid_input", "Some fields are missing or invalid.", [
    { path: "endDate", message: "The end date cannot be before the start date." },
  ]);

// --- Reading ----------------------------------------------------------------

export async function getAuthorization(db: Db, userId: string): Promise<AuthorizationResponse> {
  const [profile] = await db
    .select({ enabled: profiles.authorizationEnabled })
    .from(profiles)
    .where(eq(profiles.id, userId));

  const periods = await db
    .select(periodColumns)
    .from(authorizationPeriods)
    .where(eq(authorizationPeriods.userId, userId))
    .orderBy(asc(authorizationPeriods.startDate), asc(authorizationPeriods.createdAt));

  const ids = periods.map((p) => p.id);
  // Filtered by the same user through the join, not only by the ids above.
  const jobs = ids.length
    ? await db
        .select({ ...jobColumns, periodId: employmentRecords.authorizationPeriodId })
        .from(employmentRecords)
        .innerJoin(authorizationPeriods, eq(authorizationPeriods.id, employmentRecords.authorizationPeriodId))
        .where(and(inArray(employmentRecords.authorizationPeriodId, ids), eq(authorizationPeriods.userId, userId)))
        .orderBy(asc(employmentRecords.startDate), asc(employmentRecords.createdAt))
    : [];

  return {
    enabled: profile?.enabled ?? true,
    setup: await getSetup(db, userId),
    periods: periods.map((period) => ({
      ...period,
      createdAt: period.createdAt.toISOString(),
      updatedAt: period.updatedAt.toISOString(),
      jobs: jobs
        .filter((job) => job.periodId === period.id)
        .map(({ periodId: _periodId, ...job }) => ({
          ...job,
          createdAt: job.createdAt.toISOString(),
          updatedAt: job.updatedAt.toISOString(),
        })),
    })),
  };
}

// --- Periods ----------------------------------------------------------------

// Every period write takes this lock first. Two requests from the same user
// then run one after the other, so neither the cap count nor the overlap
// check can be raced (two overlapping OPT periods created at once).
async function lockProfile(tx: Tx, userId: string) {
  const [row] = await tx.select({ id: profiles.id }).from(profiles).where(eq(profiles.id, userId)).for("update");
  // The auth hook creates the profile first, so this is only a safety net.
  if (!row) throw notFoundPeriod();
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const formatDay = (day: CalendarDay) => {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return `${MONTHS[m - 1]} ${d}, ${y}`;
};

// OPT, STEM OPT and pre-completion OPT periods may not overlap each other
// ("Periods of OPT cannot overlap", SEVP; and the STEM carry-over pairs a
// STEM period with the OPT right before it). CPT and Other may overlap
// anything. An open end runs forever.
async function assertNoOverlap(
  tx: Tx,
  userId: string,
  candidate: { type: AuthorizationType; startDate: CalendarDay; endDate: CalendarDay | null },
  excludeId?: string,
) {
  const guarded = NON_OVERLAPPING_TYPES as readonly AuthorizationType[];
  if (!guarded.includes(candidate.type)) return;

  const others = await tx
    .select({ type: authorizationPeriods.type, startDate: authorizationPeriods.startDate, endDate: authorizationPeriods.endDate })
    .from(authorizationPeriods)
    .where(
      and(
        eq(authorizationPeriods.userId, userId),
        inArray(authorizationPeriods.type, [...NON_OVERLAPPING_TYPES]),
        ...(excludeId ? [ne(authorizationPeriods.id, excludeId)] : []),
      ),
    );

  const self = { start: candidate.startDate, end: candidate.endDate };
  const clash = others.find((o) => rangesOverlap(self, { start: o.startDate, end: o.endDate }));
  if (!clash) return;

  const dates = clash.endDate
    ? `${formatDay(clash.startDate)} to ${formatDay(clash.endDate)}`
    : `from ${formatDay(clash.startDate)}, no end date`;
  // Only suggest setting an end date when that alone would fix it: an open
  // end that runs into a period starting later.
  const hint =
    clash.endDate === null && clash.startDate < candidate.startDate
      ? " Set that period's end date first."
      : candidate.endDate === null && candidate.startDate < clash.startDate
        ? " Set an end date on this one."
        : "";
  throw new ApiError(
    409,
    "period_overlap",
    `These dates overlap your ${typeInSentence(clash.type)} period (${dates}). OPT periods cannot overlap, including pre-completion OPT and STEM OPT.${hint}`,
  );
}

// The firm length limit (an app choice: OPT 24 months, STEM OPT 36; PERIOD_MAX_MONTHS), on
// create and on edit, after ownership is checked.
function assertNotTooLong(type: AuthorizationType, startDate: CalendarDay, endDate: CalendarDay | null) {
  if (periodTooLong(type, startDate, endDate)) throw new ApiError(422, "period_too_long", periodTooLongMessage(type));
}

const toPeriod = (row: typeof authorizationPeriods.$inferSelect) => ({
  id: row.id,
  type: row.type,
  startDate: row.startDate,
  endDate: row.endDate,
  note: row.note,
  priorUnemploymentDays: row.priorUnemploymentDays,
  employer: row.employer,
  workSchedule: row.workSchedule,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

const invalidFields = (fields: { path: string; message: string }[]) =>
  new ApiError(400, "invalid_input", "Some fields are missing or invalid.", fields);

export async function createPeriod(db: Db, userId: string, input: CreatePeriod) {
  return db.transaction(async (tx) => {
    await lockProfile(tx, userId);

    const [existing] = await tx
      .select({ n: count() })
      .from(authorizationPeriods)
      .where(eq(authorizationPeriods.userId, userId));
    if ((existing?.n ?? 0) >= MAX_PERIODS_PER_USER) {
      throw new ApiError(409, "too_many_periods", `You can have at most ${MAX_PERIODS_PER_USER} periods.`);
    }

    const endDate = input.endDate ?? null;
    assertNotTooLong(input.type, input.startDate, endDate);
    await assertNoOverlap(tx, userId, { type: input.type, startDate: input.startDate, endDate });

    const [row] = await tx
      .insert(authorizationPeriods)
      .values({
        userId,
        type: input.type,
        startDate: input.startDate,
        endDate,
        note: input.note ?? null,
        priorUnemploymentDays: input.priorUnemploymentDays ?? null,
        employer: input.employer ?? null,
        workSchedule: input.workSchedule ?? null,
      })
      .returning();
    if (!row) throw new Error("Insert returned no row");
    return { ...toPeriod(row), jobs: [] };
  });
}

export async function updatePeriod(db: Db, userId: string, periodId: string, input: UpdatePeriod) {
  return db.transaction(async (tx) => {
    await lockProfile(tx, userId);

    const [current] = await tx
      .select()
      .from(authorizationPeriods)
      .where(and(eq(authorizationPeriods.id, periodId), eq(authorizationPeriods.userId, userId)));
    if (!current) throw notFoundPeriod();

    // Check the period as it would be after this change.
    const next = {
      type: input.type ?? current.type,
      startDate: input.startDate ?? current.startDate,
      endDate: input.endDate === undefined ? current.endDate : input.endDate,
    };
    if (next.endDate !== null && next.endDate < next.startDate) throw endBeforeStart();
    assertNotTooLong(next.type, next.startDate, next.endDate);

    // The rules for a period's jobs depend on its type, so the type is fixed
    // once it has jobs.
    if (next.type !== current.type) {
      const [jobs] = await tx
        .select({ n: count() })
        .from(employmentRecords)
        .where(eq(employmentRecords.authorizationPeriodId, periodId));
      if ((jobs?.n ?? 0) > 0) {
        throw new ApiError(400, "invalid_input", "Some fields are missing or invalid.", [
          { path: "type", message: "The type cannot change while the period has jobs. Remove its jobs first." },
        ]);
      }
    }

    // Days used before STEM belong to STEM periods only, judged on the type
    // the period will have. A period that stops being STEM loses them.
    if (next.type !== "stem_opt" && input.priorUnemploymentDays != null) {
      throw new ApiError(400, "invalid_input", "Some fields are missing or invalid.", [
        { path: "priorUnemploymentDays", message: "Only for STEM OPT periods." },
      ]);
    }
    const clearPriorDays = current.type === "stem_opt" && next.type !== "stem_opt";

    // Stage 3: the employer (CPT) and schedule (CPT, pre-completion OPT),
    // judged on the type the period will have. Setting or changing them is
    // fine; clearing them, or a CPT end date, is not. A period that becomes
    // CPT or pre-completion OPT needs them like a new one; a CPT row saved
    // before stage 3 keeps its nulls until they are set. A type change drops
    // what the new type cannot have.
    const problems: { path: string; message: string }[] = [];
    if (input.employer !== undefined && next.type !== "cpt") problems.push({ path: "employer", message: "Only for CPT periods." });
    if (input.workSchedule !== undefined && !takesSchedule(next.type)) {
      problems.push({ path: "workSchedule", message: "Only for CPT and pre-completion OPT periods." });
    }
    const typeChanged = next.type !== current.type;
    const nextEmployer = input.employer ?? (typeChanged ? null : current.employer);
    const nextSchedule = input.workSchedule ?? (typeChanged ? null : current.workSchedule);
    if (next.type === "cpt" && (input.endDate === null || (typeChanged && next.endDate === null))) {
      problems.push({ path: "endDate", message: "Enter the end date." });
    }
    if (typeChanged && next.type === "cpt" && nextEmployer === null) problems.push({ path: "employer", message: "Enter the employer." });
    if (typeChanged && takesSchedule(next.type) && nextSchedule === null) {
      problems.push({ path: "workSchedule", message: "Choose full-time or part-time." });
    }
    if (problems.length > 0) throw invalidFields(problems);

    await assertNoOverlap(tx, userId, next, periodId);

    const [row] = await tx
      .update(authorizationPeriods)
      .set({
        ...(input.type !== undefined && { type: input.type }),
        ...(input.startDate !== undefined && { startDate: input.startDate }),
        ...(input.endDate !== undefined && { endDate: input.endDate }),
        ...(input.note !== undefined && { note: input.note }),
        ...(input.priorUnemploymentDays !== undefined && { priorUnemploymentDays: input.priorUnemploymentDays }),
        ...(clearPriorDays && { priorUnemploymentDays: null }),
        ...(typeChanged && { employer: next.type === "cpt" ? nextEmployer : null }),
        ...(typeChanged && { workSchedule: takesSchedule(next.type) ? nextSchedule : null }),
        ...(!typeChanged && input.employer !== undefined && { employer: input.employer }),
        ...(!typeChanged && input.workSchedule !== undefined && { workSchedule: input.workSchedule }),
      })
      .where(and(eq(authorizationPeriods.id, periodId), eq(authorizationPeriods.userId, userId)))
      .returning();
    if (!row) throw notFoundPeriod();
    return toPeriod(row);
  });
}

export async function deletePeriod(db: Db, userId: string, periodId: string) {
  const deleted = await db
    .delete(authorizationPeriods)
    .where(and(eq(authorizationPeriods.id, periodId), eq(authorizationPeriods.userId, userId)))
    .returning({ id: authorizationPeriods.id });
  if (deleted.length === 0) throw notFoundPeriod();
}

// "Delete all work authorization data": every period, and every job by
// cascade. Returns nothing; deleting nothing is fine.
export async function deleteAllAuthorization(db: Db, userId: string) {
  // Periods (and their jobs) and the setup answers go together, or not at all.
  await db.transaction(async (tx) => {
    await tx.delete(authorizationPeriods).where(eq(authorizationPeriods.userId, userId));
    await tx.delete(authorizationSetup).where(eq(authorizationSetup.userId, userId));
  });
}

// --- First-visit setup ------------------------------------------------------

const toSetup = (row: typeof authorizationSetup.$inferSelect): AuthorizationSetup => ({
  situation: row.situation,
  programEndDate: row.programEndDate,
  requestedStartDate: row.requestedStartDate,
  skippedAt: row.skippedAt?.toISOString() ?? null,
  updatedAt: row.updatedAt.toISOString(),
});

export async function getSetup(db: Db, userId: string): Promise<AuthorizationSetup | null> {
  const [row] = await db.select().from(authorizationSetup).where(eq(authorizationSetup.userId, userId));
  return row ? toSetup(row) : null;
}

// Save the answers (or a skip) in one upsert, keyed by the caller's id.
// Every column is written each time, so switching situation clears the
// dates the new situation does not use, and answering clears a skip.
export async function saveSetup(db: Db, userId: string, input: SetupInput): Promise<AuthorizationSetup> {
  const values =
    "skipped" in input
      ? { situation: null, programEndDate: null, requestedStartDate: null, skippedAt: sql`now()` }
      : {
          situation: input.situation,
          programEndDate: "programEndDate" in input ? input.programEndDate : null,
          requestedStartDate: "requestedStartDate" in input ? input.requestedStartDate : null,
          skippedAt: null,
        };
  const [row] = await db
    .insert(authorizationSetup)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: authorizationSetup.userId, set: { ...values, updatedAt: sql`now()` } })
    .returning();
  if (!row) throw new Error("Upsert returned no row");
  return toSetup(row);
}

// --- Jobs -------------------------------------------------------------------

// A job must share at least one day with its period: 422 with a stable code
// otherwise. (Checked only after ownership, so another user gets the 404,
// never this message, which names the period's dates.) Starting before or
// running past the period is fine; only the days inside count.
function assertJobInsidePeriod(
  job: { startDate: CalendarDay; endDate: CalendarDay | null },
  period: { type: AuthorizationType; startDate: CalendarDay; endDate: CalendarDay | null },
) {
  if (!jobOverlapsPeriod(job, period)) throw new ApiError(422, "job_outside_period", jobOutsidePeriodMessage(period));
}

const toJob = (row: typeof employmentRecords.$inferSelect) => ({
  id: row.id,
  employer: row.employer,
  jobTitle: row.jobTitle,
  startDate: row.startDate,
  endDate: row.endDate,
  hoursPerWeek: row.hoursPerWeek,
  paid: row.paid,
  relatedToField: row.relatedToField,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

export async function createJob(db: Db, userId: string, periodId: string, input: CreateJob) {
  return db.transaction(async (tx) => {
    // Lock the caller's period: proves ownership, and makes concurrent adds
    // wait, so the count below cannot be raced past the cap.
    const [period] = await tx
      .select({
        id: authorizationPeriods.id,
        type: authorizationPeriods.type,
        startDate: authorizationPeriods.startDate,
        endDate: authorizationPeriods.endDate,
      })
      .from(authorizationPeriods)
      .where(and(eq(authorizationPeriods.id, periodId), eq(authorizationPeriods.userId, userId)))
      .for("update");
    if (!period) throw notFoundPeriod();
    // Only OPT and STEM OPT count days, so only they have jobs (stage 3). CPT
    // keeps its one employer on the period itself.
    if (!hasCounter(period.type)) throw new ApiError(400, "invalid_input", "Jobs can be added only to OPT and STEM OPT periods.");
    assertJobInsidePeriod({ startDate: input.startDate, endDate: input.endDate ?? null }, period);

    const [existing] = await tx
      .select({ n: count() })
      .from(employmentRecords)
      .where(eq(employmentRecords.authorizationPeriodId, periodId));
    if ((existing?.n ?? 0) >= MAX_JOBS_PER_PERIOD) {
      throw new ApiError(409, "too_many_jobs", `A period can have at most ${MAX_JOBS_PER_PERIOD} jobs.`);
    }

    const [row] = await tx
      .insert(employmentRecords)
      .values({
        authorizationPeriodId: periodId,
        employer: input.employer,
        jobTitle: input.jobTitle ?? null,
        startDate: input.startDate,
        endDate: input.endDate ?? null,
        hoursPerWeek: input.hoursPerWeek,
        paid: input.paid,
        relatedToField: input.relatedToField,
      })
      .returning();
    if (!row) throw new Error("Insert returned no row");
    return toJob(row);
  });
}

// Matches only when the job belongs to this period AND the period belongs to
// this user, in the same statement as the read or write.
const ownedJob = (userId: string, periodId: string, jobId: string) =>
  and(
    eq(employmentRecords.id, jobId),
    eq(employmentRecords.authorizationPeriodId, periodId),
    sql`exists (select 1 from ${authorizationPeriods} where ${authorizationPeriods.id} = ${periodId} and ${authorizationPeriods.userId} = ${userId})`,
  );

export async function updateJob(db: Db, userId: string, periodId: string, jobId: string, input: UpdateJob) {
  return db.transaction(async (tx) => {
    const [current] = await tx.select().from(employmentRecords).where(ownedJob(userId, periodId, jobId)).for("update");
    if (!current) throw notFoundJob();

    const startDate = input.startDate ?? current.startDate;
    const endDate = input.endDate === undefined ? current.endDate : input.endDate;
    if (endDate !== null && endDate < startDate) throw endBeforeStart();
    if (input.startDate !== undefined || input.endDate !== undefined) {
      const [period] = await tx
        .select({ type: authorizationPeriods.type, startDate: authorizationPeriods.startDate, endDate: authorizationPeriods.endDate })
        .from(authorizationPeriods)
        .where(and(eq(authorizationPeriods.id, periodId), eq(authorizationPeriods.userId, userId)));
      if (!period) throw notFoundJob();
      assertJobInsidePeriod({ startDate, endDate }, period);
    }

    const [row] = await tx
      .update(employmentRecords)
      .set({
        ...(input.employer !== undefined && { employer: input.employer }),
        ...(input.jobTitle !== undefined && { jobTitle: input.jobTitle }),
        ...(input.startDate !== undefined && { startDate: input.startDate }),
        ...(input.endDate !== undefined && { endDate: input.endDate }),
        ...(input.hoursPerWeek !== undefined && { hoursPerWeek: input.hoursPerWeek }),
        ...(input.paid !== undefined && { paid: input.paid }),
        ...(input.relatedToField !== undefined && { relatedToField: input.relatedToField }),
      })
      .where(ownedJob(userId, periodId, jobId))
      .returning();
    if (!row) throw notFoundJob();
    return toJob(row);
  });
}

export async function deleteJob(db: Db, userId: string, periodId: string, jobId: string) {
  const deleted = await db
    .delete(employmentRecords)
    .where(ownedJob(userId, periodId, jobId))
    .returning({ id: employmentRecords.id });
  if (deleted.length === 0) throw notFoundJob();
}
