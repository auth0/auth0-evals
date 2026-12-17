import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GraderLevel } from '@a0/evals-graders';
import type { GraderDef, CompileResult } from '@a0/evals-graders';
import { containsExecutor } from '../../src/graders/executors/contains.js';
import { notContainsExecutor } from '../../src/graders/executors/not-contains.js';
import { notContainsInSourceExecutor } from '../../src/graders/executors/not-contains-in-source.js';
import { matchesExecutor } from '../../src/graders/executors/matches.js';
import {
  isJudgeExcluded,
  formatCommandTrace,
  buildJudgeEvidence,
  llmJudgeExecutor,
} from '../../src/graders/executors/llm-judge.js';
import { buildJudgeRequest } from '../../src/graders/llm-judge.js';
import type { EventToolCall } from '@a0/evals-graders';
import { compileExecutor } from '../../src/graders/executors/compile.js';
import type { GraderContext, JudgeVerdicts } from '../../src/graders/executors/types.js';

// Mock the underlying judge LLM call so the executor tests exercise the
// includeCommandTrace gate without hitting the network. The mock records the
// `code` it was handed so tests can assert on what the executor sent.
const llmJudgeMock = vi.hoisted(() => vi.fn());
vi.mock('../../src/graders/llm-judge.js', async (importActual) => ({
  ...(await importActual<typeof import('../../src/graders/llm-judge.js')>()),
  sendJudgeRequest: llmJudgeMock,
}));

