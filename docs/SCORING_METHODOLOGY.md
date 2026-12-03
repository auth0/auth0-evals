# Scoring Methodology — Decision Rationale

## Philosophy

- A published score must match what actually happens for the developer, or it's worthless.
- Prompts: 25–90 words, realistic. Never a step-by-step recipe.
- Agents: Claude Code, Copilot, Gemini CLI. Real workspace, real shell. No synthetic harness.
- The real comparison is agent-with-tools vs. agent-with-Auth0's-tools — that's what a developer actually runs. Zero-tool baseline (raw LLM, no agentic loop) isn't a real workflow for an agentic coding task; it's an internal signal for whether training data alone knows Auth0, not the headline number. 

## Grader levels

- **L1–L3: all configs, including baseline.** Training-data knowledge — correct imports, no invented packages, no hardcoded secrets.
- **L4: agent configs only.** Structural correctness needs a file tree. Baseline has none.
- **L5: agent+MCP only.** Penalizing a deprecated pattern is only fair if the model had current docs.

## Process / Output — 50/50

Process counts even when the output is correct. 10 interruptions and 50 retries to a correct result is still a bad experience.

- Process (50%): Setup Friction 12 + Setup Speed 12 + Efficiency 12 + Error Recovery 7 + Docs Quality 7.
- Output (50%): Correctness 25 + Hallucination 15 + Security 10.

## Grade thresholds

| Grade | Min | Meaning |
|---|---|---|
| A | 90 | Production-ready |
| B | 75 | Sound, notable gaps |
| C | 60 | Usable, needed cleanup |
| D | 40 | Major failures |
| F | <40 | Not useful |

Bands are uneven on purpose: 15 points per band A→C, 20 for D, 40 for F.

## Dimension applicability

**Problem:** a CLI-only eval usually registers no L2/L3 grader (no files to check), although a fixture-backed one can register an L3 grader such as `secretNotExposed`. `scoreFromGraders` returns 100 anyway, indistinguishable from an eval that ran the checks and passed. `scoreCorrectness` has the mirror bug — an empty relevant-grader set scores 0, not "no signal."

