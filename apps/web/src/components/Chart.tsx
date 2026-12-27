import { useLayoutEffect, useRef, useState, type RefObject } from "react";

// A small chart drawn in SVG, in two kinds:
// - "bars" (Home): grouped bars, one group per bucket, the series in a fixed
//   order inside each group. Drawn in pixels from the chart's measured width,
//   so bars stay at most 24px wide and labels never overlap or scroll.
// - "line" (kept for a later Analytics page): positions in percent across.
// Positions are SVG attributes; no inline styles. The SVG is one image with
// an aria-label; a legend in words and a one-line summary sit under it.

export type ChartSeries = { key: string; label: string; values: number[] };

type Props = {
  kind: "line" | "bars";
  labels: string[];
  series: ChartSeries[];
  ariaLabel: string;
  summary?: string;
  // No data at all: faint axes and gridlines and a dashed baseline only.
  ghost?: boolean;
};

const HEIGHT = 190;
const TOP = 24; // room for a count label above the tallest bar
const BOTTOM = 152; // the baseline
const LABEL_Y = 172;
const BAR_MAX = 24;
const BAR_GAP = 2;
const RADIUS = 4;
const MANY_GROUPS = 12;
// Rough text widths, for deciding what fits (12px axis labels, 11px counts).
const AXIS_CHAR = 6.6;
const COUNT_CHAR = 6.6;
const FALLBACK_WIDTH = 560;

// Whole-number ticks, at most 4, the top at least 3: steps of 1, 2, 5, 10,
// 20, 25, 50, 100… The top is the highest count rounded up to a step.
export function barScale(max: number): { top: number; ticks: number[] } {
  const target = Math.max(3, Math.ceil(max));
  let step = 1;
  search: for (let mag = 1; ; mag *= 10) {
    for (const m of [1, 2, 2.5, 5]) {
      const s = m * mag;
      if (Number.isInteger(s) && Math.ceil(target / s) <= 3) {
        step = s;
        break search;
      }
    }
  }
  const top = Math.ceil(target / step) * step;
  return { top, ticks: Array.from({ length: top / step + 1 }, (_, i) => i * step) };
}

