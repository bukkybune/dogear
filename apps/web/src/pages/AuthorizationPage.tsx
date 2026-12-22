import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { fullTimeCpt, rulesAge, setupStage, typeInSentence, type AuthorizationPeriodWithJobs, type AuthorizationType, type EmploymentRecord } from "@dogear/shared";
import { PageHeader } from "../layout/PageHeader";
import { useAuthorization, useSaveSetup } from "../lib/authorization";
import { useSetAuthorizationEnabled } from "../lib/me";
import { buildTimeline, currentPeriod, formatLegalDay, pickFullSize, TYPE_LABELS, type TimelineMode } from "../lib/authorization-view";
import { useLayoutSize } from "../lib/breakpoints";
import { localDay } from "../lib/dates";
import { useToast } from "../lib/toast";
import { useNow } from "../lib/use-now";
import { FormError } from "./FormError";
import {
  JobDialog,
  PeriodDialog,
  RulesDialog,
  type JobDialogState,
  type PeriodDialogState,
} from "./authorization/Dialogs";
import { OtherPeriodsCard } from "./authorization/OtherPeriodsCard";
import {
  beforeBlockId,
  CptPeriodCard,
  OptPeriodCard,
  OtherPeriodCard,
  PreCompletionPeriodCard,
  StemPeriodCard,
} from "./authorization/PeriodCards";
import { CptTotalCard, PreCompletionSummaryCard, ScheduleStandingCard } from "./authorization/ScheduleSummaryCards";
import { SetupFlow } from "./authorization/SetupFlow";
import { SetupSummary } from "./authorization/SetupSummary";
import { StemSummaryCards, SummaryCards } from "./authorization/SummaryCards";
import { TimelineCard } from "./authorization/TimelineCard";

export const ESTIMATE_NOTE = "Estimate only. Always confirm dates and limits with your school's international office (DSO).";

// The estimate note, with when the rules were last checked. Three months
// after that (an app choice, rules.ts) it says so plainly, in words and with
// a stronger color.
function NoteBar({ today }: { today: string }) {
  const age = rulesAge(today);
  const checked = formatLegalDay(age.checkedOn);
  if (age.stale) {
    return (
      <div className="auth-note-bar auth-note-bar--stale" role="note">
        <p>
          <span className="auth-note-icon" aria-hidden="true">!</span>
          <strong>
            These rules were last checked on {checked}, more than 3 months ago, and may have changed. Confirm everything
            with your DSO before relying on these numbers.
          </strong>
        </p>
        <p>{ESTIMATE_NOTE}</p>
      </div>
    );
  }
  return (
    <div className="auth-note-bar" role="note">
      <p>{ESTIMATE_NOTE}</p>
      <p className="auth-note-checked">Rules last checked {checked}.</p>
    </div>
  );
}

// Stage 3: five tiles. Cap-gap is recorded by extending the OPT or STEM OPT
// end date (RULE_BASIS.capGapInsideLimit), so the Other tile no longer
// mentions it.
const TILES: { type: AuthorizationType; text: string }[] = [
  { type: "opt", text: "Post-completion OPT, after you graduate. Tracks your 90 days of unemployment from your EAD start date." },
  { type: "stem_opt", text: "The 24-month extension. Carries over unused OPT days and adds 60, 150 in total." },
  {
    type: "pre_completion_opt",
    text: "OPT before you graduate. No unemployment counter. At the same degree level, it is taken off your 12 months of OPT.",
  },
  { type: "cpt", text: "Curricular practical training. Your DSO authorizes it on your I-20 before you start. No unemployment counter." },
  { type: "other", text: "A pending application, or anything else you want on your timeline." },
];

// Info and resources: how the numbers are worked out, in plain words.
const HOW_DOGEAR_COUNTS = [
  "These are estimates. Confirm them with your DSO.",
  "A period counts only the days inside its own dates, from its start date through today or its end date.",
  "A job counts on every OPT and STEM OPT period its dates touch, whichever period you added it to, under that period's rules.",
  "STEM OPT includes the days used on the OPT just before it, if that OPT ended no more than 180 days before STEM OPT starts. When your OPT period is on file, its days are used instead of a number you typed.",
  "Months of OPT left: 12 months minus the pre-completion OPT that ended before that OPT starts. Part-time counts as half.",
  "A year of full-time CPT is counted as 365 days.",
];

// "Add pre-completion OPT", "Add other": the name as it reads in a sentence.
const addLabel = (type: AuthorizationType) => `Add ${type === "other" ? "other" : typeInSentence(type)}`;

