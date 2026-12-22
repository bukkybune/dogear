import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { BUILTIN_CATEGORY_NAMES, type InterviewType } from "@dogear/shared";
import { authorizationLabel, cardDayLabel, formatWallTime, interviewWhen, type CalendarItem } from "../../lib/calendar-view";
import { INTERVIEW_TYPE_LABELS, STATUS_LABELS } from "../../lib/labels";
import { safeHttpUrl } from "../../lib/links";
import { ItemTag } from "./ItemRow";

// The card an agenda row or a month chip opens (mockup "Calendar · agenda
// rows open a card beside the row"). Non-modal: no backdrop, the page stays
// usable. Beside its anchor (right, else left, else below or above) with a
// notch pointing back; on a phone (640px and under) a bottom sheet.
// Closes with ×, Esc or a click outside; focus moves in on open and back to
// the anchor on close. The anchor's position comes from layout, so the card
// is placed with element.style from code (CSSOM, allowed by the strict CSP;
// no style attribute is ever written in markup).

export const PHONE_QUERY = "(max-width: 640px)";
const GAP = 14; // between the anchor and the card (the notch sits in it)
const MARGIN = 8; // from the window's edges

type Side = "right" | "left" | "below" | "above";

// An agenda row's card sits outside the agenda panel, this far past its
// edge (the mockup's space between the calendar and the card), level with
// the row; the notch points back at the row across the gap.
export const AGENDA_GAP = 30;

export function place(card: HTMLElement, anchor: HTMLElement, column?: HTMLElement): Side {
  const row = anchor.getBoundingClientRect();
  // Up and down follow the row; left and right follow the panel, when there is one.
  const across = column?.getBoundingClientRect() ?? row;
  const a = { top: row.top, height: row.height, bottom: row.bottom, left: across.left, right: across.right };
  const gap = column ? AGENDA_GAP : GAP;
  const w = card.offsetWidth;
  const h = card.offsetHeight;
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, Math.max(lo, hi)));
  let side: Side;
  let left: number;
  let top: number;
  if (a.right + gap + w <= vw - MARGIN || a.left - gap - w >= MARGIN) {
    side = a.right + gap + w <= vw - MARGIN ? "right" : "left";
    left = side === "right" ? a.right + gap : a.left - gap - w;
    top = clamp(a.top + a.height / 2 - 40, MARGIN, vh - h - MARGIN);
    card.style.setProperty("--cal-notch", `${clamp(a.top + a.height / 2 - top, 18, h - 18)}px`);
  } else {
    side = a.bottom + GAP + h <= vh - MARGIN || a.top - GAP - h < MARGIN ? "below" : "above";
    top = side === "below" ? a.bottom + GAP : a.top - GAP - h;
    left = clamp(row.left + Math.min(row.width, w) / 2 - w / 2, MARGIN, vw - w - MARGIN);
    card.style.setProperty("--cal-notch", `${clamp(row.left + row.width / 2 - left, 18, w - 18)}px`);
  }
  card.style.left = `${Math.round(left)}px`;
  card.style.top = `${Math.round(top)}px`;
  return side;
}

