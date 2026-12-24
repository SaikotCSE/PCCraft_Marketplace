import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';

import BarList from './BarList';
import TrendChart from './TrendChart';

const points = [
  { date: '2026-12-01', value: 100, note: '1 order' },
  { date: '2026-12-02', value: 0, note: '0 orders' },
  { date: '2026-12-03', value: 250, note: '2 orders' },
];

it('reads a trend out day by day with the arrow keys', () => {
  render(<TrendChart points={points} label="Revenue per day" format={(value) => `৳${value}`} unit="৳" />);
  const chart = screen.getByRole('img', { name: /Revenue per day/ });
  const said = () => document.querySelector('[aria-live=polite]').textContent;

  fireEvent.keyDown(chart, { key: 'Home' });
  expect(said()).toContain('৳100');
  expect(said()).toContain('1 order');
  fireEvent.keyDown(chart, { key: 'ArrowRight' });
  fireEvent.keyDown(chart, { key: 'ArrowRight' });
  fireEvent.keyDown(chart, { key: 'ArrowRight' }); // already at the end
  expect(said()).toContain('৳250');
});

it('has the same numbers in a table, the newest first', () => {
  render(<TrendChart points={points} label="Revenue per day" format={String} />);
  const rows = within(screen.getByRole('table', { hidden: true })).getAllByRole('row', { hidden: true });
  expect(rows.slice(1).map((row) => row.lastChild.textContent)).toEqual(['250', '0', '100']);
});

it('sums up the rows that are too many', () => {
  const rows = [4, 3, 2, 1].map((value) => ({ key: value, label: `Row ${value}`, value }));
  render(<BarList rows={rows} limit={3} share />);
  expect(screen.getAllByRole('listitem').map((row) => row.textContent)).toEqual([
    'Row 440%4', 'Row 330%3', 'Other30%3',
  ]);
});
