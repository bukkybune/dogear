import { z } from "zod";
import { addDays, type CalendarDay } from "./authorization/days";
import { authorizationDaySchema } from "./authorization/schemas";

// Outreach: the people contacted about a job (recruiters, team members,
// hiring managers). Fully manual. A person can be linked to more than one
// job; the screens show them inside a job's drawer. These are other people's
// details, so they are kept minimal (no emails or phone numbers) and are
// deleted when no job uses them any more.

// Display order. The database enum is built from this list.
export const OUTREACH_STATUSES = ["to_contact", "messaged", "replied", "no_reply"] as const;
export const outreachStatusSchema = z.enum(OUTREACH_STATUSES);
export type OutreachStatus = z.infer<typeof outreachStatusSchema>;

// What was done to reach someone (the touches history, slice 2).
export const TOUCH_KINDS = ["connection_request", "message", "email", "call"] as const;
export const touchKindSchema = z.enum(TOUCH_KINDS);
export type TouchKind = z.infer<typeof touchKindSchema>;

// Limits. The lengths are also database CHECKs.
export const PERSON_NAME_MAX = 120;
export const PERSON_ROLE_MAX = 120;
export const PROFILE_URL_MAX = 2048;
export const PERSON_NOTE_MAX = 500;
export const TOUCH_NOTE_MAX = 500;
export const MAX_PEOPLE_PER_APPLICATION = 50;
export const MAX_PEOPLE_PER_USER = 500;
export const MAX_TOUCHES_PER_PERSON = 50;

// For edit schemas: an empty body is a 400 (checked only when every field was
// otherwise valid, like the other edit schemas).
const AT_LEAST_ONE_FIELD = {
  message: "Send at least one field to change.",
  when: (payload: { issues: readonly unknown[] }) => payload.issues.length === 0,
};

const nameSchema = z.string().trim().min(1, "Enter a name.").max(PERSON_NAME_MAX, `At most ${PERSON_NAME_MAX} characters.`);
const roleSchema = z.string().trim().max(PERSON_ROLE_MAX, `At most ${PERSON_ROLE_MAX} characters.`);
const noteSchema = z.string().trim().max(PERSON_NOTE_MAX, `At most ${PERSON_NOTE_MAX} characters.`);
// https only: a profile page, opened in a new tab.
const profileUrlSchema = z
  .url({ protocol: /^https$/, error: "Use a link that starts with https://." })
  .max(PROFILE_URL_MAX, `At most ${PROFILE_URL_MAX} characters.`);

// POST /applications/:id/people: a new person, linked to that job. The user
// comes from the token, never from here; strict, so extra fields (an email,
// a user id) are refused.
export const createPersonSchema = z.strictObject({
  name: nameSchema,
  role: roleSchema.nullish(),
  profileUrl: profileUrlSchema.nullish(),
  note: noteSchema.nullish(),
  status: outreachStatusSchema.default("to_contact"),
});
export type CreatePersonInput = z.input<typeof createPersonSchema>;

// PATCH /people/:id. A missing key leaves a field as is; null clears an
// optional one. The name can be changed but not cleared.
export const updatePersonSchema = z
  .strictObject({
    name: nameSchema.optional(),
    role: roleSchema.nullable().optional(),
    profileUrl: profileUrlSchema.nullable().optional(),
    note: noteSchema.nullable().optional(),
    status: outreachStatusSchema.optional(),
    // Set by hand (no longer "suggested"), or null to clear it.
    followUpOn: authorizationDaySchema.nullable().optional(),
  })
  .refine((fields) => Object.keys(fields).length > 0, AT_LEAST_ONE_FIELD);
export type UpdatePersonInput = z.input<typeof updatePersonSchema>;

// POST /applications/:id/people with { personId }: link someone already
// added (to another of the caller's jobs) to this job. No new person.
export const linkPersonSchema = z.strictObject({ personId: z.uuid() });
export type LinkPersonInput = z.input<typeof linkPersonSchema>;

// GET /people?company=: the caller's people, those at this company first.
export const peopleQuerySchema = z.strictObject({
  company: z.string().trim().max(200).optional(),
});

// One row of GET /people: enough to recognize someone, nothing more.
export type KnownPerson = {
  id: string;
  name: string;
  role: string | null;
  // The companies of the jobs they are linked to.
  companies: string[];
  // Linked to a job at the company asked about.
  atCompany: boolean;
};

export const personIdParamsSchema = z.strictObject({ id: z.uuid() });
// DELETE /applications/:id/people/:personId: remove a person from a job.
export const personParamsSchema = z.strictObject({ id: z.uuid(), personId: z.uuid() });

// --- Touches (slice 2) ---------------------------------------------------------

// A touch happened today or earlier. The server does not know the user's time
// zone, so "today" here is tomorrow in UTC at the latest; the web app checks
// the user's own today.
const utcToday = (): CalendarDay => new Date().toISOString().slice(0, 10);
const touchDaySchema = authorizationDaySchema.refine((day) => day <= addDays(utcToday(), 1), "Cannot be in the future.");
const touchNoteSchema = z.string().trim().max(TOUCH_NOTE_MAX, `At most ${TOUCH_NOTE_MAX} characters.`);

// POST /people/:id/touches. `followUpOn` is the date chosen in the dialog:
// sent only when the user changed the suggestion (it then counts as set by
// hand; null clears it). Left out, the server applies the rules.
export const createTouchSchema = z.strictObject({
  kind: touchKindSchema,
  occurredOn: touchDaySchema,
  replied: z.boolean().default(false),
  note: touchNoteSchema.nullish(),
  followUpOn: authorizationDaySchema.nullable().optional(),
});
export type CreateTouchInput = z.input<typeof createTouchSchema>;

// PATCH /people/:id/touches/:touchId. Edits change the touch only, never the
// person's status or follow-up date.
export const updateTouchSchema = z
  .strictObject({
    kind: touchKindSchema.optional(),
    occurredOn: touchDaySchema.optional(),
    replied: z.boolean().optional(),
    note: touchNoteSchema.nullable().optional(),
  })
  .refine((fields) => Object.keys(fields).length > 0, AT_LEAST_ONE_FIELD);
export type UpdateTouchInput = z.input<typeof updateTouchSchema>;

export const touchParamsSchema = z.strictObject({ id: z.uuid(), touchId: z.uuid() });

export type OutreachTouch = {
  id: string;
  kind: TouchKind;
  occurredOn: string; // YYYY-MM-DD
  replied: boolean;
  note: string | null;
  createdAt: string;
};

// A person as the drawer shows them. No user id.
export type OutreachPerson = {
  id: string;
  name: string;
  role: string | null;
  profileUrl: string | null;
  note: string | null;
  status: OutreachStatus;
  followUpOn: string | null; // YYYY-MM-DD
  followUpSuggested: boolean;
  // How many of the caller's jobs this person is linked to (1 or more).
  jobCount: number;
  // Oldest first (newest last).
  touches: OutreachTouch[];
  createdAt: string;
  updatedAt: string;
};
