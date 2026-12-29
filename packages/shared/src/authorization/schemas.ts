// Request schemas and response types for the Authorization routes. The API
// validates every body with these; the web app checks its forms with the
// same ones. Strict objects: an unknown key (say, userId) is a 400.
import { z } from "zod";
import {
  AUTHORIZATION_DATE_MAX,
  AUTHORIZATION_DATE_MIN,
  AUTHORIZATION_SITUATIONS,
  AUTHORIZATION_TYPES,
  EMPLOYER_MAX,
  HOURS_PER_WEEK_MAX,
  HOURS_PER_WEEK_MIN,
  JOB_TITLE_MAX,
  PERIOD_NOTE_MAX,
  PRIOR_UNEMPLOYMENT_DAYS_MAX,
  WORK_SCHEDULES,
  type AuthorizationSituation,
  type AuthorizationType,
  type WorkSchedule,
} from "./constants";
import { isCalendarDay, type CalendarDay } from "./days";

export const authorizationTypeSchema = z.enum(AUTHORIZATION_TYPES);

// A real calendar day in a sane range. A fixed range (not "N years from
// today") keeps validation independent of the server's clock.
export const authorizationDaySchema = z
  .string()
  .refine(isCalendarDay, "Use a date like 2026-10-01.")
  .refine(
    (day) => day >= AUTHORIZATION_DATE_MIN && day <= AUTHORIZATION_DATE_MAX,
    `Use a date between ${AUTHORIZATION_DATE_MIN.slice(0, 4)} and ${AUTHORIZATION_DATE_MAX.slice(0, 4)}.`,
  );

// Optional text: trimmed, and blank means none (stored as null).
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === "" ? null : value));

const AT_LEAST_ONE_FIELD = {
  message: "Send at least one field to change.",
  when: (payload: { issues: readonly unknown[] }) => payload.issues.length === 0,
};

// End on or after start, when both are in the same body. On a PATCH that
// sends only one of them, the API checks the merged values (and the database
// CHECK backs it up).
const endNotBeforeStart = {
  path: ["endDate"],
  message: "The end date cannot be before the start date.",
};
const datesOrdered = (input: { startDate?: CalendarDay; endDate?: CalendarDay | null }) =>
  !input.startDate || !input.endDate || input.endDate >= input.startDate;

// --- Periods ---------------------------------------------------------------

// Days used before a STEM period, typed by the user (STEM OPT only).
export const priorUnemploymentDaysSchema = z
  .number()
  .int("Use a whole number of days.")
  .min(0, "Use 0 or more.")
  .max(PRIOR_UNEMPLOYMENT_DAYS_MAX, "OPT allows at most 90 days. If you had more, talk to your DSO.");

const priorDaysOnlyForStem = {
  path: ["priorUnemploymentDays"],
  message: "Only for STEM OPT periods.",
};
const priorDaysFitType = (input: { type?: AuthorizationType; priorUnemploymentDays?: number | null }) =>
  input.priorUnemploymentDays === undefined ||
  input.priorUnemploymentDays === null ||
  input.type === undefined ||
  input.type === "stem_opt";

// CPT: the employer and full-time or part-time, as on the I-20 (stage 3).
// Pre-completion OPT: full-time or part-time. Required on create; periods
// saved before stage 3 may lack them, and an edit can set but never clear.
const periodEmployerSchema = z.string().trim().min(1, "Enter the employer.").max(EMPLOYER_MAX, `At most ${EMPLOYER_MAX} characters.`);
const workScheduleSchema = z.enum(WORK_SCHEDULES, "Choose full-time or part-time.");

const employerOnlyForCpt = { path: ["employer"], message: "Only for CPT periods." };
const scheduleOnlyForScheduled = { path: ["workSchedule"], message: "Only for CPT and pre-completion OPT periods." };
export const takesSchedule = (type: AuthorizationType) => type === "cpt" || type === "pre_completion_opt";

