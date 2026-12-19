// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { createRef } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { ResultsCount } from "./ResultsCount";

afterEach(cleanup);

describe("ResultsCount (live region)", () => {
  it("is a polite live region that shows the count even without filters", () => {
    render(<ResultsCount shown={12} total={12} />);
    const region = screen.getByRole("status");
    expect(region.getAttribute("aria-live")).toBe("polite");
    expect(region.textContent).toBe("Showing 12 of 12 jobs");
  });

  it("stays mounted but empty when there are no jobs", () => {
    render(<ResultsCount shown={0} total={0} />);
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("says how many jobs show, and updates in the same element", () => {
    const { rerender } = render(<ResultsCount shown={4} total={12} />);
    const region = screen.getByRole("status");
    expect(region.textContent).toBe("Showing 4 of 12 jobs");

    // A job leaves the filter: same node, new text (so it is announced).
    rerender(<ResultsCount shown={3} total={12} />);
    expect(screen.getByRole("status")).toBe(region);
    expect(region.textContent).toBe("Showing 3 of 12 jobs");
  });

  it("uses the singular for one job", () => {
    render(<ResultsCount shown={1} total={1} />);
    expect(screen.getByRole("status").textContent).toBe("Showing 1 of 1 job");
  });

  it("can receive focus from the page (when the focused row leaves the list)", () => {
    const ref = createRef<HTMLParagraphElement>();
    render(<ResultsCount ref={ref} shown={3} total={12} />);
    ref.current!.focus();
    expect(document.activeElement).toBe(ref.current);
  });
});
