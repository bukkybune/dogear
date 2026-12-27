import { useId } from "react";
import { Link } from "react-router";

// "Get started" for a new user: add a first job, and (only while the
// Authorization module is shown) set up work authorization. Steps check
// themselves off from the user's data; the card goes once every visible
// step is done.
export function GetStarted({
  hasJobs,
  showAuthorization,
  hasPeriods,
  onAddJob,
}: {
  hasJobs: boolean;
  showAuthorization: boolean;
  hasPeriods: boolean;
  onAddJob: () => void;
}) {
  const headingId = useId();
  const allDone = hasJobs && (!showAuthorization || hasPeriods);
  if (allDone) return null;
  return (
    <section className="home-start panel" aria-labelledby={headingId}>
      <h2 id={headingId} className="home-card-title">
        Get started
      </h2>
      <ol className="setup-steps">
        <Step done={hasJobs} label="Add your first job">
          <button type="button" className="button-primary button-small" onClick={onAddJob}>
            Add job
          </button>
        </Step>
        {showAuthorization && (
          <Step done={hasPeriods} label="Set up your work authorization">
            <Link className="setup-step-link" to="/authorization">
              Open
            </Link>
          </Step>
        )}
      </ol>
    </section>
  );
}

// A done step: a green check, the words struck through and muted, no action.
function Step({ done, label, children }: { done: boolean; label: string; children: React.ReactNode }) {
  return (
    <li className={done ? "setup-step setup-step--done" : "setup-step"}>
      <svg className="setup-mark" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="10" />
        {done && <path d="M7.5 12.5l3 3 6-6.5" />}
      </svg>
      <span className="setup-step-text">
        {done && <span className="visually-hidden">Done: </span>}
        {label}
      </span>
      {!done && <> {children}</>}
    </li>
  );
}
