// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router";
import type { AuthorizationPeriodWithJobs, AuthorizationResponse, AuthorizationSetup, MeResponse } from "@dogear/shared";
import { queryKeys } from "../lib/query";

vi.mock("../lib/api", async () => ({
  api: { getMe: vi.fn(), updateMe: vi.fn(), getAuthorization: vi.fn(), deleteAllAuthorization: vi.fn() },
  ApiRequestError: (await vi.importActual<typeof import("../lib/api-client")>("../lib/api-client")).ApiRequestError,
}));

import { api } from "../lib/api";
import { ToastProvider } from "../lib/toast";
import { SettingsPage } from "./SettingsPage";

const mocked = api as unknown as Record<"getMe" | "updateMe" | "getAuthorization" | "deleteAllAuthorization", ReturnType<typeof vi.fn>>;

const period = (id: string, jobs: number): AuthorizationPeriodWithJobs => ({
  id,
  type: "opt",
  startDate: "2026-10-01",
  endDate: "2027-09-30",
  note: null,
  priorUnemploymentDays: null,
  employer: null,
  workSchedule: null,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  jobs: Array.from({ length: jobs }, (_, i) => ({
    id: `${id}-job-${i}`,
    employer: "Globex",
    jobTitle: null,
    startDate: "2026-11-17",
    endDate: null,
    hoursPerWeek: 40,
    paid: true,
    relatedToField: true,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  })),
});

let me: MeResponse;
let authorization: AuthorizationResponse;

beforeEach(() => {
  me = { id: "u", email: "test@example.com", profile: { name: null, school: null, targetRoles: [], authorizationEnabled: true, createdAt: "2026-12-01T00:00:00.000Z" } };
  authorization = { enabled: true, setup: null, periods: [] };
  for (const fn of Object.values(mocked)) fn.mockReset();
  mocked.getMe.mockImplementation(async () => structuredClone(me));
  mocked.getAuthorization.mockImplementation(async () => structuredClone(authorization));
  mocked.updateMe.mockImplementation(async (input: { authorizationEnabled?: boolean; name?: string | null; school?: string | null }) => {
    if (input.authorizationEnabled !== undefined) {
      me.profile!.authorizationEnabled = input.authorizationEnabled;
      authorization.enabled = input.authorizationEnabled;
    }
    if (input.name !== undefined) me.profile!.name = input.name;
    if (input.school !== undefined) me.profile!.school = input.school;
    return structuredClone(me);
  });
  mocked.deleteAllAuthorization.mockImplementation(async () => {
    authorization.periods = [];
  });
});
afterEach(cleanup);