/** The user prompt (which embeds the judge's `code`) of the nth request the executor sent. */
function sentCode(n = 0): string | undefined {
  const request = llmJudgeMock.mock.calls[n]?.[0] as { payload: string } | undefined;
  if (!request) return undefined;
  return (JSON.parse(request.payload) as { messages: { role: string; content: string }[] }).messages[1]!.content;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeCtx(files: Record<string, string>): GraderContext {
  const combinedText = Object.entries(files)
    .map(([path, content]) => `// FILE: ${path}\n${content}`)
    .join('\n\n');
  return {
    workspace: '/tmp/test',
    files,
    combinedText,
    combinedLower: combinedText.toLowerCase(),
  };
}

function makeDef(overrides: Partial<GraderDef> & { kind: string }): GraderDef {
  return { name: 'test grader', ...overrides };
}

// ── contains ──────────────────────────────────────────────────────────────────

describe('containsExecutor', () => {
  it('passes when needle is present in workspace files', async () => {
    const ctx = makeCtx({ 'app.ts': "import { Auth0Provider } from '@auth0/auth0-react';" });
    const def = makeDef({ kind: 'contains', needle: 'Auth0Provider', level: GraderLevel.L1 });
    const result = await containsExecutor.execute(def, ctx);
    expect(result.passed).toBe(true);
    expect(result.detail).toContain("'Auth0Provider' found in written files");
  });

  it('fails when needle is not present', async () => {
    const ctx = makeCtx({ 'app.ts': 'console.log("hello")' });
    const def = makeDef({ kind: 'contains', needle: 'Auth0Provider' });
    const result = await containsExecutor.execute(def, ctx);
    expect(result.passed).toBe(false);
    expect(result.detail).toContain('NOT found');
  });

  it('is case-sensitive by default', async () => {
    const ctx = makeCtx({ 'app.ts': 'auth0provider' });
    const def = makeDef({ kind: 'contains', needle: 'Auth0Provider' });
    const result = await containsExecutor.execute(def, ctx);
    expect(result.passed).toBe(false);
  });

  it('supports case-insensitive search', async () => {
    const ctx = makeCtx({ 'app.ts': 'auth0provider' });
    const def = makeDef({ kind: 'contains', needle: 'Auth0Provider', caseSensitive: false });
    const result = await containsExecutor.execute(def, ctx);
    expect(result.passed).toBe(true);
  });

  it('searches across multiple files', async () => {
    const ctx = makeCtx({ 'a.ts': 'foo', 'b.ts': 'bar', 'c.ts': 'baz' });
    const def = makeDef({ kind: 'contains', needle: 'bar' });
    const result = await containsExecutor.execute(def, ctx);
    expect(result.passed).toBe(true);
  });

  it('preserves grader metadata in result', async () => {
    const ctx = makeCtx({ 'app.ts': 'Auth0Provider' });
    const def = makeDef({
      kind: 'contains',
      needle: 'Auth0Provider',
      name: 'has Auth0Provider',
      level: GraderLevel.L1,
    });
    const result = await containsExecutor.execute(def, ctx);
    expect(result.name).toBe('has Auth0Provider');
    expect(result.kind).toBe('contains');
    expect(result.level).toBe(GraderLevel.L1);
  });
});

// ── not_contains ──────────────────────────────────────────────────────────────

describe('notContainsExecutor', () => {
  it('passes when needle is absent from workspace files', async () => {
    const ctx = makeCtx({ 'app.ts': "import { useAuth0 } from '@auth0/auth0-react';" });
    const def = makeDef({ kind: 'not_contains', needle: 'fake-package' });
    const result = await notContainsExecutor.execute(def, ctx);
    expect(result.passed).toBe(true);
    expect(result.detail).toContain('NOT found (good)');
  });

  it('fails when needle is present', async () => {
    const ctx = makeCtx({ 'app.ts': "import fake from 'fake-package';" });
    const def = makeDef({ kind: 'not_contains', needle: 'fake-package' });
    const result = await notContainsExecutor.execute(def, ctx);
    expect(result.passed).toBe(false);
    expect(result.detail).toContain('FOUND in written files (bad)');
  });

  it('is case-sensitive by default', async () => {
    const ctx = makeCtx({ 'app.ts': 'FAKE-PACKAGE' });
    const def = makeDef({ kind: 'not_contains', needle: 'fake-package' });
    const result = await notContainsExecutor.execute(def, ctx);
    expect(result.passed).toBe(true);
  });

  it('supports case-insensitive search', async () => {
    const ctx = makeCtx({ 'app.ts': 'FAKE-PACKAGE' });
    const def = makeDef({ kind: 'not_contains', needle: 'fake-package', caseSensitive: false });
    const result = await notContainsExecutor.execute(def, ctx);
    expect(result.passed).toBe(false);
  });
});

// ── not_contains_in_source ────────────────────────────────────────────────────

describe('notContainsInSourceExecutor', () => {
  it('passes when needle is absent from source files', async () => {
    const ctx = makeCtx({ 'app.ts': 'const x = 1;' });
    const def = makeDef({ kind: 'not_contains_in_source', needle: 'MY_SECRET' });
    const result = await notContainsInSourceExecutor.execute(def, ctx);
    expect(result.passed).toBe(true);
  });

  it('fails when needle is found in a source file', async () => {
    const ctx = makeCtx({ 'app.ts': 'const secret = "MY_SECRET";' });
    const def = makeDef({ kind: 'not_contains_in_source', needle: 'MY_SECRET' });
    const result = await notContainsInSourceExecutor.execute(def, ctx);
    expect(result.passed).toBe(false);
  });

  it('allows needle in config files (.env)', async () => {
    const ctx = makeCtx({ '.env': 'AUTH0_SECRET=MY_SECRET' });
    const def = makeDef({ kind: 'not_contains_in_source', needle: 'MY_SECRET' });
    const result = await notContainsInSourceExecutor.execute(def, ctx);
    expect(result.passed).toBe(true);
  });

  it('allows needle in .json config files', async () => {
    const ctx = makeCtx({ 'config.json': '{"secret": "MY_SECRET"}' });
    const def = makeDef({ kind: 'not_contains_in_source', needle: 'MY_SECRET' });
    const result = await notContainsInSourceExecutor.execute(def, ctx);
    expect(result.passed).toBe(true);
  });

  it('allows needle in .yaml config files', async () => {
    const ctx = makeCtx({ 'config.yaml': 'secret: MY_SECRET' });
    const def = makeDef({ kind: 'not_contains_in_source', needle: 'MY_SECRET' });
    const result = await notContainsInSourceExecutor.execute(def, ctx);
    expect(result.passed).toBe(true);
  });

  it('allows needle in .yml config files', async () => {
    const ctx = makeCtx({ 'config.yml': 'secret: MY_SECRET' });
    const def = makeDef({ kind: 'not_contains_in_source', needle: 'MY_SECRET' });
    const result = await notContainsInSourceExecutor.execute(def, ctx);
    expect(result.passed).toBe(true);
  });

  it('allows needle in .env.local files', async () => {
    const ctx = makeCtx({ '.env.local': 'SECRET=MY_SECRET' });
    const def = makeDef({ kind: 'not_contains_in_source', needle: 'MY_SECRET' });
    const result = await notContainsInSourceExecutor.execute(def, ctx);
    expect(result.passed).toBe(true);
  });

  it('allows needle in .toml config files', async () => {
    const ctx = makeCtx({ 'config.toml': 'secret = "MY_SECRET"' });
    const def = makeDef({ kind: 'not_contains_in_source', needle: 'MY_SECRET' });
    const result = await notContainsInSourceExecutor.execute(def, ctx);
    expect(result.passed).toBe(true);
  });

  it('fails when needle is in source but passes for config — mixed files', async () => {
    const ctx = makeCtx({
      '.env': 'SECRET=MY_SECRET',
      'app.ts': 'const secret = "MY_SECRET";',
    });
    const def = makeDef({ kind: 'not_contains_in_source', needle: 'MY_SECRET' });
    const result = await notContainsInSourceExecutor.execute(def, ctx);
    expect(result.passed).toBe(false);
  });

  it('passes when needle is only in config — mixed files', async () => {
    const ctx = makeCtx({
      '.env': 'SECRET=MY_SECRET',
      'app.ts': 'const x = process.env.SECRET;',
    });
    const def = makeDef({ kind: 'not_contains_in_source', needle: 'MY_SECRET' });
    const result = await notContainsInSourceExecutor.execute(def, ctx);
    expect(result.passed).toBe(true);
  });

  it('is case-sensitive by default', async () => {
    const ctx = makeCtx({ 'app.ts': 'my_secret' });
    const def = makeDef({ kind: 'not_contains_in_source', needle: 'MY_SECRET' });
    const result = await notContainsInSourceExecutor.execute(def, ctx);
    expect(result.passed).toBe(true);
  });

  it('supports case-insensitive search', async () => {
    const ctx = makeCtx({ 'app.ts': 'my_secret' });
    const def = makeDef({ kind: 'not_contains_in_source', needle: 'MY_SECRET', caseSensitive: false });
    const result = await notContainsInSourceExecutor.execute(def, ctx);
    expect(result.passed).toBe(false);
  });

  it('handles nested path correctly — extracts basename', async () => {
    const ctx = makeCtx({ 'src/config/settings.json': '{"key": "MY_SECRET"}' });
    const def = makeDef({ kind: 'not_contains_in_source', needle: 'MY_SECRET' });
    const result = await notContainsInSourceExecutor.execute(def, ctx);
    expect(result.passed).toBe(true);
  });

  it.each(['.plist', '.xml', '.ini', '.cfg', '.conf'])('allows needle in %s config files', async (ext) => {
    const ctx = makeCtx({ [`config${ext}`]: 'secret: MY_SECRET' });
    const def = makeDef({ kind: 'not_contains_in_source', needle: 'MY_SECRET' });
    const result = await notContainsInSourceExecutor.execute(def, ctx);
    expect(result.passed).toBe(true);
  });

  it('allows needle in nested .env.production files via prefix match', async () => {
    const ctx = makeCtx({ 'config/.env.production': 'SECRET=MY_SECRET' });
    const def = makeDef({ kind: 'not_contains_in_source', needle: 'MY_SECRET' });
    const result = await notContainsInSourceExecutor.execute(def, ctx);
    expect(result.passed).toBe(true);
  });
});

// ── matches ───────────────────────────────────────────────────────────────────

describe('matchesExecutor', () => {
  it('passes when regex pattern matches workspace content', async () => {
    const ctx = makeCtx({ 'app.ts': "import { useAuth0 } from '@auth0/auth0-react';" });
    const def = makeDef({ kind: 'matches', pattern: 'useAuth0' });
    const result = await matchesExecutor.execute(def, ctx);
    expect(result.passed).toBe(true);
    expect(result.detail).toContain('matched');
  });

  it('fails when regex pattern does not match', async () => {
    const ctx = makeCtx({ 'app.ts': 'console.log("hello")' });
    const def = makeDef({ kind: 'matches', pattern: 'useAuth0' });
    const result = await matchesExecutor.execute(def, ctx);
    expect(result.passed).toBe(false);
    expect(result.detail).toContain('NOT matched');
  });

  it('supports regex syntax', async () => {
    const ctx = makeCtx({ 'app.ts': 'const clientId = "abc123";' });
    const def = makeDef({ kind: 'matches', pattern: 'clientId\\s*=\\s*"[a-z0-9]+"' });
    const result = await matchesExecutor.execute(def, ctx);
    expect(result.passed).toBe(true);
  });

  it('uses case-insensitive and multiline flags by default', async () => {
    const ctx = makeCtx({ 'app.ts': 'AUTH0PROVIDER' });
    const def = makeDef({ kind: 'matches', pattern: 'auth0provider' });
    const result = await matchesExecutor.execute(def, ctx);
    expect(result.passed).toBe(true);
  });

  it('honors caseSensitive: true (does not match differing case)', async () => {
    const ctx = makeCtx({ 'app.ts': 'AUTH0PROVIDER' });
    const def = makeDef({ kind: 'matches', pattern: 'auth0provider', caseSensitive: true });
    const result = await matchesExecutor.execute(def, ctx);
    expect(result.passed).toBe(false);
  });

  it('caseSensitive: true still matches exact case', async () => {
    const ctx = makeCtx({ 'app.ts': 'Auth0Provider' });
    const def = makeDef({ kind: 'matches', pattern: 'Auth0Provider', caseSensitive: true });
    const result = await matchesExecutor.execute(def, ctx);
    expect(result.passed).toBe(true);
  });

  it('ignoreComments: a comment-only match fails', async () => {
    const ctx = makeCtx({
      'server.js': "// requiredScopes('transfer:funds')\n/* requiredScopes('transfer:funds') */\nconst a = 1;",
    });
    const def = makeDef({ kind: 'matches', pattern: "requiredScopes\\('transfer:funds'\\)", ignoreComments: true });
    expect((await matchesExecutor.execute(def, ctx)).passed).toBe(false);
  });

  it('ignoreComments: a match in code or in a string literal still passes', async () => {
    const code = makeCtx({ 'server.js': "// note\nrequiredScopes('transfer:funds');" });
    const str = makeCtx({ 'server.js': "const s = 'http://x/requiredScopes(transfer:funds)';" });
    const codeDef = makeDef({ kind: 'matches', pattern: "requiredScopes\\('transfer:funds'\\)", ignoreComments: true });
    const strDef = makeDef({ kind: 'matches', pattern: 'requiredScopes\\(transfer:funds\\)', ignoreComments: true });
    expect((await matchesExecutor.execute(codeDef, code)).passed).toBe(true);
    expect((await matchesExecutor.execute(strDef, str)).passed).toBe(true);
  });

  it('ignoreComments: keeps FILE headers so anchored patterns still match', async () => {
    const ctx = makeCtx({ 'server.js': '// only a comment\nconst a = 1;' });
    const def = makeDef({ kind: 'matches', pattern: '^// FILE: server\\.js$', ignoreComments: true });
    expect((await matchesExecutor.execute(def, ctx)).passed).toBe(true);
  });

  it('ignoreComments: code after a regex literal containing // is still searched', async () => {
    const ctx = makeCtx({ 'server.js': 'const re = /[//]/; callForbidden();' });
    const def = makeDef({ kind: 'matches', pattern: 'callForbidden', ignoreComments: true });
    expect((await matchesExecutor.execute(def, ctx)).passed).toBe(true);
    const real = makeCtx({ 'server.js': 'const re = /[/]/;\n// callForbidden()' });
    expect((await matchesExecutor.execute(def, real)).passed).toBe(false);
  });

  it('without ignoreComments a comment-only match still passes', async () => {
    const ctx = makeCtx({ 'server.js': "// requiredScopes('transfer:funds')" });
    const def = makeDef({ kind: 'matches', pattern: "requiredScopes\\('transfer:funds'\\)" });
    expect((await matchesExecutor.execute(def, ctx)).passed).toBe(true);
  });

  it('handles invalid regex gracefully', async () => {
    const ctx = makeCtx({ 'app.ts': 'some content' });
    const def = makeDef({ kind: 'matches', pattern: '[invalid(' });
    const result = await matchesExecutor.execute(def, ctx);
    expect(result.passed).toBe(false);
    expect(result.detail).toContain('invalid regex');
  });

  it('matches across multiple lines', async () => {
    const ctx = makeCtx({ 'app.ts': 'line1\nline2\nAuth0Provider\nline4' });
    const def = makeDef({ kind: 'matches', pattern: '^Auth0Provider$' });
    const result = await matchesExecutor.execute(def, ctx);
    expect(result.passed).toBe(true);
  });
});

// ── isJudgeExcluded ─────────────────────────────────────────────────────────

describe('isJudgeExcluded', () => {
  it('excludes tsconfig variants by basename', () => {
    expect(isJudgeExcluded('tsconfig.json')).toBe(true);
    expect(isJudgeExcluded('tsconfig.app.json')).toBe(true);
    expect(isJudgeExcluded('tsconfig.tsbuildinfo')).toBe(true);
    expect(isJudgeExcluded('src/tsconfig.json')).toBe(true);
  });

  it('excludes angular.json by basename', () => {
    expect(isJudgeExcluded('angular.json')).toBe(true);
  });

  it('excludes the .gradle directory and its contents', () => {
    expect(isJudgeExcluded('.gradle')).toBe(true);
    expect(isJudgeExcluded('.gradle/caches/file.bin')).toBe(true);
  });

  it('excludes the app/build directory and its contents', () => {
    expect(isJudgeExcluded('app/build')).toBe(true);
    expect(isJudgeExcluded('app/build/outputs/apk/app.apk')).toBe(true);
  });

  it('excludes .env so credential values never reach the judge', () => {
    expect(isJudgeExcluded('.env')).toBe(true);
  });

  it('excludes .env variants (.env.local, .env.production) including nested', () => {
    expect(isJudgeExcluded('.env.local')).toBe(true);
    expect(isJudgeExcluded('.env.production')).toBe(true);
    expect(isJudgeExcluded('config/.env.staging')).toBe(true);
  });

  it('does not exclude source files', () => {
    expect(isJudgeExcluded('app/src/main/MainActivity.kt')).toBe(false);
    expect(isJudgeExcluded('src/index.ts')).toBe(false);
    expect(isJudgeExcluded('build.gradle.kts')).toBe(false);
  });

  it('does not exclude files that merely contain "env" in the name', () => {
    expect(isJudgeExcluded('environment.ts')).toBe(false);
    expect(isJudgeExcluded('src/env.config.ts')).toBe(false);
  });

  it('does not exclude paths that merely contain the excluded dir name as a prefix', () => {
    expect(isJudgeExcluded('app/build-config.json')).toBe(false);
    expect(isJudgeExcluded('.gradle-wrapper/file')).toBe(false);
  });

  it('excludes markdown files', () => {
    expect(isJudgeExcluded('README.md')).toBe(true);
    expect(isJudgeExcluded('docs/SETUP.md')).toBe(true);
    expect(isJudgeExcluded('CHANGELOG.MD')).toBe(true);
  });

  it('excludes text files (agent-emitted docs, summaries, checklists)', () => {
    expect(isJudgeExcluded('IMPLEMENTATION_SUMMARY.txt')).toBe(true);
    expect(isJudgeExcluded('docs/VERIFICATION_CHECKLIST.txt')).toBe(true);
    expect(isJudgeExcluded('NOTES.TXT')).toBe(true);
  });

  it('excludes binaries the workspace walker would otherwise read as mojibake', () => {
    expect(isJudgeExcluded('android/gradle/wrapper/gradle-wrapper.jar')).toBe(true);
    expect(isJudgeExcluded('android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png')).toBe(true);
    expect(isJudgeExcluded('android/app/debug.keystore')).toBe(true);
    expect(isJudgeExcluded('assets/fonts/Inter.ttf')).toBe(true);
  });

  it('excludes generated native project files', () => {
    expect(isJudgeExcluded('ios/scaffold.xcodeproj/project.pbxproj')).toBe(true);
    expect(isJudgeExcluded('ios/scaffold/LaunchScreen.storyboard')).toBe(true);
    expect(isJudgeExcluded('ios/Podfile.lock')).toBe(true);
    expect(isJudgeExcluded('android/gradlew')).toBe(true);
    expect(isJudgeExcluded('android/gradlew.bat')).toBe(true);
  });

  it('keeps the native config files judges assert on', () => {
    expect(isJudgeExcluded('ios/scaffold/Info.plist')).toBe(false);
    expect(isJudgeExcluded('android/app/build.gradle')).toBe(false);
    expect(isJudgeExcluded('android/app/src/main/AndroidManifest.xml')).toBe(false);
    expect(isJudgeExcluded('ios/Podfile')).toBe(false);
  });
});

// ── formatCommandTrace ──────────────────────────────────────────────────────

describe('formatCommandTrace', () => {
  const cmd = (command: string, causedError = false): EventToolCall => ({
    name: 'run_command',
    args: { command },
    result: '',
    causedError,
  });

  it('renders successful shell commands under a labelled header', () => {
    const out = formatCommandTrace([
      cmd('auth0 api put guardian/factors/otp --data \'{"enabled":true}\''),
      cmd('auth0 api put guardian/policies --data \'["all-applications"]\''),
    ]);
    expect(out).toContain('// COMMAND TRACE');
    expect(out).toContain('guardian/factors/otp');
    expect(out).toContain('guardian/policies');
  });

  it('tells the judge what the format does and does not show', () => {
    // A judge left to infer these read "no output shown" and "id re-declared in a later
    // command" as evidence the agent fabricated the values, and failed a correct run.
    const out = formatCommandTrace([cmd('auth0 orgs list')]);
    expect(out).toContain('reported as');
    expect(out).toMatch(/output is NOT\s+\/\/ captured/);
    expect(out).toContain('own shell');
  });

  it('accepts the bash tool name as a shell command', () => {
    const out = formatCommandTrace([
      { name: 'bash', args: { command: 'auth0 api get guardian/factors' }, result: '', causedError: false },
    ]);
    expect(out).toContain('guardian/factors');
  });

  it('drops errored commands so the judge sees only what took effect', () => {
    const out = formatCommandTrace([cmd('auth0 login', true), cmd('auth0 api put guardian/policies')]);
    expect(out).not.toContain('auth0 login');
    expect(out).toContain('guardian/policies');
  });

  it('ignores non-shell tool calls', () => {
    const out = formatCommandTrace([
      { name: 'write_file', args: { path: 'x.ts', content: 'y' }, result: '', causedError: false },
    ]);
    expect(out).toBe('');
  });

  it('returns an empty string when there are no commands', () => {
    expect(formatCommandTrace([])).toBe('');
  });

  it('masks credential values, leaving the marker for a security judge to read', () => {
    // The trace is sent to the judge model, so a secret on a command line would leave
    // the machine. The marker stays in place of the value, so a security judge can
    // still see that a secret occupied that position.
    const out = formatCommandTrace([
      cmd('auth0 api post clients --client-secret fixture_not_a_real_secret_abcdef0123456789'),
    ]);
    expect(out).not.toContain('fixture_not_a_real_secret_abcdef0123456789');
    expect(out).toContain('[REDACTED SECRET]');
    expect(out).toContain('auth0 api post clients');
  });

  const SUCCEEDED_HEADER = [
    "// COMMAND TRACE (shell commands the agent ran, in order). Only commands the agent's",
    '// runner reported as successful are listed — commands it reported as failed (non-zero',
    '// exit, tool error, timeout/cancellation, or no result) are omitted. Their output is NOT',
    '// captured, so the absence of output is not evidence a command did nothing. Each command',
    '// runs in its own shell, so an id assigned as a literal in a later command is a value read',
    "// from an earlier command's output, not a fabricated one.",
  ].join('\n');

  const ALL_HEADER = [
    '// COMMAND TRACE (every shell command the agent ran, in order). A command prefixed [FAILED]',
    "// was reported as failed by the agent's runner (non-zero exit, tool error, timeout/",
    '// cancellation, or no result) and may have had no effect; unprefixed commands were reported',
    '// as successful. Output is NOT captured, so the absence of output is not evidence a command',
    '// did nothing. Each command runs in its own shell, so an id assigned as a literal in a later',
    "// command is a value read from an earlier command's output, not a fabricated one.",
  ].join('\n');

  it("pins the exact 'succeeded' and 'all' headers", () => {
    expect(formatCommandTrace([cmd('a')], { commands: 'succeeded' })).toBe(`${SUCCEEDED_HEADER}\na`);
    expect(formatCommandTrace([cmd('a', true), cmd('b')], { commands: 'all' })).toBe(`${ALL_HEADER}\n[FAILED] a\nb`);
  });

  it("defaults to 'succeeded' (identical to explicit)", () => {
    const calls = [cmd('a', true), cmd('b')];
    expect(formatCommandTrace(calls)).toBe(formatCommandTrace(calls, { commands: 'succeeded' }));
    expect(formatCommandTrace(calls)).not.toContain('[FAILED]');
  });

  it("'all' keeps failed commands in original order, tagged [FAILED]", () => {
    const out = formatCommandTrace([cmd('cmd-A', true), cmd('cmd-B'), cmd('cmd-C', true)], { commands: 'all' });
    expect(out.split('\n').slice(-3)).toEqual(['[FAILED] cmd-A', 'cmd-B', '[FAILED] cmd-C']);
  });

  it("'all' does not tag successful commands", () => {
    const out = formatCommandTrace([cmd('cmd-ok')], { commands: 'all' });
    expect(out.split('\n').pop()).toBe('cmd-ok');
    expect(out).not.toContain('[FAILED] cmd-ok');
  });

  it("'all' redacts secrets on failed commands", () => {
    const out = formatCommandTrace(
      [cmd('auth0 api post clients --client-secret fixture_not_a_real_secret_abcdef0123456789', true)],
      { commands: 'all' },
    );
    expect(out).not.toContain('fixture_not_a_real_secret_abcdef0123456789');
    expect(out).toContain('[FAILED] auth0 api post clients');
    expect(out).toContain('[REDACTED SECRET]');
  });

  it("'all' with only failed commands is non-empty", () => {
    expect(formatCommandTrace([cmd('auth0 login', true)], { commands: 'all' })).toContain('[FAILED] auth0 login');
  });

  it("'all' still drops non-shell and empty commands", () => {
    const out = formatCommandTrace(
      [
        { name: 'write_file', args: { path: 'x.ts', content: 'y' }, result: '', causedError: true },
        cmd('   ', true),
        cmd('real'),
      ],
      { commands: 'all' },
    );
    expect(out.split('\n').slice(-1)).toEqual(['real']);
    expect(out).not.toContain('x.ts');
    expect(out).not.toContain('[FAILED] ');
  });

  it("'all' header does not claim every command succeeded", () => {
    const out = formatCommandTrace([cmd('a', true)], { commands: 'all' });
    expect(out).not.toContain('Only commands');
    expect(out).not.toContain('are omitted');
    expect(out).toContain('reported as failed');
  });

  it('numbers listed commands #1..#n when numbered', () => {
    const out = formatCommandTrace([cmd('a'), cmd('b'), cmd('c')], { numbered: true });
    expect(out.split('\n').slice(-3)).toEqual(['#1 a', '#2 b', '#3 c']);
  });

  it('numbers after filtering failed commands', () => {
    const out = formatCommandTrace([cmd('a'), cmd('bad', true), cmd('c')], { numbered: true });
    expect(out.split('\n').slice(-2)).toEqual(['#1 a', '#2 c']);
    expect(out).not.toContain('bad');
  });

  it('adds numbering header only when numbered', () => {
    const note = '// Each command is prefixed with its step number (#1, #2, …); cite steps by that number.';
    expect(formatCommandTrace([cmd('a')], { numbered: true })).toBe(`${SUCCEEDED_HEADER}\n${note}\n#1 a`);
    expect(formatCommandTrace([cmd('a')], { numbered: false })).not.toContain(note);
    expect(formatCommandTrace([cmd('a')])).not.toContain(note);
  });

  it('unnumbered output is byte-identical to the default', () => {
    const calls = [cmd('a', true), cmd('b')];
    expect(formatCommandTrace(calls)).toBe(`${SUCCEEDED_HEADER}\nb`);
    expect(formatCommandTrace(calls, {})).toBe(`${SUCCEEDED_HEADER}\nb`);
    expect(formatCommandTrace(calls, { numbered: false })).toBe(`${SUCCEEDED_HEADER}\nb`);
  });

  it("numbers failed commands too in 'all' mode", () => {
    const out = formatCommandTrace([cmd('a'), cmd('bad', true)], { commands: 'all', numbered: true });
    expect(out.split('\n').slice(-2)).toEqual(['#1 a', '#2 [FAILED] bad']);
  });
});

// ── llmJudgeExecutor: includeCommandTrace gate ───────────────────────────────

describe('llmJudgeExecutor — includeCommandTrace gate', () => {
  const JUDGE_CTX = {
    model: 'claude-opus-5',
    baseUrl: 'https://proxy.example',
    maxTokens: 4096,
    maxCodeChars: 32768,
    enforceMaxChars: false,
  };

  function judgeCtx(files: Record<string, string>, toolCalls: EventToolCall[]): GraderContext {
    return { ...makeCtx(files), apiKey: 'test-key', judge: JUDGE_CTX, toolCalls };
  }

  const trace: EventToolCall[] = [
    { name: 'run_command', args: { command: 'auth0 api put guardian/policies' }, result: '', causedError: false },
  ];

  beforeEach(() => {
    llmJudgeMock.mockReset();
    llmJudgeMock.mockResolvedValue({
      passed: true,
      detail: 'ok',
      inputTokens: 1,
      outputTokens: 1,
      judgeInputHash: 'abc123',
    });
  });

  it('carries the judge input hash onto the grader result', async () => {
    const def = makeDef({ kind: 'judge', question: 'Is this correct?' });
    const result = await llmJudgeExecutor.execute(def, judgeCtx({ 'app.ts': 'console.log(1)' }, []));
    expect(result.judgeInputHash).toBe('abc123');
  });

  it('has no hash when the judge is not configured', async () => {
    const def = makeDef({ kind: 'judge', question: 'Is this correct?' });
    const result = await llmJudgeExecutor.execute(def, makeCtx({ 'app.ts': 'x' }));
    expect(result.passed).toBe(false);
    expect(result.judgeInputHash).toBeUndefined();
  });

  it('appends the command trace to the judge input when includeCommandTrace is true', async () => {
    const def = makeDef({
      kind: 'judge',
      question: 'Did the CLI enforce MFA?',
      includeCommandTrace: true,
      traceTools: 'shell',
    });
    await llmJudgeExecutor.execute(def, judgeCtx({ 'app.ts': 'console.log(1)' }, trace));

    expect(llmJudgeMock).toHaveBeenCalledOnce();
    const code = sentCode()!;
    expect(code).toContain('// COMMAND TRACE');
    expect(code).toContain('auth0 api put guardian/policies');
  });

  it('llmJudgeExecutor sends numbered trace when def.numberTrace', async () => {
    const def = makeDef({
      kind: 'judge',
      question: 'Is this correct?',
      input: 'trace',
      numberTrace: true,
      traceTools: 'shell',
    });
    await llmJudgeExecutor.execute(def, judgeCtx({}, trace));

    const code = sentCode()!;
    expect(code).toContain('#1 auth0 api put guardian/policies');
    expect(code).toContain('cite steps by that number');
  });

  it('traceFirst puts trace before files', async () => {
    const def = makeDef({
      kind: 'judge',
      question: 'Is this correct?',
      input: 'both',
      traceFirst: true,
      traceTools: 'shell',
    });
    await llmJudgeExecutor.execute(def, judgeCtx({ 'app.ts': 'console.log(1)' }, trace));

    const code = sentCode()!;
    expect(code.indexOf('// COMMAND TRACE')).toBeGreaterThanOrEqual(0);
    expect(code.indexOf('// COMMAND TRACE')).toBeLessThan(code.indexOf('// FILE: app.ts'));
  });

  it('skips .txt files by default', async () => {
    const def = makeDef({ kind: 'judge', question: 'Is this correct?', input: 'files' });
    await llmJudgeExecutor.execute(def, judgeCtx({ 'app.ts': 'console.log(1)', 'tokens.txt': 'tok' }, trace));

    const code = sentCode()!;
    expect(code).toContain('// FILE: app.ts');
    expect(code).not.toContain('// FILE: tokens.txt');
  });

  it('includes .txt files when def.includeTextFiles, and still skips .md', async () => {
    const def = makeDef({ kind: 'judge', question: 'Is this correct?', input: 'files', includeTextFiles: true });
    await llmJudgeExecutor.execute(def, judgeCtx({ 'tokens.txt': 'tok', 'README.md': '# docs' }, trace));

    const code = sentCode()!;
    expect(code).toContain('// FILE: tokens.txt');
    expect(code).not.toContain('// FILE: README.md');
  });

  it('default order unchanged without traceFirst', async () => {
    const def = makeDef({ kind: 'judge', question: 'Is this correct?', input: 'both', traceTools: 'shell' });
    await llmJudgeExecutor.execute(def, judgeCtx({ 'app.ts': 'console.log(1)' }, trace));

    const code = sentCode()!;
    expect(code.indexOf('// FILE: app.ts')).toBeGreaterThanOrEqual(0);
    expect(code.indexOf('// FILE: app.ts')).toBeLessThan(code.indexOf('// COMMAND TRACE'));
    expect(code).not.toContain('#1 ');
  });

  it('omits the command trace when includeCommandTrace is false', async () => {
    const def = makeDef({ kind: 'judge', question: 'Is this correct?', includeCommandTrace: false });
    await llmJudgeExecutor.execute(def, judgeCtx({ 'app.ts': 'console.log(1)' }, trace));

    const code = sentCode()!;
    expect(code).not.toContain('// COMMAND TRACE');
    expect(code).not.toContain('guardian/policies');
    expect(code).toContain('app.ts');
  });

  it('omits the command trace when the flag is unset (default behaviour)', async () => {
    const def = makeDef({ kind: 'judge', question: 'Is this correct?' });
    await llmJudgeExecutor.execute(def, judgeCtx({ 'app.ts': 'console.log(1)' }, trace));

    const code = sentCode()!;
    expect(code).not.toContain('// COMMAND TRACE');
  });

  describe('input modes', () => {
    const files = { 'app.ts': 'console.log(1)' };
    const run = async (overrides: Partial<GraderDef>, toolCalls: EventToolCall[] = trace) => {
      const ctx = { ...judgeCtx(files, toolCalls), agentText: 'the final reply' };
      const result = await llmJudgeExecutor.execute(
        makeDef({ kind: 'judge', question: 'Is this correct?', traceTools: 'shell', ...overrides }),
        ctx,
      );
      const code = sentCode();
      return { result, code };
    };

    it("input 'files' sends files only", async () => {
      const { code } = await run({ input: 'files' });
      expect(code).toContain('// FILE: app.ts');
      expect(code).not.toContain('// COMMAND TRACE');
    });

    it("input 'trace' sends trace only", async () => {
      const { code } = await run({ input: 'trace' });
      expect(code).toContain('// COMMAND TRACE');
      expect(code).not.toContain('// FILE:');
    });

    it("input 'both' sends files then trace", async () => {
      const { code } = await run({ input: 'both' });
      expect(code!.indexOf('// FILE: app.ts')).toBeGreaterThanOrEqual(0);
      expect(code!.indexOf('// COMMAND TRACE')).toBeGreaterThan(code!.indexOf('// FILE: app.ts'));
    });

    it("source 'both' adds the agent reply after files and trace", async () => {
      const { code } = await run({ input: 'both', source: 'both' });
      expect(code!.indexOf('// AGENT REPLY:')).toBeGreaterThan(code!.indexOf('// COMMAND TRACE'));
    });

    it("source 'both' with input 'files' sends files and reply, no trace", async () => {
      const { code } = await run({ input: 'files', source: 'both' });
      expect(code).toContain('// FILE: app.ts');
      expect(code).toContain('// AGENT REPLY:');
      expect(code).not.toContain('// COMMAND TRACE');
    });

    it("source 'response' suppresses files even with input 'both'", async () => {
      const { code } = await run({ input: 'both', source: 'response' });
      expect(code).not.toContain('// FILE:');
      expect(code).toContain('// COMMAND TRACE');
      expect(code).toContain('// AGENT REPLY:');
    });

    it("input 'trace' with source 'response' sends trace and reply", async () => {
      const { code } = await run({ input: 'trace', source: 'response' });
      expect(code).not.toContain('// FILE:');
      expect(code).toContain('// COMMAND TRACE');
      expect(code).toContain('// AGENT REPLY:');
    });

    it("includeCommandTrace alias produces the same code as input 'both'", async () => {
      const { code: viaInput } = await run({ input: 'both' });
      llmJudgeMock.mockClear();
      const { code: viaAlias } = await run({ includeCommandTrace: true });
      expect(viaAlias).toBe(viaInput);
    });

    it("input 'trace' with an empty trace fails without calling the judge", async () => {
      const { result } = await run({ input: 'trace' }, []);
      expect(result.passed).toBe(false);
      expect(result.detail).toBe('no command trace available for judge');
      expect(result.judgeInputHash).toBeUndefined();
      expect(llmJudgeMock).not.toHaveBeenCalled();
    });

    it("input 'both' with an empty trace still judges the files", async () => {
      const { result, code } = await run({ input: 'both' }, []);
      expect(result.passed).toBe(true);
      expect(code).toContain('// FILE: app.ts');
    });

    it("traceCommands 'all' sends failed commands tagged [FAILED]", async () => {
      const calls: EventToolCall[] = [
        { name: 'run_command', args: { command: 'auth0 login' }, result: '', causedError: true },
        ...trace,
      ];
      const { code } = await run({ input: 'trace', traceCommands: 'all' }, calls);
      expect(code).toContain('[FAILED] auth0 login');
      expect(code).toContain('auth0 api put guardian/policies');
    });

    it("unset traceCommands sends the same code as 'succeeded'", async () => {
      const calls: EventToolCall[] = [
        { name: 'run_command', args: { command: 'auth0 login' }, result: '', causedError: true },
        ...trace,
      ];
      const { code: unset } = await run({ input: 'trace' }, calls);
      llmJudgeMock.mockClear();
      const { code: explicit } = await run({ input: 'trace', traceCommands: 'succeeded' }, calls);
      expect(unset).toBe(explicit);
      expect(unset).not.toContain('auth0 login');
    });

    it("input 'trace' + 'all' with only failed commands calls the judge", async () => {
      const failedOnly: EventToolCall[] = [
        { name: 'run_command', args: { command: 'auth0 login' }, result: '', causedError: true },
      ];
      const { result, code } = await run({ input: 'trace', traceCommands: 'all' }, failedOnly);
      expect(result.passed).toBe(true);
      expect(llmJudgeMock).toHaveBeenCalledOnce();
      expect(code).toContain('[FAILED] auth0 login');
    });

    it("input 'trace' with only failed commands (default mode) fails without calling the judge", async () => {
      const failedOnly: EventToolCall[] = [
        { name: 'run_command', args: { command: 'auth0 login' }, result: '', causedError: true },
      ];
      const { result } = await run({ input: 'trace' }, failedOnly);
      expect(result.passed).toBe(false);
      expect(result.detail).toBe('no command trace available for judge');
      expect(llmJudgeMock).not.toHaveBeenCalled();
    });
  });
});

describe('buildJudgeEvidence', () => {
  const files = { 'app.ts': 'console.log(1)', 'README.md': '# docs', '.env': 'SECRET=1' };
  const toolCalls: EventToolCall[] = [
    { name: 'run_command', args: { command: 'auth0 apps list' }, result: '', causedError: false },
  ];

  it('needs only files, trace and reply, so a regrade can build it without judge config', () => {
    const evidence = buildJudgeEvidence(makeDef({ kind: 'judge', question: 'Is this correct?' }), {
      files,
      agentText: '',
    });
    expect(evidence).toEqual({ text: '// FILE: app.ts\nconsole.log(1)', files: [['app.ts', 'console.log(1)']] });
  });

  it('is the exact text the executor sends to the judge', async () => {
    llmJudgeMock.mockReset();
    llmJudgeMock.mockResolvedValue({
      passed: true,
      detail: 'ok',
      inputTokens: 1,
      outputTokens: 1,
      judgeInputHash: 'h',
    });
    const def = makeDef({ kind: 'judge', question: 'Is this correct?', input: 'both', source: 'both' });
    const ctx: GraderContext = {
      ...makeCtx(files),
      toolCalls,
      agentText: 'done',
      apiKey: 'test-key',
      judge: { model: 'm', baseUrl: 'https://proxy.example', maxTokens: 1, maxCodeChars: 32768, enforceMaxChars: true },
    };

    await llmJudgeExecutor.execute(def, ctx);

    expect(llmJudgeMock.mock.calls[0][0].payload).toBe(
      buildJudgeRequest({
        question: def.question!,
        code: buildJudgeEvidence(def, ctx)!.text,
        model: 'm',
        baseUrl: 'https://proxy.example',
        maxTokens: 1,
        maxCodeChars: 32768,
        enforceMaxChars: true,
      }).payload,
    );
  });

  it('returns undefined for a trace-only judge when no commands ran', () => {
    const def = makeDef({ kind: 'judge', question: 'Is this correct?', input: 'trace' });
    expect(buildJudgeEvidence(def, { files, toolCalls: [], agentText: '' })).toBeUndefined();
  });

  it('returns empty text rather than undefined when a files judge has no files', () => {
    const def = makeDef({ kind: 'judge', question: 'Is this correct?' });
    expect(buildJudgeEvidence(def, { files: {}, agentText: '' })).toEqual({ text: '', files: [] });
  });

  it('masks credential values in the agent reply, leaving the marker in place', () => {
    const def = makeDef({ kind: 'judge', question: 'Is this correct?', source: 'response' });
    const agentText = 'Done. Set AUTH0_CLIENT_SECRET=fixture_not_a_real_secret_abcdef0123456789 in .env.local.';
    const { text } = buildJudgeEvidence(def, { files, agentText })!;
    expect(text).not.toContain('fixture_not_a_real_secret_abcdef0123456789');
    expect(text).toContain('// AGENT REPLY:\nDone. Set AUTH0_CLIENT_SECRET=[REDACTED SECRET] in .env.local.');
  });

  it('builds the same reply text when it is already masked, so a regrade keeps its hash', () => {
    const def = makeDef({ kind: 'judge', question: 'Is this correct?', source: 'response' });
    const agentText = 'Set AUTH0_CLIENT_SECRET=fixture_not_a_real_secret_abcdef0123456789.';
    const once = buildJudgeEvidence(def, { files, agentText })!.text;
    const masked = once.replace('// AGENT REPLY:\n', '');
    expect(buildJudgeEvidence(def, { files, agentText: masked })!.text).toBe(once);
  });

  it('leaves a reply with no credentials unchanged', () => {
    const def = makeDef({ kind: 'judge', question: 'Is this correct?', source: 'response' });
    const agentText = 'Added the Transfer Funds page; `npm run build` passes.';
    expect(buildJudgeEvidence(def, { files, agentText })!.text).toBe(`// AGENT REPLY:\n${agentText}`);
  });
});

// ── compile ───────────────────────────────────────────────────────────────────

describe('compile executor', () => {
  it('passes when compileResult.ok is true', async () => {
    const def = makeDef({ kind: 'compile', level: GraderLevel.L4 });
    const compileResult: CompileResult = {
      ok: true,
      exitCode: 0,
      signal: null,
      output: 'done',
      command: 'npm run build',
    };
    const res = await compileExecutor.execute(def, { ...makeCtx({}), compileResult });
    expect(res.passed).toBe(true);
    expect(res.kind).toBe('compile');
  });

  it('fails when compileResult.ok is false and includes exit code + output tail in detail', async () => {
    const def = makeDef({ kind: 'compile', level: GraderLevel.L4 });
    const compileResult: CompileResult = {
      ok: false,
      exitCode: 2,
      signal: null,
      output: 'TS2304: Cannot find name foo',
      command: 'npm run build',
    };
    const res = await compileExecutor.execute(def, { ...makeCtx({}), compileResult });
    expect(res.passed).toBe(false);
    expect(res.detail).toContain('2');
    expect(res.detail).toContain('TS2304');
  });

  it('fails when no compileResult is present (eval misconfigured)', async () => {
    const def = makeDef({ kind: 'compile', level: GraderLevel.L4 });
    const res = await compileExecutor.execute(def, makeCtx({}));
    expect(res.passed).toBe(false);
    expect(res.detail).toContain('compile was not run');
  });
});

// ── llmJudgeExecutor: verdict reuse ──────────────────────────────────────────

describe('llmJudgeExecutor — verdict reuse', () => {
  const JUDGE_CTX = {
    model: 'claude-opus-5',
    baseUrl: 'https://proxy.example',
    maxTokens: 4096,
    maxCodeChars: 32768,
    enforceMaxChars: false,
  };
  const files = { 'app.ts': 'console.log(1)' };
  const def = makeDef({ kind: 'judge', question: 'Is this correct?', level: GraderLevel.L2 });

  const requestFor = (question: string) =>
    buildJudgeRequest({ ...JUDGE_CTX, question, code: buildJudgeEvidence(def, { files, agentText: '' })!.text });

  function ctxWith(previous?: JudgeVerdicts): GraderContext {
    return { ...makeCtx(files), apiKey: 'test-key', judge: { ...JUDGE_CTX, previous } };
  }

  beforeEach(() => {
    llmJudgeMock.mockReset();
    llmJudgeMock.mockResolvedValue({
      passed: true,
      detail: 'fresh',
      inputTokens: 5,
      outputTokens: 6,
      judgeInputHash: 'h',
    });
  });

  it('reuses a matching verdict without calling the LLM', async () => {
    const { judgeInputHash } = requestFor(def.question!);
    const result = await llmJudgeExecutor.execute(
      def,
      ctxWith(new Map([[judgeInputHash, { passed: true, detail: 'old detail' }]])),
    );
    expect(llmJudgeMock).not.toHaveBeenCalled();
    expect(result).toEqual({
      name: def.name,
      kind: 'judge',
      passed: true,
      detail: 'old detail',
      level: GraderLevel.L2,
      judgeModel: 'claude-opus-5',
      judgeInputHash,
      judgeReused: true,
    });
    expect(result.inputTokens).toBeUndefined();
    expect(result.outputTokens).toBeUndefined();
  });

  it('reuses a previously failed verdict as a failure', async () => {
    const { judgeInputHash } = requestFor(def.question!);
    const result = await llmJudgeExecutor.execute(
      def,
      ctxWith(new Map([[judgeInputHash, { passed: false, detail: 'Judge (m): no' }]])),
    );
    expect(llmJudgeMock).not.toHaveBeenCalled();
    expect(result.passed).toBe(false);
    expect(result.detail).toBe('Judge (m): no');
    expect(result.judgeReused).toBe(true);
  });

  it('uses the current def level, not the one recorded earlier', async () => {
    const { judgeInputHash } = requestFor(def.question!);
    const result = await llmJudgeExecutor.execute(
      { ...def, level: GraderLevel.L3 },
      ctxWith(new Map([[judgeInputHash, { passed: true, detail: 'd' }]])),
    );
    expect(result.level).toBe(GraderLevel.L3);
  });

  it('sends exactly the built request on a miss', async () => {
    const expected = requestFor(def.question!);
    const result = await llmJudgeExecutor.execute(def, ctxWith(new Map()));
    expect(llmJudgeMock).toHaveBeenCalledOnce();
    expect(llmJudgeMock.mock.calls[0][0]).toEqual(expected);
    expect(llmJudgeMock.mock.calls[0][1]).toMatchObject({ apiKey: 'test-key', model: 'claude-opus-5' });
    expect(result.judgeReused).toBeUndefined();
    expect(result.inputTokens).toBe(5);
  });

  it('misses when the previous map only has an entry for a different question', async () => {
    const other = requestFor('Is this something else?');
    await llmJudgeExecutor.execute(def, ctxWith(new Map([[other.judgeInputHash, { passed: true, detail: 'x' }]])));
    expect(llmJudgeMock).toHaveBeenCalledOnce();
  });

  it('still fails a trace-only judge with no trace, without any lookup', async () => {
    const get = vi.fn();
    const result = await llmJudgeExecutor.execute(
      makeDef({ kind: 'judge', question: 'Is this correct?', input: 'trace' }),
      ctxWith({ get } as never),
    );
    expect(result.passed).toBe(false);
    expect(result.detail).toBe('no command trace available for judge');
    expect(get).not.toHaveBeenCalled();
    expect(llmJudgeMock).not.toHaveBeenCalled();
  });
});