export const createPeriodSchema = z
  .strictObject({
    type: authorizationTypeSchema,
    startDate: authorizationDaySchema,
    endDate: authorizationDaySchema.nullish(),
    note: optionalText(PERIOD_NOTE_MAX).nullish(),
    priorUnemploymentDays: priorUnemploymentDaysSchema.nullish(),
    employer: periodEmployerSchema.nullish(),
    workSchedule: workScheduleSchema.nullish(),
  })
  .refine(datesOrdered, endNotBeforeStart)
  .refine((input) => input.priorUnemploymentDays == null || input.type === "stem_opt", priorDaysOnlyForStem)
  .refine((input) => input.employer == null || input.type === "cpt", employerOnlyForCpt)
  .refine((input) => input.workSchedule == null || takesSchedule(input.type), scheduleOnlyForScheduled)
  .refine((input) => input.type !== "cpt" || input.employer != null, { path: ["employer"], message: "Enter the employer." })
  .refine((input) => input.type !== "cpt" || input.endDate != null, { path: ["endDate"], message: "Enter the end date." })
  .refine((input) => !takesSchedule(input.type) || input.workSchedule != null, {
    path: ["workSchedule"],
    message: "Choose full-time or part-time.",
  });

export type CreatePeriodInput = z.input<typeof createPeriodSchema>;

// A missing key leaves a field as is; null clears endDate or note. The type
// can change only while the period has no jobs (checked by the API).
export const updatePeriodSchema = z
  .strictObject({
    type: authorizationTypeSchema.optional(),
    startDate: authorizationDaySchema.optional(),
    endDate: authorizationDaySchema.nullable().optional(),
    note: optionalText(PERIOD_NOTE_MAX).nullable().optional(),
    // When the body has no type, the API checks the period's type.
    priorUnemploymentDays: priorUnemploymentDaysSchema.nullable().optional(),
    // Set or change only; the API checks them against the period's type.
    employer: periodEmployerSchema.optional(),
    workSchedule: workScheduleSchema.optional(),
  })
  .refine((fields) => Object.keys(fields).length > 0, AT_LEAST_ONE_FIELD)
  .refine(datesOrdered, endNotBeforeStart)
  .refine(priorDaysFitType, priorDaysOnlyForStem);

export type UpdatePeriodInput = z.input<typeof updatePeriodSchema>;

// --- Jobs ------------------------------------------------------------------

const hoursPerWeekSchema = z
  .number()
  .int("Use a whole number of hours.")
  .min(HOURS_PER_WEEK_MIN, `At least ${HOURS_PER_WEEK_MIN} hour a week.`)
  .max(HOURS_PER_WEEK_MAX, `At most ${HOURS_PER_WEEK_MAX} hours a week.`);

const employerSchema = z.string().trim().min(1, "Required.").max(EMPLOYER_MAX);

export const createJobSchema = z
  .strictObject({
    employer: employerSchema,
    jobTitle: optionalText(JOB_TITLE_MAX).nullish(),
    startDate: authorizationDaySchema,
    // Null or missing: "I still work here".
    endDate: authorizationDaySchema.nullish(),
    hoursPerWeek: hoursPerWeekSchema,
    // Required, never guessed: they decide whether the job stops the count.
    paid: z.boolean(),
    relatedToField: z.boolean(),
  })
  .refine(datesOrdered, endNotBeforeStart);

export type CreateJobInput = z.input<typeof createJobSchema>;

export const updateJobSchema = z
  .strictObject({
    employer: employerSchema.optional(),
    jobTitle: optionalText(JOB_TITLE_MAX).nullable().optional(),
    startDate: authorizationDaySchema.optional(),
    endDate: authorizationDaySchema.nullable().optional(),
    hoursPerWeek: hoursPerWeekSchema.optional(),
    paid: z.boolean().optional(),
    relatedToField: z.boolean().optional(),
  })
  .refine((fields) => Object.keys(fields).length > 0, AT_LEAST_ONE_FIELD)
  .refine(datesOrdered, endNotBeforeStart);

export type UpdateJobInput = z.input<typeof updateJobSchema>;

// --- First-visit setup ----------------------------------------------------

// PUT /authorization/setup. Each situation takes only the dates it uses;
// null means "I don't know it yet" (nothing is computed until a real date
// is entered). Or { skipped: true }.
const unknownOrDay = authorizationDaySchema.nullable();

