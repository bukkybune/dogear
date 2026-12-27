// @vitest-environment happy-dom
// Responsive slice 1: one navigation for phone (bottom tabs), tablet (rail)
// and desktop (sidebar with a remembered collapse). Widths are emulated by
// stubbing matchMedia; the CSS layout itself is checked in style tests below
// and in Chrome.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router";
import type { AuthorizationResponse, MeResponse } from "@dogear/shared";

const signOut = vi.fn();
vi.mock("../auth/AuthProvider", () => ({
  useAuth: () => ({ status: "signed_in", session: { user: { email: "test@example.com" } } }),
}));
vi.mock("../lib/supabase", () => ({ supabase: { auth: { signOut: () => signOut() } } }));
vi.mock("../lib/api", async () => ({
  api: { getMe: vi.fn(), updateMe: vi.fn(), getAuthorization: vi.fn(), deleteAllAuthorization: vi.fn() },
  ApiRequestError: (await vi.importActual<typeof import("../lib/api-client")>("../lib/api-client")).ApiRequestError,
}));

import { api } from "../lib/api";
import { SIDEBAR_STORAGE_KEY } from "../lib/sidebar-pref";
import { SettingsPage } from "../pages/SettingsPage";
import { AppShell } from "./AppShell";

const mocked = api as unknown as Record<"getMe" | "getAuthorization", ReturnType<typeof vi.fn>>;

// Emulate a width: matchMedia answers the app's queries for that width.
function emulateWidth(width: number) {
  vi.stubGlobal("matchMedia", (query: string) => {
    const min = /min-width:\s*(\d+)px/.exec(query);
    const max = /max-width:\s*(\d+)px/.exec(query);
    const matches = (!min || width >= Number(min[1])) && (!max || width <= Number(max[1]));
    return { matches, media: query, addEventListener: () => {}, removeEventListener: () => {} };
  });
}

