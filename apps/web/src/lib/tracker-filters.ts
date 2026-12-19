import {
  APPLICATION_SOURCES,
  APPLICATION_STATUSES,
  isNoReply,
  type ApplicationListItem,
  type ApplicationSource,
  type ApplicationStatus,
} from "@dogear/shared";
import { upcomingNextInterview } from "./interviews";

// Tracker search and filters: pure functions, so every rule is unit-tested.
// The URL holds the state (?q=…&status=…&source=…&noReply=1&upcoming=1).

export type SourceFilter = ApplicationSource | "none"; // "none" = source not set

export const SOURCE_FILTERS: readonly SourceFilter[] = [...APPLICATION_SOURCES, "none"];

export type TrackerFilters = {
  q: string;
  statuses: ApplicationStatus[];
  sources: SourceFilter[];
  noReply: boolean;
  upcoming: boolean;
};

export const NO_FILTERS: TrackerFilters = { q: "", statuses: [], sources: [], noReply: false, upcoming: false };

const SEARCH_MAX = 200;
const FILTER_KEYS = ["q", "status", "source", "noReply", "upcoming"] as const;

// Keep only known values, without repeats, in their canonical order, so the
// same filters always make the same URL.
function pickKnown<T extends string>(raw: string | null, known: readonly T[]): T[] {
  const wanted = new Set((raw ?? "").split(",").map((v) => v.trim()));
  return known.filter((value) => wanted.has(value));
}

export function parseFilters(params: URLSearchParams): TrackerFilters {
  return {
    q: (params.get("q") ?? "").slice(0, SEARCH_MAX),
    statuses: pickKnown(params.get("status"), APPLICATION_STATUSES),
    sources: pickKnown(params.get("source"), SOURCE_FILTERS),
    noReply: params.get("noReply") === "1",
    upcoming: params.get("upcoming") === "1",
  };
}

// A copy of `params` with the filters written in. Parameters that are not
// filters (e.g. a future ?view=board) are kept; empty filters are left out.
export function writeFilters(params: URLSearchParams, filters: TrackerFilters): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const key of FILTER_KEYS) next.delete(key);
  const q = filters.q.trim();
  if (q) next.set("q", q.slice(0, SEARCH_MAX));
  const statuses = APPLICATION_STATUSES.filter((s) => filters.statuses.includes(s));
  if (statuses.length) next.set("status", statuses.join(","));
  const sources = SOURCE_FILTERS.filter((s) => filters.sources.includes(s));
  if (sources.length) next.set("source", sources.join(","));
  if (filters.noReply) next.set("noReply", "1");
  if (filters.upcoming) next.set("upcoming", "1");
  return next;
}

export function hasActiveFilters(filters: TrackerFilters): boolean {
  return (
    filters.q.trim() !== "" ||
    filters.statuses.length > 0 ||
    filters.sources.length > 0 ||
    filters.noReply ||
    filters.upcoming
  );
}

// Case- and accent-insensitive: "Café" and "cafe" compare equal.
export function normalizeForSearch(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

// Every word in the query must appear somewhere in company, role, or notes
// (words can match different fields). An empty query matches everything.
export function matchesSearch(
  application: Pick<ApplicationListItem, "company" | "roleTitle" | "notes">,
  query: string,
): boolean {
  const words = normalizeForSearch(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const fields = [application.company, application.roleTitle, application.notes ?? ""].map(normalizeForSearch);
  return words.every((word) => fields.some((field) => field.includes(word)));
}

// Different filters combine with AND; choices within one filter with OR.
// No reply and Has upcoming interview use the shared helpers, so a filter
// can never disagree with what the table shows.
export function filterApplications(
  applications: ApplicationListItem[],
  filters: TrackerFilters,
  now: Date,
): ApplicationListItem[] {
  return applications.filter(
    (a) =>
      matchesSearch(a, filters.q) &&
      (filters.statuses.length === 0 || filters.statuses.includes(a.currentStatus)) &&
      (filters.sources.length === 0 || filters.sources.includes(a.source ?? "none")) &&
      (!filters.noReply || isNoReply(a, now)) &&
      (!filters.upcoming || upcomingNextInterview(a, now) !== null),
  );
}

// Display order: latest activity first, then newest created, then id. The
// API returns creation order (stable for paging), so the client sorts.
export function sortByActivity<T extends Pick<ApplicationListItem, "id" | "lastActivityAt" | "createdAt">>(
  applications: readonly T[],
): T[] {
  return [...applications].sort(
    (a, b) =>
      Date.parse(b.lastActivityAt) - Date.parse(a.lastActivityAt) ||
      Date.parse(b.createdAt) - Date.parse(a.createdAt) ||
      (b.id > a.id ? 1 : b.id < a.id ? -1 : 0),
  );
}
