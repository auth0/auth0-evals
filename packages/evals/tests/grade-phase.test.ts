/**
 * Grade-phase artefact selection and output handling (`runGradePhase`, `selectArtifacts`).
 *
 * Uses `error` artefacts, which the grade phase turns into results without loading an
 * eval or calling an LLM, so these tests exercise selection, de-duplication and the
 * output file without any network.
 */

import { TEST_CONFIG } from './setup-config.js';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { existsSync, linkSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { writeRunArtifact, readRunArtifact, findRunArtifacts, logger, setFrameworkConfig } from '@a0/evals-core';
import type { JobResult, RunArtifact, RunRecord } from '@a0/evals-core';
import { agentJobIdentity, buildJobList, loadPreviousJudges, runGradePhase, selectArtifacts } from '../src/cli/run.js';
import { loadJudgeVerdicts } from '../src/persistence/index.js';
import type { AgentType, EvalConfig } from '@a0/evals-core';
import type { GradePhaseOptions } from '../src/cli/run.js';
import { makeTmpDir } from './tmp.js';

const tmp = makeTmpDir('grade_phase_');

interface Spec {
  name: string;
  evalId?: string;
  model?: string;
  mode?: 'agent' | 'baseline';
  tools?: string[];
  agentType?: AgentType;
  createdAt: string;
  error?: string;
}

function writeError(root: string, spec: Spec): void {
  const mode = spec.mode ?? 'agent';
  writeRunArtifact(join(root, spec.name), {
    kind: 'error',
    evalId: spec.evalId ?? 'react_quickstart',
    category: 'quickstarts',
    model: spec.model ?? 'claude-sonnet-5',
    mode,
    tools: spec.tools ?? [],
    ...(mode === 'agent' ? { agentType: spec.agentType ?? 'claude-code' } : {}),
    createdAt: new Date(spec.createdAt),
    error: spec.error ?? `error from ${spec.name}`,
  });
}

function readAll(root: string): RunArtifact[] {
  return findRunArtifacts(root).map((d) => readRunArtifact(d));
}

function options(
  frameworkRoot: string,
  artifactDir: string,
  extra: Partial<GradePhaseOptions> = {},
): GradePhaseOptions {
  return {
    registry: [],
    artifactDir,
    evalIds: [],
    filters: {},
    workers: 2,
    apiKey: 'key',
    frameworkRoot,
    outputOverride: undefined,
    braintrust: false,
    ...extra,
  };
}

describe('selectArtifacts', () => {
  it('keeps only the newest artefact per eval/model/mode/tools, whatever the directory order', () => {
    const root = tmp();
    writeError(root, { name: 'z-old', createdAt: '2026-10-01T00:00:00Z' });
    writeError(root, { name: 'a-new', createdAt: '2026-10-02T00:00:00Z' });
    writeError(root, { name: 'm-other-tools', tools: ['skills'], createdAt: '2026-09-01T00:00:00Z' });
    const { selected, superseded } = selectArtifacts(readAll(root), [], {});
    expect(selected.map((a) => a.dir.split('/').pop()).sort()).toEqual(['a-new', 'm-other-tools']);
    expect(superseded.map((a) => a.dir.split('/').pop())).toEqual(['z-old']);
  });

  it('treats tool order and duplicates as the same key', () => {
    const root = tmp();
    writeError(root, { name: 'one', tools: ['mcp', 'skills'], createdAt: '2026-10-01T00:00:00Z' });
    writeError(root, { name: 'two', tools: ['skills', 'mcp', 'mcp'], createdAt: '2026-10-02T00:00:00Z' });
    expect(selectArtifacts(readAll(root), [], {}).selected.map((a) => a.dir.split('/').pop())).toEqual(['two']);
  });

  it('applies --eval, --model, --mode, --tools and --agent-type filters', () => {
    const root = tmp();
    const t = '2026-10-01T00:00:00Z';
    writeError(root, { name: 'agent-claude', createdAt: t });
    writeError(root, { name: 'agent-codex', model: 'gpt-5.6-sol', agentType: 'codex', createdAt: t });
    writeError(root, { name: 'agent-skills', tools: ['skills'], createdAt: t });
    writeError(root, { name: 'baseline', mode: 'baseline', createdAt: t });
    writeError(root, { name: 'other-eval', evalId: 'vue_quickstart', createdAt: t });
    const all = readAll(root);
    const names = (r: { selected: RunArtifact[] }): string[] => r.selected.map((a) => a.dir.split('/').pop()!).sort();

    expect(names(selectArtifacts(all, ['vue_quickstart'], {}))).toEqual(['other-eval']);
    expect(names(selectArtifacts(all, [], { models: ['gpt-5.6-sol'] }))).toEqual(['agent-codex']);
    expect(names(selectArtifacts(all, [], { modes: ['baseline'] }))).toEqual(['baseline']);
    expect(names(selectArtifacts(all, [], { agentType: 'codex' }))).toEqual(['agent-codex', 'baseline']);
    // --tools filters agent artefacts only; baseline runs never take tools.
    expect(names(selectArtifacts(all, [], { tools: ['skills'] }))).toEqual(['agent-skills', 'baseline']);
    expect(names(selectArtifacts(all, [], { modes: ['agent'], tools: [] }))).toEqual([
      'agent-claude',
      'agent-codex',
      'other-eval',
    ]);
  });
});

describe('agentJobIdentity', () => {
  const cfg: EvalConfig = { id: 'e', name: 'e', category: 'c', path: 'src/evals/c/e' };
  const models = ['claude-sonnet-5', 'gpt-5.6-sol', 'gemini-3.8-flash', 'some-other-model'];
  const agentTypes: Array<AgentType | undefined> = [undefined, 'claude-code', 'codex', 'gemini-cli', 'copilot'];

  it.each(models.flatMap((m) => agentTypes.map((t) => [m, t] as const)))(
    'matches what buildJobList records for --model %s --agent-type %s',
    (model, agentType) => {
      const [job] = buildJobList([cfg], [model], ['agent'], [], agentType);
      expect(agentJobIdentity(model, agentType)).toEqual({ agentType: job![4], model: job![1] });
    },
  );
});

describe('selectArtifacts — cross-family agent types', () => {
  it('finds the claude-code sentinel run for --agent-type claude-code --model <non-claude>', () => {
    const root = tmp();
    const t = '2026-10-01T00:00:00Z';
    writeError(root, { name: 'cc-sentinel', model: 'claude-code', agentType: 'claude-code', createdAt: t });
    writeError(root, { name: 'codex-gpt', model: 'gpt-5.6-sol', agentType: 'codex', createdAt: t });
    const all = readAll(root);
    const names = (r: { selected: RunArtifact[] }): string[] => r.selected.map((a) => a.dir.split('/').pop()!);

    expect(names(selectArtifacts(all, [], { models: ['gpt-5.6-sol'], agentType: 'claude-code' }))).toEqual([
      'cc-sentinel',
    ]);
    // Without --agent-type, a GPT model routes to codex, as it would when running jobs.
    expect(names(selectArtifacts(all, [], { models: ['gpt-5.6-sol'] }))).toEqual(['codex-gpt']);
  });
});

describe('runGradePhase', () => {
  it('names the output from an explicit --mode, like the all path', async () => {
    const frameworkRoot = tmp();
    const artifacts = join(frameworkRoot, 'art');
    writeError(artifacts, { name: 'a', createdAt: '2026-10-01T00:00:00Z' });
    const outcome = await runGradePhase(
      options(frameworkRoot, artifacts, { filters: { modes: ['baseline', 'agent'] } }),
    );
    expect(outcome.outputPath).toBe(join(frameworkRoot, 'scores-all-modes.json'));
  });

  it('ignores a broken artefact outside the filters instead of failing', async () => {
    const frameworkRoot = tmp();
    const artifacts = join(frameworkRoot, 'art');
    writeError(artifacts, { name: 'eval-a', createdAt: '2026-10-01T00:00:00Z' });
    // Readable manifest for another eval, corrupt run.json: never parsed.
    writeError(artifacts, { name: 'eval-b', evalId: 'vue_quickstart', createdAt: '2026-10-01T00:00:00Z' });
    writeFileSync(join(artifacts, 'eval-b', 'run.json'), '{corrupt');
    // Unreadable manifest: cannot be matched, so ignored when filtering.
    mkdirSync(join(artifacts, 'broken'), { recursive: true });
    writeFileSync(join(artifacts, 'broken', 'manifest.json'), '{corrupt');

    const errors = vi.spyOn(logger, 'error');
    const outcome = await runGradePhase(options(frameworkRoot, artifacts, { evalIds: ['react_quickstart'] }));
    expect(outcome.results.map((r) => r.eval_id)).toEqual(['react_quickstart']);
    // `failed` is true only because error artefacts become error results; eval-b and the
    // broken manifest are never reported as read failures.
    expect(errors.mock.calls.flat().join('\n')).not.toMatch(/Cannot read artefact/);
    errors.mockRestore();
  });

  it('fails when a selected artefact has a corrupt run.json', async () => {
    const frameworkRoot = tmp();
    const artifacts = join(frameworkRoot, 'art');
    writeError(artifacts, { name: 'a', createdAt: '2026-10-01T00:00:00Z' });
    writeFileSync(join(artifacts, 'a', 'run.json'), '{corrupt');
    const outcome = await runGradePhase(options(frameworkRoot, artifacts));
    expect(outcome).toEqual({ results: [], outputPath: undefined, failed: true });
  });

  it('grades only the newest duplicate and writes scores-<mode>.json', async () => {
    const frameworkRoot = tmp();
    const artifacts = join(frameworkRoot, 'art');
    writeError(artifacts, { name: 'run-2', createdAt: '2026-10-02T00:00:00Z', error: 'newer' });
    writeError(artifacts, { name: 'run-1', createdAt: '2026-10-01T00:00:00Z', error: 'older' });

    const outcome = await runGradePhase(options(frameworkRoot, artifacts));
    expect(outcome.results).toHaveLength(1);
    expect(outcome.outputPath).toBe(join(frameworkRoot, 'scores-agent.json'));
    const saved = JSON.parse(readFileSync(outcome.outputPath!, 'utf-8')) as Array<{ error: string }>;
    expect(saved.map((r) => r.error)).toEqual(['newer']);
    // Error results fail the phase, exactly like the `all` path.
    expect(outcome.failed).toBe(true);
  });

  it('names the output from the modes graded, after filtering', async () => {
    const frameworkRoot = tmp();
    const artifacts = join(frameworkRoot, 'art');
    writeError(artifacts, { name: 'a', createdAt: '2026-10-01T00:00:00Z' });
    writeError(artifacts, { name: 'b', mode: 'baseline', createdAt: '2026-10-01T00:00:00Z' });

    const mixed = await runGradePhase(options(frameworkRoot, artifacts));
    expect(mixed.outputPath).toBe(join(frameworkRoot, 'scores-all-modes.json'));
    const filtered = await runGradePhase(options(frameworkRoot, artifacts, { filters: { modes: ['agent'] } }));
    expect(filtered.outputPath).toBe(join(frameworkRoot, 'scores-agent.json'));
    expect(filtered.results).toHaveLength(1);
  });

  it('writes nothing (no scores-undefined.json) when every artefact is unreadable', async () => {
    const frameworkRoot = tmp();
    const bad = join(frameworkRoot, 'art', 'broken');
    mkdirSync(bad, { recursive: true });
    writeFileSync(join(bad, 'manifest.json'), '{not json');

    const outcome = await runGradePhase(options(frameworkRoot, join(frameworkRoot, 'art')));
    expect(outcome).toEqual({ results: [], outputPath: undefined, failed: true });
    expect(readdirSync(frameworkRoot).filter((f) => f.startsWith('scores-'))).toEqual([]);
  });

  it('fails without writing when filters match nothing', async () => {
    const frameworkRoot = tmp();
    const artifacts = join(frameworkRoot, 'art');
    writeError(artifacts, { name: 'a', createdAt: '2026-10-01T00:00:00Z' });
    const outcome = await runGradePhase(options(frameworkRoot, artifacts, { evalIds: ['nope'] }));
    expect(outcome.failed).toBe(true);
    expect(existsSync(join(frameworkRoot, 'scores-agent.json'))).toBe(false);
  });

  it('still grades readable artefacts when one is unreadable, and reports failure', async () => {
    const frameworkRoot = tmp();
    const artifacts = join(frameworkRoot, 'art');
    writeError(artifacts, { name: 'good', createdAt: '2026-10-01T00:00:00Z' });
    mkdirSync(join(artifacts, 'broken'), { recursive: true });
    writeFileSync(join(artifacts, 'broken', 'manifest.json'), '{}');
    const outcome = await runGradePhase(options(frameworkRoot, artifacts));
    expect(outcome.results).toHaveLength(1);
    expect(outcome.failed).toBe(true);
  });
});

// ── Regrade: --judges changed | none ─────────────────────────────────────────

const GRADERS_ABS_PATH = resolve(dirname(fileURLToPath(import.meta.url)), '../../evals-graders/dist/index.js');
const REGRADE_EVAL = 'regrade_eval';
const regradeConfig: EvalConfig = {
  id: REGRADE_EVAL,
  name: 'Regrade',
  category: 'quickstarts',
  path: `src/evals/quickstarts/${REGRADE_EVAL}`,
};

interface JudgeSpec {
  question: string;
  level?: 'L3' | 'L4';
}

/** The stub judge passes questions mentioning ALPHA and fails every other one. */
const A = 'Is ALPHA wired around the app root?';
const B = 'Is BRAVO configured with the right domain?';
const C = 'Is CHARLIE free of leaked secrets?';

/**
 * A fresh framework root holding the eval. Each call needs its own root: graders.ts is
 * imported by URL, so an edit in place would be served from the module cache.
 */
function makeRegradeRoot(judges: JudgeSpec[]): string {
  const root = tmp();
  const dir = join(root, regradeConfig.path);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'PROMPT.md'),
    `---\nid: ${REGRADE_EVAL}\ncategory: quickstarts\n---\n\n## Task\nAdd Auth0 login to the app.\n`,
  );
  const calls = judges
    .map((j) => `judge(${JSON.stringify(j.question)}${j.level ? `, GraderLevel.${j.level}` : ''})`)
    .join(',\n    ');
  writeFileSync(
    join(dir, 'graders.ts'),
    `import { contains, judge, GraderLevel } from ${JSON.stringify(pathToFileURL(GRADERS_ABS_PATH).href)};
export function defineGraders() {
  return [
    contains('Auth0Provider', { level: GraderLevel.L1 }),
    ${calls},
  ];
}
`,
  );
  return root;
}

