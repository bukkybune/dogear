import type { ReactNode } from "react";
import { PublicFooter, PublicHeader } from "./PublicChrome";

// The layout of the privacy policy and the accessibility statement: the
// title and date, an "On this page" list (a sticky side column on desktop, a
// list at the top on phone and tablet), and numbered sections with ids.

export type DocSection = { id: string; title: string; body: ReactNode };

export function PublicDocument({
  title,
  updated,
  intro,
  sections,
}: {
  title: string;
  updated: string;
  intro?: ReactNode;
  sections: DocSection[];
}) {
  return (
    <div className="landing">
      <PublicHeader />
      <main id="main" className="public-doc" tabIndex={-1}>
        <header className="public-doc-head">
          <h1>{title}</h1>
          <p className="public-updated">Last updated: {updated}</p>
        </header>
        <nav className="public-toc" aria-labelledby="public-toc-title">
          <h2 id="public-toc-title" className="public-toc-title">
            On this page
          </h2>
          <ol>
            {sections.map((s, i) => (
              <li key={s.id}>
                <a href={`#${s.id}`}>
                  <span className="public-toc-number">{i + 1}.</span> {s.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>
        <div className="public-doc-body">
          {intro}
          {sections.map((s, i) => (
            <section key={s.id} aria-labelledby={s.id}>
              <h2 id={s.id} tabIndex={-1}>
                <span className="public-doc-number">{i + 1}.</span> {s.title}
              </h2>
              {s.body}
            </section>
          ))}
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
