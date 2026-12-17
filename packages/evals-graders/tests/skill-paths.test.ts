import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getSkillReads, normalise, parseSkillPath } from '../src/skill-paths.js';
import type { EventToolCall } from '../src/types.js';

const call = (name: string, args: Record<string, unknown>, causedError = false): EventToolCall => ({
  name,
  args,
  result: '',
  causedError,
});
const read = (path: string, causedError = false) => call('read_file', { path }, causedError);
const cmd = (command: string, causedError = false) => call('run_command', { command }, causedError);
const flat = (calls: EventToolCall[]) => getSkillReads(calls).map((r) => [r.skill, ...r.rel].join('/'));

type FixtureCall = Pick<EventToolCall, 'name' | 'args' | 'causedError'>;
/** Fixtures keep only `name`, `args` and `causedError`; `result` is never read by the helper. */
const loadFixture = (runner: string): { toolCalls: EventToolCall[] } => {
  const raw = JSON.parse(
    readFileSync(new URL(`./fixtures/skill-traces/good/${runner}.json`, import.meta.url), 'utf8'),
  ) as { toolCalls: FixtureCall[] };
  return { toolCalls: raw.toolCalls.map((c) => ({ ...c, result: '' })) };
};

describe('normalise', () => {
  it('drops empty and dot segments, resolves .., splits on both slashes', () => {
    expect(normalise('./a//b/./c')).toEqual(['a', 'b', 'c']);
    expect(normalise('a\\b\\c')).toEqual(['a', 'b', 'c']);
    expect(normalise('a/b/../c')).toEqual(['a', 'c']);
    expect(normalise('../../a')).toEqual(['a']);
    expect(normalise('')).toEqual([]);
  });
});

describe('parseSkillPath', () => {
  const want = { skill: 'auth0', rel: ['references', 'x.md'] };

  it('compares absolute and relative paths equal', () => {
    expect(parseSkillPath('/tmp/ws/.claude/skills/auth0/references/x.md')).toEqual(want);
    expect(parseSkillPath('.codex/skills/auth0/references/x.md')).toEqual(want);
    expect(parseSkillPath('.agents/skills/auth0/references/x.md')).toEqual(want);
    expect(parseSkillPath('/tmp/ws/.github/skills/auth0/references/x.md')).toEqual(want);
  });

  it('handles ./ and ~ prefixes', () => {
    expect(parseSkillPath('./.gemini/skills/auth0/references/x.md')).toEqual(want);
    expect(parseSkillPath('~/.claude/skills/auth0/references/x.md')).toEqual(want);
  });

  it('handles Windows backslashes', () => {
    expect(parseSkillPath('C:\\ws\\.claude\\skills\\auth0\\references\\x.md')).toEqual(want);
  });

  it('normalises .. so traversal cannot reach or leave a skill', () => {
    expect(parseSkillPath('.claude/skills/auth0/../../elsewhere/x.md')).toBeNull();
    expect(parseSkillPath('.claude/skills/auth0/references/../references/x.md')).toEqual(want);
    expect(parseSkillPath('.claude/skills/b/../auth0/references/x.md')).toEqual(want);
  });

  it('uses the first install root, so nested skills/ folders do not count', () => {
    expect(parseSkillPath('.claude/skills/other/skills/auth0/references/x.md')).toEqual({
      skill: 'other',
      rel: ['skills', 'auth0', 'references', 'x.md'],
    });
  });

  it('ignores skills/ folders outside an install root', () => {
    expect(parseSkillPath('skills/auth0/references/x.md')).toBeNull();
    expect(parseSkillPath('nope/skills/auth0/SKILL.md')).toBeNull();
    expect(parseSkillPath('/app/src/skills/auth0/SKILL.md')).toBeNull();
    expect(parseSkillPath('.claude/other/skills/auth0/SKILL.md')).toBeNull();
  });

  it('returns null without a skills/<name> segment', () => {
    expect(parseSkillPath('src/app/page.tsx')).toBeNull();
    expect(parseSkillPath('')).toBeNull();
    expect(parseSkillPath('myskills/auth0/SKILL.md')).toBeNull();
    expect(parseSkillPath('skills-extra/auth0/SKILL.md')).toBeNull();
  });

  it('returns null for a trailing skills/ and a bare skill folder has no rel', () => {
    expect(parseSkillPath('.claude/skills/')).toBeNull();
    expect(parseSkillPath('.claude/skills')).toBeNull();
    expect(parseSkillPath('.claude/skills/auth0')).toEqual({ skill: 'auth0', rel: [] });
  });

  it('keeps whole segments only', () => {
    expect(parseSkillPath('.claude/skills/auth0-evil/SKILL.md')).toEqual({ skill: 'auth0-evil', rel: ['SKILL.md'] });
  });

  it('handles unicode', () => {
    expect(parseSkillPath('/tmp/ünï/.claude/skills/авто/ref/日本語.md')).toEqual({
      skill: 'авто',
      rel: ['ref', '日本語.md'],
    });
  });

  it('returns null for non-string input', () => {
    expect(parseSkillPath(undefined)).toBeNull();
    expect(parseSkillPath(42)).toBeNull();
    expect(parseSkillPath({})).toBeNull();
  });

  it('runs in linear time on a 1 MB path', () => {
    const big = 'a/'.repeat(512 * 1024) + '.claude/skills/auth0/SKILL.md';
    const dots = '/.'.repeat(512 * 1024);
    const t = performance.now();
    expect(parseSkillPath(big)).toEqual({ skill: 'auth0', rel: ['SKILL.md'] });
    expect(parseSkillPath(dots)).toBeNull();
    expect(parseSkillPath('\\'.repeat(1024 * 1024))).toBeNull();
    expect(performance.now() - t).toBeLessThan(10_000);
  });
});

