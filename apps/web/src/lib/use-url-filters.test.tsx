// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router";
import { useUrlFilters } from "./use-url-filters";
import type { TrackerFilters } from "./tracker-filters";

afterEach(cleanup);

const toggle = <T,>(list: readonly T[], value: T) =>
  list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

let api: { setFilters: (update: (f: TrackerFilters) => TrackerFilters) => void } | null = null;

function Probe() {
  const { filters, setFilters } = useUrlFilters();
  api = { setFilters };
  const location = useLocation();
  return (
    <>
      <output data-testid="search">{location.search}</output>
      <output data-testid="statuses">{filters.statuses.join(",")}</output>
    </>
  );
}

function setup(entries = ["/start", "/tracker"]) {
  const router = createMemoryRouter([{ path: "*", element: <Probe /> }], {
    initialEntries: entries,
    initialIndex: entries.length - 1,
  });
  render(<RouterProvider router={router} />);
  return router;
}

const search = () => screen.getByTestId("search").textContent;

describe("useUrlFilters", () => {
  it("keeps both of two quick changes (the second does not undo the first)", async () => {
    setup();
    await act(async () => {
      // Two updates before React re-renders: the race that lost a tick.
      api!.setFilters((f) => ({ ...f, statuses: toggle(f.statuses, "applied") }));
      api!.setFilters((f) => ({ ...f, statuses: toggle(f.statuses, "screen") }));
    });
    expect(screen.getByTestId("statuses").textContent).toBe("applied,screen");
    expect(search()).toBe("?status=applied%2Cscreen");
  });

  it("keeps three quick changes across different filters", async () => {
    setup();
    await act(async () => {
      api!.setFilters((f) => ({ ...f, statuses: ["applied"] }));
      api!.setFilters((f) => ({ ...f, noReply: true }));
      api!.setFilters((f) => ({ ...f, q: "acme" }));
    });
    expect(search()).toBe("?q=acme&status=applied&noReply=1");
  });

  it("replaces history instead of adding entries, so Back leaves the page", async () => {
    const router = setup(["/start", "/tracker"]);
    await act(async () => {
      api!.setFilters((f) => ({ ...f, statuses: ["applied"] }));
    });
    await act(async () => {
      api!.setFilters((f) => ({ ...f, q: "acme" }));
    });
    expect(router.state.historyAction).toBe("REPLACE");
    await act(async () => {
      await router.navigate(-1);
    });
    expect(router.state.location.pathname).toBe("/start");
  });

  it("follows a navigation it did not make (Back, a Clear filters link)", async () => {
    const router = setup();
    await act(async () => {
      api!.setFilters((f) => ({ ...f, statuses: ["applied"] }));
    });
    // Someone else changes the URL.
    await act(async () => {
      await router.navigate("/tracker?status=offer", { replace: true });
    });
    await act(async () => {
      api!.setFilters((f) => ({ ...f, statuses: toggle(f.statuses, "saved") }));
    });
    // Built on the URL (offer), not on the remembered "applied".
    expect(screen.getByTestId("statuses").textContent).toBe("saved,offer");
  });

  it("keeps parameters that are not filters", async () => {
    setup(["/tracker?view=board"]);
    await act(async () => {
      api!.setFilters((f) => ({ ...f, upcoming: true }));
    });
    expect(search()).toBe("?view=board&upcoming=1");
  });
});
