/**
 * @a0/evals-core — Core evaluation framework types, errors, and utilities.
 */

// Types — agents & traces
export type { AgentType, ErrorCategory, TraceStep, TurnMetricEntry } from './types/agents.js';
export { KNOWN_AGENT_TYPES } from './types/agents.js';

// Types — graders
export { GraderLevel } from './types/graders.js';

// Types — scorer
export type {
  GraderResult,
  RunRecord,
  ToolCallRecord,
  TurnMetric,
  FinishReason,
  ActionType,
  DimensionScore,
  ScoredResult,
  ScoringOptions,
  DimensionWeights,
} from './types/scorer.js';

// Types — results
export type {
  JobResult,
  BaselineJobResult,
  AgentJobResult,
  ErrorJobResult,
  GraderSummary,
  DimensionSummary,
} from './types/results.js';

// Errors
export {
  EvalNotFoundError,
  UnknownModeError,
  LlmApiError,
  EvalConfigError,
  JudgeError,
  BedrockToolConfigError,
} from './errors.js';

// Logger
export { logger, setLogger } from './utils/logger.js';
export type { Logger } from './utils/logger.js';

// Retry
export { withRetry, isTransientLlmError } from './utils/retry.js';
export type { RetryOptions } from './utils/retry.js';

// Agent prompt
export { agentPrompt } from './utils/agent-prompt.js';

// Graders
export { SECURITY_JUDGE_QUESTION, securityJudgeGrader, agentGraderDefs } from './graders/security-judge.js';

// Redaction
export { redactSecrets, redactArgs, redactKnownSecrets, REDACTION_MARKER } from './utils/redact.js';

// Costs
export { estimateCost } from './config/costs.js';

// Framework config
export type {
  FrameworkConfig,
  ProxyConfig,
  MCPConfig,
  MCPServerConfig,
  MCPStdioServerConfig,
  MCPHttpServerConfig,
  MCPOAuthConfig,
  SkillsConfig,
  RemoteSkillRepo,
  JudgeConfig,
  ModelsConfig,
  WorkspaceConfig,
  BraintrustConfig,
  ScoringConfig,
  SandboxConfig,
  RecommendationsConfig,
  SecurityJudgeConfig,
} from './config/framework.js';
export { DEFAULT_FRAMEWORK_CONFIG } from './config/defaults.js';
export { defineConfig, loadConfig, deepMerge } from './config/loader.js';
export type { LoadConfigOptions } from './config/loader.js';
export { mintMcpToken, mcpBearerTokenEnvVar } from './config/mcp-auth.js';

// Workspace
export {
  setupWorkspace,
  runSetupCommand,
  runCompileCommand,
  cleanupWorkspace,
  writeAgentGuidance,
  AGENT_GUIDANCE,
  AGENT_CONTEXT_FILENAMES,
  compileGuidance,
  collectFiles,
  readWorkspaceFile,
  isPathInside,
  resolveInside,
  validatePathFormat,
} from './workspace/index.js';
export type {
  SetupWorkspaceOptions,
  RunSetupCommandOptions,
  RunCompileCommandOptions,
  CollectFilesOptions,
} from './workspace/index.js';

// Types — eval definition
export type { EvalDefinition, GraderDef } from './types/eval.js';

// Loader
export { loadEval, resolveFixturePath } from './loader.js';
export type { EvalConfig, LoadEvalOptions } from './loader.js';

// Tenant fixtures
export { createManagementClient, ManagementApiError } from './fixture/management-client.js';
export type { ManagementClientOptions } from './fixture/management-client.js';
export { readVerifierCredentials, writeVerifierCredentialsFile, VERIFIER_ENV } from './fixture/credentials.js';
export type { VerifierCredentials } from './fixture/credentials.js';
export { openFixture } from './fixture/lifecycle.js';
export type { FixtureSession, OpenFixtureOptions } from './fixture/lifecycle.js';
export { sealFixtureData, fixtureGradingFromArtifact, maskWorkspaceSecrets } from './fixture/artifact-data.js';
export type { FixtureArtifactData } from './fixture/artifact-data.js';

