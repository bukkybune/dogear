// @vitest-environment happy-dom
// The public pages: "/" (the landing page when signed out, Home when signed
// in), /privacy and /accessibility. They make no API calls, link to the right
// places, and their previews work with a mouse, a finger and the keyboard.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";

const auth = vi.hoisted(() => ({ state: { status: "signed_out" } as Record<string, unknown> }));
vi.mock("../../auth/AuthProvider", () => ({ useAuth: () => auth.state }));
// Any API call would show up on these spies.
const apiCalls = vi.hoisted(() => [] as string[]);
vi.mock("../../lib/api", () => ({
  api: new Proxy({}, { get: (_t, name) => (...args: unknown[]) => (apiCalls.push(String(name)), Promise.resolve(args)) }),
  ApiRequestError: class extends Error {},
}));
vi.mock("../../lib/supabase", () => ({ supabase: { auth: {} }, initialUrl: new URL("http://localhost/") }));
// The signed-in app is not what is tested here: stand-ins mark where it renders.
vi.mock("../../layout/AppShell", () => ({ AppShell: () => <div data-testid="app-shell"><Outlet /></div> }));
vi.mock("../HomePage", () => ({ HomePage: () => <h1>Home stand-in</h1> }));

import { routes } from "../../App";

let fetchSpy: ReturnType<typeof vi.fn>;
beforeEach(() => {
  auth.state = { status: "signed_out" };
  apiCalls.length = 0;
  fetchSpy = vi.fn(() => Promise.reject(new Error("no network in these tests")));
  vi.stubGlobal("fetch", fetchSpy);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return router;
}
const noApi = () => {
  expect(apiCalls).toEqual([]);
  expect(fetchSpy).not.toHaveBeenCalled();
};
const noStyle = () => expect(document.querySelectorAll("[style]")).toHaveLength(0);

describe("routing for /", () => {
  it("signed out: the landing page, with no API call", async () => {
    renderAt("/");
    expect(await screen.findByRole("heading", { level: 1, name: "More interviews." })).toBeTruthy();
    expect(screen.queryByTestId("app-shell")).toBeNull();
    expect(document.title).toBe("Dogear: your job search in one calm place");
    expect(document.querySelector('meta[name="description"]')?.getAttribute("content")).toBe(
      "Dogear keeps your job applications, interviews, contacts and work authorization in one calm place.",
    );
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe("https://dogearapp.app/");
    noApi();
  });

  it("signed in: Home in the app shell, as before", async () => {
    auth.state = { status: "signed_in", session: { user: { email: "t@example.com" } } };
    renderAt("/");
    expect(await screen.findByRole("heading", { name: "Home stand-in" })).toBeTruthy();
    expect(screen.getByTestId("app-shell")).toBeTruthy();
    expect(screen.queryByText("More interviews.")).toBeNull();
  });

  it("an unknown address signed out ends on the landing page", async () => {
    const router = renderAt("/nope");
    expect(await screen.findByRole("heading", { level: 1, name: "More interviews." })).toBeTruthy();
    expect(router.state.location.pathname).toBe("/");
  });
});

describe("the landing page", () => {
  it("Log in goes to /login, every Get started to /signup; footer links and the contact address", async () => {
    renderAt("/");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.getByRole("link", { name: "Log in" }).getAttribute("href")).toBe("/login");
    const starts = screen.getAllByRole("link", { name: "Get started" });
    expect(starts).toHaveLength(3);
    for (const link of starts) expect(link.getAttribute("href")).toBe("/signup");
    const footer = screen.getByRole("contentinfo");
    expect(within(footer).getByRole("link", { name: "Privacy" }).getAttribute("href")).toBe("/privacy");
    expect(within(footer).getByRole("link", { name: "Accessibility" }).getAttribute("href")).toBe("/accessibility");
    expect(within(footer).getByRole("link", { name: "hello@dogearapp.app" }).getAttribute("href")).toBe("mailto:hello@dogearapp.app");
    noStyle();
  });

  it("has the mockup's sections and copy, the DSO line, and no claims or instructions", async () => {
    renderAt("/");
    await screen.findByRole("heading", { level: 1 });
    const text = document.body.textContent ?? "";
    for (const heading of [
      "Keep your OPT clock next to your job search.",
      "Every interview and follow-up, on one calendar.",
      "Know who to message, and when to follow up.",
      "See what is working.",
      "Start keeping track.",
    ])
      expect(screen.getByRole("heading", { name: heading })).toBeTruthy();
    expect(text).toContain("Less chaos,");
    expect(text).toContain("Estimate. Confirm with your DSO.");
    expect(text).not.toMatch(/deadline|free|testimonial|users/i);
    // No visible "try it" text: the board's instruction is for screen readers only.
    expect(screen.getByText(/Press Enter or Space on a card/).className).toContain("visually-hidden");
    expect(text).not.toMatch(/try it|drag me/i);
  });

  it("the board: Enter or Space moves a card to the next column (wrapping), counts update, the move is announced", async () => {
    const user = userEvent.setup();
    renderAt("/");
    const board = await screen.findByRole("group", { name: "Sample job board" });
    const column = (name: RegExp) => within(board).getByRole("region", { name });
    expect(column(/^Applied, 2 cards/)).toBeTruthy();
    const analyst = within(board).getByRole("button", { name: /^Product Analyst\s*,\s*Contoso\s*,\s*in Applied$/ });
    analyst.focus();
    await user.keyboard("{Enter}");
    expect(column(/^Applied, 1 card$/)).toBeTruthy();
    expect(within(column(/^Interview, 2 cards/)).getByRole("button", { name: /Product Analyst/ })).toBeTruthy();
    expect(within(board).getByRole("status").textContent).toBe("Product Analyst moved to Interview. Interview has 2 cards.");
    // The moved card keeps focus in its new column, so the next press moves it on.
    expect(document.activeElement?.textContent).toContain("Product Analyst");
    await user.keyboard("{Enter}");
    expect(within(column(/^Offer, 2 cards/)).getByRole("button", { name: /Product Analyst/ })).toBeTruthy();
    // Offer wraps back to Applied.
    within(board).getByRole("button", { name: /^Data Engineer/ }).focus();
    await user.keyboard(" ");
    expect(within(column(/^Applied, 2 cards/)).getByRole("button", { name: /Data Engineer/ })).toBeTruthy();
    expect(within(board).getByRole("status").textContent).toBe("Data Engineer moved to Applied. Applied has 2 cards.");
    expect(document.activeElement?.textContent).toContain("Data Engineer");
    noStyle();
  });

  it("the board: a pointer drag (mouse or touch) drops a card on the column under the pointer", async () => {
    renderAt("/");
    const board = await screen.findByRole("group", { name: "Sample job board" });
    const offer = board.querySelector('[data-landing-column="offer"]') as HTMLElement;
    const intern = within(board).getByRole("button", { name: /^Backend Intern/ });
    document.elementFromPoint = vi.fn(() => offer);
    act(() => {
      fireEvent.pointerDown(intern, { button: 0, pointerId: 1, clientX: 10, clientY: 10, pointerType: "touch" });
      fireEvent.pointerMove(intern, { pointerId: 1, clientX: 200, clientY: 40, pointerType: "touch" });
    });
    // While dragging: the card lifts and the target column lights up.
    expect(intern.className).toContain("landing-card--lifted");
    expect(offer.className).toContain("landing-column--target");
    act(() => {
      fireEvent.pointerUp(intern, { pointerId: 1, clientX: 200, clientY: 40, pointerType: "touch" });
      fireEvent.click(intern); // the click a browser fires after a drag is skipped
    });
    expect(within(offer).getByRole("button", { name: /Backend Intern/ })).toBeTruthy();
    expect(within(board).getByRole("region", { name: /^Offer, 2 cards/ })).toBeTruthy();
    noStyle();
  });

  it("one card is shown lifted and tilted, as if mid-drag", async () => {
    renderAt("/");
    const board = await screen.findByRole("group", { name: "Sample job board" });
    expect(within(board).getByRole("button", { name: /^Software Engineer/ }).className).toContain("landing-card--lifted");
  });

  it("the work authorization switch, the Done toggles, Add to Outreach and the bars work with the keyboard", async () => {
    const user = userEvent.setup();
    renderAt("/");
    await screen.findByRole("heading", { level: 1 });
    const between = screen.getByRole("button", { name: "Between jobs" });
    const working = screen.getByRole("button", { name: "Working" });
    expect(between.getAttribute("aria-pressed")).toBe("true");
    expect(document.body.textContent).toContain("Unemployment days used 34 of 90");
    working.focus();
    await user.keyboard("{Enter}");
    expect(working.getAttribute("aria-pressed")).toBe("true");
    expect(document.body.textContent).toContain("Permit ends Jun 14, 2027 167 days left");

    const done = screen.getByRole("button", { name: "Done Interview, Northwind Labs" });
    done.focus();
    await user.keyboard(" ");
    expect(done.getAttribute("aria-pressed")).toBe("true");
    expect(done.closest("li")!.className).toContain("landing-list-row--done");

    const add = screen.getByRole("button", { name: "Add to Outreach Maya Chen" });
    add.focus();
    await user.keyboard("{Enter}");
    expect(add.getAttribute("aria-pressed")).toBe("true");
    expect(add.textContent).toContain("Added");

    const readout = screen.getByText("Applied: 24 applications");
    expect(readout.getAttribute("aria-live")).toBe("polite");
    const screenBar = screen.getByRole("button", { name: /^Screen\s*,\s*11$/ });
    for (let i = 0; i < 40 && document.activeElement !== screenBar; i++) await user.tab();
    expect(document.activeElement).toBe(screenBar);
    expect(readout.textContent).toBe("Screen: 11 applications");
    fireEvent.mouseEnter(screen.getByRole("button", { name: /^Offer\s*,\s*2$/ }));
    expect(readout.textContent).toBe("Offer: 2 applications");
    noStyle();
    noApi();
  });
});

