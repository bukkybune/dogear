// Stage 3: CPT and pre-completion OPT (employer, work schedule, overlap,
// lengths, jobs), as test users 2 (A) and 3 (B) only. Their periods are
// removed before and after; no other account is touched.
import { Writable } from "node:stream";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import type { AuthorizationPeriodWithJobs, AuthorizationResponse } from "@dogear/shared";
import { buildApp } from "../src/app";
import { db, sql } from "../src/db/client";
import { authorizationPeriods, authorizationSetup, employmentRecords } from "../src/db/schema";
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

type Req = { method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; url: string; token?: string; body?: unknown };
const call = (r: Req, target = app) =>
  target.inject({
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
const patch = (id: string, body: unknown, token = tokenA) => call({ method: "PATCH", url: `/authorization/periods/${id}`, body, token });
const fieldPaths = (res: { json: () => { error?: { fields?: { path: string }[] } } }) => res.json().error?.fields?.map((f) => f.path) ?? [];

const EMPLOYER = "Umbrella Research Lab";
const CPT = { type: "cpt", startDate: "2026-09-01", endDate: "2026-12-15", employer: EMPLOYER, workSchedule: "part_time" };
const PRE = { type: "pre_completion_opt", startDate: "2026-06-01", endDate: "2026-08-31", workSchedule: "full_time" };
const OPT = { type: "opt", startDate: "2027-06-01", endDate: "2028-05-31" };
const STEM = { type: "stem_opt", startDate: "2028-06-01", endDate: "2030-05-31" };

// A CPT period saved before stage 3: no employer, no schedule, no end date.
const insertOldCpt = async () => {
  const [row] = await db
    .insert(authorizationPeriods)
    .values({ userId: userA, type: "cpt", startDate: "2025-06-02", endDate: null })
    .returning({ id: authorizationPeriods.id });
  return row!.id;
};

describe("CPT: employer, end date and schedule", () => {
  it("creates and returns them; every other period has them as null", async () => {
    const cpt = await addPeriod(CPT);
    expect(cpt).toMatchObject({ type: "cpt", employer: EMPLOYER, workSchedule: "part_time", endDate: "2026-12-15", jobs: [] });
    const opt = await addPeriod(OPT);
    expect(opt).toMatchObject({ employer: null, workSchedule: null });
    const listed = (await page()).periods.find((p) => p.id === cpt.id);
    expect(listed).toMatchObject({ employer: EMPLOYER, workSchedule: "part_time" });
  });

  it("requires each on create, with the approved messages", async () => {
    for (const [field, message] of [
      ["employer", "Enter the employer."],
      ["endDate", "Enter the end date."],
      ["workSchedule", "Choose full-time or part-time."],
    ] as const) {
      const res = await call({ method: "POST", url: "/authorization/periods", body: { ...CPT, [field]: undefined } });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.fields).toContainEqual({ path: field, message });
    }
    expect((await page()).periods).toEqual([]);
  });

  it("refuses an employer or schedule on types that do not take them", async () => {
    const tries: [Record<string, unknown>, string][] = [
      [{ ...OPT, employer: "Acme" }, "employer"],
      [{ ...PRE, employer: "Acme" }, "employer"],
      [{ ...OPT, workSchedule: "full_time" }, "workSchedule"],
      [{ ...STEM, workSchedule: "full_time" }, "workSchedule"],
      [{ type: "other", startDate: "2026-01-01", workSchedule: "part_time" }, "workSchedule"],
    ];
    for (const [body, path] of tries) {
      const res = await call({ method: "POST", url: "/authorization/periods", body });
      expect(res.statusCode).toBe(400);
      expect(fieldPaths(res)).toContain(path);
    }
  });

  it("edits the employer and schedule; can never clear them or the end date", async () => {
    const cpt = await addPeriod(CPT);
    const ok = await patch(cpt.id, { employer: "Wayne Labs", workSchedule: "full_time" });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ employer: "Wayne Labs", workSchedule: "full_time" });

    for (const body of [{ employer: null }, { workSchedule: null }, { endDate: null }]) {
      const res = await patch(cpt.id, body);
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
      expect(fieldPaths(res)).toContain(Object.keys(body)[0]);
    }
    expect((await page()).periods[0]).toMatchObject({ employer: "Wayne Labs", workSchedule: "full_time", endDate: "2026-12-15" });
  });

  it("refuses an employer or schedule in an edit of a type that does not take them", async () => {
    const opt = await addPeriod(OPT);
    expect(fieldPaths(await patch(opt.id, { employer: "Acme" }))).toContain("employer");
    expect(fieldPaths(await patch(opt.id, { workSchedule: "part_time" }))).toContain("workSchedule");
    const pre = await addPeriod(PRE);
    expect(fieldPaths(await patch(pre.id, { employer: "Acme" }))).toContain("employer");
    expect((await patch(pre.id, { workSchedule: "part_time" })).json()).toMatchObject({ workSchedule: "part_time" });
  });

  it("an old CPT row (no employer, schedule or end) can still be edited, and gets the fields when set", async () => {
    const id = await insertOldCpt();
    const noteOnly = await patch(id, { note: "From my I-20" });
    expect(noteOnly.statusCode).toBe(200);
    expect(noteOnly.json()).toMatchObject({ employer: null, workSchedule: null, endDate: null, note: "From my I-20" });
    const filled = await patch(id, { employer: EMPLOYER, workSchedule: "full_time", endDate: "2025-08-22" });
    expect(filled.json()).toMatchObject({ employer: EMPLOYER, workSchedule: "full_time", endDate: "2025-08-22" });
  });

  it("a type change clears what the new type cannot have, and changing into CPT needs its fields", async () => {
    const cpt = await addPeriod(CPT);
    const toOther = await patch(cpt.id, { type: "other" });
    expect(toOther.json()).toMatchObject({ type: "other", employer: null, workSchedule: null });

    const intoCpt = await patch(cpt.id, { type: "cpt" });
    expect(intoCpt.statusCode).toBe(400);
    expect(fieldPaths(intoCpt)).toEqual(expect.arrayContaining(["employer", "workSchedule"]));
    const ok = await patch(cpt.id, { type: "cpt", employer: EMPLOYER, workSchedule: "part_time" });
    expect(ok.json()).toMatchObject({ type: "cpt", employer: EMPLOYER, workSchedule: "part_time" });

    const pre = await addPeriod({ ...PRE, startDate: "2025-06-01", endDate: "2025-08-31" });
    const preToOther = await patch(pre.id, { type: "other" });
    expect(preToOther.json()).toMatchObject({ type: "other", workSchedule: null });
    expect(fieldPaths(await patch(pre.id, { type: "pre_completion_opt" }))).toContain("workSchedule");
  });
});

