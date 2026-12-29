// @vitest-environment happy-dom
// The drawer's "Work authorization fit" (the user's own answers about a job,
// shown only while the Authorization module is shown) and the job's
// closing date, next to the follow-up date.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router";
import type { ApplicationWithTimeline } from "@dogear/shared";

vi.mock("../../auth/AuthProvider", () => ({
  useAuth: () => ({ status: "signed_in", session: { user: { email: "test@example.com" } } }),
}));
vi.mock("../../lib/api", async () => ({
  api: { getApplication: vi.fn(), getMe: vi.fn(), updateApplication: vi.fn() },
  ApiRequestError: (await vi.importActual<typeof import("../../lib/api-client")>("../../lib/api-client")).ApiRequestError,
}));

import { api } from "../../lib/api";
import { PendingDeleteProvider } from "../../lib/pending-delete";
import { ToastProvider } from "../../lib/toast";
import { ApplicationDrawer } from "./ApplicationDrawer";

const mocked = api as unknown as {
  getApplication: ReturnType<typeof vi.fn>;
  getMe: ReturnType<typeof vi.fn>;
  updateApplication: ReturnType<typeof vi.fn>;
};

const base: ApplicationWithTimeline = {
  id: "job1",
  company: "Acme",
  roleTitle: "Data Analyst",
  jobUrl: null,
  source: null,
  currentStatus: "saved",
  closedReason: null,
  nextFollowUpOn: null,
  closesOn: null,
  optFit: "unknown",
  sponsorship: "unknown",
  workAuthNote: null,
  linkedinCompanyUrl: null,
  notes: null,
  createdAt: "2026-12-20T10:00:00.000Z",
  updatedAt: "2026-12-20T10:00:00.000Z",
  timeline: [{ id: "e1", status: "saved", occurredAt: "2026-12-20T10:00:00.000Z", note: null, via: "manual", closedReason: null, createdAt: "2026-12-20T10:00:00.000Z" }],
  interviews: [],
  people: [],
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderDrawer(job: Partial<ApplicationWithTimeline> = {}, authorizationEnabled = true) {
  const full = { ...base, ...job };
  mocked.getApplication.mockResolvedValue(structuredClone(full));
  mocked.getMe.mockResolvedValue({ id: "u", email: null, profile: { name: null, targetRoles: [], authorizationEnabled, createdAt: "2026-12-01T00:00:00.000Z" } });
  mocked.updateApplication.mockImplementation(async (_id: string, input: object) => ({ ...full, ...input }));
  const router = createMemoryRouter(
    [
      { path: "/tracker", element: <p>Tracker list</p> },
      {
        path: "/tracker/:id",
        element: (
          <ToastProvider>
            <PendingDeleteProvider>
              <ApplicationDrawer />
            </PendingDeleteProvider>
          </ToastProvider>
        ),
      },
    ],
    { initialEntries: ["/tracker/job1"] },
  );
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const details = () => screen.getByRole("region", { name: "Details" });
const dd = (term: string) => {
  const dt = [...details().querySelectorAll("dt")].find((d) => d.textContent === term);
  if (!dt) throw new Error(`no ${term}`);
  return dt.nextElementSibling!.textContent;
};
async function openEdit() {
  await screen.findByRole("heading", { name: "Details" });
  fireEvent.click(within(details()).getByRole("button", { name: "Edit" }));
}

describe("Details: closing date", () => {
  it("shows the closing date after the follow-up date, or None", async () => {
    renderDrawer({ closesOn: "2026-12-31" });
    await screen.findByRole("heading", { name: "Details" });
    await waitFor(() => expect(dd("Closing date")).toContain("Dec 31"));
    const terms = [...details().querySelectorAll("dt")].map((d) => d.textContent);
    expect(terms.indexOf("Closing date")).toBe(terms.indexOf("Follow up on") + 1);
    cleanup();
    renderDrawer();
    await screen.findByRole("heading", { name: "Details" });
    expect(dd("Closing date")).toBe("None");
  });

  it("edit: an optional date field right after Follow up on; saving sends only the closing date", async () => {
    renderDrawer();
    await openEdit();
    const labels = [...details().querySelectorAll(".field-label")].map((l) => l.textContent ?? "");
    const at = labels.findIndex((l) => l.startsWith("Closing date"));
    expect(labels[at]).toContain("Optional");
    expect(labels[at - 1]).toMatch(/^Follow up on/);
    const input = within(details()).getByLabelText(/Closing date/) as HTMLInputElement;
    expect(input.type).toBe("date");
    fireEvent.change(input, { target: { value: "2026-12-31" } });
    fireEvent.click(within(details()).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocked.updateApplication).toHaveBeenCalledWith("job1", { closesOn: "2026-12-31" }));
  });

  it("emptying it sends null", async () => {
    renderDrawer({ closesOn: "2026-12-31" });
    await openEdit();
    fireEvent.change(within(details()).getByLabelText(/Closing date/), { target: { value: "" } });
    fireEvent.click(within(details()).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocked.updateApplication).toHaveBeenCalledWith("job1", { closesOn: null }));
  });
});

