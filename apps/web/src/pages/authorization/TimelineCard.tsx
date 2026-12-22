import { useLayoutEffect, useRef, useState } from "react";
import type { LayoutSize } from "../../lib/breakpoints";
import type { TimelineMode, TimelineModel } from "../../lib/authorization-view";
import {
  formatRange,
  placeAxisLabels,
  timelineNote,
  TYPE_LABELS,
} from "../../lib/authorization-view";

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

// The legend lists only what the tracks on screen use, in one line under
// the title (docs/mockups/Authorization · all types, tidier layout). One
// dashed "Not started" swatch covers OPT and CPT; it reads "Not set or not
// started" when a CPT row has no schedule.
function legendItems(model: TimelineModel): { kind: string; text: string }[] {
  const types = model.tracks.map((t) => t.type);
  const items: { kind: string; text: string }[] = [];
  if (types.includes("opt") || types.includes("stem_opt")) {
    items.push(
      { kind: "employed", text: "Employed" },
      { kind: "unemployed", text: "Unemployed (counts)" },
    );
  }
  if (types.includes("cpt"))
    items.push(
      { kind: "cpt_full", text: "Full-time CPT" },
      { kind: "cpt_part", text: "Part-time CPT" },
    );
  if (types.includes("pre_completion_opt"))
    items.push({ kind: "pre_completion", text: "Pre-completion OPT" });
  if (types.some((t) => t === "opt" || t === "stem_opt" || t === "cpt")) {
    items.push({
      kind: "not_started",
      text: model.unsetCpt ? "Not set or not started" : "Not started",
    });
  }
  return items;
}

// Tracks of periods over time, with a Today marker. Drawn with SVG and
// percentage positions; screen readers get the same facts as a list.
// By width (responsive slice 4): on a phone each track's label sits above its
// bar inside the chart, so the bars get the card's full width; on tablet and
// desktop the labels are a column on the left. On phone and tablet the range
// control is the shared two-part switch (as Board | Table).
export function TimelineCard({
  model,
  mode,
  onMode,
  size = "desktop",
}: {
  model: TimelineModel;
  mode: TimelineMode;
  onMode: (mode: TimelineMode) => void;
  size?: LayoutSize;
}) {
  const labelsAbove = size === "phone";
  // Phone rows leave room for the label (14px) above the bar.
  const labelSpace = labelsAbove ? 16 : 0;
  const rowHeight = 40 + labelSpace;
  const top = 26;
  const height = top + model.tracks.length * rowHeight + 28;
  const [chartRef, width] = useWidth<SVGSVGElement>();
  const ticks = placeAxisLabels(
    model.ticks.map((t) => t.left),
    width,
  );
  const [todayLabel] = placeAxisLabels([model.today], width, 44);
  return (
    <section
      className="panel auth-timeline"
      aria-labelledby="auth-timeline-title"
    >
      <div className="auth-card-head">
        <h2 id="auth-timeline-title">Timeline</h2>
        {model.aroundPossible && (
          <div className={size === "desktop" ? "auth-window" : "auth-window view-toggle"} role="group" aria-label="Timeline range">
            <button
              type="button"
              className="auth-window-option"
              aria-pressed={mode === "around"}
              onClick={() => onMode("around")}
            >
              Around today
            </button>
            <button
              type="button"
              className="auth-window-option"
              aria-pressed={mode === "all"}
              onClick={() => onMode("all")}
            >
              Show everything
            </button>
          </div>
        )}
      </div>
      <ul className="auth-legend" aria-hidden="true">
        {legendItems(model).map((item) => (
          <li key={item.kind}>
            <span className={`auth-swatch auth-swatch--${item.kind}`} />
            {item.text}
          </li>
        ))}
      </ul>
      <div className={labelsAbove ? "auth-timeline-body auth-timeline-body--stacked" : "auth-timeline-body"}>
        {!labelsAbove && (
          <ul className="auth-timeline-labels" aria-hidden="true">
            {model.tracks.map((track, i) => (
              <li
                key={track.type}
                className={`auth-timeline-label auth-timeline-label--${i}`}
              >
                {track.label}
              </li>
            ))}
          </ul>
        )}
        <svg
          ref={chartRef}
          className="auth-timeline-chart"
          width="100%"
          height={height}
          aria-hidden="true"
        >
          {model.tracks.map((track, i) => {
            const y = top + i * rowHeight + labelSpace;
            return (
              <g key={track.type}>
                {labelsAbove && (
                  <text className="auth-track-label" x="0" y={y - 2}>
                    {track.label}
                  </text>
                )}
                <line
                  className="auth-timeline-rule"
                  x1="0"
                  x2="100%"
                  y1={y + rowHeight - 6}
                  y2={y + rowHeight - 6}
                />
                {track.segments.map((s) => (
                  <g key={`${s.kind}-${s.start}`}>
                    <rect
                      className={`auth-seg auth-seg--${s.kind}`}
                      x={`${s.left}%`}
                      y={y + 4}
                      width={`${s.width}%`}
                      height={22}
                      rx={8}
                    />
                    {/* Cut off by the window: it goes on past this edge. */}
                    {s.cutEnd && (
                      <text
                        className="auth-cut"
                        x={`${s.left + s.width}%`}
                        dx={-8}
                        y={y + 20}
                        textAnchor="end"
                      >
                        ›
                      </text>
                    )}
                    {s.cutStart && (
                      <text
                        className="auth-cut"
                        x={`${s.left}%`}
                        dx={8}
                        y={y + 20}
                      >
                        ‹
                      </text>
                    )}
                  </g>
                ))}
              </g>
            );
          })}
          <line
            className="auth-today"
            x1={`${model.today}%`}
            x2={`${model.today}%`}
            y1={top - 6}
            y2={height - 26}
          />
          {todayLabel!.visible && (
            <text
              className="auth-today-label"
              x={`${model.today}%`}
              y={top - 10}
              textAnchor={todayLabel!.anchor}
            >
              Today
            </text>
          )}
          {model.ticks.map((t, i) =>
            ticks[i]!.visible ? (
              <text
                key={t.day}
                className="auth-tick"
                x={`${t.left}%`}
                y={height - 6}
                textAnchor={ticks[i]!.anchor}
              >
                {t.label}
              </text>
            ) : null,
          )}
        </svg>
      </div>
      {mode === "around" && (
        <p className="auth-small auth-timeline-note">
          {timelineNote(model)}
          {(model.hiddenBefore.length > 0 || model.hiddenAfter.length > 0) && (
            <>
              {" "}
              <button
                type="button"
                className="link-button"
                onClick={() => onMode("all")}
              >
                Show everything
              </button>
            </>
          )}
        </p>
      )}
      <ul className="visually-hidden">
        {model.tracks.flatMap((track) =>
          track.segments.map((s) => (
            <li key={`${track.type}-${s.kind}-${s.start}`}>
              {TYPE_LABELS[track.type]}: {formatRange(s.start, s.end)},{" "}
              {KIND_TEXT[s.kind]}
              {s.cutStart || s.cutEnd
                ? ", continues outside the range shown"
                : ""}
            </li>
          )),
        )}
      </ul>
    </section>
  );
}
