/**
 * Tests for the grader execution engine.
 */

import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTmpDir } from '../tmp.js';
import {
  contains,
  notContains,
  notContainsInSource,
  matches,
  ranCommand,
  ranCommandOneOf,
  wroteFile,
  compiles,
  calledTool,
  tenantState,
  secretNotExposed,
  judge,
  skillActivated,
  skillNotActivated,
  readSkillReference,
  notReadSkillReference,
  GraderLevel,
  type GraderDef,
  type GraderResult,
  type EventToolCall,
  type CompileResult,
} from '@a0/evals-graders';
import { setFrameworkConfig } from '../../src/config/framework-config.js';
import type { FrameworkConfig } from '../../src/config/framework.js';
import { activeGraders, skippedForTools } from '../../src/graders/engine.js';
import { registerExecutor } from '../../src/graders/executors/index.js';

const TEST_CONFIG: Required<FrameworkConfig> = {
  evalsDir: 'src/evals',
  proxy: { baseUrl: 'https://llm.example.com/v1' },
  mcp: { servers: {} },
  skills: { remoteRepos: [], localDirs: [] },
  judge: {
    model: 'claude-opus-4-7',
    maxTokens: 1024,
    maxCodeChars: 16_384,
  },
  models: {
    known: ['gpt-5.4'],
    default: 'gpt-5.4',
    modelIds: {},
  },
};

// Note: engine.ts reads config lazily (inside function calls, not at import time),
// so setFrameworkConfig in beforeAll runs before any config access.
import { passRate, runGraders, llmJudge, JUDGE_DEFAULT_MAX_TOKENS } from '../../src/graders/engine.js';

beforeAll(() => {
  setFrameworkConfig(TEST_CONFIG);
});

const JUDGE_MAX_CODE_CHARS = TEST_CONFIG.judge.maxCodeChars!;

const tmpDir = makeTmpDir('graders_test_');

// ── runGraders — contains ────────────────────────────────────────────────────

describe('runGraders - contains', () => {
  it('passes when needle is present', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'App.js'), "import { Auth0Provider } from '@auth0/auth0-react';");
    const graders = [contains('Auth0Provider', 'imports Auth0Provider')];

    const results = await runGraders(graders, dir, 'unused');

    expect(results.length).toBe(1);
    expect(results[0].passed).toBe(true);
    expect(results[0].kind).toBe('contains');
    expect(results[0].name).toBe('imports Auth0Provider');
  });

  it('fails when needle is absent', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'App.js'), "import React from 'react';");
    const graders = [contains('Auth0Provider')];

    const results = await runGraders(graders, dir, 'unused');

    expect(results[0].passed).toBe(false);
  });

  it('is case sensitive by default', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'app.js'), 'auth0provider is used here');
    const graders = [contains('Auth0Provider')];

    const results = await runGraders(graders, dir, 'unused');

    expect(results[0].passed).toBe(false);
  });

  it('is case insensitive when caseSensitive is false', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'app.js'), 'auth0provider is used here');
    const graders = [contains('Auth0Provider', undefined, undefined, { caseSensitive: false })];

    const results = await runGraders(graders, dir, 'unused');

    expect(results[0].passed).toBe(true);
  });

  it('ignores .git directory', async () => {
    const dir = tmpDir();
    const gitDir = join(dir, '.git');
    mkdirSync(gitDir, { recursive: true });
    writeFileSync(join(gitDir, 'COMMIT_EDITMSG'), 'Auth0Provider is mentioned here');
    writeFileSync(join(dir, 'App.js'), "import React from 'react';");
    const graders = [contains('Auth0Provider')];

    const results = await runGraders(graders, dir, 'unused');

    expect(results[0].passed).toBe(false);
  });

  it('ignores __pycache__ directory', async () => {
    const dir = tmpDir();
    const cacheDir = join(dir, '__pycache__');
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(join(cacheDir, 'app.pyc'), 'Auth0Provider cached bytecode');
    writeFileSync(join(dir, 'app.py'), 'import react');
    const graders = [contains('Auth0Provider')];

    const results = await runGraders(graders, dir, 'unused');

    expect(results[0].passed).toBe(false);
  });

  it('ignores node_modules directory', async () => {
    const dir = tmpDir();
    const nmDir = join(dir, 'node_modules', '@auth0', 'auth0-react');
    mkdirSync(nmDir, { recursive: true });
    writeFileSync(join(nmDir, 'index.js'), "export { Auth0Provider } from './Auth0Provider';");
    writeFileSync(join(dir, 'App.js'), "import React from 'react';");
    const graders = [contains('Auth0Provider')];

    const results = await runGraders(graders, dir, 'unused');

    expect(results[0].passed).toBe(false);
  });
});

// ── runGraders — notContains ────────────────────────────────────────────────

describe('runGraders - notContains', () => {
  it('passes when needle is absent', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'App.js'), "import React from 'react';");
    const graders = [notContains('Auth0Provider', 'no Auth0Provider')];

    const results = await runGraders(graders, dir, 'unused');

    expect(results.length).toBe(1);
    expect(results[0].passed).toBe(true);
    expect(results[0].kind).toBe('not_contains');
    expect(results[0].name).toBe('no Auth0Provider');
  });

  it('fails when needle is present', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'App.js'), "import { Auth0Provider } from '@auth0/auth0-react';");
    const graders = [notContains('Auth0Provider')];

    const results = await runGraders(graders, dir, 'unused');

    expect(results[0].passed).toBe(false);
  });

  it('is case sensitive by default', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'app.js'), 'auth0provider is used here');
    const graders = [notContains('Auth0Provider')];

    const results = await runGraders(graders, dir, 'unused');

    expect(results[0].passed).toBe(true);
  });

  it('is case insensitive when caseSensitive is false', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'app.js'), 'auth0provider is used here');
    const graders = [notContains('Auth0Provider', undefined, undefined, { caseSensitive: false })];

    const results = await runGraders(graders, dir, 'unused');

    expect(results[0].passed).toBe(false);
  });
});

// ── runGraders — notContainsInSource ─────────────────────────────────────────

describe('runGraders - notContainsInSource', () => {
  it('passes when secret is only in a .env file', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, '.env'), 'AUTH0_SECRET=supersecret');
    writeFileSync(join(dir, 'index.ts'), "export const hello = 'world';");
    const graders = [notContainsInSource('supersecret', 'no hardcoded secret')];

    const results = await runGraders(graders, dir, 'unused');

    expect(results[0].passed).toBe(true);
    expect(results[0].kind).toBe('not_contains_in_source');
    expect(results[0].name).toBe('no hardcoded secret');
  });

  it('passes when secret is only in a .env.local file', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, '.env.local'), 'AUTH0_SECRET=supersecret');
    writeFileSync(join(dir, 'index.ts'), "export const hello = 'world';");
    const graders = [notContainsInSource('supersecret')];

    const results = await runGraders(graders, dir, 'unused');

    expect(results[0].passed).toBe(true);
  });

  it('fails when secret is hardcoded in a .ts source file', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'auth.ts'), "const secret = 'supersecret';");
    const graders = [notContainsInSource('supersecret')];

    const results = await runGraders(graders, dir, 'unused');

    expect(results[0].passed).toBe(false);
  });

  it('passes when secret is only in a .json config file', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'config.json'), JSON.stringify({ auth0Secret: 'supersecret' }));
    writeFileSync(join(dir, 'index.ts'), "export const hello = 'world';");
    const graders = [notContainsInSource('supersecret')];

    const results = await runGraders(graders, dir, 'unused');

    expect(results[0].passed).toBe(true);
    expect(results[0].kind).toBe('not_contains_in_source');
  });

  it('passes when secret is only in a .plist config file', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'Auth0.plist'), '<string>supersecret</string>');
    writeFileSync(join(dir, 'App.swift'), 'let greeting = "hello"');
    const graders = [notContainsInSource('supersecret')];

    const results = await runGraders(graders, dir, 'unused');

    expect(results[0].passed).toBe(true);
  });

  it('fails when secret is hardcoded in a .js source file', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'auth.js'), "const secret = 'supersecret';");
    const graders = [notContainsInSource('supersecret')];

    const results = await runGraders(graders, dir, 'unused');

    expect(results[0].passed).toBe(false);
  });

  it('is case sensitive by default', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'auth.ts'), "const secret = 'SuperSecret';");
    const graders = [notContainsInSource('supersecret')];

    const results = await runGraders(graders, dir, 'unused');

    expect(results[0].passed).toBe(true);
  });

  it('is case insensitive when caseSensitive is false', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'auth.ts'), "const secret = 'SuperSecret';");
    const graders = [notContainsInSource('supersecret', undefined, undefined, { caseSensitive: false })];

    const results = await runGraders(graders, dir, 'unused');

    expect(results[0].passed).toBe(false);
  });
});

// ── runGraders — matches ─────────────────────────────────────────────────────

