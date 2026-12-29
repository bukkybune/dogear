import { Link } from "react-router";
import { BUILTIN_CATEGORY_NAMES, type CalendarDay, type InterviewType } from "@dogear/shared";
import { authorizationLabel, followUpJobId, formatWallTime, isFollowUpItem, markDoneLabel, type CalendarItem, type FollowUpItem } from "../../lib/calendar-view";
import { formatDaysAgo } from "../../lib/dates";
import { INTERVIEW_TYPE_LABELS } from "../../lib/labels";

// One dated item, the same in the day panel and the agenda: a tag, a title,
// one line of detail, and what can be done with it. Interviews and follow-ups
// are edited in the Tracker, authorization dates in Authorization; only own
// events have Edit here.

const ESTIMATE = "Estimate, confirm with your DSO";

function interviewDetail(item: Extract<CalendarItem, { kind: "interview" }>, withDuration: boolean) {
  const { roleTitle, durationMinutes, type } = item.interview;
  const typeLabel = type === "other" ? null : INTERVIEW_TYPE_LABELS[type as InterviewType];
  return [roleTitle, withDuration && durationMinutes ? `${durationMinutes} min` : null, typeLabel].filter(Boolean).join(" · ");
}

export function itemTitle(item: CalendarItem, today: CalendarDay): string {
  switch (item.kind) {
    case "interview":
      return item.interview.company;
    case "follow_up":
      return item.followUp.company;
    case "person_follow_up":
      return item.personFollowUp.name;
    case "event":
      return item.event.title;
    case "authorization":
      return authorizationLabel(item.date, "long", today);
  }
}

// The line under a row's title.
export function itemDetail(item: CalendarItem, variant: "panel" | "agenda", today: CalendarDay, overdue: boolean): string | null {
  // Agenda tiles (mockup "agenda rows open a card"): the role only, or
  // "Estimate"; the rest is in the card.
  if (variant === "agenda") {
    if (item.kind === "interview") return item.interview.roleTitle;
    if (item.kind === "follow_up") return item.followUp.roleTitle;
    if (item.kind === "person_follow_up") return personJob(item);
    if (item.kind === "authorization") return "Estimate";
  }
  switch (item.kind) {
    case "interview":
      return interviewDetail(item, variant === "agenda");
    case "follow_up":
      return overdue ? `${item.followUp.roleTitle} · ${formatDaysAgo(daysBetween(item.day, today))}` : item.followUp.roleTitle;
    case "person_follow_up":
      return overdue ? `${personJob(item)} · ${formatDaysAgo(daysBetween(item.day, today))}` : personJob(item);
    case "event":
      return item.event.note;
    case "authorization":
      return ESTIMATE;
  }
}

export function ItemTag({ item, overdue = false }: { item: CalendarItem; overdue?: boolean }) {
  if (overdue) return <span className="cal-tag cal-tag-overdue">Overdue</span>;
  const label =
    item.kind === "interview"
      ? "Interview"
      : isFollowUpItem(item)
        ? "Follow-up"
        : item.kind === "authorization"
          ? "Authorization"
          : (item.category?.name ?? "Event");
  return <span className={`cal-tag cal-c-${item.color}${item.kind === "authorization" ? " cal-estimate" : ""}`}>{label}</span>;
}

export function ItemRow({
  item,
  variant,
  today,
  overdue = false,
  onMarkDone,
  onEdit,
  markingDone,
}: {
  item: CalendarItem;
  variant: "panel" | "agenda";
  today: CalendarDay;
  overdue?: boolean;
  onMarkDone: (item: FollowUpItem) => void;
  onEdit: (item: Extract<CalendarItem, { kind: "event" }>) => void;
  markingDone?: boolean;
}) {
  const title = itemTitle(item, today);
  const detail = itemDetail(item, variant, today, overdue);

  // The day panel puts the time on the tag line (the mockup); the agenda has
  // it in the date column.
  const panelTime =
    variant === "panel" && item.time
      ? [formatWallTime(item.time), item.kind === "interview" && item.interview.durationMinutes ? `${item.interview.durationMinutes} min` : null]
          .filter(Boolean)
          .join(" · ")
      : null;

  return (
    <div className={`cal-item cal-item-${variant}`}>
      <div className="cal-item-main">
        <div className="cal-item-tagline">
          <ItemTag item={item} overdue={overdue} />
          {variant === "agenda" && <span className="cal-item-title">{title}</span>}
          {panelTime && <span className="cal-item-time">{panelTime}</span>}
        </div>
        {variant === "panel" && <p className="cal-item-title">{title}</p>}
        {detail && <p className="cal-item-detail">{detail}</p>}
      </div>
      <div className="cal-item-actions">
        {isFollowUpItem(item) && (
          <button
            type="button"
            className="button-secondary"
            aria-label={markDoneLabel(item)}
            disabled={markingDone}
            onClick={() => onMarkDone(item)}
          >
            Mark done
          </button>
        )}
        {(item.kind === "interview" || isFollowUpItem(item)) && (
          <Link to={`/tracker/${item.kind === "interview" ? item.interview.applicationId : followUpJobId(item)}`}>Open in Tracker</Link>
        )}
        {item.kind === "authorization" && <Link to="/authorization">Open Authorization</Link>}
        {item.kind === "event" && (
          <button type="button" className="link-button" aria-label={`Edit ${item.event.title}`} onClick={() => onEdit(item)}>
            Edit
          </button>
        )}
      </div>
    </div>
  );
}

// "Backend Engineer at Acme": the job a person follow-up is for.
const personJob = (item: Extract<CalendarItem, { kind: "person_follow_up" }>) => `${item.personFollowUp.roleTitle} at ${item.personFollowUp.company}`;

const daysBetween = (from: CalendarDay, to: CalendarDay) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export const BUILTIN_LEGEND: Record<keyof typeof BUILTIN_CATEGORY_NAMES, string> = {
  interviews: "Interviews",
  follow_ups: "Follow-ups",
  authorization: "Authorization dates (estimates)",
};
