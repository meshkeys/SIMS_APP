import type { IndicatorValue } from '@sims/contracts';
import { type MouseEvent, useState } from 'react';
import { formatDate, formatDayMonth } from '@/lib/format';
import { formatIndicatorValue } from './labels';

const WIDTH = 640;
const HEIGHT = 220;
const PAD = { top: 16, right: 20, bottom: 28, left: 64 };
const NUMBER = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 });

/** Up to five round tick values covering [min, max]. */
function ticks(min: number, max: number): number[] {
  if (min === max) {
    const pad = Math.abs(min) * 0.05 || 1;
    min -= pad;
    max += pad;
  }
  const raw = (max - min) / 4;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step =
    [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= raw) ??
    10 * magnitude;
  const first = Math.floor(min / step) * step;
  const out: number[] = [];
  for (let v = first; v <= max + step * 0.5; v += step) out.push(v);
  return out;
}

/**
 * An indicator's values over time: one line, the latest point marked, a
 * readout on hover. The values table beside it carries the same figures for
 * screen readers. Rates are drawn on their own range, not from zero, so a
 * move of a few points shows.
 */
export function IndicatorChart({
  values,
  unit,
  name,
}: {
  /** Newest first, as the API sends them. */
  values: IndicatorValue[];
  unit: string;
  name: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const points = [...values].reverse();
  if (points.length < 2) return null;

  const times = points.map((p) => Date.parse(`${p.date}T00:00:00Z`));
  const first = times[0]!;
  const last = times.at(-1)!;
  const scale = ticks(
    Math.min(...points.map((p) => p.value)),
    Math.max(...points.map((p) => p.value)),
  );
  const low = scale[0]!;
  const high = scale.at(-1)!;
  const x = (t: number) =>
    PAD.left +
    ((t - first) / Math.max(1, last - first)) * (WIDTH - PAD.left - PAD.right);
  const y = (v: number) =>
    PAD.top +
    (1 - (v - low) / Math.max(1e-12, high - low)) *
      (HEIGHT - PAD.top - PAD.bottom);
  const line = points.map((p, i) => `${x(times[i]!)},${y(p.value)}`).join(' ');
  const dateTicks = points.filter(
    (_, i) => i % Math.ceil(points.length / 5) === 0 || i === points.length - 1,
  );
  const latest = points.at(-1)!;
  const earliest = points[0]!;
  const summary = `${name}: ${formatIndicatorValue(latest.value, unit)} on ${formatDate(latest.date)}, from ${formatIndicatorValue(earliest.value, unit)} on ${formatDate(earliest.date)}.`;

  /** The nearest point to the pointer, so hovering anywhere works. */
  const onMove = (event: MouseEvent<SVGRectElement>) => {
    const box = event.currentTarget.ownerSVGElement!.getBoundingClientRect();
    const px = ((event.clientX - box.left) / box.width) * WIDTH;
    let nearest = 0;
    times.forEach((t, i) => {
      if (Math.abs(x(t) - px) < Math.abs(x(times[nearest]!) - px)) nearest = i;
    });
    setHover(nearest);
  };
  const shown = hover === null ? null : points[hover]!;
  const shownX = hover === null ? 0 : x(times[hover]!);
  const label = shown
    ? `${formatDate(shown.date)}: ${formatIndicatorValue(shown.value, unit)}`
    : '';
  const labelWidth = label.length * 6.4 + 16;
  const labelX = Math.min(
    Math.max(shownX - labelWidth / 2, PAD.left),
    WIDTH - PAD.right - labelWidth,
  );

  return (
    <figure className="m-0">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="h-auto w-full"
        // Inline SVG drawing: role="img" is the correct way to name it.
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
        role="img"
        aria-label={summary}
      >
        {scale.map((v) => (
          <g key={v}>
            <line
              x1={PAD.left}
              x2={WIDTH - PAD.right}
              y1={y(v)}
              y2={y(v)}
              className="stroke-border"
            />
            <text
              x={PAD.left - 8}
              y={y(v) + 4}
              textAnchor="end"
              className="tabular fill-ink-subtle text-[10px]"
            >
              {NUMBER.format(v)}
              {unit === '%' ? '%' : ''}
            </text>
          </g>
        ))}
        {dateTicks.map((p) => (
          <text
            key={p.date}
            x={x(Date.parse(`${p.date}T00:00:00Z`))}
            y={HEIGHT - 8}
            textAnchor="middle"
            className="fill-ink-subtle text-[10px]"
          >
            {formatDayMonth(p.date)}
          </text>
        ))}
        <polyline
          points={line}
          fill="none"
          className="stroke-primary"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        {/* The latest value, ringed in the surface colour so it stands off the line. */}
        <circle
          cx={x(last)}
          cy={y(latest.value)}
          r="4.5"
          strokeWidth="2"
          className="fill-primary stroke-surface"
        />
        {/* Pointer readout only; the values table carries every figure. */}
        <rect
          x={PAD.left}
          y={PAD.top}
          width={WIDTH - PAD.left - PAD.right}
          height={HEIGHT - PAD.top - PAD.bottom}
          fill="transparent"
          onMouseMove={onMove}
          onMouseLeave={() => setHover(null)}
        />
        {shown && (
          <g pointerEvents="none">
            <line
              x1={shownX}
              x2={shownX}
              y1={PAD.top}
              y2={HEIGHT - PAD.bottom}
              className="stroke-ink-subtle"
              strokeDasharray="3 3"
            />
            <circle
              cx={shownX}
              cy={y(shown.value)}
              r="4.5"
              strokeWidth="2"
              className="fill-primary stroke-surface"
            />
            <rect
              x={labelX}
              y={2}
              width={labelWidth}
              height={20}
              rx={4}
              className="fill-surface stroke-border"
            />
            <text
              x={labelX + labelWidth / 2}
              y={16}
              textAnchor="middle"
              className="tabular fill-ink text-[11px] font-medium"
            >
              {label}
            </text>
          </g>
        )}
      </svg>
      <figcaption className="mt-2 text-xs text-ink-muted">
        {unit === '%' ? 'Percent' : unit}, {points.length} values. Hover to
        read one; every value is in the table below.
      </figcaption>
    </figure>
  );
}
