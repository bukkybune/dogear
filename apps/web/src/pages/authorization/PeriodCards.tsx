import { useId, useState, type ReactNode } from "react";
import {
  AUTHORIZATION_RULES,
  countingJobs,
  cptNotes,
  explainJob,
  formatMonths,
  fullTimeCpt,
  optMonthsLeftNote,
  optNotPaired,
  preCompletionNotes,
  preCompletionUsed,
  jobPlacement,
  optSummary,
  stemSummary,
  type AuthorizationPeriodWithJobs,
  type CalendarDay,
  type CountedType,
  type CounterStatus,
  type EmploymentRecord,
  type PeriodCount,
  type ScheduleNote,
  type WorkSchedule,
} from "@dogear/shared";
import {
  formatLegalDay,
  formatMonthYear,
  formatRange,
  gapNote,
  periodStatus,
  PLACEMENT_NOTE,
  pluralDays,
  STATUS_TEXT,
  typedDiffersNote,
  TYPE_LABELS,
  verdictLabel,
} from "../../lib/authorization-view";
import { Meter, ToneTag, TwoPartMeter, TypePill } from "./parts";

type Actions = {
  onEditPeriod: (period: AuthorizationPeriodWithJobs) => void;
  onAddJob: (period: AuthorizationPeriodWithJobs) => void;
  onEditJob: (period: AuthorizationPeriodWithJobs, job: EmploymentRecord) => void;
};

// For "Before STEM OPT" when the days are not known yet.
export type StemActions = {
  onTypePriorDays: (period: AuthorizationPeriodWithJobs) => void;
  // Adds the OPT period this STEM period extends (the Add dialog, OPT chosen).
  onAddOpt: (stem: AuthorizationPeriodWithJobs) => void;
};

// Active (sage), Coming up (dashed), Ended (quiet). Words, never color alone.
export const STATUS_TAG: Record<CounterStatus, string> = { running: "Active", not_started: "Coming up", ended: "Ended" };

export function StatusTag({ status }: { status: CounterStatus }) {
  return <span className={`auth-status auth-status--${status}`}>{STATUS_TAG[status]}</span>;
}

// docs/mockups/Authorization · all types, tidier layout: the type, its
// status and Edit on top; the dates on their own line below.
function CardHead({ period, status, onEdit }: { period: AuthorizationPeriodWithJobs; status?: CounterStatus; onEdit: () => void }) {
  return (
    <div className="auth-period-head">
      <TypePill type={period.type} />
      {status && <StatusTag status={status} />}
      <button type="button" className="link-button auth-edit" onClick={onEdit}>
        Edit<span className="visually-hidden"> {formatRange(period.startDate, period.endDate)} period</span>
      </button>
    </div>
  );
}

function DatesLine({ period, extra }: { period: AuthorizationPeriodWithJobs; extra?: ReactNode }) {
  return (
    <p className="auth-period-when">
      <strong>{formatRange(period.startDate, period.endDate)}</strong>
      {extra}
    </p>
  );
}

