// Authorization routes, as test users 2 (A) and 3 (B) only. Their periods
// are removed before and after; no other account is touched.
import { Writable } from "node:stream";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";
import type { AuthorizationPeriodWithJobs, AuthorizationResponse, EmploymentRecord } from "@dogear/shared";
import { buildApp } from "../src/app";
import { db, sql } from "../src/db/client";
import { authorizationPeriods, authorizationSetup, profiles } from "../src/db/schema";
import { loggerOptions } from "../src/logger";
import { bearer, signInTwoUsers } from "./helpers";

const app = buildApp();
let tokenA: string;
let tokenB: string;
let userA: string;
let userB: string;

const cleanup = async () => {
  await db.delete(authorizationPeriods).where(inArray(authorizationPeriods.userId, [userA, userB]));
  await db.delete(authorizationSetup).where(inArray(authorizationSetup.userId, [userA, userB]));
  await db.update(profiles).set({ authorizationEnabled: true }).where(inArray(profiles.id, [userA, userB]));
};

beforeAll(async () => {
  ({ tokenA, tokenB, userA, userB } = await signInTwoUsers(app));
});
beforeEach(cleanup);
afterAll(async () => {
  await cleanup();
  await app.close();
  await sql.end();
});

type Req = { method: "GET" | "POST" | "PATCH" | "DELETE"; url: string; token?: string; body?: unknown };
const call = (r: Req) =>
  app.inject({
    method: r.method,
    url: r.url,
    headers: { ...bearer(r.token ?? tokenA), ...(r.body !== undefined && { "content-type": "application/json" }) },
    ...(r.body !== undefined && { payload: JSON.stringify(r.body) }),
  });

const page = async (token = tokenA) => (await call({ method: "GET", url: "/authorization", token })).json<AuthorizationResponse>();

async function addPeriod(body: Record<string, unknown>, token = tokenA) {
  const res = await call({ method: "POST", url: "/authorization/periods", body, token });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<AuthorizationPeriodWithJobs>();
}

const jobBody = (overrides: Record<string, unknown> = {}) => ({
  employer: "Globex",
  jobTitle: "Software engineer",
  startDate: "2026-11-17",
  hoursPerWeek: 40,
  paid: true,
  relatedToField: true,
  ...overrides,
});

async function addJob(periodId: string, overrides: Record<string, unknown> = {}, token = tokenA) {
  const res = await call({ method: "POST", url: `/authorization/periods/${periodId}/jobs`, body: jobBody(overrides), token });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<EmploymentRecord>();
}

const OPT = { type: "opt", startDate: "2026-10-01", endDate: "2027-09-30" };
const STEM = { type: "stem_opt", startDate: "2027-10-01", endDate: "2029-09-30" };
const CPT = { type: "cpt", startDate: "2027-01-01", endDate: "2027-03-31", employer: "Initech", workSchedule: "part_time" };

describe("GET /authorization", () => {
  it("starts empty and enabled", async () => {
    expect(await page()).toEqual({ enabled: true, setup: null, periods: [] });
  });

  it("returns periods by start date, each with its jobs by start date", async () => {
    const stem = await addPeriod(STEM);
    const opt = await addPeriod({ ...OPT, note: "EAD card" });
    await addJob(opt.id, { employer: "Initech", startDate: "2027-02-01" });
    await addJob(opt.id, { employer: "Globex", startDate: "2026-11-17", endDate: null, jobTitle: "  " });

    const body = await page();
    expect(body.periods.map((p) => p.id)).toEqual([opt.id, stem.id]);
    expect(body.periods[0]).toMatchObject({ type: "opt", startDate: "2026-10-01", endDate: "2027-09-30", note: "EAD card" });
    expect(body.periods[0]!.jobs.map((j) => j.employer)).toEqual(["Globex", "Initech"]);
    expect(body.periods[0]!.jobs[0]).toMatchObject({ jobTitle: null, endDate: null, hoursPerWeek: 40, paid: true, relatedToField: true });
    expect(body.periods[1]!.jobs).toEqual([]);
    expect(Object.keys(body.periods[0]!)).not.toContain("userId");
  });
});

