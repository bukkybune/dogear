import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { authUsers } from "drizzle-orm/supabase";
import {
  APPLICATION_SOURCES,
  APPLICATION_STATUSES,
  BUILTIN_CATEGORIES,
  CALENDAR_COLORS,
  CATEGORY_NAME_MAX,
  EVENT_NOTE_MAX,
  EVENT_TITLE_MAX,
  AUTHORIZATION_SITUATIONS,
  AUTHORIZATION_TYPES,
  CLOSE_REASONS,
  EMPLOYER_MAX,
  EVENT_VIA,
  HOURS_PER_WEEK_MAX,
  HOURS_PER_WEEK_MIN,
  INTERVIEW_DURATION_MAX,
  INTERVIEW_DURATION_MIN,
  INTERVIEW_TYPES,
  JOB_TITLE_MAX,
  PERIOD_NOTE_MAX,
  PRIOR_UNEMPLOYMENT_DAYS_MAX,
  WORK_SCHEDULES,
  OUTREACH_STATUSES,
  TOUCH_KINDS,
  PERSON_NAME_MAX,
  PERSON_ROLE_MAX,
  PERSON_NOTE_MAX,
  PROFILE_URL_MAX,
  TOUCH_NOTE_MAX,
  FIT_ANSWERS,
  WORK_AUTH_NOTE_MAX,
  JOB_EXTRA_URLS_MAX,
  LINKEDIN_COMPANY_URL_MAX,
  SCHOOL_MAX,
} from "@dogear/shared";

// Enum values come from packages/shared, so the database, zod validation,
// and UI can never disagree about what a status is.
export const applicationStatus = pgEnum("application_status", APPLICATION_STATUSES);
export const applicationSource = pgEnum("application_source", APPLICATION_SOURCES);
export const eventVia = pgEnum("event_via", EVENT_VIA);
export const closeReason = pgEnum("close_reason", CLOSE_REASONS);
export const interviewType = pgEnum("interview_type", INTERVIEW_TYPES);
export const authorizationType = pgEnum("authorization_type", AUTHORIZATION_TYPES);
export const authorizationSituation = pgEnum("authorization_situation", AUTHORIZATION_SITUATIONS);
export const workSchedule = pgEnum("work_schedule", WORK_SCHEDULES);
export const calendarColor = pgEnum("calendar_color", CALENDAR_COLORS);
export const calendarBuiltin = pgEnum("calendar_builtin", BUILTIN_CATEGORIES);
export const outreachStatus = pgEnum("outreach_status", OUTREACH_STATUSES);
export const touchKind = pgEnum("touch_kind", TOUCH_KINDS);
export const fitAnswer = pgEnum("fit_answer", FIT_ANSWERS);

// Every timestamp is timestamptz: stored in UTC, converted on display.
const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
// Set on every update by the database clock, like created_at. Not the app
// server's clock (new Date()): if that runs behind the database's, an edit
// can be stamped earlier than the row's creation.
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => sql`now()`);
const n = (value: number) => sql.raw(String(value));

// RLS is enabled with no policies on every table. The API connects as the
// table owner, which bypasses RLS, and does user isolation in code. The
// Supabase Data API (publishable key) can read nothing. Never FORCE RLS.

export const profiles = pgTable("profiles", {
  // Same id as the Supabase auth user. Deleting the user deletes their data.
  id: uuid("id")
    .primaryKey()
    .references(() => authUsers.id, { onDelete: "cascade" }),
  name: text("name"),
  // Migration 0012. "School" in Settings: Suggest people's school search.
  school: text("school"),
  targetRoles: text("target_roles").array().notNull().default([]),
  // The Authorization page shows for everyone until they choose "Not for me".
  authorizationEnabled: boolean("authorization_enabled").notNull().default(true),
  createdAt: createdAt(),
}, (t) => [
  check("profiles_school_length", sql`${t.school} is null or char_length(${t.school}) <= ${n(SCHOOL_MAX)}`),
]).enableRLS();

