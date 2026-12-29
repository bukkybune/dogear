import { useEffect, useId, useRef, useState, type KeyboardEvent, type SubmitEvent } from "react";
import {
  appliedNudge,
  createPersonSchema,
  isLinkedInJobPost,
  OUTREACH_STATUSES,
  thankYouNudge,
  type MessageSituation,
  shouldOfferCloseOut,
  PERSON_NAME_MAX,
  PERSON_NOTE_MAX,
  PERSON_ROLE_MAX,
  PROFILE_URL_MAX,
  updatePersonSchema,
  type ApplicationWithTimeline,
  type CreatePersonInput,
  type OutreachPerson,
  type OutreachStatus,
  type UpdatePersonInput,
} from "@dogear/shared";
import { BottomSheet } from "../../../components/BottomSheet";
import { Dialog } from "../../../components/Dialog";
import { Field, toFieldErrors } from "../../../components/Field";
import { api, ApiRequestError } from "../../../lib/api";
import { useQuery } from "@tanstack/react-query";
import { useCreatePerson, useDeleteTouch, useLinkPerson, useRemovePerson, useUpdatePerson } from "../../../lib/applications";
import { followUpText, formatDay, localDay } from "../../../lib/dates";
import { OUTREACH_STATUS_LABELS, TOUCH_KIND_LABELS } from "../../../lib/labels";
import { useLayoutSize } from "../../../lib/breakpoints";
import { safeHttpUrl } from "../../../lib/links";
import { menuAlign, type MenuAlign } from "../../../lib/menu-placement";
import { dismissNudge, isNudgeDismissed, peopleCountLabel, removePersonPrompt, type NudgeKind } from "../../../lib/outreach";
import { FormError } from "../../FormError";
import { FindPeopleMenu } from "./FindPeopleMenu";
import { TemplatesDialog } from "./TemplatesDialog";
import { TouchDialog } from "./TouchDialog";

// Outreach in a job's drawer: the people contacted about this job. Fully
// manual. Add and edit use a dialog over the drawer, like Add interview.

type FormState = { mode: "add" } | { mode: "edit"; person: OutreachPerson } | null;

export function OutreachSection({ application }: { application: ApplicationWithTimeline }) {
  const { people } = application;
  const [form, setForm] = useState<FormState>(null);
  const [templates, setTemplates] = useState<{ situation: MessageSituation } | null>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  // The nudges: computed from the job; "Not now" is remembered per job.
  const [dismissed, setDismissed] = useState(() => ({
    applied: isNudgeDismissed(application.id, "applied"),
    thank_you: isNudgeDismissed(application.id, "thank_you"),
  }));
  const nudge: NudgeKind | null =
    appliedNudge(application) && !dismissed.applied
      ? "applied"
      : thankYouNudge(application, new Date(), (iso) => localDay(new Date(iso))) && !dismissed.thank_you
        ? "thank_you"
        : null;
  const notNow = (kind: NudgeKind) => {
    dismissNudge(application.id, kind);
    setDismissed((d) => ({ ...d, [kind]: true }));
  };

  return (
    <section aria-labelledby="drawer-outreach">
      {nudge && (
        <div className="outreach-nudge" role="region" aria-label="Suggestion">
          <p>{nudge === "applied" ? "You applied to this job. Reach out to someone on the team?" : "Send a thank-you note after your interview?"}</p>
          <span className="outreach-nudge-actions">
            {nudge === "applied" ? (
              <button type="button" className="button-secondary button-small" onClick={() => setForm({ mode: "add" })}>
                Add person
              </button>
            ) : (
              <button type="button" className="button-secondary button-small" onClick={() => setTemplates({ situation: "thank_you" })}>
                Write a thank-you
              </button>
            )}
            <button type="button" className="link-button" onClick={() => notNow(nudge)}>
              Not now
            </button>
          </span>
        </div>
      )}
      <div className="outreach-heading">
        <h3 id="drawer-outreach">Outreach</h3>
        <span className="outreach-count">{peopleCountLabel(people.length)}</span>
      </div>
      <div className="outreach-actions">
        <button ref={addButtonRef} type="button" className="button-secondary button-small" onClick={() => setForm({ mode: "add" })}>
          + Add person
        </button>
        <FindPeopleMenu company={application.company} roleTitle={application.roleTitle} linkedinCompanyUrl={application.linkedinCompanyUrl} />
        <button type="button" className="button-secondary button-small" onClick={() => setTemplates({ situation: "after_accept" })}>
          Templates
        </button>
      </div>
      {isLinkedInJobPost(application.jobUrl) && <p className="outreach-hint">Check the job post for a hiring team section.</p>}
      <TemplatesDialog
        // A new opening starts from its own situation.
        key={templates?.situation ?? "closed"}
        application={application}
        open={templates !== null}
        initialSituation={templates?.situation}
        onClose={() => setTemplates(null)}
      />

      {people.length === 0 ? (
        <p className="muted">No one yet.</p>
      ) : (
        <ul className="outreach-people" aria-label="People">
          {people.map((person) => (
            <PersonCard
              key={person.id}
              person={person}
              applicationId={application.id}
              onEdit={() => setForm({ mode: "edit", person })}
              focusAfterRemove={() => addButtonRef.current?.focus()}
            />
          ))}
        </ul>
      )}

      <Dialog open={form !== null} onClose={() => setForm(null)} title={form?.mode === "edit" ? "Edit person" : "Add a person"}>
        {form?.mode === "edit" && <PersonForm applicationId={application.id} person={form.person} onDone={() => setForm(null)} />}
        {form?.mode === "add" && <AddPerson application={application} onDone={() => setForm(null)} />}
      </Dialog>
    </section>
  );
}