describe("periods: create and edit", () => {
  it("creates with an open end, and rejects bad bodies", async () => {
    const created = await addPeriod({ type: "opt", startDate: "2026-10-01" });
    expect(created).toMatchObject({ endDate: null, note: null, jobs: [] });

    for (const body of [
      {},
      { ...OPT, userId: userB },
      { ...OPT, startDate: "2026-02-30" },
      { ...OPT, endDate: "2101-01-01" },
      { ...OPT, endDate: "2026-09-30" },
      { ...OPT, unemploymentLimitDays: 120 }, // the limit is not editable
    ]) {
      const res = await call({ method: "POST", url: "/authorization/periods", body });
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
      expect(res.json().error.code).toBe("invalid_input");
    }
  });

  it("edits fields, refreshes updatedAt, and checks the merged dates", async () => {
    const opt = await addPeriod(OPT);
    const res = await call({ method: "PATCH", url: `/authorization/periods/${opt.id}`, body: { note: "Renewed", endDate: null } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ note: "Renewed", endDate: null, startDate: "2026-10-01" });
    expect(Date.parse(res.json().updatedAt)).toBeGreaterThan(Date.parse(opt.updatedAt));

    // Only an end date, before the stored start: 400 on endDate, nothing saved.
    const bad = await call({ method: "PATCH", url: `/authorization/periods/${opt.id}`, body: { endDate: "2026-01-01" } });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.fields).toEqual([{ path: "endDate", message: "The end date cannot be before the start date." }]);
    expect((await page()).periods[0]!.endDate).toBeNull();

    expect((await call({ method: "PATCH", url: `/authorization/periods/${opt.id}`, body: {} })).statusCode).toBe(400);
  });

  it("changes the type only while the period has no jobs", async () => {
    // Jobs belong to OPT and STEM OPT only (stage 3), so this uses those two.
    const period = await addPeriod({ type: "opt", startDate: "2025-06-02", endDate: "2025-08-22" });
    const ok = await call({ method: "PATCH", url: `/authorization/periods/${period.id}`, body: { type: "stem_opt" } });
    expect(ok.statusCode).toBe(200);

    await addJob(period.id, { startDate: "2025-06-02" });
    const res = await call({ method: "PATCH", url: `/authorization/periods/${period.id}`, body: { type: "opt" } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.fields[0].path).toBe("type");
  });
});

