// The extension's manifest (Manifest V3), built by vite.config.ts from the
// build's API and Supabase addresses (.env, or the store build's values).
// Kept as a function so a test can check the permissions exactly.

// activeTab: read the current tab only after the user clicks the icon.
// scripting: run the page reader in that tab (needs the activeTab grant).
// storage: keep the Supabase session in chrome.storage.local.
export const PERMISSIONS = ["activeTab", "scripting", "storage"] as const;

// Swapping the icon means replacing these four files, nothing else.
export const ICONS = {
  16: "icons/icon-16.png",
  32: "icons/icon-32.png",
  48: "icons/icon-48.png",
  128: "icons/icon-128.png",
} as const;

export function extensionCsp(apiOrigin: string, supabaseOrigin: string): string {
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "font-src 'self'",
    "img-src 'self'",
    `connect-src ${apiOrigin} ${supabaseOrigin}`,
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'",
  ].join("; ");
}

export function buildManifest({ apiUrl, supabaseUrl, version }: { apiUrl: string; supabaseUrl: string; version: string }) {
  const api = new URL(apiUrl).origin;
  const supabase = new URL(supabaseUrl).origin;
  return {
    manifest_version: 3,
    name: "Dogear",
    version,
    description: "Save the job posting you are looking at to Dogear.",
    icons: ICONS,
    action: { default_title: "Save to Dogear", default_popup: "popup.html", default_icon: ICONS },
    permissions: [...PERMISSIONS],
    // Only the Dogear API and Supabase Auth. Extension pages may call hosts
    // listed here without CORS, so the API needs no CORS setup.
    host_permissions: [`${api}/*`, `${supabase}/*`],
    content_security_policy: { extension_pages: extensionCsp(api, supabase) },
  };
}
