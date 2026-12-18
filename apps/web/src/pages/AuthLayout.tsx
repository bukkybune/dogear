import type { ReactNode } from "react";

// The centered paper card shared by login, sign-up, and password reset.
export function AuthLayout({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="auth-page">
      <div className="auth-card">
        <p className="auth-brand">Dogear</p>
        <h1>{title}</h1>
        {children}
      </div>
    </main>
  );
}
