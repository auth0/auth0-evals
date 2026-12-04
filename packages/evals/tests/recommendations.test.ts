import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTmpDir } from './tmp.js';
import { TEST_CONFIG } from './setup-config.js';
import { collectSkillContent, collectSkillFiles } from '../src/recommendations/collect-skill-content.js';
import type { RecommendationInput } from '../src/recommendations/generator.js';
import { redactKnownSecrets, setFrameworkConfig } from '@a0/evals-core';
import type { RunRecord, ScoredResult, EvalDefinition } from '@a0/evals-core';
import { generateRunRecommendations } from '../src/recommendations/run-helper.js';

const tmpDir = makeTmpDir('recommendations_test_');

// ── collectSkillContent ─────────────────────────────────────────────────────

describe('collectSkillContent', () => {
  it('returns empty string when no skill dirs provided', () => {
    expect(collectSkillContent({})).toBe('');
  });

  it('returns empty string when all dirs are null', () => {
    expect(collectSkillContent({ 'auth0-react': null, 'auth0-express': null })).toBe('');
  });

  it('reads SKILL.md from a valid skill directory', () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'SKILL.md'), '# Auth0 React Skill\nSome content');

    const result = collectSkillContent({ 'auth0-react': dir });
    expect(result).toContain('## Skill: auth0-react');
    expect(result).toContain('# Auth0 React Skill');
    expect(result).toContain('Some content');
  });

  it('reads references/*.md files', () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'SKILL.md'), '# Skill');
    mkdirSync(join(dir, 'references'));
    writeFileSync(join(dir, 'references', 'setup.md'), 'Setup instructions');
    writeFileSync(join(dir, 'references', 'api.md'), 'API reference');

    const result = collectSkillContent({ 'my-skill': dir });
    expect(result).toContain('### my-skill/references/setup.md');
    expect(result).toContain('Setup instructions');
    expect(result).toContain('### my-skill/references/api.md');
    expect(result).toContain('API reference');
  });

  it('ignores non-.md files in references/', () => {
    const dir = tmpDir();
    writeFileSync(join(dir, 'SKILL.md'), '# Skill');
    mkdirSync(join(dir, 'references'));
    writeFileSync(join(dir, 'references', 'data.json'), '{}');
    writeFileSync(join(dir, 'references', 'notes.md'), 'Notes');

    const result = collectSkillContent({ skill: dir });
    expect(result).toContain('notes.md');
    expect(result).not.toContain('data.json');
  });

  it('reads references stored as directories', () => {
    // The auth0 skill keeps each reference in its own directory, so a flat
    // readdir for `*.md` matches nothing and the whole pool goes missing.
    const dir = tmpDir();
    writeFileSync(join(dir, 'SKILL.md'), '# Router');
    mkdirSync(join(dir, 'references', 'feature-mfa'), { recursive: true });
    writeFileSync(join(dir, 'references', 'feature-mfa', 'index.md'), 'MFA hub');
    writeFileSync(join(dir, 'references', 'feature-mfa', 'enrollment.md'), 'MFA leaf');

    const result = collectSkillContent({ auth0: dir });
    expect(result).toContain('### auth0/references/feature-mfa/index.md');
    expect(result).toContain('MFA hub');
    expect(result).toContain('MFA leaf');
  });

  it('handles multiple skills', () => {
    const dir1 = tmpDir();
    const dir2 = tmpDir();
    writeFileSync(join(dir1, 'SKILL.md'), 'Skill A');
    writeFileSync(join(dir2, 'SKILL.md'), 'Skill B');

    const result = collectSkillContent({ 'skill-a': dir1, 'skill-b': dir2 });
    expect(result).toContain('## Skill: skill-a');
    expect(result).toContain('## Skill: skill-b');
    expect(result).toContain('Skill A');
    expect(result).toContain('Skill B');
  });

  it('skips skills with missing SKILL.md gracefully', () => {
    const dir = tmpDir();
    // No SKILL.md created

    const result = collectSkillContent({ 'empty-skill': dir });
    expect(result).toBe('');
  });

  it('does not throw when the references path is unreadable', () => {
    // Recommendations run for every job and must never throw (generateRunRecommendations
    // calls this outside generateRecommendations' try/catch), so an IO fault while
    // walking references has to degrade to less content rather than an exception.
    // A `references` file where a directory is expected makes readdirSync throw ENOTDIR.
    const dir = tmpDir();
    writeFileSync(join(dir, 'SKILL.md'), '# Router');
    writeFileSync(join(dir, 'references'), 'not a directory');

    let files;
    expect(() => {
      files = collectSkillFiles({ auth0: dir });
    }).not.toThrow();
    // The readable SKILL.md still comes back; only the unreadable walk is skipped.
    expect(files).toEqual([{ skill: 'auth0', relPath: 'SKILL.md', content: '# Router' }]);
  });
});

