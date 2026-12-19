import { describe, expect, it, vi } from "vitest";
import type { ApplicationList, ApplicationListItem } from "@dogear/shared";
import { loadAllApplications } from "./load-all";

const item = (id: string) => ({ id, company: id }) as ApplicationListItem;

// A fake API: pages of the given ids, linked by cursors "1", "2", ...
function fakePages(pages: string[][]) {
  const calls: (string | null)[] = [];
  const fetchPage = vi.fn(async (cursor: string | null): Promise<ApplicationList> => {
    calls.push(cursor);
    const index = cursor === null ? 0 : Number(cursor);
    const hasMore = index < pages.length - 1;
    return { applications: pages[index]!.map(item), hasMore, nextCursor: hasMore ? String(index + 1) : null };
  });
  return { fetchPage, calls };
}

describe("loadAllApplications", () => {
  it("follows nextCursor to the last page", async () => {
    const { fetchPage, calls } = fakePages([["a", "b"], ["c", "d"], ["e"]]);
    const result = await loadAllApplications(fetchPage);
    expect(result.applications.map((a) => a.id)).toEqual(["a", "b", "c", "d", "e"]);
    expect(result.truncated).toBe(false);
    expect(calls).toEqual([null, "1", "2"]);
  });

  it("drops a job that appears on two pages (de-duplicated by id)", async () => {
    const { fetchPage } = fakePages([["a", "b"], ["b", "c"]]);
    const result = await loadAllApplications(fetchPage);
    expect(result.applications.map((a) => a.id)).toEqual(["a", "b", "c"]);
  });

  it("stops at the cap, says it was cut off, and does not fetch further", async () => {
    const { fetchPage, calls } = fakePages([["a", "b"], ["c", "d"], ["e", "f"]]);
    const result = await loadAllApplications(fetchPage, 3);
    expect(result.applications.map((a) => a.id)).toEqual(["a", "b", "c"]);
    expect(result.truncated).toBe(true);
    expect(calls).toEqual([null, "1"]);
  });

  it("is not truncated when the cap is reached exactly on the last page", async () => {
    const { fetchPage } = fakePages([["a", "b"], ["c", "d"]]);
    const result = await loadAllApplications(fetchPage, 4);
    expect(result.truncated).toBe(false);
    expect(result.applications).toHaveLength(4);
  });

  it("handles an empty account", async () => {
    const { fetchPage } = fakePages([[]]);
    expect(await loadAllApplications(fetchPage)).toEqual({ applications: [], truncated: false });
  });
});
