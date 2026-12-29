// @vitest-environment happy-dom
// "Add a job": the work authorization fit questions (shown only while the
// Authorization module is shown; Unknown by default, so they can be skipped)
// and the closing date.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("../../lib/api", async () => ({
  api: { getMe: vi.fn(), createApplication: vi.fn() },
  ApiRequestError: (await vi.importActual<typeof import("../../lib/api-client")>("../../lib/api-client")).ApiRequestError,
}));

import { api } from "../../lib/api";
import { AddJobDialog } from "./AddJobDialog";

const mocked = api as unknown as { getMe: ReturnType<typeof vi.fn>; createApplication: ReturnType<typeof vi.fn> };

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

async function renderForm(authorizationEnabled = true) {
  mocked.getMe.mockResolvedValue({ id: "u", email: null, profile: { name: null, targetRoles: [], authorizationEnabled, createdAt: "2026-12-01T00:00:00.000Z" } });
  mocked.createApplication.mockImplementation(async (input: object) => ({ id: "new", ...input }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AddJobDialog open onClose={() => {}} />
    </QueryClientProvider>,
  );
  const dialog = await screen.findByRole("dialog", { name: "Add a job" });
  await waitFor(() => expect(mocked.getMe).toHaveBeenCalled());
  fireEvent.change(within(dialog).getByLabelText(/^Company/), { target: { value: "Contoso" } });
  fireEvent.change(within(dialog).getByLabelText(/^Role/), { target: { value: "Data Analyst" } });
  return dialog;
}
const submit = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole("button", { name: "Add job" }));
const sent = () => mocked.createApplication.mock.calls[0]![0] as Record<string, unknown>;

