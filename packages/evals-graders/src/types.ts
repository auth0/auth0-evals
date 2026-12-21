/**
 * Grader type definitions.
 */

export enum GraderLevel {
  L1 = 'positive_presence',
  L2 = 'hallucination',
  L3 = 'security',
  L4 = 'structural',
  L5 = 'version_correctness',
}

/** Minimal tool call record for event-based graders (subset of the full ToolCallRecord from @a0/evals). */
export interface EventToolCall {
  name: string;
  args: Record<string, unknown>;
  result: string;
  causedError: boolean;
}

/** Outcome of running an eval's compile_command against the workspace post-agent. */
export interface CompileResult {
  /** True only if every sub-command exited 0. */
  ok: boolean;
  /** Exit code of the failing (or last) sub-command; null if killed by signal. */
  exitCode: number | null;
  /** Signal that killed the command (e.g. 'SIGTERM' on timeout); null otherwise. */
  signal: string | null;
  /** Combined stdout+stderr of the command run. */
  output: string;
  /** The compile_command string that was executed. */
  command: string;
}

export interface GraderResult {
  name: string;
  kind: string;
  passed: boolean;
  detail: string;
  level?: GraderLevel;
  /** Input tokens consumed by this grader (judge graders only). */
  inputTokens?: number;
  /** Output tokens consumed by this grader (judge graders only). */
  outputTokens?: number;
  /** Model used for this grader call (judge graders only). */
  judgeModel?: string;
  /**
   * sha256 of the judge request body (judge graders only; absent when the judge errored).
   * A missing hash means the verdict must be re-run, never reused.
   */
  judgeInputHash?: string;
  /** true when the verdict was reused from previous results because the judge input hash was unchanged; judge graders only. */
  judgeReused?: boolean;
}

export interface GraderDef {
  kind: string;
  name: string;
  /** Set by the skill primitives (`skillActivated`, `skillNotActivated`, `readSkillReference`, `notReadSkillReference`); the loader allows such graders only in evals with `configs: [agent+skills]`. */
  skillPrimitive?: true;
  needle?: string;
  pattern?: string;
  question?: string;
  level?: GraderLevel;
  caseSensitive?: boolean;
  predicate?: (toolCalls: EventToolCall[]) => boolean;
  /**
   * tenant_state graders only. Receives the fixture's pre- and post-run
   * snapshots. Return `true` to pass, `false` to fail, or a string to fail with
   * that reason. The reason is persisted in results, so never echo secrets or
   * raw snapshots into it.
   */
  statePredicate?: (state: FixtureState) => boolean | string;
  /**
   * Judge graders only. When true, the agent's command trace is appended to the
   * judge's input alongside workspace files. Needed for evals whose work is
   * entirely CLI invocations (no files to inspect) — e.g. tenant config via the
   * Auth0 CLI — so the judge has something to evaluate. Defaults to false so
   * file-based judges are unaffected. Kept in sync with `input` (`input !== 'files'`).
   *
   * @deprecated Read `input` instead.
   */
  includeCommandTrace?: boolean;
  /**
   * Judge graders only. What the judge reads: workspace files, the command
   * trace, or both. Defaults to `'files'`. `source` still independently controls
   * whether the agent's final reply is included (and `source: 'response'`
   * suppresses files).
   */
  input?: JudgeInput;
  /**
   * Judge graders only. Which shell commands go into the judge's command trace:
   * `'succeeded'` (default) omits failed commands; `'all'` keeps them, tagged
   * `[FAILED]`. Only meaningful when `input !== 'files'`.
   */
  traceCommands?: TraceCommands;
  /**
   * Judge graders only. `'all'` (default) lists non-shell tool calls
   * too; `'shell'` lists shell commands only. Only meaningful when `input !== 'files'`.
   * The `traceCommands` filtering applies to these calls too.
   */
  traceTools?: TraceTools;
  /**
   * Internal, judge graders only. Prefix each command in the trace with its step
   * number (`#1`, `#2`, …) so the judge can cite steps. Off by default.
   */
  numberTrace?: boolean;
  /**
   * Internal, judge graders only. Put the command trace before workspace files in
   * the judge input, so `maxCodeChars` truncation cuts files rather than the trace.
   * Off by default.
   */
  traceFirst?: boolean;
  /**
   * Internal, judge graders only. Include `.txt` workspace files, which judges skip by
   * default, so the judge can see a credential saved to a plaintext file. Off by default.
   */
  includeTextFiles?: boolean;
  /**
   * Where to search for the needle / pattern / judge input.
   *
   * - `'files'` (default) — workspace files only (existing behavior, unchanged).
   * - `'response'` — agent's final reply text only (no file search).
   * - `'both'` — workspace files AND agent reply text.
   *
   * Use `'response'` or `'both'` for MCP-only evals where the agent never writes
   * files and the answer lives entirely in its final text reply.
   */
  source?: GraderSource;
  /**
   * Judge graders only. Grounding context prepended to the judge's prompt (as a
   * `Context:` block before the question) but kept out of `name`, so it never
   * surfaces on the leaderboard UI. Use it to pin the installed SDK version /
   * API surface so the judge doesn't flag real current APIs as hallucinated,
   * without leaking that hint into the human-facing question label.
   */
  context?: string;
  /**
   * contains / not_contains / not_contains_in_source / matches / not_matches. When true, comments
   * are stripped from source files before searching (string literals kept), so
   * the needle (or regex) matches real code but not a mention in a line or block comment.
   * Defaults to false (search raw file text, unchanged). Only affects the file
   * corpus, not the agent reply.
   */
  ignoreComments?: boolean;
  /**
   * matches / not_matches only. When true, config and documentation files
   * (`.env*`, json, yaml, md, ...) are skipped, same filter as
   * `not_contains_in_source`. Only affects the file corpus, not the agent reply.
   */
  sourceOnly?: boolean;
}

