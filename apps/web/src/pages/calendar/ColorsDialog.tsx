import { useState, type FormEvent } from "react";
import {
  BUILTIN_CATEGORY_NAMES,
  CALENDAR_COLORS,
  MAX_CUSTOM_CATEGORIES,
  type CalendarCategory,
  type CalendarColor,
} from "@dogear/shared";
import { Dialog } from "../../components/Dialog";
import { FormError } from "../FormError";

const COLOR_NAMES: Record<CalendarColor, string> = {
  clay: "Clay",
  straw: "Straw",
  sage: "Sage",
  blue: "Blue",
  lilac: "Lilac",
  peach: "Peach",
  rose: "Rose",
  stone: "Stone",
};

export const categoryName = (c: CalendarCategory) => (c.builtin ? BUILTIN_CATEGORY_NAMES[c.builtin] : (c.name ?? ""));

// The 8 swatches as a radio group. Arrow keys move between them, as in any
// radio group; the checked one (or the first) is the one Tab reaches.
function Swatches({ label, value, onPick }: { label: string; value: CalendarColor; onPick: (color: CalendarColor) => void }) {
  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const i = (CALENDAR_COLORS.indexOf(value) + step + CALENDAR_COLORS.length) % CALENDAR_COLORS.length;
    const next = CALENDAR_COLORS[i]!;
    onPick(next);
    requestAnimationFrame(() => (e.currentTarget.querySelector<HTMLElement>(`[data-color="${next}"]`) ?? null)?.focus());
  }
  return (
    <div role="radiogroup" aria-label={label} className="cal-swatches" onKeyDown={onKeyDown}>
      {CALENDAR_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          role="radio"
          data-color={color}
          aria-checked={color === value}
          aria-label={COLOR_NAMES[color]}
          tabIndex={color === value ? 0 : -1}
          className={`cal-swatch cal-swatch-pick cal-c-${color}`}
          onClick={() => onPick(color)}
        />
      ))}
    </div>
  );
}

type Actions = {
  create: (input: { name: string; color: CalendarColor }) => Promise<unknown>;
  update: (id: string, input: { name?: string; color?: CalendarColor }) => Promise<unknown>;
  remove: (id: string) => Promise<unknown>;
};

// "Calendar colors" (the legend's editor): a color for every category; own
// categories can also be added, renamed and deleted. Built-ins only recolor.
export function ColorsDialog({
  open,
  onClose,
  categories,
  showAuthorization,
  actions,
}: {
  open: boolean;
  onClose: () => void;
  categories: CalendarCategory[];
  showAuthorization: boolean;
  actions: Actions;
}) {
  return (
    <Dialog open={open} onClose={onClose} title="Calendar colors" subtitle="Pick a color for each kind of item. It changes everywhere on the calendar.">
      <ColorsEditor categories={categories} showAuthorization={showAuthorization} actions={actions} onDone={onClose} />
    </Dialog>
  );
}

