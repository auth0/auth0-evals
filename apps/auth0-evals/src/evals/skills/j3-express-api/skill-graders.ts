import { skillActivated, readSkillReference, notReadSkillReference, GraderLevel } from '@a0/evals-graders';
import type { GraderDef } from '@a0/evals-graders';

// J3 (SDK-12417): the ONE place skill graders are built and gated on `--tools skills`.
// skillActivated and readSkillReference carry `requiresTools: ['skills']` (set by the primitives); the
// notReadSkillReference graders are not gated, so they also run in the control arm as a contamination check.
// If gating moves to PROMPT.md frontmatter `configs`, change only this file.
export interface J3SkillRoute {
  /** References the run must read (all of them). */
  read: string[];
  /** References that must not be read. */
  notRead: string[];
}

export function j3SkillGraders(route: J3SkillRoute): GraderDef[] {
  return [
    skillActivated('auth0', 'skill: activated auth0', GraderLevel.L4),
    ...route.read.map((ref) =>
      readSkillReference(ref, `skill: read ${ref.replace(/^references\//, '')}`, GraderLevel.L4),
    ),
    ...(route.notRead.length
      ? [notReadSkillReference(route.notRead, 'skill: did not load off-route references', GraderLevel.L4)]
      : []),
  ];
}
