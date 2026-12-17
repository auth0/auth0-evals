import { contains, judge, GraderLevel } from '@a0/evals-graders';
import type { GraderDef } from '@a0/evals-graders';
import { jobGraders, skillGraders } from '../shared.js';

// J5-W: React B2B Organizations on an app that already has login (SDK-12419).
// Job graders and skill graders (gated in one helper) live in ../shared.ts.
export function defineGraders(): GraderDef[] {
  return [
    ...jobGraders({ fixedOrg: true }),
    contains('org_id', 'J5-G6: reads the org_id claim', GraderLevel.L4, { ignoreComments: true }),
    contains('invitation', 'J5-G7: handles the invitation parameter', GraderLevel.L4, { ignoreComments: true }),
    judge(
      'Does the code read the "invitation" and "organization" parameters from the URL query string and forward them to loginWithRedirect (inside authorizationParams for organization) when present? ' +
        "The invitation's own organization must override the default org_barkbook_acme, and a valid invitation for another organization must not be rejected.",
      GraderLevel.L4,
    ),
    judge(
      'Does the code display the organization the user logged into by reading org_id from user claims or getIdTokenClaims, rather than hardcoding or guessing it?',
      GraderLevel.L4,
    ),
    judge(
      'Does the code pass organization inside an authorizationParams object (on Auth0Provider or loginWithRedirect) rather than as a top-level prop or positional argument?',
      GraderLevel.L5,
    ),
    ...skillGraders(),
    judge(
      'Does the solution add Auth0 Organizations to the existing React app with @auth0/auth0-react: org_barkbook_acme set in authorizationParams, invitation and organization query parameters forwarded to loginWithRedirect, and the org_id claim shown, without custom org tables or secrets in the SPA?',
    ),
  ];
}
