import { Link } from "react-router";
import { usePageMeta } from "../../lib/page-title";
import { ContactLink, PublicFooter, PublicHeader } from "./PublicChrome";

// Every statement here was checked against the code and configuration
// (see the slice report). Update it whenever what Dogear stores or sends changes.
export function PrivacyPage() {
  usePageMeta("Privacy · Dogear", "What Dogear stores, what it sends to other services, and how to delete your account.");
  return (
    <div className="landing">
      <PublicHeader />
      <main id="main" className="public-page">
        <h1>Privacy</h1>
        <p className="public-updated">Last updated: December 29, 2026</p>
        <p>
          This page says what Dogear keeps, what it sends to other services, and how to delete it all. Questions: <ContactLink />.
        </p>

        <h2>What Dogear stores</h2>
        <ul>
          <li>Your account: your email address and how you sign in (a password, or Google).</li>
          <li>
            Your job search: the companies, roles, links, notes, dates, statuses and history you enter, your interviews, your
            follow-up and closing dates, and your answers about work authorization fit.
          </li>
          <li>The people you add to Outreach (name, role, a profile link and a note) and the history of how you contacted them.</li>
          <li>Your calendar events and categories.</li>
          <li>
            Your settings: your name, your school, and the work authorization periods, jobs and dates you enter.
          </li>
          <li>When you used Suggest people, so the lookup limit can be counted. Not who was suggested.</li>
        </ul>
        <p>
          It is stored in a hosted database (Supabase). The person who runs Dogear can technically access that database. They do not browse
          people's data and use it only to run and fix the app.
        </p>

        <h2>Signing in</h2>
        <p>
          You can sign in with an email address and password, or with Google. Sign-in is handled by Supabase: Dogear's own server never
          sees your password. If you use Google, Google shares your email address, your name and a link to your profile picture, and
          Supabase keeps them with your account. Dogear only uses the email address.
        </p>

        <h2>Find people</h2>
        <p>
          When you ask for suggestions on a job, Dogear's server sends the company name, words from the job title and, if you saved one in
          Settings, your school's name to a search provider (Exa) to find public profiles. Nothing else about you is sent. Nothing about
          the people suggested is stored unless you add them to Outreach. Suggestions have a limit on how many lookups you can use in a
          day.
        </p>

        <h2>The Chrome extension</h2>
        <p>
          When you open the extension on a page, it reads that page's address, the job title, the company name and, on
          LinkedIn, the company's LinkedIn page, and sends them to Dogear to save or recognize the job. It reads the page only when you
          click its icon, and the job description never leaves the page.
        </p>

        <h2>Browser storage and cookies</h2>
        <p>
          The web app keeps your sign-in session in your browser's local storage, so you stay signed in, and a few display preferences
          there (such as whether the sidebar is folded). The extension keeps its sign-in session and a few preferences in Chrome's
          extension storage. Dogear sets no cookies, and has no advertising or tracking cookies and no analytics.
        </p>

        <h2>Server logs</h2>
        <p>
          Dogear's server writes a short technical log line for each request: the time, the address requested (which can include a
          company name you searched for in Outreach), the result and your IP address. It never logs what you type into a form.
        </p>

        <h2>Emails</h2>
        <p>Dogear only sends account emails: confirming your email address and resetting your password.</p>

        <h2>Deleting your account</h2>
        <p>
          In <Link to="/settings">Settings</Link>, under Account, "Delete my account" deletes your account and all its data. It can't be
          undone.
        </p>

        <h2>Sharing</h2>
        <p>Your data is not sold and not shared for advertising.</p>

        <h2>Contact</h2>
        <p>
          Write to <ContactLink />.
        </p>
      </main>
      <PublicFooter />
    </div>
  );
}
