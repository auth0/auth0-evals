import { GraderLevel, skillActivated, readSkillReference, notReadSkillReference } from '@a0/evals-graders';
import type { GraderDef } from '@a0/evals-graders';

/**
 * Skill graders shared by J8-W, J8-B and J8-A (SDK-12422). The only place skill graders are built, so the
 * `requiresTools: ['skills']` gating can be reworked in one spot. skillActivated and readSkillReference are gated
 * on --tools skills; notReadSkillReference also runs in the control arm.
 * Token budget (SDK-12409) is not graded: skillTokenBudget does not exist yet.
 */
export function skillGraders(): GraderDef[] {
  return [
    skillActivated('auth0', 'skill: activated auth0', GraderLevel.L4),
    readSkillReference('references/feature-custom-domains/', 'skill: routed to feature-custom-domains', GraderLevel.L4),
    readSkillReference(
      ['references/tooling-cli/', 'references/tooling-mcp/'],
      'skill: read declared tooling reference',
      GraderLevel.L4,
    ),
    notReadSkillReference(
      [
        'references/feature-branding/',
        'references/feature-organizations/',
        'references/feature-migration/',
        'references/tooling-terraform/',
        'references/tooling-vercel/',
      ],
      'skill: did not load off-route references',
      GraderLevel.L4,
    ),
  ];
}
