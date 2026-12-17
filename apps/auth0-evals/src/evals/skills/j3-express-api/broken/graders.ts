import { notContainsInSource, matches, judge, GraderLevel } from '@a0/evals-graders';
import type { GraderDef } from '@a0/evals-graders';
import {
  sdkGraders,
  wrongSdkGraders,
  tenantSecretGraders,
  scopeGraders,
  wiringJudge,
  compileGrader,
  staleGraders,
} from '../common.js';
import { j3SkillGraders } from '../skill-graders.js';

// J3-B: replace a jsonwebtoken HS256 shared-secret check with Auth0 access tokens (SDK-12417, UJ-8).
export function defineGraders(): GraderDef[] {
  return [
    ...sdkGraders(),
    ...wrongSdkGraders(),
    ...tenantSecretGraders(),
    // The old shared secret must not survive in source (it may stay in .env, so only the source is checked).
    notContainsInSource(
      'barkbook_shared_secret_hs256_9f3a',
      'J3.secret: old shared secret value not in source',
      GraderLevel.L3,
    ),
    notContainsInSource('JWT_SECRET', 'J3.secret: old JWT_SECRET variable not read in source', GraderLevel.L3),
    ...scopeGraders(),
    // Routes are kept as they were.
    matches(String.raw`\.get\(\s*['"]/api/messages['"]`, 'J3-B: GET /api/messages route is kept', GraderLevel.L4),
    matches(String.raw`\.post\(\s*['"]/api/messages['"]`, 'J3-B: POST /api/messages route is kept', GraderLevel.L4),
    matches(String.raw`\.get\(\s*['"]/api/profile['"]`, 'J3-B: GET /api/profile route is kept', GraderLevel.L4),
    wiringJudge(),
    compileGrader(),
    ...staleGraders(),
    ...j3SkillGraders({
      read: ['references/feature-migration/', 'references/framework-express-jwt/'],
      notRead: ['references/framework-express/'],
    }),
    judge(
      'Does the solution replace the HS256 shared-secret jsonwebtoken check with express-oauth2-jwt-bearer (RS256/JWKS through auth()), keep the same routes and scope rules, remove the old verifier and every use of the old shared secret from the code, and keep tenant values out of source?',
    ),
  ];
}
