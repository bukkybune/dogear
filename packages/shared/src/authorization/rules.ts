// Work authorization rules: the ONE place the app keeps them.
//
// Every number and yes/no the counter uses is here, with the official source
// it rests on and whether that source confirms it. When a rule changes,
// change it here, re-read the sources, and update CHECKED_ON. rules.test.ts
// pins the values so a change is always deliberate.
//
// The app only estimates. SEVIS counts from the employer data reported to it,
// so every screen that shows a number also says to confirm with the DSO.

export const RULES_CHECKED_ON = "2026-12-21";

export type Confirmation = "confirmed" | "partly_confirmed" | "not_confirmed" | "app_choice";

// A source the app links to. `expect` lists phrases the app's rules rely on;
// `pnpm check:rules` fetches the page (or `checkUrl`, a readable copy of the
// same text when the main URL blocks automated readers) and flags any phrase
// that disappeared. `updated` is the page's own "Last updated" date when read.
export type Source = { title: string; url: string; updated?: string; checkUrl?: string; expect?: readonly string[] };

export const SOURCES = {
  regulation: {
    title: "8 CFR 214.2(f), F-1 students (practical training)",
    url: "https://www.ecfr.gov/current/title-8/chapter-I/subchapter-B/part-214/subpart-A/section-214.2",
    // ecfr.gov blocks automated readers; the same text, CFR 2025 edition.
    checkUrl: "https://www.govinfo.gov/content/pkg/CFR-2025-title8-vol1/xml/CFR-2025-title8-vol1-sec214-2.xml",
    expect: [
      "aggregate of more than 90 days of unemployment",
      "aggregate of more than 150 days of unemployment",
      "12 months of practical training",
      "up to 90 days prior to his or her program end date",
      "more than 60 days after the student's program end date",
      "additional 60-day period",
      "two lifetime STEM OPT extensions",
      "less than 20 hours per week",
      "one year or more of full time curricular practical training",
      "only after receiving their Form I-20 or successor form with the DSO endorsement",
      "does not exceed 20 hours a week while school is in session",
    ],
  },
  unemploymentCounter: {
    title: "SEVIS Help Hub: Unemployment Counter",
    url: "https://studyinthestates.dhs.gov/sevis-help-hub/student-records/fm-student-employment/unemployment-counter",
    updated: "2026-07-27",
    expect: ["Count each day without employer information", "which includes any days accrued while on post-completion OPT"],
  },
  opt: {
    title: "SEVIS Help Hub: F-1 Optional Practical Training (OPT)",
    url: "https://studyinthestates.dhs.gov/sevis-help-hub/student-records/fm-student-employment/f-1-optional-practical-training-opt",
    updated: "2025-05-19",
    expect: [
      "can be unemployed for a total of 90 days",
      "Start Date must be on or after the Program End Date",
      "It cannot be more than 60 days after the Program End Date",
      "must not begin working before the start date on the EAD",
      "SEVIS will not allow DSOs to request overlapping segments of OPT",
      "Select if Pre-Completion OPT occurs when school is in session",
      "CPT at another program level does not affect OPT",
    ],
  },
  stemOpt: {
    title: "SEVIS Help Hub: F-1 STEM Optional Practical Training (OPT) Extension",
    url: "https://studyinthestates.dhs.gov/sevis-help-hub/student-records/fm-student-employment/f-1-stem-optional-practical-training-opt",
    updated: "2026-07-27",
    expect: ["can be unemployed for a total of 150 days", "E-Verify"],
  },
  stemReporting: {
    title: "STEM OPT Hub: Reporting requirements for students",
    url: "https://studyinthestates.dhs.gov/stem-opt-hub/students-stem-opt-reporting-requirements",
    updated: "2026-07-06",
    expect: ["additional 60 days of unemployment"],
  },
  viewEmploymentInfo: {
    title: "SEVIS Help Hub: View Employment Information",
    url: "https://studyinthestates.dhs.gov/sevis-help-hub/student-records/fm-student-employment/view-employment-information",
    updated: "2025-04-28",
    expect: ["Not Calculated"],
  },
  cpt: {
    title: "SEVIS Help Hub: F-1 Curricular Practical Training (CPT)",
    url: "https://studyinthestates.dhs.gov/sevis-help-hub/student-records/fm-student-employment/f-1-curricular-practical-training-cpt",
    updated: "2026-08-24",
    expect: [
      "One year of full-time CPT eliminates",
      "CPT must be authorized before the student can begin work",
      "the authorization prints on the student's Form I-20",
      "More than 20 hours per week",
      "Periods of OPT cannot overlap",
    ],
  },
  uscisPolicyManual: {
    title: "USCIS Policy Manual, Volume 2, Part F, Chapter 5: Practical Training",
    url: "https://www.uscis.gov/policy-manual/volume-2-part-f-chapter-5",
    expect: [
      "volunteer or unpaid intern",
      "no less than 20 hours per week by each qualifying STEM OPT employer",
      "deducted from the post-completion OPT authorized period",
      "up to 90 days before the expiration",
      "24 consecutive months",
      "ineligible for post-completion OPT at the same educational level",
      "reduced by 6 months, half of the previously authorized year",
    ],
  },
  sevpGuidance2010: {
    title: "SEVP Policy Guidance 1004-03 (2010), Update to OPT",
    url: "https://www.ice.gov/doclib/sevis/pdf/opt_policy_guidance_042010.pdf",
    updated: "2010-04-23",
    expect: ["Each day (including weekends)"],
  },
  dsRuleQuickFacts: {
    title: "DHS: Final rule establishing a fixed time period of admission (quick facts)",
    url: "https://studyinthestates.dhs.gov/final-rule-establishing-a-fixed-time-period-of-admission-and-an-extension-of-stay-procedure-quick",
    updated: "2026-09-10",
    expect: ["a decrease from the previous 60-day period"],
  },
  cptBroadcast260801: {
    title: "SEVP Broadcast Message 2608-01: Reminder of DSO liability for CPT authorization",
    url: "https://www.ice.gov/doclib/sevis/pdf/bcm260801.pdf",
    updated: "2026-08-12",
    expect: ["enjoined and stayed"],
  },
  cptBroadcast260802: {
    title: "SEVP Broadcast Message 2608-02: Guidance on Curricular Practical Training",
    url: "https://www.ice.gov/doclib/sevis/pdf/bcm_260802.pdf",
    updated: "2026-11-20",
    expect: ["enjoined and stayed"],
  },
  capGapPage: {
    title: "SEVIS Help Hub: F-1 Cap Gap Extension",
    url: "https://studyinthestates.dhs.gov/sevis-help-hub/student-records/fm-status/f-1-cap-gap-extension",
    updated: "2026-11-27",
    expect: [
      "until April 1 of following year",
      "post-completion OPT or STEM extension OPT",
      "Prints a comment on Page 2 of the Form I-20",
    ],
  },
  // The rule that moved cap-gap from October 1 to April 1, read on the
  // Federal Register (GPO text). It took effect after the CFR 2025 edition
  // that `regulation` checks, so that copy still says October 1; govinfo had
  // no 2026 edition of Title 8 on 2026-12-21 (its "most recent" is 2025).
  capGapFinalRule: {
    title: "Federal Register: Modernizing H-1B Requirements final rule (89 FR 103054), effective Jan 17, 2025",
    url: "https://www.federalregister.gov/documents/2024/12/18/2024-29354/modernizing-h-1b-requirements-providing-flexibility-in-the-f-1-program-and-program-improvements",
    checkUrl: "https://www.federalregister.gov/documents/full_text/text/2024/12/18/2024-29354.txt",
    updated: "2025-01-17",
    expect: [
      "This final rule is effective January 17, 2025.",
      "employment authorization granted under 8 CFR 274a.12(c)(3)(i)(B) or (C)",
      "will be automatically extended until April 1 of the fiscal year for which such H-1B status is being requested",
    ],
  },
  optFeeProposal: {
    title: "Study in the States: DHS publishes proposed rule establishing fees for OPT",
    url: "https://studyinthestates.dhs.gov/2026/10/dhs-publishes-proposed-rule-establishing-fees-for-optional-practical-training",
    expect: ["Notice of Proposed Rulemaking"],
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
    note: "No official page read says so; kept as the user's rule. Cap-gap days are counted like any other day of the OPT or STEM OPT period: record cap-gap by extending that period's end date.",
  },
  capGapExtension: {
    status: "confirmed",
    sources: ["capGapPage", "capGapFinalRule"],
    quote: "will be automatically extended until April 1 of the fiscal year for which such H-1B status is being requested",
    note: "Confirmed 2026-12-21. The final rule (89 FR 103054, published Dec 18, 2024, effective Jan 17, 2025) revised 8 CFR 214.2(f)(5)(vi)(A) to April 1, for \"employment authorization granted under 8 CFR 274a.12(c)(3)(i)(B) or (C)\" (post-completion OPT and the STEM OPT extension). The CFR 2025 edition (Jan 1, 2025) predates it, which is why it still said October 1; the later weighted-selection rule (90 FR 60864, effective Feb 27, 2026) does not touch (f)(5). SEVIS Help Hub (updated Nov 27, 2026) agrees: \"Extend work authorization for any approved, post-completion OPT or STEM extension OPT that extends to or beyond April 1\" and \"Prints a comment on Page 2 of the Form I-20.\" No page read says whether a new EAD is issued.",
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
  optAtMostTwelveMonths: {
    status: "confirmed",
    sources: ["regulation", "uscisPolicyManual"],
    quote: "A student may be authorized 12 months of practical training",
    note: "The form warns (never blocks) when an OPT period is longer than 12 months: \"OPT usually lasts 12 months or less. Check your EAD card. If your DSO extended it for an H-1B (cap-gap), check your I-20 and keep your dates.\"",
  },
  stemAtMostTwentyFourMonths: {
    status: "confirmed",
    sources: ["uscisPolicyManual", "regulation"],
    quote: "DHS grants the STEM OPT 24-month extension for a fixed and uninterrupted period of 24 consecutive months.",
    note: "The form warns (never blocks) when a STEM OPT period is longer than 24 months: \"STEM OPT usually lasts 24 months or less. Check your EAD card. If your DSO extended it for an H-1B (cap-gap), check your I-20 and keep your dates.\"",
  },
  periodMaxLength: {
    status: "app_choice",
    sources: [],
    note: "Dogear refuses an OPT period longer than 24 months or a STEM OPT period longer than 36 (12 or 24 months plus room for a cap-gap extension, which can add up to roughly a year, until April 1 of the following year): \"That's longer than any OPT period we know of. Check the dates on your EAD card.\" Not a government rule.",
  },
  prefillEndDate: {
    status: "app_choice",
    sources: [],
    note: "The form suggests start + 12 months - 1 day (STEM: 24 months). The EAD card decides; it can be shorter.",
  },
  stemHintTiming: {
    status: "app_choice",
    sources: [],
    note: "The 150-day total, and the nudge about the STEM OPT window, show only when a STEM OPT period exists or the OPT ends within 90 days (when the STEM window opens).",
  },
  optFilingWindow: {
    status: "confirmed",
    sources: ["regulation"],
    quote: "up to 90 days prior to his or her program end date and no later than 60 days after his or her program end date",
    note: "Also within 30 days of the DSO's recommendation. This is the regulation text in force before the D/S rule; it governs now only if that rule's vacatur stands (see WATCH).",
  },
  optStartWindow: {
    status: "confirmed",
    sources: ["regulation", "opt"],
    quote: "may not request a start date that is more than 60 days after the student's program end date",
  },
  noWorkBeforeEad: {
    status: "confirmed",
    sources: ["regulation", "opt"],
    quote: "The student must not begin working before the start date on the EAD.",
  },
  gracePeriod: {
    status: "confirmed",
    sources: ["regulation"],
    quote: "an additional 60-day period to prepare for departure from the United States or to transfer",
    note: "60 days under the regulation in force before the D/S rule, which would have made it 30 (see WATCH). The app shows the earlier, 30-day date as the target and the 60-day date as the alternative.",
  },
  dayZeroIsProgramEnd: {
    status: "app_choice",
    sources: [],
    note: "For '60 days after the program end date', the end date is day 0, so the last day is end + 60.",
  },
  stemFilingWindow: {
    status: "partly_confirmed",
    sources: ["regulation", "uscisPolicyManual", "stemOpt"],
    quote: "up to 90 days prior to the expiration date of the student's current OPT employment authorization",
    note: "Within 60 days of the DSO's recommendation (regulation). That USCIS must receive it no later than the OPT end date is SEVP guidance, not regulation text.",
  },
  optShorterThan12Months: {
    status: "partly_confirmed",
    sources: ["uscisPolicyManual", "regulation"],
    quote: "the amount of time approved for pre-completion OPT is deducted from the post-completion OPT authorized period",
    note: "Confirmed: pre-completion OPT at the same level is deducted (part-time counts as half, per USCIS's example), and a year of full-time CPT ends eligibility. The 14-month completion window is in the regulation, but no source read says it shortens the period. A late start shortening it: not confirmed.",
  },
  preCompletionNoCounter: {
    status: "confirmed",
    sources: ["viewEmploymentInfo", "regulation"],
    quote: "CPT and Pre-completion OPT will display \"Not Calculated.\"",
  },
  stemGapNotCounted: {
    status: "not_confirmed",
    sources: [],
    note: "Days between the OPT end date and the STEM start date are not counted by Dogear. The page says: \"These N days between your OPT and STEM OPT aren't counted. If your OPT was extended while your STEM application was pending, extend your OPT end date so those days count. Ask your DSO.\"",
  },
  noCptCounter: {
    status: "confirmed",
    sources: ["cpt", "uscisPolicyManual"],
    note: "No source sets an unemployment limit for CPT.",
  },
  // --- Stage 3 (read 2026-12-21). CPT text rests only on the regulation, the
  // USCIS Policy Manual and SEVP pages, never on BCM 2608-01/02 (enjoined).
  cptFullTimeYearEndsOpt: {
    status: "confirmed",
    sources: ["regulation", "uscisPolicyManual", "opt"],
    quote: "Students who have received one year or more of full time curricular practical training are ineligible for post-completion academic training.",
    note: "USCIS: \"ineligible for post-completion OPT at the same educational level\". SEVP OPT page: \"Full-time CPT at a previous school at the same program level counts toward the CPT 12month total affecting OPT. CPT at another program level does not affect OPT.\"",
  },
  cptPartTimeNotAdded: {
    status: "not_confirmed",
    sources: [],
    note: "Every source names only full-time CPT; none says part-time CPT has no effect. Dogear does not add part-time CPT to the total and says to ask the DSO.",
  },
  cptYearDays: {
    status: "app_choice",
    sources: [],
    note: "No source says how SEVIS measures a year of CPT. Dogear counts 365 calendar days of full-time CPT (each day once, through today) as a year, and says \"Getting close\" from 274 days. In a leap year this warns a day early, the cautious side.",
  },
  cptDsoBeforeStart: {
    status: "confirmed",
    sources: ["regulation", "cpt"],
    quote: "A student may begin curricular practical training only after receiving their Form I-20 or successor form with the DSO endorsement.",
    note: "SEVP: \"CPT must be authorized before the student can begin work.\" and \"The student cannot begin work before the CPT start date indicated on the Form I-20.\"",
  },
  cptOnI20: {
    status: "confirmed",
    sources: ["regulation", "cpt"],
    quote: "DSO authorizes CPT in SEVIS, and the authorization prints on the student's Form I-20.",
    note: "Regulation: \"The DSO will indicate whether the training is full-time or part-time, the employer and location, and the employment start and end date.\" No source read names a page of the I-20, so the app never names one.",
  },
  cptFullTimeDefinition: {
    status: "confirmed",
    sources: ["cpt"],
    quote: "Full Time : More than 20 hours per week",
    note: "SEVIS field definitions on the SEVP CPT page: \"Part Time : 20 hours of less per week\".",
  },
  preCompletionDeducted: {
    status: "confirmed",
    sources: ["uscisPolicyManual"],
    quote: "the amount of time approved for pre-completion OPT is deducted from the post-completion OPT authorized period",
    note: "USCIS guidance; not found in the regulation text read, which sets the shared cap (\"A student may be authorized 12 months of practical training\"). Authorized time counts, not time worked. How the EAD end date is set is not stated: the EAD card decides.",
  },
  preCompletionPartTimeHalf: {
    status: "confirmed",
    sources: ["uscisPolicyManual"],
    quote: "the total remaining OPT time still available would be reduced by 6 months, half of the previously authorized year",
    note: "USCIS's example of 1 year of part-time pre-completion OPT. Dogear turns days into months as 12 months = 365 days, shown to one decimal as \"about\".",
  },
  preCompletionPartTimeInSession: {
    status: "confirmed",
    sources: ["regulation", "opt", "uscisPolicyManual"],
    quote: "provided that practical training does not exceed 20 hours a week while school is in session",
    note: "SEVP: \"Part-Time: Select if Pre-Completion OPT occurs when school is in session.\" USCIS: \"Cannot be full-time while school is in session.\"",
  },
  optPeriodsNoOverlap: {
    status: "confirmed",
    sources: ["cpt", "opt"],
    quote: "Periods of OPT cannot overlap.",
    note: "The quote is from the SEVP CPT page's CPT and OPT table. The SEVP OPT page: \"SEVIS will not allow DSOs to request overlapping segments of OPT.\" Dogear refuses overlaps among OPT, STEM OPT and pre-completion OPT.",
  },
  stemPairsRecentOpt: {
    status: "app_choice",
    sources: [],
    note: "Decided 2026-12-22: a STEM OPT period carries over the unemployment days of an OPT period only when that OPT ended at most 180 days before the STEM starts. An older OPT (often another degree) is not counted; the STEM card says so.",
  },
  endedPeriodNoWarning: {
    status: "app_choice",
    sources: [],
    note: "Decided 2026-12-22: an ended period gets no warning except Over the limit (no more days can be added).",
  },
  preCompletionLength: {
    status: "app_choice",
    sources: [],
    note: "Pre-completion OPT reuses the OPT lengths: a soft warning past 12 months (it is part of the 12 months of OPT) and a firm limit at 24. CPT has no length limit beyond the app's date range (2000 to 2100).",
  },
} as const satisfies Record<string, Basis>;

// How long a period usually runs: it PREFILLS an empty OPT or STEM OPT end
// date in the form (start + months - 1 day) and sets the soft "usually lasts"
// warning (pre-completion OPT too, never prefilled; stage 3, an app choice).
// The EAD card decides; only what is in the field is saved.
export const PERIOD_LENGTH_MONTHS = { opt: 12, stem_opt: 24, pre_completion_opt: 12 } as const;

// App choice, not a government rule: the longest period Dogear accepts at
// all (a firm limit, 422 period_too_long). OPT is 12 months and STEM OPT 24,
// but a cap-gap extension can carry either to April 1 of the following year
// (RULE_BASIS.capGapExtension), roughly a year more. So 24 and 36 months.
// Between 12 and 24 (or 24 and 36) months the form only warns.
export const PERIOD_MAX_MONTHS = { opt: 24, stem_opt: 36, pre_completion_opt: 24 } as const; // pre-completion: RULE_BASIS.preCompletionLength

// App choice (decided 2026-12-22, RULE_BASIS.stemPairsRecentOpt): a STEM
// period carries over the days of an OPT only when that OPT ended at most
// this many days before the STEM starts. An older OPT is another chain.
export const STEM_PAIR_MAX_GAP_DAYS = 180;

// App choice (RULE_BASIS.cptYearDays): a year of full-time CPT, and where
// "Getting close" starts.
export const CPT_YEAR_DAYS = 365;
export const CPT_GETTING_CLOSE_DAYS = 274;

// App choice: mention STEM OPT's 150-day total only when it is relevant, that
// is when a STEM OPT period exists or the OPT ends within this many days.
// D-S7: the same 90 days as the STEM filing window (OPT_WINDOWS
// stemFilingDaysBeforeOptEnd), so one date drives the sentence and the nudge.
export const STEM_HINT_DAYS_BEFORE_OPT_END = 90;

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

// Windows around the program end date and the OPT end date. Used by the
// setup survey to show estimates only; the sources are in RULE_BASIS.
export const OPT_WINDOWS = {
  filingDaysBeforeProgramEnd: 90,
  filingDaysAfterProgramEnd: 60,
  filingDaysAfterDsoRecommendation: 30,
  latestStartDaysAfterProgramEnd: 60,
  gracePeriodDays: 60,
  // The grace period under the D/S rule (vacated, could return on appeal).
  // The app shows the date it gives as the conservative target.
  conservativeGracePeriodDays: 30,
  stemFilingDaysBeforeOptEnd: 90,
  stemFilingDaysAfterDsoRecommendation: 60,
} as const;

// --- Pending changes we are watching ------------------------------------------
// Not rules: the app never counts with these. Each says who reports it, so a
// report is never mistaken for an official confirmation.

export type WatchItem = {
  key: string;
  title: string;
  status: string;
  reportedBy: string;
  wouldChange: string;
  checkedOn: string;
  officialSources: readonly SourceKey[];
  // Not official: law firms and universities.
  otherSources: readonly { title: string; url: string }[];
};

export const WATCH: readonly WatchItem[] = [
  {
    key: "durationOfStatusRule",
    title: "Duration of status rule (published July 17, 2026)",
    status: "Vacated by a federal court on Nov 16, 2026. An appeal is possible.",
    reportedBy: "Reported by law firms and universities, not yet confirmed on a government page.",
    wouldChange: "It would have shortened the grace period after a program or OPT from 60 days to 30.",
    checkedOn: "2026-12-20",
    officialSources: ["dsRuleQuickFacts"],
    otherSources: [
      { title: "Stanford Bechtel International Center", url: "https://immigration.stanford.edu/news/duration-status-final-rule-vacated-federal-court" },
      { title: "Clark Hill", url: "https://www.clarkhill.com/news-events/news/court-vacates-f1-j1-duration-of-status-rule/" },
      { title: "National Law Review", url: "https://natlawreview.com/article/federal-court-vacates-dhs-rule-would-have-ended-duration-status-f-1-students" },
    ],
  },
  {
    key: "cptGuidance",
    title: "SEVP guidance on CPT (August 2026)",
    status: "ICE says these notices are on hold by a court order. Ask your DSO.",
    reportedBy: "Reported by ICE (SEVP) on the broadcast messages themselves.",
    wouldChange: "CPT only where the training is required for every student in the program.",
    checkedOn: "2026-12-21",
    // Both PDFs open with ICE's enjoined-and-stayed banner. The court's order
    // is never cited in the app (docs/plans, stage 3, R4).
    officialSources: ["cptBroadcast260801", "cptBroadcast260802"],
    otherSources: [],
  },
  {
    key: "optFees",
    title: "Proposed OPT fees (October 8, 2026)",
    status: "A proposal only. Not in effect.",
    reportedBy: "Reported by DHS (Study in the States).",
    wouldChange: "New fees for OPT and its second year.",
    checkedOn: "2026-12-20",
    officialSources: ["optFeeProposal"],
    otherSources: [],
  },
];

// Maintainer to-dos, printed by `pnpm check:rules`. Never shown in the app
// (WATCH is: it lists pending rule changes for users, not chores for us).
export const RULES_TODO: readonly { source: SourceKey; text: string }[] = [
  { source: "regulation", text: "Switch the regulation source to the 2026 Title 8 edition when govinfo publishes it." },
  // Read 2026-12-21 (current as of Dec 18, 2026): "continues until October 1",
  // against the amended regulation and the Help Hub (April 1). Kept confirmed.
  { source: "uscisPolicyManual", text: "Recheck the USCIS Policy Manual cap-gap section (still says October 1)." },
];

// --- How old the rules are ------------------------------------------------------

// App choice: after this many calendar months the page warns more strongly
// that the rules may have changed.
export const RULES_STALE_AFTER_MONTHS = 3;