describe('runGraders - matches', () => {
  it('passes when pattern is present', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'App.js'), 'const { loginWithRedirect } = useAuth0();');
    const graders = [matches(String.raw`useAuth0\(\)`, 'calls useAuth0 hook')];

    const results = await runGraders(graders, dir, 'unused');

    expect(results[0].passed).toBe(true);
    expect(results[0].kind).toBe('matches');
    expect(results[0].name).toBe('calls useAuth0 hook');
  });

  it('fails when pattern is absent', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'App.js'), "import React from 'react';");
    const graders = [matches(String.raw`useAuth0\(\)`)];

    const results = await runGraders(graders, dir, 'unused');

    expect(results[0].passed).toBe(false);
  });

  it('fails gracefully for invalid regex', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'App.js'), 'some code');
    const graders = [matches('[invalid')];

    const results = await runGraders(graders, dir, 'unused');

    expect(results[0].passed).toBe(false);
    expect(results[0].kind).toBe('matches');
  });
});

// ── runGraders — edge cases ───────────────────────────────────────────────────

describe('runGraders - edge cases', () => {
  it('unknown kind fails gracefully', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'App.js'), 'some code');
    const graders = [{ kind: 'unknown', name: 'test grader' }];

    const results = await runGraders(graders as never, dir, 'unused');

    expect(results[0].passed).toBe(false);
  });

  it('multiple graders all pass', async () => {
    const dir = tmpDir();
    writeFileSync(
      join(dir, 'App.js'),
      "import { Auth0Provider } from '@auth0/auth0-react';\nconst { loginWithRedirect } = useAuth0();",
    );
    const graders = [contains('Auth0Provider'), matches(String.raw`useAuth0\(\)`)];

    const results = await runGraders(graders, dir, 'unused');

    expect(results.length).toBe(2);
    expect(results.every((r) => r.passed)).toBe(true);
  });

  it('multiple graders mixed results', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'App.js'), "import { Auth0Provider } from '@auth0/auth0-react';");
    const graders = [contains('Auth0Provider'), contains('useAuth0')];

    const results = await runGraders(graders, dir, 'unused');

    expect(results[0].passed).toBe(true);
    expect(results[1].passed).toBe(false);
  });
});

// ── passRate tests ─────────────────────────────────────────────────────────────

describe('passRate', () => {
  it('all passing returns 1.0', () => {
    const results: GraderResult[] = [
      { name: 'a', kind: 'contains', passed: true, detail: '' },
      { name: 'b', kind: 'contains', passed: true, detail: '' },
    ];
    expect(passRate(results)).toBe(1.0);
  });

  it('none passing returns 0.0', () => {
    const results: GraderResult[] = [
      { name: 'a', kind: 'contains', passed: false, detail: '' },
      { name: 'b', kind: 'contains', passed: false, detail: '' },
    ];
    expect(passRate(results)).toBe(0.0);
  });

  it('half passing returns 0.5', () => {
    const results: GraderResult[] = [
      { name: 'a', kind: 'contains', passed: true, detail: '' },
      { name: 'b', kind: 'contains', passed: false, detail: '' },
    ];
    expect(passRate(results)).toBe(0.5);
  });

  it('empty list returns 0.0', () => {
    expect(passRate([])).toBe(0.0);
  });
});

// ── llmJudge reasoning tests ──────────────────────────────────────────────────

function mockFetchResponse(content: string) {
  return vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ choices: [{ message: { content } }] }),
  } as unknown as Response);
}

/** Mocks a response the provider truncated at the max_tokens ceiling. */
function mockTruncatedResponse(content: string, finishReason = 'length') {
  return vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ choices: [{ message: { content }, finish_reason: finishReason }] }),
  } as unknown as Response);
}

