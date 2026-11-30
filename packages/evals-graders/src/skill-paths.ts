import type { EventToolCall } from './types.js';

/**
 * Internal helpers for recognising Agent Skill reads in a tool-call trace.
 *
 * Port of fixtures-kit/reference.mjs. Only the event `name` and `args` are read;
 * `result` text is never consulted, and events with `causedError` are ignored.
 * No regex here can backtrack: every scan is linear in the input length.
 */

/** A parsed skill path: the skill folder name and the path segments below it. */
export interface SkillPath {
  skill: string;
  rel: string[];
}

const READ_ARG_KEYS = ['path', 'file_path', 'filepath', 'file', 'absolute_path'] as const;

/** Split on `/` and `\`, drop `.` and empty segments, resolve `..`. */
export function normalise(p: string): string[] {
  const out: string[] = [];
  for (const seg of String(p).split(/[\\/]+/)) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') out.pop();
    else out.push(seg);
  }
  return out;
}

/**
 * Locate the last `skills/<name>/<rest>` in a path. Absolute and relative paths
 * compare equal because only the segments from `skills/` on are returned.
 */
export function parseSkillPath(path: unknown): SkillPath | null {
  if (typeof path !== 'string') return null;
  const segs = normalise(path);
  const i = segs.lastIndexOf('skills');
  if (i < 0 || i + 1 >= segs.length) return null;
  return { skill: segs[i + 1] as string, rel: segs.slice(i + 2) };
}

const isWordChar = (c: string): boolean =>
  (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c === '_';
const isLetter = (c: string): boolean => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
const isSpace = (c: string): boolean => /\s/.test(c);
const WRITE_WORDS = new Set(['tee', 'mv', 'cp', 'rm']);

/**
 * True when a shell command contains anything that could write: a redirect,
 * here-doc, `tee`, `mv`, `cp`, `rm`, `sed -i`, `$(...)` or a backtick. This is a
 * conservative single pass over the characters, not a shell parser.
 */
function hasWriteOp(cmd: string): boolean {
  const n = cmd.length;
  let i = 0;
  while (i < n) {
    const c = cmd.charAt(i);
    if (c === '>') {
      if (i === 0 || cmd.charAt(i - 1) !== '<') return true;
    } else if (c === '`') {
      return true;
    } else if (c === '$' && cmd.charAt(i + 1) === '(') {
      return true;
    } else if (c === '<' && cmd.charAt(i + 1) === '<') {
      return true; // here-doc / here-string
    }
    if (isWordChar(c)) {
      let j = i + 1;
      while (j < n && isWordChar(cmd.charAt(j))) j++;
      const word = cmd.slice(i, j);
      if (WRITE_WORDS.has(word)) return true;
      if (word === 'sed' && sedInPlaceFollows(cmd, j)) return true;
      i = j;
      continue;
    }
    i++;
  }
  return false;
}

/** After the word `sed` ending at `from`: whitespace, then `-` and a letter run that contains `i`. */
function sedInPlaceFollows(cmd: string, from: number): boolean {
  const n = cmd.length;
  let j = from;
  while (j < n && isSpace(cmd.charAt(j))) j++;
  if (j === from || cmd.charAt(j) !== '-') return false;
  j++;
  while (j < n && isLetter(cmd.charAt(j))) {
    if (cmd.charAt(j) === 'i') return true;
    j++;
  }
  return false;
}

/** Candidate skill path tokens inside a shell command; empty when the command has a write operator. */
function pathsFromCommand(cmd: unknown): string[] {
  if (typeof cmd !== 'string' || hasWriteOp(cmd)) return [];
  return cmd.split(/[\s;&|'"()]+/).filter((t) => t.includes('skills/'));
}

/** Own, non-inherited property read so `__proto__` / `constructor` tricks are never followed. */
function ownValue(obj: object, key: string): unknown {
  return Object.hasOwn(obj, key) ? (obj as Record<string, unknown>)[key] : undefined;
}

/** First non-nullish value among the known path argument keys (same precedence as the reference). */
function readPathArg(args: object): unknown {
  for (const key of READ_ARG_KEYS) {
    const v = ownValue(args, key);
    if (v !== undefined && v !== null) return v;
  }
  return undefined;
}

/**
 * Every distinct successful skill-file read in the trace.
 *
 * Counts successful `read_file` events and `run_command` events (Claude Bash,
 * Codex shell chains) whose command has no write operator. Deduped by
 * skill and relative path because some runners page one file in many reads.
 * Never throws on malformed events.
 */
export function getSkillReads(toolCalls: readonly EventToolCall[]): SkillPath[] {
  if (!Array.isArray(toolCalls)) return [];
  const seen = new Set<string>();
  const reads: SkillPath[] = [];
  for (const tc of toolCalls as unknown[]) {
    if (!tc || typeof tc !== 'object') continue;
    if (ownValue(tc, 'causedError')) continue;
    const name = ownValue(tc, 'name');
    const rawArgs = ownValue(tc, 'args');
    const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
    let paths: unknown[] = [];
    if (name === 'read_file') paths = [readPathArg(args)];
    else if (name === 'run_command') paths = pathsFromCommand(ownValue(args, 'command'));
    for (const p of paths) {
      const r = parseSkillPath(p);
      if (!r) continue;
      const key = [r.skill, ...r.rel].join('\u0000');
      if (seen.has(key)) continue;
      seen.add(key);
      reads.push(r);
    }
  }
  return reads;
}
