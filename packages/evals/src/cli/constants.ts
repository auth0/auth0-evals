/**
 * Shared CLI constants and argument helpers.
 *
 * Imported by both the run orchestrator and the CLI config parser.
 * Keeping a single source of truth prevents files from drifting out of sync.
 */

export { KNOWN_AGENT_TYPES, ALL_MODES } from '@a0/evals-core';
export type { AgentType, Mode } from '@a0/evals-core';

/** Models known to work reliably across all eval modes. Used when `--model all` is passed. */
export const KNOWN_WORKING_MODELS = [
  'gpt-6.1-sol',
  'gpt-6-luna',
  'gpt-6.1-terra',
  'claude-sonnet-5-5',
  'claude-opus-5-5',
  'claude-haiku-5-5',
  'gemini-3.1-pro-preview',
  'gemini-3.8-flash',
];

/** Model used when no `--model` flag is provided. */
export const DEFAULT_MODEL = 'gpt-6.1-sol';

/** Tool names accepted by the `--tools` flag (case-insensitive). */
export const KNOWN_TOOLS = ['skills', 'mcp'];

/** Values accepted by `--phase`. */
export const KNOWN_PHASES = ['agent', 'grade', 'all'] as const;
/** Run phase: `agent` (run model, write artefact), `grade` (grade stored artefacts), or `all`. */
export type Phase = (typeof KNOWN_PHASES)[number];

/** Agent runner used when no `--agent-type` flag is provided. */
export const DEFAULT_AGENT_TYPE = 'copilot';

// ── Environment variable names ──────────────────────────────────────────────────

/** Environment variable name for the LLM proxy API key. */
export const LLM_API_KEY_ENV = 'LLM_API_KEY';

// ── Docker sandbox constants ────────────────────────────────────────────────────

/** Docker image name used for sandboxed eval runs. */
export const DOCKER_IMAGE_NAME = 'auth0-evals:latest';

/** Mount path inside the container where the workspace is bind-mounted. */
export const DOCKER_WORKSPACE_MOUNT = '/workspace';

/** Filename written inside the container workspace with the job result JSON. */
export const SANDBOX_RESULTS_FILE = '.eval-results.json';

/**
 * Carries the host's `recommendations.enabled` ('true' | 'false') into the container,
 * whose `eval.config.js` is the copy baked into the image and may differ from the host's.
 */
export const SANDBOX_RECOMMENDATIONS_ENABLED_ENV = 'EVALS_RECOMMENDATIONS_ENABLED';

/** Carries the host's `securityJudge.enabled` ('true' | 'false') into the container; same reasoning as above. */
export const SANDBOX_SECURITY_JUDGE_ENABLED_ENV = 'EVALS_SECURITY_JUDGE_ENABLED';

/**
 * Carries the host's split label for the eval ('tuning' | 'heldout') into the container. The image's
 * `eval-splits.json` is copied at build time, so a reused image can hold an older assignment.
 */
export const SANDBOX_SPLIT_ENV = 'EVALS_SPLIT';

/**
 * Parses the `--tools` flag value into a sorted, deduplicated, lowercase array.
 *
 * Supports both bare comma-separated values (`skills,mcp`) and the brace-wrapped
 * form used by some skill injectors (`{skills}`).
 */
export function parseToolsArg(toolsArg: string): string[] {
  if (!toolsArg) return [];
  let normalized = toolsArg.trim();
  if (normalized.startsWith('{') && normalized.endsWith('}')) {
    normalized = normalized.slice(1, -1);
  }
  return [
    ...new Set(
      normalized
        .split(',')
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean),
    ),
  ].sort();
}
