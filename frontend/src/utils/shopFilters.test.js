import { describe, expect, it } from 'vitest';

import { activeFilters, filterChips, valuesOf, withChanges, withoutFilters } from './shopFilters';

const query = (text) => new URLSearchParams(text);
const after = (text, changes) => decodeURIComponent(withChanges(query(text), changes).toString());

describe('changing a filter', () => {
  it('sets it and goes back to the first page', () => {
    expect(after('page=3&sort=newest', { min_price: '500' })).toBe('sort=newest&min_price=500');
  });

  it('takes it out again with an empty value', () => {
    expect(after('min_price=500&in_stock=true', { min_price: '' })).toBe('in_stock=true');
  });

  it('writes brands with commas and repeats specs', () => {
    expect(after('', { brand: ['asus', 'msi'] })).toBe('brand=asus,msi');
    expect(after('', { spec__socket: ['AM4', 'AM5'] })).toBe('spec__socket=AM4&spec__socket=AM5');
  });

  it('drops the specs when the category changes', () => {
    expect(after('category=cpu&spec__socket=AM5&brand=amd', { category: 'gpu' })).toBe(
      'brand=amd&category=gpu',
    );
  });

  it('keeps the filters when only the page changes', () => {
    expect(after('category=cpu&spec__socket=AM5', { page: 2 })).toBe(
      'category=cpu&spec__socket=AM5&page=2',
    );
  });
});

it('reads what is chosen', () => {
  expect(valuesOf(query('brand=asus,msi'), 'brand')).toEqual(['asus', 'msi']);
  expect(valuesOf(query('spec__socket=AM4&spec__socket=AM5'), 'spec__socket')).toEqual(['AM4', 'AM5']);
  expect(valuesOf(query(''), 'brand')).toEqual([]);
});

it('knows filters from everything else in the address', () => {
  const names = activeFilters(query('sort=newest&page=2&utm_source=x&brand=&in_stock=true'));
  expect(names).toEqual([['in_stock', 'true']]);
});

it('clears the filters but not the search or the sorting', () => {
  const cleared = withoutFilters(query('q=ryzen&sort=newest&category=cpu&spec__socket=AM5&page=2'));
  expect(cleared.toString()).toBe('q=ryzen&sort=newest');
});

describe('the labels of the filters that are set', () => {
  const category = {
    name: 'Processors',
    spec_template: [
      { key: 'socket', label: 'Socket' },
      { key: 'cores', label: 'Cores' },
      { key: 'igpu', label: 'Built-in graphics' },
    ],
  };
  const labels = (text) =>
    filterChips(query(text), { category, brands: { amd: 'AMD' } }).map((chip) => chip.label);

  it('names everything in words', () => {
    expect(labels('category=cpu&brand=amd&spec__socket=AM5&spec__igpu=true&in_stock=true')).toEqual([
      'Processors', 'AMD', 'Socket: AM5', 'Built-in graphics: Yes', 'In stock',
    ]);
  });

  it('shows a range as one label', () => {
    expect(labels('category=cpu&spec__cores__gte=6&spec__cores__lte=12')).toContain('Cores: 6 – 12');
    expect(labels('category=cpu&spec__cores__gte=6')).toContain('Cores: from 6');
  });

  it('leaves out specs that the category does not have', () => {
    expect(labels('category=cpu&spec__wings=2')).toEqual(['Processors']);
  });

  it('comes with the change that removes just that filter', () => {
    const chosen = query('category=cpu&spec__socket=AM4&spec__socket=AM5');
    const chip = filterChips(chosen, { category }).find((one) => one.label === 'Socket: AM4');
    expect(withChanges(chosen, chip.changes).toString()).toBe('category=cpu&spec__socket=AM5');
  });
});