describe("pre-completion OPT never overlaps OPT, STEM OPT or another pre-completion OPT", () => {
  const post = (body: Record<string, unknown>) => call({ method: "POST", url: "/authorization/periods", body });

  it("is refused with the new message; CPT may overlap anything", async () => {
    await addPeriod(PRE);
    const res = await post({ type: "opt", startDate: "2026-08-31", endDate: "2027-08-30" });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toMatchObject({
      code: "period_overlap",
      message:
        "These dates overlap your pre-completion OPT period (Jun 1, 2026 to Aug 31, 2026). OPT periods cannot overlap, including pre-completion OPT and STEM OPT.",
    });
    expect((await post({ ...PRE, startDate: "2026-08-01", endDate: "2026-09-30" })).statusCode).toBe(409);
    expect((await post({ ...CPT, startDate: "2026-07-01", endDate: "2026-07-31" })).statusCode).toBe(201);
    expect((await post({ type: "other", startDate: "2026-07-01" })).statusCode).toBe(201);
    // The day after it ends is fine.
    expect((await post({ type: "opt", startDate: "2026-09-01", endDate: "2027-08-31" })).statusCode).toBe(201);
  });

  it("a pre-completion period over an OPT or STEM period names that period, on create and on edit", async () => {
    await addPeriod(OPT);
    await addPeriod(STEM);
    const onStem = await post({ ...PRE, startDate: "2028-06-01", endDate: "2028-08-31" });
    expect(onStem.json().error.message).toContain("your STEM OPT period (Jun 1, 2028 to May 31, 2030)");
    const pre = await addPeriod(PRE);
    const moved = await patch(pre.id, { endDate: "2027-06-15" });
    expect(moved.statusCode).toBe(409);
    expect(moved.json().error.message).toContain("your OPT period (Jun 1, 2027 to May 31, 2028)");
    expect((await page()).periods.find((p) => p.id === pre.id)?.endDate).toBe("2026-08-31");
  });

  it("a pre-completion period without an end date is allowed, and runs forever for the overlap check", async () => {
    await addPeriod({ ...PRE, endDate: null });
    const res = await post(OPT);
    expect(res.statusCode).toBe(409);
    expect(res.json().error.message).toContain("Set that period's end date first.");
  });
});

