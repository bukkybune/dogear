import { describe, expect, it, vi } from "vitest";
import type { ApplicationListItem, ApplicationStatus } from "@dogear/shared";
import {
  BOARD_EXPANDED_KEY,
  boardColumns,
  boardGridTemplate,
  foldable,
  groupByStatus,
  isFolded,
  orderColumns,
  readExpanded,
  writeExpanded,
  parseView,
  planMove,
  readStoredView,
  resolveView,
  VIEW_STORAGE_KEY,
  writeStoredView,
} from "./board";

const job = (id: string, currentStatus: ApplicationStatus) =>
  ({ id, company: id, currentStatus }) as ApplicationListItem;

describe("boardColumns", () => {
  it("shows all six columns in order with no Status filter", () => {
    expect(boardColumns({ statuses: [] })).toEqual(["saved", "applied", "screen", "interview", "offer", "closed"]);
  });

  it("shows only the chosen statuses, in board order", () => {
    expect(boardColumns({ statuses: ["screen", "applied"] })).toEqual(["applied", "screen"]);
  });
});

describe("groupByStatus", () => {
  it("groups by status, keeps the given order, and includes empty columns", () => {
    const groups = groupByStatus(
      [job("a", "applied"), job("b", "saved"), job("c", "applied")],
      ["saved", "applied", "offer"],
    );
    expect(groups.get("applied")?.map((j) => j.id)).toEqual(["a", "c"]);
    expect(groups.get("saved")?.map((j) => j.id)).toEqual(["b"]);
    expect(groups.get("offer")).toEqual([]);
  });

  it("leaves out jobs whose column is hidden", () => {
    const groups = groupByStatus([job("a", "applied"), job("b", "closed")], ["applied"]);
    expect([...groups.keys()]).toEqual(["applied"]);
    expect(groups.get("applied")?.map((j) => j.id)).toEqual(["a"]);
  });
});

describe("planMove", () => {
  it("is null for the same status (nothing is sent)", () => {
    expect(planMove(job("a", "screen"), "screen")).toBeNull();
  });

  it("moves to another status", () => {
    expect(planMove(job("a", "screen"), "interview")).toEqual({ id: "a", input: { status: "interview" } });
  });
});

describe("view preference", () => {
  it("lets the URL win, then the stored choice, then Board", () => {
    expect(resolveView(new URLSearchParams("view=table"), "board")).toBe("table");
    expect(resolveView(new URLSearchParams(""), "table")).toBe("table");
    expect(resolveView(new URLSearchParams(""), null)).toBe("board");
    expect(resolveView(new URLSearchParams("view=grid"), null)).toBe("board"); // invalid → ignored
    expect(parseView(new URLSearchParams("view=BOARD"))).toBeNull();
  });

  it("reads and writes the stored choice", () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    writeStoredView(storage, "table");
    expect(store.get(VIEW_STORAGE_KEY)).toBe("table");
    expect(readStoredView(storage)).toBe("table");
  });

  it("ignores a stored value that is not a view", () => {
    expect(readStoredView({ getItem: () => "grid" })).toBeNull();
  });

  it("never throws when storage does (private browsing, disabled storage)", () => {
    const throwing = {
      getItem: vi.fn(() => {
        throw new Error("SecurityError");
      }),
      setItem: vi.fn(() => {
        throw new Error("QuotaExceededError");
      }),
    };
    expect(readStoredView(throwing)).toBeNull();
    expect(() => writeStoredView(throwing, "table")).not.toThrow();
    expect(readStoredView(undefined)).toBeNull();
  });
});

describe("folding (trays and rails)", () => {
  const none = new Set<ApplicationStatus>();

  it("folds empty columns and Closed by default", () => {
    expect(isFolded("offer", 0, none)).toBe(true);
    expect(isFolded("closed", 3, none)).toBe(true);
    expect(isFolded("applied", 2, none)).toBe(false);
  });

  it("keeps a column the user expanded open, empty or not", () => {
    const expanded = new Set<ApplicationStatus>(["closed", "offer"]);
    expect(isFolded("closed", 3, expanded)).toBe(false);
    expect(isFolded("offer", 0, expanded)).toBe(false);
  });

  it("only offers folding where it applies", () => {
    expect(foldable("applied", 2)).toBe(false);
    expect(foldable("applied", 0)).toBe(true);
    expect(foldable("closed", 5)).toBe(true);
  });

  it("builds the grid in board order: shared width for trays, fixed rails", () => {
    expect(boardGridTemplate([false, false, true, false, true, true])).toBe(
      "minmax(0, 1fr) minmax(0, 1fr) var(--rail-width) minmax(0, 1fr) var(--rail-width) var(--rail-width)",
    );
  });

  it("remembers expanded columns, ignores junk, and never throws", () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    writeExpanded(storage, new Set<ApplicationStatus>(["closed"]));
    expect([...readExpanded(storage)]).toEqual(["closed"]);

    store.set(BOARD_EXPANDED_KEY, JSON.stringify(["closed", "bogus", 7]));
    expect([...readExpanded(storage)]).toEqual(["closed"]);
    store.set(BOARD_EXPANDED_KEY, "{not json");
    expect(readExpanded(storage).size).toBe(0);

    const throwing = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
    expect(readExpanded(throwing).size).toBe(0);
    expect(() => writeExpanded(throwing, new Set())).not.toThrow();
  });
});

describe("orderColumns (rails at the far right)", () => {
  const all = ["saved", "applied", "screen", "interview", "offer", "closed"] as const;
  const order = (folded: boolean[]) => orderColumns(all, folded).map((c) => (c.folded ? `${c.status}*` : c.status));

  it("puts open columns first, then rails, each in status order", () => {
    // Saved, Interview (in the middle) and Closed folded.
    expect(order([true, false, false, true, false, true])).toEqual([
      "applied",
      "screen",
      "offer",
      "saved*",
      "interview*",
      "closed*",
    ]);
  });

  it("returns an expanded column to its natural place", () => {
    // Interview expanded: back between Screen and Offer.
    expect(order([true, false, false, false, false, true])).toEqual([
      "applied",
      "screen",
      "interview",
      "offer",
      "saved*",
      "closed*",
    ]);
  });

  it("keeps natural order when nothing is folded, or everything is", () => {
    expect(order([false, false, false, false, false, false])).toEqual([...all]);
    expect(order([true, true, true, true, true, true])).toEqual(all.map((s) => `${s}*`));
  });

  it("makes the grid open trays then rails", () => {
    const ordered = orderColumns(all, [true, false, false, true, false, true]);
    expect(boardGridTemplate(ordered.map((c) => c.folded))).toBe(
      "minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr) var(--rail-width) var(--rail-width) var(--rail-width)",
    );
  });
});
