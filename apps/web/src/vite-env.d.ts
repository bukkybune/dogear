/// <reference types="vite/client" />

// Types for the VITE_ variables, so import.meta.env.VITE_... is checked.
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