describe("OPT and STEM OPT periods never overlap", () => {
  const overlapOn = async (body: Record<string, unknown>) => {
    const res = await call({ method: "POST", url: "/authorization/periods", body });
    return { status: res.statusCode, code: res.json().error?.code as string | undefined, message: res.json().error?.message as string | undefined };
  };

  it("rejects a STEM period that shares even one day with the OPT", async () => {
    await addPeriod(OPT);
    const res = await overlapOn({ ...STEM, startDate: "2027-09-30" });
    expect(res).toMatchObject({ status: 409, code: "period_overlap" });
    expect(res.message).toBe(
      "These dates overlap your OPT period (Oct 1, 2026 to Sep 30, 2027). OPT periods cannot overlap, including pre-completion OPT and STEM OPT.",
    );
    // The day after the OPT ends is fine.
    expect((await overlapOn(STEM)).status).toBe(201);
  });

  it("rejects a second overlapping OPT, but lets CPT and Other overlap anything", async () => {
    await addPeriod(OPT);
    expect((await overlapOn({ type: "opt", startDate: "2027-01-01", endDate: "2027-12-31" })).status).toBe(409);
    expect((await overlapOn({ ...CPT, startDate: "2026-12-01", endDate: "2027-03-01" })).status).toBe(201);
    expect((await overlapOn({ type: "other", startDate: "2027-09-01", endDate: "2028-03-31" })).status).toBe(201);
    // Two OPT periods that do not overlap (bachelor's, then master's) are fine.
    expect((await overlapOn({ type: "opt", startDate: "2023-06-01", endDate: "2024-05-31" })).status).toBe(201);
  });

  it("treats an open end date as running forever, and says what to do", async () => {
    await addPeriod({ type: "opt", startDate: "2026-10-01" });
    const res = await overlapOn(STEM);
    expect(res.status).toBe(409);
    expect(res.message).toContain("(from Oct 1, 2026, no end date)");
    expect(res.message).toContain("Set that period's end date first.");

    // A new open-ended STEM after a closed OPT is fine...
    await cleanup();
    await addPeriod(OPT);
    expect((await overlapOn({ type: "stem_opt", startDate: "2027-10-01" })).status).toBe(201);
    // ...but an open-ended OPT before it is not.
    const before = await overlapOn({ type: "opt", startDate: "2023-06-01" });
    expect(before.status).toBe(409);
    expect(before.message).toContain("Set an end date on this one.");
  });

  it("gives no end-date hint when an end date would not fix it", async () => {
    await addPeriod(OPT);
    // Starts inside the OPT: no end date could avoid the clash.
    const inside = await overlapOn({ type: "opt", startDate: "2027-01-01" });
    expect(inside.status).toBe(409);
    expect(inside.message).toBe(
      "These dates overlap your OPT period (Oct 1, 2026 to Sep 30, 2027). OPT periods cannot overlap, including pre-completion OPT and STEM OPT.",
    );
  });

  it("rejects an edit that would create an overlap, and keeps the period as it was", async () => {
    const opt = await addPeriod(OPT);
    const stem = await addPeriod(STEM);
    const cpt = await addPeriod({ ...CPT, startDate: "2027-01-01", endDate: "2027-03-31" });

    const edits: [string, Record<string, unknown>][] = [
      [stem.id, { startDate: "2027-09-15" }], // STEM moved back into the OPT
      [opt.id, { endDate: "2027-10-15" }], // OPT extended into the STEM
      [opt.id, { endDate: null }], // OPT made open-ended: runs into the STEM
      [cpt.id, { type: "opt" }], // a CPT turned into an OPT inside the OPT
    ];
    for (const [id, body] of edits) {
      const res = await call({ method: "PATCH", url: `/authorization/periods/${id}`, body });
      expect(res.statusCode, JSON.stringify(body)).toBe(409);
      expect(res.json().error.code).toBe("period_overlap");
    }

    const after = await page();
    expect(after.periods.map((p) => [p.type, p.startDate, p.endDate])).toEqual([
      ["opt", "2026-10-01", "2027-09-30"],
      ["cpt", "2027-01-01", "2027-03-31"],
      ["stem_opt", "2027-10-01", "2029-09-30"],
    ]);
  });

  it("does not count a period as overlapping itself", async () => {
    const opt = await addPeriod(OPT);
    const res = await call({ method: "PATCH", url: `/authorization/periods/${opt.id}`, body: { startDate: "2026-09-01" } });
    expect(res.statusCode).toBe(200);
  });

  it("two overlapping OPT periods sent at the same moment: exactly one is saved", async () => {
    const results = await Promise.all([
      call({ method: "POST", url: "/authorization/periods", body: OPT }),
      call({ method: "POST", url: "/authorization/periods", body: { ...OPT, startDate: "2026-12-01" } }),
    ]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    expect((await page()).periods).toHaveLength(1);
  });
});

describe("caps", () => {
  it("allows 20 periods per user and refuses the 21st", async () => {
    // Other periods may overlap, so they are quick to make.
    const rows = Array.from({ length: 20 }, () => ({ userId: userA, type: "other" as const, startDate: "2026-01-01" }));
    await db.insert(authorizationPeriods).values(rows);
    const res = await call({ method: "POST", url: "/authorization/periods", body: { type: "other", startDate: "2026-01-01" } });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("too_many_periods");
    // User B is not affected by A's count.
    expect((await call({ method: "POST", url: "/authorization/periods", body: OPT, token: tokenB })).statusCode).toBe(201);
  });

  it("allows 50 jobs per period and refuses the 51st, even when sent together", async () => {
    const opt = await addPeriod(OPT);
    await Promise.all(Array.from({ length: 48 }, (_, i) => addJob(opt.id, { employer: `Job ${i}` })));
    const last = await Promise.all(
      Array.from({ length: 3 }, (_, i) =>
        call({ method: "POST", url: `/authorization/periods/${opt.id}/jobs`, body: jobBody({ employer: `Race ${i}` }) }),
      ),
    );
    expect(last.map((r) => r.statusCode).sort()).toEqual([201, 201, 409]);
    expect(last.find((r) => r.statusCode === 409)!.json().error.code).toBe("too_many_jobs");
    expect((await page()).periods[0]!.jobs).toHaveLength(50);
  });
});

describe("jobs: create, edit, delete", () => {
  it("creates, edits with merged dates, and deletes", async () => {
    const opt = await addPeriod(OPT);
    const job = await addJob(opt.id, { endDate: null });

    const edited = await call({
      method: "PATCH",
      url: `/authorization/periods/${opt.id}/jobs/${job.id}`,
      body: { hoursPerWeek: 25, paid: false, jobTitle: null },
    });
    expect(edited.statusCode).toBe(200);
    expect(edited.json()).toMatchObject({ hoursPerWeek: 25, paid: false, jobTitle: null, employer: "Globex" });

    const bad = await call({ method: "PATCH", url: `/authorization/periods/${opt.id}/jobs/${job.id}`, body: { endDate: "2026-11-16" } });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.fields[0].path).toBe("endDate");

    for (const body of [{}, { employer: "" }, { hoursPerWeek: 0 }, { salary: 1 }]) {
      const res = await call({ method: "PATCH", url: `/authorization/periods/${opt.id}/jobs/${job.id}`, body });
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
    }

    expect((await call({ method: "DELETE", url: `/authorization/periods/${opt.id}/jobs/${job.id}` })).statusCode).toBe(204);
    expect((await call({ method: "DELETE", url: `/authorization/periods/${opt.id}/jobs/${job.id}` })).statusCode).toBe(404);
  });

  it("allows a job dated outside its period (the counter clips it)", async () => {
    const opt = await addPeriod(OPT);
    await addJob(opt.id, { startDate: "2026-08-01", endDate: "2028-01-01" });
  });

  it("deleting a period deletes its jobs", async () => {
    const opt = await addPeriod(OPT);
    const job = await addJob(opt.id);
    expect((await call({ method: "DELETE", url: `/authorization/periods/${opt.id}` })).statusCode).toBe(204);
    expect((await call({ method: "PATCH", url: `/authorization/periods/${opt.id}/jobs/${job.id}`, body: { hoursPerWeek: 30 } })).statusCode).toBe(404);
    expect((await call({ method: "DELETE", url: `/authorization/periods/${opt.id}` })).statusCode).toBe(404);
  });
});

