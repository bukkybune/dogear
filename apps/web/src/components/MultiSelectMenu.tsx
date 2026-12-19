import { useEffect, useId, useRef } from "react";

// A dropdown of checkboxes built on <details>/<summary>: keyboard-operable,
// no library, CSP-safe. <details> does not close on Escape or outside click by
// itself, so this adds:
// - Escape: close and return focus to the trigger (the summary).
// - Outside click: close. Focus returns to the trigger only if the click
//   landed on nothing focusable; clicking the search box keeps focus there.
// - Tabbing out of the open menu: close, focus stays where it went.
export function MultiSelectMenu<T extends string>({
  label,
  options,
  selected,
  onToggle,
  onClear,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  selected: readonly T[];
  // Report the change, not a new full list: a list computed from `selected`
  // can be stale when two boxes are ticked before the page re-renders.
  onToggle: (value: T) => void;
  onClear: () => void;
}) {
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const summaryRef = useRef<HTMLElement>(null);
  const legendId = useId();

  useEffect(() => {
    const details = detailsRef.current;
    if (!details) return;
    const close = () => {
      details.open = false;
    };

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && details!.open) {
        event.stopPropagation(); // do not also close the drawer behind it
        close();
        summaryRef.current?.focus();
      }
    }
    function onPointerDown(event: PointerEvent) {
      if (!details!.open || details!.contains(event.target as Node)) return;
      close();
      const target = event.target as HTMLElement | null;
      const focusable = target?.closest("a, button, input, select, textarea, summary, [tabindex]");
      // After the browser's own mousedown handling, which would otherwise
      // move focus to the page right after we set it.
      if (!focusable) window.setTimeout(() => summaryRef.current?.focus(), 0);
    }
    function onFocusOut(event: FocusEvent) {
      const next = event.relatedTarget as Node | null;
      if (details!.open && next && !details!.contains(next)) close();
    }

    details.addEventListener("keydown", onKeyDown);
    details.addEventListener("focusout", onFocusOut);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      details.removeEventListener("keydown", onKeyDown);
      details.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, []);

  return (
    <details ref={detailsRef} className="menu">
      <summary ref={summaryRef} className="menu-trigger">
        {label}
        {selected.length > 0 && <span className="menu-count"> · {selected.length}</span>}
        <span aria-hidden="true" className="menu-caret">
          ▾
        </span>
      </summary>
      <fieldset className="menu-panel" aria-labelledby={legendId}>
        <legend id={legendId} className="visually-hidden">
          {label}
        </legend>
        {options.map((option) => (
          <label key={option.value} className="menu-option">
            <input
              type="checkbox"
              checked={selected.includes(option.value)}
              onChange={() => onToggle(option.value)}
            />
            {option.label}
          </label>
        ))}
        {selected.length > 0 && (
          <button type="button" className="link-button menu-clear" onClick={onClear}>
            Clear
          </button>
        )}
      </fieldset>
    </details>
  );
}
