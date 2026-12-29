import { Link } from "react-router";
import { AuthLayout } from "./AuthLayout";

// Public: shown after "Delete my account". The session is already gone.
export function AccountDeletedPage() {
  return (
    <AuthLayout title="Your account was deleted">
      <p>Everything you saved in Dogear is gone.</p>
      <p className="auth-switch">
        <Link to="/signup">Create a new account</Link>
      </p>
    </AuthLayout>
  );
}