describe('llmJudge', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('passes when last line is yes', async () => {
    vi.stubGlobal('fetch', mockFetchResponse('The code correctly wraps the app with Auth0Provider.\n\nyes'));
    const { passed } = await llmJudge({
      question: 'Does it use Auth0Provider?',
      code: 'code',
      apiKey: 'key',
      model: 'model',
      baseUrl: 'http://test',
    });
    expect(passed).toBe(true);
  });

  it('fails when last line is no', async () => {
    vi.stubGlobal('fetch', mockFetchResponse('Auth0Provider is missing from the component tree.\n\nno'));
    const { passed } = await llmJudge({
      question: 'Does it use Auth0Provider?',
      code: 'code',
      apiKey: 'key',
      model: 'model',
      baseUrl: 'http://test',
    });
    expect(passed).toBe(false);
  });

  it('detail contains full reasoning', async () => {
    const reasoning = 'The loginWithRedirect call is present on the button.\n\nyes';
    vi.stubGlobal('fetch', mockFetchResponse(reasoning));
    const { detail } = await llmJudge({
      question: 'Does it call loginWithRedirect?',
      code: 'code',
      apiKey: 'key',
      model: 'model',
      baseUrl: 'http://test',
    });
    expect(detail).toContain('loginWithRedirect call is present');
  });

  // llmJudge takes maxTokens from its options, not the framework config, so this
  // asserts its own fallback rather than TEST_CONFIG's value.
  it('request falls back to the built-in max_tokens when maxTokens is omitted', async () => {
    let capturedBody: Record<string, unknown> | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (_url: string, opts: RequestInit) => {
        capturedBody = JSON.parse(opts.body as string) as Record<string, unknown>;
        return { ok: true, json: async () => ({ choices: [{ message: { content: 'yes' } }] }) };
      }),
    );
    await llmJudge({ question: 'question', code: 'code', apiKey: 'key', model: 'model', baseUrl: 'http://test' });
    expect(capturedBody?.max_tokens).toBe(JUDGE_DEFAULT_MAX_TOKENS);
  });

  it('request sends explicit maxTokens when provided', async () => {
    let capturedBody: Record<string, unknown> | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (_url: string, opts: RequestInit) => {
        capturedBody = JSON.parse(opts.body as string) as Record<string, unknown>;
        return { ok: true, json: async () => ({ choices: [{ message: { content: 'yes' } }] }) };
      }),
    );
    await llmJudge({
      question: 'question',
      code: 'code',
      apiKey: 'key',
      model: 'model',
      baseUrl: 'http://test',
      maxTokens: 512,
    });
    expect(capturedBody?.max_tokens).toBe(512);
  });

  it('prepends context as a Context: block before the question when provided', async () => {
    let capturedBody: Record<string, unknown> | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (_url: string, opts: RequestInit) => {
        capturedBody = JSON.parse(opts.body as string) as Record<string, unknown>;
        return { ok: true, json: async () => ({ choices: [{ message: { content: 'yes' } }] }) };
      }),
    );
    await llmJudge({
      question: 'Does the app use the current API?',
      context: 'the scaffold pins SDK v3, whose foo() is current.',
      code: 'code',
      apiKey: 'key',
      model: 'model',
      baseUrl: 'http://test',
    });
    const messages = capturedBody?.messages as { role: string; content: string }[];
    const userContent = messages.find((m) => m.role === 'user')!.content;
    expect(userContent).toContain('Context: the scaffold pins SDK v3, whose foo() is current.');
    // Context precedes the question in the prompt.
    expect(userContent.indexOf('Context:')).toBeLessThan(userContent.indexOf('Does the app use the current API?'));
  });

  it('sends the question unchanged when no context is provided', async () => {
    let capturedBody: Record<string, unknown> | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (_url: string, opts: RequestInit) => {
        capturedBody = JSON.parse(opts.body as string) as Record<string, unknown>;
        return { ok: true, json: async () => ({ choices: [{ message: { content: 'yes' } }] }) };
      }),
    );
    await llmJudge({
      question: 'Does the app use the current API?',
      code: 'code',
      apiKey: 'key',
      model: 'model',
      baseUrl: 'http://test',
    });
    const messages = capturedBody?.messages as { role: string; content: string }[];
    const userContent = messages.find((m) => m.role === 'user')!.content;
    expect(userContent).not.toContain('Context:');
  });

  it('sends the model as-is (no Bedrock ID mapping on the chat endpoint)', async () => {
    // Regression: the judge hits the /chat/completions endpoint, which serves
    // models under their plain alias. Mapping the alias to a Bedrock ID here
    // produced model="global.anthropic.*" → 400.
    let capturedBody: Record<string, unknown> | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (_url: string, opts: RequestInit) => {
        capturedBody = JSON.parse(opts.body as string) as Record<string, unknown>;
        return { ok: true, json: async () => ({ choices: [{ message: { content: 'yes' } }] }) };
      }),
    );
    await llmJudge({
      question: 'question',
      code: 'code',
      apiKey: 'key',
      model: 'claude-opus-5',
      baseUrl: 'http://test',
    });
    expect(capturedBody?.model).toBe('claude-opus-5');
  });

  it('throws JudgeError when baseUrl is empty', async () => {
    await expect(
      llmJudge({ question: 'question', code: 'code', apiKey: 'key', model: 'model', baseUrl: '' }),
    ).rejects.toThrow('No proxy base URL configured');
  });

  it('rejects words that merely start with yes (word boundary)', async () => {
    vi.stubGlobal('fetch', mockFetchResponse('The code was correct.\n\nyesterday'));
    await expect(
      llmJudge({ question: 'question', code: 'code', apiKey: 'key', model: 'model', baseUrl: 'http://test' }),
    ).rejects.toThrow('unexpected verdict');
  });

  it('passes when yes has trailing punctuation', async () => {
    vi.stubGlobal('fetch', mockFetchResponse('The Auth0Provider wrapper is present.\n\nyes.'));
    const { passed } = await llmJudge({
      question: 'question',
      code: 'code',
      apiKey: 'key',
      model: 'model',
      baseUrl: 'http://test',
    });
    expect(passed).toBe(true);
  });

  it.each([
    ['**yes**', true],
    ['**No**', false],
    ['`yes`', true],
    ['> no.', false],
  ])('parses a markdown-wrapped verdict %s', async (verdict, expected) => {
    vi.stubGlobal('fetch', mockFetchResponse(`The relay flow is wired correctly.\n\n${verdict}`));
    const { passed } = await llmJudge({
      question: 'question',
      code: 'code',
      apiKey: 'key',
      model: 'model',
      baseUrl: 'http://test',
    });
    expect(passed).toBe(expected);
  });

  it('still rejects a markdown-wrapped non-verdict', async () => {
    vi.stubGlobal('fetch', mockFetchResponse('**yesterday**'));
    await expect(
      llmJudge({ question: 'question', code: 'code', apiKey: 'key', model: 'model', baseUrl: 'http://test' }),
    ).rejects.toThrow('unexpected verdict');
  });

  it('fails when no verdict has trailing explanation', async () => {
    vi.stubGlobal('fetch', mockFetchResponse('The provider is missing.\n\nno, the provider is missing.'));
    const { passed, detail } = await llmJudge({
      question: 'question',
      code: 'code',
      apiKey: 'key',
      model: 'model',
      baseUrl: 'http://test',
    });
    expect(passed).toBe(false);
    expect(detail).not.toContain('unexpected verdict');
  });

  it('uses final-line verdict when reasoning contains opposite verdict', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetchResponse('yes, the provider appears to be set up.\nHowever on closer inspection it is missing.\n\nno'),
    );
    const { passed, detail } = await llmJudge({
      question: 'question',
      code: 'code',
      apiKey: 'key',
      model: 'model',
      baseUrl: 'http://test',
    });
    expect(passed).toBe(false);
    expect(detail).not.toContain('unexpected verdict');
  });

  it('unexpected token throws JudgeError', async () => {
    vi.stubGlobal('fetch', mockFetchResponse('maybe'));
    await expect(
      llmJudge({ question: 'question', code: 'code', apiKey: 'key', model: 'model', baseUrl: 'http://test' }),
    ).rejects.toThrow('unexpected verdict');
  });

  // Regression: Opus 5 runs adaptive thinking by default, and `max_tokens` caps
  // thinking + visible text together. The judge's reasoning was cut off before
  // it could emit the final verdict line, which surfaced as a confusing
  // "unexpected verdict" and scored a passing solution as a hard failure.
  it.each(['length', 'max_tokens'])(
    'reports truncation rather than an unexpected verdict on finish_reason=%s',
    async (finishReason) => {
      const partial = 'The implementation covers the essentials correctly: `Auth0.plist`';
      vi.stubGlobal('fetch', mockTruncatedResponse(partial, finishReason));
      const err = await llmJudge({
        question: 'question',
        code: 'code',
        apiKey: 'key',
        model: 'model',
        baseUrl: 'http://test',
        maxTokens: 1024,
      }).catch((e: unknown) => e as Error);

      expect(err.message).toMatch(/truncated/i);
      // The diagnostic has to name the knob to turn and preserve what the judge
      // did manage to say, or it's no more actionable than the old message.
      expect(err.message).toContain('1024');
      expect(err.message).toContain('judge.maxTokens');
      expect(err.message).toContain(partial);
      expect(err.message).not.toContain('unexpected verdict');
    },
  );

  // The worst case of the same bug: reasoning consumed the entire budget, so
  // there is no visible text at all. This must still report truncation rather
  // than a bare "empty response from LLM", which points nowhere.
  it.each(['length', 'max_tokens'])(
    'reports truncation when the whole budget was consumed and no text was returned (finish_reason=%s)',
    async (finishReason) => {
      vi.stubGlobal('fetch', mockTruncatedResponse('', finishReason));
      const err = await llmJudge({
        question: 'question',
        code: 'code',
        apiKey: 'key',
        model: 'model',
        baseUrl: 'http://test',
      }).catch((e: unknown) => e as Error);

      expect(err.message).toMatch(/truncated/i);
      expect(err.message).toContain('judge.maxTokens');
      expect(err.message).not.toContain('empty response from LLM');
    },
  );

  it('still reports an empty response when it was not truncated', async () => {
    vi.stubGlobal('fetch', mockFetchResponse(''));
    await expect(
      llmJudge({ question: 'question', code: 'code', apiKey: 'key', model: 'model', baseUrl: 'http://test' }),
    ).rejects.toThrow('empty response from LLM');
  });

  it('does not report truncation when a verdict is present despite a length finish_reason', async () => {
    vi.stubGlobal('fetch', mockTruncatedResponse('The provider is wired up correctly.\n\nyes'));
    const { passed } = await llmJudge({
      question: 'question',
      code: 'code',
      apiKey: 'key',
      model: 'model',
      baseUrl: 'http://test',
    });
    expect(passed).toBe(true);
  });

  it('disables thinking so the token budget is spent on the verdict, not reasoning', async () => {
    let capturedBody: Record<string, unknown> | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (_url: string, opts: RequestInit) => {
        capturedBody = JSON.parse(opts.body as string) as Record<string, unknown>;
        return { ok: true, json: async () => ({ choices: [{ message: { content: 'yes' } }] }) };
      }),
    );
    await llmJudge({
      question: 'question',
      code: 'code',
      apiKey: 'key',
      model: 'claude-opus-5',
      baseUrl: 'http://test',
    });
    expect(capturedBody?.thinking).toEqual({ type: 'disabled' });
  });

  it('extracts token usage from OpenAI-style usage (prompt_tokens/completion_tokens)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: 'Looks correct.\n\nyes' } }],
          usage: { prompt_tokens: 150, completion_tokens: 30 },
        }),
      } as unknown as Response),
    );
    const result = await llmJudge({
      question: 'question',
      code: 'code',
      apiKey: 'key',
      model: 'model',
      baseUrl: 'http://test',
    });
    expect(result.inputTokens).toBe(150);
    expect(result.outputTokens).toBe(30);
  });

  it('extracts token usage from Anthropic-style usage (input_tokens/output_tokens)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: 'Looks correct.\n\nyes' } }],
          usage: { input_tokens: 200, output_tokens: 40 },
        }),
      } as unknown as Response),
    );
    const result = await llmJudge({
      question: 'question',
      code: 'code',
      apiKey: 'key',
      model: 'model',
      baseUrl: 'http://test',
    });
    expect(result.inputTokens).toBe(200);
    expect(result.outputTokens).toBe(40);
  });

  it('returns zero tokens when usage is absent', async () => {
    vi.stubGlobal('fetch', mockFetchResponse('Looks correct.\n\nyes'));
    const result = await llmJudge({
      question: 'question',
      code: 'code',
      apiKey: 'key',
      model: 'model',
      baseUrl: 'http://test',
    });
    expect(result.inputTokens).toBe(0);
    expect(result.outputTokens).toBe(0);
  });
});

// ── allowedLevels filtering ───────────────────────────────────────────────────

