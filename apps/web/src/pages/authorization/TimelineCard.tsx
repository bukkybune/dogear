import type { TimelineModel } from "../../lib/authorization-view";
import { formatRange, TYPE_LABELS } from "../../lib/authorization-view";

const KIND_TEXT = {
  employed: "employed",
  unemployed: "unemployed (counts)",
  not_started: "not started",
  period: "authorized",
} as const;

// Tracks of periods over time, with a Today marker. Drawn with SVG and
// percentage positions; screen readers get the same facts as a list.
export function TimelineCard({ model }: { model: TimelineModel }) {
  const rowHeight = 40;
  const top = 26;
  const height = top + model.tracks.length * rowHeight + 28;
  return (
    <section className="panel auth-timeline" aria-labelledby="auth-timeline-title">
      <div className="auth-card-head">
        <h2 id="auth-timeline-title">Timeline</h2>
        <ul className="auth-legend" aria-hidden="true">
          <li><span className="auth-swatch auth-swatch--employed" />Employed</li>
          <li><span className="auth-swatch auth-swatch--unemployed" />Unemployed (counts)</li>
          <li><span className="auth-swatch auth-swatch--not_started" />Not started</li>
        </ul>
      </div>
      <div className="auth-timeline-body">
        <ul className="auth-timeline-labels" aria-hidden="true">
          {model.tracks.map((track, i) => (
            <li key={track.type} className={`auth-timeline-label auth-timeline-label--${i}`}>
              {track.label}
            </li>
          ))}
        </ul>
        <svg className="auth-timeline-chart" width="100%" height={height} aria-hidden="true">
          {model.tracks.map((track, i) => {
            const y = top + i * rowHeight;
            return (
              <g key={track.type}>
                <line className="auth-timeline-rule" x1="0" x2="100%" y1={y + rowHeight - 6} y2={y + rowHeight - 6} />
                {track.segments.map((s) => (
                  <rect
                    key={`${s.kind}-${s.start}`}
                    className={`auth-seg auth-seg--${s.kind}`}
                    x={`${s.left}%`}
                    y={y + 4}
                    width={`${Math.max(s.width, 0.3)}%`}
                    height={22}
                    rx={8}
                  />
                ))}
              </g>
            );
          })}
          <line className="auth-today" x1={`${model.today}%`} x2={`${model.today}%`} y1={top - 6} y2={height - 26} />
          <text className="auth-today-label" x={`${model.today}%`} y={top - 10} textAnchor="middle">
            Today
          </text>
          {model.ticks.map((t) => (
            <text key={t.day} className="auth-tick" x={`${t.left}%`} y={height - 6}>
              {t.label}
            </text>
          ))}
        </svg>
      </div>
      <ul className="visually-hidden">
        {model.tracks.flatMap((track) =>
          track.segments.map((s) => (
            <li key={`${track.type}-${s.kind}-${s.start}`}>
              {TYPE_LABELS[track.type]}: {formatRange(s.start, s.end)}, {KIND_TEXT[s.kind]}
            </li>
          )),
        )}
      </ul>
    </section>
  );
}
