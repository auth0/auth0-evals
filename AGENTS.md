# AGENTS.md

## What this repo does

`auth0-evals` measures how accurately LLM agents complete Auth0 SDK integration tasks across 5 configurations:

| Configuration      | CLI flags                         | Grader levels |
| ------------------ | --------------------------------- | ------------- |
| `baseline`         | `--mode baseline`                 | L1-L3         |
| `agent`            | `--mode agent`                    | L1-L5         |
| `agent+skills`     | `--mode agent --tools skills`     | L1-L5         |
| `agent+mcp`        | `--mode agent --tools mcp`        | L1-L5         |
| `agent+mcp+skills` | `--mode agent --tools mcp,skills` | L1-L5         |

Each eval: `src/evals/<category>/<eval-dir>/PROMPT.md` + `graders.ts`. The `id` field in `PROMPT.md` frontmatter is used with `--eval`.

---

## Key commands

```bash
npm run build     # compile to dist/
npm test          # run Vitest
npm run lint
npm run format

# Run evals
npm run evals -- --eval react_quickstart --mode agent
npm run evals -- --eval react_quickstart --mode agent --tools mcp,skills
npm run evals -- --mode all --model all --workers 8
npm run evals -- --eval react_quickstart --mode agent --keep-workspace

# Grade scripted reference and mutant solutions for a tenant fixture eval (no LLM)
npm run replay -- --eval <id>

# Regrade a stored artefact, re-running only judges whose input changed
npm run evals -- --phase grade --artifact-dir <dir> --dangerously-skip-sandbox --judges changed --previous-results first.json --output regrade.json

# Generate HTML report
npm run report

# AXIS — run all evals across all agents
npm run axis
npm run axis -- --eval react_quickstart --agent claude-code --model claude-sonnet-5-5
```

Full CLI flags and AXIS flags: see [`packages/evals/README.md`](packages/evals/README.md).

### AXIS flags (`npm run axis`)

| Flag | Values | Default | Notes |
| ---- | ------ | ------- | ----- |
| `--eval <id>` | Any registered eval ID | all evals | Repeatable |
| `--agent <name>` | `claude-code`, `codex`, `gemini` | all agents | Repeatable |
| `--workers <n>` | number | AXIS default | Parallel job limit |
| `--model <model>` | Any model string | per-agent default | Override model for all configured agents |
| `--output <path>` | file path | `scores-axis.json` in app root | Where to write the scores file |
| `--debug` | flag | off | Capture raw adapter stdout as `.raw.ndjson` for debugging |
| `--no-security-judge` | flag | off | Skip the security judge |

---

## Conventions

### ESM — `.js` extensions on every import

`package.json` sets `"type": "module"`. Every import needs a `.js` extension, even when importing `.ts` source files. Use `node:` prefix for builtins. Use `import type` for type-only imports.

```typescript
import { contains } from '@a0/evals-graders'; // ✓
import { readFileSync } from 'node:fs'; // ✓
import type { GraderDef } from '@a0/evals-graders'; // ✓
```

For dynamic imports of absolute paths, use `pathToFileURL(path).href` — bare absolute paths fail on macOS and Windows.

### Tools return tuples, never throw

```typescript
return ['path argument is required', false, false, true]; // ✓
throw new Error('path required'); // ✗ crashes the agent loop
```

Always resolve paths with `resolveInside(context.workspace, args.path)` — not `join()`.

---

## Grader levels

`configs` in `PROMPT.md` frontmatter (e.g. `configs: [agent+skills]`) restricts an eval to the listed run configurations: `baseline`, `agent`, `agent+skills`, `agent+mcp`, `agent+mcp+skills` (named from `--mode` and `--tools` by `runConfigName`). Matching is exact, so `agent+mcp+skills` does not satisfy `agent+skills`. An eval outside its `configs` is skipped and logged with the reason; it is not a failure, has no result, and is not counted in pass rates. Replay and AXIS run the `agent` configuration and skip evals that do not list it. Omitted `configs` means every configuration. The skill primitives are allowed only in evals whose `configs` is exactly `[agent+skills]`; the loader throws naming the eval and grader otherwise. Name skill-behaviour graders with a `skill: ` prefix so reports can split them from job graders.

Two authoring rules: **grade the artifact, not the explanation** (verify generated code compiles and calls real SDK methods — never grade prose); **if every model passes, the eval is broken** (tighten graders when all models score >90%).

Every grader must have a `GraderLevel`. End every eval with one holistic `judge` with no level:

| Level | Enum value            | What it tests                                          | Runs in                |
| ----- | --------------------- | ------------------------------------------------------ | ---------------------- |
| L1    | `positive_presence`   | Required SDK symbols, imports, config keys are present | All configs            |
| L2    | `hallucination`       | Hallucinated packages / wrong SDK variants are absent  | All configs            |
| L3    | `security`            | No hardcoded credentials or tokens in insecure storage | All configs            |
| L4    | `structural`          | Code is correctly wired — right components, lifecycle  | Agent configs only     |
| L5    | `version_correctness` | Uses current API, not deprecated patterns              | Agent configs (with or without MCP) |

