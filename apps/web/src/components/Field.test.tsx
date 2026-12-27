// @vitest-environment happy-dom
// Field: the label names the control; help, warnings and errors sit OUTSIDE
// the label (so they are not part of the control's name) and are tied to it
// with aria-describedby; an error also sets aria-invalid.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { Field } from "./Field";

afterEach(cleanup);

const describedText = (el: Element) =>
  (el.getAttribute("aria-describedby") ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? `(missing #${id})`)
    .join(" | ");

describe("Field", () => {
  it("the label names the control; the hint stays in the label; help is described, not named", () => {
    render(
      <Field label="Company" hint="Optional" help="The name on the posting.">
        <input />
      </Field>,
    );
    const input = screen.getByRole("textbox");
    expect((input as HTMLInputElement).labels?.[0]?.textContent).toBe("Company · Optional");
    expect(screen.getByLabelText("Company · Optional")).toBe(input);
    expect(describedText(input)).toBe("The name on the posting.");
    expect((input as HTMLInputElement).labels?.[0]?.contains(screen.getByText("The name on the posting."))).toBe(false);
    expect(input.getAttribute("aria-invalid")).toBeNull();
  });

  it("an error: aria-invalid, described by the error, and the error is not part of the name", () => {
    render(
      <Field label="Company" error="Required." help="Ignored while there is an error.">
        <input />
      </Field>,
    );
    const input = screen.getByRole("textbox");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(describedText(input)).toBe("Required.");
    expect((input as HTMLInputElement).labels?.[0]?.textContent).toBe("Company");
  });

  it("a warning is described too", () => {
    render(
      <Field label="End date" warning="Check your EAD card.">
        <input type="date" />
      </Field>,
    );
    const input = document.querySelector("input")!;
    expect(describedText(input)).toBe("Check your EAD card.");
  });

  it("keeps a control's own id and its own aria-describedby", () => {
    render(
      <>
        <span id="extra">Extra.</span>
        <Field label="Title" help="Help.">
          <input id="title-input" aria-describedby="extra" />
        </Field>
      </>,
    );
    const input = document.getElementById("title-input")!;
    expect((input as HTMLInputElement).labels?.[0]?.textContent).toBe("Title");
    expect(describedText(input)).toBe("Extra. | Help.");
  });

  it("selects and text areas work the same way", () => {
    render(
      <>
        <Field label="Source" error="Pick one.">
          <select>
            <option>One</option>
          </select>
        </Field>
        <Field label="Notes" help="Up to 5000 characters.">
          <textarea />
        </Field>
      </>,
    );
    expect(screen.getByRole("combobox").getAttribute("aria-invalid")).toBe("true");
    expect(describedText(screen.getByRole("combobox"))).toBe("Pick one.");
    expect(describedText(screen.getByRole("textbox"))).toBe("Up to 5000 characters.");
  });

  it("anything else (several controls): a named group, described the same way", () => {
    render(
      <Field label="When" error="Enter a date.">
        <div>
          <input type="date" />
          <input type="time" />
        </div>
      </Field>,
    );
    const group = screen.getByRole("group", { name: "When" });
    expect(group.getAttribute("aria-invalid")).toBe("true");
    expect(describedText(group)).toBe("Enter a date.");
  });
});
