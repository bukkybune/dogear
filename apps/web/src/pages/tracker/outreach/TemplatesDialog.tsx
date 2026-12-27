import { useEffect, useId, useState } from "react";
import {
  applyDetail,
  CONNECTION_NOTE_MAX,
  DETAIL_HELP,
  DETAIL_SLOTS,
  fillTemplate,
  MESSAGE_SITUATIONS,
  type ApplicationWithTimeline,
  type MessageSituation,
} from "@dogear/shared";
import { Dialog } from "../../../components/Dialog";
import { useMe } from "../../../lib/me";

// Message templates by situation, filled with the person's first name, the
// company, the job title and your name (Settings). The text is editable;
// Copy puts what is in the box on the clipboard. Dogear never sends anything.

const SITUATION_LABELS: Record<MessageSituation, string> = {
  connection_note: "Connection note",
  after_accept: "After they accept",
  recruiter: "Recruiter",
  team_member: "Team member",
  hiring_manager: "Hiring manager",
  thank_you: "Thank you",
};

export function TemplatesDialog({
  application,
  open,
  onClose,
  initialSituation = "after_accept",
}: {
  application: ApplicationWithTimeline;
  open: boolean;
  onClose: () => void;
  initialSituation?: MessageSituation;
}) {
  return (
    <Dialog open={open} onClose={onClose} title="Templates" subtitle={`${application.roleTitle} at ${application.company}`}>
      {open && <TemplatesForm application={application} initialSituation={initialSituation} onDone={onClose} />}
    </Dialog>
  );
}

type Choice = { personId?: string; situation?: MessageSituation };

