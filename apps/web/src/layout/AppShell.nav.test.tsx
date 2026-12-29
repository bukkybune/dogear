// @vitest-environment happy-dom
// Responsive slice 1: one navigation for phone (bottom tabs), tablet (rail)
// and desktop (sidebar with a remembered collapse). Widths are emulated by
// stubbing matchMedia; the CSS layout itself is checked in style tests below
// and in Chrome.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
      profile: { name: null, school: null, targetRoles: [], authorizationEnabled: true, createdAt: "2026-12-01T00:00:00.000Z" },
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
  it("six items with their labels, Home first, Analytics after Calendar, aria-current on the active one, and exactly one nav exposed", async () => {
    renderShell("/calendar");
    const navs = screen.getAllByRole("navigation");
    expect(navs).toHaveLength(1);
    expect(navs[0]!.getAttribute("aria-label")).toBe("Main");
    await waitFor(() =>
      expect(within(navs[0]!).getAllByRole("link").map((l) => l.textContent)).toEqual(["Home", "Tracker", "Calendar", "Analytics", "Authorization", "Settings"]),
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
    await waitFor(() => expect(within(nav).getAllByRole("link")).toHaveLength(6));
    const current = () => within(nav).getAllByRole("link").filter((l) => l.getAttribute("aria-current") === "page").map((l) => l.textContent);
    expect(current()).toEqual(["Home"]);
    cleanup();
    renderShell("/tracker");
    await waitFor(() => expect(within(screen.getByRole("navigation")).getAllByRole("link")).toHaveLength(6));
    expect(within(screen.getByRole("navigation")).getAllByRole("link").filter((l) => l.getAttribute("aria-current") === "page").map((l) => l.textContent)).toEqual(["Tracker"]);
  });

});

// --- Phone and tablet: a hamburger and a left drawer (no tab bar, no rail) ------

const hamburger = () => screen.queryByRole("button", { name: "Open menu" });
const navDrawer = () => document.querySelector<HTMLDialogElement>("dialog.nav-drawer");
const drawerOpen = () => navDrawer()?.open === true;
async function openMenu() {
  fireEvent.click(hamburger()!);
  await waitFor(() => expect(drawerOpen()).toBe(true));
  return navDrawer()!;
}
// A click on the dimmed area: on the dialog element, outside its box.
const clickOutside = (dialog: HTMLElement) => {
  fireEvent.pointerDown(dialog, { clientX: 5000, clientY: 5000 });
  fireEvent.click(dialog, { clientX: 5000, clientY: 5000 });
};

