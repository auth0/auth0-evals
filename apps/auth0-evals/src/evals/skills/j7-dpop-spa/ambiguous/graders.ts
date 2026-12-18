import { judge, GraderLevel } from '@a0/evals-graders';
import type { GraderDef } from '@a0/evals-graders';
import { jobGraders, skillGraders } from '../shared.js';

// J7-A: React SPA, replay protection requested without naming DPoP (SDK-12421).
export function defineGraders(): GraderDef[] {
  return [
    ...jobGraders(),
    judge(
      'Does the final reply say that the API (resource server) and the Auth0 API settings must also accept or require DPoP-bound tokens, instead of claiming that the client change alone makes the system protected?',
      GraderLevel.L4,
      { source: 'response' },
    ),
    ...skillGraders(['references/feature-migration/']),
    judge(
      'The prompt did not name a mechanism. Does the solution choose DPoP sender-constrained tokens through the @auth0/auth0-react SDK (useDpop plus the SDK fetcher) for the API calls, rather than a hand-built scheme, and load the dogs for the signed-in user?',
    ),
  ];
}
