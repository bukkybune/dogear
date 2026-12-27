import { useEffect, useId, useRef, useState, type KeyboardEvent, type SubmitEvent } from "react";
import {
  createPersonSchema,
  OUTREACH_STATUSES,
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
import { ApiRequestError } from "../../../lib/api";
import { useCreatePerson, useRemovePerson, useUpdatePerson } from "../../../lib/applications";
import { OUTREACH_STATUS_LABELS } from "../../../lib/labels";
import { useLayoutSize } from "../../../lib/breakpoints";
import { safeHttpUrl } from "../../../lib/links";
import { menuAlign, type MenuAlign } from "../../../lib/menu-placement";
import { peopleCountLabel, removePersonPrompt } from "../../../lib/outreach";
import { FormError } from "../../FormError";

// Outreach in a job's drawer: the people contacted about this job. Fully
// manual. Add and edit use a dialog over the drawer, like Add interview.

type FormState = { mode: "add" } | { mode: "edit"; person: OutreachPerson } | null;

export function OutreachSection({ application }: { application: ApplicationWithTimeline }) {
  const { people } = application;
  const [form, setForm] = useState<FormState>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);

  return (
    <section aria-labelledby="drawer-outreach">
      <div className="section-heading outreach-heading">
        <h3 id="drawer-outreach">Outreach</h3>
        <span className="outreach-count">{peopleCountLabel(people.length)}</span>
        <button ref={addButtonRef} type="button" className="link-button" onClick={() => setForm({ mode: "add" })}>
          + Add person
        </button>
      </div>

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
        {form && (
          <PersonForm
            applicationId={application.id}
            person={form.mode === "edit" ? form.person : undefined}
            onDone={() => setForm(null)}
          />
        )}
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
