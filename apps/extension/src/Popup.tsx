import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import {
  APPLICATION_STATUSES,
  savedJobSuggestions,
  sourceFromUrl,
  tidyJobUrl,
  type Application,
  type ApplicationList,
  type ApplicationMatchResponse,
  type ApplicationStatus,
  type ApplicationWithTimeline,
} from "@dogear/shared";
import { ApiRequestError } from "./api-client";
import { NEXT_STATUS, STATUS_LABELS } from "./labels";
import { NEW_JOB_STATUSES } from "./last-status";
import type { PageJob } from "./read-page";

// The popup: one small state machine. Every change goes through the API (the
// server matches, creates and moves); the popup only reads the page and asks.

type RequestOptions = { method?: "GET" | "POST" | "PATCH"; body?: unknown };

export type PopupDeps = {
  hasSession: () => Promise<boolean>;
  // The signed-in email, for the account menu only. Never logged.
  sessionEmail: () => Promise<string | null>;
  // Resolves to an error message, or null when signed in.
  signIn: (email: string, password: string) => Promise<string | null>;
  signOut: () => Promise<void>;
  // The status a new job starts on: the last one picked (Saved the first time).
  loadLastStatus: () => Promise<ApplicationStatus>;
  saveLastStatus: (status: ApplicationStatus) => Promise<void>;
  // After a save: this host's company, a signal the next time (never for a
  // job platform's host).
  rememberCompany: (url: string | null, company: string) => Promise<void>;
  readPage: () => Promise<PageJob>;
  request: <T>(path: string, options?: RequestOptions) => Promise<T>;
  openTab: (url: string) => void;
  webUrl: string;
};

type View =
  | { name: "loading" }
  | { name: "signedOut" }
  | { name: "new" }
  | { name: "saved"; application: Application; moved?: ApplicationStatus; note?: string }
  | { name: "justSaved"; application: Application }
  | { name: "similar"; application: Application }
  // A page that is not recognized, while the user has Saved jobs.
  | { name: "pick"; jobs: Application[] }
  | { name: "error"; message: string };

const errorMessage = (error: unknown) =>
  error instanceof ApiRequestError ? error.message : "Something went wrong. Try again.";

