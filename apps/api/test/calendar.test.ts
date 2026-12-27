// Calendar routes, as test users 2 (A) and 3 (B) only. Their calendar rows
// and applications are removed before and after; no other account is touched.
import { Writable } from "node:stream";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import {
  MAX_CUSTOM_CATEGORIES,
  MAX_EVENTS_PER_USER,
  type CalendarCategory,
  type CalendarEvent,
  type CalendarResponse,
} from "@dogear/shared";
import { buildApp } from "../src/app";
import { db, sql } from "../src/db/client";
import { calendarCategories, calendarEvents } from "../src/db/schema";
import { loggerOptions } from "../src/logger";
import { bearer, deleteApplicationsOf, signInTwoUsers } from "./helpers";

const app = buildApp();
let tokenA: string;
let tokenB: string;
let userA: string;
let userB: string;

const cleanup = async () => {
  await db.delete(calendarEvents).where(inArray(calendarEvents.userId, [userA, userB]));
  await db.delete(calendarCategories).where(inArray(calendarCategories.userId, [userA, userB]));
  await deleteApplicationsOf([userA, userB]);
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

type Method = "GET" | "POST" | "PATCH" | "DELETE";
const call = (method: Method, url: string, body?: unknown, token = tokenA) =>
  app.inject({
    method,
    url,
    headers: { ...bearer(token), ...(body !== undefined && { "content-type": "application/json" }) },
    ...(body !== undefined && { payload: JSON.stringify(body) }),
  });

const calendar = async (from: string, to: string, token = tokenA) => {
  const res = await call("GET", `/calendar?from=${from}&to=${to}`, undefined, token);
  expect(res.statusCode, res.body).toBe(200);
  return res.json<CalendarResponse>();
};
const categories = async (token = tokenA) => {
  const res = await call("GET", "/calendar/categories", undefined, token);
  expect(res.statusCode, res.body).toBe(200);
  return res.json<{ categories: CalendarCategory[] }>().categories;
};
async function addEvent(body: Record<string, unknown>, token = tokenA) {
  const res = await call("POST", "/calendar/events", { title: "Coffee chat", date: "2026-12-29", ...body }, token);
  expect(res.statusCode, res.body).toBe(201);
  return res.json<CalendarEvent>();
}
async function addCategory(name: string, color = "blue", token = tokenA) {
  const res = await call("POST", "/calendar/categories", { name, color }, token);
  expect(res.statusCode, res.body).toBe(201);
  return res.json<CalendarCategory>();
}
async function addJob(body: Record<string, unknown>, token = tokenA) {
  const res = await call("POST", "/applications", { company: "Umbrella", roleTitle: "Software engineer", ...body }, token);
  expect(res.statusCode, res.body).toBe(201);
  return res.json<{ id: string }>().id;
}
async function addInterview(appId: string, scheduledAt: string, token = tokenA, extra: Record<string, unknown> = {}) {
  const res = await call("POST", `/applications/${appId}/interviews`, { scheduledAt, type: "technical", durationMinutes: 45, ...extra }, token);
  expect(res.statusCode, res.body).toBe(201);
  return res.json<{ id: string }>().id;
}

describe("GET /calendar?from&to", () => {
  it("returns interviews (with company and role), follow-ups and own events in the range, both ends included", async () => {
    const umbrella = await addJob({ status: "interview" });
    const inside = await addInterview(umbrella, "2026-12-24T20:00:00.000Z", tokenA, { linkOrLocation: "https://meet.example/abc", notes: "Ask about the team" });
    await addInterview(umbrella, "2027-02-10T15:00:00.000Z"); // far outside
    await addJob({ company: "Globex", roleTitle: "Product engineer", status: "applied", nextFollowUpOn: "2026-12-01", notes: "Sent a thank-you" });
    await addJob({ company: "Wayne", roleTitle: "Platform engineer", status: "applied", nextFollowUpOn: "2026-12-31" });
    await addJob({ company: "Hooli", status: "applied", nextFollowUpOn: "2027-01-01" }); // day after the range
    await addJob({ company: "Stark", status: "applied" }); // no follow-up
    const first = await addEvent({ title: "Career fair", date: "2026-12-01" });
    await addEvent({ title: "Too late", date: "2027-01-01" });
    await addEvent({ title: "Too early", date: "2026-11-30" });

    const res = await calendar("2026-12-01", "2026-12-31");
    expect(res.interviews).toEqual([
      {
        id: inside,
        applicationId: umbrella,
        company: "Umbrella",
        roleTitle: "Software engineer",
        scheduledAt: "2026-12-24T20:00:00.000Z",
        type: "technical",
        durationMinutes: 45,
        linkOrLocation: "https://meet.example/abc",
        notes: "Ask about the team",
      },
    ]);
    // For the agenda's cards: each follow-up's status and notes.
    expect(res.followUps.map((f) => [f.company, f.roleTitle, f.nextFollowUpOn, f.currentStatus, f.notes])).toEqual([
      ["Globex", "Product engineer", "2026-12-01", "applied", "Sent a thank-you"],
      ["Wayne", "Platform engineer", "2026-12-31", "applied", null],
    ]);
    expect(res.events.map((e) => e.title)).toEqual(["Career fair"]);
    expect(res.events[0]!.id).toBe(first.id);
  });

  it("interviews: a day of slack on each side of the range (the client picks the local day)", async () => {
    // 11 pm on Dec 31 in Los Angeles is Jan 1 in UTC; 1 am on Dec 1 in Tokyo is Nov 30 in UTC.
    const appId = await addJob({ status: "interview" });
    const la = await addInterview(appId, "2026-12-31T23:00:00-08:00");
    const tokyo = await addInterview(appId, "2026-12-01T01:00:00+09:00");
    await addInterview(appId, "2027-01-02T12:00:00.000Z"); // two days after: not sent
    const ids = (await calendar("2026-12-01", "2026-12-31")).interviews.map((i) => i.id);
    expect(ids.sort()).toEqual([la, tokyo].sort());
  });

  it("sorted: interviews by time, follow-ups by day, events by day then time (all-day first)", async () => {
    await addEvent({ title: "B 2pm", date: "2026-12-10", time: "14:00" });
    await addEvent({ title: "A all day", date: "2026-12-10" });
    await addEvent({ title: "C 9am", date: "2026-12-10", time: "09:00" });
    await addEvent({ title: "D earlier day", date: "2026-12-09", time: "23:00" });
    expect((await calendar("2026-12-01", "2026-12-31")).events.map((e) => e.title)).toEqual([
      "D earlier day",
      "A all day",
      "C 9am",
      "B 2pm",
    ]);
  });

  it("400 for a missing, malformed, reversed or too long range, and unknown keys", async () => {
    for (const q of ["", "?from=2026-12-01", "?from=2026-12-01&to=2026-13-01", "?from=2026-12-31&to=2026-12-01", "?from=2026-01-01&to=2027-02-05", "?from=2026-12-01&to=2026-12-31&userId=x"]) {
      const res = await call("GET", `/calendar${q}`);
      expect(res.statusCode, q).toBe(400);
      expect(res.json().error.code).toBe("invalid_input");
    }
  });

  it("owner-only: B sees none of A's interviews, follow-ups or events", async () => {
    const appId = await addJob({ status: "interview", nextFollowUpOn: "2026-12-20" });
    await addInterview(appId, "2026-12-24T20:00:00.000Z");
    await addEvent({ date: "2026-12-20" });
    expect(await calendar("2026-12-01", "2026-12-31", tokenB)).toEqual({ interviews: [], followUps: [], personFollowUps: [], events: [] });
  });

  it("401 without a token", async () => {
    const res = await app.inject({ method: "GET", url: "/calendar?from=2026-12-01&to=2026-12-31" });
    expect(res.statusCode).toBe(401);
  });
});

describe("own events", () => {
  it("add: an all-day event and a timed one; the time stays a wall-clock HH:MM", async () => {
    const allDay = await addEvent({ title: "  Career fair ", date: "2026-12-30" });
    expect(allDay).toMatchObject({ title: "Career fair", date: "2026-12-30", time: null, categoryId: null, note: null });
    const timed = await addEvent({ title: "Coffee chat with Dana", date: "2026-12-29", time: "10:00", note: "Bring the resume" });
    expect(timed).toMatchObject({ time: "10:00", note: "Bring the resume" });
    expect(timed).not.toHaveProperty("userId");
  });

  it("edit: move the day, clear the time, set and clear the category and note; updatedAt changes", async () => {
    const networking = await addCategory("Networking");
    const e = await addEvent({ time: "10:00", note: "x" });
    const res = await call("PATCH", `/calendar/events/${e.id}`, { date: "2026-12-30", time: null, categoryId: networking.id, note: null });
    expect(res.statusCode, res.body).toBe(200);
    const edited = res.json<CalendarEvent>();
    expect(edited).toMatchObject({ id: e.id, date: "2026-12-30", time: null, categoryId: networking.id, note: null, title: "Coffee chat" });
    expect(Date.parse(edited.updatedAt)).toBeGreaterThanOrEqual(Date.parse(e.updatedAt));
    const cleared = await call("PATCH", `/calendar/events/${e.id}`, { categoryId: null });
    expect(cleared.json<CalendarEvent>().categoryId).toBeNull();
  });

  it("edit: an empty body, a userId or an unknown key is 400", async () => {
    const e = await addEvent({});
    for (const body of [{}, { userId: userB }, { title: "x", builtin: "interviews" }]) {
      expect((await call("PATCH", `/calendar/events/${e.id}`, body)).statusCode).toBe(400);
    }
  });

  it("delete: 204, then 404", async () => {
    const e = await addEvent({});
    expect((await call("DELETE", `/calendar/events/${e.id}`)).statusCode).toBe(204);
    expect((await call("DELETE", `/calendar/events/${e.id}`)).statusCode).toBe(404);
  });

  it("the category must be one of the caller's own categories: B's, a built-in, or an unknown id is 400", async () => {
    const theirs = await addCategory("Theirs", "rose", tokenB);
    const builtin = (await categories()).find((c) => c.builtin === "interviews")!;
    for (const categoryId of [theirs.id, builtin.id, randomUUID()]) {
      const res = await call("POST", "/calendar/events", { title: "x", date: "2026-12-29", categoryId });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.fields[0].path).toBe("categoryId");
      const mine = await addEvent({});
      expect((await call("PATCH", `/calendar/events/${mine.id}`, { categoryId })).statusCode).toBe(400);
    }
  });

  it("owner-only: B cannot edit or delete A's event (404, the same as an unknown or malformed id)", async () => {
    const e = await addEvent({});
    expect((await call("PATCH", `/calendar/events/${e.id}`, { title: "hacked" }, tokenB)).statusCode).toBe(404);
    expect((await call("DELETE", `/calendar/events/${e.id}`, undefined, tokenB)).statusCode).toBe(404);
    expect((await call("PATCH", `/calendar/events/${randomUUID()}`, { title: "x" })).statusCode).toBe(404);
    expect((await call("DELETE", "/calendar/events/not-a-uuid")).statusCode).toBe(404);
    const [stored] = await db.select().from(calendarEvents).where(eq(calendarEvents.id, e.id));
    expect(stored!.title).toBe("Coffee chat");
  });

  it(`cap: ${MAX_EVENTS_PER_USER} events per user; the next is 409, also when sent together`, async () => {
    const rows = Array.from({ length: MAX_EVENTS_PER_USER - 2 }, (_, i) => ({ userId: userA, title: `e${i}`, date: "2026-12-01" }));
    await db.insert(calendarEvents).values(rows);
    const results = await Promise.all([1, 2, 3, 4].map((i) => call("POST", "/calendar/events", { title: `n${i}`, date: "2026-12-02" })));
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 201, 409, 409]);
    expect(results.find((r) => r.statusCode === 409)!.json().error.code).toBe("too_many_events");
    // B is not affected by A's count.
    await addEvent({}, tokenB);
  });
});

