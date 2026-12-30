# Chrome Web Store listing

Ready-to-paste text for the Chrome Web Store developer dashboard. Keep it in step with the code: if the extension changes what it reads, sends or stores, change this file, `src/manifest.ts` and the privacy page (section 6) together.

The zip comes from `pnpm --filter @dogear/extension build:store` (README → "The extension: Chrome Web Store build").

## Store listing tab

**Name**

Dogear

**Summary** (at most 132 characters)

Save the job posting you're looking at to Dogear, your job application tracker, and see whether you've saved it already.

**Category**

Productivity (Workflow and planning)

**Language**

English

**Detailed description**

Dogear keeps your job search in one calm place: applications, interviews, follow-ups and the people you reach out to. The extension saves the job posting you're looking at without copying and pasting.

Open Dogear on a job posting and it:

- reads the job title and the company from the page, and offers up to three suggestions for each when it isn't sure;
- tells you if you've already saved that job, and lets you move it to its next status, such as Applied;
- saves a new job with the status you choose, the link and, on LinkedIn, the company's LinkedIn page;
- recognizes an application form on another site as a job you already saved, once you tell it so.

It reads job postings on any website, including LinkedIn, Indeed, Greenhouse, Lever, Workday, Handshake and company career pages.

Everything you save appears in your Dogear tracker at dogearapp.app, with its history, interviews, notes and follow-up dates.

The extension reads a page only when you click its icon, and the job description never leaves the page. It talks only to Dogear's server and Dogear's sign-in provider.

You need a Dogear account. Sign in with your email and password. If you signed up with Google, set a password in Dogear first.

Dogear also has an optional work authorization section in the web app for OPT, STEM OPT and CPT. Its numbers are an estimate, confirm with your DSO.

**Homepage URL**

https://dogearapp.app

**Support URL / email**

hello@dogearapp.app

## Privacy practices tab

**Single purpose**

Dogear saves the job posting on the current tab to the user's Dogear job tracker, and shows whether that job is already saved so the user can update its status.

**Permission justifications**

*activeTab*

When the user clicks the Dogear icon, activeTab gives the extension temporary access to that one tab, so it can read the page's address and run the page reader there. It does not give access to any other tab, and access ends when the user leaves the page. The extension never reads a page the user has not clicked the icon on. Used in `src/page.ts`.

*scripting*

Used with activeTab to run the page reader (`chrome.scripting.executeScript`) once, in the tab the user clicked the icon on. The reader returns only the job title, the company name, up to three suggestions for each and, on LinkedIn job pages, the company's LinkedIn page link. The job description and the rest of the page never leave the page. Used in `src/page.ts` and `src/read-page.ts`.

*storage*

Keeps three things in `chrome.storage.local`, on the user's device: the sign-in session (so the user stays signed in), the status the user last chose for a new job, and the company name the user saved for a website (never for job boards, at most 200 sites) to fill in the company next time. Used in `src/storage.ts`, `src/last-status.ts` and `src/known-companies.ts`.

*Host permissions (the Dogear API and the Dogear Supabase project, two exact addresses)*

The extension calls exactly two addresses: Dogear's own server, to check whether a job is saved, save it and change its status, and Dogear's sign-in provider (Supabase Auth), to sign in and keep the session fresh. Host permission for these two addresses lets the popup call them directly. The extension has no access to any other website, and no content scripts.

*Remote code*

No, I am not using remote code. All JavaScript is in the package; the popup's content security policy allows scripts only from the extension itself.

**Data usage: what the extension collects**

Tick these in the dashboard:

- **Personally identifiable information:** the email address the user signs in with.
- **Authentication information:** the email and password typed into the sign-in form, sent only to Dogear's sign-in provider (Supabase Auth); the session it returns is kept in extension storage.
- **Web history:** the address of the page the user has open when they click the icon, sent to Dogear to check whether that job is already saved, and saved with the job when they save it.
- **Website content:** the job title, the company name and, on LinkedIn, the company's LinkedIn page, read from that page.

Not collected: health, financial and payment information, personal communications, location, user activity (clicks, mouse movement, keystrokes).

**Certifications (tick all three)**

- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

**What the data is used for**

Only to save and show the user's own jobs in their Dogear account. Dogear does not sell user data, does not use it for advertising, and does not use it for anything unrelated to tracking the user's job applications. There are no analytics and no third-party scripts in the extension.

**How users delete their data**

In the Dogear web app: delete a job (its history goes with it), or delete the whole account in Settings → Account → "Delete my account", which deletes all of the user's data. Signing out of the extension (its account menu) clears its session on that device; removing the extension clears everything it stored.

**Privacy policy URL**

https://dogearapp.app/privacy

## Images

Sizes the dashboard asks for (check the dashboard when uploading, as requirements can change):

| Image | Size | Notes |
|---|---|---|
| Store icon | 128 × 128 PNG | `public/icons/icon-128.png` |
| Screenshots | 1280 × 800 (or 640 × 400), 1 to 5 | Sample data only |
| Small promo tile | 440 × 280 | |
| Marquee promo tile | 1400 × 560 | Optional |

Local screenshots go in `apps/extension/store-screenshots/` (git-ignored).
