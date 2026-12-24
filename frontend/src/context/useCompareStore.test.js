import { beforeEach, expect, it } from 'vitest';

import { MAX_COMPARED, useCompareStore } from './useCompareStore';

const compare = () => useCompareStore.getState();
const product = (id, slug = 'cpu') => ({
  id, slug: `p-${id}`, name: `Product ${id}`, category: { slug, name: slug.toUpperCase() }, base_price: '9',
});

beforeEach(() => compare().clear());

it('adds a product and takes it out again', () => {
  expect(compare().toggle(product(1))).toBeNull();
  expect(compare().has(1)).toBe(true);
  expect(compare().items[0]).not.toHaveProperty('base_price');
  expect(compare().toggle(product(1))).toBeNull();
  expect(compare().items).toEqual([]);
});

it('compares products of one category only', () => {
  compare().toggle(product(1));
  expect(compare().toggle(product(2, 'gpu'))).toContain('“CPU”');
  expect(compare().items).toHaveLength(1);
});

it('stops at the most that fit on a page', () => {
  for (let id = 1; id <= MAX_COMPARED; id += 1) compare().toggle(product(id));
  expect(compare().toggle(product(9))).toContain(`up to ${MAX_COMPARED}`);
  expect(compare().items).toHaveLength(MAX_COMPARED);
});