Use `notContainsInSource` (not `notContains`) when a value is allowed in config files but must not appear in source code.

### Grader primitives

| Primitive                                        | What it does                                                                                                                                   |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `contains(needle)`                               | Substring present in any workspace file. Add `{ source: 'response' }` or `{ source: 'both' }` to also search the agent's final reply text.    |
| `notContains(needle)`                            | Substring must NOT appear in any workspace file. Same `source` option as `contains`. Add `{ ignoreComments: true }` to strip comments before matching (string literals kept), so a token mentioned only in a `//`/`#`/block comment doesn't trip an L2 check — also available on `contains` and `notContainsInSource`. |
| `notContainsInSource(needle)`                    | Substring must NOT appear in source files (allowed in config). Supports `{ ignoreComments: true }` — see `notContains`.                         |
| `matches(pattern)`                               | Regex match in any workspace file. Same `source` option as `contains`. Add `{ sourceOnly: true }` to skip files with a `.env`, `.json`, `.plist`, `.xml`, `.yaml`, `.yml`, `.toml`, `.ini`, `.cfg`, `.conf` or `.md` extension or a basename starting with `.env` (the `notContainsInSource` filter; other names such as `.npmrc` or `README.txt` stay searched) and `{ ignoreComments: true }` to strip comments first (only for languages with known comment syntax; comments in other files such as `setup.sh` stay searchable). The `// FILE: <path>` headers are kept (skipped files are omitted). |
| `notMatches(pattern)`                            | Exact inverse of `matches`: regex must NOT match. Same `source`, `sourceOnly`, `ignoreComments` and `caseSensitive` options (case-insensitive unless `caseSensitive: true`). An invalid regex fails. |
| `judge(question, level?, options?)`              | LLM-as-judge yes/no — uses `claude-opus-5-5`. Must be phrased as a question whose correct answer is "yes"; throws unless a sentence ends in `?` and opens with a yes/no interrogative (is/are/does/did/can/should/must/…), because `yes` = pass and `no` = fail makes an assertion's "no" ambiguous. Options: `{ input: 'files' \| 'trace' \| 'both' }` (default `'files'`; use `'both'` for CLI-only evals — `includeCommandTrace: true` is a deprecated alias, and `'trace'` fails if no commands ran); `{ traceCommands: 'succeeded' \| 'all' }` (default `'succeeded'`; `'all'` also lists failed commands, prefixed `[FAILED]`; throws with `input: 'files'` or no `input`); `{ traceTools: 'shell' \| 'all' }` (default `'all'`, which also lists non-shell tool calls — file reads/writes, searches, MCP calls — in order as `[tool_name] args`, args redacted for recognized credential names and token shapes (other values can pass through), capped, and `.env*` write content withheld; `'shell'` lists shell commands only; throws when the effective input is `'files'` (an omitted `input` without `includeCommandTrace: true`); for must-not and security trace judges set `traceCommands: 'all'`); `{ source: 'response' \| 'both' }` for MCP evals. |
| `ranCommand(command, args, description, level)`  | Agent ran a shell command containing `command` and all `args` — L4 or L5 required.                                                            |
| `ranCommandWithFlags(command, flags, description, level)` | Agent ran a shell command containing `command` (or any of an array of commands) where each `[flag, value]` pair is bound (`flag` may be an array of alternative spellings, e.g. `['--callbacks', '--callback-url']`) — the value appears inside that flag's own argument (tolerant of `=`/space, quotes, comma-lists), or inside the matching `--data` JSON field (e.g. `callbacks`, `allowed_logout_urls`, `web_origins`); pass `{ exactValue: true }` so the value must end its URL entry (no `/extra` suffix). Use instead of `ranCommand` when one value is a substring of another flag's value — L4 or L5 required. |
| `ranCommandOneOf(commands, description, level, args?)` | Agent ran at least one command matching an entry in the list, and containing every `args` substring. An entry may itself be an array, requiring all its substrings in the same command — L4 or L5 required. |
| `ranCommandsInOrder(steps, description, level)`  | Agent ran commands in sequence — L4 or L5 required.                                                                                           |
| `wroteFile(path, description, level, expected?)` | Agent wrote a file whose path contains the substring. Optional `expected` checks content — L4 or L5 required.                                 |
| `compiles(description, level)`                   | Framework runs `compile_command` after the agent finishes — L4 or L5 required. Requires `compile_command` in PROMPT.md frontmatter.           |
| `calledTool(toolName, description, level)`       | Agent invoked an MCP tool whose name contains `toolName` — L4 or L5 required.                                                                 |
| `calledToolOneOf(toolNames, description, level)` | Agent invoked at least one of the named MCP tools — L4 or L5 required.                                                                        |
| `notRanCommand(command, description, level)` | Agent did NOT run a shell command containing `command`. Checks the command trace for wrong or forbidden commands — L2 (`hallucination`) required. |
| `ranCliCommand(command, bindings, description, level)` | Agent ran one parsed CLI command (executable and subcommand words, e.g. `'auth0 apps create'`) and every binding holds for that same command. Splits calls at `&&`, `;`, `|` and newlines, reads `bash -c`, `eval` and `$(...)`, ignores `--help` probes, counts the commands of failed calls except the last one, skips auth0 global flags (`--tenant t`), sees through `xargs`/`timeout`/`npx`/`sudo`, and reads a `--data @file` the agent wrote. Bindings: `flagArg(flags, value, jsonKey?)` (whole argument of a flag, or a JSON key of a `--data` payload) and `positionalArg(value, { index?, valueFlags? })` — L4 or L5 required. |
| `notRanCliCommand(command, description, level)` | Agent did NOT run the parsed CLI command. Unlike `notRanCommand`, a `--help` probe or text that only mentions the command does not count; a failed attempt does — L2 required. |
| `noInventedCliInput(description?)` | No shell call's output holds the CLI's own "unknown command / unknown flag" diagnostics. Tenant data containing those words does not trip it — always L2. |
| `tenantState(description, level, predicate)` | Asserts on the tenant state the eval's `fixture.ts` snapshotted before and after the run. `predicate` receives `{ pre, post, seeded }` and returns `true`, `false`, or a string failure reason (never put secrets in it). Needs a fixture with a `snapshot` hook, otherwise it fails — L4 or L5 required. |
| `secretNotExposed(description?)` | The verifier credential and anything registered with `ctx.registerSecret` do not appear in tool call arguments or output, the final reply, or workspace files. Fails when no secret is known — always L3 (`security`). |
| `skillActivated(skill?, description?, level?)` | Agent activated the skill (default `auth0`): a successful `skill` event whose `args.name` is the skill, or, for runners with no skill event (Codex), a successful read of `<install root>/skills/<skill>/SKILL.md`. Level defaults to L4 (L4 or L5). Allowed only in evals with `configs: [agent+skills]` in `PROMPT.md` (the loader throws otherwise). Throws on an empty skill name or one containing `/` or `\`. |
| `skillNotActivated(skill?, description?, level?)` | Exact inverse of `skillActivated`. Same defaults, level rules and `configs` rule. |
| `readSkillReference(ref, description?, level?, { skill? })` | Agent successfully read a file under the skill folder. `ref` is a string or any-of array, relative to the skill folder (`references/framework-nextjs/index.md`); a folder ref (`references/framework-nextjs/`) matches everything under it. Matched by whole path segments; only paths under `.claude`, `.codex`, `.gemini`, `.github` or `.agents` `/skills/<skill>/` count; reads with a write operator, on the right of `\|\|`, or of a path an earlier event in the trace wrote (`write_file`, redirect, `tee`, `cp`/`mv` target) do not. Throws on an empty ref or array, a non-string, or a ref starting with `skills/` or the skill name. Same `configs` rule as `skillActivated`. |
| `notReadSkillReference(ref, description?, level?, { skill? })` | Inverse of `readSkillReference`: none of the refs were read. Same argument rules and `configs` rule. |

For MCP-only evals (agent replies with text, no files written): use `source: 'response'` on graders. See `docs/ADDING_EVALS.md` for examples.

> **Corpus scope:** `contains`, `notContains`, and `matches` search source files only. `.claude`, `node_modules`, `dist`, and `CLAUDE.md` are excluded from the grading corpus (see `engine.ts`).

---

## Linting & formatting

Run `npm run lint` and `npm run format` before committing. Always run in the current working directory — not in other git worktrees.

---

## Testing

Every new function and logic change needs tests. Packages use Vitest under `tests/` in each package directory.

- New function → happy-path + failure/edge-case test
- Logic change → test that would have caught the regression
- Bug fix → test that reproduces the bug before the fix

Run `npm test` before committing.

---

## Adding an eval — checklist

1. Create `src/evals/<category>/<eval-dir>/PROMPT.md` + `graders.ts`
2. Add `id` (required) and optionally `name`/`category`/`compile_command`/`configs` to `PROMPT.md` frontmatter
3. All imports use `.js` extensions; `import type` for type-only
4. All graders have `GraderLevel`; one final holistic `judge` with no level
5. `npm run build && npm test` passes

Full guide: [docs/ADDING_EVALS.md](docs/ADDING_EVALS.md)

---

## Documentation

When you change behavior, update the affected doc. Key docs: `docs/ADDING_EVALS.md` (eval authoring), `docs/SCORING_METHODOLOGY.md` (scoring changes first), `docs/ARCHITECTURE.md` (structure/data flow — update prose and Mermaid diagrams), `docs/TESTING_SKILLS.md` (skills), `docs/CLI_WORKFLOW_EVALS.md` (tenant fixtures and CLI workflow evals), `docs/PROTECTED_MCP.md` (protected MCP server setup and token forwarding).
