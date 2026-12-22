// Where a dropdown panel opens so it stays fully on screen: from the button's
// left edge ("start"), else its right edge ("end"), else across the screen
// from the left margin ("fill"). A class on the panel applies it (strict
// CSP: no inline positions).
export const MENU_EDGE = 8; // px kept clear of the window's edges

export type MenuAlign = "start" | "end" | "fill";

export function menuAlign(trigger: { left: number; right: number }, panelWidth: number, viewportWidth: number): MenuAlign {
  if (trigger.left + panelWidth <= viewportWidth - MENU_EDGE) return "start";
  if (trigger.right - panelWidth >= MENU_EDGE) return "end";
  return "fill";
}
