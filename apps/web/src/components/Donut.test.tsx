// @vitest-environment happy-dom
// A donut: one ring of slices (zero slices left out, 2px gaps), the total in
// the middle, a legend in words with counts, and an aria-label listing every
// value. Empty: a dashed ring, "0 jobs", the legend without counts.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { Donut } from "./Donut";

afterEach(cleanup);

const segments = (yes: number, no: number, unknown: number) => [
  { key: "yes", label: "Yes", value: yes },
  { key: "no", label: "No", value: no },
  { key: "unknown", label: "Unknown", value: unknown },
];
const text = (el: Element | null) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("Donut", () => {
  it("an image whose aria-label lists every value and the total", () => {
    render(<Donut title="Open to OPT" segments={segments(8, 2, 8)} />);
    expect(screen.getByRole("img").getAttribute("aria-label")).toBe("Open to OPT: Yes 8 (44%), No 2 (11%), Unknown 8 (44%). 18 jobs.");
  });

  it("the total in the middle, and a legend in words with counts", () => {
    render(<Donut title="Open to OPT" segments={segments(8, 2, 8)} />);
    expect(text(document.querySelector(".donut-center"))).toBe("18 jobs");
    expect([...document.querySelectorAll(".donut-legend li")].map(text)).toEqual(["Yes · 8 44%", "No · 2 11%", "Unknown · 8 44%"]);
    // The percent is muted text after the count.
    expect([...document.querySelectorAll(".donut-legend .donut-percent")].map(text)).toEqual(["44%", "11%", "44%"]);
  });

  it("zero slices are left out of the ring", () => {
    render(<Donut title="Sponsorship" segments={segments(1, 0, 5)} />);
    expect([...document.querySelectorAll(".donut-slice")].map((s) => s.getAttribute("data-key"))).toEqual(["yes", "unknown"]);
    expect(text(document.querySelector(".donut-center"))).toBe("6 jobs");
  });

  it("one job reads '1 job'", () => {
    render(<Donut title="Sponsorship" segments={segments(0, 0, 1)} />);
    expect(text(document.querySelector(".donut-center"))).toBe("1 job");
  });

  it("empty: a dashed ring, '0 jobs', no slices, the legend without counts", () => {
    render(<Donut title="Sponsorship" segments={segments(0, 0, 0)} />);
    expect(document.querySelector(".donut-empty")).not.toBeNull();
    expect(document.querySelectorAll(".donut-slice")).toHaveLength(0);
    expect(text(document.querySelector(".donut-center"))).toBe("0 jobs");
    expect([...document.querySelectorAll(".donut-legend li")].map(text)).toEqual(["Yes", "No", "Unknown"]);
    expect(screen.getByRole("img").getAttribute("aria-label")).toBe("Sponsorship: Yes 0, No 0, Unknown 0. 0 jobs.");
  });

  it("has no inline style attributes", () => {
    render(<Donut title="A" segments={segments(3, 2, 1)} />);
    render(<Donut title="B" segments={segments(0, 0, 0)} />);
    expect(document.querySelectorAll("[style]")).toHaveLength(0);
  });
});

it("zero slices stay out of the ring but keep their legend line with 0%", () => {
  render(<Donut title="Sponsorship" segments={segments(1, 0, 5)} />);
  expect([...document.querySelectorAll(".donut-legend li")].map(text)).toEqual(["Yes · 1 17%", "No · 0 0%", "Unknown · 5 83%"]);
  expect(screen.getByRole("img").getAttribute("aria-label")).toBe("Sponsorship: Yes 1 (17%), No 0 (0%), Unknown 5 (83%). 6 jobs.");
});

it("the empty ring shows no percents anywhere", () => {
  render(<Donut title="Sponsorship" segments={segments(0, 0, 0)} />);
  expect(document.querySelectorAll(".donut-percent")).toHaveLength(0);
  expect(screen.getByRole("img").getAttribute("aria-label")).not.toContain("%");
});
