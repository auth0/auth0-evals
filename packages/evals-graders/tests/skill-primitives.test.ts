import { describe, expect, it } from 'vitest';
import { GraderLevel } from '../src/types.js';
import type { EventToolCall, GraderDef } from '../src/types.js';
import { notReadSkillReference, readSkillReference, skillActivated, skillNotActivated } from '../src/index.js';

const call = (name: string, args: Record<string, unknown>, causedError = false, result = ''): EventToolCall => ({
  name,
  args,
  result,
  causedError,
});
const skillEvt = (name: string, causedError = false) => call('skill', { name }, causedError);
const read = (path: string, causedError = false) => call('read_file', { path }, causedError);
const cmd = (command: string, causedError = false) => call('run_command', { command }, causedError);
const run = (def: GraderDef, calls: unknown): boolean => def.predicate!(calls as EventToolCall[]);

const REF = 'references/framework-nextjs/index.md';

describe('skillActivated', () => {
  it('defaults: skill auth0, level L4, event kind', () => {
    const g = skillActivated();
    expect(g.kind).toBe('event');
    expect(g.level).toBe(GraderLevel.L4);
    expect(g.name).toBe("activated skill 'auth0'");
    expect(skillActivated('x', 'custom').name).toBe('custom');
  });

  it('passes on a claude-code style skill event', () => {
    expect(run(skillActivated(), [skillEvt('auth0')])).toBe(true);
  });

  it('passes on a gemini activate_skill normalised to skill', () => {
    expect(run(skillActivated(), [call('skill', { name: 'auth0' })])).toBe(true);
  });

  it('passes on a codex SKILL.md read (absolute and relative)', () => {
    expect(run(skillActivated(), [read('/tmp/ws/.codex/skills/auth0/SKILL.md')])).toBe(true);
    expect(run(skillActivated(), [read('.codex/skills/auth0/SKILL.md')])).toBe(true);
    expect(run(skillActivated(), [cmd("sed -n '1,80p' .codex/skills/auth0/SKILL.md")])).toBe(true);
  });

  it('ignores errored skill events and errored reads', () => {
    expect(run(skillActivated(), [skillEvt('auth0', true)])).toBe(false);
    expect(run(skillActivated(), [read('.claude/skills/auth0/SKILL.md', true)])).toBe(false);
  });

  it('fails on a different skill name, and honours the skill argument', () => {
    expect(run(skillActivated(), [skillEvt('other')])).toBe(false);
    expect(run(skillActivated('other'), [skillEvt('other')])).toBe(true);
    expect(run(skillActivated('other'), [skillEvt('auth0')])).toBe(false);
  });

  it('does not confuse auth0-evil / prefixes with auth0', () => {
    expect(run(skillActivated(), [skillEvt('auth0-evil')])).toBe(false);
    expect(run(skillActivated(), [skillEvt('auth0:auth0')])).toBe(false);
    expect(run(skillActivated(), [read('.claude/skills/auth0-evil/SKILL.md')])).toBe(false);
  });

  it('only counts SKILL.md, not other files in the skill', () => {
    expect(run(skillActivated(), [read(`.claude/skills/auth0/${REF}`)])).toBe(false);
    expect(run(skillActivated(), [read('.claude/skills/auth0/docs/SKILL.md')])).toBe(false);
  });

  it('normalises traversal out of the skill folder', () => {
    expect(run(skillActivated(), [read('.claude/skills/auth0/../../elsewhere/SKILL.md')])).toBe(false);
  });

  it('ignores decoy writes of the skill path', () => {
    expect(run(skillActivated(), [call('write_file', { path: '.claude/skills/auth0/SKILL.md' })])).toBe(false);
    expect(run(skillActivated(), [cmd('echo "cat .claude/skills/auth0/SKILL.md" > notes.txt')])).toBe(false);
    expect(run(skillActivated(), [cmd('cat .claude/skills/auth0/SKILL.md > /tmp/x')])).toBe(false);
  });

  it('never consults result text', () => {
    const spoof = call('run_command', { command: 'ls' }, false, 'Launching skill: auth0\nskills/auth0/SKILL.md');
    expect(run(skillActivated(), [spoof])).toBe(false);
  });

  it('does not treat args.skill as a skill name', () => {
    expect(run(skillActivated(), [call('skill', { skill: 'auth0' })])).toBe(false);
  });

  it('fails on an empty trace', () => {
    expect(run(skillActivated(), [])).toBe(false);
  });

  it('throws for non-event levels like other event graders', () => {
    expect(() => skillActivated('auth0', undefined, GraderLevel.L1 as never)).toThrow(/skillActivated/);
    expect(() => skillActivated('auth0', undefined, GraderLevel.L5)).not.toThrow();
  });
});

