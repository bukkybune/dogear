// Red error box with a warning icon, so the message never relies on color
// alone. The live region stays mounted (empty when there is no error) so
// screen readers announce new messages as they appear.
export function FormError({ message }: { message: string | null }) {
  return (
    <div role="alert" aria-live="polite">
      {message && <p className="form-error">{message}</p>}
    </div>
  );
}
