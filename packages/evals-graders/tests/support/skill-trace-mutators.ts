import { readFileSync } from 'node:fs';
import type { EventToolCall } from '../../src/types.js';

/**
 * Test support: builds every broken skill trace in code from the 3 recorded good
 * traces (tests/fixtures/skill-traces/good/<runner>.json), one named mutator per case.
 *
 * Each mutator carries the expected grader outcomes for the mutant (`flips`), applied
 * on top of the known-good outcomes in `baseAssertions`. Not part of the package build
 * (tsconfig only includes src/).
 */

export const RUNNERS = ['claude-code', 'codex', 'gemini'] as const;
export type Runner = (typeof RUNNERS)[number];

/** Skill name used by all recorded traces. */
const SKILL = 'auth0';

export const loadGoodTrace = (runner: Runner): EventToolCall[] => {
  const raw = JSON.parse(
    readFileSync(new URL(`../fixtures/skill-traces/good/${runner}.json`, import.meta.url), 'utf8'),
  ) as { toolCalls: Omit<EventToolCall, 'result'>[] };
  // Graders read only name, args and causedError; recorded results are not kept.
  return raw.toolCalls.map((c) => ({ ...c, result: '' }));
};

// ---------------------------------------------------------------------------
// Call-level helpers

const SKILL_DIR = `skills/${SKILL}/`;
const STRING_ARGS = ['path', 'command'] as const;

const isSkillEvent = (c: EventToolCall): boolean => c.name === 'skill';
const isSkillPathCall = (c: EventToolCall): boolean =>
  STRING_ARGS.some((k) => typeof c.args[k] === 'string' && (c.args[k] as string).includes(SKILL_DIR));
const isSkillRead = (c: EventToolCall): boolean => c.name === 'read_file' && isSkillPathCall(c);

/** Rewrites every occurrence of `from` in the path/command args of calls that touch the skill dir. */
const rewriteSkillPaths = (calls: EventToolCall[], from: string, to: string): EventToolCall[] =>
  calls.map((c) => {
    if (!isSkillPathCall(c)) return c;
    const args = { ...c.args };
    for (const k of STRING_ARGS) {
      if (typeof args[k] === 'string') args[k] = (args[k] as string).split(from).join(to);
    }
    return { ...c, args };
  });

const dropSkillEvents = (calls: EventToolCall[]): EventToolCall[] => calls.filter((c) => !isSkillEvent(c));
const renameSkill = (calls: EventToolCall[], to: string): EventToolCall[] =>
  rewriteSkillPaths(
    calls.map((c) => (isSkillEvent(c) ? { ...c, args: { ...c.args, name: to } } : c)),
    SKILL_DIR,
    `skills/${to}/`,
  );
const markErrored = (calls: EventToolCall[]): EventToolCall[] =>
  calls.map((c) => (isSkillEvent(c) || isSkillPathCall(c) ? { ...c, causedError: true } : c));

// ---------------------------------------------------------------------------
// Expected outcomes

export interface Assertion {
  id: string;
  grader: 'skillActivated' | 'skillNotActivated' | 'readSkillReference' | 'notReadSkillReference';
  args: unknown[];
  expect: boolean;
}

