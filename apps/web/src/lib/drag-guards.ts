// Rules that keep dragging and clicking apart on board cards.

// A drag never starts from a control on the card: pressing the status
// <select> (or a link or button) means "use that control", not "move the
// card". Dragging works from anywhere else on the card.
const CONTROLS = "select, option, input, textarea, button, a[href], [contenteditable='true']";

export function dragStartsFrom(target: Element | null): boolean {
  return !target?.closest(CONTROLS);
}

// After a drag ends, ignore the click that some browsers fire on release,
// so dropping a card never opens its drawer.
export const CLICK_GUARD_MS = 300;

export function createClickGuard(now: () => number = () => performance.now()) {
  let blockedUntil = 0;
  return {
    dragEnded() {
      blockedUntil = now() + CLICK_GUARD_MS;
    },
    shouldBlockClick() {
      return now() < blockedUntil;
    },
  };
}
