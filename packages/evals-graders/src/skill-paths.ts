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

/** Folders the runners install skills under: `<root>/skills/<name>/`. */
const SKILL_ROOTS = new Set(['.claude', '.codex', '.gemini', '.github', '.agents']);

/**
 * Locate the first `<root>/skills/<name>/<rest>` in a path, where `<root>` is a
 * runner install folder (`.claude`, `.codex`, `.gemini`, `.github`, `.agents`).
 * Absolute and relative paths compare equal because only the segments from
 * `skills/` on are returned. A bare `skills/` folder elsewhere (an app's own
 * `src/skills/`) is not an installed skill.
 */
export function parseSkillPath(path: unknown): SkillPath | null {
  if (typeof path !== 'string') return null;
  const segs = normalise(path);
  for (let i = 0; i + 2 < segs.length; i++) {
    if (SKILL_ROOTS.has(segs[i] as string) && segs[i + 1] === 'skills') {
      return { skill: segs[i + 2] as string, rel: segs.slice(i + 3) };
    }
  }
  return null;
}

const isWordChar = (c: string): boolean =>
  (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c === '_';
const isLetter = (c: string): boolean => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
const isSpace = (c: string): boolean => /\s/.test(c);
const SEPARATORS = ';&|';
const WRITE_WORDS = new Set(['tee', 'mv', 'cp', 'rm']);

/** True when `i` starts a command: at the start, or after `;`, `&`, `|`, `(`, a newline or an opening quote. */
function isCommandPosition(cmd: string, i: number): boolean {
  let k = i - 1;
  while (k >= 0 && (cmd.charAt(k) === ' ' || cmd.charAt(k) === '\t')) k--;
  if (k < 0) return true;
  return ';&|(\n\'"'.includes(cmd.charAt(k));
}

/** True when the word ending at `j` is a whole token (`cp.md` and `rm-tool` are not the commands `cp` / `rm`). */
function isWordEnd(cmd: string, j: number): boolean {
  return j >= cmd.length || isSpace(cmd.charAt(j)) || ';&|)\'"'.includes(cmd.charAt(j));
}

/**
 * When the `>` at `i` is a harmless redirect (`2>&1`, `>&2`, `>/dev/null`,
 * `2>/dev/null`, `&>/dev/null`) return the index after it, else -1.
 */
function benignRedirectEnd(cmd: string, i: number): number {
  let j = i + 1;
  if (cmd.charAt(j) === '>') j++;
  if (cmd.charAt(j) === '&') {
    const d = cmd.charAt(j + 1);
    if (d === '-' || (d >= '0' && d <= '9')) return j + 2;
    return -1;
  }
  while (cmd.charAt(j) === ' ') j++;
  if (cmd.startsWith('/dev/null', j) && isWordEnd(cmd, j + 9)) return j + 9;
  return -1;
}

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
      const benign = benignRedirectEnd(cmd, i);
      if (benign > 0) {
        i = benign;
        continue;
      }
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
      if (isCommandPosition(cmd, i)) {
        if (WRITE_WORDS.has(word) && isWordEnd(cmd, j)) return true;
        if (word === 'sed' && isWordEnd(cmd, j) && sedInPlaceFollows(cmd, j)) return true;
      }
      i = j;
      continue;
    }
    i++;
  }
  return false;
}

/** True when an in-place option (`-i`, `-ni`, `-i.bak`, `--in-place[=SUF]`) follows `sed` anywhere before the next separator. */
function sedInPlaceFollows(cmd: string, from: number): boolean {
  const n = cmd.length;
  let j = from;
  while (j < n) {
    const c = cmd.charAt(j);
    if (c === ';' || c === '&' || c === '|' || c === '\n') return false;
    if (isSpace(c)) {
      j++;
      continue;
    }
    let k = j;
    while (k < n && !isSpace(cmd.charAt(k)) && !SEPARATORS.includes(cmd.charAt(k))) k++;
    if (c === '-') {
      if (cmd.startsWith('--in-place', j)) return true;
      if (cmd.charAt(j + 1) !== '-') {
        for (let m = j + 1; m < k && isLetter(cmd.charAt(m)); m++) {
          if (cmd.charAt(m) === 'i') return true;
        }
      }
    }
    j = k;
  }
  return false;
}

