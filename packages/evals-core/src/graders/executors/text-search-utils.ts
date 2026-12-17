/**
 * Shared utilities for text-search grader executors.
 */

/** Extensions that identify non-source files (config files and documentation). */
export const NON_SOURCE_EXTS = /\.(?:env|json|plist|xml|yaml|yml|toml|ini|cfg|conf|md)$/i;

/** Filename prefixes that identify non-source (config-only) files. */
export const NON_SOURCE_PREFIXES = /^\.env/;

/** Joins files into one searchable string, each preceded by a `// FILE: <path>` header. */
export function joinFilesWithHeaders(files: Record<string, string>): string {
  return Object.entries(files)
    .map(([k, v]) => `// FILE: ${k}\n${v}`)
    .join('\n\n');
}

interface LangSyntax {
  /** Line-comment starters (e.g. `//`, `#`). */
  line: string[];
  /** Block-comment open/close pair, if the language has one. */
  block?: [string, string];
  /** Whether block comments can nest (e.g. Kotlin, Swift). */
  nestedBlock?: boolean;
  /** Triple-quote string delimiters, matched before single-char ones (e.g. `"""`, `'''`). */
  triple?: string[];
  /** Single-char string delimiters whose contents are preserved. */
  strings: string[];
  /** JavaScript-style `/.../` regex literals and `${...}` template expressions. */
  js?: boolean;
}

const C_FAMILY: LangSyntax = { line: ['//'], block: ['/*', '*/'], triple: ['"""'], strings: ['"', "'", '`'] };
const JS: LangSyntax = { ...C_FAMILY, js: true };
// Kotlin and Swift allow nested block comments: /* outer /* inner */ still-outer */
const C_NESTED: LangSyntax = { ...C_FAMILY, nestedBlock: true };
const PYTHON: LangSyntax = { line: ['#'], triple: ['"""', "'''"], strings: ['"', "'"] };
const HASH: LangSyntax = { line: ['#'], strings: ['"', "'"] };

const SYNTAX_BY_EXT: Record<string, LangSyntax> = {
  kt: C_NESTED,
  kts: C_NESTED,
  java: C_FAMILY,
  js: JS,
  jsx: JS,
  mjs: JS,
  cjs: JS,
  ts: JS,
  tsx: JS,
  swift: C_NESTED,
  go: C_FAMILY,
  c: C_FAMILY,
  h: C_FAMILY,
  cc: C_FAMILY,
  cpp: C_FAMILY,
  hpp: C_FAMILY,
  cs: C_FAMILY,
  m: C_FAMILY,
  mm: C_FAMILY,
  scala: C_FAMILY,
  rs: C_FAMILY,
  dart: C_FAMILY,
  php: C_FAMILY,
  py: PYTHON,
  rb: HASH,
  // sh/bash/zsh omitted: `$#` and `${var#pattern}` make `#` ambiguous outside strings;
  // returning content unchanged (the unknown-extension fallback) is safer.
  r: HASH,
  pl: HASH,
  pm: HASH,
};

/**
 * Return `content` with comments removed but string literals preserved, so a
 * substring search finds the token only in actual code — a real hand-rolled
 * `"https://.../mfa/challenge"` string still matches, while the same token in a
 * line or block comment does not. String-literal aware (a `//` inside a string
 * is not a comment), unlike a naive regex strip.
 *
 * Languages the eval scaffolds use are covered; an unknown extension returns
 * the content unchanged rather than risk mangling it.
 */
