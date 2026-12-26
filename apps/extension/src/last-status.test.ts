// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { LAST_STATUS_KEY, loadLastStatus, saveLastStatus } from "./last-status";

function fakeChrome() {
  const data: Record<string, unknown> = {};
  const local = {
    get: vi.fn(async (key: string) => (key in data ? { [key]: data[key] } : {})),
    set: vi.fn(async (items: Record<string, unknown>) => void Object.assign(data, items)),
  };
  vi.stubGlobal("chrome", { storage: { local } });
  return { data, local };
}
afterEach(() => vi.unstubAllGlobals());

describe("the last status picked for a new job", () => {
  it("is kept in chrome.storage.local, never localStorage", async () => {
    const { data } = fakeChrome();
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    await saveLastStatus("applied");
    expect(data).toEqual({ [LAST_STATUS_KEY]: "applied" });
    expect(await loadLastStatus()).toBe("applied");
    expect(setItem).not.toHaveBeenCalled();
  });

  it("falls back to Saved the first time", async () => {
    fakeChrome();
    expect(await loadLastStatus()).toBe("saved");
  });

  it.each([["closed"], ["rejected"], [""], [42], [null], [{ status: "applied" }]])(
    "falls back to Saved for an invalid value (%j), never Closed",
    async (value) => {
      const { data } = fakeChrome();
      data[LAST_STATUS_KEY] = value;
      expect(await loadLastStatus()).toBe("saved");
    },
  );

  it("never stores Closed", async () => {
    const { local } = fakeChrome();
    await saveLastStatus("closed");
    expect(local.set).not.toHaveBeenCalled();
  });

  it("falls back to Saved when storage cannot be read", async () => {
    vi.stubGlobal("chrome", { storage: { local: { get: vi.fn(async () => Promise.reject(new Error("no"))) } } });
    expect(await loadLastStatus()).toBe("saved");
  });
});
