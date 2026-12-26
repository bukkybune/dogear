// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { isPlatformHost, KNOWN_COMPANIES_KEY, knownCompanyFor, rememberCompany } from "./known-companies";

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

describe("the company remembered for a host", () => {
  it("is kept per host in chrome.storage.local, never localStorage", async () => {
    const { data } = fakeChrome();
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    await rememberCompany("https://www.careers.acme.example/jobs/1?x=1", "  Acme  ");
    expect(data[KNOWN_COMPANIES_KEY]).toEqual({ "careers.acme.example": "Acme" });
    expect(await knownCompanyFor("https://careers.acme.example/jobs/2")).toBe("Acme");
    expect(await knownCompanyFor("https://other.example/")).toBeNull();
    expect(setItem).not.toHaveBeenCalled();
  });

  it("is never kept or read for a job platform's host", async () => {
    const { local, data } = fakeChrome();
    await rememberCompany("https://www.linkedin.com/jobs/view/1/", "Acme");
    await rememberCompany("https://job-boards.greenhouse.io/acme/jobs/1", "Acme");
    await rememberCompany("https://recruitingbypaycor.com/career/1", "Acme");
    expect(local.set).not.toHaveBeenCalled();
    data[KNOWN_COMPANIES_KEY] = { "linkedin.com": "Acme" };
    expect(await knownCompanyFor("https://www.linkedin.com/jobs/view/2/")).toBeNull();
  });

  it("tells platform hosts apart from company hosts", () => {
    expect(isPlatformHost("indeed.com")).toBe(true);
    expect(isPlatformHost("acme.wd5.myworkdayjobs.com")).toBe(true);
    expect(isPlatformHost("careers.ibm.com")).toBe(false);
    expect(isPlatformHost("gradpoint.com")).toBe(false); // contains "adp", but is not ADP
  });

  it("ignores empty names, odd addresses and broken stored data", async () => {
    const { local, data } = fakeChrome();
    await rememberCompany("https://acme.example/", "   ");
    await rememberCompany("chrome://extensions/", "Acme");
    await rememberCompany(null, "Acme");
    expect(local.set).not.toHaveBeenCalled();
    data[KNOWN_COMPANIES_KEY] = ["not", "an", "object"];
    expect(await knownCompanyFor("https://acme.example/")).toBeNull();
  });

  it("keeps at most 200 hosts, dropping the oldest", async () => {
    const { data } = fakeChrome();
    data[KNOWN_COMPANIES_KEY] = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`h${i}.example`, `C${i}`]));
    await rememberCompany("https://new.example/", "New");
    const store = data[KNOWN_COMPANIES_KEY] as Record<string, string>;
    expect(Object.keys(store)).toHaveLength(200);
    expect(store["h0.example"]).toBeUndefined();
    expect(store["new.example"]).toBe("New");
  });
});
