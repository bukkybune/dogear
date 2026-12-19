// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import type { ApplicationListItem, ApplicationStatus } from "@dogear/shared";
import { Board } from "./Board";

afterEach(cleanup);

const now = new Date("2026-12-19T15:00:00Z");
const job = (id: string, company: string, currentStatus: ApplicationStatus): ApplicationListItem => ({
  id,
  company,
  roleTitle: "Engineer",
  jobUrl: null,
  source: null,
  currentStatus,
  closedReason: null,
  nextFollowUpOn: null,
  notes: null,
  createdAt: "2026-12-10T12:00:00.000Z",
  updatedAt: "2026-12-10T12:00:00.000Z",
  lastActivityAt: "2026-12-10T12:00:00.000Z",
  nextInterview: null,
});

// A board whose moves update the list at once, like the optimistic update.
// `hideStatus` simulates a filter that a moved card can fall out of.
function Harness({ hideStatus, onLeftList }: { hideStatus?: ApplicationStatus; onLeftList: () => void }) {
  const [jobs, setJobs] = useState([job("a", "Acme", "applied"), job("g", "Globex", "screen")]);
  const shown = jobs.filter((j) => j.currentStatus !== hideStatus);
  return (
    <Board
      applications={shown}
      columns={["saved", "applied", "screen", "interview", "offer", "closed"]}
      now={now}
      onMove={(application, target) => {
        if (application.currentStatus === target) return false;
        setJobs((all) => all.map((j) => (j.id === application.id ? { ...j, currentStatus: target } : j)));
        return true;
      }}
      onLeftList={onLeftList}
    />
  );
}

function renderBoard(props: { hideStatus?: ApplicationStatus; onLeftList?: () => void } = {}) {
  const onLeftList = props.onLeftList ?? vi.fn();
  const router = createMemoryRouter([{ path: "*", element: <Harness hideStatus={props.hideStatus} onLeftList={onLeftList} /> }], {
    initialEntries: ["/tracker"],
  });
  render(<RouterProvider router={router} />);
  return { onLeftList };
}

const column = (status: string) => document.querySelector<HTMLElement>(`[data-column="${status}"]`)!;

describe("Board keyboard path (card select)", () => {
  it("moves the card to the new column and keeps focus on its select there", async () => {
    renderBoard();
    const select = screen.getByLabelText("Status for Engineer at Acme");
    select.focus();

    await act(async () => {
      fireEvent.change(select, { target: { value: "interview" } });
    });

    const moved = within(column("interview")).getByLabelText("Status for Engineer at Acme");
    expect(within(column("applied")).queryByText("Acme")).toBeNull();
    expect(document.activeElement).toBe(moved);
    expect((moved as HTMLSelectElement).value).toBe("interview");
  });

  it("says so when the moved card leaves the list (filtered out)", async () => {
    const onLeftList = vi.fn();
    renderBoard({ hideStatus: "offer", onLeftList });

    await act(async () => {
      fireEvent.change(screen.getByLabelText("Status for Engineer at Acme"), { target: { value: "offer" } });
    });

    expect(screen.queryByText("Acme")).toBeNull();
    expect(onLeftList).toHaveBeenCalledTimes(1);
  });

  it("shows each column's count and an empty column's message", () => {
    renderBoard();
    expect(within(column("applied")).getByRole("heading").textContent).toBe("Applied · 1");
    expect(within(column("offer")).getByText("Nothing yet")).toBeTruthy();
  });
});
