import type { FastifyInstance } from "fastify";
import { createApplicationSchema, listApplicationsQuerySchema } from "@dogear/shared";
import { db } from "../db/client";
import { parseInput } from "../errors";
import { createApplication, listApplications } from "../services/applications";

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
}