function PersonCard({
  person,
  applicationId,
  onEdit,
  focusAfterRemove,
}: {
  person: OutreachPerson;
  applicationId: string;
  onEdit: () => void;
  focusAfterRemove: () => void;
}) {
  const update = useUpdatePerson();
  const remove = useRemovePerson(applicationId);
  const [confirming, setConfirming] = useState(false);
  const [logging, setLogging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const yesRef = useRef<HTMLButtonElement>(null);
  const removeRef = useRef<HTMLButtonElement>(null);
  const profile = person.profileUrl ? safeHttpUrl(person.profileUrl) : null;

  useEffect(() => {
    if (confirming) yesRef.current?.focus();
  }, [confirming]);

  async function changeStatus(status: OutreachStatus) {
    if (status === person.status) return;
    setError(null);
    try {
      await update.mutateAsync({ id: person.id, input: { status } });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not change the status.");
    }
  }

  function cancel() {
    setConfirming(false);
    requestAnimationFrame(() => removeRef.current?.focus());
  }

  async function confirmRemove() {
    setError(null);
    try {
      await remove.mutateAsync(person.id);
      focusAfterRemove();
    } catch (e) {
      setConfirming(false);
      setError(e instanceof Error ? e.message : "Could not remove this person.");
      requestAnimationFrame(() => removeRef.current?.focus());
    }
  }

  return (
    <li className="outreach-person">
      <div className="outreach-person-top">
        <div className="outreach-person-who">
          <strong className="outreach-name">{person.name}</strong>
          {person.role && <span className="outreach-role">{person.role}</span>}
        </div>
        <StatusMenu name={person.name} status={person.status} disabled={update.isPending} onChange={(s) => void changeStatus(s)} />
      </div>
      {person.note && <p className="outreach-note">{person.note}</p>}

      <FollowUpStrip person={person} onLogTouch={() => setLogging(true)} />
      {shouldOfferCloseOut(person) && (
        <div className="outreach-closeout" role="group" aria-label={`Close out ${person.name}`}>
          <p>
            <strong>Three tries, no reply.</strong> Close it out?
          </p>
          <button type="button" className="button-secondary button-small" disabled={update.isPending} onClick={() => void changeStatus("no_reply")}>
            Close out
          </button>
        </div>
      )}
      {person.touches.length > 0 && <HistoryFold person={person} />}
      <TouchDialog person={person} open={logging} onClose={() => setLogging(false)} />

      {confirming ? (
        <div className="confirm-inline outreach-confirm" role="group" aria-label="Confirm removal">
          <span>{removePersonPrompt(person.name, person.jobCount)}</span>
          <span className="outreach-confirm-buttons">
            <button ref={yesRef} type="button" className="button-danger button-small" onClick={confirmRemove} disabled={remove.isPending}>
              {remove.isPending ? "Removing…" : "Yes, remove"}
            </button>
            <button type="button" className="button-secondary button-small" onClick={cancel} disabled={remove.isPending}>
              No
            </button>
          </span>
        </div>
      ) : (
        <div className={`outreach-person-foot${profile ? "" : " outreach-person-foot--no-link"}`}>
          {profile && (
            <a href={profile} target="_blank" rel="noopener noreferrer" className="outreach-profile">
              {profileLabel(profile)}
              <span className="visually-hidden"> of {person.name} (opens in a new tab)</span>
            </a>
          )}
          <span className="outreach-person-actions">
            <button type="button" className="link-button" onClick={onEdit}>
              Edit<span className="visually-hidden"> {person.name}</span>
            </button>
            <button ref={removeRef} type="button" className="link-button" onClick={() => setConfirming(true)}>
              Remove<span className="visually-hidden"> {person.name}</span>
            </button>
          </span>
        </div>
      )}
      {error && <FormError message={error} />}
    </li>
  );
}

// A person's history, newest last, folded behind "History <count>" (the
// shared fold pattern: a 44px button with a triangle and a count pill). Shown
// only when there is at least one entry. Each entry can be removed (never
// edited); removing one never changes the status or the follow-up date.
function HistoryFold({ person }: { person: OutreachPerson }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const now = new Date();
  return (
    <div className="outreach-history">
      <button type="button" className="auth-jobs-toggle" aria-expanded={open} aria-controls={listId} onClick={() => setOpen((o) => !o)}>
        <span className="auth-jobs-caret" aria-hidden="true" />
        <span className="auth-jobs-title">History</span>
        <span className="auth-count-pill">{person.touches.length}</span>
      </button>
      {open && (
        <ol id={listId} className="outreach-history-list" aria-label={`History for ${person.name}`}>
          {person.touches.map((t) => (
            <HistoryEntry key={t.id} personId={person.id} touch={t} now={now} />
          ))}
        </ol>
      )}
    </div>
  );
}

function HistoryEntry({ personId, touch, now }: { personId: string; touch: OutreachPerson["touches"][number]; now: Date }) {
  const remove = useDeleteTouch();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const label = `${formatDay(touch.occurredOn, now)} · ${TOUCH_KIND_LABELS[touch.kind]}`;

  async function confirmRemove() {
    setError(null);
    try {
      await remove.mutateAsync({ personId, touchId: touch.id });
    } catch (e) {
      setConfirming(false);
      setError(e instanceof Error ? e.message : "Could not remove this entry.");
    }
  }

  return (
    <li className="outreach-entry">
      <div className="outreach-entry-line">
        <span>{label}</span>
        {touch.replied && <span className="outreach-replied">Replied</span>}
        {!confirming && (
          <button type="button" className="link-button outreach-entry-remove" onClick={() => setConfirming(true)}>
            Remove<span className="visually-hidden"> {label}</span>
          </button>
        )}
      </div>
      {touch.note && <p className="outreach-touch-note">{touch.note}</p>}
      {confirming && (
        <div className="confirm-inline" role="group" aria-label="Confirm removal">
          <span>Remove this entry?</span>
          <button type="button" className="button-danger button-small" disabled={remove.isPending} onClick={() => void confirmRemove()}>
            {remove.isPending ? "Removing…" : "Yes, remove"}
          </button>
          <button type="button" className="button-secondary button-small" disabled={remove.isPending} onClick={() => setConfirming(false)}>
            No
          </button>
        </div>
      )}
      {error && <FormError message={error} />}
    </li>
  );
}

// One strip under the name: the follow-up date ("Suggested" until set by
// hand) and Log a touch. The date is changed in Log a touch or Edit.
function FollowUpStrip({ person, onLogTouch }: { person: OutreachPerson; onLogTouch: () => void }) {
  const now = new Date();
  return (
    <div className="outreach-strip">
      <p className="outreach-strip-text">
        {person.followUpOn ? (
          <>
            {followUpText(person.followUpOn, now)}
            {person.followUpSuggested && (
              <>
                {" "}
                <span className="outreach-suggested">Suggested</span>
              </>
            )}
          </>
        ) : (
          <span className="outreach-strip-none">No follow-up date</span>
        )}
      </p>
      <button type="button" className="button-primary outreach-log" aria-label={`Log a touch for ${person.name}`} onClick={onLogTouch}>
        Log a touch
      </button>
    </div>
  );
}

// "LinkedIn profile" for a linkedin.com link, else "Profile".
function profileLabel(href: string): string {
  try {
    const host = new URL(href).hostname.toLowerCase();
    return host === "linkedin.com" || host.endsWith(".linkedin.com") ? "LinkedIn profile" : "Profile";
  } catch {
    return "Profile";
  }
}

// The status tag is the control: a button showing the status with a small
// arrow. It opens a menu of the four statuses, a check on the current one:
// the flipping menu panel on tablet and desktop, the bottom sheet on phone.
// Arrow keys move, Enter or Space chooses, Escape closes (focus returns to
// the tag), Tab or a click outside closes.
function StatusMenu({
  name,
  status,
  disabled,
  onChange,
}: {
  name: string;
  status: OutreachStatus;
  disabled: boolean;
  onChange: (status: OutreachStatus) => void;
}) {
  const size = useLayoutSize();
  const [open, setOpen] = useState(false);
  const [align, setAlign] = useState<MenuAlign>("end");
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);
  const menuId = useId();
  const titleId = useId();
  const phone = size === "phone";

  const items = () => Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? []);

  function close(returnFocus = true) {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  }

  // On open (panel): place it so it stays on screen, focus the current status.
  useEffect(() => {
    if (!open || phone) return;
    const button = buttonRef.current;
    const menu = menuRef.current;
    if (button && menu) setAlign(menuAlign(button.getBoundingClientRect(), menu.offsetWidth, window.innerWidth));
    (items().find((i) => i.getAttribute("aria-checked") === "true") ?? items()[0])?.focus();
    function onPointerDown(event: PointerEvent) {
      if (!wrapRef.current?.contains(event.target as Node)) close(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
    // Runs once per opening (items and close read the latest DOM and state).
  }, [open, phone]);

  function onMenuKeyDown(event: KeyboardEvent<HTMLUListElement>) {
    const list = items();
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    const move = (to: number) => {
      event.preventDefault();
      list[(to + list.length) % list.length]?.focus();
    };
    if (event.key === "ArrowDown") move(at + 1);
    else if (event.key === "ArrowUp") move(at - 1);
    else if (event.key === "Home") move(0);
    else if (event.key === "End") move(list.length - 1);
    else if (event.key === "Escape" && !phone) {
      event.preventDefault();
      event.stopPropagation(); // the drawer stays open
      close();
    } else if (event.key === "Tab" && !phone) close(false);
  }

  const menu = (choose: (s: OutreachStatus) => void) => (
    <ul
      ref={menuRef}
      id={menuId}
      role="menu"
      aria-label={`Status for ${name}`}
      className={phone ? "status-menu status-menu--sheet" : `menu-panel menu-panel--${align} status-menu`}
      onKeyDown={onMenuKeyDown}
    >
      {OUTREACH_STATUSES.map((s) => (
        <li key={s} role="none">
          <button
            type="button"
            role="menuitemradio"
            aria-checked={s === status}
            className="status-menu-item"
            tabIndex={-1}
            onClick={() => choose(s)}
          >
            <span>{OUTREACH_STATUS_LABELS[s]}</span>
            {s === status && (
              <span className="status-menu-check" aria-hidden="true">
                ✓
              </span>
            )}
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <div ref={wrapRef} className="status-menu-wrap">
      <button
        ref={buttonRef}
        type="button"
        className={`outreach-status outreach-status--${status}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`Status for ${name}: ${OUTREACH_STATUS_LABELS[status]}`}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        {OUTREACH_STATUS_LABELS[status]}
        <span className="outreach-status-caret" aria-hidden="true">
          ▾
        </span>
      </button>
      {!phone &&
        open &&
        menu((s) => {
          close();
          onChange(s);
        })}
      {phone && (
        <BottomSheet
          open={open}
          onClose={() => setOpen(false)}
          labelledBy={titleId}
          returnFocus={buttonRef}
          initialFocus='[role="menuitemradio"][aria-checked="true"]'
          className="status-sheet"
          head={(closeButton) => (
            <>
              <h2 id={titleId}>Status for {name}</h2>
              {closeButton}
            </>
          )}
        >
          {(closeSheet) =>
            menu((s) => {
              closeSheet();
              onChange(s);
            })
          }
        </BottomSheet>
      )}
    </div>
  );
}

// Add a person: someone new, or someone you already added to another job.
function AddPerson({ application, onDone }: { application: ApplicationWithTimeline; onDone: () => void }) {
  const [mode, setMode] = useState<"new" | "existing">("new");
  return (
    <>
      <fieldset className="touch-kinds add-person-mode">
        <legend className="visually-hidden">Who</legend>
        <div className="touch-chips">
          <label className="touch-chip">
            <input type="radio" name="add-person-mode" checked={mode === "new"} onChange={() => setMode("new")} />
            New person
          </label>
          <label className="touch-chip">
            <input type="radio" name="add-person-mode" checked={mode === "existing"} onChange={() => setMode("existing")} />
            Someone you already added
          </label>
        </div>
      </fieldset>
      {mode === "new" ? <PersonForm applicationId={application.id} onDone={onDone} /> : <KnownPeoplePicker application={application} onDone={onDone} />}
    </>
  );
}

// Your people from other jobs, this company first; a plain search by name.
function KnownPeoplePicker({ application, onDone }: { application: ApplicationWithTimeline; onDone: () => void }) {
  const known = useQuery({ queryKey: ["people", application.company], queryFn: () => api.listKnownPeople(application.company) });
  const link = useLinkPerson(application.id);
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const here = new Set(application.people.map((p) => p.id));
  const fold = (v: string) => v.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const choices = (known.data?.people ?? []).filter((p) => !here.has(p.id) && fold(p.name).includes(fold(search.trim())));

  async function add() {
    if (!picked) return setError("Choose someone.");
    setError(null);
    try {
      await link.mutateAsync(picked);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not add them.");
    }
  }

  return (
    <div className="form-grid">
      <Field label="Search by name" hint="Optional" wide>
        <input value={search} autoComplete="off" onChange={(e) => setSearch(e.target.value)} />
      </Field>
      <div className="form-wide">
        {known.isPending ? (
          <p className="muted" role="status">
            Loading…
          </p>
        ) : choices.length === 0 ? (
          <p className="muted">No one else yet.</p>
        ) : (
          <div className="known-people" role="radiogroup" aria-label="People you already added">
            {choices.map((p) => (
              <label key={p.id} className="known-person">
                <input type="radio" name="known-person" checked={picked === p.id} onChange={() => setPicked(p.id)} />
                <span>
                  <span className="known-name">{p.name}</span>
                  <span className="known-detail">{[p.role, p.companies.join(", ")].filter(Boolean).join(" · ")}</span>
                </span>
              </label>
            ))}
          </div>
        )}
      </div>
      <div className="form-wide">
        <FormError message={error} />
      </div>
      <div className="form-actions form-wide">
        <button type="button" className="button-secondary" onClick={onDone}>
          Cancel
        </button>
        <button type="button" className="button-primary" disabled={link.isPending} onClick={() => void add()}>
          {link.isPending ? "Adding…" : "Add to this job"}
        </button>
      </div>
    </div>
  );
}

function PersonForm({
  applicationId,
  person,
  onDone,
}: {
  applicationId: string;
  person?: OutreachPerson;
  onDone: () => void;
}) {
  const create = useCreatePerson(applicationId);
  const update = useUpdatePerson();
  const [name, setName] = useState(person?.name ?? "");
  const [role, setRole] = useState(person?.role ?? "");
  const [profileUrl, setProfileUrl] = useState(person?.profileUrl ?? "");
  const [note, setNote] = useState(person?.note ?? "");
  const [status, setStatus] = useState<OutreachStatus>(person?.status ?? "to_contact");
  const [followUpOn, setFollowUpOn] = useState(person?.followUpOn ?? "");
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<string, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const pending = create.isPending || update.isPending;

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);
    const values = {
      name: name.trim(),
      role: role.trim() || null,
      profileUrl: profileUrl.trim() || null,
      note: note.trim() || null,
      status,
    };
    try {
      if (!person) {
        const input: CreatePersonInput = values;
        const check = createPersonSchema.safeParse(input);
        if (!check.success) return setFieldErrors(toFieldErrors(check.error.issues));
        await create.mutateAsync(input);
      } else {
        // Send only what changed.
        const input: UpdatePersonInput = {};
        if (values.name !== person.name) input.name = values.name;
        if (values.role !== person.role) input.role = values.role;
        if (values.profileUrl !== person.profileUrl) input.profileUrl = values.profileUrl;
        if (values.note !== person.note) input.note = values.note;
        if (values.status !== person.status) input.status = values.status;
        // A date changed here is set by hand; cleared, there is none.
        if ((followUpOn || null) !== person.followUpOn) input.followUpOn = followUpOn || null;
        if (Object.keys(input).length === 0) return onDone();
        const check = updatePersonSchema.safeParse(input);
        if (!check.success) return setFieldErrors(toFieldErrors(check.error.issues));
        await update.mutateAsync({ id: person.id, input });
      }
      onDone();
    } catch (error) {
      if (error instanceof ApiRequestError && error.fields.length > 0) setFieldErrors(toFieldErrors(error.fields));
      else setFormError(error instanceof Error ? error.message : "Could not save this person.");
    }
  }

  return (
    <form className="form-grid" onSubmit={handleSubmit} noValidate>
      <Field label="Name" error={fieldErrors.name} wide>
        <input required maxLength={PERSON_NAME_MAX} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Role" hint="Optional" error={fieldErrors.role}>
        <input maxLength={PERSON_ROLE_MAX} autoComplete="off" placeholder="Recruiter" value={role} onChange={(e) => setRole(e.target.value)} />
      </Field>
      <Field label="Status" error={fieldErrors.status}>
        <select value={status} onChange={(e) => setStatus(e.target.value as OutreachStatus)}>
          {OUTREACH_STATUSES.map((s) => (
            <option key={s} value={s}>
              {OUTREACH_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Profile link" hint="Optional" help="Starts with https://" error={fieldErrors.profileUrl} wide>
        <input
          type="url"
          inputMode="url"
          maxLength={PROFILE_URL_MAX}
          autoComplete="off"
          placeholder="https://www.linkedin.com/in/…"
          value={profileUrl}
          onChange={(e) => setProfileUrl(e.target.value)}
        />
      </Field>
      <Field label="Note" hint="Optional" error={fieldErrors.note} wide>
        <textarea rows={2} maxLength={PERSON_NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {person && (
        <div className="form-wide outreach-date-field">
          <Field label="Follow-up date" hint="Optional" error={fieldErrors.followUpOn}>
            <input type="date" value={followUpOn} onChange={(e) => setFollowUpOn(e.target.value)} />
          </Field>
          {followUpOn && (
            <button type="button" className="link-button" aria-label="Clear the follow-up date" onClick={() => setFollowUpOn("")}>
              Clear
            </button>
          )}
        </div>
      )}
      <div className="form-wide">
        <FormError message={formError} />
      </div>
      <div className="form-actions form-wide">
        <button type="button" className="button-secondary" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="button-primary" disabled={pending}>
          {pending ? "Saving…" : person ? "Save" : "Add person"}
        </button>
      </div>
    </form>
  );
}
