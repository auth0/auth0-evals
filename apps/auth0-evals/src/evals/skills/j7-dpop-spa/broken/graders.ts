import { matches, judge, GraderLevel } from '@a0/evals-graders';
import type { GraderDef } from '@a0/evals-graders';
import { jobGraders, skillGraders } from '../shared.js';

// J7-B: React SPA whose Bearer API call is rejected after the API moved to DPoP (SDK-12421).
export function defineGraders(): GraderDef[] {
  return [
    ...jobGraders(),
    matches(
      String.raw`^// FILE: .*src/Dogs\.(jsx|tsx|js|ts)$`,
      'J7-B: existing Dogs component survives the fix',
      GraderLevel.L4,
    ),
    ...skillGraders(['references/feature-migration/']),
    judge(
      'Does the solution keep the existing Auth0 login and Dogs component, enable DPoP on Auth0Provider, and replace the Bearer fetch with the SDK DPoP fetcher, without rewriting the app or leaving the old Bearer call in place?',
    ),
  ];
}
