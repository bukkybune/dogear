import { useLayoutEffect, useRef, useState } from "react";
import type { TimelineModel } from "../../lib/authorization-view";
import { formatRange, placeAxisLabels, TYPE_LABELS } from "../../lib/authorization-view";

// The chart's width in pixels, kept up to date as the window resizes, so the
// axis labels can be placed inside it. 600 until it is measured (and in
// environments without layout).
function useWidth<T extends Element>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(600);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => {
      const measured = element.getBoundingClientRect().width;
      if (measured > 0) setWidth(measured);
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

const KIND_TEXT = {
  employed: "employed",
  unemployed: "unemployed (counts)",
  not_started: "not started",
  period: "authorized",
  cpt_full: "full-time CPT",
  cpt_part: "part-time CPT",
  unset: "not set or not started",
  pre_completion: "pre-completion OPT",
} as const;

// The legend lists only what the tracks on screen use.
const LEGENDS: { when: (types: string[]) => boolean; items: { kind: keyof typeof KIND_TEXT; text: string }[] }[] = [
  {
    when: (types) => types.includes("opt") || types.includes("stem_opt"),
    items: [
      { kind: "employed", text: "Employed" },
      { kind: "unemployed", text: "Unemployed (counts)" },
      { kind: "not_started", text: "Not started" },
    ],
  },
  {
    when: (types) => types.includes("cpt"),
    items: [
      { kind: "cpt_full", text: "Full-time CPT" },
      { kind: "cpt_part", text: "Part-time CPT" },
      { kind: "unset", text: "Not set or not started" },
    ],
  },
  { when: (types) => types.includes("pre_completion_opt"), items: [{ kind: "pre_completion", text: "Pre-completion OPT" }] },
];

// Tracks of periods over time, with a Today marker. Drawn with SVG and
// percentage positions; screen readers get the same facts as a list.
export function TimelineCard({ model }: { model: TimelineModel }) {
  const rowHeight = 40;
  const top = 26;
  const height = top + model.tracks.length * rowHeight + 28;
  const [chartRef, width] = useWidth<SVGSVGElement>();
  const ticks = placeAxisLabels(model.ticks.map((t) => t.left), width);
  const [todayLabel] = placeAxisLabels([model.today], width, 44);
  return (
    <section className="panel auth-timeline" aria-labelledby="auth-timeline-title">
      <div className="auth-card-head">
        <h2 id="auth-timeline-title">Timeline</h2>
        <ul className="auth-legend" aria-hidden="true">
          {LEGENDS.filter((legend) => legend.when(model.tracks.map((t) => t.type))).flatMap((legend) =>
            legend.items.map((item) => (
              <li key={item.kind}>
                <span className={`auth-swatch auth-swatch--${item.kind}`} />
                {item.text}
              </li>
            )),
          )}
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
        <svg ref={chartRef} className="auth-timeline-chart" width="100%" height={height} aria-hidden="true">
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
          {todayLabel!.visible && (
            <text className="auth-today-label" x={`${model.today}%`} y={top - 10} textAnchor={todayLabel!.anchor}>
              Today
            </text>
          )}
          {model.ticks.map((t, i) =>
            ticks[i]!.visible ? (
              <text key={t.day} className="auth-tick" x={`${t.left}%`} y={height - 6} textAnchor={ticks[i]!.anchor}>
                {t.label}
              </text>
            ) : null,
          )}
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
