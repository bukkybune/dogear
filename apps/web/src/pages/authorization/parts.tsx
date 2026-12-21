import type { ReactNode } from "react";
import type { AuthorizationType } from "@dogear/shared";
import { TYPE_LABELS, type Tone } from "../../lib/authorization-view";

// A progress bar drawn with SVG attributes (no inline styles, so the strict
// CSP is unaffected). The text next to it says the same in words.
export function Meter({
  value,
  max,
  label,
  variant = "fill",
}: {
  value: number;
  max: number;
  label: string;
  // "during": the lighter STEM color (days during STEM OPT only).
  variant?: "fill" | "during";
}) {
  const percent = Math.min(100, (value / max) * 100);
  return (
    <svg className="auth-meter" role="img" aria-label={label} width="100%" height="10">
      <rect className="auth-meter-track" x="0" y="0" width="100%" height="10" rx="5" />
      {percent > 0 && (
        <rect className={variant === "during" ? "auth-meter-during" : "auth-meter-fill"} x="0" y="0" width={`${percent}%`} height="10" rx="5" />
      )}
    </svg>
  );
}

// The STEM bar: days before STEM (dark) and during STEM (light), of 150,
// with a legend in words under it.
export function TwoPartMeter({ before, during, max }: { before: number; during: number; max: number }) {
  const beforePercent = Math.min(100, (before / max) * 100);
  const duringPercent = Math.min(100 - beforePercent, (during / max) * 100);
  return (
    <>
      <svg
        className="auth-meter"
        role="img"
        aria-label={`${before} days before STEM OPT and ${during} days during STEM OPT, of ${max}`}
        width="100%"
        height="10"
      >
        <rect className="auth-meter-track" x="0" y="0" width="100%" height="10" rx="5" />
        {beforePercent > 0 && <rect className="auth-meter-fill" x="0" y="0" width={`${beforePercent}%`} height="10" rx="5" />}
        {duringPercent > 0 && (
          <rect className="auth-meter-during" x={`${beforePercent}%`} y="0" width={`${duringPercent}%`} height="10" rx="5" />
        )}
      </svg>
      <ul className="auth-meter-legend" aria-hidden="true">
        <li>
          <span className="auth-swatch auth-swatch--before" />
          {before} before STEM OPT
        </li>
        <li>
          <span className="auth-swatch auth-swatch--during" />
          {during} during STEM OPT
        </li>
      </ul>
    </>
  );
}

export function ToneTag({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`auth-tag auth-tag--${tone}`}>{children}</span>;
}

export function TypePill({ type }: { type: AuthorizationType }) {
  return <span className={`auth-type auth-type--${type}`}>{TYPE_LABELS[type]}</span>;
}
