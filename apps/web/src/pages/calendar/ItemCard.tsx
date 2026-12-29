import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { BUILTIN_CATEGORY_NAMES, type InterviewType } from "@dogear/shared";
import { authorizationLabel, cardDayLabel, formatWallTime, interviewWhen, type CalendarItem, followUpJobId, isFollowUpItem, markDoneLabel, type FollowUpItem } from "../../lib/calendar-view";
import { INTERVIEW_TYPE_LABELS, STATUS_LABELS , OUTREACH_STATUS_LABELS } from "../../lib/labels";
import { safeHttpUrl } from "../../lib/links";
import { BottomSheet } from "../../components/BottomSheet";
import { useLayoutSize } from "../../lib/breakpoints";
import { ItemTag } from "./ItemRow";

// The card an agenda tile opens (mockup "Calendar · agenda rows open a card
// beside the row"). Tablet and desktop: non-modal, no backdrop, beside its
// tile (right, else left, else below or above) with a notch pointing back;
// closes with ×, Esc or a click outside. The tile's position comes from
// layout, so the card is placed with element.style from code (CSSOM, allowed
// by the strict CSP; no style attribute is written in markup). Phone (under
// 700px, lib/breakpoints.ts): the same content in the shared BottomSheet
// (responsive slice 3), with the main action as a full-width button.
// Focus moves in on open and back to the tile on close.
const GAP = 14; // above or below the row, when there is no room beside the panel
const MARGIN = 8; // from the window's edges

type Side = "right" | "left" | "below" | "above";

// An agenda row's card sits outside the agenda panel, this far past its
// edge (the mockup's space between the calendar and the card), level with
// the row; the notch points back at the row across the gap.
export const AGENDA_GAP = 30;

export function place(card: HTMLElement, tile: HTMLElement, panel: HTMLElement): Side {
  const row = tile.getBoundingClientRect();
  // Up and down follow the row; left and right follow the agenda panel.
  const across = panel.getBoundingClientRect();
  const a = { top: row.top, height: row.height, bottom: row.bottom, left: across.left, right: across.right };
  const gap = AGENDA_GAP;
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

type Props = {
  item: CalendarItem;
  anchor: HTMLElement;
  today: string;
  onClose: () => void;
  onMarkDone: (item: FollowUpItem) => void;
  onEdit: (item: Extract<CalendarItem, { kind: "event" }>) => void;
  onDelete: (item: Extract<CalendarItem, { kind: "event" }>) => Promise<void>;
  markingDone: boolean;
};

export function ItemCard(props: Props) {
  return useLayoutSize() === "phone" ? <CardSheet {...props} /> : <CardPopover {...props} />;
}

// What every card shows: title, a line under it, when, and the field rows.
function cardContent(item: CalendarItem, today: string) {
  let title = "";
  let subtitle: string | null = null;
  let when = cardDayLabel(item.day);
  const fields: { term: string; value: ReactNode }[] = [];
  if (item.kind === "interview") {
    const { company, roleTitle, scheduledAt, durationMinutes, type, linkOrLocation, notes } = item.interview;
    title = company;
    subtitle = roleTitle;
    when = interviewWhen(scheduledAt, durationMinutes);
    fields.push({ term: "Type", value: type === "other" ? "Other" : INTERVIEW_TYPE_LABELS[type as InterviewType] });
    if (linkOrLocation) {
      // A link only for http(s); anything else (an address, javascript:) is text.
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
  } else if (item.kind === "person_follow_up") {
    title = item.personFollowUp.name;
    subtitle = `${item.personFollowUp.roleTitle} at ${item.personFollowUp.company}`;
    fields.push({ term: "Status", value: OUTREACH_STATUS_LABELS[item.personFollowUp.status] });
  } else if (item.kind === "event") {
    title = item.event.title;
    if (item.event.time) when = `${when} · ${formatWallTime(item.event.time)}`;
    if (item.event.note) fields.push({ term: "Note", value: item.event.note });
  } else {
    title = authorizationLabel(item.date, "long", today);
    subtitle = BUILTIN_CATEGORY_NAMES.authorization;
    fields.push({ term: "Note", value: "Estimate, confirm with your DSO" });
  }
  return { title, subtitle, when, fields };
}

function CardBody({ item, titleId, today }: { item: CalendarItem; titleId: string; today: string }) {
  const { title, subtitle, when, fields } = cardContent(item, today);
  return (
    <>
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
    </>
  );
}

// The buttons: Open in Tracker or Open Authorization; Mark done on
// follow-ups; Edit and Delete on own events. "sheet": the main action is a
// full-width button (cal-sheet-main), the second one full width under it.
function CardActions({
  item,
  layout,
  close,
  onMarkDone,
  onEdit,
  onDelete,
  markingDone,
}: Omit<Props, "anchor" | "today" | "onClose"> & { layout: "popover" | "sheet"; close: () => void }) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => setConfirmDelete(false), [item.key]);
  const sheet = layout === "sheet";
  const main = (base: string) => `${base}${sheet ? " cal-sheet-main" : ""}`;
  const second = (base: string) => `${base}${sheet ? " cal-sheet-second" : ""}`;
  return (
    <div className={sheet ? "cal-card-actions cal-sheet-actions" : "cal-card-actions"}>
      {isFollowUpItem(item) && (
        <button
          type="button"
          className={main("button-primary")}
          aria-label={markDoneLabel(item)}
          disabled={markingDone}
          onClick={() => {
            onMarkDone(item);
            close();
          }}
        >
          Mark done
        </button>
      )}
      {(item.kind === "interview" || isFollowUpItem(item)) && (
        <Link
          className={`${isFollowUpItem(item) ? second("button-secondary") : main("button-primary")} cal-card-link`}
          to={`/tracker/${item.kind === "interview" ? item.interview.applicationId : followUpJobId(item)}`}
        >
          Open in Tracker
        </Link>
      )}
      {item.kind === "authorization" && (
        <Link className={`${main("button-primary")} cal-card-link`} to="/authorization">
          Open Authorization
        </Link>
      )}
      {item.kind === "event" &&
        (confirmDelete ? (
          <span className="cal-confirm">
            <span>Delete this event?</span>
            <button type="button" className="button-secondary" onClick={() => void onDelete(item).then(close)}>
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
              className={main("button-primary")}
              onClick={() => {
                close();
                onEdit(item);
              }}
            >
              Edit
            </button>
            <button type="button" className={second("button-secondary")} onClick={() => setConfirmDelete(true)}>
              Delete
            </button>
          </>
        ))}
    </div>
  );
}