describe("Details: work authorization fit", () => {
  it("shows the answers as the user's own, and Unknown plainly", async () => {
    renderDrawer({ optFit: "yes", sponsorship: "unknown", workAuthNote: "Recruiter said OPT is fine" });
    await screen.findByRole("heading", { name: "Details" });
    expect(await within(details()).findByText("Work authorization fit")).toBeTruthy();
    expect(dd("Open to OPT or STEM OPT?")).toBe("Yes (your answer)");
    expect(dd("Visa sponsorship?")).toBe("Unknown");
    expect(dd("Fit notes")).toBe("Recruiter said OPT is fine");
    expect(details().textContent).not.toMatch(/From the posting or the recruiter/);
    cleanup();
    renderDrawer({ sponsorship: "no" });
    await screen.findByRole("heading", { name: "Details" });
    await within(details()).findByText("Work authorization fit");
    expect(dd("Visa sponsorship?")).toBe("No (your answer)");
    expect(dd("Fit notes")).toBe("None");
  });

  it("edit: two Yes / No / Unknown groups starting on Unknown, a note, and no helper line", async () => {
    renderDrawer();
    await openEdit();
    const section = await within(details()).findByRole("group", { name: "Work authorization fit" });
    for (const name of ["Open to OPT or STEM OPT?", "Visa sponsorship?"]) {
      const group = within(section).getByRole("group", { name });
      const radios = within(group).getAllByRole("radio") as HTMLInputElement[];
      expect(radios.map((r) => r.labels?.[0]?.textContent)).toEqual(["Yes", "No", "Unknown"]);
      expect(radios.find((r) => r.checked)?.labels?.[0]?.textContent).toBe("Unknown");
      // Each choice is a 44px chip (the whole label is the target).
      expect(radios.every((r) => r.closest("label")?.classList.contains("choice-chip"))).toBe(true);
    }
    // No helper line under the heading: the question labels say enough.
    expect(within(details()).queryByText(/From the posting or the recruiter/)).toBeNull();
    expect(section.querySelector(".field-help")).toBeNull();
    const note = within(section).getByLabelText(/Fit notes/) as HTMLTextAreaElement;
    expect(note.maxLength).toBe(500);
  });

  it("saving sends only what changed", async () => {
    renderDrawer({ sponsorship: "no" });
    await openEdit();
    const section = await within(details()).findByRole("group", { name: "Work authorization fit" });
    fireEvent.click(within(within(section).getByRole("group", { name: "Open to OPT or STEM OPT?" })).getByRole("radio", { name: "Yes" }));
    fireEvent.change(within(section).getByLabelText(/Fit notes/), { target: { value: "  From the posting  " } });
    fireEvent.click(within(details()).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocked.updateApplication).toHaveBeenCalledWith("job1", { optFit: "yes", workAuthNote: "From the posting" }));
  });

  it("an edited answer counts as unsaved: closing asks first", async () => {
    renderDrawer();
    await openEdit();
    const section = await within(details()).findByRole("group", { name: "Work authorization fit" });
    fireEvent.click(within(within(section).getByRole("group", { name: "Visa sponsorship?" })).getByRole("radio", { name: "No" }));
    fireEvent.click(screen.getAllByRole("button", { name: /Close/ })[0]!);
    expect(await screen.findByRole("dialog", { name: "Discard your changes?" })).toBeTruthy();
  });

  it("is hidden while the Authorization module is hidden; saving other fields keeps the answers", async () => {
    renderDrawer({ optFit: "yes", workAuthNote: "Kept" }, false);
    await screen.findByRole("heading", { name: "Details" });
    await waitFor(() => expect(mocked.getMe).toHaveBeenCalled());
    expect(within(details()).queryByText("Work authorization fit")).toBeNull();
    expect(within(details()).queryByText("Open to OPT or STEM OPT?")).toBeNull();
    fireEvent.click(within(details()).getByRole("button", { name: "Edit" }));
    expect(within(details()).queryByRole("group", { name: "Work authorization fit" })).toBeNull();
    fireEvent.change(within(details()).getByLabelText(/^Company(?! LinkedIn)/), { target: { value: "Acme Labs" } });
    fireEvent.click(within(details()).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocked.updateApplication).toHaveBeenCalledWith("job1", { company: "Acme Labs" }));
  });

  it("never states anything about the company as fact", async () => {
    renderDrawer({ optFit: "yes", sponsorship: "yes" });
    await screen.findByRole("heading", { name: "Details" });
    await within(details()).findByText("Work authorization fit");
    expect(details().textContent).not.toMatch(/sponsors visas|accepts OPT|deadline/i);
  });
});

