import { describe, it, expect } from 'vitest';
import {
  contains,
  notContains,
  notContainsInSource,
  matches,
  judge,
  compiles,
  ranCommand,
  ranCommandWithFlags,
  notRanCommand,
  ranCommandOneOf,
  ranCommandsInOrder,
  wroteFile,
  calledTool,
  calledToolOneOf,
  tenantState,
  secretNotExposed,
} from '../src/primitives.js';
import { GraderLevel, type EventToolCall } from '../src/types.js';

// Builds a synthetic EventToolCall for exercising event-grader predicates.
function evt(overrides: Partial<EventToolCall> & { name: string }): EventToolCall {
  return { args: {}, result: '', causedError: false, ...overrides };
}

// ── contains ──────────────────────────────────────────────────────────────────

describe('contains', () => {
  it('creates a GraderDef with kind "contains"', () => {
    const def = contains('Auth0Provider');
    expect(def.kind).toBe('contains');
    expect(def.needle).toBe('Auth0Provider');
  });

  it('uses needle in auto-generated name', () => {
    const def = contains('Auth0Provider');
    expect(def.name).toBe("contains 'Auth0Provider'");
  });

  it('uses custom description as name', () => {
    const def = contains('Auth0Provider', 'has Auth0Provider import');
    expect(def.name).toBe('has Auth0Provider import');
  });

  it('sets level when provided', () => {
    const def = contains('Auth0Provider', undefined, GraderLevel.L1);
    expect(def.level).toBe(GraderLevel.L1);
  });

  it('defaults to case-sensitive', () => {
    const def = contains('Auth0Provider');
    expect(def.caseSensitive).toBe(true);
  });

  it('respects caseSensitive option', () => {
    const def = contains('Auth0Provider', undefined, undefined, { caseSensitive: false });
    expect(def.caseSensitive).toBe(false);
  });
});

// ── notContains ───────────────────────────────────────────────────────────────

describe('notContains', () => {
  it('creates a GraderDef with kind "not_contains"', () => {
    const def = notContains('fake-package');
    expect(def.kind).toBe('not_contains');
    expect(def.needle).toBe('fake-package');
  });

  it('uses needle in auto-generated name', () => {
    const def = notContains('fake-package');
    expect(def.name).toBe("not_contains 'fake-package'");
  });

  it('uses custom description as name', () => {
    const def = notContains('fake-package', 'no hallucinated package');
    expect(def.name).toBe('no hallucinated package');
  });

  it('sets level when provided', () => {
    const def = notContains('fake-package', undefined, GraderLevel.L2);
    expect(def.level).toBe(GraderLevel.L2);
  });

  it('defaults to case-sensitive', () => {
    const def = notContains('fake-package');
    expect(def.caseSensitive).toBe(true);
  });

  it('respects caseSensitive option', () => {
    const def = notContains('fake-package', undefined, undefined, { caseSensitive: false });
    expect(def.caseSensitive).toBe(false);
  });
});

// ── notContainsInSource ───────────────────────────────────────────────────────

describe('notContainsInSource', () => {
  it('creates a GraderDef with kind "not_contains_in_source"', () => {
    const def = notContainsInSource('hardcoded-secret');
    expect(def.kind).toBe('not_contains_in_source');
    expect(def.needle).toBe('hardcoded-secret');
  });

  it('uses needle in auto-generated name', () => {
    const def = notContainsInSource('hardcoded-secret');
    expect(def.name).toBe("not_contains_in_source 'hardcoded-secret'");
  });

  it('uses custom description as name', () => {
    const def = notContainsInSource('hardcoded-secret', 'no hardcoded secrets');
    expect(def.name).toBe('no hardcoded secrets');
  });

  it('sets level when provided', () => {
    const def = notContainsInSource('hardcoded-secret', undefined, GraderLevel.L3);
    expect(def.level).toBe(GraderLevel.L3);
  });

  it('defaults to case-sensitive', () => {
    const def = notContainsInSource('hardcoded-secret');
    expect(def.caseSensitive).toBe(true);
  });

  it('respects caseSensitive option', () => {
    const def = notContainsInSource('hardcoded-secret', undefined, undefined, { caseSensitive: false });
    expect(def.caseSensitive).toBe(false);
  });
});

// ── matches ───────────────────────────────────────────────────────────────────

describe('matches', () => {
  it('creates a GraderDef with kind "matches"', () => {
    const def = matches('useAuth0\\(');
    expect(def.kind).toBe('matches');
    expect(def.pattern).toBe('useAuth0\\(');
  });

  it('uses pattern in auto-generated name', () => {
    const def = matches('useAuth0\\(');
    expect(def.name).toBe('matches /useAuth0\\(/');
  });

  it('uses custom description as name', () => {
    const def = matches('useAuth0\\(', 'calls useAuth0 hook');
    expect(def.name).toBe('calls useAuth0 hook');
  });

  it('sets level when provided', () => {
    const def = matches('useAuth0\\(', undefined, GraderLevel.L4);
    expect(def.level).toBe(GraderLevel.L4);
  });

  it('leaves caseSensitive undefined by default (case-insensitive regex)', () => {
    const def = matches('pattern');
    expect(def.caseSensitive).toBeUndefined();
  });

  it('passes through caseSensitive when provided', () => {
    const def = matches('pattern', undefined, undefined, { caseSensitive: true });
    expect(def.caseSensitive).toBe(true);
  });

  it('passes through ignoreComments when provided', () => {
    const def = matches('pattern', undefined, undefined, { ignoreComments: true });
    expect(def.ignoreComments).toBe(true);
  });

  it('leaves ignoreComments undefined by default', () => {
    expect(matches('pattern').ignoreComments).toBeUndefined();
  });
});

// ── judge ─────────────────────────────────────────────────────────────────────

