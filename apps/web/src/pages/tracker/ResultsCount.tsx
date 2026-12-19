import { forwardRef } from "react";

// "Showing N of M jobs" while filtering. Always mounted, with aria-live, so a
// screen reader announces each change; empty when nothing is filtered.
// tabIndex -1 lets the page move focus here when the row that had focus
// leaves the filtered list.
export const ResultsCount = forwardRef<HTMLParagraphElement, { filtering: boolean; shown: number; total: number }>(
  function ResultsCount({ filtering, shown, total }, ref) {
    return (
      <p ref={ref} className="results-count" role="status" aria-live="polite" tabIndex={-1}>
        {filtering ? `Showing ${shown} of ${total} ${total === 1 ? "job" : "jobs"}` : ""}
      </p>
    );
  },
);
