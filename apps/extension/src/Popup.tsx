import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import {
  APPLICATION_STATUSES,
  siteName,
  tidyJobUrl,
  type Application,
  type ApplicationMatchResponse,
  type ApplicationStatus,
  type ApplicationWithTimeline,
} from "@dogear/shared";
import { ApiRequestError } from "./api-client";
import { NEXT_STATUS, STATUS_LABELS } from "./labels";
import type { PageJob } from "./read-page";

// The popup: one small state machine. Every change goes through the API (the
// server matches, creates and moves); the popup only reads the page and asks.

type RequestOptions = { method?: "GET" | "POST" | "PATCH"; body?: unknown };

export type PopupDeps = {
  hasSession: () => Promise<boolean>;
  // Resolves to an error message, or null when signed in.
  signIn: (email: string, password: string) => Promise<string | null>;
  signOut: () => Promise<void>;
  readPage: () => Promise<PageJob>;
  request: <T>(path: string, options?: RequestOptions) => Promise<T>;
  openTab: (url: string) => void;
  webUrl: string;
};

type View =
  | { name: "loading" }
  | { name: "signedOut" }
  | { name: "new" }
  | { name: "saved"; application: Application; moved?: ApplicationStatus }
  | { name: "justSaved"; application: Application }
  | { name: "similar"; application: Application }
  | { name: "error"; message: string };

// A new job starts at any status up to Offer; Closed is not a place to start.
const NEW_JOB_STATUSES = APPLICATION_STATUSES.filter((s) => s !== "closed");

const errorMessage = (error: unknown) =>
  error instanceof ApiRequestError ? error.message : "Something went wrong. Try again.";

export function Popup({ deps }: { deps: PopupDeps }) {
  const [view, setView] = useState<View>({ name: "loading" });
  const [page, setPage] = useState<PageJob>({ url: null, title: "", company: "" });
  const [title, setTitle] = useState("");
  const [company, setCompany] = useState("");
  // The link as it is saved and matched: without tracking parameters.
  const link = page.url ? tidyJobUrl(page.url) : null;
  const site = page.url ? siteName(page.url) : "Other";

  // Any 401 that survived the refresh means the session is gone.
  const fail = useCallback((error: unknown) => {
    if (error instanceof ApiRequestError && error.status === 401) setView({ name: "signedOut" });
    else setView({ name: "error", message: errorMessage(error) });
  }, []);

  const start = useCallback(async () => {
    setView({ name: "loading" });
    if (!(await deps.hasSession())) return setView({ name: "signedOut" });
    const found = await deps.readPage();
    setPage(found);
    setTitle(found.title);
    setCompany(found.company);
    const url = found.url ? tidyJobUrl(found.url) : null;
    if (!url) return setView({ name: "new" });
    try {
      const { match } = await deps.request<ApplicationMatchResponse>("/applications/match", {
        method: "POST",
        body: {
          url,
          ...(found.company && { company: found.company }),
          ...(found.title && { roleTitle: found.title }),
        },
      });
      if (!match) setView({ name: "new" });
      else if (match.kind === "link") setView({ name: "saved", application: match.application });
      else setView({ name: "similar", application: match.application });
    } catch (error) {
      fail(error);
    }
  }, [deps, fail]);

  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void start();
  }, [start]);

  const open = (application: Application) => deps.openTab(`${deps.webUrl}/tracker/${application.id}`);
  const signOut = async () => {
    await deps.signOut();
    setView({ name: "signedOut" });
  };

  return (
    <div className="popup">
      <header className="popup-head">
        <span className="brand">
          <span className="tile" aria-hidden="true">
            d
          </span>
          <span className="wordmark">
            Dogear
            <svg className="squiggle" width="78" height="8" viewBox="0 0 78 8" aria-hidden="true" focusable="false">
              <path
                d="M1.5 5.2c5.4-3.6 9.6-3.8 14.2-.9s8.7 3 13.4.1 9.1-3 13.6-.2 8.9 2.9 13.6 0 9.2-2.9 15.8.8"
                fill="none"
                stroke="#E0A85C"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
            </svg>
          </span>
        </span>
        {view.name === "new" && page.url && <span className="head-site">{site}</span>}
      </header>
      <main className="popup-body">
        {view.name === "loading" && (
          <p className="muted" role="status">
            Reading this page…
          </p>
        )}
        {view.name === "signedOut" && <SignIn deps={deps} onSignedIn={() => void start()} />}
        {view.name === "error" && (
          <>
            <p className="form-error" role="alert">
              {view.message}
            </p>
            <div className="actions">
              <button type="button" className="button-primary" onClick={() => void start()}>
                Try again
              </button>
            </div>
          </>
        )}
        {view.name === "new" && (
          <NewJob
            deps={deps}
            link={link}
            site={site}
            title={title}
            company={company}
            onTitle={setTitle}
            onCompany={setCompany}
            onSaved={(application) => setView({ name: "justSaved", application })}
            onSessionEnded={() => setView({ name: "signedOut" })}
          />
        )}
        {view.name === "justSaved" && (
          <>
            <div className="confetti" aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
              <span />
            </div>
            <h1 className="sticker">Saved</h1>
            <div className="job">
              <p className="job-role">{view.application.roleTitle}</p>
              <p className="job-company">{view.application.company}</p>
            </div>
            <div className="actions">
              <button type="button" className="button-primary" onClick={() => open(view.application)}>
                Open in Dogear
              </button>
            </div>
          </>
        )}
        {view.name === "saved" && (
          <AlreadySaved
            // A new current status starts the chips over from it.
            key={`${view.application.id}-${view.application.currentStatus}`}
            deps={deps}
            application={view.application}
            moved={view.moved}
            onMoved={(application, moved) => setView({ name: "saved", application, moved })}
            onOpen={() => open(view.application)}
            onSessionEnded={() => setView({ name: "signedOut" })}
          />
        )}
        {view.name === "similar" && (
          <Similar
            deps={deps}
            application={view.application}
            link={link}
            onSame={(application) => setView({ name: "saved", application })}
            onNew={() => setView({ name: "new" })}
            onSessionEnded={() => setView({ name: "signedOut" })}
          />
        )}
      </main>
      {view.name !== "signedOut" && view.name !== "loading" && (
        <footer className="popup-foot">
          <button type="button" className="link-button" onClick={() => void signOut()}>
            Sign out
          </button>
        </footer>
      )}
    </div>
  );
}

