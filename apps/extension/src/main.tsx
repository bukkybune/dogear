// Must stay the first import: it configures zod before any schema is built,
// so zod never probes eval under the strict CSP (see the module's comment).
import "@dogear/shared/jitless";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Bundled fonts: the CSP allows fonts from the extension only.
import "@fontsource/fraunces/600.css";
import "@fontsource/dm-sans/400.css";
import "@fontsource/dm-sans/500.css";
import "@fontsource/dm-sans/700.css";
import "./popup.css";
import { createApiClient } from "./api-client";
import { env } from "./env";
import { readActivePage } from "./page";
import { Popup, type PopupDeps } from "./Popup";
import { rememberCompany } from "./known-companies";
import { loadLastStatus, saveLastStatus } from "./last-status";
import { getAccessToken, getSessionEmail, refreshAccessToken, signIn, signOut } from "./session";

const api = createApiClient({
  baseUrl: env.apiUrl,
  fetch: (...args) => fetch(...args),
  getAccessToken,
  refreshSession: refreshAccessToken,
  signOut,
});

const deps: PopupDeps = {
  hasSession: async () => (await getAccessToken()) !== null,
  sessionEmail: getSessionEmail,
  signIn,
  signOut,
  loadLastStatus,
  saveLastStatus,
  rememberCompany,
  // Dogear's own pages (the configured web app, and the dev server) are
  // never read as a job.
  // Dogear's own pages are left empty; the local web app too, except in the
  // store build, which never names this machine.
  readPage: () => readActivePage([env.webUrl, ...(import.meta.env.MODE === "store" ? [] : ["http://localhost:5173", "http://127.0.0.1:5173"])]),
  request: api.request,
  // A new tab needs no permission.
  openTab: (url) => void chrome.tabs.create({ url }),
  webUrl: env.webUrl,
};

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element in popup.html");
createRoot(root).render(
  <StrictMode>
    <Popup deps={deps} />
  </StrictMode>,
);