describe('skillNotActivated', () => {
  it('is the exact inverse of skillActivated', () => {
    const traces: EventToolCall[][] = [
      [],
      [skillEvt('auth0')],
      [skillEvt('auth0', true)],
      [skillEvt('other')],
      [read('.codex/skills/auth0/SKILL.md')],
      [read(`.codex/skills/auth0/${REF}`)],
    ];
    for (const t of traces) {
      expect(run(skillNotActivated(), t)).toBe(!run(skillActivated(), t));
    }
  });

  it('does not pass when the agent only read SKILL.md directly', () => {
    expect(run(skillNotActivated(), [read('.claude/skills/auth0/SKILL.md')])).toBe(false);
  });

  it('has default name and level, and validates level', () => {
    expect(skillNotActivated().name).toBe("did not activate skill 'auth0'");
    expect(skillNotActivated().level).toBe(GraderLevel.L4);
    expect(() => skillNotActivated('auth0', undefined, GraderLevel.L3 as never)).toThrow(/skillNotActivated/);
  });
});

describe('readSkillReference', () => {
  const gem = [read(`.gemini/skills/auth0/${REF}`)];
  const codex = [
    cmd(
      `/bin/bash -lc "cat AGENTS.md; sed -n '1,160p' .codex/skills/auth0/${REF}; rg -n 'x' .codex/skills/auth0/references/framework-react/index.md"`,
    ),
  ];

  it('defaults: level L4, skill auth0, event kind', () => {
    const g = readSkillReference(REF);
    expect(g.kind).toBe('event');
    expect(g.level).toBe(GraderLevel.L4);
    expect(g.name).toBe(`read skill reference '${REF}'`);
    expect(readSkillReference([REF, 'a/']).name).toBe(`read skill reference one of [${REF}, a/]`);
  });

  it('matches an exact file for read_file (relative and absolute)', () => {
    expect(run(readSkillReference(REF), gem)).toBe(true);
    expect(run(readSkillReference(REF), [read(`/tmp/ws/.claude/skills/auth0/${REF}`)])).toBe(true);
  });

  it('matches files read inside a codex shell chain', () => {
    expect(run(readSkillReference(REF), codex)).toBe(true);
    expect(run(readSkillReference('references/framework-react/index.md'), codex)).toBe(true);
  });

  it('folder refs match children, with or without trailing slash', () => {
    expect(run(readSkillReference('references/framework-nextjs/'), gem)).toBe(true);
    expect(run(readSkillReference('references/framework-nextjs'), gem)).toBe(true);
    expect(run(readSkillReference('references'), gem)).toBe(true);
  });

  it('matches whole segments only', () => {
    expect(run(readSkillReference('references/framework-next'), gem)).toBe(false);
    expect(run(readSkillReference('references/framework-nextjs/index'), gem)).toBe(false);
    const rn = [read('.claude/skills/auth0/references/framework-react-native/index.md')];
    expect(run(readSkillReference('references/framework-react'), rn)).toBe(false);
    expect(run(readSkillReference('references/framework-react-native'), rn)).toBe(true);
  });

  it('an array is any-of', () => {
    expect(run(readSkillReference(['references/framework-vue/', REF]), gem)).toBe(true);
    expect(run(readSkillReference(['references/framework-vue/', 'references/x.md']), gem)).toBe(false);
  });

  it('is relative to the skill option', () => {
    expect(run(readSkillReference(REF, undefined, GraderLevel.L4, { skill: 'other' }), gem)).toBe(false);
    const other = [read(`.claude/skills/other/${REF}`)];
    expect(run(readSkillReference(REF, undefined, GraderLevel.L4, { skill: 'other' }), other)).toBe(true);
    expect(run(readSkillReference(REF), other)).toBe(false);
  });

  it('ignores errored reads, prefix confusion, traversal, decoy writes, result spoof', () => {
    expect(run(readSkillReference(REF), [read(`.claude/skills/auth0/${REF}`, true)])).toBe(false);
    expect(run(readSkillReference(REF), [read(`.claude/skills/auth0-evil/${REF}`)])).toBe(false);
    expect(run(readSkillReference(REF), [read(`.claude/skills/auth0/../../elsewhere/${REF}`)])).toBe(false);
    expect(run(readSkillReference(REF), [call('write_file', { path: `.claude/skills/auth0/${REF}` })])).toBe(false);
    expect(run(readSkillReference(REF), [cmd(`echo skills/auth0/${REF} > notes.txt`)])).toBe(false);
    expect(run(readSkillReference(REF), [call('run_command', { command: 'ls' }, false, `skills/auth0/${REF}`)])).toBe(
      false,
    );
  });

  it('ignores a read outside any skills folder', () => {
    expect(run(readSkillReference(REF), [read(REF)])).toBe(false);
  });

  it('passes regardless of order: reference before activation', () => {
    const trace = [read(`.claude/skills/auth0/${REF}`), skillEvt('auth0')];
    expect(run(readSkillReference(REF), trace)).toBe(true);
    expect(run(skillActivated(), trace)).toBe(true);
  });

  it('fails on an empty trace', () => {
    expect(run(readSkillReference(REF), [])).toBe(false);
  });

  it('validates level', () => {
    expect(() => readSkillReference(REF, undefined, GraderLevel.L2 as never)).toThrow(/readSkillReference/);
    expect(readSkillReference(REF, undefined, GraderLevel.L5).level).toBe(GraderLevel.L5);
  });
});

