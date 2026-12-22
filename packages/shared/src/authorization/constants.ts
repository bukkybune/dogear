// Work authorization: the values the database, validation and UI share.
// The rules themselves (90, 150, 20 hours...) live in rules.ts, dated and
// sourced; these are only field shapes and the app's own caps.

// New values go at the end: the Postgres enum is extended in place.
export const AUTHORIZATION_TYPES = ["opt", "stem_opt", "cpt", "other", "pre_completion_opt"] as const;
export type AuthorizationType = (typeof AUTHORIZATION_TYPES)[number];

// Full-time or part-time, as the I-20 (CPT) or EAD request (pre-completion
// OPT) records it. No hours number.
export const WORK_SCHEDULES = ["full_time", "part_time"] as const;
export type WorkSchedule = (typeof WORK_SCHEDULES)[number];
// The types that carry a work schedule; only CPT carries an employer.
export const SCHEDULED_TYPES = ["cpt", "pre_completion_opt"] as const satisfies readonly AuthorizationType[];

export const PERIOD_NOTE_MAX = 2000;
export const EMPLOYER_MAX = 200;
export const JOB_TITLE_MAX = 200;
export const HOURS_PER_WEEK_MIN = 1;
export const HOURS_PER_WEEK_MAX = 168;

// Caps, enforced by the API with the parent row locked (like interviews).
export const MAX_PERIODS_PER_USER = 20;
export const MAX_JOBS_PER_PERIOD = 50;

// Every authorization date must fall in this range (a typo guard; zod).
export const AUTHORIZATION_DATE_MIN = "2000-01-01";
export const AUTHORIZATION_DATE_MAX = "2100-12-31";

// "Where are you now?" in the first-visit setup. Stored in
// authorization_setup.situation (null when the user skipped).
export const AUTHORIZATION_SITUATIONS = [
  "student",
  "graduated_not_applied",
  "applied_waiting",
  "have_ead",
  "on_stem",
  "not_sure",
] as const;
export type AuthorizationSituation = (typeof AUTHORIZATION_SITUATIONS)[number];

// "Unemployment days you had already used before this STEM period" (typed
// on a STEM period when no OPT period is paired). At most the OPT limit:
// more than 90 on OPT is a status question for the DSO.
export const PRIOR_UNEMPLOYMENT_DAYS_MAX = 90;
