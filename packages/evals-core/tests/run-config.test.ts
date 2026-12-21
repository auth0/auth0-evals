import { describe, it, expect } from 'vitest';
import { RUN_CONFIGS, runConfigName, parseConfigs, configSkipReason } from '../src/run-config.js';
import { EvalConfigError } from '../src/errors.js';

describe('runConfigName', () => {
  it('names every configuration from mode and tools', () => {
    expect(runConfigName('baseline', ['skills'])).toBe('baseline');
    expect(runConfigName('agent', [])).toBe('agent');
    expect(runConfigName('agent', ['skills'])).toBe('agent+skills');
    expect(runConfigName('agent', ['mcp'])).toBe('agent+mcp');
    expect(runConfigName('agent', ['skills', 'mcp'])).toBe('agent+mcp+skills');
    expect(runConfigName('agent', ['mcp', 'skills'])).toBe('agent+mcp+skills');
  });

  it('only produces names listed in RUN_CONFIGS', () => {
    for (const tools of [[], ['skills'], ['mcp'], ['skills', 'mcp']]) {
      expect(RUN_CONFIGS).toContain(runConfigName('agent', tools));
    }
  });
});

describe('parseConfigs', () => {
  it('returns undefined when the field is absent', () => {
    expect(parseConfigs(undefined, 'e', 'PROMPT.md')).toBeUndefined();
  });

  it('parses bracketed and bare lists', () => {
    expect(parseConfigs('[agent+skills]', 'e', 'p')).toEqual(['agent+skills']);
    expect(parseConfigs('agent, agent+skills', 'e', 'p')).toEqual(['agent', 'agent+skills']);
  });

  it('throws naming the eval for an unknown config', () => {
    expect(() => parseConfigs('[agent+skils]', 'my_eval', 'p')).toThrow(EvalConfigError);
    expect(() => parseConfigs('[agent+skils]', 'my_eval', 'p')).toThrow(/my_eval.*agent\+skils/);
  });

  it('throws on an empty list', () => {
    expect(() => parseConfigs('[]', 'my_eval', 'p')).toThrow(/my_eval.*at least one/);
  });
});

describe('configSkipReason', () => {
  it('runs everywhere when configs is absent', () => {
    expect(configSkipReason(undefined, 'baseline', [])).toBeUndefined();
  });

  it('matches exactly: agent+mcp+skills is not agent+skills', () => {
    expect(configSkipReason(['agent+skills'], 'agent', ['skills'])).toBeUndefined();
    expect(configSkipReason(['agent+skills'], 'agent', ['mcp', 'skills'])).toContain('agent+mcp+skills');
    expect(configSkipReason(['agent+skills'], 'agent', [])).toContain('agent+skills');
    expect(configSkipReason(['agent+skills'], 'baseline', [])).toContain('baseline');
  });
});