beforeEach(() => {
  signOut.mockReset();
  localStorage.clear();
  emulateWidth(1440);
  for (const fn of Object.values(mocked)) fn.mockReset();
  mocked.getMe.mockImplementation(
    async (): Promise<MeResponse> => ({
      id: "u",
      email: "test@example.com",
      profile: { name: null, targetRoles: [], authorizationEnabled: true, createdAt: "2026-12-01T00:00:00.000Z" },
    }),
  );
  mocked.getAuthorization.mockImplementation(async (): Promise<AuthorizationResponse> => ({ enabled: true, setup: null, periods: [] }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function renderShell(path = "/calendar") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const page = (name: string) => <h1>{name} page</h1>;
  const router = createMemoryRouter(
    [
      {
        element: <AppShell />,
        children: [
          { path: "/", element: page("Home") },
          { path: "/tracker", element: page("Tracker") },
          { path: "/calendar", element: page("Calendar") },
          { path: "/authorization", element: page("Authorization") },
          { path: "/settings", element: <SettingsPage /> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const shell = () => document.querySelector<HTMLElement>(".app-shell")!;

describe("one navigation for every width", () => {
  it("five items with their labels, Home first, aria-current on the active one, and exactly one nav exposed", async () => {
    renderShell("/calendar");
    const navs = screen.getAllByRole("navigation");
    expect(navs).toHaveLength(1);
    expect(navs[0]!.getAttribute("aria-label")).toBe("Main");
    await waitFor(() =>
      expect(within(navs[0]!).getAllByRole("link").map((l) => l.textContent)).toEqual(["Home", "Tracker", "Calendar", "Authorization", "Settings"]),
    );
    const current = within(navs[0]!).getAllByRole("link").filter((l) => l.getAttribute("aria-current") === "page");
    expect(current.map((l) => l.textContent)).toEqual(["Calendar"]);
    // Icons are decorative: the label is the name.
    for (const link of within(navs[0]!).getAllByRole("link")) {
      const svg = link.querySelector("svg")!;
      expect(svg.getAttribute("aria-hidden")).toBe("true");
      expect(svg.getAttribute("viewBox")).toBe("0 0 24 24");
    }
    expect(screen.getByRole("link", { name: "Tracker" }).getAttribute("href")).toBe("/tracker");
    expect(screen.getByRole("link", { name: "Home" }).getAttribute("href")).toBe("/");
  });

  it("Home is the current page only on /, not on every page under it", async () => {
    renderShell("/");
    const nav = screen.getByRole("navigation");
    await waitFor(() => expect(within(nav).getAllByRole("link")).toHaveLength(5));
    const current = () => within(nav).getAllByRole("link").filter((l) => l.getAttribute("aria-current") === "page").map((l) => l.textContent);
    expect(current()).toEqual(["Home"]);
    cleanup();
    renderShell("/tracker");
    await waitFor(() => expect(within(screen.getByRole("navigation")).getAllByRole("link")).toHaveLength(5));
    expect(within(screen.getByRole("navigation")).getAllByRole("link").filter((l) => l.getAttribute("aria-current") === "page").map((l) => l.textContent)).toEqual(["Tracker"]);
  });

  it("the same single nav at phone and tablet widths; the brand reads 'Dogear'", async () => {
    for (const width of [360, 768]) {
      emulateWidth(width);
      renderShell("/tracker");
      expect(screen.getAllByRole("navigation")).toHaveLength(1);
      expect(document.querySelector(".sidebar-brand")!.textContent).toContain("Dogear");
      cleanup();
    }
  });

  it("tablet (700 to 1100): the rail, always collapsed, no collapse button", () => {
    emulateWidth(1024);
    renderShell();
    expect(shell().className).toContain("app-shell--rail");
    expect(screen.queryByRole("button", { name: /sidebar/ })).toBeNull();
    emulateWidth(700);
    cleanup();
    renderShell();
    expect(shell().className).toContain("app-shell--rail");
  });

  it("phone (under 700): not the rail; the CSS turns the nav into bottom tabs", () => {
    emulateWidth(699);
    renderShell();
    expect(shell().className).not.toContain("app-shell--rail");
    expect(screen.queryByRole("button", { name: /sidebar/ })).toBeNull();
  });
});

describe("desktop sidebar collapse (over 1100)", () => {
  it("open by default; the button collapses to the rail and back, with aria-expanded and a remembered choice", () => {
    renderShell();
    const collapse = screen.getByRole("button", { name: "Collapse sidebar" });
    expect(collapse.getAttribute("aria-expanded")).toBe("true");
    expect(shell().className).not.toContain("app-shell--rail");
    fireEvent.click(collapse);
    const expand = screen.getByRole("button", { name: "Expand sidebar" });
    expect(expand.getAttribute("aria-expanded")).toBe("false");
    expect(shell().className).toContain("app-shell--rail");
    expect(localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBe("closed");

    // A reload keeps it.
    cleanup();
    renderShell();
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Expand sidebar" }));
    expect(localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBe("open");
    expect(screen.getByRole("button", { name: "Collapse sidebar" }).getAttribute("aria-expanded")).toBe("true");
  });

  it("the button controls the navigation (aria-controls) and the shown text is « or »", () => {
    renderShell();
    const collapse = screen.getByRole("button", { name: "Collapse sidebar" });
    expect(collapse.textContent).toBe("«");
    expect(document.getElementById(collapse.getAttribute("aria-controls")!)).toBeTruthy();
    fireEvent.click(collapse);
    expect(screen.getByRole("button", { name: "Expand sidebar" }).textContent).toBe("»");
  });

  it("blocked or broken storage falls back to open and never throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(() => renderShell()).not.toThrow();
    const collapse = screen.getByRole("button", { name: "Collapse sidebar" });
    expect(() => fireEvent.click(collapse)).not.toThrow();
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toBeTruthy(); // still works for this visit
  });

  it("a stored value that is not 'closed' means open", () => {
    localStorage.setItem(SIDEBAR_STORAGE_KEY, "sideways");
    renderShell();
    expect(screen.getByRole("button", { name: "Collapse sidebar" })).toBeTruthy();
  });
});

describe("Sign out", () => {
  it("Settings has a Sign out button (the way to sign out on a phone), and it signs out", async () => {
    emulateWidth(390);
    renderShell("/settings");
    const section = await screen.findByRole("region", { name: "Account" });
    fireEvent.click(within(section).getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(signOut).toHaveBeenCalledTimes(1));
  });

  it("the sidebar keeps its Sign out on tablet and desktop", () => {
    for (const width of [1440, 900]) {
      emulateWidth(width);
      renderShell("/tracker");
      fireEvent.click(within(document.querySelector(".sidebar-footer")!).getByRole("button", { name: "Sign out" }));
      cleanup();
    }
    expect(signOut).toHaveBeenCalledTimes(2);
  });
});

// --- Styles (read from global.css: the layout and tap sizes) -------------------
const css = readFileSync(`${process.cwd()}/src/styles/global.css`, "utf8");
const rule = (selector: string, within = css) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[\\s,}])${escaped}\\s*\\{([^}]*)\\}`, "m").exec(within)?.[2] ?? "";
};
const block = (query: string) => {
  const start = css.indexOf(`@media ${query} {`);
  if (start < 0) return "";
  let depth = 0;
  for (let i = css.indexOf("{", start); i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}" && --depth === 0) return css.slice(start, i + 1);
  }
  return "";
};

describe("styles", () => {
  it("the breakpoints are written down once at the top of global.css and the old 720px query is gone", () => {
    expect(css.slice(0, 600)).toMatch(/Breakpoints/);
    expect(css.slice(0, 600)).toMatch(/700/);
    expect(css.slice(0, 600)).toMatch(/1100/);
    expect(css).not.toContain("@media (max-width: 720px)");
  });

  it("phone: the nav is a bottom tab bar with the safe area, tabs at least 44px, content padded clear of it", () => {
    const phone = block("(max-width: 699px)");
    expect(phone).not.toBe("");
    expect(rule(".sidebar nav", phone)).toMatch(/position:\s*fixed/);
    expect(rule(".sidebar nav", phone)).toMatch(/bottom:\s*0/);
    expect(rule(".sidebar nav", phone)).toMatch(/env\(safe-area-inset-bottom\)/);
    expect(rule(".sidebar-link", phone)).toMatch(/min-height:\s*(4[4-9]|[5-9]\d)px/);
    expect(rule(".app-main", phone)).toMatch(/padding-bottom:\s*calc\(var\(--tabbar-height\)\s*\+\s*env\(safe-area-inset-bottom\)/);
    expect(rule(".sidebar-footer", phone)).toMatch(/display:\s*none/);
    expect(rule(".sidebar-brand", phone)).toMatch(/white-space:\s*nowrap/);
    // A short page must not stretch the top bar: the bar's row is "auto", the content takes the rest.
    expect(rule(".app-shell", phone)).toMatch(/grid-template-rows:\s*auto\s+1fr/);
  });

  it("the toast clears the tab bar on a phone", () => {
    expect(rule(".toast-region", block("(max-width: 699px)"))).toMatch(/bottom:\s*calc\(var\(--tabbar-height\)/);
  });

  it("Settings' Sign out shows only on a phone (the sidebar has it elsewhere)", () => {
    expect(rule(".settings-account")).toMatch(/display:\s*none/);
    expect(rule(".settings-account", block("(max-width: 699px)"))).toMatch(/display:\s*block/);
  });

  it("rail: one set of rules for tablet and collapsed desktop", () => {
    expect(rule(".app-shell--rail")).toMatch(/grid-template-columns:\s*var\(--nav-rail-width\)/);
    expect(css).toMatch(/--nav-rail-width:\s*84px/);
  });

  it("shared tap targets: link buttons, the dialog ×, view toggles and Sign out are at least 44px", () => {
    // Link buttons keep their look: an invisible 44px hit area around them.
    const hit = rule(".link-button::before");
    expect(hit).toMatch(/min-width:\s*44px|width:\s*max\(100%,\s*44px\)/);
    expect(hit).toMatch(/min-height:\s*44px|height:\s*max\(100%,\s*44px\)/);
    expect(rule(".dialog-close")).toMatch(/width:\s*44px/);
    expect(rule(".dialog-close")).toMatch(/height:\s*44px/);
    expect(rule(".view-toggle button")).toMatch(/min-height:\s*44px/);
    expect(rule(".sidebar-signout")).toMatch(/min-height:\s*44px/);
    expect(rule(".sidebar-collapse")).toMatch(/width:\s*44px/);
    expect(rule(".sidebar-collapse")).toMatch(/height:\s*44px/);
  });
});

describe("viewport", () => {
  it("index.html lets the page reach the screen edges (viewport-fit=cover) for the safe-area padding", () => {
    const html = readFileSync(`${process.cwd()}/index.html`, "utf8");
    expect(html).toMatch(/<meta name="viewport" content="[^"]*viewport-fit=cover/);
  });
});