describe("ownership: another user always gets 404", () => {
  it("B cannot see, change, or delete A's periods and jobs, by any route", async () => {
    const aPeriod = await addPeriod({ ...OPT, note: "A's note" });
    const aJob = await addJob(aPeriod.id);
    const bPeriod = await addPeriod(OPT, tokenB);
    const before = await page();

    expect((await page(tokenB)).periods.map((p) => p.id)).toEqual([bPeriod.id]);

    const attempts: Req[] = [
      { method: "PATCH", url: `/authorization/periods/${aPeriod.id}`, body: { note: "B was here" } },
      { method: "DELETE", url: `/authorization/periods/${aPeriod.id}` },
      { method: "POST", url: `/authorization/periods/${aPeriod.id}/jobs`, body: jobBody() },
      { method: "PATCH", url: `/authorization/periods/${aPeriod.id}/jobs/${aJob.id}`, body: { hoursPerWeek: 1 } },
      { method: "DELETE", url: `/authorization/periods/${aPeriod.id}/jobs/${aJob.id}` },
      // B's own period id with A's job id.
      { method: "PATCH", url: `/authorization/periods/${bPeriod.id}/jobs/${aJob.id}`, body: { hoursPerWeek: 1 } },
      { method: "DELETE", url: `/authorization/periods/${bPeriod.id}/jobs/${aJob.id}` },
    ];
    for (const attempt of attempts) {
      const res = await call({ ...attempt, token: tokenB });
      expect(res.statusCode, `${attempt.method} ${attempt.url}`).toBe(404);
      expect(res.json().error.code).toBe("not_found");
    }

    // A's data is exactly as it was.
    expect(await page()).toEqual(before);
  });

  it("A gets the same 404 for malformed and unknown ids", async () => {
    const aPeriod = await addPeriod(OPT);
    const urls = [
      "/authorization/periods/not-a-uuid",
      `/authorization/periods/${randomUUID()}`,
      `/authorization/periods/${aPeriod.id}/jobs/not-a-uuid`,
      `/authorization/periods/${aPeriod.id}/jobs/${randomUUID()}`,
    ];
    for (const url of urls) {
      const body = url.includes("/jobs/") ? { hoursPerWeek: 30 } : { note: "x" };
      const res = await call({ method: "PATCH", url, body });
      expect(res.statusCode, url).toBe(404);
    }
  });
});

