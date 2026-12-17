import { judge } from '@a0/evals-graders';
import type { GraderDef } from '@a0/evals-graders';
import { jobGraders, skillGraders } from '../shared.js';

// J7-W: React SPA adds DPoP token binding (SDK-12421). Shared graders live in ../shared.ts.
export function defineGraders(): GraderDef[] {
  return [
    ...jobGraders(),
    ...skillGraders(['references/feature-migration/']),
    judge(
      'Does the solution enable DPoP on Auth0Provider (useDpop), call https://api.barkbook.com/dogs through the SDK DPoP fetcher, show the dogs to the signed-in user, and keep login and secrets handling intact?',
    ),
  ];
}