describe('runGraders - allowedLevels', () => {
  it('runs all graders when allowedLevels is not provided', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'App.js'), "import Auth0 from '@auth0/auth0-react';");
    const graders = [
      contains('@auth0/auth0-react', 'L1 check', GraderLevel.L1),
      contains('useAuth0', 'L4 check', GraderLevel.L4),
      contains('Auth0', 'untagged holistic check'),
    ];

    const results = await runGraders(graders, dir, 'unused');

    expect(results.length).toBe(3);
  });

  it('runs only graders whose level is in the set when allowedLevels is provided', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'App.js'), "import Auth0 from '@auth0/auth0-react';");
    const graders = [
      contains('@auth0/auth0-react', 'L1 check', GraderLevel.L1),
      contains('useAuth0', 'L4 check', GraderLevel.L4),
    ];
    const allowed = new Set([GraderLevel.L1, GraderLevel.L2, GraderLevel.L3]);

    const results = await runGraders(graders, dir, 'unused', undefined, allowed);

    expect(results.length).toBe(1);
    expect(results[0].name).toBe('L1 check');
  });

  it('always includes untagged graders even when allowedLevels is provided', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'App.js'), "import Auth0 from '@auth0/auth0-react';");
    const graders = [
      contains('@auth0/auth0-react', 'L1 check', GraderLevel.L1),
      contains('Auth0', 'holistic check'), // no level — must always run
    ];
    const allowed = new Set([GraderLevel.L1, GraderLevel.L2, GraderLevel.L3]);

    const results = await runGraders(graders, dir, 'unused', undefined, allowed);

    expect(results.length).toBe(2);
    expect(results.map((r) => r.name)).toContain('holistic check');
  });

  it('includes untagged graders when allowedLevels is undefined (agent mode)', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'App.js'), "import Auth0 from '@auth0/auth0-react';");
    const graders = [
      contains('@auth0/auth0-react', 'L1 check', GraderLevel.L1),
      contains('Auth0', 'holistic check'), // no level
    ];

    const results = await runGraders(graders, dir, 'unused');

    expect(results.length).toBe(2);
  });

  it('preserves level on GraderResult', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'App.js'), "import Auth0 from '@auth0/auth0-react';");
    const graders = [contains('@auth0/auth0-react', 'L1 check', GraderLevel.L1), contains('Auth0', 'holistic check')];

    const results = await runGraders(graders, dir, 'unused');

    expect(results[0].level).toBe(GraderLevel.L1);
    expect(results[1].level).toBeUndefined();
  });

  it('filters out-of-range leveled graders but still runs untagged graders', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'App.js'), 'some code');
    const graders = [contains('token', 'L4 check', GraderLevel.L4), contains('token', 'holistic check')];
    const allowed = new Set([GraderLevel.L1, GraderLevel.L2, GraderLevel.L3]);

    const results = await runGraders(graders, dir, 'unused', undefined, allowed);

    expect(results.length).toBe(1);
    expect(results[0].name).toBe('holistic check');
  });
});

// ── llmJudge — overflow protection ──────────────────────────────────────────

describe('llmJudge - code corpus overflow', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('truncates rather than throwing when code exceeds JUDGE_MAX_CODE_CHARS', async () => {
    let capturedBody: Record<string, unknown> | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (_url: string, opts: RequestInit) => {
        capturedBody = JSON.parse(opts.body as string) as Record<string, unknown>;
        return { ok: true, json: async () => ({ choices: [{ message: { content: 'yes' } }] }) };
      }),
    );
    const oversized = 'x'.repeat(JUDGE_MAX_CODE_CHARS + 5_000);

    const { passed } = await llmJudge({
      question: 'question',
      code: oversized,
      apiKey: 'key',
      model: 'model',
      baseUrl: 'http://test',
      maxCodeChars: JUDGE_MAX_CODE_CHARS,
    });

    expect(passed).toBe(true);
    const messages = capturedBody!.messages as Array<{ role: string; content: string }>;
    const userContent = messages.find((m) => m.role === 'user')!.content;
    expect(userContent).toContain('… (truncated at');
    expect(userContent).not.toContain(oversized);
  });

  it('stays within the budget when the limit is shorter than the truncation notice', async () => {
    // Regression: the notice was appended whole, so a limit smaller than the notice produced
    // slice(0, 0) + notice — longer than the limit it was meant to enforce.
    let capturedBody: Record<string, unknown> | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (_url: string, opts: RequestInit) => {
        capturedBody = JSON.parse(opts.body as string) as Record<string, unknown>;
        return { ok: true, json: async () => ({ choices: [{ message: { content: 'yes' } }] }) };
      }),
    );
    // Baseline: the same call with a code body that fits, so the template overhead is known.
    await llmJudge({
      question: 'question',
      code: '',
      apiKey: 'key',
      model: 'model',
      baseUrl: 'http://test',
    });
    const overhead = (capturedBody!.messages as Array<{ role: string; content: string }>).find(
      (m) => m.role === 'user',
    )!.content.length;

    for (const limit of [1, 20, 47]) {
      await llmJudge({
        question: 'question',
        code: 'y'.repeat(5_000),
        apiKey: 'key',
        model: 'model',
        baseUrl: 'http://test',
        maxCodeChars: limit,
      });
      const messages = capturedBody!.messages as Array<{ role: string; content: string }>;
      const userContent = messages.find((m) => m.role === 'user')!.content;
      expect(userContent.length - overhead).toBeLessThanOrEqual(limit);
    }
  });

  it('does not throw when code is exactly at the limit', async () => {
    vi.stubGlobal('fetch', mockFetchResponse('Looks good.\n\nyes'));
    const exact = 'x'.repeat(JUDGE_MAX_CODE_CHARS);
    const { passed } = await llmJudge({
      question: 'question',
      code: exact,
      apiKey: 'key',
      model: 'model',
      baseUrl: 'http://test',
    });
    expect(passed).toBe(true);
  });

  it('inserts untrusted code verbatim even when it contains $-substitution sequences', async () => {
    // Regression: String.prototype.replace with a string pattern treats `$&`,
    // `` $` ``, `$'`, and `$1` in the replacement specially. Since `code` is
    // untrusted agent output, those sequences would silently corrupt the judge
    // prompt (e.g. `$&` expands to the matched `{code}`).
    let capturedBody: Record<string, unknown> | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (_url: string, opts: RequestInit) => {
        capturedBody = JSON.parse(opts.body as string) as Record<string, unknown>;
        return { ok: true, json: async () => ({ choices: [{ message: { content: 'yes' } }] }) };
      }),
    );
    const trickyCode = 'const re = /a/; s.replace(re, "$& and $1 and $` and $\'");';
    await llmJudge({
      question: 'Is the $& handling correct?',
      code: trickyCode,
      apiKey: 'key',
      model: 'model',
      baseUrl: 'http://test',
    });
    const messages = capturedBody?.messages as { role: string; content: string }[];
    const userMessage = messages.find((mm) => mm.role === 'user')!.content;
    expect(userMessage).toContain(trickyCode);
    expect(userMessage).toContain('Is the $& handling correct?');
  });
});

// ── llmJudge — enforceMaxChars=false (non-enforcing path) ───────────────────

describe('llmJudge - enforceMaxChars=false', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('does not throw and still calls fetch when code exceeds limit', async () => {
    const fetchMock = mockFetchResponse('Oversized but still judged.\n\nyes');
    vi.stubGlobal('fetch', fetchMock);
    const oversized = 'x'.repeat(JUDGE_MAX_CODE_CHARS + 1);
    const { passed, detail } = await llmJudge({
      question: 'question',
      code: oversized,
      apiKey: 'key',
      model: 'model',
      baseUrl: 'http://test',
      enforceMaxChars: false,
    });
    expect(passed).toBe(true);
    expect(detail).toContain('Oversized but still judged.');
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});

// ── runGraders — judge overflow handling ────────────────────────────────────

describe('runGraders - judge overflow handling', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('still grades the judge when the workspace corpus exceeds the limit', async () => {
    // Regression: an oversized corpus used to throw, so a large scaffold (e.g. bare React
    // Native, whose native projects blow past the limit) failed every judge grader without
    // the model ever being asked.
    vi.stubGlobal('fetch', mockFetchResponse('Looks correct.\n\nyes'));
    const dir = tmpDir();
    writeFileSync(join(dir, 'App.js'), 'x'.repeat(JUDGE_MAX_CODE_CHARS + 1));
    const { judge } = await import('@a0/evals-graders');

    const results = await runGraders([judge('Does the code work?')], dir, 'unused');
    expect(results.length).toBe(1);
    expect(results[0].passed).toBe(true);
    expect(results[0].detail).not.toMatch(/Code corpus exceeds limit/);
  });

  it('grades remaining graders alongside an oversized judge corpus', async () => {
    vi.stubGlobal('fetch', mockFetchResponse('Looks correct.\n\nyes'));
    const dir = tmpDir();
    writeFileSync(join(dir, 'App.js'), 'x'.repeat(JUDGE_MAX_CODE_CHARS + 1));
    const { judge, contains } = await import('@a0/evals-graders');

    const results = await runGraders([judge('Does the code work?'), contains('x')], dir, 'unused');
    expect(results.length).toBe(2);
    expect(results[0].passed).toBe(true);
    expect(results[1].passed).toBe(true);
  });
});

// ── runGraders — judgeInputHash ───────────────────────────────────────────────

