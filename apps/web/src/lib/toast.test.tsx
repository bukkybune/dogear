// @vitest-environment happy-dom
// The toast: 10 seconds; the timer pauses while the toast is hovered or has
// focus; a visible Dismiss button; it never takes focus when it appears.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TOAST_DURATION_MS, ToastProvider, useToast } from "./toast";

function Trigger({ onEnd }: { onEnd: (how: string) => void }) {
  const { showToast } = useToast();
  return (
    <button type="button" onClick={() => showToast({ message: "Deleted Analyst at Acme", actions: [{ label: "Undo", onClick: () => {} }], onEnd })}>
      Show
    </button>
  );
}
function renderToast() {
  const onEnd = vi.fn();
  render(
    <ToastProvider>
      <Trigger onEnd={onEnd} />
    </ToastProvider>,
  );
  const show = screen.getByRole("button", { name: "Show" });
  show.focus();
  fireEvent.click(show);
  return { onEnd, show, toast: () => document.querySelector(".toast") as HTMLElement | null };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("toast", () => {
  it("lasts 10 seconds", () => {
    expect(TOAST_DURATION_MS).toBe(10_000);
    const { onEnd, toast } = renderToast();
    act(() => vi.advanceTimersByTime(9_900));
    expect(toast()).not.toBeNull();
    act(() => vi.advanceTimersByTime(200));
    expect(toast()).toBeNull();
    expect(onEnd).toHaveBeenCalledWith("timeout");
  });

  it("does not take focus when it appears", () => {
    const { show } = renderToast();
    expect(document.activeElement).toBe(show);
  });

  it("pauses while hovered, and runs again (the time left) when the pointer leaves", () => {
    const { toast } = renderToast();
    act(() => vi.advanceTimersByTime(4_000));
    fireEvent.mouseEnter(toast()!);
    act(() => vi.advanceTimersByTime(60_000));
    expect(toast()).not.toBeNull();
    fireEvent.mouseLeave(toast()!);
    act(() => vi.advanceTimersByTime(5_900));
    expect(toast()).not.toBeNull();
    act(() => vi.advanceTimersByTime(200));
    expect(toast()).toBeNull();
  });

  it("pauses while something in it has focus", () => {
    const { toast } = renderToast();
    act(() => vi.advanceTimersByTime(8_000));
    fireEvent.focusIn(screen.getByRole("button", { name: "Undo" }));
    act(() => vi.advanceTimersByTime(60_000));
    expect(toast()).not.toBeNull();
    fireEvent.focusOut(screen.getByRole("button", { name: "Undo" }));
    act(() => vi.advanceTimersByTime(2_100));
    expect(toast()).toBeNull();
  });

  it("a visible Dismiss button closes it", () => {
    const { onEnd, toast } = renderToast();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(toast()).toBeNull();
    expect(onEnd).toHaveBeenCalledWith("dismissed");
  });
});