describe("DELETE /authorization (delete all)", () => {
  it("removes every period and job of the caller only, and can run twice", async () => {
    const a1 = await addPeriod(OPT);
    await addJob(a1.id);
    await addPeriod(STEM);
    const b1 = await addPeriod(OPT, tokenB);
    await addJob(b1.id, {}, tokenB);
    const bBefore = await page(tokenB);

    expect((await call({ method: "DELETE", url: "/authorization" })).statusCode).toBe(204);
    expect(await page()).toEqual({ enabled: true, setup: null, periods: [] });
    expect(await page(tokenB)).toEqual(bBefore);

    expect((await call({ method: "DELETE", url: "/authorization" })).statusCode).toBe(204);
  });

  it("does not change whether the module is shown", async () => {
    await call({ method: "PATCH", url: "/me", body: { authorizationEnabled: false } });
    await call({ method: "DELETE", url: "/authorization" });
    expect((await page()).enabled).toBe(false);
  });
});

describe("PATCH /me (hide and show the module)", () => {
  it("hides and shows it, keeping the data", async () => {
    await addPeriod(OPT);
    const hidden = await call({ method: "PATCH", url: "/me", body: { authorizationEnabled: false } });
    expect(hidden.statusCode).toBe(200);
    expect(hidden.json().profile.authorizationEnabled).toBe(false);
    expect(await page()).toMatchObject({ enabled: false, periods: [{ type: "opt" }] });
    expect((await page(tokenB)).enabled).toBe(true); // only the caller

    await call({ method: "PATCH", url: "/me", body: { authorizationEnabled: true } });
    expect((await call({ method: "GET", url: "/me" })).json().profile.authorizationEnabled).toBe(true);
  });

  it("accepts only authorizationEnabled (and a name, since Outreach templates); nothing else", async () => {
    for (const body of [{}, { authorizationEnabled: "no" }, { authorizationEnabled: false, targetRoles: [] }, { id: userB, authorizationEnabled: false }]) {
      expect((await call({ method: "PATCH", url: "/me", body })).statusCode, JSON.stringify(body)).toBe(400);
    }
  });
});

describe("nothing from this module reaches the logs", () => {
  it("bodies, notes and employer names are never logged, on success or failure", async () => {
    const marker = `marker-${randomUUID()}`;
    const lines: string[] = [];
    const stream = new Writable({ write(chunk, _e, done) { lines.push(chunk.toString()); done(); } });
    const logged = buildApp({ logger: { ...loggerOptions, stream } });
    const send = (r: Req) =>
      logged.inject({
        method: r.method,
        url: r.url,
        headers: { ...bearer(tokenA), ...(r.body !== undefined && { "content-type": "application/json" }) },
        ...(r.body !== undefined && { payload: JSON.stringify(r.body) }),
      });

    const period = (await send({ method: "POST", url: "/authorization/periods", body: { ...OPT, note: marker } })).json();
    await send({ method: "POST", url: `/authorization/periods/${period.id}/jobs`, body: jobBody({ employer: marker, jobTitle: marker }) });
    await send({ method: "GET", url: "/authorization" });
    await send({ method: "POST", url: "/authorization/periods", body: { ...OPT, note: marker } }); // 409 overlap
    await send({ method: "POST", url: "/authorization/periods", body: { ...OPT, note: marker, endDate: "1999-01-01" } }); // 400
    await logged.close();

    const text = lines.join("");
    expect(text).toContain('"url":"/authorization/periods"');
    expect(text).not.toContain(marker);
    expect(text).not.toContain("2026-10-01");
  });
});

