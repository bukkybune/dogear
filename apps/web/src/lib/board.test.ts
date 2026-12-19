import { describe, expect, it, vi } from "vitest";
import type { ApplicationListItem, ApplicationStatus } from "@dogear/shared";
import {
  boardColumns,
  groupByStatus,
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
