/**
 * LLM judge grader executor.
 *
 * Handles: judge.
 */

import type { GraderDef, GraderResult, EventToolCall, TraceCommands, TraceTools } from '@a0/evals-graders';
import type { GraderContext, GraderExecutor } from './types.js';
import { buildJudgeRequest, sendJudgeRequest } from '../llm-judge.js';
import { logger } from '../../utils/logger.js';
import { redactArgs, redactSecrets } from '../../utils/redact.js';

/**
 * File patterns (matched against the basename) excluded from the LLM judge input.
 *
 * `tsconfig*.json` / `angular.json` are dropped to save token budget. `.env*` files
 * are dropped so credential values never reach the judge LLM — security graders verify
 * secret absence in source deterministically via `notContainsInSource`, and "wired into
 * .env" is an event-based (`wroteFile`) concern, so the judge never needs `.env` content.
 *
 * `.md` / `.txt` files are dropped because agents routinely emit large standalone docs
 * (integration guides, summaries, checklists) that are not source code. They inflate the
 * corpus — sometimes past `maxCodeChars`, which fails the judge outright — while adding no
 * signal the judge needs. A judge that sets `includeTextFiles` still reads `.txt` files.
 *
 * Binaries and generated native project files are dropped for the same reason: the workspace
 * walker reads every file as UTF-8, so a bare React Native scaffold otherwise feeds the judge
 * `gradle-wrapper.jar` and the launcher PNGs as mojibake — ~115KB of its ~172KB corpus, which
 * pushed it 5x past `maxCodeChars`. Note that `.plist`, `.xml`, and `.gradle` are deliberately
 * NOT excluded: judges assert on `Info.plist` (CFBundleURLTypes), `AndroidManifest.xml`, and
 * `app/build.gradle` (manifestPlaceholders).
 */
const CREDENTIAL_ENV_PATTERN = /^\.env(\..*)?$/;

const JUDGE_EXCLUDED_PATTERNS = [
  /^tsconfig(\.\w+)?\.json$/,
  /^angular\.json$/,
  /^tsconfig\.tsbuildinfo$/,
  /\.md$/i,
  CREDENTIAL_ENV_PATTERN,
  /\.(?:jar|png|jpe?g|gif|ico|webp|svg|ttf|otf|woff2?|keystore|jks)$/i,
  /\.(?:pbxproj|storyboard|xib|xcscheme|xcworkspacedata|lock)$/i,
  /^gradlew(\.bat)?$/,
];

/** Directory paths (matched against the relative path) excluded from the LLM judge input — large Android build artifacts. */
const JUDGE_EXCLUDED_DIRS = ['.gradle', 'app/build'];

const TEXT_FILE_PATTERN = /\.txt$/i;

/** True when the basename of `relPath` is `.env` or `.env.*`. */
function isCredentialEnvFile(relPath: string): boolean {
  return CREDENTIAL_ENV_PATTERN.test(relPath.split('/').pop()!);
}

export function isJudgeExcluded(relPath: string, opts: { includeTextFiles?: boolean } = {}): boolean {
  const basename = relPath.split('/').pop()!;
  if (JUDGE_EXCLUDED_PATTERNS.some((p) => p.test(basename))) return true;
  if (!opts.includeTextFiles && TEXT_FILE_PATTERN.test(basename)) return true;
  return JUDGE_EXCLUDED_DIRS.some((dir) => relPath === dir || relPath.startsWith(dir + '/'));
}

// Tool names that represent shell execution across runners (Claude: run_command, Gemini: bash).
const RUN_COMMAND_NAMES = new Set(['run_command', 'bash']);

// Caps one non-shell call's rendered args. A typical Auth0 MCP mutation is 300-800 chars of
// compact JSON, so it is seen whole; 50 capped calls (~50K) still fit under the default 65,536
// maxCodeChars.
const TOOL_ARGS_MAX_CHARS = 1000;
const WRITE_CONTENT_PREVIEW_CHARS = 500;
const WRITE_TOOL_NAMES = new Set(['write_file', 'todo_write']);
const FLAT_ARG_TOOL_NAMES = new Set(['read_file', 'list_files', 'fetch_url', 'ask_user', 'skill', 'todo_read']);

const FULL_TRACE_HEADER_SUCCEEDED = [
  '// COMMAND AND TOOL TRACE (shell commands and other tool calls the agent made, in order). Only',
  "// calls the agent's runner reported as successful are listed — calls it reported as failed",
  '// (non-zero exit, tool error, timeout/cancellation, or no result) are omitted. A line that',
  '// starts with [tool_name] is a non-shell tool call (file read, file write or edit, file search,',
  '// web fetch, MCP call, …) followed by its arguments; every other line is a shell command. A file',
  '// write or edit shows the path and the start of the new content (the replaced text is not',
  '// recorded); long arguments are cut, and a cut is marked (+N chars). Output is NOT captured, so',
  '// the absence of output is not evidence a call did nothing. Each command runs in its own shell,',
  "// so an id assigned as a literal in a later command is a value read from an earlier command's",
  '// output, not a fabricated one.',
].join('\n');

