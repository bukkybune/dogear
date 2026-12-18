import type { FastifyRequest } from "fastify";
import { unauthorized } from "../errors";
import { ensureProfile } from "./profile";
import { verifyAccessToken, type VerifiedUser } from "./verify-token";

declare module "fastify" {
  interface FastifyRequest {
    // Set only by `authenticate`, from the verified token. The single source
    // of the user id: never read a user id from the body, query, or params.
    user: VerifiedUser;
  }
}

// onRequest hook for every protected route. Runs before the body is parsed,
// so unauthenticated requests are rejected as early as possible.
export async function authenticate(request: FastifyRequest): Promise<void> {
  const header = request.headers.authorization;
  const match = header?.match(/^Bearer ([^\s]+)$/);
  if (!match?.[1]) throw unauthorized();

  const user = await verifyAccessToken(match[1]);
  if (!user) throw unauthorized();

  await ensureProfile(user.id);
  request.user = user;
}
