import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router";
import { parseFilters, writeFilters, type TrackerFilters } from "./tracker-filters";

// The Tracker's filters, read from and written to the URL.
//
// Writes use replace, not push: typing or ticking a box should not add Back
// steps; Back still closes the drawer or leaves the page.
//
// setSearchParams does not see a change that has not committed yet, so two
// quick changes (tick Applied, tick Screen) would each start from the old URL
// and the second would undo the first. So the hook remembers what it last
// asked for and builds on that until the URL catches up. A URL it did not
// write (Back, a Clear filters link) drops that memory, so it never fights
// real navigation.
export function useUrlFilters() {
  const [searchParams, setSearchParams] = useSearchParams();
  const pending = useRef<{ next: URLSearchParams; written: Set<string> } | null>(null);

  useEffect(() => {
    const now = searchParams.toString();
    if (!pending.current) return;
    if (now === pending.current.next.toString() || !pending.current.written.has(now)) pending.current = null;
  }, [searchParams]);

  // Every URL change from the Tracker goes through here, so filters and the
  // view (?view=) build on each other instead of racing.
  const updateParams = (change: (latest: URLSearchParams) => URLSearchParams) => {
    const base = pending.current?.next ?? searchParams;
    const next = change(new URLSearchParams(base));
    pending.current = { next, written: new Set([...(pending.current?.written ?? []), next.toString()]) };
    setSearchParams(next, { replace: true });
  };

  const setFilters = (update: (latest: TrackerFilters) => TrackerFilters) =>
    updateParams((base) => writeFilters(base, update(parseFilters(base))));

  return { filters: parseFilters(searchParams), setFilters, updateParams, searchParams };
}
