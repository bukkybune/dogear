// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import type { ApplicationListItem, ApplicationStatus } from "@dogear/shared";
import { Board, BoardCard } from "./Board";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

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
  closesOn: null,
  optFit: "unknown",
  sponsorship: "unknown",
  workAuthNote: null,
  linkedinCompanyUrl: null,
  notes: null,
  createdAt: "2026-12-10T12:00:00.000Z",
  updatedAt: "2026-12-10T12:00:00.000Z",
  lastActivityAt: "2026-12-10T12:00:00.000Z",
  nextInterview: null,
  peopleCount: 0,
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
    const select = screen.getByLabelText("Change status for Engineer at Acme");
    select.focus();

    await act(async () => {
      fireEvent.change(select, { target: { value: "interview" } });
    });

    const moved = within(column("interview")).getByLabelText("Change status for Engineer at Acme");
    expect(within(column("applied")).queryByText("Acme")).toBeNull();
    expect(document.activeElement).toBe(moved);
    expect((moved as HTMLSelectElement).value).toBe("interview");
  });

  it("says so when the moved card leaves the list (filtered out)", async () => {
    const onLeftList = vi.fn();
    renderBoard({ hideStatus: "offer", onLeftList });

    await act(async () => {
      fireEvent.change(screen.getByLabelText("Change status for Engineer at Acme"), { target: { value: "offer" } });
    });

    expect(screen.queryByText("Acme")).toBeNull();
    expect(onLeftList).toHaveBeenCalledTimes(1);
  });

  it("shows a tray's status pill and count", () => {
    renderBoard();
    const applied = column("applied");
    expect(within(applied).getByRole("heading").textContent).toBe("Applied, 1 job");
    expect(applied.querySelector(".tray-count")?.textContent).toBe("1");
  });
});

describe("Board folding (trays and rails)", () => {
  it("folds empty columns and Closed into rails labelled with their count", () => {
    renderBoard();
    expect(screen.getByRole("button", { name: "Offer, 0 jobs, expand column" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Closed, 0 jobs, expand column" })).toBeTruthy();
    expect(column("applied").classList.contains("tray")).toBe(true);
  });

  it("expands a rail into a tray, shows the empty slot, and remembers it", async () => {
    renderBoard();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Offer, 0 jobs, expand column" }));
    });
    expect(column("offer").classList.contains("tray")).toBe(true);
    expect(within(column("offer")).getByText("Nothing yet. Soon.")).toBeTruthy();
    expect(JSON.parse(localStorage.getItem("dogear.board.expanded") ?? "[]")).toEqual(["offer"]);

    // It can be folded again.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Fold Offer column" }));
    });
    expect(screen.getByRole("button", { name: "Offer, 0 jobs, expand column" })).toBeTruthy();
  });

  it("renders open trays first and rails at the far right, in DOM and Tab order", () => {
    renderBoard();
    // Applied and Screen have jobs; Saved, Interview, Offer (empty) and
    // Closed fold. Rails keep their status order among themselves.
    const order = [...document.querySelectorAll<HTMLElement>("[data-column]")].map(
      (c) => c.dataset.column + (c.classList.contains("rail") ? "*" : ""),
    );
    expect(order).toEqual(["applied", "screen", "saved*", "interview*", "offer*", "closed*"]);
    // Sizes come from CSS (trays share the width, rails are the rail width):
    // no inline style (responsive slice 2, strict CSP).
    expect((document.querySelector(".board") as HTMLElement).getAttribute("style")).toBeNull();
    // Tab order follows the DOM: the first rail comes after every card control.
    const focusables = [...document.querySelectorAll<HTMLElement>(".board select, .board button")];
    const firstRail = focusables.findIndex((el) => el.classList.contains("rail-button"));
    expect(focusables.slice(firstRail).every((el) => el.classList.contains("rail-button"))).toBe(true);
  });

  it("moves an expanded middle column back to its natural place", async () => {
    renderBoard();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Interview, 0 jobs, expand column" }));
    });
    const order = [...document.querySelectorAll<HTMLElement>("[data-column]")].map(
      (c) => c.dataset.column + (c.classList.contains("rail") ? "*" : ""),
    );
    expect(order).toEqual(["applied", "screen", "interview", "saved*", "offer*", "closed*"]);
  });

  it("unfolds an empty column when a card moves into it, back in its natural place", async () => {
    renderBoard();
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Change status for Engineer at Acme"), { target: { value: "saved" } });
    });
    const order = [...document.querySelectorAll<HTMLElement>("[data-column]")].map(
      (c) => c.dataset.column + (c.classList.contains("rail") ? "*" : ""),
    );
    expect(order).toEqual(["saved", "screen", "applied*", "interview*", "offer*", "closed*"]);
    // Focus followed the card to Saved.
    expect(document.activeElement).toBe(within(column("saved")).getByLabelText("Change status for Engineer at Acme"));
  });

  it("after a keyboard move into a folded column, focuses that rail", async () => {
    renderBoard();
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Change status for Engineer at Acme"), { target: { value: "closed" } });
    });
    const rail = screen.getByRole("button", { name: "Closed, 1 job, expand column" });
    expect(document.activeElement).toBe(rail);
  });
});

