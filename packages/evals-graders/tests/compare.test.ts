import { describe, it, expect } from 'vitest';
import { canonical, changedKeys, sameValue, unchanged } from '../src/compare.js';

describe('canonical / sameValue', () => {
  it('ignores key order at every depth', () => {
    expect(sameValue({ a: 1, b: { c: 2, d: [{ x: 1, y: 2 }] } }, { b: { d: [{ y: 2, x: 1 }], c: 2 }, a: 1 })).toBe(
      true,
    );
  });

  it('keeps array order', () => {
    expect(sameValue([1, 2], [2, 1])).toBe(false);
    expect(canonical([{ b: 1, a: 2 }])).toEqual([{ a: 2, b: 1 }]);
  });

  it('tells different values apart, including null, missing and empty', () => {
    expect(sameValue({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameValue({ a: null }, { a: '' })).toBe(false);
    expect(sameValue({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(sameValue(undefined, null)).toBe(false);
    expect(sameValue('x', 'x')).toBe(true);
  });
});

describe('changedKeys', () => {
  it('returns sorted keys that differ, including added and removed ones', () => {
    expect(changedKeys({ b: 1, a: 1, gone: 1 }, { a: 2, b: 1, added: 1 })).toEqual(['added', 'a', 'gone'].sort());
  });

  it('skips ignored keys and nested key order', () => {
    expect(changedKeys({ a: 1, n: { x: 1, y: 2 } }, { a: 2, n: { y: 2, x: 1 } }, ['a'])).toEqual([]);
  });
});

describe('unchanged', () => {
  it('passes when nothing outside ignore changed', () => {
    expect(unchanged('Theme', { a: 1, b: 1 }, { a: 1, b: 2 }, ['b'])).toBe(true);
  });

  it('names the changed keys but not their values', () => {
    const result = unchanged('Branding', { a: 'secret-old', b: 1 }, { a: 'secret-new', b: 2 });
    expect(result).toBe('Branding was modified: a, b');
  });
});
