import type { ApplicationStatus } from "@dogear/shared";

// The status names, as the web app shows them (apps/web/src/lib/labels.ts).
export const STATUS_LABELS: Record<ApplicationStatus, string> = {
  saved: "Saved",
  applied: "Applied",
  screen: "Screen",
  interview: "Interview",
  offer: "Offer",
  closed: "Closed",
};

// The main button in "Already saved". Offer and Closed have none: what comes
// next is not one obvious step.
export const NEXT_STATUS: Partial<Record<ApplicationStatus, ApplicationStatus>> = {
  saved: "applied",
  applied: "screen",
  screen: "interview",
  interview: "offer",
};
