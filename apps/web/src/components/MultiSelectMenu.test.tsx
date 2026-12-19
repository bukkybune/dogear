// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MultiSelectMenu } from "./MultiSelectMenu";

afterEach(cleanup);

const OPTIONS = [
  { value: "applied", label: "Applied" },
  { value: "screen", label: "Screen" },
  { value: "offer", label: "Offer" },
] as const;

// The menu with real state, plus things outside it to click and focus.
function Harness() {
  const [selected, setSelected] = useState<string[]>([]);
  return (
    <div>
      <MultiSelectMenu
        label="Status"
        options={OPTIONS}
        selected={selected}
        onToggle={(v) => setSelected((s) => (s.includes(v) ? s.filter((x) => x !== v) : [...s, v]))}
        onClear={() => setSelected([])}
      />
      <input aria-label="Search jobs" />
      <p>Plain text, not focusable</p>
      <output data-testid="selected">{selected.join(",")}</output>
    </div>
  );
}

function setup() {
  render(<Harness />);
  const details = document.querySelector("details")!;
  const trigger = document.querySelector("summary")!;
  const open = () => {
    details.open = true;
  };
  return { details, trigger, open };
}

describe("MultiSelectMenu", () => {
  it("Escape closes the menu and returns focus to the trigger", async () => {
    const { details, trigger, open } = setup();
    open();
    screen.getByLabelText("Screen").focus();

    await userEvent.keyboard("{Escape}");

    expect(details.open).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });

  it("an outside click on something not focusable closes it and returns focus to the trigger", async () => {
    const { details, trigger, open } = setup();
    open();
    screen.getByLabelText("Applied").focus();

    fireEvent.pointerDown(screen.getByText("Plain text, not focusable"));

    expect(details.open).toBe(false);
    // Focus moves after the browser's own mousedown handling (a 0 ms timer).
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("an outside click on something focusable closes it and leaves focus there", async () => {
    const { details, trigger, open } = setup();
    open();
    const search = screen.getByLabelText("Search jobs");

    fireEvent.pointerDown(search);
    search.focus();

    expect(details.open).toBe(false);
    await new Promise((r) => setTimeout(r, 10));
    expect(document.activeElement).toBe(search);
    expect(document.activeElement).not.toBe(trigger);
  });

  it("a click inside the menu does not close it", () => {
    const { details, open } = setup();
    open();
    fireEvent.pointerDown(screen.getByLabelText("Offer"));
    expect(details.open).toBe(true);
  });

  it("tabbing out of the open menu closes it", () => {
    const { details, open } = setup();
    open();
    const checkbox = screen.getByLabelText("Offer");
    fireEvent.focusOut(checkbox, { relatedTarget: screen.getByLabelText("Search jobs") });
    expect(details.open).toBe(false);
  });

  it("quick successive ticks both stay, and the trigger shows the count", async () => {
    const { trigger, open } = setup();
    open();
    // Both clicks before React has re-rendered in between.
    fireEvent.click(screen.getByLabelText("Applied"));
    fireEvent.click(screen.getByLabelText("Screen"));

    await waitFor(() => expect(screen.getByTestId("selected").textContent).toBe("applied,screen"));
    expect(trigger.textContent).toContain("· 2");
  });
});
