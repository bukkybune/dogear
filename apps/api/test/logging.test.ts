import { Writable } from "node:stream";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyRequest } from "fastify";
import { eq } from "drizzle-orm";
import { buildApp } from "../src/app";
import { db, sql } from "../src/db/client";
import { interviews } from "../src/db/schema";
import { loggerOptions, safeError } from "../src/logger";
import { bearer, signInTestUser } from "./helpers";

// Capture every log line the app writes, in memory.
function captureLogs() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, done) {
      lines.push(chunk.toString());
      done();
    },
  });
  return { stream, text: () => lines.join("") };
}

let token: string;
beforeAll(async () => {
  ({ accessToken: token } = await signInTestUser(2));
});
afterAll(async () => {
  await sql.end();
});

describe("the access token never reaches the logs", () => {
  it("with the production logger config", async () => {
    const logs = captureLogs();
    const app = buildApp({ logger: { ...loggerOptions, stream: logs.stream } });
    const res = await app.inject({ method: "GET", url: "/me", headers: bearer(token) });
    await app.close();

    expect(res.statusCode).toBe(200);
    expect(logs.text()).toContain('"route":"/me"'); // the request really was logged
    expect(logs.text()).not.toContain(token);
  });

  it("even when request logging is made more detailed and includes headers", async () => {
    const logs = captureLogs();
    const app = buildApp({
      logger: {
        ...loggerOptions,
        stream: logs.stream,
        // Simulate a future change that logs every request header.
        serializers: {
          req: (req: FastifyRequest) => ({ method: req.method, url: req.url, headers: req.headers }),
        },
      },
    });
    app.get("/log-request", async (request) => {
      request.log.info({ req: request }, "debugging the request");
      return { ok: true };
    });
    const res = await app.inject({ method: "GET", url: "/log-request", headers: bearer(token) });
    await app.close();

    expect(res.statusCode).toBe(200);
    expect(logs.text()).toContain('"authorization":"[redacted]"');
    expect(logs.text()).not.toContain(token);
  });

  it("when a route logs headers by hand", async () => {
    const logs = captureLogs();
    const app = buildApp({ logger: { ...loggerOptions, stream: logs.stream } });
    app.get("/log-headers", async (request) => {
      request.log.info({ headers: request.headers }, "debugging headers");
      return { ok: true };
    });
    await app.inject({ method: "GET", url: "/log-headers", headers: bearer(token) });
    await app.close();

    expect(logs.text()).toContain('"authorization":"[redacted]"');
    expect(logs.text()).not.toContain(token);
  });
});

// A value that stands for user data (an employer name, a note). It must never
// appear in a log line, whatever goes wrong.
const MARKER = `marker-northwind-${randomUUID()}`;

// Parse the captured lines and return the one with this message.
const logLine = (text: string, msg: string) =>
  text
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>)
    .find((line) => line.msg === msg);

