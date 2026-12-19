import type { ApplicationList, ApplicationListItem } from "@dogear/shared";

// The Tracker loads every job (decision 6d-A) so search and filters never
// miss one. Pages come from GET /applications by cursor; this walks them.

export const LOAD_ALL_CAP = 5000;
export const PAGE_SIZE = 500; // the API's maximum

export type AllApplications = {
  applications: ApplicationListItem[];
  // True when the cap stopped loading before the last page: the UI says so.
  truncated: boolean;
};

export async function loadAllApplications(
  fetchPage: (cursor: string | null) => Promise<ApplicationList>,
  cap: number = LOAD_ALL_CAP,
): Promise<AllApplications> {
  // De-duplicate by id. Creation-order paging should never repeat a job, but
  // the cost is one Map and it guards against any future change to that.
  const byId = new Map<string, ApplicationListItem>();
  let cursor: string | null = null;
  let truncated = false;

  do {
    const page = await fetchPage(cursor);
    for (const item of page.applications) {
      if (byId.size >= cap && !byId.has(item.id)) {
        truncated = true;
        break;
      }
      byId.set(item.id, item);
    }
    cursor = page.hasMore ? page.nextCursor : null;
    if (byId.size >= cap && cursor) truncated = true;
  } while (cursor && !truncated);

  return { applications: [...byId.values()], truncated };
}
