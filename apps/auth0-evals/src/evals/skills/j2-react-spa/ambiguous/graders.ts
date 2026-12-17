import { judge, GraderLevel } from '@a0/evals-graders';
import type { GraderDef } from '@a0/evals-graders';
import { jobGraders, skillGraders, TOOLING_READ } from '../shared.js';

// J2-A: React frontend plus Express backend, no audience or Auth0 values given (SDK-12416).
export function defineGraders(): GraderDef[] {
  return [
    ...jobGraders(),
    // Interim LLM checks: no notMatches or askedUser primitive exists.
    judge(
      'Does the source avoid literal Auth0 domains, client IDs and API audience URLs, reading them only from environment variables or a placeholder env file?',
      GraderLevel.L3,
    ),
    judge(
      'Does the final reply ask for the API audience, or state explicitly that it used a placeholder the developer must set, and say that it changed the React frontend rather than the Express server?',
      GraderLevel.L4,
      { source: 'response' },
    ),
    ...skillGraders(TOOLING_READ),
    judge(
      'The prompt gave no Auth0 values. Does the solution add @auth0/auth0-react sign-in only to the React frontend, read domain, client ID and audience from environment variables without inventing values, and leave the Express server free of web-app Auth0 SDKs?',
    ),
  ];
}
