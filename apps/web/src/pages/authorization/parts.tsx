import type { ReactNode } from "react";
import type { AuthorizationType } from "@dogear/shared";
import { TYPE_LABELS, type Tone } from "../../lib/authorization-view";

// A progress bar drawn with SVG attributes (no inline styles, so the strict
// CSP is unaffected). The text next to it says the same in words.
export function Meter({ value, max, label }: { value: number; max: number; label: string }) {
  const percent = Math.min(100, (value / max) * 100);
  return (
    <svg className="auth-meter" role="img" aria-label={label} width="100%" height="10">
      <rect className="auth-meter-track" x="0" y="0" width="100%" height="10" rx="5" />
      {percent > 0 && <rect className="auth-meter-fill" x="0" y="0" width={`${percent}%`} height="10" rx="5" />}
    </svg>
  );
}

export function ToneTag({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`auth-tag auth-tag--${tone}`}>{children}</span>;
}

export function TypePill({ type }: { type: AuthorizationType }) {
  return <span className={`auth-type auth-type--${type}`}>{TYPE_LABELS[type]}</span>;
}
