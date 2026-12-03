/**
 * FrameworkConfig — the single configuration surface for the eval framework.
 *
 * Consumers define an `eval.config.js` that default-exports a
 * `Partial<FrameworkConfig>` (via {@link defineConfig} for autocomplete).
 * The loader merges it with {@link DEFAULT_FRAMEWORK_CONFIG} so every
 * optional field has a sensible fallback.
 */

// ── Sub-configs ──────────────────────────────────────────────────────────────

export interface ProxyConfig {
  /** LLM API base URL. */
  baseUrl: string;
  /** API key for the proxy. Callers must supply this explicitly (e.g. from `LLM_API_KEY` env var). */
  apiKey?: string;
}

export interface AgentProxyConfig {
  /** Agent-specific proxy base URL. Overrides the top-level proxy.baseUrl for this agent. */
  baseUrl: string;
}

export interface AgentConfig {
  /** Agent-specific proxy settings. Falls back to top-level proxy if omitted. */
  proxy?: AgentProxyConfig;
}

export interface MCPStdioServerConfig {
  /** Command-based MCP server. */
  type: 'stdio';
  /** Executable command to start the MCP server. */
  command: string;
  /** Arguments passed to the command. */
  args?: string[];
  /** Environment variables injected into the server process. */
  env?: Record<string, string>;
}

export interface MCPOAuthConfig {
  /** OAuth token endpoint, e.g. https://TENANT/oauth/token */
  tokenUrl: string;
  /** OAuth client ID for the client-credentials grant. */
  clientId: string;
  /** OAuth client secret for the client-credentials grant. */
  clientSecret: string;
  /** API audience the token is requested for, e.g. https://TENANT/api/v2/ */
  audience: string;
}

export interface MCPHttpServerConfig {
  /** URL-based MCP server. */
  type: 'http';
  /** HTTP URL for the remote MCP server. */
  url: string;
  /**
   * Optional OAuth config. When present, the framework mints a fresh Bearer
   * token per agent job and injects it as an Authorization header. If any
   * field is empty (e.g. a missing env var), the server is omitted with a warning.
   */
  auth?: MCPOAuthConfig;
}

/** Discriminated union — either a stdio (command-based) or http (URL-based) MCP server. */
export type MCPServerConfig = MCPStdioServerConfig | MCPHttpServerConfig;

export interface MCPConfig {
  /** Named MCP server definitions. Keys are server names. */
  servers: Record<string, MCPServerConfig>;
}

export interface RemoteSkillRepo {
  /** Git clone URL for the skills repository. */
  url: string;
  /** Branch to clone/fetch. Defaults to the remote's default branch (HEAD). */
  branch?: string;
  /** Local directory to clone into (relative to cwd). Defaults to `'skills-remote/<org>-<repo>'` derived from the repo URL. */
  localPath?: string;
  /** Subdirectory within the cloned repo that contains skill folders. Defaults to `'.'` (repo root). */
  skillsPath?: string;
}

export interface SkillsConfig {
  /** Remote skill repositories to clone. */
  remoteRepos?: RemoteSkillRepo[];
  /** Local directories containing skill files. */
  localDirs?: string[];
}

export interface JudgeConfig {
  /** Model used for LLM-as-judge grading. */
  model?: string;
  /** Maximum tokens for judge responses. */
  maxTokens?: number;
  /** Maximum characters of combined source code sent to the judge. */
  maxCodeChars?: number;
  /**
   * Maximum graders run at once within one job. Default 1 (sequential). Raising it
   * runs LLM judges in parallel; every concurrent job multiplies the load on the proxy.
   */
  concurrency?: number;
}

export interface ModelsConfig {
  /** List of known working model identifiers. */
  known?: string[];
  /** Default model when none is specified via CLI. */
  default?: string;
  /** Maps short model aliases to the IDs the active proxy expects.
   * Bedrock proxy needs full `global.anthropic.*` IDs; LiteLLM serves models
   * under the alias itself, so the map is empty and aliases pass through. */
  modelIds?: Record<string, string>;
}

