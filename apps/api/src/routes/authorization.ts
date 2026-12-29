import type { FastifyInstance } from "fastify";
import {
  createJobSchema,
  createPeriodSchema,
  jobParamsSchema,
  periodParamsSchema,
  setupSchema,
  updateJobSchema,
  updatePeriodSchema,
} from "@dogear/shared";
import { db } from "../db/client";
import { parseInput, parseParams } from "../errors";
import {
  createJob,
  createPeriod,
  deleteAllAuthorization,
  deleteJob,
  deletePeriod,
  getAuthorization,
  saveSetup,
  updateJob,
  updatePeriod,
} from "../services/authorization";

// Registered inside the protected plugin, so request.user is always set.
// Bodies are never logged (see logger.ts); only method, route pattern, status and timing are.
export async function authorizationRoutes(app: FastifyInstance) {
  app.get("/authorization", async (request) => getAuthorization(db, request.user.id));

  app.delete("/authorization", async (request, reply) => {
    await deleteAllAuthorization(db, request.user.id);
    return reply.status(204).send();
  });

  // The first-visit setup answers (or a skip). Keyed by the caller's id
  // only: there is no id in the URL to point at anyone else's row.
  app.put("/authorization/setup", async (request) => {
    const input = parseInput(setupSchema, request.body);
    return saveSetup(db, request.user.id, input);
  });

  app.post("/authorization/periods", async (request, reply) => {
    const input = parseInput(createPeriodSchema, request.body);
    return reply.status(201).send(await createPeriod(db, request.user.id, input));
  });

  app.patch("/authorization/periods/:id", async (request) => {
    const { id } = parseParams(periodParamsSchema, request.params, "Period");
    const input = parseInput(updatePeriodSchema, request.body);
    return updatePeriod(db, request.user.id, id, input);
  });

  app.delete("/authorization/periods/:id", async (request, reply) => {
    const { id } = parseParams(periodParamsSchema, request.params, "Period");
    await deletePeriod(db, request.user.id, id);
    return reply.status(204).send();
  });

  app.post("/authorization/periods/:id/jobs", async (request, reply) => {
    const { id } = parseParams(periodParamsSchema, request.params, "Period");
    const input = parseInput(createJobSchema, request.body);
    return reply.status(201).send(await createJob(db, request.user.id, id, input));
  });

  app.patch("/authorization/periods/:id/jobs/:jobId", async (request) => {
    const { id, jobId } = parseParams(jobParamsSchema, request.params, "Job");
    const input = parseInput(updateJobSchema, request.body);
    return updateJob(db, request.user.id, id, jobId, input);
  });

  app.delete("/authorization/periods/:id/jobs/:jobId", async (request, reply) => {
    const { id, jobId } = parseParams(jobParamsSchema, request.params, "Job");
    await deleteJob(db, request.user.id, id, jobId);
    return reply.status(204).send();
  });
}