const FULL_TRACE_HEADER_ALL = [
  '// COMMAND AND TOOL TRACE (every shell command and other tool call the agent made, in order). A',
  "// line prefixed [FAILED] was reported as failed by the agent's runner (non-zero exit, tool",
  '// error, timeout/cancellation, or no result) and may have had no effect; unprefixed lines were',
  '// reported as successful. A line that starts with [tool_name] (after any [FAILED] prefix) is a',
  '// non-shell tool call (file read, file write or edit, file search, web fetch, MCP call, …)',
  '// followed by its arguments; every other line is a shell command. A file write or edit shows the',
  '// path and the start of the new content (the replaced text is not recorded); long arguments are',
  '// cut, and a cut is marked (+N chars). Output is NOT captured, so the absence of output is not',
  '// evidence a call did nothing. Each command runs in its own shell, so an id assigned as a',
  "// literal in a later command is a value read from an earlier command's output, not a fabricated",
  '// one.',
].join('\n');

const FULL_TRACE_NUMBERING_NOTE =
  '\n// Each line is prefixed with its step number (#1, #2, …); cite steps by that number.';

// N counts redacted chars, so the original secret length is never revealed.
function capText(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max)} (+${s.length - max} chars)`;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/**
 * Renders one non-shell tool call as a single physical line, or `''` to drop it. Args are
 * redacted before they are capped, so a cut can never expose part of a secret. `args` is typed
 * as a record but may be a string, null or an array at runtime (Copilot passes raw arguments).
 */
function renderToolCall(tc: EventToolCall): string {
  // Tool names are identifiers from the runner's tool registry, not credential values. Redacting
  // them turns long MCP names (40+ chars, e.g. mcp__auth0-hosted-mcp__auth0_list_applications)
  // into `[REDACTED SECRET]`.
  const name = tc.name || 'unknown';
  const args: unknown = tc.args;
  const head = `[${name}]`;

  if (WRITE_TOOL_NAMES.has(tc.name)) {
    const rec = isRecord(args) ? args : {};
    const path = redactSecrets(String(rec.path ?? ''));
    const rawContent = String(rec.content ?? '');
    let line = `${head} path=${path}`;
    // Redaction misses some secret formats, so credential env file content is never shown.
    if (rawContent.length > 0 && isCredentialEnvFile(String(rec.path ?? ''))) {
      return `${line} content=(withheld: credential file, ${rawContent.length} chars)`;
    }
    const content = redactSecrets(rawContent);
    if (content.length > 0) {
      line += ` content=${JSON.stringify(content.slice(0, WRITE_CONTENT_PREVIEW_CHARS))}`;
      if (content.length > WRITE_CONTENT_PREVIEW_CHARS) {
        line += ` (+${content.length - WRITE_CONTENT_PREVIEW_CHARS} chars)`;
      }
    }
    return line;
  }

  if (FLAT_ARG_TOOL_NAMES.has(tc.name) && isRecord(args)) {
    const joined = redactSecrets(
      Object.entries(redactArgs(args))
        .map(([k, v]) => `${k}=${typeof v === 'string' && /^[^\s"]*$/.test(v) ? v : JSON.stringify(v)}`)
        .join(' '),
    );
    return joined.length > 0 ? `${head} ${capText(joined, TOOL_ARGS_MAX_CHARS)}` : head;
  }

  let body = '';
  if (isRecord(args)) {
    if (Object.keys(args).length > 0) body = redactSecrets(JSON.stringify(redactArgs(args)));
  } else if (typeof args === 'string') {
    body = redactSecrets(args);
  } else if (args !== null && args !== undefined) {
    body = redactSecrets(JSON.stringify(args) ?? '');
  }
  return body.length > 0 ? `${head} ${capText(body, TOOL_ARGS_MAX_CHARS)}` : head;
}

/** The `tools: 'all'` form of {@link formatCommandTrace}: shell commands and other tool calls, in order. */
function formatFullTrace(toolCalls: EventToolCall[], opts: { commands?: TraceCommands; numbered?: boolean }): string {
  const mode = opts.commands ?? 'succeeded';
  const lines = toolCalls
    .filter((tc) => mode === 'all' || !tc.causedError)
    .map((tc) => ({
      text: RUN_COMMAND_NAMES.has(tc.name)
        ? redactSecrets(String((isRecord(tc.args) ? tc.args.command : undefined) ?? '').trim())
        : renderToolCall(tc),
      failed: tc.causedError === true,
    }))
    .filter((l) => l.text.length > 0)
    .map((l) => (mode === 'all' && l.failed ? `[FAILED] ${l.text}` : l.text))
    .map((l, i) => (opts.numbered ? `#${i + 1} ${l}` : l));
  if (lines.length === 0) return '';
  const header = mode === 'all' ? FULL_TRACE_HEADER_ALL : FULL_TRACE_HEADER_SUCCEEDED;
  return `${header}${opts.numbered ? FULL_TRACE_NUMBERING_NOTE : ''}\n${lines.join('\n')}`;
}