function TemplatesForm({
  application,
  initialSituation,
  onDone,
}: {
  application: ApplicationWithTimeline;
  initialSituation: MessageSituation;
  onDone: () => void;
}) {
  const me = useMe();
  const myName = me.data?.profile?.name ?? null;
  const { people } = application;
  // The most recently added person (people come first added first).
  const [personId, setPersonId] = useState(people.at(-1)?.id ?? "");
  const [situation, setSituation] = useState<MessageSituation>(initialSituation);
  const [detail, setDetail] = useState("");
  const fill = (pid: string, sit: MessageSituation, det: string) =>
    fillTemplate(sit, { name: people.find((p) => p.id === pid)?.name, company: application.company, jobTitle: application.roleTitle, myName, detail: det });
  const [text, setText] = useState(() => fill(personId, situation, detail));
  // Where the detail (or its bracket) sits in the text, so changing it
  // touches exactly that spot, even after edits elsewhere.
  const locate = (t: string, value: string) => {
    const start = t.indexOf(value);
    return start >= 0 && t.indexOf(value, start + 1) < 0 ? { start, value } : null;
  };
  // What sits in the detail's spot: the detail, or this template's bracket
  // (null for the connection note, which has no slot).
  const slotValue = (det: string, sit: MessageSituation) => {
    const slot = DETAIL_SLOTS[sit];
    return slot ? det.replace(/\s+/g, " ").trim() || slot : null;
  };
  const locateFor = (t: string, det: string, sit: MessageSituation) => {
    const value = slotValue(det, sit);
    return value ? locate(t, value) : null;
  };
  const [detailAt, setDetailAt] = useState(() => locateFor(text, detail, situation));
  const setFilled = (t: string, det: string, sit: MessageSituation = situation) => {
    setText(t);
    setDetailAt(locateFor(t, det, sit));
  };
  // Edited by hand: then nothing refills the box silently.
  const [edited, setEdited] = useState(false);
  const [asking, setAsking] = useState<Choice | null>(null);
  const [copied, setCopied] = useState<"copied" | "failed" | null>(null);
  const textId = useId();
  const counterId = useId();

  // Your name arrives with /me: refill until the text is edited.
  useEffect(() => {
    if (!edited) setFilled(fill(personId, situation, detail), detail);
    // Only when the name changes.
  }, [myName]);

  // A new person or situation replaces the whole message: ask first when it
  // was edited by hand.
  function choose(choice: Choice) {
    if (edited) return setAsking(choice);
    apply(choice);
  }
  function apply(choice: Choice) {
    const pid = choice.personId ?? personId;
    const sit = choice.situation ?? situation;
    // A template that asks for a different detail starts with it empty: a
    // detail written for one question would read wrong in the other.
    const det = DETAIL_SLOTS[sit] === DETAIL_SLOTS[situation] ? detail : "";
    setPersonId(pid);
    setSituation(sit);
    setDetail(det);
    setFilled(fill(pid, sit, det), det, sit);
    setEdited(false);
    setAsking(null);
    setCopied(null);
  }
  // The detail changes only its own spot, even in edited text; if that spot
  // cannot be found, the text is left as it is.
  function changeDetail(next: string) {
    const previous = detail;
    setDetail(next);
    if (!edited) return setFilled(fill(personId, situation, next), next);
    const value = slotValue(next, situation);
    if (!value) return;
    if (detailAt && text.slice(detailAt.start, detailAt.start + detailAt.value.length) === detailAt.value) {
      setText(text.slice(0, detailAt.start) + value + text.slice(detailAt.start + detailAt.value.length));
      setDetailAt({ start: detailAt.start, value });
      return;
    }
    const swapped = applyDetail(text, previous, next, DETAIL_SLOTS[situation] ?? undefined);
    if (swapped !== null) setFilled(swapped, next);
  }

  const isNote = situation === "connection_note";
  const over = isNote && text.length > CONNECTION_NOTE_MAX;

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("copied");
    } catch {
      setCopied("failed");
    }
  }

  return (
    <div className="form-grid">
      {people.length > 0 && (
        <label className="field form-wide">
          <span className="field-label">For</span>
          <select value={personId} onChange={(e) => choose({ personId: e.target.value })}>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <fieldset className="form-wide touch-kinds">
        <legend className="field-label">Situation</legend>
        <div className="touch-chips">
          {MESSAGE_SITUATIONS.map((s) => (
            <label key={s} className="touch-chip">
              <input type="radio" name="template-situation" value={s} checked={situation === s} onChange={() => choose({ situation: s })} />
              {SITUATION_LABELS[s]}
            </label>
          ))}
        </div>
      </fieldset>
      {asking && (
        <div className="form-wide template-ask" role="group" aria-label="Replace your edited message?">
          <span>Replace your edited message?</span>
          <span className="template-ask-buttons">
            <button type="button" className="button-danger button-small" onClick={() => apply(asking)}>
              Replace
            </button>
            <button type="button" className="button-secondary button-small" onClick={() => setAsking(null)}>
              Keep mine
            </button>
          </span>
        </div>
      )}
      {!isNote && (
        <label className="field form-wide">
          <span className="field-label">
            One real detail<span className="field-optional"> · Optional</span>
          </span>
          <input value={detail} maxLength={200} onChange={(e) => changeDetail(e.target.value)} />
          <span className="field-help">{DETAIL_HELP[situation]}</span>
        </label>
      )}
      <label className="field form-wide" htmlFor={textId}>
        <span className="field-label">Message</span>
        <textarea
          id={textId}
          className="template-text"
          rows={isNote ? 4 : 9}
          value={text}
          aria-describedby={isNote ? counterId : undefined}
          onChange={(e) => {
            const next = e.target.value;
            setText(next);
            setEdited(true);
            setCopied(null);
            // Keep track of the detail's spot while the text around it changes.
            setDetailAt((at) => {
              if (!at) return null;
              if (next.slice(at.start, at.start + at.value.length) === at.value) return at;
              return locate(next, at.value);
            });
          }}
        />
      </label>
      {isNote && (
        <div className="form-wide template-count" id={counterId}>
          <span className={over ? "template-over" : undefined}>
            {text.length} / {CONNECTION_NOTE_MAX}
          </span>
          {over && <span className="field-warning">Longer than 200 characters. Shorten it before you send it.</span>}
        </div>
      )}
      <div className="form-actions form-wide">
        <span className="template-copied" role="status">
          {copied === "copied" ? "Copied" : copied === "failed" ? "Could not copy. Select the text and copy it." : ""}
        </span>
        <button type="button" className="button-secondary" onClick={onDone}>
          Close
        </button>
        <button type="button" className="button-primary" onClick={() => void copy()}>
          Copy
        </button>
      </div>
    </div>
  );
}
