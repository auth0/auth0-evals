import { validateEventLevel } from './primitives.js';
import { getSkillReads, normalise } from './skill-paths.js';
import type { SkillPath } from './skill-paths.js';
import { GraderLevel } from './types.js';
import type { EventGraderLevel, EventToolCall, GraderDef } from './types.js';

/** Options shared by the skill reference primitives. */
export interface SkillReferenceOptions {
  /** Skill folder name the reference is relative to. Defaults to `'auth0'`. */
  skill?: string;
}

const DEFAULT_SKILL = 'auth0';

/** Own-property read, so inherited or `__proto__` values are never followed. */
function own(obj: unknown, key: string): unknown {
  return obj !== null && typeof obj === 'object' && Object.hasOwn(obj, key)
    ? (obj as Record<string, unknown>)[key]
    : undefined;
}

/**
 * True when a successful `skill` event names the skill exactly, or a successful
 * read of `<skill>/SKILL.md` exists. Only event `name` and `args` are read.
 */
function isActivated(toolCalls: readonly EventToolCall[], skill: string): boolean {
  if (!Array.isArray(toolCalls)) return false;
  for (const tc of toolCalls as unknown[]) {
    if (own(tc, 'causedError') || own(tc, 'name') !== 'skill') continue;
    if (own(own(tc, 'args'), 'name') === skill) return true;
  }
  return getSkillReads(toolCalls).some((r) => r.skill === skill && r.rel.length === 1 && r.rel[0] === 'SKILL.md');
}

/** A read matches a ref when the ref's whole path segments are a prefix of the read's path. */
function refMatches(read: SkillPath, ref: unknown): boolean {
  if (typeof ref !== 'string') return false;
  const want = normalise(ref);
  return want.length > 0 && want.every((seg, i) => read.rel[i] === seg);
}

function hasReadAny(toolCalls: readonly EventToolCall[], refs: string[], skill: string): boolean {
  const reads = getSkillReads(toolCalls).filter((r) => r.skill === skill);
  return refs.some((ref) => reads.some((r) => refMatches(r, ref)));
}

/**
 * Asserts the agent activated the skill: a successful `skill` event whose
 * `args.name` is the skill, or a successful read of `<skill>/SKILL.md`
 * (Codex has no skill event). Errored events and result text are ignored.
 */
export function skillActivated(
  skill: string = DEFAULT_SKILL,
  description?: string,
  level: EventGraderLevel = GraderLevel.L4,
): GraderDef {
  validateEventLevel(level, 'skillActivated');
  return {
    kind: 'event',
    name: description ?? `activated skill '${skill}'`,
    level,
    predicate: (toolCalls: EventToolCall[]) => isActivated(toolCalls, skill),
  };
}

/** Exact inverse of {@link skillActivated}: passes only when the skill was neither invoked nor its SKILL.md read. */
export function skillNotActivated(
  skill: string = DEFAULT_SKILL,
  description?: string,
  level: EventGraderLevel = GraderLevel.L4,
): GraderDef {
  validateEventLevel(level, 'skillNotActivated');
  return {
    kind: 'event',
    name: description ?? `did not activate skill '${skill}'`,
    level,
    predicate: (toolCalls: EventToolCall[]) => !isActivated(toolCalls, skill),
  };
}

const label = (refs: string[]): string => (refs.length === 1 ? `'${refs[0]}'` : `one of [${refs.join(', ')}]`);

/**
 * Asserts the agent successfully read a skill reference file. `ref` is relative
 * to the skill folder (e.g. `references/framework-nextjs/index.md`). A folder
 * ref (`references/framework-nextjs/`) matches any file under it. Matching is by
 * whole path segments. An array passes if any entry was read.
 */
export function readSkillReference(
  ref: string | string[],
  description?: string,
  level: EventGraderLevel = GraderLevel.L4,
  options: SkillReferenceOptions = {},
): GraderDef {
  validateEventLevel(level, 'readSkillReference');
  const refs = Array.isArray(ref) ? ref : [ref];
  const skill = options.skill ?? DEFAULT_SKILL;
  return {
    kind: 'event',
    name: description ?? `read skill reference ${label(refs)}`,
    level,
    predicate: (toolCalls: EventToolCall[]) => hasReadAny(toolCalls, refs, skill),
  };
}

/** Inverse of {@link readSkillReference}: passes when none of the refs were read. */
export function notReadSkillReference(
  ref: string | string[],
  description?: string,
  level: EventGraderLevel = GraderLevel.L4,
  options: SkillReferenceOptions = {},
): GraderDef {
  validateEventLevel(level, 'notReadSkillReference');
  const refs = Array.isArray(ref) ? ref : [ref];
  const skill = options.skill ?? DEFAULT_SKILL;
  return {
    kind: 'event',
    name: description ?? `did not read skill reference ${label(refs)}`,
    level,
    predicate: (toolCalls: EventToolCall[]) => !hasReadAny(toolCalls, refs, skill),
  };
}
