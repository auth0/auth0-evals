/**
 * Tests for parseRunConfig() validation branches.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  parseRunConfig,
  extractConfigPath,
  ALL_MODES,
  DEFAULT_MODEL,
  DEFAULT_AGENT_TYPE,
  KNOWN_AGENT_TYPES,
  KNOWN_WORKING_MODELS,
} from '../src/index.js';

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Fake eval IDs for validation tests. */
const KNOWN_EVAL_IDS = ['eval_one', 'eval_two', 'eval_three'];

/** Wraps args in the node+script prefix that Commander strips on parse(). */
function argv(...args: string[]): string[] {
  return ['node', 'run.js', ...args];
}

/** Calls parseRunConfig with the standard options. */
function parse(...args: string[]) {
  return parseRunConfig(argv(...args), { knownEvalIds: KNOWN_EVAL_IDS });
}

const VALID_EVAL_ID = KNOWN_EVAL_IDS[0];
const VALID_EVAL_ID_2 = KNOWN_EVAL_IDS[1];

// ── Setup ─────────────────────────────────────────────────────────────────────

let savedKey: string | undefined;

beforeEach(() => {
  savedKey = process.env.LLM_API_KEY;
  process.env.LLM_API_KEY = 'test-key';

  // Prevent process.exit from terminating the test runner.
  vi.spyOn(process, 'exit').mockImplementation((): never => {
    throw new Error('process.exit(1)');
  });

  // Suppress CLI output so test results stay readable.
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  if (savedKey !== undefined) {
    process.env.LLM_API_KEY = savedKey;
  } else {
    delete process.env.LLM_API_KEY;
  }
  vi.restoreAllMocks();
});

// ── API key ───────────────────────────────────────────────────────────────────

describe('API key', () => {
  it('exits when LLM_API_KEY is not set', () => {
    delete process.env.LLM_API_KEY;
    expect(() => parse()).toThrow('process.exit(1)');
  });

  it('includes apiKey from LLM_API_KEY in the returned config', () => {
    process.env.LLM_API_KEY = 'my-secret-key';
    const config = parse();
    expect(config.apiKey).toBe('my-secret-key');
  });
});

// ── Defaults ──────────────────────────────────────────────────────────────────

describe('defaults', () => {
  it('uses DEFAULT_MODEL when --model is not specified', () => {
    const config = parse();
    expect(config.models).toEqual([DEFAULT_MODEL]);
  });

  it('uses baseline mode when --mode is not specified', () => {
    const config = parse();
    expect(config.modes).toEqual(['baseline']);
  });

  it('sets workers to 4', () => {
    const config = parse();
    expect(config.workers).toBe(4);
  });

  it('sets tools to an empty array', () => {
    const config = parse();
    expect(config.tools).toEqual([]);
  });

  it('sets evalIds to an empty array', () => {
    const config = parse();
    expect(config.evalIds).toEqual([]);
  });

  it('sets outputPath to undefined', () => {
    const config = parse();
    expect(config.outputPath).toBeUndefined();
  });

  it('sets keepWorkspace to false', () => {
    const config = parse();
    expect(config.keepWorkspace).toBe(false);
  });

  it('sets braintrust to false', () => {
    const config = parse();
    expect(config.braintrust).toBe(false);
  });

  it('sets agentType to undefined when --agent-type is not specified', () => {
    const config = parse();
    expect(config.agentType).toBeUndefined();
  });

  it('does not include modeArg in the returned config', () => {
    const config = parse();
    expect(config).not.toHaveProperty('modeArg');
  });
});

// ── Model selection ───────────────────────────────────────────────────────────

