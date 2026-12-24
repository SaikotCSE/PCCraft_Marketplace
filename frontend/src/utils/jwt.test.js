import { expect, it } from 'vitest';

import { secondsLeft } from './jwt';

const token = (payload) =>
  `h.${btoa(JSON.stringify(payload)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')}.s`;
const now = Date.now() / 1000;

it('says how long a token is good for', () => {
  expect(secondsLeft(token({ exp: now + 60, name: 'রহিম'.length }))).toBeCloseTo(60, 0);
  expect(secondsLeft(token({ exp: now - 60 }))).toBe(0);
});

it.each([null, undefined, '', 'x.y.z', token({})])('treats %s as no token', (value) => {
  expect(secondsLeft(value)).toBe(0);
});
