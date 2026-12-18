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