describe("lengths: pre-completion OPT reuses OPT's; CPT has none", () => {
  it("pre-completion: exactly 24 months saves, one day more is 422 naming pre-completion OPT", async () => {
    await addPeriod({ ...PRE, startDate: "2024-01-01", endDate: "2025-12-31" });
    await cleanup();
    const res = await call({ method: "POST", url: "/authorization/periods", body: { ...PRE, startDate: "2024-01-01", endDate: "2026-01-01" } });
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toMatchObject({
      code: "period_too_long",
      message: "That's longer than any pre-completion OPT period we know of. Check the dates on your EAD card.",
    });
  });

  it("CPT: any length inside the date range saves", async () => {
    await addPeriod({ ...CPT, startDate: "2000-01-01", endDate: "2100-12-31" });
  });
});

describe("jobs belong to OPT and STEM OPT only", () => {
  const job = { employer: "Globex", startDate: "2026-09-01", hoursPerWeek: 30, paid: true, relatedToField: true };

  it("adding a job to CPT, pre-completion OPT or Other is 400; OPT works", async () => {
    for (const body of [CPT, PRE, { type: "other", startDate: "2026-09-01" }]) {
      const period = await addPeriod(body);
      const res = await call({ method: "POST", url: `/authorization/periods/${period.id}/jobs`, body: job });
      expect(res.statusCode, body.type).toBe(400);
      expect(res.json().error.message).toBe("Jobs can be added only to OPT and STEM OPT periods.");
    }
    const opt = await addPeriod(OPT);
    expect((await call({ method: "POST", url: `/authorization/periods/${opt.id}/jobs`, body: { ...job, startDate: "2027-06-01" } })).statusCode).toBe(201);
  });
});

describe("ownership: another user gets 404 and never sees the new fields", () => {
  it("B cannot read, edit or delete A's CPT or pre-completion period", async () => {
    const cpt = await addPeriod(CPT);
    const pre = await addPeriod(PRE);
    expect((await page(tokenB)).periods).toEqual([]);
    for (const id of [cpt.id, pre.id]) {
      for (const body of [{ employer: "Hacked" }, { workSchedule: "full_time" }, { note: "x" }]) {
        expect((await patch(id, body, tokenB)).statusCode).toBe(404);
      }
      expect((await call({ method: "DELETE", url: `/authorization/periods/${id}`, token: tokenB })).statusCode).toBe(404);
    }
    expect((await page()).periods.find((p) => p.id === cpt.id)).toMatchObject({ employer: EMPLOYER, workSchedule: "part_time" });
    // B's own CPT never meets A's for overlap (A has a pre-completion period on these days).
    await addPeriod({ ...PRE, startDate: "2026-07-01", endDate: "2026-07-31" }, tokenB);
  });
});