describe("card meta line", () => {
  it('says "Updated N days ago", and Saved cards leave it to their tag', () => {
    const router = createMemoryRouter(
      [
        {
          path: "*",
          element: (
            <Board
              applications={[job("a", "Acme", "applied"), job("i", "Initech", "saved")]}
              columns={["saved", "applied", "screen", "interview", "offer", "closed"]}
              now={now}
              onMove={() => true}
              onLeftList={() => {}}
            />
          ),
        },
      ],
      { initialEntries: ["/tracker"] },
    );
    render(<RouterProvider router={router} />);
    const card = (company: string) => screen.getByText(company).closest(".board-card")!.textContent!;
    expect(card("Acme")).toContain("Updated 9 days ago");
    expect(card("Acme")).not.toContain("Active");
    expect(card("Initech")).not.toContain("Updated");
  });
});

describe("the people tag", () => {
  it("shows \"N people\" on a card with people, and nothing without", () => {
    const router = createMemoryRouter(
      [
        {
          path: "*",
          element: (
            <Board
              applications={[{ ...job("a", "Acme", "applied"), peopleCount: 2 }, job("g", "Globex", "applied")]}
              columns={["applied"]}
              now={now}
              onMove={() => false}
              onLeftList={vi.fn()}
            />
          ),
        },
      ],
      { initialEntries: ["/tracker"] },
    );
    render(<RouterProvider router={router} />);
    expect(screen.getAllByText("2 people")).toHaveLength(1);
    expect(screen.queryByText("0 people")).toBeNull();
  });
});

describe("accessibility (audit fixes)", () => {
  it("folded rails are named starting with their visible text", async () => {
    renderBoard();
    expect(await screen.findByRole("button", { name: "Offer, 0 jobs, expand column" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Expand / })).toBeNull();
  });

  it("the board is a labelled region (its label is no longer on a plain div)", async () => {
    renderBoard();
    const board = await screen.findByRole("region", { name: "Board" });
    expect(board.classList.contains("board") || board.classList.contains("stage-list")).toBe(true);
  });

  it("each card's title link is a focus key, so the drawer can return focus to it", async () => {
    renderBoard();
    const link = (await screen.findAllByRole("link"))[0]!;
    expect(link.getAttribute("data-focus-key")).toMatch(/^card:/);
  });
});

// Fix round 1: a card's follow-up date in the right tense.
describe("card follow-up line", () => {
  const renderCard = (nextFollowUpOn: string) => {
    const router = createMemoryRouter(
      [{ path: "*", element: <BoardCard application={{ ...job("f", "Acme", "applied"), nextFollowUpOn }} now={new Date(2026, 11, 29, 10, 0)} onMove={() => undefined} /> }],
      { initialEntries: ["/tracker"] },
    );
    render(<RouterProvider router={router} />);
    return document.querySelector(".board-card")!.textContent ?? "";
  };
  it("future and today: 'Follow up <date>'; past: 'Follow-up was due <date>'", () => {
    expect(renderCard("2026-12-31")).toContain("Follow up Dec 31");
    cleanup();
    expect(renderCard("2026-12-29")).toContain("Follow up Dec 29");
    cleanup();
    const past = renderCard("2026-12-20");
    expect(past).toContain("Follow-up was due Dec 20");
    expect(past).not.toContain("Follow up Dec 20");
  });
});
