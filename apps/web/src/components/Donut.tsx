import { donutSlices, percentText } from "@dogear/shared";

// A donut: one ring of slices with 2px gaps (zero slices left out), the
// total in the middle, and a legend in words with counts and percents.
// Drawn with SVG attributes only (stroke-dasharray), no inline styles. The
// SVG is one image whose aria-label lists every value and percent. With
// nothing to show: a dashed ring, "0 jobs", the legend without counts or
// percents.

export type DonutSegment = { key: string; label: string; value: number };

const SIZE = 160;
const C = SIZE / 2;
const R = 60;
const STROKE = 22;
const CIRCUMFERENCE = 2 * Math.PI * R;
const GAP = 2;

export function Donut({ title, segments }: { title: string; segments: DonutSegment[] }) {
  const total = segments.reduce((sum, s) => sum + s.value, 0);
  const slices = donutSlices(segments);
  const unit = total === 1 ? "job" : "jobs";
  // Percents only when there is something (the empty ring shows none).
  const ariaLabel = `${title}: ${segments.map((s) => (total > 0 ? `${s.label} ${s.value} (${percentText(s.value, total)})` : `${s.label} ${s.value}`)).join(", ")}. ${total} ${unit}.`;
  // A gap between slices only when there is more than one.
  const gap = slices.length > 1 ? GAP : 0;

  return (
    <figure className="donut">
      <figcaption className="donut-title">{title}</figcaption>
      <svg className="donut-svg" viewBox={`0 0 ${SIZE} ${SIZE}`} width={SIZE} height={SIZE} role="img" aria-label={ariaLabel}>
        {total === 0 ? (
          <circle className="donut-empty" cx={C} cy={C} r={R} />
        ) : (
          slices.map((slice) => {
            const length = Math.max(0.5, slice.share * CIRCUMFERENCE - gap);
            return (
              <circle
                key={slice.key}
                className={`donut-slice donut-slice--${slice.key}`}
                data-key={slice.key}
                cx={C}
                cy={C}
                r={R}
                strokeWidth={STROKE}
                strokeDasharray={`${length} ${CIRCUMFERENCE - length}`}
                strokeDashoffset={-(slice.start * CIRCUMFERENCE + gap / 2)}
                transform={`rotate(-90 ${C} ${C})`}
              />
            );
          })
        )}
        <text className="donut-center" textAnchor="middle">
          <tspan className="donut-total" x={C} y={C + 4}>
            {total}
          </tspan>{" "}
          <tspan className="donut-unit" x={C} y={C + 24}>
            {unit}
          </tspan>
        </text>
      </svg>
      <ul className="donut-legend">
        {segments.map((s) => (
          <li key={s.key}>
            <span className={`donut-key donut-key--${s.key}`} aria-hidden="true" />
            {total > 0 ? (
              <>
                {`${s.label} · ${s.value}`} <span className="donut-percent">{percentText(s.value, total)}</span>
              </>
            ) : (
              s.label
            )}
          </li>
        ))}
      </ul>
    </figure>
  );
}