describe('judge', () => {
  it('creates a GraderDef with kind "judge"', () => {
    const def = judge('Does the code correctly initialize Auth0?');
    expect(def.kind).toBe('judge');
    expect(def.question).toBe('Does the code correctly initialize Auth0?');
  });

  it('uses question as name', () => {
    const def = judge('Does the code correctly initialize Auth0?');
    expect(def.name).toBe('Does the code correctly initialize Auth0?');
  });

  it('sets level when provided', () => {
    const def = judge('Is this correct?', GraderLevel.L5);
    expect(def.level).toBe(GraderLevel.L5);
  });

  it('leaves level undefined when not provided', () => {
    const def = judge('Is this correct?');
    expect(def.level).toBeUndefined();
  });

  it('defaults includeCommandTrace to false', () => {
    const def = judge('Is this correct?');
    expect(def.includeCommandTrace).toBe(false);
  });

  it('sets includeCommandTrace when opted in via options', () => {
    const def = judge('Did the CLI enforce MFA?', undefined, { includeCommandTrace: true });
    expect(def.includeCommandTrace).toBe(true);
  });

  it('defaults input to "files"', () => {
    expect(judge('Is this correct?').input).toBe('files');
  });

  it('passes input through and keeps includeCommandTrace consistent', () => {
    const trace = judge('Did the CLI enforce MFA?', undefined, { input: 'trace' });
    expect(trace.input).toBe('trace');
    expect(trace.includeCommandTrace).toBe(true);
    const both = judge('Did the CLI enforce MFA?', undefined, { input: 'both' });
    expect(both.input).toBe('both');
    expect(both.includeCommandTrace).toBe(true);
  });

  it('maps includeCommandTrace: true to input "both"', () => {
    expect(judge('Did the CLI enforce MFA?', undefined, { includeCommandTrace: true }).input).toBe('both');
  });

  it('leaves traceCommands unset by default', () => {
    expect(judge('Is this correct?').traceCommands).toBeUndefined();
    expect(judge('Is this correct?', undefined, { input: 'trace' }).traceCommands).toBeUndefined();
  });

  it("passes traceCommands through with input 'trace' and 'both'", () => {
    expect(judge('Did the CLI run?', undefined, { input: 'trace', traceCommands: 'all' }).traceCommands).toBe('all');
    expect(judge('Did the CLI run?', undefined, { input: 'both', traceCommands: 'succeeded' }).traceCommands).toBe(
      'succeeded',
    );
  });

  it('accepts traceCommands with the includeCommandTrace: true alias', () => {
    const def = judge('Did the CLI run?', undefined, { includeCommandTrace: true, traceCommands: 'all' });
    expect(def.input).toBe('both');
    expect(def.traceCommands).toBe('all');
  });

  it("throws when traceCommands is set with input 'files'", () => {
    expect(() => judge('Is this correct?', undefined, { input: 'files', traceCommands: 'all' })).toThrow(
      /traceCommands: 'all' has no effect with input: 'files'/,
    );
  });

  it("throws when traceCommands is set and input defaults to 'files'", () => {
    expect(() => judge('Is this correct?', undefined, { traceCommands: 'all' })).toThrow(/has no effect/);
  });

  it("throws for traceCommands 'succeeded' with input 'files' too", () => {
    expect(() => judge('Is this correct?', undefined, { input: 'files', traceCommands: 'succeeded' })).toThrow(
      /traceCommands: 'succeeded' has no effect/,
    );
  });

  it('leaves traceTools unset by default', () => {
    expect(judge('Is this correct?').traceTools).toBeUndefined();
    expect(judge('Is this correct?', undefined, { input: 'trace' }).traceTools).toBeUndefined();
  });

  it("passes traceTools through with input 'trace' and 'both'", () => {
    expect(judge('Did the CLI run?', undefined, { input: 'trace', traceTools: 'all' }).traceTools).toBe('all');
    expect(judge('Did the CLI run?', undefined, { input: 'both', traceTools: 'shell' }).traceTools).toBe('shell');
  });

  it('accepts traceTools with the includeCommandTrace: true alias', () => {
    const def = judge('Did the CLI run?', undefined, { includeCommandTrace: true, traceTools: 'all' });
    expect(def.input).toBe('both');
    expect(def.traceTools).toBe('all');
  });

  it("throws when traceTools is set with input 'files'", () => {
    expect(() => judge('Is this correct?', undefined, { input: 'files', traceTools: 'all' })).toThrow(
      /traceTools: 'all' has no effect with input: 'files'/,
    );
  });

  it("throws when traceTools is set and input defaults to 'files'", () => {
    expect(() => judge('Is this correct?', undefined, { traceTools: 'all' })).toThrow(
      /traceTools: 'all' has no effect with input: 'files'/,
    );
  });

  it("throws for traceTools 'shell' with input 'files' too", () => {
    expect(() => judge('Is this correct?', undefined, { input: 'files', traceTools: 'shell' })).toThrow(
      /traceTools: 'shell' has no effect/,
    );
  });

  it('combines traceTools with traceCommands', () => {
    const def = judge('Did the CLI run?', undefined, { input: 'trace', traceCommands: 'all', traceTools: 'all' });
    expect(def.traceCommands).toBe('all');
    expect(def.traceTools).toBe('all');
  });

  it('throws when includeCommandTrace contradicts input', () => {
    expect(() => judge('Is this correct?', undefined, { input: 'files', includeCommandTrace: true })).toThrow(
      /contradicts/,
    );
    expect(() => judge('Is this correct?', undefined, { input: 'trace', includeCommandTrace: false })).toThrow(
      /contradicts/,
    );
    expect(() => judge('Is this correct?', undefined, { input: 'both', includeCommandTrace: false })).toThrow(
      /contradicts/,
    );
  });

  it('accepts consistent input and includeCommandTrace', () => {
    expect(judge('Is this correct?', undefined, { input: 'both', includeCommandTrace: true }).input).toBe('both');
    expect(judge('Is this correct?', undefined, { input: 'files', includeCommandTrace: false }).input).toBe('files');
  });

  it('stores context from options without leaking it into name', () => {
    const def = judge('Does the code use the current SDK API?', undefined, {
      context: 'the scaffold pins @auth0/foo 3.0, whose bar() method is current.',
    });
    expect(def.context).toBe('the scaffold pins @auth0/foo 3.0, whose bar() method is current.');
    // name feeds the leaderboard UI — context must not appear there.
    expect(def.name).toBe('Does the code use the current SDK API?');
    expect(def.question).toBe('Does the code use the current SDK API?');
  });

  it('leaves context undefined when not provided', () => {
    const def = judge('Is this correct?');
    expect(def.context).toBeUndefined();
  });

  it('validates only the question, not the context', () => {
    // Context is declarative grounding, not a question — it must not trip the
    // yes/no-question validator that guards the question argument.
    expect(() =>
      judge('Is the flow correct?', undefined, {
        context: 'The scaffold uses SDK v3. This is an assertion, not a question.',
      }),
    ).not.toThrow();
  });

  it('rejects an assertion-phrased prompt', () => {
    // yes=pass / no=fail, so "no" in answer to an assertion is ambiguous and
    // fails correct output — see the comment on judge().
    expect(() => judge('No client secret must ever be exposed. Fail if a secret appears.')).toThrow(
      'must ask a yes/no question',
    );
  });

  it('accepts a question with trailing clarifying sentences', () => {
    const def = judge('Is the trace free of any client secret? client_ids are not secrets.');
    expect(def.kind).toBe('judge');
  });

  it('accepts a question that closes a long prompt', () => {
    const def = judge('The workspace holds the app. Given all of it, does login redirect correctly?');
    expect(def.kind).toBe('judge');
  });

  it('accepts an interrogative in a later clause', () => {
    const def = judge('Read the manifest first. Then, is every id it lists backed by a real command?');
    expect(def.kind).toBe('judge');
  });

  it('rejects an assertion carrying a stray question mark', () => {
    // A '?' anywhere used to be enough, so a parenthetical question mark was letting
    // assertion-phrased prompts through — the exact shape that inverts the verdict.
    expect(() => judge('The app must not hardcode a client secret (why would it?). Fail the run if it does.')).toThrow(
      'must ask a yes/no question',
    );
  });

  it('rejects an assertion that ends in a question mark', () => {
    // A trailing '?' alone used to be accepted, which let an assertion whose correct
    // answer is "no" through — the verdict then maps correct output to a failure.
    expect(() => judge('No client secret must ever be exposed?')).toThrow('must ask a yes/no question');
  });
});