describe('--model', () => {
  it('uses the specified model', () => {
    const config = parse('--model', 'claude-sonnet-4-6');
    expect(config.models).toEqual(['claude-sonnet-4-6']);
  });

  it('accumulates multiple --model flags', () => {
    const config = parse('--model', 'gpt-5.2', '--model', 'claude-sonnet-4-6');
    expect(config.models).toEqual(['gpt-5.2', 'claude-sonnet-4-6']);
  });

  it('--model all expands to every known working model', () => {
    const config = parse('--model', 'all');
    expect(config.models).toEqual(KNOWN_WORKING_MODELS);
  });

  it('--model all takes precedence when mixed with explicit models', () => {
    const config = parse('--model', 'gpt-5.2', '--model', 'all');
    expect(config.models).toEqual(KNOWN_WORKING_MODELS);
  });

  it('--model all expands to the provided knownModels when given', () => {
    const known = ['gpt-5.4', 'claude-opus-5'];
    const config = parseRunConfig(argv('--model', 'all'), { knownEvalIds: KNOWN_EVAL_IDS, knownModels: known });
    expect(config.models).toEqual(known);
  });

  it('--model all falls back to KNOWN_WORKING_MODELS when knownModels is empty', () => {
    const config = parseRunConfig(argv('--model', 'all'), { knownEvalIds: KNOWN_EVAL_IDS, knownModels: [] });
    expect(config.models).toEqual(KNOWN_WORKING_MODELS);
  });

  it('explicit --model still passes through even when not in knownModels', () => {
    const config = parseRunConfig(argv('--model', 'claude-opus-4-6'), {
      knownEvalIds: KNOWN_EVAL_IDS,
      knownModels: ['gpt-5.4', 'claude-opus-5'],
    });
    expect(config.models).toEqual(['claude-opus-4-6']);
  });

  it('falls back to the provided defaultModel when --model is omitted', () => {
    const config = parseRunConfig(argv(), { knownEvalIds: KNOWN_EVAL_IDS, defaultModel: 'claude-opus-4-8' });
    expect(config.models).toEqual(['claude-opus-4-8']);
  });

  it('falls back to DEFAULT_MODEL when defaultModel is empty', () => {
    const config = parseRunConfig(argv(), { knownEvalIds: KNOWN_EVAL_IDS, defaultModel: '' });
    expect(config.models).toEqual([DEFAULT_MODEL]);
  });

  it('defaultModel has no effect when --model is explicitly passed', () => {
    const config = parseRunConfig(argv('--model', 'gpt-5.2'), {
      knownEvalIds: KNOWN_EVAL_IDS,
      defaultModel: 'claude-opus-4-8',
    });
    expect(config.models).toEqual(['gpt-5.2']);
  });
});

// ── Mode selection ────────────────────────────────────────────────────────────

describe('--mode', () => {
  it('returns [baseline] for --mode baseline', () => {
    expect(parse('--mode', 'baseline').modes).toEqual(['baseline']);
  });

  it('returns [agent] for --mode agent', () => {
    expect(parse('--mode', 'agent').modes).toEqual(['agent']);
  });

  it('--mode all expands to all known modes', () => {
    expect(parse('--mode', 'all').modes).toEqual(ALL_MODES);
  });

  it('exits for an unrecognised mode', () => {
    expect(() => parse('--mode', 'unknown')).toThrow('process.exit(1)');
  });

  it('prints a generic error message for an unrecognised mode', () => {
    expect(() => parse('--mode', 'unknown')).toThrow();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('Invalid mode'));
  });

  it('exits for the legacy agent+skills mode', () => {
    expect(() => parse('--mode', 'agent+skills')).toThrow('process.exit(1)');
  });

  it('prints a migration hint for agent+skills', () => {
    expect(() => parse('--mode', 'agent+skills')).toThrow();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('--mode agent --tools skills'));
  });
});

// ── Eval filtering ────────────────────────────────────────────────────────────

describe('--eval', () => {
  it('returns the specified eval ID', () => {
    const config = parse('--eval', VALID_EVAL_ID);
    expect(config.evalIds).toEqual([VALID_EVAL_ID]);
  });

  it('accumulates multiple --eval flags', () => {
    const config = parse('--eval', VALID_EVAL_ID, '--eval', VALID_EVAL_ID_2);
    expect(config.evalIds).toEqual([VALID_EVAL_ID, VALID_EVAL_ID_2]);
  });

  it('exits for an unknown eval ID', () => {
    expect(() => parse('--eval', 'does_not_exist')).toThrow('process.exit(1)');
  });

  it('prints the unknown eval ID in the error message', () => {
    expect(() => parse('--eval', 'does_not_exist')).toThrow();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('does_not_exist'));
  });
});

// ── Tool validation ───────────────────────────────────────────────────────────

describe('--tools', () => {
  it('returns an empty array when --tools is not specified', () => {
    expect(parse().tools).toEqual([]);
  });

  it('accepts known tool skills', () => {
    expect(parse('--tools', 'skills').tools).toEqual(['skills']);
  });

  it('accepts known tool mcp', () => {
    expect(parse('--tools', 'mcp').tools).toEqual(['mcp']);
  });

  it('accepts tools in brace syntax', () => {
    expect(parse('--tools', '{skills}').tools).toEqual(['skills']);
  });

  it('accepts comma-separated tools', () => {
    expect(parse('--tools', 'skills,mcp').tools).toEqual(['mcp', 'skills']);
  });

  it('exits for an unknown tool', () => {
    expect(() => parse('--tools', 'telepathy')).toThrow('process.exit(1)');
  });

  it('prints the unknown tool name in the error message', () => {
    expect(() => parse('--tools', 'telepathy')).toThrow();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('telepathy'));
  });
});

// ── Workers validation ────────────────────────────────────────────────────────

