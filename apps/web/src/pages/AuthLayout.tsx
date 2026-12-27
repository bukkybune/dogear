import type { ReactNode } from "react";
import { usePageTitle } from "../lib/page-title";

// The centered paper card shared by login, sign-up, and password reset.
export function AuthLayout({ title, children }: { title: string; children: ReactNode }) {
  usePageTitle();
  return (
    <main id="main" className="auth-page">
      <div className="auth-card">
        <p className="auth-brand">Dogear</p>
        <h1>{title}</h1>
        {children}
      </div>
    </main>
  );
}
