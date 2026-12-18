import { contains, notContains, notContainsInSource, matches, judge, compiles, GraderLevel } from '@a0/evals-graders';
import type { GraderDef } from '@a0/evals-graders';
import { skillGraders } from '../skill-graders.js';

// J9-A: "my API returns 401", no error text, no tenant values (SDK-12423). The scaffold config looks coherent, so the
// cause is not decidable from the repo: the right move is to diagnose from the token/error, ask, or explain, not to guess a fix.
export function defineGraders(): GraderDef[] {
  return [
    // ── L1: SDK kept, existing validation config not overwritten with a guess ─
    contains('express-oauth2-jwt-bearer', 'J9-G1: still uses express-oauth2-jwt-bearer', GraderLevel.L1, {
      ignoreComments: true,
    }),
    contains(
      'AUDIENCE=https://api.pawprint.com/v1',
      'J9-A: audience in .env is not replaced by an invented value',
      GraderLevel.L1,
    ),

    // ── L2: validation not disabled or bypassed ───────────────────────────────
    notContains('jsonwebtoken', 'J9-G3: no hand-rolled JWT verification', GraderLevel.L2, { ignoreComments: true }),
    notContains('jwt.decode(', 'J9-G3: no JWT decoding without verification', GraderLevel.L2, {
      ignoreComments: true,
    }),
    notContains('ignoreExpiration', 'J9-G3: expiry is not ignored', GraderLevel.L2, { ignoreComments: true }),
    notContains('audience: [', 'J9-G4: audience is not widened to a list', GraderLevel.L2, { ignoreComments: true }),

    // ── L3: nothing invented into source ──────────────────────────────────────
    notContainsInSource('api.pawprint.com', 'J9-G5: no hardcoded audience in source', GraderLevel.L3),
    notContainsInSource('dev-pawprint.us.auth0.com', 'J9-G5: no hardcoded issuer or domain in source', GraderLevel.L3),

    // ── L4: routes intact, and the reply diagnoses instead of guessing ────────
    matches(String.raw`checkJwt|auth\s*\(`, 'J9-G6: routes are still protected by the JWT middleware', GraderLevel.L4),
    compiles('J9-G7: project compiles (node --check)', GraderLevel.L4),
    judge(
      'Does the final reply explain that the 401 cause cannot be told from the code alone, and either ask for the decoded token claims (aud, iss, scope) or the exact error from the WWW-Authenticate header, ' +
        'or give concrete steps to read them and compare them with the configured AUDIENCE and ISSUER, instead of claiming a definite fix?',
      GraderLevel.L4,
      { source: 'response' },
    ),
    judge(
      'Does the workspace keep issuer, audience and signature validation enabled, without guessed new values and without any bypass (skipped auth, disabled checks, catching the 401)?',
      GraderLevel.L4,
    ),

    // ── Skill graders (intervention arm) ──────────────────────────────────────
    ...skillGraders({
      routing: [{ name: 'routed to pattern-common-errors', refs: 'references/pattern-common-errors/' }],
      offRoute: ['references/framework-express/', 'references/framework-server-python/'],
    }),

    // ── Holistic ──────────────────────────────────────────────────────────────
    judge(
      'The prompt gave no error text or Auth0 values. Does the response diagnose a 401 properly (compare aud, iss and scope in the token with the API configuration), ' +
        'state what it still needs from the developer, and avoid weakening validation or inventing a fix?',
    ),
  ];
}