// The width the chart is drawn at (its container's), measured.
function useWidth(ref: RefObject<HTMLDivElement | null>): number {
  const [width, setWidth] = useState(FALLBACK_WIDTH);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setWidth(Math.round(w));
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

export function Chart({ kind, labels, series, ariaLabel, summary, ghost = false }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useWidth(ref);
  // Bars: the count labels already show the numbers, so the summary line
  // appears only when they are hidden (many groups, or they do not fit).
  // The aria-label always lists every value.
  const countsShown = kind === "bars" && !ghost && barLayout(width, labels, series).countsShown;
  return (
    <div className="chart" ref={ref}>
      <svg className="chart-svg" width="100%" height={HEIGHT} role="img" aria-label={ariaLabel}>
        {ghost ? <Ghost width={width} /> : kind === "bars" ? <Bars width={width} labels={labels} series={series} /> : <Lines labels={labels} series={series} />}
      </svg>
      {!ghost && (
        <>
          <ul className="chart-legend">
            {series.map((s) => (
              <li key={s.key} className={`chart-series--${s.key}`}>
                {kind === "bars" ? <span className={`chart-legend-square chart-legend-square--${s.key}`} aria-hidden="true" /> : <LineMark seriesKey={s.key} />}
                {s.label}
              </li>
            ))}
          </ul>
          {summary && !countsShown && <p className="chart-summary">{summary}</p>}
        </>
      )}
    </div>
  );
}

// --- Ghost ----------------------------------------------------------------------

function Ghost({ width }: { width: number }) {
  const left = 24;
  const right = width - 4;
  return (
    <>
      <line className="chart-axis--faint" x1={left} x2={left} y1={TOP} y2={BOTTOM} />
      {[TOP, (TOP + BOTTOM) / 2].map((y) => (
        <line key={y} className="chart-grid chart-grid--faint" x1={left} x2={right} y1={y} y2={y} />
      ))}
      <line className="chart-baseline--dashed" x1={left} x2={right} y1={BOTTOM} y2={BOTTOM} />
    </>
  );
}

// --- Bars -----------------------------------------------------------------------

// A bar with a 4px rounded top and a square foot on the baseline.
function barPath(x: number, y: number, w: number, h: number): string {
  const r = Math.min(RADIUS, w / 2, h);
  return `M${x},${BOTTOM} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${BOTTOM} Z`;
}

// Where everything goes, from the measured width: shared by the drawing and
// by Chart (which shows the summary line only while the counts are hidden).
function barLayout(width: number, labels: string[], series: ChartSeries[]) {
  const n = labels.length;
  const k = Math.max(1, series.length);
  const max = Math.max(0, ...series.flatMap((s) => s.values));
  const { top, ticks } = barScale(max);
  const yLabelWidth = String(top).length * AXIS_CHAR;
  const plotLeft = Math.ceil(yLabelWidth) + 10;
  const plotRight = width - 4;
  const slot = (plotRight - plotLeft) / Math.max(1, n);
  // Bars share most of their group's slot, at most 24px each, 2px apart.
  const barW = Math.max(1, Math.min(BAR_MAX, (slot * 0.78 - BAR_GAP * (k - 1)) / k));
  const groupW = k * barW + BAR_GAP * (k - 1);
  const yAt = (v: number) => BOTTOM - (v / top) * (BOTTOM - TOP);
  // Counts show only when every one fits over its bar, and never with many groups.
  const showCounts = n <= MANY_GROUPS && barW + BAR_GAP >= String(max).length * COUNT_CHAR;
  // Axis labels: every other one past 12 groups, and more spaced if still too tight.
  const labelWidth = Math.max(0, ...labels.map((l) => l.length)) * AXIS_CHAR + 8;
  const labelStep = Math.max(n > MANY_GROUPS ? 2 : 1, Math.ceil(labelWidth / slot));
  // Visible only when there is at least one bar to put a count on.
  const countsShown = showCounts && max > 0;
  return { n, top, ticks, plotLeft, plotRight, slot, barW, groupW, yAt, showCounts, labelStep, countsShown };
}

function Bars({ width, labels, series }: { width: number; labels: string[]; series: ChartSeries[] }) {
  const { ticks, plotLeft, plotRight, slot, barW, groupW, yAt, showCounts, labelStep } = barLayout(width, labels, series);

  return (
    <>
      {ticks.map((t) => (
        <g key={t}>
          {t > 0 && <line className="chart-grid" x1={plotLeft} x2={plotRight} y1={yAt(t)} y2={yAt(t)} />}
          <text className="chart-y-label" x={plotLeft - 8} y={yAt(t) + 4} textAnchor="end">
            {t}
          </text>
        </g>
      ))}
      <line className="chart-axis" x1={plotLeft} x2={plotRight} y1={BOTTOM} y2={BOTTOM} />
      {labels.map((label, i) => {
        const groupX = plotLeft + i * slot + (slot - groupW) / 2;
        return (
          <g key={i}>
            {series.map((s, j) => {
              const v = s.values[i] ?? 0;
              if (v <= 0) return null; // an empty value stays blank
              const x = groupX + j * (barW + BAR_GAP);
              const y = yAt(v);
              return (
                <g key={s.key}>
                  <path
                    className={`chart-bar chart-bar--${s.key}`}
                    d={barPath(x, y, barW, BOTTOM - y)}
                    data-group={i}
                    data-series={s.key}
                    data-value={v}
                    data-x={x}
                    data-w={barW}
                  />
                  {showCounts && (
                    <text className="chart-count" x={x + barW / 2} y={y - 4} textAnchor="middle">
                      {v}
                    </text>
                  )}
                </g>
              );
            })}
            {i % labelStep === 0 && (
              <text className="chart-x-label" x={plotLeft + (i + 0.5) * slot} y={LABEL_Y} textAnchor="middle">
                {label}
              </text>
            )}
          </g>
        );
      })}
    </>
  );
}

// --- Line (kept for later) ----------------------------------------------------------

const LEFT = 5; // percent
const RIGHT = 3; // percent
const MAX_LABELS = 8;
const pct = (n: number) => `${Math.round(n * 100) / 100}%`;

function Lines({ labels, series }: { labels: string[]; series: ChartSeries[] }) {
  const n = labels.length;
  const span = 100 - LEFT - RIGHT;
  const xAt = (i: number) => (n <= 1 ? LEFT + span / 2 : LEFT + (i / (n - 1)) * span);
  const max = Math.max(5, Math.ceil(Math.max(0, ...series.flatMap((s) => s.values)) / 5) * 5);
  const yAt = (v: number) => BOTTOM - (v / max) * (BOTTOM - TOP);
  const labelEvery = Math.ceil(n / MAX_LABELS);
  return (
    <>
      <line className="chart-grid" x1={pct(LEFT)} x2={pct(100 - RIGHT)} y1={TOP} y2={TOP} />
      <text className="chart-y-label" x="0" y={TOP + 4}>
        {max}
      </text>
      <line className="chart-axis" x1={pct(LEFT)} x2={pct(100 - RIGHT)} y1={BOTTOM} y2={BOTTOM} />
      {series.map((s) => (
        <g key={s.key} className={`chart-series chart-series--${s.key}`}>
          {s.values.slice(1).map((v, i) => (
            <line key={i} className="chart-segment" x1={pct(xAt(i))} y1={yAt(s.values[i]!)} x2={pct(xAt(i + 1))} y2={yAt(v)} />
          ))}
          {s.values.map((v, i) => (
            <svg key={i} className="chart-point" x={pct(xAt(i))} y={yAt(v)} overflow="visible">
              <Mark seriesKey={s.key} />
            </svg>
          ))}
        </g>
      ))}
      {labels.map((label, i) =>
        i % labelEvery === 0 || i === n - 1 ? (
          <text key={i} className="chart-x-label" x={pct(xAt(i))} y={LABEL_Y} textAnchor="middle">
            {label}
          </text>
        ) : null,
      )}
    </>
  );
}

// The point shape for a series: circle, square, triangle (then circle again).
function Mark({ seriesKey }: { seriesKey: string }) {
  if (seriesKey === "applied") return <rect x="-3.5" y="-3.5" width="7" height="7" />;
  if (seriesKey === "interviews") return <polygon points="0,-4.5 4.2,3.5 -4.2,3.5" />;
  return <circle r="3.8" />;
}

function LineMark({ seriesKey }: { seriesKey: string }) {
  return (
    <svg className="chart-legend-mark" width="30" height="14" aria-hidden="true" focusable="false">
      <line className="chart-segment" x1="1" x2="29" y1="7" y2="7" />
      <svg className="chart-point" x="15" y="7" overflow="visible">
        <Mark seriesKey={seriesKey} />
      </svg>
    </svg>
  );
}
