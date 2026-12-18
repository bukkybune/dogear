// Checks that Supabase rejects a refresh token once it has been used and
// replaced (refresh token rotation + reuse detection).
//
// Run from apps/api:  pnpm check:refresh-reuse
// Needs SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, TEST_USER_2_EMAIL, and
// TEST_USER_2_PASSWORD in apps/api/.env. Prints no tokens or passwords.

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set in apps/api/.env`);
  return value;
}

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

console.log(`3. Waiting ${REUSE_INTERVAL_SECONDS + 2}s for the reuse grace period to pass…`);
await new Promise((r) => setTimeout(r, (REUSE_INTERVAL_SECONDS + 2) * 1000));

const reuse = await token("refresh_token", { refresh_token: first });
const rejected = !reuse.data.refresh_token;
console.log(
  `4. Reused old token A: ${rejected ? "rejected" : "ACCEPTED"} (${reuse.status} ${reuse.data.error_code ?? ""})`,
);

const after = await token("refresh_token", { refresh_token: second });
const revoked = !after.data.refresh_token;
console.log(
  `5. Tried token B after the reuse: ${revoked ? "rejected, whole session revoked" : "still works"} (${after.status} ${after.data.error_code ?? ""})`,
);

if (!rejected) {
  console.log("\nFAIL: an already-used refresh token was accepted.");
  process.exit(1);
}
console.log("\nPASS: used refresh tokens are rejected.");