function agentRecord(workspace: string): RunRecord {
  return {
    taskName: REGRADE_EVAL,
    model: 'claude-sonnet-5',
    sessionId: 'fixed-session',
    startTime: 100,
    endTime: 160,
    toolCalls: [],
    turnMetrics: [],
    providerErrors: [],
    inputTokens: 1000,
    outputTokens: 200,
    costUsd: 0.01,
    status: 'success',
    finalSummary: 'Added Auth0Provider around the app.',
    workspace,
  };
}

function writeAgentArtifact(artifacts: string): void {
  const workspace = tmp();
  mkdirSync(join(workspace, 'src'), { recursive: true });
  writeFileSync(join(workspace, 'src/App.tsx'), '<Auth0Provider domain="x"><App /></Auth0Provider>\n');
  writeRunArtifact(join(artifacts, 'agent'), {
    kind: 'agent',
    evalId: REGRADE_EVAL,
    category: 'quickstarts',
    model: 'claude-sonnet-5',
    mode: 'agent',
    tools: [],
    agentType: 'claude-code',
    createdAt: new Date('2026-10-01T00:00:00Z'),
    record: agentRecord(workspace),
    resolvedModel: 'claude-sonnet-5',
    workspace,
  });
}

function writeBaselineArtifact(artifacts: string): void {
  writeRunArtifact(join(artifacts, 'baseline'), {
    kind: 'baseline',
    evalId: REGRADE_EVAL,
    category: 'quickstarts',
    model: 'claude-sonnet-5',
    mode: 'baseline',
    tools: [],
    createdAt: new Date('2026-10-01T00:00:00Z'),
    responseText: 'import { Auth0Provider } from "@auth0/auth0-react"; <Auth0Provider>',
    result: {
      evalId: REGRADE_EVAL,
      model: 'claude-sonnet-5',
      mode: 'baseline',
      sessionId: 'fixed-baseline-session',
      responseText: 'import { Auth0Provider } from "@auth0/auth0-react"; <Auth0Provider>',
      inputTokens: 50,
      outputTokens: 20,
      costUsd: 0.002,
      wallTime: 3.25,
      status: 'success',
      error: '',
    },
  });
}

