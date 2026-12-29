import type { FastifyInstance } from "fastify";
import { sql } from "../db/client";

// Public health checks for the host. Nothing about users, versions or the
// environment: only "ok" or "unavailable".
// - GET /health: the process is up.
// - GET /health/ready: it can also reach the database (one trivial query).
const READY_TIMEOUT_MS = 3000;
const selectOne = async () => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error("timeout")), READY_TIMEOUT_MS)));
  try {
    await Promise.race([sql`select 1`, timeout]);
  } finally {
    clearTimeout(timer);
  }
};

export function healthRoutes(readyCheck: () => Promise<void> = selectOne) {
  return async (app: FastifyInstance) => {
    app.get("/health", async () => ({ status: "ok" }));
    app.get("/health/ready", async (request, reply) => {
      try {
        await readyCheck();
        return { status: "ok" };
      } catch {
        request.log.warn({ health: { ready: false } }, "readiness check failed");
        return reply.status(503).send({ status: "unavailable" });
      }
    });
  };
}
