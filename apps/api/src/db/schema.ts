import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { authUsers } from "drizzle-orm/supabase";
import {
  APPLICATION_SOURCES,
  APPLICATION_STATUSES,
  CLOSE_REASONS,
  EVENT_VIA,
  INTERVIEW_DURATION_MAX,
  INTERVIEW_DURATION_MIN,
  INTERVIEW_TYPES,
} from "@dogear/shared";

// Enum values come from packages/shared, so the database, zod validation,
// and UI can never disagree about what a status is.
export const applicationStatus = pgEnum("application_status", APPLICATION_STATUSES);
export const applicationSource = pgEnum("application_source", APPLICATION_SOURCES);
export const eventVia = pgEnum("event_via", EVENT_VIA);
export const closeReason = pgEnum("close_reason", CLOSE_REASONS);
export const interviewType = pgEnum("interview_type", INTERVIEW_TYPES);

// Every timestamp is timestamptz: stored in UTC, converted on display.
const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

// RLS is enabled with no policies on every table. The API connects as the
// table owner, which bypasses RLS, and does user isolation in code. The
// Supabase Data API (publishable key) can read nothing. Never FORCE RLS.

export const profiles = pgTable("profiles", {
  // Same id as the Supabase auth user. Deleting the user deletes their data.
  id: uuid("id")
    .primaryKey()
    .references(() => authUsers.id, { onDelete: "cascade" }),
  name: text("name"),
  targetRoles: text("target_roles").array().notNull().default([]),
  // The Authorization page shows for everyone until they choose "Not for me".
  authorizationEnabled: boolean("authorization_enabled").notNull().default(true),
  createdAt: createdAt(),
}).enableRLS();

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
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index("applications_user_status_idx").on(t.userId, t.currentStatus),
    index("applications_user_follow_up_idx").on(t.userId, t.nextFollowUpOn),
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
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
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
