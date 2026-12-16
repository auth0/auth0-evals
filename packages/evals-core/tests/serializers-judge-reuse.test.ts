import { describe, it, expect } from 'vitest';
import type { GraderResult } from '@a0/evals-graders';
import { serialiseBaseline } from '../src/serializers.js';
import { redactSecrets, REDACTION_MARKER } from '../src/utils/redact.js';
import type { EvalDefinition } from '../src/types/eval.js';

const evalDef = { id: 'e', category: 'c', userPrompt: 'p' } as unknown as EvalDefinition;
const base = {
  evalId: 'e',
  model: 'm',
  mode: 'baseline',
  sessionId: 's',
  responseText: '',
  inputTokens: 0,
  outputTokens: 0,
  costUsd: 0,
  wallTime: 1,
  status: 'success' as const,
  error: '',
};
const serialise = (graders: GraderResult[]) => serialiseBaseline(evalDef, base, graders, '');

const reused: GraderResult = {
  name: 'reused',
  kind: 'judge',
  passed: true,
  detail: 'Judge (claude-opus-5): yes',
  judgeModel: 'claude-opus-5',
  judgeInputHash: 'h1',
  judgeReused: true,
};
const fresh: GraderResult = {
  name: 'fresh',
  kind: 'judge',
  passed: true,
  detail: 'Judge (claude-opus-5): yes',
  judgeModel: 'claude-opus-5',
  judgeInputHash: 'h2',
  inputTokens: 1000,
  outputTokens: 100,
};

describe('judge reuse serialisation', () => {
  it('emits judge_reused only when true, and no cost_usd for a reused judge', () => {
    const [r, f] = serialise([reused, fresh]).graders;
    expect(r!.judge_reused).toBe(true);
    expect(r!.judge_input_hash).toBe('h1');
    expect(r).not.toHaveProperty('cost_usd');
    expect(f).not.toHaveProperty('judge_reused');
    expect(f!.cost_usd).toBeGreaterThan(0);
  });

  it('counts only judges that called the LLM in judge_cost_usd', () => {
    const both = serialise([reused, fresh]);
    const onlyFresh = serialise([fresh]);
    expect(both.judge_cost_usd).toBeGreaterThan(0);
    expect(both.judge_cost_usd).toBe(onlyFresh.judge_cost_usd);
    expect(serialise([reused]).judge_cost_usd).toBe(0);
  });

  it('leaves an already redacted detail unchanged', () => {
    const detail = `Judge (m): the key is ${REDACTION_MARKER} in config`;
    expect(redactSecrets(detail)).toBe(detail);
    expect(serialise([{ ...reused, detail }]).graders[0]!.detail).toBe(detail);
  });
});
