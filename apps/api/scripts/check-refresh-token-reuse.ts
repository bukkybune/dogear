// Checks that Supabase rejects a refresh token once it has been used and
// replaced (refresh token rotation + reuse detection).
//
// Run from apps/api:  pnpm check:refresh-reuse
// Needs the local stack (pnpm db:start): apps/api/.env.localdev and
// .env.test.localdev. Refuses anything but the local stack. Prints no secrets.
import { assertLocalTarget } from "./local-guard";

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set in apps/api/.env.localdev`);
  return value;
}

assertLocalTarget(process.env, "the refresh token check");

const base = env("SUPABASE_URL").replace(/\/$/, "");
const apikey = env("SUPABASE_PUBLISHABLE_KEY");
// Supabase's default grace period, during which an old token still works so
// two tabs refreshing at once do not log each other out.
const REUSE_INTERVAL_SECONDS = 10;

type TokenResponse = { refresh_token?: string; error_code?: string; msg?: string };

async function token(grantType: string, body: object) {
  const res = await fetch(`${base}/auth/v1/token?grant_type=${grantType}`, {
    method: "POST",
    headers: { apikey, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: (await res.json()) as TokenResponse };
}

const signIn = await token("password", {
  email: env("TEST_USER_2_EMAIL"),
  password: env("TEST_USER_2_PASSWORD"),
});
if (!signIn.data.refresh_token) {
  throw new Error(`Sign-in failed (${signIn.status}): ${signIn.data.error_code ?? signIn.data.msg}`);
}
const first = signIn.data.refresh_token;
console.log("1. Signed in as test user 2 and got refresh token A");

const rotated = await token("refresh_token", { refresh_token: first });
const second = rotated.data.refresh_token;
if (!second || second === first) throw new Error("Refreshing did not return a new token");
console.log("2. Used token A: got a different token B (rotation works)");

// Rotate once more, like a real user whose app keeps refreshing. Supabase
// deliberately lets the *direct parent* of a never-used token be replayed
// (it returns that same child), for apps that crashed before saving the
// refresh response. A thief replaying an older token is not that case.
const rotatedAgain = await token("refresh_token", { refresh_token: second });
const third = rotatedAgain.data.refresh_token;
if (!third || third === second) throw new Error("Second refresh did not return a new token");
console.log("3. Used token B: got token C (the user's app keeps going)");

console.log(`4. Waiting ${REUSE_INTERVAL_SECONDS + 2}s for the reuse grace period to pass…`);
await new Promise((r) => setTimeout(r, (REUSE_INTERVAL_SECONDS + 2) * 1000));

const reuse = await token("refresh_token", { refresh_token: first });
const rejected = !reuse.data.refresh_token;
console.log(
  `5. Replayed old token A (as a thief would): ${rejected ? "rejected" : "ACCEPTED"} (${reuse.status} ${reuse.data.error_code ?? ""})`,
);

const after = await token("refresh_token", { refresh_token: third });
const revoked = !after.data.refresh_token;
console.log(
  `6. Tried the user's current token C: ${revoked ? "rejected, whole session revoked" : "still works"} (${after.status} ${after.data.error_code ?? ""})`,
);

if (!rejected) {
  console.log("\nFAIL: an already-used refresh token was accepted.");
  process.exit(1);
}
console.log("\nPASS: used refresh tokens are rejected.");
if (!revoked) {
  console.log(
    "NOTE: the session was not revoked after the replay. Check that reuse detection is on in Supabase → Authentication → Sessions.",
  );
}
