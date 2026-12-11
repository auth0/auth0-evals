import type { FrameworkConfig } from './framework.js';
import { JUDGE_DEFAULT_MAX_TOKENS } from '../graders/llm-judge.js';

/**
 * Sensible generic defaults for every optional field.
 *
 * Auth0-specific values (proxy URL, model registry, MCP servers, skills repos)
 * belong in the consumer's `eval.config.js`, not here. These defaults are the
 * bare minimum so the framework can function without any config file.
 */
export const DEFAULT_FRAMEWORK_CONFIG: Required<FrameworkConfig> = {
  evalsDir: 'src/evals',

  splitsFile: '',

  proxy: {
    baseUrl: '',
  },

  mcp: {
    servers: {},
  },

  skills: {
    remoteRepos: [],
    localDirs: ['skills'],
  },

  judge: {
    model: '',
    maxTokens: JUDGE_DEFAULT_MAX_TOKENS,
    maxCodeChars: 65_536,
    concurrency: 1,
  },

  workspace: {
    excludedDirs: ['node_modules', '.git', 'dist', '.next', '.nuxt', '__pycache__', '.venv', 'venv', '.build'],
    maxListedFiles: 200,
    tempDirPrefix: 'auth0_eval_',
    setupCommandTimeoutMs: 300_000,
    compileCommandTimeoutMs: 300_000,
  },

  models: {
    known: [],
    default: '',
    modelIds: {},
  },

  agents: {},

  braintrust: {
    projectId: '',
    datasetName: '',
  },

  scoring: {},

  sandbox: {},

  recommendations: {
    enabled: true,
  },

  securityJudge: {
    enabled: true,
  },

  cliContext: {},
};
