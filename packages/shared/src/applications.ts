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