describe("delete all removes the new columns' data too", () => {
  it("no row of A's with an employer or schedule is left; B's stay", async () => {
    await addPeriod(CPT);
    await addPeriod(PRE);
    await insertOldCpt();
    const bCpt = await addPeriod(CPT, tokenB);

    expect((await call({ method: "DELETE", url: "/authorization" })).statusCode).toBe(204);
    const left = await db
      .select({ employer: authorizationPeriods.employer, workSchedule: authorizationPeriods.workSchedule })
      .from(authorizationPeriods)
      .where(eq(authorizationPeriods.userId, userA));
    expect(left).toEqual([]);
    expect((await page(tokenB)).periods.map((p) => p.id)).toEqual([bCpt.id]);
  });
});

describe("the database backs the rules up (CHECKs)", () => {
  const insertFails = async (values: Partial<typeof authorizationPeriods.$inferInsert>, constraint: string) => {
    const error = await db
      .insert(authorizationPeriods)
      .values({ userId: userA, type: "opt", startDate: "2026-01-01", ...values })
      .then(() => null)
      .catch((e: unknown) => e as { cause?: { constraint_name?: string }; constraint_name?: string });
    expect(error, constraint).not.toBeNull();
    expect(error!.cause?.constraint_name ?? error!.constraint_name).toBe(constraint);
  };

  it("an employer only on CPT, 1 to 200 characters; a schedule only on CPT and pre-completion OPT", async () => {
    await insertFails({ type: "opt", employer: "Acme" }, "authorization_periods_employer_only_cpt");
    await insertFails({ type: "cpt", employer: "x".repeat(201) }, "authorization_periods_employer_length");
    await insertFails({ type: "cpt", employer: "" }, "authorization_periods_employer_length");
    await insertFails({ type: "other", workSchedule: "full_time" }, "authorization_periods_schedule_only_scheduled");
    await insertFails({ type: "stem_opt", workSchedule: "part_time" }, "authorization_periods_schedule_only_scheduled");
    expect((await page()).periods).toEqual([]);
  });
});

describe("the 20-period cap counts the new types", () => {
  it("a 21st period, a CPT, is refused", async () => {
    const rows = Array.from({ length: 20 }, () => ({ userId: userA, type: "pre_completion_opt" as const, startDate: "2026-01-01", workSchedule: "full_time" as const }));
    await db.insert(authorizationPeriods).values(rows);
    const res = await call({ method: "POST", url: "/authorization/periods", body: CPT });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("too_many_periods");
  });
});

describe("nothing from the new fields reaches the logs", () => {
  it("no employer names, schedules, dates or notes, on success, 400, 409 or 422", async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _e, done) {
        lines.push(chunk.toString());
        done();
      },
    });
    const logged = buildApp({ logger: { ...loggerOptions, stream } });
    const note = "Spring internship, room 4B";
    const created = await call({ method: "POST", url: "/authorization/periods", body: { ...CPT, note } }, logged);
    const id = created.json().id as string;
    await call({ method: "PATCH", url: `/authorization/periods/${id}`, body: { employer: "Stark Fellowship", workSchedule: "full_time" } }, logged);
    await call({ method: "POST", url: "/authorization/periods", body: { ...CPT, employer: undefined } }, logged); // 400
    await call({ method: "POST", url: "/authorization/periods", body: PRE }, logged);
    await call({ method: "POST", url: "/authorization/periods", body: { ...PRE, startDate: "2026-07-01" } }, logged); // 409
    await call({ method: "POST", url: "/authorization/periods", body: { ...PRE, startDate: "2020-01-01", endDate: "2022-06-30" } }, logged); // 422
    await call({ method: "GET", url: "/authorization" }, logged);
    await logged.close();

    const text = lines.join("");
    expect(text.length).toBeGreaterThan(0);
    for (const secret of [EMPLOYER, "Stark Fellowship", note, "full_time", "part_time", "workSchedule", "work_schedule", "2026-09-01", "2026-12-15", "2026-06-01", "Jun 1, 2026"]) {
      expect(text, secret).not.toContain(secret);
    }
  });
});

