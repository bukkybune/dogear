import { useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router";
import {
  currentStatusEntry,
  type ApplicationListItem,
  type ApplicationStatus,
  type ApplicationWithTimeline,
} from "@dogear/shared";
import { api } from "./api";
import { useChangeStatus } from "./applications";
import { planMove } from "./board";
import { STATUS_LABELS } from "./labels";
import { queryKeys } from "./query";
import { useToast } from "./toast";

// One way to move a job's status from a list (table dropdown, board card
// select, board drag). It:
// - skips a move to the same status (nothing sent),
// - moves the job at once (useChangeStatus is optimistic; it rolls back on error),
// - then shows "Moved Acme to Interview" with Undo for about 6 seconds, plus
//   "Add a reason" when the move was to Closed (opens the drawer).
// The toast region is a polite live region, so the toast is also the
// screen-reader announcement.
//
// Undo deletes the timeline entry this move created, through the existing
// entry DELETE route; the API then recomputes the status from what is left
// (the most recently recorded entry), which is the previous status.
export function useStatusMove(options: {
  onError?: (application: ApplicationListItem, target: ApplicationStatus, error: Error) => void;
} = {}) {
  const changeStatus = useChangeStatus();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const { search } = useLocation();

  async function undo(application: ApplicationListItem, createdEntryId: string) {
    try {
      const restored = await api.deleteEvent(application.id, createdEntryId);
      queryClient.setQueryData<ApplicationWithTimeline>(queryKeys.application(application.id), restored);
      await queryClient.invalidateQueries({ queryKey: queryKeys.applications });
      showToast({
        message: `Moved ${application.company} back to ${STATUS_LABELS[restored.currentStatus]}`,
        durationMs: 4000,
      });
    } catch (error) {
      showToast({
        message: `Could not undo the move. ${error instanceof Error ? error.message : ""}`.trim(),
        tone: "error",
        actions: [{ label: "Dismiss", onClick: () => {} }],
      });
    }
  }

  // Returns false when nothing was sent (same status).
  return function move(application: ApplicationListItem, target: ApplicationStatus): boolean {
    const plan = planMove(application, target);
    if (!plan) return false;

    changeStatus.mutate(plan, {
      onSuccess: (updated) => {
        // The entry this move created is the most recently recorded one (the
        // same rule that makes it the current status).
        const created = currentStatusEntry(updated.timeline);
        if (!created) return;
        showToast({
          message: `Moved ${application.company} to ${STATUS_LABELS[target]}`,
          actions: [
            ...(target === "closed"
              ? [{ label: "Add a reason", onClick: () => navigate({ pathname: `/tracker/${application.id}`, search }) }]
              : []),
            { label: "Undo", onClick: () => void undo(application, created.id) },
          ],
        });
      },
      onError: (error) => options.onError?.(application, target, error),
    });
    return true;
  };
}
