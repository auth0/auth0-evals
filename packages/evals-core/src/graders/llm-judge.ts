/**
 * LLM judge implementation.
 *
 * Extracted into its own module to avoid circular dependencies between
 * engine.ts and executors/llm-judge.ts.
 */

import { createHash } from 'node:crypto';

import { JudgeError, LlmApiError } from '../errors.js';
import { withRetry } from '../utils/retry.js';
import { logger } from '../utils/logger.js';
import { SYSTEM_PROMPT, USER_TEMPLATE } from './prompts.generated.js';

// ── LLM Judge ─────────────────────────────────────────────────────────────────

/**
 * Default output budget for a judge call.
 *
 * Sized with headroom rather than to the ~150 tokens a verdict actually needs:
 * thinking-capable models (e.g. Opus 5) count reasoning tokens against
 * `max_tokens`, so a tight budget truncates the response before its final
 * yes/no line. The judge disables thinking, but this also covers proxies that
 * ignore that flag.
 */
export const JUDGE_DEFAULT_MAX_TOKENS = 4096;

export interface LlmJudgeOptions {
  question: string;
  /**
   * Optional grounding context prepended to the question as a `Context:` block.
   * Kept separate from `question` so it can be excluded from the leaderboard UI
   * (which renders the grader name/question), while the judge still sees it.
   */
  context?: string;
  code: string;
  apiKey: string;
  model: string;
  baseUrl: string;
  maxTokens?: number;
  enforceMaxChars?: boolean;
  maxCodeChars?: number;
}

export interface LlmJudgeResult {
  passed: boolean;
  detail: string;
  inputTokens: number;
  outputTokens: number;
  /** sha256 (hex) of the exact request body sent to the judge. See {@link buildJudgeRequest}. */
  judgeInputHash: string;
}

/** The judge request body and its fingerprint. */
export interface JudgeRequest {
  /** JSON request body, sent verbatim as the fetch body. */
  payload: string;
  /**
   * sha256 (hex) of `payload`: model, max_tokens, thinking, system prompt and the user prompt
   * (context, question and the final, possibly truncated, corpus). `apiKey` and `baseUrl` are not
   * part of the payload, so they do not affect it.
   */
  judgeInputHash: string;
}

/**
 * Builds the judge request without calling the LLM. The hash is computed over the same string
 * `llmJudge` sends, so a regrade can recompute it offline and compare it with a recorded one.
 *
 * @throws JudgeError when `model` or `baseUrl` is missing.
 */
export function buildJudgeRequest(
  opts: Pick<
    LlmJudgeOptions,
    'question' | 'context' | 'code' | 'model' | 'baseUrl' | 'maxTokens' | 'enforceMaxChars' | 'maxCodeChars'
  >,
): JudgeRequest {
  const { question, context, code, model, baseUrl, enforceMaxChars = true } = opts;
  // Prepend grounding context (if any) before the question. The judge sees it;
  // the leaderboard UI renders only the grader name, so it stays hidden there.
  const promptQuestion = context ? `Context: ${context}\n\n${question}` : question;
  const judgeMaxCodeChars = opts.maxCodeChars ?? 65_536;
  const judgeMaxTokens = opts.maxTokens ?? JUDGE_DEFAULT_MAX_TOKENS;

  if (!model) {
    throw new JudgeError(
      '(none)',
      'No judge model configured. Pass model in LlmJudgeOptions, or configure judge.model in eval.config.js and use runGraders().',
    );
  }
  if (!baseUrl) {
    throw new JudgeError(
      model,
      'No proxy base URL configured. Pass baseUrl in LlmJudgeOptions, or configure proxy.baseUrl in eval.config.js and use runGraders().',
    );
  }

  const system = SYSTEM_PROMPT;
  // Truncate rather than throw. An oversized corpus is an infrastructure limit, not a defect in
  // the agent's output, so throwing scored correct solutions as grader failures — a large scaffold
  // could fail every judge in an eval without the model ever being asked.
  let judgeCode = code;
  if (code.length > judgeMaxCodeChars) {
    if (enforceMaxChars) {
      // Clamp the notice as well: with a limit shorter than the notice itself, appending it
      // whole would push the result back over the budget we are enforcing.
      const notice = `\n\n… (truncated at ${judgeMaxCodeChars} chars; ${code.length} chars total)`.slice(
        0,
        judgeMaxCodeChars,
      );
      judgeCode = code.slice(0, judgeMaxCodeChars - notice.length) + notice;
    }
    logger.warn(
      `[judge] Code corpus exceeds limit (${code.length} > ${judgeMaxCodeChars} chars) — ` +
        (enforceMaxChars ? 'truncating' : 'proceeding anyway'),
    );
  }
  // Use function replacers so `question`/`code` are inserted verbatim. A string
  // replacement would interpret `$&`, `` $` ``, `$'`, and `$1` specially, and
  // since `code` is untrusted agent output this would silently corrupt the prompt.
  const user = USER_TEMPLATE.replace('{question}', () => promptQuestion).replace('{code}', () => judgeCode);

  // The judge hits the /chat/completions endpoint, which serves models under
  // their plain alias, so the model is sent as-is (no Bedrock ID mapping).
  //
  // `thinking: disabled` is deliberate. Claude Opus 5 runs adaptive thinking by
  // default, and `max_tokens` caps thinking *plus* visible text together — so
  // reasoning tokens ate the budget and the response was cut off before the
  // final verdict line, failing correct solutions. The judge only needs 1-3
  // sentences plus a yes/no, so the whole budget should go to visible output.
  //
  // It also keeps the grading instrument stable: every judge verdict recorded
  // before Opus 5 came from a non-thinking judge (Opus 4.8 did not think unless
  // asked), so disabling it here keeps old and new eval scores comparable.
  //
  // Careful if you add `output_config.effort`: Opus 5 only accepts
  // `thinking: disabled` at effort `high` or lower, and rejects `xhigh`/`max`
  // with a 400 — validated per request. We send no effort, so the default
  // (`high`) applies and this is in bounds.
  const payload = JSON.stringify({
    model,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    max_tokens: judgeMaxTokens,
    thinking: { type: 'disabled' },
  });

  return { payload, judgeInputHash: createHash('sha256').update(payload).digest('hex') };
}