describe("Add a job: errors tied to their fields", () => {
  it("an empty Company is marked invalid and described by its error", async () => {
    mocked.getMe.mockResolvedValue({ id: "u", email: null, profile: { name: null, targetRoles: [], authorizationEnabled: true, createdAt: "2026-12-01T00:00:00.000Z" } });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AddJobDialog open onClose={() => {}} />
      </QueryClientProvider>,
    );
    const dialog = await screen.findByRole("dialog", { name: "Add a job" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add job" }));
    const company = within(dialog).getByLabelText(/^Company/);
    await waitFor(() => expect(company.getAttribute("aria-invalid")).toBe("true"));
    expect(describedText(company)).toBe("Required.");
    expect((company as HTMLInputElement).labels?.[0]?.textContent).toBe("Company");
    // Help ("Today or earlier") describes the status date and is not in its name.
    const day = within(dialog).getByLabelText(/^Saved on/);
    expect(describedText(day)).toBe("Today or earlier");
    expect((day as HTMLInputElement).labels?.[0]?.textContent).toBe("Saved on");
  });
});

describe("Add a job: work authorization fit", () => {
  it("asks both questions as Yes / No / Unknown chips, Unknown chosen, with no helper line and no notes field", async () => {
    const dialog = await renderForm();
    const section = await within(dialog).findByRole("group", { name: "Work authorization fit" });
    for (const name of ["Open to OPT or STEM OPT?", "Visa sponsorship?"]) {
      const radios = within(within(section).getByRole("group", { name })).getAllByRole("radio") as HTMLInputElement[];
      expect(radios.map((r) => r.labels?.[0]?.textContent)).toEqual(["Yes", "No", "Unknown"]);
      expect(radios.find((r) => r.checked)?.labels?.[0]?.textContent).toBe("Unknown");
      expect(radios.every((r) => r.closest("label")?.classList.contains("choice-chip"))).toBe(true);
    }
    // No helper line under the heading: the question labels say enough.
    expect(within(dialog).queryByText(/From the posting or the recruiter/)).toBeNull();
    expect(section.querySelector(".field-help")).toBeNull();
    expect(within(dialog).queryByLabelText(/Fit notes/)).toBeNull();
  });

  it("skipped questions and an empty closing date are not sent", async () => {
    const dialog = await renderForm();
    await within(dialog).findByRole("group", { name: "Work authorization fit" });
    submit(dialog);
    await waitFor(() => expect(mocked.createApplication).toHaveBeenCalled());
    expect(sent()).not.toHaveProperty("optFit");
    expect(sent()).not.toHaveProperty("sponsorship");
    expect(sent()).not.toHaveProperty("closesOn");
    expect(sent()).not.toHaveProperty("workAuthNote");
  });

  it("sends only what was chosen, and the closing date as a calendar day", async () => {
    const dialog = await renderForm();
    const section = await within(dialog).findByRole("group", { name: "Work authorization fit" });
    fireEvent.click(within(within(section).getByRole("group", { name: "Open to OPT or STEM OPT?" })).getByRole("radio", { name: "Yes" }));
    const closing = within(dialog).getByLabelText(/^Closing date/) as HTMLInputElement;
    expect(closing.type).toBe("date");
    fireEvent.change(closing, { target: { value: "2026-12-31" } });
    submit(dialog);
    await waitFor(() => expect(mocked.createApplication).toHaveBeenCalled());
    expect(sent()).toMatchObject({ company: "Contoso", optFit: "yes", closesOn: "2026-12-31" });
    expect(sent()).not.toHaveProperty("sponsorship");
  });

  it("choosing Unknown again after Yes sends nothing for it", async () => {
    const dialog = await renderForm();
    const group = within(await within(dialog).findByRole("group", { name: "Visa sponsorship?" }));
    fireEvent.click(group.getByRole("radio", { name: "No" }));
    fireEvent.click(group.getByRole("radio", { name: "Unknown" }));
    submit(dialog);
    await waitFor(() => expect(mocked.createApplication).toHaveBeenCalled());
    expect(sent()).not.toHaveProperty("sponsorship");
  });

  it("is hidden while the Authorization module is hidden; the closing date stays", async () => {
    const dialog = await renderForm(false);
    expect(within(dialog).queryByRole("group", { name: "Work authorization fit" })).toBeNull();
    expect(within(dialog).queryByText("Open to OPT or STEM OPT?")).toBeNull();
    fireEvent.change(within(dialog).getByLabelText(/^Closing date/), { target: { value: "2027-01-03" } });
    submit(dialog);
    await waitFor(() => expect(mocked.createApplication).toHaveBeenCalled());
    expect(sent()).toMatchObject({ closesOn: "2027-01-03" });
    expect(sent()).not.toHaveProperty("optFit");
  });

  it("has no inline style attributes", async () => {
    const dialog = await renderForm();
    await within(dialog).findByRole("group", { name: "Work authorization fit" });
    expect(dialog.querySelectorAll("[style]").length).toBe(0);
  });
});

const describedText = (el: Element) =>
  (el.getAttribute("aria-describedby") ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent?.trim() ?? `(missing #${id})`)
    .join(" | ");

// Fix round 1: Source pre-filled from a pasted job board link, while Source is
// still empty; the user can change it, and a choice by hand is never replaced.
describe("Source from the job link", () => {
  const source = (dialog: HTMLElement) => within(dialog).getByLabelText(/^Source/) as HTMLSelectElement;
  const link = (dialog: HTMLElement, value: string) => fireEvent.change(within(dialog).getByLabelText(/^Job link/), { target: { value } });

  it("a LinkedIn link fills Cold apply; it is sent", async () => {
    const dialog = await renderForm();
    link(dialog, "https://www.linkedin.com/jobs/view/123/");
    expect(source(dialog).value).toBe("cold_apply");
    submit(dialog);
    await waitFor(() => expect(mocked.createApplication).toHaveBeenCalled());
    expect(sent().source).toBe("cold_apply");
  });

  it("an unknown site leaves it empty, and a look-alike host does not count", async () => {
    const dialog = await renderForm();
    link(dialog, "https://careers.acme.com/jobs/1");
    expect(source(dialog).value).toBe("");
    link(dialog, "https://indeed.com.evil.com/viewjob?jk=1");
    expect(source(dialog).value).toBe("");
  });

  it("a Source picked by hand is never replaced", async () => {
    const dialog = await renderForm();
    fireEvent.change(source(dialog), { target: { value: "referral" } });
    link(dialog, "https://www.indeed.com/viewjob?jk=1");
    expect(source(dialog).value).toBe("referral");
  });

  it("the user can change a filled-in Source; a filled-in one follows the link while it is untouched", async () => {
    const dialog = await renderForm();
    link(dialog, "https://www.indeed.com/viewjob?jk=1");
    expect(source(dialog).value).toBe("cold_apply");
    link(dialog, "https://careers.acme.com/jobs/1");
    expect(source(dialog).value).toBe("");
    link(dialog, "https://www.indeed.com/viewjob?jk=1");
    fireEvent.change(source(dialog), { target: { value: "recruiter" } });
    link(dialog, "https://www.linkedin.com/jobs/view/9/");
    expect(source(dialog).value).toBe("recruiter");
  });
});