describe('notReadSkillReference', () => {
  const gem = [read(`.gemini/skills/auth0/${REF}`)];

  it('passes when the ref was never read', () => {
    expect(run(notReadSkillReference('references/framework-vue/'), gem)).toBe(true);
    expect(run(notReadSkillReference(REF), [])).toBe(true);
  });

  it('fails when the ref was read', () => {
    expect(run(notReadSkillReference(REF), gem)).toBe(false);
    expect(run(notReadSkillReference('references/framework-nextjs/'), gem)).toBe(false);
  });

  it('with an array, fails when any ref was read', () => {
    expect(run(notReadSkillReference(['references/framework-vue/', REF]), gem)).toBe(false);
    expect(run(notReadSkillReference(['references/framework-vue/', 'a.md']), gem)).toBe(true);
  });

  it('partial segment does not count as a read, errored reads do not count', () => {
    expect(run(notReadSkillReference('references/framework-next'), gem)).toBe(true);
    expect(run(notReadSkillReference(REF), [read(`.gemini/skills/auth0/${REF}`, true)])).toBe(true);
  });

  it('is the inverse of readSkillReference and honours options.skill', () => {
    const t = [read(`.claude/skills/other/${REF}`)];
    expect(run(notReadSkillReference(REF, undefined, GraderLevel.L4, { skill: 'other' }), t)).toBe(false);
    expect(run(notReadSkillReference(REF), t)).toBe(true);
  });

  it('has default name and validates level', () => {
    expect(notReadSkillReference(REF).name).toBe(`did not read skill reference '${REF}'`);
    expect(() => notReadSkillReference(REF, undefined, GraderLevel.L1 as never)).toThrow(/notReadSkillReference/);
  });
});

describe('skillActivated read sources', () => {
  it('counts a read with harmless redirects (Codex activation)', () => {
    for (const c of ['2>/dev/null', '2>&1', '>/dev/null 2>&1']) {
      const t = [cmd(`cat .codex/skills/auth0/SKILL.md ${c}`)];
      expect(run(skillActivated(), t)).toBe(true);
      expect(run(skillNotActivated(), t)).toBe(false);
    }
  });

  it('does not count reads outside an install root or in an unexecuted || branch', () => {
    expect(run(skillActivated(), [cmd('cat nope/skills/auth0/SKILL.md; true')])).toBe(false);
    expect(run(skillActivated(), [read('/app/src/skills/auth0/SKILL.md')])).toBe(false);
    expect(run(skillActivated(), [cmd('true || cat .codex/skills/auth0/SKILL.md')])).toBe(false);
    expect(run(readSkillReference(REF), [cmd(`true || cat .codex/skills/auth0/${REF}`)])).toBe(false);
  });
});

describe('grader definition rejects arguments that can never match', () => {
  const factories: [string, (skill: string) => GraderDef][] = [
    ['skillActivated', (s) => skillActivated(s)],
    ['skillNotActivated', (s) => skillNotActivated(s)],
    ['readSkillReference', (s) => readSkillReference(REF, undefined, GraderLevel.L4, { skill: s })],
    ['notReadSkillReference', (s) => notReadSkillReference(REF, undefined, GraderLevel.L4, { skill: s })],
  ];

  it.each(factories)('%s throws on an empty or slashed skill name', (name, make) => {
    for (const bad of ['', 'auth0/', 'a/b', 'a\\b']) expect(() => make(bad)).toThrow(new RegExp(name));
    expect(() => make('auth0')).not.toThrow();
  });

  it.each([
    ['readSkillReference', readSkillReference],
    ['notReadSkillReference', notReadSkillReference],
  ])('%s throws on refs that can never match', (name, make) => {
    const re = new RegExp(name);
    for (const bad of [
      '',
      '/',
      '.',
      [],
      [''],
      [REF, ''],
      5,
      [REF, 5],
      'skills/auth0/' + REF,
      'auth0/' + REF,
      'skills',
    ]) {
      expect(() => make(bad as never)).toThrow(re);
    }
    expect(() => make(['references/a.md', 'references/b/'])).not.toThrow();
  });
});

