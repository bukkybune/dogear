// Read and check the public env variables once, at startup. A missing value
// fails loudly here instead of as a confusing network error later.

function required(name: string, value: string | undefined): string {
  if (!value) throw new Error(`${name} is not set. Copy apps/web/.env.example to .env.`);
  return value;
}

export const env = {
  supabaseUrl: required("VITE_SUPABASE_URL", import.meta.env.VITE_SUPABASE_URL),
  supabasePublishableKey: required(
    "VITE_SUPABASE_PUBLISHABLE_KEY",
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  ),
  // The API's address. Production builds set VITE_API_URL (e.g.
  // https://dogear-api.onrender.com; vite.config.ts refuses a production
  // build without it). Dev and tests: /api, the Vite proxy to the local API.
  apiBaseUrl: (import.meta.env.VITE_API_URL || "/api").replace(/\/+$/, ""),
};
