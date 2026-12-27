import type { ApplicationSource, ApplicationStatus, CloseReason, FitAnswer, InterviewType, OutreachStatus, TouchKind } from "@dogear/shared";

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

// Work authorization fit answers (the user's own; never a fact about a company).
export const FIT_LABELS: Record<FitAnswer, string> = {
  yes: "Yes",
  no: "No",
  unknown: "Unknown",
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

// Outreach: where things stand with a person.
export const OUTREACH_STATUS_LABELS: Record<OutreachStatus, string> = {
  to_contact: "To contact",
  messaged: "Messaged",
  replied: "Replied",
  no_reply: "No reply",
};

// Outreach: what was done to reach someone (a person's history).
export const TOUCH_KIND_LABELS: Record<TouchKind, string> = {
  connection_request: "Connection request",
  message: "Message",
  email: "Email",
  call: "Call",
};