export function stripComments(content: string, filePath: string): string {
  const ext = (filePath.split('.').pop() ?? '').toLowerCase();
  const s = SYNTAX_BY_EXT[ext];
  if (!s) return content;

  const n = content.length;
  let i = 0;

  /**
   * Scan code from `i`. With `inExpr` (inside a template `${...}`), stop at the
   * unmatched closing brace, leaving `i` on it.
   */
  const scan = (inExpr: boolean): string => {
    let out = '';
    let depth = 0;
    while (i < n) {
      if (s.block && content.startsWith(s.block[0], i)) {
        const [open, close] = s.block;
        if (s.nestedBlock) {
          let d = 1;
          i += open.length;
          while (i < n && d > 0) {
            if (content.startsWith(open, i)) {
              d++;
              i += open.length;
            } else if (content.startsWith(close, i)) {
              d--;
              i += close.length;
            } else i++;
          }
        } else {
          const end = content.indexOf(close, i + open.length);
          i = end === -1 ? n : end + close.length;
        }
        out += ' ';
        continue;
      }

      let matched = false;
      for (const lc of s.line) {
        if (content.startsWith(lc, i)) {
          const nl = content.indexOf('\n', i);
          i = nl === -1 ? n : nl; // keep the newline itself
          out += ' ';
          matched = true;
          break;
        }
      }
      if (matched) continue;

      if (s.triple) {
        for (const tq of s.triple) {
          if (content.startsWith(tq, i)) {
            const end = content.indexOf(tq, i + tq.length);
            const stop = end === -1 ? n : end + tq.length;
            out += content.slice(i, stop); // preserve string contents
            i = stop;
            matched = true;
            break;
          }
        }
      }
      if (matched) continue;

      const ch = content.charAt(i);

      if (s.js) {
        if (inExpr) {
          if (ch === '{') depth++;
          else if (ch === '}') {
            if (depth === 0) return out;
            depth--;
          }
        }
        if (ch === '`') {
          out += scanTemplate();
          continue;
        }
        if (ch === '/' && regexAllowedAfter(out)) {
          const end = regexEnd(content, i);
          if (end > 0) {
            out += content.slice(i, end);
            i = end;
            continue;
          }
        }
      }

      if (s.strings.includes(ch)) {
        out += ch;
        i++;
        while (i < n) {
          const c = content.charAt(i);
          out += c;
          if (c === '\\') {
            if (i + 1 < n) out += content.charAt(i + 1);
            i += 2;
            continue;
          }
          i++;
          if (c === ch) break;
        }
        continue;
      }

      out += ch;
      i++;
    }
    return out;
  };

  /** Template literal at `i`: keep the literal text, strip comments inside `${...}` code. */
  const scanTemplate = (): string => {
    let out = '`';
    i++;
    while (i < n) {
      const c = content.charAt(i);
      if (c === '\\') {
        out += content.slice(i, i + 2);
        i += 2;
      } else if (c === '`') {
        out += c;
        i++;
        return out;
      } else if (c === '$' && content.charAt(i + 1) === '{') {
        out += '${';
        i += 2;
        out += scan(true);
        if (i < n) {
          out += '}';
          i++;
        }
      } else {
        out += c;
        i++;
      }
    }
    return out;
  };

  return scan(false);
}

const REGEX_KEYWORDS = /(?:^|[^\w$])(?:return|typeof|case|in|of|delete|void|throw|new|else|do|yield|await)$/;

/** True when a `/` after the code in `out` starts a regex literal rather than a division. */
function regexAllowedAfter(out: string): boolean {
  let k = out.length - 1;
  while (k >= 0 && /\s/.test(out.charAt(k))) k--;
  if (k < 0) return true;
  const c = out.charAt(k);
  if ('(,=:[!&|?{};+-*%<>~^'.includes(c)) return true;
  return REGEX_KEYWORDS.test(out.slice(Math.max(0, k - 10), k + 1));
}

/** Index just past the regex literal (flags excluded) starting at `start`, or -1 when it is not one. */
function regexEnd(content: string, start: number): number {
  let i = start + 1;
  let inClass = false;
  while (i < content.length) {
    const c = content.charAt(i);
    if (c === '\n') return -1;
    if (c === '\\') i += 2;
    else {
      if (c === '[') inClass = true;
      else if (c === ']') inClass = false;
      else if (c === '/' && !inClass) return i + 1;
      i++;
    }
  }
  return -1;
}