// ── generateRecommendations ─────────────────────────────────────────────────

describe('generateRecommendations', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  function makeInput(workspace: string): RecommendationInput {
    const record: RunRecord = {
      taskName: 'test_eval',
      model: 'test-model',
      sessionId: 'sess-1',
      startTime: 0,
      endTime: 10000,
      toolCalls: [
        {
          name: 'write_file',
          args: { path: 'src/App.tsx' },
          result: 'ok',
          startTime: 0,
          endTime: 1000,
          isDocLookup: false,
          isInterruption: false,
          causedError: false,
          actionType: 'implementation',
          isRetry: false,
          recoveredFromError: false,
        },
      ],
      turnMetrics: [],
      providerErrors: [],
      inputTokens: 1000,
      outputTokens: 500,
      costUsd: 0.01,
      status: 'success',
      finalSummary: 'Done',
      workspace,
    };

    const scored: ScoredResult = {
      runRecord: record,
      dimensions: [
        { name: 'Correctness', weight: 0.25, rawScore: 90, grade: 'A', notes: '', weighted: 22.5 },
        { name: 'Efficiency', weight: 0.14, rawScore: 100, grade: 'A', notes: '', weighted: 14 },
      ],
      overallScore: 90,
      overallGrade: 'A',
      graderResults: [
        {
          name: 'has Auth0Provider',
          kind: 'contains',
          passed: true,
          detail: 'found',
          level: 'positive_presence' as never,
        },
        {
          name: 'no hardcoded secrets',
          kind: 'not_contains',
          passed: true,
          detail: 'not found',
          level: 'security' as never,
        },
      ],
      graderPassRate: 1.0,
    };

    return {
      evalId: 'react_quickstart',
      model: 'test-model',
      tools: ['skills'],
      userPrompt: 'Add Auth0 login to the React app',
      workspace,
      scored,
      record,
      skillContent: '## Skill: auth0-react\n# Auth0 React SDK',
      apiKey: 'test-key',
      baseUrl: 'https://example.com',
      judgeModel: 'claude-sonnet-4-5',
    };
  }

  it('returns parsed recommendations on successful LLM response', async () => {
    const { generateRecommendations } = await import('../src/recommendations/generator.js');
    const dir = tmpDir();
    mkdirSync(join(dir, 'src'), { recursive: true });
    writeFileSync(join(dir, 'src', 'App.tsx'), 'export default function App() {}');

    const llmResponse = JSON.stringify({
      recommendations: [
        {
          category: 'skill',
          severity: 'medium',
          issue: 'Missing audience docs',
          suggestion: 'Add audience parameter to Quick Start',
          context: 'SKILL.md Step 3',
        },
      ],
      summary: 'The skill docs could highlight the audience parameter more prominently.',
    });

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: llmResponse } }] }),
    });

    const result = await generateRecommendations(makeInput(dir));
    expect(result).toBeDefined();
    expect(result!.eval_id).toBe('react_quickstart');
    expect(result!.model).toBe('test-model');
    expect(result!.tools).toEqual(['skills']);
    expect(result!.recommendations).toHaveLength(1);
    expect(result!.recommendations[0].category).toBe('skill');
    expect(result!.recommendations[0].severity).toBe('medium');
    expect(result!.recommendations[0].issue).toBe('Missing audience docs');
    expect(result!.summary).toContain('audience parameter');
  });

  it('handles JSON wrapped in markdown code fences', async () => {
    const { generateRecommendations } = await import('../src/recommendations/generator.js');
    const dir = tmpDir();

    const llmResponse =
      '```json\n' +
      JSON.stringify({
        recommendations: [{ category: 'grader', severity: 'low', issue: 'test', suggestion: 'fix' }],
        summary: 'A summary.',
      }) +
      '\n```';

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: llmResponse } }] }),
    });

    const result = await generateRecommendations(makeInput(dir));
    expect(result).toBeDefined();
    expect(result!.recommendations).toHaveLength(1);
    expect(result!.recommendations[0].category).toBe('grader');
  });

  // A reply that quotes a command as evidence opens with a ```bash fence; taking the
  // first fence would lose every finding to `Unexpected token 'b', "bash\nauth"`.
  it('finds the JSON when an earlier fence quotes a command', async () => {
    const { generateRecommendations } = await import('../src/recommendations/generator.js');
    const dir = tmpDir();

    const llmResponse =
      'The run piped the banner into jq:\n\n' +
      '```bash\nauth0 api get "tenants/settings" 2>&1 | jq -r .default_redirection_uri\n```\n\n' +
      '```json\n' +
      JSON.stringify({
        recommendations: [{ category: 'skill', severity: 'high', issue: 'redirects stderr', suggestion: 'drop 2>&1' }],
        summary: 'A summary.',
      }) +
      '\n```';

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: llmResponse } }] }),
    });

    const result = await generateRecommendations(makeInput(dir));
    expect(result.error).toBeUndefined();
    expect(result.recommendations).toHaveLength(1);
    expect(result.recommendations[0].issue).toBe('redirects stderr');
  });

  // Prose around the JSON with no fence at all: the braces are the only marker left.
  it('finds the JSON when the reply wraps it in prose', async () => {
    const { generateRecommendations } = await import('../src/recommendations/generator.js');
    const dir = tmpDir();

    const llmResponse =
      'Here is the analysis:\n' +
      JSON.stringify({
        recommendations: [{ category: 'cli', severity: 'low', issue: 'x', suggestion: 'y' }],
        summary: 'S.',
      }) +
      '\nLet me know if you want more detail.';

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: llmResponse } }] }),
    });

    const result = await generateRecommendations(makeInput(dir));
    expect(result.error).toBeUndefined();
    expect(result.recommendations).toHaveLength(1);
    expect(result.recommendations[0].category).toBe('cli');
  });

  // A failed analysis comes back carrying its reason rather than as undefined: an
  // empty list with no explanation renders as "this run was clean", which is the
  // opposite of what a 500 means.
  it('reports the reason on API error', async () => {
    const { generateRecommendations } = await import('../src/recommendations/generator.js');
    const dir = tmpDir();

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      text: async () => 'Internal Server Error',
    });

    const result = await generateRecommendations(makeInput(dir));
    expect(result.error).toContain('500');
    expect(result.recommendations).toEqual([]);
    expect(result.eval_id).toBe('react_quickstart');
    expect(result.model).toBe('test-model');
  });

  it('reports the reason on invalid JSON response', async () => {
    const { generateRecommendations } = await import('../src/recommendations/generator.js');
    const dir = tmpDir();

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: 'not valid json at all' } }] }),
    });

    const result = await generateRecommendations(makeInput(dir));
    expect(result.error).toBeTruthy();
    expect(result.recommendations).toEqual([]);
  });

  it('reports the reason when response is missing recommendations array', async () => {
    const { generateRecommendations } = await import('../src/recommendations/generator.js');
    const dir = tmpDir();

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: '{"summary": "no recs"}' } }] }),
    });

    const result = await generateRecommendations(makeInput(dir));
    expect(result.error).toContain('recommendations array');
    expect(result.recommendations).toEqual([]);
  });

  // A CLI eval quotes `auth0 api … --data '{"…":…}'` commands into evidence
  // fields; an interior double-quote the model forgets to escape closes the string
  // early and breaks the object. The reply is resent for a syntax-only fix.
  it('repairs a reply with an unescaped quote in a string value', async () => {
    const { generateRecommendations } = await import('../src/recommendations/generator.js');
    const dir = tmpDir();

    // `"guardian/factors/sms"` inside evidence is unescaped, so the value string
    // closes early and JSON.parse fails.
    const malformed =
      '{"recommendations":[{"category":"grader","severity":"high","issue":"x",' +
      '"suggestion":"y","evidence":"ran auth0 api "guardian/factors/sms" now"}],"summary":"s"}';
    const repaired = JSON.stringify({
      recommendations: [
        {
          category: 'grader',
          severity: 'high',
          issue: 'x',
          suggestion: 'y',
          evidence: 'ran auth0 api "guardian/factors/sms" now',
        },
      ],
      summary: 's',
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ choices: [{ message: { content: malformed } }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ choices: [{ message: { content: repaired } }] }) });
    globalThis.fetch = fetchMock;

    const result = await generateRecommendations(makeInput(dir));
    expect(result.error).toBeUndefined();
    expect(result.recommendations).toHaveLength(1);
    expect(result!.recommendations[0].category).toBe('grader');
    // One analysis call plus exactly one repair call.
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  // No flag captures the analysis model's raw output, so a bare "parse failed at
  // position N" is undiagnosable; the offending window is carried into the error.
  it('carries a snippet of the raw reply into the error when repair also fails', async () => {
    const { generateRecommendations } = await import('../src/recommendations/generator.js');
    const dir = tmpDir();

    const malformed =
      '{"recommendations":[{"category":"grader","severity":"high","issue":"x",' +
      '"suggestion":"y","evidence":"ran auth0 api "guardian/factors/sms" now"}],"summary":"s"}';
    // Both the analysis call and the repair call return the same broken text.
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue({ ok: true, json: async () => ({ choices: [{ message: { content: malformed } }] }) });

    const result = await generateRecommendations(makeInput(dir));
    expect(result.error).toContain('position');
    expect(result.error).toContain('near:');
    expect(result.error).toContain('guardian/factors/sms');
    expect(result.recommendations).toEqual([]);
  });

  // The snippet lands in the published scores JSON and HTML report, so a credential
  // sitting near the syntax fault must be redacted, not leaked as a fragment.
  it('redacts a secret near the fault in the error snippet', async () => {
    const { generateRecommendations } = await import('../src/recommendations/generator.js');
    const dir = tmpDir();

    const secret = 'A1b2C3d4'.repeat(8); // 64-char opaque token, over the 40-char redaction floor
    // The unescaped quote before the token closes the evidence string early, so the
    // parser faults right where the token sits.
    const malformed =
      '{"recommendations":[{"category":"grader","severity":"high","issue":"x",' +
      `"suggestion":"y","evidence":"ran "${secret}" now"}],"summary":"s"}`;
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue({ ok: true, json: async () => ({ choices: [{ message: { content: malformed } }] }) });

    const result = await generateRecommendations(makeInput(dir));
    expect(result.error).toContain('near:');
    expect(result.error).not.toContain(secret);
    expect(result.error).toContain('REDACTED');
  });

  // A credential can straddle the snippet's left edge. Slicing the window out and
  // redacting after would show the in-window portion unredacted when it falls below
  // the 40-char match floor; the whole reply is redacted before slicing so no
  // fragment survives regardless of where the token sits relative to the window.
  it('does not leak a credential straddling the snippet window boundary', async () => {
    const { generateRecommendations } = await import('../src/recommendations/generator.js');
    const dir = tmpDir();

    const secret = 'S9x2Y7q1'.repeat(8); // 64-char opaque token, over the 40-char redaction floor
    // conn ends by closing the evidence string, so the parser faults at the 'x'
    // that follows. Spaces isolate the token so redactSecrets sees it as one run.
    const head = '{"recommendations":[{"category":"grader","severity":"high","issue":"';
    const conn = '","suggestion":"y","evidence":"ran "';
    // Place the token so it straddles the window's left edge (start = fault - 100)
    // with only ~35 of its chars inside: a slice-then-redact-window approach would
    // print that sub-floor fragment. rpad sets the gap between token and fault.
    const rpad = 'b'.repeat(64 - conn.length); // token ends 65 chars before the fault
    const malformed = `${head}aaaa ${secret} ${rpad}${conn}x" now"}],"summary":"s"}`;
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue({ ok: true, json: async () => ({ choices: [{ message: { content: malformed } }] }) });

    const result = await generateRecommendations(makeInput(dir));
    expect(result.error).toContain('near:');
    expect(result.error).not.toContain(secret);
    expect(result.error).not.toContain(secret.slice(-24)); // no leaked tail fragment
    expect(result.error).toContain('REDACTED');
  });

  // A valid reply of the wrong shape is not a syntax error, so resending it cannot
  // help — the repair pass must be skipped.
  it('does not attempt repair for a valid reply of the wrong shape', async () => {
    const { generateRecommendations } = await import('../src/recommendations/generator.js');
    const dir = tmpDir();

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: '{"summary": "no recs"}' } }] }),
    });
    globalThis.fetch = fetchMock;

    const result = await generateRecommendations(makeInput(dir));
    expect(result.error).toContain('recommendations array');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('filters out malformed recommendation items', async () => {
    const { generateRecommendations } = await import('../src/recommendations/generator.js');
    const dir = tmpDir();

    const llmResponse = JSON.stringify({
      recommendations: [
        { category: 'skill', severity: 'high', issue: 'valid', suggestion: 'fix it' },
        { category: 'grader' }, // missing issue and suggestion
        'not an object',
        null,
      ],
      summary: 'Summary',
    });

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: llmResponse } }] }),
    });

    const result = await generateRecommendations(makeInput(dir));
    expect(result).toBeDefined();
    expect(result!.recommendations).toHaveLength(1);
    expect(result!.recommendations[0].issue).toBe('valid');
  });

  it('sends correct request to LLM endpoint', async () => {
    const { generateRecommendations } = await import('../src/recommendations/generator.js');
    const dir = tmpDir();

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: JSON.stringify({ recommendations: [], summary: '' }) } }],
      }),
    });
    globalThis.fetch = fetchMock;

    await generateRecommendations(makeInput(dir));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe('https://example.com/chat/completions');
    expect(opts.method).toBe('POST');
    expect(opts.headers['Authorization']).toBe('Bearer test-key');
    expect(opts.headers['Content-Type']).toBe('application/json');

    const body = JSON.parse(opts.body);
    expect(body.model).toBe('claude-sonnet-4-5');
    expect(body.messages).toHaveLength(2);
    expect(body.messages[0].role).toBe('system');
    expect(body.messages[1].role).toBe('user');
    expect(body.messages[1].content).toContain('react_quickstart');
    expect(body.messages[1].content).toContain('Add Auth0 login');
  });

  it('masks registered secrets in workspace files before they reach the LLM', async () => {
    const { generateRecommendations } = await import('../src/recommendations/generator.js');
    const dir = tmpDir();
    mkdirSync(join(dir, 'src'));
    const secret = 'tenant-secret-value-123';
    writeFileSync(join(dir, 'src', 'App.tsx'), `const key = "${secret}";\n`);

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: JSON.stringify({ recommendations: [], summary: '' }) } }],
      }),
    });
    globalThis.fetch = fetchMock;

    await generateRecommendations({ ...makeInput(dir), redact: (text) => redactKnownSecrets(text, [secret]) });

    const body = fetchMock.mock.calls[0]![1].body as string;
    // The file must be in the prompt, otherwise the secret check passes for the wrong reason.
    expect(body).toContain('App.tsx');
    expect(body).not.toContain(secret);
    expect(body).toContain('REDACTED');
  });

  it('sends workspace file contents unchanged when no redact function is given', async () => {
    const { generateRecommendations } = await import('../src/recommendations/generator.js');
    const dir = tmpDir();
    mkdirSync(join(dir, 'src'));
    const value = 'tenant-secret-value-123';
    writeFileSync(join(dir, 'src', 'App.tsx'), `const key = "${value}";\n`);

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: JSON.stringify({ recommendations: [], summary: '' }) } }],
      }),
    });
    globalThis.fetch = fetchMock;

    await generateRecommendations(makeInput(dir));

    const body = fetchMock.mock.calls[0]![1].body as string;
    expect(body).toContain('App.tsx');
    expect(body).toContain(value);
  });

  it('reports the reason on network failure', async () => {
    const { generateRecommendations } = await import('../src/recommendations/generator.js');
    const dir = tmpDir();

    globalThis.fetch = vi.fn().mockRejectedValue(new Error('network error'));

    const result = await generateRecommendations(makeInput(dir));
    expect(result.error).toContain('network error');
    expect(result.recommendations).toEqual([]);
  });

  it('masks credential values before the run trace leaves the machine', async () => {
    // The trace is posted to the proxy, so a CLI eval that puts a client secret on
    // the command line would otherwise ship it off-box on every analysis.
    const { generateRecommendations } = await import('../src/recommendations/generator.js');
    const dir = tmpDir();
    const input = makeInput(dir);
    input.record.toolCalls.push({
      name: 'run_command',
      args: {
        command: 'auth0 api post clients --client-secret fixture_not_a_real_secret_abcdefghijklmnopqrstuvwxyz012345',
      },
      result: 'ok',
      startTime: 2000,
      endTime: 2500,
      isDocLookup: false,
      isInterruption: false,
      causedError: false,
      actionType: 'implementation',
      isRetry: false,
      recoveredFromError: false,
    });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: JSON.stringify({ recommendations: [], summary: '' }) } }],
      }),
    });
    globalThis.fetch = fetchMock;

    await generateRecommendations(input);

    const userContent: string = JSON.parse(fetchMock.mock.calls[0][1].body).messages[1].content;
    expect(userContent).not.toContain('fixture_not_a_real_secret_abcdefghijklmnopqrstuvwxyz012345');
    expect(userContent).toContain('[REDACTED SECRET]');
    // The command itself still has to be readable, or the diagnosis loses its subject.
    expect(userContent).toContain('auth0 api post clients');
  });

  it('sends the model alias as-is, ignoring the Bedrock modelIds map', async () => {
    // The modelIds map holds Bedrock IDs for the agent runner's /anthropic
    // endpoint. Recommendations hit the /chat/completions endpoint, which serves
    // models under their plain alias — so even when a Bedrock map is configured,
    // the alias must be sent unchanged (regression: applying the map here
    // produced model="global.anthropic.claude-opus-5" → 400).
    const { setFrameworkConfig } = await import('@a0/evals-core');
    const { TEST_CONFIG } = await import('./test-config.js');
    setFrameworkConfig({
      ...TEST_CONFIG,
      models: {
        ...TEST_CONFIG.models,
        modelIds: { 'claude-sonnet-4-6': 'global.anthropic.claude-sonnet-4-6' },
      },
    });

    try {
      const { generateRecommendations } = await import('../src/recommendations/generator.js');
      const dir = tmpDir();

      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: JSON.stringify({ recommendations: [], summary: '' }) } }],
        }),
      });
      globalThis.fetch = fetchMock;

      const input = makeInput(dir);
      input.judgeModel = 'claude-sonnet-4-6';
      await generateRecommendations(input);

      const body = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(body.model).toBe('claude-sonnet-4-6');
    } finally {
      setFrameworkConfig(TEST_CONFIG);
    }
  });

  it('truncates workspace files at MAX_WORKSPACE_CHARS', async () => {
    const { generateRecommendations } = await import('../src/recommendations/generator.js');
    const dir = tmpDir();
    mkdirSync(join(dir, 'src'), { recursive: true });
    writeFileSync(join(dir, 'src', 'a.ts'), 'a'.repeat(10_000));
    writeFileSync(join(dir, 'src', 'b.ts'), 'b'.repeat(10_000));
    writeFileSync(join(dir, 'src', 'c.ts'), 'c'.repeat(10_000)); // pushes past 24k

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: JSON.stringify({ recommendations: [], summary: '' }) } }],
      }),
    });
    globalThis.fetch = fetchMock;

    await generateRecommendations(makeInput(dir));

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    const userContent: string = body.messages[1].content;
    // At least one file should be excluded due to the 24k char limit
    const fileCount = (userContent.match(/<workspace_file/g) || []).length;
    expect(fileCount).toBeLessThan(3);
    expect(fileCount).toBeGreaterThan(0);
  });

  it('sorts recommendations high before medium before low', async () => {
    const { generateRecommendations } = await import('../src/recommendations/generator.js');
    const dir = tmpDir();

    const llmResponse = JSON.stringify({
      recommendations: [
        { category: 'efficiency', severity: 'low', issue: 'low issue', suggestion: 'fix' },
        { category: 'grader', severity: 'high', issue: 'high issue', suggestion: 'fix' },
        { category: 'skill', severity: 'medium', issue: 'medium issue', suggestion: 'fix' },
      ],
      summary: 'Summary',
    });

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: llmResponse } }] }),
    });

    const result = await generateRecommendations(makeInput(dir));
    expect(result).toBeDefined();
    expect(result!.recommendations).toHaveLength(3);
    expect(result!.recommendations[0].severity).toBe('high');
    expect(result!.recommendations[1].severity).toBe('medium');
    expect(result!.recommendations[2].severity).toBe('low');
  });

  it('puts failed commands and their error text in the run trace', async () => {
    // Aggregate counts ("errors: 1") cannot tell an analyst which command failed or
    // why, and for a CLI eval the commands are the entire artifact.
    const { generateRecommendations } = await import('../src/recommendations/generator.js');
    const dir = tmpDir();
    const input = makeInput(dir);
    input.record.toolCalls.push({
      name: 'run_command',
      args: { command: 'auth0 orgs members add acme --members user_1' },
      result: 'Error: unknown flag: --members',
      startTime: 1000,
      endTime: 1500,
      isDocLookup: false,
      isInterruption: false,
      causedError: true,
      actionType: 'implementation',
      isRetry: false,
      recoveredFromError: true,
      errorCategory: 'invalid_usage' as never,
    });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: JSON.stringify({ recommendations: [], summary: '' }) } }],
      }),
    });
    globalThis.fetch = fetchMock;

    await generateRecommendations(input);

    const userContent: string = JSON.parse(fetchMock.mock.calls[0][1].body).messages[1].content;
    expect(userContent).toContain('auth0 orgs members add acme --members user_1');
    expect(userContent).toContain('unknown flag: --members');
    expect(userContent).toContain('invalid_usage');
    // A successful write_file carries no diagnostic signal — the workspace listing
    // already shows what it produced.
    expect(userContent).not.toContain('[ok] write_file');
  });

  it('disables thinking so the JSON body is not truncated', async () => {
    const { generateRecommendations } = await import('../src/recommendations/generator.js');
    const dir = tmpDir();

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: JSON.stringify({ recommendations: [], summary: '' }) } }],
      }),
    });
    globalThis.fetch = fetchMock;

    await generateRecommendations(makeInput(dir));

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.thinking).toEqual({ type: 'disabled' });
    expect(body.max_tokens).toBeGreaterThan(2048);
  });

  it('keeps the diagnosis fields and drops an unrecognised root_cause', async () => {
    const { generateRecommendations } = await import('../src/recommendations/generator.js');
    const dir = tmpDir();

    const llmResponse = JSON.stringify({
      recommendations: [
        {
          category: 'skill',
          severity: 'high',
          root_cause: 'skill',
          issue: 'The skill documents a flag the CLI does not accept',
          what_happened: 'The agent ran `auth0 orgs members add --members`, which failed.',
          what_should_have_happened: 'Members are added through `auth0 api post`.',
          evidence: 'Error: unknown flag: --members',
          suggestion: 'Correct the example in references/feature-organizations/index.md',
          context: 'references/feature-organizations/index.md',
        },
        {
          category: 'grader',
          severity: 'low',
          root_cause: 'not-a-cause',
          issue: 'still a valid finding',
          suggestion: 'fix',
        },
      ],
      summary: 'One skill defect.',
    });

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: llmResponse } }] }),
    });

    const result = await generateRecommendations(makeInput(dir));
    expect(result!.recommendations).toHaveLength(2);
    const [skillRec, graderRec] = result!.recommendations;
    expect(skillRec.root_cause).toBe('skill');
    expect(skillRec.what_happened).toContain('--members');
    expect(skillRec.what_should_have_happened).toContain('auth0 api post');
    expect(skillRec.evidence).toBe('Error: unknown flag: --members');
    expect(graderRec.root_cause).toBeUndefined();
    expect(graderRec.issue).toBe('still a valid finding');
  });

  it('sends the references the agent opened and lists the ones it did not', async () => {
    const { generateRecommendations } = await import('../src/recommendations/generator.js');
    const dir = tmpDir();
    const input = makeInput(dir);
    input.skillContent = '';
    input.record.toolCalls.push({
      name: 'read_file',
      args: { path: '/skills/auth0/references/feature-organizations/index.md' },
      result: 'ok',
      startTime: 1000,
      endTime: 1100,
      isDocLookup: true,
      isInterruption: false,
      causedError: false,
      actionType: 'exploration',
      isRetry: false,
      recoveredFromError: false,
    });
    // Two references, both far past the budget on their own: the one the agent
    // opened has to win the space, and the other still has to be named.
    input.skillFiles = [
      { skill: 'auth0', relPath: 'SKILL.md', content: '# Router' },
      { skill: 'auth0', relPath: 'references/feature-mfa/index.md', content: `MFA ${'x'.repeat(30_000)}` },
      {
        skill: 'auth0',
        relPath: 'references/feature-organizations/index.md',
        content: `ORGS ${'y'.repeat(30_000)}`,
      },
    ];

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: JSON.stringify({ recommendations: [], summary: '' }) } }],
      }),
    });
    globalThis.fetch = fetchMock;

    await generateRecommendations(input);

    const userContent: string = JSON.parse(fetchMock.mock.calls[0][1].body).messages[1].content;
    expect(userContent).toContain('opened by the agent during this run');
    expect(userContent).toContain('ORGS');
    expect(userContent).not.toContain('MFA xxx');
    expect(userContent).toContain('Not shown');
    expect(userContent).toContain('auth0/references/feature-mfa/index.md');
  });

  it('excludes .env files from the LLM prompt', async () => {
    const { generateRecommendations } = await import('../src/recommendations/generator.js');
    const dir = tmpDir();
    mkdirSync(join(dir, 'src'), { recursive: true });
    writeFileSync(join(dir, '.env'), 'AUTH0_CLIENT_SECRET=super-secret');
    writeFileSync(join(dir, '.env.local'), 'AUTH0_SECRET=also-secret');
    writeFileSync(join(dir, 'src', 'app.ts'), 'console.log("hello")');

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: JSON.stringify({ recommendations: [], summary: '' }) } }],
      }),
    });
    globalThis.fetch = fetchMock;

    await generateRecommendations(makeInput(dir));

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    const userContent: string = body.messages[1].content;
    expect(userContent).not.toContain('super-secret');
    expect(userContent).not.toContain('also-secret');
    expect(userContent).toContain('app.ts');
  });
});

