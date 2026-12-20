// Work authorization rules: the ONE place the app keeps them.
//
// Every number and yes/no the counter uses is here, with the official source
// it rests on and whether that source confirms it. When a rule changes,
// change it here, re-read the sources, and update CHECKED_ON. rules.test.ts
// pins the values so a change is always deliberate.
//
// The app only estimates. SEVIS counts from the employer data reported to it,
// so every screen that shows a number also says to confirm with the DSO.

export const RULES_CHECKED_ON = "2026-12-19";

export type Confirmation = "confirmed" | "partly_confirmed" | "not_confirmed" | "app_choice";

export type Source = { title: string; url: string; updated?: string };

export const SOURCES = {
  regulation: {
    title: "8 CFR 214.2(f)(10), Practical training",
    url: "https://www.ecfr.gov/current/title-8/chapter-I/subchapter-B/part-214/subpart-A/section-214.2",
  },
  unemploymentCounter: {
    title: "SEVIS Help Hub: Unemployment Counter",
    url: "https://studyinthestates.dhs.gov/sevis-help-hub/student-records/fm-student-employment/unemployment-counter",
    updated: "2026-07-27",
  },
  opt: {
    title: "SEVIS Help Hub: F-1 Optional Practical Training (OPT)",
    url: "https://studyinthestates.dhs.gov/sevis-help-hub/student-records/fm-student-employment/f-1-optional-practical-training-opt",
    updated: "2025-05-19",
  },
  stemOpt: {
    title: "SEVIS Help Hub: F-1 STEM Optional Practical Training (OPT) Extension",
    url: "https://studyinthestates.dhs.gov/sevis-help-hub/student-records/fm-student-employment/f-1-stem-optional-practical-training-opt",
    updated: "2026-07-27",
  },
  stemReporting: {
    title: "STEM OPT Hub: Reporting requirements for students",
    url: "https://studyinthestates.dhs.gov/stem-opt-hub/students-stem-opt-reporting-requirements",
    updated: "2026-07-06",
  },
  cpt: {
    title: "SEVIS Help Hub: F-1 Curricular Practical Training (CPT)",
    url: "https://studyinthestates.dhs.gov/sevis-help-hub/student-records/fm-student-employment/f-1-curricular-practical-training-cpt",
    updated: "2026-08-24",
  },
  uscisPolicyManual: {
    title: "USCIS Policy Manual, Volume 2, Part F, Chapter 5: Practical Training",
    url: "https://www.uscis.gov/policy-manual/volume-2-part-f-chapter-5",
  },
  sevpGuidance2010: {
    title: "SEVP Policy Guidance 1004-03 (2010), Update to OPT",
    url: "https://www.ice.gov/doclib/sevis/pdf/opt_policy_guidance_042010.pdf",
    updated: "2010-04-23",
  },
} as const satisfies Record<string, Source>;

export type SourceKey = keyof typeof SOURCES;

type Basis = { status: Confirmation; sources: readonly SourceKey[]; quote?: string; note?: string };

export const AUTHORIZATION_RULES = {
  opt: {
    // Days of unemployment allowed in one post-completion OPT period.
    unemploymentLimitDays: 90,
    // A day counts as employed when the related, qualifying jobs that day add
    // up to at least this many hours a week.
    minHoursPerWeek: 20,
    combineJobs: true,
    unpaidCounts: true,
  },
  stemOpt: {
    // Total for the OPT period plus its STEM extension (90 + 60 more).
    aggregateLimitDays: 150,
    // Each employer on its own must give at least this many hours a week.
    minHoursPerWeek: 20,
    combineJobs: false,
    unpaidCounts: false,
  },
  // No unemployment counter for these.
  cpt: { counter: false },
  other: { counter: false },
  // How days are counted (all types with a counter).
  counting: {
    // Every calendar day counts, weekends included.
    weekendsCount: true,
    // The period's start date is day 1.
    startDateIsDayOne: true,
    // Today counts (SEVIS checks daily; the cautious choice).
    todayCounts: true,
    // Days abroad count unless employed; no separate field.
    daysAbroadCount: true,
    // Cap-gap days are counted like any other day of the OPT period.
    capGapInsideLimit: true,
  },
} as const;

