import type { TrackerView } from "../../lib/board";

// Board | Table (mockup). Two toggle buttons; the pressed one is the view.
export function ViewToggle({ view, onChange }: { view: TrackerView; onChange: (view: TrackerView) => void }) {
  return (
    <div className="view-toggle" role="group" aria-label="View">
      {(["board", "table"] as const).map((v) => (
        <button key={v} type="button" aria-pressed={view === v} onClick={() => onChange(v)}>
          {v === "board" ? "Board" : "Table"}
        </button>
      ))}
    </div>
  );
}
