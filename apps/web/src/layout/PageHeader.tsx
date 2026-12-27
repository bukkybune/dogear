import type { ReactNode } from "react";

// Large serif title on the left, page actions (e.g. "Add job") on the right.
export function PageHeader({ title, actions }: { title: string; actions?: ReactNode }) {
  return (
    <header className="page-header">
      {/* tabIndex -1: focus can be sent here from code (e.g. when a drawer closes). */}
      <h1 tabIndex={-1}>{title}</h1>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}
