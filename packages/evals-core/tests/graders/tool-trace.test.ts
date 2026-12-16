import { describe, it, expect, vi } from 'vitest';
import { GraderLevel, judge } from '@a0/evals-graders';
import type { GraderDef, EventToolCall } from '@a0/evals-graders';
import { formatCommandTrace, buildJudgeEvidence, llmJudgeExecutor } from '../../src/graders/executors/llm-judge.js';
import { buildJudgeRequest } from '../../src/graders/llm-judge.js';
import { securityJudgeGrader } from '../../src/graders/security-judge.js';
import type { GraderContext } from '../../src/graders/executors/types.js';

const llmJudgeMock = vi.hoisted(() => vi.fn());
vi.mock('../../src/graders/llm-judge.js', async (importActual) => ({
  ...(await importActual<typeof import('../../src/graders/llm-judge.js')>()),
  sendJudgeRequest: llmJudgeMock,
}));

const SECRET = 'fixture_not_a_real_secret_abcdef0123456789';

const SUCCEEDED_HEADER = [
  "// COMMAND TRACE (shell commands the agent ran, in order). Only commands the agent's",
  '// runner reported as successful are listed — commands it reported as failed (non-zero',
  '// exit, tool error, timeout/cancellation, or no result) are omitted. Their output is NOT',
  '// captured, so the absence of output is not evidence a command did nothing. Each command',
  '// runs in its own shell, so an id assigned as a literal in a later command is a value read',
  "// from an earlier command's output, not a fabricated one.",
].join('\n');

const ENV_CONTENT = `AUTH0_CLIENT_SECRET=${SECRET}\nAUTH0_DOMAIN=x.auth0.com`;

const call = (name: string, args: unknown, causedError = false): EventToolCall => ({
  name,
  args: args as Record<string, unknown>,
  result: '',
  causedError,
});

const MIXED: EventToolCall[] = [
  call('run_command', { command: 'auth0 apps list' }),
  call('read_file', { path: '.env' }),
  call('run_command', { command: 'auth0 apps delete abc' }, true),
  call('write_file', { path: '.env', content: ENV_CONTENT }),
  call(
    'mcp__auth0__auth0_update_application',
    { client_id: 'abc', client_secret: SECRET, callbacks: ['http://localhost:3000'] },
    true,
  ),
  call('list_files', { path: 'src', command: 'grep "clientSecret"' }),
  call('plan', {}),
  call('mcp__x__search', '{"q":"x"}'),
  call('read_file', undefined),
];
const isShell = (tc: EventToolCall) => tc.name === 'run_command' || tc.name === 'bash';
const SHELL_ONLY = MIXED.filter(isShell);

describe("traceTools 'shell': no regression", () => {
  for (const o of [
    {},
    { commands: 'all' as const },
    { numbered: true },
    { commands: 'all' as const, numbered: true },
  ]) {
    it(`formatCommandTrace matches shell-only for ${JSON.stringify(o)}`, () => {
      const out = formatCommandTrace(MIXED, o);
      expect(out).toBe(formatCommandTrace(SHELL_ONLY, o));
      for (const s of ['[read_file]', '[write_file]', '[mcp__', '[list_files]']) expect(out).not.toContain(s);
    });
  }

  it('pins the default output', () => {
    expect(formatCommandTrace(MIXED, {})).toBe(SUCCEEDED_HEADER + '\nauth0 apps list');
  });

  const JUDGE_CTX = {
    model: 'claude-opus-5',
    baseUrl: 'https://proxy.example',
    maxTokens: 4096,
    maxCodeChars: 65536,
    enforceMaxChars: false,
  };
  const hashOf = (def: GraderDef, toolCalls: EventToolCall[], agentText: string) => {
    const ev = buildJudgeEvidence(def, { files: {}, toolCalls, agentText })!;
    const req = buildJudgeRequest({ ...JUDGE_CTX, question: def.question!, context: def.context, code: ev.text });
    return { text: ev.text, hash: req.judgeInputHash };
  };
  const q = 'Is it ok?';
  const defs: [string, GraderDef][] = [
    ['includeCommandTrace', judge(q, GraderLevel.L4, { includeCommandTrace: true, traceTools: 'shell' })],
    ['with context', judge(q, GraderLevel.L4, { includeCommandTrace: true, traceTools: 'shell', context: 'ctx' })],
    ['source both', judge(q, GraderLevel.L4, { includeCommandTrace: true, traceTools: 'shell', source: 'both' })],
    ['input trace', judge(q, GraderLevel.L4, { input: 'trace', traceTools: 'shell' })],
    ['security judge', securityJudgeGrader('task', 'sys')],
  ];
  for (const [n, d] of defs) {
    it(`evidence and hash are unchanged: ${n}`, () => {
      const a = hashOf(d, MIXED, 'reply');
      const b = hashOf(d, SHELL_ONLY, 'reply');
      expect(a).toEqual(b);
    });
  }
  it('an unset traceTools on a judge def now yields the full trace', () => {
    const unset = judge(q, GraderLevel.L4, { includeCommandTrace: true });
    expect(unset.traceTools).toBeUndefined();
    const { text, hash } = hashOf(unset, MIXED, 'reply');
    expect(text).toContain('[read_file] path=.env');
    expect(text).toContain(HEADER_SUCCEEDED_FIRST);
    expect(hash).not.toBe(
      hashOf(judge(q, GraderLevel.L4, { includeCommandTrace: true, traceTools: 'shell' }), MIXED, 'reply').hash,
    );
  });
  it('security judge trace keeps its header and numbering note', () => {
    const { text } = hashOf(securityJudgeGrader('task', 'sys'), MIXED, '');
    expect(text.startsWith(SUCCEEDED_HEADER + '\n// Each command is prefixed with its step number')).toBe(true);
  });
});