describe('getSkillReads', () => {
  it('reads every supported path arg key', () => {
    for (const key of ['path', 'file_path', 'filepath', 'file', 'absolute_path']) {
      const reads = getSkillReads([call('read_file', { [key]: '.claude/skills/auth0/SKILL.md' })]);
      expect(reads, key).toEqual([{ skill: 'auth0', rel: ['SKILL.md'] }]);
    }
  });

  it('ignores events that caused an error', () => {
    expect(
      getSkillReads([read('.claude/skills/auth0/SKILL.md', true), cmd('cat .codex/skills/auth0/SKILL.md', true)]),
    ).toEqual([]);
  });

  it('ignores non-read tools', () => {
    expect(
      getSkillReads([call('write_file', { path: '.claude/skills/auth0/SKILL.md' }), call('skill', { name: 'auth0' })]),
    ).toEqual([]);
  });

  it('dedupes repeated reads of one path, including relative vs absolute', () => {
    const calls = Array.from({ length: 5 }, () => read('.gemini/skills/auth0/references/a.md'));
    calls.push(read('/tmp/ws/.gemini/skills/auth0/references/a.md'));
    expect(flat(calls)).toEqual(['auth0/references/a.md']);
  });

  it('never consults result text', () => {
    const spoof: EventToolCall = {
      name: 'read_file',
      args: { path: 'src/a.ts' },
      result: 'Read .claude/skills/auth0/SKILL.md',
      causedError: false,
    };
    expect(getSkillReads([spoof])).toEqual([]);
  });

  describe('shell commands', () => {
    it('reads a Codex chain with several commands', () => {
      const c = cmd(
        `/bin/bash -lc "cat AGENTS.md; sed -n '1,160p' .codex/skills/auth0/references/tooling-cli/index.md; rg -n 'x' .codex/skills/auth0/references/framework-react/index.md"`,
      );
      expect(flat([c])).toEqual(['auth0/references/tooling-cli/index.md', 'auth0/references/framework-react/index.md']);
    });

    it('reads a plain cat', () => {
      expect(flat([cmd('cat /tmp/ws/.claude/skills/auth0/SKILL.md')])).toEqual(['auth0/SKILL.md']);
    });

    it.each([
      ['redirect', 'cat .claude/skills/auth0/SKILL.md > out.txt'],
      ['append', 'cat .claude/skills/auth0/SKILL.md >> out.txt'],
      ['echo redirect', 'echo hi > .claude/skills/auth0/notes.txt'],
      ['tee', 'cat a | tee .claude/skills/auth0/SKILL.md'],
      ['sed -i', "sed -i 's/a/b/' .claude/skills/auth0/SKILL.md"],
      ['sed -ni', "sed -ni 's/a/b/p' .claude/skills/auth0/SKILL.md"],
      ['sed -n -i', "sed -n -i 's/a/b/p' .claude/skills/auth0/SKILL.md"],
      ['sed -e then -i', "sed -e 's/a/b/' -i .claude/skills/auth0/SKILL.md"],
      ['sed -i.bak', "sed -i.bak 's/a/b/' .claude/skills/auth0/SKILL.md"],
      ['sed --in-place', "sed --in-place 's/a/b/' .claude/skills/auth0/SKILL.md"],
      ['sed --in-place=.bak', "sed --in-place=.bak 's/a/b/' .claude/skills/auth0/SKILL.md"],
      ['sed -i after -n in a wrapper', `bash -lc "sed -n -i 's/a/b/p' .codex/skills/auth0/SKILL.md"`],
      ['rm', 'rm .claude/skills/auth0/SKILL.md'],
      ['mv', 'mv .claude/skills/auth0/SKILL.md x'],
      ['cp', 'cp .claude/skills/auth0/SKILL.md x'],
      ['command substitution', 'cat $(echo .claude/skills/auth0/SKILL.md)'],
      ['backticks', 'cat `echo .claude/skills/auth0/SKILL.md`'],
      ['here-doc', 'cat <<EOF .claude/skills/auth0/SKILL.md\nx\nEOF'],
      ['write mixed in a chain', 'cat .claude/skills/auth0/a.md; echo x > y'],
    ])('is not a read when the command has a write operator: %s', (_label, command) => {
      expect(getSkillReads([cmd(command)])).toEqual([]);
    });

    it('allows sed -n and words that merely contain write names', () => {
      expect(flat([cmd("sed -n '1,5p' .claude/skills/auth0/SKILL.md")])).toEqual(['auth0/SKILL.md']);
      expect(flat([cmd('cat .claude/skills/auth0/references/format.md')])).toEqual(['auth0/references/format.md']);
    });

    it('ignores harmless redirects such as 2>/dev/null and 2>&1', () => {
      expect(flat([cmd('cat .claude/skills/auth0/SKILL.md 2>/dev/null')])).toEqual(['auth0/SKILL.md']);
      expect(flat([cmd('cat .claude/skills/auth0/SKILL.md 2>&1 | head -5')])).toEqual(['auth0/SKILL.md']);
      expect(flat([cmd('cat .claude/skills/auth0/SKILL.md &>/dev/null')])).toEqual(['auth0/SKILL.md']);
      expect(getSkillReads([cmd('cat .claude/skills/auth0/SKILL.md 2>/dev/nullx')])).toEqual([]);
      expect(getSkillReads([cmd('cat .claude/skills/auth0/SKILL.md 2>out.txt')])).toEqual([]);
    });

    it('skips commands on the right of || but keeps && and ; chains', () => {
      expect(getSkillReads([cmd('true || cat .codex/skills/auth0/SKILL.md')])).toEqual([]);
      expect(
        getSkillReads([cmd('test -f x || cat .codex/skills/auth0/SKILL.md && cat .codex/skills/auth0/a.md')]),
      ).toEqual([]);
      expect(flat([cmd('cat .codex/skills/auth0/SKILL.md || echo missing')])).toEqual(['auth0/SKILL.md']);
      expect(flat([cmd('cd ws && cat .codex/skills/auth0/SKILL.md')])).toEqual(['auth0/SKILL.md']);
      expect(flat([cmd('true || false; cat .codex/skills/auth0/SKILL.md')])).toEqual(['auth0/SKILL.md']);
      expect(getSkillReads([cmd('bash -lc "true || cat .codex/skills/auth0/SKILL.md"')])).toEqual([]);
    });

    it('matches write words only in command position', () => {
      expect(flat([cmd('cat .claude/skills/auth0/references/cp.md')])).toEqual(['auth0/references/cp.md']);
      expect(flat([cmd('cat .claude/skills/rm-tool/SKILL.md')])).toEqual(['rm-tool/SKILL.md']);
      expect(flat([cmd('cat .claude/skills/auth0/mv/tee.md')])).toEqual(['auth0/mv/tee.md']);
      expect(getSkillReads([cmd('cat .claude/skills/auth0/SKILL.md && rm x')])).toEqual([]);
      expect(getSkillReads([cmd('cat .claude/skills/auth0/SKILL.md; (cp a b)')])).toEqual([]);
      expect(getSkillReads([cmd('bash -lc "cat a; rm .codex/skills/auth0/SKILL.md"')])).toEqual([]);
    });

    it('does not split on shell syntax inside quoted arguments', () => {
      expect(flat([cmd("rg -n 'a|b' .claude/skills/auth0/SKILL.md")])).toEqual(['auth0/SKILL.md']);
      expect(flat([cmd(`rg -n "x;y&z" .claude/skills/auth0/SKILL.md`)])).toEqual(['auth0/SKILL.md']);
      expect(flat([cmd(`bash -lc "rg -n 'a|b' .codex/skills/auth0/references/x.md"`)])).toEqual([
        'auth0/references/x.md',
      ]);
    });

    it('does not credit the search pattern of grep and rg as a file', () => {
      expect(getSkillReads([cmd('grep skills/auth0/fake.md src/a.ts')])).toEqual([]);
      expect(getSkillReads([cmd("rg 'skills/auth0/fake.md' src/a.ts")])).toEqual([]);
      expect(getSkillReads([cmd('rg -e skills/auth0/fake.md src/a.ts')])).toEqual([]);
      expect(flat([cmd('grep -n -e foo .claude/skills/auth0/SKILL.md')])).toEqual(['auth0/SKILL.md']);
      expect(flat([cmd('rg -A 3 foo .claude/skills/auth0/SKILL.md')])).toEqual(['auth0/SKILL.md']);
      expect(flat([cmd('grep foo .claude/skills/auth0/a.md .claude/skills/auth0/b.md')])).toEqual([
        'auth0/a.md',
        'auth0/b.md',
      ]);
    });

    it('allows sed with other options, including a later command that uses -i', () => {
      expect(flat([cmd("sed -n -e '1,5p' .claude/skills/auth0/SKILL.md")])).toEqual(['auth0/SKILL.md']);
      expect(flat([cmd("sed -s -n '1,5p' .claude/skills/auth0/SKILL.md | rg -i x")])).toEqual(['auth0/SKILL.md']);
    });

    it('keeps the whole filename of a quoted operand with spaces', () => {
      expect(flat([cmd("cat '.claude/skills/auth0/references/a b.md'")])).toEqual(['auth0/references/a b.md']);
      expect(flat([cmd('cat ".claude/skills/auth0/references/a b.md"')])).toEqual(['auth0/references/a b.md']);
      expect(flat([cmd(`bash -lc "cat '.codex/skills/auth0/references/a b.md'"`)])).toEqual([
        'auth0/references/a b.md',
      ]);
      expect(flat([cmd(`sed -n '1,5p' '.claude/skills/auth0/a b.md'; cat .claude/skills/auth0/SKILL.md`)])).toEqual([
        'auth0/a b.md',
        'auth0/SKILL.md',
      ]);
    });

    it.each([
      ['echo', 'echo .claude/skills/auth0/SKILL.md'],
      ['ls a file', 'ls .claude/skills/auth0/SKILL.md'],
      ['ls the skill folder', 'ls .claude/skills/auth0'],
      ['find', 'find .claude/skills/auth0 -name SKILL.md'],
      ['echo in a wrapper', `bash -lc "echo .codex/skills/auth0/SKILL.md"`],
      ['echo piped into cat', 'echo .claude/skills/auth0/SKILL.md | cat'],
    ])('does not credit a command that does not read file contents: %s', (_label, command) => {
      expect(getSkillReads([cmd(command)])).toEqual([]);
    });

    it('does not credit the bare skill folder of a reading command', () => {
      expect(getSkillReads([cmd('cat .claude/skills/auth0')])).toEqual([]);
    });

    it('credits only the reading command in a mixed chain', () => {
      expect(
        flat([
          cmd(
            'ls .claude/skills/auth0/references; cat .claude/skills/auth0/SKILL.md && echo .claude/skills/auth0/x.md',
          ),
        ]),
      ).toEqual(['auth0/SKILL.md']);
    });

    it('ignores a skill path inside a decoy that names no skills/ segment', () => {
      expect(getSkillReads([cmd('cat src/skills.ts')])).toEqual([]);
    });

    it('handles a 1 MB command in linear time', () => {
      const t = performance.now();
      expect(getSkillReads([cmd('x '.repeat(512 * 1024))])).toEqual([]);
      expect(getSkillReads([cmd('sed ' + ' '.repeat(1024 * 1024))])).toEqual([]);
      expect(performance.now() - t).toBeLessThan(10_000);
    });
  });

  describe('hostile and malformed input', () => {
    it('ignores __proto__ and constructor keys', () => {
      const protoArgs = { __proto__: { path: '.claude/skills/auth0/SKILL.md' } } as unknown as Record<string, unknown>;
      const jsonArgs = JSON.parse('{"__proto__":{"path":".claude/skills/auth0/SKILL.md"}}') as Record<string, unknown>;
      const ctorArgs = { constructor: { path: '.claude/skills/auth0/SKILL.md' } } as Record<string, unknown>;
      const protoCall = { name: 'read_file', args: protoArgs, result: '', causedError: false };
      expect(getSkillReads([protoCall, call('read_file', jsonArgs), call('read_file', ctorArgs)])).toEqual([]);
      const protoTc = {
        __proto__: { name: 'read_file', args: { path: '.claude/skills/auth0/SKILL.md' } },
      } as unknown as EventToolCall;
      expect(getSkillReads([protoTc])).toEqual([]);
    });

    it('never throws on malformed calls', () => {
      const bad = [
        null,
        undefined,
        42,
        'read_file',
        [],
        {},
        { name: 'read_file', args: null, result: '', causedError: false },
        { name: 'read_file', args: [], result: '', causedError: false },
        { name: 'read_file', args: 42, result: '', causedError: false },
        { name: 'read_file', args: 'path', causedError: false },
        { name: 'read_file', args: { path: 42 }, result: '', causedError: false },
        { name: 'run_command', args: { command: 42 } },
        { name: 'run_command', args: null },
        { name: 42, args: { path: '.claude/skills/auth0/SKILL.md' } },
        { name: { toString: () => 'read_file' }, args: { path: '.claude/skills/auth0/SKILL.md' } },
        { args: { path: '.claude/skills/auth0/SKILL.md' } },
      ] as unknown as EventToolCall[];
      expect(() => getSkillReads(bad)).not.toThrow();
      // None of the malformed shapes counts as a read.
      expect(getSkillReads(bad)).toEqual([]);
      expect(() => getSkillReads(undefined as unknown as EventToolCall[])).not.toThrow();
      expect(getSkillReads(null as unknown as EventToolCall[])).toEqual([]);
    });

    it('accepts a read_file call with a missing result', () => {
      const c = {
        name: 'read_file',
        args: { path: '.claude/skills/auth0/SKILL.md' },
        causedError: false,
      } as unknown as EventToolCall;
      expect(flat([c])).toEqual(['auth0/SKILL.md']);
    });
  });
});

