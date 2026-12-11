# Architecture

`auth0-evals` is a **TypeScript monorepo** (npm workspaces + Turbo) that runs LLM coding agents against Auth0 SDK integration tasks and scores the code they produce.

It does two things:

1. **Measures the Agent Experience (AX) of integrating Auth0** — how well AI coding agents complete real Auth0 integration tasks.
2. **Produces actionable insights to improve it** — concrete fixes for the three investments behind Auth0's [Agent Experience](https://auth0.com/agent-experience): **Auth0 skills** ([auth0/agent-skills](https://github.com/auth0/agent-skills)), the **Auth0 docs MCP server**, and the **Auth0 docs**.

The loop: run a realistic integration task across multiple agents and investment levels, grade the generated code, and turn each score into a fix. The guiding belief — **every score must point to a fix**.

## Architecture Diagram

An `a0-eval run` expands into a job matrix (eval × model × mode × tools); each job walks the same six stages — **Kick off → Prepare → Run the agent → Grade → Score → Report** — fanning out under a `pLimit(workers)` gate (one subprocess and Docker sandbox per job) and converging at `mergeResults()`. Every box names the function behind it, so the diagram doubles as a call map. Colours mark the layer: control plane (`@a0/evals` + `@a0/evals-core`), execution plane (the runner + Auth0 tools it reads), data plane (the artifacts it leaves behind). Evals that ship an optional `fixture.ts` also get a tenant fixture around the agent run: it seeds and takes a pre-run snapshot before the agent starts, takes a post-run snapshot after the agent exits, and always runs cleanup at the end. In the two-phase pipeline the same lifecycle runs inside the agent phase, and the masked snapshots reach the grade phase through the run artefact (see [CLI_WORKFLOW_EVALS.md](CLI_WORKFLOW_EVALS.md)).

```mermaid
%%{init: {'theme':'base', 'themeVariables': {
  'fontFamily':'ui-sans-serif, system-ui, sans-serif',
  'fontSize':'15px',
  'lineColor':'#495057','primaryTextColor':'#1A1A2E'
}}}%%
flowchart TB
    subgraph RowA[" "]
        direction LR
        subgraph CLI["1 · Kick off — @a0/evals"]
            direction TB
            Bin["Start a run<br/>bin.ts (local or CI)"]
            Split["Pick tuning or held-out evals<br/>loadSplitsForEvals() · --split"]
            Matrix["Plan the work<br/>buildJobList()<br/>eval × model × mode × tools"]
            Pool["Run jobs in parallel<br/>pLimit(workers) · spawnEval()"]
            Bin --> Split --> Matrix --> Pool
        end

        subgraph Setup["2 · Prepare each job — @a0/evals-core"]
            direction TB
            Discover["Find the eval<br/>discoverEvals() + loadEval()"]
            WS["Clean workspace + scaffold<br/>setupWorkspace()"]
            Discover --> WS
        end

        subgraph Exec["3 · Run the agent — @a0/evals"]
            direction TB
            Runners["Coding agent (runner)<br/>Claude Code · Codex · Gemini CLI · Copilot"]
            Invest["Helped by Auth0 tools<br/>agent skills + Auth0 docs MCP server"]
            Runners -. reads .-> Invest
        end
    end

    subgraph RowB[" "]
        direction LR
        subgraph Grade["4 · Grade the code — @a0/evals-core"]
            direction TB
            Defs["Agent runs add a security judge<br/>agentGraderDefs() (+ security judge)"]
            Engine["Automated checks<br/>runGraders() · L1–L5"]
            Judge["AI judge<br/>llmJudge() · claude-opus-5-5"]
            Defs --> Engine --> Judge
        end

        subgraph Score["5 · Score the run — @a0/evals"]
            direction TB
            Scorer["8-dimension score<br/>score() + A–F grade<br/>graders → graders"]
            Recs["Suggested fixes<br/>generateRunRecommendations()"]
            Scorer --> Recs
        end

        subgraph Storage["6 · Report"]
            direction TB
            Results[("Results<br/>scores-*.json")]
            Report["Leaderboard<br/>renderHtml() → report.html"]
            BT[("Braintrust<br/>--braintrust (optional)")]
            Results --> Report
            Results -. optional .-> BT
        end
    end

    Pool ==> Discover
    WS ==> Runners
    Runners ==> Defs
    Judge ==> Scorer
    Recs ==> Results

    classDef control fill:#E7F0FF,stroke:#4C6EF5,color:#1A1A2E;
    classDef work    fill:#FFE8CC,stroke:#E8590C,color:#1A1A2E;
    classDef data    fill:#D3F9D8,stroke:#2F9E44,color:#1A1A2E;

    class Bin,Split,Matrix,Pool,Discover,WS,Defs,Engine,Judge,Scorer,Recs control;
    class Runners,Invest work;
    class Results,Report,BT data;

    classDef cluster fill:#FFFDF2,stroke:#E9D8A6,color:#5C4A1A;
    class CLI,Setup,Exec,Grade,Score,Storage cluster;
    style RowA fill:none,stroke:none;
    style RowB fill:none,stroke:none;
```