export const applications = pgTable(
  "applications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    company: text("company").notNull(),
    roleTitle: text("role_title").notNull(),
    jobUrl: text("job_url"),
    source: applicationSource("source"),
    currentStatus: applicationStatus("current_status").notNull().default("saved"),
    // A calendar day, not an instant. mode "string" keeps it as "YYYY-MM-DD"
    // so a JS Date can never shift it to the previous day in another time zone.
    nextFollowUpOn: date("next_follow_up_on", { mode: "string" }),
    notes: text("notes"),
    // Migration 0010. The posting's closing date: a calendar day, like the
    // follow-up date. Null when the user has not entered one.
    closesOn: date("closes_on", { mode: "string" }),
    // The user's own answers about this job, never a fact about the company.
    optFit: fitAnswer("opt_fit").notNull().default("unknown"),
    sponsorship: fitAnswer("sponsorship").notNull().default("unknown"),
    workAuthNote: text("work_auth_note"),
    // Migration 0011. The job's other addresses (an apply form on another
    // address or site), saved tidied; matched by canonical key. Never in the
    // Application shape. At most JOB_EXTRA_URLS_MAX (the API and a CHECK).
    extraUrls: text("extra_urls").array().notNull().default(sql`'{}'::text[]`),
    // Migration 0012. The company's LinkedIn page (Find people), stored
    // normalized by the API: https://www.linkedin.com/company/<slug>/.
    linkedinCompanyUrl: text("linkedin_company_url"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("applications_user_status_idx").on(t.userId, t.currentStatus),
    index("applications_user_follow_up_idx").on(t.userId, t.nextFollowUpOn),
    // The API validates this too; the constraint makes it hold for any writer.
    check(
      "applications_work_auth_note_length",
      sql`${t.workAuthNote} is null or char_length(${t.workAuthNote}) <= ${n(WORK_AUTH_NOTE_MAX)}`,
    ),
    check("applications_extra_urls_max", sql`cardinality(${t.extraUrls}) <= ${n(JOB_EXTRA_URLS_MAX)}`),
    check(
      "applications_linkedin_company_url_shape",
      sql`${t.linkedinCompanyUrl} is null or (${t.linkedinCompanyUrl} like 'https://www.linkedin.com/company/%' and char_length(${t.linkedinCompanyUrl}) <= ${n(LINKEDIN_COMPANY_URL_MAX)})`,
    ),
  ],
).enableRLS();

// Source of truth for history: the timeline and charts read from here.
export const statusEvents = pgTable(
  "status_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    status: applicationStatus("status").notNull(),
    // Defaults to now, but can be set in the past to backfill.
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    note: text("note"),
    via: eventVia("via").notNull().default("manual"),
    // Why it was closed. Optional; only allowed on "closed" events (CHECK below).
    closeReason: closeReason("close_reason"),
    createdAt: createdAt(),
  },
  (t) => [
    index("status_events_application_occurred_idx").on(t.applicationId, t.occurredAt),
    // The API validates this too; the constraint makes it hold for any writer.
    check(
      "status_events_close_reason_only_when_closed",
      sql`${t.closeReason} is null or ${t.status} = 'closed'`,
    ),
  ],
).enableRLS();

// Scheduled interviews for an application: a future (or past) date and time,
// separate from status events, which record when the status changed.
// Ownership goes through the application, like status_events (no user_id).
// The API caps each application at MAX_INTERVIEWS_PER_APPLICATION.
export const interviews = pgTable(
  "interviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    // An exact instant: the date and time, entered in the user's zone.
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
    type: interviewType("type").notNull().default("other"),
    durationMinutes: integer("duration_minutes"),
    // A meeting link or an address. Shown as a link only if it parses as an
    // http(s) URL; otherwise plain text.
    linkOrLocation: text("link_or_location"),
    notes: text("notes"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // "This job's interviews in order" and "the next upcoming one".
    index("interviews_application_scheduled_idx").on(t.applicationId, t.scheduledAt),
    // The API validates this too; the constraint makes it hold for any writer.
    check(
      "interviews_duration_minutes_range",
      sql`${t.durationMinutes} is null or ${t.durationMinutes} between ${sql.raw(String(INTERVIEW_DURATION_MIN))} and ${sql.raw(String(INTERVIEW_DURATION_MAX))}`,
    ),
  ],
).enableRLS();

