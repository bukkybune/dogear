import { usePageMeta } from "../../lib/page-title";
import { ContactLink, PublicFooter, PublicHeader } from "./PublicChrome";

// Only what has been checked (automated scans, keyboard passes, contrast
// measurements); known gaps are listed as they are. Update it with each audit.
export function AccessibilityPage() {
  usePageMeta("Accessibility · Dogear", "How Dogear works with a keyboard, screen readers and other settings, what is not done yet, and how to report a problem.");
  return (
    <div className="landing">
      <PublicHeader />
      <main id="main" className="public-page">
        <h1>Accessibility</h1>
        <p className="public-updated">Last updated: December 29, 2026</p>
        <p>Dogear aims to meet the Web Content Accessibility Guidelines (WCAG) 2.1 at Level AA, across the app and these pages.</p>

        <h2>What works today</h2>
        <ul>
          <li>Everything can be used with a keyboard, with a "Skip to content" link first on every page.</li>
          <li>A visible focus outline shows where you are.</li>
          <li>Buttons, links and form fields have labels for screen readers, and form errors are tied to their fields.</li>
          <li>Text and controls meet the WCAG AA contrast levels.</li>
          <li>With "Reduce motion" turned on in your system, nothing moves.</li>
          <li>The layout adapts from phone to desktop without sideways scrolling, and tap targets are at least 44 pixels.</li>
          <li>Automated checks (axe) find no problems on the pages we test.</li>
        </ul>

        <h2>Known limitations</h2>
        <ul>
          <li>Moving a job on the board by dragging has a keyboard alternative: the status button on each card.</li>
          <li>Dogear has not yet been tested from start to finish with a screen reader such as VoiceOver or NVDA.</li>
          <li>Charts are pictures with a text summary, not a table of every value.</li>
          <li>On the calendar's month view the small colored labels are pictures; the list for the selected day has every item.</li>
          <li>The Chrome extension's window has been checked as a web page, not yet inside Chrome itself.</li>
        </ul>

        <h2>Report a problem</h2>
        <p>
          Email <ContactLink /> with the page you were on and what went wrong.
        </p>
      </main>
      <PublicFooter />
    </div>
  );
}