export const setupSchema = z.union([
  z.strictObject({ skipped: z.literal(true) }),
  z.strictObject({
    situation: z.enum(["student", "graduated_not_applied"]),
    programEndDate: unknownOrDay,
  }),
  z.strictObject({
    situation: z.literal("applied_waiting"),
    programEndDate: unknownOrDay,
    requestedStartDate: unknownOrDay,
  }),
  // "I have my EAD" adds an OPT period through the periods route; "On STEM
  // OPT" and "Not sure" take no dates here.
  z.strictObject({ situation: z.enum(["have_ead", "on_stem", "not_sure"]) }),
]);

export type SetupInput = z.input<typeof setupSchema>;

export type AuthorizationSetup = {
  situation: AuthorizationSituation | null; // null when skipped
  programEndDate: CalendarDay | null;
  requestedStartDate: CalendarDay | null;
  skippedAt: string | null;
  updatedAt: string;
};

export const authorizationSituationSchema = z.enum(AUTHORIZATION_SITUATIONS);

// --- Profile toggle --------------------------------------------------------

// PATCH /me: only the Authorization module toggle for now.
// "Your name": templates sign off with it. null clears it.
export const MY_NAME_MAX = 80;
// "School" in Settings: Suggest people's school search. Blank or null clears it.
export const SCHOOL_MAX = 100;
export const updateMeSchema = z
  .strictObject({
    authorizationEnabled: z.boolean().optional(),
    name: z.string().trim().min(1, "Enter your name.").max(MY_NAME_MAX, `At most ${MY_NAME_MAX} characters.`).nullable().optional(),
    school: z
      .string()
      .trim()
      .max(SCHOOL_MAX, `At most ${SCHOOL_MAX} characters.`)
      .transform((value) => value || null)
      .nullable()
      .optional(),
  })
  .refine((fields) => Object.keys(fields).length > 0, { message: "Send at least one field to change." });

export type UpdateMeInput = z.input<typeof updateMeSchema>;

// GET /me and PATCH /me.
export type MeResponse = {
  id: string;
  email: string | null;
  profile: { name: string | null; school: string | null; targetRoles: string[]; authorizationEnabled: boolean; createdAt: string } | null;
  // Suggest people's lookup limit in force (the API's settings), so the web
  // app can word its help before the first search.
  peopleLookups?: { limit: number; periodDays: number };
};

// --- Params ----------------------------------------------------------------

export const periodParamsSchema = z.strictObject({ id: z.uuid() });
export const jobParamsSchema = z.strictObject({ id: z.uuid(), jobId: z.uuid() });

// --- Responses -------------------------------------------------------------

export type EmploymentRecord = {
  id: string;
  employer: string;
  jobTitle: string | null;
  startDate: CalendarDay;
  endDate: CalendarDay | null;
  hoursPerWeek: number;
  paid: boolean;
  relatedToField: boolean;
  createdAt: string;
  updatedAt: string;
};

export type AuthorizationPeriod = {
  id: string;
  type: AuthorizationType;
  startDate: CalendarDay;
  endDate: CalendarDay | null;
  note: string | null;
  // STEM OPT only: days used before it, as typed (null when not typed).
  priorUnemploymentDays: number | null;
  // CPT only (null on periods saved before stage 3).
  employer: string | null;
  // CPT and pre-completion OPT (null elsewhere, and on old CPT rows).
  workSchedule: WorkSchedule | null;
  createdAt: string;
  updatedAt: string;
};

export type AuthorizationPeriodWithJobs = AuthorizationPeriod & { jobs: EmploymentRecord[] };

// GET /authorization: the whole page in one response. No computed numbers:
// the client derives them for its own "today".
export type AuthorizationResponse = {
  enabled: boolean;
  periods: AuthorizationPeriodWithJobs[];
  // The first-visit setup answers; null until answered or skipped.
  setup: AuthorizationSetup | null;
};

// Which period types may not overlap each other (the STEM carry-over pairs a
// STEM period with the OPT right before it, which needs them to be in order).
// Pre-completion OPT joins them (stage 3): "Periods of OPT cannot overlap."
export const NON_OVERLAPPING_TYPES = ["opt", "stem_opt", "pre_completion_opt"] as const satisfies readonly AuthorizationType[];
