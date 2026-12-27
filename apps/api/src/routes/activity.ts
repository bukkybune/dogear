import type { FastifyInstance } from "fastify";
import { activityQuerySchema } from "@dogear/shared";
import { db } from "../db/client";
import { parseInput } from "../errors";
import { getActivity } from "../services/activity";

// Registered inside the protected plugin, so request.user is always set.
// The user comes only from the verified token; the query must be empty.
export async function activityRoutes(app: FastifyInstance) {
  app.get("/activity", async (request) => {
    parseInput(activityQuerySchema, request.query);
    return getActivity(db, request.user.id);
  });
}