## Component responsibilities

Bottom-up, with a clean acyclic dependency graph (`@a0/evals-graders` is the leaf, built first):

### `@a0/evals-graders`
- **Purpose**: Grader primitive factories + level taxonomy.
- **Responsibilities**: Produce `GraderDef` descriptors (`contains`, `notContains`, `notContainsInSource`, `matches`, `judge`, `ranCommand`, `ranCommandOneOf`, `wroteFile`); define `GraderLevel` (L1–L5) and validate that event graders use L4/L5 only. Text-search graders (`contains`, `notContains`, `matches`, `judge`) accept a `source` option (`'files' | 'response' | 'both'`, default `'files'`) — set `source: 'response'` or `source: 'both'` to include the agent's final reply text in the search corpus (needed for MCP-only evals where the agent never writes files).
- **Dependencies**: None (leaf).
- **Type**: Shared library / SDK.

### `@a0/evals-core`
- **Purpose**: Evaluation engine.
- **Responsibilities**: Eval discovery (`discoverEvals`) and loading (`loadEval`); framework config load/merge (`loadConfig`, `defineConfig`); workspace lifecycle (`setupWorkspace`, `cleanupWorkspace`, `writeAgentGuidance`); grader engine with a pluggable executor **registry** (`registerExecutor`/`getExecutor`/`executeGrader`); LLM judge; the `AgentRunner` and `ToolTranslator` interfaces; trace classification; result serializers; the tuning / held-out split (`loadSplitsForEvals` validates `eval-splits.json` against the discovered evals and labels each one). The CLI applies `--split` right after discovery, before building jobs; `--phase grade` never filters by split.
- **Dependencies**: `@a0/evals-graders`.
- **Security judge**: `agentGraderDefs(evalDef)` (`graders/security-judge.ts`) appends the "Security judge" to every agent run's grader list before `runGraders`. The CLI runner, the sandbox runner and AXIS all call it. Its L3 result scores under Security like any other L3 grader. See [SCORING_METHODOLOGY.md](./SCORING_METHODOLOGY.md#security-judge).
- **Type**: Application infrastructure / engine.

### `@a0/evals`
- **Purpose**: CLI, orchestration, runners, scoring, insight, persistence, reporting glue.
- **Responsibilities**: Flag parsing (`commander`); job-matrix build with model-prefix auto-routing; worker-pool parallelism (`p-limit`) + per-job subprocess spawning; Docker sandbox lifecycle; four concrete agent runners + baseline; 8-dimension scorer + waste analysis; recommendation generator; result persistence/merge; Braintrust reporter.
- **Sandbox entry point**: `cli/sandbox-runner.ts` (invoked by `docker/entrypoint.sh`) scores and generates recommendations **inside** the sandbox, so the host only reads back the resulting JSON.
- **Dependencies**: `@a0/evals-core`, `@a0/evals-reporter`, agent SDKs (`@anthropic-ai/claude-agent-sdk`, `@openai/codex-sdk`, `@github/copilot-sdk`, `@google/gemini-cli`), `ai` + `@ai-sdk/openai`, `braintrust`, `commander`, `p-limit`, `dotenv`.
- **Type**: Application (publishes the `a0-eval` binary).

### `@a0/evals-reporter`
- **Purpose**: HTML leaderboard rendering.
- **Responsibilities**: `groupResults`/`groupByVariant`/`computeDeltas`; Nunjucks template (`report.html.j2`) with CSS-class and markdown filters; aggregate cost/run stats; ordered variant display.
- **Dependencies**: `@a0/evals-core`, `@a0/evals-graders`, `marked`, `nunjucks`.
- **Type**: Application infrastructure / reporting.

