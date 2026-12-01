/**
 * Tests for judge verdict reuse: sendJudgeRequest, runGraders options and activeGraders.
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTmpDir } from '../tmp.js';
import { judge, contains, GraderLevel } from '@a0/evals-graders';
import { setFrameworkConfig } from '../../src/config/framework-config.js';
import type { FrameworkConfig } from '../../src/config/framework.js';
import { runGraders, activeGraders } from '../../src/graders/engine.js';
import { buildJudgeRequest, llmJudge, sendJudgeRequest } from '../../src/graders/llm-judge.js';
import type { JudgeVerdicts } from '../../src/graders/executors/types.js';

const BASE = {
  question: 'Does it use Auth0Provider?',
  code: 'const a = 1;',
  model: 'claude-opus-5',
  baseUrl: 'https://proxy.example/v1',
  maxTokens: 1024,
};

const okResponse = (content: string) =>
  ({ ok: true, json: async () => ({ choices: [{ message: { content } }], usage: { prompt_tokens: 3 } }) }) as Response;

describe('sendJudgeRequest', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends request.payload verbatim as the fetch body', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse('Fine.\n\nyes'));
    vi.stubGlobal('fetch', fetchMock);
    const request = buildJudgeRequest(BASE);

    const result = await sendJudgeRequest(request, { apiKey: 'k', baseUrl: BASE.baseUrl, model: BASE.model });

    expect(fetchMock.mock.calls[0][0]).toBe('https://proxy.example/v1/chat/completions');
    expect((fetchMock.mock.calls[0][1] as { body: string }).body).toBe(request.payload);
    expect(result.judgeInputHash).toBe(request.judgeInputHash);
    expect(result.passed).toBe(true);
  });

  it('llmJudge equals build plus send', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okResponse('Nope.\n\nno')));
    const viaJudge = await llmJudge({ ...BASE, apiKey: 'k' });
    const viaParts = await sendJudgeRequest(buildJudgeRequest(BASE), {
      apiKey: 'k',
      baseUrl: BASE.baseUrl,
      model: BASE.model,
      maxTokens: BASE.maxTokens,
    });
    expect(viaJudge).toEqual(viaParts);
  });
});

// ── runGraders ───────────────────────────────────────────────────────────────

function config(concurrency?: number): Required<FrameworkConfig> {
  return {
    evalsDir: 'src/evals',
    proxy: { baseUrl: 'https://llm.example.com/v1' },
    mcp: { servers: {} },
    skills: { remoteRepos: [], localDirs: [] },
    judge: { model: 'judge-model', maxTokens: 1024, maxCodeChars: 16_384, concurrency },
    models: { known: [], default: '', modelIds: {} },
  } as Required<FrameworkConfig>;
}

const tmpDir = makeTmpDir('graders_reuse_');

function workspace(): string {
  const dir = tmpDir();
  writeFileSync(join(dir, 'app.js'), 'const x = 1;');
  return dir;
}

/** Stubs fetch so question `Q<n>` answers after `delays[n]` ms with `yes`. */
function stubFetch(delays: number[] = []) {
  const questions: string[] = [];
  const fetchMock = vi.fn().mockImplementation(async (_url: string, opts: RequestInit) => {
    const body = JSON.parse(opts.body as string) as { messages: { role: string; content: string }[] };
    const user = body.messages.find((m) => m.role === 'user')!.content;
    const n = Number(/Q(\d+)/.exec(user)![1]);
    questions.push(`Q${n}`);
    await new Promise((r) => setTimeout(r, delays[n] ?? 0));
    return okResponse('reason\n\nyes');
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, questions };
}

describe('runGraders - previousJudges / skipJudges', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** Runs once to learn each judge's hash, then returns verdicts to reuse for the chosen questions. */
  async function priorFor(questions: number[]): Promise<JudgeVerdicts> {
    const results = await runGraders(
      questions.map((n) => judge(`Is Q${n} correct?`)),
      workspace(),
      'key',
    );
    return new Map(results.map((r) => [r.judgeInputHash!, { passed: false, detail: `prior ${r.name}` }]));
  }

  it('reuses matching judges, runs the rest, runs deterministic graders, and keeps order under concurrency', async () => {
    setFrameworkConfig(config(4));
    stubFetch([30, 20, 10, 0]);
    const previousJudges = await priorFor([1, 3]);
    const { fetchMock, questions } = stubFetch([30, 20, 10, 0]);

    const graders = [
      judge('Is Q0 correct?'),
      judge('Is Q1 correct?'),
      contains('const x'),
      judge('Is Q2 correct?'),
      judge('Is Q3 correct?'),
    ];
    const results = await runGraders(
      graders,
      workspace(),
      'key',
      undefined,
      undefined,
      true,
      undefined,
      undefined,
      undefined,
      undefined,
      { previousJudges },
    );

    expect(results.map((r) => r.name)).toEqual(graders.map((g) => g.name));
    expect(results.map((r) => r.judgeReused)).toEqual([undefined, true, undefined, undefined, true]);
    expect(results[1]!.passed).toBe(false);
    expect(results[1]!.detail).toBe(`prior ${graders[1]!.name}`);
    expect(results[2]!.passed).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(questions.sort()).toEqual(['Q0', 'Q2']);
  });

  it('skipJudges drops judges and runs everything else', async () => {
    setFrameworkConfig(config(1));
    const { fetchMock } = stubFetch();
    const results = await runGraders(
      [judge('Is Q0 correct?'), contains('const x')],
      workspace(),
      'key',
      undefined,
      undefined,
      true,
      undefined,
      undefined,
      undefined,
      undefined,
      { skipJudges: true },
    );
    expect(results).toHaveLength(1);
    expect(results[0]!.kind).toBe('contains');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects skipJudges together with previousJudges', async () => {
    setFrameworkConfig(config(1));
    await expect(
      runGraders(
        [judge('Is Q0 correct?')],
        workspace(),
        'key',
        undefined,
        undefined,
        true,
        undefined,
        undefined,
        undefined,
        undefined,
        {
          skipJudges: true,
          previousJudges: new Map([['h', { passed: true, detail: 'd' }]]),
        },
      ),
    ).rejects.toThrow(/cannot be combined/);
  });
});

describe('activeGraders', () => {
  const defs = [
    { ...contains('a'), level: GraderLevel.L1 },
    { ...contains('b'), level: GraderLevel.L3 },
    judge('Is it fine?'),
  ];

  it('returns every def without a level filter', () => {
    expect(activeGraders(defs)).toEqual(defs);
  });

  it('keeps level-less defs and allowed levels only', () => {
    const active = activeGraders(defs, new Set([GraderLevel.L1]));
    expect(active).toEqual([defs[0], defs[2]]);
  });
});
