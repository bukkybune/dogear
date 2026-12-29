import { z } from "zod";
import type { OutreachPerson } from "./outreach";
import { linkedInCompanyPage } from "./outreach/people-search";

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

// What a client may say it is. "email" is only for the Gmail parser (v2),
// which runs on the server. A label only: it never grants or limits access.
export const CLIENT_VIA = ["manual", "extension"] as const;

export const clientViaSchema = z.enum(CLIENT_VIA);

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

// Work authorization fit: the user's own answers about a job ("Open to OPT or
// STEM OPT?", "Visa sponsorship?"), never a fact about the company. Unknown
// is the default and a real answer, so it is not cleared with null.
export const FIT_ANSWERS = ["yes", "no", "unknown"] as const;
export const fitAnswerSchema = z.enum(FIT_ANSWERS);
export type FitAnswer = z.infer<typeof fitAnswerSchema>;
export const WORK_AUTH_NOTE_MAX = 500;

export const COMPANY_MAX = 200;
export const ROLE_TITLE_MAX = 200;
export const JOB_URL_MAX = 2048;
export const NOTES_MAX = 5000;
export const NOTE_MAX = 1000;

// Clocks on phones and laptops drift. Allow an "occurred at" a few minutes
// ahead of the server so "just now" from a slightly fast clock is accepted.
export const FUTURE_TOLERANCE_MS = 5 * 60 * 1000;

// For edit schemas: an empty body is a 400. Checked only when every field
// was otherwise valid, so a body with just an unknown key (say, "status")
// gets "Not an allowed field", not also a misleading "send at least one field".
const AT_LEAST_ONE_FIELD = {
  message: "Send at least one field to change.",
  when: (payload: { issues: readonly unknown[] }) => payload.issues.length === 0,
};

const requiredText = (max: number) => z.string().trim().min(1, "Required.").max(max);

// http(s) only: a `javascript:` link would run code when clicked in the Tracker.
const jobUrlSchema = z
  .url({ protocol: /^https?$/, error: "Use a link that starts with http:// or https://." })
  .max(JOB_URL_MAX);

// The company's LinkedIn page (Find people): pasted in Edit or read by the
// extension from a LinkedIn job page. Stored normalized
// (https://www.linkedin.com/company/<slug>/); blank or null clears it.
export const LINKEDIN_COMPANY_URL_MAX = 2048;
export const linkedinCompanyUrlSchema = z
  .string()
  .trim()
  .max(LINKEDIN_COMPANY_URL_MAX)
  .refine((value) => value === "" || linkedInCompanyPage(value) !== null, "Use the company's LinkedIn page, like https://www.linkedin.com/company/acme.")
  .transform((value) => (value === "" ? null : linkedInCompanyPage(value)));

// A moment in time with an explicit offset, e.g. 2026-12-01T10:00:00Z.
// Can be in the past (backfilling) but not meaningfully in the future.
export const occurredAtSchema = z.iso
  .datetime({ offset: true })
  .refine((value) => Date.parse(value) <= Date.now() + FUTURE_TOLERANCE_MS, "Cannot be in the future.");

// A calendar day, YYYY-MM-DD. Not a timestamp, so it never shifts across time zones.
const calendarDaySchema = z.iso.date();

// The fit note: trimmed; blank counts as none.
const workAuthNoteSchema = z
  .string()
  .trim()
  .max(WORK_AUTH_NOTE_MAX)
  .transform((value) => value || null);

// --- Interviews -------------------------------------------------------------

export const INTERVIEW_MAX_YEARS_AHEAD = 2;
export const LINK_OR_LOCATION_MAX = 2048;

// The latest allowed interview time: the same moment, two calendar years on.
export function interviewLatestAllowed(now: Date = new Date()): Date {
  const limit = new Date(now);
  limit.setUTCFullYear(limit.getUTCFullYear() + INTERVIEW_MAX_YEARS_AHEAD);
  return limit;
}

// When an interview is (or was). Past times are fine (recording one that
// happened); the future is capped to catch typos like 2207.
const scheduledAtSchema = z.iso
  .datetime({ offset: true })
  .refine(
    (value) => Date.parse(value) <= interviewLatestAllowed().getTime(),
    `Must be within ${INTERVIEW_MAX_YEARS_AHEAD} years from now.`,
  );

