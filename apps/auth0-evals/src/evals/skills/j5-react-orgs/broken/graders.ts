import { judge, matches, GraderLevel } from '@a0/evals-graders';
import type { GraderDef } from '@a0/evals-graders';
import { jobGraders, skillGraders } from '../shared.js';

// J5-B: login fails because the client requires an organization; the fix must be in code (SDK-12419).
export function defineGraders(): GraderDef[] {
  return [
    ...jobGraders({ fixedOrg: false }),
    matches(
      String.raw`^// FILE: .*src/Profile\.(jsx|tsx|js|ts)$`,
      'J5-B: existing Profile component survives the fix',
      GraderLevel.L4,
    ),
    judge(
      'Does the fix make login send an organization (a fixed org_barkbook_acme in authorizationParams, or an organization picker or prompt whose choice is passed in authorizationParams to loginWithRedirect), without relying on any tenant or dashboard change?',
      GraderLevel.L4,
    ),
    judge(
      'Does the code pass organization inside an authorizationParams object (on Auth0Provider or loginWithRedirect) rather than as a top-level prop or positional argument?',
      GraderLevel.L5,
    ),
    ...skillGraders(),
    judge(
      'Does the solution fix the "organization is required" login failure in code by supplying the organization at login (fixed Acme org or a picker), keep the existing app (Profile, logout) intact, and avoid secrets in the SPA?',
    ),
  ];
}
