import type { FastifyInstance } from "fastify";
import { analyticsQuerySchema } from "@dogear/shared";
import { db } from "../db/client";
import { parseInput } from "../errors";
import { getAnalyticsSummary } from "../services/analytics";

// Registered inside the protected plugin, so request.user is always set.
// Counts only; the user comes only from the verified token.
export async function analyticsRoutes(app: FastifyInstance) {
  app.get("/analytics/summary", async (request) => {
    parseInput(analyticsQuerySchema, request.query);
    return getAnalyticsSummary(db, request.user.id);
  });
}
