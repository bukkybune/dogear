import { z } from "zod";

// The single source of truth for application statuses. The database enum,
// the API validation, and the Tracker columns all derive from this list.
// Order matters: it is the left-to-right order of the board columns.
export const APPLICATION_STATUSES = [
  "saved",
  "applied",
  "screen",
  "interview",
  "offer",
  "closed",
] as const;

export const applicationStatusSchema = z.enum(APPLICATION_STATUSES);

export type ApplicationStatus = z.infer<typeof applicationStatusSchema>;

// How the user found the job. Nullable on applications: a one-click save
// from the extension does not know it.
export const APPLICATION_SOURCES = ["referral", "cold_apply", "recruiter"] as const;

export const applicationSourceSchema = z.enum(APPLICATION_SOURCES);

export type ApplicationSource = z.infer<typeof applicationSourceSchema>;

// What created a status event.
export const EVENT_VIA = ["manual", "extension", "email"] as const;

export const eventViaSchema = z.enum(EVENT_VIA);

export type EventVia = z.infer<typeof eventViaSchema>;

// Why an application was closed. Optional, and only on "closed" events.
export const CLOSE_REASONS = [
  "rejected",
  "withdrawn",
  "offer_declined",
  "no_response",
  "other",
] as const;

export const closeReasonSchema = z.enum(CLOSE_REASONS);

export type CloseReason = z.infer<typeof closeReasonSchema>;

// Kinds of interview. "other" is the default when none is chosen.
export const INTERVIEW_TYPES = [
  "phone_screen",
  "technical",
  "behavioral",
  "onsite",
  "final",
  "other",
] as const;

export const interviewTypeSchema = z.enum(INTERVIEW_TYPES);

export type InterviewType = z.infer<typeof interviewTypeSchema>;

// Interview limits. The duration range is also a database CHECK.
export const INTERVIEW_DURATION_MIN = 5;
export const INTERVIEW_DURATION_MAX = 600;
export const MAX_INTERVIEWS_PER_APPLICATION = 50;

// ---------------------------------------------------------------------------
// Request schemas. The API validates every body and query with these; the
// web app can use the same ones to check forms before sending.
// ---------------------------------------------------------------------------

export const COMPANY_MAX = 200;
export const ROLE_TITLE_MAX = 200;
export const JOB_URL_MAX = 2048;
export const NOTES_MAX = 5000;
export const NOTE_MAX = 1000;

// Clocks on phones and laptops drift. Allow an "occurred at" a few minutes
// ahead of the server so "just now" from a slightly fast clock is accepted.
export const FUTURE_TOLERANCE_MS = 5 * 60 * 1000;

const requiredText = (max: number) => z.string().trim().min(1, "Required.").max(max);

// http(s) only: a `javascript:` link would run code when clicked in the Tracker.
const jobUrlSchema = z
  .url({ protocol: /^https?$/, error: "Use a link that starts with http:// or https://." })
  .max(JOB_URL_MAX);

// A moment in time with an explicit offset, e.g. 2026-12-01T10:00:00Z.
// Can be in the past (backfilling) but not meaningfully in the future.
export const occurredAtSchema = z.iso
  .datetime({ offset: true })
  .refine((value) => Date.parse(value) <= Date.now() + FUTURE_TOLERANCE_MS, "Cannot be in the future.");

// A calendar day, YYYY-MM-DD. Not a timestamp, so it never shifts across time zones.
const calendarDaySchema = z.iso.date();

// strictObject rejects unknown keys. A body that includes `userId` (or any
// field we do not expect) is a 400, never silently accepted or ignored.
export const createApplicationSchema = z.strictObject({
  company: requiredText(COMPANY_MAX),
  roleTitle: requiredText(ROLE_TITLE_MAX),
  jobUrl: jobUrlSchema.nullish(),
  source: applicationSourceSchema.nullish(),
  // Lets you add a job you already applied to, not only "saved" ones.
  status: applicationStatusSchema.default("saved"),
  // When that first status happened. Defaults to now on the server.
  occurredAt: occurredAtSchema.optional(),
  nextFollowUpOn: calendarDaySchema.nullish(),
  notes: z.string().trim().max(NOTES_MAX).nullish(),
});

export type CreateApplicationInput = z.input<typeof createApplicationSchema>;

// Fields that PATCH /applications/:id may change, and nothing else. Status is
// not here: it only changes through PATCH /applications/:id/status, so every
// change has a status event. A missing key means "leave as is"; null clears
// an optional field. company and roleTitle can be changed but not cleared.
export const updateApplicationSchema = z
  .strictObject({
    company: requiredText(COMPANY_MAX).optional(),
    roleTitle: requiredText(ROLE_TITLE_MAX).optional(),
    jobUrl: jobUrlSchema.nullable().optional(),
    source: applicationSourceSchema.nullable().optional(),
    nextFollowUpOn: calendarDaySchema.nullable().optional(),
    notes: z.string().trim().max(NOTES_MAX).nullable().optional(),
  })
  .refine((fields) => Object.keys(fields).length > 0, "Send at least one field to change.");

export type UpdateApplicationInput = z.input<typeof updateApplicationSchema>;

export const updateStatusSchema = z
  .strictObject({
    status: applicationStatusSchema,
    // When the change happened. Defaults to now; can be backfilled.
    occurredAt: occurredAtSchema.optional(),
    note: z.string().trim().max(NOTE_MAX).nullish(),
    // Only with status "closed". The database enforces this too (CHECK).
    closeReason: closeReasonSchema.nullish(),
  })
  .refine((input) => input.closeReason == null || input.status === "closed", {
    path: ["closeReason"],
    message: "Only allowed when the status is closed.",
  });

export type UpdateStatusInput = z.input<typeof updateStatusSchema>;

// Route params. A malformed id is treated as "not found", not a 400: from the
// client's point of view there is no such application either way.
export const applicationIdParamsSchema = z.strictObject({ id: z.uuid() });

export const LIST_LIMIT_DEFAULT = 200;
export const LIST_LIMIT_MAX = 500;

export const listApplicationsQuerySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(LIST_LIMIT_MAX).default(LIST_LIMIT_DEFAULT),
});

// ---------------------------------------------------------------------------
// Response types. Timestamps are ISO strings (JSON has no Date type);
// calendar days are YYYY-MM-DD strings.
// ---------------------------------------------------------------------------

export type Application = {
  id: string;
  company: string;
  roleTitle: string;
  jobUrl: string | null;
  source: ApplicationSource | null;
  currentStatus: ApplicationStatus;
  // Derived, not stored on the application: while closed, the most recent
  // close reason recorded since it was last open. Null when not closed or
  // when no reason was given.
  closedReason: CloseReason | null;
  nextFollowUpOn: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ApplicationListItem = Application & {
  // Derived, not stored: the latest status event's occurredAt. Powers
  // "days since activity" and the "no reply" flag (isNoReply).
  lastActivityAt: string;
};

export type ApplicationList = {
  applications: ApplicationListItem[];
  // True when there were more than `limit` applications. Pagination comes later.
  hasMore: boolean;
};

export type StatusEvent = {
  id: string;
  status: ApplicationStatus;
  occurredAt: string;
  note: string | null;
  via: EventVia;
  // The reason recorded on this event (closed events only).
  closedReason: CloseReason | null;
  createdAt: string;
};

// One application with its full history, oldest event first.
export type ApplicationWithTimeline = Application & {
  timeline: StatusEvent[];
};

// Error body shared by every API error.
export type ApiErrorBody = {
  error: {
    code: string;
    message: string;
    fields?: { path: string; message: string }[];
  };
};
