import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { PEOPLE_SEARCH_KINDS, peopleSearchUrl, type PeopleSearchKind } from "@dogear/shared";
import { BottomSheet } from "../../../components/BottomSheet";
import { useLayoutSize } from "../../../lib/breakpoints";
import { menuAlign, type MenuAlign } from "../../../lib/menu-placement";

// "Find people": LinkedIn people searches for this job, opened in a new tab.
// Dogear never reads the results. The flipping menu panel on tablet and
// desktop, the bottom sheet on phone. Arrow keys move, Enter opens a search,
// Escape closes (focus returns to the button).

const KIND_LABELS: Record<PeopleSearchKind, string> = {
  recruiters: "Recruiters",
  university_recruiters: "University recruiters",
  team: "People on the team",
  hiring_managers: "Hiring managers",
};
const HELP = "Opens LinkedIn in a new tab.";

export function FindPeopleMenu({ company, roleTitle }: { company: string; roleTitle: string }) {
  const phone = useLayoutSize() === "phone";
  const [open, setOpen] = useState(false);
  const [align, setAlign] = useState<MenuAlign>("start");
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);
  const menuId = useId();
  const titleId = useId();

  const items = () => Array.from(menuRef.current?.querySelectorAll<HTMLAnchorElement>('[role="menuitem"]') ?? []);
  const close = (returnFocus = true) => {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  };

  useEffect(() => {
    if (!open || phone) return;
    const button = buttonRef.current;
    const menu = menuRef.current;
    if (button && menu) setAlign(menuAlign(button.getBoundingClientRect(), menu.offsetWidth, window.innerWidth));
    items()[0]?.focus();
    function onPointerDown(event: PointerEvent) {
      if (!wrapRef.current?.contains(event.target as Node)) close(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
    // Runs once per opening (items and close read the latest DOM and state).
  }, [open, phone]);

  function onMenuKeyDown(event: KeyboardEvent<HTMLUListElement>) {
    const list = items();
    const at = list.indexOf(document.activeElement as HTMLAnchorElement);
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

  const menu = (afterOpen: () => void) => (
    <ul
      ref={menuRef}
      id={menuId}
      role="menu"
      aria-label="Find people"
      className={phone ? "find-people-list find-people-list--sheet" : "find-people-list"}
      onKeyDown={onMenuKeyDown}
    >
      {PEOPLE_SEARCH_KINDS.map((kind) => (
        <li key={kind} role="none">
          <a
            role="menuitem"
            tabIndex={-1}
            className="find-people-item"
            href={peopleSearchUrl(kind, { company, roleTitle })}
            target="_blank"
            rel="noopener noreferrer"
            onClick={afterOpen}
          >
            {KIND_LABELS[kind]}
          </a>
        </li>
      ))}
    </ul>
  );

  return (
    <div ref={wrapRef} className="find-people-wrap">
      <button
        ref={buttonRef}
        type="button"
        className="button-secondary button-small"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        Find people
      </button>
      {!phone && open && (
        <div className={`menu-panel menu-panel--${align} find-people-panel`}>
          {menu(() => close(false))}
          <p className="find-people-help">{HELP}</p>
        </div>
      )}
      {phone && (
        <BottomSheet
          open={open}
          onClose={() => setOpen(false)}
          labelledBy={titleId}
          returnFocus={buttonRef}
          initialFocus='[role="menuitem"]'
          className="find-people-sheet"
          head={(closeButton) => (
            <>
              <h2 id={titleId}>Find people</h2>
              {closeButton}
            </>
          )}
        >
          {(closeSheet) => (
            <>
              {menu(closeSheet)}
              <p className="find-people-help">{HELP}</p>
            </>
          )}
        </BottomSheet>
      )}
    </div>
  );
}