let judgeRequests: string[] = [];
/** Questions containing this text get a reply truncated before its verdict, as in an outage. */
let truncateRepliesFor: string | undefined;

function stubJudgeFetch(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation(async (_url: string, opts: RequestInit) => {
      const body = opts.body as string;
      judgeRequests.push(body);
      if (truncateRepliesFor && body.includes(truncateRepliesFor)) {
        return {
          ok: true,
          json: async () => ({
            choices: [{ message: { content: '' }, finish_reason: 'length' }],
            usage: { prompt_tokens: 120, completion_tokens: 1024 },
          }),
        };
      }
      const verdict = body.includes('ALPHA') ? 'yes' : 'no';
      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { content: `Reasoning.\n\n${verdict}` }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 120, completion_tokens: 7 },
        }),
      };
    }),
  );
}

interface GradedResult {
  result: JobResult;
  outputPath: string;
}

async function regrade(
  root: string,
  artifacts: string,
  out: string,
  extra: Partial<GradePhaseOptions> = {},
): Promise<GradedResult> {
  const outcome = await runGradePhase(
    options(root, artifacts, {
      registry: [regradeConfig],
      outputOverride: out,
      ...extra,
    }),
  );
  expect(outcome.failed).toBe(false);
  expect(outcome.results).toHaveLength(1);
  return { result: outcome.results[0]!, outputPath: outcome.outputPath! };
}