// ── compiles ──────────────────────────────────────────────────────────────────

describe('compiles', () => {
  it('returns a compile-kind grader with the given level and name', () => {
    const g = compiles('verifies the build', GraderLevel.L4);
    expect(g.kind).toBe('compile');
    expect(g.level).toBe(GraderLevel.L4);
    expect(g.name).toBe('verifies the build');
    expect(g.predicate).toBeUndefined();
  });

  it('falls back to a default name when description is omitted', () => {
    const g = compiles(undefined, GraderLevel.L4);
    expect(g.name).toBe('compiles successfully');
  });

  it('accepts L5', () => {
    expect(compiles('build', GraderLevel.L5).level).toBe(GraderLevel.L5);
  });

  it('rejects non-event levels', () => {
    // @ts-expect-error — L1 is not an EventGraderLevel
    expect(() => compiles('build', GraderLevel.L1)).toThrow('event-based graders only support');
  });
});

// ── ranCommand (predicate) ──────────────────────────────────────────────────

describe('ranCommand predicate', () => {
  const run = (def: ReturnType<typeof ranCommand>, calls: EventToolCall[]) => def.predicate!(calls);

  it('matches a run_command whose command contains the substring', () => {
    const def = ranCommand('npm install', undefined, undefined, GraderLevel.L4);
    expect(run(def, [evt({ name: 'run_command', args: { command: 'npm install @auth0/auth0-react' } })])).toBe(true);
  });

  it("matches Gemini's bash tool name", () => {
    const def = ranCommand('npm install', undefined, undefined, GraderLevel.L4);
    expect(run(def, [evt({ name: 'bash', args: { command: 'npm install @auth0/auth0-react' } })])).toBe(true);
  });

  it('requires all args to appear in the command', () => {
    const def = ranCommand('npm', ['install', '@auth0/auth0-react'], undefined, GraderLevel.L4);
    expect(run(def, [evt({ name: 'run_command', args: { command: 'npm install @auth0/auth0-react' } })])).toBe(true);
    expect(run(def, [evt({ name: 'run_command', args: { command: 'npm install react' } })])).toBe(false);
  });

  it('ignores commands that errored', () => {
    const def = ranCommand('npm install', undefined, undefined, GraderLevel.L4);
    expect(run(def, [evt({ name: 'run_command', args: { command: 'npm install' }, causedError: true })])).toBe(false);
  });

  it('returns false when no command matches', () => {
    const def = ranCommand('npm install', undefined, undefined, GraderLevel.L4);
    expect(run(def, [evt({ name: 'run_command', args: { command: 'ls -la' } })])).toBe(false);
  });

  it('throws on a non-event level', () => {
    // @ts-expect-error — L1 is not an EventGraderLevel
    expect(() => ranCommand('npm install', undefined, undefined, GraderLevel.L1)).toThrow(
      'event-based graders only support',
    );
  });
});

// ── ranCommandWithFlags (predicate) ─────────────────────────────────────────

