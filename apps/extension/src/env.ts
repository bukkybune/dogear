// The public build settings from .env, checked once. Everything here ends up
// in the extension's files: no secrets.
function required(name: string, value: string | undefined): string {
  if (!value) throw new Error(`${name} is not set. Copy apps/extension/.env.example to .env.`);
  return value.replace(/\/+$/, "");
}

export const env = {
  apiUrl: required("VITE_API_URL", import.meta.env.VITE_API_URL),
  webUrl: required("VITE_WEB_URL", import.meta.env.VITE_WEB_URL),
  supabaseUrl: required("VITE_SUPABASE_URL", import.meta.env.VITE_SUPABASE_URL),
  supabasePublishableKey: required("VITE_SUPABASE_PUBLISHABLE_KEY", import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY),
};
