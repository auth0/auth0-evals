/**
 * Applies the host's split label inside the sandbox container.
 *
 * The image's `eval-splits.json` is copied at build time, and an existing image is reused,
 * so after a family swap the container's copy can be out of date. The host forwards the
 * eval's current label in `EVALS_SPLIT`; this makes it win over the image's.
 */

import type { EvalConfig, EvalSplit } from '@a0/evals-core';
import { SANDBOX_SPLIT_ENV } from '../cli/constants.js';

const SPLITS: readonly EvalSplit[] = ['tuning', 'heldout'];

/**
 * Returns `cfg` with `split` set to the host's label, or `cfg` unchanged when the host sent none.
 *
 * @throws {Error} When `hostSplit` is set but is not `tuning` or `heldout`.
 */
export function withHostSplit(cfg: EvalConfig, hostSplit: string | undefined): EvalConfig {
  if (hostSplit === undefined || hostSplit === '') return cfg;
  if (!SPLITS.includes(hostSplit as EvalSplit)) {
    throw new Error(`${SANDBOX_SPLIT_ENV}="${hostSplit}" is not a split; expected tuning or heldout`);
  }
  return { ...cfg, split: hostSplit as EvalSplit };
}