// Why each rule is what it is. Shown nowhere as fact without its status.
export const RULE_BASIS = {
  optLimit: {
    status: "confirmed",
    sources: ["regulation", "unemploymentCounter"],
    quote: "may not accrue an aggregate of more than 90 days of unemployment during any post-completion OPT period",
  },
  stemLimit: {
    status: "confirmed",
    sources: ["regulation", "stemOpt", "stemReporting"],
    quote: "may not accrue an aggregate of more than 150 days of unemployment during a total OPT period",
  },
  weekendsCount: {
    status: "confirmed",
    sources: ["sevpGuidance2010", "unemploymentCounter"],
    quote: "Each day (including weekends) during the period when OPT authorization begins and ends that the student does not have qualifying employment counts as a day of unemployment.",
    note: "The guidance is from 2010; the current counter page says SEVIS will count each day without employer information.",
  },
  startDateIsDayOne: {
    status: "confirmed",
    sources: ["sevpGuidance2010", "unemploymentCounter"],
    quote: "OPT authorization begins on the employment start date shown on the student's EAD.",
  },
  todayCounts: {
    status: "app_choice",
    sources: ["unemploymentCounter"],
    note: "The app counts today, the cautious choice, because SEVIS checks records daily.",
  },
  daysAbroadCount: {
    status: "confirmed",
    sources: ["sevpGuidance2010"],
    quote: "Time spent outside the United States during an approved period of post-completion OPT counts as unemployment",
    note: "Unless employed, including employer-authorized leave or travel for the job.",
  },
  capGapInsideLimit: {
    status: "not_confirmed",
    sources: [],
    note: "No official page read says so; kept as the user's rule. Cap-gap is recorded by extending the OPT end date.",
  },
  relatedToField: {
    status: "confirmed",
    sources: ["regulation", "opt"],
    quote: "directly related to their major area of study",
  },
  optMinHours: {
    status: "confirmed",
    sources: ["opt", "sevpGuidance2010"],
    quote: "must be at least 20 hours per week or full-time",
  },
  optCombineJobs: {
    status: "partly_confirmed",
    sources: ["sevpGuidance2010"],
    note: "Multiple related employers are allowed; that their hours add up to 20 is the usual reading, not a quoted rule.",
  },
  stemMinHoursPerEmployer: {
    status: "confirmed",
    sources: ["regulation", "uscisPolicyManual"],
    quote: "Be employed for no less than 20 hours per week by each qualifying STEM OPT employer",
  },
  optUnpaidCounts: {
    status: "confirmed",
    sources: ["uscisPolicyManual", "sevpGuidance2010"],
    quote: "A student may work as a volunteer or unpaid intern",
  },
  stemUnpaidDoesNotCount: {
    status: "not_confirmed",
    sources: ["regulation", "uscisPolicyManual"],
    note: "The rules require compensation comparable to U.S. workers and a bona fide employer-employee relationship, but no sentence read says unpaid work does not qualify. Kept as the cautious choice: ask your DSO.",
  },
  employerDataDecides: {
    status: "confirmed",
    sources: ["unemploymentCounter", "opt"],
    quote: "A student whose record lacks employer information is considered unemployed.",
  },
  optTwelveMonthsPerLevel: {
    status: "confirmed",
    sources: ["regulation", "uscisPolicyManual"],
    quote: "A student may be authorized 12 months of practical training",
    note: "Another 12 months after changing to a higher educational level. No sentence read says a second OPT at the same level is impossible.",
  },
  stemTwentyFourMonths: {
    status: "confirmed",
    sources: ["regulation", "uscisPolicyManual", "stemOpt"],
    quote: "In no event may a student be authorized for more than two lifetime STEM OPT extensions.",
    note: "24 months each, the second only for a degree at a higher level.",
  },
  prefillEndDate: {
    status: "app_choice",
    sources: [],
    note: "The form suggests start + 12 months - 1 day (STEM: 24 months). The EAD card decides; it can be shorter.",
  },
  stemHintTiming: {
    status: "app_choice",
    sources: [],
    note: "The 150-day total is mentioned only when a STEM OPT period exists or the OPT ends within 120 days.",
  },
  noCptCounter: {
    status: "confirmed",
    sources: ["cpt", "uscisPolicyManual"],
    note: "No source sets an unemployment limit for CPT.",
  },
} as const satisfies Record<string, Basis>;

// How long a period usually runs, used only to PREFILL an empty end date in
// the form (start + months - 1 day). The EAD card decides; the user can
// change it, and only what is in the field is saved.
export const PERIOD_LENGTH_MONTHS = { opt: 12, stem_opt: 24 } as const;

// App choice: mention STEM OPT's 150-day total only when it is relevant, that
// is when a STEM OPT period exists or the OPT ends within this many days.
export const STEM_HINT_DAYS_BEFORE_OPT_END = 120;

// When the page warns. These thresholds are the app's own choice, not
// regulation, and the UI always says so in words, never by color alone.
export const WARNING_THRESHOLDS = {
  // "Getting close" at this many days left or fewer.
  gettingCloseDaysLeft: 30,
  // "Limit at risk" at this many days left or fewer...
  atRiskDaysLeft: 10,
  // ...or while not employed with this many days left or fewer.
  atRiskWhileUnemployedDaysLeft: 30,
} as const;