// Discovery
export { discoverEvals } from './discovery.js';
export {
  applySplits,
  loadSplitFile,
  loadSplitsForEvals,
  validateSplitFile,
  MIN_HELDOUT_EVALS,
} from './splits/index.js';
export type { EvalSplit, SplitFile, SplitHistoryEntry, SplitSelector } from './splits/index.js';
export type { DiscoverEvalsOptions } from './discovery.js';

// Serializers
export {
  formatStep,
  serialiseTrace,
  serialiseTurnMetrics,
  serialiseBaseline,
  serialiseAgent,
  serialiseError,
} from './serializers.js';
export type { BaselineResult } from './serializers.js';

// Framework config singleton
export { getFrameworkConfig, setFrameworkConfig, getAgentProxyBaseUrl } from './config/framework-config.js';

// Settings
export {
  MAX_TURNS,
  CLAUDE_EFFORT_MODELS,
  getModelIdMap,
  getModelIdReverseMap,
  CLAUDE_CODE_TASK_TIMEOUT_MS,
  COPILOT_TASK_TIMEOUT_MS,
  BASELINE_TASK_TIMEOUT_MS,
  CODEX_TASK_TIMEOUT_MS,
} from './config/settings.js';

// Session
export { makeSessionId } from './utils/session.js';

// Env filtering
export { filteredEnv } from './utils/env.js';

// Model detection
export { isBedrockModel, isClaudeModel, isGeminiModel, isGptModel } from './config/model-detect.js';

// Grader engine
export {
  runGraders,
  llmJudge,
  buildJudgeRequest,
  sendJudgeRequest,
  activeGraders,
  buildJudgeEvidence,
  JUDGE_DEFAULT_MAX_TOKENS,
  passRate,
  collectGraderFiles,
  listGradingFiles,
  gradeText,
  BASELINE_LEVELS,
  AGENT_LEVELS,
  AGENT_MCP_LEVELS,
  registerExecutor,
  getExecutor,
  executeGrader,
} from './graders/index.js';

export type {
  GraderContext,
  GraderExecutor,
  JudgeRequest,
  JudgeEvidence,
  RunGradersOptions,
  PriorJudgeVerdict,
  JudgeVerdicts,
} from './graders/index.js';
export { findSecretExposure, describeExposure } from './graders/index.js';
export type { SecretExposure, SecretEvidence } from './graders/index.js';
export type { CompileResult } from '@a0/evals-graders';

// Mode
export { ALL_MODES } from './types/mode.js';
export type { Mode } from './types/mode.js';

// Runner infrastructure
export type { AgentRunner, RunParams, RunResult } from './runners/agent-runner.js';
export { registerRunner, getRunner } from './runners/agent-runner.js';
export type { ToolTranslator } from './runners/tool-translator.js';
export { classifyActionType, primaryArg, detectRetry, classifyErrorCategory } from './runners/classify.js';
export { unwrapMcpContent } from './runners/mcp-result.js';
export type { SkillsStrategy } from './runners/skills/strategy.js';
export { copySkillsToWorkspace, CopySkillsStrategy } from './runners/skills/strategy.js';
export { SkillsManager, getSkillsManager, resetSkillsManager } from './runners/skills/config.js';

// Recommendations types
export type { Recommendation, Recommendations } from './recommendations/types.js';

// Run artefacts (agent phase → grade phase hand-off)
export {
  writeRunArtifact,
  readRunArtifact,
  readRunArtifactManifest,
  findRunArtifacts,
  restoreArtifactWorkspace,
  RUN_ARTIFACT_SCHEMA_VERSION,
} from './artifact/index.js';
export type {
  ArtifactManifest,
  ArtifactSkillFile,
  AgentRunData,
  BaselineRunData,
  ErrorRunData,
  RunArtifact,
  RunArtifactKind,
  WriteRunArtifactInput,
} from './artifact/index.js';