function renderSettings(queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  const router = createMemoryRouter([{ path: "/settings", element: <ToastProvider><SettingsPage /></ToastProvider> }], {
    initialEntries: ["/settings"],
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe("Settings: Your name", () => {
  it("saves a trimmed name; empty clears it; the field help is plain", async () => {
    renderSettings();
    const input = (await screen.findByLabelText(/^Your name/)) as HTMLInputElement;
    expect(input.value).toBe("");
    expect(screen.queryByText("Message templates sign off with it.")).toBeNull(); // copy sweep
    fireEvent.change(input, { target: { value: "  Sam Rivera " } });
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    await waitFor(() => expect(mocked.updateMe).toHaveBeenLastCalledWith({ name: "Sam Rivera" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    fireEvent.change(input, { target: { value: "  " } });
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    await waitFor(() => expect(mocked.updateMe).toHaveBeenLastCalledWith({ name: null }));
  });

  it("shows a saved name and refuses one over 80 characters", async () => {
    me.profile!.name = "Sam";
    renderSettings();
    const input = (await screen.findByLabelText(/^Your name/)) as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe("Sam"));
    fireEvent.change(input, { target: { value: "x".repeat(81) } });
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    expect(await screen.findByText("At most 80 characters.")).toBeTruthy();
    expect(mocked.updateMe).not.toHaveBeenCalled();
  });
});

describe("Settings: Show Authorization", () => {
  it("is a labelled switch that turns the module off and on", async () => {
    renderSettings();
    const toggle = await screen.findByRole("switch", { name: "Show Authorization" });
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("true"));
    expect(toggle.textContent).toBe("On");

    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("false"));
    expect(toggle.textContent).toBe("Off");
    expect(mocked.updateMe).toHaveBeenLastCalledWith({ authorizationEnabled: false });

    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("true"));
    expect(mocked.updateMe).toHaveBeenLastCalledWith({ authorizationEnabled: true });
  });

  it("goes back if saving fails, and says so", async () => {
    mocked.updateMe.mockRejectedValue(new Error("Network error."));
    renderSettings();
    const toggle = await screen.findByRole("switch", { name: "Show Authorization" });
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("true"));
    fireEvent.click(toggle);
    expect(await screen.findByText("Could not save that. Network error.")).toBeTruthy();
    expect(toggle.getAttribute("aria-checked")).toBe("true");
  });
});

describe("Settings: delete all authorization data", () => {
  it("is disabled when nothing is saved", async () => {
    renderSettings();
    expect(await screen.findByText("You have no work authorization data saved.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Delete all authorization data" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("says what it removes, deletes, and confirms", async () => {
    authorization = { enabled: true, setup: null, periods: [period("a", 2), period("b", 0)] };
    renderSettings();
    const button = await screen.findByRole("button", { name: "Delete all authorization data" });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
    const dialog = screen.getByRole("dialog", { name: "Delete all work authorization data?" });
    expect(dialog.textContent).toContain("This removes 2 periods and 2 jobs from Dogear. It cannot be undone.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete all" }));
    expect(await screen.findByText("All work authorization data was deleted.")).toBeTruthy();
    expect(mocked.deleteAllAuthorization).toHaveBeenCalledOnce();
    expect(await screen.findByText("You have no work authorization data saved.")).toBeTruthy();
  });
});

describe("bug 3: the delete button counts every kind of authorization data, and is never stale", () => {
  const studentAnswers: AuthorizationSetup = {
    situation: "student",
    programEndDate: "2027-05-15",
    requestedStartDate: null,
    skippedAt: null,
    updatedAt: "2026-12-20T12:00:00.000Z",
  };
  const button = () => screen.getByRole("button", { name: "Delete all authorization data" }) as HTMLButtonElement;

  it("(a) is enabled when only survey answers are saved, and says it removes them", async () => {
    authorization = { enabled: true, setup: studentAnswers, periods: [] };
    renderSettings();
    await waitFor(() => expect(button().disabled).toBe(false));
    expect(screen.queryByText("You have no work authorization data saved.")).toBeNull();
    fireEvent.click(button());
    const dialog = screen.getByRole("dialog", { name: "Delete all work authorization data?" });
    expect(dialog.textContent).toContain("This removes your setup answers from Dogear. It cannot be undone.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete all" }));
    await waitFor(() => expect(mocked.deleteAllAuthorization).toHaveBeenCalledOnce());
  });

  it("(b) shows data added elsewhere even when the cache is still 'fresh' (app settings: 30 s)", async () => {
    // The app's real query settings, with an old "nothing saved" answer cached.
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    queryClient.setQueryData(queryKeys.authorization, { enabled: true, setup: null, periods: [] });
    authorization = { enabled: true, setup: null, periods: [period("added-elsewhere", 0)] };
    renderSettings(queryClient);
    await waitFor(() => expect(button().disabled).toBe(false));
  });

  it("follows changes made elsewhere in the app without a reload", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    renderSettings(queryClient);
    await waitFor(() => expect(screen.getByText("You have no work authorization data saved.")).toBeTruthy());
    // A mutation on the Authorization page invalidates the shared query.
    authorization = { enabled: true, setup: studentAnswers, periods: [] };
    await queryClient.invalidateQueries({ queryKey: queryKeys.authorization });
    await waitFor(() => expect(button().disabled).toBe(false));
  });
});

describe("deleteAllSummary", () => {
  it("names what will go", async () => {
    const { deleteAllSummary } = await import("../lib/authorization-view");
    expect(deleteAllSummary(1, 0, false)).toBe("1 period and 0 jobs");
    expect(deleteAllSummary(2, 3, true)).toBe("2 periods, 3 jobs and your setup answers");
    expect(deleteAllSummary(0, 0, true)).toBe("your setup answers");
  });
});

