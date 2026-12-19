import {
  APPLICATION_STATUSES,
  type ApplicationListItem,
  type ApplicationStatus,
  type UpdateStatusInput,
} from "@dogear/shared";
import type { TrackerFilters } from "./tracker-filters";

// Board logic: pure functions, unit-tested. The board shows the same
// filtered, activity-sorted list as the table, grouped into status columns.

// Columns in board order. Under a Status filter only the chosen statuses
// show: four always-empty columns would be clutter, and a card cannot be
// dropped somewhere the user cannot see.
export function boardColumns(filters: Pick<TrackerFilters, "statuses">): ApplicationStatus[] {
  if (filters.statuses.length === 0) return [...APPLICATION_STATUSES];
  return APPLICATION_STATUSES.filter((s) => filters.statuses.includes(s));
}

// Group already filtered and sorted jobs by status, keeping their order.
// Every column is present, even when empty.
export function groupByStatus(
  applications: readonly ApplicationListItem[],
  columns: readonly ApplicationStatus[],
): Map<ApplicationStatus, ApplicationListItem[]> {
  const groups = new Map(columns.map((status) => [status, [] as ApplicationListItem[]]));
  for (const application of applications) groups.get(application.currentStatus)?.push(application);
  return groups;
}

// A move to another status, or null when it is the same status: nothing is
// sent, so dropping a card back on its own column is a no-op.
export function planMove(
  application: Pick<ApplicationListItem, "id" | "currentStatus">,
  target: ApplicationStatus,
): { id: string; input: UpdateStatusInput } | null {
  if (target === application.currentStatus) return null;
  return { id: application.id, input: { status: target } };
}

// --- View: Board or Table ----------------------------------------------------

export type TrackerView = "board" | "table";
export const DEFAULT_VIEW: TrackerView = "board";
export const VIEW_STORAGE_KEY = "dogear.tracker.view";

const isView = (value: unknown): value is TrackerView => value === "board" || value === "table";

export function parseView(params: URLSearchParams): TrackerView | null {
  const value = params.get("view");
  return isView(value) ? value : null;
}

// Storage can throw (private browsing, storage disabled, quota): never let
// that break the page; just behave as if nothing was stored.
export function readStoredView(storage: Pick<Storage, "getItem"> | undefined): TrackerView | null {
  try {
    const value = storage?.getItem(VIEW_STORAGE_KEY);
    return isView(value) ? value : null;
  } catch {
    return null;
  }
}

export function writeStoredView(storage: Pick<Storage, "setItem"> | undefined, view: TrackerView): void {
  try {
    storage?.setItem(VIEW_STORAGE_KEY, view);
  } catch {
    // Not remembered this time; the URL still says which view is showing.
  }
}

// The URL's ?view= wins, then the remembered choice, then Board.
export function resolveView(params: URLSearchParams, stored: TrackerView | null): TrackerView {
  return parseView(params) ?? stored ?? DEFAULT_VIEW;
}

// window.localStorage itself can throw (e.g. storage blocked for the site).
export function browserStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}
