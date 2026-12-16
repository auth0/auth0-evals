/**
 * Grader executor interface and context types.
 *
 * Each executor handles one or more grader `kind` values. The registry maps
 * kinds to executors and dispatches grader evaluation through them.
 */

import type { GraderDef, GraderResult, EventToolCall, CompileResult, FixtureState } from '@a0/evals-graders';
import type { SecretExposure } from '../secret-exposure.js';

/** A recorded judge verdict that can be reused when the judge input is unchanged. */
export interface PriorJudgeVerdict {
  passed: boolean;
  detail: string;
}

/** Previous judge verdicts keyed by judge input hash. */
export type JudgeVerdicts = ReadonlyMap<string, PriorJudgeVerdict>;

/**
 * Context passed to every executor. Each executor uses what it needs:
 * - Text-search executors use `files` / `combinedText`
 * - LLM judge uses `files`, `apiKey`, and `judge.*` (all resolved from FrameworkConfig
 *   by the caller before building this context)
 */
export interface GraderContext {
  /** Absolute path to the workspace directory. */
  workspace: string;
  /** Workspace file contents keyed by relative path. */
  files: Record<string, string>;
  /** All files concatenated with `// FILE: <path>` headers — precomputed for text search. */
  combinedText: string;
  /** Lowercase version of combinedText — precomputed for case-insensitive search. */
  combinedLower: string;
  /** API key for LLM calls (judge, future remote graders). */
  apiKey?: string;
  /** Judge-specific configuration. Only required when judge graders are present. */
  judge?: {
    /** Resolved judge model identifier. */
    model: string;
    /** Proxy base URL for the judge LLM API call. */
    baseUrl: string;
    /** Maximum tokens for judge response. */
    maxTokens: number;
    /** Maximum code characters for judge input. */
    maxCodeChars: number;
    /** Whether to enforce the max chars limit (throws vs warns). */
    enforceMaxChars: boolean;
    /** Verdicts from earlier results, keyed by judge input hash. A hit skips the LLM call. */
    previous?: JudgeVerdicts;
  };
  /** Tool call trace from the agent run — used by event-based graders. */
  toolCalls?: EventToolCall[];
  /** Result of running the eval's compile_command post-agent — used by the compile grader. */
  compileResult?: CompileResult;
  /** Final reply text from the agent. Empty string in baseline mode or when no reply was captured. */
  agentText: string;
  /** Tenant snapshots from the eval's fixture — used by tenant_state graders. Undefined without a fixture. */
  fixtureState?: FixtureState;
  /** Secrets the agent must never expose — used by secret_not_exposed graders. */
  secrets?: readonly string[];
  /**
   * Exposure the agent phase already worked out, used when raw secrets are not available
   * (grade phase from an artefact). Takes precedence over `secrets`.
   */
  secretExposure?: SecretExposure;
}

/**
 * A grader executor handles evaluation for one or more grader kinds.
 */
export interface GraderExecutor {
  /** The grader kind this executor handles. */
  readonly kind: string;
  /** Execute a single grader definition against the given context. */
  execute(def: GraderDef, context: GraderContext): Promise<GraderResult>;
}
