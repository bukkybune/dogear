import { QueryClientProvider } from "@tanstack/react-query";
import { createBrowserRouter, Navigate, RouterProvider, type RouteObject } from "react-router";
import { AuthProvider } from "./auth/AuthProvider";
import { HomeGate, RedirectIfSignedIn, RequireAuth } from "./auth/guards";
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
import { AccessibilityPage } from "./pages/public/AccessibilityPage";
import { PrivacyPage } from "./pages/public/PrivacyPage";
import { AnalyticsPage } from "./pages/AnalyticsPage";
import { HomePage } from "./pages/HomePage";
import { TrackerPage } from "./pages/TrackerPage";
import { ApplicationDrawer } from "./pages/tracker/ApplicationDrawer";

// Exported so tests can build the same routes in a memory router.
export const routes: RouteObject[] = [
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
  // Public pages, for everyone, signed in or not. No API calls.
  { path: "/privacy", element: <PrivacyPage /> },
  { path: "/accessibility", element: <AccessibilityPage /> },
  // "/": the landing page when signed out, Home in the app shell when signed in.
  { path: "/", element: <HomeGate />, children: [{ index: true, element: <HomePage /> }] },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppShell />,
        children: [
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
];

const router = createBrowserRouter(routes);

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
