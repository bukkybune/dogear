import type { ReactNode } from "react";

// Red error box with a warning icon, so the message never relies on color
// alone. The live region stays mounted (empty when there is no error) so
// screen readers announce new messages as they appear. `action` is an
// optional link shown after the message, like "Forgot your password?".
// `id` lets fields point at the message (aria-describedby) while it shows.
export function FormError({ message, action, id }: { message: string | null; action?: ReactNode; id?: string }) {
  return (
    <div role="alert" aria-live="polite">
      {message && (
        <p className="form-error" id={id}>
          <span>
            {message} {action}
          </span>
        </p>
      )}
    </div>
  );
}
