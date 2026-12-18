import type { ReactNode } from "react";

// Red error box with a warning icon, so the message never relies on color
// alone. The live region stays mounted (empty when there is no error) so
// screen readers announce new messages as they appear. `action` is an
// optional link shown after the message, like "Forgot your password?".
export function FormError({ message, action }: { message: string | null; action?: ReactNode }) {
  return (
    <div role="alert" aria-live="polite">
      {message && (
        <p className="form-error">
          <span>
            {message} {action}
          </span>
        </p>
      )}
    </div>
  );
}