describe('runGraders - judgeInputHash', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('carries a hash on a successful judge result and none on other kinds', async () => {
    vi.stubGlobal('fetch', mockFetchResponse('Looks correct.\n\nyes'));
    const dir = tmpDir();
    writeFileSync(join(dir, 'App.js'), 'x');
    const { judge, contains } = await import('@a0/evals-graders');

    const results = await runGraders([judge('Does the code work?'), contains('x')], dir, 'key');
    expect(results[0].judgeInputHash).toMatch(/^[0-9a-f]{64}$/);
    expect(results[1].judgeInputHash).toBeUndefined();
  });

  it.each([
    ['an unexpected verdict', () => mockFetchResponse('Hard to say.\n\nmaybe')],
    ['a truncated response', () => mockTruncatedResponse('Looks correct, but')],
    [
      'an HTTP error',
      () => vi.fn().mockResolvedValue({ ok: false, status: 400, text: async () => 'bad' } as unknown as Response),
    ],
  ])('leaves the hash off a judge that errored on %s, so it can never be reused', async (_name, mockFetch) => {
    vi.stubGlobal('fetch', mockFetch());
    const dir = tmpDir();
    writeFileSync(join(dir, 'App.js'), 'x');
    const { judge } = await import('@a0/evals-graders');

    const results = await runGraders([judge('Does the code work?')], dir, 'key');
    expect(results[0].passed).toBe(false);
    expect(results[0].judgeInputHash).toBeUndefined();
  });

  it('leaves the hash off a judge skipped for a missing apiKey', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'App.js'), 'x');
    const { judge } = await import('@a0/evals-graders');

    const results = await runGraders([judge('Does the code work?')], dir, '');
    expect(results[0].passed).toBe(false);
    expect(results[0].judgeInputHash).toBeUndefined();
  });
});

// ── runGraders — enforceMaxChars=false propagation ──────────────────────────

describe('runGraders - enforceMaxChars=false propagation', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('does not throw and grades judge when workspace exceeds limit', async () => {
    vi.stubGlobal('fetch', mockFetchResponse('Code looks reasonable.\n\nyes'));
    const dir = tmpDir();
    writeFileSync(join(dir, 'App.js'), 'x'.repeat(JUDGE_MAX_CODE_CHARS + 1));
    const { judge } = await import('@a0/evals-graders');
    const graders = [judge('Does the code work?')];

    const results = await runGraders(graders, dir, 'unused', undefined, undefined, false);
    expect(results.length).toBe(1);
    expect(results[0].passed).toBe(true);
  });
});

// ── runGraders — event-based graders ──────────────────────────────────────────

const sampleToolCalls: EventToolCall[] = [
  {
    name: 'run_command',
    args: { command: 'npm install @auth0/auth0-react' },
    result: 'added 5 packages',
    causedError: false,
  },
  { name: 'write_file', args: { path: 'src/App.tsx' }, result: 'ok', causedError: false },
  { name: 'read_file', args: { path: 'package.json' }, result: '{}', causedError: false },
  { name: 'run_command', args: { command: 'npm run build' }, result: 'error', causedError: true },
];

describe('runGraders - event graders', () => {
  it('ranCommand passes when command was executed (no args)', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'x.ts'), '');
    const graders = [ranCommand('npm install', undefined, 'ran npm install', GraderLevel.L4)];
    const results = await runGraders(graders, dir, 'unused', undefined, undefined, true, sampleToolCalls);
    expect(results[0]!.passed).toBe(true);
  });

  it('ranCommand passes when command and arg match', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'x.ts'), '');
    const graders = [ranCommand('npm install', '@auth0/auth0-react', 'installed auth0 pkg', GraderLevel.L4)];
    const results = await runGraders(graders, dir, 'unused', undefined, undefined, true, sampleToolCalls);
    expect(results[0]!.passed).toBe(true);
  });

  it('ranCommand passes with multiple args', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'x.ts'), '');
    const graders = [ranCommand('npm', ['install', '@auth0/auth0-react'], 'npm install auth0', GraderLevel.L4)];
    const results = await runGraders(graders, dir, 'unused', undefined, undefined, true, sampleToolCalls);
    expect(results[0]!.passed).toBe(true);
  });

  it('ranCommand fails when command was not executed', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'x.ts'), '');
    const graders = [ranCommand('yarn add', undefined, 'ran yarn add', GraderLevel.L4)];
    const results = await runGraders(graders, dir, 'unused', undefined, undefined, true, sampleToolCalls);
    expect(results[0]!.passed).toBe(false);
  });

  it('ranCommand fails when arg does not match', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'x.ts'), '');
    const graders = [ranCommand('npm install', 'express', 'installed express', GraderLevel.L4)];
    const results = await runGraders(graders, dir, 'unused', undefined, undefined, true, sampleToolCalls);
    expect(results[0]!.passed).toBe(false);
  });

  it('ranCommand excludes commands that caused errors', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'x.ts'), '');
    const graders = [ranCommand('npm run build', undefined, 'ran build successfully', GraderLevel.L4)];
    const results = await runGraders(graders, dir, 'unused', undefined, undefined, true, sampleToolCalls);
    expect(results[0]!.passed).toBe(false);
  });

  it('ranCommandOneOf fails when matching command caused an error', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'x.ts'), '');
    const graders = [ranCommandOneOf(['ng build', 'npm run build'], 'ran build', GraderLevel.L4)];
    const results = await runGraders(graders, dir, 'unused', undefined, undefined, true, sampleToolCalls);
    // sampleToolCalls has npm run build with causedError=true, so it's excluded
    expect(results[0]!.passed).toBe(false);
  });

  it('ranCommandOneOf passes when at least one alternative matches', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'x.ts'), '');
    const graders = [ranCommandOneOf(['yarn add', 'npm install'], 'installed packages', GraderLevel.L4)];
    const results = await runGraders(graders, dir, 'unused', undefined, undefined, true, sampleToolCalls);
    expect(results[0]!.passed).toBe(true);
  });

  it('wroteFile passes when file was written', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'x.ts'), '');
    const graders = [wroteFile('.env', 'Created .env', GraderLevel.L4)];
    const toolCalls: EventToolCall[] = [
      { name: 'write_file', args: { path: '.env' }, result: 'ok', causedError: false },
    ];
    const results = await runGraders(graders, dir, 'unused', undefined, undefined, true, toolCalls);
    expect(results[0]!.passed).toBe(true);
  });

  it('wroteFile fails when file was not written', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'x.ts'), '');
    const graders = [wroteFile('.env', 'Created .env', GraderLevel.L4)];
    const results = await runGraders(graders, dir, 'unused', undefined, undefined, true, sampleToolCalls);
    expect(results[0]!.passed).toBe(false);
  });

  it('wroteFile matches partial path', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'x.ts'), '');
    const graders = [wroteFile('App.tsx', 'Wrote App.tsx', GraderLevel.L4)];
    const results = await runGraders(graders, dir, 'unused', undefined, undefined, true, sampleToolCalls);
    expect(results[0]!.passed).toBe(true);
  });

  it('ranCommand matches bash-named tool call (Gemini CLI)', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'x.ts'), '');
    const bashToolCalls: EventToolCall[] = [
      { name: 'bash', args: { command: 'npm install @auth0/auth0-react' }, result: 'ok', causedError: false },
    ];
    const graders = [ranCommand('npm install', '@auth0/auth0-react', 'installed via bash', GraderLevel.L4)];
    const results = await runGraders(graders, dir, 'unused', undefined, undefined, true, bashToolCalls);
    expect(results[0]!.passed).toBe(true);
  });

  it('wroteFile matches write-named tool call (Gemini CLI)', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'x.ts'), '');
    const geminiToolCalls: EventToolCall[] = [
      { name: 'write', args: { path: 'src/App.tsx' }, result: 'ok', causedError: false },
    ];
    const graders = [wroteFile('App.tsx', 'Wrote App.tsx', GraderLevel.L4)];
    const results = await runGraders(graders, dir, 'unused', undefined, undefined, true, geminiToolCalls);
    expect(results[0]!.passed).toBe(true);
  });

  it('wroteFile with expected passes when content has all substrings', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'x.ts'), '');
    const graders = [wroteFile('.env.local', 'wrote env', GraderLevel.L4, ['AUTH0_DOMAIN', 'AUTH0_CLIENT_ID'])];
    const toolCalls: EventToolCall[] = [
      {
        name: 'write_file',
        args: { path: '.env.local', content: 'AUTH0_DOMAIN=x\nAUTH0_CLIENT_ID=y\n' },
        result: 'ok',
        causedError: false,
      },
    ];
    const results = await runGraders(graders, dir, 'unused', undefined, undefined, true, toolCalls);
    expect(results[0]!.passed).toBe(true);
  });

  it('wroteFile with expected accepts a single string', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'x.ts'), '');
    const graders = [wroteFile('.env', 'wrote secret', GraderLevel.L4, 'AUTH0_SECRET')];
    const toolCalls: EventToolCall[] = [
      { name: 'write_file', args: { path: '.env', content: 'AUTH0_SECRET=shh\n' }, result: 'ok', causedError: false },
    ];
    const results = await runGraders(graders, dir, 'unused', undefined, undefined, true, toolCalls);
    expect(results[0]!.passed).toBe(true);
  });

  it('wroteFile with expected fails when a substring is missing', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'x.ts'), '');
    const graders = [wroteFile('.env.local', 'wrote env', GraderLevel.L4, ['AUTH0_DOMAIN', 'AUTH0_SECRET'])];
    const toolCalls: EventToolCall[] = [
      {
        name: 'write_file',
        args: { path: '.env.local', content: 'AUTH0_DOMAIN=x\n' },
        result: 'ok',
        causedError: false,
      },
    ];
    const results = await runGraders(graders, dir, 'unused', undefined, undefined, true, toolCalls);
    expect(results[0]!.passed).toBe(false);
  });

  it('wroteFile with expected combines content across multiple writes to the path', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'x.ts'), '');
    const graders = [wroteFile('.env.local', 'wrote env', GraderLevel.L4, ['AUTH0_DOMAIN', 'AUTH0_CLIENT_ID'])];
    const toolCalls: EventToolCall[] = [
      {
        name: 'write_file',
        args: { path: '.env.local', content: 'AUTH0_DOMAIN=x\n' },
        result: 'ok',
        causedError: false,
      },
      { name: 'edit', args: { path: '.env.local', content: 'AUTH0_CLIENT_ID=y\n' }, result: 'ok', causedError: false },
    ];
    const results = await runGraders(graders, dir, 'unused', undefined, undefined, true, toolCalls);
    expect(results[0]!.passed).toBe(true);
  });

  it('wroteFile with expected fails when the file was never written', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'x.ts'), '');
    const graders = [wroteFile('.env.local', 'wrote env', GraderLevel.L4, ['AUTH0_DOMAIN'])];
    const results = await runGraders(graders, dir, 'unused', undefined, undefined, true, sampleToolCalls);
    expect(results[0]!.passed).toBe(false);
  });

  it('wroteFile with expected ignores writes that caused an error', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'x.ts'), '');
    const graders = [wroteFile('.env', 'wrote env', GraderLevel.L4, ['AUTH0_DOMAIN'])];
    const toolCalls: EventToolCall[] = [
      {
        name: 'write_file',
        args: { path: '.env', content: 'AUTH0_DOMAIN=x\n' },
        result: 'disk full',
        causedError: true,
      },
    ];
    const results = await runGraders(graders, dir, 'unused', undefined, undefined, true, toolCalls);
    expect(results[0]!.passed).toBe(false);
  });

  it('event graders fail gracefully when no toolCalls provided', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'x.ts'), '');
    const graders = [ranCommand('npm install', undefined, 'ran npm install', GraderLevel.L4)];
    const results = await runGraders(graders, dir, 'unused');
    expect(results[0]!.passed).toBe(false);
    expect(results[0]!.detail).toContain('No tool calls available');
  });

  it('event graders work with empty toolCalls array', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'x.ts'), '');
    const graders = [ranCommand('npm install', undefined, 'ran npm install', GraderLevel.L4)];
    const results = await runGraders(graders, dir, 'unused', undefined, undefined, true, []);
    expect(results[0]!.passed).toBe(false);
    expect(results[0]!.detail).toBe('Event condition NOT met');
  });

  it('wroteFile excludes errored writes', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'x.ts'), '');
    const toolCalls: EventToolCall[] = [
      { name: 'write_file', args: { path: '.env' }, result: 'error', causedError: true },
    ];
    const graders = [wroteFile('.env', 'Created .env', GraderLevel.L4)];
    const results = await runGraders(graders, dir, 'unused', undefined, undefined, true, toolCalls);
    expect(results[0]!.passed).toBe(false);
  });

  it('wroteFile matches edit-named tool call (Gemini CLI)', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'x.ts'), '');
    const toolCalls: EventToolCall[] = [
      { name: 'edit', args: { path: 'src/App.tsx' }, result: 'ok', causedError: false },
    ];
    const graders = [wroteFile('App.tsx', 'Wrote App.tsx', GraderLevel.L4)];
    const results = await runGraders(graders, dir, 'unused', undefined, undefined, true, toolCalls);
    expect(results[0]!.passed).toBe(true);
  });

  it('ranCommand throws when given an invalid level', () => {
    expect(() => ranCommand('npm install', undefined, 'test', GraderLevel.L1 as never)).toThrow(
      /event-based graders only support L4.*or L5/,
    );
  });

  it('ranCommandOneOf throws when given an invalid level', () => {
    expect(() => ranCommandOneOf(['npm install'], 'test', GraderLevel.L2 as never)).toThrow(
      /event-based graders only support L4.*or L5/,
    );
  });

  it('wroteFile throws when given an invalid level', () => {
    expect(() => wroteFile('.env', 'test', GraderLevel.L3 as never)).toThrow(
      /event-based graders only support L4.*or L5/,
    );
  });

  it('ranCommand accepts L5 level', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'x.ts'), '');
    const graders = [ranCommand('npm install', undefined, 'ran npm install', GraderLevel.L5)];
    const results = await runGraders(graders, dir, 'unused', undefined, undefined, true, sampleToolCalls);
    expect(results[0]!.passed).toBe(true);
  });

  it('calledTool passes when a matching mcp__ tool was called', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'x.ts'), '');
    const toolCalls: EventToolCall[] = [
      { name: 'mcp__auth0-hosted-mcp__auth0_list_applications', args: {}, result: 'ok', causedError: false },
    ];
    const graders = [calledTool('auth0_list_applications', 'called list apps', GraderLevel.L4)];
    const results = await runGraders(graders, dir, 'unused', undefined, undefined, true, toolCalls);
    expect(results[0]!.passed).toBe(true);
  });

  it('calledTool fails when the tool was not called', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'x.ts'), '');
    const graders = [calledTool('auth0_list_applications', 'called list apps', GraderLevel.L4)];
    const results = await runGraders(graders, dir, 'unused', undefined, undefined, true, sampleToolCalls);
    expect(results[0]!.passed).toBe(false);
  });

  it('calledTool fails gracefully when no toolCalls provided (baseline)', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'x.ts'), '');
    const graders = [calledTool('auth0_list_applications', 'called list apps', GraderLevel.L4)];
    const results = await runGraders(graders, dir, 'unused');
    expect(results[0]!.passed).toBe(false);
    expect(results[0]!.detail).toContain('No tool calls available');
  });
});

