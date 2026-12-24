import { expect, it } from 'vitest';

import { specToText, textToSpec } from './specValues';

it.each([
  ['int', '8', 8],
  ['float', '4.70', 4.7],
  ['bool', 'true', true],
  ['bool', 'false', false],
  ['list[str]', 'DDR4, DDR5,', ['DDR4', 'DDR5']],
  ['dict', '2.5in: 2, 3.5in: 4', { '2.5in': 2, '3.5in': 4 }],
  ['str', ' AM5 ', 'AM5'],
])('turns what was typed for a %s into its value', (type, text, value) => {
  expect(textToSpec(type, text)).toEqual(value);
});

it('stores nothing for an empty field', () => {
  expect(textToSpec('int', '  ')).toBeUndefined();
  expect(textToSpec('str', undefined)).toBeUndefined();
});

it('leaves a wrong number to the API, which explains it', () => {
  expect(textToSpec('int', 'eight')).toBe('eight');
});

it.each([
  [null, ''],
  [0, '0'],
  [false, 'false'],
  [['DDR4', 'DDR5'], 'DDR4, DDR5'],
  [{ '2.5in': 2 }, '2.5in: 2'],
])('shows %j as text to edit', (value, text) => {
  expect(specToText(value)).toBe(text);
});
