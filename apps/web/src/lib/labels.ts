import type { ApplicationSource, ApplicationStatus, CloseReason, InterviewType } from "@dogear/shared";

// Display labels for stored values (sentence case). Later, profiles can
// override status labels (profiles.status_labels, postponed until Settings).

export const STATUS_LABELS: Record<ApplicationStatus, string> = {
  saved: "Saved",
  applied: "Applied",
  screen: "Screen",
  interview: "Interview",
  offer: "Offer",
  closed: "Closed",
};

export const SOURCE_LABELS: Record<ApplicationSource, string> = {
  referral: "Referral",
  cold_apply: "Cold apply",
  recruiter: "Recruiter",
};

export const CLOSE_REASON_LABELS: Record<CloseReason, string> = {
  rejected: "Rejected",
  withdrawn: "Withdrawn",
  offer_declined: "Offer declined",
  no_response: "Never heard back",
  other: "Other",
};

export const INTERVIEW_TYPE_LABELS: Record<InterviewType, string> = {
  phone_screen: "Phone screen",
  technical: "Technical",
  behavioral: "Behavioral",
  onsite: "Onsite",
  final: "Final",
  other: "Interview",
};