export interface WorkspaceConfig {
  /** Directory names to exclude from file collection (e.g. node_modules, dist). */
  excludedDirs?: string[];
  /** Maximum number of files returned by collectFiles(). */
  maxListedFiles?: number;
  /** Prefix for temporary workspace directories. */
  tempDirPrefix?: string;
  /** Timeout (ms) for setup commands like `npm install`. */
  setupCommandTimeoutMs?: number;
  /** Timeout (ms) for the post-agent compile_command. Builds are slower than installs. */
  compileCommandTimeoutMs?: number;
}

export interface BraintrustConfig {
  /** Braintrust project ID for experiment tracking. */
  projectId?: string;
  /** Dataset name for eval sync. */
  datasetName?: string;
}

export interface ScoringConfig {
  /**
   * Allowed documentation URL sources as [hostname, pathname-prefix] pairs.
   * Replaces the framework default (Auth0 domains) when set.
   * Add extra entries to extend the list defined in `eval.config.js`.
   */
  docUrlSources?: readonly [string, string][];
}

export interface RecommendationsConfig {
  /**
   * Whether to generate recommendations (suggestions) after scoring each agent job.
   * When false, no recommendation LLM call is made and results record
   * `recommendations: null` (not generated). Default true, so normal runs are unchanged.
   * Typical use is a regrade where only the graders changed, to save tokens.
   */
  enabled?: boolean;
}

export interface SecurityJudgeConfig {
  /**
   * Whether agent runs also get the security judge, which scores under Security (L3).
   * Default true; false skips the extra judge call.
   */
  enabled: boolean;
}

// ── Root config ──────────────────────────────────────────────────────────────

export interface SandboxConfig {
  /**
   * Names of host environment variables to forward into the Docker sandbox.
   * Each name is resolved from `process.env` at job launch; only currently-set
   * vars are forwarded. Use for app-specific secrets the framework can't know
   * about (e.g. MCP server credentials). Names only — values are never stored here.
   */
  passthroughEnv?: string[];
}

export interface FrameworkConfig {
  /** Directory containing evaluation definitions (required). */
  evalsDir: string;
  /** LLM proxy configuration. */
  proxy?: ProxyConfig;
  /** MCP server definitions for agent+mcp configurations. */
  mcp?: MCPConfig;
  /** Skill file sources (remote repos and local directories). */
  skills?: SkillsConfig;
  /** LLM-as-judge settings. */
  judge?: JudgeConfig;
  /** Model registry and defaults. */
  models?: ModelsConfig;
  /** Workspace lifecycle settings (temp dirs, file collection, excluded dirs). */
  workspace?: WorkspaceConfig;
  /** Per-agent configuration overrides, keyed by runner ID. */
  agents?: Record<string, AgentConfig>;
  /** Braintrust experiment tracking settings. */
  braintrust?: BraintrustConfig;
  /** Scoring behaviour overrides (e.g. custom doc URL allowlist). */
  scoring?: ScoringConfig;
  /** Docker sandbox settings (e.g. env vars to forward into the container). */
  sandbox?: SandboxConfig;
  /** Recommendations (post-scoring analysis) settings, e.g. turning them off for a regrade. */
  recommendations?: RecommendationsConfig;
  /** Security judge settings for agent runs. */
  securityJudge?: SecurityJudgeConfig;
  /**
   * CLI/platform context injected for evals that declare a `provision`
   * frontmatter kind, keyed by that kind. When an eval sets
   * `provision: auth0-tenant`, the matching entry here is appended to the
   * agent's context file (CLAUDE.md / AGENTS.md / …) so the guidance actually
   * reaches the agent — the `## System` section only feeds baseline mode.
   * Keeping the text here (rather than in the framework) keeps `evals-core`
   * provider-agnostic: the mechanism is the framework's, the provider-specific
   * wording is the app's, mirroring {@link ScoringConfig.docUrlSources}. Empty
   * by default.
   */
  cliContext?: Record<string, string>;
  /**
   * Path, relative to the project root, of the tuning / held-out split file
   * (e.g. `'eval-splits.json'`). Every eval family must be labelled in it; the
   * CLI then selects evals by split and stamps the split on every result.
   * Empty (the default) disables splits: every eval runs, and results carry no split.
   */
  splitsFile?: string;
}