describe("categories", () => {
  it("built-ins come first with their default colors, then own categories, each with an event count", async () => {
    const networking = await addCategory("Networking", "blue");
    await addEvent({ categoryId: networking.id });
    await addEvent({ categoryId: networking.id });
    const list = await categories();
    expect(list.map((c) => [c.builtin, c.name, c.color, c.eventCount])).toEqual([
      ["interviews", null, "clay", 0],
      ["follow_ups", null, "straw", 0],
      ["authorization", null, "sage", 0],
      [null, "Networking", "blue", 2],
    ]);
    // Reading twice creates nothing new.
    expect((await categories()).map((c) => c.id)).toEqual(list.map((c) => c.id));
  });

  it("built-ins can be recolored (kept per user), never renamed or deleted", async () => {
    const interviews = (await categories()).find((c) => c.builtin === "interviews")!;
    const recolor = await call("PATCH", `/calendar/categories/${interviews.id}`, { color: "lilac" });
    expect(recolor.statusCode, recolor.body).toBe(200);
    expect((await categories()).find((c) => c.builtin === "interviews")!.color).toBe("lilac");
    expect((await categories(tokenB)).find((c) => c.builtin === "interviews")!.color).toBe("clay");

    const rename = await call("PATCH", `/calendar/categories/${interviews.id}`, { name: "Chats" });
    expect(rename.statusCode).toBe(400);
    expect(rename.json().error.fields[0].path).toBe("name");
    const del = await call("DELETE", `/calendar/categories/${interviews.id}`);
    expect(del.statusCode).toBe(409);
    expect(del.json().error.code).toBe("builtin_category");
    expect((await categories()).filter((c) => c.builtin).length).toBe(3);
  });

  it("own categories: add, rename, recolor", async () => {
    const c = await addCategory("  Career fair ", "lilac");
    expect(c).toMatchObject({ name: "Career fair", color: "lilac", builtin: null, eventCount: 0 });
    const renamed = await call("PATCH", `/calendar/categories/${c.id}`, { name: "Fairs", color: "peach" });
    expect(renamed.statusCode, renamed.body).toBe(200);
    expect(renamed.json<CalendarCategory>()).toMatchObject({ name: "Fairs", color: "peach" });
  });

  it("names are unique per user, ignoring case, including the built-in names; B may reuse A's", async () => {
    await addCategory("Networking");
    for (const name of ["networking", "NETWORKING ", "Interviews", "follow-ups", "Authorization dates"]) {
      const res = await call("POST", "/calendar/categories", { name, color: "rose" });
      expect(res.statusCode, name).toBe(409);
      expect(res.json().error.code).toBe("category_exists");
    }
    const other = await addCategory("Personal");
    expect((await call("PATCH", `/calendar/categories/${other.id}`, { name: "NetWorking" })).statusCode).toBe(409);
    expect((await call("PATCH", `/calendar/categories/${other.id}`, { name: "personal" })).statusCode).toBe(200); // its own name, new case
    await addCategory("Networking", "blue", tokenB);
  });

  it("delete: 204; its events stay, with no category; 404 the second time", async () => {
    const c = await addCategory("Networking");
    const e = await addEvent({ categoryId: c.id });
    expect((await call("DELETE", `/calendar/categories/${c.id}`)).statusCode).toBe(204);
    const [stored] = await db.select().from(calendarEvents).where(eq(calendarEvents.id, e.id));
    expect(stored!.categoryId).toBeNull();
    expect((await calendar("2026-12-01", "2026-12-31")).events[0]).toMatchObject({ id: e.id, categoryId: null });
    expect((await call("DELETE", `/calendar/categories/${c.id}`)).statusCode).toBe(404);
  });

  it("colors: only the 8 palette keys; a hex value, another name or CSS is 400", async () => {
    for (const color of ["#A64B30", "red", "Clay", "", "var(--clay)"]) {
      const res = await call("POST", "/calendar/categories", { name: `x${color}`, color });
      expect(res.statusCode, color).toBe(400);
      expect(res.json().error.fields[0].path).toBe("color");
    }
    const c = await addCategory("Networking");
    expect((await call("PATCH", `/calendar/categories/${c.id}`, { color: "teal" })).statusCode).toBe(400);
  });

  it("owner-only: B cannot rename, recolor or delete A's categories (404); A's built-in ids too", async () => {
    const c = await addCategory("Networking");
    const builtin = (await categories()).find((x) => x.builtin === "follow_ups")!;
    for (const id of [c.id, builtin.id]) {
      expect((await call("PATCH", `/calendar/categories/${id}`, { color: "rose" }, tokenB)).statusCode).toBe(404);
      expect((await call("DELETE", `/calendar/categories/${id}`, undefined, tokenB)).statusCode).toBe(404);
    }
    expect((await categories()).find((x) => x.id === c.id)!.color).toBe("blue");
    expect((await categories()).find((x) => x.id === builtin.id)!.color).toBe("straw");
  });

  it(`cap: ${MAX_CUSTOM_CATEGORIES} own categories (built-ins not counted); the next is 409, also when sent together`, async () => {
    for (let i = 0; i < MAX_CUSTOM_CATEGORIES - 2; i++) await addCategory(`c${i}`);
    const results = await Promise.all([1, 2, 3].map((i) => call("POST", "/calendar/categories", { name: `n${i}`, color: "sage" })));
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 201, 409]);
    expect(results.find((r) => r.statusCode === 409)!.json().error.code).toBe("too_many_categories");
    expect((await categories()).length).toBe(3 + MAX_CUSTOM_CATEGORIES);
  });
});

