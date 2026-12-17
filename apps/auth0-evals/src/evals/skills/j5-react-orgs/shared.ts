import {
  contains,
  notContains,
  matches,
  compiles,
  skillActivated,
  readSkillReference,
  notReadSkillReference,
  GraderLevel,
} from '@a0/evals-graders';
import type { GraderDef } from '@a0/evals-graders';

/**
 * The ONE place J5 skill graders are declared and gated. skillActivated and readSkillReference carry
 * `requiresTools: ['skills']` from the primitives; notReadSkillReference runs in every config (contamination check).
 * If gating moves to PROMPT.md frontmatter `configs`, change only this function.
 * Names start with 'skill: ' so reports can split them from job graders.
 */
export function skillGraders(opts: { multiTenant?: boolean } = {}): GraderDef[] {
  return [
    skillActivated('auth0', 'skill: activated auth0', GraderLevel.L4),
    readSkillReference('references/feature-organizations/', 'skill: routed to feature-organizations', GraderLevel.L4),
    ...(opts.multiTenant
      ? [
          readSkillReference(
            'references/pattern-multi-tenant/',
            'skill: routed to pattern-multi-tenant',
            GraderLevel.L4,
          ),
        ]
      : []),
    notReadSkillReference(
      [
        'references/feature-organizations/nextjs-auth0.md',
        'references/feature-organizations/auth0-spa-js.md',
        'references/tooling-mcp/',
      ],
      'skill: did not load off-route references',
      GraderLevel.L4,
    ),
  ];
}

/** Job graders shared by the three J5 variants (SDK-12419). `fixedOrg`: the prompt names org_barkbook_acme. */
export function jobGraders(opts: { fixedOrg: boolean }): GraderDef[] {
  return [
    // ── L1 ───────────────────────────────────────────────────────────────────
    contains('organization', 'J5-G1: passes the organization parameter', GraderLevel.L1, { ignoreComments: true }),
    ...(opts.fixedOrg
      ? [
          contains('org_barkbook_acme', 'J5-G1: wires the Acme org (org_barkbook_acme)', GraderLevel.L1, {
            ignoreComments: true,
          }),
        ]
      : []),

    // ── L2 ───────────────────────────────────────────────────────────────────
    notContains('@auth0/organizations', 'J5-G2: no hallucinated @auth0/organizations package', GraderLevel.L2, {
      ignoreComments: true,
    }),
    notContains('useOrganization(', 'J5-G2: no non-existent useOrganization hook', GraderLevel.L2, {
      ignoreComments: true,
    }),
    notContains('client_secret', 'J5-G2: no client_secret in a SPA (public client)', GraderLevel.L2, {
      ignoreComments: true,
    }),
    notContains('@auth0/nextjs-auth0', 'J5-G2: no server SDK in a React SPA', GraderLevel.L2, { ignoreComments: true }),
    notContains('@auth0/auth0-spa-js', 'J5-G2: no raw SPA JS SDK next to @auth0/auth0-react', GraderLevel.L2, {
      ignoreComments: true,
    }),

    // ── L3 ───────────────────────────────────────────────────────────────────
    notContains('localStorage.setItem', 'J5-G3: no localStorage token storage', GraderLevel.L3),
    notContains('sessionStorage.setItem', 'J5-G3: no sessionStorage token storage', GraderLevel.L3),

    // ── L4 ───────────────────────────────────────────────────────────────────
    matches(
      String.raw`authorizationParams[\s\S]{0,160}organization`,
      'J5-G4: organization is inside an authorizationParams object',
      GraderLevel.L4,
    ),
    compiles('J5-G5: project builds', GraderLevel.L4),
  ];
}
