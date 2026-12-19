import { forwardRef } from "react";

// "Showing N of M jobs" (Board D mockup: shown whether or not anything is
// filtered). Always mounted, with aria-live, so a screen reader announces each
// change. tabIndex -1 lets the page move focus here when the row that had
// focus leaves the filtered list.
export const ResultsCount = forwardRef<HTMLParagraphElement, { shown: number; total: number }>(
  function ResultsCount({ shown, total }, ref) {
    return (
      <p ref={ref} className="results-count" role="status" aria-live="polite" tabIndex={-1}>
        {total > 0 ? `Showing ${shown} of ${total} ${total === 1 ? "job" : "jobs"}` : ""}
      </p>
    );
  },
);
