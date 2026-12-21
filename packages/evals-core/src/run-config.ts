/**
 * Run configuration names (`baseline`, `agent`, `agent+skills`, ...) and the `configs`
 * PROMPT.md frontmatter field that restricts an eval to some of them.
 */

import { EvalConfigError } from './errors.js';
import type { Mode } from './types/mode.js';

/** Every run configuration an eval can be gated on. */
export const RUN_CONFIGS = ['baseline', 'agent', 'agent+skills', 'agent+mcp', 'agent+mcp+skills'] as const;
export type RunConfig = (typeof RUN_CONFIGS)[number];

/** The only `configs` value under which skill graders are allowed. */
export const SKILLS_ONLY_CONFIGS: readonly RunConfig[] = ['agent+skills'];

/** The configuration a run belongs to, from its mode and `--tools`. Baseline ignores tools. */
export function runConfigName(mode: Mode, tools: readonly string[]): RunConfig {
  if (mode === 'baseline') return 'baseline';
  const mcp = tools.includes('mcp') ? '+mcp' : '';
  const skills = tools.includes('skills') ? '+skills' : '';
  return `agent${mcp}${skills}` as RunConfig;
}

/**
 * Parses the `configs` frontmatter value (`[agent+skills]` or `agent+skills, agent`).
 * Returns `undefined` when absent (the eval runs in every configuration); throws
 * naming the eval for an empty list or an unknown configuration.
 */
export function parseConfigs(raw: string | undefined, evalId: string, promptPath: string): RunConfig[] | undefined {
  if (raw === undefined) return undefined;
  const items = raw
    .replace(/^\[|\]$/g, '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (items.length === 0) {
    throw new EvalConfigError(
      `eval '${evalId}': 'configs' must list at least one of ${RUN_CONFIGS.join(', ')}`,
      promptPath,
    );
  }
  for (const item of items) {
    if (!(RUN_CONFIGS as readonly string[]).includes(item)) {
      throw new EvalConfigError(
        `eval '${evalId}': unknown config '${item}' in 'configs' (expected one of ${RUN_CONFIGS.join(', ')})`,
        promptPath,
      );
    }
  }
  return [...new Set(items)] as RunConfig[];
}

/** Why an eval does not run in this configuration, or `undefined` when it does. Matching is exact. */
export function configSkipReason(
  configs: readonly RunConfig[] | undefined,
  mode: Mode,
  tools: readonly string[],
): string | undefined {
  if (!configs) return undefined;
  const config = runConfigName(mode, tools);
  return configs.includes(config) ? undefined : `runs only in [${configs.join(', ')}], this run is ${config}`;
}
