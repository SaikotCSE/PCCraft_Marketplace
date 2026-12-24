import { expect, it } from 'vitest';

import { cartLineTotal, cartSubtotal, formatPrice, initialsOf, truncate } from './formatters';

it.each([
  [125000, '৳\u00a0125,000.00'],
  ['99.5', '৳\u00a099.50'],
  [0, '৳\u00a00.00'],
  [null, '৳\u00a00.00'],
  ['?', '৳\u00a00.00'],
])('writes %j as a price', (amount, text) => {
  // Browsers group either way: 125,000 or 1,25,000.
  expect(formatPrice(amount).replace('1,25,000', '125,000')).toBe(text);
});

it('adds up a cart from server rows and local rows', () => {
  const rows = [
    { quantity: 2, item_total: '300.00' },
    { quantity: 3, product: { effective_price: '50.00', base_price: '80.00' } },
    { quantity: 1, product: { base_price: '20.00' } },
  ];
  expect(rows.map(cartLineTotal)).toEqual([300, 150, 20]);
  expect(cartSubtotal(rows)).toBe(470);
  expect(cartSubtotal(undefined)).toBe(0);
});

it('takes the initials of the first two names', () => {
  expect(initialsOf('rahim uddin khan')).toBe('RU');
  expect(initialsOf('')).toBe('');
});

it('cuts long text at a whole character', () => {
  expect(truncate('Motherboard', 6)).toBe('Mothe…');
  expect(truncate('GPU', 6)).toBe('GPU');
});