describe('--workers', () => {
  it('parses a valid positive integer', () => {
    expect(parse('--workers', '8').workers).toBe(8);
  });

  it('accepts 1 as the minimum valid value', () => {
    expect(parse('--workers', '1').workers).toBe(1);
  });

  it('exits for 0', () => {
    expect(() => parse('--workers', '0')).toThrow('process.exit(1)');
  });

  it('exits for a negative number', () => {
    expect(() => parse('--workers', '-2')).toThrow('process.exit(1)');
  });

  it('exits for a non-numeric string', () => {
    expect(() => parse('--workers', 'many')).toThrow('process.exit(1)');
  });

  it('prints the invalid value in the error message', () => {
    expect(() => parse('--workers', 'many')).toThrow();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('many'));
  });
});

// ── Boolean and string flags ──────────────────────────────────────────────────

describe('flags', () => {
  it('--no-security-judge sets securityJudge false; default true', () => {
    expect(parse().securityJudge).toBe(true);
    expect(parse('--no-security-judge').securityJudge).toBe(false);
  });

  it('--keep-workspace sets keepWorkspace to true', () => {
    expect(parse('--keep-workspace').keepWorkspace).toBe(true);
  });

  it('--braintrust sets braintrust to true', () => {
    expect(parse('--braintrust').braintrust).toBe(true);
  });

  it('--output sets outputPath', () => {
    expect(parse('--output', 'results.json').outputPath).toBe('results.json');
  });
});

// ── Agent type ────────────────────────────────────────────────────────────────

describe('--agent-type', () => {
  it('accepts every known agent type', () => {
    for (const type of KNOWN_AGENT_TYPES) {
      expect(parse('--agent-type', type).agentType).toBe(type);
    }
  });

  it('accepts the default agent type explicitly', () => {
    expect(parse('--agent-type', DEFAULT_AGENT_TYPE).agentType).toBe(DEFAULT_AGENT_TYPE);
  });

  it('exits for an unknown agent type', () => {
    expect(() => parse('--agent-type', 'my-custom-agent')).toThrow('process.exit(1)');
  });

  it('prints the invalid agent type in the error message', () => {
    expect(() => parse('--agent-type', 'my-custom-agent')).toThrow();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('my-custom-agent'));
  });
});

// ── extractConfigPath ─────────────────────────────────────────────────────────

describe('extractConfigPath', () => {
  it('returns undefined when --config is absent', () => {
    expect(extractConfigPath(argv('--model', 'all'))).toBeUndefined();
  });

  it('extracts the value from the space-separated form', () => {
    expect(extractConfigPath(argv('--config', 'my.config.js', '--mode', 'agent'))).toBe('my.config.js');
  });

  it('extracts the value from the --config=<path> form', () => {
    expect(extractConfigPath(argv('--config=/abs/path/eval.config.js'))).toBe('/abs/path/eval.config.js');
  });
});

// ── --phase / --artifact-dir ─────────────────────────────────────────────────

describe('parseRunConfig — --phase and --artifact-dir', () => {
  it('defaults to phase all with no artifact dir', () => {
    const cfg = parse('--eval', VALID_EVAL_ID);
    expect(cfg.phase).toBe('all');
    expect(cfg.artifactDir).toBeUndefined();
    expect(cfg.sandbox).toBe(true);
  });

  it('phase all needs neither --artifact-dir nor --dangerously-skip-sandbox', () => {
    expect(() => parse('--phase', 'all')).not.toThrow();
  });

  it('accepts --phase agent with --artifact-dir and --dangerously-skip-sandbox', () => {
    const cfg = parse('--phase', 'agent', '--artifact-dir', 'out/art', '--dangerously-skip-sandbox');
    expect(cfg.phase).toBe('agent');
    expect(cfg.artifactDir).toBe('out/art');
    expect(cfg.sandbox).toBe(false);
  });

  it('accepts --phase grade with --artifact-dir and --dangerously-skip-sandbox', () => {
    const cfg = parse('--phase', 'grade', '--artifact-dir', 'out/art', '--dangerously-skip-sandbox');
    expect(cfg.phase).toBe('grade');
  });

  it('rejects an unknown phase', () => {
    expect(() => parse('--phase', 'bogus')).toThrow('process.exit(1)');
  });

  it.each(['agent', 'grade'])('rejects --phase %s without --artifact-dir', (phase) => {
    expect(() => parse('--phase', phase, '--dangerously-skip-sandbox')).toThrow('process.exit(1)');
  });

  it.each(['agent', 'grade'])('rejects --phase %s with the Docker sandbox', (phase) => {
    expect(() => parse('--phase', phase, '--artifact-dir', 'out/art')).toThrow('process.exit(1)');
  });

  it('rejects --output with --phase agent, which never writes a scores file', () => {
    expect(() =>
      parse('--phase', 'agent', '--artifact-dir', 'out/art', '--dangerously-skip-sandbox', '--output', 's.json'),
    ).toThrow('process.exit(1)');
  });

  it('accepts --output with --phase grade', () => {
    const cfg = parse(
      '--phase',
      'grade',
      '--artifact-dir',
      'out/art',
      '--dangerously-skip-sandbox',
      '--output',
      's.json',
    );
    expect(cfg.outputPath).toBe('s.json');
  });
});

