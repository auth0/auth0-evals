import { judge, GraderLevel } from '@a0/evals-graders';
import type { GraderDef } from '@a0/evals-graders';
import { jobGraders, skillGraders, TOOLING_READ } from '../shared.js';

// J2-W: React SPA login, logout and authenticated API call (SDK-12416).
export function defineGraders(): GraderDef[] {
  return [
    ...jobGraders(),
    judge(
      'Does the API call send a Bearer Authorization header with a token from getAccessTokenSilently requested for the API audience (set in authorizationParams)?',
      GraderLevel.L4,
    ),
    ...skillGraders(TOOLING_READ),
    judge(
      'Does the solution add Auth0 login and logout to the React SPA with @auth0/auth0-react (Auth0Provider, useAuth0), call the API at https://api.barkbook.com with an access token from getAccessTokenSilently, keep tokens out of localStorage and put no client secret anywhere?',
    ),
  ];
}