const durationMinutesSchema = z
  .number()
  .int()
  .min(INTERVIEW_DURATION_MIN)
  .max(INTERVIEW_DURATION_MAX);

// A meeting link or an address: free text. The UI shows it as a link only
// when it parses as an http(s) URL.
const linkOrLocationSchema = z.string().trim().max(LINK_OR_LOCATION_MAX);

export const createInterviewSchema = z.strictObject({
  scheduledAt: scheduledAtSchema,
  type: interviewTypeSchema.default("other"),
  durationMinutes: durationMinutesSchema.nullish(),
  linkOrLocation: linkOrLocationSchema.nullish(),
  notes: z.string().trim().max(NOTES_MAX).nullish(),
});

export type CreateInterviewInput = z.input<typeof createInterviewSchema>;

// Same allowlist; a missing key leaves a field as is, null clears an optional
// one. scheduledAt and type can be changed but not cleared.
export const updateInterviewSchema = z
  .strictObject({
    scheduledAt: scheduledAtSchema.optional(),
    type: interviewTypeSchema.optional(),
    durationMinutes: durationMinutesSchema.nullable().optional(),
    linkOrLocation: linkOrLocationSchema.nullable().optional(),
    notes: z.string().trim().max(NOTES_MAX).nullable().optional(),
  })
  .refine((fields) => Object.keys(fields).length > 0, AT_LEAST_ONE_FIELD);

export type UpdateInterviewInput = z.input<typeof updateInterviewSchema>;

export const interviewParamsSchema = z.strictObject({ id: z.uuid(), interviewId: z.uuid() });

// The statuses where Add job offers "Next interview".
export const STATUSES_WITH_INTERVIEWS = ["screen", "interview"] as const;

// --- Applications -----------------------------------------------------------

// strictObject rejects unknown keys. A body that includes `userId` (or any
// field we do not expect) is a 400, never silently accepted or ignored.
export const createApplicationSchema = z
  .strictObject({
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
    // The posting's closing date (a calendar day), and the fit answers.
    closesOn: calendarDaySchema.nullish(),
    optFit: fitAnswerSchema.optional(),
    sponsorship: fitAnswerSchema.optional(),
    workAuthNote: workAuthNoteSchema.nullish(),
    linkedinCompanyUrl: linkedinCompanyUrlSchema.nullish(),
    // Optional first interview, created in the same transaction. Only for
    // Screen and Interview, where the form offers it.
    nextInterview: createInterviewSchema.optional(),
    // Who created it: the web app (manual) or the Chrome extension.
    via: clientViaSchema.default("manual"),
  })
  .refine(
    (input) =>
      input.nextInterview === undefined ||
      (STATUSES_WITH_INTERVIEWS as readonly string[]).includes(input.status),
    { path: ["nextInterview"], message: "Only allowed when the status is screen or interview." },
  );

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
    closesOn: calendarDaySchema.nullable().optional(),
    optFit: fitAnswerSchema.optional(),
    sponsorship: fitAnswerSchema.optional(),
    workAuthNote: workAuthNoteSchema.nullable().optional(),
    linkedinCompanyUrl: linkedinCompanyUrlSchema.nullable().optional(),
  })
  .refine((fields) => Object.keys(fields).length > 0, AT_LEAST_ONE_FIELD);

export type UpdateApplicationInput = z.input<typeof updateApplicationSchema>;

export const updateStatusSchema = z
  .strictObject({
    status: applicationStatusSchema,
    // When the change happened. Defaults to now; can be backfilled.
    occurredAt: occurredAtSchema.optional(),
    note: z.string().trim().max(NOTE_MAX).nullish(),
    // Only with status "closed". The database enforces this too (CHECK).
    closeReason: closeReasonSchema.nullish(),
    via: clientViaSchema.default("manual"),
  })
  .refine((input) => input.closeReason == null || input.status === "closed", {
    path: ["closeReason"],
    message: "Only allowed when the status is closed.",
  });

export type UpdateStatusInput = z.input<typeof updateStatusSchema>;