export function AuthorizationPage() {
  const { data, isPending, isError, error, refetch, isFetching } = useAuthorization();
  const setEnabled = useSetAuthorizationEnabled();
  const { showToast } = useToast();
  const navigate = useNavigate();
  // "Today" is the user's own calendar day; refreshed every minute, so the
  // count moves on at midnight on a page left open.
  const today = localDay(useNow());
  // Phone, tablet or desktop (lib/breakpoints.ts): section headings and the
  // "How Dogear counts" fold on phone and tablet (responsive slice 4).
  const size = useLayoutSize();
  const compact = size !== "desktop";
  const [howOpen, setHowOpen] = useState(false);

  const [periodDialog, setPeriodDialog] = useState<PeriodDialogState | null>(null);
  const [jobDialog, setJobDialog] = useState<JobDialogState | null>(null);
  const [showingRules, setShowingRules] = useState(false);
  // The timeline starts "Around today" (12 months back, 24 forward).
  const [timelineMode, setTimelineMode] = useState<TimelineMode>("around");
  const [toggleError, setToggleError] = useState<string | null>(null);
  // The setup dialog. A new key on each opening starts it fresh.
  const [setupOpen, setSetupOpen] = useState(false);
  const [setupKey, setSetupKey] = useState(0);
  const autoOpened = useRef(false);
  const saveSetup = useSaveSetup();

  function openSetup() {
    setSetupKey((k) => k + 1);
    setSetupOpen(true);
  }

  // First visit: nothing saved and nothing added. Opens once per visit, and
  // only on data fetched for this visit (never on an old cached answer).
  const firstVisit =
    !isFetching && data?.enabled === true && data.periods.length === 0 && setupStage(data.setup, []).stage === "ask";
  useEffect(() => {
    if (firstVisit && !autoOpened.current) {
      autoOpened.current = true;
      openSetup();
    }
  }, [firstVisit]);

  // Escape, the backdrop, × or "Skip for now". Before anything is answered
  // that is a skip, saved so the dialog does not come back by itself. When
  // reopened to change saved answers, it only closes: the answers stay.
  function dismissSetup() {
    if (!setupOpen) return; // already closed (after Save, the close event comes too)
    setSetupOpen(false);
    const answered = data?.setup?.situation != null;
    if (!answered) {
      saveSetup.mutate(
        { skipped: true },
        { onError: (e) => showToast({ message: `Could not save that. ${e.message}`, tone: "error" }) },
      );
    }
  }

  // No type: the dialog starts with "What are you adding?" (option B). A
  // tile passes its type and skips that step.
  const addPeriod = (type?: AuthorizationType) => setPeriodDialog(type ? { mode: "add", type } : { mode: "add" });

  // "Add your OPT days" in the summary: bring the STEM card's "Before STEM
  // OPT" block (which holds both ways to add them) into view, and focus it.
  function showBeforeBlock(stemId: string) {
    const block = document.getElementById(beforeBlockId(stemId));
    if (!block) return;
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    block.scrollIntoView?.({ block: "center", behavior: reduceMotion ? "auto" : "smooth" });
    block.focus({ preventScroll: true });
  }

  // "This does not apply to me": hide the module and leave the page (its
  // sidebar link goes too). Undo shows it again; Settings can too, any time.
  function hide() {
    setToggleError(null);
    setEnabled.mutate(false, {
      onSuccess: () => {
        navigate("/tracker");
        showToast({
          message: "Authorization hidden. You can turn it back on in Settings.",
          actions: [{ label: "Undo", onClick: () => setEnabled.mutate(true) }],
        });
      },
      onError: (e) => setToggleError(`Could not save that. ${e.message}`),
    });
  }

  const header = (actions = true) => (
    <PageHeader
      title="Authorization"
      actions={
        actions && (
          <button type="button" className="button-primary" onClick={() => addPeriod()}>
            + Add period
          </button>
        )
      }
    />
  );

  const pageClass = `authorization-page authorization-page--${size}`;

  if (isPending) {
    return (
      <div className={pageClass}>
        {header(false)}
        <p className="page-loading">Loading…</p>
      </div>
    );
  }

  if (isError) {
    return (
      <div className={pageClass}>
        {header(false)}
        <FormError message={`Could not load your authorization data. ${error.message}`} />
        <button type="button" className="button-secondary" onClick={() => refetch()}>
          Try again
        </button>
      </div>
    );
  }

  const periods = data.periods;
  const dialogs = (
    <>
      <PeriodDialog
        state={periodDialog}
        periods={periods}
        today={today}
        onClose={() => setPeriodDialog(null)}
        onEditJob={(period, job) => {
          // An old job on a CPT or Other period, opened from its Edit dialog.
          setPeriodDialog(null);
          setJobDialog({ period, job });
        }}
      />
      <JobDialog state={jobDialog} periods={periods} onClose={() => setJobDialog(null)} />
      <RulesDialog open={showingRules} onClose={() => setShowingRules(false)} />
      {/* Rendered on every page state, so saving "I have my EAD card" (which
          adds a period and leaves the empty state) can still close it. */}
      <SetupFlow
        key={setupKey}
        open={setupOpen}
        initial={data.setup}
        today={today}
        onDone={() => setSetupOpen(false)}
        onDismiss={dismissSetup}
        onShowRules={() => setShowingRules(true)}
      />
    </>
  );

  // The dialogs always sit in the same place (second child), whichever page
  // state shows. Saving a first period switches the page from the empty
  // state to the data view; if the dialogs moved with it, React would throw
  // them away mid-flow (e.g. the "your jobs" step after Add period).
  const withDialogs = (body: ReactNode) => (
    <div className={pageClass}>
      {body}
      {dialogs}
    </div>
  );

  if (!data.enabled) {
    return (
      <div className={pageClass}>
        {header(false)}
        <section className="panel empty-state auth-hidden">
          <h2>Authorization is hidden.</h2>
          <p>
            {periods.length > 0 ? "Your periods and jobs are kept. " : ""}Turn it back on in{" "}
            <Link to="/settings">Settings</Link>.
          </p>
        </section>
      </div>
    );
  }

  const note = <NoteBar today={today} />;

  if (periods.length === 0) {
    const answered = data.setup !== null && data.setup.situation !== null;
    return withDialogs(
      <>
        {header()}
        {note}
        {answered ? (
          <SetupSummary
            setup={data.setup!}
            today={today}
            onChange={openSetup}
            onAddPeriod={() => addPeriod()}
            onShowRules={() => setShowingRules(true)}
          />
        ) : (
        <section className="panel auth-empty" aria-labelledby="auth-empty-title">
          <h2 id="auth-empty-title">Nothing here yet.</h2>
          <p>
            If you are on OPT or STEM OPT, Dogear keeps a running estimate of your unemployment days. You can track CPT and
            pre-completion OPT here too.
          </p>
          <div className="auth-empty-actions">
            <button type="button" className="button-primary" onClick={() => addPeriod()}>
              + Add a period
            </button>
            <button type="button" className="button-secondary" onClick={hide} disabled={setEnabled.isPending}>
              This does not apply to me
            </button>
          </div>
          <p className="auth-small auth-empty-help">
            You can bring this page back any time from Settings.{" "}
            <button type="button" className="link-button" onClick={openSetup}>
              Answer a few questions instead
            </button>
          </p>
          <FormError message={toggleError} />
        </section>
        )}
        <h2 className="auth-section-title">What you can track</h2>
        <ul className="auth-tiles">
          {TILES.map((tile) => (
            <li key={tile.type} className="panel auth-tile">
              <span className={`auth-type auth-type--${tile.type}`}>{TYPE_LABELS[tile.type]}</span>
              <p className="auth-tile-text">{tile.text}</p>
              <button type="button" className="link-button" onClick={() => addPeriod(tile.type)}>
                {addLabel(tile.type)}
              </button>
            </li>
          ))}
        </ul>
      </>,
    );
  }

  // The period the summary follows: OPT or STEM OPT, whichever includes
  // today (else the next one, else the latest ended).
  const current = currentPeriod(periods, today, ["opt", "stem_opt"]);
  const timeline = buildTimeline(periods, today, timelineMode);
  // At most two full-size cards (active or the latest ended, then the next);
  // everything else goes in "Other periods" (docs/mockups/Authorization · section order).
  const { full, others } = pickFullSize(periods, today);
  const hasCpt = periods.some((p) => p.type === "cpt");
  // The full-time total shows once there is full-time CPT, or a CPT row with
  // no schedule (it may be full-time; the card says it is not included).
  const cptTotal = fullTimeCpt(periods, today);
  const showCptTotal = cptTotal.hasFullTime || cptTotal.notIncluded > 0;
  const hasPre = periods.some((p) => p.type === "pre_completion_opt");
  // From the setup answers, for "Program ends" and the soft notes.
  const programEnd = data.setup?.programEndDate ?? null;
  const cardActions = {
    onEditPeriod: (period: AuthorizationPeriodWithJobs) => setPeriodDialog({ mode: "edit", period }),
    onAddJob: (period: AuthorizationPeriodWithJobs) => setJobDialog({ period }),
    onEditJob: (period: AuthorizationPeriodWithJobs, job: EmploymentRecord) => setJobDialog({ period, job }),
    // "Before STEM OPT" when not known yet: type the number, or add the OPT.
    onTypePriorDays: (period: AuthorizationPeriodWithJobs) => setPeriodDialog({ mode: "edit", period, focus: "priorDays" }),
    onAddOpt: (stem: AuthorizationPeriodWithJobs) => setPeriodDialog({ mode: "add", type: "opt", endBefore: stem.startDate }),
  };
  const fullCard = (period: AuthorizationPeriodWithJobs) =>
    period.type === "opt" ? (
      <OptPeriodCard key={period.id} period={{ ...period, type: "opt" }} periods={periods} today={today} {...cardActions} />
    ) : period.type === "stem_opt" ? (
      <StemPeriodCard key={period.id} period={{ ...period, type: "stem_opt" }} periods={periods} today={today} {...cardActions} />
    ) : period.type === "cpt" ? (
      <CptPeriodCard key={period.id} period={period} periods={periods} today={today} programEnd={programEnd} onEditPeriod={cardActions.onEditPeriod} />
    ) : period.type === "pre_completion_opt" ? (
      <PreCompletionPeriodCard key={period.id} period={period} periods={periods} today={today} programEnd={programEnd} onEditPeriod={cardActions.onEditPeriod} />
    ) : (
      <OtherPeriodCard key={period.id} period={period} today={today} onEditPeriod={cardActions.onEditPeriod} />
    );

  // docs/mockups/Authorization · all types, tidier layout. Always in this
  // order: (1) Unemployment days | Where things stand, (2) Full-time CPT so
  // far | Pre-completion OPT (one alone takes the full width), (3) the
  // timeline, (4) the full-size cards, (5) Other periods.
  return withDialogs(
    <>
      {header()}
      {note}
      {current && current.type === "opt" && (
        <SummaryCards
          period={{ ...current, type: "opt" }}
          periods={periods}
          today={today}
          onAddJobs={() => setJobDialog({ period: current })}
        />
      )}
      {current && current.type === "stem_opt" && (
        <StemSummaryCards
          period={{ ...current, type: "stem_opt" }}
          periods={periods}
          today={today}
          onAddOptDays={() => showBeforeBlock(current.id)}
          onAddJobs={() => setJobDialog({ period: current })}
        />
      )}
      {!current && (hasCpt || hasPre) && (
        <div className="auth-summary auth-summary--single">
          <ScheduleStandingCard periods={periods} today={today} programEnd={programEnd} />
        </div>
      )}
      {compact && (showCptTotal || hasPre) && <h2 className="auth-section-heading">Your totals</h2>}
      {(showCptTotal || hasPre) && (
        <div className={`auth-summary auth-summary--even${showCptTotal && hasPre ? "" : " auth-summary--single"}`}>
          {showCptTotal && <CptTotalCard periods={periods} today={today} />}
          {hasPre && <PreCompletionSummaryCard periods={periods} today={today} />}
        </div>
      )}
      {timeline && <TimelineCard model={timeline} mode={timelineMode} onMode={setTimelineMode} size={size} />}
      {compact && (full.length > 0 || others.length > 0) && <h2 className="auth-section-heading">Periods</h2>}
      {full.length > 0 && <div className={`auth-full${full.length === 1 ? " auth-full--single" : ""}`}>{full.map(fullCard)}</div>}
      <OtherPeriodsCard others={others} periods={periods} today={today} {...cardActions} />
      <section className="panel auth-info" aria-labelledby="auth-info-title">
        <h2 id="auth-info-title">Info and resources</h2>
        <ul className="auth-rows auth-info-rows">
          <li>
            <span>What counts toward unemployment days, with links to official sources</span>
            <button type="button" className="link-button" onClick={() => setShowingRules(true)}>
              Open
            </button>
          </li>
        </ul>
        {/* The explanations moved out of the cards and dialogs (copy audit, 2026-12-22). */}
        {!compact && (
          <div className="auth-how">
            <h3>How Dogear counts</h3>
            <ul className="auth-how-list">
              {HOW_DOGEAR_COUNTS.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        )}
      </section>
      {/* Phone and tablet: the same list as a folded row at the very bottom. */}
      {compact && (
        <section className="panel auth-how-fold">
          <h2 className="auth-how-heading">
            <button type="button" className="auth-how-toggle" aria-expanded={howOpen} aria-controls="auth-how-list" onClick={() => setHowOpen((o) => !o)}>
              <span className="auth-jobs-caret" aria-hidden="true" />
              How Dogear counts
            </button>
          </h2>
          {howOpen && (
            <ul id="auth-how-list" className="auth-how-list">
              {HOW_DOGEAR_COUNTS.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
        </section>
      )}
    </>,
  );
}