/** Commands that read the contents of their file operands. Anything else (`echo`, `ls`, ...) is not a read. */
const READ_COMMANDS = new Set([
  'cat',
  'head',
  'tail',
  'sed',
  'rg',
  'grep',
  'egrep',
  'fgrep',
  'less',
  'more',
  'nl',
  'bat',
  'tac',
]);
const GREP_FAMILY = new Set(['rg', 'grep', 'egrep', 'fgrep']);
/** grep/rg flags that take a separate value; the value is not a file operand. */
const GREP_VALUE_FLAGS = new Set([
  '-A',
  '-B',
  '-C',
  '-m',
  '-g',
  '-t',
  '-T',
  '-d',
  '-D',
  '--glob',
  '--type',
  '--max-count',
]);
/** Flags that supply the search pattern, so no positional operand is the pattern. */
const GREP_PATTERN_FLAGS = new Set(['-e', '-f', '--regexp', '--file']);

/** Skips the search pattern of grep/rg, which is never a file operand. */
class GrepPatternSkipper {
  private patternGiven = false;
  private expectValue = false;

  consumes(t: string): boolean {
    if (this.expectValue) {
      this.expectValue = false;
      return true;
    }
    if (GREP_PATTERN_FLAGS.has(t)) {
      this.patternGiven = true;
      this.expectValue = true;
      return true;
    }
    if (GREP_VALUE_FLAGS.has(t)) {
      this.expectValue = true;
      return true;
    }
    if (t.startsWith('-')) return false;
    if (!this.patternGiven) {
      this.patternGiven = true;
      return true;
    }
    return false;
  }
}
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash']);
const PLACEHOLDER = '\u0001';
const UNQUOTED_OPERAND_STOP = /[;&|<>$`'"\n]/;

/**
 * A quoted span is one path operand (it may contain spaces) when its first word
 * is a skill path and it holds no shell syntax; a quoted chain such as
 * `"cat a; sed ..."` starts with a command word and is scanned instead.
 */
function isQuotedOperand(inner: string): boolean {
  if (UNQUOTED_OPERAND_STOP.test(inner)) return false;
  let end = 0;
  while (end < inner.length && !isSpace(inner.charAt(end))) end++;
  return inner.slice(0, end).includes('skills/');
}

const OPAQUE = '\u0002';

/** True when the text before a quote ends in `<shell> -c`-style flags, so the quoted span is a command to scan. */
function endsWithShellFlag(before: string): boolean {
  const tokens = before.split(/\s+/).filter((t) => t !== '');
  const flag = tokens[tokens.length - 1];
  const shell = tokens[tokens.length - 2];
  return (
    flag !== undefined &&
    shell !== undefined &&
    /^-[a-zA-Z]*c[a-zA-Z]*$/.test(flag) &&
    SHELLS.has(shell.slice(shell.lastIndexOf('/') + 1))
  );
}

/**
 * Read one shell word starting at `start`, concatenating adjacent quoted and
 * bare spans (`"a '"'b'"' c"` is the single word `a 'b' c`). Returns the
 * unquoted value and the index just past the word.
 */
function shellWord(cmd: string, start: number): [string, number] {
  const n = cmd.length;
  const out: string[] = [];
  let i = start;
  while (i < n) {
    const c = cmd.charAt(i);
    if (c === "'") {
      const end = cmd.indexOf("'", i + 1);
      if (end < 0) {
        out.push(cmd.slice(i + 1));
        return [out.join(''), n];
      }
      out.push(cmd.slice(i + 1, end));
      i = end + 1;
    } else if (c === '"') {
      i++;
      while (i < n && cmd.charAt(i) !== '"') {
        if (cmd.charAt(i) === '\\' && i + 1 < n && '"\\$`'.includes(cmd.charAt(i + 1))) i++;
        out.push(cmd.charAt(i));
        i++;
      }
      i++;
    } else if (isSpace(c)) {
      break;
    } else {
      if (c === '\\' && i + 1 < n) i++;
      out.push(cmd.charAt(i));
      i++;
    }
  }
  return [out.join(''), Math.min(i, n)];
}

