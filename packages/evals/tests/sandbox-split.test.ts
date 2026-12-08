import { describe, it, expect } from 'vitest';
import type { EvalConfig } from '@a0/evals-core';
import { withHostSplit } from '../src/sandbox/host-split.js';

const cfg = { id: 'passkeys_react', name: 'P', category: 'passkeys', path: 'p', split: 'tuning' } as EvalConfig;

describe('withHostSplit', () => {
  it("replaces the image's label with the host's", () => {
    expect(withHostSplit(cfg, 'heldout').split).toBe('heldout');
  });

  it('keeps the image label when the host sent none', () => {
    expect(withHostSplit(cfg, undefined).split).toBe('tuning');
    expect(withHostSplit(cfg, '').split).toBe('tuning');
  });

  it('throws on an unknown value instead of guessing', () => {
    expect(() => withHostSplit(cfg, 'train')).toThrow('EVALS_SPLIT');
  });

  it('does not mutate the input', () => {
    withHostSplit(cfg, 'heldout');
    expect(cfg.split).toBe('tuning');
  });
});