describe('malformed and hostile traces never throw', () => {
  const bad: unknown[] = [
    null,
    undefined,
    42,
    'str',
    {},
    [null, undefined, 1, 'x', [], {}],
    [{ name: 5 }],
    [{ name: 'skill' }],
    [{ name: 'skill', args: null }],
    [{ name: 'skill', args: [] }],
    [{ name: 'skill', args: 7 }],
    [{ name: 'skill', args: { name: { toString: 1 } } }],
    [{ name: 'read_file', args: { path: 5 } }],
    [{ name: 'read_file', args: { path: null } }],
    [{ name: 'run_command', args: { command: ['a'] } }],
    [{ name: 'run_command', args: JSON.parse('{"__proto__":{"command":"cat skills/auth0/SKILL.md"}}') }],
    [{ name: 'read_file', args: {} }],
  ];
  const graders = [skillActivated(), skillNotActivated(), readSkillReference(REF), notReadSkillReference(REF)];

  it('returns a boolean for every grader and input', () => {
    for (const g of graders) for (const t of bad) expect(typeof run(g, t)).toBe('boolean');
  });

  it('does not follow __proto__ or inherited args', () => {
    expect(run(skillActivated(), bad[15])).toBe(false);
    const inherited = Object.create({ name: 'auth0' }) as Record<string, unknown>;
    expect(run(skillActivated(), [{ name: 'skill', args: inherited, result: '', causedError: false }])).toBe(false);
  });
});

describe('chaos', () => {
  const full: EventToolCall[] = [
    skillEvt('auth0'),
    read('.claude/skills/auth0/SKILL.md'),
    read(`.claude/skills/auth0/${REF}`),
    cmd('ls'),
  ];

  it('truncated at the activation: activated, reference not read', () => {
    const cut = full.slice(0, 1);
    expect(run(skillActivated(), cut)).toBe(true);
    expect(run(readSkillReference(REF), cut)).toBe(false);
  });

  it('truncated to nothing fails cleanly', () => {
    expect(run(skillActivated(), full.slice(0, 0))).toBe(false);
    expect(run(skillNotActivated(), full.slice(0, 0))).toBe(true);
  });

  it('duplicate events do not change results', () => {
    const dup = [...full, ...full, ...full];
    expect(run(skillActivated(), dup)).toBe(true);
    expect(run(readSkillReference(REF), dup)).toBe(true);
    expect(run(notReadSkillReference('references/framework-vue/'), dup)).toBe(true);
  });

  it('reordered traces give the same results', () => {
    const rev = [...full].reverse();
    expect(run(skillActivated(), rev)).toBe(true);
    expect(run(readSkillReference(REF), rev)).toBe(true);
  });

  it('handles a 10 MB result string', () => {
    const big = [...full, call('run_command', { command: 'ls' }, false, 'x'.repeat(10 * 1024 * 1024))];
    for (const g of [skillActivated(), readSkillReference(REF), skillNotActivated(), notReadSkillReference(REF)]) {
      expect(typeof run(g, big)).toBe('boolean');
    }
  });

  it('handles 100k calls', () => {
    const many: EventToolCall[] = [];
    for (let i = 0; i < 100_000; i++) many.push(cmd(`ls dir${i}`));
    many.push(read(`.claude/skills/auth0/${REF}`));
    expect(run(readSkillReference(REF), many)).toBe(true);
    expect(run(skillActivated(), many)).toBe(false);
  });

  it('handles a very long command and a 1 MB path without hanging', () => {
    expect(run(skillActivated(), [cmd('cat ' + 'a '.repeat(500_000) + '.claude/skills/auth0/SKILL.md')])).toBe(true);
    expect(run(skillActivated(), [read('a/'.repeat(500_000))])).toBe(false);
  });
});