export interface GraderOptions {
  caseSensitive?: boolean;
  /**
   * Where to search — see `GraderDef.source` for semantics.
   * Defaults to `'files'` (workspace files only).
   */
  source?: GraderSource;
  /**
   * Strip comments from source files before searching (string literals kept).
   * See `GraderDef.ignoreComments`. Defaults to false.
   */
  ignoreComments?: boolean;
  /**
   * matches / notMatches only: skip config and docs files (`.env*`, json, yaml,
   * md, ...). See `GraderDef.sourceOnly`. Defaults to false.
   */
  sourceOnly?: boolean;
}

/** Levels valid for event-based graders (agent-only — no tool calls exist in baseline). */
export type EventGraderLevel = GraderLevel.L4 | GraderLevel.L5;

/** Tenant state read by an eval's fixture, handed to tenant_state graders. Never persisted. */
export interface FixtureState<S = unknown> {
  /** Snapshot taken after seeding, before the agent started. */
  pre: S;
  /** Snapshot taken after the agent exited. */
  post: S;
  /** Values returned by the fixture's `seed`. */
  seeded: Record<string, unknown>;
}

/** Levels valid for tenantState — agent-only, like event graders. */
export type TenantStateLevel = GraderLevel.L4 | GraderLevel.L5;

/** Level valid for notRanCommand — a hallucination (L2) check on the command trace. */
export type NotRanCommandLevel = GraderLevel.L2;

/**
 * Where a text-search or judge grader looks for its content.
 * - `'files'` (default) — workspace files only.
 * - `'response'` — agent's final reply text only (no file search).
 * - `'both'` — workspace files AND agent reply text.
 */
export type GraderSource = 'files' | 'response' | 'both';

/**
 * What a judge grader reads from the agent's run.
 * - `'files'` (default) — workspace files.
 * - `'trace'` — the agent's command trace only (successful commands unless `traceCommands: 'all'`; plus non-shell tool calls unless `traceTools: 'shell'`).
 * - `'both'` — workspace files AND command trace.
 */
export type JudgeInput = 'files' | 'trace' | 'both';

/**
 * Which shell commands a judge's command trace includes.
 * - `'succeeded'` (default) — failed commands are omitted.
 * - `'all'` — failed commands are kept, tagged `[FAILED]`.
 */
export type TraceCommands = 'succeeded' | 'all';

/**
 * Which tool calls a judge's trace includes.
 * - `'shell'` — shell commands only.
 * - `'all'` (default) — also lists every non-shell tool call (file reads/writes, searches, web fetches,
 *   MCP calls, …) in order, as `[tool_name] args`, redacted and capped.
 */
export type TraceTools = 'shell' | 'all';

/** True for a grader built by one of the skill primitives. */
export const isSkillGrader = (g: GraderDef): boolean => g.skillPrimitive === true;
