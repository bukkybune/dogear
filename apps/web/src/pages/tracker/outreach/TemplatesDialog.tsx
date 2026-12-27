import { useEffect, useId, useState } from "react";
import {
  CONNECTION_NOTE_MAX,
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

export function TemplatesDialog({ application, open, onClose }: { application: ApplicationWithTimeline; open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Templates" subtitle={`${application.roleTitle} at ${application.company}`}>
      {open && <TemplatesForm application={application} onDone={onClose} />}
    </Dialog>
  );
}

function TemplatesForm({ application, onDone }: { application: ApplicationWithTimeline; onDone: () => void }) {
  const me = useMe();
  const myName = me.data?.profile?.name ?? null;
  const { people } = application;
  // The most recently added person (people come first added first).
  const [personId, setPersonId] = useState(people.at(-1)?.id ?? "");
  const [situation, setSituation] = useState<MessageSituation>("after_accept");
  const person = people.find((p) => p.id === personId) ?? null;
  const filled = fillTemplate(situation, { name: person?.name, company: application.company, jobTitle: application.roleTitle, myName });
  const [text, setText] = useState(filled);
  const [copied, setCopied] = useState<"copied" | "failed" | null>(null);
  const textId = useId();
  const counterId = useId();

  // A new person, situation or name refills the box.
  useEffect(() => {
    setText(filled);
    setCopied(null);
  }, [filled]);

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
          <select value={personId} onChange={(e) => setPersonId(e.target.value)}>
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
              <input type="radio" name="template-situation" value={s} checked={situation === s} onChange={() => setSituation(s)} />
              {SITUATION_LABELS[s]}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="field form-wide" htmlFor={textId}>
        <span className="field-label">Message</span>
        <textarea
          id={textId}
          className="template-text"
          rows={isNote ? 4 : 10}
          value={text}
          aria-describedby={isNote ? counterId : undefined}
          onChange={(e) => {
            setText(e.target.value);
            setCopied(null);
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