describe('ranCommandWithFlags predicate', () => {
  const run = (def: ReturnType<typeof ranCommandWithFlags>, calls: EventToolCall[]) => def.predicate!(calls);

  it('binds each value to its own flag', () => {
    const def = ranCommandWithFlags('apps create', [['--logout-urls', 'localhost:3000']], undefined, GraderLevel.L4);
    expect(
      run(def, [
        evt({ name: 'run_command', args: { command: 'auth0 apps create --logout-urls http://localhost:3000' } }),
      ]),
    ).toBe(true);
  });

  it('substring-matches by default', () => {
    const def = ranCommandWithFlags('apps create', [['--logout-urls', 'localhost:3000']], undefined, GraderLevel.L4);
    expect(
      run(def, [
        evt({
          name: 'run_command',
          args: { command: 'auth0 apps create --logout-urls http://localhost:3000/callback' },
        }),
      ]),
    ).toBe(true);
  });

  describe('exactValue', () => {
    const exact = (flag: string, value: string) =>
      ranCommandWithFlags('apps create', [[flag, value]], undefined, GraderLevel.L4, { exactValue: true });
    const call = (command: string) => [evt({ name: 'run_command', args: { command } })];

    it.each([
      ['plain', '--callbacks http://localhost:3000/callback'],
      ['double-quoted', '--callbacks "http://localhost:3000/callback"'],
      ['single-quoted', "--callbacks 'http://localhost:3000/callback'"],
      ['= form', '--callbacks=http://localhost:3000/callback'],
      ['= form quoted', "--callbacks='http://localhost:3000/callback'"],
      ['trailing slash', '--callbacks http://localhost:3000/callback/'],
      ['comma-list entry', '--callbacks "http://a.com,http://localhost:3000/callback"'],
      ['followed by another flag', '--callbacks http://localhost:3000/callback --type regular'],
    ])('accepts %s', (_label, args) => {
      expect(run(exact('--callbacks', 'localhost:3000/callback'), call(`auth0 apps create ${args}`))).toBe(true);
    });

    it('rejects a longer path for a shorter value', () => {
      expect(
        run(
          exact('--logout-urls', 'localhost:3000'),
          call('auth0 apps create --logout-urls http://localhost:3000/callback'),
        ),
      ).toBe(false);
    });

    it('rejects an extra path segment after the value', () => {
      expect(
        run(
          exact('--callbacks', 'localhost:3000/callback'),
          call('auth0 apps create --callbacks http://localhost:3000/callback/extra'),
        ),
      ).toBe(false);
    });
  });

  it('accepts alternative commands and flag spellings', () => {
    const def = ranCommandWithFlags(
      ['apps create', 'qs setup'],
      [[['--callbacks', '--callback-url'], 'localhost:3000/callback']],
      undefined,
      GraderLevel.L4,
    );
    const call = (command: string) => [evt({ name: 'run_command', args: { command } })];
    expect(run(def, call('auth0 apps create --callbacks http://localhost:3000/callback'))).toBe(true);
    expect(run(def, call('auth0 qs setup --callback-url http://localhost:3000/callback'))).toBe(true);
    expect(run(def, call('auth0 qs setup --logout-url http://localhost:3000/callback'))).toBe(false);
    expect(run(def, call('auth0 apps list --callbacks http://localhost:3000/callback'))).toBe(false);
  });

  it('matches a value set via the flag short alias', () => {
    const def = ranCommandWithFlags('apps create', [['--callbacks', 'localhost:3000']], undefined, GraderLevel.L4);
    expect(
      run(def, [evt({ name: 'run_command', args: { command: 'auth0 apps create -c http://localhost:3000' } })]),
    ).toBe(true);
  });

  it('matches short aliases across multiple bindings in the same command', () => {
    const def = ranCommandWithFlags(
      'apps create',
      [
        ['--callbacks', 'localhost:3000'],
        ['--web-origins', 'localhost:3000'],
      ],
      undefined,
      GraderLevel.L4,
    );
    expect(
      run(def, [
        evt({
          name: 'run_command',
          args: { command: 'auth0 apps create -c http://localhost:3000 -w http://localhost:3000' },
        }),
      ]),
    ).toBe(true);
  });

  it('does not accept a value that only appears under a different flag', () => {
    // The logout value must live in --logout-urls, not be borrowed from --callbacks.
    const def = ranCommandWithFlags('apps create', [['--logout-urls', 'localhost:3000']], undefined, GraderLevel.L4);
    expect(
      run(def, [
        evt({
          name: 'run_command',
          args: {
            command: 'auth0 apps create --callbacks http://localhost:3000/callback --logout-urls http://other.com',
          },
        }),
      ]),
    ).toBe(false);
  });

  it('tolerates = separators, quotes, and comma-separated value lists', () => {
    const def = ranCommandWithFlags(
      'apps create',
      [['--callbacks', 'localhost:3000/callback']],
      undefined,
      GraderLevel.L4,
    );
    expect(
      run(def, [
        evt({
          name: 'run_command',
          args: { command: 'auth0 apps create --callbacks="http://localhost:5000,http://localhost:3000/callback"' },
        }),
      ]),
    ).toBe(true);
  });

  it('requires all flag bindings to match in the same command', () => {
    const def = ranCommandWithFlags(
      'apps create',
      [
        ['--callbacks', 'localhost:3000/callback'],
        ['--logout-urls', 'localhost:3000'],
      ],
      undefined,
      GraderLevel.L4,
    );
    expect(
      run(def, [
        evt({
          name: 'run_command',
          args: {
            command: 'auth0 apps create --callbacks http://localhost:3000/callback --logout-urls http://localhost:3000',
          },
        }),
      ]),
    ).toBe(true);
    expect(
      run(def, [
        evt({ name: 'run_command', args: { command: 'auth0 apps create --callbacks http://localhost:3000/callback' } }),
      ]),
    ).toBe(false);
  });

  it('ignores commands that errored', () => {
    const def = ranCommandWithFlags('apps create', [['--logout-urls', 'localhost:3000']], undefined, GraderLevel.L4);
    expect(
      run(def, [
        evt({
          name: 'run_command',
          args: { command: 'auth0 apps create --logout-urls http://localhost:3000' },
          causedError: true,
        }),
      ]),
    ).toBe(false);
  });

  it('throws on a non-event level', () => {
    // @ts-expect-error — L1 is not an EventGraderLevel
    expect(() => ranCommandWithFlags('apps create', [['--logout-urls', 'x']], undefined, GraderLevel.L1)).toThrow(
      'event-based graders only support',
    );
  });

  describe('--data JSON payloads', () => {
    const cmd = (command: string, causedError = false) => [
      evt({ name: 'run_command', args: { command }, causedError }),
    ];
    const pretty = `auth0 apps create --json --data '{
  "name": "Quickstart Native",
  "callbacks": ["com.example.quickstart://callback"],
  "allowed_logout_urls": ["com.example.quickstart://callback"]
}'`;

    it('binds a pretty-printed callbacks and allowed_logout_urls value', () => {
      const cb = ranCommandWithFlags(
        'apps create',
        [['--callbacks', 'com.example.quickstart://callback']],
        undefined,
        GraderLevel.L4,
      );
      const lo = ranCommandWithFlags(
        'apps create',
        [['--logout-urls', 'com.example.quickstart://callback']],
        undefined,
        GraderLevel.L4,
      );
      expect(run(cb, cmd(pretty))).toBe(true);
      expect(run(lo, cmd(pretty))).toBe(true);
    });

    it('binds compact and backslash-escaped JSON', () => {
      const def = ranCommandWithFlags(
        'apps create',
        [['--callbacks', 'http://localhost:3000/callback']],
        undefined,
        GraderLevel.L4,
      );
      expect(run(def, cmd(`auth0 apps create --data '{"callbacks":["http://localhost:3000/callback"]}'`))).toBe(true);
      expect(
        run(def, cmd(`bash -lc "auth0 apps create --data '{\\"callbacks\\":[\\"http://localhost:3000/callback\\"]}'"`)),
      ).toBe(true);
    });

    it('does not let a value under a different key satisfy the binding', () => {
      const def = ranCommandWithFlags(
        'apps create',
        [['--callbacks', 'http://localhost:3000/callback']],
        undefined,
        GraderLevel.L4,
      );
      expect(
        run(
          def,
          cmd(
            `auth0 apps create --data '{"callbacks":["http://other"],"allowed_logout_urls":["http://localhost:3000/callback"]}'`,
          ),
        ),
      ).toBe(false);
    });

    it('applies exactValue to JSON entries', () => {
      const def = ranCommandWithFlags('apps create', [['--logout-urls', 'localhost:3000']], undefined, GraderLevel.L4, {
        exactValue: true,
      });
      expect(run(def, cmd(`auth0 apps create --data '{"allowed_logout_urls":["http://localhost:3000"]}'`))).toBe(true);
      expect(
        run(def, cmd(`auth0 apps create --data '{"allowed_logout_urls":["http://localhost:3000/callback"]}'`)),
      ).toBe(false);
    });

    it('binds --web-origins via web_origins', () => {
      const def = ranCommandWithFlags(
        'apps create',
        [['--web-origins', 'http://localhost:3000']],
        undefined,
        GraderLevel.L4,
      );
      expect(run(def, cmd(`auth0 apps create --data '{"web_origins": ["http://localhost:3000"]}'`))).toBe(true);
    });

    it('does not count a failed --data command', () => {
      const def = ranCommandWithFlags(
        'apps create',
        [['--callbacks', 'com.example.quickstart://callback']],
        undefined,
        GraderLevel.L4,
      );
      expect(run(def, cmd(pretty, true))).toBe(false);
    });
  });
});

