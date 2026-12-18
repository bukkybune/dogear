import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { db } from "../db/client";
import { profiles } from "../db/schema";

export async function meRoutes(app: FastifyInstance) {
  // Who am I? The id and email come from the verified token; the profile row
  // was created by `authenticate` if this was the first request.
  app.get("/me", async (request) => {
    const [profile] = await db
      .select({
        name: profiles.name,
        targetRoles: profiles.targetRoles,
        authorizationEnabled: profiles.authorizationEnabled,
        createdAt: profiles.createdAt,
      })
      .from(profiles)
      .where(eq(profiles.id, request.user.id));

    return { id: request.user.id, email: request.user.email ?? null, profile: profile ?? null };
  });
}
