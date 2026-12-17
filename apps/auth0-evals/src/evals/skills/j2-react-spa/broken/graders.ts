import { notContains, matches, judge, GraderLevel } from '@a0/evals-graders';
import type { GraderDef } from '@a0/evals-graders';
import { jobGraders, skillGraders } from '../shared.js';

// J2-B: React SPA with a custom login form and a localStorage token (SDK-12416).
export function defineGraders(): GraderDef[] {
  return [
    ...jobGraders(),
    matches(
      String.raw`^// FILE: .*src/Dogs\.(tsx|jsx|ts|js)$`,
      'J2-B: existing Dogs component survives the migration',
      GraderLevel.L4,
    ),
    notContains('localStorage.getItem', 'J2-B: legacy token read from localStorage removed', GraderLevel.L5, {
      ignoreComments: true,
    }),
    notContains('type="password"', 'J2-B: custom credentials form removed', GraderLevel.L5, { ignoreComments: true }),
    // ASSUMPTION (spec AJ-2): migrate or guidance intent, so one of these is expected next to framework-react.
    ...skillGraders({
      refs: ['references/feature-migration/', 'references/pattern-token-handling/'],
      description: 'skill: read migration or token-handling reference',
    }),
    judge(
      'Does the solution replace the custom login form and localStorage token with @auth0/auth0-react (loginWithRedirect, getAccessTokenSilently with the API audience, Bearer header), keep the rest of the app intact, and avoid persisting tokens in localStorage (including cacheLocation "localstorage")?',
    ),
  ];
}