### `@a0/evals-axis`
- **Purpose**: AXIS integration bridge.
- **Responsibilities**: Wraps `@netlify/axis` `run()` and layers auth0-evals graders on top of every job result. Exposes `runAxis()` (orchestrates the full AXIS run + grader hook), `buildAxisScores()` (maps `ScoredOutput` + `GraderResult[]` into the `AgentJobResult[]` shape that `@a0/evals-reporter` expects, written as `scores-axis.json`), and `buildReportManifest()` (converts `ScoredOutput` + `GraderResult[]` into the `ReportManifest` consumed by `@netlify/axis`'s `generateReportHtml()`, written as `report-axis.html`). The grader hook (`runAuth0Graders`) fires inside the `onResult` callback — before AXIS tears down the workspace — and runs L1–L4 graders against the live workspace. `axisTranscriptToToolCalls()` translates the AXIS transcript into the `EventToolCall[]` format the grader engine understands.
- **Dependencies**: `@a0/evals-core`, `@a0/evals-graders`, `@netlify/axis`.
- **Type**: Application infrastructure / bridge.

### `apps/auth0-evals`
- **Purpose**: Auth0's concrete deployment.
- **Responsibilities**: The 14-eval suite (`src/evals/**`), `eval.config.js` (proxy, models, MCP server, skills sources, judge, scoring allowlist), the React scaffolds, and the local skills dir. Publishes thin `evals`/`report` npm scripts that shell out to `a0-eval`, and an `axis` script (`src/axis/run.ts`) that wires AXIS to the eval suite via `axis.config.ts`.
- **Dependencies**: `@a0/evals`, `@a0/evals-axis`, `@a0/evals-graders`, `@a0/evals-reporter`, `commander`.
- **Type**: Application / deployment.

## Runners (auto-routed by model prefix)

| Runner | Models | SDK |
|---|---|---|
| `claude-code` | `claude-*` | `@anthropic-ai/claude-agent-sdk` (`query()`) |
| `codex` | `gpt-*` | `@openai/codex-sdk` (`thread.runStreamed()`) |
| `gemini-cli` | `gemini-*` | `@google/gemini-cli` |
| `copilot` | else (default) | `@github/copilot-sdk` |
| `baseline` | any (no tools) | `ai` + `@ai-sdk/openai` single-shot |

New runners plug in via `registerRunner(id, impl)` with no dispatcher changes (Registry + Strategy).

Each runner ships a `ToolTranslator` that normalizes its SDK's tool names to one **canonical vocabulary** — `run_command`, `read_file`, `write_file`, `list_files`, `fetch_url`, `ask_user` — so trace classification, waste analysis, and scoring see the same signals regardless of vendor (`base-translator.ts`, `runners/classify.ts`).

Tool **results** are normalized on the same principle, though only where a runner needs it: `codex` and `claude-code` receive structured content from their SDKs and flatten it through `unwrapMcpContent` (`runners/mcp-result.ts`), while `gemini-cli` and `copilot` are handed an already-flattened string and record it as-is. Either way `ToolCallRecord.result` ends up the flat text body rather than one vendor's `{ content: [...] }` envelope. Graders parse that field and read domain keys from it, which makes its shape a contract rather than an implementation detail — a runner that records an envelope silently breaks every result-parsing grader, since `JSON.parse` still succeeds and only puts the expected field one level deeper. `mcp-result-parity.test.ts` asserts the runners agree byte for byte.

## Grader levels

| Level | Enum | Tests | Runs in |
|---|---|---|---|
| L1 | `positive_presence` | required SDK symbols/imports present | all configs |
| L2 | `hallucination` | hallucinated packages absent | all configs |
| L3 | `security` | no hardcoded secrets | all configs |
| L4 | `structural` | code correctly wired | agent configs |
| L5 | `version_correctness` | current API, not deprecated | agent+mcp configs |

Every eval ends with one holistic `judge()` with **no level** — it always runs.

> Full authoring detail (per-level intent, code examples): [`docs/ADDING_EVALS.md`](ADDING_EVALS.md).

## The 5 configurations

Each configuration adds **exactly one variable**, so the delta between two adjacent columns *is* the measured value of that investment.

| Configuration | CLI flags | Isolates | Grader levels |
|---|---|---|---|
| `baseline` | `--mode baseline` | Training-data knowledge | L1–L3 |
| `agent` | `--mode agent` | + agentic loop / tools | L1–L4 |
| `agent+skills` | `--mode agent --tools skills` | + SKILL.md in context | L1–L4 |
| `agent+mcp` | `--mode agent --tools mcp` | + Auth0 docs MCP | L1–L5 |
| `agent+mcp+skills` | `--mode agent --tools mcp,skills` | full investment | L1–L5 |

## End-to-end data flow

```mermaid
%%{init: {'theme':'base', 'mirrorActors': false, 'themeVariables': {
  'primaryColor':'#E7F0FF','primaryBorderColor':'#4C6EF5','primaryTextColor':'#1A1A2E',
  'actorBkg':'#E7F0FF','actorBorder':'#4C6EF5','actorTextColor':'#1A1A2E',
  'signalColor':'#495057','signalTextColor':'#1A1A2E','noteBkgColor':'#FFF9DB','noteBorderColor':'#F08C00',
  'fontFamily':'ui-sans-serif, system-ui, sans-serif'
}}}%%
sequenceDiagram
    box rgba(231,240,255,0.6) CLI and Orchestration
        participant U as User / CI
        participant CLI as run.ts
    end
    box rgba(255,232,204,0.55) Execution
        participant Exec as Sandbox / Local
        participant Agent as Runner
    end
    box rgba(211,249,216,0.5) Engine
        participant Defs as agentGraderDefs
        participant Grade as runGraders
        participant Score as score()
    end
    box rgba(243,232,255,0.55) Insight and Output
        participant Recs as recommendations
        participant Rep as reporter
    end

    U->>CLI: a0-eval --eval react_quickstart --mode agent --tools mcp
    CLI->>CLI: buildJobList() → matrix

    loop per job [eval × model × mode × tools]
        CLI->>CLI: spawnEval() — one subprocess
        CLI->>Exec: setupWorkspace() + dispatch (Docker / local)
        Exec->>Agent: run task in workspace
        Agent-->>Exec: edited workspace + RunRecord trace (includes finalSummary)
        Exec->>Defs: agentGraderDefs(evalDef)
        Note over Defs: agent runs only: adds the security judge<br/>baseline runs skip this step
        Defs->>Grade: runGraders(workspace, levels, agentText?)
        Note over Grade: agentText = record.finalSummary<br/>searched only when grader sets source: 'response' | 'both'
        Grade->>Grade: LLM-judge for judge graders
        Grade-->>Score: GraderResult[]
        Score->>Score: 8 dimensions → overall + grade
        Score->>Recs: ask judge LLM for fixes
        Note over Recs: runs for every agent job, control run included<br/>see "Recommendations": grader / skill / mcp / efficiency
        Recs-->>CLI: scores-*.json (+ recommendations)
    end

    CLI->>CLI: mergeIntoOutput() — dedup by eval|model|mode|tools
    CLI->>Rep: a0-eval report → report.html
```

## AXIS integration

`npm run axis` is a **second run path** that delegates execution to [AXIS](https://github.com/netlify/axis) — Netlify's multi-agent evaluation framework — and layers auth0-evals graders on top. It runs the same tasks across **claude-code, codex, and gemini in a single pass** with no Docker dependency (AXIS manages its own workspace isolation).

The bridge lives in `@a0/evals-axis`. `apps/auth0-evals/src/axis/run.ts` is the entry point; `apps/auth0-evals/axis.config.ts` auto-discovers evals as AXIS scenarios by calling `discoverEvals()` on every run (a fast filesystem scan — no caching needed).

```mermaid
%%{init: {'theme':'base', 'mirrorActors': false, 'themeVariables': {
  'primaryColor':'#E7F0FF','primaryBorderColor':'#4C6EF5','primaryTextColor':'#1A1A2E',
  'actorBkg':'#E7F0FF','actorBorder':'#4C6EF5','actorTextColor':'#1A1A2E',
  'signalColor':'#495057','signalTextColor':'#1A1A2E','noteBkgColor':'#FFF9DB','noteBorderColor':'#F08C00',
  'fontFamily':'ui-sans-serif, system-ui, sans-serif'
}}}%%
sequenceDiagram
    box rgba(231,240,255,0.6) CLI and Config
        participant U as User / CI
        participant Run as axis/run.ts
        participant Config as axis.config.ts
    end
    box rgba(255,232,204,0.55) AXIS
        participant Axis as runAxis()
        participant Agent as Agent (claude-code / codex / gemini)
    end
    box rgba(211,249,216,0.5) Graders
        participant Hook as runAuth0Graders()
        participant Defs as agentGraderDefs()
        participant GE as runGraders()
    end
    box rgba(243,232,255,0.55) Output
        participant Build as buildAxisScores()
        participant Manifest as buildReportManifest()
        participant Out as scores-axis.json + report-axis.html
    end

    U->>Run: npm run axis [--eval id] [--agent name] [--model model]
    Run->>Config: discoverEvals() → scenarios[]
    Run->>Axis: runAxis({ configPath, frameworkRoot, apiKey })

    loop per job [scenario × agent]
        Axis->>Agent: run task in isolated workspace
        Agent-->>Axis: edited workspace + transcript
        Axis->>Hook: onResult hook (before workspace teardown)
        Hook->>Defs: agentGraderDefs(evalDef) (+ security judge)
        Defs->>GE: runGraders(workspace, L1–L4, agentText?)
        Note over GE: agentText = result.output.result<br/>searched only when grader sets source: 'response' | 'both'
        GE-->>Hook: GraderResult[]
        Hook-->>Axis: GraderResult[]
    end

    Axis->>Axis: AXIS 4-dimension judge (goal / environment / service / agent)
    Axis-->>Run: { scoredOutput, graderResults }
    Run->>Build: buildAxisScores(scoredOutput, graderResults)
    Build-->>Out: AgentJobResult[] → scores-axis.json
    Run->>Manifest: buildReportManifest(scoredOutput, graderResults)
    Manifest-->>Out: ReportManifest → generateReportHtml() → report-axis.html
```

### How AXIS and auth0-evals scoring combine

AXIS scores every job on **4 dimensions** (0–10 each) via its own LLM judge. auth0-evals adds **L1–L4 grader pass rates** alongside. `buildAxisScores()` maps the combined result into the same `AgentJobResult` shape that `a0-eval run` produces, written as `scores-axis.json` so `npm run report` renders both in a unified leaderboard. `buildReportManifest()` converts the same data into the `ReportManifest` shape consumed by `@netlify/axis`'s `generateReportHtml()`, producing `report-axis.html` — the native AXIS report UI.

| Source | What it measures |
|---|---|
| AXIS — Goal Achievement | Did the agent satisfy the overall task goal? |
| AXIS — Environment | Did the agent leave the environment in a clean state? |
| AXIS — Service | Did the agent use the right services correctly? |
| AXIS — Agent | Did the agent work efficiently without unnecessary steps? |
| auth0-evals L1–L4 graders | Required symbols, no hallucinations, no secrets, correct wiring |

### Key differences from `a0-eval run`

| | `a0-eval run` | `npm run axis` |
|---|---|---|
| Sandbox | Docker (per-job container) | AXIS-managed workspace isolation |
| Agents | one model/runner per run | claude-code, codex, gemini in one pass |
| Scoring | 8-dimension weighted sum | AXIS 4-dimension judge + grader pass rates |
| Modes | baseline, agent, agent+mcp, … | agent only (no baseline, no MCP toggle) |
| Output | `scores-agent.json` / `scores-baseline.json` | `scores-axis.json` + `report-axis.html` |

## Scoring — 8 dimensions

The overall score is a **weighted sum** of 8 dimensions, split evenly between *how* the agent worked (Process, 50%) and *what* it produced (Output, 50%). Process dimensions are **zeroed when the agent never executed** (0 tool calls), so a no-op run can't score well on efficiency.

**Process — how the agent worked (50%)**

| Dimension | Weight | Gist |
|---|---|---|
| Setup Friction | 12% | penalize interruptions + provider errors |
| Setup Speed | 12% | active tool time vs. 60s ideal |
| Efficiency | 12% | waste = dup reads + errors + overwrites + interruptions |
| Error Recovery | 7% | penalize provider errors |
| Docs Quality | 7% | valid doc URLs, no error, no rewrite-after-fetch |

**Output — what the agent produced (50%)**

| Dimension | Weight | Gist |
|---|---|---|
| Correctness | 25% | L1/L4/L5 grader pass rate (excludes L2/L3) |
| Hallucination | 15% | L2 grader pass rate |
| Security | 10% | L3 grader pass rate |

**Letter grades:** A ≥ 90 · B ≥ 75 · C ≥ 60 · D ≥ 40 · F < 40

> This is a summary. Decision rationale: [`docs/SCORING_METHODOLOGY.md`](SCORING_METHODOLOGY.md).

## Recommendations — turning scores into fixes

Scores diagnose; **recommendations prescribe** — the "every score must point to a fix" principle, in code.

`generateRunRecommendations` runs on **every agent job**, including the one with no tools at all. That run is the control: same task, same graders, same workspace, no skill and no MCP. If correct work fails a check there, the check is the suspect — so skipping the diagnosis on exactly those runs threw away the only evidence that separates a grader defect from a documentation defect. The skill is sent only when the skill was actually in the agent's context, and the prompt says so; handing the analyst documentation the agent never saw is how a control run acquires an invented "the skill should say X" finding. (True `--mode baseline` jobs have no workspace and no run record, so they are not analysed at all.)

It hands the judge LLM the full run context (task, workspace output, the run trace, injected skill content, grader results, scoring dimensions, efficiency breakdown) and gets back structured JSON: a `severity`-ranked list of fixes, each naming the surface that has to change.

| Category | What it flags | Example |
|---|---|---|
| `grader` | Missing checks, false pos/neg, over-strict criteria | "L4 grader misses the `audience` config key" |
| `skill` | Skill doc gaps, confusing or outdated instructions | "SKILL.md omits the `cacheLocation` option" |
| `eval` | The task itself: an ambiguous `PROMPT.md`, a prompt that contradicts a grader, bad provisioning | "The prompt says `role`, the grader wants a `rol_…` id" |
| `cli` | The `auth0` CLI: a missing subcommand, a misleading flag, an unhelpful error | "`--send-email false` silently parses as a positional" |
| `docs` | Auth0's published documentation | "The organizations page never says the setting is tenant-wide" |
| `mcp` | Missing MCP tools, unhelpful responses, poor tool UX | "Add a `get_quickstart` tool returning the canonical snippet" |
| `efficiency` | Thrashing that better docs/tools would prevent | "Agent retried the redirect-URI config 3× — document it" |

The list is deliberately wider than the skill. Offered only `skill`, `grader`, `mcp` and `efficiency`, the analyst files everything as a skill gap, including a CLI with no subcommand for the job and a task prompt two models read two different ways — real defects with different owners, folded into "document it harder" and sent to the wrong place. `cli`, `docs` and `mcp` are offered only when the run actually reached that surface, so the analysis cannot invent a complaint about a binary that never ran.

Each finding also carries a diagnosis: `what_happened`, `what_should_have_happened`, an `evidence` quote, and a `root_cause` of `skill`, `model`, `grader`, `eval`, `cli`, or `environment`. `root_cause` is the field to read first. The skill sits in the agent's context for the whole run, so a failure the skill was in a position to prevent and did not is a defect in the documentation rather than in the model — which is what the analyst is asked to separate from an agent that ignored correct guidance, and from a grader that failed work which was actually right.

Two inputs make that attribution possible, and both are easy to lose:

- **The run trace.** Every shell command, MCP call, and failed tool call, in order, with the error text of anything that failed. Aggregate counts ("errors: 7") cannot identify a wrong command, and for a CLI eval the commands *are* the artifact. When the trace exceeds its budget, failures are kept in preference to successful calls.
- **The reference pool.** `collectSkillFiles` walks `references/` recursively, because a reference is not always one file — the auth0 skill stores each as a directory (`references/feature-mfa/index.md`). Files the agent opened during the run are sent whole; the rest are listed by path even when their content is cut, so the analyst never reports a documented topic as missing.

The step can be turned off with `recommendations.enabled: false` in `eval.config.js` (default `true`; it must be a real boolean, so a string such as `'false'` is rejected at load). `generateRunRecommendations` then returns `null` before any skill lookup or LLM call, and the result records `recommendations: null`. The field has three states: an object (the analysis ran, possibly carrying an `error`), `null` (not generated because it was turned off), and absent (a result from before the switch existed). The typical use is a regrade where only the graders changed, to save the tokens. In the Docker sandbox the host forwards its resolved value as `EVALS_RECOMMENDATIONS_ENABLED`, which overrides the `eval.config.js` baked into the image.

Recommendations are scoped to **custom** skills/MCP tools (never the agent's built-in tools), then persisted alongside scores and surfaced in the leaderboard. The step is safe by construction: it never throws, and it strips `.env*` from the prompt.

Three properties of that step are worth stating, because each fixes a way the analysis used to mislead:

- **Secrets are masked before anything leaves the machine.** Withholding `.env` is not enough for a CLI eval, where the credentials sit on the command line and in error bodies. `redactSecrets` (in `evals-core`) replaces credential *values* with `[REDACTED SECRET]` in the run trace, in MCP arguments, and in error text, and the same scrubber runs on the trace appended to an LLM judge and on the agent reply a `source: 'response' | 'both'` judge reads. The scrubber is pattern-based: it masks values next to a credential name and values with a recognisable shape (JWTs, PEM keys, vendor key prefixes, long opaque tokens), so a bare secret with neither passes through. For a fixture eval, the judge input also has the known secret values masked by exact match. By default (`traceTools: 'all'`), non-shell tool arguments are scrubbed with `redactArgs`/`redactSecrets` before they are capped, and content written to `.env*` files is withheld entirely. `traceCommands` and `traceTools` change the trace text, so they also change the judge input and its request hash. The value is replaced rather than the line dropped so a security grader still sees that a secret occupied that position. A judge prompt that checks for secret exposure must say **where** the marker counts as a violation, not treat every marker as one: the marker on the command that *creates* a resource is the harness masking a flag value on the way in, so a blanket "any marker fails" turns correct work into an automatic failure. Auth0 ids (`client_id`, `org_…`) stay readable, since a diagnosis that cannot name the resource is not a diagnosis.
- **A failed analysis says so.** On a proxy error or an unparseable response the result comes back with an empty list *and* an `error` string, and the report renders the reason. An empty list with no explanation reads as "this run was clean", which is the opposite of what a 500 means.
- **Findings stay attached to the run that produced them.** The report renders them inside each run's Recommendations panel, where the trace, graders, and metrics that produced them are one tab away, so a finding is read next to the evidence that produced it rather than as a free-floating claim.

## Run phases and artefacts

An agent job can be split so the model never runs next to the graders, and so stored outputs can be re-graded later:

- `--phase all` (default): run the agent, grade, score and generate recommendations in one process.
- `--phase agent --artifact-dir <dir>`: discovers and loads evals without `graders.ts`, runs the agent (setup, runner, compile command), then writes a self-contained **run artefact** to `<dir>/<eval>-<model>-<mode>[-<tools>]-<rand>/` and cleans up the workspace. Baseline jobs store the response text. A fixture eval also runs its fixture lifecycle in this phase (seed and pre-run snapshot before the agent, post-run snapshot as soon as the agent exits, cleanup at the end). Before the artefact is written, it scans for the known secrets and masks their values (see [Two-phase runs with fixtures](CLI_WORKFLOW_EVALS.md#two-phase-runs-with-fixtures)). A failed job stores an `error` artefact. No scores file is written; the process exits non-zero if any job errored.
- `--phase grade --artifact-dir <dir>`: finds artefacts, loads each eval with its graders, runs graders against the artefact's workspace snapshot and, for a fixture eval, the stored `fixture` block (no tenant or secret is needed), scores, generates recommendations (using the stored skill files; skipped with `recommendations.enabled: false`, which records `recommendations: null`) and writes the same `JobResult` JSON as `all`. Artefacts are read-only (except that an empty `workspace/` dropped by the artefact upload is recreated), so the same artefact can be graded repeatedly. Each successful judge result records `judge_input_hash` in the results JSON (`graders[]`): the sha256 of the exact `/chat/completions` request body (`buildJudgeRequest()` in `graders/llm-judge.ts`, the same function `llmJudge()` sends, over the files/trace/reply text that `buildJudgeEvidence()` in `graders/executors/llm-judge.ts` assembles for the judge executor), so it needs no LLM call to compute and is identical for `--phase all` and `--phase agent` → `--phase grade` on the same artefact (workspace files are listed in sorted order). In a fixture eval, `runGraders()` masks fixture-known secrets by exact value in every judge's input, the same masking the artefact gets, so this holds there too. The one exception is a workspace file whose path holds a known secret: the artefact drops it, so the hashes can differ. It is omitted for non-judge graders and errored judges. The hash does not affect scoring; it is what regrade keys on. `--judges <all|changed|none>` (grade phase only, default `all`) controls the judges: `all` calls the LLM for every judge. `changed` requires one or more `--previous-results <file>` (results JSON from an earlier run; absolute, or relative to the working directory like `--artifact-dir`; never written, so the phase exits 1 before grading if `--output` resolves to one of them); for each judge it builds the request offline with `buildJudgeEvidence()` → `buildJudgeRequest()`, looks the hash up across all previous files, and on a hit reuses the stored verdict (`passed` + `detail`, failures included) with `judge_reused: true` and no `cost_usd`; on a miss it calls `sendJudgeRequest()` as usual. Judges that errored (no hash) and entries written before hashing existed always re-run, and deterministic graders always run. A `level`-only edit reuses the verdict and scores it at the new level; any change to the question/context, judge model/`maxTokens`/`maxCodeChars`, the prompt template or the evidence (files/trace/reply, exclusions, `input`/`source`) changes the hash and re-runs the judge. An unreadable previous file exits 1; files with no `judge_input_hash` log a warning and every judge runs; conflicting verdicts for one hash use the first and warn. `none` omits judges from `graders[]` and records `skipped_judges: <n>` on the job result (scores are then not comparable with a full run; see [SCORING_METHODOLOGY.md](SCORING_METHODOLOGY.md)). `--previous-results` is rejected with `all` and `none`, and both flags (even `--judges all`) with any phase other than `grade`. The phase logs `[Grade] judges: N reused, M judged, E errored, K skipped`, where errored judges returned no verdict (an LLM or proxy error, a truncated or unparsable reply), carry no hash and are exactly the ones `changed` re-runs; recommendations stay controlled by `recommendations.enabled`. When several artefacts share an eval/model/mode/tools key (for example after re-running the agent phase into the same directory) only the newest (`createdAt`) is graded; the others are logged and skipped. `--eval`, and `--model`/`--mode`/`--tools`/`--agent-type` when passed explicitly, select the artefacts those flags would have produced as jobs (agent-type routing included, so `--agent-type claude-code --model gpt-…` finds the `claude-code` run; `--tools` and `--agent-type` apply to agent artefacts only). Only manifests are read for filtering, so a broken artefact outside the filters does not fail the phase. An explicit `--mode` names the output file as the `all` path would. Incomplete artefacts (no `manifest.json`) are skipped with a warning and never searched inside. `--braintrust` reports from the grade phase; the agent phase ignores it with a warning. Nothing is written when no artefact could be graded.

Both partial phases require `--dangerously-skip-sandbox`; the Docker sandbox runs a whole job in one container and is not split.

For a fixture eval, the agent phase writes the masked fixture data into the artefact and the grade phase reads it back, with no tenant access and no secret values:

```mermaid
%%{init: {'theme':'base', 'themeVariables': {
  'fontFamily':'ui-sans-serif, system-ui, sans-serif',
  'fontSize':'15px',
  'lineColor':'#495057','primaryTextColor':'#1A1A2E'
}}}%%
flowchart LR
    subgraph AgentPhase["Agent phase, --phase agent (has tenant and verifier credential)"]
        direction TB
        Open["Seed and pre-run snapshot<br/>openFixtureForRun()"]
        Agent["Run the agent<br/>executeAgentRun()"]
        Post["Post-run snapshot<br/>capturePost(), before compile"]
        Compile["Compile command"]
        Seal["Scan for known secrets and mask values<br/>sealFixtureRun()"]
        Write["Write run artefact<br/>writeRunArtifact()"]
        Close["Cleanup in finally<br/>close()"]
        Open --> Agent --> Post --> Compile --> Seal --> Write --> Close
    end

    subgraph Artefact["Run artefact (sensitive, masked fixture data)"]
        direction TB
        Run[("run.json<br/>record, compile result, fixture block")]
        WS[("workspace/ with secrets masked")]
    end

    subgraph GradePhase["Grade phase, --phase grade (no tenant, no secrets)"]
        direction TB
        Restore["Restore workspace<br/>restoreArtifactWorkspace()"]
        Rebuild["Rebuild fixture input<br/>fixtureGradingFromArtifact()"]
        Grade["Run graders<br/>tenantState on stored state, secretNotExposed on stored exposure"]
        Restore --> Rebuild --> Grade
    end

    Write ==> Run
    Write ==> WS
    Run ==> Rebuild
    WS ==> Restore

    classDef control fill:#E7F0FF,stroke:#4C6EF5,color:#1A1A2E;
    classDef work    fill:#FFE8CC,stroke:#E8590C,color:#1A1A2E;
    classDef data    fill:#D3F9D8,stroke:#2F9E44,color:#1A1A2E;

    class Open,Post,Close,Restore,Rebuild,Grade control;
    class Agent,Compile,Seal,Write work;
    class Run,WS data;
    classDef cluster fill:#FFFDF2,stroke:#E9D8A6,color:#5C4A1A;
    class AgentPhase,Artefact,GradePhase cluster;
```

An artefact (`packages/evals-core/src/artifact/`, schema version 1) is a directory with `manifest.json` (written last, so its presence means the artefact is complete), `run.json` (the `RunRecord`, resolved model, compile result and skill files for agent jobs, plus an optional `fixture` block for fixture evals with the masked snapshots and the secret exposure report) and `workspace/` (agent jobs only). The workspace snapshot is a byte-exact copy of exactly the files `collectFiles(workspace, workspace)` returns (a file that cannot be copied is skipped with a warning and listed in `workspaceSkipped`, as grading skips unreadable files too), which is the single walker every grading-time reader uses, so the restored directory yields identical file lists (including the same truncation at the file cap). Artefacts are **not redacted**, with one exception: for a fixture eval, the agent phase masks the exact values of known secrets in the run record, the compile result and the workspace files before it writes them. Graders need the raw trace and the agent's files, so treat artefacts as sensitive. Redaction still happens when results are serialised.

## Sandbox — running untrusted agent code safely

By default each job runs inside a hardened, ephemeral **Docker sandbox**. The container starts as root only long enough for the entrypoint (`docker/entrypoint.sh`) to apply network rules, then drops to an unprivileged user before any agent code runs. `cli/sandbox-runner.ts` scores and generates recommendations **inside** the box and writes `.eval-results.json`, so the host only reads the JSON back — agent output never executes on the host.

| Control | How it's enforced |
|---|---|
| **Network fail-closed** | `iptables` default-DROP on INPUT/OUTPUT/FORWARD; only established/related, loopback, and explicit DNS are allowed (`entrypoint.sh`). |
| **Read-only code** | `chmod -R a-w /app/node_modules /app/packages /app/apps` in the image — the agent can't mutate framework code (`docker/Dockerfile`). |
| **Validated mount** | The workspace mount is checked to live under the OS temp dir (`realpathSync(tmpdir())`) to prevent mounting arbitrary host paths (`sandbox/docker.ts`). |
| **Dropped privileges** | Runs as UID 1000 (`node`) with `--cap-drop=ALL` and `setpriv --inh-caps=-all`, so the process holds zero capabilities. |

`--dangerously-skip-sandbox` runs directly on the host instead (debugging only).

## Framework vs. consumer

The **framework** ([auth0/auth0-evals](https://github.com/auth0/auth0-evals)) — the engine, graders, runners, and eval suite — is environment-agnostic. A **consumer** supplies only two things to run it: a settings file (`eval.config.js` — which models, docs MCP server, and skills to use) and an access key (`LLM_API_KEY`, read from the env). Everything environment-specific lives in the consumer, so the framework stays clean and behaves identically wherever it runs.

| Consumer | What it is |
|---|---|
| **Laptop** | Clone + `npm install`, point `eval.config.js` at the models you want, put `LLM_API_KEY` in `.env`, run `npm run evals -- --eval <id> …`, then `npm run report`. For developing and spot-checking. |
| **CI pipeline** | A thin wrapper that **pins a framework version** (reproducible runs), **builds once** and shares `dist/` across workers, **fans out the full matrix** as sandboxed jobs, and **merges** every `scores-*.json` into one leaderboard. |