// Work authorization (immigration data: owner-only, never logged).
// A period of OPT, STEM OPT, CPT or Other. Its limits are not stored: they
// come from packages/shared authorization/rules.ts. Unemployment days are
// derived from periods and jobs, never saved.
export const authorizationPeriods = pgTable(
  "authorization_periods",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    type: authorizationType("type").notNull(),
    // Calendar days ("YYYY-MM-DD"), so no time zone can move them.
    startDate: date("start_date", { mode: "string" }).notNull(),
    // Null while the end date is not known yet.
    endDate: date("end_date", { mode: "string" }),
    note: text("note"),
    // STEM OPT only: the unemployment days used before it, as typed by the
    // user (null = not typed). Used only when no OPT period is paired.
    priorUnemploymentDays: integer("prior_unemployment_days"),
    // CPT only: the employer on the I-20. Null on CPT rows saved before
    // stage 3 (the API requires it on create).
    employer: text("employer"),
    // CPT and pre-completion OPT: full-time or part-time (null elsewhere).
    workSchedule: workSchedule("work_schedule"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("authorization_periods_user_start_idx").on(t.userId, t.startDate),
    check("authorization_periods_prior_days_only_stem", sql`${t.priorUnemploymentDays} is null or ${t.type} = 'stem_opt'`),
    check(
      "authorization_periods_prior_days_range",
      sql`${t.priorUnemploymentDays} is null or ${t.priorUnemploymentDays} between 0 and ${n(PRIOR_UNEMPLOYMENT_DAYS_MAX)}`,
    ),
    // The API validates these too; the constraints make them hold for any writer.
    check("authorization_periods_dates_ordered", sql`${t.endDate} is null or ${t.endDate} >= ${t.startDate}`),
    check("authorization_periods_note_length", sql`${t.note} is null or char_length(${t.note}) <= ${n(PERIOD_NOTE_MAX)}`),
    // Stage 3. Compared as text: Postgres will not use an enum value in the
    // transaction that adds it (pre_completion_opt is added by 0007).
    check("authorization_periods_employer_only_cpt", sql`${t.employer} is null or ${t.type}::text = 'cpt'`),
    check(
      "authorization_periods_employer_length",
      sql`${t.employer} is null or char_length(${t.employer}) between 1 and ${n(EMPLOYER_MAX)}`,
    ),
    check(
      "authorization_periods_schedule_only_scheduled",
      sql`${t.workSchedule} is null or ${t.type}::text in ('cpt', 'pre_completion_opt')`,
    ),
  ],
).enableRLS();

// A job during a period. Ownership goes through the period (no user_id),
// like interviews through applications. No pay amount: only paid or unpaid.
export const employmentRecords = pgTable(
  "employment_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    authorizationPeriodId: uuid("authorization_period_id").notNull(),
    employer: text("employer").notNull(),
    jobTitle: text("job_title"),
    startDate: date("start_date", { mode: "string" }).notNull(),
    // Null = "I still work here".
    endDate: date("end_date", { mode: "string" }),
    hoursPerWeek: integer("hours_per_week").notNull(),
    paid: boolean("paid").notNull(),
    relatedToField: boolean("related_to_field").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // Named by hand: the generated name is 71 characters, and Postgres would
    // silently cut it to 63, out of step with Drizzle's snapshot.
    foreignKey({
      name: "employment_records_period_fk",
      columns: [t.authorizationPeriodId],
      foreignColumns: [authorizationPeriods.id],
    }).onDelete("cascade"),
    index("employment_records_period_start_idx").on(t.authorizationPeriodId, t.startDate),
    check("employment_records_dates_ordered", sql`${t.endDate} is null or ${t.endDate} >= ${t.startDate}`),
    check(
      "employment_records_hours_range",
      sql`${t.hoursPerWeek} between ${n(HOURS_PER_WEEK_MIN)} and ${n(HOURS_PER_WEEK_MAX)}`,
    ),
    check("employment_records_employer_length", sql`char_length(${t.employer}) between 1 and ${n(EMPLOYER_MAX)}`),
    check(
      "employment_records_job_title_length",
      sql`${t.jobTitle} is null or char_length(${t.jobTitle}) <= ${n(JOB_TITLE_MAX)}`,
    ),
  ],
).enableRLS();

// The first-visit setup answers (immigration data, like the periods): one row
// per user, deleted with the profile and by "delete all". A row is either
// answered (situation set) or skipped (skipped_at set). Dates are calendar
// days; null means "I don't know it yet".
export const authorizationSetup = pgTable(
  "authorization_setup",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => profiles.id, { onDelete: "cascade" }),
    situation: authorizationSituation("situation"),
    programEndDate: date("program_end_date", { mode: "string" }),
    requestedStartDate: date("requested_start_date", { mode: "string" }),
    skippedAt: timestamp("skipped_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [check("authorization_setup_answered_or_skipped", sql`${t.situation} is not null or ${t.skippedAt} is not null`)],
).enableRLS();