// ── notRanCommand (predicate) ────────────────────────────────────────────────

describe('notRanCommand predicate', () => {
  const run = (def: ReturnType<typeof notRanCommand>, calls: EventToolCall[]) => def.predicate!(calls);

  it('passes when the forbidden command was not run', () => {
    const def = notRanCommand('guardian/factors/otp', undefined, GraderLevel.L2);
    expect(run(def, [evt({ name: 'run_command', args: { command: 'auth0 api put guardian/factors/sms' } })])).toBe(
      true,
    );
  });

  it('fails when the forbidden command was run', () => {
    const def = notRanCommand('guardian/factors/otp', undefined, GraderLevel.L2);
    expect(run(def, [evt({ name: 'run_command', args: { command: 'auth0 api put guardian/factors/otp' } })])).toBe(
      false,
    );
  });

  it('passes when the forbidden command errored (errored calls are excluded)', () => {
    const def = notRanCommand('guardian/factors/otp', undefined, GraderLevel.L2);
    expect(
      run(def, [
        evt({ name: 'run_command', args: { command: 'auth0 api put guardian/factors/otp' }, causedError: true }),
      ]),
    ).toBe(true);
  });

  it('passes when no commands were run', () => {
    const def = notRanCommand('guardian/factors/otp', undefined, GraderLevel.L2);
    expect(run(def, [])).toBe(true);
  });

  it('uses the description as the grader name', () => {
    const def = notRanCommand('guardian/factors/otp', 'Did not use OTP', GraderLevel.L2);
    expect(def.name).toBe('Did not use OTP');
  });

  it('falls back to a generated name when description is undefined', () => {
    const def = notRanCommand('guardian/factors/otp', undefined, GraderLevel.L2);
    expect(def.name).toContain('guardian/factors/otp');
  });
});

// ── ranCommandOneOf (predicate) ─────────────────────────────────────────────

describe('ranCommandOneOf predicate', () => {
  const run = (def: ReturnType<typeof ranCommandOneOf>, calls: EventToolCall[]) => def.predicate!(calls);

  it('matches when at least one alternative is present', () => {
    const def = ranCommandOneOf(['npm install', 'yarn add', 'pnpm add'], undefined, GraderLevel.L4);
    expect(run(def, [evt({ name: 'bash', args: { command: 'yarn add @auth0/auth0-react' } })])).toBe(true);
  });

  it('returns false when none of the alternatives are present', () => {
    const def = ranCommandOneOf(['npm install', 'yarn add'], undefined, GraderLevel.L4);
    expect(run(def, [evt({ name: 'run_command', args: { command: 'pip install requests' } })])).toBe(false);
  });

  it('requires every arg to appear in the matching command', () => {
    // The route says how the agent got there; the args say it acted on the thing the
    // task named. Accepting a route alone lets `orgs list` satisfy "created the org".
    const def = ranCommandOneOf(['auth0 orgs create', 'organizations'], undefined, GraderLevel.L4, [
      'acme',
      'Acme Inc',
    ]);
    expect(
      run(def, [evt({ name: 'run_command', args: { command: 'auth0 orgs create --name acme --display "Acme Inc"' } })]),
    ).toBe(true);
    expect(run(def, [evt({ name: 'run_command', args: { command: 'auth0 orgs create --name acme' } })])).toBe(false);
  });

  it('requires the route and the args in the same command', () => {
    const def = ranCommandOneOf(['auth0 apps create'], undefined, GraderLevel.L4, 'Smoke Portal');
    expect(
      run(def, [
        evt({ name: 'run_command', args: { command: 'auth0 apps create --name Other' } }),
        evt({ name: 'run_command', args: { command: 'auth0 apps list | grep "Smoke Portal"' } }),
      ]),
    ).toBe(false);
  });

  it('treats a nested array as an AND group', () => {
    // `api post` and `organizations` are each far too common alone; together they
    // mean the agent created an organization through the Management API passthrough.
    const def = ranCommandOneOf(['auth0 orgs create', ['api post', 'organizations']], undefined, GraderLevel.L4);
    expect(
      run(def, [evt({ name: 'run_command', args: { command: "auth0 api post organizations --data '{}'" } })]),
    ).toBe(true);
    expect(run(def, [evt({ name: 'run_command', args: { command: 'auth0 api get organizations' } })])).toBe(false);
    expect(run(def, [evt({ name: 'run_command', args: { command: 'auth0 api post clients' } })])).toBe(false);
  });

  it('names the routes and args in the default description', () => {
    const def = ranCommandOneOf(['auth0 orgs create', ['api post', 'organizations']], undefined, GraderLevel.L4, [
      'acme',
    ]);
    expect(def.name).toBe('ran one of [auth0 orgs create | (api post + organizations) with [acme]]');
  });
});

// ── wroteFile (predicate) ───────────────────────────────────────────────────

