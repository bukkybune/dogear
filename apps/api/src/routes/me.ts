import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { updateMeSchema } from "@dogear/shared";
import { db } from "../db/client";
import { profiles } from "../db/schema";
import { parseInput } from "../errors";
import { peopleLookupSettings } from "../settings";

const profileColumns = {
  name: profiles.name,
  school: profiles.school,
  targetRoles: profiles.targetRoles,
  authorizationEnabled: profiles.authorizationEnabled,
  createdAt: profiles.createdAt,
};

export async function meRoutes(app: FastifyInstance) {
  // Who am I? The id and email come from the verified token; the profile row
  // was created by `authenticate` if this was the first request.
  app.get("/me", async (request) => {
    const [profile] = await db.select(profileColumns).from(profiles).where(eq(profiles.id, request.user.id));
    return { id: request.user.id, email: request.user.email ?? null, profile: profile ?? null, peopleLookups: peopleLookupSettings() };
  });

  // Profile settings: the Authorization module toggle ("This does not apply
  // to me", its Undo, and "Show it again"; hiding never deletes its data) and
  // "Your name" (Outreach templates sign off with it) and "School" (Find
  // people's school search). Only sent keys change.
  app.patch("/me", async (request) => {
    const input = parseInput(updateMeSchema, request.body);
    const [profile] = await db
      .update(profiles)
      .set({
        ...(input.authorizationEnabled !== undefined && { authorizationEnabled: input.authorizationEnabled }),
        ...(input.name !== undefined && { name: input.name }),
        ...(input.school !== undefined && { school: input.school }),
      })
      .where(eq(profiles.id, request.user.id))
      .returning(profileColumns);
    return { id: request.user.id, email: request.user.email ?? null, profile: profile ?? null, peopleLookups: peopleLookupSettings() };
  });
}
