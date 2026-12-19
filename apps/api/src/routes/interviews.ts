import type { FastifyInstance } from "fastify";
import {
  applicationIdParamsSchema,
  createInterviewSchema,
  interviewParamsSchema,
  updateInterviewSchema,
} from "@dogear/shared";
import { db } from "../db/client";
import { notFound, parseInput } from "../errors";
import { createInterview, deleteInterview, updateInterview } from "../services/interviews";

// A malformed id can never match a row: 404, like an unknown or foreign id.
function parseParams<T>(schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false } }, params: unknown, what: string): T {
  const result = schema.safeParse(params);
  if (!result.success) throw notFound(`${what} not found.`);
  return result.data;
}

// Registered inside the protected plugin, so request.user is always set.
export async function interviewRoutes(app: FastifyInstance) {
  app.post("/applications/:id/interviews", async (request, reply) => {
    const { id } = parseParams(applicationIdParamsSchema, request.params, "Application");
    const input = parseInput(createInterviewSchema, request.body);
    const interview = await createInterview(db, request.user.id, id, input);
    return reply.status(201).send(interview);
  });

  app.patch("/applications/:id/interviews/:interviewId", async (request) => {
    const { id, interviewId } = parseParams(interviewParamsSchema, request.params, "Interview");
    const input = parseInput(updateInterviewSchema, request.body);
    return updateInterview(db, request.user.id, id, interviewId, input);
  });

  app.delete("/applications/:id/interviews/:interviewId", async (request, reply) => {
    const { id, interviewId } = parseParams(interviewParamsSchema, request.params, "Interview");
    await deleteInterview(db, request.user.id, id, interviewId);
    return reply.status(204).send();
  });
}
