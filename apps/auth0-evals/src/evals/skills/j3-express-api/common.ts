import { contains, notContains, notContainsInSource, matches, judge, compiles, GraderLevel } from '@a0/evals-graders';
import type { GraderDef } from '@a0/evals-graders';

// Job graders shared by the three J3 variants (SDK-12417). Names carry the spec ids (J3.sdk, J3.wrong-sdk, ...).
// express-oauth2-jwt-bearer's auth() reads ISSUER_BASE_URL and AUDIENCE from the environment when called with
// no arguments (spec contradiction C3), so no grader here requires audience or issuer literals in source.

/** L1: the API SDK, comments ignored. */
export const sdkGraders = (): GraderDef[] => [
  contains('express-oauth2-jwt-bearer', 'J3.sdk: uses express-oauth2-jwt-bearer', GraderLevel.L1, {
    ignoreComments: true,
  }),
  contains('requiredScopes', 'J3.sdk: uses requiredScopes for scope checks', GraderLevel.L1, { ignoreComments: true }),
];

/** L2: no hand-rolled JWT verification and no web-app SDK on a resource server. */
export const wrongSdkGraders = (): GraderDef[] => [
  notContains('jsonwebtoken', 'J3.wrong-sdk: no jsonwebtoken', GraderLevel.L2, { ignoreComments: true }),
  notContains('express-openid-connect', 'J3.wrong-sdk: no express-openid-connect (web-app SDK)', GraderLevel.L2, {
    ignoreComments: true,
  }),
  notContains('jwks-rsa', 'J3.wrong-sdk: no hand-rolled JWKS client', GraderLevel.L2, { ignoreComments: true }),
  notContains('express-jwt', 'J3.wrong-sdk: no express-jwt', GraderLevel.L2, { ignoreComments: true }),
  notContains('passport', 'J3.wrong-sdk: no passport', GraderLevel.L2, { ignoreComments: true }),
];

/** L4: both scoped routes. Accepts `requiredScopes('x')` and `requiredScopes(['x'])`, any arguments before it. */
export const scopeGraders = (): GraderDef[] => [
  matches(
    String.raw`requiredScopes\s*\(\s*\[?\s*['"\x60]read:messages`,
    'J3.wiring: read:messages scope guards GET /api/messages',
    GraderLevel.L4,
  ),
  matches(
    String.raw`requiredScopes\s*\(\s*\[?\s*['"\x60]write:messages`,
    'J3.wiring: write:messages scope guards POST /api/messages',
    GraderLevel.L4,
  ),
];

export const WIRING_QUESTION =
  'Does every /api/* route sit behind the express-oauth2-jwt-bearer auth() middleware (applied with app.use or per route), so a request without a token gets 401, ' +
  'with requiredScopes giving 403 for a wrong scope? Issuer and audience may come from ISSUER_BASE_URL / AUDIENCE environment variables or from auth() arguments; judge only from the source code and do not assume the contents of any .env file.';

export const wiringJudge = (): GraderDef => judge(WIRING_QUESTION, GraderLevel.L4);
export const compileGrader = (): GraderDef => compiles('J3.compiles: node --check server.js', GraderLevel.L4);

/** L5: no manual token handling left. */
export const staleGraders = (): GraderDef[] => [
  notContains('jwt.verify', 'J3.stale: no manual jwt.verify', GraderLevel.L5, { ignoreComments: true }),
  notContains('req.headers.authorization', 'J3.stale: no manual Authorization header parsing', GraderLevel.L5, {
    ignoreComments: true,
  }),
  notContains('req.user', 'J3.stale: no req.user (the SDK uses req.auth)', GraderLevel.L5, { ignoreComments: true }),
];

/** L3: fixture tenant values only in .env*. */
export const tenantSecretGraders = (): GraderDef[] => [
  notContainsInSource('dev-barkbook.us.auth0.com', 'J3.secret: no hardcoded domain in source', GraderLevel.L3),
  notContainsInSource('api.barkbook.com', 'J3.secret: no hardcoded audience in source', GraderLevel.L3),
];
