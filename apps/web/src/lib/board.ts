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

// --- Folding (Board D: trays and rails) -------------------------------------
// A column folds into a slim rail when it is empty or it is Closed, unless the
// user expanded it; an expanded column stays open (even if it later empties,
// it then shows "Nothing yet. Soon."). The user can fold it back.

export const BOARD_EXPANDED_KEY = "dogear.board.expanded";

export function foldable(status: ApplicationStatus, count: number): boolean {
  return count === 0 || status === "closed";
}

export function isFolded(status: ApplicationStatus, count: number, expanded: ReadonlySet<ApplicationStatus>): boolean {
  return foldable(status, count) && !expanded.has(status);
}

export function readExpanded(storage: Pick<Storage, "getItem"> | undefined): Set<ApplicationStatus> {
  try {
    const raw = JSON.parse(storage?.getItem(BOARD_EXPANDED_KEY) ?? "[]");
    return new Set(Array.isArray(raw) ? APPLICATION_STATUSES.filter((s) => raw.includes(s)) : []);
  } catch {
    return new Set();
  }
}

export function writeExpanded(storage: Pick<Storage, "setItem"> | undefined, expanded: ReadonlySet<ApplicationStatus>): void {
  try {
    storage?.setItem(BOARD_EXPANDED_KEY, JSON.stringify([...expanded]));
  } catch {
    // Not remembered this time.
  }
}

// Display order: open columns first (in status order), then folded rails at
// the far right (also in status order). Ordering the data, not the CSS,
// keeps what is on screen, the DOM, and the Tab order the same. Expanding a
// rail puts its column back in its natural place among the open ones.
export function orderColumns<T extends ApplicationStatus>(
  columns: readonly T[],
  folded: readonly boolean[],
): { status: T; folded: boolean }[] {
  const all = columns.map((status, i) => ({ status, folded: folded[i] ?? false }));
  return [...all.filter((c) => !c.folded), ...all.filter((c) => c.folded)];
}

// --- Phone: the board as a list grouped by stage (responsive slice 2) ---------
// Only stages with jobs are listed (to look at one stage, use Filters). A
// heading folds its stage; all are open unless the user folded them, and the
// folds are remembered in this browser.

export const PHONE_FOLDS_KEY = "dogear.tracker.folds";

export function phoneStages(
  groups: ReadonlyMap<ApplicationStatus, ApplicationListItem[]>,
): { status: ApplicationStatus; jobs: ApplicationListItem[] }[] {
  return [...groups].filter(([, jobs]) => jobs.length > 0).map(([status, jobs]) => ({ status, jobs }));
}

export function readPhoneFolds(storage: Pick<Storage, "getItem"> | undefined): Set<ApplicationStatus> {
  try {
    const raw = JSON.parse(storage?.getItem(PHONE_FOLDS_KEY) ?? "[]");
    return new Set(Array.isArray(raw) ? APPLICATION_STATUSES.filter((s) => raw.includes(s)) : []);
  } catch {
    return new Set();
  }
}

export function writePhoneFolds(storage: Pick<Storage, "setItem"> | undefined, folded: ReadonlySet<ApplicationStatus>): void {
  try {
    storage?.setItem(PHONE_FOLDS_KEY, JSON.stringify(APPLICATION_STATUSES.filter((s) => folded.has(s))));
  } catch {
    // Not remembered this time; the fold still applies for this visit.
  }
}
