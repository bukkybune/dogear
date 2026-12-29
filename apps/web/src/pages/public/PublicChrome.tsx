import type { ReactNode } from "react";
import { Link } from "react-router";

// The header and footer shared by the public pages (landing, privacy,
// accessibility). No API calls: they render with the API down.

export const CONTACT_EMAIL = "hello@dogearapp.app";

export function ContactLink({ children }: { children?: ReactNode }) {
  return <a href={`mailto:${CONTACT_EMAIL}`}>{children ?? CONTACT_EMAIL}</a>;
}

export function Logo() {
  return (
    <Link to="/" className="landing-logo">
      <span className="landing-logo-tile" aria-hidden="true">
        d
      </span>
      <span className="landing-wordmark">Dogear</span>
    </Link>
  );
}

export function PublicHeader() {
  return (
    <header className="landing-header">
      {/* The first tab stop: past the header, straight to the page. */}
      <a
        className="skip-link"
        href="#main"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById("main")?.focus();
        }}
      >
        Skip to content
      </a>
      <Logo />
      <nav className="landing-header-actions" aria-label="Account">
        <Link to="/login" className="landing-login">
          Log in
        </Link>
        <Link to="/signup" className="landing-cta">
          Get started
        </Link>
      </nav>
    </header>
  );
}

export function PublicFooter() {
  return (
    <footer className="landing-footer">
      <p className="landing-footer-brand">Dogear</p>
      <nav aria-label="Footer">
        <ul className="landing-footer-links">
          <li>
            <Link to="/privacy">Privacy</Link>
          </li>
          <li>
            <Link to="/accessibility">Accessibility</Link>
          </li>
          <li>
            <ContactLink />
          </li>
        </ul>
      </nav>
    </footer>
  );
}
