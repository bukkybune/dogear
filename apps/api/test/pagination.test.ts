import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app";
import { sql } from "../src/db/client";
import { bearer, deleteApplicationsOf, signInTwoUsers } from "./helpers";

const app = buildApp();
let tokenA: string;
let tokenB: string;
let userA: string;
let userB: string;

beforeAll(async () => {
  ({ tokenA, tokenB, userA, userB } = await signInTwoUsers(app));
});
beforeEach(() => deleteApplicationsOf([userA, userB]));
afterAll(async () => {
  await deleteApplicationsOf([userA, userB]);
  await app.close();
  await sql.end();
});

type Page = { applications: { id: string; company: string }[]; hasMore: boolean; nextCursor: string | null };

const list = async (token: string, query = ""): Promise<Page & { status: number }> => {
  const res = await app.inject({ method: "GET", url: `/applications${query}`, headers: bearer(token) });
  return { status: res.statusCode, ...res.json() };
};

async function createMany(token: string, companies: string[]) {
  const ids: string[] = [];
  for (const company of companies) {
    const res = await app.inject({
      method: "POST",
      url: "/applications",
      headers: bearer(token),
      payload: { company, roleTitle: "SWE" },
    });
    ids.push(res.json().id);
  }
  return ids;
}

// Follow nextCursor until the end.
async function allPages(token: string, limit: number) {
  const pages: Page[] = [];
  let cursor: string | null = null;
  do {
    const page = await list(token, `?limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    pages.push(page);
    cursor = page.nextCursor;
  } while (cursor);
  return pages;
}

describe("GET /applications pagination", () => {
  it("walks every job exactly once, newest created first, and stops at the end", async () => {
    const names = ["J1", "J2", "J3", "J4", "J5", "J6", "J7"];
    await createMany(tokenA, names);
    const pages = await allPages(tokenA, 3);

    expect(pages.map((p) => p.applications.length)).toEqual([3, 3, 1]);
    expect(pages.map((p) => p.hasMore)).toEqual([true, true, false]);
    expect(pages.at(-1)?.nextCursor).toBeNull();
    const seen = pages.flatMap((p) => p.applications.map((a) => a.company));
    expect(seen).toEqual([...names].reverse());
  });

  it("does not skip or repeat rows that share the same created_at (to the microsecond)", async () => {
    const ids = await createMany(tokenA, ["T1", "T2", "T3", "T4", "T5"]);
    // Give all five the exact same created_at, with microseconds: only the id
    // breaks the tie. A cursor rounded to milliseconds (.123) would sort
    // before every row (.123456) and the next page would come back empty.
    await sql`update applications set created_at = '2026-12-01 12:00:00.123456+00' where user_id = ${userA}`;

    const pages = await allPages(tokenA, 2);
    const seenIds = pages.flatMap((p) => p.applications.map((a) => a.id));
    expect(seenIds).toHaveLength(5);
    expect(new Set(seenIds)).toEqual(new Set(ids));
  });

  it("is unaffected by activity on a job between page requests", async () => {
    const ids = await createMany(tokenA, ["A", "B", "C", "D", "E", "F"]); // F newest
    const first = await list(tokenA, "?limit=3"); // F, E, D
    expect(first.applications.map((a) => a.company)).toEqual(["F", "E", "D"]);

    // Between pages: B (not fetched yet) gets new activity, so by last
    // activity it would now rank first; D (already fetched) gets some too.
    const [, idB, , idD] = ids;
    await app.inject({ method: "PATCH", url: `/applications/${idB}/status`, headers: bearer(tokenA), payload: { status: "screen" } });
    await app.inject({ method: "PATCH", url: `/applications/${idD}/status`, headers: bearer(tokenA), payload: { status: "screen" } });

    const second = await list(tokenA, `?limit=3&cursor=${encodeURIComponent(first.nextCursor!)}`);
    expect(second.applications.map((a) => a.company)).toEqual(["C", "B", "A"]);
    const all = [...first.applications, ...second.applications].map((a) => a.id);
    expect(new Set(all).size).toBe(6); // nothing repeated
    expect(new Set(all)).toEqual(new Set(ids)); // nothing skipped
  });

  it("never returns another user's jobs, with or without a cursor", async () => {
    await createMany(tokenA, ["A1", "A2", "A3"]);
    await createMany(tokenB, ["B1", "B2", "B3"]);
    const pagesA = await allPages(tokenA, 2);
    const seen = pagesA.flatMap((p) => p.applications.map((a) => a.company));
    expect(seen.sort()).toEqual(["A1", "A2", "A3"]);

    // B using A's cursor still only sees B's jobs (older than that point).
    const bWithACursor = await list(tokenB, `?limit=10&cursor=${encodeURIComponent(pagesA[0]!.nextCursor!)}`);
    expect(bWithACursor.applications.every((a) => a.company.startsWith("B"))).toBe(true);
  });

  it.each([
    ["not base64 JSON", "%%%"],
    ["wrong shape", Buffer.from(JSON.stringify({ x: 1 })).toString("base64url")],
    ["bad timestamp", Buffer.from(JSON.stringify({ c: "yesterday", i: "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b" })).toString("base64url")],
    ["bad id", Buffer.from(JSON.stringify({ c: "2026-12-01 12:00:00+00", i: "nope" })).toString("base64url")],
  ])("rejects a cursor that is %s with a 400", async (_label, cursor) => {
    const res = await list(tokenA, `?cursor=${encodeURIComponent(cursor)}`);
    expect(res.status).toBe(400);
  });
});