/** Builds the judge request from `opts` and sends it. */
export async function llmJudge(opts: LlmJudgeOptions): Promise<LlmJudgeResult> {
  const { apiKey, model, baseUrl, maxTokens } = opts;
  return sendJudgeRequest(buildJudgeRequest(opts), { apiKey, baseUrl, model, maxTokens });
}

/**
 * Sends a request built by {@link buildJudgeRequest} and parses the verdict. `model` and
 * `maxTokens` only label errors; they must match what the request was built with.
 *
 * @throws JudgeError on transport failure, truncation or an unparseable verdict.
 */
export async function sendJudgeRequest(
  request: JudgeRequest,
  opts: { apiKey: string; baseUrl: string; model: string; maxTokens?: number },
): Promise<LlmJudgeResult> {
  const { apiKey, model, baseUrl } = opts;
  const judgeMaxTokens = opts.maxTokens ?? JUDGE_DEFAULT_MAX_TOKENS;
  const { payload, judgeInputHash } = request;

  try {
    const data = await withRetry(async () => {
      const resp = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: payload,
        signal: AbortSignal.timeout(30_000),
      });

      if (!resp.ok) {
        const body = await resp.text();
        throw new LlmApiError(resp.status, body);
      }

      return (await resp.json()) as Record<string, unknown>;
    });
    const choices = data.choices as Record<string, unknown>[] | undefined;
    const message = choices?.[0]?.message as Record<string, unknown> | undefined;
    const finishReason = choices?.[0]?.finish_reason as string | undefined;
    const answer = ((message?.content as string | undefined) ?? '').trim();

    // Distinguish a response the provider cut off at the token ceiling from a
    // genuinely malformed one. Reporting truncation as an "unexpected verdict"
    // is actively misleading — it looks like the judge disagreed when in fact
    // it never got to answer. Checked before the empty-answer branch because a
    // model that spent the whole budget on reasoning returns no visible text at
    // all, which would otherwise surface as a bare "empty response from LLM".
    const wasTruncated = finishReason === 'length' || finishReason === 'max_tokens';
    const reportTruncated = (): never => {
      throw new JudgeError(
        model,
        `response truncated at the ${judgeMaxTokens}-token limit before a verdict was emitted — ` +
          `raise judge.maxTokens.${answer ? ` Partial response: ${answer}` : ' No visible output was returned.'}`,
      );
    };

    if (!answer) {
      if (wasTruncated) reportTruncated();
      throw new JudgeError(model, 'empty response from LLM');
    }
    const lines = answer
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    const lastLine = lines[lines.length - 1]!.toLowerCase();
    // Some models wrap the verdict in markdown or quotes (`**yes**`, `> no`); strip that leading decoration.
    const m = /^(yes|no)\b/.exec(lastLine.replace(/^[*_`#>"'\s]+/, ''));
    if (!m) {
      if (wasTruncated) reportTruncated();
      throw new JudgeError(model, `unexpected verdict ${JSON.stringify(lastLine)}: ${answer}`);
    }

    const usage = data.usage as Record<string, number> | undefined;
    const inputTokens = usage?.prompt_tokens ?? usage?.input_tokens ?? 0;
    const outputTokens = usage?.completion_tokens ?? usage?.output_tokens ?? 0;

    return { passed: m[1] === 'yes', detail: `Judge (${model}): ${answer}`, inputTokens, outputTokens, judgeInputHash };
  } catch (e) {
    if (e instanceof JudgeError) throw e;
    throw new JudgeError(model, String(e));
  }
}