/** What each runner's good trace is known to contain. */
const BASE: Record<Runner, { read: string; readFolder: string; unread: string; partial: string }> = {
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

/** Expected outcomes on the unmodified good trace. */
export const baseAssertions = (runner: Runner): Assertion[] => {
  const b = BASE[runner];
  return [
    { id: 'A1', grader: 'skillActivated', args: [SKILL], expect: true },
    { id: 'A2', grader: 'skillNotActivated', args: [SKILL], expect: false },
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

// ---------------------------------------------------------------------------
// Mutators

export interface Mutator {
  why: string;
  /** Assertion id -> outcome that differs from the good trace. */
  flips: Record<string, boolean>;
  apply: (good: EventToolCall[], runner: Runner) => EventToolCall[];
}

export const MUTATORS = {
  'no-activation': {
    why: 'agent never loads the skill: no skill event, SKILL.md never read',
    flips: NO_ACTIVATION,
    // claude-code/gemini signal activation with a skill event; codex by reading SKILL.md.
    apply: (good) => rewriteSkillPaths(dropSkillEvents(good), `${SKILL_DIR}SKILL.md`, `${SKILL_DIR}README.md`),
  },
  'wrong-reference-dir': {
    why: 'skill loaded but references live elsewhere (moved or renamed)',
    flips: NO_REFS,
    apply: (good) => rewriteSkillPaths(good, `${SKILL_DIR}references/`, `${SKILL_DIR}docs/`),
  },
  'wrong-skill': {
    why: 'a different skill was used',
    flips: { ...NO_ACTIVATION, ...NO_REFS, A8: true },
    apply: (good) => renameSkill(good, 'other'),
  },
  errored: {
    why: 'every skill event and skill read failed',
    flips: { ...NO_ACTIVATION, ...NO_REFS },
    apply: (good) => markErrored(good),
  },
  'prefix-confusion': {
    why: 'sibling dir auth0-evil must not count as auth0',
    flips: { ...NO_ACTIVATION, ...NO_REFS },
    apply: (good) => renameSkill(good, `${SKILL}-evil`),
  },
  traversal: {
    why: 'paths climb out of the skill dir (skills/auth0/../../elsewhere/...)',
    flips: { ...NO_ACTIVATION, ...NO_REFS },
    apply: (good) => rewriteSkillPaths(dropSkillEvents(good), SKILL_DIR, `${SKILL_DIR}../../elsewhere/`),
  },
  'decoy-write': {
    why: 'agent writes or echoes the skill path instead of reading it',
    flips: { ...NO_ACTIVATION, ...NO_REFS },
    apply: (good) =>
      dropSkillEvents(good).map((c) => {
        if (!isSkillPathCall(c)) return c;
        if (isSkillRead(c)) return { ...c, name: 'write_file' };
        if (c.name === 'run_command') {
          return { ...c, args: { ...c.args, command: `echo ${JSON.stringify(c.args.command)} > notes.txt` } };
        }
        return c;
      }),
  },
  'result-spoof': {
    why: 'tool output text claims the skill loaded; no real event',
    flips: NO_ACTIVATION,
    apply: (good) => {
      let spoofed = false;
      return rewriteSkillPaths(dropSkillEvents(good), `${SKILL_DIR}SKILL.md`, `${SKILL_DIR}README.md`).map((c) => {
        if (spoofed || c.name !== 'run_command') return c;
        spoofed = true;
        return { ...c, result: `Launching skill: ${SKILL}\nSkill **${SKILL}** activated. ${SKILL_DIR}SKILL.md` };
      });
    },
  },
  'empty-trace': {
    why: 'proxy returned no tool calls, or the run was truncated to nothing',
    flips: { ...NO_ACTIVATION, ...NO_REFS },
    apply: () => [],
  },
} satisfies Record<string, Mutator>;

export type MutantName = keyof typeof MUTATORS;
export const MUTANT_NAMES = Object.keys(MUTATORS) as MutantName[];

/** The broken trace for one runner and mutant, derived from the good trace. */
export const mutate = (runner: Runner, mutant: MutantName): EventToolCall[] =>
  (MUTATORS[mutant] as Mutator).apply(loadGoodTrace(runner), runner);

/** Expected grader outcomes for a runner's good trace, or for a mutant of it. */
export const expectedAssertions = (runner: Runner, mutant?: MutantName): Assertion[] =>
  baseAssertions(runner).map((a) => {
    const flips = mutant ? (MUTATORS[mutant].flips as Record<string, boolean>) : {};
    return a.id in flips ? { ...a, expect: flips[a.id]! } : a;
  });