// Fix round 1 (Find people): the company's LinkedIn page, pasted in Edit.
describe("Details: company LinkedIn page", () => {
  it("shows it as a link (new tab) after the job link, or None", async () => {
    renderDrawer({ linkedinCompanyUrl: "https://www.linkedin.com/company/acme/" });
    await screen.findByRole("heading", { name: "Details" });
    const link = await within(details()).findByRole("link", { name: "linkedin.com/company/acme" });
    expect(link.getAttribute("href")).toBe("https://www.linkedin.com/company/acme/");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    const terms = [...details().querySelectorAll("dt")].map((d) => d.textContent);
    expect(terms.indexOf("Company LinkedIn page")).toBe(terms.indexOf("Job link") + 1);
    cleanup();
    renderDrawer();
    await screen.findByRole("heading", { name: "Details" });
    expect(dd("Company LinkedIn page")).toBe("None");
  });

  it("edit: a pasted company page is saved; anything else is refused with a plain message", async () => {
    renderDrawer();
    await openEdit();
    const input = within(details()).getByLabelText(/^Company LinkedIn page/) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "https://www.linkedin.com/in/someone/" } });
    fireEvent.click(within(details()).getByRole("button", { name: "Save" }));
    expect(await within(details()).findByText("Use the company's LinkedIn page, like https://www.linkedin.com/company/acme.")).toBeTruthy();
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(mocked.updateApplication).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: " https://linkedin.com/company/acme/jobs/ " } });
    fireEvent.click(within(details()).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocked.updateApplication).toHaveBeenCalledWith("job1", { linkedinCompanyUrl: "https://www.linkedin.com/company/acme/" }));
  });

  it("emptying it sends null", async () => {
    renderDrawer({ linkedinCompanyUrl: "https://www.linkedin.com/company/acme/" });
    await openEdit();
    fireEvent.change(within(details()).getByLabelText(/^Company LinkedIn page/), { target: { value: "" } });
    fireEvent.click(within(details()).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocked.updateApplication).toHaveBeenCalledWith("job1", { linkedinCompanyUrl: null }));
  });
});
