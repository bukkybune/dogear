import { usePageMeta } from "../../lib/page-title";
import { ContactLink } from "./PublicChrome";
import { PublicDocument, type DocSection } from "./PublicDocument";

// Only what has been checked (automated scans, keyboard checks, contrast
// measurements). Update it, and its date, with each review.

export const ACCESSIBILITY_UPDATED = "December 29, 2026";

const sections: DocSection[] = [
  {
    id: "our-commitment",
    title: "Our commitment",
    body: (
      <p>
        We want Dogear to be usable by everyone, including people who use a keyboard, a screen reader, magnification or reduced
        motion. We aim to meet the Web Content Accessibility Guidelines (WCAG) 2.2 at Level AA.
      </p>
    ),
  },
  {
    id: "what-we-do",
    title: "What we do",
    body: (
      <>
        <ul>
          <li>
            <strong>Keyboard.</strong> Everything can be used with a keyboard, with a visible focus outline and a "Skip to content"
            link first on every page.
          </li>
          <li>
            <strong>Screen readers.</strong> Buttons and fields have labels, form errors are tied to their fields, and changes such as
            saving or moving a job are announced.
          </li>
          <li>
            <strong>An alternative to dragging.</strong> Every card on the Tracker board has a status menu, so you can move a job
            without dragging it.
          </li>
          <li>
            <strong>Color and contrast.</strong> Text meets the WCAG AA contrast ratio of 4.5:1, and statuses and warnings are always
            written out, never shown by color alone.
          </li>
          <li>
            <strong>Motion.</strong> When your device asks for less motion, animations and transitions turn off.
          </li>
          <li>
            <strong>Any screen size.</strong> Layouts work from phone to desktop, and buttons and controls on touch screens are at least
            44 pixels tall.
          </li>
          <li>
            <strong>Charts and calendars.</strong> Charts come with a text summary, and every calendar day lists its items as text.
          </li>
        </ul>
        <p>We check pages with automated accessibility tools and test them with the keyboard as we build them.</p>
      </>
    ),
  },
  {
    id: "what-were-working-on",
    title: "What we're working on",
    body: (
      <p>
        Next, we are reviewing Dogear with screen readers such as VoiceOver and NVDA, and checking the Chrome extension's window inside
        Chrome itself. We'll update this page as we learn more.
      </p>
    ),
  },
  {
    id: "known-issues",
    title: "Known issues",
    body: (
      <p>
        We aren't aware of anything that stops someone from using Dogear. If you run into a barrier, please tell us (see section 6).
      </p>
    ),
  },
  {
    id: "technical-details",
    title: "Technical details",
    body: (
      <p>
        Dogear is built with standard web technologies (HTML, CSS and JavaScript) and relies on them to work with assistive
        technology. It is meant to work in current versions of Chrome, Safari, Firefox and Edge.
      </p>
    ),
  },
  {
    id: "feedback",
    title: "Feedback and contact",
    body: (
      <p>
        If something doesn't work for you, email <ContactLink /> with the page you were on and what went wrong. We aim to reply within
        5 business days.
      </p>
    ),
  },
];

export function AccessibilityPage() {
  usePageMeta("Accessibility statement · Dogear", "How Dogear works with keyboards, screen readers and other assistive technology.");
  return <PublicDocument title="Accessibility statement" updated={ACCESSIBILITY_UPDATED} sections={sections} />;
}
