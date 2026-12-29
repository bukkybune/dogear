import { describe, expect, it } from "vitest";
import type { ApplicationListItem } from "@dogear/shared";
import {
  filterApplications,
  hasActiveFilters,
  matchesSearch,
  NO_FILTERS,
  parseFilters,
  sortByActivity,
  writeFilters,
  type TrackerFilters,
} from "./tracker-filters";

const now = new Date("2026-12-19T15:00:00Z");
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();
const inDays = (d: number) => new Date(now.getTime() + d * 86_400_000).toISOString();

let seq = 0;
function job(overrides: Partial<ApplicationListItem> = {}): ApplicationListItem {
  seq += 1;
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
    company: "Acme",
    roleTitle: "Engineer",
    jobUrl: null,
    source: null,
    currentStatus: "saved",
    closedReason: null,
    nextFollowUpOn: null,
    closesOn: null,
    optFit: "unknown",
    sponsorship: "unknown",
    workAuthNote: null,
    linkedinCompanyUrl: null,
    notes: null,
    createdAt: daysAgo(1),
    updatedAt: daysAgo(1),
    lastActivityAt: daysAgo(1),
    nextInterview: null,
    peopleCount: 0,
    ...overrides,
  };
}

const filters = (f: Partial<TrackerFilters>): TrackerFilters => ({ ...NO_FILTERS, ...f });
const companies = (items: ApplicationListItem[]) => items.map((a) => a.company);

describe("matchesSearch", () => {
  const a = { company: "Café Société", roleTitle: "Backend Engineer", notes: "Team uses Go and Postgres" };

  it("ignores case and accents", () => {
    expect(matchesSearch(a, "cafe")).toBe(true);
    expect(matchesSearch(a, "SOCIETE")).toBe(true);
    expect(matchesSearch({ ...a, company: "Cafe" }, "café")).toBe(true);
  });

  it("searches company, role, and notes", () => {
    expect(matchesSearch(a, "backend")).toBe(true);
    expect(matchesSearch(a, "postgres")).toBe(true);
    expect(matchesSearch(a, "frontend")).toBe(false);
  });

  it("requires every word, each in any field", () => {
    expect(matchesSearch(a, "cafe backend")).toBe(true); // company + role
    expect(matchesSearch(a, "  cafe   go  ")).toBe(true); // extra spaces
    expect(matchesSearch(a, "cafe frontend")).toBe(false); // one word missing
  });

  it("matches everything for an empty query, and handles missing notes", () => {
    expect(matchesSearch(a, "   ")).toBe(true);
    expect(matchesSearch({ ...a, notes: null }, "postgres")).toBe(false);
  });
});

describe("filterApplications", () => {
  const applied = job({ company: "Applied Co", currentStatus: "applied", source: "referral", lastActivityAt: daysAgo(2) });
  const screen = job({ company: "Screen Co", currentStatus: "screen", source: "recruiter" });
  const noSource = job({ company: "No Source Co", currentStatus: "saved", source: null });
  const quiet = job({ company: "Quiet Co", currentStatus: "applied", source: "cold_apply", lastActivityAt: daysAgo(30) });
  const quietWithInterview = job({
    company: "Quiet But Booked",
    currentStatus: "applied",
    lastActivityAt: daysAgo(45),
    nextInterview: { scheduledAt: inDays(2), type: "technical" },
  });
  const pastInterview = job({ company: "Stale Interview", nextInterview: { scheduledAt: daysAgo(0.01), type: "onsite" } });
  const all = [applied, screen, noSource, quiet, quietWithInterview, pastInterview];

  it("returns everything with no filters", () => {
    expect(filterApplications(all, NO_FILTERS, now)).toHaveLength(all.length);
  });

  it("status: any of the chosen statuses (OR within)", () => {
    expect(companies(filterApplications(all, filters({ statuses: ["screen", "saved"] }), now))).toEqual([
      "Screen Co",
      "No Source Co",
      "Stale Interview",
    ]);
  });

  it("source: any of the chosen sources, with 'none' for not set", () => {
    expect(companies(filterApplications(all, filters({ sources: ["referral", "none"] }), now))).toEqual([
      "Applied Co",
      "No Source Co",
      "Quiet But Booked",
      "Stale Interview",
    ]);
  });

  it("No reply uses the shared helper: 30+ days applied, no upcoming interview", () => {
    expect(companies(filterApplications(all, filters({ noReply: true }), now))).toEqual(["Quiet Co"]);
  });

  it("Has upcoming interview ignores one that has already started", () => {
    expect(companies(filterApplications(all, filters({ upcoming: true }), now))).toEqual(["Quiet But Booked"]);
  });

  it("combines different filters with AND", () => {
    const result = filterApplications(all, filters({ statuses: ["applied"], sources: ["cold_apply", "referral"], q: "co" }), now);
    expect(companies(result)).toEqual(["Applied Co", "Quiet Co"]);
  });
});

describe("parseFilters and writeFilters (URL state)", () => {
  it("round-trips, in canonical order", () => {
    const f = filters({ q: "acme backend", statuses: ["screen", "applied"], sources: ["none", "referral"], noReply: true, upcoming: true });
    const params = writeFilters(new URLSearchParams(), f);
    expect(params.toString()).toBe(
      "q=acme+backend&status=applied%2Cscreen&source=referral%2Cnone&noReply=1&upcoming=1",
    );
    expect(parseFilters(params)).toEqual({ ...f, statuses: ["applied", "screen"], sources: ["referral", "none"] });
  });

  it("ignores unknown values and repeats", () => {
    const parsed = parseFilters(new URLSearchParams("status=bogus,applied,applied&source=friend&noReply=yes&upcoming=1"));
    expect(parsed).toEqual(filters({ statuses: ["applied"], upcoming: true }));
  });

  it("leaves empty filters out and keeps other parameters", () => {
    const params = writeFilters(new URLSearchParams("view=board&q=old&status=saved"), filters({ q: "  " }));
    expect(params.toString()).toBe("view=board");
  });

  it("caps a very long search", () => {
    expect(parseFilters(new URLSearchParams({ q: "x".repeat(500) })).q).toHaveLength(200);
  });

  it("knows when any filter is active", () => {
    expect(hasActiveFilters(NO_FILTERS)).toBe(false);
    expect(hasActiveFilters(filters({ q: "   " }))).toBe(false);
    expect(hasActiveFilters(filters({ upcoming: true }))).toBe(true);
  });
});

describe("sortByActivity", () => {
  it("orders by latest activity, then newest created, then id", () => {
    const t = daysAgo(3);
    const a = job({ company: "older activity", lastActivityAt: daysAgo(5) });
    const b = job({ company: "same activity, created later", lastActivityAt: t, createdAt: daysAgo(1) });
    const c = job({ company: "same activity, created earlier", lastActivityAt: t, createdAt: daysAgo(2) });
    const d = job({ company: "newest activity", lastActivityAt: daysAgo(0) });
    expect(companies(sortByActivity([a, b, c, d]))).toEqual([
      "newest activity",
      "same activity, created later",
      "same activity, created earlier",
      "older activity",
    ]);
  });
});
