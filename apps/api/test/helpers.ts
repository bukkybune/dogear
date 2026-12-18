// Test helpers: sign in as a real test user to get a real access token.

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set (apps/api/.env or .env.test)`);
  return value;
}

export type TestUserNumber = 2 | 3;

export async function signInTestUser(n: TestUserNumber): Promise<{ accessToken: string }> {
  const base = env("SUPABASE_URL").replace(/\/$/, "");
  const res = await fetch(`${base}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: env("SUPABASE_PUBLISHABLE_KEY"), "Content-Type": "application/json" },
    body: JSON.stringify({
      email: env(`TEST_USER_${n}_EMAIL`),
      password: env(`TEST_USER_${n}_PASSWORD`),
    }),
  });
  const data = (await res.json()) as { access_token?: string; error_code?: string };
  if (!data.access_token) {
    throw new Error(`Could not sign in test user ${n} (${res.status} ${data.error_code ?? ""})`);
  }
  return { accessToken: data.access_token };
}

export const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
