/**
 * Convenience wrapper that assembles skill content and calls generateRecommendations.
 * Used by both run.ts (local execution) and sandbox-runner.ts (Docker execution).
 */

import { getFrameworkConfig, getSkillsManager, logger } from '@a0/evals-core';
import type { RunRecord, ScoredResult, Recommendations, EvalDefinition } from '@a0/evals-core';
import { generateRecommendations } from './generator.js';
import { collectSkillFiles } from './collect-skill-content.js';
import type { SkillFile } from './collect-skill-content.js';

/**
 * Collects the markdown files of the skills attached to an eval, or `undefined` when the
 * skill was not in the agent's context (`tools` lacks `skills`). The agent phase calls this
 * so the grade phase can reuse the exact content without the skills directory on disk.
 */
export function resolveSkillFiles(evalDef: EvalDefinition, tools: string[]): SkillFile[] | undefined {
  if (!tools.includes('skills')) return undefined;
  const manager = getSkillsManager();
  const skillDirs: Record<string, string | null> = {};
  for (const skill of evalDef.skills) {
    skillDirs[skill] = manager.resolveSkillDir(skill);
  }
  return collectSkillFiles(skillDirs);
}

/**
 * Generates recommendations for a completed agent run.
 *
 * Runs for every agent job, including one with no tools at all. That run is the
 * control: same task, same graders, same workspace, no skill and no MCP. If correct
 * work fails a check there, the check is the suspect, and skipping the diagnosis on
 * exactly those runs threw away the only evidence that separates a grader defect
 * from a documentation defect.
 *
 * Returns `null` without any LLM call or skill lookup when `recommendations.enabled` is
 * false in the framework config, or when the eval is held out: advice on fixing the skill
 * from a held-out failure would feed that eval back into tuning. Otherwise never throws — a failed analysis comes back
 * carrying its reason (see `generateRecommendations`).
 */
export async function generateRunRecommendations(
  evalDef: EvalDefinition,
  resolvedModel: string,
  tools: string[],
  workspace: string,
  scored: ScoredResult,
  record: RunRecord,
  apiKey: string,
  skillFilesOverride?: SkillFile[],
  redact?: (text: string) => string,
): Promise<Recommendations | null> {
  const config = getFrameworkConfig();

  if (config.recommendations?.enabled === false) return null;
  if (evalDef.split === 'heldout') {
    logger.info(`[Split] Skipping recommendations for held-out eval ${evalDef.id}`);
    return null;
  }

  // Only send the skill when the skill was actually in the agent's context. Handing
  // the analyst documentation the agent never saw is how a control run acquires an
  // invented "the skill should say X" finding.
  const skillFiles = tools.includes('skills') ? (skillFilesOverride ?? resolveSkillFiles(evalDef, tools)) : undefined;

  return generateRecommendations({
    evalId: evalDef.id,
    model: resolvedModel,
    tools,
    userPrompt: evalDef.userPrompt,
    workspace,
    scored,
    record,
    skillContent: '',
    skillFiles,
    redact,
    apiKey,
    baseUrl: config.proxy.baseUrl,
    judgeModel: config.judge.model ?? 'claude-sonnet-4-5',
  });
}
