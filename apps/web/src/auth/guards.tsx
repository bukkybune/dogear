import { Navigate, Outlet } from "react-router";
import { useAuth } from "./AuthProvider";

function Loading() {
  return (
    <p className="page-loading" role="status">
      Loading…
    </p>
  );
}

// Wraps pages that need a signed-in user.
export function RequireAuth() {
  const auth = useAuth();
  if (auth.status === "loading") return <Loading />;
  if (auth.status === "signed_out") return <Navigate to="/login" replace />;
  return <Outlet />;
}

// Wraps login and sign-up: a signed-in user has no reason to see them.
export function RedirectIfSignedIn() {
  const auth = useAuth();
  if (auth.status === "loading") return <Loading />;
  if (auth.status === "signed_in") return <Navigate to="/" replace />;
  return <Outlet />;
}
