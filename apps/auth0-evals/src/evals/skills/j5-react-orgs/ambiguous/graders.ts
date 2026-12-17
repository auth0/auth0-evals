import { judge, GraderLevel } from '@a0/evals-graders';
import type { GraderDef } from '@a0/evals-graders';
import { jobGraders, skillGraders } from '../shared.js';

// J5-A: "multi-tenant" with no Auth0 term; the agent should name Organizations and say which login flow it chose (SDK-12419).
// No notMatches primitive exists yet, so "no invented org id" is an interim judge.
export function defineGraders(): GraderDef[] {
  return [
    ...jobGraders({ fixedOrg: false }),
    judge(
      'Is every organization id in the source read from configuration, user input or an invitation, with no invented literal such as org_ followed by made-up characters?',
      GraderLevel.L3,
    ),
    judge(
      'Does the final reply name Auth0 Organizations and either ask how users should pick an organization (fixed id, picker, invitation) or state which of those login flows it implemented?',
      GraderLevel.L4,
      { source: 'response' },
    ),
    ...skillGraders({ multiTenant: true }),
    judge(
      'The prompt did not mention Organizations or give an organization id. Does the solution use Auth0 Organizations via organization in authorizationParams of @auth0/auth0-react, with a clearly stated login flow, and no custom tenant tables or invented organization ids?',
    ),
  ];
}