describe('generateRunRecommendations', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    setFrameworkConfig(TEST_CONFIG);
  });

  const call = (tools: string[]) =>
    generateRunRecommendations(
      { id: 'e', skills: ['auth0'], userPrompt: 'Do it' } as unknown as EvalDefinition,
      'test-model',
      tools,
      '/nonexistent-workspace',
      {} as ScoredResult,
      {} as RunRecord,
      'test-key',
    );

  it('returns null without calling the LLM or resolving skills when recommendations are disabled', async () => {
    setFrameworkConfig({ ...TEST_CONFIG, recommendations: { enabled: false } });
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock;

    // `skills` in tools would otherwise trigger the skills lookup, which has no manager here.
    await expect(call(['skills'])).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not return null when enabled', async () => {
    setFrameworkConfig({ ...TEST_CONFIG, recommendations: { enabled: true } });
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('network down'));

    // A failed analysis still comes back as an object carrying its reason, never null.
    await expect(call([])).resolves.not.toBeNull();
  });

  const callWithSplit = (split: 'tuning' | 'heldout') =>
    generateRunRecommendations(
      { id: 'react_passkeys', skills: ['auth0'], userPrompt: 'Do it', split } as unknown as EvalDefinition,
      'test-model',
      ['skills'],
      '/nonexistent-workspace',
      {} as ScoredResult,
      {} as RunRecord,
      'test-key',
    );

  it('returns null without calling the LLM or resolving skills for a held-out eval', async () => {
    setFrameworkConfig({ ...TEST_CONFIG, recommendations: { enabled: true } });
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock;

    // Held-out results must not carry advice on how to fix the skill: that would feed
    // held-out failures back into tuning.
    await expect(callWithSplit('heldout')).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('still analyses a tuning eval', async () => {
    setFrameworkConfig({ ...TEST_CONFIG, recommendations: { enabled: true } });
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('network down'));

    await expect(
      generateRunRecommendations(
        { id: 'react_mfa', skills: ['auth0'], userPrompt: 'Do it', split: 'tuning' } as unknown as EvalDefinition,
        'test-model',
        [],
        '/nonexistent-workspace',
        {} as ScoredResult,
        {} as RunRecord,
        'test-key',
      ),
    ).resolves.not.toBeNull();
  });
});