/**
 * Quoted path operands become placeholders; the text of any other quoted span
 * (a regex such as `'a|b'`, a sed script) is blanked to an opaque operand so
 * its `|`, `;` or `&` cannot split the command; the body of a `bash -lc "..."`
 * wrapper is kept and scanned.
 */
function stripQuotes(cmd: string, operands: string[]): string {
  const parts: string[] = [];
  const n = cmd.length;
  let i = 0;
  let last = 0;
  while (i < n) {
    const c = cmd.charAt(i);
    if (c === "'" || c === '"') {
      if (endsWithShellFlag(cmd.slice(Math.max(0, i - 200), i)) && cmd.indexOf(c, i + 1) > 0) {
        // `bash -lc "..."`: unquote the whole shell word (adjacent quoted spans concatenate) and scan it as a command.
        const [word, wordEnd] = shellWord(cmd, i);
        parts.push(cmd.slice(last, i), ' ', stripQuotes(word, operands), ' ');
        i = wordEnd;
        last = i;
        continue;
      }
      const end = cmd.indexOf(c, i + 1);
      if (end > 0) {
        const inner = cmd.slice(i + 1, end);
        if (isQuotedOperand(inner)) {
          parts.push(cmd.slice(last, i), ` ${PLACEHOLDER}${operands.length}${PLACEHOLDER} `);
          operands.push(inner);
        } else {
          parts.push(cmd.slice(last, i), ` ${OPAQUE} `);
        }
        i = end + 1;
        last = i;
        continue;
      }
      parts.push(cmd.slice(last, i), ' ');
      last = i + 1;
    }
    i++;
  }
  parts.push(cmd.slice(last));
  return parts.join('');
}

/**
 * Skill path operands of the file-reading commands in a shell command; empty
 * when the command has a write operator. Commands on the right of `||` are
 * skipped because they may not have run. Quoted operands keep their spaces,
 * `bash -lc "..."` wrappers are looked through, and commands that do not read
 * file contents (`echo`, `ls`) never contribute a path.
 */
function pathsFromCommand(cmd: unknown): string[] {
  if (typeof cmd !== 'string' || hasWriteOp(cmd)) return [];
  const operands: string[] = [];
  const out: string[] = [];
  // Odd entries are the separators between commands. Commands after `||` run only
  // when the left side failed, so they are skipped until the next `;` or newline.
  let skipping = false;
  for (const [idx, segment] of stripQuotes(cmd, operands)
    .split(/([;&|()\n]+)/)
    .entries()) {
    if (idx % 2 === 1) {
      if (segment.includes('||')) skipping = true;
      else if (segment.includes(';') || segment.includes('\n')) skipping = false;
      continue;
    }
    if (skipping) continue;
    const tokens = segment.split(/\s+/).filter((t) => t !== '');
    let at = 0;
    // `bash -lc "cat a"` leaves `bash -lc cat a`: the command starts after the -c flag.
    const shell = tokens[0]?.slice(tokens[0].lastIndexOf('/') + 1);
    if (shell !== undefined && SHELLS.has(shell)) {
      const flag = tokens.findIndex((t, idx) => idx > 0 && /^-[a-zA-Z]*c[a-zA-Z]*$/.test(t));
      if (flag < 0) continue;
      at = flag + 1;
    }
    const head = tokens[at];
    if (head === undefined || !READ_COMMANDS.has(head.slice(head.lastIndexOf('/') + 1))) continue;
    const name = head.slice(head.lastIndexOf('/') + 1);
    const skip = GREP_FAMILY.has(name) ? new GrepPatternSkipper() : undefined;
    for (const t of tokens.slice(at + 1)) {
      if (skip?.consumes(t)) continue;
      const isOperand = t.length > 2 && t.startsWith(PLACEHOLDER) && t.endsWith(PLACEHOLDER);
      const operand = isOperand ? operands[Number(t.slice(1, -1))] : t;
      if (operand !== undefined && !operand.startsWith('-') && operand.includes('skills/')) out.push(operand);
    }
  }
  return out;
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
      if (!r || (name === 'run_command' && r.rel.length === 0)) continue;
      const key = [r.skill, ...r.rel].join('\u0000');
      if (seen.has(key)) continue;
      seen.add(key);
      reads.push(r);
    }
  }
  return reads;
}
