// chartScale — round numbers for the axis of a chart.

/**
 * Evenly spaced round values that cover everything from `min` (or 0) to
 * `max`: 0, 2,000, 4,000, 6,000.
 * @param {number} steps  about how many steps there should be
 */
export const niceTicks = (min, max, steps = 4) => {
  const low = Math.min(min, 0);
  const high = max > low ? max : low + 1;
  const rough = (high - low) / steps;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].find((factor) => factor * power >= rough) * power;
  const first = Math.floor(low / step);
  const last = Math.ceil(high / step);
  return Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);
};

const compact = new Intl.NumberFormat('en', { notation: 'compact' });

/** In full while the axis stays below 10,000, otherwise 20K, 1.5M. */
export const tickLabel = (value, ticks) =>
  ticks.at(-1) < 10_000 ? value.toLocaleString('en') : compact.format(value);