// Calendar categories: the user's own (name set, builtin null) and one row per
// built-in category the user has recolored (builtin set, name null: the app
// names them, and they can never be renamed or deleted). Colors are one of
// 8 palette keys, never a free value. Created by the API on first read.
export const calendarCategories = pgTable(
  "calendar_categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    builtin: calendarBuiltin("builtin"),
    name: text("name"),
    color: calendarColor("color").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // One row per built-in per user (NULLs are distinct, so own rows are free).
    uniqueIndex("calendar_categories_user_builtin_idx").on(t.userId, t.builtin),
    // Own category names are unique per user, ignoring case.
    uniqueIndex("calendar_categories_user_name_idx").on(t.userId, sql`lower(${t.name})`),
    check(
      "calendar_categories_named_or_builtin",
      sql`(${t.builtin} is null and ${t.name} is not null) or (${t.builtin} is not null and ${t.name} is null)`,
    ),
    check("calendar_categories_name_length", sql`${t.name} is null or char_length(${t.name}) between 1 and ${n(CATEGORY_NAME_MAX)}`),
  ],
).enableRLS();

// The user's own calendar events. The day is a calendar day and the optional
// time a wall-clock time (no time zone): neither ever shifts. Deleting a
// category leaves its events with no category.
export const calendarEvents = pgTable(
  "calendar_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id").references(() => calendarCategories.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    date: date("date", { mode: "string" }).notNull(),
    // Null = all day.
    time: time("time"),
    note: text("note"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("calendar_events_user_date_idx").on(t.userId, t.date),
    check("calendar_events_title_length", sql`char_length(${t.title}) between 1 and ${n(EVENT_TITLE_MAX)}`),
    check("calendar_events_note_length", sql`${t.note} is null or char_length(${t.note}) <= ${n(EVENT_NOTE_MAX)}`),
  ],
).enableRLS();

// --- Outreach ------------------------------------------------------------------
// People contacted about jobs. A person belongs to one user and can be linked
// to several of their jobs (outreach_links). Deleting a job removes its links
// (cascade); the API then deletes, in the same transaction, the user's people
// left with no link. Kept minimal on purpose: no email or phone columns.
export const outreachPeople = pgTable(
  "outreach_people",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    role: text("role"),
    profileUrl: text("profile_url"),
    note: text("note"),
    status: outreachStatus("status").notNull().default("to_contact"),
    // A calendar day (never shifts). "Suggested" until the user sets it by hand.
    followUpOn: date("follow_up_on", { mode: "string" }),
    followUpSuggested: boolean("follow_up_suggested").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("outreach_people_user_follow_up_idx").on(t.userId, t.followUpOn),
    check("outreach_people_name_length", sql`char_length(${t.name}) between 1 and ${n(PERSON_NAME_MAX)}`),
    check("outreach_people_role_length", sql`${t.role} is null or char_length(${t.role}) <= ${n(PERSON_ROLE_MAX)}`),
    check("outreach_people_note_length", sql`${t.note} is null or char_length(${t.note}) <= ${n(PERSON_NOTE_MAX)}`),
    check(
      "outreach_people_profile_url_https",
      sql`${t.profileUrl} is null or (${t.profileUrl} like 'https://%' and char_length(${t.profileUrl}) <= ${n(PROFILE_URL_MAX)})`,
    ),
    check("outreach_people_suggested_needs_date", sql`${t.followUpOn} is not null or not ${t.followUpSuggested}`),
  ],
).enableRLS();

// Which jobs a person is linked to. No user_id: ownership goes through the
// application and the person, both checked in the same statement.
export const outreachLinks = pgTable(
  "outreach_links",
  {
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => outreachPeople.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [
    // Also serves "the people of a job" (application_id first).
    primaryKey({ name: "outreach_links_pkey", columns: [t.applicationId, t.personId] }),
    index("outreach_links_person_idx").on(t.personId),
  ],
).enableRLS();

// What the user did to reach a person: the history on a person's card.
export const outreachTouches = pgTable(
  "outreach_touches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: uuid("person_id")
      .notNull()
      .references(() => outreachPeople.id, { onDelete: "cascade" }),
    kind: touchKind("kind").notNull(),
    occurredOn: date("occurred_on", { mode: "string" }).notNull(),
    replied: boolean("replied").notNull().default(false),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [
    index("outreach_touches_person_occurred_idx").on(t.personId, t.occurredOn),
    check("outreach_touches_note_length", sql`${t.note} is null or char_length(${t.note}) <= ${n(TOUCH_NOTE_MAX)}`),
  ],
).enableRLS();

// Migration 0013. One row per "Suggest people" lookup, for the daily limit
// (per user, rolling 24 hours) and the monthly safety cap (all users). Only
// who and when: nothing about the people searched is ever stored.
export const peopleLookups = pgTable(
  "people_lookups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [
    index("people_lookups_user_created_idx").on(t.userId, t.createdAt),
    index("people_lookups_created_idx").on(t.createdAt),
  ],
).enableRLS();
