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

/** Throws when a skill folder name can never match a parsed read. */
function validateSkill(skill: unknown, fn: string): string {
  if (typeof skill !== 'string' || skill === '' || skill.includes('/') || skill.includes('\\')) {
    throw new Error(`${fn}: skill must be a non-empty folder name without '/' or '\\', got ${JSON.stringify(skill)}`);
  }
  return skill;
}

/** Throws when a ref can never match a read, so the grader would silently always fail (or always pass when inverted). */
function validateRefs(ref: unknown, skill: string, fn: string): string[] {
  const refs = Array.isArray(ref) ? (ref as unknown[]) : [ref];
  if (refs.length === 0) throw new Error(`${fn}: ref must not be an empty array`);
  for (const r of refs) {
    const segs = typeof r === 'string' ? normalise(r) : [];
    if (segs.length === 0)
      throw new Error(`${fn}: ref must be a non-empty path relative to the skill folder, got ${JSON.stringify(r)}`);
    if (segs[0] === 'skills' || segs[0] === skill) {
      throw new Error(
        `${fn}: ref ${JSON.stringify(r)} must be relative to the skill folder, without a leading '${segs[0]}/'`,
      );
    }
  }
  return refs as string[];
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
  validateSkill(skill, 'skillActivated');
  return {
    kind: 'event',
    skillPrimitive: true,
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
  validateSkill(skill, 'skillNotActivated');
  return {
    kind: 'event',
    skillPrimitive: true,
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
  const skill = validateSkill(options.skill ?? DEFAULT_SKILL, 'readSkillReference');
  const refs = validateRefs(ref, skill, 'readSkillReference');
  return {
    kind: 'event',
    skillPrimitive: true,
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
  const skill = validateSkill(options.skill ?? DEFAULT_SKILL, 'notReadSkillReference');
  const refs = validateRefs(ref, skill, 'notReadSkillReference');
  return {
    kind: 'event',
    skillPrimitive: true,
    name: description ?? `did not read skill reference ${label(refs)}`,
    level,
    predicate: (toolCalls: EventToolCall[]) => !hasReadAny(toolCalls, refs, skill),
  };
}
