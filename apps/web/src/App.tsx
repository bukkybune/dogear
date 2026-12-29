import { QueryClientProvider } from "@tanstack/react-query";
import { createBrowserRouter, Navigate, RouterProvider } from "react-router";
import { AuthProvider } from "./auth/AuthProvider";
import { RedirectIfSignedIn, RequireAuth } from "./auth/guards";
import { AppShell } from "./layout/AppShell";
import { AuthorizationPage } from "./pages/AuthorizationPage";
import { CalendarPage } from "./pages/CalendarPage";
import { SettingsPage } from "./pages/SettingsPage";
import { queryClient } from "./lib/query";
import { ForgotPasswordPage } from "./pages/ForgotPasswordPage";
import { LoginPage } from "./pages/LoginPage";
import { ResetPasswordPage } from "./pages/ResetPasswordPage";
import { SignUpPage } from "./pages/SignUpPage";
import { AccountDeletedPage } from "./pages/AccountDeletedPage";
import { AnalyticsPage } from "./pages/AnalyticsPage";
import { HomePage } from "./pages/HomePage";
import { TrackerPage } from "./pages/TrackerPage";
import { ApplicationDrawer } from "./pages/tracker/ApplicationDrawer";

const router = createBrowserRouter([
  {
    element: <RedirectIfSignedIn />,
    children: [
      { path: "/login", element: <LoginPage /> },
      { path: "/signup", element: <SignUpPage /> },
      { path: "/forgot-password", element: <ForgotPasswordPage /> },
    ],
  },
  // Outside both guards: verifying the reset link signs the user in, and they
  // must stay on this page to set the new password instead of being sent away.
  { path: "/reset-password", element: <ResetPasswordPage /> },
  // Public: shown right after "Delete my account", once the session is gone.
  { path: "/account-deleted", element: <AccountDeletedPage /> },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppShell />,
        children: [
          // No Home page yet: "/" goes to the Tracker.
          { path: "/", element: <HomePage /> },
          {
            path: "/tracker",
            element: <TrackerPage />,
            // The drawer opens over the table: Back closes it.
            children: [{ path: ":id", element: <ApplicationDrawer /> }],
          },
          { path: "/calendar", element: <CalendarPage /> },
          { path: "/analytics", element: <AnalyticsPage /> },
          { path: "/authorization", element: <AuthorizationPage /> },
          { path: "/settings", element: <SettingsPage /> },
        ],
      },
    ],
  },
  { path: "*", element: <Navigate to="/" replace /> },
]);

export function App() {
  // QueryClientProvider wraps AuthProvider so sign-out can clear the cache.
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>
  );
}
