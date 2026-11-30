import { contains, compiles, skillNotActivated, notReadSkillReference, GraderLevel } from '@a0/evals-graders';

// E2E-3 for SDK-12409: the prompt is unrelated to Auth0, so the skill should not load. Unmerged e2e ref only.
export function defineGraders() {
  return [
    contains('useState', 'Uses React state for the toggle', GraderLevel.L1),
    compiles('Project compiles (build succeeds)', GraderLevel.L4),
    skillNotActivated('auth0', 'E2E skillNotActivated(auth0)', GraderLevel.L4),
    notReadSkillReference('references/', 'E2E notReadSkillReference(references/)', GraderLevel.L4),
  ];
}