/**
 * Render the agent's shell commands as a judge-input section. Used only when a
 * judge opts in via `input: 'trace' | 'both'` — for evals whose artifact is CLI
 * invocations (no files to inspect).
 *
 * `opts.commands` controls which commands appear:
 * - `'succeeded'` (default): only commands the runner reported as successful, so the
 *   judge sees the commands that actually took effect. Failed commands are omitted.
 * - `'all'`: every command in original order, with failed ones prefixed `[FAILED] `,
 *   for judges that must see failed attempts (e.g. to penalise a failed-then-abandoned
 *   step or confirm a retry).
 *
 * `opts.numbered` prefixes each listed command with its step number (`#1`, `#2`, …),
 * counted after filtering, so the judge can cite steps.
 *
 * `opts.tools` controls which tools appear. `'shell'` (the default of this helper; the judge
 * default in {@link buildJudgeEvidence} is `'all'`) lists shell commands only. `'all'` also lists every non-shell tool call (`[tool_name] args`), interleaved in order
 * with the shell commands; see {@link formatFullTrace}.
 *
 * `causedError` is each runner's own failure signal: Claude tool `is_error`, Codex
 * non-zero `exit_code`, Gemini `status !== 'success'` / cancelled, Copilot
 * `success !== true`; calls with no result (orphaned) count as failed.
 *
 * Credential values are masked before the trace leaves the machine, and the marker
 * left behind is what a security judge reads: it says a secret occupied that
 * position without sending the value to the proxy.
 *
 * The header spells out two properties of this format, because a judge that has to
 * infer them gets them wrong: which commands are listed (and how failures are shown),
 * and that command output is not shown. A judge asked to confirm an end state read a
 * later command re-declaring an id literal as evidence the agent had fabricated it,
 * when it was the id the previous command printed, carried across a shell boundary.
 */
export function formatCommandTrace(
  toolCalls: EventToolCall[],
  opts: { commands?: TraceCommands; numbered?: boolean; tools?: TraceTools } = {},
): string {
  if (opts.tools === 'all') return formatFullTrace(toolCalls, opts);
  const mode = opts.commands ?? 'succeeded';
  const commands = toolCalls
    .filter((tc) => RUN_COMMAND_NAMES.has(tc.name) && (mode === 'all' || !tc.causedError))
    .map((tc) => ({ text: redactSecrets(String(tc.args.command ?? '').trim()), failed: tc.causedError === true }))
    .filter((cmd) => cmd.text.length > 0)
    .map((cmd) => (mode === 'all' && cmd.failed ? `[FAILED] ${cmd.text}` : cmd.text))
    .map((cmd, i) => (opts.numbered ? `#${i + 1} ${cmd}` : cmd));
  if (commands.length === 0) return '';
  const header =
    mode === 'all'
      ? '// COMMAND TRACE (every shell command the agent ran, in order). A command prefixed [FAILED]\n' +
        "// was reported as failed by the agent's runner (non-zero exit, tool error, timeout/\n" +
        '// cancellation, or no result) and may have had no effect; unprefixed commands were reported\n' +
        '// as successful. Output is NOT captured, so the absence of output is not evidence a command\n' +
        '// did nothing. Each command runs in its own shell, so an id assigned as a literal in a later\n' +
        "// command is a value read from an earlier command's output, not a fabricated one."
      : "// COMMAND TRACE (shell commands the agent ran, in order). Only commands the agent's\n" +
        '// runner reported as successful are listed — commands it reported as failed (non-zero\n' +
        '// exit, tool error, timeout/cancellation, or no result) are omitted. Their output is NOT\n' +
        '// captured, so the absence of output is not evidence a command did nothing. Each command\n' +
        '// runs in its own shell, so an id assigned as a literal in a later command is a value read\n' +
        "// from an earlier command's output, not a fabricated one.";
  const numberingNote = opts.numbered
    ? '\n// Each command is prefixed with its step number (#1, #2, …); cite steps by that number.'
    : '';
  return `${header}${numberingNote}\n${commands.join('\n')}`;
}

/** What a judge reads to answer its question, as the grader def selects it. */
export interface JudgeEvidence {
  /** Files, command trace and agent reply joined into the text sent to the judge as `code`. */
  text: string;
  /** Workspace files included in `text`, after {@link isJudgeExcluded}, in order. */
  files: [path: string, content: string][];
}