// Edit a timeline entry. Status is not editable (move status instead); a
// missing key leaves a field as is, null clears the note.
export const updateEventSchema = z
  .strictObject({
    occurredAt: occurredAtSchema.optional(),
    note: z.string().trim().max(NOTE_MAX).nullable().optional(),
  })
  .refine((fields) => Object.keys(fields).length > 0, AT_LEAST_ONE_FIELD);

export type UpdateEventInput = z.input<typeof updateEventSchema>;

// Route params. A malformed id is treated as "not found", not a 400: from the
// client's point of view there is no such application either way.
export const applicationIdParamsSchema = z.strictObject({ id: z.uuid() });
export const eventParamsSchema = z.strictObject({ id: z.uuid(), eventId: z.uuid() });

export const LIST_LIMIT_DEFAULT = 200;
export const LIST_LIMIT_MAX = 500;

export const listApplicationsQuerySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(LIST_LIMIT_MAX).default(LIST_LIMIT_DEFAULT),
  // Only jobs at this status (the extension's "Is this one of your saved jobs?").
  status: applicationStatusSchema.optional(),
  // Opaque token from the previous page's nextCursor. Pages follow creation
  // order (newest first), which never changes, so activity between page
  // requests cannot make a job skip a page or appear twice.
  cursor: z.string().min(1).max(500).optional(),
});

// POST /applications/match (Chrome extension): is the page the user is on a
// job they already saved? The user comes from the token, never from here.
export const applicationMatchSchema = z.strictObject({
  url: jobUrlSchema,
  company: z.string().trim().max(COMPANY_MAX).optional(),
  roleTitle: z.string().trim().max(ROLE_TITLE_MAX).optional(),
});

export type ApplicationMatchInput = z.input<typeof applicationMatchSchema>;

// POST /applications/:id/urls (Chrome extension): another address for a job
// (an apply form on another address or site), so the page is recognized next
// time. Matching compares canonical keys (cleanJobUrl); the address is saved
// tidied (tidyJobUrl). At most JOB_EXTRA_URLS_MAX per job (API and a CHECK).
export const JOB_EXTRA_URLS_MAX = 10;
export const addJobUrlSchema = z.strictObject({ url: jobUrlSchema });
export type AddJobUrlInput = z.input<typeof addJobUrlSchema>;
export type JobUrlsResponse = { urls: string[] };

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
  // The posting's closing date ("YYYY-MM-DD"), or null.
  closesOn: string | null;
  // The user's own answers (never a fact about the company) and a note.
  optFit: FitAnswer;
  sponsorship: FitAnswer;
  workAuthNote: string | null;
  // The company's LinkedIn page, normalized, or null (Find people).
  linkedinCompanyUrl: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ApplicationListItem = Application & {
  // Derived, not stored: the latest status event's occurredAt. Powers
  // "days since activity" and the "no reply" flag (isNoReply).
  lastActivityAt: string;
  // Derived: the earliest interview that has not happened yet, or null.
  nextInterview: { scheduledAt: string; type: InterviewType } | null;
  // Derived: how many people (Outreach) are linked to this job.
  peopleCount: number;
};

export type Interview = {
  id: string;
  scheduledAt: string;
  type: InterviewType;
  durationMinutes: number | null;
  linkOrLocation: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ApplicationList = {
  // Newest created first (a stable order for paging). Clients sort for display.
  applications: ApplicationListItem[];
  // True when there are more pages; pass nextCursor to get the next one.
  hasMore: boolean;
  nextCursor: string | null;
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

// One application with its full history, oldest event first, its
// interviews, earliest first, and its people (Outreach), first added first.
export type ApplicationWithTimeline = Application & {
  timeline: StatusEvent[];
  interviews: Interview[];
  people: OutreachPerson[];
};

// Error body shared by every API error.
export type ApiErrorBody = {
  error: {
    code: string;
    message: string;
    fields?: { path: string; message: string }[];
  };
};

// The match result: the same link ("link"), or the same company with a close
// title ("similar", which the user must confirm). null when neither.
export type ApplicationMatchResponse = {
  match: { kind: "link" | "similar"; application: Application } | null;
};
