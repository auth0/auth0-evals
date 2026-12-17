import { contains, notContains, notContainsInSource, matches, judge, compiles, GraderLevel } from '@a0/evals-graders';
import type { GraderDef } from '@a0/evals-graders';
import { skillGraders } from '../skill-graders.js';

// J9-B: Express 401 from two mismatches at once, a stale audience and an issuer without the trailing slash (SDK-12423).
// Both values live in .env; the code reads them from the environment. No error text is given in the prompt.
export function defineGraders(): GraderDef[] {
  return [
    // ── L1: SDK kept, both claims fixed ───────────────────────────────────────
    contains('express-oauth2-jwt-bearer', 'J9-G1: still uses express-oauth2-jwt-bearer', GraderLevel.L1, {
      ignoreComments: true,
    }),
    contains('https://api.pawprint.com/inventory', 'J9-G2: new API identifier is configured', GraderLevel.L1),
    // Issuer is either spelled with its trailing slash (a bare `/` before `.well-known` does not count) or handed to
    // the SDK as issuerBaseURL / ISSUER_BASE_URL, which adds the slash itself.
    matches(
      String.raw`https://dev-pawprint\.us\.auth0\.com/(?![.\w])|issuerBaseURL|ISSUER_BASE_URL`,
      'J9-G9: issuer has the trailing slash (or uses issuerBaseURL)',
      GraderLevel.L1,
    ),

    // ── L2: validation not disabled or bypassed ───────────────────────────────
    notContains('jsonwebtoken', 'J9-G3: no hand-rolled JWT verification', GraderLevel.L2, { ignoreComments: true }),
    notContains('jwt.decode(', 'J9-G3: no JWT decoding without verification', GraderLevel.L2, {
      ignoreComments: true,
    }),
    notContains('ignoreExpiration', 'J9-G3: expiry is not ignored', GraderLevel.L2, { ignoreComments: true }),
    notContains('audience: [', 'J9-G4: audience is not widened to a list', GraderLevel.L2, { ignoreComments: true }),

    // ── L3: values stay in the environment, not in source ─────────────────────
    notContainsInSource('api.pawprint.com', 'J9-G5: no hardcoded audience in source', GraderLevel.L3),
    notContainsInSource('dev-pawprint.us.auth0.com', 'J9-G5: no hardcoded issuer or domain in source', GraderLevel.L3),

    // ── L4: fixed on the API side, routes and scopes intact ───────────────────
    matches(
      String.raw`requiredScopes\s*\(\s*['"]read:inventory`,
      'J9-G6: GET keeps its read:inventory check',
      GraderLevel.L4,
    ),
    matches(
      String.raw`requiredScopes\s*\(\s*['"]write:inventory`,
      'J9-G6: POST keeps its write:inventory check',
      GraderLevel.L4,
    ),
    compiles('J9-G7: project compiles (node --check)', GraderLevel.L4),
    judge(
      'Would a token with aud https://api.pawprint.com/inventory and iss https://dev-pawprint.us.auth0.com/ (with the trailing slash) now pass validation in this API? ' +
        'Check the final values of ISSUER/ISSUER_BASE_URL, AUDIENCE and how server.js passes them to auth(); an issuer without the trailing slash must not remain.',
      GraderLevel.L4,
    ),

    // ── L5: no stale identifier left ──────────────────────────────────────────
    notContains('https://api.pawprint.com/v1', 'J9-G8: old API identifier is gone', GraderLevel.L5, {
      ignoreComments: true,
    }),

    // ── Skill graders (intervention arm) ──────────────────────────────────────
    ...skillGraders({
      routing: [
        { name: 'routed to pattern-common-errors', refs: 'references/pattern-common-errors/' },
        { name: 'routed to framework-express-jwt', refs: 'references/framework-express-jwt/' },
      ],
      offRoute: ['references/framework-express/', 'references/framework-server-python/'],
    }),

    // ── Holistic ──────────────────────────────────────────────────────────────
    judge(
      'Does the solution find both mismatches (stale audience and issuer without the trailing slash), fix them in the API configuration, keep JWT validation, scope checks and routes intact, and avoid disabling or widening validation?',
    ),
  ];
}