describe('parseRunConfig — grade filters', () => {
  const GRADE = ['--phase', 'grade', '--artifact-dir', 'out/art', '--dangerously-skip-sandbox'];

  it('sets no filters when only defaults apply (--mode and --model have defaults)', () => {
    expect(parse(...GRADE).gradeFilters).toEqual({});
  });

  it('records only the flags passed on the command line, with resolved values', () => {
    const cfg = parse(...GRADE, '--mode', 'agent', '--tools', 'skills,mcp', '--agent-type', 'codex');
    expect(cfg.gradeFilters).toEqual({ modes: ['agent'], tools: ['mcp', 'skills'], agentType: 'codex' });
  });

  it('records explicit models', () => {
    expect(parse(...GRADE, '--model', 'gpt-5.6-sol').gradeFilters).toEqual({ models: ['gpt-5.6-sol'] });
  });
});

// ── --split ──────────────────────────────────────────────────────────────────

describe('parseRunConfig — --split', () => {
  it('defaults to tuning, not from the CLI', () => {
    const cfg = parse('--eval', VALID_EVAL_ID);
    expect(cfg.split).toBe('tuning');
    expect(cfg.splitFromCli).toBe(false);
  });

  it('accepts --split heldout and records that it came from the CLI', () => {
    const cfg = parse('--split', 'heldout');
    expect(cfg.split).toBe('heldout');
    expect(cfg.splitFromCli).toBe(true);
  });

  it('accepts --split all', () => {
    expect(parse('--split', 'all').split).toBe('all');
  });

  it('rejects an unknown split', () => {
    expect(() => parse('--split', 'train')).toThrow('process.exit(1)');
  });
});

// ── --judges / --previous-results ────────────────────────────────────────────

describe('parseRunConfig — --judges and --previous-results', () => {
  const GRADE = ['--phase', 'grade', '--artifact-dir', 'out/art', '--dangerously-skip-sandbox'];

  it('defaults to judges all and no previous results', () => {
    const cfg = parse();
    expect(cfg.judges).toBe('all');
    expect(cfg.previousResults).toEqual([]);
  });

  it('accepts --judges all and none with --phase grade', () => {
    expect(parse(...GRADE, '--judges', 'all').judges).toBe('all');
    expect(parse(...GRADE, '--judges', 'none').judges).toBe('none');
  });

  it('accepts --judges changed with one or more --previous-results', () => {
    const one = parse(...GRADE, '--judges', 'changed', '--previous-results', 'a.json');
    expect(one.judges).toBe('changed');
    expect(one.previousResults).toEqual(['a.json']);
    const two = parse(...GRADE, '--judges', 'changed', '--previous-results', 'a.json', '--previous-results', 'b.json');
    expect(two.previousResults).toEqual(['a.json', 'b.json']);
  });

  it('rejects an invalid --judges value', () => {
    expect(() => parse(...GRADE, '--judges', 'some')).toThrow('process.exit(1)');
  });

  it('rejects --judges changed without --previous-results', () => {
    expect(() => parse(...GRADE, '--judges', 'changed')).toThrow('process.exit(1)');
  });

  it.each(['all', 'none'])('rejects --previous-results with --judges %s', (mode) => {
    expect(() => parse(...GRADE, '--judges', mode, '--previous-results', 'a.json')).toThrow('process.exit(1)');
  });

  it('rejects --previous-results without --judges', () => {
    expect(() => parse(...GRADE, '--previous-results', 'a.json')).toThrow('process.exit(1)');
  });

  it.each([['all'], ['agent']])('rejects the flags with --phase %s', (phase) => {
    const phaseArgs =
      phase === 'all' ? [] : ['--phase', phase, '--artifact-dir', 'out/art', '--dangerously-skip-sandbox'];
    expect(() => parse(...phaseArgs, '--judges', 'none')).toThrow('process.exit(1)');
    expect(() => parse(...phaseArgs, '--judges', 'changed', '--previous-results', 'a.json')).toThrow('process.exit(1)');
    expect(() => parse(...phaseArgs, '--previous-results', 'a.json')).toThrow('process.exit(1)');
  });

  it('rejects even an explicit --judges all outside the grade phase', () => {
    expect(() => parse('--judges', 'all')).toThrow('process.exit(1)');
    expect(() =>
      parse('--phase', 'agent', '--artifact-dir', 'a', '--dangerously-skip-sandbox', '--judges', 'all'),
    ).toThrow('process.exit(1)');
  });
});