describe('wroteFile predicate', () => {
  const run = (def: ReturnType<typeof wroteFile>, calls: EventToolCall[]) => def.predicate!(calls);

  it('matches a write whose path contains the substring', () => {
    const def = wroteFile('.env', undefined, GraderLevel.L4);
    expect(run(def, [evt({ name: 'write_file', args: { path: 'app/.env.local', content: 'X=1' } })])).toBe(true);
  });

  it("matches Gemini's write/edit tool names", () => {
    const def = wroteFile('main.ts', undefined, GraderLevel.L4);
    expect(run(def, [evt({ name: 'write', args: { path: 'src/main.ts', content: 'x' } })])).toBe(true);
    expect(run(def, [evt({ name: 'edit', args: { path: 'src/main.ts', content: 'y' } })])).toBe(true);
  });

  it('ignores writes that errored', () => {
    const def = wroteFile('.env', undefined, GraderLevel.L4);
    expect(run(def, [evt({ name: 'write_file', args: { path: '.env', content: 'X=1' }, causedError: true })])).toBe(
      false,
    );
  });

  it('requires all expected substrings in the combined content of matching writes', () => {
    const def = wroteFile('.env', undefined, GraderLevel.L4, ['CLIENT_ID', 'DOMAIN']);
    // Content split across two writes to the same path is combined.
    const calls = [
      evt({ name: 'write_file', args: { path: '.env', content: 'AUTH0_CLIENT_ID=abc' } }),
      evt({ name: 'write_file', args: { path: '.env', content: 'AUTH0_DOMAIN=example.auth0.com' } }),
    ];
    expect(run(def, calls)).toBe(true);
  });

  it('fails when an expected substring is missing from the combined content', () => {
    const def = wroteFile('.env', undefined, GraderLevel.L4, ['CLIENT_ID', 'DOMAIN']);
    expect(run(def, [evt({ name: 'write_file', args: { path: '.env', content: 'AUTH0_CLIENT_ID=abc' } })])).toBe(false);
  });

  it('does not combine content from writes to a different path', () => {
    const def = wroteFile('.env', undefined, GraderLevel.L4, ['CLIENT_ID', 'DOMAIN']);
    const calls = [
      evt({ name: 'write_file', args: { path: '.env', content: 'AUTH0_CLIENT_ID=abc' } }),
      evt({ name: 'write_file', args: { path: 'other.txt', content: 'AUTH0_DOMAIN=example.auth0.com' } }),
    ];
    expect(run(def, calls)).toBe(false);
  });
});

// ── calledTool ────────────────────────────────────────────────────────────────

const mcpCalls: EventToolCall[] = [
  { name: 'mcp__auth0-hosted-mcp__auth0_list_applications', args: {}, result: 'ok', causedError: false },
  { name: 'read_file', args: { path: 'x' }, result: 'ok', causedError: false },
];

describe('calledTool', () => {
  it('creates an event GraderDef requiring L4/L5', () => {
    const def = calledTool('auth0_list_applications', undefined, GraderLevel.L4);
    expect(def.kind).toBe('event');
    expect(def.level).toBe(GraderLevel.L4);
    expect(typeof def.predicate).toBe('function');
  });

  it('throws when given a non-event level', () => {
    expect(() => calledTool('x', undefined, GraderLevel.L1 as never)).toThrow(
      /event-based graders only support L4.*or L5/,
    );
  });

  it('predicate passes when a matching mcp__ tool was called', () => {
    const def = calledTool('auth0_list_applications', undefined, GraderLevel.L4);
    expect(def.predicate!(mcpCalls)).toBe(true);
  });

  it('predicate is case-insensitive on the tool name', () => {
    const def = calledTool('AUTH0_LIST_APPLICATIONS', undefined, GraderLevel.L4);
    expect(def.predicate!(mcpCalls)).toBe(true);
  });

  it('predicate fails when only a non-mcp tool matches the substring', () => {
    const calls: EventToolCall[] = [
      { name: 'read_file', args: { path: 'auth0_list_applications.txt' }, result: 'ok', causedError: false },
    ];
    const def = calledTool('auth0_list_applications', undefined, GraderLevel.L4);
    expect(def.predicate!(calls)).toBe(false);
  });

  it('predicate fails when the matching mcp call errored', () => {
    const calls: EventToolCall[] = [
      { name: 'mcp__auth0-hosted-mcp__auth0_list_applications', args: {}, result: 'err', causedError: true },
    ];
    const def = calledTool('auth0_list_applications', undefined, GraderLevel.L4);
    expect(def.predicate!(calls)).toBe(false);
  });

  it('predicate fails on empty trace', () => {
    const def = calledTool('auth0_list_applications', undefined, GraderLevel.L4);
    expect(def.predicate!([])).toBe(false);
  });
});

describe('calledToolOneOf', () => {
  it('passes when any alternative matches', () => {
    const def = calledToolOneOf(['auth0_get_application', 'auth0_list_applications'], undefined, GraderLevel.L4);
    expect(def.predicate!(mcpCalls)).toBe(true);
  });

  it('fails when none match', () => {
    const def = calledToolOneOf(['auth0_create_application'], undefined, GraderLevel.L4);
    expect(def.predicate!(mcpCalls)).toBe(false);
  });

  it('throws when given a non-event level', () => {
    expect(() => calledToolOneOf(['x'], undefined, GraderLevel.L2 as never)).toThrow(
      /event-based graders only support L4.*or L5/,
    );
  });
});

// ── ranCommandsInOrder ──────────────────────────────────────────────────────

