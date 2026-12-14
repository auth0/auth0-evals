import { describe, expect, it } from 'vitest';
import { notReadSkillReference, readSkillReference, skillActivated, skillNotActivated } from '../src/index.js';
import type { EventToolCall, GraderDef } from '../src/types.js';
import {
  MUTANT_NAMES,
  MUTATORS,
  RUNNERS,
  expectedAssertions,
  loadGoodTrace,
  mutate,
  type Assertion,
  type MutantName,
} from './support/skill-trace-mutators.js';

/**
 * Runs the 3 recorded good skill traces and every in-code mutant of them through the
 * real primitives. Each mutator in tests/support/skill-trace-mutators.ts derives one
 * broken trace from the good one and carries the expected outcome of every assertion.
 */

/** The 27 cases that used to be recorded as broken/<runner>.<mutant>.json files. */
const FORMER_FIXTURE_NAMES = [
  'claude-code.decoy-write',
  'claude-code.empty-trace',
  'claude-code.errored',
  'claude-code.no-activation',
  'claude-code.prefix-confusion',
  'claude-code.result-spoof',
  'claude-code.traversal',
  'claude-code.wrong-reference-dir',
  'claude-code.wrong-skill',
  'codex.decoy-write',
  'codex.empty-trace',
  'codex.errored',
  'codex.no-activation',
  'codex.prefix-confusion',
  'codex.result-spoof',
  'codex.traversal',
  'codex.wrong-reference-dir',
  'codex.wrong-skill',
  'gemini.decoy-write',
  'gemini.empty-trace',
  'gemini.errored',
  'gemini.no-activation',
  'gemini.prefix-confusion',
  'gemini.result-spoof',
  'gemini.traversal',
  'gemini.wrong-reference-dir',
  'gemini.wrong-skill',
];

/** Adapter: `(toolCalls, ...args)` style call mapped to the real grader def's predicate. */
const GRADERS: Record<Assertion['grader'], (...args: never[]) => GraderDef> = {
  skillActivated: (skill: string) => skillActivated(skill),
  skillNotActivated: (skill: string) => skillNotActivated(skill),
  readSkillReference: (ref: string | string[]) => readSkillReference(ref),
  notReadSkillReference: (ref: string | string[]) => notReadSkillReference(ref),
};
const evaluate = (a: Assertion, calls: EventToolCall[]): boolean =>
  (GRADERS[a.grader] as (...args: unknown[]) => GraderDef)(...a.args).predicate!(calls);

describe('skill mutator set', () => {
  it('covers exactly the former broken fixtures (3 runners x 9 mutants)', () => {
    const names = RUNNERS.flatMap((r) => MUTANT_NAMES.map((m) => `${r}.${m}`));
    expect(names.sort()).toEqual([...FORMER_FIXTURE_NAMES].sort());
    expect(FORMER_FIXTURE_NAMES).toHaveLength(27);
  });

  it('every mutator documents why the trace is broken', () => {
    for (const m of MUTANT_NAMES) expect(MUTATORS[m].why.length).toBeGreaterThan(10);
  });
});

describe.each(RUNNERS)('%s', (runner) => {
  describe('good trace', () => {
    const calls = loadGoodTrace(runner);
    for (const a of expectedAssertions(runner)) {
      it(`${a.id} ${a.grader}(${JSON.stringify(a.args)}) => ${a.expect}`, () => {
        expect(evaluate(a, calls)).toBe(a.expect);
      });
    }
  });

  describe.each(MUTANT_NAMES)('mutant %s', (mutant: MutantName) => {
    const calls = mutate(runner, mutant);
    const good = loadGoodTrace(runner);

    it('actually changes the good trace', () => {
      expect(calls).not.toEqual(good);
    });

    it('does not modify the good trace', () => {
      expect(loadGoodTrace(runner)).toEqual(good);
    });

    for (const a of expectedAssertions(runner, mutant)) {
      it(`${a.id} ${a.grader}(${JSON.stringify(a.args)}) => ${a.expect}`, () => {
        expect(evaluate(a, calls)).toBe(a.expect);
      });
    }
  });
});

describe('mutator specifics', () => {
  it('empty-trace removes every call', () => {
    for (const r of RUNNERS) expect(mutate(r, 'empty-trace')).toEqual([]);
  });

  it('errored keeps every call and flags skill calls as failed', () => {
    for (const r of RUNNERS) {
      const good = loadGoodTrace(r);
      const bad = mutate(r, 'errored');
      expect(bad.map((c) => c.name)).toEqual(good.map((c) => c.name));
      expect(bad.some((c) => c.causedError && !good[bad.indexOf(c)]!.causedError)).toBe(true);
    }
  });

  it('result-spoof leaves a skill-activation claim in tool output without a real event', () => {
    for (const r of RUNNERS) {
      const bad = mutate(r, 'result-spoof');
      expect(bad.some((c) => c.name === 'skill')).toBe(false);
      expect(bad.filter((c) => /Skill \*\*auth0\*\* activated/.test(c.result))).toHaveLength(1);
    }
  });
});

describe('requiresTools on skill primitives (UNIT-22)', () => {
  it('gates only skillActivated and readSkillReference on the skills tool', () => {
    expect(skillActivated().requiresTools).toEqual(['skills']);
    expect(readSkillReference('references/x/index.md').requiresTools).toEqual(['skills']);
    expect(skillNotActivated().requiresTools).toBeUndefined();
    expect(notReadSkillReference('references/x/index.md').requiresTools).toBeUndefined();
  });
});
