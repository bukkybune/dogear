// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { CLICK_GUARD_MS, createClickGuard, dragStartsFrom } from "./drag-guards";

function card() {
  document.body.innerHTML = `
    <article class="board-card">
      <a href="/tracker/1">Backend engineer</a>
      <p class="company">Acme</p>
      <span class="tag">Cold apply · 6d</span>
      <select aria-label="Status"><option value="applied">Applied</option></select>
    </article>`;
  return document.querySelector("article")!;
}

describe("dragStartsFrom", () => {
  it("never starts a drag from the card's status select or its options", () => {
    const el = card();
    expect(dragStartsFrom(el.querySelector("select"))).toBe(false);
    expect(dragStartsFrom(el.querySelector("option"))).toBe(false);
  });

  it("never starts a drag from the role link", () => {
    expect(dragStartsFrom(card().querySelector("a"))).toBe(false);
  });

  it("starts from the rest of the card", () => {
    const el = card();
    expect(dragStartsFrom(el)).toBe(true);
    expect(dragStartsFrom(el.querySelector(".company"))).toBe(true);
    expect(dragStartsFrom(el.querySelector(".tag"))).toBe(true);
  });
});

describe("click guard after a drag", () => {
  it("blocks the click that follows a drop, then lets clicks through", () => {
    let t = 1000;
    const guard = createClickGuard(() => t);
    expect(guard.shouldBlockClick()).toBe(false);

    guard.dragEnded();
    t += 10;
    expect(guard.shouldBlockClick()).toBe(true); // the release click: the drawer does not open

    t += CLICK_GUARD_MS;
    expect(guard.shouldBlockClick()).toBe(false); // a deliberate click later works
  });
});