describe("phone and tablet navigation: hamburger and left drawer", () => {
  it("a 44px hamburger at phone and tablet widths, none on desktop; no tab bar and no rail anywhere", () => {
    for (const width of [375, 699, 700, 768, 1024, 1100]) {
      emulateWidth(width);
      renderShell("/tracker");
      const button = hamburger();
      expect(button, String(width)).not.toBeNull();
      expect(button!.classList.contains("nav-hamburger")).toBe(true);
      expect(shell().className).not.toContain("app-shell--rail");
      expect(document.querySelector(".sidebar")).toBeNull();
      cleanup();
    }
    emulateWidth(1280);
    renderShell("/tracker");
    expect(hamburger()).toBeNull();
    expect(document.querySelector(".sidebar")).not.toBeNull();
  });

  it("aria-expanded and aria-controls on the hamburger", async () => {
    emulateWidth(390);
    renderShell("/tracker");
    const button = hamburger()!;
    expect(button.getAttribute("aria-expanded")).toBe("false");
    const drawer = await openMenu();
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById(button.getAttribute("aria-controls")!)).toBe(drawer);
  });

  it("the drawer: Dogear and Close menu, the pages in the sidebar's order, the current one marked, then the email and Sign out", async () => {
    emulateWidth(390);
    renderShell("/calendar");
    const drawer = await openMenu();
    expect(within(drawer).getByRole("heading", { name: "Dogear" })).toBeTruthy();
    expect(within(drawer).getByRole("button", { name: "Close menu" })).toBeTruthy();
    const nav = within(drawer).getByRole("navigation", { name: "Main" });
    await waitFor(() => expect(within(nav).getAllByRole("link").map((l) => l.textContent)).toEqual(["Home", "Tracker", "Calendar", "Analytics", "Authorization", "Settings"]));
    expect(within(nav).getAllByRole("link").filter((l) => l.getAttribute("aria-current") === "page").map((l) => l.textContent)).toEqual(["Calendar"]);
    const footer = drawer.querySelector(".nav-drawer-footer")!;
    expect(footer.textContent).toContain("test@example.com");
    expect(within(footer as HTMLElement).getByRole("button", { name: "Sign out" })).toBeTruthy();
  });

  it("no Authorization item while the module is hidden", async () => {
    mocked.getMe.mockImplementation(async () => ({ id: "u", email: "test@example.com", profile: { name: null, school: null, targetRoles: [], authorizationEnabled: false, createdAt: "2026-12-01T00:00:00.000Z" } }));
    emulateWidth(390);
    renderShell("/tracker");
    const drawer = await openMenu();
    await waitFor(() => expect(within(drawer).getAllByRole("link").map((l) => l.textContent)).toEqual(["Home", "Tracker", "Calendar", "Analytics", "Settings"]));
  });

  it("focus starts inside the drawer and returns to the hamburger on close", async () => {
    emulateWidth(390);
    renderShell("/tracker");
    hamburger()!.focus();
    const drawer = await openMenu();
    expect(drawer.contains(document.activeElement)).toBe(true);
    fireEvent.click(within(drawer).getByRole("button", { name: "Close menu" }));
    await waitFor(() => expect(drawerOpen()).toBe(false));
    expect(document.activeElement).toBe(hamburger());
  });

  it("closes on the close chevron, Escape, a click outside and choosing a page, never asking to discard anything", async () => {
    emulateWidth(390);
    renderShell("/tracker");
    let drawer = await openMenu();
    fireEvent.click(within(drawer).getByRole("button", { name: "Close menu" }));
    await waitFor(() => expect(drawerOpen()).toBe(false));

    drawer = await openMenu();
    act(() => {
      fireEvent(drawer, new Event("cancel", { cancelable: true }));
    });
    await waitFor(() => expect(drawerOpen()).toBe(false));

    drawer = await openMenu();
    act(() => clickOutside(drawer));
    await waitFor(() => expect(drawerOpen()).toBe(false));

    drawer = await openMenu();
    fireEvent.click(within(drawer).getByRole("link", { name: "Calendar" }));
    await waitFor(() => expect(drawerOpen()).toBe(false));
    expect(await screen.findByRole("heading", { level: 1, name: "Calendar page" })).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Discard your changes?" })).toBeNull();
  });

  it("Sign out in the drawer signs out", async () => {
    emulateWidth(768);
    renderShell("/tracker");
    const drawer = await openMenu();
    fireEvent.click(within(drawer).getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(signOut).toHaveBeenCalledTimes(1));
  });

  it("growing to desktop width closes the drawer", async () => {
    // A matchMedia that can change: listeners are told when the width moves.
    let width = 768;
    const listeners = new Set<() => void>();
    vi.stubGlobal("matchMedia", (query: string) => {
      const min = /min-width:\s*(\d+)px/.exec(query);
      const max = /max-width:\s*(\d+)px/.exec(query);
      return {
        get matches() {
          return (!min || width >= Number(min[1])) && (!max || width <= Number(max[1]));
        },
        media: query,
        addEventListener: (_: string, fn: () => void) => listeners.add(fn),
        removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
      };
    });
    renderShell("/tracker");
    await openMenu();
    width = 1280;
    act(() => listeners.forEach((fn) => fn()));
    await waitFor(() => expect(drawerOpen()).toBe(false));
    expect(hamburger()).toBeNull();
  });

  it("no inline style attributes, closed or open", async () => {
    emulateWidth(390);
    renderShell("/tracker");
    expect(document.querySelectorAll("[style]")).toHaveLength(0);
    await openMenu();
    expect(document.querySelectorAll("[style]")).toHaveLength(0);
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
  it("Settings has no Sign out at phone width (the drawer has it); its Account section is only Delete my account", async () => {
    emulateWidth(390);
    renderShell("/settings");
    await screen.findByRole("switch", { name: "Show Authorization" });
    expect(within(screen.getByRole("region", { name: "Account" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["Delete my account"]);
    expect(within(document.querySelector(".app-main")!).queryByRole("button", { name: /Sign out/ })).toBeNull();
  });

  it("Sign out is reachable in the drawer at phone and tablet widths", async () => {
    for (const width of [390, 900]) {
      emulateWidth(width);
      renderShell("/settings");
      const drawer = await openMenu();
      fireEvent.click(within(drawer).getByRole("button", { name: "Sign out" }));
      cleanup();
    }
    await waitFor(() => expect(signOut).toHaveBeenCalledTimes(2));
  });

  it("the desktop sidebar keeps its Sign out", () => {
    emulateWidth(1440);
    renderShell("/tracker");
    fireEvent.click(within(document.querySelector(".sidebar-footer")!).getByRole("button", { name: "Sign out" }));
    expect(signOut).toHaveBeenCalledTimes(1);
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

  it("the tab bar is gone: no --tabbar-height and no padding or offsets kept only for it", () => {
    expect(css).not.toContain("--tabbar-height");
    expect(css).not.toMatch(/tab bar/i);
  });

  it("the hamburger is 44px and respects the safe area; drawer rows are at least 44px", () => {
    expect(rule(".nav-hamburger")).toMatch(/width:\s*44px/);
    expect(rule(".nav-hamburger")).toMatch(/height:\s*44px/);
    expect(rule(".nav-topbar")).toMatch(/env\(safe-area-inset-(top|left)\)/);
    expect(rule(".nav-drawer-link")).toMatch(/min-height:\s*(4[4-9]|[5-9]\d)px/);
  });

  it("the drawer is about 218px, never wider than 80% of the screen, from the left, without sliding under reduced motion", () => {
    const drawer = rule(".dialog.nav-drawer");
    expect(drawer).toMatch(/width:\s*min\(218px,\s*80vw\)/);
    expect(drawer).toMatch(/margin:\s*0\s+auto\s+0\s+0/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\.dialog\.nav-drawer[^{]*\{[^}]*animation:\s*none/);
  });

  it("no styles are left for the removed Settings Sign out", () => {
    expect(css).not.toContain(".settings-account");
    expect(css).not.toContain(".settings-signout");
  });

  it("rail: one set of rules, for the collapsed desktop sidebar only", () => {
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

describe("skip link, main and page titles", () => {
  it("the first tab stop is a 'Skip to content' link to <main id=main>, which takes focus", async () => {
    renderShell("/tracker");
    const links = [...document.querySelectorAll<HTMLElement>("a, button")];
    expect(links[0]!.textContent).toBe("Skip to content");
    expect(links[0]!.getAttribute("href")).toBe("#main");
    const main = document.querySelector("main#main") as HTMLElement;
    expect(main).not.toBeNull();
    expect(main.getAttribute("tabindex")).toBe("-1");
    expect(main.contains(screen.getByRole("heading", { level: 1 }))).toBe(true);
    fireEvent.click(links[0]!);
    expect(document.activeElement).toBe(main);
  });

  it("the navigation is outside <main>", () => {
    renderShell("/tracker");
    expect(document.querySelector("main#main")!.contains(document.querySelector("nav"))).toBe(false);
  });

  it("the page title follows the route", async () => {
    renderShell("/calendar");
    await waitFor(() => expect(document.title).toBe("Calendar · Dogear"));
    cleanup();
    renderShell("/settings");
    await waitFor(() => expect(document.title).toBe("Settings · Dogear"));
  });
});