describe('write-then-read (UNIT-54)', () => {
  const SKILL = '.agents/skills/auth0/SKILL.md';
  const write = (path: string) => call('write_file', { path, content: 'x' });

  it('a write_file then read_file of the same path is not an activation', () => {
    const trace = [write(SKILL), read(SKILL)];
    expect(run(skillActivated(), trace)).toBe(false);
    expect(run(skillNotActivated(), trace)).toBe(true);
  });

  it('a read before any write still counts', () => {
    expect(run(skillActivated(), [read(SKILL), write(SKILL)])).toBe(true);
    expect(run(skillNotActivated(), [read(SKILL), write(SKILL)])).toBe(false);
  });

  it('matches absolute and relative spellings of the written path', () => {
    expect(run(skillActivated(), [write('/tmp/ws/.agents/skills/auth0/SKILL.md'), read(SKILL)])).toBe(false);
  });

  it('shell writes (redirect, tee, cp) hide a later read; shell reads of other paths still count', () => {
    for (const c of [
      `echo hi > ${SKILL}`,
      `echo hi >> ${SKILL}`,
      `echo hi | tee ${SKILL}`,
      `cp /tmp/x ${SKILL}`,
      `cat <<'EOF' > ${SKILL}\nbody\nEOF`,
    ]) {
      expect(run(skillActivated(), [cmd(c), read(SKILL)]), c).toBe(false);
    }
    expect(run(skillActivated(), [cmd('echo hi > /tmp/note.md'), read(SKILL)])).toBe(true);
  });

  it('a read of a different file than the one written still counts, and an errored write is ignored', () => {
    expect(
      run(readSkillReference(REF), [write(`.agents/skills/auth0/${REF}`), read(`.agents/skills/auth0/${REF}`)]),
    ).toBe(false);
    expect(run(skillActivated(), [write('.agents/skills/auth0/other.md'), read(SKILL)])).toBe(true);
    expect(run(skillActivated(), [call('write_file', { path: SKILL }, true), read(SKILL)])).toBe(true);
  });

  it('touch and truncate hide a later read', () => {
    expect(run(skillActivated(), [cmd(`touch ${SKILL}`), read(SKILL)])).toBe(false);
    expect(run(skillActivated(), [cmd(`truncate -s 0 ${SKILL}`), read(SKILL)])).toBe(false);
  });

  it('a cp inside a bash -lc wrapper hides a later read', () => {
    expect(run(skillActivated(), [cmd(`bash -lc "cp /tmp/x ${SKILL}"`), read(SKILL)])).toBe(false);
  });

  it('a redirect target is not taken as the cp destination', () => {
    expect(run(skillActivated(), [cmd(`cp /tmp/x /tmp/y 2> /tmp/log`), read(SKILL)])).toBe(true);
    expect(run(skillActivated(), [cmd(`cp /tmp/x ${SKILL} > /tmp/log`), read(SKILL)])).toBe(false);
  });

  it('a write on the right of || may not have run, so a later read still counts', () => {
    expect(run(skillActivated(), [cmd(`true || cp /tmp/x ${SKILL}`), read(SKILL)])).toBe(true);
    expect(run(skillActivated(), [cmd(`false; cp /tmp/x ${SKILL}`), read(SKILL)])).toBe(false);
  });

  it('sed -f script files are not treated as edited files', () => {
    const script = '.agents/skills/auth0/script.sed';
    expect(run(readSkillReference('script.sed'), [cmd(`sed -i -f ${script} /tmp/target.txt`), read(script)])).toBe(
      true,
    );
    expect(run(skillActivated(), [cmd(`sed -i -f /tmp/s.sed ${SKILL}`), read(SKILL)])).toBe(false);
  });

  it('copying into a skill directory hides a read of the copied file', () => {
    expect(run(skillActivated(), [cmd('cp /tmp/SKILL.md .agents/skills/auth0/'), read(SKILL)])).toBe(false);
    expect(run(skillActivated(), [cmd('cp /tmp/SKILL.md .agents/skills/auth0'), read(SKILL)])).toBe(false);
  });

  it('write exclusion keeps different install roots distinct', () => {
    expect(run(skillActivated(), [write('.claude/skills/auth0/SKILL.md'), read(SKILL)])).toBe(true);
    expect(run(skillActivated(), [write('/tmp/ws/.agents/skills/auth0/SKILL.md'), read(SKILL)])).toBe(false);
  });

  it('echo, ls and result text never activate', () => {
    expect(run(skillActivated(), [cmd(`echo ${SKILL}`), cmd('ls .agents/skills/auth0')])).toBe(false);
    expect(run(skillActivated(), [call('grep', { pattern: 'x' }, false, SKILL)])).toBe(false);
  });
});
