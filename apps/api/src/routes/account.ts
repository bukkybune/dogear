import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AuthAdmin } from "../auth/admin";
import { AuthAdminError } from "../auth/admin";
import { forgetProfile } from "../auth/profile";
import { ApiError, parseInput } from "../errors";
import { rateLimitSettings } from "../settings";

const emptyBody = z.strictObject({});
const unavailable = (status: 502 | 503) => new ApiError(status, "unavailable", "Account deletion isn't available right now.");

// DELETE /account: deletes the caller's account and, by cascade, all their
// data. Registered inside the protected plugin, so request.user comes from the
// verified token; nothing in the request names a user. Logged as the event
// "account deleted" only: no id, no email.
export function accountRoutes(admin: AuthAdmin | null) {
  return async (app: FastifyInstance) => {
    app.delete(
      "/account",
      { config: { rateLimit: { max: rateLimitSettings().accountDeletesPerHour, timeWindow: "1 hour" } } },
      async (request, reply) => {
        parseInput(emptyBody, request.body ?? {});
        if (!admin) throw unavailable(503);
        try {
          await admin.deleteUser(request.user.id);
        } catch (error) {
          if (error instanceof AuthAdminError) {
            request.log.warn({ accountDeletion: { status: "failed", reason: error.reason } }, "account deletion failed");
            throw unavailable(502);
          }
          throw error;
        }
        forgetProfile(request.user.id);
        request.log.info("account deleted");
        return reply.status(204).send();
      },
    );
  };
}