const HEADER_SUCCEEDED_FIRST =
  '// COMMAND AND TOOL TRACE (shell commands and other tool calls the agent made, in order). Only';
const HEADER_ALL_FIRST =
  '// COMMAND AND TOOL TRACE (every shell command and other tool call the agent made, in order). A';
const body = (out: string) => out.split('\n').filter((l) => !l.startsWith('// '));
const FULL = { tools: 'all' as const };
const FULL_ALL = { tools: 'all' as const, commands: 'all' as const };

describe("tools: 'all'", () => {
  it("pins the 'succeeded' output", () => {
    const out = formatCommandTrace(MIXED, FULL);
    expect(out.startsWith(HEADER_SUCCEEDED_FIRST)).toBe(true);
    expect(body(out)).toEqual([
      'auth0 apps list',
      '[read_file] path=.env',
      `[write_file] path=.env content=(withheld: credential file, ${ENV_CONTENT.length} chars)`,
      '[list_files] path=src command="grep \\"clientSecret\\""',
      '[plan]',
      '[mcp__x__search] {"q":"x"}',
      '[read_file]',
    ]);
  });

  it("pins the 'all' output", () => {
    const out = formatCommandTrace(MIXED, FULL_ALL);
    expect(out.startsWith(HEADER_ALL_FIRST)).toBe(true);
    expect(body(out)).toEqual([
      'auth0 apps list',
      '[read_file] path=.env',
      '[FAILED] auth0 apps delete abc',
      `[write_file] path=.env content=(withheld: credential file, ${ENV_CONTENT.length} chars)`,
      '[FAILED] [mcp__auth0__auth0_update_application] {"client_id":"abc","client_secret":[REDACTED SECRET],"callbacks":["http://localhost:3000"]}',
      '[list_files] path=src command="grep \\"clientSecret\\""',
      '[plan]',
      '[mcp__x__search] {"q":"x"}',
      '[read_file]',
    ]);
  });

  it('executor sends the non-shell calls to the judge', async () => {
    llmJudgeMock.mockReset();
    llmJudgeMock.mockResolvedValue({
      passed: true,
      detail: 'ok',
      inputTokens: 1,
      outputTokens: 1,
      judgeInputHash: 'h',
    });
    const def = judge('Is it ok?', GraderLevel.L3, { input: 'both', traceTools: 'all' });
    const ctx: GraderContext = {
      workspace: '/tmp/test',
      files: {},
      combinedText: '',
      combinedLower: '',
      agentText: '',
      toolCalls: MIXED,
      apiKey: 'k',
      judge: {
        model: 'm',
        baseUrl: 'https://proxy.example',
        maxTokens: 4096,
        maxCodeChars: 65536,
        enforceMaxChars: false,
      },
    };
    await llmJudgeExecutor.execute(def, ctx);
    const request = llmJudgeMock.mock.calls[0]![0] as { payload: string };
    const code = (JSON.parse(request.payload) as { messages: { content: string }[] }).messages[1]!.content;
    expect(code).toContain('[read_file] path=.env');
  });
});

describe('caps', () => {
  const text = (n: number) => 'ab '.repeat(n).slice(0, n);
  const write = (n: number) => formatCommandTrace([call('write_file', { path: 'a.ts', content: text(n) })], FULL);

  it.each([499, 500])('adds no note at %i chars', (n) => {
    const line = body(write(n))[0]!;
    expect(line).toBe(`[write_file] path=a.ts content="${text(n)}"`);
  });

  it('notes the overflow at 501 chars', () => {
    expect(body(write(501))[0]).toBe(`[write_file] path=a.ts content="${text(500)}" (+1 chars)`);
  });

  it('renders a content-less write as just the path', () => {
    expect(body(formatCommandTrace([call('write_file', { path: 'a.ts' })], FULL))[0]).toBe('[write_file] path=a.ts');
  });

  it('cuts long MCP args and reports the exact remainder', () => {
    const args = { q: 'ab '.repeat(500) };
    const full = JSON.stringify(args);
    const line = body(formatCommandTrace([call('mcp__x__search', args)], FULL))[0]!;
    expect(line).toBe(`[mcp__x__search] ${full.slice(0, 1000)} (+${full.length - 1000} chars)`);
  });

  it('redacts before cutting so no fragment of a secret survives', () => {
    const out = write490Secret();
    expect(out).not.toContain('fixture_not');
    // The cut lands inside the redacted text, not in the raw secret.
    expect(out).toContain('(+');
  });

  function write490Secret(): string {
    return formatCommandTrace(
      [call('write_file', { path: 'a.ts', content: 'ab '.repeat(163) + `AUTH0_CLIENT_SECRET=${SECRET}` })],
      FULL,
    );
  }
});