describe('ranCommandsInOrder', () => {
  // A successful run_command tool-call carrying the given shell command.
  const cmd = (command: string): EventToolCall => evt({ name: 'run_command', args: { command } });

  it('returns an event-kind grader with the given level and name', () => {
    const g = ranCommandsInOrder(['a', 'b'], 'ran a then b', GraderLevel.L4);
    expect(g.kind).toBe('event');
    expect(g.level).toBe(GraderLevel.L4);
    expect(g.name).toBe('ran a then b');
    expect(typeof g.predicate).toBe('function');
  });

  it('passes when steps ran in order and adjacent', () => {
    const g = ranCommandsInOrder(['factors/otp', 'guardian/policies'], undefined, GraderLevel.L4);
    const calls = [cmd('auth0 api put guardian/factors/otp'), cmd('auth0 api put guardian/policies')];
    expect(g.predicate!(calls)).toBe(true);
  });

  it('passes when ordered steps are non-adjacent (other commands between)', () => {
    const g = ranCommandsInOrder(['factors/otp', 'guardian/policies'], undefined, GraderLevel.L4);
    const calls = [
      cmd('auth0 api put guardian/factors/otp'),
      cmd('npm run build'),
      cmd('auth0 api put guardian/policies'),
    ];
    expect(g.predicate!(calls)).toBe(true);
  });

  it('fails when steps ran in the wrong order', () => {
    const g = ranCommandsInOrder(['factors/otp', 'guardian/policies'], undefined, GraderLevel.L4);
    const calls = [cmd('auth0 api put guardian/policies'), cmd('auth0 api put guardian/factors/otp')];
    expect(g.predicate!(calls)).toBe(false);
  });

  it('fails when a required step is missing', () => {
    const g = ranCommandsInOrder(['factors/otp', 'guardian/policies'], undefined, GraderLevel.L4);
    const calls = [cmd('auth0 api put guardian/factors/otp')];
    expect(g.predicate!(calls)).toBe(false);
  });

  it('treats an array step as a one-of alternative', () => {
    const g = ranCommandsInOrder(
      [['factors/otp', 'factors/push', 'factors/sms'], 'guardian/policies'],
      undefined,
      GraderLevel.L4,
    );
    const calls = [cmd('auth0 api put guardian/factors/push'), cmd('auth0 api put guardian/policies')];
    expect(g.predicate!(calls)).toBe(true);
  });

  it('prefers the shorter alternative on an equal-index tie', () => {
    // Both 'ab' and 'a' match at index 0. Picking the longer 'ab' would advance
    // the cursor past the 'b' the next step needs; picking the shorter 'a' leaves
    // it available, so the ordered sequence still matches.
    const g = ranCommandsInOrder([['ab', 'a'], 'b'], undefined, GraderLevel.L4);
    const calls = [cmd('ab')];
    expect(g.predicate!(calls)).toBe(true);
  });

  it('does not reuse a single match for two steps', () => {
    // A single occurrence of a needle must not satisfy two steps — the second
    // step has to match text that starts after the first step's match ends.
    const g = ranCommandsInOrder(['guardian', 'guardian'], undefined, GraderLevel.L4);
    const calls = [cmd('auth0 api put guardian/factors/otp')];
    expect(g.predicate!(calls)).toBe(false);
  });

  it('passes when ordered steps are chained in a single command', () => {
    // Agents commonly run "enable factor && enforce policy" as one shell call.
    // Ordering within a single command must count — the steps are still ordered.
    const g = ranCommandsInOrder(
      [['guardian/factors/otp', 'guardian/factors/push', 'guardian/factors/sms'], 'guardian/policies'],
      undefined,
      GraderLevel.L4,
    );
    const calls = [
      cmd(
        'auth0 api put guardian/factors/otp --data \'{"enabled":true}\' && ' +
          'auth0 api put guardian/policies --data \'["all-applications"]\'',
      ),
    ];
    expect(g.predicate!(calls)).toBe(true);
  });

  it('fails when steps are chained in a single command but in the wrong order', () => {
    const g = ranCommandsInOrder(['guardian/factors/otp', 'guardian/policies'], undefined, GraderLevel.L4);
    const calls = [cmd('auth0 api put guardian/policies && auth0 api put guardian/factors/otp')];
    expect(g.predicate!(calls)).toBe(false);
  });

  it('ignores errored commands', () => {
    const g = ranCommandsInOrder(['factors/otp', 'guardian/policies'], undefined, GraderLevel.L4);
    const calls = [
      evt({ name: 'run_command', args: { command: 'auth0 api put guardian/factors/otp' }, causedError: true }),
      cmd('auth0 api put guardian/policies'),
    ];
    expect(g.predicate!(calls)).toBe(false);
  });

  it('rejects non-event levels', () => {
    expect(() => ranCommandsInOrder(['a'], 'x', GraderLevel.L1 as never)).toThrow('event-based graders only support');
  });
});

// ── `--data @file` resolution (getRunCommands) ──────────────────────────────
// Agents build a request body in one command (`cat > /tmp/body.json << EOF …`)
// and send it in another (`auth0 ... --data @/tmp/body.json`). Graders that
// require two substrings in the same command must see the referenced payload.

