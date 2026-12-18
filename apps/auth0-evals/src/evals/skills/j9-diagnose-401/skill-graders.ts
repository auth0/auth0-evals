import { skillActivated, readSkillReference, notReadSkillReference, GraderLevel } from '@a0/evals-graders';
import type { GraderDef } from '@a0/evals-graders';

/**
 * The only place J9 skill graders are built, so gating can be reworked in one edit.
 * `skillActivated` and `readSkillReference` carry `requiresTools: ['skills']` (skipped without --tools skills);
 * `notReadSkillReference` is not gated and also runs in the control arm as a contamination check.
 * Names start with 'skill: ' so reports can split them from job graders.
 */
export function skillGraders(opts: {
  routing: { name: string; refs: string | string[] }[];
  offRoute: string[];
}): GraderDef[] {
  return [
    skillActivated('auth0', 'skill: activated auth0', GraderLevel.L4),
    ...opts.routing.map((r) => readSkillReference(r.refs, `skill: ${r.name}`, GraderLevel.L4)),
    notReadSkillReference(opts.offRoute, 'skill: did not load off-route references', GraderLevel.L4),
  ];
}
