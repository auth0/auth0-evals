/**
 * Grader execution engine.
 *
 * Primitives (contains, notContains, matches, etc.) and types (GraderDef,
 * GraderResult, GraderLevel) are defined in @a0/evals-graders.
 * This file provides the execution engine that evaluates graders against
 * workspace files and runs the LLM judge.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getFrameworkConfig } from '../config/framework-config.js';
import { DEFAULT_FRAMEWORK_CONFIG } from '../config/defaults.js';
import { listFiles as listFilePaths } from '../workspace/index.js';
import { logger } from '../utils/logger.js';
import { redactKnownSecrets } from '../utils/redact.js';
import type { GraderDef, GraderResult, EventToolCall, CompileResult, FixtureState } from '@a0/evals-graders';
import { GraderLevel } from '@a0/evals-graders';
import { registerExecutor, executeGrader } from './executors/index.js';
import { containsExecutor } from './executors/contains.js';
import { notContainsExecutor } from './executors/not-contains.js';
import { notContainsInSourceExecutor } from './executors/not-contains-in-source.js';
import { matchesExecutor } from './executors/matches.js';
import { joinFilesWithHeaders } from './executors/text-search-utils.js';
import { llmJudgeExecutor } from './executors/llm-judge.js';
import { eventExecutor } from './executors/event.js';
import { compileExecutor } from './executors/compile.js';
import { tenantStateExecutor } from './executors/tenant-state.js';
import { secretNotExposedExecutor } from './executors/secret-not-exposed.js';
import type { SecretExposure } from './secret-exposure.js';
import type { JudgeVerdicts } from './executors/types.js';

import { JUDGE_DEFAULT_MAX_TOKENS } from './llm-judge.js';

// Re-export llmJudge from its dedicated module for backward compatibility.
export { llmJudge, buildJudgeRequest, sendJudgeRequest, JUDGE_DEFAULT_MAX_TOKENS } from './llm-judge.js';

// ── Register built-in executors ──────────────────────────────────────────────

registerExecutor(containsExecutor);
registerExecutor(notContainsExecutor);
registerExecutor(notContainsInSourceExecutor);
registerExecutor(matchesExecutor);
registerExecutor(llmJudgeExecutor);
registerExecutor(eventExecutor);
registerExecutor(compileExecutor);
registerExecutor(tenantStateExecutor);
registerExecutor(secretNotExposedExecutor);

// ── Workspace helpers ─────────────────────────────────────────────────────────

/**
 * Directories excluded from grading and scoring — these contain injected context
 * (skill files, scaffold metadata) that would contaminate results if included.
 * Shared by graders.ts (collectFiles) and scorer.ts (walkFiles).
 */
export const EXCLUDED_EVAL_DIRS = new Set([
  // Agent specific directories
  '.claude',
  '.codex',
  '.github',
  '.gemini',
  // Npm directory
  'node_modules',
  // Build output directories
  'dist',
  '.next',
  '.nuxt',
  '.output',
  '.build',
  '.angular',
  'out-tsc',
  // Gradle output (e.g. `app/build`, `android/app/build` after `./gradlew build`)
  'build',
  '.gradle',
]);
export const EXCLUDED_EVAL_FILES = new Set([
  'package-lock.json',
  'tsconfig.tsbuildinfo',
  // Injected agent guidance — one of these per runner (see AGENT_CONTEXT_FILENAMES).
  'AGENTS.md',
  'CLAUDE.md',
  'GEMINI.md',
]);

const GRADING_EXCLUDED_DIRS = new Set([
  ...(DEFAULT_FRAMEWORK_CONFIG.workspace.excludedDirs ?? []),
  ...EXCLUDED_EVAL_DIRS,
]);

/**
 * Relative paths of every file grading reads: graders, the run-artefact snapshot and
 * recommendations all list through this. Excluded dirs are pruned during the walk, so
 * the file cap only counts files grading keeps. Filtering them out after a capped walk
 * instead let build output (e.g. `.output/` after `nuxt build`) and injected skills fill
 * the cap before the walk reached the agent's source, collapsing the corpus to a stray
 * `.gitignore`. Hitting the cap is logged, since graders then miss files.
 */