describe("user data never reaches the logs through errors", () => {
  it("a failed database write logs the error's shape, not its values", async () => {
    // Before the fix, Drizzle's error put the parameters in the message, the
    // stack and a params field, so this marker was logged three times.
    const logs = captureLogs();
    const app = buildApp({ logger: { ...loggerOptions, stream: logs.stream } });
    app.get("/fail-write", async () => {
      // Violates a CHECK (duration 1), so the row is never saved.
      await db.insert(interviews).values({
        applicationId: randomUUID(),
        scheduledAt: new Date(),
        durationMinutes: 1,
        notes: MARKER,
      });
    });
    const res = await app.inject({ method: "GET", url: "/fail-write" });
    await app.close();

    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain(MARKER);
    expect(logs.text()).not.toContain(MARKER);
    expect(logs.text()).not.toContain("Failed query");
    expect(logs.text()).not.toContain("params");

    // Still useful for debugging: type, Postgres code, constraint, frames.
    const err = logLine(logs.text(), "unhandled error")!.err as ReturnType<typeof safeError>;
    expect(err.type).toBe("DrizzleQueryError");
    expect(err.message).toBe("[omitted]");
    expect(err.stack).toMatch(/^\s+at /);
    expect(err.cause).toMatchObject({
      type: "PostgresError",
      code: "23514",
      constraint_name: "interviews_duration_minutes_range",
      table_name: "interviews",
    });
    expect(await db.select().from(interviews).where(eq(interviews.notes, MARKER))).toHaveLength(0);
  });

  it("an unexpected error whose message holds user data", async () => {
    const logs = captureLogs();
    const app = buildApp({ logger: { ...loggerOptions, stream: logs.stream } });
    app.get("/fail-plain", async () => {
      throw new TypeError(`Cannot read the employer ${MARKER}`);
    });
    const res = await app.inject({ method: "GET", url: "/fail-plain" });
    await app.close();

    expect(res.statusCode).toBe(500);
    expect(logs.text()).not.toContain(MARKER);
    expect(logLine(logs.text(), "unhandled error")!.err).toMatchObject({ type: "TypeError", message: "[omitted]" });
  });

  it("an error logged by hand, under err or error, or as the first argument", async () => {
    const logs = captureLogs();
    const app = buildApp({ logger: { ...loggerOptions, stream: logs.stream } });
    app.get("/log-error", async (request) => {
      const failure = new Error(`detail ${MARKER}`, { cause: new Error(`cause ${MARKER}`) });
      request.log.error({ err: failure }, "by err");
      request.log.error({ error: failure }, "by error");
      request.log.error(failure);
      return { ok: true };
    });
    await app.inject({ method: "GET", url: "/log-error" });
    await app.close();

    expect(logs.text()).not.toContain(MARKER);
    expect(logLine(logs.text(), "by err")!.err).toMatchObject({ type: "Error", cause: { type: "Error" } });
    expect(logLine(logs.text(), "by error")!.error).toMatchObject({ type: "Error" });
  });

  it("a successful write logs the request line, never the body", async () => {
    const { accessToken } = await signInTestUser(2);
    const logs = captureLogs();
    const app = buildApp({ logger: { ...loggerOptions, stream: logs.stream } });
    const res = await app.inject({
      method: "POST",
      url: "/applications",
      headers: { ...bearer(accessToken), "content-type": "application/json" },
      payload: { company: MARKER, roleTitle: "Engineer", notes: MARKER },
    });
    const id = res.json<{ id: string }>().id;
    await app.inject({ method: "DELETE", url: `/applications/${id}`, headers: bearer(accessToken) });
    await app.close();

    expect(res.statusCode).toBe(201);
    expect(logs.text()).toContain('"route":"/applications"');
    expect(logs.text()).not.toContain(MARKER);
  });
});

