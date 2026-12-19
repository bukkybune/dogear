// Decide whether free text (an interview's "link or location") may be shown
// as a clickable link. Only absolute http(s) URLs qualify. new URL() lowercases
// the scheme, so "HTTPS://…" is allowed and "JavaScript:…" is caught. Anything
// else (an address, "zoom.us/j/1" without a scheme, mailto:, data:) is text.
export function safeHttpUrl(text: string): string | null {
  try {
    const url = new URL(text.trim());
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null; // not an absolute URL
  }
}
