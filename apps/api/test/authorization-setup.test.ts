// PUT /authorization/setup, as test users 2 (A) and 3 (B) only. Their setup
// rows and periods are removed before and after.
import { Writable } from "node:stream";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";
import type { AuthorizationResponse, AuthorizationSetup } from "@dogear/shared";
import { buildApp } from "../src/app";
import { db, sql } from "../src/db/client";
import { authorizationPeriods, authorizationSetup } from "../src/db/schema";
import { loggerOptions } from "../src/logger";
import { bearer, signInTwoUsers } from "./helpers";

const app = buildApp();
let tokenA: string;
let tokenB: string;
let userA: string;
let userB: string;

const cleanup = async () => {
  await db.delete(authorizationSetup).where(inArray(authorizationSetup.userId, [userA, userB]));
  await db.delete(authorizationPeriods).where(inArray(authorizationPeriods.userId, [userA, userB]));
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

const put = (body: unknown, token = tokenA) =>
  app.inject({
    method: "PUT",
    url: "/authorization/setup",
    headers: { ...bearer(token), "content-type": "application/json" },
    payload: JSON.stringify(body),
  });
const page = async (token = tokenA) =>
  (await app.inject({ method: "GET", url: "/authorization", headers: bearer(token) })).json<AuthorizationResponse>();

describe("PUT /authorization/setup", () => {
  it("starts empty", async () => {
    expect((await page()).setup).toBeNull();
  });

  it("saves each situation with its own dates; null means 'I don't know it yet'", async () => {
    const cases: [Record<string, unknown>, Partial<AuthorizationSetup>][] = [
      [{ situation: "student", programEndDate: "2027-05-15" }, { situation: "student", programEndDate: "2027-05-15", requestedStartDate: null }],
      [{ situation: "graduated_not_applied", programEndDate: null }, { situation: "graduated_not_applied", programEndDate: null }],
      [
        { situation: "applied_waiting", programEndDate: "2026-12-18", requestedStartDate: "2027-01-04" },
        { situation: "applied_waiting", programEndDate: "2026-12-18", requestedStartDate: "2027-01-04" },
      ],
      [{ situation: "have_ead" }, { situation: "have_ead", programEndDate: null, requestedStartDate: null }],
      [{ situation: "on_stem" }, { situation: "on_stem" }],
      [{ situation: "not_sure" }, { situation: "not_sure", skippedAt: null }],
    ];
    for (const [body, expected] of cases) {
      const res = await put(body);
      expect(res.statusCode, JSON.stringify(body)).toBe(200);
      expect(res.json()).toMatchObject(expected);
      expect((await page()).setup).toMatchObject(expected);
    }
  });

  it("switching situation clears the dates the new one does not use", async () => {
    await put({ situation: "applied_waiting", programEndDate: "2026-12-18", requestedStartDate: "2027-01-04" });
    const res = await put({ situation: "not_sure" });
    expect(res.json()).toMatchObject({ situation: "not_sure", programEndDate: null, requestedStartDate: null });
  });

  it("a skip is saved, and answering later clears it", async () => {
    const skipped = await put({ skipped: true });
    expect(skipped.statusCode).toBe(200);
    expect(skipped.json()).toMatchObject({ situation: null, programEndDate: null });
    expect(skipped.json().skippedAt).toEqual(expect.any(String));

    const answered = await put({ situation: "student", programEndDate: "2027-05-15" });
    expect(answered.json()).toMatchObject({ situation: "student", skippedAt: null });
    expect(Date.parse(answered.json().updatedAt)).toBeGreaterThanOrEqual(Date.parse(skipped.json().updatedAt));
  });

  it("rejects bodies that do not fit a situation (400, nothing saved)", async () => {
    for (const body of [
      {},
      { situation: "student" },
      { situation: "student", programEndDate: "2027-05-15", requestedStartDate: "2027-06-01" },
      { situation: "have_ead", programEndDate: "2026-12-18" },
      { situation: "graduated_not_applied", programEndDate: "2026-02-30" },
      { situation: "graduated_not_applied", programEndDate: "2101-01-01" },
      { situation: "not_sure", userId: userB },
      { skipped: false },
    ]) {
      const res = await put(body);
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
      expect(res.json().error.code).toBe("invalid_input");
    }
    expect((await page()).setup).toBeNull();
  });
});

describe("ownership", () => {
  it("each user only ever reads and writes their own answers", async () => {
    await put({ situation: "graduated_not_applied", programEndDate: "2026-12-18" }, tokenA);
    await put({ situation: "not_sure" }, tokenB);

    expect((await page(tokenA)).setup).toMatchObject({ situation: "graduated_not_applied", programEndDate: "2026-12-18" });
    expect((await page(tokenB)).setup).toMatchObject({ situation: "not_sure", programEndDate: null });

    // B saving again never touches A's row (the row is chosen by the token).
    await put({ skipped: true }, tokenB);
    expect((await page(tokenA)).setup).toMatchObject({ situation: "graduated_not_applied" });
  });

  it("there is no route to another user's answers by id", async () => {
    for (const url of [`/authorization/setup/${userA}`, `/authorization/setup?userId=${userA}`]) {
      const res = await app.inject({ method: "GET", url, headers: bearer(tokenB) });
      expect(res.statusCode, url).toBe(404);
    }
  });
});

describe("delete all", () => {
  it("removes the answers with the periods, for the caller only", async () => {
    await put({ situation: "applied_waiting", programEndDate: "2026-12-18", requestedStartDate: null }, tokenA);
    await put({ situation: "not_sure" }, tokenB);
    const del = await app.inject({ method: "DELETE", url: "/authorization", headers: bearer(tokenA) });
    expect(del.statusCode).toBe(204);
    expect((await page(tokenA)).setup).toBeNull();
    expect((await page(tokenB)).setup).toMatchObject({ situation: "not_sure" });
  });
});

describe("logs", () => {
  it("never contain the situation or the dates", async () => {
    const lines: string[] = [];
    const stream = new Writable({ write(chunk, _e, done) { lines.push(chunk.toString()); done(); } });
    const logged = buildApp({ logger: { ...loggerOptions, stream } });
    const marker = `2026-12-${String(10 + Math.floor(Math.random() * 18)).padStart(2, "0")}`;
    await logged.inject({
      method: "PUT",
      url: "/authorization/setup",
      headers: { ...bearer(tokenA), "content-type": "application/json" },
      payload: JSON.stringify({ situation: "graduated_not_applied", programEndDate: marker }),
    });
    await logged.inject({
      method: "PUT",
      url: "/authorization/setup",
      headers: { ...bearer(tokenA), "content-type": "application/json" },
      payload: JSON.stringify({ situation: "student", programEndDate: marker, requestedStartDate: marker }), // 400
    });
    await logged.close();
    const text = lines.join("");
    expect(text).toContain('"route":"/authorization/setup"');
    expect(text).not.toContain(marker);
    expect(text).not.toContain("graduated_not_applied");
    expect(text).not.toContain('"situation"');
  });
});

describe("on STEM OPT (survey): another user sees none of it", () => {
  it("A's STEM period with typed days and A's answer stay A's", async () => {
    await put({ situation: "on_stem" }, tokenA);
    const created = await app.inject({
      method: "POST",
      url: "/authorization/periods",
      headers: { ...bearer(tokenA), "content-type": "application/json" },
      payload: JSON.stringify({ type: "stem_opt", startDate: "2027-02-01", endDate: "2029-01-31", priorUnemploymentDays: 43 }),
    });
    expect(created.statusCode).toBe(201);
    const b = await page(tokenB);
    expect(b.setup).toBeNull();
    expect(b.periods).toEqual([]);
    const a = await page(tokenA);
    expect(a.setup).toMatchObject({ situation: "on_stem" });
    expect(a.periods[0]).toMatchObject({ type: "stem_opt", priorUnemploymentDays: 43 });
    const res = await app.inject({
      method: "PATCH",
      url: `/authorization/periods/${created.json().id}`,
      headers: { ...bearer(tokenB), "content-type": "application/json" },
      payload: JSON.stringify({ priorUnemploymentDays: 1 }),
    });
    expect(res.statusCode).toBe(404);
  });
});
