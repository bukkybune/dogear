import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { findPeopleLinks } from "@dogear/shared";
import { BottomSheet } from "../../../components/BottomSheet";
import { useMe } from "../../../lib/me";
import { useLayoutSize } from "../../../lib/breakpoints";
import { menuAlign, type MenuAlign } from "../../../lib/menu-placement";

// "Find people": searches for this job, opened in a new tab, in two groups.
// LinkedIn: the company's People tab with a keyword when its LinkedIn page is
// known, else "Find the company on LinkedIn". Google: public LinkedIn
// profiles, plus Alumni when a school is set in Settings. Dogear never reads
// the results. The flipping menu panel on tablet and desktop, the bottom
// sheet on phone. Arrow keys move across both groups, Enter opens a search,
// Escape closes (focus returns to the button).

const HELP = "Opens in a new tab.";

export function FindPeopleMenu({
  company,
  roleTitle,
  linkedinCompanyUrl,
}: {
  company: string;
  roleTitle: string;
  linkedinCompanyUrl: string | null;
}) {
  const phone = useLayoutSize() === "phone";
  const school = useMe().data?.profile?.school ?? null;
  const links = findPeopleLinks({ company, roleTitle, linkedinCompanyUrl }, school);
  const groups = [
    { name: "LinkedIn", links: links.linkedin },
    { name: "Google", links: links.google },
  ];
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
      {groups.map((group) => (
        <li key={group.name} role="none" className="find-people-group">
          {/* The visible group name; the group itself carries it for screen readers. */}
          <span className="find-people-group-name" aria-hidden="true">
            {group.name}
          </span>
          <ul role="group" aria-label={group.name}>
            {group.links.map((link) => (
              <li key={link.key} role="none">
                <a
                  role="menuitem"
                  tabIndex={-1}
                  className="find-people-item"
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={afterOpen}
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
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