describe("/privacy and /accessibility", () => {
  it.each([
    ["/privacy", "Privacy policy", "Privacy policy · Dogear", "December 30, 2026"],
    ["/accessibility", "Accessibility statement", "Accessibility statement · Dogear", "December 29, 2026"],
  ])("%s renders signed out (and signed in), with the date, the contact link and no API call", async (path, heading, title, updated) => {
    for (const state of [{ status: "signed_out" }, { status: "signed_in", session: { user: {} } }]) {
      auth.state = state;
      renderAt(path);
      const h1 = await screen.findByRole("heading", { level: 1, name: heading });
      expect(h1.nextElementSibling?.textContent).toBe(`Last updated: ${updated}`);
      for (const link of screen.getAllByRole("link", { name: "hello@dogearapp.app" })) {
        expect(link.getAttribute("href")).toBe("mailto:hello@dogearapp.app");
      }
      expect(document.title).toBe(title);
      expect(document.querySelector('meta[name="description"]')?.getAttribute("content")?.length).toBeGreaterThan(20);
      expect(document.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(`https://dogearapp.app${path}`);
      expect(document.querySelector('meta[property="og:title"]')?.getAttribute("content")).toBe(title);
      expect(screen.queryByTestId("app-shell")).toBeNull();
      noStyle();
      cleanup();
    }
    noApi();
  });

  const sectionTitles = (main: HTMLElement) =>
    [...main.querySelectorAll(".public-doc-body > section:not(.public-glance) > h2")].map((h) => h.textContent);

  it("privacy has the glance box and the 14 numbered sections in order", async () => {
    renderAt("/privacy");
    const main = await screen.findByRole("main");
    const glance = within(main).getByRole("region", { name: "At a glance" });
    expect(within(glance).getAllByRole("listitem")).toHaveLength(5);
    expect(sectionTitles(main)).toEqual([
      "1. Who we are",
      "2. Information we collect",
      "3. How we use it",
      "4. Who we share it with",
      "5. Find people",
      "6. The Chrome extension",
      "7. Cookies and browser storage",
      "8. How long we keep data, and deleting your account",
      "9. Security and who can access data",
      "10. Server logs",
      "11. Your choices",
      "12. Children",
      "13. Changes to this policy",
      "14. Contact",
    ]);
  });

  it("privacy says what is shared and logged, and makes no claims it cannot back up", async () => {
    renderAt("/privacy");
    const text = (await screen.findByRole("main")).textContent ?? "";
    expect(text).not.toMatch(/GDPR|CCPA|certif|compliant|100%|free|deadline|salary|by using|you agree|encrypt|backup|export/i);
    for (const phrase of [
      "Supabase",
      "Exa",
      "Delete my account",
      "We don't sell your data or use it for advertising.",
      "These application logs contain no IP addresses",
      "keep their own operational logs under their own policies",
      "Resend sends account emails",
      "Mail to this address is delivered to us through a mail forwarding service (Cloudflare).",
      "Dogear's use of information received from Chrome extension APIs adheres to the Chrome Web Store User Data Policy, including the Limited Use requirements.",
      "The job description and the rest of the page never leave the page.",
      "Dogear sets no cookies.",
      "The person who runs Dogear can technically access the database. They don't browse people's data, and use it only to run and fix the app.",
    ])
      expect(text).toContain(phrase);
    expect(within(screen.getByRole("main")).getByRole("link", { name: "Settings" }).getAttribute("href")).toBe("/settings");
  });

  it("privacy names exactly the providers Dogear uses, each in the sharing list", async () => {
    renderAt("/privacy");
    const section = (await screen.findByRole("heading", { level: 2, name: /Who we share it with/ })).closest("section")!;
    const named = [...section.querySelectorAll("li > strong")].map((s) => s.textContent);
    expect(named).toEqual(["Supabase", "Cloudflare", "Render", "Resend", "Exa", "Google"]);
    const text = screen.getByRole("main").textContent ?? "";
    // No other provider, and no sentence that Supabase sends the emails or that "our server" logs no IP addresses at all.
    expect(text).not.toMatch(/Vercel|Netlify|Heroku|AWS|Amazon|Mailgun|SendGrid|Postmark|Fly\.io|Railway|analytics provider/);
    expect(text).not.toMatch(/Supabase[^.]*sends account emails|It logs no IP addresses/);
  });

  it("accessibility has its 6 sections, aims for WCAG 2.2 AA, and claims no full conformance", async () => {
    renderAt("/accessibility");
    const main = await screen.findByRole("main");
    expect(sectionTitles(main)).toEqual([
      "1. Our commitment",
      "2. What we do",
      "3. What we're working on",
      "4. Known issues",
      "5. Technical details",
      "6. Feedback and contact",
    ]);
    const text = main.textContent ?? "";
    expect(text).toContain("WCAG) 2.2 at Level AA");
    expect(text).toContain("VoiceOver");
    expect(text).toContain("We aim to reply within 5 business days.");
    expect(text).toContain("We check every page with automated accessibility tools and keyboard tests.");
    expect(text).not.toContain("as we build them");
    expect(text).not.toMatch(/fully|conforms|not tested|untested|sorry|unfortunately|deadline/i);
  });

  it.each(["/privacy", "/accessibility"])("%s: the contents links point at real section ids", async (path) => {
    renderAt(path);
    const toc = await screen.findByRole("navigation", { name: "On this page" });
    const links = within(toc).getAllByRole("link");
    const headings = [...document.querySelectorAll(".public-doc-body > section:not(.public-glance) > h2")];
    expect(links.map((a) => a.textContent)).toEqual(headings.map((h) => h.textContent));
    for (const link of links) {
      const id = link.getAttribute("href")!.replace(/^#/, "");
      const target = document.getElementById(id);
      expect(target?.tagName, id).toBe("H2");
      expect(target!.closest("section")!.getAttribute("aria-labelledby")).toBe(id);
    }
    expect(new Set(links.map((a) => a.getAttribute("href"))).size).toBe(links.length);
  });

  it.each(["/", "/privacy", "/accessibility"])("%s: one h1 and heading levels never skip", async (path) => {
    renderAt(path);
    await screen.findByRole("heading", { level: 1 });
    const levels = [...document.querySelectorAll("h1, h2, h3, h4, h5, h6")]
      .filter((h) => h.getAttribute("aria-hidden") !== "true")
      .map((h) => Number(h.tagName[1]));
    expect(levels.filter((l) => l === 1)).toHaveLength(1);
    expect(levels[0]).toBe(1);
    levels.forEach((level, i) => {
      if (i > 0) expect(level - levels[i - 1]!, `heading ${i}`).toBeLessThanOrEqual(1);
    });
  });

  it.each(["/", "/privacy", "/accessibility"])("%s: the skip link is the first tab stop and moves focus to the page", async (path) => {
    const user = userEvent.setup();
    renderAt(path);
    await screen.findByRole("heading", { level: 1 });
    await user.tab();
    const skip = screen.getByRole("link", { name: "Skip to content" });
    expect(document.activeElement).toBe(skip);
    expect(skip.getAttribute("href")).toBe("#main");
    await user.keyboard("{Enter}");
    expect(document.activeElement).toBe(screen.getByRole("main"));
    expect(screen.getByRole("main").id).toBe("main");
  });
});

describe("the auth screens link to the public pages", () => {
  it.each(["/login", "/signup"])("%s has small Privacy and Accessibility links", async (path) => {
    renderAt(path);
    const legal = (await screen.findByRole("link", { name: "Privacy" })).closest("p")!;
    expect(legal.className).toBe("auth-legal");
    expect(within(legal).getByRole("link", { name: "Accessibility" }).getAttribute("href")).toBe("/accessibility");
  });
});

describe("source checks", () => {
  const files = ["pages/public/LandingPage.tsx", "pages/public/PrivacyPage.tsx", "pages/public/AccessibilityPage.tsx", "pages/public/PublicChrome.tsx", "lib/landing.ts"].map(
    (f) => [f, readFileSync(`${process.cwd()}/src/${f}`, "utf8")] as const,
  );
  it.each(files)("%s has no inline style attribute and never says deadline", (_f, source) => {
    expect(source).not.toMatch(/\bstyle=|\.style\.|setAttribute\(\s*["']style/);
    expect(source).not.toMatch(/deadline/i);
  });

  it("the closing band is the soft clay of the preview, with no dark blocks on the landing page", () => {
    const css = readFileSync(`${process.cwd()}/src/styles/global.css`, "utf8");
    const landing = css.slice(css.indexOf("/* --- Public pages: landing"));
    const rule = (selector: string) => landing.slice(landing.indexOf(`\n${selector} {`), landing.indexOf("}", landing.indexOf(`\n${selector} {`)));
    expect(rule(".landing-closing")).toContain("background: var(--landing-preview)");
    expect(rule(".landing-closing h2")).toContain("color: var(--landing-ink)");
    expect(rule(".landing-closing::after")).toContain("var(--page) 50%, var(--landing-fold) 50%");
    // The only dark fill left is the pressed switch pill (a small control, like the app's Board | Table toggle).
    const darkRules = [...landing.matchAll(/\n([^\n{}]+) \{[^}]*background(?:-color)?:\s*(?:#2b2118|var\(--landing-ink\)|var\(--landing-band\))/gi)].map((m) => m[1]);
    expect(darkRules).toEqual(['.landing-switch-option[aria-pressed="true"]']);
  });

  it("reduced motion: the landing styles animate nothing, and transitions only when motion is allowed", () => {
    const css = readFileSync(`${process.cwd()}/src/styles/global.css`, "utf8");
    const landing = css.slice(css.indexOf("/* --- Public pages: landing"));
    expect(landing).not.toMatch(/animation|@keyframes/);
    const outsideNoPreference = landing.replace(/@media \(prefers-reduced-motion: no-preference\) \{[\s\S]*?\n\}/g, "");
    expect(outsideNoPreference).not.toMatch(/transition/);
  });
});
