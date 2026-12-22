import { useEffect, useRef, useState } from "react";
import type { LayoutSize } from "../../lib/breakpoints";
import { APPLICATION_STATUSES } from "@dogear/shared";
import { MultiSelectMenu } from "../../components/MultiSelectMenu";
import { SOURCE_LABELS, STATUS_LABELS } from "../../lib/labels";
import { NO_FILTERS, SOURCE_FILTERS, type SourceFilter, type TrackerFilters } from "../../lib/tracker-filters";
import { activeFilterCount, FilterSheet } from "./FilterSheet";

const SEARCH_DEBOUNCE_MS = 200;

const STATUS_OPTIONS = APPLICATION_STATUSES.map((value) => ({ value, label: STATUS_LABELS[value] }));
const SOURCE_OPTIONS = SOURCE_FILTERS.map((value: SourceFilter) => ({
  value,
  label: value === "none" ? "Not set" : SOURCE_LABELS[value],
}));
// Tablet: the two toggles live in a "More" menu.
type MoreOption = "noReply" | "upcoming";
const MORE_OPTIONS: { value: MoreOption; label: string }[] = [
  { value: "noReply", label: "No reply" },
  { value: "upcoming", label: "Has upcoming interview" },
];

// The bar above the table (mockup: search, Status ▾, Source ▾), plus the
// No reply and Has upcoming interview toggles. It only reports changes; the
// page writes them to the URL. By width (responsive slice 2):
// - desktop: as before (menus and two chips);
// - tablet: Status, Source and More (the two toggles);
// - phone: one Filters button that opens the bottom sheet.
export function FilterBar({
  filters,
  onChange,
  variant = "desktop",
  shown = 0,
}: {
  variant?: LayoutSize;
  // Jobs shown with the current filters ("Show N jobs" in the phone sheet).
  shown?: number;
  filters: TrackerFilters;
  // An update applied to the latest filters (read fresh from the URL), so
  // quick successive changes never overwrite each other.
  onChange: (update: (latest: TrackerFilters) => TrackerFilters) => void;
}) {
  // The input updates at once; the filter (and the URL) 200 ms after typing stops.
  const [query, setQuery] = useState(filters.q);
  const latest = useRef({ filters, onChange });
  latest.current = { filters, onChange };

  useEffect(() => {
    if (query.trim() === latest.current.filters.q.trim()) return;
    const timer = window.setTimeout(() => {
      latest.current.onChange((f) => ({ ...f, q: query }));
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query]);

  // The URL changed from outside (Clear filters, Back): show it in the box.
  useEffect(() => {
    setQuery((current) => (current.trim() === filters.q.trim() ? current : filters.q));
  }, [filters.q]);

  const [sheetOpen, setSheetOpen] = useState(false);
  const filtersButton = useRef<HTMLButtonElement>(null);
  const toggleIn = <T,>(list: readonly T[], value: T) =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
  const anyActive =
    filters.statuses.length > 0 || filters.sources.length > 0 || filters.noReply || filters.upcoming || query.trim() !== "";

  const search = (
    <label className="filter-search">
      <span className="visually-hidden">Search jobs</span>
      <input type="search" placeholder="Search jobs" value={query} maxLength={200} onChange={(e) => setQuery(e.target.value)} />
    </label>
  );

  if (variant === "phone") {
    const count = activeFilterCount(filters);
    return (
      <div className="filter-bar filter-bar--phone" role="search">
        {search}
        <button ref={filtersButton} type="button" className="filters-button" aria-haspopup="dialog" onClick={() => setSheetOpen(true)}>
          Filters
          {count > 0 && <span className="filters-count">{count}</span>}
        </button>
        <FilterSheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          filters={filters}
          onChange={onChange}
          shown={shown}
          returnFocus={filtersButton}
        />
      </div>
    );
  }

  const statusMenu = (
    <MultiSelectMenu
      label="Status"
      options={STATUS_OPTIONS}
      selected={filters.statuses}
      onToggle={(value) => onChange((f) => ({ ...f, statuses: toggleIn(f.statuses, value) }))}
      onClear={() => onChange((f) => ({ ...f, statuses: [] }))}
    />
  );
  const sourceMenu = (
    <MultiSelectMenu
      label="Source"
      options={SOURCE_OPTIONS}
      selected={filters.sources}
      onToggle={(value) => onChange((f) => ({ ...f, sources: toggleIn(f.sources, value) }))}
      onClear={() => onChange((f) => ({ ...f, sources: [] }))}
    />
  );

  if (variant === "tablet") {
    const more: MoreOption[] = [...(filters.noReply ? ["noReply" as const] : []), ...(filters.upcoming ? ["upcoming" as const] : [])];
    return (
      <div className="filter-bar filter-bar--tablet" role="search">
        {search}
        {statusMenu}
        {sourceMenu}
        <MultiSelectMenu
          label="More"
          options={MORE_OPTIONS}
          selected={more}
          onToggle={(value) => onChange((f) => ({ ...f, [value]: !f[value] }))}
          onClear={() => onChange((f) => ({ ...f, noReply: false, upcoming: false }))}
        />
        {anyActive && (
          <button
            type="button"
            className="link-button"
            onClick={() => {
              setQuery("");
              onChange(() => NO_FILTERS);
            }}
          >
            Clear filters
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="filter-bar" role="search">
      <label className="filter-search">
        <span className="visually-hidden">Search jobs</span>
        <input
          type="search"
          placeholder="Search jobs"
          value={query}
          maxLength={200}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <MultiSelectMenu
        label="Status"
        options={STATUS_OPTIONS}
        selected={filters.statuses}
        onToggle={(value) => onChange((f) => ({ ...f, statuses: toggleIn(f.statuses, value) }))}
        onClear={() => onChange((f) => ({ ...f, statuses: [] }))}
      />
      <MultiSelectMenu
        label="Source"
        options={SOURCE_OPTIONS}
        selected={filters.sources}
        onToggle={(value) => onChange((f) => ({ ...f, sources: toggleIn(f.sources, value) }))}
        onClear={() => onChange((f) => ({ ...f, sources: [] }))}
      />
      <button type="button" className="chip" aria-pressed={filters.noReply} onClick={() => onChange((f) => ({ ...f, noReply: !f.noReply }))}>
        No reply
      </button>
      <button type="button" className="chip" aria-pressed={filters.upcoming} onClick={() => onChange((f) => ({ ...f, upcoming: !f.upcoming }))}>
        Has upcoming interview
      </button>
      {anyActive && (
        <button
          type="button"
          className="link-button"
          onClick={() => {
            setQuery("");
            onChange(() => NO_FILTERS);
          }}
        >
          Clear filters
        </button>
      )}
    </div>
  );
}