// ===== Responsive slice 5: Settings by width and the small controls =====
import { readFileSync } from "node:fs";
const css = readFileSync(`${process.cwd()}/src/styles/global.css`, "utf8");
const cssRule = (selector: string, within = css) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(?:^|[\\s,}])${escaped}\\s*(?:,[^{}]*)?\\{([^}]*)\\}`, "gm");
  return [...within.matchAll(re)].map((m) => m[1]).join("\n");
};
const inQuery = (query: string) => {
  const parts: string[] = [];
  for (let start = css.indexOf(`@media ${query} {`); start >= 0; start = css.indexOf(`@media ${query} {`, start + 1)) {
    let depth = 0;
    for (let i = css.indexOf("{", start); i < css.length; i++) {
      if (css[i] === "{") depth++;
      if (css[i] === "}" && --depth === 0) {
        parts.push(css.slice(start, i + 1));
        break;
      }
    }
  }
  return parts.join("\n");
};
const PHONE = "(max-width: 699px)";

describe("Settings by width (slice 5)", () => {
  it("Modules: the label and the switch share a line, the helper runs full width under them (phone)", async () => {
    renderSettings();
    const toggle = await screen.findByRole("switch", { name: "Show Authorization" });
    const row = toggle.closest(".settings-row")!;
    expect(row.className).toContain("settings-row--switch");
    expect(row.querySelector(".settings-label")!.textContent).toBe("Show Authorization");
    expect(row.querySelector(".settings-help")!.textContent).toBe(
      "Hiding it keeps your data.",
    );
    const phone = inQuery(PHONE);
    expect(cssRule(".settings-row--switch", phone)).toMatch(/grid-template-areas:\s*"label switch"\s*"help help"/);
    expect(cssRule(".settings-row--switch > div", phone)).toMatch(/display:\s*contents/);
  });

  it("Work authorization data: on a phone the delete button sits under the text, full width, 48px, one line", async () => {
    authorization.periods = [period("p1", 1)];
    renderSettings();
    const del = await screen.findByRole("button", { name: "Delete all authorization data" });
    expect(del.closest(".settings-row")!.className).toContain("settings-row--action");
    const phone = inQuery(PHONE);
    expect(cssRule(".settings-row--action", phone)).toMatch(/flex-direction:\s*column/);
    const button = cssRule(".settings-row--action .button-danger", phone);
    expect(button).toMatch(/width:\s*100%/);
    expect(button).toMatch(/min-height:\s*48px/);
  });

  it("the delete button never wraps or shrinks (tablet and desktop rows)", () => {
    const rule = cssRule(".settings-row .button-danger");
    expect(rule).toMatch(/white-space:\s*nowrap/);
    expect(rule).toMatch(/flex:\s*none/);
  });

  it("has no Sign out (the navigation drawer and the sidebar have it); Account holds only Delete my account", async () => {
    renderSettings();
    await screen.findByRole("switch", { name: "Show Authorization" });
    const account = screen.getByRole("region", { name: "Account" });
    expect(within(account).getAllByRole("button").map((b) => b.textContent)).toEqual(["Delete my account"]);
    expect(screen.queryByRole("button", { name: /Sign out/ })).toBeNull();
  });
});

describe("small controls are at least 44px (slice 5)", () => {
  it("the On/Off switch is 44px tall (Settings, Has a time)", () => {
    expect(cssRule(".switch")).toMatch(/height:\s*44px/);
  });

  it("checkbox rows are 44px tap targets (survey ticks, Add/Edit job boxes)", () => {
    expect(cssRule(".setup-tick")).toMatch(/min-height:\s*44px/);
    expect(cssRule(".auth-check")).toMatch(/min-height:\s*44px/);
  });

  it("dialog and inline confirm buttons are at least 44px; the timeline entry form uses the normal buttons", () => {
    expect(cssRule(".button-small")).toMatch(/min-height:\s*44px/);
    expect(cssRule(".form-actions .button-primary")).toMatch(/min-height:\s*44px/);
    const timeline = readFileSync(`${process.cwd()}/src/pages/tracker/Timeline.tsx`, "utf8");
    const form = timeline.slice(timeline.indexOf('className="form-grid timeline-edit"'));
    expect(form.slice(0, form.indexOf("</form>"))).not.toContain("button-small");
  });

  it("the 560px form rule stays, marked as an intentional exception", () => {
    const at = css.indexOf("@media (max-width: 560px) {\n  .form-grid {");
    expect(at).toBeGreaterThan(0);
    expect(css.slice(Math.max(0, at - 400), at)).toMatch(/intentional exception/i);
  });
});

// Fix round 1: "School" (optional, up to 100 characters) for Find people's
// school search. Empty clears it.
describe("Settings: School", () => {
  it("saves a trimmed school; empty clears it", async () => {
    renderSettings();
    const input = (await screen.findByLabelText(/^School/)) as HTMLInputElement;
    expect(input.value).toBe("");
    fireEvent.change(input, { target: { value: "  State University " } });
    fireEvent.click(screen.getByRole("button", { name: "Save school" }));
    await waitFor(() => expect(mocked.updateMe).toHaveBeenLastCalledWith({ school: "State University" }));
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Save school" }));
    await waitFor(() => expect(mocked.updateMe).toHaveBeenLastCalledWith({ school: null }));
  });

  it("shows a saved school and refuses one over 100 characters", async () => {
    me.profile!.school = "State University";
    renderSettings();
    const input = (await screen.findByLabelText(/^School/)) as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe("State University"));
    fireEvent.change(input, { target: { value: "x".repeat(101) } });
    fireEvent.click(screen.getByRole("button", { name: "Save school" }));
    expect(await screen.findByText("At most 100 characters.")).toBeTruthy();
    expect(mocked.updateMe).not.toHaveBeenCalled();
  });
});
