/**
 * Pure validation and default-resolution functions for CLI arguments.
 *
 * Each function validates a single CLI option and returns the resolved value,
 * or calls `process.exit(1)` on invalid input.
 */

import { logger } from '@a0/evals-core';
import type { SplitSelector } from '@a0/evals-core';
import {
  ALL_MODES,
  KNOWN_TOOLS,
  KNOWN_WORKING_MODELS,
  DEFAULT_MODEL,
  KNOWN_AGENT_TYPES,
  KNOWN_PHASES,
  LLM_API_KEY_ENV,
  parseToolsArg,
  type Mode,
  type AgentType,
  type Phase,
} from './constants.js';

/** Valid meta-values accepted by `--mode` in addition to the concrete Mode values. */
const META_MODES = ['all'] as const;

/** Reads and validates the LLM API key from the environment. Exits if missing. */
export function validateApiKey(): string {
  const apiKey = process.env[LLM_API_KEY_ENV];
  if (!apiKey) {
    logger.error(`Error: ${LLM_API_KEY_ENV} environment variable not set.`);
    process.exit(1);
  }
  return apiKey;
}

/**
 * Resolves and validates the model list.
 *
 * `--model all` expands to `knownModels` — the app's configured `models.known`
 * when provided (and non-empty), otherwise the framework's `KNOWN_WORKING_MODELS`
 * fallback. This lets an app narrow the `all` set (e.g. drop deprecated models)
 * via `eval.config.js` without changing framework code.
 *
 * When `--model` is omitted entirely, falls back to `defaultModel` — the app's
 * configured `models.default` — when provided (and non-empty), otherwise the
 * framework's `DEFAULT_MODEL` constant.
 */
export function validateModels(rawModels: string[], knownModels?: string[], defaultModel?: string): string[] {
  const allModels = knownModels && knownModels.length > 0 ? knownModels : KNOWN_WORKING_MODELS;
  if (rawModels.length > 0 && rawModels.includes('all')) {
    logger.info(`Using all known working models: ${allModels.join(', ')}`);
    return allModels;
  }
  if (rawModels.length > 0) {
    return rawModels;
  }
  return [defaultModel && defaultModel.length > 0 ? defaultModel : DEFAULT_MODEL];
}

/**
 * Resolves and validates the execution mode(s).
 * Handles meta-values (`all`) and deprecated formats (`agent+skills`).
 */
export function validateModes(modeArg: string | undefined): Mode[] {
  if (modeArg == null) {
    return ['baseline'];
  }
  if (modeArg === 'all') {
    logger.info(`Running all modes: ${ALL_MODES.join(', ')}`);
    return ALL_MODES;
  }
  if (!ALL_MODES.includes(modeArg as Mode)) {
    if (modeArg === 'agent+skills') {
      logger.error(`'agent+skills' mode has been replaced. Use: --mode agent --tools skills`);
    } else {
      const validValues = [...ALL_MODES, ...META_MODES].join(', ');
      logger.error(`Invalid mode: ${modeArg}. Choose from: ${validValues}`);
    }
    process.exit(1);
  }
  return [modeArg as Mode];
}

/**
 * Validates that all requested eval IDs exist in the provided known eval IDs list.
 *
 * @param evalIds - IDs provided by the user via `--eval`.
 * @param knownEvalIds - All registered eval IDs from the eval registry.
 */
export function validateEvalIds(evalIds: string[], knownEvalIds: string[]): string[] {
  if (evalIds.length > 0) {
    const unknown = evalIds.filter((id) => !knownEvalIds.includes(id));
    if (unknown.length > 0) {
      logger.error(`Unknown eval(s): ${unknown.join(', ')}`);
      process.exit(1);
    }
  }
  return evalIds;
}

/** Parses the `--tools` flag and validates all tool names against KNOWN_TOOLS. */
export function validateTools(toolsArg: string): string[] {
  const tools = parseToolsArg(toolsArg);
  const unknownTools = tools.filter((t) => !KNOWN_TOOLS.some((k) => k.toLowerCase() === t.toLowerCase()));
  if (unknownTools.length > 0) {
    logger.error(`Unknown tool(s): ${unknownTools.join(', ')}. Known tools: ${KNOWN_TOOLS.join(', ')}`);
    process.exit(1);
  }
  return tools;
}

/** Parses and validates the `--workers` count. Defaults to 4. */
export function validateWorkers(raw: string | undefined): number {
  const workers = parseInt(raw ?? '4', 10);
  if (!Number.isInteger(workers) || workers < 1) {
    logger.error(`Invalid --workers value: ${JSON.stringify(raw)}. Must be a positive integer.`);
    process.exit(1);
  }
  return workers;
}