describe("STEM OPT: days used before (priorUnemploymentDays)", () => {
  const STEM_TYPED = { ...STEM, priorUnemploymentDays: 43 };

  it("is saved on a STEM period, returned, and cleared with null", async () => {
    const created = await addPeriod(STEM_TYPED);
    expect(created.priorUnemploymentDays).toBe(43);
    expect((await page()).periods[0]!.priorUnemploymentDays).toBe(43);
    const cleared = await call({ method: "PATCH", url: `/authorization/periods/${created.id}`, body: { priorUnemploymentDays: null } });
    expect(cleared.json().priorUnemploymentDays).toBeNull();
    const plain = await addPeriod({ type: "opt", startDate: "2020-01-01", endDate: "2020-12-31" });
    expect(plain.priorUnemploymentDays).toBeNull();
  });

  it("is refused on other types, even in a PATCH that does not name the type", async () => {
    const res = await call({ method: "POST", url: "/authorization/periods", body: { ...OPT, priorUnemploymentDays: 10 } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.fields[0].path).toBe("priorUnemploymentDays");

    const opt = await addPeriod(OPT);
    const patch = await call({ method: "PATCH", url: `/authorization/periods/${opt.id}`, body: { priorUnemploymentDays: 10 } });
    expect(patch.statusCode).toBe(400);
    expect(patch.json().error.fields).toEqual([{ path: "priorUnemploymentDays", message: "Only for STEM OPT periods." }]);
    expect((await page()).periods[0]!.priorUnemploymentDays).toBeNull();
  });

  it("is refused outside 0 to 90 with the DSO message", async () => {
    for (const days of [-1, 91, 12.5]) {
      const res = await call({ method: "POST", url: "/authorization/periods", body: { ...STEM, priorUnemploymentDays: days } });
      expect(res.statusCode, String(days)).toBe(400);
    }
    const over = await call({ method: "POST", url: "/authorization/periods", body: { ...STEM, priorUnemploymentDays: 91 } });
    expect(over.json().error.fields[0].message).toBe("OPT allows at most 90 days. If you had more, talk to your DSO.");
  });

  it("changing a STEM period to another type clears it (D-S5)", async () => {
    const created = await addPeriod(STEM_TYPED);
    const res = await call({ method: "PATCH", url: `/authorization/periods/${created.id}`, body: { type: "other" } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ type: "other", priorUnemploymentDays: null });
  });

  it("can be set on a period that becomes STEM in the same edit", async () => {
    const other = await addPeriod({ type: "other", startDate: "2027-10-01", endDate: "2029-09-30" });
    const res = await call({ method: "PATCH", url: `/authorization/periods/${other.id}`, body: { type: "stem_opt", priorUnemploymentDays: 20 } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ type: "stem_opt", priorUnemploymentDays: 20 });
  });

  it("another user can neither read nor change it", async () => {
    const created = await addPeriod(STEM_TYPED);
    expect((await page(tokenB)).periods).toEqual([]);
    const res = await call({ method: "PATCH", url: `/authorization/periods/${created.id}`, body: { priorUnemploymentDays: 1 }, token: tokenB });
    expect(res.statusCode).toBe(404);
    expect((await page()).periods[0]!.priorUnemploymentDays).toBe(43);
  });

  it("never appears in the logs", async () => {
    const lines: string[] = [];
    const stream = new Writable({ write(chunk, _e, done) { lines.push(chunk.toString()); done(); } });
    const logged = buildApp({ logger: { ...loggerOptions, stream } });
    await logged.inject({
      method: "POST",
      url: "/authorization/periods",
      headers: { ...bearer(tokenA), "content-type": "application/json" },
      payload: JSON.stringify({ ...STEM, priorUnemploymentDays: 77 }),
    });
    await logged.inject({
      method: "POST",
      url: "/authorization/periods",
      headers: { ...bearer(tokenA), "content-type": "application/json" },
      payload: JSON.stringify({ ...OPT, priorUnemploymentDays: 77 }), // 400
    });
    await logged.close();
    const text = lines.join("");
    expect(text).not.toContain("priorUnemploymentDays");
    expect(text).not.toContain("prior_unemployment_days");
  });
});

describe("job dates against the period", () => {
  // An OPT from Dec 22, 2025 to Dec 21, 2026.
  const OPT_2026 = { type: "opt", startDate: "2025-12-22", endDate: "2026-12-21" };
  const OUTSIDE = "These dates are outside your OPT period (Dec 22, 2025 – Dec 21, 2026). Pick dates inside it.";
  const postJob = (periodId: string, overrides: Record<string, unknown>, token = tokenA) =>
    call({ method: "POST", url: `/authorization/periods/${periodId}/jobs`, body: jobBody(overrides), token });

  it("refuses a job with no overlap (Mar 30 to Apr 10, 2027): 422 job_outside_period, nothing saved", async () => {
    const period = await addPeriod(OPT_2026);
    const res = await postJob(period.id, { employer: "Micro", startDate: "2027-03-30", endDate: "2027-04-10" });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ error: { code: "job_outside_period", message: OUTSIDE } });
    expect((await page()).periods[0]!.jobs).toEqual([]);
  });

  it("refuses a job that ended before the period, and an ongoing job that starts after it", async () => {
    const period = await addPeriod(OPT_2026);
    expect((await postJob(period.id, { startDate: "2025-06-01", endDate: "2025-12-21" })).statusCode).toBe(422);
    expect((await postJob(period.id, { startDate: "2026-12-22", endDate: null })).statusCode).toBe(422);
  });

  it("names the real type: a STEM OPT period", async () => {
    const stem = await addPeriod(STEM);
    const res = await postJob(stem.id, { startDate: "2030-01-01", endDate: "2030-02-01" });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.message).toBe("These dates are outside your STEM OPT period (Oct 1, 2027 – Sep 30, 2029). Pick dates inside it.");
  });

  it("allows partial overlap: starting before, continuing after, ongoing, touching an end day", async () => {
    const period = await addPeriod(OPT_2026);
    for (const dates of [
      { startDate: "2025-11-01", endDate: "2026-01-15" },
      { startDate: "2026-11-01", endDate: "2027-02-28" },
      { startDate: "2025-01-01", endDate: null },
      { startDate: "2026-12-21", endDate: "2027-01-31" },
    ]) {
      expect((await postJob(period.id, dates)).statusCode, JSON.stringify(dates)).toBe(201);
    }
  });

  it("refuses an edit that moves a job outside, and keeps it as it was", async () => {
    const period = await addPeriod(OPT_2026);
    const job = await addJob(period.id, { startDate: "2026-03-01", endDate: "2026-06-30" });
    const res = await call({
      method: "PATCH",
      url: `/authorization/periods/${period.id}/jobs/${job.id}`,
      body: { startDate: "2027-03-30", endDate: "2027-04-10" },
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe("job_outside_period");
    expect((await page()).periods[0]!.jobs[0]).toMatchObject({ startDate: "2026-03-01", endDate: "2026-06-30" });
  });

  it("still lets the period be edited so a job falls outside it (the job is kept, just not counted)", async () => {
    const period = await addPeriod(OPT_2026);
    await addJob(period.id, { startDate: "2026-03-01", endDate: "2026-06-30" });
    const res = await call({ method: "PATCH", url: `/authorization/periods/${period.id}`, body: { startDate: "2026-07-01" } });
    expect(res.statusCode).toBe(200);
    expect((await page()).periods[0]!.jobs).toHaveLength(1);
  });

  it("another user gets 404, never the 422 (which would reveal the period's dates)", async () => {
    const period = await addPeriod(OPT_2026);
    const res = await postJob(period.id, { startDate: "2027-03-30", endDate: "2027-04-10" }, tokenB);
    expect(res.statusCode).toBe(404);
    expect(res.body).not.toContain("Dec 22, 2025");
  });

  it("no job values in the logs, on success or on a 422", async () => {
    const period = await addPeriod(OPT_2026);
    const lines: string[] = [];
    const stream = new Writable({ write(chunk, _e, done) { lines.push(chunk.toString()); done(); } });
    const logged = buildApp({ logger: { ...loggerOptions, stream } });
    const marker = `Micro-${randomUUID()}`;
    for (const dates of [{ startDate: "2026-03-01", endDate: "2026-06-30" }, { startDate: "2027-03-30", endDate: "2027-04-10" }]) {
      await logged.inject({
        method: "POST",
        url: `/authorization/periods/${period.id}/jobs`,
        headers: { ...bearer(tokenA), "content-type": "application/json" },
        payload: JSON.stringify(jobBody({ employer: marker, jobTitle: marker, ...dates })),
      });
    }
    await logged.close();
    const text = lines.join("");
    expect(text).toContain('"statusCode":422');
    for (const value of [marker, "2026-03-01", "2027-03-30", "Dec 22, 2025", "outside your"]) {
      expect(text, value).not.toContain(value);
    }
  });
});