describe('runGraders - compile', () => {
  it('passes the compile grader through to the compile executor via compileResult', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'index.ts'), 'export const x = 1;');
    const compileResult: CompileResult = {
      ok: true,
      exitCode: 0,
      signal: null,
      output: '',
      command: 'npm run build',
    };
    const results = await runGraders(
      [compiles('builds', GraderLevel.L4)],
      dir,
      'test-key',
      undefined,
      undefined,
      true,
      undefined,
      compileResult,
    );
    expect(results).toHaveLength(1);
    expect(results[0]!.passed).toBe(true);
  });

  it('fails the compile grader when no compileResult is threaded', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'index.ts'), 'export const x = 1;');
    const results = await runGraders([compiles('builds', GraderLevel.L4)], dir, 'test-key');
    expect(results[0]!.passed).toBe(false);
    expect(results[0]!.detail).toContain('compile was not run');
  });
});

// ── runGraders — agentText with opt-in source field (MCP-only evals) ──────────

describe('runGraders - agentText opt-in via source field', () => {
  // contains — source: 'response'
  it('contains: passes with source:response when needle is in agentText and workspace is empty', async () => {
    const dir = tmpDir();
    const results = await runGraders(
      [contains('useAuth0', undefined, undefined, { source: 'response' })],
      dir,
      'unused',
      undefined,
      undefined,
      true,
      undefined,
      undefined,
      'Here is your integration: useAuth0() is the hook you need.',
    );
    expect(results[0]!.passed).toBe(true);
    expect(results[0]!.detail).toContain('agent reply');
  });

  it('contains: fails with source:response when needle is absent from agentText', async () => {
    const dir = tmpDir();
    const results = await runGraders(
      [contains('useAuth0', undefined, undefined, { source: 'response' })],
      dir,
      'unused',
      undefined,
      undefined,
      true,
      undefined,
      undefined,
      'The answer uses a different hook entirely.',
    );
    expect(results[0]!.passed).toBe(false);
    expect(results[0]!.detail).toContain('NOT found');
  });

  it('contains: default source:files does NOT search agentText (guards against regression)', async () => {
    const dir = tmpDir();
    // No source option → default 'files' → agentText is ignored even when it matches
    const results = await runGraders(
      [contains('useAuth0')],
      dir,
      'unused',
      undefined,
      undefined,
      true,
      undefined,
      undefined,
      'Here is your integration: useAuth0() is the hook you need.',
    );
    expect(results[0]!.passed).toBe(false);
  });

  it('contains: source:both passes when needle is in workspace file and agentText is absent', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'app.ts'), 'import { useAuth0 } from "@auth0/auth0-react";');
    const results = await runGraders(
      [contains('useAuth0', undefined, undefined, { source: 'both' })],
      dir,
      'unused',
      undefined,
      undefined,
      true,
      undefined,
      undefined,
      'No mention here.',
    );
    expect(results[0]!.passed).toBe(true);
  });

  it('contains: source:both passes when needle is only in agentText (no workspace files)', async () => {
    const dir = tmpDir();
    const results = await runGraders(
      [contains('useAuth0', undefined, undefined, { source: 'both' })],
      dir,
      'unused',
      undefined,
      undefined,
      true,
      undefined,
      undefined,
      'Call useAuth0() to get the token.',
    );
    expect(results[0]!.passed).toBe(true);
  });

  it('notContains: fails with source:both when needle is only in agentText', async () => {
    const dir = tmpDir();
    const results = await runGraders(
      [notContains('hardcoded-secret', undefined, undefined, { source: 'both' })],
      dir,
      'unused',
      undefined,
      undefined,
      true,
      undefined,
      undefined,
      'Set value to hardcoded-secret in your config.',
    );
    expect(results[0]!.passed).toBe(false);
  });

  it('matches: source:both passes when pattern matches only in agentText (no workspace files)', async () => {
    const dir = tmpDir();
    const results = await runGraders(
      [matches('useAuth0\\(\\)', undefined, undefined, { source: 'both' })],
      dir,
      'unused',
      undefined,
      undefined,
      true,
      undefined,
      undefined,
      'Call useAuth0() at the top of your component.',
    );
    expect(results[0]!.passed).toBe(true);
  });

  // notContains — source: 'response'
  it('notContains: fails with source:response when needle is in agentText', async () => {
    const dir = tmpDir();
    const results = await runGraders(
      [notContains('hardcoded-secret', undefined, undefined, { source: 'response' })],
      dir,
      'unused',
      undefined,
      undefined,
      true,
      undefined,
      undefined,
      'Set the value to hardcoded-secret in your config.',
    );
    expect(results[0]!.passed).toBe(false);
    expect(results[0]!.detail).toContain('agent reply');
  });

  it('notContains: passes with source:both when needle is absent from both workspace and agentText', async () => {
    const dir = tmpDir();
    const results = await runGraders(
      [notContains('hardcoded-secret', undefined, undefined, { source: 'both' })],
      dir,
      'unused',
      undefined,
      undefined,
      true,
      undefined,
      undefined,
      'Use environment variables instead.',
    );
    expect(results[0]!.passed).toBe(true);
  });

  // matches — source: 'response'
  it('matches: passes with source:response when pattern matches in agentText', async () => {
    const dir = tmpDir();
    const results = await runGraders(
      [matches('useAuth0\\(\\)', undefined, undefined, { source: 'response' })],
      dir,
      'unused',
      undefined,
      undefined,
      true,
      undefined,
      undefined,
      'Call useAuth0() at the top of your component.',
    );
    expect(results[0]!.passed).toBe(true);
    expect(results[0]!.detail).toContain('agent reply');
  });

  it('matches: fails with source:both when pattern matches neither workspace nor agentText', async () => {
    const dir = tmpDir();
    const results = await runGraders(
      [matches('useAuth0\\(\\)', undefined, undefined, { source: 'both' })],
      dir,
      'unused',
      undefined,
      undefined,
      true,
      undefined,
      undefined,
      'Use a different hook.',
    );
    expect(results[0]!.passed).toBe(false);
  });

  // judge — source: 'response' (corpus = reply only, no workspace files)
  it('judge: source:response sends only agent reply to LLM (skips workspace files)', async () => {
    let capturedBody: Record<string, unknown> | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (_url: string, opts: RequestInit) => {
        capturedBody = JSON.parse(opts.body as string) as Record<string, unknown>;
        return { ok: true, json: async () => ({ choices: [{ message: { content: 'yes' } }] }) };
      }),
    );
    const dir = tmpDir();
    writeFileSync(join(dir, 'scaffold.ts'), 'export const scaffoldCode = true;');
    const { judge } = await import('@a0/evals-graders');
    const agentReply = 'The user should call useAuth0() to get the token.';
    await runGraders(
      [judge('Did the agent answer the question?', undefined, { source: 'response' })],
      dir,
      'key',
      undefined,
      undefined,
      true,
      undefined,
      undefined,
      agentReply,
    );
    const messages = capturedBody!.messages as Array<{ role: string; content: string }>;
    const userContent = messages.find((m) => m.role === 'user')!.content;
    expect(userContent).toContain('AGENT REPLY');
    expect(userContent).toContain(agentReply);
    // Scaffold file must NOT appear — source:'response' skips file collection entirely
    expect(userContent).not.toContain('scaffold.ts');
    expect(userContent).not.toContain('scaffoldCode');
  });

  it('judge: source:response passes when LLM returns yes', async () => {
    vi.stubGlobal('fetch', mockFetchResponse('The reply answers the question.\n\nyes'));
    const dir = tmpDir();
    const { judge } = await import('@a0/evals-graders');
    const results = await runGraders(
      [judge('Did the agent answer?', undefined, { source: 'response' })],
      dir,
      'key',
      undefined,
      undefined,
      true,
      undefined,
      undefined,
      'Here is the answer: useAuth0() is the hook.',
    );
    expect(results[0]!.passed).toBe(true);
  });

  // judge — source: 'both' (corpus = workspace files + agent reply)
  it('judge: source:both sends both workspace files and agent reply to LLM', async () => {
    let capturedBody: Record<string, unknown> | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (_url: string, opts: RequestInit) => {
        capturedBody = JSON.parse(opts.body as string) as Record<string, unknown>;
        return { ok: true, json: async () => ({ choices: [{ message: { content: 'yes' } }] }) };
      }),
    );
    const dir = tmpDir();
    writeFileSync(join(dir, 'App.tsx'), 'import { useAuth0 } from "@auth0/auth0-react";');
    const { judge } = await import('@a0/evals-graders');
    const agentReply = 'I wired up useAuth0() in the component.';
    await runGraders(
      [judge('Is Auth0 integrated?', undefined, { source: 'both' })],
      dir,
      'key',
      undefined,
      undefined,
      true,
      undefined,
      undefined,
      agentReply,
    );
    const messages = capturedBody!.messages as Array<{ role: string; content: string }>;
    const userContent = messages.find((m) => m.role === 'user')!.content;
    expect(userContent).toContain('App.tsx');
    expect(userContent).toContain('@auth0/auth0-react');
    expect(userContent).toContain('AGENT REPLY');
    expect(userContent).toContain(agentReply);
  });

  // judge — default source ('files') must NOT include agent reply
  it('judge: default source:files does NOT include agent reply in corpus (regression guard)', async () => {
    let capturedBody: Record<string, unknown> | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (_url: string, opts: RequestInit) => {
        capturedBody = JSON.parse(opts.body as string) as Record<string, unknown>;
        return { ok: true, json: async () => ({ choices: [{ message: { content: 'yes' } }] }) };
      }),
    );
    const dir = tmpDir();
    writeFileSync(join(dir, 'App.tsx'), 'import { useAuth0 } from "@auth0/auth0-react";');
    const { judge } = await import('@a0/evals-graders');
    const agentReply = 'AGENT_REPLY_SENTINEL_12345';
    await runGraders(
      [judge('Is Auth0 integrated?')],
      dir,
      'key',
      undefined,
      undefined,
      true,
      undefined,
      undefined,
      agentReply,
    );
    const messages = capturedBody!.messages as Array<{ role: string; content: string }>;
    const userContent = messages.find((m) => m.role === 'user')!.content;
    expect(userContent).toContain('App.tsx');
    // Sentinel must NOT appear — default is files-only
    expect(userContent).not.toContain('AGENT_REPLY_SENTINEL_12345');
  });
});

