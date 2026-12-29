import { Navigate, Outlet } from "react-router";
import { AppShell } from "../layout/AppShell";
import { LandingPage } from "../pages/public/LandingPage";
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

// "/": the public landing page for a signed-out visitor; for a signed-in
// user, the app shell with Home (unchanged). Needs no API call either way.
export function HomeGate() {
  const auth = useAuth();
  if (auth.status === "loading") return <Loading />;
  if (auth.status === "signed_out") return <LandingPage />;
  return <AppShell />;
}
