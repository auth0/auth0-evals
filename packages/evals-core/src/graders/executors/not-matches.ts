/**
 * Grader executor: not_matches
 *
 * Exact inverse of `matches`: passes when the regex does NOT match in workspace
 * files and/or the agent's final reply, depending on the grader's `source`.
 * An invalid regex fails (it cannot prove absence). Honors `sourceOnly` and
 * `ignoreComments` like `matches`.
 */

import type { GraderDef, GraderResult } from '@a0/evals-graders';
import type { GraderContext, GraderExecutor } from './types.js';
import { searchCorpusRegex } from './search-corpus.js';

export const notMatchesExecutor: GraderExecutor = {
  kind: 'not_matches',

  async execute(def: GraderDef, ctx: GraderContext): Promise<GraderResult> {
    const pattern = def.pattern!;
    let passed: boolean;
    let detail: string;
    try {
      const flags = def.caseSensitive === true ? 'm' : 'im';
      const re = new RegExp(pattern, flags);
      const { inFiles, inAgent } = searchCorpusRegex(ctx, re, def.source ?? 'files', {
        sourceOnly: def.sourceOnly,
        ignoreComments: def.ignoreComments,
      });
      passed = !inFiles && !inAgent;
      const foundIn = inFiles && inAgent ? 'written files and agent reply' : inFiles ? 'written files' : 'agent reply';
      detail = `/${pattern}/ ${passed ? 'NOT matched (good)' : `MATCHED in ${foundIn} (bad)`}`;
    } catch (e) {
      passed = false;
      detail = `/(invalid regex: ${e})/ cannot verify absence`;
    }
    return { name: def.name, kind: def.kind, passed, detail, level: def.level };
  },
};
