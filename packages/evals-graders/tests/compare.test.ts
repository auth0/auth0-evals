import { describe, it, expect } from 'vitest';
import {
  addedPaths,
  canonical,
  changedKeys,
  changedPaths,
  restorePatch,
  sameValue,
  unchanged,
} from '../src/compare.js';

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

describe('changedPaths', () => {
  it('names a changed entry inside an object, not the whole object', () => {
    expect(changedPaths({ flags: { a: 1, b: 2 }, name: 'x' }, { flags: { a: 1, b: 3 }, name: 'x' })).toEqual([
      'flags.b',
    ]);
  });

  it('names added and removed entries inside an object', () => {
    expect(changedPaths({ flags: { a: 1 } }, { flags: { a: 1, added: true } })).toEqual(['flags.added']);
    expect(changedPaths({ flags: { a: 1, gone: 1 } }, { flags: { a: 1 } })).toEqual(['flags.gone']);
  });

  it('names the top-level key when a side is not a plain object', () => {
    expect(changedPaths({ a: [1], b: null, c: { x: 1 } }, { a: [2], b: { x: 1 }, c: 'str' })).toEqual(['a', 'b', 'c']);
  });

  it('returns nothing for equal content in a different key order', () => {
    expect(changedPaths({ flags: { a: 1, b: 2 } }, { flags: { b: 2, a: 1 } })).toEqual([]);
  });
});

describe('restorePatch', () => {
  const saved = { name: 'a', flags: { x: 1, y: 2 }, list: [1] };

  it('sends only the entries that differ, and an entry of an object on its own', () => {
    const current = { name: 'b', flags: { x: 1, y: 9 }, list: [2] };
    expect(restorePatch(saved, current)).toEqual({ name: 'a', flags: { y: 2 }, list: [1] });
  });

  it('sends nothing when nothing differs', () => {
    expect(restorePatch(saved, structuredClone(saved))).toEqual({});
  });

  it('skips the paths it is told to', () => {
    const current = { name: 'a', flags: { x: 1, y: 2, seeded: true }, list: [1] };
    expect(restorePatch(saved, current, ['flags.seeded'])).toEqual({});
    expect(restorePatch(saved, { ...current, name: 'b' }, ['name'])).toEqual({});
  });

  it('leaves out keys and entries that were not saved, because a PATCH cannot remove them', () => {
    const current = { name: 'a', flags: { x: 1, y: 2, added: true }, list: [1], extra: 1 };
    expect(restorePatch(saved, current)).toEqual({});
  });

  it('puts back an entry the run removed', () => {
    expect(restorePatch(saved, { name: 'a', flags: { x: 1 }, list: [1] })).toEqual({ flags: { y: 2 } });
  });
});

describe('changedPaths with a group only one side has', () => {
  it('names the entries of the group, not the whole group', () => {
    expect(changedPaths({ a: 1 }, { a: 1, flags: { x: true } })).toEqual(['flags.x']);
    expect(changedPaths({ a: 1, flags: { x: true } }, { a: 1 })).toEqual(['flags.x']);
  });

  it('still names the top-level key for a non-object value', () => {
    expect(changedPaths({ a: 1 }, { a: 1, b: 'x' })).toEqual(['b']);
  });
});

describe('addedPaths', () => {
  it('lists entries that are new, not ones whose value changed', () => {
    const before = { name: 'a', flags: { x: false } };
    const after = { name: 'b', flags: { x: true, added: true }, top: 1 };
    expect(addedPaths(before, after)).toEqual(['flags.added', 'top']);
  });

  it('lists the entries of a group that did not exist before', () => {
    expect(addedPaths({ a: 1 }, { a: 1, flags: { x: true } })).toEqual(['flags.x']);
  });

  it('does not list entries that were removed', () => {
    expect(addedPaths({ flags: { x: 1, y: 2 } }, { flags: { x: 1 } })).toEqual([]);
  });

  it('returns nothing when nothing changed', () => {
    expect(addedPaths({ flags: { x: 1 } }, { flags: { x: 1 } })).toEqual([]);
  });
});
