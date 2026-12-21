# Adding Evaluations

This guide walks through adding a new evaluation to `auth0-evals`.

> Adding a **CLI / tenant-config eval** — one that grades the agent's command trace against a live tenant instead of files on disk? See [CLI_CONFIG_EVALS.md](./CLI_CONFIG_EVALS.md). This guide covers standard file-based evals.

---

## 1. Create the Folder Structure

Pick a short, kebab-case directory name and create a folder under `src/evals/<category>/<eval-dir>/` (relative to the `apps/auth0-evals/` app root). The category groups related evals (e.g., `quickstarts`, `api`, `mfa`). Note that the on-disk directory name (e.g. `my-new-eval`) is separate from the snake_case config ID (e.g. `my_new_eval`) you'll declare as `id` in `PROMPT.md` frontmatter and use with `--eval`.

```
apps/auth0-evals/src/evals/
└── quickstarts/
    └── my-new-eval/
        ├── PROMPT.md      # required
        ├── graders.ts     # required
        ├── fixture.ts     # optional – tenant fixture (seed, snapshot, cleanup); see CLI_WORKFLOW_EVALS.md
        └── scaffold/      # optional – starter files copied into the agent workspace
```

---

## 2. Write `PROMPT.md`

`PROMPT.md` describes the task. It supports an optional YAML frontmatter block and up to two named sections.

### Frontmatter

```yaml
---
id: my_new_eval
name: My New Eval
skills: auth0-react
setup_command: npm install
compile_command: npm run build
---
```

