/**
 * Judge verdict loading — reads earlier results files so a regrade can reuse the verdicts
 * of judges whose input is unchanged (`--judges changed`).
 */

import { existsSync, readFileSync } from 'node:fs';
import type { PriorJudgeVerdict } from '@a0/evals-core';

/** Verdicts loaded from previous results, keyed by `judge_input_hash`. */
export interface LoadedJudgeVerdicts {
  verdicts: Map<string, PriorJudgeVerdict>;
  /** Number of distinct judge input hashes loaded. */
  hashed: number;
  /** Hashes seen with two different `passed` values (the first verdict is kept). */
  conflicts: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Collects judge verdicts from one or more results JSON files.
 *
 * Unlike `loadResults`, an unreadable file is an error: silently re-judging everything would
 * cost money and hide a misconfigured regrade. Within a readable file, entries that carry
 * no usable verdict are skipped: non-objects, `status: 'error'` results, results without a
 * `graders` array, non-judge graders, and judges without a `judge_input_hash` (errored, or
 * graded before hashing existed). Failed verdicts are kept: a failure is as reusable as a pass.
 *
 * When one hash appears more than once, the first verdict wins. It counts as a conflict only
 * if the later `passed` differs.
 *
 * @param paths - Results JSON files, in priority order.
 * @throws If a file is missing, is not valid JSON, or does not hold a top-level array.
 */
export function loadJudgeVerdicts(paths: string[]): LoadedJudgeVerdicts {
  const verdicts = new Map<string, PriorJudgeVerdict>();
  let conflicts = 0;

  for (const path of paths) {
    if (!existsSync(path)) {
      throw new Error(`Previous results file not found: ${path}`);
    }
    let loaded: unknown;
    try {
      loaded = JSON.parse(readFileSync(path, 'utf-8')) as unknown;
    } catch (e) {
      throw new Error(`Cannot read previous results ${path}: ${e instanceof Error ? e.message : String(e)}`, {
        cause: e,
      });
    }
    if (!Array.isArray(loaded)) {
      throw new Error(`Previous results ${path} must be a JSON array of results.`);
    }

    for (const entry of loaded as unknown[]) {
      if (!isRecord(entry) || entry.status === 'error' || !Array.isArray(entry.graders)) continue;
      for (const grader of entry.graders as unknown[]) {
        if (!isRecord(grader) || grader.kind !== 'judge') continue;
        const { judge_input_hash: hash, passed, detail } = grader;
        if (typeof hash !== 'string' || hash === '' || typeof passed !== 'boolean' || typeof detail !== 'string') {
          continue;
        }
        const existing = verdicts.get(hash);
        if (existing === undefined) {
          verdicts.set(hash, { passed, detail });
        } else if (existing.passed !== passed) {
          conflicts++;
        }
      }
    }
  }

  return { verdicts, hashed: verdicts.size, conflicts };
}