// True at phone width (the card becomes a bottom sheet, chips become dots).
export function usePhone(): boolean {
  const [phone, setPhone] = useState(() => window.matchMedia?.(PHONE_QUERY).matches ?? false);
  useEffect(() => {
    const query = window.matchMedia?.(PHONE_QUERY);
    if (!query) return;
    const update = () => setPhone(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return phone;
}

export function ItemCard({
  item,
  anchor,
  today,
  onClose,
  onMarkDone,
  onEdit,
  onDelete,
  markingDone,
}: {
  item: CalendarItem;
  anchor: HTMLElement;
  today: string;
  onClose: () => void;
  onMarkDone: (item: Extract<CalendarItem, { kind: "follow_up" }>) => void;
  onEdit: (item: Extract<CalendarItem, { kind: "event" }>) => void;
  onDelete: (item: Extract<CalendarItem, { kind: "event" }>) => Promise<void>;
  markingDone: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  const titleId = useId();
  const phone = usePhone();
  const [side, setSide] = useState<Side>("right");
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Close, and give focus back to the anchor when it was in the card (or
  // nowhere): a click on another control keeps its own focus.
  const closeRef = useRef<(restore: boolean) => void>(() => {});
  closeRef.current = (restore: boolean) => {
    const active = document.activeElement;
    const focusWasHere = !active || active === document.body || (ref.current?.contains(active) ?? false);
    if (restore && focusWasHere && anchor.isConnected) anchor.focus();
    onClose();
  };

  // Position beside the anchor (desktop), again on resize and scroll.
  useLayoutEffect(() => {
    const card = ref.current;
    if (!card) return;
    if (phone) {
      card.style.removeProperty("left");
      card.style.removeProperty("top");
      card.style.removeProperty("--cal-notch");
      return;
    }
    // An agenda row: level with the whole tile, outside the agenda panel.
    // A month chip: beside the chip.
    const tile = anchor.closest<HTMLElement>(".cal-tile");
    const panel = tile ? (anchor.closest<HTMLElement>(".cal-agenda") ?? undefined) : undefined;
    const update = () => setSide(place(card, tile ?? anchor, panel));
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [anchor, phone, item.key, confirmDelete]);

  // Focus moves into the card each time it opens (or moves to another item).
  useEffect(() => {
    ref.current?.focus();
    setConfirmDelete(false);
  }, [item.key]);

  // Esc, and a click outside (not on another row or chip: those move the card).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) closeRef.current(true);
    };
    const onClick = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (!target || ref.current?.contains(target) || target.closest("[data-cal-anchor]")) return;
      if (target.closest("dialog[open]")) return; // the Edit event dialog
      closeRef.current(true);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("click", onClick, true);
    };
  }, []);

  const overdue = item.kind === "follow_up" && item.day < today;
  let title = "";
  let subtitle: string | null = null;
  let when = cardDayLabel(item.day);
  const fields: { term: string; value: React.ReactNode }[] = [];

  if (item.kind === "interview") {
    const { company, roleTitle, scheduledAt, durationMinutes, type, linkOrLocation, notes } = item.interview;
    title = company;
    subtitle = roleTitle;
    when = interviewWhen(scheduledAt, durationMinutes);
    fields.push({ term: "Type", value: type === "other" ? "Other" : INTERVIEW_TYPE_LABELS[type as InterviewType] });
    if (linkOrLocation) {
      const href = safeHttpUrl(linkOrLocation);
      fields.push({
        term: "Where",
        value: href ? (
          <a href={href} target="_blank" rel="noopener noreferrer">
            {linkOrLocation}
          </a>
        ) : (
          linkOrLocation
        ),
      });
    }
    if (notes) fields.push({ term: "Notes", value: notes });
  } else if (item.kind === "follow_up") {
    title = item.followUp.company;
    subtitle = item.followUp.roleTitle;
    fields.push({ term: "Status", value: STATUS_LABELS[item.followUp.currentStatus] });
    if (item.followUp.notes) fields.push({ term: "Notes", value: item.followUp.notes });
  } else if (item.kind === "event") {
    title = item.event.title;
    if (item.event.time) when = `${when} · ${formatWallTime(item.event.time)}`;
    if (item.event.note) fields.push({ term: "Note", value: item.event.note });
  } else {
    title = authorizationLabel(item.date, "long");
    subtitle = BUILTIN_CATEGORY_NAMES.authorization;
    fields.push({ term: "Note", value: "Estimate, confirm with your DSO" });
  }

  return (
    <section
      ref={ref}
      role="dialog"
      aria-labelledby={titleId}
      tabIndex={-1}
      className={`cal-card ${phone ? "cal-card-sheet" : `cal-card-${side}`}`}
    >
      <div className="cal-card-head">
        <ItemTag item={item} overdue={overdue} />
        <button type="button" className="cal-card-close" aria-label="Close" onClick={() => closeRef.current(true)}>
          ×
        </button>
      </div>
      <h2 id={titleId} className="cal-card-title">
        {title}
      </h2>
      {subtitle && <p className="cal-card-sub">{subtitle}</p>}
      <p className="cal-card-when">{when}</p>
      {fields.length > 0 && (
        <dl className="cal-card-fields">
          {fields.map((f) => (
            <div key={f.term}>
              <dt>{f.term}</dt>
              <dd>{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="cal-card-actions">
        {item.kind === "follow_up" && (
          <button
            type="button"
            className="button-primary"
            aria-label={`Mark done: ${item.followUp.company} follow-up`}
            disabled={markingDone}
            onClick={() => {
              onMarkDone(item);
              closeRef.current(true);
            }}
          >
            Mark done
          </button>
        )}
        {(item.kind === "interview" || item.kind === "follow_up") && (
          <Link
            className={`${item.kind === "follow_up" ? "button-secondary" : "button-primary"} cal-card-link`}
            to={`/tracker/${item.kind === "interview" ? item.interview.applicationId : item.followUp.applicationId}`}>
            Open in Tracker
          </Link>
        )}
        {item.kind === "authorization" && (
          <Link className="button-primary cal-card-link" to="/authorization">
            Open Authorization
          </Link>
        )}
        {item.kind === "event" &&
          (confirmDelete ? (
            <span className="cal-confirm">
              <span>Delete this event?</span>
              <button
                type="button"
                className="button-secondary"
                onClick={() => {
                  void onDelete(item).then(() => closeRef.current(true));
                }}
              >
                Yes, delete
              </button>
              <button type="button" className="link-button" onClick={() => setConfirmDelete(false)}>
                Keep it
              </button>
            </span>
          ) : (
            <>
              <button
                type="button"
                className="button-primary"
                onClick={() => {
                  closeRef.current(true);
                  onEdit(item);
                }}
              >
                Edit
              </button>
              <button type="button" className="button-secondary" onClick={() => setConfirmDelete(true)}>
                Delete
              </button>
            </>
          ))}
      </div>
    </section>
  );
}
