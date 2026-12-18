import { Writable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyRequest } from "fastify";
import { buildApp } from "../src/app";
import { sql } from "../src/db/client";
import { loggerOptions } from "../src/logger";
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
