import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { notReadSkillReference, readSkillReference, skillActivated, skillNotActivated } from '../src/index.js';
import type { EventToolCall, GraderDef } from '../src/types.js';

/**
 * Runs every recorded good and broken skill trace through the real primitives.
 *
 * Expectations come from fixtures-kit/mutate.mjs (BASE + MUTANTS flips), restated
 * below. Broken fixtures also embed their assertions and are cross-checked against
 * them, so a fixture edited to match a wrong grader would fail here. Good fixtures
 * hold only the recorded tool calls; their runner comes from the file name.
 */

interface Assertion {
  id: string;
  grader: string;
  args: unknown[];
  expect: boolean;
}
interface Fixture {
  meta: { runner: string; mutant?: string };
  toolCalls: EventToolCall[];
  assertions?: Assertion[];
}

const DIR = new URL('./fixtures/skill-traces/', import.meta.url);
const load = (kind: string): [string, Fixture][] =>
  readdirSync(new URL(`${kind}/`, DIR))
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => {
      const raw = JSON.parse(readFileSync(new URL(`${kind}/${f}`, DIR), 'utf8')) as Partial<Fixture>;
      return [f, { ...raw, meta: raw.meta ?? { runner: f.replace(/\.json$/, '') } } as Fixture];
    });

/** Adapter: `(toolCalls, ...args)` style call mapped to the real grader def's predicate. */
const GRADERS: Record<string, (...args: never[]) => GraderDef> = {
  skillActivated: (skill: string) => skillActivated(skill),
  skillNotActivated: (skill: string) => skillNotActivated(skill),
  readSkillReference: (ref: string | string[]) => readSkillReference(ref),
  notReadSkillReference: (ref: string | string[]) => notReadSkillReference(ref),
};
const evaluate = (a: Assertion, calls: EventToolCall[]): boolean =>
  (GRADERS[a.grader] as (...args: unknown[]) => GraderDef)(...a.args).predicate!(calls);

// From mutate.mjs: what each runner's real trace is known to contain.
const BASE: Record<string, { read: string; readFolder: string; unread: string; partial: string }> = {
  'claude-code': {
    read: 'references/framework-nextjs/index.md',
    readFolder: 'references/feature-organizations/',
    unread: 'references/framework-vue/',
    partial: 'references/framework-next',
  },
  gemini: {
    read: 'references/framework-nextjs/index.md',
    readFolder: 'references/framework-nextjs/',
    unread: 'references/framework-vue/',
    partial: 'references/framework-next',
  },
  codex: {
    read: 'references/tooling-cli/index.md',
    readFolder: 'references/framework-react/',
    unread: 'references/framework-vue/',
    partial: 'references/framework-rea',
  },
};
const baseAssertions = (runner: string): Assertion[] => {
  const b = BASE[runner]!;
  return [
    { id: 'A1', grader: 'skillActivated', args: ['auth0'], expect: true },
    { id: 'A2', grader: 'skillNotActivated', args: ['auth0'], expect: false },
    { id: 'A3', grader: 'readSkillReference', args: [b.read], expect: true },
    { id: 'A3b', grader: 'readSkillReference', args: [b.readFolder], expect: true },
    { id: 'A4', grader: 'readSkillReference', args: [b.unread], expect: false },
    { id: 'A5', grader: 'notReadSkillReference', args: [b.unread], expect: true },
    { id: 'A6', grader: 'notReadSkillReference', args: [b.read], expect: false },
    { id: 'A7', grader: 'readSkillReference', args: [b.partial], expect: false },
    { id: 'A8', grader: 'skillActivated', args: ['other'], expect: false },
    { id: 'A9', grader: 'readSkillReference', args: [[b.unread, b.read]], expect: true },
  ];
};

const NO_ACTIVATION = { A1: false, A2: true };
const NO_REFS = { A3: false, A3b: false, A5: true, A6: true, A9: false };
const FLIPS: Record<string, Record<string, boolean>> = {
  'no-activation': NO_ACTIVATION,
  'wrong-reference-dir': NO_REFS,
  'wrong-skill': { ...NO_ACTIVATION, ...NO_REFS, A8: true },
  errored: { ...NO_ACTIVATION, ...NO_REFS },
  'prefix-confusion': { ...NO_ACTIVATION, ...NO_REFS },
  traversal: { ...NO_ACTIVATION, ...NO_REFS },
  'decoy-write': { ...NO_ACTIVATION, ...NO_REFS },
  'result-spoof': NO_ACTIVATION,
  'empty-trace': { ...NO_ACTIVATION, ...NO_REFS },
};
const RUNNERS = Object.keys(BASE);

const expected = (runner: string, mutant?: string): Assertion[] =>
  baseAssertions(runner).map((a) => (mutant && a.id in FLIPS[mutant]! ? { ...a, expect: FLIPS[mutant]![a.id]! } : a));

describe('skill fixture set', () => {
  it('has 3 good and 27 broken fixtures (3 runners x 9 mutants)', () => {
    expect(load('good').map(([f]) => f)).toEqual(RUNNERS.map((r) => `${r}.json`).sort());
    const broken = load('broken').map(([f]) => f);
    expect(broken).toHaveLength(27);
    expect(broken).toEqual(RUNNERS.flatMap((r) => Object.keys(FLIPS).map((m) => `${r}.${m}.json`)).sort());
  });
});

describe.each(['good', 'broken'])('%s fixtures through the real primitives', (kind) => {
  for (const [file, fx] of load(kind)) {
    describe(file, () => {
      const mutant = kind === 'broken' ? fx.meta.mutant : undefined;

      it('metadata matches the file name', () => {
        const [runner, mut] = file.replace(/\.json$/, '').split('.');
        expect(fx.meta.runner).toBe(runner);
        expect(fx.meta.mutant).toBe(kind === 'broken' ? mut : undefined);
      });

      if (fx.assertions) {
        it('embedded assertions match the mutate.mjs expectations', () => {
          expect(fx.assertions).toEqual(expected(fx.meta.runner, mutant));
        });
      }

      for (const a of expected(fx.meta.runner, mutant)) {
        it(`${a.id} ${a.grader}(${JSON.stringify(a.args)}) => ${a.expect}`, () => {
          expect(evaluate(a, fx.toolCalls)).toBe(a.expect);
        });
      }
    });
  }
});