// One line per response: method, route pattern, status and ms. Nothing else
// about the request, whatever it carries.
describe("request logging", () => {
  const IP = "203.0.113.77";
  it("logs only method, route, status and timing: no IP, query, path values, body, user or email", async () => {
    const saved = process.env.TRUST_PROXY;
    process.env.TRUST_PROXY = "true"; // as in production, behind the host's proxy
    const logs = captureLogs();
    const app = buildApp({ logger: { ...loggerOptions, stream: logs.stream } });
    process.env.TRUST_PROXY = saved;
    // The client address still reaches the app in memory (the rate limit uses it).
    app.get("/client-ip", async (request) => ({ ip: request.ip }));
    const fwd = { "x-forwarded-for": IP };
    const json = { ...bearer(token), ...fwd, "content-type": "application/json" };
    try {
      const me = (await app.inject({ method: "GET", url: "/me", headers: { ...bearer(token), ...fwd } })).json<{ id: string; email: string }>();
      expect((await app.inject({ method: "GET", url: "/client-ip", headers: fwd })).json()).toEqual({ ip: IP });

      const search = await app.inject({ method: "GET", url: `/people?company=${MARKER}`, headers: { ...bearer(token), ...fwd } });
      expect(search.statusCode).toBe(200);
      const created = await app.inject({ method: "POST", url: `/applications?note=${MARKER}`, headers: json, payload: { company: MARKER, roleTitle: MARKER } });
      expect(created.statusCode).toBe(201);
      const id = created.json<{ id: string }>().id;
      expect((await app.inject({ method: "GET", url: `/applications/${id}`, headers: { ...bearer(token), ...fwd } })).statusCode).toBe(200);
      expect((await app.inject({ method: "PATCH", url: `/applications/${id}`, headers: json, payload: { company: "" , notes: MARKER } })).statusCode).toBe(400);
      expect((await app.inject({ method: "POST", url: "/applications", headers: json, payload: `{"company":"${MARKER}"` })).statusCode).toBe(400);
      expect((await app.inject({ method: "DELETE", url: `/applications/${id}`, headers: { ...bearer(token), ...fwd } })).statusCode).toBe(204);
      expect((await app.inject({ method: "GET", url: `/nothing-here/${MARKER}?q=${MARKER}`, headers: fwd })).statusCode).toBe(404);
      expect((await app.inject({ method: "GET", url: "/me", headers: { authorization: `Bearer ${MARKER}`, ...fwd } })).statusCode).toBe(401);

      const text = logs.text();
      for (const value of [MARKER, IP, token, id, me.id, me.email, "127.0.0.1", "remoteAddress", "x-forwarded-for", "url", "headers"]) {
        expect(text, value).not.toContain(value);
      }
      const lines = text.split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
      const responses = lines.filter((l) => l.msg === "response");
      expect(responses.map((l) => `${l.method} ${l.route} ${l.status}`)).toEqual([
        "GET /me 200",
        "GET /client-ip 200",
        "GET /people 200",
        "POST /applications 201",
        "GET /applications/:id 200",
        "PATCH /applications/:id 400",
        "POST /applications 400",
        "DELETE /applications/:id 204",
        "GET (no route) 404",
        "GET /me 401",
      ]);
      for (const line of responses) {
        expect(Object.keys(line).sort()).toEqual(["level", "method", "ms", "msg", "reqId", "route", "status", "time"]);
        expect(typeof line.ms).toBe("number");
      }
      // Nothing but the response lines: no "incoming request" or "request completed".
      expect(lines.filter((l) => l.msg !== "response")).toEqual([]);
    } finally {
      await app.close();
    }
  });

  it("the rate limit still counts by client address, which is never logged", async () => {
    const saved = { TRUST_PROXY: process.env.TRUST_PROXY, RATE_LIMIT_MULTIPLIER: process.env.RATE_LIMIT_MULTIPLIER };
    process.env.TRUST_PROXY = "true";
    delete process.env.RATE_LIMIT_MULTIPLIER; // the real limit: 120 a minute
    const logs = captureLogs();
    const app = buildApp({ logger: { ...loggerOptions, stream: logs.stream } });
    Object.assign(process.env, saved);
    if (saved.RATE_LIMIT_MULTIPLIER === undefined) delete process.env.RATE_LIMIT_MULTIPLIER;
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 121; i++) statuses.push((await app.inject({ method: "GET", url: "/health", headers: { "x-forwarded-for": IP } })).statusCode);
      expect(statuses.slice(0, 120).every((s) => s === 200)).toBe(true);
      expect(statuses[120]).toBe(429);
      // Another address is counted on its own.
      expect((await app.inject({ method: "GET", url: "/health", headers: { "x-forwarded-for": "198.51.100.9" } })).statusCode).toBe(200);
      expect(logs.text()).toContain('"status":429');
      expect(logs.text()).not.toContain(IP);
      expect(logs.text()).not.toContain("198.51.100.9");
    } finally {
      await app.close();
    }
  });
});

describe("safeError", () => {
  it("handles values that are not errors, and stops deep cause chains", () => {
    expect(safeError(`text ${MARKER}`)).toEqual({ type: "string", message: "[omitted]", stack: "" });
    expect(safeError(null).type).toBe("null");

    let deep: Error = new Error(MARKER);
    for (let i = 0; i < 10; i++) deep = new Error(MARKER, { cause: deep });
    const logged = JSON.stringify(safeError(deep));
    expect(logged).not.toContain(MARKER);
    expect(logged.match(/"cause"/g)).toHaveLength(3);
  });

  it("drops a Postgres detail that would repeat the row", () => {
    const pgError = Object.assign(new Error("violates check"), {
      code: "23514",
      detail: `Failing row contains (${MARKER})`,
      where: MARKER,
      query: `insert ... ${MARKER}`,
      parameters: [MARKER],
    });
    const logged = JSON.stringify(safeError(pgError));
    expect(logged).not.toContain(MARKER);
    expect(logged).toContain('"code":"23514"');
  });
});