describe("jobs saved on CPT or Other before stage 3 are kept", () => {
  it("still load, can be edited and deleted, and the period still loads", async () => {
    for (const type of ["cpt", "other"] as const) {
      const [period] = await db
        .insert(authorizationPeriods)
        .values({ userId: userA, type, startDate: "2025-06-02", endDate: "2025-08-22" })
        .returning({ id: authorizationPeriods.id });
      const [job] = await db
        .insert(employmentRecords)
        .values({ authorizationPeriodId: period!.id, employer: "Old Co", startDate: "2025-06-02", hoursPerWeek: 30, paid: true, relatedToField: true })
        .returning({ id: employmentRecords.id });

      const loaded = (await page()).periods.find((p) => p.id === period!.id);
      expect(loaded?.jobs.map((j) => j.employer), type).toEqual(["Old Co"]);
      const edited = await call({ method: "PATCH", url: `/authorization/periods/${period!.id}/jobs/${job!.id}`, body: { hoursPerWeek: 25 } });
      expect(edited.statusCode, type).toBe(200);
      const removed = await call({ method: "DELETE", url: `/authorization/periods/${period!.id}/jobs/${job!.id}` });
      expect(removed.statusCode, type).toBe(204);
      expect((await page()).periods.find((p) => p.id === period!.id)?.jobs).toEqual([]);
    }
  });
});

describe("months of OPT left after pre-completion OPT: computed on the client, never stored, never blocking", () => {
  it("a 12-month OPT after about 10 months of pre-completion OPT saves, in either order; no new fields; nothing logged", async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _e, done) {
        lines.push(chunk.toString());
        done();
      },
    });
    const logged = buildApp({ logger: { ...loggerOptions, stream } });
    const tenMonths = { type: "pre_completion_opt", startDate: "2025-06-01", endDate: "2026-03-31", workSchedule: "full_time" };
    const fullOpt = { type: "opt", startDate: "2027-02-01", endDate: "2028-01-31" };

    const opt = await call({ method: "POST", url: "/authorization/periods", body: fullOpt }, logged);
    expect(opt.statusCode).toBe(201);
    const pre = await call({ method: "POST", url: "/authorization/periods", body: tenMonths }, logged);
    expect(pre.statusCode).toBe(201);
    await call({ method: "GET", url: "/authorization" }, logged);
    await logged.close();

    const keys = ["createdAt", "employer", "endDate", "id", "jobs", "note", "priorUnemploymentDays", "startDate", "type", "updatedAt", "workSchedule"];
    expect(Object.keys(opt.json()).sort()).toEqual(keys);
    for (const p of (await page()).periods) expect(Object.keys(p).sort()).toEqual(keys);
    const text = lines.join("");
    for (const secret of ["2027-02-01", "2028-01-31", "2025-06-01", "2026-03-31", "full_time", "months"]) expect(text, secret).not.toContain(secret);

    // The other order: pre-completion first, then the full OPT, still saves.
    await cleanup();
    await addPeriod(tenMonths);
    await addPeriod(fullOpt);
  });
});