describe('credential env files', () => {
  const line = (path: string, content: string) =>
    body(formatCommandTrace([call('write_file', { path, content })], FULL))[0];

  it.each(['.env', '.env.local', '/ws/app/.env.local', 'app/.env'])('withholds content written to %s', (path) => {
    const content = 'AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY';
    const out = formatCommandTrace([call('write_file', { path, content })], FULL);
    expect(body(out)).toEqual([
      `[write_file] path=${path} content=(withheld: credential file, ${content.length} chars)`,
    ]);
    expect(out).not.toContain('wJalrXUtnFEMI');
    expect(out).not.toContain('AWS_SECRET_ACCESS_KEY');
  });

  it('still previews content for non-env files', () => {
    expect(line('src/config.ts', 'const a = 1;')).toBe('[write_file] path=src/config.ts content="const a = 1;"');
    expect(line('src/.environment.ts', 'x')).toBe('[write_file] path=src/.environment.ts content="x"');
  });
});

describe('tool names', () => {
  it('does not redact a long MCP tool name', () => {
    const name = 'mcp__auth0-hosted-mcp__auth0_list_applications';
    expect(body(formatCommandTrace([call(name, {})], FULL))).toEqual([`[${name}]`]);
  });
});

describe('redaction', () => {
  it('never emits the raw secret for MIXED', () => {
    expect(formatCommandTrace(MIXED, FULL_ALL)).not.toContain(SECRET);
  });

  it('redacts a credential-named key in MCP args', () => {
    const out = formatCommandTrace([call('mcp__x__y', { Authorization: 'Bearer abc.def.ghi-fixture' })], FULL);
    expect(out).not.toContain('abc.def.ghi-fixture');
  });

  it('redacts a JWT in a flat-arg tool', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.fixturesig';
    const out = formatCommandTrace([call('fetch_url', { url: `https://x.example/cb?token=${jwt}` })], FULL);
    expect(out).not.toContain(jwt);
    expect(out).not.toContain('eyJhbGciOiJIUzI1NiJ9');
  });
});

describe('failed calls', () => {
  it("omits failed non-shell calls under 'succeeded'", () => {
    const out = formatCommandTrace(MIXED, FULL);
    expect(out).not.toContain('mcp__auth0__auth0_update_application');
    expect(out).not.toContain('[FAILED]');
  });

  it("tags failed non-shell calls under 'all'", () => {
    expect(formatCommandTrace(MIXED, FULL_ALL)).toContain('[FAILED] [mcp__auth0__auth0_update_application] ');
  });

  it('treats a trace of only failed non-shell calls as empty unless commands is all', () => {
    const failedOnly = [call('read_file', { path: 'a' }, true), call('mcp__x__y', { a: 1 }, true)];
    expect(formatCommandTrace(failedOnly, FULL)).toBe('');
    const files = {};
    const def = judge('Is it ok?', GraderLevel.L3, { input: 'trace', traceTools: 'all' });
    expect(buildJudgeEvidence(def, { files, toolCalls: failedOnly, agentText: '' })).toBeUndefined();
    const all = judge('Is it ok?', GraderLevel.L3, { input: 'trace', traceTools: 'all', traceCommands: 'all' });
    expect(buildJudgeEvidence(all, { files, toolCalls: failedOnly, agentText: '' })?.text).toContain(
      '[FAILED] [read_file]',
    );
  });
});

describe('numbering', () => {
  it('numbers the lines left after filtering and adds the note', () => {
    const out = formatCommandTrace(MIXED, { ...FULL_ALL, numbered: true });
    expect(out.split('\n')[11]).toBe(
      '// Each line is prefixed with its step number (#1, #2, …); cite steps by that number.',
    );
    expect(body(out).slice(0, 3)).toEqual([
      '#1 auth0 apps list',
      '#2 [read_file] path=.env',
      '#3 [FAILED] auth0 apps delete abc',
    ]);
  });
});

describe('edge cases', () => {
  it('survives odd arg shapes', () => {
    const out = formatCommandTrace(
      [call('x', null), call('y', [1, 2]), call('z', 5), call('run_command', undefined), call('', { a: 1 })],
      FULL,
    );
    expect(body(out)).toEqual(['[x]', '[y] [1,2]', '[z] 5', '[unknown] {"a":1}']);
  });
});