function graders(r: JobResult): Array<Record<string, unknown>> {
  if (!('graders' in r)) throw new Error('no graders');
  return r.graders as unknown as Array<Record<string, unknown>>;
}

function judgesOf(r: JobResult): Array<Record<string, unknown>> {
  return graders(r).filter((g) => g.kind === 'judge');
}

/** A result without the fields a reused verdict legitimately changes. */
function withoutReuse(r: JobResult): unknown {
  const copy = JSON.parse(JSON.stringify(r)) as Record<string, unknown>;
  for (const g of copy.graders as Array<Record<string, unknown>>) {
    delete g.judge_reused;
    delete g.cost_usd;
  }
  delete copy.judge_cost_usd;
  delete copy.total_cost_usd;
  return copy;
}

describe('runGradePhase — regrade only changed judges', () => {
  let infos: ReturnType<typeof vi.spyOn>;
  let warns: ReturnType<typeof vi.spyOn>;
  const logged = (spy: ReturnType<typeof vi.spyOn>): string => spy.mock.calls.flat().join('\n');

  beforeEach(() => {
    judgeRequests = [];
    truncateRepliesFor = undefined;
    stubJudgeFetch();
    // Off so the counts below cover the eval's own judges; the security judge has its own test.
    setFrameworkConfig({ ...TEST_CONFIG, recommendations: { enabled: false }, securityJudge: { enabled: false } });
    infos = vi.spyOn(logger, 'info').mockImplementation(() => {});
    warns = vi.spyOn(logger, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    setFrameworkConfig(TEST_CONFIG);
  });

  const threeJudges: JudgeSpec[] = [{ question: A, level: 'L4' }, { question: B, level: 'L4' }, { question: C }];

  it('reuses every verdict when nothing changed, with no judge requests', async () => {
    const root = makeRegradeRoot(threeJudges);
    const artifacts = join(root, 'art');
    writeAgentArtifact(artifacts);
    const first = await regrade(root, artifacts, 'first.json');
    expect(judgeRequests).toHaveLength(3);

    judgeRequests = [];
    const previousJudges = loadPreviousJudges([first.outputPath]);
    const second = await regrade(root, artifacts, 'second.json', { judges: 'changed', previousJudges });
    expect(judgeRequests).toEqual([]);
    expect(judgesOf(second.result).every((g) => g.judge_reused === true)).toBe(true);
    expect(judgesOf(second.result).every((g) => g.cost_usd === undefined)).toBe(true);
    expect(withoutReuse(second.result)).toEqual(withoutReuse(first.result));
  });

  it('re-runs only the judge whose question changed; reused failures stay failures', async () => {
    const artifacts = join(tmp(), 'art');
    writeAgentArtifact(artifacts);
    const firstRoot = makeRegradeRoot(threeJudges);
    const first = await regrade(firstRoot, artifacts, 'first.json');
    const [a1, b1, c1] = judgesOf(first.result);
    expect([a1!.passed, b1!.passed, c1!.passed]).toEqual([true, false, false]);

    judgeRequests = [];
    const editedB = 'Is BRAVO configured with the right domain and audience?';
    const secondRoot = makeRegradeRoot([
      { question: A, level: 'L4' },
      { question: editedB, level: 'L4' },
      { question: C },
    ]);
    const previousJudges = loadPreviousJudges([first.outputPath]);
    const second = await regrade(secondRoot, artifacts, 'second.json', {
      judges: 'changed',
      previousJudges,
    });

    expect(judgeRequests).toHaveLength(1);
    expect(judgeRequests[0]).toContain('BRAVO');
    const [a2, b2, c2] = judgesOf(second.result);
    expect(a2).toMatchObject({ passed: true, judge_reused: true, judge_input_hash: a1!.judge_input_hash });
    expect(c2).toMatchObject({ passed: false, judge_reused: true, judge_input_hash: c1!.judge_input_hash });
    expect(b2!.judge_reused).toBeUndefined();
    expect(b2!.judge_input_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(b2!.judge_input_hash).not.toBe(b1!.judge_input_hash);
    expect(logged(infos)).toContain('[Grade] judges: 2 reused, 1 judged, 0 errored, 0 skipped');
  });

  it('reuses and skips the security judge like any other judge', async () => {
    setFrameworkConfig({ ...TEST_CONFIG, recommendations: { enabled: false }, securityJudge: { enabled: true } });
    const root = makeRegradeRoot(threeJudges);
    const artifacts = join(root, 'art');
    writeAgentArtifact(artifacts);
    const first = await regrade(root, artifacts, 'first.json');
    expect(judgeRequests).toHaveLength(4);
    expect(judgesOf(first.result).map((g) => g.name)).toContain('Security judge');

    judgeRequests = [];
    const previousJudges = loadPreviousJudges([first.outputPath]);
    const second = await regrade(root, artifacts, 'second.json', { judges: 'changed', previousJudges });
    expect(judgeRequests).toEqual([]);
    expect(judgesOf(second.result).find((g) => g.name === 'Security judge')).toMatchObject({ judge_reused: true });

    const { result } = await regrade(root, artifacts, 'none.json', { judges: 'none' });
    expect((result as { skipped_judges?: number }).skipped_judges).toBe(4);
  });

  it('reuses the verdict after a level-only edit and scores it at the new level', async () => {
    const artifacts = join(tmp(), 'art');
    writeAgentArtifact(artifacts);
    const first = await regrade(makeRegradeRoot([{ question: B, level: 'L4' }]), artifacts, 'first.json');

    judgeRequests = [];
    const previousJudges = loadPreviousJudges([first.outputPath]);
    const second = await regrade(makeRegradeRoot([{ question: B, level: 'L3' }]), artifacts, 'second.json', {
      judges: 'changed',
      previousJudges,
    });
    expect(judgeRequests).toEqual([]);
    const [before] = judgesOf(first.result);
    const [after] = judgesOf(second.result);
    expect(before!.level).toBe('structural');
    expect(after).toMatchObject({ level: 'security', passed: false, judge_reused: true });
    expect(after!.judge_input_hash).toBe(before!.judge_input_hash);
    // The reused verdict is scored at its new level, so the Security dimension changes.
    expect(JSON.stringify((second.result as { dimensions: unknown }).dimensions)).not.toBe(
      JSON.stringify((first.result as { dimensions: unknown }).dimensions),
    );
  });

  it('reuses the holistic judge of a baseline artefact', async () => {
    const root = makeRegradeRoot([{ question: A }]);
    const artifacts = join(root, 'art');
    writeBaselineArtifact(artifacts);
    const first = await regrade(root, artifacts, 'first.json');
    expect(judgeRequests).toHaveLength(1);

    judgeRequests = [];
    const previousJudges = loadPreviousJudges([first.outputPath]);
    const second = await regrade(root, artifacts, 'second.json', { judges: 'changed', previousJudges });
    expect(judgeRequests).toEqual([]);
    expect(judgesOf(second.result)).toHaveLength(1);
    expect(judgesOf(second.result)[0]).toMatchObject({ passed: true, judge_reused: true });
    expect(withoutReuse(second.result)).toEqual(withoutReuse(first.result));
  });

  it('--judges none makes no judge requests and omits judges from graders', async () => {
    const root = makeRegradeRoot(threeJudges);
    const artifacts = join(root, 'art');
    writeAgentArtifact(artifacts);
    const { result } = await regrade(root, artifacts, 'none.json', { judges: 'none' });
    expect(judgeRequests).toEqual([]);
    expect(judgesOf(result)).toEqual([]);
    expect(graders(result).map((g) => g.kind)).toEqual(['contains']);
    expect((result as { skipped_judges?: number }).skipped_judges).toBe(3);
    expect(logged(infos)).toContain('[Grade] judges: 0 reused, 0 judged, 0 errored, 3 skipped');
  });

  it('--judges none counts only the judges active at the level set, and skips baseline judges too', async () => {
    // A and B are L4, which baseline (L1-L3) never runs, so only the holistic C is skipped.
    const root = makeRegradeRoot(threeJudges);
    const artifacts = join(root, 'art');
    writeBaselineArtifact(artifacts);
    const { result } = await regrade(root, artifacts, 'none.json', { judges: 'none' });
    expect((result as { skipped_judges?: number }).skipped_judges).toBe(1);
    expect(judgeRequests).toEqual([]);
  });

  it('does not record skipped_judges when judges run', async () => {
    const root = makeRegradeRoot(threeJudges);
    const artifacts = join(root, 'art');
    writeAgentArtifact(artifacts);
    const { result } = await regrade(root, artifacts, 'all.json');
    expect(result).not.toHaveProperty('skipped_judges');
    expect(logged(infos)).toContain('[Grade] judges: 0 reused, 3 judged, 0 errored, 0 skipped');
  });

  it('counts judges with no verdict as errored, and --judges changed re-runs only those', async () => {
    const root = makeRegradeRoot(threeJudges);
    const artifacts = join(root, 'art');
    writeAgentArtifact(artifacts);
    truncateRepliesFor = 'CHARLIE';
    const first = await regrade(root, artifacts, 'first.json');
    const charlie = judgesOf(first.result)[2]!;
    expect(charlie.passed).toBe(false);
    expect(charlie.judge_input_hash).toBeUndefined();
    expect(logged(infos)).toContain('[Grade] judges: 0 reused, 2 judged, 1 errored, 0 skipped');

    // Once the outage is over, the errored judge is the only one that calls the LLM again.
    truncateRepliesFor = undefined;
    judgeRequests = [];
    infos.mockClear();
    await regrade(root, artifacts, 'second.json', {
      judges: 'changed',
      previousJudges: loadPreviousJudges([first.outputPath]),
    });
    expect(judgeRequests).toHaveLength(1);
    expect(judgeRequests[0]).toContain('CHARLIE');
    expect(logged(infos)).toContain('[Grade] judges: 2 reused, 1 judged, 0 errored, 0 skipped');
  });

  it('warns when previous results hold no hashes, and runs every judge', async () => {
    const root = makeRegradeRoot(threeJudges);
    const artifacts = join(root, 'art');
    writeAgentArtifact(artifacts);
    const old = join(tmp(), 'old.json');
    writeFileSync(
      old,
      JSON.stringify([{ status: 'success', graders: [{ kind: 'judge', passed: true, detail: 'x' }] }]),
    );

    const previousJudges = loadPreviousJudges([old]);
    expect(logged(warns)).toContain('previous results have no judge hashes');
    const { result } = await regrade(root, artifacts, 'out.json', { judges: 'changed', previousJudges });
    expect(judgeRequests).toHaveLength(3);
    expect(judgesOf(result).some((g) => g.judge_reused)).toBe(false);
    expect(logged(infos)).toContain('[Grade] judges: 0 reused, 3 judged, 0 errored, 0 skipped');
  });

  it('warns about conflicting verdicts and exits 1 on an unreadable previous file', () => {
    const dir = tmp();
    const hash = 'd'.repeat(64);
    const entry = (passed: boolean) =>
      JSON.stringify([{ graders: [{ kind: 'judge', passed, detail: 'x', judge_input_hash: hash }] }]);
    const a = join(dir, 'a.json');
    const b = join(dir, 'b.json');
    writeFileSync(a, entry(true));
    writeFileSync(b, entry(false));
    expect(loadPreviousJudges([a, b]).get(hash)).toEqual({ passed: true, detail: 'x' });
    expect(logged(warns)).toContain('1 judge hash(es) have conflicting verdicts');

    const errors = vi.spyOn(logger, 'error').mockImplementation(() => {});
    vi.spyOn(process, 'exit').mockImplementation((): never => {
      throw new Error('process.exit(1)');
    });
    expect(() => loadPreviousJudges([join(dir, 'missing.json')])).toThrow('process.exit(1)');
    expect(errors.mock.calls.flat().join('\n')).toContain('not found');
  });

  it('never writes to the previous results file', async () => {
    const root = makeRegradeRoot(threeJudges);
    const artifacts = join(root, 'art');
    writeAgentArtifact(artifacts);
    const first = await regrade(root, artifacts, 'first.json');
    const before = readFileSync(first.outputPath, 'utf-8');
    const previousJudges = loadJudgeVerdicts([first.outputPath]).verdicts;
    await regrade(root, artifacts, 'second.json', { judges: 'changed', previousJudges });
    expect(readFileSync(first.outputPath, 'utf-8')).toBe(before);
  });

  it('refuses to write the output over a previous results file, before grading', async () => {
    const root = makeRegradeRoot(threeJudges);
    const artifacts = join(root, 'art');
    writeAgentArtifact(artifacts);
    const first = await regrade(root, artifacts, 'first.json');
    const before = readFileSync(first.outputPath, 'utf-8');

    judgeRequests = [];
    const errors = vi.spyOn(logger, 'error').mockImplementation(() => {});
    const outcome = await runGradePhase(
      options(root, artifacts, {
        registry: [regradeConfig],
        outputOverride: 'first.json',
        judges: 'changed',
        previousJudges: loadJudgeVerdicts([first.outputPath]).verdicts,
        previousResults: [first.outputPath],
      }),
    );
    expect(outcome).toEqual({ results: [], outputPath: undefined, failed: true });
    expect(errors.mock.calls.flat().join('\n')).toContain('is also a --previous-results file');
    expect(judgeRequests).toEqual([]);
    expect(readFileSync(first.outputPath, 'utf-8')).toBe(before);
  });

  it('refuses an output that is a hard link to a previous results file', async () => {
    const root = makeRegradeRoot(threeJudges);
    const artifacts = join(root, 'art');
    writeAgentArtifact(artifacts);
    const first = await regrade(root, artifacts, 'first.json');
    const before = readFileSync(first.outputPath, 'utf-8');
    linkSync(first.outputPath, join(root, 'linked.json'));

    judgeRequests = [];
    const errors = vi.spyOn(logger, 'error').mockImplementation(() => {});
    const outcome = await runGradePhase(
      options(root, artifacts, {
        registry: [regradeConfig],
        outputOverride: 'linked.json',
        judges: 'changed',
        previousJudges: loadJudgeVerdicts([first.outputPath]).verdicts,
        previousResults: [first.outputPath],
      }),
    );
    expect(outcome.failed).toBe(true);
    expect(errors.mock.calls.flat().join('\n')).toContain('is also a --previous-results file');
    expect(judgeRequests).toEqual([]);
    expect(readFileSync(first.outputPath, 'utf-8')).toBe(before);
  });

  it('serialises skipped_graders in arm C and counts them in neither passed nor total (UNIT-47)', async () => {
    const root = makeRegradeRoot([{ question: A, level: 'L4' }]);
    writeFileSync(
      join(root, regradeConfig.path, 'graders.ts'),
      `import { contains, skillActivated, readSkillReference, skillNotActivated, GraderLevel } from ${JSON.stringify(pathToFileURL(GRADERS_ABS_PATH).href)};
export function defineGraders() {
  return [
    contains('Auth0Provider', { level: GraderLevel.L1 }),
    skillActivated('auth0', 'skill: activated'),
    readSkillReference('SKILL.md', 'skill: read SKILL.md'),
    skillNotActivated('auth0', 'skill: not activated'),
  ];
}
`,
    );
    const artifacts = join(root, 'art');
    writeAgentArtifact(artifacts); // tools: [] = arm C
    const { result } = await regrade(root, artifacts, 'armc.json', { judges: 'none' });
    expect(result).toMatchObject({
      skipped_graders: ['skill: activated', 'skill: read SKILL.md'],
      grader_pass_rate: 1,
    });
    expect(graders(result)).toHaveLength(2);
    expect(graders(result)[1]!.name).toBe('skill: not activated');
    expect(result).not.toHaveProperty('skipped_judges');
  });

  it('omits skipped_graders when no grader is gated', async () => {
    const root = makeRegradeRoot(threeJudges);
    const artifacts = join(root, 'art');
    writeAgentArtifact(artifacts);
    const { result } = await regrade(root, artifacts, 'plain.json', { judges: 'none' });
    expect(result).not.toHaveProperty('skipped_graders');
    expect((result as { skipped_judges?: number }).skipped_judges).toBe(3);
  });
});