describe("shared jobs are counted on the client: the job stays one record under one period", () => {
  it("the reported case: one row under STEM, listed only there; no new fields; delete and delete-all remove it; isolation; no logs", async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _e, done) {
        lines.push(chunk.toString());
        done();
      },
    });
    const logged = buildApp({ logger: { ...loggerOptions, stream } });
    const stem = (await call({ method: "POST", url: "/authorization/periods", body: { type: "stem_opt", startDate: "2026-02-02", endDate: "2028-02-01" } }, logged)).json();
    const opt = (await call({ method: "POST", url: "/authorization/periods", body: { type: "opt", startDate: "2025-02-03", endDate: "2026-02-01" } }, logged)).json();
    const created = await call(
      { method: "POST", url: `/authorization/periods/${stem.id}/jobs`, body: { employer: "mm shared probe", startDate: "2025-02-03", hoursPerWeek: 40, paid: true, relatedToField: true } },
      logged,
    );
    expect(created.statusCode).toBe(201);
    const jobId = created.json().id as string;
    expect(Object.keys(created.json()).sort()).toEqual(["createdAt", "employer", "endDate", "hoursPerWeek", "id", "jobTitle", "paid", "relatedToField", "startDate", "updatedAt"]);

    const view = await page();
    expect(view.periods.find((p) => p.id === stem.id)!.jobs.map((j) => j.id)).toEqual([jobId]);
    expect(view.periods.find((p) => p.id === opt.id)!.jobs).toEqual([]); // never copied to the OPT
    const rows = await db.select({ id: employmentRecords.id }).from(employmentRecords).where(eq(employmentRecords.authorizationPeriodId, stem.id));
    expect(rows).toHaveLength(1);

    // Another user: 404 on the job by any route.
    expect((await call({ method: "PATCH", url: `/authorization/periods/${stem.id}/jobs/${jobId}`, body: { hoursPerWeek: 10 }, token: tokenB })).statusCode).toBe(404);
    expect((await call({ method: "DELETE", url: `/authorization/periods/${stem.id}/jobs/${jobId}`, token: tokenB })).statusCode).toBe(404);
    expect((await page(tokenB)).periods).toEqual([]);

    // Delete removes the one record.
    expect((await call({ method: "DELETE", url: `/authorization/periods/${stem.id}/jobs/${jobId}` }, logged)).statusCode).toBe(204);
    expect((await page()).periods.every((p) => p.jobs.length === 0)).toBe(true);
    await logged.close();
    const text = lines.join("");
    for (const secret of ["mm shared probe", "2025-02-03", "2026-02-02", "hoursPerWeek"]) expect(text, secret).not.toContain(secret);

    // Delete all still wipes everything.
    await call({ method: "POST", url: `/authorization/periods/${stem.id}/jobs`, body: { employer: "x", startDate: "2025-02-03", hoursPerWeek: 40, paid: true, relatedToField: true } });
    expect((await call({ method: "DELETE", url: "/authorization" })).statusCode).toBe(204);
    expect((await page()).periods).toEqual([]);
  });
});

describe("delete all clears every table for the user (scenario matrix: privacy)", () => {
  it("periods of every type, their jobs and the survey answers; the other user's rows stay", async () => {
    const opt = await addPeriod({ type: "opt", startDate: "2025-02-03", endDate: "2026-02-01" });
    await addPeriod({ type: "stem_opt", startDate: "2026-02-02", endDate: "2028-02-01" });
    await addPeriod(CPT);
    await addPeriod({ ...PRE, startDate: "2024-06-01", endDate: "2024-08-31" }); // before the OPT, so no overlap
    await addPeriod({ type: "other", startDate: "2024-01-01" });
    await call({ method: "POST", url: `/authorization/periods/${opt.id}/jobs`, body: { employer: "Acme", startDate: "2025-02-03", hoursPerWeek: 40, paid: true, relatedToField: true } });
    await call({ method: "PUT", url: "/authorization/setup", body: { situation: "student", programEndDate: "2026-05-08" } });
    const bPeriod = await addPeriod(OPT, tokenB);
    await call({ method: "PUT", url: "/authorization/setup", body: { skipped: true }, token: tokenB });

    const periodIds = (await db.select({ id: authorizationPeriods.id }).from(authorizationPeriods).where(eq(authorizationPeriods.userId, userA))).map((r) => r.id);
    expect(periodIds).toHaveLength(5);
    expect((await call({ method: "DELETE", url: "/authorization" })).statusCode).toBe(204);

    expect(await db.select().from(authorizationPeriods).where(eq(authorizationPeriods.userId, userA))).toEqual([]);
    expect(await db.select().from(employmentRecords).where(inArray(employmentRecords.authorizationPeriodId, periodIds))).toEqual([]);
    expect(await db.select().from(authorizationSetup).where(eq(authorizationSetup.userId, userA))).toEqual([]);
    // B untouched.
    expect((await page(tokenB)).periods.map((p) => p.id)).toEqual([bPeriod.id]);
    expect((await page(tokenB)).setup).not.toBeNull();
  });
});