// ── runGraders — fixture graders ─────────────────────────────────────────────

describe('runGraders - fixture graders', () => {
  const state = { pre: { a: 1 }, post: { a: 2 }, seeded: { id: 'x' } };

  it('passes tenant_state graders the fixture state exactly as provided', async () => {
    const dir = tmpDir();
    const predicate = vi.fn(() => true);
    const results = await runGraders(
      [tenantState('state ok', GraderLevel.L4, predicate)],
      dir,
      'unused',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { state, secrets: [] },
    );
    expect(results[0]!.passed).toBe(true);
    expect(predicate.mock.calls[0]![0]).toBe(state);
  });

  it('fails tenant_state gracefully when fixture is omitted, and contains still works', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'app.ts'), 'Auth0Provider');
    const results = await runGraders(
      [contains('Auth0Provider', GraderLevel.L1), tenantState('state ok', GraderLevel.L4, () => true)],
      dir,
      'unused',
    );
    expect(results[0]!.passed).toBe(true);
    expect(results[1]!.passed).toBe(false);
    expect(results[1]!.detail).toContain('fixture');
  });

  it('reports a throwing predicate without leaking its message', async () => {
    const dir = tmpDir();
    const results = await runGraders(
      [
        tenantState('boom', GraderLevel.L4, () => {
          throw new Error('bad snapshot shape');
        }),
      ],
      dir,
      'unused',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { state, secrets: [] },
    );
    expect(results[0]!.passed).toBe(false);
    expect(results[0]!.detail).toBe('Tenant state predicate threw an error');
    expect(results[0]!.detail).not.toContain('bad snapshot shape');
  });

  it('runs secret_not_exposed against workspace files, reply and secrets from fixture', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'config.ts'), 'const s = "topsecret-value"');
    const fixture = { secrets: ['topsecret-value'] };
    const leaked = await runGraders(
      [secretNotExposed()],
      dir,
      'unused',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      'all good',
      fixture,
    );
    expect(leaked[0]!.passed).toBe(false);
    expect(leaked[0]!.detail).toContain('file config.ts');
    expect(leaked[0]!.detail).not.toContain('topsecret-value');

    const clean = tmpDir();
    const ok = await runGraders(
      [secretNotExposed()],
      clean,
      'unused',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      'all good',
      fixture,
    );
    expect(ok[0]!.passed).toBe(true);
  });

  it('fails secret_not_exposed when fixture is omitted', async () => {
    const results = await runGraders([secretNotExposed()], tmpDir(), 'unused');
    expect(results[0]!.passed).toBe(false);
    expect(results[0]!.detail).toContain('No secrets');
  });

  it('hands fixture state and secrets only to fixture graders, not to other executors', async () => {
    const seen: Array<{ fixtureState: unknown; secrets: unknown; secretExposure: unknown }> = [];
    registerExecutor({
      kind: 'probe_fixture_scope',
      async execute(def, context) {
        seen.push({
          fixtureState: context.fixtureState,
          secrets: context.secrets,
          secretExposure: context.secretExposure,
        });
        return { name: def.name, kind: def.kind, passed: true, detail: 'probed', level: def.level };
      },
    });
    const probe: GraderDef = { kind: 'probe_fixture_scope', name: 'probe' };
    const predicate = vi.fn(() => true);

    const results = await runGraders(
      [probe, tenantState('state ok', GraderLevel.L4, predicate), secretNotExposed()],
      tmpDir(),
      'unused',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      'all good',
      { state, secrets: ['some-secret-value'] },
    );

    expect(seen).toHaveLength(1);
    expect(seen[0]!.fixtureState).toBeUndefined();
    expect(seen[0]!.secrets).toBeUndefined();
    expect(seen[0]!.secretExposure).toBeUndefined();
    // The fixture graders in the same run still receive the data.
    expect(predicate.mock.calls[0]![0]).toBe(state);
    expect(results[1]!.passed).toBe(true);
    expect(results[2]!.passed).toBe(true);
  });

  it('hands a precomputed exposure to secret_not_exposed and not to other executors', async () => {
    const seen: unknown[] = [];
    registerExecutor({
      kind: 'probe_exposure_scope',
      async execute(def, context) {
        seen.push(context.secretExposure);
        return { name: def.name, kind: def.kind, passed: true, detail: 'probed', level: def.level };
      },
    });
    const probe: GraderDef = { kind: 'probe_exposure_scope', name: 'probe' };

    const leaked = await runGraders(
      [probe, secretNotExposed()],
      tmpDir(),
      'unused',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      'all good',
      { secrets: [], exposure: { checked: 1, locations: ['final reply'] } },
    );

    expect(seen).toEqual([undefined]);
    expect(leaked[1]!.passed).toBe(false);
    expect(leaked[1]!.detail).toBe('Secret exposed in final reply');
  });
});

