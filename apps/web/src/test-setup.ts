// Runs before every web test file. The test DOM answers media queries for a
// 1024px window, which is the tablet layout (lib/breakpoints.ts); tests are
// written against the desktop layout unless they say otherwise, so the
// default here is a 1440px window. A test that needs another width stubs
// matchMedia itself (vi.stubGlobal); vi.unstubAllGlobals() comes back here.
if (typeof window !== "undefined") {
  const width = 1440;
  window.matchMedia = ((query: string) => {
    const min = /min-width:\s*(\d+)px/.exec(query);
    const max = /max-width:\s*(\d+)px/.exec(query);
    const matches = (!min || width >= Number(min[1])) && (!max || width <= Number(max[1]));
    return {
      matches,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    } as MediaQueryList;
  }) as typeof window.matchMedia;
}