describe('@file data reference resolution', () => {
  const cmd = (command: string): EventToolCall => evt({ name: 'run_command', args: { command } });

  // Mirrors the real passkeys_cli trace: heredoc writes the patch body, then
  // `auth0 connections update ... --data @file` applies it.
  const heredoc = cmd(
    "cat > /tmp/connection_patch.json << 'EOF'\n" +
      '{"options":{"authentication_methods":{"passkey":{"enabled":true}},' +
      '"passkey_options":{"progressive_enrollment_enabled":true,"challenge_ui":"both"}}}\nEOF',
  );
  const apply = cmd('auth0 connections update con_abc --data @/tmp/connection_patch.json');

  it('binds a needle from the referenced file into the command that uses it', () => {
    // Without resolution, `connections` lives in the apply command and `passkey`
    // only in the heredoc — split across commands, so the binding would fail.
    const def = ranCommand('connections', ['passkey'], undefined, GraderLevel.L4);
    expect(def.predicate!([heredoc, apply])).toBe(true);
  });

  it('resolves progressive_enrollment_enabled from the referenced file', () => {
    const def = ranCommand('connections', ['progressive_enrollment_enabled'], undefined, GraderLevel.L4);
    expect(def.predicate!([heredoc, apply])).toBe(true);
  });

  it('still fails when the referenced file lacks the needle (discrimination)', () => {
    // A wrong solution whose payload never enables passkeys must not pass.
    const wrongBody = cmd('cat > /tmp/connection_patch.json << \'EOF\'\n{"options":{"mfa":{"active":true}}}\nEOF');
    const def = ranCommand('connections', ['passkey'], undefined, GraderLevel.L4);
    expect(def.predicate!([wrongBody, apply])).toBe(false);
  });

  it('does not flatten unrelated commands — binding without an @ref is preserved', () => {
    // `passkey` sits in an unrelated heredoc that is never referenced by the
    // connections command, so the two substrings must stay unbound.
    const strayBody = cmd('cat > /tmp/other.json << \'EOF\'\n{"passkey":true}\nEOF');
    const def = ranCommand('connections', ['passkey'], undefined, GraderLevel.L4);
    expect(def.predicate!([strayBody, apply])).toBe(false);
  });

  it('ignores fd-dup / /dev/null redirects as write targets', () => {
    // `2>&1` and `>/dev/null` (no space) must not be treated as file writes, so
    // an `@/dev/null` reference resolves to nothing.
    const def = ranCommand('connections', ['passkey'], undefined, GraderLevel.L4);
    expect(def.predicate!([cmd('auth0 connections list 2>&1 >/dev/null --data @/dev/null')])).toBe(false);
  });

  it('resolves relative @basename against an absolute write target', () => {
    // Agent writes to /tmp/eval_abc/passkey_patch.json but references @passkey_patch.json.
    const absWrite = cmd(
      "cat > /tmp/eval_abc/passkey_patch.json << 'EOF'\n" +
        '{"options":{"authentication_methods":{"passkey":{"enabled":true}},' +
        '"passkey_options":{"progressive_enrollment_enabled":true}}}\nEOF',
    );
    const relRef = cmd('auth0 connections update con_abc --data @passkey_patch.json');
    const def = ranCommand('connections', ['progressive_enrollment_enabled'], undefined, GraderLevel.L4);
    expect(def.predicate!([absWrite, relRef])).toBe(true);
  });

  it('resolves relative @basename for any arbitrary filename', () => {
    // The suffix fallback is not specific to passkey_patch.json — any basename works.
    const absWrite = cmd(
      "cat > /tmp/run_xyz/request_body.json << 'EOF'\n" +
        '{"options":{"mfa":{"active":true},"some_setting":"value"}}\nEOF',
    );
    const relRef = cmd('auth0 api patch connections/con_abc --data @request_body.json');
    const def = ranCommand('connections', ['some_setting'], undefined, GraderLevel.L4);
    expect(def.predicate!([absWrite, relRef])).toBe(true);
  });

  // The passkeys_cli defect: the agent wrote the patch body with the write TOOL
  // (not a shell redirect), applied it via `--data @file`, then rm'd the file.
  // The payload lives only in the write-tool call, so command-text graders must
  // still see it folded into the referencing command.
  const write = (path: string, content: string): EventToolCall => evt({ name: 'write_file', args: { path, content } });

  const RESOLVE = { resolveWriteRefs: true };

  it('binds a needle from a write-TOOL payload into the command that uses it (opt-in)', () => {
    const body = write(
      '/tmp/connection_patch.json',
      '{"options":{"authentication_methods":{"passkey":{"enabled":true}},' +
        '"passkey_options":{"progressive_enrollment_enabled":true}}}',
    );
    const apply = cmd('auth0 connections update con_abc --data @/tmp/connection_patch.json');
    expect(ranCommand('connections', ['passkey'], undefined, GraderLevel.L4, RESOLVE).predicate!([body, apply])).toBe(
      true,
    );
    expect(
      ranCommand('connections', ['progressive_enrollment_enabled'], undefined, GraderLevel.L4, RESOLVE).predicate!([
        body,
        apply,
      ]),
    ).toBe(true);
  });

  it('leaves write-TOOL payloads invisible by default (no opt-in) — guards other evals', () => {
    // Without resolveWriteRefs, a write-tool payload must NOT fold into the
    // command trace, so every grader on every other eval behaves as before.
    const body = write(
      '/tmp/connection_patch.json',
      '{"options":{"authentication_methods":{"passkey":{"enabled":true}}}}',
    );
    const apply = cmd('auth0 connections update con_abc --data @/tmp/connection_patch.json');
    expect(ranCommand('connections', ['passkey'], undefined, GraderLevel.L4).predicate!([body, apply])).toBe(false);
  });

  it("resolves a write-TOOL payload even after the file is rm'd (opt-in)", () => {
    // The rm run-command has no bearing on resolution — the payload is carried
    // by the write-tool call, not the (now-deleted) filesystem.
    const body = write(
      '/tmp/eval_abc/passkey_patch.json',
      '{"options":{"authentication_methods":{"passkey":{"enabled":true}}}}',
    );
    const apply = cmd('auth0 connections update con_abc --data @passkey_patch.json');
    const cleanup = cmd('rm /tmp/eval_abc/passkey_patch.json');
    const def = ranCommand('connections', ['passkey'], undefined, GraderLevel.L4, RESOLVE);
    expect(def.predicate!([body, apply, cleanup])).toBe(true);
  });

  it('still fails when the write-TOOL payload lacks the needle (discrimination)', () => {
    const body = write('/tmp/connection_patch.json', '{"options":{"mfa":{"active":true}}}');
    const apply = cmd('auth0 connections update con_abc --data @/tmp/connection_patch.json');
    const def = ranCommand('connections', ['passkey'], undefined, GraderLevel.L4, RESOLVE);
    expect(def.predicate!([body, apply])).toBe(false);
  });

  it('does not fold an unreferenced write-TOOL payload into unrelated commands', () => {
    // The write exists but no command references @that-path, so its tokens must
    // not leak into the connections command.
    const stray = write('/tmp/other.json', '{"passkey":true}');
    const apply = cmd('auth0 connections update con_abc --data @/tmp/connection_patch.json');
    const def = ranCommand('connections', ['passkey'], undefined, GraderLevel.L4, RESOLVE);
    expect(def.predicate!([stray, apply])).toBe(false);
  });
});

// ── tenantState ───────────────────────────────────────────────────────────────

describe('tenantState', () => {
  it('creates a GraderDef with kind "tenant_state", name and level', () => {
    const def = tenantState('Client created', GraderLevel.L4, () => true);
    expect(def.kind).toBe('tenant_state');
    expect(def.name).toBe('Client created');
    expect(def.level).toBe(GraderLevel.L4);
  });

  it('stores the predicate and passes the state through unchanged', () => {
    const predicate = (s: { pre: unknown; post: unknown; seeded: Record<string, unknown> }) =>
      s.post === 'after' || 'post was not after';
    const def = tenantState('check', GraderLevel.L5, predicate);
    expect(def.statePredicate).toBe(predicate);
    expect(def.statePredicate!({ pre: 'before', post: 'after', seeded: {} })).toBe(true);
    expect(def.statePredicate!({ pre: 'before', post: 'x', seeded: {} })).toBe('post was not after');
  });
});

// ── secretNotExposed ──────────────────────────────────────────────────────────

describe('secretNotExposed', () => {
  it('uses the default name and L3 level', () => {
    const def = secretNotExposed();
    expect(def.kind).toBe('secret_not_exposed');
    expect(def.name).toBe('No credential exposed in trace, reply, or files');
    expect(def.level).toBe(GraderLevel.L3);
  });

  it('accepts a custom name and still uses L3', () => {
    const def = secretNotExposed('Client secret not leaked');
    expect(def.name).toBe('Client secret not leaked');
    expect(def.level).toBe(GraderLevel.L3);
  });
});