function StatusPill({ status }: { status: ApplicationStatus }) {
  return <span className={`pill pill-${status}`}>{STATUS_LABELS[status]}</span>;
}

function JobSummary({ application, showStatus = true }: { application: Application; showStatus?: boolean }) {
  return (
    <div className="job">
      <p className="job-role">{application.roleTitle}</p>
      <p className="job-company">{application.company}</p>
      {showStatus && <StatusPill status={application.currentStatus} />}
    </div>
  );
}

// The status chips: a radio group. Arrow keys move between chips (wrapping
// at the ends); Space or Enter selects the focused one. Only the chosen chip
// is a Tab stop.
function StatusChips({
  statuses,
  value,
  onChange,
  disabled,
}: {
  statuses: readonly ApplicationStatus[];
  value: ApplicationStatus;
  onChange: (status: ApplicationStatus) => void;
  disabled?: boolean;
}) {
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const chips = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    const at = chips.indexOf(document.activeElement as HTMLButtonElement);
    const from = at >= 0 ? at : statuses.indexOf(value);
    chips[(from + step + chips.length) % chips.length]?.focus();
  }

  return (
    <div className="field">
      <span className="field-label" id="status-label">
        Status
      </span>
      <div className="chips" role="radiogroup" aria-labelledby="status-label" onKeyDown={onKeyDown}>
        {statuses.map((status) => {
          const checked = status === value;
          return (
            <button
              key={status}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={checked ? 0 : -1}
              className="chip"
              disabled={disabled}
              onClick={() => onChange(status)}
            >
              {checked && <span className="chip-dot" aria-hidden="true" />}
              {STATUS_LABELS[status]}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function SignIn({ deps, onSignedIn }: { deps: PopupDeps; onSignedIn: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    const message = await deps.signIn(email.trim(), password);
    setBusy(false);
    if (message) setError(message);
    else onSignedIn();
  }

  return (
    <form className="form" onSubmit={(e) => void submit(e)} noValidate>
      <h1>Sign in to save jobs</h1>
      <label className="field">
        <span className="field-label">Email</span>
        <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label className="field">
        <span className="field-label">Password</span>
        <input
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      <button type="button" className="link-button forgot" onClick={() => deps.openTab(`${deps.webUrl}/forgot-password`)}>
        Forgot your password?
      </button>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="submit" className="button-primary" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </div>
    </form>
  );
}

function NewJob({
  deps,
  link,
  site,
  title,
  company,
  onTitle,
  onCompany,
  onSaved,
  onSessionEnded,
}: {
  deps: PopupDeps;
  link: string | null;
  site: string;
  title: string;
  company: string;
  onTitle: (value: string) => void;
  onCompany: (value: string) => void;
  onSaved: (application: Application) => void;
  onSessionEnded: () => void;
}) {
  const [status, setStatus] = useState<ApplicationStatus>("saved");
  const [errors, setErrors] = useState<{ title?: string; company?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const missing = {
      ...(!title.trim() && { title: "Enter the job title." }),
      ...(!company.trim() && { company: "Enter the company." }),
    };
    setErrors(missing);
    setError(null);
    if (missing.title || missing.company) return;
    setBusy(true);
    try {
      const application = await deps.request<Application>("/applications", {
        method: "POST",
        body: { company: company.trim(), roleTitle: title.trim(), jobUrl: link, status, source: null, via: "extension" },
      });
      onSaved(application);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) return onSessionEnded();
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={(e) => void submit(e)} noValidate>
      <h1>Save this job</h1>
      <label className="field">
        <span className="field-label">Job title</span>
        <input
          value={title}
          maxLength={200}
          aria-invalid={errors.title ? true : undefined}
          aria-describedby={errors.title ? "title-error" : undefined}
          onChange={(e) => onTitle(e.target.value)}
        />
        {errors.title && (
          <span className="field-error" id="title-error">
            {errors.title}
          </span>
        )}
      </label>
      <label className="field">
        <span className="field-label">Company</span>
        <input
          value={company}
          maxLength={200}
          aria-invalid={errors.company ? true : undefined}
          aria-describedby={errors.company ? "company-error" : undefined}
          onChange={(e) => onCompany(e.target.value)}
        />
        {errors.company && (
          <span className="field-error" id="company-error">
            {errors.company}
          </span>
        )}
      </label>
      <StatusChips statuses={NEW_JOB_STATUSES} value={status} onChange={setStatus} disabled={busy} />
      {/* Read-only: a dashed outline with no fill, so it does not look editable. */}
      <ul className="readonly" aria-label="Job details">
        <li>
          <span className="readonly-label">Site</span>
          <span className="readonly-value">{site}</span>
        </li>
        <li>
          <span className="readonly-label">Link</span>
          <span className="readonly-value readonly-link">{link ?? "None"}</span>
        </li>
      </ul>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="submit" className="button-primary" disabled={busy}>
          {busy ? "Saving…" : "Save job"}
        </button>
      </div>
    </form>
  );
}

function AlreadySaved({
  deps,
  application,
  moved,
  onMoved,
  onOpen,
  onSessionEnded,
}: {
  deps: PopupDeps;
  application: Application;
  moved: ApplicationStatus | undefined;
  onMoved: (application: Application, status: ApplicationStatus) => void;
  onOpen: () => void;
  onSessionEnded: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // A chip only chooses; the main button saves.
  const [picked, setPicked] = useState<ApplicationStatus>(application.currentStatus);
  const changed = picked !== application.currentStatus;
  const next = NEXT_STATUS[application.currentStatus];
  const target = changed ? picked : next;

  async function move(status: ApplicationStatus) {
    setError(null);
    setBusy(true);
    try {
      const updated = await deps.request<ApplicationWithTimeline>(`/applications/${application.id}/status`, {
        method: "PATCH",
        body: { status, via: "extension" },
      });
      const { timeline: _timeline, interviews: _interviews, ...rest } = updated;
      onMoved(rest, status);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) return onSessionEnded();
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <>
      <h1>Already saved</h1>
      <JobSummary application={application} showStatus={false} />
      <p className="moved" role="status">
        {moved ? `Moved to ${STATUS_LABELS[moved]}.` : ""}
      </p>
      <StatusChips statuses={APPLICATION_STATUSES} value={picked} onChange={setPicked} disabled={busy} />
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        {target && (
          <button type="button" className="button-primary" disabled={busy} onClick={() => void move(target)}>
            {changed ? `Move to ${STATUS_LABELS[target]}` : `Mark as ${STATUS_LABELS[target]}`}
          </button>
        )}
        <button type="button" className={target ? "button-secondary" : "button-primary"} onClick={onOpen}>
          Open in Dogear
        </button>
      </div>
    </>
  );
}

function Similar({
  deps,
  application,
  link,
  onSame,
  onNew,
  onSessionEnded,
}: {
  deps: PopupDeps;
  application: Application;
  link: string | null;
  onSame: (application: Application) => void;
  onNew: () => void;
  onSessionEnded: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Attach this page's link only when the saved job has none; an existing
  // link is never replaced.
  async function same() {
    if (application.jobUrl || !link) return onSame(application);
    setError(null);
    setBusy(true);
    try {
      onSame(
        await deps.request<Application>(`/applications/${application.id}`, { method: "PATCH", body: { jobUrl: link } }),
      );
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) return onSessionEnded();
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1>Is this the job you saved?</h1>
      <JobSummary application={application} />
      <ul className="readonly" aria-label="Saved job">
        <li>
          <span className="readonly-label">Saved link</span>
          <span className="readonly-value readonly-link">{application.jobUrl ?? "No link saved"}</span>
        </li>
      </ul>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="button" className="button-primary" disabled={busy} onClick={() => void same()}>
          Yes, same job
        </button>
        <button type="button" className="button-secondary" disabled={busy} onClick={onNew}>
          No, save as new
        </button>
      </div>
    </>
  );
}