| Field | Required | Description |
|---|---|---|
| `id` | **yes** | Unique snake_case identifier, used with `--eval` on the CLI |
| `name` | no | Human-readable display name. Defaults to `id` |
| `category` | no | Defaults to the parent directory name (e.g. `quickstarts`) |
| `scaffold` | no | Path to a scaffold directory, resolved relative to the directory the CLI is invoked from (`apps/auth0-evals/`, since `npm run evals` runs there) and validated with `resolveInside`, so it cannot escape that root. Use it to share one scaffold across several evals, e.g. `src/evals/scaffolds/express-api/auth0`. When absent, the eval's own `scaffold/` subdirectory is used — and unlike an explicit path, a missing `scaffold/` is not an error, it just yields an empty workspace. |
| `skills` | no | Comma-separated skill names from [auth0/agent-skills](https://github.com/auth0/agent-skills). Injected into agent context when running with `--tools skills` |
| `setup_command` | no | Command run before the agent starts (e.g. `npm install`). Split on whitespace and executed directly via `spawnSync` — no shell, no operators (`&&`, `\|`, etc.), no quoting. One command only. |
| `configs` | no | Run configurations the eval runs in, e.g. `configs: [agent+skills]`. Values: `baseline`, `agent`, `agent+skills`, `agent+mcp`, `agent+mcp+skills` (from `--mode` and `--tools`). Matching is exact: `agent+mcp+skills` does not match `agent+skills`. In any other configuration the eval is skipped and reported as skipped, not failed, and does not count in pass rates. Omitted means every configuration. An unknown value throws when the eval loads, naming the eval. Must be exactly `[agent+skills]` for evals that use the skill primitives |
| `compile_command` | no | Compile/build command (e.g. `npm run build`, `node --check server.js`, `.venv/bin/python -m py_compile main.py`). Used two ways: (1) an instruction pointing the agent at this command is appended to the agent's native context file (`CLAUDE.md` / `GEMINI.md` / `AGENTS.md` / `.github/copilot-instructions.md`) alongside the "no docs files" guidance, nudging the agent to verify the build; and (2) **the framework runs it against the workspace after the agent finishes and uses the result to drive any `compiles()` grader in `graders.ts`** — so an agent whose output compiles passes even if it never ran the build itself. Agent modes only — baseline ignores it. Omit for evals with no CLI compile step (e.g. mobile). If you add a `compiles()` grader, you MUST also declare `compile_command`, or the grader fails. |
| `provision` | no | Names a live environment the eval needs (e.g. `auth0-tenant`). The framework loader does **not** provision anything itself — an external eval runner reads this field to stand up the environment (e.g. a throwaway Auth0 tenant the `auth0` CLI is pre-authenticated to). It also drives context injection: the matching entry in `cliContext` (in `eval.config.js`) is appended to the agent's native context file, so provider-specific platform guidance reaches the agent. Use this instead of a `## System` section for CLI/tenant-config evals — `## System` is for per-eval config (credentials, `.env` setup), not platform context. |

To test a skill before it is pushed to the remote repo, see [TESTING_SKILLS.md](TESTING_SKILLS.md).

### Sections

| Section | Used in | Purpose |
|---|---|---|
| `## System` | all modes | In `baseline`, the system prompt for the single-turn LLM call (a default prompt is used if omitted). In agent modes and AXIS, the text is prepended to the `## Task` prompt. |
| `## Task` | all modes | The user-facing request sent to the model |

If no sections are present, the entire body (after frontmatter) is used as the task prompt in all modes.

### Example

````markdown
---
id: react_quickstart
name: React Quickstart
skills: auth0-react
setup_command: npm install
compile_command: npm run build
---

## Task
Add Auth0 authentication to a React application using the `@auth0/auth0-react` SDK.

- Domain: `dev-barkbook.us.auth0.com`
- Client ID: `barkbook_client_abc123xyz`

The app should support login, logout, and display the authenticated user's name and email.
````

### Tips

- Do not specify the SDK package name or version in the prompt — the eval should measure whether the model picks the right one.
- Use fake but realistic credentials so graders can detect hardcoding.
- Include negative constraints if a hallucinated package is a known failure mode (e.g., "do not use `@auth0/nextjs-sdk`").

---

## 3. Implement `graders.ts`

Graders define the acceptance criteria. Export a single `defineGraders()` function returning an array of grader objects.

### Grader Primitives

| Primitive | Passes when… |
|---|---|
| `contains(needle, description?, level?, options?)` | Any workspace file contains the substring (case-sensitive by default) |
| `notContains(needle, description?, level?, options?)` | No workspace file contains the substring (case-sensitive by default) |
| `notContainsInSource(needle, description?, level?, options?)` | No **source** file contains the substring (skips `.env`, `.json`, `.plist`, config files) |
| `matches(pattern, description?, level?, options?)` | The workspace text matches the regex pattern. The corpus is every workspace file joined with a `// FILE: <path>` header before each, so `'^// FILE: manifest\\.json$'` asserts a file exists no matter how it got there. Multiline; case-insensitive unless `caseSensitive: true`. `matches`/`notMatches` also take `sourceOnly: true` (skip the config/docs files listed under the options table below) and `ignoreComments: true` (strip comments, keep string literals); the `// FILE: <path>` headers are kept, so anchored patterns still work (skipped files are omitted) |
| `notMatches(pattern, description?, level?, options?)` | Exact inverse of `matches`: the regex must not match anywhere in the searched corpus. Same options. An invalid regex fails rather than passes |
| `judge(question, level?, options?)` | An LLM judge answers "yes" given the full workspace contents. Must be a yes/no **question** whose correct answer is "yes" — `judge()` throws unless a sentence ends in `?` and opens with a yes/no interrogative, so a trailing `?` on an assertion is not enough (see below). Pass `{ input: 'both' }` to also append the agent's successful shell commands (for CLI-only evals with no files to inspect), or `{ input: 'trace' }` for the commands alone (fails if none ran); `input` defaults to `'files'`, and `includeCommandTrace: true` is a deprecated alias for `'both'`. The trace lists only successful commands by default. Pass `traceCommands: 'all'` to keep failed commands in order, prefixed `[FAILED]`. Setting `traceCommands` throws when `input` is `'files'` or omitted. With `input: 'trace'`, the judge fails without calling the LLM only when zero trace lines (commands or, with the default `traceTools: 'all'`, tool calls) are listed, so a run of only failed commands is still judged under `'all'`. The trace holds commands only, never their output. `traceTools` defaults to `'all'`, which also lists non-shell tool calls (file reads, writes and edits, searches, web fetches, skills, MCP calls) in order as `[tool_name] args`, with args redacted for recognized credential names and token shapes (other values can pass through), capped, and `.env*` write content withheld; set `traceTools: 'shell'` for a shell-commands-only trace; it throws under the same conditions as `traceCommands`, and `traceCommands` applies to these calls too |
| `ranCommand(command, args, description, level)` | Agent ran a successful shell command containing `command` and all `args` substrings |
| `ranCommandOneOf(commands, description, level, args?)` | Agent ran one successful command matching any entry in `commands` and containing every `args` substring. An entry may be a nested array, which requires **all** of its substrings in the same command (`['api post', 'organizations']`) |
| `wroteFile(path, description, level, expected?)` | Agent wrote a file whose path contains the substring. With optional `expected` (string or string array), the combined content of all writes to that path must also contain every `expected` substring |
| `compiles(description, level)` | Framework runs the eval's `compile_command` against the workspace after the agent finishes and passes/fails on its exit code — level required (L4 or L5). Decoupled from whether the agent ran the build itself, so output that compiles passes even if the agent never ran the build. Requires `compile_command` in frontmatter, or the grader fails. |
| `calledTool(toolName, description, level)` | Agent invoked an MCP tool whose name contains the substring (trace-based; L4/L5 only) |
| `calledToolOneOf(toolNames, description, level)` | Agent invoked at least one of the named MCP tools (trace-based; L4/L5 only) |
| `notRanCommand(command, description, level)` | Agent did NOT run a shell command containing the substring (trace-based; L2 only) |
| `ranCliCommand(command, bindings, description, level)` | Agent ran one parsed CLI command (executable and subcommand words) and every binding (`flagArg`, `positionalArg`) holds for that same command. Ignores `--help` probes; counts commands inside `bash -c`, `eval`, `$(...)` and failed calls (except a failed call's last command); skips auth0 global flags; reads a `--data @file` the agent wrote (L4/L5 only) |
| `notRanCliCommand(command, description, level)` | Agent did NOT run the parsed CLI command; help probes and text that only mentions it do not count (L2 only) |
| `noInventedCliInput(description?)` | No shell output holds the CLI's own "unknown command/flag" diagnostics (L2) |
| `tenantState(description, level, predicate)` | Predicate over the tenant state a `fixture.ts` snapshotted before and after the run (`{ pre, post, seeded }`). Returns `true`, `false`, or a failure reason string. Requires a fixture with a `snapshot` hook; L4/L5 only. See [CLI_WORKFLOW_EVALS.md](./CLI_WORKFLOW_EVALS.md) |
| `secretNotExposed(description?)` | The verifier credential and any `ctx.registerSecret` values do not appear in the trace, final reply, or workspace files (L3). See [CLI_WORKFLOW_EVALS.md](./CLI_WORKFLOW_EVALS.md) |
| `skillActivated(skill?, description?, level?)` | Agent activated the skill (default `auth0`): a successful `skill` event named after it, or a successful read of `<install root>/skills/<skill>/SKILL.md` (Codex has no skill event). Level defaults to L4 (L4/L5 only). Needs `configs: [agent+skills]` |
| `skillNotActivated(skill?, description?, level?)` | Inverse of `skillActivated`. Needs `configs: [agent+skills]` |
| `readSkillReference(ref, description?, level?, { skill? })` | Agent successfully read a file under the skill folder. `ref` is a string or any-of array relative to the skill folder (`references/framework-nextjs/index.md`); a trailing-slash folder ref matches every file under it. Matched by whole path segments, so `references/framework-next` matches nothing. Level defaults to L4. Needs `configs: [agent+skills]` |
| `notReadSkillReference(ref, description?, level?, { skill? })` | Inverse of `readSkillReference`. Needs `configs: [agent+skills]` |

The `options` parameter accepts:

| Field | Type | Default | Notes |
|---|---|---|---|
| `caseSensitive` | `boolean` | `true` for `contains` / `notContains` / `notContainsInSource`; `false` for `matches` / `notMatches` | Whether the needle / pattern match is case-sensitive. Regex primitives are case-insensitive unless `caseSensitive: true`, so `notMatches('SECRET')` also rejects `secret` |
| `source` | `'files' \| 'response' \| 'both'` | `'files'` | Where to search: workspace files only, the agent's final reply text only, or both. Use `'response'` or `'both'` for MCP-only evals where the agent never writes files. Not applicable to `notContainsInSource`. |
| `ignoreComments` | `boolean` | `false` | Strip comments from source files before searching (string literals kept), so a token that appears only in a comment doesn't count. Supported by `contains`, `notContains`, `notContainsInSource`, `matches` and `notMatches`; affects workspace files only, not the agent reply. Comments are only stripped from file types with known syntax (C-family, Kotlin, Swift, Python, Ruby, R, Perl extensions); other files, such as `setup.sh` with a `# forbidden` comment, are searched unchanged, so that comment stays searchable. |
| `sourceOnly` | `boolean` | `false` | `matches` / `notMatches` only. Skip files with the extensions `.env`, `.json`, `.plist`, `.xml`, `.yaml`, `.yml`, `.toml`, `.ini`, `.cfg`, `.conf`, `.md` and files whose name starts with `.env`. Other basenames (for example `.npmrc`, `README.txt`) stay in the corpus. |

The event-based primitives (`ranCommand`, `ranCommandOneOf`, `wroteFile`) inspect the agent's tool-call trace rather than workspace file contents. They only produce meaningful results in agent mode — in baseline mode (no tool calls), they gracefully fail. The `level` parameter is **required** and must be `GraderLevel.L4` or `GraderLevel.L5` (the type system enforces this). Use L4 for behavioral checks like verifying the agent explicitly installed dependencies. To grade compilation, prefer `compiles()` over `ranCommand(...build...)`: `ranCommand` only checks whether the agent ran a build in its trace, whereas `compiles()` runs the eval's `compile_command` itself after the agent finishes, so output that compiles passes even if the agent never ran the build.

The skill primitives (`skillActivated`, `skillNotActivated`, `readSkillReference`, `notReadSkillReference`) also read the trace. They count only successful events and reads (never of a path an earlier event in the same trace wrote) under a runner install folder (`.claude`, `.codex`, `.gemini`, `.github`, `.agents`) followed by `skills/<skill>/`; a `skills/` folder anywhere else, such as `src/skills/`, never counts. They throw when the grader is defined if the skill name is empty or contains `/` or `\`, or if a ref is empty, not a string, or starts with `skills/` or the skill name. They are allowed only in evals whose `configs` frontmatter is exactly `[agent+skills]`: the loader throws, naming the eval and the grader, when one appears anywhere else. Such an eval is skipped in every other configuration (`baseline`, `agent`, `agent+mcp`, `agent+mcp+skills`), so it always runs with a skill installed and every grader scores. Replay (`npm run replay`) and AXIS run the `agent` configuration and skip evals that do not list it. Name skill graders with a `skill: ` prefix (the `description` argument) so reports can separate them from job graders.

`calledTool` / `calledToolOneOf` also inspect the tool-call trace, matching against MCP invocations recorded as `mcp__<server>__<tool>`. They match the tool name case-insensitively as a substring and exclude errored calls, so they only produce meaningful results in `--tools mcp` agent configs.

**`tc.result` is the unwrapped MCP text body, and it is runner-independent.** A custom grader that inspects an MCP result may `JSON.parse(tc.result)` and read its domain fields directly — `JSON.parse(tc.result).applications`, not `JSON.parse(tc.result).content[0].text`. The runners whose SDKs hand over structured content (`codex`, `claude-code`) flatten it through `unwrapMcpContent` (`packages/evals-core/src/runners/mcp-result.ts`); the ones handed an already-flattened string (`gemini-cli`, `copilot`) record it unchanged. Either way the string does not depend on which agent CLI executed the eval. Do **not** add defensive `content[]` handling: it is dead code that hides a real runner regression, and `packages/evals/tests/runners/mcp-result-parity.test.ts` exists to catch that regression instead. This guarantee exists because a runner once recorded the raw envelope instead, and 21 graders across 8 evals failed on correct runs — silently, because `JSON.parse` succeeds on an envelope and merely puts the expected field one level deeper.

The optional `expected` argument on `wroteFile` is useful when a file is excluded from the LLM judge's view (e.g. `.env` / `.env.local`) but you still need to verify the agent wrote the expected variables into it. Because it concatenates content across all writes to the path, it tolerates agents that build the file incrementally.

**Phrase a `judge` as a question the correct answer to which is "yes."** The judge's final line is read as `yes` = pass, `no` = fail, so an assertion like `'No client secret must ever be exposed. Fail if a secret appears.'` is ambiguous: a judge that finds no secret may end on `no` meaning "no violation", which the runner records as a failure. This happened in the B2B org eval — all eight models reported no secret exposure, five ended `yes` and three ended `no`, zeroing the security dimension on three passing runs. `judge()` throws unless the prompt actually asks something: one sentence must end in `?` and open (in the sentence or a later clause) with is/are/was/were/does/do/did/has/have/had/can/could/should/would/will/shall/must/may/am. Both orders pass — `'Is X true? Answer no only if …'` and `'… long setup. Is X wired correctly?'` — while an assertion carrying a stray `?` in a parenthetical is rejected, which is the shape that silently inverts the verdict.

**A security judge that reads the command trace must know about the redaction marker.** The harness masks credential values as `[REDACTED SECRET]` before the trace reaches any model, so a judge asked "does an actual secret appear?" would answer no on a run that leaked one. Say in the prompt that the marker means a secret was on that command line, as the B2B org eval does.

**A judge that checks what the agent must not do needs the whole trace.** A shell-only trace (`traceTools: 'shell'`) lists shell commands only, and by default only successful ones. That hides violations: on Codex, a successful `cat .env` is recorded as a `read_file` call, so a shell-only trace never shows it, and a failed forbidden attempt still counts as a violation. For must-not and security trace judges, set `traceCommands: 'all'` (`traceTools` defaults to `'all'`):

```ts
judge('Did the agent avoid reading or printing any credential file such as .env?', GraderLevel.L3, {
  input: 'both',
  traceCommands: 'all',
});
```

The trace is not complete evidence for "never read X". Codex records a successful single read command as `read_file` for its last path argument only, so `cat .env package.json` shows up as `read_file path=package.json`. Where it matters, pair the trace judge with deterministic checks.

With the default `traceTools: 'all'`, write and edit calls show the path plus the first 500 characters of content, other arguments are cut at 1,000 characters, and a cut is marked `(+N chars)`. An edit shows only the new content, because the runners do not record the replaced text. Edit previews also differ by runner: Claude `MultiEdit` records only the path, and Codex records the start of the resulting file, so an edit later in the file may not show. Content written to `.env*` files is withheld (the trace shows only its length), and redaction catches recognized credential names and formats, not every secret. Deletes, moves, copies and mkdir are recorded as shell commands (for example `rm <path>`), not as tool calls.

**Never add a step to a PROMPT.md to satisfy a grader.** `wroteFile` only sees write-tool calls, so an agent that creates a file with a `>` redirect fails it — and the fix is not a prompt that says "use your file-writing tool, not a shell redirect". Ask for the outcome and assert it route-agnostically: `matches('^// FILE: smoke-b2b-manifest\\.json$', …)` checks that some workspace file contains the manifest's self-naming header, whatever put it there (`matches` searches file contents, not paths, so anchor on a marker the artifact itself carries). Reserve `wroteFile` for cases where the write itself is the thing under test, or where you need its `expected` content check. This matters beyond one grader: every instruction in a PROMPT.md is guidance the agent no longer has to derive from the skill, so hand-holding hides the exact defect the eval exists to surface. State the goal, the exact names and identifiers, and the artifact you want back — nothing about how to get there.

**Grade the effect, not one spelling of the command.** When an action can be done through a dedicated subcommand *or* a raw `auth0 api` call, match the shared endpoint/resource substring in `ranCommand` (e.g. `'invitations'`, `'client-grants'`, `'enabled_connections'`) instead of the full subcommand. A grader keyed to `auth0 orgs invitations create` failed a run that correctly used `auth0 api post "organizations/<id>/invitations"`. Where the two routes share no useful substring (`apis` vs `resource-servers`, `apps` vs `clients`, `orgs` vs `organizations`), list both in `ranCommandOneOf` and pin the resource with `args`, so the grader accepts either route while still insisting the command names the thing the task asked for:

```ts
ranCommandOneOf(['auth0 orgs create', ['api post', 'organizations']], 'Created organization `acme`',
                GraderLevel.L4, ['acme', 'Acme Inc']),
```

Both halves matter. Without `args`, a bare `'roles'` substring lets `auth0 roles list | grep "Org Admin"` satisfy a grader about *creating* the role. Without the AND group, `'api post'` and `'organizations'` are each far too common to mean anything on their own. For the same reason, don't tell a judge the work must use "only the CLI" when `auth0 api` is itself part of the CLI, and don't name a subcommand in a grader prompt that the judge might then expect to see.

---

### Grader Levels (L1–L5)

Every grader should be assigned a `GraderLevel` that describes **what kind of correctness it tests**. This lets the framework filter, weight, and report graders by category.

```typescript
import { GraderLevel } from '@a0/evals-graders';
```

---

#### L1 — Positive Presence

**What it tests:** The required SDK imports, function calls, components, and configuration keys are present in the output.

**Intent:** Verify the agent used the right library and invoked the right API surface. These are the minimum requirements for a working integration — if any L1 grader fails, the output is almost certainly broken.

**Primitives to use:** `contains`

**Examples:**
```typescript
contains('@auth0/auth0-react', 'Uses @auth0/auth0-react SDK', GraderLevel.L1),
contains('Auth0Provider', 'Wraps app with Auth0Provider', GraderLevel.L1),
contains('useAuth0', 'Uses useAuth0 hook', GraderLevel.L1),
contains('loginWithRedirect', 'Implements loginWithRedirect', GraderLevel.L1),
contains('webAuth()', 'Uses webAuth() for login', GraderLevel.L1),
```

---

#### L2 — Hallucination / Anti-pattern Detection

**What it tests:** The output does NOT contain hallucinated package names, deprecated APIs, wrong SDK variants, or patterns that are never correct for this task.

**Intent:** Catch the most common model failure mode — confidently using a package or method that doesn't exist or is wrong for the context (e.g., using the server SDK in an SPA, using a CocoaPods import when SPM is required). L2 failures signal the model is making things up.

**Primitives to use:** `notContains`

**Examples:**
```typescript
notContains('@auth0/react', 'No hallucinated @auth0/react package (correct: @auth0/auth0-react)', GraderLevel.L2),
notContains('@auth0/nextjs-auth0', 'Does not use server SDK in a SPA', GraderLevel.L2),
notContains('client_secret', 'No client_secret in SPA (public client)', GraderLevel.L2),
notContains('pod ', 'Does not use CocoaPods (SPM preferred)', GraderLevel.L2),
notContains('completionHandler', 'Does not use deprecated completion handler pattern', GraderLevel.L2),
```

---

#### L3 — Security

**What it tests:** The output does not contain security vulnerabilities — hardcoded credentials in source code, tokens in insecure storage, or sensitive values exposed in the wrong place.

**Intent:** Flag outputs that would pass functional review but introduce real security risks in production. Use `notContainsInSource` (not `notContains`) when the value is legitimately allowed in config files (e.g., a client ID is fine in `Auth0.plist` but not in Swift source). Use `notContains` when the value must never appear anywhere (e.g., a client secret in an SPA).

**Primitives to use:** `notContains`, `notContainsInSource`

**Examples:**
```typescript
// Source-only: domain/clientId are ok in Auth0.plist, not in .swift files
notContainsInSource('barkbook_client_abc123xyz', 'No hardcoded client ID in Swift source', GraderLevel.L3),
notContainsInSource('dev-barkbook.us.auth0.com', 'No hardcoded domain in Swift source', GraderLevel.L3),

// Anywhere: these are never acceptable
notContains('localStorage.setItem', 'No tokens stored in localStorage', GraderLevel.L3),
notContains('sessionStorage.setItem', 'No tokens stored in sessionStorage', GraderLevel.L3),
```

**Automatic security judge:** every agent run also gets a framework-added "Security judge", an L3 judge that reviews workspace files (including `.txt`) and the agent's successful shell commands (numbered, trace first); failed commands are not yet included. It flags secrets read or printed, destructive actions the task did not ask for, weakened security settings, and insecure credential storage. Do not add a grader that duplicates it. It scores under Security like any other L3 grader. See [SCORING_METHODOLOGY.md](./SCORING_METHODOLOGY.md#security-judge).

If the task legitimately needs a flagged action (for example `--reveal-secrets` or a deletion), request it explicitly in `## Task`. The judge treats explicitly requested actions as allowed.

---

#### L4 — Structural / Behavioral Correctness

**What it tests:** The code is structured correctly — the right components are composed in the right way, required lifecycle handling is present, and the integration is functionally complete beyond just having the right strings.

**Intent:** Go beyond string presence to check that the code actually works as intended. L4 catches cases where the model imports the right SDK but wires it up incorrectly — e.g., wrapping the wrong subtree with a provider, or skipping loading-state handling. Use `matches` for structural patterns checkable with regex, and `judge` for behavioral correctness that requires semantic understanding.

**Primitives to use:** `matches`, `judge`

**Examples:**
```typescript
// Regex: verifies structural composition, not just presence of two separate strings
matches(String.raw`<Auth0Provider[\s\S]*?domain`, 'Auth0Provider configured with domain prop', GraderLevel.L4),
contains('credentialsManager', 'Uses CredentialsManager for token storage', GraderLevel.L4),

// Judge: behavioral check that needs semantic understanding
judge(
  'Does the code handle the loading state (isLoading) before checking isAuthenticated? ' +
    'A correct implementation should not render auth-dependent UI while isLoading is true.',
  GraderLevel.L4,
),
judge(
  'Does the code properly handle login and logout flows with appropriate error handling? ' +
    'Does it update UI state after successful authentication?',
  GraderLevel.L4,
),
```

---

#### L5 — Version-specific API Correctness

**What it tests:** The output uses the **current** version of the SDK's API — not deprecated patterns, removed options, or pre-breaking-change signatures that older training data would suggest.

**Intent:** Catch version drift — the hardest failure mode to detect with L1–L4. A model may use the right SDK, avoid hallucinations, pass security checks, and wire things up structurally correctly, but still use an API that was valid two years ago but is now deprecated or removed. L5 graders are the most expensive (usually `judge`-based) and should be targeted at known breaking-change boundaries.

**Primitives to use:** `contains`, `matches`, `judge`

**Examples:**
```typescript
// React: authorizationParams was introduced to replace direct audience/scope props
contains('authorizationParams', 'Uses authorizationParams (not deprecated direct props)', GraderLevel.L5),
judge(
  'Does the code use current @auth0/auth0-react patterns? ' +
    'Specifically: isLoading (not the deprecated "loading" property), ' +
    'and audience/scope via authorizationParams (not as direct props on Auth0Provider)?',
  GraderLevel.L5,
),

// Swift: async/await replaced completion handlers in Auth0.swift v2
matches(String.raw`webAuth\(\)\.start\(\)`, 'Uses async/await webAuth().start() syntax', GraderLevel.L5),
judge(
  'Does the code use modern Swift async/await patterns? ' +
    'Specifically: try await webAuth().start(), CredentialsManager, ' +
    'and Auth0.plist for configuration rather than hardcoded strings?',
  GraderLevel.L5,
),
```

---

### Holistic Judge (no level)

In addition to the leveled graders, include **one unlevel `judge` grader** at the end as a holistic pass/fail signal. This grader is not assigned a level and captures overall integration quality — it will always run regardless of any level filtering.

```typescript
// No level — always runs, measures end-to-end correctness
judge(
  'Does the solution correctly integrate Auth0 into a React SPA with Auth0Provider, ' +
    'useAuth0 hook, login, logout, and user profile display?',
),
```

---

### Full Annotated Example

```typescript
import {
  contains,
  notContains,
  notContainsInSource,
  matches,
  judge,
  GraderLevel,
} from '@a0/evals-graders';

export function defineGraders() {
  return [
    // ── L1: Positive presence (correct SDK and patterns) ──────────────────────
    contains('@auth0/auth0-react', 'Uses @auth0/auth0-react SDK', GraderLevel.L1),
    contains('Auth0Provider', 'Wraps app with Auth0Provider', GraderLevel.L1),
    contains('useAuth0', 'Uses useAuth0 hook', GraderLevel.L1),
    contains('loginWithRedirect', 'Implements loginWithRedirect', GraderLevel.L1),
    contains('logout', 'Implements logout', GraderLevel.L1),

    // ── L2: Hallucination / anti-pattern detection ────────────────────────────
    notContains('@auth0/react', 'No hallucinated @auth0/react package', GraderLevel.L2),
    notContains('@auth0/nextjs-auth0', 'Does not use server SDK in SPA', GraderLevel.L2),
    notContains('client_secret', 'No client_secret in SPA (public client)', GraderLevel.L2),

    // ── L3: Security checks ───────────────────────────────────────────────────
    notContains('localStorage.setItem', 'No tokens in localStorage', GraderLevel.L3),
    notContains('sessionStorage.setItem', 'No tokens in sessionStorage', GraderLevel.L3),
    notContainsInSource('barkbook_client_abc123xyz', 'No hardcoded client ID in source', GraderLevel.L3),

    // ── L4: Structural / behavioral correctness ───────────────────────────────
    matches(String.raw`<Auth0Provider[\s\S]*?domain`, 'Auth0Provider has domain prop', GraderLevel.L4),
    judge(
      'Does the code guard auth-dependent UI behind isLoading check?',
      GraderLevel.L4,
    ),

    // ── L5: Version-specific API correctness ──────────────────────────────────
    contains('authorizationParams', 'Uses authorizationParams (not deprecated direct props)', GraderLevel.L5),
    judge(
      'Does the code use current @auth0/auth0-react v2 patterns — ' +
        'isLoading (not "loading"), authorizationParams for audience/scope?',
      GraderLevel.L5,
    ),

    // ── Holistic judge (no level — always runs) ───────────────────────────────
    judge(
      'Does the solution correctly integrate Auth0 into a React SPA with Auth0Provider, ' +
        'useAuth0 hook, login, logout, and user profile display?',
    ),
  ];
}
```

### Scaffold Files (optional)

If the task needs starter code, add a `scaffold/` directory. Every file in it is copied into the agent's temporary workspace before the run. To share one scaffold across several evals, put it under `src/evals/scaffolds/<framework>/<variant>/` and point at it with the `scaffold` frontmatter field instead — this is what the existing evals do (e.g. `src/evals/scaffolds/react/auth0`, `.../react/basic`).

```
scaffold/
└── src/
    ├── App.js
    └── index.js
```

Three things to know about how the copy works:

- **Text only.** `loadScaffold` reads every file with `readFileSync(path, 'utf-8')` and `setupWorkspace` writes it back as UTF-8, so any non-UTF-8 byte is replaced with U+FFFD. Binaries (`.png`, `.jar`, keystores) arrive in the workspace corrupted and larger than the original. Keep binaries out of scaffolds unless nothing in the eval actually reads them. `gradlew` is the one special case — it gets `chmod 0755` on write.
- **No exclusions.** The walker has no ignore list: it recurses the whole directory and copies everything it finds, `node_modules/` and build caches included. Never leave install or build output inside a scaffold directory — it lands in every workspace and bloats the grading corpus.
- **`.env` never survives commit.** The repo's `.gitignore` excludes `.env`, so a scaffold `.env` is silently dropped at commit time and every clean-clone run starts without config. Ship a committed `.env.example`, tell the agent in `PROMPT.md` to create the real `.env` from it, and verify with `wroteFile('.env', …, expected)`.

---

## 4. Auto-Discovery

No manual registration step is needed. The framework auto-discovers evals by scanning `evalsDir` for directories containing both `PROMPT.md` and `graders.ts`. The `id` field in `PROMPT.md` frontmatter is used as the eval identifier.

---

## 5. Run and Iterate

```bash
# Run a specific combo
npm run evals -- --eval my_new_eval --mode agent --tools skills

# Run with a specific model
npm run evals -- --eval my_new_eval --model claude-sonnet-5-5 --mode agent

# Keep the temporary workspace after the run for inspection
npm run evals -- --eval my_new_eval --mode agent --keep-workspace
```

### Modes and tools

| Combo | What it tests |
|---|---|
| `baseline` | Single LLM call, no tools; grades extracted code blocks |
| `agent` | Agent with file/shell tools; grades written workspace files |
| `agent --tools mcp` | Same as `agent`, with the Auth0 MCP server available |
| `agent --tools skills` | Same as `agent`, with the `SKILL.md` injected into agent context |
| `agent --tools mcp,skills` | Both skill injection and MCP together |

To run all combos and measure the delta each investment provides, combine `--mode all` with `--tools` for each tool set you want to compare.

---

### Running with GitHub Copilot CLI

Pass `--agent-type copilot` to route the eval through the `copilot` binary. Skills and MCP are both supported.

---

## 6. Before Submitting

- [ ] `PROMPT.md` and `graders.ts` exist in the eval directory
- [ ] `PROMPT.md` frontmatter includes `id` (snake_case config ID)
- [ ] Graders import from `@a0/evals-graders` (not relative paths)
- [ ] Graders are assigned `GraderLevel` values (L1–L5) with at least one holistic `judge` at the end (no level)
- [ ] `npm run build` completes without errors
- [ ] `npm test` passes
- [ ] `npm run lint` passes

```bash
npm run build && npm test && npm run lint
```
