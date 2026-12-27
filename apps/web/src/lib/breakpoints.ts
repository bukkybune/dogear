import { useEffect, useState } from "react";

// The app's three layout sizes, defined once (global.css repeats them in a
// comment at the top: CSS media queries cannot read variables).
//   phone:   under 700px  (hamburger and navigation drawer)
//   tablet:  700 to 1100px (hamburger and navigation drawer)
//   desktop: over 1100px  (sidebar, can collapse to the rail)
export const PHONE_MAX = 699;
export const TABLET_MAX = 1100;

export const PHONE_QUERY = `(max-width: ${PHONE_MAX}px)`;
export const TABLET_QUERY = `(min-width: ${PHONE_MAX + 1}px) and (max-width: ${TABLET_MAX}px)`;
export const DESKTOP_QUERY = `(min-width: ${TABLET_MAX + 1}px)`;

export type LayoutSize = "phone" | "tablet" | "desktop";

function currentSize(): LayoutSize {
  const match = (query: string) => window.matchMedia?.(query).matches ?? false;
  if (match(PHONE_QUERY)) return "phone";
  if (match(TABLET_QUERY)) return "tablet";
  return "desktop"; // also when matchMedia is missing
}

// The current layout size, updated as the window crosses a breakpoint.
export function useLayoutSize(): LayoutSize {
  const [size, setSize] = useState(currentSize);
  useEffect(() => {
    const queries = [PHONE_QUERY, TABLET_QUERY, DESKTOP_QUERY].map((q) => window.matchMedia?.(q)).filter(Boolean) as MediaQueryList[];
    const update = () => setSize(currentSize());
    for (const q of queries) q.addEventListener("change", update);
    return () => {
      for (const q of queries) q.removeEventListener("change", update);
    };
  }, []);
  return size;
}
