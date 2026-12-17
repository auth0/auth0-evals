/**
 * Shared text-search helper for contains / not_contains executors.
 *
 * Returns whether the needle appears in workspace files, the agent reply, or
 * both — depending on the grader's `source` option — without combining the
 * two corpora into one string (which would lose the ability to attribute where
 * the match was found for detail messages).
 */

import type { GraderSource } from '@a0/evals-graders';
import type { GraderContext } from './types.js';
import { NON_SOURCE_EXTS, NON_SOURCE_PREFIXES, joinFilesWithHeaders, stripComments } from './text-search-utils.js';

export interface SearchResult {
  inFiles: boolean;
  inAgent: boolean;
}

export function searchCorpus(
  ctx: GraderContext,
  needle: string,
  caseSensitive: boolean,
  source: GraderSource,
  ignoreComments = false,
): SearchResult {
  const checkFiles = source !== 'response';
  const checkResponse = source !== 'files';

  const inFiles = checkFiles
    ? ignoreComments
      ? Object.entries(ctx.files).some(([path, content]) => {
          const code = stripComments(content, path);
          return caseSensitive ? code.includes(needle) : code.toLowerCase().includes(needle.toLowerCase());
        })
      : caseSensitive
        ? ctx.combinedText.includes(needle)
        : ctx.combinedLower.includes(needle.toLowerCase())
    : false;

  const inAgent =
    checkResponse && ctx.agentText
      ? caseSensitive
        ? ctx.agentText.includes(needle)
        : ctx.agentText.toLowerCase().includes(needle.toLowerCase())
      : false;

  return { inFiles, inAgent };
}

export interface RegexSearchOptions {
  /** Skip non-source files (config and docs), same filter as `not_contains_in_source`. */
  sourceOnly?: boolean;
  /** Strip comments (string literals kept) from each file before testing. */
  ignoreComments?: boolean;
}

export function searchCorpusRegex(
  ctx: GraderContext,
  re: RegExp,
  source: GraderSource,
  options: RegexSearchOptions = {},
): SearchResult {
  const checkFiles = source !== 'response';
  const checkResponse = source !== 'files';
  const perFile = options.sourceOnly === true || options.ignoreComments === true;

  let inFiles = false;
  if (checkFiles) {
    if (!perFile) {
      inFiles = re.test(ctx.combinedText);
    } else {
      // Keep the `// FILE: <path>` headers so anchored patterns still work on the filtered corpus.
      const kept: Record<string, string> = {};
      for (const [filePath, content] of Object.entries(ctx.files)) {
        const base = filePath.split('/').pop() ?? filePath;
        if (options.sourceOnly && (NON_SOURCE_EXTS.test(base) || NON_SOURCE_PREFIXES.test(base))) continue;
        kept[filePath] = options.ignoreComments ? stripComments(content, filePath) : content;
      }
      inFiles = re.test(joinFilesWithHeaders(kept));
    }
  }
  const inAgent = checkResponse && ctx.agentText.length > 0 ? re.test(ctx.agentText) : false;

  return { inFiles, inAgent };
}