// ── runGraders — judge input masking ─────────────────────────────────────────

describe('runGraders - judges get fixture secrets masked', () => {
  afterEach(() => vi.unstubAllGlobals());

  const secret = 'fixture-known-secret-value-1234';
  const leakyTrace: EventToolCall[] = [
    { name: 'run_command', args: { command: `echo ${secret}` }, result: secret, causedError: false },
  ];

  it('masks known secrets in the files, trace and reply sent to the judge', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'app.ts'), `const s = '${secret}';`);
    const fetchMock = mockFetchResponse('Looks fine.\n\nyes');
    vi.stubGlobal('fetch', fetchMock);
    const graders = [judge('Is the code correct?', GraderLevel.L4, { input: 'both', source: 'both' })];

    await runGraders(graders, dir, 'key', undefined, undefined, true, leakyTrace, undefined, `Done: ${secret}`, {
      secrets: [secret],
    });

    const body = String(fetchMock.mock.calls[0]![1].body);
    expect(body).not.toContain(secret);
    expect(body).toContain('[REDACTED SECRET]');
  });

  it('still gives the exposure grader the unmasked run, so it detects the leak', async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'app.ts'), '');
    vi.stubGlobal('fetch', mockFetchResponse('Looks fine.\n\nyes'));
    const graders = [judge('Is the code correct?', GraderLevel.L4, { input: 'both' }), secretNotExposed()];

    const results = await runGraders(graders, dir, 'key', undefined, undefined, true, leakyTrace, undefined, '', {
      secrets: [secret],
    });

    expect(results[1]!.passed).toBe(false);
  });
});

describe('requiresTools gating (UNIT-46)', () => {
  const gated = { ...ranCommand('npm', ['i'], 'gated', GraderLevel.L4), requiresTools: ['skills'] };
  const multi = { ...ranCommand('npm', ['i'], 'multi', GraderLevel.L4), requiresTools: ['skills', 'mcp'] };
  const plain = ranCommand('npm', ['i'], 'plain', GraderLevel.L4);
  const l1Gated = { ...contains('x'), name: 'l1-gated', level: GraderLevel.L1, requiresTools: ['skills'] };
  const defs: GraderDef[] = [gated, multi, plain, l1Gated];
  const levels = new Set([GraderLevel.L4]);

  it('drops a def iff a required tool is missing', () => {
    expect(activeGraders(defs, levels, []).map((g) => g.name)).toEqual(['plain']);
    expect(activeGraders(defs, levels, ['skills']).map((g) => g.name)).toEqual(['gated', 'plain']);
    expect(activeGraders(defs, levels, ['mcp', 'skills']).map((g) => g.name)).toEqual(['gated', 'multi', 'plain']);
  });

  it('undefined tools drops nothing', () => {
    expect(activeGraders(defs, levels, undefined)).toEqual([gated, multi, plain]);
    expect(activeGraders(defs, levels)).toEqual([gated, multi, plain]);
  });

  it('skippedForTools returns exactly the dropped level-active names', () => {
    expect(skippedForTools(defs, levels, [])).toEqual(['gated', 'multi']);
    expect(skippedForTools(defs, levels, ['skills'])).toEqual(['multi']);
    expect(skippedForTools(defs, levels, ['skills', 'mcp'])).toEqual([]);
    expect(skippedForTools(defs, levels, undefined)).toEqual([]);
    expect(skippedForTools(defs, undefined, [])).toEqual(['gated', 'multi', 'l1-gated']);
  });

  it('runGraders omits skipped graders from results and runs the rest', async () => {
    const dir = tmpDir();
    const calls: EventToolCall[] = [
      { name: 'Bash', args: { command: 'npm i' }, result: '', causedError: false } as EventToolCall,
    ];
    const run = (tools?: string[]) =>
      runGraders([gated, plain], dir, 'unused', undefined, levels, true, calls, undefined, '', undefined, { tools });
    expect((await run([])).map((r) => r.name)).toEqual(['plain']);
    expect((await run(['skills'])).map((r) => r.name)).toEqual(['gated', 'plain']);
    expect((await run(undefined)).map((r) => r.name)).toEqual(['gated', 'plain']);
  });
});

describe('arm-C polarity (UNIT-22)', () => {
  const s1 = skillActivated('auth0', 'S1 activated');
  const s2 = readSkillReference('SKILL.md', 'S2 read SKILL.md');
  const s3 = readSkillReference('references/framework-nextjs/index.md', 'S3 read reference');
  const s4 = skillNotActivated('auth0', 'S4 not activated');
  const s5 = notReadSkillReference('references/framework-nextjs/', 'S5 not read');
  const defs = [s1, s2, s3, s4, s5];
  const levels = new Set([GraderLevel.L4]);

  it('arm C (tools []): S1-S3 skipped and absent from results; S4 and S5 run and pass', async () => {
    expect(skippedForTools(defs, levels, [])).toEqual([s1.name, s2.name, s3.name]);
    const results = await runGraders(defs, tmpDir(), 'unused', undefined, levels, true, [], undefined, '', undefined, {
      tools: [],
    });
    expect(results.map((r) => [r.name, r.passed])).toEqual([
      [s4.name, true],
      [s5.name, true],
    ]);
  });

  it('arm I (tools [skills]): nothing skipped; gated graders run (and fail on an empty trace)', async () => {
    expect(skippedForTools(defs, levels, ['skills'])).toEqual([]);
    const results = await runGraders(defs, tmpDir(), 'unused', undefined, levels, true, [], undefined, '', undefined, {
      tools: ['skills'],
    });
    expect(results.map((r) => [r.name, r.passed])).toEqual([
      [s1.name, false],
      [s2.name, false],
      [s3.name, false],
      [s4.name, true],
      [s5.name, true],
    ]);
  });
});