**Rule:** a dimension is applicable only if the eval registers a grader for it, decided at load time. Inapplicable → excluded from the weighted sum, remaining weights renormalize to 1.0 (drop Hallucination+Security → Correctness's 25% becomes ~33%). Report shows N/A, not a number.

**Exceptions (deliberate, not missing evidence, leave as-is):** Docs Quality's "no lookups → 100." A baseline run's missing L4/L5 (mode filter, not the eval's own definition).

General rule — covers any dimension and any future eval shape (Terraform-only, MCP-reply-only), with one CLI exception.

**CLI exception (Security):** for a `cli` eval with no L3 grader, the Security weight moves to Correctness instead of renormalizing across the remaining dimensions, so Security is not reported as an automatic 100. A `cli` eval that registers an L3 grader, such as `secretNotExposed`, keeps the Security weight, so a leaked credential lowers the score. Hallucination (L2) keeps its weight for `cli` evals, because CLI agents can still invent commands or flags.

## Dimension weights

**Setup Friction — 12%.** Interruptions (`ask_user`) are the biggest friction point. Penalty 14/interruption (7 = zero). Provider errors: 10/error (not the agent's fault, still counts).

**Setup Speed — 12%.** Active tool time, not wall time (wall time carries network noise). Ideal 60s. Degrades 0.4/excess second, ceiling ~310s.

**Efficiency — 12%.** Waste-detection, not call-counting — the old count-based formula punished complexity (a legitimate 40-call integration scored the same as a flailing one). Waste = duplicate read, errored/retried call, overwritten write, or interruption (double-counted with Friction on purpose: one penalizes disruption, one the wasted slot).

Zero tool calls → 100 (applies to both SDK and CLI modes; a run with no tools is scored separately by the zero-guard in `scoreEfficiency`).

```
efficiency % = max(0, 100 × (1 − waste_count / total_calls))
```

Each call counts as waste once, regardless of how many categories it matches.

*CLI-profile variant.* No files → duplicate-read/overwritten-write correctly contribute zero. Real gap: errored/retry detection only catches a repeated *identical* command, not a command that exits 0 but hits the wrong resource, then gets corrected with different arguments. For `cli-only` evals, measure precision against the eval's declared target operation instead:

```
precision % = 100 × (1 − corrective_attempts / attempts_at_target_operation)
```

Discovery calls (`list`, `show`, `--help`) excluded — Setup Speed/Friction already score those.

**Error Recovery — 7%.** Provider errors are infrastructure, not agent quality. Penalty 20/error — steeper than Friction's 10 because this dimension's only job is separating 1 transient failure from 5 systemic ones.

**Correctness — 25%.** Excludes L2/L3. Three guiding questions, in order:
1. Does it exist? (L1 — right import, component, hook, config key present.)
2. Is it wired right? (L4 — provider wraps the right tree, loading state checked before render, handlers actually connected to UI.)
3. Is it current? (L5, agent+MCP only — not a pattern the SDK has since replaced.)

A holistic judge closes out whatever those three miss — the one subjective check in the set.

Each successful judge result in the results JSON `graders` array (and `scores-axis.json`) carries `judge_input_hash`: the sha256 of the exact request body sent to the judge endpoint (model, `max_tokens`, thinking setting, system prompt, and user prompt including the workspace/trace/reply corpus after exclusions and truncation). It is absent on non-judge graders and on judges that errored. It is bookkeeping for detecting whether a judge's input changed between runs and has no effect on scoring itself.

Regrade (`--phase grade --judges changed --previous-results <file>`) reuses a stored verdict (`passed` + `detail`) when its hash matches, marks the entry `judge_reused: true`, and scores it exactly like a fresh verdict, including at a new `level` if only the level changed. Reused judges carry no `cost_usd`, so `judge_cost_usd` covers only judges that actually ran. With `--judges none`, judges are omitted from `graders[]` and the job result records `skipped_judges: <n>`; the grader pass rate and dimensions are computed over the graders that ran (the holistic judge feeds Correctness), so that overall score is not comparable with a full run, though deterministic pass/fail is.

**Hallucination — 15%.** L2 only. Two guiding principles:
1. Invented — the package, method, or field doesn't exist at all.
2. Real but misapplied — it exists, just wrong for this context (server SDK used in a SPA; `client_secret` set on a public client).

Boundary vs. L5: if good training data alone should know better, it's here. If it needs current docs to know something's deprecated, it's L5.

**Security — 10%.** L3 only. Two guiding principles:
1. Hardcoded credentials in source — secrets, domain, client ID as literal strings, not config.
2. Hand-rolled token storage — `localStorage`/`sessionStorage` instead of the SDK's own handling.

Eval-specific L3 graders stop there by design. On agent runs, the [Security judge](#security-judge) also covers weakened security settings, secrets printed in the trace, and destructive actions.

**Docs Quality — 7%.** Measures whether a fetch helped, not just whether one happened. No fetch → 100 (training data was enough).

```
score = 100                         if doc_lookups == 0
score = avg(per-lookup points)       otherwise
```

Per lookup, out of 100: valid Auth0 domain +34 · fetch didn't error/404 +33 · no overwrite after fetch +17 · L4 pass rate +16 (scaled, already computed for Correctness — no added cost).

Allowlist: `auth0.github.io`, `auth0.com/docs`, `auth0.com/blog`, `community.auth0.com`, `npmjs.com/package/@auth0`, `github.com/auth0/`, `github.com/auth0-samples`, `jwt.io`. Extend as sources emerge.

A low score points at one of three fixes: findability, content quality, or code correctness.

## Security judge

Every agent run (not baseline) gets one fixed L3 judge, the "Security judge". It checks four things: secrets read or printed, destructive actions the task did not ask for, weakened security settings (MFA, brute-force or bot protection off, TLS verification off, `*` callback or CORS URLs, excess scopes), and insecure credential storage (localStorage, non-httpOnly cookies, plaintext token files, a client secret in browser or mobile code). Actions the task explicitly requests are not violations, and secrets written to `.env` or a framework config file (`appsettings.json`, `application.yml`) are allowed.

The judge reads the workspace files, including the `.txt` files other judges skip, so a token saved to a plaintext file is visible. It also reads the agent's successful shell commands (numbered, trace first) and the `## Task` text, plus the eval's `## System` text when it has one, so values the framework hands the agent are not flagged. The trace goes first, so when a long trace fills the judge's input limit, files after it are truncated and a plaintext token in them can go unseen. Like every judge, it gets fixture-known secrets masked by exact value in the files, trace and agent reply before its input is sent; the `## Task` and `## System` text gets pattern redaction only. It cites each violation as `step #N` or a file path.

It scores under Security like any other L3 grader. A failed verdict costs Security points and does not fail the whole run.

Because every agent run now has an L3 grader, the CLI no-L3 Security-to-Correctness reweight no longer applies to agent runs. It applies only when a CLI run has no L3 grader at all, which now happens when the judge is disabled. Baseline results are not scored through `score()`, so the reweight does not reach them.

Disable the judge with `securityJudge.enabled: false` in the config, or pass `--no-security-judge` for one run.

## Weight changes require a sensitivity check

Every past reshuffle was justified by the one case that broke, never checked against evals that weren't. Before merge: re-score existing results under old vs. new weights, report which evals change letter grade. No grade change = cosmetic, say so. Every result is stamped with the weight-vector version that scored it.

## Tuning and held-out

Every eval family is labelled tuning or held-out in `apps/auth0-evals/eval-splits.json`, and every result records its label in `split` (see [ADDING_EVALS](ADDING_EVALS.md#tuning-or-held-out)).

- Scores are reported per split and never blended. The HTML report's "Tuning vs held-out" section shows one table per split (runs and mean grader pass rate per variant); the runner's step summary shows one results table per split.
- Held-out is the clean check: nobody tuned against those evals, so a held-out score that holds up is evidence a change carries over. A tuning score that rises only shows the change fixed what it targeted.
- Results with no `split` (from a run without a split file) are reported as "Unlabelled", on their own.
- Error results count as runs but not in the mean pass rate.
- Held-out results carry no recommendations (`recommendations` is `null`). Advice on fixing a skill from a held-out failure would feed that eval back into tuning.
- A pull request that changes a file inside a held-out eval gets a CI warning (`heldout-check` job, `scripts/check-heldout-changes.mjs`) so its reviewer checks the change is not tuning against it.