function DaysWithoutAJob({ count, title }: { count: PeriodCount; title: string }) {
  return (
    <>
      <h3>{title}</h3>
      {count.unemployedRanges.length === 0 ? (
        <p className="auth-small">{count.status === "not_started" ? "Nothing counted yet." : "None so far."}</p>
      ) : (
        <ul className="auth-list">
          {count.unemployedRanges.map((r) => (
            <li key={r.start} className="auth-list-row">
              <span>{formatRange(r.start, r.end)}</span>
              <ToneTag tone="clay">{pluralDays(r.days)}</ToneTag>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

// The latest of two days, the earliest of two (an open end runs on).
const later = (a: CalendarDay, b: CalendarDay) => (a > b ? a : b);
const earlierEnd = (a: CalendarDay | null, b: CalendarDay | null) => (a === null ? b : b === null ? a : a < b ? a : b);

export function JobsSection({
  period,
  type,
  today,
  periods = [],
  fold = false,
  after,
  onAddJob,
  onEditJob,
}: Pick<Actions, "onAddJob" | "onEditJob"> & {
  period: AuthorizationPeriodWithJobs;
  type: CountedType;
  today: CalendarDay;
  periods?: AuthorizationPeriodWithJobs[];
  // Full-size cards (docs/mockups/Authorization · jobs fold inside
  // full-size cards): the list folds behind a "Jobs <count>" row, closed by
  // default. The "Show jobs" rows in Other periods pass false.
  fold?: boolean;
  // Shown under the list when it is open (the STEM job rule).
  after?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  // Shared jobs: this period counts every OPT/STEM job that overlaps it,
  // whichever period it is logged under. Its own jobs first, then the
  // others, each still one record (Edit opens it under its own period).
  const all = [period, ...periods];
  const counting = countingJobs(period, all);
  const ownerOf = (job: EmploymentRecord) => all.find((p) => p.jobs.includes(job)) ?? period;
  const shown = [...period.jobs, ...counting.filter((job) => !period.jobs.includes(job))];
  const counted = { ...period, type, jobs: counting };
  // OPT: the "no jobs yet" wording of the no-jobs state; STEM keeps its own.
  const emptyText =
    type === "opt"
      ? "No jobs yet. Every day counts until you add the jobs you had."
      : "No jobs yet. Add one to stop the count from its start date.";
  const list = (
    <ul className="auth-list auth-jobs">
          {shown.map((job) => {
            const verdict = verdictLabel(explainJob(job, counted, today), job);
            const owner = ownerOf(job);
            const own = owner.id === period.id;
            // Only a job wholly outside its own period gets a note (fix the dates).
            const placement = own ? PLACEMENT_NOTE[jobPlacement(job, period)] : null;
            // Another period's job: only its days inside this period.
            const start = own ? job.startDate : later(job.startDate, period.startDate);
            // An ongoing job reads "present" while this period runs; once the
            // period has ended, it stops at the period's end.
            const end = own
              ? job.endDate
              : job.endDate === null
                ? period.endDate !== null && period.endDate < today
                  ? period.endDate
                  : null
                : earlierEnd(job.endDate, period.endDate);
            return (
              <li key={job.id} className="auth-job">
                <div className="auth-job-top">
                  <p>
                    <strong>{job.employer}</strong>
                    {job.jobTitle && <span className="auth-muted"> · {job.jobTitle}</span>}
                  </p>
                  <span className="auth-job-tags">
                    <ToneTag tone={verdict.tone}>{verdict.text}</ToneTag>
                    {!own && <span className="auth-tag auth-tag--logged">Logged under {TYPE_LABELS[owner.type]}</span>}
                  </span>
                </div>
                <p className="auth-small">
                  {formatRange(start, end, "present")} · {job.hoursPerWeek} hours a week · {job.paid ? "Paid" : "Unpaid"} ·{" "}
                  {job.relatedToField ? "Related to my field of study" : "Not related to my field"}
                </p>
                {placement && <p className="auth-small auth-note">{placement}</p>}
                <button type="button" className="link-button auth-job-edit" onClick={() => onEditJob(owner, job)}>
                  Edit<span className="visually-hidden"> {job.employer}</span>
                </button>
              </li>
            );
          })}
    </ul>
  );
  const addJob = (
    <button type="button" className="link-button" onClick={() => onAddJob(period)}>
      + Add job
    </button>
  );
  if (fold) {
    return (
      <>
        <div className="auth-jobs-fold">
          {shown.length > 0 ? (
            <button type="button" className="auth-jobs-toggle" aria-expanded={open} aria-controls={listId} onClick={() => setOpen((o) => !o)}>
              <span className="auth-caret" aria-hidden="true">
                {open ? "▾" : "▸"}
              </span>
              <span className="auth-jobs-title">Jobs</span>
              <span className="auth-count-pill">{shown.length}</span>
            </button>
          ) : (
            <p className="auth-jobs-toggle auth-jobs-none">
              <span className="auth-jobs-title">Jobs</span>
              <span className="auth-small">None yet</span>
            </p>
          )}
          {addJob}
        </div>
        {open && shown.length > 0 && (
          <div id={listId} className="auth-jobs-open">
            {list}
            {after}
          </div>
        )}
      </>
    );
  }
  return (
    <>
      <div className="auth-jobs-head">
        <h3>Jobs</h3>
        {addJob}
      </div>
      {shown.length === 0 ? <p className="auth-small">{emptyText}</p> : list}
    </>
  );
}

// An OPT over 90 days, on its card and its row, even with a STEM period
// (decided 2026-12-22).
export const optOver90Text = (used: number) =>
  `This OPT reached ${used} days without a qualifying job, over the 90-day limit. Talk to your DSO.`;

// "About 10 months of your 12", or over 12: "About 18 months, more than your 12".
export const preMonthsText = (tenths: number) =>
  tenths > 120 ? `About ${formatMonths(tenths)} months, more than your 12` : `About ${formatMonths(tenths)} months of your 12`;

// When pre-completion OPT used all 12 months (the dialog and the card).
export const ALL_OPT_MONTHS_USED =
  "Your pre-completion OPT used all 12 of your 12 months, so at the same degree level no OPT months are left. Check your EAD card.";

// The OPT card's months-left warning (OPT only, never blocking).
const monthsOf = (tenths: number) => `${formatMonths(tenths)} ${tenths === 10 ? "month" : "months"}`;
export function optMonthsLeftText(note: { optTenths: number; usedTenths: number; leftTenths: number; daysLeft: number }) {
  // "All used" goes by days, like the dialog (12 rounded months can still leave a day).
  if (note.daysLeft === 0) return ALL_OPT_MONTHS_USED;
  const areLeft = note.leftTenths === 10 ? "is left" : "are left";
  return `This OPT is ${monthsOf(note.optTenths)}. Your pre-completion OPT used about ${formatMonths(note.usedTenths)} of your 12, so about ${monthsOf(note.leftTenths)} ${areLeft} at the same degree level. Check your EAD card.`;
}

export function OptPeriodCard({
  period,
  periods = [],
  today,
  onEditPeriod,
  onAddJob,
  onEditJob,
}: Actions & { period: AuthorizationPeriodWithJobs & { type: "opt" }; periods?: AuthorizationPeriodWithJobs[]; today: CalendarDay }) {
  const summary = optSummary(period, today, periods);
  const { count } = summary;
  const monthsLeftNote = optMonthsLeftNote(period, periods, today);

  return (
    <article className="panel auth-period" aria-label={`OPT, ${formatRange(period.startDate, period.endDate)}`}>
      <CardHead period={period} status={count.status} onEdit={() => onEditPeriod(period)} />
      <DatesLine period={period} />
      {monthsLeftNote && <p className="setup-note auth-card-warning">{optMonthsLeftText(monthsLeftNote)}</p>}
      {summary.over > 0 && <p className="auth-small auth-over">{optOver90Text(summary.used)}</p>}

      <p className="auth-period-count">
        <span className="auth-mid-number">
          {summary.used} of {summary.limit} days
        </span>{" "}
        <span className="auth-small">estimate, confirm with your DSO</span>
      </p>
      <Meter value={summary.used} max={summary.limit} label={`${summary.used} of ${summary.limit} days used`} />
      {period.note && <p className="auth-small auth-note">{period.note}</p>}

      {/* Nothing to list before the period starts (the mockup's coming-up card). */}
      {count.status !== "not_started" && <DaysWithoutAJob count={count} title="Days without a job" />}
      <JobsSection period={period} type="opt" today={today} periods={periods} fold onAddJob={onAddJob} onEditJob={onEditJob} />
    </article>
  );
}

export const beforeBlockId = (periodId: string) => `before-block-${periodId}`;

export const STEM_JOB_RULE =
  "On STEM OPT, each employer must give at least 20 hours a week, and unpaid work may not count. Ask your DSO.";

// The STEM OPT card (docs/mockups/Authorization · with STEM OPT, and
// · STEM, days before unknown). The days used before STEM come from the
// paired OPT period, a typed number, or nowhere yet; unknown is never 0.
export function StemPeriodCard({
  period,
  periods,
  today,
  onEditPeriod,
  onAddJob,
  onEditJob,
  onTypePriorDays,
  onAddOpt,
}: Actions &
  StemActions & {
    period: AuthorizationPeriodWithJobs & { type: "stem_opt" };
    periods: AuthorizationPeriodWithJobs[];
    today: CalendarDay;
  }) {
  const summary = stemSummary(period, periods, today);
  const { before, count, stemUsed } = summary;
  const skipped = optNotPaired(period, periods);
  const limit = AUTHORIZATION_RULES.stemOpt.aggregateLimitDays;

  return (
    <article className="panel auth-period" aria-label={`STEM OPT, ${formatRange(period.startDate, period.endDate)}`}>
      <CardHead period={period} status={count.status} onEdit={() => onEditPeriod(period)} />
      <DatesLine period={period} />

      {summary.total !== null ? (
        <>
          <p className="auth-period-count">
            <span className="auth-mid-number">
              {summary.total} of {limit} days
            </span>{" "}
            <span className="auth-small">estimate, confirm with your DSO</span>
          </p>
          <TwoPartMeter before={before.days!} during={stemUsed} max={limit} />
        </>
      ) : (
        <p className="auth-period-count">
          <span className="auth-mid-number">{pluralDays(stemUsed)} used</span>{" "}
          <span className="auth-small">on STEM OPT, estimate, confirm with your DSO</span>
        </p>
      )}
      {period.note && <p className="auth-small auth-note">{period.note}</p>}

      {/* Focusable, so "Add your OPT days" in the summary can bring it into
          view and move focus here, where both choices are. */}
      <section id={beforeBlockId(period.id)} tabIndex={-1} className="auth-before" aria-labelledby={`before-${period.id}`}>
        <h3 id={`before-${period.id}`}>Before STEM OPT</h3>
        {/* An OPT that ended too long before (decided 2026-12-22): say why it is not used. */}
        {skipped?.endDate && (
          <p className="auth-small auth-note">
            Your OPT that ended {formatMonthYear(skipped.endDate)} is not counted here because it ended more than 180 days before STEM OPT
            starts.
          </p>
        )}
        {before.source === "unknown" ? (
          <>
            <div className="auth-before-row">
              <strong>Not known yet</strong>
              <ToneTag tone="neutral">Needed for days left</ToneTag>
            </div>
            <p className="auth-small">The {limit} days include the days you used on OPT. Add either of these:</p>
            <p className="auth-before-actions">
              <button type="button" className="link-button" onClick={() => onAddOpt(period)}>
                Add my OPT period
              </button>
              <button type="button" className="link-button" onClick={() => onTypePriorDays(period)}>
                Type the number of days
              </button>
            </p>
            <p className="auth-small">Not sure? Ask your DSO. They can see it in SEVIS.</p>
          </>
        ) : (
          <>
            <div className="auth-before-row">
              <span className="auth-before-days">{pluralDays(before.days)}</span>
              <ToneTag tone="sage">{before.source === "paired_opt" ? "From your OPT period" : "You entered this"}</ToneTag>
            </div>
            {before.source === "paired_opt" ? (
              <p className="auth-small">
                {formatRange(before.opt.startDate, before.opt.endDate)}
              </p>
            ) : (
              <p className="auth-small">
                <button type="button" className="link-button" onClick={() => onTypePriorDays(period)}>
                  Change
                </button>
              </p>
            )}
            {before.source === "paired_opt" && before.typedDays !== null && summary.notes.includes("typed_differs") && (
              <p className="auth-small auth-note">{typedDiffersNote(before.days, before.typedDays)}</p>
            )}
          </>
        )}
        {summary.notes.includes("gap") && <p className="auth-small auth-note">{gapNote(summary.gapDays)}</p>}
      </section>

      {count.status !== "not_started" && <DaysWithoutAJob count={count} title="Days without a job on STEM OPT" />}
      <JobsSection
        period={period}
        type="stem_opt"
        today={today}
        periods={periods}
        fold
        after={<p className="auth-small auth-stem-rule">{STEM_JOB_RULE}</p>}
        onAddJob={onAddJob}
        onEditJob={onEditJob}
      />
    </article>
  );
}

// --- Stage 3: CPT, pre-completion OPT, Other ---------------------------------------

export const SCHEDULE_TEXT: Record<WorkSchedule, string> = { full_time: "Full-time", part_time: "Part-time" };

// Jobs saved on a CPT or Other period before jobs were limited to OPT and
// STEM OPT: kept and shown in that period's Edit dialog, never counted.
export const OLD_JOBS_NOTE = "Saved before jobs were only for OPT and STEM OPT. Not counted.";

const dayOrOpen = (day: CalendarDay | null) => (day === null ? "no end date" : formatLegalDay(day));

// Soft notes: never blocking, never errors. The same words on the cards
// and in the survey's forms.
export function scheduleNoteText(note: ScheduleNote, type: "cpt" | "pre_completion_opt"): string {
  if (note.kind === "ends_after_program_end") {
    return type === "cpt"
      ? `CPT happens before your program end date (${formatLegalDay(note.programEnd)}). Check the dates on your I-20.`
      : `Pre-completion OPT happens before your program end date (${formatLegalDay(note.programEnd)}). Check the dates on your EAD card.`;
  }
  return `This CPT overlaps your OPT period (${formatLegalDay(note.opt.startDate)} to ${dayOrOpen(note.opt.endDate)}). CPT happens before your program end date. Check the dates on your I-20.`;
}

function ScheduleNotes({ notes, type }: { notes: ScheduleNote[]; type: "cpt" | "pre_completion_opt" }) {
  if (notes.length === 0) return null;
  return (
    <>
      {notes.map((note) => (
        <p key={note.kind} className="auth-small auth-note">
          {scheduleNoteText(note, type)}
        </p>
      ))}
    </>
  );
}

type NoCounterProps = {
  period: AuthorizationPeriodWithJobs;
  periods: AuthorizationPeriodWithJobs[];
  today: CalendarDay;
  programEnd: CalendarDay | null;
} & Pick<Actions, "onEditPeriod">;


// docs/mockups/Authorization · all types, tidier layout (the CPT card). No
// counter, ever: the employer and schedule as on the I-20, and the days of
// full-time CPT this period adds to the total (through today).
export function CptPeriodCard({ period, periods, today, programEnd, onEditPeriod }: NoCounterProps) {
  const range = formatRange(period.startDate, period.endDate);
  const days = fullTimeCpt([period], today).days;
  return (
    <article className="panel auth-period" aria-label={`CPT, ${range}`}>
      <CardHead period={period} status={periodStatus(period, today)} onEdit={() => onEditPeriod(period)} />
      <p className="auth-cpt-employer">{period.employer ? <strong>{period.employer}</strong> : <span>Employer not added</span>}</p>
      <p className="auth-small auth-cpt-when">
        {range} · {period.workSchedule ? SCHEDULE_TEXT[period.workSchedule] : "Full-time or part-time: not set"}
      </p>
      {period.workSchedule === "full_time" && (
        <p className="auth-period-count">
          <span className="auth-mid-number">{pluralDays(days)}</span> <span className="auth-small">of full-time CPT in this period</span>
        </p>
      )}
      {period.note && <p className="auth-small auth-note">{period.note}</p>}
      <ScheduleNotes notes={cptNotes(period, periods, programEnd)} type="cpt" />
    </article>
  );
}

export const PRE_COMPLETION_TEXT =
  "At the same degree level, pre-completion OPT is taken off your 12 months of OPT. Part-time counts as half. Your EAD card shows your real end date.";

// Pre-completion OPT, full size: dates, schedule, the months this period
// takes from the 12 (its whole authorized time), never a counter.
export function PreCompletionPeriodCard({ period, today, programEnd, onEditPeriod }: NoCounterProps) {
  const used = preCompletionUsed([period], today);
  return (
    <article className="panel auth-period" aria-label={`Pre-completion OPT, ${formatRange(period.startDate, period.endDate)}`}>
      <CardHead period={period} status={periodStatus(period, today)} onEdit={() => onEditPeriod(period)} />
      <DatesLine
        period={period}
        extra={period.workSchedule && <span className="auth-small"> · {SCHEDULE_TEXT[period.workSchedule]}</span>}
      />
      <p className="auth-period-count">
        <span className="auth-mid-number">{preMonthsText(used?.tenths ?? 0)}</span>{" "}
        <span className="auth-small">estimate, your EAD card decides</span>
      </p>
      <p className="auth-small">{PRE_COMPLETION_TEXT}</p>
      {period.note && <p className="auth-small auth-note">{period.note}</p>}
      <ScheduleNotes notes={preCompletionNotes(period, programEnd)} type="pre_completion_opt" />
    </article>
  );
}

// Other, full size (decided 2026-12-22: any type can be one of the two):
// its status, dates and note. No counter.
export function OtherPeriodCard({ period, today, onEditPeriod }: { period: AuthorizationPeriodWithJobs; today: CalendarDay; onEditPeriod: Actions["onEditPeriod"] }) {
  return (
    <article className="panel auth-period" aria-label={`Other, ${formatRange(period.startDate, period.endDate)}`}>
      <CardHead period={period} status={periodStatus(period, today)} onEdit={() => onEditPeriod(period)} />
      <DatesLine period={period} />
      {period.note && <p className="auth-small auth-note">{period.note}</p>}
    </article>
  );
}