// Phone: the card in the shared bottom sheet. Focus returns to the tile.
function CardSheet(props: Props) {
  const { item, anchor, today, onClose } = props;
  const titleId = useId();
  const returnFocus = useRef<HTMLElement | null>(anchor);
  returnFocus.current = anchor;
  return (
    <BottomSheet
      open
      onClose={onClose}
      labelledBy={titleId}
      returnFocus={returnFocus}
      className="cal-sheet"
      head={(closeButton) => (
        <>
          <ItemTag item={item} overdue={isFollowUpItem(item) && item.day < today} />
          {closeButton}
        </>
      )}
    >
      {(close) => (
        <div className="cal-sheet-body">
          <CardBody item={item} titleId={titleId} today={today} />
          <CardActions {...props} layout="sheet" close={close} />
        </div>
      )}
    </BottomSheet>
  );
}

// Tablet and desktop: the floating card beside the tile.
function CardPopover(props: Props) {
  const { item, anchor, today, onClose } = props;
  const ref = useRef<HTMLElement>(null);
  const titleId = useId();
  const [side, setSide] = useState<Side>("right");

  // Close, and give focus back to the anchor when it was in the card (or
  // nowhere): a click on another control keeps its own focus.
  const closeRef = useRef<(restore: boolean) => void>(() => {});
  closeRef.current = (restore: boolean) => {
    const active = document.activeElement;
    const focusWasHere = !active || active === document.body || (ref.current?.contains(active) ?? false);
    if (restore && focusWasHere && anchor.isConnected) anchor.focus();
    onClose();
  };

  // Position beside the tile, again on resize and scroll.
  useLayoutEffect(() => {
    const card = ref.current;
    if (!card) return;
    // Level with the whole tile, outside the agenda panel (or the day panel).
    const tile = anchor.closest<HTMLElement>(".cal-tile") ?? anchor;
    const panel = anchor.closest<HTMLElement>(".cal-agenda, .cal-day-panel") ?? tile;
    const update = () => setSide(place(card, tile, panel));
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [anchor, item.key]);

  // Focus moves into the card each time it opens (or moves to another item).
  useEffect(() => {
    ref.current?.focus();
  }, [item.key]);

  // Esc, and a click outside (not on another tile: that moves the card).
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

  return (
    <section ref={ref} role="dialog" aria-labelledby={titleId} tabIndex={-1} className={`cal-card cal-card-${side}`}>
      <div className="cal-card-head">
        <ItemTag item={item} overdue={isFollowUpItem(item) && item.day < today} />
        <button type="button" className="cal-card-close" aria-label="Close" onClick={() => closeRef.current(true)}>
          ×
        </button>
      </div>
      <CardBody item={item} titleId={titleId} today={today} />
      <CardActions {...props} layout="popover" close={() => closeRef.current(true)} />
    </section>
  );
}
