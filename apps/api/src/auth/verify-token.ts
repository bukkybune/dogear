import { createRemoteJWKSet, jwtVerify } from "jose";
import { z } from "zod";
import { env } from "../env";

// Supabase publishes the public halves of its signing keys here. jose caches
// them in memory and refetches when a token carries a key id (`kid`) it has
// not seen, so rotating keys in Supabase needs no API restart. The cache is a
// public key, not user data, so the API stays stateless.
const jwks = createRemoteJWKSet(new URL(`${env.SUPABASE_URL}/auth/v1/.well-known/jwks.json`));

const ISSUER = `${env.SUPABASE_URL}/auth/v1`;

// The claims we rely on. `sub` is the user id; it must be a UUID because it
// becomes profiles.id. Anything else in the token is ignored.
export const claimsSchema = z.object({
  sub: z.uuid(),
  email: z.email().optional(),
});

export type VerifiedUser = { id: string; email: string | undefined };

// Returns the user, or null for any invalid token. Callers turn null into a
// generic 401 without saying why.
export async function verifyAccessToken(token: string): Promise<VerifiedUser | null> {
  try {
    const { payload } = await jwtVerify(token, jwks, {
      issuer: ISSUER, // from this Supabase project, not another one
      audience: "authenticated", // a signed-in user's token
      algorithms: ["ES256"], // only the algorithm Supabase signs with
      // exp and nbf are checked by default.
    });
    const claims = claimsSchema.safeParse(payload);
    if (!claims.success) return null;
    return { id: claims.data.sub, email: claims.data.email };
  } catch {
    return null;
  }
}
