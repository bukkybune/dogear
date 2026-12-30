import { Link } from "react-router";
import { usePageMeta } from "../../lib/page-title";
import { ContactLink } from "./PublicChrome";
import { PublicDocument, type DocSection } from "./PublicDocument";

// Every statement here was checked against the code (December 29, 2026).
// When the code changes what is stored, sent or logged, change this page and
// its date in the same commit.

export const PRIVACY_UPDATED = "December 30, 2026";

const sections: DocSection[] = [
  {
    id: "who-we-are",
    title: "Who we are",
    body: (
      <>
        <p>
          Dogear is a job application tracker: a web app and a Chrome extension for keeping track of applications, interviews,
          follow-ups and the people you reach out to. In this policy, "we" means the people who run Dogear.
        </p>
        <p>
          You can reach us at <ContactLink />.
        </p>
      </>
    ),
  },
  {
    id: "information-we-collect",
    title: "Information we collect",
    body: (
      <>
        <h3>Your account</h3>
        <p>
          Your email address, and a password if you sign in with one. Your password is kept by our sign-in provider and never reaches
          Dogear's own server. If you add your name in Settings, we keep that too.
        </p>
        <h3>What you enter</h3>
        <ul>
          <li>
            Applications: the company, role, link, source, status and its history, notes, follow-up and closing dates, and your answers
            about OPT fit and visa sponsorship.
          </li>
          <li>Interviews: when, what kind, where, and your notes.</li>
          <li>
            Outreach: the people you add (name, role, a profile link, a note, a status and a follow-up date) and the history of how you
            contacted them.
          </li>
          <li>Calendar events and categories.</li>
          <li>Settings, such as your school, and the work authorization periods, jobs and dates you enter.</li>
        </ul>
        <p>We don't ask for your phone number, home address or any government ID number.</p>
        <h3>From Google, if you sign in with Google</h3>
        <p>
          Google shares your email address, your name and a link to your profile picture. Our sign-in provider keeps them with your
          account. Dogear itself uses only your email address.
        </p>
        <h3>When you use Find people</h3>
        <p>The time of each lookup, so the usage limit can be counted. See section 5.</p>
        <h3>Technical data</h3>
        <p>
          A short log line for each request to our server. See section 10. Our hosting providers also handle technical data, such as
          IP addresses, to deliver the site. See section 4.
        </p>
      </>
    ),
  },
  {
    id: "how-we-use-it",
    title: "How we use it",
    body: (
      <>
        <p>
          We use your information to run Dogear and nothing else: to show you your own data, to work out things like which
          applications haven't had a reply and your unemployment day estimates, to send account emails, and to keep the app working
          and fix problems.
        </p>
        <p>We don't use it for advertising, we don't build profiles of you, and we don't sell it.</p>
      </>
    ),
  },
  {
    id: "who-we-share-it-with",
    title: "Who we share it with",
    body: (
      <>
        <p>Only with the services that make Dogear work, and only what each one needs:</p>
        <ul>
          <li>
            <strong>Supabase</strong> hosts our database and handles sign-in.
          </li>
          <li>
            <strong>Cloudflare</strong> hosts the website and our domain, and forwards email sent to our contact address.
          </li>
          <li>
            <strong>Render</strong> hosts Dogear's server, which the web app and the extension talk to.
          </li>
          <li>
            <strong>Resend</strong> sends account emails, such as sign-up confirmation and password reset, so it sees your email
            address and those emails.
          </li>
          <li>
            <strong>Exa</strong> is the search provider behind Find people, used only when you ask for suggestions. It receives only
            the search described in section 5.
          </li>
          <li>
            <strong>Google</strong> is involved only if you choose to sign in with Google.
          </li>
        </ul>
        <p>
          As our hosts, Cloudflare and Render handle every request to deliver the site, including technical data such as your IP
          address, and keep their own operational logs under their own policies.
        </p>
        <p>We don't share your information with anyone else, unless the law requires us to.</p>
      </>
    ),
  },
  {
    id: "find-people",
    title: "Find people",
    body: (
      <>
        <p>
          When you ask for people suggestions on a job, our server sends a search provider (Exa) the company name, words from the job
          title and, if you saved one in Settings, your school's name. Nothing else about you is sent. The search comes from our
          server, so the provider doesn't see your IP address or your account.
        </p>
        <p>
          Nothing about the people suggested is stored unless you add them to Outreach. We keep only the time of each lookup, to count
          the usage limit. The app shows how many lookups you have left.
        </p>
      </>
    ),
  },
  {
    id: "chrome-extension",
    title: "The Chrome extension",
    body: (
      <>
        <p>
          The extension reads a page only when you click its icon. It reads the page's address, the job title, the company name and,
          on LinkedIn, the company's LinkedIn page. The job description and the rest of the page never leave the page.
        </p>
        <p>
          When you open it, it asks Dogear whether you have already saved that job, sending the address (with tracking parameters
          removed), the title and the company. That check stores nothing. When you save a job, it sends the address, the title, the
          company, the company's LinkedIn page if it found one, the status you chose, and "Cold apply" as the source when the address
          is a known job board. Moving a saved job to another status sends only the new status. If you tell it a page belongs to a job
          you saved, it remembers that address with the job.
        </p>
        <p>The extension can talk only to Dogear's server and our sign-in provider.</p>
        <p>
          Dogear's use of information received from Chrome extension APIs adheres to the Chrome Web Store User Data Policy,
          including the Limited Use requirements.
        </p>
      </>
    ),
  },
  {
    id: "cookies-and-storage",
    title: "Cookies and browser storage",
    body: (
      <>
        <p>Dogear sets no cookies. It keeps a few things in your browser's local storage:</p>
        <ul>
          <li>Your sign-in session, so you stay signed in.</li>
          <li>
            Display preferences: Board or Table in the Tracker, which board columns you opened, which groups you folded on a phone,
            whether the sidebar is folded, and which Outreach tips you dismissed.
          </li>
        </ul>
        <p>The Chrome extension keeps these in its own extension storage:</p>
        <ul>
          <li>Its sign-in session.</li>
          <li>The status you last chose for a new job.</li>
          <li>
            The company name you saved for each website (never for job boards, at most 200 sites), to fill in the company next time.
          </li>
        </ul>
        <p>There are no advertising cookies, no analytics and no third-party scripts. Even the fonts are served by Dogear itself.</p>
      </>
    ),
  },
  {
    id: "keeping-and-deleting",
    title: "How long we keep data, and deleting your account",
    body: (
      <>
        <p>
          We keep your data until you delete it. Deleting a job deletes its history, interviews and links to people, and any person
          left with no job is deleted too.
        </p>
        <p>
          To delete everything, go to <Link to="/settings">Settings</Link>, then Account, then "Delete my account". It deletes your
          account and all its data, and can't be undone. You are then signed out, and Dogear clears its browser storage on that
          device.
        </p>
      </>
    ),
  },
  {
    id: "security-and-access",
    title: "Security and who can access data",
    body: (
      <>
        <p>
          Your data is stored in a hosted database (Supabase) with access controls. Every request to Dogear's server must carry your
          sign-in, and every read and write is limited to your own data. The database can't be read through Supabase's public data
          interface, so the only way in for the app is through Dogear's server.
        </p>
        <p>Passwords are handled by our sign-in provider and never by Dogear's own server.</p>
        <p>
          The person who runs Dogear can technically access the database. They don't browse people's data, and use it only to run and
          fix the app.
        </p>
      </>
    ),
  },
  {
    id: "server-logs",
    title: "Server logs",
    body: (
      <>
        <p>
          Dogear's own server writes one short line for each request: the time, the kind of request, which part of the app it was for (for
          example "/applications/:id", never the real address), the result and how long it took.
        </p>
        <p>
          These application logs contain no IP addresses, no search terms or other query strings, no ids, and no personal data. When
          something goes wrong, they record a technical description of the error, never what you typed.
        </p>
        <p>Our hosts keep their own logs, as described in section 4.</p>
      </>
    ),
  },
  {
    id: "your-choices",
    title: "Your choices",
    body: (
      <ul>
        <li>Edit or delete anything you entered, at any time, in the app.</li>
        <li>Hide the work authorization module, or delete all your work authorization data, in Settings.</li>
        <li>Delete your account and all its data in Settings.</li>
        <li>
          Ask us about your data at <ContactLink />.
        </li>
      </ul>
    ),
  },
  {
    id: "children",
    title: "Children",
    body: <p>Dogear is for job seekers and isn't directed at children under 13.</p>,
  },
  {
    id: "changes",
    title: "Changes to this policy",
    body: <p>When we change this policy, we update the date at the top of this page.</p>,
  },
  {
    id: "contact",
    title: "Contact",
    body: (
      <>
        <p>
          Questions about this policy or your data: <ContactLink />.
        </p>
        <p>Mail to this address is delivered to us through a mail forwarding service (Cloudflare).</p>
      </>
    ),
  },
];

export function PrivacyPage() {
  usePageMeta("Privacy policy · Dogear", "What Dogear stores, who it shares it with, and how to delete your account.");
  return (
    <PublicDocument
      title="Privacy policy"
      updated={PRIVACY_UPDATED}
      sections={sections}
      intro={
        <section className="public-glance" aria-labelledby="at-a-glance">
          <h2 id="at-a-glance">At a glance</h2>
          <ul>
            <li>Dogear stores your account and what you enter: jobs, notes, dates, people and calendar events.</li>
            <li>We don't sell your data or use it for advertising.</li>
            <li>
              Only when you ask for people suggestions, we send the company name, job title words and your school (if saved) to a
              search provider.
            </li>
            <li>You can delete your account and all its data in Settings.</li>
            <li>
              Questions: <ContactLink />
            </li>
          </ul>
        </section>
      }
    />
  );
}
