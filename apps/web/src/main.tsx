// Must stay the first import: it configures zod before any schema is built,
// so zod never probes eval under the strict CSP (see the module's comment).
import "@dogear/shared/jitless";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Fonts are bundled with the app (not loaded from Google), so the CSP can
// stay at font-src 'self' and no page load contacts a third party.
import "@fontsource/fraunces/500.css";
import "@fontsource/fraunces/600.css";
import "@fontsource/dm-sans/400.css";
import "@fontsource/dm-sans/500.css";
import "@fontsource/dm-sans/700.css"; // status pills and rail names (Board D)
import "./styles/global.css";
import { App } from "./App";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element in index.html");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
