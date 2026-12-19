import type { FastifyInstance } from "fastify";
import {
  applicationIdParamsSchema,
  createApplicationSchema,
  listApplicationsQuerySchema,
  updateStatusSchema,
} from "@dogear/shared";
import { db } from "../db/client";
import { notFound, parseInput } from "../errors";
import {
  changeStatus,
  createApplication,
  getApplicationWithTimeline,
  listApplications,
} from "../services/applications";

// A malformed id can never match a row, so it is a 404 like any unknown id,
// not a 400 that would treat it differently from "someone else's".
function parseId(params: unknown): string {
  const result = applicationIdParamsSchema.safeParse(params);
  if (!result.success) throw notFound("Application not found.");
  return result.data.id;
}

// Registered inside the protected plugin, so request.user is always set.
export async function applicationRoutes(app: FastifyInstance) {
  app.post("/applications", async (request, reply) => {
    const input = parseInput(createApplicationSchema, request.body);
    const application = await createApplication(db, request.user.id, input);
    return reply.status(201).send(application);
  });

  app.get("/applications", async (request) => {
    const query = parseInput(listApplicationsQuerySchema, request.query);
    return listApplications(db, request.user.id, query);
  });

  app.get("/applications/:id", async (request) => {
    const id = parseId(request.params);
    const result = await getApplicationWithTimeline(db, request.user.id, id);
    if (!result) throw notFound("Application not found.");
    return result;
  });

  app.patch("/applications/:id/status", async (request) => {
    const id = parseId(request.params);
    const input = parseInput(updateStatusSchema, request.body);
    return changeStatus(db, request.user.id, id, input);
  });
}
