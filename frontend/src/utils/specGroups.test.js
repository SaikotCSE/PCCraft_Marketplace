import { describe, expect, it } from 'vitest';
import { groupSpecs, MORE } from './specGroups';

describe('groupSpecs', () => {
  it('sorts the same key by what it means in that category', () => {
    const section = (keys, slug) =>
      Object.fromEntries(groupSpecs(keys, slug).flatMap((s) => s.keys.map((key) => [key, s.title])));

    expect(section(['capacity_gb'], 'ram').capacity_gb).toBe('Memory');
    expect(section(['capacity_gb'], 'ssd').capacity_gb).toBe('Drive');
    expect(section(['chipset'], 'motherboard').chipset).toBe('Board');
    expect(section(['boost_clock_ghz'], 'cpu').boost_clock_ghz).toBe('Processor');
  });

  it('never loses a spec that it does not know', () => {
    const sections = groupSpecs(['socket', 'made_in'], 'cpu');
    expect(sections.at(-1)).toEqual({ title: MORE, keys: ['made_in'] });
    expect(sections.flatMap((s) => s.keys)).toHaveLength(2);
  });

  it('keeps small and unknown categories in one table', () => {
    expect(groupSpecs(['dpi_max', 'sensor'], 'mouse')).toEqual([
      { title: null, keys: ['dpi_max', 'sensor'] },
    ]);
    expect(groupSpecs(['a'], undefined)).toEqual([{ title: null, keys: ['a'] }]);
  });
});
