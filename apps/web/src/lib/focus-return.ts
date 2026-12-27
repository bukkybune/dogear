// Focus after the job drawer closes. The row, chip or card that opened it
// may be on a page that unmounted while the drawer was open (Home), so it is
// remembered by a key (its data-focus-key), not as an element. On close,
// focus goes back to the element with that key once the page has rendered;
// if there is none (opened from a URL, or after Delete job), to the page's
// h1 (tabindex -1).

let remembered: string | null = null;

export function rememberOpener(key: string) {
  remembered = key;
}

const MAX_FRAMES = 20;

export function returnFocusAfterClose({ toHeading = false }: { toHeading?: boolean } = {}) {
  const key = toHeading ? null : remembered;
  remembered = null;
  let frames = 0;
  const attempt = () => {
    const target = key ? document.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(key)}"]`) : null;
    if (target) return target.focus();
    // Without a key, or once the page has had time to render, the h1.
    if (!key || frames >= MAX_FRAMES) {
      const heading = document.querySelector<HTMLElement>("main h1, h1");
      if (heading) return heading.focus();
    }
    if (frames++ < MAX_FRAMES * 2) requestAnimationFrame(attempt);
  };
  requestAnimationFrame(attempt);
}