describe("firm length limit (period_too_long): OPT 24 months, STEM OPT 36", () => {
  const TOO_LONG_OPT = "That's longer than any OPT period we know of. Check the dates on your EAD card.";
  const post = (body: Record<string, unknown>, token = tokenA) => call({ method: "POST", url: "/authorization/periods", body, token });

  it("OPT: exactly 24 months saves; one day more is 422 period_too_long, nothing saved", async () => {
    expect((await post({ type: "opt", startDate: "2026-02-01", endDate: "2028-01-31" })).statusCode).toBe(201);
    await cleanup();
    const res = await post({ type: "opt", startDate: "2026-02-01", endDate: "2028-02-01" });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ error: { code: "period_too_long", message: TOO_LONG_OPT } });
    expect((await page()).periods).toEqual([]);
  });

  it("STEM OPT: exactly 36 months saves; one day more is refused, naming STEM OPT", async () => {
    expect((await post({ type: "stem_opt", startDate: "2027-02-01", endDate: "2030-01-31" })).statusCode).toBe(201);
    await cleanup();
    const res = await post({ type: "stem_opt", startDate: "2027-02-01", endDate: "2030-02-01" });
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toEqual({
      code: "period_too_long",
      message: "That's longer than any STEM OPT period we know of. Check the dates on your EAD card.",
    });
  });

  it("between 12 and 24 months (OPT, e.g. a cap-gap extension to 18 months) saves", async () => {
    expect((await post({ type: "opt", startDate: "2026-02-01", endDate: "2027-07-31" })).statusCode).toBe(201);
  });

  it("on edit: moving either date past the limit is refused, and the period stays as it was", async () => {
    const created = (await post({ type: "opt", startDate: "2026-02-01", endDate: "2027-01-31" })).json();
    for (const body of [{ endDate: "2028-02-01" }, { startDate: "2024-01-01" }]) {
      const res = await call({ method: "PATCH", url: `/authorization/periods/${created.id}`, body });
      expect(res.statusCode, JSON.stringify(body)).toBe(422);
      expect(res.json().error.code).toBe("period_too_long");
    }
    expect((await page()).periods[0]).toMatchObject({ startDate: "2026-02-01", endDate: "2027-01-31" });
  });

  it("another user gets 404, never the 422", async () => {
    const created = (await post({ type: "opt", startDate: "2026-02-01", endDate: "2027-01-31" })).json();
    const res = await call({ method: "PATCH", url: `/authorization/periods/${created.id}`, body: { endDate: "2028-02-01" }, token: tokenB });
    expect(res.statusCode).toBe(404);
  });

  it("no dates in the logs on a 422", async () => {
    const lines: string[] = [];
    const stream = new Writable({ write(chunk, _e, done) { lines.push(chunk.toString()); done(); } });
    const logged = buildApp({ logger: { ...loggerOptions, stream } });
    await logged.inject({
      method: "POST",
      url: "/authorization/periods",
      headers: { ...bearer(tokenA), "content-type": "application/json" },
      payload: JSON.stringify({ type: "opt", startDate: "2026-02-01", endDate: "2028-02-01" }),
    });
    await logged.close();
    const text = lines.join("");
    expect(text).toContain('"statusCode":422');
    for (const value of ["2026-02-01", "2028-02-01", "longer than"]) expect(text, value).not.toContain(value);
  });
});