/** Validates the `--agent-type` flag against KNOWN_AGENT_TYPES. */
export function validateAgentType(agentType: string | undefined): AgentType | undefined {
  if (agentType !== undefined && !(KNOWN_AGENT_TYPES as readonly string[]).includes(agentType)) {
    logger.error(`Invalid --agent-type: ${agentType}. Choose from: ${KNOWN_AGENT_TYPES.join(', ')}`);
    process.exit(1);
  }
  return agentType as AgentType | undefined;
}

/** Values accepted by `--split`. */
export const KNOWN_SPLITS: readonly SplitSelector[] = ['tuning', 'heldout', 'all'];

/** Validates the `--split` flag. Defaults to `tuning`, so held-out evals only run when asked for. */
export function validateSplit(split: string | undefined): SplitSelector {
  if (split === undefined) return 'tuning';
  if (!(KNOWN_SPLITS as readonly string[]).includes(split)) {
    logger.error(`Invalid --split: ${split}. Choose from: ${KNOWN_SPLITS.join(', ')}`);
    process.exit(1);
  }
  return split as SplitSelector;
}

/** Validates the `--phase` flag against KNOWN_PHASES. Defaults to `all`. */
export function validatePhase(phase: string | undefined): Phase {
  if (phase === undefined) return 'all';
  if (!(KNOWN_PHASES as readonly string[]).includes(phase)) {
    logger.error(`Invalid --phase: ${phase}. Choose from: ${KNOWN_PHASES.join(', ')}`);
    process.exit(1);
  }
  return phase as Phase;
}

/**
 * Validates flags that `--phase agent|grade` depends on: both require `--artifact-dir`
 * and `--dangerously-skip-sandbox` (the Docker sandbox runs the whole job in one container
 * and does not support the split). `--phase agent` rejects `--output`, because it writes
 * artefacts and never a scores file. `--phase all` has no extra requirements.
 */
export function validatePhaseOptions(
  phase: Phase,
  artifactDir: string | undefined,
  sandbox: boolean,
  outputPath?: string,
): void {
  if (phase === 'all') return;
  if (phase === 'agent' && outputPath !== undefined) {
    logger.error(
      '--output is not used by --phase agent (it writes run artefacts to --artifact-dir); pass --output to --phase grade.',
    );
    process.exit(1);
  }
  if (!artifactDir) {
    logger.error(`--phase ${phase} requires --artifact-dir <dir>.`);
    process.exit(1);
  }
  if (sandbox) {
    logger.error(
      `--phase ${phase} is not supported with the Docker sandbox. Pass --dangerously-skip-sandbox to run it on the host.`,
    );
    process.exit(1);
  }
}

/** How `--phase grade` treats LLM judges: run all, reuse unchanged ones, or skip them. */
export type JudgesMode = (typeof KNOWN_JUDGES_MODES)[number];

/** Valid `--judges` values; the first is the default. */
export const KNOWN_JUDGES_MODES = ['all', 'changed', 'none'] as const;

/** Validates the `--judges` flag against KNOWN_JUDGES_MODES. Defaults to `all`. */
export function validateJudges(judges: string | undefined): JudgesMode {
  if (judges === undefined) return 'all';
  if (!(KNOWN_JUDGES_MODES as readonly string[]).includes(judges)) {
    logger.error(`Invalid --judges: ${judges}. Choose from: ${KNOWN_JUDGES_MODES.join(', ')}`);
    process.exit(1);
  }
  return judges as JudgesMode;
}

/**
 * Validates how `--judges` and `--previous-results` combine with the phase. Both only apply to
 * `--phase grade`, so any explicit `--judges` (even `all`) is rejected elsewhere. `changed`
 * needs at least one previous results file, and `all` / `none` have no use for one (rejecting
 * it avoids silently ignoring a misconfigured regrade).
 */
export function validateJudgeOptions(
  phase: Phase,
  judges: JudgesMode,
  previousResults: string[],
  judgesGiven: boolean,
): void {
  if (phase !== 'grade' && (judgesGiven || previousResults.length > 0)) {
    const flag = judgesGiven ? `--judges ${judges}` : '--previous-results';
    logger.error(`${flag} is only supported with --phase grade.`);
    process.exit(1);
  }
  if (judges === 'changed' && previousResults.length === 0) {
    logger.error('--judges changed requires at least one --previous-results <file>.');
    process.exit(1);
  }
  if (judges !== 'changed' && previousResults.length > 0) {
    logger.error(`--previous-results can only be used with --judges changed (got --judges ${judges}).`);
    process.exit(1);
  }
}
