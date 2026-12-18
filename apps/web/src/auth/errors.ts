import { AuthError } from "@supabase/supabase-js";
import { PASSWORD_MIN_LENGTH } from "../lib/auth-rules";

// Turn Supabase errors into short, sentence-case messages. Never say whether
// an account exists: "incorrect email or password" covers both cases.
export function authErrorMessage(error: unknown): string {
  if (error instanceof AuthError) {
    // Supabase's built-in email sender allows only a few emails per hour.
    if (error.code === "over_email_send_rate_limit") {
      return "Too many emails sent recently. Wait up to an hour and try again.";
    }
    if (error.status === 429 || error.code?.startsWith("over_")) {
      return "Too many attempts. Wait a few minutes and try again.";
    }
    switch (error.code) {
      case "invalid_credentials":
        return "Email or password is incorrect.";
      case "email_not_confirmed":
        return "Confirm your email first. Check your inbox for the link we sent.";
      case "weak_password":
        return `Use a password with at least ${PASSWORD_MIN_LENGTH} characters.`;
      case "same_password":
        return "Choose a password different from your current one.";
      case "email_address_invalid":
      case "validation_failed":
        return "Enter a valid email address.";
      case "signup_disabled":
        return "Sign-up is turned off right now.";
    }
  }
  return "Something went wrong. Check your connection and try again.";
}
