// TrendChart — one amount per day, as a line over a light wash.
//
// The pointer picks the nearest day, and so do the arrow keys once the chart
// has the focus. The table below it has the same numbers.
import { useState } from 'react';

import { useElementWidth } from '@hooks/useElementWidth';
import { niceTicks, tickLabel } from '@utils/chartScale';

const HEIGHT = 240;
const PAD = { top: 12, right: 24, bottom: 28, left: 52 };
/** Room for one date under the chart. */
const DATE_WIDTH = 84;

const show = (date, options) =>
  new Date(`${date}T00:00`).toLocaleDateString('en-BD', options);
const shortDate = (date) => show(date, { month: 'short', day: 'numeric' });
const longDate = (date) => show(date, { weekday: 'short', month: 'short', day: 'numeric' });

const KEYS = {
  ArrowLeft: (i) => i - 1,
  ArrowRight: (i) => i + 1,
  Home: () => 0,
  End: () => Infinity,
};

/**
 * @param {object} props
 * @param {{ date: string, value: number, note?: string }[]} props.points
 *   one per day, oldest first
 * @param {string} props.label  what the amounts are, e.g. "Revenue per day"
 * @param {(value: number) => string} props.format
 * @param {string} [props.unit]  goes before the numbers of the axis
 */
const TrendChart = ({ points, label, format, unit = '' }) => {
  const [ref, width] = useElementWidth(640);
  const [picked, setPicked] = useState(null);

  const values = points.map(({ value }) => value);
  const ticks = niceTicks(Math.min(...values), Math.max(...values));
  const [low, high] = [ticks[0], ticks.at(-1)];
  const innerWidth = width - PAD.left - PAD.right;
  const innerHeight = HEIGHT - PAD.top - PAD.bottom;
  const last = points.length - 1;
  const x = (i) => PAD.left + (last > 0 ? (i / last) * innerWidth : innerWidth / 2);
  const y = (value) => PAD.top + ((high - value) / (high - low)) * innerHeight;

  const line = points.map(({ value }, i) => `${i ? 'L' : 'M'}${x(i)} ${y(value)}`).join('');
  const wash = `${line}L${x(last)} ${y(0)}L${x(0)} ${y(0)}Z`;
  // Counted from the end, so that the latest day has its date.
  const everyNth = Math.ceil(points.length / Math.max(2, Math.floor(innerWidth / DATE_WIDTH)));

  // Another time range may be shorter than the day that was picked.
  const at = picked === null ? null : Math.min(picked, last);
  const point = points[at];

  const pickNearest = (event) => {
    const { left } = event.currentTarget.getBoundingClientRect();
    const i = Math.round(((event.clientX - left - PAD.left) / innerWidth) * last);
    setPicked(Math.min(Math.max(i, 0), last));
  };
  const pickByKey = (event) => {
    const next = KEYS[event.key]?.(at ?? last);
    if (next === undefined) return;
    event.preventDefault();
    setPicked(Math.min(Math.max(next, 0), last));
  };

  return (
    <div>
      <div ref={ref} className="relative">
        <svg
          viewBox={`0 0 ${width} ${HEIGHT}`}
          width="100%"
          height={HEIGHT}
          role="img"
          aria-label={`${label}. Use the arrow keys to go through the days.`}
          tabIndex={0}
          onPointerMove={pickNearest}
          onPointerDown={pickNearest}
          onPointerLeave={(event) => event.pointerType === 'mouse' && setPicked(null)}
          onKeyDown={pickByKey}
          onFocus={() => setPicked((current) => current ?? last)}
          onBlur={() => setPicked(null)}
          className="block touch-pan-y rounded-lg text-accent-500 outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
        >
          {ticks.map((tick) => (
            <g key={tick}>
              <line
                x1={PAD.left}
                x2={width - PAD.right}
                y1={y(tick)}
                y2={y(tick)}
                className="stroke-surface-300"
              />
              <text
                x={PAD.left - 8}
                y={y(tick) + 4}
                textAnchor="end"
                className="fill-text-secondary text-[11px] tabular-nums"
              >
                {unit}
                {tickLabel(tick, ticks)}
              </text>
            </g>
          ))}
          {points.map(
            ({ date }, i) =>
              (last - i) % everyNth === 0 && (
                <text
                  key={date}
                  x={x(i)}
                  y={HEIGHT - 8}
                  textAnchor="middle"
                  className="fill-text-secondary text-[11px]"
                >
                  {shortDate(date)}
                </text>
              ),
          )}
          <path d={wash} fill="currentColor" fillOpacity="0.1" />
          <path
            d={line}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {point && (
            <>
              <line
                x1={x(at)}
                x2={x(at)}
                y1={PAD.top}
                y2={HEIGHT - PAD.bottom}
                className="stroke-text-secondary"
                strokeOpacity="0.5"
              />
              <circle
                cx={x(at)}
                cy={y(point.value)}
                r="5"
                fill="currentColor"
                strokeWidth="2"
                className="stroke-surface"
              />
            </>
          )}
        </svg>
        <div aria-live="polite">
          {point && (
            <div
              style={{ left: Math.min(Math.max(x(at), 84), width - 84) }}
              className="pointer-events-none absolute top-0 -translate-x-1/2 whitespace-nowrap rounded-lg border border-border bg-surface px-3 py-2 shadow-elev-md"
            >
              <p className="text-sm font-semibold text-text-primary">{format(point.value)}</p>
              <p className="text-xs text-text-secondary">
                {longDate(point.date)}
                {point.note && ` · ${point.note}`}
              </p>
            </div>
          )}
        </div>
      </div>

      <details className="mt-1 text-xs">
        <summary className="cursor-pointer font-medium text-text-secondary hover:text-accent-600">
          Show as a table
        </summary>
        <div
          role="group"
          aria-label={label}
          tabIndex={0}
          className="mt-2 max-h-60 overflow-y-auto rounded-lg border border-border"
        >
          <table className="w-full">
            <thead className="sticky top-0 bg-bg-muted text-left">
              <tr>
                <th scope="col" className="px-3 py-2 font-semibold">
                  Day
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  {label}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {[...points].reverse().map(({ date, value }) => (
                <tr key={date}>
                  <td className="px-3 py-1.5 text-text-secondary">{longDate(date)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums text-text-primary">
                    {format(value)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
};

export default TrendChart;