export function Popup({ deps }: { deps: PopupDeps }) {
  const [view, setView] = useState<View>({ name: "loading" });
  const [page, setPage] = useState<PageJob>({ url: null, title: "", company: "", titleSuggestions: [], companySuggestions: [], companyPageUrl: null });
  const [title, setTitle] = useState("");
  const [company, setCompany] = useState("");
  const [email, setEmail] = useState<string | null>(null);
  const [startStatus, setStartStatus] = useState<ApplicationStatus>("saved");
  const [menuOpen, setMenuOpen] = useState(false);
  const tileRef = useRef<HTMLButtonElement>(null);
  // The link as it is saved and matched: without tracking parameters. Not
  // shown in the popup, but still sent with the lookup and the new job.
  const link = page.url ? tidyJobUrl(page.url) : null;

  // Any 401 that survived the refresh means the session is gone.
  const fail = useCallback((error: unknown) => {
    if (error instanceof ApiRequestError && error.status === 401) setView({ name: "signedOut" });
    else setView({ name: "error", message: errorMessage(error) });
  }, []);

  const start = useCallback(async () => {
    setView({ name: "loading" });
    if (!(await deps.hasSession())) return setView({ name: "signedOut" });
    const [found, signedInAs, lastStatus] = await Promise.all([
      deps.readPage(),
      deps.sessionEmail(),
      deps.loadLastStatus(),
    ]);
    setEmail(signedInAs);
    setStartStatus(lastStatus);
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
      if (!match) {
        // Not recognized: maybe the apply form of a job saved from its posting.
        // Only Saved jobs at the same company with a similar title; with no
        // company or title read from the page, none (and no list request).
        const page = { company: found.company, roleTitle: found.title };
        const jobs = page.company.trim() && page.roleTitle.trim() ? savedJobSuggestions(await savedJobs(deps), page) : [];
        setView(jobs.length > 0 ? { name: "pick", jobs } : { name: "new" });
      } else if (match.kind === "link") setView({ name: "saved", application: match.application });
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
  // Focus goes back to the tile, unless a tap outside put it on another control.
  const closeMenu = useCallback((returnFocus = true) => {
    setMenuOpen(false);
    if (returnFocus) tileRef.current?.focus();
  }, []);
  const signOut = async () => {
    await deps.signOut();
    setEmail(null);
    setView({ name: "signedOut" });
    closeMenu();
  };
  const signedIn = view.name !== "signedOut" && view.name !== "loading";

  return (
    <div className="popup">
      <header className="popup-head">
        {/* The tile is the account button: it opens a bubble over the form. */}
        <button
          ref={tileRef}
          type="button"
          className="tile"
          aria-label="Account"
          aria-expanded={menuOpen}
          aria-controls={menuOpen ? "account-menu" : undefined}
          disabled={view.name === "loading"}
          onClick={() => setMenuOpen((open) => !open)}
        >
          <span aria-hidden="true">d</span>
        </button>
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
        {menuOpen && (
          <AccountMenu
            email={signedIn ? email : null}
            signedIn={signedIn}
            tileRef={tileRef}
            onClose={closeMenu}
            onSignOut={() => void signOut()}
          />
        )}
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
            companyPage={page.companyPageUrl}
            initialStatus={startStatus}
            title={title}
            company={company}
            titleSuggestions={page.titleSuggestions}
            companySuggestions={page.companySuggestions}
            onTitle={setTitle}
            onCompany={setCompany}
            onStatus={(status) => {
              setStartStatus(status);
              void deps.saveLastStatus(status).catch(() => undefined);
            }}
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
            note={view.note}
            onMoved={(application, moved) => setView({ name: "saved", application, moved })}
            onOpen={() => open(view.application)}
            onSessionEnded={() => setView({ name: "signedOut" })}
          />
        )}
        {view.name === "pick" && (
          <PickSaved
            deps={deps}
            jobs={view.jobs}
            link={link}
            onApplied={(application, note) => setView({ name: "saved", application, moved: "applied", note })}
            onNew={() => setView({ name: "new" })}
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

// The status: one collapsed chip (a button with aria-expanded) showing the
// current choice. Opened, it shows every status in place as a radio group:
// arrow keys move between chips (wrapping at the ends), Space or Enter picks
// one and folds the row back, Escape folds it without a change. Focus goes to
// the chosen chip on open and back to the button on close.
function StatusPicker({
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
  const id = useId();
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const group = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) group.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
  }, [open]);

  function close() {
    setOpen(false);
    toggle.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      return close();
    }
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
      <span className="field-label" id={`${id}-label`}>
        Status
      </span>
      <button
        ref={toggle}
        id={`${id}-toggle`}
        type="button"
        className="chip chip-current"
        aria-labelledby={`${id}-label ${id}-toggle`}
        aria-expanded={open}
        aria-controls={open ? `${id}-chips` : undefined}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
      >
        {STATUS_LABELS[value]}
        <svg className="chevron" width="12" height="8" viewBox="0 0 12 8" aria-hidden="true" focusable="false">
          <path
            d={open ? "M1.5 6.5 6 2l4.5 4.5" : "M1.5 1.5 6 6l4.5-4.5"}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      {open && (
        <div
          ref={group}
          id={`${id}-chips`}
          className="chips"
          role="radiogroup"
          aria-labelledby={`${id}-label`}
          onKeyDown={onKeyDown}
        >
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
                onClick={() => {
                  onChange(status);
                  close();
                }}
              >
                {checked && <span className="chip-dot" aria-hidden="true" />}
                {STATUS_LABELS[status]}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// The account bubble: floats over the form (absolute, so nothing moves).
// Closes on Escape, a tap outside it (the tile toggles it itself), and after
// Sign out; focus then returns to the tile (a tap on another control keeps
// the focus there).
function AccountMenu({
  email,
  signedIn,
  tileRef,
  onClose,
  onSignOut,
}: {
  email: string | null;
  signedIn: boolean;
  tileRef: { current: HTMLButtonElement | null };
  onClose: (returnFocus?: boolean) => void;
  onSignOut: () => void;
}) {
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const first = menu.current?.querySelector<HTMLButtonElement>("button");
    (first ?? menu.current)?.focus();
    // On click, after the browser has moved the focus for the tap.
    const onClick = (event: MouseEvent) => {
      const target = event.target as Node;
      if (menu.current?.contains(target) || tileRef.current?.contains(target)) return;
      const focus = document.activeElement;
      onClose(!focus || focus === document.body || menu.current?.contains(focus) === true);
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onClose();
    };
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose, tileRef]);

  return (
    <div ref={menu} id="account-menu" className="account-menu" role="dialog" aria-label="Account" tabIndex={-1}>
      {signedIn ? (
        <>
          <p className="account-email">
            Signed in as <span className="account-address">{email ?? "your account"}</span>
          </p>
          <button type="button" className="button-secondary account-signout" onClick={onSignOut}>
            Sign out
          </button>
        </>
      ) : (
        <p className="account-email">Not signed in.</p>
      )}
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
      <label className="field" htmlFor="signin-email">
        <span className="field-label">Email</span>
        <input
          id="signin-email"
          name="email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </label>
      <label className="field" htmlFor="signin-password">
        <span className="field-label">Password</span>
        <input
          id="signin-password"
          name="password"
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
      {/* Google sign-in is not available here: an account made with Google
          sets a password through the web app's reset flow, then signs in. */}
      <p className="signin-help muted">
        Signed up with Google?{" "}
        <button type="button" className="inline-link" onClick={() => deps.openTab(`${deps.webUrl}/forgot-password`)}>
          Set a password
        </button>{" "}
        in Dogear, then sign in here.
      </p>
      <p className="signin-help muted">
        New to Dogear?{" "}
        <button type="button" className="inline-link" onClick={() => deps.openTab(`${deps.webUrl}/signup`)}>
          Create an account
        </button>
      </p>
    </form>
  );
}

// When the reader was not sure: up to 3 guesses under an empty field. A tap
// fills the field; nothing is ever filled without one.
function Suggestions({ label, items, onPick }: { label: string; items: string[]; onPick: (value: string) => void }) {
  if (items.length === 0) return null;
  return (
    <div className="suggestions" role="group" aria-label={label}>
      {items.map((item) => (
        <button key={item} type="button" className="chip suggestion" onClick={() => onPick(item)}>
          {item}
        </button>
      ))}
    </div>
  );
}

function NewJob({
  deps,
  link,
  companyPage,
  initialStatus,
  title,
  company,
  titleSuggestions,
  companySuggestions,
  onTitle,
  onCompany,
  onStatus,
  onSaved,
  onSessionEnded,
}: {
  deps: PopupDeps;
  link: string | null;
  companyPage: string | null;
  initialStatus: ApplicationStatus;
  title: string;
  company: string;
  titleSuggestions: string[];
  companySuggestions: string[];
  onTitle: (value: string) => void;
  onCompany: (value: string) => void;
  onStatus: (status: ApplicationStatus) => void;
  onSaved: (application: Application) => void;
  onSessionEnded: () => void;
}) {
  const [status, setStatus] = useState<ApplicationStatus>(initialStatus);
  const [errors, setErrors] = useState<{ title?: string; company?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const titleInput = useRef<HTMLInputElement>(null);
  const companyInput = useRef<HTMLInputElement>(null);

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
        // Source from the link: a known job board is Cold apply; anything else stays unset.
        body: {
          company: company.trim(),
          roleTitle: title.trim(),
          jobUrl: link,
          status,
          source: sourceFromUrl(link),
          via: "extension",
          // The company's LinkedIn page, read from a LinkedIn job page (Find people).
          ...(companyPage && { linkedinCompanyUrl: companyPage }),
        },
      });
      void deps.rememberCompany(link, company).catch(() => undefined);
      onSaved(application);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) return onSessionEnded();
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form" aria-label="Save this job" onSubmit={(e) => void submit(e)} noValidate>
      <label className="field" htmlFor="job-title">
        <span className="field-label">Job title</span>
        <input
          id="job-title"
          name="title"
          ref={titleInput}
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
      {!title && (
        <Suggestions
          label="Suggestions for the job title"
          items={titleSuggestions}
          onPick={(value) => {
            onTitle(value);
            titleInput.current?.focus();
          }}
        />
      )}
      <label className="field" htmlFor="job-company">
        <span className="field-label">Company</span>
        <input
          id="job-company"
          name="company"
          ref={companyInput}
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
      {!company && (
        <Suggestions
          label="Suggestions for the company"
          items={companySuggestions}
          onPick={(value) => {
            onCompany(value);
            companyInput.current?.focus();
          }}
        />
      )}
      <StatusPicker
        statuses={NEW_JOB_STATUSES}
        value={status}
        onChange={(picked) => {
          setStatus(picked);
          onStatus(picked);
        }}
        disabled={busy}
      />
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
  note,
  onMoved,
  onOpen,
  onSessionEnded,
}: {
  deps: PopupDeps;
  application: Application;
  moved: ApplicationStatus | undefined;
  note?: string;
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
      {note && <p className="muted">{note}</p>}
      <StatusPicker statuses={APPLICATION_STATUSES} value={picked} onChange={setPicked} disabled={busy} />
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
  // link is never replaced: this page becomes one of the job's extra
  // addresses instead, so it is recognized next time (best effort).
  async function same() {
    if (!link) return onSame(application);
    if (application.jobUrl) {
      setBusy(true);
      try {
        await rememberAddress(deps, application.id, link);
      } catch (err) {
        if (err instanceof ApiRequestError && err.status === 401) return onSessionEnded();
      }
      return onSame(application);
    }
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

// The caller's Saved jobs, newest first (one page; the API filters by status).
const SAVED_LIST_PATH = "/applications?status=saved&limit=200";
async function savedJobs(deps: PopupDeps): Promise<Application[]> {
  try {
    const list = await deps.request<ApplicationList>(SAVED_LIST_PATH);
    return list.applications
      .filter((a) => a.currentStatus === "saved")
      .map(({ lastActivityAt: _a, nextInterview: _n, peopleCount: _p, ...a }) => a)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  } catch (error) {
    // A 401 is the caller's to handle; any other problem just skips the list.
    if (error instanceof ApiRequestError && error.status === 401) throw error;
    return [];
  }
}

// Only the page's address is sent (tidied: no tracking parameters).
const rememberAddress = (deps: PopupDeps, id: string, link: string) =>
  deps.request(`/applications/${id}/urls`, { method: "POST", body: { url: link } });

const PICK_SEARCH_FROM = 9; // a search box when there are more than 8
const PICK_SHOWN_MAX = 20;
const fold = (value: string) => value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// "Is this one of your saved jobs?": a page that is not recognized, often the
// apply form of a job saved from its posting. One tap marks the job Applied
// (today) and remembers this page's address; Save as a new job stays the
// second choice.
function PickSaved({
  deps,
  jobs,
  link,
  onApplied,
  onNew,
  onSessionEnded,
}: {
  deps: PopupDeps;
  jobs: Application[];
  link: string | null;
  onApplied: (application: Application, note?: string) => void;
  onNew: () => void;
  onSessionEnded: () => void;
}) {
  const headingId = useId();
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const words = fold(query).split(/\s+/).filter(Boolean);
  const shown = jobs
    .filter((job) => words.every((w) => fold(`${job.roleTitle} ${job.company}`).includes(w)))
    .slice(0, PICK_SHOWN_MAX);

  async function pick(job: Application) {
    setError(null);
    setBusy(true);
    try {
      const updated = await deps.request<ApplicationWithTimeline>(`/applications/${job.id}/status`, {
        method: "PATCH",
        body: { status: "applied", via: "extension" },
      });
      const { timeline: _timeline, interviews: _interviews, people: _people, ...rest } = updated;
      let note: string | undefined;
      if (link) {
        try {
          await rememberAddress(deps, job.id, link);
        } catch (err) {
          if (err instanceof ApiRequestError && err.status === 401) return onSessionEnded();
          note = "Dogear could not remember this page for next time.";
        }
      }
      onApplied(rest, note);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) return onSessionEnded();
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <section className="pick" aria-labelledby={headingId}>
      <h1 id={headingId}>Is this one of your saved jobs?</h1>
      {jobs.length >= PICK_SEARCH_FROM && (
        <input
          id="saved-job-search"
          name="search"
          type="search"
          className="pick-search"
          aria-label="Search your saved jobs"
          placeholder="Search your saved jobs"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      {shown.length > 0 ? (
        <ul className="pick-list">
          {shown.map((job) => (
            <li key={job.id}>
              <button type="button" className="pick-job" disabled={busy} onClick={() => void pick(job)}>
                <span className="job-role">{job.roleTitle}</span>
                <span className="job-company">{job.company}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No saved jobs match.</p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="button" className="button-secondary" disabled={busy} onClick={onNew}>
          Save as a new job
        </button>
      </div>
    </section>
  );
}
