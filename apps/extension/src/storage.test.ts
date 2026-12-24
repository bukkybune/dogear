// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { chromeStorage } from "./storage";

function fakeChrome() {
  const data: Record<string, unknown> = {};
  const local = {
    get: vi.fn(async (key: string) => (key in data ? { [key]: data[key] } : {})),
    set: vi.fn(async (items: Record<string, unknown>) => void Object.assign(data, items)),
    remove: vi.fn(async (key: string) => void delete data[key]),
  };
  vi.stubGlobal("chrome", { storage: { local } });
  return { data, local };
}
afterEach(() => vi.unstubAllGlobals());

describe("the session storage", () => {
  it("keeps the session in chrome.storage.local, never localStorage", async () => {
    const { data, local } = fakeChrome();
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    await chromeStorage.setItem("sb-session", "value");
    expect(data).toEqual({ "sb-session": "value" });
    expect(await chromeStorage.getItem("sb-session")).toBe("value");
    await chromeStorage.removeItem("sb-session");
    expect(await chromeStorage.getItem("sb-session")).toBeNull();
    expect(local.set).toHaveBeenCalledTimes(1);
    expect(setItem).not.toHaveBeenCalled();
  });

  it("reads anything that is not a string as no session", async () => {
    const { data } = fakeChrome();
    data["sb-session"] = { not: "a string" };
    expect(await chromeStorage.getItem("sb-session")).toBeNull();
  });
});
