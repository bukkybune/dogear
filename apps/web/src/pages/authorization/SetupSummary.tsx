import { setupStage, type AuthorizationSetup, type CalendarDay } from "@dogear/shared";
import { formatLegalDay } from "../../lib/authorization-view";
import { ApplyWindowCard, STEP_TWO_LABEL, STUDENT_CPT_LINE, WAITING_TEXT, WHY_TWO_DATES } from "./SetupFlow";

// What the empty Authorization page says once the setup was answered (not
// mocked: built from the setup flow's own pieces). Nothing is counted here;
// counting starts with a real OPT period.
export function SetupSummary({
  setup,
  today,
  onChange,
  onAddPeriod,
  onShowRules,
}: {
  setup: AuthorizationSetup;
  today: CalendarDay;
  onChange: () => void;
  onAddPeriod: () => void;
  onShowRules: () => void;
}) {
  const view = setupStage(setup, []);
  let body: React.ReactNode = null;
  // The saved situation, in the flow's own words.
  const title = setup.situation ? STEP_TWO_LABEL[setup.situation] : "Your answers";

  switch (view.stage) {
    case "not_applied":
      body = (
        <>
          <ApplyWindowCard programEnd={setup.programEndDate!} today={today} />
          <p className="auth-small setup-why">{WHY_TWO_DATES}</p>
        </>
      );
      break;
    case "student":
      body = (
        <p>
          Your program end date is {formatLegalDay(setup.programEndDate!)}.{" "}
          {view.filingWindow.opens <= today
            ? `You can apply for OPT now. The window opened ${formatLegalDay(view.filingWindow.opens)} (an estimate).`
            : `You could apply for OPT from ${formatLegalDay(view.filingWindow.opens)} (an estimate).`}
        </p>
      );
      break;
    case "needs_program_end":
      body = <p>Add your program end date to see when to apply.</p>;
      break;
    case "waiting":
      body = (
        <>
          <dl className="setup-card setup-rows">
            <div>
              <dt>Right now</dt>
              <dd>
                <strong>Not started yet</strong>
              </dd>
            </div>
            {view.requestedStartDate && (
              <div>
                <dt>Start date you requested</dt>
                <dd>
                  <strong>{formatLegalDay(view.requestedStartDate)}</strong>
                </dd>
              </div>
            )}
          </dl>
          <p className="auth-small setup-why">{WAITING_TEXT}</p>
        </>
      );
      break;
    case "add_ead_dates":
      body = <p>Add the dates on your EAD card to start the count.</p>;
      break;
    case "on_stem":
      body = <p>Add your STEM OPT period to see your days.</p>;
      break;
    case "not_sure":
      body = (
        <p>
          Your school's international office (your DSO) can tell you where you stand.{" "}
          <button type="button" className="link-button" onClick={onShowRules}>
            See what counts toward unemployment days
          </button>
        </p>
      );
      break;
    default:
      return null;
  }

  return (
    <section className="panel setup-summary" aria-labelledby="setup-summary-title">
      <div className="auth-card-head">
        <h2 id="setup-summary-title">{title}</h2>
        <button type="button" className="link-button" onClick={onChange}>
          Change answers
        </button>
      </div>
      {body}
      {setup.situation === "student" && <p className="auth-small">{STUDENT_CPT_LINE}</p>}
      <div className="auth-empty-actions setup-summary-actions">
        <button type="button" className="button-primary" onClick={onAddPeriod}>
          + Add a period
        </button>
      </div>
    </section>
  );
}