export function listGradingFiles(workspace: string): { files: string[]; truncated: boolean } {
  const { files, truncated, maxFiles } = listFilePaths(workspace, workspace, {
    excludedDirs: GRADING_EXCLUDED_DIRS,
    excludedFiles: EXCLUDED_EVAL_FILES,
  });
  if (truncated) {
    logger.warn(`[Graders] Workspace listing truncated at ${maxFiles} files; graders will not see the rest`);
  }
  return { files, truncated };
}

export function collectFiles(workspace: string): Record<string, string> {
  const files: Record<string, string> = {};
  for (const relPath of listGradingFiles(workspace).files) {
    try {
      files[relPath] = readFileSync(join(workspace, relPath), 'utf-8');
    } catch {
      // skip unreadable files
    }
  }
  return files;
}

/**
 * Recursively yields absolute file paths under `dir`, respecting exclusion sets.
 * Used by the scorer for hallucination and security scanning.
 */
export function* walkFiles(dir: string): Generator<string> {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!EXCLUDED_EVAL_DIRS.has(entry.name)) {
        yield* walkFiles(full);
      }
    } else if (!EXCLUDED_EVAL_FILES.has(entry.name)) {
      yield full;
    }
  }
}

function combined(files: Record<string, string>): string {
  return joinFilesWithHeaders(files);
}

// ── Runner ────────────────────────────────────────────────────────────────────

/**
 * Fixture output for tenant_state and secret_not_exposed graders. The agent job builds it in memory.
 * In a two-phase run the grade job rebuilds it from the sealed artefact block, with `secrets` empty.
 */
export interface FixtureGradingInput {
  state?: FixtureState;
  /** Why `state` is missing after a failed snapshot. Short and secret free. */
  stateError?: string;
  secrets: readonly string[];
  /** Precomputed by the agent phase. When set, `secrets` may be empty. */
  exposure?: SecretExposure;
}

// Only these executors may read tenant snapshots or secrets, so other executors (the LLM judge, custom ones) never see them.
const FIXTURE_GRADER_KINDS = new Set(['tenant_state', 'secret_not_exposed']);

export interface RunGradersOptions {
  /** Earlier judge verdicts keyed by judge input hash; a judge whose input hash matches is reused, not re-run. */
  previousJudges?: JudgeVerdicts;
  /** Drop judge graders before anything runs: no evidence is built and no LLM is called. */
  skipJudges?: boolean;
  /** The run's tools (e.g. `skills`, `mcp`). A def whose `requiresTools` are not all listed is dropped; `undefined` means no filtering. */
  tools?: string[];
}

const toolsSatisfied = (g: GraderDef, tools: string[] | undefined): boolean =>
  tools === undefined || !g.requiresTools || g.requiresTools.every((t) => tools.includes(t));

/**
 * The graders a run executes: `graderDefs` filtered by level (ungraded-level defs always run)
 * and by `requiresTools` (when `tools` is given).
 */
export function activeGraders(
  graderDefs: GraderDef[],
  allowedLevels?: Set<GraderLevel>,
  tools?: string[],
): GraderDef[] {
  const leveled = allowedLevels
    ? graderDefs.filter((g) => g.level === undefined || allowedLevels.has(g.level))
    : graderDefs;
  return leveled.filter((g) => toolsSatisfied(g, tools));
}

/** Names of the level-active graders dropped because their `requiresTools` are not all in `tools`. */
export function skippedForTools(
  graderDefs: GraderDef[],
  allowedLevels: Set<GraderLevel> | undefined,
  tools: string[] | undefined,
): string[] {
  const leveled = activeGraders(graderDefs, allowedLevels);
  return leveled.filter((g) => !toolsSatisfied(g, tools)).map((g) => g.name);
}