describe('good fixtures (recorded runs)', () => {
  it('claude-code: activates via skill event; reference reads are found', () => {
    const calls = loadFixture('claude-code').toolCalls;
    // Claude activates through a `skill` event, not a SKILL.md read.
    expect(calls.some((c) => c.name === 'skill' && c.args['name'] === 'auth0')).toBe(true);
    expect(flat(calls)).toEqual([
      'auth0/references/feature-organizations/index.md',
      'auth0/references/framework-nextjs/index.md',
      'auth0/references/tooling-cli/index.md',
      'auth0/references/feature-organizations/nextjs-auth0.md',
    ]);
  });

  it('gemini: dedupes the paged reads', () => {
    const calls = loadFixture('gemini').toolCalls;
    const paged = calls.filter(
      (c) => c.name === 'read_file' && String(c.args['path']).endsWith('framework-nextjs/index.md'),
    );
    expect(paged.length).toBe(5);
    expect(calls.some((c) => c.name === 'skill' && c.args['name'] === 'auth0')).toBe(true);
    expect(flat(calls)).toEqual(['auth0/references/framework-nextjs/index.md']);
  });

  it('gemini: an errored skill read is not counted', () => {
    const calls = loadFixture('gemini').toolCalls;
    const errored = read('.gemini/skills/auth0/references/feature-organizations/index.md', true);
    expect(flat([errored, ...calls])).toEqual(['auth0/references/framework-nextjs/index.md']);
    expect(flat([...calls, errored])).toEqual(['auth0/references/framework-nextjs/index.md']);
  });

  it('codex: finds SKILL.md and the reference reads', () => {
    const calls = loadFixture('codex').toolCalls;
    expect(calls.some((c) => c.name === 'skill')).toBe(false);
    expect(flat(calls)).toEqual([
      'auth0/SKILL.md',
      'auth0/references/tooling-cli/index.md',
      'auth0/references/framework-react/index.md',
    ]);
    // framework-react is never a read_file event in this trace.
    const viaReadFile = calls.filter((c) => c.name === 'read_file').map((c) => String(c.args['path']));
    expect(viaReadFile.some((p) => p.includes('framework-react'))).toBe(false);
  });

  it('codex: the rg read of framework-react is found without the later sed reads', () => {
    const calls = loadFixture('codex').toolCalls.filter(
      (c) => c.name === 'run_command' && String(c.args['command']).includes('rg -n'),
    );
    expect(flat(calls)).toEqual(['auth0/references/tooling-cli/index.md', 'auth0/references/framework-react/index.md']);
    const rgOnly = calls.map((c) => ({
      ...c,
      args: { command: String(c.args['command']).replace(/sed -n '1,160p' \S+;/, '') },
    }));
    expect(flat(rgOnly)).toEqual(['auth0/references/framework-react/index.md']);
  });
});
