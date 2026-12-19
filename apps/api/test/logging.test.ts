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
    expect(logs.text()).toContain('"url":"/me"'); // the request really was logged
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
    const res = await app.inject({ method: "GET", url: "/me", headers: bearer(token) });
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
    expect(logs.text()).toContain('"url":"/applications"');
    expect(logs.text()).not.toContain(MARKER);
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