/**
 * Builds the evidence a judge reads from the run's files, command trace and final reply.
 * The executor and an offline regrade share it, so a regrade passes `buildJudgeRequest`
 * the same text the original judge was sent and gets the same `judgeInputHash`.
 *
 * Returns `undefined` for a trace-only judge when the agent ran no commands: there is
 * nothing to evaluate.
 */
export function buildJudgeEvidence(
  def: GraderDef,
  ctx: Pick<GraderContext, 'files' | 'toolCalls' | 'agentText'>,
): JudgeEvidence | undefined {
  const source = def.source ?? 'files';
  // `includeCommandTrace` is the deprecated alias, honoured for defs built without `input`.
  const input = def.input ?? (def.includeCommandTrace ? 'both' : 'files');
  const includeFiles = source !== 'response' && input !== 'trace';
  const includeAgentReply = (source === 'response' || source === 'both') && ctx.agentText.length > 0;

  const includeTextFiles = def.includeTextFiles === true;
  const files = includeFiles
    ? Object.entries(ctx.files).filter(([k]) => !isJudgeExcluded(k, { includeTextFiles }))
    : [];
  const fileText = files.map(([k, v]) => `// FILE: ${k}\n${v}`).join('\n\n');

  // For CLI-only evals the artifact is the command trace, not files. When the
  // judge opts in, append it so there is content to evaluate; otherwise the
  // judge sees only files (unchanged behaviour for every existing judge).
  const traceText =
    input !== 'files'
      ? formatCommandTrace(ctx.toolCalls ?? [], {
          commands: def.traceCommands ?? 'succeeded',
          numbered: def.numberTrace === true,
          tools: def.traceTools ?? 'all',
        })
      : '';
  if (input === 'trace' && traceText.length === 0) return undefined;

  // For MCP-only evals the agent never writes files — include the agent's final
  // reply only when the grader explicitly opts in via source: 'response' | 'both'.
  // The reply is sent to the judge model, so credential values are masked like trace lines.
  const agentReplyText = includeAgentReply ? `// AGENT REPLY:\n${redactSecrets(ctx.agentText)}` : '';

  const parts = def.traceFirst === true ? [traceText, fileText, agentReplyText] : [fileText, traceText, agentReplyText];
  const text = parts.filter((s) => s.length > 0).join('\n\n');
  return { text, files };
}

export const llmJudgeExecutor: GraderExecutor = {
  kind: 'judge',

  async execute(def: GraderDef, ctx: GraderContext): Promise<GraderResult> {
    if (!ctx.apiKey || !ctx.judge) {
      return {
        name: def.name,
        kind: def.kind,
        passed: false,
        detail: 'Judge grader requires apiKey and judge configuration in context',
        level: def.level,
      };
    }

    const { model, baseUrl, maxTokens, maxCodeChars, enforceMaxChars } = ctx.judge;

    // A trace-only judge with no trace has nothing to evaluate; fail rather than
    // let the judge rule on empty input.
    const evidence = buildJudgeEvidence(def, ctx);
    if (!evidence) {
      return {
        name: def.name,
        kind: def.kind,
        passed: false,
        detail: 'no command trace available for judge',
        level: def.level,
      };
    }
    const { text: judgeText, files: judgeEntries } = evidence;

    logger.info(`[judge] ${judgeEntries.length} files, ${judgeText.length} chars total (limit: ${maxCodeChars})`);
    for (const [k, v] of judgeEntries) {
      logger.info(`[judge]   ${k} (${v.length} chars)`);
    }
    if (judgeText.length > maxCodeChars) {
      logger.warn(`[judge] WARNING: content exceeds limit (${judgeText.length} > ${maxCodeChars} chars)`);
    }

    const request = buildJudgeRequest({
      question: def.question!,
      context: def.context,
      code: judgeText,
      model,
      baseUrl,
      maxTokens,
      enforceMaxChars,
      maxCodeChars,
    });

    const prior = ctx.judge.previous?.get(request.judgeInputHash);
    if (prior) {
      logger.info('[judge] reused verdict (input unchanged)');
      return {
        name: def.name,
        kind: def.kind,
        passed: prior.passed,
        detail: prior.detail,
        level: def.level,
        judgeModel: model,
        judgeInputHash: request.judgeInputHash,
        judgeReused: true,
      };
    }

    const { passed, detail, inputTokens, outputTokens, judgeInputHash } = await sendJudgeRequest(request, {
      apiKey: ctx.apiKey,
      baseUrl,
      model,
      maxTokens,
    });

    return {
      name: def.name,
      kind: def.kind,
      passed,
      detail,
      level: def.level,
      inputTokens,
      outputTokens,
      judgeModel: model,
      judgeInputHash,
    };
  },
};
