import { expect, it } from 'vitest';

import { niceTicks, tickLabel } from './chartScale';

it.each([
  [0, 7300, [0, 2000, 4000, 6000, 8000]],
  [0, 3, [0, 1, 2, 3]],
  [0, 100, [0, 25, 50, 75, 100]],
  [0, 0, [0, 0.25, 0.5, 0.75, 1]],
])('covers %d to %d with round numbers', (min, max, ticks) => {
  expect(niceTicks(min, max)).toEqual(ticks);
});

it('goes below zero when there were more refunds than sales', () => {
  const ticks = niceTicks(-1200, 3000);
  expect(ticks[0]).toBeLessThanOrEqual(-1200);
  expect(ticks).toContain(0);
  expect(ticks.at(-1)).toBeGreaterThanOrEqual(3000);
});

it('shortens the labels only for large numbers', () => {
  expect(tickLabel(2000, [0, 2000, 4000])).toBe('2,000');
  expect(tickLabel(20_000, [0, 20_000, 40_000])).toBe('20K');
  expect(tickLabel(1_500_000, [0, 1_500_000])).toBe('1.5M');
});