function ColorsEditor({
  categories,
  showAuthorization,
  actions,
  onDone,
}: {
  categories: CalendarCategory[];
  showAuthorization: boolean;
  actions: Actions;
  onDone: () => void;
}) {
  const [choosing, setChoosing] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ name: string; color: CalendarColor } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const shown = categories.filter((c) => showAuthorization || c.builtin !== "authorization");
  const ownCount = categories.filter((c) => c.builtin === null).length;

  async function run(work: () => Promise<unknown>, after?: () => void) {
    setError(null);
    setBusy(true);
    try {
      await work();
      after?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  function startDelete(c: CalendarCategory) {
    if (c.eventCount > 0) setDeleting(c.id);
    else void run(() => actions.remove(c.id));
  }

  function submitRename(e: FormEvent) {
    e.preventDefault();
    if (!renaming) return;
    const name = renaming.name.trim();
    if (!name) return setError("Enter a name.");
    void run(() => actions.update(renaming.id, { name }), () => setRenaming(null));
  }

  function submitAdd(e: FormEvent) {
    e.preventDefault();
    if (!adding) return;
    const name = adding.name.trim();
    if (!name) return setError("Enter a name.");
    void run(() => actions.create({ name, color: adding.color }), () => setAdding(null));
  }

  return (
    <div className="cal-colors">
      <ul className="cal-cat-list">
        {shown.map((c) => {
          const name = categoryName(c);
          const kind = c.builtin === "authorization" ? "Built in, estimates" : c.builtin ? "Built in" : "Yours";
          const isChoosing = choosing === c.id;
          return (
            <li key={c.id} className={c.builtin ? "cal-cat-row" : "cal-cat-row cal-cat-row--own"}>
              <div className="cal-cat-line">
                {c.builtin ? (
                  <span className={`cal-swatch cal-c-${c.color}${c.builtin === "authorization" ? " cal-estimate" : ""}`} aria-hidden="true" />
                ) : (
                  <button
                    type="button"
                    className={`cal-swatch cal-swatch-button cal-c-${c.color}`}
                    aria-label={`Change color for ${name}`}
                    aria-expanded={isChoosing}
                    onClick={() => setChoosing(isChoosing ? null : c.id)}
                  />
                )}
                {renaming?.id === c.id ? (
                  <form className="cal-rename" onSubmit={submitRename}>
                    <input
                      aria-label={`New name for ${name}`}
                      value={renaming.name}
                      maxLength={40}
                      onChange={(e) => setRenaming({ id: c.id, name: e.target.value })}
                      autoFocus
                    />
                    <button type="submit" className="button-secondary" disabled={busy}>
                      Save name
                    </button>
                    <button type="button" className="link-button" onClick={() => setRenaming(null)}>
                      Cancel
                    </button>
                  </form>
                ) : (
                  <span className="cal-cat-label">
                    <span className="cal-cat-name">{name}</span> <span className="cal-cat-kind">{kind}</span>
                  </span>
                )}
                <span className="cal-cat-actions">
                  {c.builtin ? (
                    isChoosing ? (
                      <span className="cal-choosing">Choosing a color…</span>
                    ) : (
                      <button type="button" className="link-button cal-quiet" aria-label={`Change color for ${name}`} onClick={() => setChoosing(c.id)}>
                        Change color
                      </button>
                    )
                  ) : (
                    renaming?.id !== c.id && (
                      <>
                        <button type="button" className="link-button" aria-label={`Rename ${name}`} onClick={() => setRenaming({ id: c.id, name })}>
                          Rename
                        </button>
                        <button type="button" className="link-button" aria-label={`Delete ${name}`} onClick={() => startDelete(c)} disabled={busy}>
                          Delete
                        </button>
                      </>
                    )
                  )}
                </span>
              </div>
              {isChoosing && (
                <div className="cal-picker">
                  <Swatches
                    label={`Color for ${name}`}
                    value={c.color}
                    onPick={(color) => void run(() => actions.update(c.id, { color }), () => setChoosing(null))}
                  />
                </div>
              )}
              {deleting === c.id && (
                <div className="cal-confirm" role="group" aria-label={`Delete ${name}`}>
                  <span>
                    Delete {name}? Its {c.eventCount} {c.eventCount === 1 ? "event" : "events"} will have no category.
                  </span>
                  <button type="button" className="button-secondary" disabled={busy} onClick={() => void run(() => actions.remove(c.id), () => setDeleting(null))}>
                    Delete category
                  </button>
                  <button type="button" className="link-button" onClick={() => setDeleting(null)}>
                    Keep it
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {adding ? (
        <form className="cal-new" onSubmit={submitAdd}>
          <label className="field">
            <span className="field-label">Category name</span>
            <input value={adding.name} maxLength={40} onChange={(e) => setAdding({ ...adding, name: e.target.value })} autoFocus />
          </label>
          <Swatches label="Color for the new category" value={adding.color} onPick={(color) => setAdding({ ...adding, color })} />
          <div className="form-actions">
            <button type="button" className="button-secondary" onClick={() => setAdding(null)}>
              Cancel
            </button>
            <button type="submit" className="button-primary" disabled={busy}>
              Add category
            </button>
          </div>
        </form>
      ) : ownCount < MAX_CUSTOM_CATEGORIES ? (
        <button type="button" className="link-button cal-new-button" onClick={() => setAdding({ name: "", color: "blue" })}>
          + New category
        </button>
      ) : (
        <p className="muted">You have {MAX_CUSTOM_CATEGORIES} categories, the most you can add.</p>
      )}

      <FormError message={error} />
      <div className="form-actions">
        <button type="button" className="button-secondary" onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  );
}