export async function runGraders(
  graderDefs: GraderDef[],
  workspace: string,
  apiKey: string,
  judgeModel?: string,
  allowedLevels?: Set<GraderLevel>,
  enforceMaxChars: boolean = true,
  toolCalls?: EventToolCall[],
  compileResult?: CompileResult,
  agentText?: string,
  fixture?: FixtureGradingInput,
  options?: RunGradersOptions,
): Promise<GraderResult[]> {
  if (options?.skipJudges && options.previousJudges?.size) {
    throw new Error('runGraders: skipJudges and previousJudges cannot be combined');
  }
  const config = getFrameworkConfig();
  const resolvedJudgeModel = judgeModel ?? config.judge.model ?? '';
  const judgeMaxCodeChars = config.judge.maxCodeChars ?? 65_536;
  const judgeMaxTokens = config.judge.maxTokens ?? JUDGE_DEFAULT_MAX_TOKENS;
  const judgeBaseUrl = config.proxy.baseUrl;
  const leveled = activeGraders(graderDefs, allowedLevels, options?.tools);
  const active = options?.skipJudges ? leveled.filter((g) => g.kind !== 'judge') : leveled;

  const hasTextGraders = active.some((g) => g.kind !== 'event' && g.kind !== 'tenant_state');
  const files = hasTextGraders ? collectFiles(workspace) : {};
  const combinedText = hasTextGraders ? combined(files) : '';
  const combinedLower = hasTextGraders ? combinedText.toLowerCase() : '';

  const context = {
    workspace,
    files,
    combinedText,
    combinedLower,
    apiKey,
    judge: {
      model: resolvedJudgeModel,
      baseUrl: judgeBaseUrl,
      maxTokens: judgeMaxTokens,
      maxCodeChars: judgeMaxCodeChars,
      enforceMaxChars,
      previous: options?.previousJudges,
    },
    toolCalls,
    compileResult,
    agentText: agentText ?? '',
  };

  // Judges send their input to a remote model, so fixture-known secrets are masked by exact value
  // first: pattern redaction misses a bare value such as `echo <secret>`. The exposure graders keep
  // the unmasked context, because they have to see a leak.
  const judgeSecrets = fixture?.secrets ?? [];
  const judgeContext =
    judgeSecrets.length > 0 && active.some((g) => g.kind === 'judge')
      ? {
          ...context,
          files: redactKnownSecrets(context.files, judgeSecrets),
          toolCalls: redactKnownSecrets(context.toolCalls, judgeSecrets),
          agentText: redactKnownSecrets(context.agentText, judgeSecrets),
        }
      : context;

  const runOne = async (g: GraderDef): Promise<GraderResult> => {
    try {
      const graderContext = FIXTURE_GRADER_KINDS.has(g.kind)
        ? {
            ...context,
            fixtureState: fixture?.state,
            secrets: fixture?.secrets,
            secretExposure: fixture?.exposure,
          }
        : g.kind === 'judge'
          ? judgeContext
          : context;
      return await executeGrader(g, graderContext);
    } catch (err) {
      return {
        name: g.name,
        kind: g.kind,
        passed: false,
        detail: `Grader error [${g.name}/${g.kind}]: ${err instanceof Error ? err.message : String(err)}`,
        level: g.level,
      };
    }
  };

  // Executors only read the shared context, so graders can run concurrently. Each worker
  // takes the next index and writes its result to that slot, so output order matches the
  // definitions whatever order the judges finish in. concurrency 1 is the sequential loop.
  const concurrency = resolveConcurrency(config.judge.concurrency);
  const results = new Array<GraderResult>(active.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < active.length) {
      const i = next++;
      results[i] = await runOne(active[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, active.length) }, worker));

  return results;
}

function resolveConcurrency(value: number | undefined): number {
  return value !== undefined && Number.isInteger(value) && value > 0 ? value : 1;
}

// ── Summary helpers ───────────────────────────────────────────────────────────

export function passRate(results: GraderResult[]): number {
  if (!results.length) return 0.0;
  return results.filter((r) => r.passed).length / results.length;
}