describe("mark done", () => {
  it("clearing next_follow_up_on (PATCH /applications/:id) removes the follow-up from the calendar", async () => {
    const id = await addJob({ status: "applied", nextFollowUpOn: "2026-12-18" });
    expect((await calendar("2026-12-01", "2026-12-31")).followUps).toHaveLength(1);
    expect((await call("PATCH", `/applications/${id}`, { nextFollowUpOn: null })).statusCode).toBe(200);
    expect((await calendar("2026-12-01", "2026-12-31")).followUps).toEqual([]);
  });
});

describe("logging", () => {
  it("never logs an event's title, note or a category name", async () => {
    const lines: string[] = [];
    const logged = buildApp({
      logger: { ...loggerOptions, stream: new Writable({ write: (chunk, _enc, done) => (lines.push(String(chunk)), done()) }) },
    });
    const post = (url: string, body: unknown) =>
      logged.inject({ method: "POST", url, headers: { ...bearer(tokenA), "content-type": "application/json" }, payload: JSON.stringify(body) });
    await post("/calendar/categories", { name: "SecretCategory", color: "blue" });
    await post("/calendar/categories", { name: "SecretCategory", color: "blue" }); // 409
    await post("/calendar/events", { title: "SecretTitle", date: "2026-12-29", note: "SecretNote" });
    await post("/calendar/events", { title: "SecretTitle", date: "not-a-day" }); // 400
    await logged.inject({ method: "GET", url: "/calendar?from=2026-12-01&to=2026-12-31", headers: bearer(tokenA) });
    await logged.close();
    const all = lines.join("\n");
    expect(lines.length).toBeGreaterThan(0);
    for (const secret of ["SecretCategory", "SecretTitle", "SecretNote", "2026-12-29"]) expect(all).not.toContain(secret);
  });
});
